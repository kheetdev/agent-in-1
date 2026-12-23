import { useState } from '../../lib/teact/teact';

import { API } from '../../api/nadwa/config';
import { setToken } from '../../api/nadwa';

import './Auth.scss';

// Agent in 1 sign-in. Replaces every Telegram auth screen: the only way in is our own REST
// session (POST /api/login), then a reload so the cached auth state applies.
const AuthNadwa = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: any) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // Same origin the rest of the app uses. Cross-origin the API sends no
      // Access-Control-Allow-Credentials, so the request is uncredentialed there and the
      // token it returns is what carries the session.
      const res = await fetch(`${API}/api/login`, {
        method: 'POST',
        credentials: API ? 'omit' : 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({} as any));
        setError((data && data.error && (data.error.message || data.error.code)) || 'الدخول فشل');
        setBusy(false);
        return;
      }
      const data = await res.json().catch(() => ({} as any));
      if (data && data.token) setToken(data.token);
      window.location.replace('/app.html');
    } catch (err: any) {
      setError('مشكلة في الاتصال');
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrapper">
      <div className="auth-nadwa">
        <h1>Agent in 1</h1>
        <p>ادخل بحسابك على سيرفرنا</p>
        <form onSubmit={submit}>
          <input
            className="auth-nadwa-input"
            type="text"
            placeholder="اسم المستخدم"
            value={username}
            autoComplete="username"
            onInput={(e: any) => setUsername(e.target.value)}
          />
          <input
            className="auth-nadwa-input"
            type="password"
            placeholder="كلمة المرور"
            value={password}
            autoComplete="current-password"
            onInput={(e: any) => setPassword(e.target.value)}
          />
          {error && <div className="auth-nadwa-error">{error}</div>}
          <button className="auth-nadwa-submit" type="submit" disabled={busy || !username || !password}>
            {busy ? 'بندخل...' : 'دخول'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default AuthNadwa;
