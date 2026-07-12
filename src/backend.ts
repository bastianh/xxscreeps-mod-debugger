// `backend` provider — serves the DevTools side of the relay on the existing
// backend HTTP server:
//
//   • GET /debugger/:userId/:token — the WebSocket endpoint a DevTools frontend
//     connects to. The token is a path segment (not a query parameter) because
//     the whole URL is itself passed as the `ws=` query parameter of the
//     DevTools frontend URL, where a `&` would split it.
//   • GET /devtools/url — authenticated; returns ready-to-paste DevTools URLs
//     for the calling user's own sandbox.
//   • GET /json/version + /json(/list) — optional Chrome DevTools discovery
//     endpoints so the server can be added under chrome://inspect → Configure….
//
// CDP traffic is relayed between the WebSocket and the runner thread that owns
// the user's isolate via the pub/sub channels in model.js.
import type { Duplex } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import type { Shard } from 'xxscreeps/engine/db/index.js';
// Type-only: pulls in the `State.userId` module augmentation
import type {} from 'xxscreeps/backend/auth/index.js';
import * as Crypto from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { hooks } from 'xxscreeps/backend/index.js';
import { checkToken, makeToken } from 'xxscreeps/backend/auth/token.js';
import { config } from 'xxscreeps/config/index.js';
import * as User from 'xxscreeps/engine/db/user/index.js';
import { getDebuggerChannel, getDebuggerClientChannel } from './model.js';

// How long to wait for the runner to acknowledge a `connect`. Generous because
// the sandbox is created lazily on the user's first tick after the runner
// adopts them.
const kHandshakeTimeout = 15_000;

const enabled = () => config.debugger?.enabled === true;
const allowedUser = (userId: string) => {
	const allowList = config.debugger?.allowList ?? [];
	return allowList.length === 0 || allowList.includes(userId);
};

async function debugUrls(host: string, userId: string) {
	const token = await makeToken(userId);
	const path = `/debugger/${userId}/${token}`;
	return {
		webSocketDebuggerUrl: `ws://${host}${path}`,
		devtoolsFrontendUrl: `devtools://devtools/bundled/inspector.html?v8only=true&ws=${host}${path}`,
	};
}

const wss = new WebSocketServer({ noServer: true });

async function handleSession(shard: Shard, userId: string, ws: WebSocket) {
	const sessionId = Crypto.randomBytes(8).toString('hex');
	const runnerChannel = getDebuggerChannel(shard, userId);
	const client = await getDebuggerClientChannel(shard, userId).subscribe();
	let attached = false;
	// WebSocket close reasons are limited to 123 bytes
	const closeWith = (code: number, reason: string) => {
		try {
			ws.close(code, reason.slice(0, 120));
		} catch {}
	};
	const handshakeTimer = setTimeout(() => {
		if (!attached) {
			closeWith(1013, 'Runner did not respond. The sandbox is created on the user\'s first tick; does this user own a room?');
		}
	}, kHandshakeTimeout);

	client.listen(message => {
		if (message.sessionId !== sessionId) {
			return;
		}
		switch (message.type) {
			case 'connected': {
				attached = true;
				clearTimeout(handshakeTimer);
				const abandonTimeout = config.processor?.intentAbandonTimeout ?? 5000;
				if (abandonTimeout < 60_000) {
					console.warn(
						`[debugger] User ${userId} attached, but \`processor.intentAbandonTimeout\` is ${abandonTimeout}ms. ` +
						'A breakpoint paused longer than that will get the user "left behind" and hard-reset. ' +
						'Set it very high (e.g. 2147483647) on a debugging server.');
				}
				break;
			}
			case 'unsupported':
				closeWith(1011, `Inspector unavailable: ${message.reason}`);
				break;
			case 'closed':
				closeWith(1001, message.reason);
				break;
			case 'message':
				ws.send(message.payload, () => {});
				break;
			default:
		}
	});
	ws.on('message', data =>
		// eslint-disable-next-line @typescript-eslint/no-base-to-string
		void runnerChannel.publish({ type: 'message', sessionId, payload: data.toString() }));
	ws.on('close', () => {
		clearTimeout(handshakeTimer);
		void runnerChannel.publish({ type: 'disconnect', sessionId });
		client.disconnect();
	});
	ws.on('error', () => {});
	await runnerChannel.publish({ type: 'connect', sessionId });
}

// DevTools WebSocket endpoint. DevTools frontends cannot send headers, so auth
// is a short-lived token in the path, checked against the userId it embeds —
// users can only debug their own code.
hooks.register('route', {
	path: '/debugger/:userId/:token',
	async execute(context: any) {
		if (!enabled()) {
			return;
		}
		const { userId, token } = context.params;
		const tokenValue = await checkToken(token);
		if (tokenValue !== userId || !/^[a-f0-9]+$/.test(userId)) {
			context.status = 403;
			return { error: 'forbidden' };
		}
		if (!allowedUser(userId)) {
			context.status = 403;
			return { error: 'user not allow-listed' };
		}
		if (!context.upgrade) {
			context.status = 426;
			return { error: 'websocket upgrade required' };
		}
		const { shard } = context;
		await context.upgrade((req: IncomingMessage, socket: Duplex, head: Buffer) => {
			wss.handleUpgrade(req, socket, head, ws =>
				void handleSession(shard, userId, ws).catch(err => console.error('[debugger]', err)));
		});
		return true;
	},
});

// Authenticated helper: returns DevTools URLs for the calling user's sandbox.
// Open `devtoolsFrontendUrl` in Chrome, or paste `webSocketDebuggerUrl` into any
// CDP client.
hooks.register('route', {
	path: '/devtools/url',
	async execute(context: any) {
		if (!enabled()) {
			return;
		}
		const { userId } = context.state;
		if (userId == null) {
			context.status = 401;
			return { error: 'unauthorized' };
		}
		if (!allowedUser(userId)) {
			context.status = 403;
			return { error: 'user not allow-listed' };
		}
		return {
			userId,
			...await debugUrls(context.host, userId),
		};
	},
});

// Chrome DevTools discovery protocol, for chrome://inspect → Configure… →
// <host>:<port>. Unauthenticated by design (chrome can't log in), so it only
// lists allow-listed users and is off by default.
const discovery = () => enabled() && config.debugger?.discovery === true;

hooks.register('route', {
	path: '/json/version',
	execute(context: any) {
		if (!discovery()) {
			return;
		}
		// The `node.js/` prefix makes chrome://inspect use its Node frontend
		return {
			'Browser': `node.js/${process.version}`,
			'Protocol-Version': '1.1',
		};
	},
});

for (const path of [ '/json', '/json/list' ]) {
	hooks.register('route', {
		path,
		async execute(context: any) {
			if (!discovery()) {
				return;
			}
			const allowList = config.debugger?.allowList ?? [];
			return Promise.all(allowList.map(async (userId: string) => {
				const username = await context.db.data.hGet(User.infoKey(userId), 'username');
				const urls = await debugUrls(context.host, userId);
				return {
					id: userId,
					type: 'node',
					title: `xxscreeps: ${username ?? userId}`,
					url: 'file://',
					...urls,
				};
			}));
		},
	});
}
