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

const SEEDED = 'nadwa-auth-seeded';
const READY = 'authorizationStateReady';

export function seedAuthCache() {
  try {
    const raw = localStorage.getItem(GLOBAL_STATE_CACHE_KEY);
    let cached: any = null;
    try { cached = raw ? JSON.parse(raw) : null; } catch { cached = null; }

    if (cached && cached.auth && cached.auth.state === READY) return; // already authorized
    if (sessionStorage.getItem(SEEDED)) return; // one attempt per tab, never a loop

    fetch('/api/session', { credentials: 'same-origin' })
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
