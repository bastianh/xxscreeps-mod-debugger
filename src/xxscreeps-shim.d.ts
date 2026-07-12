// Ambient fallback for the host-provided `xxscreeps` package.
//
// `xxscreeps` is an *optional peer dependency*: the running server supplies it,
// so it is deliberately not installed here. This mod reaches into xxscreeps
// internals and type-checks against a sibling xxscreeps checkout via the `paths`
// mapping in tsconfig.json — those real declarations take precedence over this
// shim. The wildcard below only catches any `xxscreeps/...` subpath that has no
// declaration in the checkout, so an untyped import degrades to `any` instead of
// failing the build.
declare module 'xxscreeps/*';
