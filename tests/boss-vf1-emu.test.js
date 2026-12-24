// The Boss VF-1 editor against the unit's own OS 1.13 run in an emulator (tools/boss/vf1): the check that stands in for a hardware
// check. Skipped without the image or the tools (not in git). node tools/boss/vf1/check_vf1.mjs runs all of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/boss/vf1/board.mjs', import.meta.url);
const load = async (t) => { if (existsSync(TOOLS) && (await import(TOOLS.href)).haveImage()) return import('../tools/boss/vf1/check_vf1.mjs'); t.skip('firmware or tools not present'); return null; };
const part = (name, what, opt, more = () => {}) => test(`VF-1: ${what}`, { timeout: 600000 }, async (t) => { const c = await load(t); if (!c) return; const r = c[name](opt); assert.deepEqual(r.bad, []); more(r); });

part('patches', 'user patches are read, presets of a firmware file are what its program changes play', { some: 12, presets: 24 }, (r) => assert.deepEqual([r.read, r.presets], [12, 24]));
part('live', 'settings of three algorithms with every kind of effect are what the unit plays', { only: [2, 10, 22] }, (r) => assert.ok(r.changes > 300));
part('whole', 'whole patches of every kind of algorithm on both pages', { each: 1, only: [0, 1, 2, 9, 20, 22, 28] }, (r) => assert.equal(r.sent, 14));
part('store', 'stores and a dump sent back are what the unit keeps when switched off', { count: 8 }, (r) => assert.equal(r.stored, 8));
part('utility', 'utility settings and the program map');
part('cut', 'a message cut off, values out of range, another device ID, notes');
