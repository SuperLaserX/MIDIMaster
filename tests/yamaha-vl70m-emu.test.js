// The VL70-m editor against the unit's own operating system (V1.11) in an H8/300H interpreter, tools/yamaha/vl70_emu.mjs (not in git:
// skipped without it), with the editor's own pauses. Not a check on hardware. Modes and memories: yamaha-vl70m-emu-mem.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-vl70m.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('vl70_unit.mjs')) && fs.existsSync(file('mu50_check.mjs')) ? await import(file('vl70_unit.mjs').href) : null;
const C = U ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 600000 };
const { F } = T;
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
/** Values an effect type has no parameter for: the OS keeps what was there or 0. */
const used = (d) => { const e = Uint8Array.from(d); for (const p of F.VOICE_PARAMS) if (/^(reverb|chorus|variation|insert1)P\d+$/.test(p.key) && p.dynamic(d, {}).hidden) e.fill(0, p.offset, p.offset + p.size); return e; };
const same = (want, got, what) => assert.equal(C.differ(used(want), used(got)), '', what);
const slow = (p) => p.kind === 'voice' || p.kind === 'element'; // they load a voice

for (const mode of [F.VOICE, F.VLXG]) {
  test(`VL70-m ${mode ? 'VL-XG' : 'VOICE'}: start values, every parameter sent live, Send all`, opt, async () => {
    const u = new U.Vl70Unit(def), e = U.editorOver(u, def), rnd = C.random(11 + mode);
    e.g.client.s.timeout = 2500;
    if (mode) u.send(F.modeMsg({}, mode));
    const sys = await e.load('system');
    assert.equal(sys[F.MODE_AT], mode);
    if (!mode) assert.deepEqual(sys, F.systemInit());
    const live = (key, p) => {
      const d = e.g.objectData[key], v = C.shown(p, d, e.g.ctx);
      if (v.hidden || v.readOnly) return;
      const value = C.valueOf(v, rnd);
      writeParam(d, v, value);
      for (const m of list(obj(key).sendParam(p, readParam(d, v), d, e.g.ctx))) u.send(m, e.g.ctx);
      p.after?.(d, value, e.g.ctx);
    };
    for (const p of obj('system').params) live('system', p);
    const s1 = Uint8Array.from(e.g.objectData.system);
    assert.deepEqual(await e.load('system'), s1, 'live system');
    const v0 = await e.load('voice');
    if (mode) { const i = F.voiceInit(); i.set(v0.subarray(F.NAME, F.PARTIAL), F.NAME); i.set([0, 0, 0], F.PART + 1); i[F.PART + 0x70] = 62; assert.equal(C.differ(i.subarray(0, F.PART9 + 0x17), used(v0).subarray(0, F.PART9 + 0x17)), '', 'start voice'); }
    // the element's parameters: every eighth here, all of them with Send all below
    for (const [i, p] of obj('voice').params.entries()) if (!slow(p) && (p.kind !== 'vl' || i % 8 === 3)) live('voice', p);
    const v1 = Uint8Array.from(e.g.objectData.voice);
    same(v1, await e.load('voice'), 'live voice');
    for (let n = 0; n < 2; n++) {
      const d = C.fill(obj('voice').params.filter((p) => !slow(p)), Uint8Array.from(v0), e.g.ctx, rnd);
      if (!mode) { F.setName(d, 'Test 123'); d.set([1, 20], F.PART9 + 0x1b); d.set([33, 1, 5], F.PART + 1); }
      F.setVlName(d, 'Random VL', F.ELEMENT);
      u.all(obj('voice').sendAll.build(d, e.g.ctx), e.g.ctx);
      same(d, await e.load('voice'), `Send all ${n}`);
    }
    u.all(obj('system').sendAll.build(F.systemInit(), e.g.ctx), e.g.ctx);
    const s2 = await e.load('system');
    assert.deepEqual(s2.slice(0, 24), F.systemInit().slice(0, 24), 'Send all system');
  });
}
