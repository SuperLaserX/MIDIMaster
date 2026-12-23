// The MU50 editor against the unit's own operating system (V1.06) in an H8/300H interpreter, tools/yamaha/mu50_emu.mjs (not
// in git: skipped without it): start values, every parameter, Send all.
// Not a check on hardware. The other parts: yamaha-mu50-emu-modes, -emu-perf, -emu-dump.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/yamaha-mu50.js';
import * as X from '../js/devices/defs/yamaha-mu50-xg.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('mu50_unit.mjs')) && fs.existsSync(file('mu50_check.mjs')) ? await import(file('mu50_unit.mjs').href) : null;
const C = U ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 300000 };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

test('start values, every parameter sent live, Send all and live drum edits: the OS holds what the editor shows', opt, async () => {
  const u = new U.Mu50Unit(def), e = U.editorOver(u, def), rnd = C.random(5);
  const same = (want, got, what, size) => assert.equal(C.differ(want, got, size), '', what);
  const size = { parts: 128, drums: 16 };
  for (const key of ['system', 'effects', 'parts', 'drums']) same(X.INIT[key](), await e.load(key), `start ${key}`, size[key]);
  // live: each message as the editor sends it, each request it adds answered into the editor's data
  const live = (key, p, value) => {
    const d = e.g.objectData[key], v = C.shown(p, d, e.g.ctx);
    writeParam(d, v, value);
    const out = list(obj(key).sendParam(p, readParam(d, v), d, e.g.ctx));
    p.after?.(d, value, e.g.ctx);
    for (const m of out) { if ((m[2] & 0xf0) === 0x20) e.g.objectData[key] = X.applyMessages(key, [u.ask(m)], e.g.objectData[key]).data; else u.send(m); }
  };
  for (const [key, of] of [['system', () => true], ['effects', () => true], ['parts', (p) => [0, 3, 9].includes(p.part)], ['drums', (p) => [13, 36, 91].includes(p.addr[1])]]) {
    for (const p of obj(key).params.filter(of)) { const v = C.shown(p, e.g.objectData[key], e.g.ctx); if (!v.hidden && !v.readOnly) live(key, p, C.valueOf(v, rnd)); }
    const want = Uint8Array.from(e.g.objectData[key]);
    same(want, await e.load(key), `live ${key}`, size[key]);
  }
  // element reserves moved from one part to another: the OS takes none over a sum of 32, also in a bulk
  for (const reserves of [[0, 0, 20, 0, 0, 12], [16, 16], [2, 2, 2, 2, 2, 2, 2, 2, 2, 0, 2, 2, 2, 2, 2, 2]]) {
    const d = Uint8Array.from(e.g.objectData.parts);
    for (let p = 0; p < 16; p++) d[p * 128] = reserves[p] ?? 0;
    u.all(obj('parts').sendAll.build(d, e.g.ctx));
    same(d, await e.load('parts'), 'Send all parts, element reserves', 128);
  }
  for (const key of ['system', 'effects', 'parts', 'drums']) {
    const only = (p) => key !== 'parts' || (!['Element Reserve', 'Part Mode'].includes(p.label) && p.kind !== 'voice');
    const d = C.fill(obj(key).params.filter(only), obj(key).init(), e.g.ctx, rnd);
    if (key === 'system') d[7] = X.MODE.XG;
    u.all(obj(key).sendAll.build(d, e.g.ctx));
    same(d, await e.load(key), `Send all ${key}`, size[key]);
  }
});
