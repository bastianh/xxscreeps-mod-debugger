// Shared between the driver (runner thread) and backend providers: the pub/sub
// relay protocol that carries Chrome DevTools Protocol traffic between the
// DevTools WebSocket (terminated in the backend) and the isolated-vm
// InspectorSession (owned by the runner thread that hosts the user's isolate).
//
// CDP payloads stay opaque JSON *strings* — they are produced and consumed by
// v8/DevTools and never inspected here. `sessionId` is minted by the backend
// per WebSocket connection; the runner enforces one live session per user, so
// a newer `connect` displaces the previous session (which is told `closed`).
import type { Shard } from 'xxscreeps/engine/db/index.js';
import { Channel } from 'xxscreeps/engine/db/channel.js';

/** Messages from the backend to the runner that owns the user's sandbox. */
export type RunnerBoundMessage =
	{ type: 'connect'; sessionId: string } |
	{ type: 'message'; sessionId: string; payload: string } |
	{ type: 'disconnect'; sessionId: string };

/** Messages from the runner back to the DevTools WebSocket in the backend. */
export type ClientBoundMessage =
	{ type: 'connected'; sessionId: string } |
	{ type: 'unsupported'; sessionId: string; reason: string } |
	{ type: 'closed'; sessionId: string; reason: string } |
	{ type: 'message'; sessionId: string; payload: string };

export function getDebuggerChannel(shard: Shard, userId: string) {
	return new Channel<RunnerBoundMessage>(shard.pubsub, `debugger/${userId}`);
}

export function getDebuggerClientChannel(shard: Shard, userId: string) {
	return new Channel<ClientBoundMessage>(shard.pubsub, `debugger/${userId}/client`);
}
