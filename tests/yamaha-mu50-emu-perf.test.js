// The MU50 editor against the unit's own operating system (V1.06) in an H8/300H interpreter, tools/yamaha/mu50_emu.mjs (not
// in git: skipped without it): performances.
// Not a check on hardware. The other parts: yamaha-mu50-emu, -emu-modes, -emu-dump.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-mu50.js';
import * as X from '../js/devices/defs/yamaha-mu50-xg.js';
import * as P from '../js/devices/defs/yamaha-mu50-perf.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('mu50_unit.mjs')) && fs.existsSync(file('mu50_check.mjs')) ? await import(file('mu50_unit.mjs').href) : null;
const C = U ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 300000 };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const change = (u, e, mode) => u.onItsClock(() => T.changeModule(e.api('system', { form: async () => ({ mode: String(mode) }) })));

test('performances: read, every parameter, name, Send all, store, play', opt, async () => {
  const u = new U.Mu50Unit(def), e = U.editorOver(u, def), rnd = C.random(5), perf = obj('performance');
  const { PRE } = T, rom = PRE.fw.open(fs.readFileSync(new URL('../re/yamaha/mu/img/mu50_106.bin', import.meta.url))), preset = (n) => P.fromRecord(rom.subarray(n * P.RECORD, (n + 1) * P.RECORD));
  await e.load('system');
  await assert.rejects(e.load('performance'), /PERFORM/);
  await assert.rejects(u.onItsClock(() => perf.slots.fetch(e.api('performance'), 'pre', 5)), /PERFORM/, 'nothing is recalled in another mode');
  await change(u, e, X.MODE.PERFORM);
  await assert.rejects(e.load('parts'), /PERFORM/);
  const d = await e.load('performance');
  assert.equal(C.differ(preset(0), d), '', 'the edit buffer is preset 1');
  for (const p of P.PERF) {
    const v = C.shown(p, d, e.g.ctx);
    if (v.hidden) continue;
    const value = C.valueOf(v, rnd);
    writeParam(d, v, value);
    u.all(list(perf.sendParam(p, readParam(d, v), d, e.g.ctx)));
    p.after?.(d, value, e.g.ctx);
  }
  perf.nameField.set(d, 'MM:Test 1x+z');
  u.all(perf.nameField.send(d, e.g.ctx));
  assert.equal(C.differ(d, await e.load('performance')), '', 'live');
  u.all(perf.sendAll.build(P.demoPreset(17), e.g.ctx));
  assert.equal(C.differ(P.demoPreset(17), await e.load('performance')), '', 'Send all');
  u.all(perf.slots.store('int', 77, e.g.ctx, d));
  const read = await u.onItsClock(() => perf.slots.fetch(e.api('performance'), 'int', 77));
  assert.equal(C.differ(d, read), '', 'stored');
  u.all(perf.slots.recall('int', 77, e.g.ctx));
  u.m.ms(400);
  assert.equal(C.differ(d, await e.load('performance')), '', 'played');
  assert.match(u.show().join(' '), /MM:Test 1x\+z/);
  u.all(perf.slots.recall('pre', 5, e.g.ctx));
  u.m.ms(400);
  assert.ok(u.show().join(' ').includes(P.perfName(preset(5))), u.show().join(' '));
  const ninth = await u.onItsClock(() => perf.slots.fetch(e.api('performance'), 'pre', 9 + 32)); // recalled, read and kept
  assert.equal(C.differ(preset(9), ninth), '', 'preset 10 by the editor'); assert.deepEqual(PRE.kept.get(9), ninth); PRE.kept.clear();
});
