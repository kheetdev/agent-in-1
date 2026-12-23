// Boot-time auth for the Nadwa provider, on the main thread.
//
// The app reads its cached global state before initApi ever runs, so an
// authorizationStateReady emitted later never reaches the first render and the app sits on
// the Telegram login screen. The fix is to have that state in the cache before the store
// is created: probe our session, patch the cached auth state, and reload once. The reload
// is what makes the patched cache take effect, and it happens at most once per tab.
//
// Call seedAuthCache() as the first thing in src/index.tsx, before the app module loads.

import { GLOBAL_STATE_CACHE_KEY } from '../../util/multiaccount';
import { API, setToken } from './index';

const SEEDED = 'nadwa-auth-seeded';
const READY = 'authorizationStateReady';

export function seedAuthCache() {
  // The sign-in link lands here as /#t=<session token>: keep it, then strip it from the
  // URL so it is not left in history, a bookmark or a shared link.
  try {
    const hash = location.hash || '';
    const match = hash.match(/(?:^#|&)t=([^&]+)/);
    if (match) {
      setToken(decodeURIComponent(match[1]));
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch { /* storage blocked */ }

  try {
    const raw = localStorage.getItem(GLOBAL_STATE_CACHE_KEY);
    let cached: any = null;
    try { cached = raw ? JSON.parse(raw) : null; } catch { cached = null; }

    if (cached && cached.auth && cached.auth.state === READY) return; // already authorized
    if (sessionStorage.getItem(SEEDED)) return; // one attempt per tab, never a loop

    fetch(`${API}/api/session`, { headers: { authorization: `Bearer ${localStorage.getItem('nadwa-token') || ''}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((session) => {
        if (!session || !session.user) return;
        const next = cached || {};
        next.auth = { ...(next.auth || {}), state: READY };
        next.currentUserId = `user${session.user.id}`;
        localStorage.setItem(GLOBAL_STATE_CACHE_KEY, JSON.stringify(next));
        sessionStorage.setItem(SEEDED, '1');
        location.reload();
      })
      .catch(() => {});
  } catch {
    // storage blocked: the app falls back to its own auth screen
  }
}

// Runs on import, so a single `import './api/nadwa/boot';` ahead of the app's startup
// modules is all the wiring the entry file needs.
seedAuthCache();
