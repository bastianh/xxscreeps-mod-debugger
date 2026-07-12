import type { Manifest } from 'xxscreeps/config/mods.js';

// The manifest tells the xxscreeps host what this mod contributes. For each name
// in `provides`, the host loads the built sibling module of the same name
// (e.g. 'driver' -> dist/driver.js).
//
//   • config  — registers the `debugger` config block + schema.
//   • driver  — runs in the runner thread: turns on the v8 inspector for every
//               isolate and relays Chrome DevTools Protocol messages between the
//               per-user InspectorSession and the backend.
//   • backend — serves the DevTools WebSocket endpoint plus the /json discovery
//               endpoints on the existing backend server.
export const manifest: Manifest = {
	provides: [ 'config', 'driver', 'backend' ],
};
