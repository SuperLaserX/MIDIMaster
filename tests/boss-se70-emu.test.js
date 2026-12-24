// The Boss SE-70 editor against the unit's own OS (1.01) run in an emulator (tools/boss/se70): the check that stands in for a
// hardware check. Skipped without the image or the tools (not in git). node tools/boss/se70/check_se70.mjs runs all of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/boss/se70/board.mjs', import.meta.url);
const load = async (t) => { if (existsSync(TOOLS) && (await import(TOOLS.href)).haveImage() && (await import('../tools/boss/se70/lib.mjs')).haveFactory()) return import('../tools/boss/se70/check_se70.mjs'); t.skip('firmware or tools not present'); return null; };
const part = (name, what, least, ...args) => test(`SE-70: ${what}`, { timeout: 900000 }, async (t) => { const c = await load(t); if (!c) return; const r = await c[name](c.boot(), ...args); assert.deepEqual(r.bad, []); assert.ok(r.seen >= least, `${r.seen} checked`); });

part('pages', 'settings sent are read back and shown by the unit with the same names and texts', 200, [0, 11, 15, 16, 17, 25, 38, 42], 3);
part('assigns', 'assigns: targets, ends, sources and modes are the unit\'s', 60, [0, 16, 26]);
part('memory', 'patches are stored on MIDI Bulk Load only, 100 in a row', 100);
part('system', 'system settings and program map are taken, checked and shown', 40);
part('presets', 'presets are read after a program change', 5, [0, 1, 16, 27, 28]);
part('pace', 'fast changes: the last one is held', 100);
