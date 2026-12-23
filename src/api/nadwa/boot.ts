// Boot-time auth for the Nadwa provider, on the main thread.
//
// The app reads its cached global state before initApi ever runs, so an
// authorizationStateReady emitted later never reaches the first render and the app sits on
// the Telegram login screen. The fix is to have that state in the cache before the store
// is created: probe our session, patch the cached auth state, and reload once. The reload
// is what makes the patched cache take effect, and it happens at most once per tab.
//
// Call seedAuthCache() as the first thing in src/index.tsx, before the app module loads.

import { API, setToken } from './index';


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

  // AuthNadwa calls initApi once a session exists; seeding a partial global-state
  // cache here left the app without its chats/settings slices and blanked the page.
}

// The app normally picks its language during the Telegram auth flow, which this build does
// not have, so nothing would ever ask for a lang pack. Ask for Arabic once the store exists.
function selectArabic() {
  setTimeout(() => {
    void import('../../util/localization').then(({ loadAndChangeLanguage }) => {
      void loadAndChangeLanguage('ar');
    }).catch(() => {});
  }, 1500);
}

// Runs on import, so a single `import './api/nadwa/boot';` ahead of the app's startup
// modules is all the wiring the entry file needs.
seedAuthCache();
