# Wiring the Nadwa provider (slice 1)

Two edits, both tiny, and the app's own UI renders our data.

## 1. Point the API seam at the provider

`src/api/gramjs/methods/init.ts` currently does:

```ts
import { init as initClient } from './client';
import * as methods from './index';
```

Replace both with our provider:

```ts
import { initApi as initNadwa, callApi as callNadwaApi } from '../../nadwa';

export function initApi(_onUpdate: OnApiUpdate, initialArgs: ApiInitialArgs, initialLocalDb?: LocalDb) {
  return initNadwa(_onUpdate as any, initialArgs as any, initialLocalDb as any);
}

export function callApi<T extends keyof Methods>(fnName: T, ...args: MethodArgs<T>): MethodResponse<T> {
  return callNadwaApi(fnName as string, ...args) as unknown as MethodResponse<T>;
}
```

`cancelApiProgress` stays as it is.

## 1b. Boot-time auth (slice 2)

The app reads its cached global state before `initApi` runs, so an `authorizationStateReady`
emitted from the provider arrives too late and the first render is still the Telegram login
screen. `src/api/nadwa/boot.ts` fixes that on the main thread: it probes `/api/session`,
writes `authorizationStateReady` into the cached global state, and reloads once per tab. The
reload is what makes the patched cache take effect.

Wire it as the first import in `src/index.tsx`, before anything from the app loads:

```ts
import { seedAuthCache } from './api/nadwa/boot';

seedAuthCache();
```

## 2. What slice 1 covers

| Flow | Method | Our API |
| --- | --- | --- |
| sign in | `initApi` + `fetchCurrentUser` | `GET /api/session` |
| chat list | `fetchChats` | `GET /api/groups` |
| one chat's messages | `fetchMessages` | `GET /api/groups/:id/messages` |
| send | `sendMessage` | `POST /api/groups/:id/messages` |

Anything else the shared chrome calls answers `undefined` instead of throwing, so a stray
call cannot take the app down.

## 3. What still has to happen before the screen is right

- **Id mapping.** The provider names our ids `chat<id>` and `user<id>` because the app's
  helpers parse ids by prefix. Anywhere the app needs the raw id back, it must be stripped;
  `fetchMessages` and `sendMessage` already do that.
- **Chat type.** Every Nadwa group is built as `chatTypePrivate` so the app renders a title
  and an avatar without channel machinery. If the list looks wrong, this is the first knob.
- **Cut screens.** The app's router still mounts everything it normally mounts. The next
  patch deletes the screens outside the four flows (settings, folders, stories, calls,
  wallet, gifts, search tabs) so their boot-time calls never happen.
- **Sign-in.** There is no Telegram auth screen in our flow. The way in is the one-click
  link the backend already serves (`/l/<token>`), which sets the session cookie and lands
  on the app. `initApi` treats "no session" as "not authorized" and the app will show its
  auth screen, which slice 1 does not implement.

## 4. Not in this slice

Messages paging by cursor, media, reactions, edits, deletes, typing, read receipts,
updates beyond the local echo on send, and any polling. Slice 2 adds polling and paging.
