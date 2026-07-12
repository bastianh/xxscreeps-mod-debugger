// `driver` provider — loaded in every thread that creates sandboxes; the relay
// below only becomes active inside the runner service, which is the thread that
// owns each user's `PlayerInstance` and isolate.
//
// Three existing host hooks do all the work:
//   • `isolateInspector`  — makes the isolated-vm sandbox create its isolate and
//     context with `inspector: true`, so a v8 inspector agent exists per user.
//   • `sandboxCreated`    — hands us the freshly created sandbox so we can pair
//     it with the user's relay state and clean up sessions before disposal.
//   • `runnerConnector`   — per-PlayerInstance lifecycle anchor: subscribes the
//     relay channel, and suspends the tick CPU timeout while a debugger is
//     attached (a paused breakpoint would otherwise hit `timedOut`, which the
//     runner treats as a fatal error and answers with a sandbox reset).
import type { ClientBoundMessage } from './model.js';
import type { Shard } from 'xxscreeps/engine/db/index.js';
import type { Sandbox } from 'xxscreeps/driver/sandbox/index.js';
import { config } from 'xxscreeps/config/index.js';
import { hooks as driverHooks } from 'xxscreeps/driver/index.js';
import { hooks as runnerHooks } from 'xxscreeps/engine/runner/index.js';
import { getDebuggerChannel, getDebuggerClientChannel } from './model.js';

// Structural mirror of isolated-vm's `InspectorSession`; the real type lives in
// a package this mod doesn't depend on.
interface InspectorSession {
	dispatchProtocolMessage: (message: string) => void;
	dispose: () => void;
	onNotification: (message: string) => void;
	onResponse: (callId: number, message: string) => void;
}

// Per-user relay state. An entry exists exactly while a `PlayerInstance` for
// that user lives in this runner thread; the sandbox arrives later (it is
// created lazily on the user's first tick) and can be replaced any number of
// times (code push, severe error).
interface Host {
	publish: (message: ClientBoundMessage) => void;
	sandbox?: Sandbox | undefined;
	session?: InspectorSession | undefined;
	sessionId?: string | undefined;
	// `connect` received before the sandbox exists; attach on `sandboxCreated`
	pendingConnect?: string | undefined;
}

const hosts = new Map<string, Host>();

function attach(host: Host, sessionId: string) {
	try {
		const session: InspectorSession = host.sandbox!.createInspectorSession();
		session.onNotification = message => host.publish({ type: 'message', sessionId, payload: message });
		session.onResponse = (callId, message) => host.publish({ type: 'message', sessionId, payload: message });
		host.session = session;
		host.sessionId = sessionId;
		host.publish({ type: 'connected', sessionId });
	} catch (err: any) {
		// `unsafe` / `experimental` sandboxes throw from `createInspectorSession`
		// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
		host.publish({ type: 'unsupported', sessionId, reason: `${err?.message}` });
	}
}

// Dispose any live or pending session and tell its WebSocket why it went away.
function closeSession(host: Host, reason: string) {
	if (host.session) {
		try {
			host.session.dispose();
		} catch {}
		host.publish({ type: 'closed', sessionId: host.sessionId!, reason });
		host.session = host.sessionId = undefined;
	}
	if (host.pendingConnect !== undefined) {
		host.publish({ type: 'closed', sessionId: host.pendingConnect, reason });
		host.pendingConnect = undefined;
	}
}

if (config.debugger?.enabled) {
	// Every isolate gets an inspector agent. Gating per user would need a core
	// change; the cost of an idle agent is small and this whole mod is a
	// dev-server feature.
	driverHooks.register('isolateInspector', true);

	driverHooks.register('sandboxCreated', (sandbox: Sandbox, userId: string) => {
		const host = hosts.get(userId);
		if (!host) {
			return;
		}
		host.sandbox = sandbox;
		// An InspectorSession must be disposed *before* its isolate. The host has
		// no disposal hook, so intercept `dispose` — it is called on code push
		// (`reset`), runner migration, and internal errors.
		const dispose = sandbox.dispose.bind(sandbox);
		sandbox.dispose = () => {
			closeSession(host, 'sandbox-reset');
			if (host.sandbox === sandbox) {
				host.sandbox = undefined;
			}
			return dispose();
		};
		if (host.pendingConnect !== undefined) {
			const sessionId = host.pendingConnect;
			host.pendingConnect = undefined;
			attach(host, sessionId);
		}
	});

	runnerHooks.register('runnerConnector', async (player: { userId: string; shard: Shard }) => {
		const { userId } = player;
		const clientChannel = getDebuggerClientChannel(player.shard, userId);
		const host: Host = { publish: message => void clientChannel.publish(message) };
		hosts.set(userId, host);
		const channel = await getDebuggerChannel(player.shard, userId).subscribe();
		channel.listen(message => {
			switch (message.type) {
				case 'connect':
					// One session per user — a newer DevTools connection wins
					closeSession(host, 'replaced');
					if (host.sandbox) {
						attach(host, message.sessionId);
					} else {
						host.pendingConnect = message.sessionId;
					}
					break;

				case 'message':
					if (host.session && host.sessionId === message.sessionId) {
						try {
							host.session.dispatchProtocolMessage(message.payload);
						} catch {
							// The isolate died underneath the session, e.g. `Game.cpu.halt()`
							closeSession(host, 'session-error');
						}
					}
					break;

				case 'disconnect':
					// Backend-initiated (WebSocket closed); no `closed` echo needed
					if (host.session && host.sessionId === message.sessionId) {
						try {
							host.session.dispose();
						} catch {}
						host.session = host.sessionId = undefined;
					}
					if (host.pendingConnect === message.sessionId) {
						host.pendingConnect = undefined;
					}
					break;

				default:
			}
		});
		return [ () => {
			closeSession(host, 'runner-shutdown');
			hosts.delete(userId);
			channel.disconnect();
		}, {
			refresh(payload: { cpu: { tickLimit: number } }) {
				if (host.session) {
					// Suspend the wall-clock tick timeout while a debugger is attached;
					// a hit breakpoint pauses the tick indefinitely and `timedOut` would
					// reset the sandbox. `Game.cpu.getUsed()` is wall-time inside the
					// isolate, so user bucket logic will see odd numbers while paused.
					payload.cpu.tickLimit = 0x7fffffff;
				}
			},
		} ];
	});
}
