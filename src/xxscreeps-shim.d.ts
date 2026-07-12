// Ambient fallback types for the host-provided `xxscreeps` package.
//
// `xxscreeps` is an *optional peer dependency*: the running server supplies it,
// so it is deliberately not installed here. These declarations let the mod
// type-check and build (`pnpm build`) with no local xxscreeps checkout — that's
// what CI does.
//
//   • The wildcard below types every `xxscreeps/...` import as `any`.
//   • The explicit blocks give real types to the handful of stable APIs this
//     mod imports *as types* (Manifest, Shard, Channel, Sandbox), so the code
//     compiles under `strict` without a checkout.
//
// For precise types on the rest of the API, clone and build xxscreeps next to
// this repo; the `paths` mapping in tsconfig.json resolves everything else
// against its dist/*.d.ts.
declare module 'xxscreeps/*';

declare module 'xxscreeps/config/mods.js' {
	export type Provide =
		| 'backend' | 'config' | 'constants' | 'driver' | 'game'
		| 'main' | 'processor' | 'schema' | 'storage' | 'test';
	export interface Manifest {
		dependencies?: string[];
		provides: Provide | Provide[] | null;
	}
}

declare module 'xxscreeps/engine/db/index.js' {
	export type Shard = any;
}

declare module 'xxscreeps/engine/db/channel.js' {
	export class Channel<Message = string> {
		constructor(pubsub: unknown, name: string, json?: boolean);
		listen(listener: (message: Message) => void): Promise<() => void>;
		publish(message: Message): Promise<void>;
		subscribe(): Promise<Subscription<Message>>;
	}
	export class Subscription<Message> {
		disconnect(): void;
		listen(listener: (message: Message) => void): () => void;
		publish(message: Message): Promise<void>;
	}
}

declare module 'xxscreeps/driver/sandbox/index.js' {
	export interface Sandbox {
		createInspectorSession: () => any;
		dispose: () => Promise<void> | undefined;
		run: (data: any) => Promise<any>;
	}
}
