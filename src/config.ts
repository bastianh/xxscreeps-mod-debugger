// `config` provider — contributes the `debugger` config block plus a schema for
// the user's `.screepsrc.yaml`. The host reads the `defaults` export below and
// imports the sibling `config.schema.json` (the build copies it next to the
// compiled config.js in dist/). Keep config.schema.json in sync with this shape.

/** This mod's config block — the `debugger` key in `.screepsrc.yaml`. */
export interface DebuggerConfig {
	debugger?: {
		/**
		 * Master switch. When `false` (the default) the mod is inert: isolates are
		 * created without an inspector agent and every endpoint returns 404.
		 * @default false
		 */
		enabled?: boolean;

		/**
		 * Optional list of user ids that may be debugged. When empty, any
		 * authenticated user may attach a debugger to *their own* code.
		 * @default []
		 */
		allowList?: string[];

		/**
		 * Expose the Chrome DevTools discovery endpoints `/json/version` and
		 * `/json/list` so the server can be added as a network target under
		 * chrome://inspect. These endpoints are unauthenticated and embed
		 * short-lived debug tokens for every allow-listed user, so only enable
		 * this on a trusted network. `/devtools/url` (authenticated) is the
		 * primary way to obtain a DevTools URL.
		 * @default false
		 */
		discovery?: boolean;
	};
}

/** Merged into the host's global `config` object at startup. */
export const defaults = {
	debugger: {
		enabled: false,
		allowList: [],
		discovery: false,
	},
} satisfies DebuggerConfig;

declare module 'xxscreeps/config/config.js' {
	// eslint-disable-next-line @typescript-eslint/no-empty-object-type
	interface Config extends DebuggerConfig {}
}
