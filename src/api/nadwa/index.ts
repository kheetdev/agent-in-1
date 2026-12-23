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
export const API = import.meta.env.TG_NADWA_API || 'https://8111-agriccvo2esbaz2qlzhdjw3pxy.instabox.tech';
const TOKEN_KEY = 'nadwa-token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setToken(token: string) {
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

export function initApi(onUpdate: (update: Json) => void, _args?: Json, _localDb?: Json) {
  emit = onUpdate;
  return (async () => {
    const session = await call('/api/session').catch(() => null);
    if (!session) {
      // Not signed in. The app's auth screens are cut; the way in is the one-click link
      // (/l/<token>), which lands on /shell/ signed in. Nothing to do here.
      emit({ '@type': 'updateAuthorizationState', authorizationState: { '@type': 'authorizationStateWaitPhoneNumber' } });
      return;
    }
    emit({ '@type': 'updateCurrentUser', user: buildUser(session.user) });
    emit({ '@type': 'updateAuthorizationState', authorizationState: { '@type': 'authorizationStateReady' } });
  })();
}

export function callApi(name: string, ...args: Json[]): Promise<Json> {
  const fn = (methods as Json)[name];
  if (fn) return fn(...args);
  // Not part of the four flows: answer empty instead of throwing, so a stray call from a
  // shared component cannot take the app down.
  return Promise.resolve(undefined);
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
  return {
    id: `chat${g.id}`,
    type: 'chatTypePrivate', // every Nadwa group is rendered as a private chat with a title
    title: g.name,
    membersCount: g.member_count,
    isMin: false,
  };
}

function buildMessage(m: Json, chatId: string) {
  const mine = m.authorType === 'human' && m.authorId === selfId;
  return {
    id: m.id,
    chatId,
    seq: m.seq,
    date: Math.floor(new Date(m.createdAt).getTime() / 1000),
    senderId: `user${m.authorId}`,
    text: m.text,
    isOutgoing: mine,
    isChannelPost: false,
    isService: false,
    contentType: 'text',
  };
}

let selfId = '';
const chatIds: Record<string, string> = {}; // nadwa id -> chatId used by the app

// ---------------------------------------------------------------- the four flows
const methods = {
  async fetchCurrentUser() {
    const session = await call('/api/session');
    selfId = session.user.id;
    return buildUser(session.user);
  },

  // Chat list: our groups become the app's dialogs, newest message first.
  async fetchChats({ limit }: Json = {}) {
    const { groups } = await call('/api/groups');
    const sorted = [...groups].sort((a: Json, b: Json) => {
      const at = a.last_message ? Date.parse(a.last_message.created_at) : 0;
      const bt = b.last_message ? Date.parse(b.last_message.created_at) : 0;
      return bt - at;
    }).slice(0, limit || 50);

    const chats = sorted.map((g: Json) => {
      chatIds[g.id] = `chat${g.id}`;
      return buildChat(g);
    });
    const users: Json[] = [];
    const messages: Json[] = [];
    const lastMessageByChatId: Record<string, number> = {};

    sorted.forEach((g: Json) => {
      if (!g.last_message) return;
      const m = buildMessage({ ...g.last_message, authorName: g.last_message.author_name }, `chat${g.id}`);
      lastMessageByChatId[`chat${g.id}`] = m.id;
      messages.push(m);
    });

    return {
      chatIds: chats.map((c: Json) => c.id),
      chats,
      users,
      messages,
      orderedPinnedIds: [],
      lastMessageByChatId,
      draftsById: {},
      notifyExceptionById: {},
      threadReadStatesById: {},
      threadInfos: [],
      archivedChatIds: [],
      archivedCounts: {},
    };
  },

  async fetchChat({ chatId }: Json) {
    const { groups } = await call('/api/groups');
    const id = String(chatId).replace(/^chat/, '');
    const g = groups.find((x: Json) => x.id === id);
    return g ? buildChat(g) : undefined;
  },

  // One chat's messages, oldest first, as the app expects.
  async fetchMessages({ chat, limit }: Json) {
    const id = String(chat.id).replace(/^chat/, '');
    const out = await call(`/api/groups/${id}/messages?since=0`);
    const rows = (out.messages || []).slice(-(limit || 50));
    return {
      messages: rows.map((m: Json) => buildMessage(m, chat.id)),
      users: [],
      count: rows.length,
    };
  },

  async sendMessage({ chat, text, localId }: Json) {
    const id = String(chat.id).replace(/^chat/, '');
    const out = await call(`/api/groups/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, opKey: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }),
    });
    const message = buildMessage(out.message, chat.id);
    emit({ '@type': 'updateNewMessage', message });
    return { ...message, localId };
  },

  // Reads and typing are cosmetic here; keep them as no-ops rather than errors.
  async markMessageListRead() { return true; },
  async sendMessageAction() { return true; },
  async fetchChatFolders() { return { byId: {}, orderedIds: [], recommended: [] }; },
};

export default methods;
