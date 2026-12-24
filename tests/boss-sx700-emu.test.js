// The Boss SX-700 editor against the unit's own OS (1.02) run in an emulator (tools/boss/sx700): the check that stands in for a
// hardware check. Skipped without the image or the tools (not in git). node tools/boss/sx700/check_sx700.mjs runs the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/boss/sx700/board.mjs', import.meta.url), WORK = new URL('../re/fx/boss-sx700/work/sx_ctx.json', import.meta.url);
const load = async (t) => { if (existsSync(TOOLS) && existsSync(WORK) && (await import(TOOLS.href)).haveImage()) return import('../tools/boss/sx700/check_sx700.mjs'); t.skip('firmware or tools not present'); return null; };
const part = (name, what, more = () => {}) => test(`SX-700: ${what}`, { timeout: 900000 }, async (t) => { const c = await load(t); if (!c) return; const r = c[name](name === 'patches' ? { some: 32 } : undefined); assert.deepEqual(r.bad, []); more(r); });

part('tables', 'layout, limits and starting values are the unit\'s');
part('texts', 'texts are the unit\'s', (r) => assert.ok(r.compared > 16000));
part('patches', 'patches of the unit and random ones are played as sent', (r) => assert.deepEqual([r.read, r.random], [32, 40]));
part('types', 'types, algorithms, controls, scales and tempos do on the page what they do in the unit');
part('store', 'stores and system settings are kept');
part('cut', 'a message cut off does not cost the next one; notes do nothing');
