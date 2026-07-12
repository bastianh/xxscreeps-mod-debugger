# xxscreeps-mod-debugger

Chrome DevTools debugging for [xxscreeps](https://github.com/laverdet/xxscreeps) player code:
attach a DevTools frontend to the per-user isolated-vm inspector and debug the code that runs
inside the game — breakpoints, stepping, call stacks, live expression evaluation on paused frames.

This is a **dev/private-server feature**: while a user sits at a breakpoint their tick is paused,
and because the processor waits for all runners, the *entire game tick* stalls until you resume.

## How it works

xxscreeps already ships the inspector scaffolding — the `Sandbox` interface exposes
`createInspectorSession()` and the isolated-vm sandbox creates its isolate with
`inspector: true` when the `isolateInspector` hook is registered. This mod wires it up:

- **driver** (runner thread): registers `isolateInspector`, tracks each user's sandbox via
  `sandboxCreated`, and relays Chrome DevTools Protocol messages between the isolate's
  `InspectorSession` and the backend over pub/sub channels. While a session is attached it also
  suspends the per-tick CPU timeout via the `runnerConnector` hook — otherwise a paused
  breakpoint would hit the wall-clock `timedOut` and reset the sandbox.
- **backend**: serves the DevTools WebSocket at `/debugger/:userId/:token`, an authenticated
  `/devtools/url` helper, and optional `chrome://inspect` discovery endpoints
  (`/json/version`, `/json/list`).

```
Chrome DevTools ⇄ WS /debugger/:userId/:token (backend)
      ⇅ pub/sub debugger/${userId} channels
Runner thread ⇄ InspectorSession ⇄ user's isolate
```

## Install

```yaml
# .screepsrc.yaml
mods:
  - xxscreeps/mods/classic
  - xxscreeps/mods/backend/password
  - xxscreeps-mod-debugger

debugger:
  enabled: true

processor:
  # REQUIRED for debugging: a pause longer than this abandons the user's
  # intents and hard-resets their sandbox, killing the debug session.
  intentAbandonTimeout: 2147483647
```

Only `runner.sandbox: isolated` (the default) is supported; `unsafe` and `experimental`
sandboxes have no per-user inspector.

## Usage

1. `GET /devtools/url` with your usual `X-Token` header returns:
   ```json
   {
     "userId": "…",
     "webSocketDebuggerUrl": "ws://host:21025/debugger/<userId>/<token>",
     "devtoolsFrontendUrl": "devtools://devtools/bundled/inspector.html?v8only=true&ws=…"
   }
   ```
2. Open the `devtoolsFrontendUrl` in Chrome (paste into the address bar).
3. Your modules show up in Sources under their module names (`main.js`, `role.harvester`, …).
   Set a breakpoint **inside your `loop()`** — it hits on the next tick.
4. Step, inspect `Game`, evaluate expressions on the paused frame, resume.

The connect token expires after ~120 seconds (it only guards connection establishment;
established sessions live until you disconnect). Fetch a fresh URL if the connect is rejected.

Alternatively set `debugger.discovery: true` and add `localhost:21025` under
chrome://inspect → “Configure…”. Discovery is unauthenticated and only lists users from
`debugger.allowList`, so leave it off on anything but a trusted network.

## Config

| key | default | |
|---|---|---|
| `debugger.enabled` | `false` | Master switch; when off the mod is fully inert. |
| `debugger.allowList` | `[]` | User ids allowed to attach. Empty = every authenticated user may debug **their own** code. |
| `debugger.discovery` | `false` | Expose `/json/version` + `/json/list` for chrome://inspect. |

## Caveats

- **The whole game tick stalls while paused.** That's the point, but don't forget a paused tab
  on a server other people play on.
- **The DevTools "pause" button (`Debugger.pause`) does not work** — isolated-vm does not
  implement pause-on-next-statement. Use breakpoints instead; they bind and hit reliably.
- **Pushing code kills the session** (the sandbox is rebuilt): the WebSocket closes with reason
  `sandbox-reset`. Just reconnect.
- One live session per user; a second DevTools connection displaces the first (`replaced`).
- `Game.cpu.getUsed()` is wall-clock time inside the isolated runtime, so your bucket guards
  will see silly numbers during a paused tick.
- Profiler/HeapProfiler domains may collide with the isolate `memoryLimit` reaper on big
  heaps — snapshots can kill the isolate.

## Development

`xxscreeps` is an optional peer dependency provided by the host server. For type-checking,
clone and build xxscreeps next to this repo (`../xxscreeps`, `pnpm build`); `tsconfig.json`
resolves `xxscreeps/*` against its `dist/`. To run against a locally linked server, symlink the
host package into this mod's `node_modules` so runtime imports resolve:

```
ln -s ../../xxscreeps/packages/xxscreeps node_modules/xxscreeps
```

```
pnpm install
pnpm build
```
