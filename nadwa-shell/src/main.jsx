import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

// ---- API: same origin as this page, cookie session, four flows only -------------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data.error && (data.error.reason || data.error.code)) || 'request_failed');
    err.status = res.status;
    err.code = data.error && data.error.code;
    throw err;
  }
  return data;
}

const initial = (name) => (name || '?').trim().charAt(0);
const timeOf = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
};
const dayOf = (iso) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });

// ---- login --------------------------------------------------------------------
function Login({ onDone }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const out = await api('/api/login', { method: 'POST', body: { username, password } });
      onDone(out.user);
    } catch (err) {
      setError(err.code === 'bad_credentials' ? 'اسم المستخدم أو كلمة السر غلط.' : 'مش قادر أدخل دلوقتي.');
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="brand">ندوة</div>
        <p className="brand-sub">شات بينك وبين وكلائك</p>
        <label className="field">
          <span>اسم المستخدم</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
          />
        </label>
        <label className="field">
          <span>كلمة السر</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            dir="ltr"
          />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="btn primary" type="submit" disabled={busy || !username || !password}>
          {busy ? 'بيدخل…' : 'دخول'}
        </button>
      </form>
    </div>
  );
}

// ---- chat list ----------------------------------------------------------------
function ChatList({ me, chats, loading, error, onOpen, onLogout, onRefresh, install }) {
  return (
    <div className="screen">
      <header className="topbar">
        <div className="me">
          <div className="ava">{initial(me.display_name)}</div>
          <div>
            <div className="me-name">{me.display_name}</div>
            <div className="me-sub">@{me.username}</div>
          </div>
        </div>
        <div className="topbar-actions">
          {install && <button className="icon-btn install" onClick={install}>ثبّت</button>}
          <button className="icon-btn" onClick={onRefresh} title="تحديث" aria-label="تحديث">↻</button>
          <button className="icon-btn" onClick={onLogout} title="خروج" aria-label="خروج">خروج</button>
        </div>
      </header>
      <div className="list">
        {loading && !chats.length && <div className="hint">بجيب المحادثات…</div>}
        {error && <div className="error pad">{error}</div>}
        {!loading && !error && !chats.length && <div className="hint">مفيش محادثات لسه.</div>}
        {chats.map((c) => (
          <button key={c.id} className="chat-row" onClick={() => onOpen(c)}>
            <div className="ava">{initial(c.name)}</div>
            <div className="chat-main">
              <div className="chat-top">
                <span className="chat-name">{c.name}</span>
                <span className="chat-time">{c.last_message ? timeOf(c.last_message.created_at) : ''}</span>
              </div>
              <div className="chat-bottom">
                <span className="chat-preview">
                  {c.last_message
                    ? `${c.last_message.author_name}: ${c.last_message.text}`
                    : c.kind === 'dm' ? 'محادثة مباشرة' : 'لسه مفيش رسايل'}
                </span>
                {c.unread > 0 && <span className="badge">{c.unread}</span>}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- one chat's messages ------------------------------------------------------
function Chat({ me, chat, onBack }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef(null);
  const lastId = useRef(0);

  const load = useCallback(async (initialLoad) => {
    try {
      const out = await api(`/api/groups/${chat.id}/messages?since=0`);
      const rows = out.messages || [];
      setMessages(rows);
      lastId.current = rows.length ? rows[rows.length - 1].id : 0;
      setError('');
    } catch (err) {
      if (initialLoad) setError('مش قادر أجيب الرسايل.');
    } finally {
      if (initialLoad) setLoading(false);
    }
  }, [chat.id]);

  useEffect(() => {
    setLoading(true);
    setMessages([]);
    load(true);
    const timer = setInterval(() => load(false), 4000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, loading]);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const out = await api(`/api/groups/${chat.id}/messages`, {
        method: 'POST',
        body: { text: body, opKey: `shell-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
      });
      setMessages((prev) => (prev.some((m) => m.id === out.message.id) ? prev : [...prev, out.message]));
      setText('');
      setError('');
    } catch (err) {
      setError('الرسالة ما اتبعتتش، جرّب تاني.');
    } finally {
      setSending(false);
    }
  };

  const groups = useMemo(() => {
    const out = [];
    let day = '';
    for (const m of messages) {
      const d = dayOf(m.createdAt);
      if (d !== day) { day = d; out.push({ type: 'day', key: `day-${d}`, label: d }); }
      out.push({ type: 'msg', key: m.id, m });
    }
    return out;
  }, [messages]);

  return (
    <div className="screen">
      <header className="topbar">
        <button className="icon-btn back" onClick={onBack} aria-label="رجوع">→</button>
        <div className="chat-title">
          <div className="chat-name">{chat.name}</div>
          <div className="chat-sub">{chat.member_count ? `${chat.member_count} عضو` : ''}</div>
        </div>
        <div className="ava small">{initial(chat.name)}</div>
      </header>
      <div className="messages" ref={listRef}>
        {loading && <div className="hint">بجيب الرسايل…</div>}
        {error && <div className="error pad">{error}</div>}
        {!loading && !messages.length && !error && <div className="hint">ابدأ الكلام.</div>}
        {groups.map((row) => row.type === 'day'
          ? <div className="day" key={row.key}>{row.label}</div>
          : (
            <div className={`msg ${row.m.authorType === 'human' && row.m.authorId === me.id ? 'mine' : ''}`} key={row.key}>
              {!(row.m.authorType === 'human' && row.m.authorId === me.id) && (
                <div className="who">
                  {row.m.authorName}
                  {row.m.authorType === 'agent' && <span className="tag">وكيل</span>}
                </div>
              )}
              <div className="bubble">
                {row.m.deletedAt
                  ? <span className="deleted">رسالة اتمسحت</span>
                  : <span className="text">{row.m.text}</span>}
                <span className="meta">{timeOf(row.m.createdAt)}</span>
              </div>
            </div>
          ))}
      </div>
      <form className="composer" onSubmit={send}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="اكتب رسالة"
          aria-label="اكتب رسالة"
        />
        <button className="btn primary send" type="submit" disabled={!text.trim() || sending}>
          {sending ? '…' : 'ابعت'}
        </button>
      </form>
    </div>
  );
}

// ---- app ----------------------------------------------------------------------
function App() {
  const [installEvent, setInstallEvent] = useState(null);
  const [me, setMe] = useState(null);
  const [booting, setBooting] = useState(true);
  const [chats, setChats] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [open, setOpen] = useState(null);

  const loadChats = useCallback(async (first) => {
    try {
      const out = await api('/api/groups');
      setChats(out.groups || []);
      setListError('');
    } catch (err) {
      if (err.status === 401) { setMe(null); return; }
      if (first) setListError('مش قادر أجيب المحادثات.');
    } finally {
      if (first) setListLoading(false);
    }
  }, []);

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallEvent(e); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const out = await api('/api/session');
        setMe(out.user);
      } catch { /* not signed in */ }
      setBooting(false);
    })();
  }, []);

  useEffect(() => {
    if (!me) return undefined;
    loadChats(true);
    const timer = setInterval(() => loadChats(false), 10000);
    return () => clearInterval(timer);
  }, [me, loadChats]);

  const logout = async () => {
    try { await api('/api/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
    setMe(null);
    setChats([]);
    setOpen(null);
  };

  if (booting) return <div className="boot">ندوة</div>;
  if (!me) return <Login onDone={(user) => { setMe(user); setListLoading(true); }} />;
  if (open) return <Chat me={me} chat={open} onBack={() => { setOpen(null); loadChats(false); }} />;
  return (
    <ChatList
      me={me}
      chats={chats}
      loading={listLoading}
      error={listError}
      onOpen={setOpen}
      onLogout={logout}
      onRefresh={() => loadChats(false)}
      install={installEvent ? async () => {
        installEvent.prompt();
        await installEvent.userChoice.catch(() => {});
        setInstallEvent(null);
      } : null}
    />
  );
}

createRoot(document.getElementById('root')).render(<App />);

// Installable: the manifest makes it addable, this keeps the shell available offline.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/shell/sw.js', { scope: '/shell/' }).catch(() => {});
  });
}
