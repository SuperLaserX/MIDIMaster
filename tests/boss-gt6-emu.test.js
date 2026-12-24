// The Boss GT-6 editor against the unit's own OS 1.04 run in an emulator (tools/boss/gt6): the check that stands in for a hardware
// check. Skipped without the image or the tools (not in git). node tools/boss/gt6/check_gt6.mjs runs the same in full.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/boss/gt6/board.mjs', import.meta.url);
const load = async (t) => { if (existsSync(TOOLS)) { const b = await import(TOOLS.href); if (b.haveImage() && existsSync(b.BATTERY)) return import('../tools/boss/gt6/check_gt6.mjs'); } t.skip('firmware or tools not present'); return null; };
const part = (name, what, opt, more = () => {}) => test(`GT-6: ${what}`, { timeout: 600000 }, async (t) => { const c = await load(t); if (!c) return; const r = c[name](opt); assert.deepEqual(r.bad, []); more(r); });

part('patches', 'memories are read, inside our ranges and with their names', { some: 14, presets: 20 }, (r) => assert.deepEqual([r.read, r.presets], [14, 20]));
part('whole', 'whole patches are played on every page, at any speed', { some: 2 }, (r) => assert.equal(r.sent, 8));
part('texts', 'texts of the display: wah, overdrive, chorus, noise suppressor and levels', { only: ['wah', 'od', 'ce', 'mst'] }, (r) => assert.ok(r.compared > 90));
part('map', 'the program map leads to its patches');
part('cut', 'a message cut off does not cost the next one; values out of range are limited; notes do nothing');
