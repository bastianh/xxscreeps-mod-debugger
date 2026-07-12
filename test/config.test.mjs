import test from 'node:test';
import assert from 'node:assert/strict';

// `dist/config.js` is pure (no xxscreeps runtime imports), so it can be loaded
// and asserted on directly. The `pnpm test` script builds before running this.
// Modules that import `xxscreeps/*` (driver/backend/model) need the host server
// to run and aren't unit-testable here.
import { defaults } from '../dist/config.js';

test('config defaults expose a well-formed debugger block', () => {
	assert.ok(defaults.debugger, 'defaults.debugger is defined');
	assert.equal(defaults.debugger.enabled, false, 'disabled by default');
	assert.equal(defaults.debugger.discovery, false, 'discovery off by default');
	assert.deepEqual(defaults.debugger.allowList, []);
});

test('config schema matches the defaults shape', async () => {
	const { default: schema } = await import('../dist/config.schema.json', { with: { type: 'json' } });
	const properties = schema.properties.debugger.properties;
	assert.deepEqual(
		Object.keys(properties).sort(),
		Object.keys(defaults.debugger).sort(),
		'schema keys track defaults keys');
});
