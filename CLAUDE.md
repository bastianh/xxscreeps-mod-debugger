# CLAUDE.md

Guidance for Claude Code when working in a repo generated from this template.

## What this is

An [xxscreeps](https://github.com/laverdet/xxscreeps) server mod: an npm package
with `"xxscreeps": true` and a `manifest` export. The host server loads it by
package name (or absolute path) from the user's `.screepsrc.yaml` `mods:` list.

## Commands

```sh
pnpm build      # tsc --build -> dist/, then copies config.schema.json into dist/
pnpm watch      # incremental rebuild on change
pnpm clean      # tsc --build --clean
pnpm test       # pnpm build + node:test (test/**/*.test.mjs)
pnpm changeset  # record a version bump / changelog entry
```

`tsc --build` plus the `node:test` suite are the checks. No linter is configured.

## How a mod works

- `src/index.ts` exports `manifest = { provides, dependencies? }`.
- For each name in `provides`, the host imports the built sibling module
  (`backend` → `dist/backend.js`, `main` → `dist/main.js`, …). Valid providers:
  `backend`, `config`, `constants`, `driver`, `game`, `main`, `processor`,
  `schema`, `storage`, `test`.
- `config` is special: its module must export `defaults` (and optionally
  `initializationDefaults`), and a `config.schema.json` must sit next to the
  built `config.js` — the build copies it into `dist/`. Keep the schema in sync
  with `defaults`.
- Every other provider is a **side-effect module**: it registers hooks at import
  time. `backend.ts` uses `hooks.register('route' | 'middleware' | 'version' |
  'backendReady' | …, …)`; `main.ts` registers shard initializers, notification
  transports, etc.

## xxscreeps dependency & types

`xxscreeps` is an **optional peer dependency**, provided by the host at runtime —
never install it. Types resolve via the ambient shim `src/xxscreeps-shim.d.ts`
(`declare module 'xxscreeps/*'` → `any`), so builds work without a checkout.
`.npmrc` sets `auto-install-peers=false` so the peer is never pulled in.

For precise types, a sibling `../xxscreeps` checkout plus the `paths` mapping in
`tsconfig.json` overrides the shim. Because of the shim, `tsc` only strictly
checks the mod's own code — xxscreeps APIs are `any` unless the sibling checkout
is enabled. Prefer enabling it when doing non-trivial work against xxscreeps
internals.

## Releasing

Automated via changesets (`.github/workflows/release.yml`): pending changesets →
"Version Packages" PR → on merge, publish to npm + tag. Publishing uses npm
**trusted publishing (OIDC)** — no `NPM_TOKEN` secret. The workflow requests
`id-token: write` and runs on Node 24 (npm ≥ 11.5.1); a trusted publisher must be
configured once in the package's npm settings (repo + `release.yml`), and the
package must already exist (bootstrap the first publish manually). See README.
CI (`ci.yml`) runs `pnpm test` on pushes/PRs. Any code change intended to ship
should come with a `pnpm changeset`.
