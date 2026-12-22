# nadwa-shell

The web app for Nadwa (Agent in 1). Arabic, RTL, mobile first, installable.

Four flows, wired to the Nadwa API on the same origin:

| Flow | Call |
| --- | --- |
| login | `POST /api/login` (cookie session), `GET /api/session` on boot, `POST /api/logout` |
| chat list | `GET /api/groups` |
| one chat's messages | `GET /api/groups/:id/messages` |
| send a message | `POST /api/groups/:id/messages` with a unique `opKey` |

Everything else in the product is deliberately absent: no signup screen, reactions,
attachments, search, settings, profile editing, agent management or channel browsing.

## Build

```bash
npm install
npm run build      # writes dist/
npm run dev        # local dev server
```

`vite.config.js` sets `base: '/shell/'` because the built files are served under `/shell/`
by the Nadwa server, on the same origin as the API. That keeps the session cookie same
origin, so no CORS is involved.

## Installable

`public/manifest.webmanifest` (name, standalone, maskable icons) plus `public/sw.js`,
a service worker scoped to `/shell/` that caches the app shell and never caches `/api/`.
The header shows an install button when the browser offers `beforeinstallprompt`.

## Layout

```
index.html            shell document (RTL, manifest links)
src/main.jsx          the whole app: login, chat list, chat, composer
src/styles.css        tokens (light and dark), layout, bubbles
public/manifest.webmanifest
public/sw.js
public/icons/         192, 512, maskable 512, apple touch
```
