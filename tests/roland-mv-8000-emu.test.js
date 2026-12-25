// The MV-8000 and MV-8800 editors against the units' own operating systems, in an emulator (tools/roland/mv8000): every value of a
// patch, the patch file both ways, older files, the controllers of a part. Skipped where the images are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as P from '../js/devices/defs/roland-mv8000-patch.js';
import { COMMON, PARTIAL, LAYER, UNKNOWN } from '../js/devices/defs/roland-mv8000-data.js';
import { readFile, writeFile, makeSample, Sample } from '../js/devices/defs/roland-mv8000-file.js';
import def from '../js/devices/defs/roland-mv-8000.js';
import { demoFile } from '../js/devices/defs/roland-mv8000-demo.js';

const at = (f) => new URL(`../tools/roland/mv8000/${f}`, import.meta.url), here = fs.existsSync(at('files.mjs')) && ['mv8000', 'mv8800'].every((x) => fs.existsSync(new URL(`../re/roland/mv8000/${x}.bin`, import.meta.url)));
const { machine } = here ? await import(at('mv.mjs')) : {}, F = here ? await import(at('files.mjs')) : {}, skip = here ? false : 'the operating systems are not here', MODELS = ['mv8000', 'mv8800'];
const open = (id) => { const m = machine(id); m.limit = 3e8; return m; };

/** The numbers of the values in the operating systems. */
const run = (from, names) => Object.fromEntries(names.split(' ').map((k, i) => [k, from + i]));
const ID = {
  common: { ...run(116, 'cat level pan priority'), ...run(122, 'coarse fine feel mono legato retrig porta portaMode portaType portaStart portaTime cutoff reso attack release velo smtBy smtSens cc bendUp bendDown bendCutoff bendLevel aftPitch aftCutoff aftLevel aftRate aftLfoPitch aftLfoFilter aftLfoAmp modRate modLfoPitch modLfoFilter modLfoAmp ctlPitch ctlCutoff ctlLevel ctlRate ctlLfoPitch ctlLfoFilter ctlLfoAmp') },
  partial: { ...run(177, 'cat level pan out dry cho rev coarse fine smtVelo assign group oneShot'), ...run(366, 'fType cutoff reso fCurve fSens fSensA fSensR fSensDepth fL1 fL2 fL3 fL4'), fT1: 379, fT2: 381, fT3: 383, ...run(385, 'fT4 fDepth pDepth fKey fTimeKF fCutKF aCurve aSens aSensA aSensR'), ...run(396, 'aL1 aL2 aL3'), aT1: 400, aT2: 402, aT3: 404, ...run(406, 'aT4 aKey aTimeKF aLevelKF lWave'), ...run(412, 'lRate lDetune lSync lDelay lDelayKF lPitch lFilter lAmp lPan') },
  layer: { ...run(193, 'smp on stereo kf level pan coarse fine low lowFade high highFade'), start: 212, startFine: 213, loop: 221, loopFine: 222, end: 230, endFine: 231, mode: 232, tune: 233 },
};
const SHIFT = { mv8000: 0, mv8800: 41 }; // the MV-8800 has 41 other values before them
let seed = 9; const rnd = (a, b) => { seed = (seed * 48271) % 2147483647; return a + (seed % (b - a + 1)); };
/** A patch with every value at random, through the setters of the page. */
function randomPatch(sample = () => 0) {
  const d = P.init(), pick = ([, , , lo, hi]) => rnd(lo, Math.min(hi, lo + 2 ** 30)); P.setName(d, `Patch ${rnd(1, 999)}`);
  for (const [k, f] of Object.entries(COMMON)) P.setCommon(d, k, pick(f));
  for (let n = 0; n < P.PARTIALS; n++) { P.setPartialName(d, n, `Part_${n}`); for (const [k, f] of Object.entries(PARTIAL)) P.setPartial(d, n, k, pick(f)); for (let l = 0; l < P.LAYERS; l++) for (const [k, f] of Object.entries(LAYER)) P.setLayer(d, n, l, k, k === 'smp' ? sample() : pick(f)); }
  for (let key = 21; key < 117; key++) P.setKeyPartial(d, key, rnd(-1, 95)); return d;
}

for (const id of MODELS) test(`${id}: a new patch, and every value both ways`, { skip }, () => {
  const m = open(id), A = F.ADDR[id]; assert.equal(Buffer.compare(Buffer.from(P.init()), F.initPatch(m)), 0);
  const d = randomPatch(() => rnd(0, 9999)), at0 = m.alloc(P.PATCH); m.put(at0, d); let n = 0;
  const spots = [['common', at0, 0, (k) => P.common(d, k), (b, k) => P.common(b, k), COMMON]];
  for (const p of [0, 1, 47, 95]) { spots.push(['partial', at0 + 140 + 163 * p, 0, (k) => P.partial(d, p, k), (b, k) => P.partial(b, p, k), PARTIAL]); for (let l = 0; l < 4; l++) spots.push(['layer', at0 + 140 + 163 * p, 44 * l, (k) => P.layer(d, p, l, k), (b, k) => P.layer(b, p, l, k), LAYER]); }
  for (const [kind, ptr, more, ours, other, T] of spots) for (const [k, f] of Object.entries(T)) {
    const no = ID[kind][k] + more + SHIFT[id]; assert.ok(no, k); assert.equal(m.call(A.get, ptr, no), ours(k), `${kind} ${k}`);
    for (const v of [f[3], f[4], f[5]]) { m.call(A.set, ptr, no, v); assert.equal(other(m.get(at0, P.PATCH), k), v, `${kind} ${k} ${v}`); n++; m.put(at0, d); } // (its write of a point also clears the bit before it)
  }
  assert.ok(n > 1500, String(n));
  // the values that nobody reads: the lists of the unit have them, the page keeps them
  assert.deepEqual([[120, 0, UNKNOWN.common[0]], [121, 0, UNKNOWN.common[1]]].map(([no, x, [bit, bits]]) => { m.call(A.set, at0, no + SHIFT[id], 1); const v = P.readBits(m.get(at0, 44), bit, bits); m.call(A.set, at0, no + SHIFT[id], x); return v; }), [5, 1]);
});

/** The unit's 52 bytes of a sample. */
const info = (s) => { const b = Buffer.alloc(52); Buffer.from(s.record).copy(b); return b; };
const words = (s) => { const c = s.channels().map((x) => { const b = Buffer.alloc(2 * x.length); x.forEach((v, i) => b.writeInt16BE(v, 2 * i)); return b; }); return { number: s.number, info: info(s), left: c[0], right: c[1] }; };
const wave = (n, k) => Int16Array.from({ length: n }, (_, i) => ((i * k) % 60000) - 30000);

for (const id of MODELS) test(`${id}: writes the bytes that we write, and reads our files`, { skip }, () => {
  const m = open(id), samples = [makeSample(3, 'Mono (1)', { pcm: [wave(301, 77)], loop: { start: 20, end: 250 } }), makeSample(7, 'Stereo', { pcm: [wave(40000, 31), wave(40000, 57)], loop: null })]; samples[0].key = 48; samples[0].category = 40; samples[1].bpm = 98.76;
  const d = randomPatch(() => [0, 3, 7, 12][rnd(0, 3)]), ours = writeFile({ patch: d, part: 2, samples }), theirs = F.saveFile(m, { patch: Buffer.from(d), number: 2, samples: samples.map(words) });
  assert.equal(theirs.result, 1); assert.equal(Buffer.compare(theirs.bytes, Buffer.from(ours)), 0);
  const got = F.loadFile(m, Buffer.from(ours)); assert.equal(got.result, 1); assert.equal(got.read, ours.length); assert.equal(got.samples.length, 2);
  samples.forEach((s, i) => { assert.equal(Buffer.compare(got.samples[i].info.subarray(0, 30), Buffer.from(s.record)), 0); assert.equal(got.samples[i].data.length, s.data.length); });
  // the unit gives the samples new numbers; 12 is not in the file and becomes None
  const back = Uint8Array.from(got.patch); for (let n = 0; n < 96; n++) for (let l = 0; l < 4; l++) { assert.equal(P.layer(back, n, l, 'smp'), { 0: 0, 3: 1, 7: 2, 12: 0 }[P.layer(d, n, l, 'smp')]); P.setLayer(back, n, l, 'smp', P.layer(d, n, l, 'smp')); } assert.deepEqual(back, d);
  const x = readFile(ours); assert.deepEqual(x.patch, d); assert.equal(x.part, 2); assert.deepEqual(x.samples.map((s) => [s.number, s.name, s.frames, s.bpm]), [[3, 'Mono (1)', 301, 120], [7, 'Stereo', 40000, 98.76]]);
  const demo = demoFile(); assert.equal(F.loadFile(m, Buffer.from(writeFile({ patch: demo.patch, samples: demo.samples }))).samples.length, 4);
});

/** A file with other versions of its parts. */
function older(file, { patch = 3, sample = 2 }) {
  const b = Buffer.from(file), put = (from, v) => b.writeUInt32BE(v, from + 8); put(b.indexOf('PRM ', 0, 'latin1'), patch); const s = b.indexOf('PRM ', b.indexOf('SMPL', 0, 'latin1'), 'latin1');
  if (sample) { put(s, sample); return b; }
  const r = b.subarray(s + 16, s + 46), old = Buffer.concat([r.subarray(12, 24), r.subarray(28, 30), r.subarray(0, 12), r.subarray(24, 28), Buffer.alloc(18)]), out = Buffer.concat([b.subarray(0, s + 16), old, b.subarray(s + 46)]);
  out.writeUInt32BE(56, s + 4); out.writeUInt32BE(0, s + 8); const l = out.indexOf('SMPL', 0, 'latin1'); out.writeUInt32BE(out.readUInt32BE(l + 4) + 18, l + 4); out.writeUInt32BE(out.length - 8, 4); return out;
}
for (const id of MODELS) test(`${id}: takes older files as we do`, { skip }, () => {
  const m = open(id), s = makeSample(4, 'Old', { pcm: [wave(100, 3)], loop: { start: 9, end: 60 } }), same = (b) => {
    const ours = readFile(new Uint8Array(b)), theirs = F.loadFile(m, b); assert.equal(theirs.result, 1); assert.equal(Buffer.compare(theirs.samples[0].info.subarray(0, 30), Buffer.from(ours.samples[0].record)), 0);
    for (let n = 0; n < 96; n++) for (let l = 0; l < 4; l++) if (P.layer(ours.patch, n, l, 'smp') === 4) P.setLayer(ours.patch, n, l, 'smp', 1); const i = theirs.patch.findIndex((v, k) => v !== ours.patch[k]); assert.equal(i, -1); return ours;
  };
  const d = randomPatch(() => [0, 4, 9999][rnd(0, 2)]); P.setCommon(d, 'aftLfoPitch', 35); P.setCommon(d, 'modLfoPitch', 30);
  const now = same(older(writeFile({ patch: d, samples: [s] }), { patch: 2 })); assert.equal(P.common(now.patch, 'aftLfoPitch'), 10);
  P.setCommon(d, 'aftLfoPitch', 34); assert.equal(P.common(same(older(writeFile({ patch: d, samples: [s] }), { patch: 2 })).patch, 'aftLfoPitch'), 34);
  for (let n = 0; n < 96; n++) for (let l = 0; l < 4; l++) P.setLayer(d, n, l, 'smp', 4); const f = writeFile({ patch: d, samples: [s] });
  assert.deepEqual(same(older(f, { sample: 1 })).samples.map((x) => [x.start, x.loop, x.end]), [[0, 0, 98]]); assert.deepEqual(same(older(f, { sample: 0 })).samples.map((x) => [x.name, x.loop, x.end, x.key, x.bpm]), [['Old', 9, 60, 60, 120]]); assert.ok(new Sample(1, new Uint8Array(30), new Uint8Array(0)));
});

for (const id of ['mv8000']) test(`${id}: the controllers of the Control page`, { skip }, () => {
  const m = open(id), A = F.ADDR[id], got = []; m.hook(A.setPatch, (_, r) => { got.push([r[6], r[5] | 0]); return 1; }); m.hook(A.setPart, (_, r) => { got.push([r[6], r[5] | 0]); return 1; });
  const play = (cc, v) => { got.length = 0; const h = m.mark(), o = m.alloc(65536); m.call(A.control, o, cc, v); m.release(h); return got[0]; }, { T } = def._test, C = def.objects.find((o) => o.key === 'control'), d = T.init();
  const WHERE = { volume: 90, pan: 91, chorus: 95, reverb: 96, cutoff: ID.common.cutoff, reso: ID.common.reso, attack: ID.common.attack, release: ID.common.release, porta: ID.common.porta, time: ID.common.portaTime, legato: ID.common.legato };
  for (const [k, no] of Object.entries(WHERE)) { const p = T.by.get(k), all = p.options ? [0, 1] : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i); for (const v of all) { d.set(T.init()); d[p.offset] = v + (p.bias || 0); const [, cc, x] = C.sendParam(p, v, d, { channel: 0 }); assert.deepEqual(play(cc, x), [no, v], `${k} ${v}`); } }
  assert.deepEqual(play(126, 1), [ID.common.mono, 1]); assert.deepEqual(play(127, 0), [ID.common.mono, 0]);
});
