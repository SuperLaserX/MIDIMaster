// The Boss GX-700 editor against the unit's own OS (1.10, and 1.09) run in an emulator (tools/boss/gx700): the check that stands
// in for a hardware check. Skipped without the image or the tools (not in git). node tools/boss/gx700/check_gx700.mjs runs the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/boss/gx700/board.mjs', import.meta.url);
const load = async (t) => { if (existsSync(TOOLS) && (await import(TOOLS.href)).haveImage()) return import('../tools/boss/gx700/check_gx700.mjs'); t.skip('firmware or tools not present'); return null; };
const part = (name, what, more = () => {}) => test(`GX-700: ${what}`, { timeout: 600000 }, async (t) => { const c = await load(t); if (!c) return; const r = c[name](name === 'patches' ? { some: 40 } : undefined); assert.deepEqual(r.bad, []); more(r); });

part('patches', 'patches of the unit and random ones are played as sent', (r) => assert.deepEqual([r.read, r.random], [40, 40]));
part('live', 'every setting changed live is what the unit then holds', (r) => assert.ok(r.changes > 750));
part('scale', 'harmonist intervals and scales are the unit\'s own');
part('store', 'stores and system settings: only with MIDI BULK LOAD shown', (r) => assert.equal(r.stored, 31));
part('cut', 'a message cut off does not cost the next one; notes do nothing');
