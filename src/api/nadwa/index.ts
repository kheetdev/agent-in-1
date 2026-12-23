// Nadwa provider for the Telegram Web A frontend.
//
// The app talks to its backend through one seam: callApi(name, ...args) in
// src/api/gramjs/methods/init.ts, which dispatches into the methods table. This module
// implements the same names against our REST API, in the app's own types (ApiChat,
// ApiMessage, ApiUser), so no component changes.
//
// Slice 1: sign in, chat list, one chat's messages, send a message.
// Everything else is intentionally absent; the screens that call it are cut from the app.

// The app runs on a static origin (github.io) and our API lives elsewhere, so the session
// travels as a bearer token in this app's own storage, never as a cross-site cookie.
import { SERVICE_NOTIFICATIONS_USER_ID } from '../../config';
import { AR_LANGUAGE, AR_STRINGS } from './ar';

// The API base lives in ./config so the origin is declared once.
import { API } from './config';

export { API };
const TOKEN_KEY = 'nadwa-token';

// The provider runs inside the API worker, where localStorage does not exist, so the token
// also lives in this module: the main thread hands it over with the init args.
let bootstrapToken = '';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || bootstrapToken; } catch { return bootstrapToken; }
}
export function setToken(token: string) {
  bootstrapToken = token || '';
  try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
}

type Json = any;

async function call(path: string, init?: RequestInit): Promise<Json> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (init?.body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers, ...(init?.headers as any) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error((data.error && (data.error.reason || data.error.code)) || 'request_failed');
    err.status = res.status;
    err.code = data.error && data.error.code;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------- updates
// The app renders from updateCurrentUser / updateChat / updateNewMessage. Our provider
// pushes the same update shapes the gramjs provider does.
let emit: (update: Json) => void = () => {};

export function initApi(onUpdate: (update: Json) => void, args?: Json, _localDb?: Json) {
  emit = onUpdate;
  // The token comes from the main thread: this code runs in the API worker.
  if (args && args.nadwaToken) bootstrapToken = args.nadwaToken;
  return (async () => {
    const session = await call('/api/session').catch(() => null);
    if (!session) {
      // Not signed in. The app's auth screens are cut; the way in is the one-click link
      // (/l/<token>), which lands on /shell/ signed in. Nothing to do here.
      emit({ '@type': 'updateAuthorizationState', authorizationState: 'authorizationStateWaitPhoneNumber' });
      return;
    }
    startEventsLoop();
    startNotificationsLoop();
    // The app reads the auth state when it builds its store. On a slow first load the store
    // can be created after a single emit, which leaves the sign-in screen up, so the state
    // is re-emitted a few times; it is idempotent.
    [0, 400, 1200, 3000, 6000].forEach((delay) => setTimeout(() => {
      emit({ '@type': 'updateConnectionState', connectionState: 'connectionStateReady' } as any);
      emit({ '@type': 'updateCurrentUser', currentUser: buildUser(session.user), currentUserFullInfo: { userId: `user${session.user.id}`, isBlocked: false, canPinMessages: true } } as any);
      // The app keeps its notifications in a chat of its own, so that chat has to exist
      // before the first notification arrives.
      const serviceUserId = `user${SERVICE_NOTIFICATIONS_USER_ID}`;
      emit({ '@type': 'updateUser', id: serviceUserId, user: { id: serviceUserId, type: 'userTypeRegular', firstName: 'الإشعارات', isMin: false } } as any);
      emit({ '@type': 'updateChat', id: SERVICE_NOTIFICATIONS_USER_ID, chat: { id: SERVICE_NOTIFICATIONS_USER_ID, type: 'chatTypePrivate', title: 'الإشعارات', isMin: false } } as any);
      emit({ '@type': 'updateAuthorizationState', authorizationState: 'authorizationStateReady' } as any);
    }, delay));
  })();
}

// ---------------------------------------------------------------- live updates
let eventsCursor = '';
let eventsLoopStarted = false;

function startEventsLoop() {
  if (eventsLoopStarted) return;
  eventsLoopStarted = true;

  const tick = async () => {
    try {
      const query = eventsCursor ? `?since=${encodeURIComponent(eventsCursor)}&wait=10` : '?wait=10';
      const out = await call(`/api/events${query}`);
      if (out && out.cursor !== undefined) eventsCursor = String(out.cursor);
      (out && out.messages ? out.messages : []).forEach((m: Json) => {
        const chatId = chatIdForGroup(m.group_id || m.chatId);
        const message = buildMessage(m, chatId);
        emit({ '@type': 'newMessage', chatId: message.chatId, id: message.id, message } as any);
        emit({
          '@type': 'updateThreadInfo',
          threadInfo: {
            chatId,
            threadId: -1,
            messagesCount: m.seq || 0,
            lastMessageId: message.id,
            lastMessageSenderId: message.senderId,
          },
        } as any);
      });
    } catch (err) {
      // A dropped poll is not fatal: the next one picks up from the same cursor.
    }
    setTimeout(tick, 1000);
  };

  void tick();
}

// ---------------------------------------------------------------- notifications
// /api/notifications carries mentions and direct messages. The app renders them in its own
// notifications chat, so each unread one becomes an updateServiceNotification there.
const seenNotifications: Record<string, boolean> = {};
let notificationsLoopStarted = false;

function startNotificationsLoop() {
  if (notificationsLoopStarted) return;
  notificationsLoopStarted = true;

  const tick = async () => {
    try {
      const out = await call('/api/notifications').catch(() => null);
      const rows: Json[] = (out && (out.notifications || out.items || out.results)) || [];
      rows.forEach((n: Json) => {
        const key = String(n.id);
        if (n.read || seenNotifications[key]) return;
        seenNotifications[key] = true;
        const label = n.kind === 'dm' ? 'رسالة خاصة' : 'منشن';
        const text = [n.title || label, n.body].filter(Boolean).join('\n');
        const created = n.created_at || n.createdAt;
        const date = created ? Math.floor(new Date(created).getTime() / 1000) : Math.floor(Date.now() / 1000);
        emit({
          '@type': 'updateServiceNotification',
          message: {
            id: Number(n.id) || Date.now(),
            chatId: SERVICE_NOTIFICATIONS_USER_ID,
            date: date || Math.floor(Date.now() / 1000),
            senderId: SERVICE_NOTIFICATIONS_USER_ID,
            text,
            content: { text: { text } },
            isOutgoing: false,
            isService: true,
            isChannelPost: false,
          },
        } as any);
      });
    } catch (err) {
      // A dropped poll is not fatal.
    }
    setTimeout(tick, 20000);
  };

  void tick();
}

export function callApi(name: string, ...args: Json[]): Promise<Json> {
  const fn = (methods as Json)[name];
  if (fn) return fn(...args);
  // Not part of the four flows: answer empty instead of throwing, so a stray call from a
  // shared component cannot take the app down.
  return Promise.resolve(undefined);
}

// The app's reducers look users up by id, so every author a message names has to exist
// in the store before the message does.
// The API can spell this camelCase or snake_case. Reading only one spelling made every row
// collapse into a single peer `userundefined`, so a message's senderId never matched the peer
// the avatar is drawn from — the avatar rendered with no peer and reserved no space.
function authorIdOf(m: Json) {
  return m.authorId ?? m.author_id ?? m.author?.id ?? '';
}

// The app names a message from its sender peer in the store. Registering only the authors of
// the messages in hand left a reloaded message with no name, because its sender was not there.
function buildPeer(id: string, name: string, extra?: string) {
  return {
    id: `user${id}`,
    type: 'userTypeRegular',
    firstName: name || '',
    username: extra || undefined,
    isSelf: false,
    isMin: false,
  };
}

function peersFromMembers(members: Json[]): Json[] {
  const byId: Record<string, Json> = {};
  (members || []).forEach((mem) => {
    const key = String(mem && mem.id ? mem.id : '');
    if (!key || byId[`user${key}`]) return;
    byId[`user${key}`] = buildPeer(key, String(mem.name || ''), mem.extra ? String(mem.extra) : undefined);
  });
  return Object.values(byId);
}

function uniquePeers(peers: Json[]): Json[] {
  return peers.filter((u: Json, i: number, all: Json[]) => all.findIndex((x: Json) => x.id === u.id) === i);
}

function authorsAsUsers(rows: Json[]) {
  const byId: Record<string, Json> = {};
  rows.forEach((m) => {
    // A row with no author id would create a phantom peer named «عضو»; better to emit none and
    // let the message render without a name than to attribute it to somebody who does not exist.
    const raw = authorIdOf(m);
    if (!raw) return;
    const id = `user${raw}`;
    if (byId[id]) return;
    byId[id] = {
      id,
      type: 'userTypeRegular',
      firstName: m.author_name || m.authorName || (m.authorType === 'agent' ? 'وكيل' : 'عضو'),
      isMin: false,
    };
  });
  return Object.values(byId);
}

function emitAuthors(rows: Json[]) {
  const seen: Record<string, boolean> = {};
  rows.forEach((m) => {
    const raw = authorIdOf(m);
    if (!raw) return;
    const id = `user${raw}`;
    if (seen[id]) return;
    seen[id] = true;
    emit({
      '@type': 'updateUser',
      id,
      user: {
        id,
        type: 'userTypeRegular',
        firstName: m.author_name || m.authorName || (m.authorType === 'agent' ? 'وكيل' : 'عضو'),
        isMin: false,
      },
    } as any);
  });
}


// Search returns messages grouped per chat; the app wants them as one collection.
function buildSearchResult(out: Json, limit?: number) {
  const rows: Json[] = out.messages || out.results || [];
  const foundChats: Json[] = (out.chats || []).map((c: Json) => buildChat(c));
  const messages: Json[] = [];
  const chats: Json[] = [];
  rows.slice(0, limit || 50).forEach((m) => {
    const chatId = chatIdForGroup(m.group_id || m.chatId);
    messages.push(buildMessage(m, chatId));
    const group = out.groups && out.groups.find((g: Json) => g.id === (m.group_id || m.chatId));
    if (group) chats.push(buildChat(group));
  });
  const byId: Record<string, Json> = {};
  [...foundChats, ...chats].forEach((c) => { byId[c.id] = c; });
  return { messages, chats: Object.values(byId), users: authorsAsUsers(rows), count: messages.length };
}

// ---------------------------------------------------------------- builders
function buildUser(u: Json) {
  return {
    id: `user${u.id}`,
    type: 'userTypeRegular',
    firstName: u.display_name || u.username || 'Nadwa',
    username: u.username,
    isSelf: true,
    isMin: false,
  };
}

function buildChat(g: Json) {
  const kind = g.type || g.kind || 'group';
  const isChannel = kind === 'channel' || g.is_channel;
  const isDm = kind === 'dm' || kind === 'bot' || g.is_bot;

  return {
    id: chatIdForGroup(g.id),
    // A channel renders as a channel and a direct chat as a private chat; anything else is a group.
    type: isChannel ? 'chatTypeChannel' : (isDm ? 'chatTypePrivate' : 'chatTypeBasicGroup'),
    title: g.name,
    membersCount: g.member_count,
    isMin: false,
    ...(isChannel ? { isCreator: false, canSendMessages: false } : {}),
  };
}

function buildMessage(m: Json, chatId: string) {
  // Outgoing is a fact about who authored the message, not about the author's type: the signed-in
  // account may be an agent. Compare as strings because the API can hand one side a number and
  // the other a string; a strict compare left every message incoming, so Telegram's own layout
  // pushed every bubble to one side.
  const mine = selfId !== '' && String(authorIdOf(m)) === String(selfId);
  const attachment = m.attachment || (Array.isArray(m.attachments) ? m.attachments[0] : undefined);
  const text = m.text || (attachment ? `[${attachment.name || attachment.type || 'ملف'}]` : '');
  return {
    id: m.id,
    chatId,
    seq: m.seq,
    threadId: -1, // MAIN_THREAD_ID
    date: Math.floor(new Date(m.createdAt || m.created_at).getTime() / 1000) || Math.floor(Date.now() / 1000),
    senderId: `user${authorIdOf(m)}`,
    text,
    content: { text: { text } },
    isOutgoing: mine,
    isChannelPost: false,
    isService: false,
    contentType: 'text',
  };
}

// ---------------------------------------------------------------- notifications chat
// Mentions and DMs come from /api/notifications. The app keeps them in its own notifications
// chat, so they are served as that chat's messages.
function buildNotificationMessage(n: Json, chatId: string) {
  const label = n.kind === 'dm' ? 'رسالة خاصة' : 'منشن';
  const text = [n.title || label, n.body].filter(Boolean).join('\n');
  const created = n.created_at || n.createdAt;
  const date = created ? Math.floor(new Date(created).getTime() / 1000) : Math.floor(Date.now() / 1000);
  return {
    id: Number(n.id) || date,
    chatId,
    seq: Number(n.id) || 0,
    threadId: -1,
    date,
    senderId: `user${SERVICE_NOTIFICATIONS_USER_ID}`,
    text,
    content: { text: { text } },
    isOutgoing: false,
    isChannelPost: false,
    isService: false,
    contentType: 'text',
  };
}

async function fetchNotificationRows(): Promise<Json[]> {
  const out = await call('/api/notifications').catch(() => null);
  return (out && (out.notifications || out.items || out.results)) || [];
}

function notificationUsers() {
  // The app looks a private chat's peer up by the chat id itself, and a message's sender by
  // the prefixed user id, so both forms exist.
  // A bot peer: the app gives a bot chat no composer until the bot is started, which is
  // exactly right for a read-only feed of notifications.
  const plain = { id: SERVICE_NOTIFICATIONS_USER_ID, type: 'userTypeBot', firstName: 'الإشعارات', isMin: false };
  return [plain, { ...plain, id: `user${SERVICE_NOTIFICATIONS_USER_ID}` }];
}

let selfId = '';
let selfIdPromise: Promise<void> | undefined;
// The app can build a chat's messages before it has asked for the current user, and an empty
// selfId makes every message incoming — Telegram's own layout then puts every bubble on one
// side. So anything that builds messages waits for the session id first.
async function ensureSelfId() {
  if (selfId) return;
  if (!selfIdPromise) {
    selfIdPromise = call('/api/session')
      .then((session: Json) => { selfId = String(session?.user?.id ?? ''); })
      .catch(() => { selfIdPromise = undefined; });
  }
  await selfIdPromise;
}
const chatIds: Record<string, string> = {}; // nadwa group id -> chatId used by the app
const groupByChatId: Record<string, string> = {}; // and back, for API calls

// The app parses a chat id with BigInt, so the id has to be decimal. Group ids are hex.
const userIdByHex: Record<string, string> = {};
function userIdForHex(hex: string) {
  if (userIdByHex[hex]) return userIdByHex[hex];
  const numeric = BigInt(`0x${hex}`).toString();
  userIdByHex[hex] = numeric;
  return numeric;
}

function chatIdForGroup(groupId: string) {
  if (chatIds[groupId]) return chatIds[groupId];
  // The app treats a positive peer id as a user and a negative one as a chat, and it runs
  // BigInt on the id itself, so a group becomes a negative decimal.
  const numeric = BigInt(`0x${groupId}`).toString();
  // Negative = a chat/group to the app; positive would be read as a user and the header
  // would look for a user profile instead of the chat title.
  const chatId = `-${numeric}`;
  chatIds[groupId] = chatId;
  groupByChatId[chatId] = groupId;
  return chatId;
}

function groupIdForChat(chatId: string) {
  return groupByChatId[String(chatId)] || String(chatId);
}

// ---------------------------------------------------------------- the four flows
const methods = {
  async fetchCurrentUser() {
    const session = await call('/api/session');
    selfId = String(session.user?.id ?? '');
    return buildUser(session.user);
  },

  // The app asks its API for the interface language and its strings; without these it stays
  // on the built-in English pack.
  async fetchLanguage() {
    return AR_LANGUAGE;
  },

  async fetchLangPack({ langCode }: Json) {
    if (langCode !== AR_LANGUAGE.langCode) return undefined;
    // The app caches a pack by version, so bump this whenever AR_STRINGS changes.
    return { langCode: AR_LANGUAGE.langCode, version: 2, strings: AR_STRINGS, keysToRemove: [] };
  },

  // Chat list: our groups become the app's dialogs, newest message first.
  async fetchChats({ limit }: Json = {}) {
    await ensureSelfId();
    const { groups } = await call('/api/groups');
    const sorted = [...groups].sort((a: Json, b: Json) => {
      const at = a.last_message ? Date.parse(a.last_message.created_at) : 0;
      const bt = b.last_message ? Date.parse(b.last_message.created_at) : 0;
      return bt - at;
    }).slice(0, limit || 50);

    const chats = sorted.map((g: Json) => buildChat(g));
    const messages: Json[] = [];
    const lastMessageByChatId: Record<string, number> = {};

    sorted.forEach((g: Json) => {
      if (!g.last_message) return;
      const chatId = chatIdForGroup(g.id);
      const m = buildMessage({ ...g.last_message, authorName: g.last_message.author_name || g.last_message.authorName }, chatId);
      lastMessageByChatId[chatId] = m.id;
      messages.push(m);
    });

    // The chat view slices its viewport from the chat's last message, so carry it on the chat.
    chats.forEach((c: Json) => {
      const lastId = lastMessageByChatId[c.id];
      if (lastId === undefined) return;
      (c as Json).lastMessage = messages.find((m: Json) => m.id === lastId);
    });

    // The notifications chat is not one of our groups, so it is added here when there is
    // something in it, with its newest notification as the last message.
    const notes = await fetchNotificationRows();
    if (notes.length) {
      const noteMessages = notes.map((n: Json) => buildNotificationMessage(n, SERVICE_NOTIFICATIONS_USER_ID));
      const lastNote = noteMessages[noteMessages.length - 1];
      chats.unshift({
        id: SERVICE_NOTIFICATIONS_USER_ID,
        type: 'chatTypePrivate',
        title: 'الإشعارات',
        isMin: false,
        lastMessage: lastNote,
      } as Json);
      lastMessageByChatId[SERVICE_NOTIFICATIONS_USER_ID] = lastNote.id;
      // The dialog renders its preview from the store, so the newest notification has to be
      // there as a message, not only as the chat's last message.
      messages.push(lastNote);
      // The chat and its peer have to exist in the store for the header to name them.
      notificationUsers().forEach((u) => emit({ '@type': 'updateUser', id: u.id, user: u } as any));
      emit({ '@type': 'updateChat', id: SERVICE_NOTIFICATIONS_USER_ID, chat: chats[0] } as any);
    }

    const members: Json[] = [];
    sorted.forEach((g: Json) => (g.members || []).forEach((mem: Json) => members.push(mem)));
    const users = uniquePeers([
      ...peersFromMembers(members),
      ...authorsAsUsers(messages.filter((m: Json) => m.chatId !== SERVICE_NOTIFICATIONS_USER_ID)),
      ...(notes.length ? notificationUsers() : []),
    ]);
    chats.forEach((c: Json) => {
      emit({ '@type': 'updateChat', id: c.id, chat: c } as any);
      // Without a read state the app counts every message up to the last id as unread, which
      // shows up as a phantom badge in the header. Our API has no per-chat read state yet.
      const lastId = lastMessageByChatId[c.id];
      emit({
        '@type': 'updateThreadReadState',
        chatId: c.id,
        threadId: -1,
        readState: {
          unreadCount: 0,
          unreadMentionsCount: 0,
          lastReadInboxMessageId: lastId || 0,
          lastReadOutboxMessageId: lastId || 0,
        },
      } as any);
    });
    emitAuthors(messages);
    messages.forEach((m: Json) => {
      if (m.chatId === SERVICE_NOTIFICATIONS_USER_ID) return;
      emit({ '@type': 'newMessage', chatId: m.chatId, id: m.id, message: m } as any);
    });

    return {
      chatIds: chats.map((c: Json) => c.id),
      chats,
      users,
      messages,
      orderedPinnedIds: [],
      isFullyLoaded: true,
      isLastPage: true,
      totalChatCount: chats.length,
      userStatusesById: {},
      aiStylesById: {},
      threadInfos: [],
      lastMessageByChatId,
      draftsById: {},
      notifyExceptionById: {},
      threadReadStatesById: {},
      archivedChatIds: [],
      archivedCounts: {},
    };
  },

  async fetchChat({ chatId }: Json) {
    const { groups } = await call('/api/groups');
    const id = groupIdForChat(chatId);
    const g = groups.find((x: Json) => x.id === id);
    return g ? buildChat(g) : undefined;
  },

  // One chat's messages, oldest first, as the app expects.
  async fetchMessages({ chat, limit }: Json) {
    await ensureSelfId();

    if (String(chat.id) === SERVICE_NOTIFICATIONS_USER_ID) {
      notificationUsers().forEach((u) => emit({ '@type': 'updateUser', id: u.id, user: u } as any));
      const notes = await fetchNotificationRows();
      const builtNotes = notes.map((n: Json) => buildNotificationMessage(n, SERVICE_NOTIFICATIONS_USER_ID));
      emit({
        '@type': 'updateThreadInfo',
        threadInfo: {
          chatId: chat.id,
          threadId: -1,
          messagesCount: builtNotes.length,
          lastMessageId: builtNotes.length ? builtNotes[builtNotes.length - 1].id : undefined,
          lastMessageSenderId: builtNotes.length ? builtNotes[builtNotes.length - 1].senderId : undefined,
        },
      } as any);
      // The preview copy is already in the store from fetchChats; emitting it again would
      // show the same notification twice.
      return { messages: builtNotes, topics: [], isFullyLoaded: true, users: notificationUsers(), count: builtNotes.length };
    }

    const id = groupIdForChat(chat.id);
    const out = await call(`/api/groups/${id}/messages?since=0`);
    const rows = (out.messages || []).slice(-(limit || 50));
    const built = rows.map((m: Json) => buildMessage(m, chat.id));

    emitAuthors(rows);
    // The message list only slices a viewport for a thread that exists in the store, and the
    // thread is created by thread info, not by messages.
    emit({
      '@type': 'updateThreadInfo',
      threadInfo: {
        chatId: chat.id,
        threadId: -1,
        messagesCount: built.length,
        lastMessageId: built.length ? built[built.length - 1].id : undefined,
        lastMessageSenderId: built.length ? built[built.length - 1].senderId : undefined,
      },
    } as any);
    built.forEach((m: Json) => emit({ '@type': 'newMessage', chatId: m.chatId, id: m.id, message: m } as any));
    return {
      messages: built,
      topics: [],
      isFullyLoaded: true,
      users: uniquePeers([...peersFromMembers(out.members || []), ...authorsAsUsers(rows)]),
      count: built.length,
    };
  },

  async sendMessage({ chat, text, localId }: Json) {
    await ensureSelfId();
    const id = groupIdForChat(chat.id);
    const out = await call(`/api/groups/${id}/messages`, {
      method: 'POST',
      // A message stored without its author comes back after a reload attributed to nobody, and
      // the app then shows a placeholder name. Send the identity with the text so the row keeps it.
      body: JSON.stringify({
        text,
        opKey: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        author_id: selfId,
        authorId: selfId,
      }),
    });
    const message = buildMessage(out.message, chat.id);
    // The composer keeps a local message until the send succeeds, so the success update is
    // what moves it into the thread under the server id.
    emit({ '@type': 'updateMessageSendSucceeded', chatId: chat.id, localId, message } as any);
    emit({ '@type': 'newMessage', chatId: message.chatId, id: message.id, message } as any);
    // The thread renders from its own thread state, so a sent message needs the chat and the
    // thread updated too, or it shows in the sidebar and never in the conversation.
    const groups = await call('/api/groups').catch(() => null);
    const group = groups?.groups?.find((g: Json) => g.id === id);
    if (group) {
      const chat = buildChat(group);
      (chat as Json).lastMessage = message;
      emit({ '@type': 'updateChat', id: chat.id, chat } as any);
    }
    emit({
      '@type': 'updateThreadInfo',
      threadInfo: {
        chatId: chat.id,
        threadId: -1,
        messagesCount: (out.message && out.message.seq) || 0,
        lastMessageId: message.id,
        lastMessageSenderId: message.senderId,
      },
    } as any);
    return { ...message, localId };
  },


  // ---------------------------------------------------------------- mutations
  async sendReaction({ chat, messageId, reactions }: Json) {
    // The app sends ApiReaction[]; ours is a plain emoji, and an empty list clears it.
    const first = Array.isArray(reactions) ? reactions[0] : undefined;
    const emoji = first && first.type === 'emoji' ? first.emoticon : undefined;
    const out = await call(`/api/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji: emoji || null }),
    });
    const message = buildMessage(out.message, chat.id);
    emit({ '@type': 'updateMessage', chatId: chat.id, id: message.id, message, isFull: true } as any);
    return message;
  },

  async editMessage({ chat, message, text }: Json) {
    const out = await call(`/api/messages/${message.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    });
    const updated = buildMessage(out.message, chat.id);
    emit({ '@type': 'updateMessage', chatId: chat.id, id: updated.id, message: updated, isFull: true } as any);
    return updated;
  },

  async deleteMessages({ chat, messageIds }: Json) {
    const ids = messageIds || [];
    for (const id of ids) {
      await call(`/api/messages/${id}`, { method: 'DELETE' });
    }
    emit({ '@type': 'deleteMessages', chatId: chat.id, ids } as any);
    return ids;
  },

  async searchMessagesGlobal({ query, limit }: Json) {
    const out = await call(`/api/search?q=${encodeURIComponent(query || '')}`);
    return buildSearchResult(out, limit);
  },

  async searchMessagesInChat({ query, chat, limit }: Json) {
    const id = groupIdForChat(chat.id);
    const out = await call(`/api/search?q=${encodeURIComponent(query || '')}&groupId=${id}`);
    return buildSearchResult(out, limit);
  },


  // ---------------------------------------------------------------- account and invites
  async updateProfile({ firstName, lastName, about }: Json) {
    const displayName = [firstName, lastName].filter(Boolean).join(' ').trim();
    const body: Json = {};
    if (displayName) body.display_name = displayName;
    if (about !== undefined) body.bio = about;
    const out = await call('/api/me', { method: 'PATCH', body: JSON.stringify(body) });
    if (out && out.user) {
      emit({ '@type': 'updateCurrentUser', currentUser: buildUser(out.user), currentUserFullInfo: { userId: `user${out.user.id}`, bio: out.user.bio } } as any);
    }
    return true;
  },

  async exportChatInvite({ peer }: Json) {
    const id = groupIdForChat(peer);
    const out = await call(`/api/groups/${id}/invites`, {
      method: 'POST',
      body: JSON.stringify({ ttl_hours: 24 }),
    });
    return out && out.link ? { link: out.link } : undefined;
  },

  async importChatInvite({ hash }: Json) {
    const code = String(hash || '').split('/').pop();
    const out = await call('/api/join', { method: 'POST', body: JSON.stringify({ code }) });
    if (!out || !out.group) return undefined;
    const chat = buildChat(out.group);
    emit({ '@type': 'updateChat', id: chat.id, chat } as any);
    return chat.id;
  },

  // Reads and typing are cosmetic here; keep them as no-ops rather than errors.
  async markMessageListRead() { return true; },
  async sendMessageAction() { return true; },
  async fetchChatFolders() { return { byId: {}, orderedIds: [], recommended: [] }; },
};

export default methods;
