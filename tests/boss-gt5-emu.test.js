// The Boss GT-5 editor against the unit's own OS 1.07 run in an emulator (tools/boss/gt5): the check that stands in for a hardware
// check. Skipped without the image or the tools (not in git). node tools/boss/gt5/check_gt5.mjs runs the same, and every display text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/boss/gt5/board.mjs', import.meta.url);
const load = async (t) => { if (existsSync(TOOLS)) { const b = await import(TOOLS.href); if (b.haveImage() && existsSync(b.BATTERY)) return import('../tools/boss/gt5/check_gt5.mjs'); } t.skip('firmware or tools not present'); return null; };
const part = (name, what, opt, more = () => {}) => test(`GT-5: ${what}`, { timeout: 600000 }, async (t) => { const c = await load(t); if (!c) return; const r = c[name](opt); assert.deepEqual(r.bad, []); more(r); });

part('patches', 'user patches are read and played, presets come by their names', { some: 20, presets: 30 }, (r) => assert.deepEqual([r.read, r.presets], [20, 30]));
part('whole', 'whole patches with pedals and assigns: only with MIDI Bulk Load shown', { some: 4 }, (r) => assert.equal(r.sent, 4));
part('store', 'stores, quick settings, system settings and the program map are what the unit keeps', undefined, (r) => assert.equal(r.stored, 46));
part('texts', 'texts of the display: feedbacker, compressor, overdrive, loop', { only: ['fb', 'cs', 'od', 'lp'] }, (r) => assert.ok(r.compared > 90));
part('cut', 'a message cut off does not cost the next one; values out of range are limited; notes do nothing');
