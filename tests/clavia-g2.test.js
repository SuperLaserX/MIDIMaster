// Nord Modular G2: files, plain copies, SysEx, translator and the kit, without a unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/clavia-g2-format.js';
import * as D from '../js/devices/defs/clavia-g2-data.js';
import * as S from '../js/devices/defs/clavia-g2-sysex.js';
import * as K from '../js/devices/defs/clavia-g2-kit.js';
import * as Lib from '../js/devices/defs/clavia-g2-library.js';
import { MODULES, SETTINGS } from '../js/devices/defs/clavia-g2-modules.js';
import { valueTexts, settingTexts } from '../js/devices/defs/clavia-g2-texts.js';
import { demoPatch } from '../js/devices/defs/clavia-g2-sim.js';
import def from '../js/devices/defs/clavia-nord-modular-g2.js';

const list = (a) => Array.from(a);
export function everyModule(area = F.VOICE, from = 0, count = 60) {
  const p = F.emptyPatch('Every module'); Object.keys(MODULES).slice(from, from + count).forEach((t, i) => p.areas[area].modules.push(F.newModule(Number(t), i + 1, i % 8, Math.floor(i / 8) * 12, `M ${t}`))); return p;
}

test('every value of every module and setting has its text', () => {
  let n = 0; for (const [t, M] of Object.entries(MODULES)) { for (let i = 0; i < M.params.length + M.modes.length; i++) { const max = K.maxOf(Number(t), i), x = valueTexts(Number(t), i, []); for (let v = 0; v <= max; v++) { assert.ok(typeof x[v] === 'string' && x[v].length, `${M.name} ${K.labelOf(Number(t), i)} ${v}`); n++; } } }
  SETTINGS.forEach((g, i) => g.params.forEach(([l, max], k) => { for (let v = 0; v <= max; v++) assert.ok(settingTexts(i, k)[v], `${g.name} ${l} ${v}`); })); assert.ok(n > 50000, String(n)); assert.equal(Object.keys(MODULES).length, 171);
});
test('every value of a module is on the page once', () => { for (const [t, M] of Object.entries(MODULES)) { const seen = K.fieldsOf(Number(t)).flatMap((f) => f.params).sort((a, b) => a - b); const want = Array.from({ length: M.params.length + M.modes.length }, (_, i) => i).filter((i) => K.maxOf(Number(t), i) > 0); assert.deepEqual(seen, want, M.name); } });
test('patches go through a file and back byte for byte, also with every module', () => {
  for (const p of [F.emptyPatch('Empty'), demoPatch(1), everyModule(), everyModule(F.FX, 60, 60), everyModule(F.VOICE, 120)]) {
    p.text = 'A note\r\non two lines'; const a = F.toFile(p), { patch } = F.fromFile(a, 'x.pch2'); assert.deepEqual(list(F.toFile(patch)), list(a)); patch.from = null; assert.deepEqual(list(F.toFile(patch)), list(a)); assert.equal(patch.text, p.text);
  }
});
test('a damaged or foreign file is refused', () => { const a = F.toFile(demoPatch(0)); const b = Uint8Array.from(a); b[200] ^= 4; assert.throws(() => F.fromFile(b), /checksum/); assert.throws(() => F.fromFile(Uint8Array.from([1, 2, 3])), /not a Nord Modular G2 file/); assert.throws(() => F.fromFile(a.slice(0, 150))); });
test('performances go through a file, a SysEx dump and the plain copy', () => {
  const q = F.emptyPerf('Together'), ps = [0, 1, 2, 3].map(demoPatch); q.tempo = 97; q.slots[2].low = 40; q.knobs[7] = { area: 1, module: 3, param: 2, led: 0, slot: 2 };
  const file = F.perfToFile(q, ps), x = F.fromFile(file, 'Together'); assert.deepEqual(list(F.perfToFile(x.perf, x.patches)), list(file)); assert.equal(x.perf.slots[1].name, ps[1].name);
  const d = D.packPerf(q, ps), y = D.unpackPerf(d); assert.deepEqual(list(D.packPerf(y.perf, y.patches)), list(d)); assert.deepEqual(y.perf.knobs[7], q.knobs[7]);
  const [z] = S.undump(S.perfDump(q, ps).map(list)); assert.deepEqual(list(D.packPerf(z.perf, z.patches)), list(d));
});
test('SysEx: 7-bit, at most 512 bytes a message, a lost or damaged part gives nothing', () => {
  const p = everyModule(), m = S.patchDump(p, 2); assert.ok(m.length > 5 && m.every((x) => x.length <= 512 && list(x).slice(1, -1).every((b) => b < 128)));
  const [x] = S.undump(m); assert.equal(x.slot, 2); assert.deepEqual(list(D.packPatch(x.patch)), list(D.packPatch(p))); assert.equal(S.undump(m.filter((_, i) => i !== 2)).length, 0); const bad = m.map((q) => Uint8Array.from(q)); bad[1][60] ^= 1; assert.equal(S.undump(bad).length, 0);
});
test('the plain copy keeps a patch, and its front changes it', () => {
  const p = demoPatch(1), d = D.packPatch(p); assert.deepEqual(list(D.packPatch(D.unpackPatch(d))), list(d)); const e = Uint8Array.from(d); e[D.settingPlace(3, 1)] = 11; e[D.FRONT.voices] = 5; const q = D.unpackPatch(e);
  assert.equal(q.settings[3][0][1], 11); assert.equal(q.settings[3][1][1], p.settings[3][1][1]); assert.equal(q.head.voices, 5); e[D.FRONT.variation] = 3; assert.equal(D.unpackPatch(e).head.variation, 3);
});
test('modules that get an audio signal run at audio rate, and their cables are red', () => {
  const p = F.emptyPatch(), A = p.areas[F.VOICE]; A.modules.push(F.newModule(97, 1, 0, 0, 'Osc'), F.newModule(194, 2, 0, 5, 'Mix'), F.newModule(26, 3, 0, 9, 'LFO'), F.newModule(194, 4, 1, 0, 'Mix 2')); const c = (from, to, toPin) => ({ color: 1, from, fromPin: 0, fromOut: 1, to, toPin });
  A.cables.push(c(1, 2, 0), c(3, 4, 0)); K.rates(A); assert.deepEqual(A.modules.map((m) => m.uprate), [0, 1, 0, 0]); assert.deepEqual(A.cables.map((x) => x.color), [0, 1]); A.cables.push(c(2, 4, 1)); K.rates(A); assert.deepEqual(A.modules.map((m) => m.uprate), [0, 1, 0, 1]);
});
test('knobs, controllers and morphs of a removed module go', () => { const p = demoPatch(0), t = p.knobs[0]; p.areas[t.area].modules = p.areas[t.area].modules.filter((m) => m.index !== t.module); K.sweep(p); assert.equal(p.knobs.filter(Boolean).length, 0); assert.deepEqual(p.controls.map((c) => c.cc), [7, 17]); assert.equal(p.morphs.flat().length, 0); });
test('translator: a sound of another device becomes a patch and reads back alike; its own comes back exactly', () => {
  const o = def.objects[0], d = D.packPatch(demoPatch(3)), c = o.toCommon(d); assert.deepEqual(list(o.fromCommon(c, o.init()).data), list(d)); delete c.extra; const back = o.toCommon(o.fromCommon(c, o.init()).data); assert.equal(back.filter.cutoff, c.filter.cutoff); assert.equal(back.osc[0].wave, c.osc[0].wave); assert.deepEqual(back.amp.env, c.amp.env);
});
test('library files: patches, performances and banks', () => {
  const p = demoPatch(0), f = F.toFile(p), b = Lib.pack([{ kind: 0, bank: 3, place: 9, name: 'Stored', data: S.patchBody(p) }, { kind: 2, bank: 0, place: 0, name: '', data: D.initSettings() }]);
  assert.equal(Lib.readFile('My sound.pch2', f)[0].name, 'My sound'); const [x] = Lib.readFile('a.g2bank', b); assert.equal(x.name, 'Stored'); assert.match(x.label, /4:010/); assert.equal(Lib.unpack(b)[1].kind, 2); assert.throws(() => Lib.unpack(b.slice(0, -3)), /cut short/); assert.equal(Lib.readFile('x', Uint8Array.from([0xf0, 1, 0xf7])), null);
});
