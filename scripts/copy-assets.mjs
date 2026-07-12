// Copies config.schema.json next to the compiled config.js in dist/. The host
// imports it via `new URL('config.schema.json', <config.js url>)`, so it must
// live beside the built config module. Run automatically by `pnpm build`.
import { copyFileSync } from 'node:fs';

copyFileSync('config.schema.json', 'dist/config.schema.json');
