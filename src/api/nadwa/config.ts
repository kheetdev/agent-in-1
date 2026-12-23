// One place for the API origin.
//
// The app talks to its backend through a same-origin /api proxy when the host can run one
// (Cloudflare Pages functions). A static host (GitHub Pages) cannot, so there the app calls
// the API origin directly. Override either with TG_NADWA_API at build time; the sign-in page
// reads the same value from the <meta name="nadwa-api"> tag in login.html.
export const NADWA_API_ORIGIN = 'https://8111-agriccvo2esbaz2qlzhdjw3pxy.instabox.tech';

const isStaticHost = /\bgithub\.io$/.test(location.hostname);

export const API = import.meta.env.TG_NADWA_API
  || (isStaticHost ? NADWA_API_ORIGIN : '');
