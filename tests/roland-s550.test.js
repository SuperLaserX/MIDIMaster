// Roland S-550 editor (js/devices/defs/roland-s550*.js) with the demo unit: settings, messages, parts, samples as WAV files, disks, S-50
// disks, blocks, library. Against the unit's own program: roland-s550-emu.test.js. All sounds and names here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-s550.js';
import * as C from '../js/devices/defs/roland-s550-common.js';
import * as D from '../js/devices/defs/roland-s550-data.js';
import * as K from '../js/devices/defs/roland-s550-disk.js';
import * as W from '../js/devices/defs/roland-s550-wav.js';
import { readBlock, sendBlock } from '../js/devices/defs/roland-s550-disk-page.js';
import { SAFE, GROUPS, keyMsg } from '../js/devices/defs/roland-s550-panel.js';
import { openFiles } from '../js/core/sample/keep.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';
import { bench, demoUnit, u8 } from './helpers/roland-dj70-bench.js';
import { step } from './helpers/random.js';

const eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
const wav = (name, n, loop = null, rate = 30000, f = (i) => Math.round(9000 * Math.sin(i / 9)) & ~15) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => f(i))], rate, loop)) });
const file = (f) => ({ name: f.name, arrayBuffer: async () => u8(f.bytes).buffer });
const unit = () => { const sim = def.simulate(), x = bench(def, demoUnit(sim), 0); x.sim = sim; return x; };
const list = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]), P = D.REGION.play.at, T = D.REGION.tone.at;

test('S-550: every setting keeps its value and changes no other', () => {
  for (const o of def.objects) {
    const ps = o.params.filter((p) => !p.readOnly); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); const d = o.init(); if (o.key === 'tone') { d[0x0d] = 0; d[0x0f] = 18; }
    const probe = o.key === 'patch' ? ps.filter((p) => p.section !== 'keys' || /^[ab](12|60|120)$/.test(p.key)) : ps;
    for (const p of probe) for (const v of list(p)) { const others = probe.filter((q) => q !== p).map((q) => readParam(d, q)); writeParam(d, p, v); assert.equal(readParam(d, p), p.input ? Math.min(v, D.wordsOf(d) - 1) : v, `${o.key} ${p.key} ${v}`); assert.deepEqual(probe.filter((q) => q !== p).map((q) => readParam(d, q)), others, `${o.key} ${p.key} ${v} changes another`); }
  }
  // no byte of a record is without a setting, a purpose or a place in the list of unused ones
  const used = (params, size, more) => { const s = new Set(more); for (const p of params) for (let k = 0; k < (D.POINTS[p.key] === p.offset ? 3 : 1); k++) s.add(p.offset + k); return D.range(size).filter((i) => !s.has(i)); };
  assert.deepEqual(used(D.PATCH_PARAMS, D.PATCH, [...D.range(12), ...D.SPARE.patch]), []);
  assert.deepEqual(used(D.TONE_PARAMS, D.TONE, [...D.range(8), 9, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x43, 0x49, 0x4a, 0x66, 0x67, 0x68, 0x7b, ...D.SPARE.tone]), []); // (43, 7B: the level of the 8th point, always 0)
});

test('S-550: numbers and names as on the unit', () => {
  assert.deepEqual([0, 7, 8, 15, 16, 31].map((i) => D.numberOf('patch', i)), ['I11', 'I18', 'I21', 'I28', 'II11', 'II28']); assert.deepEqual([0, 31, 32, 63].map((i) => D.numberOf('tone', i)), ['I11', 'I48', 'II11', 'II48']); assert.equal(D.keyName(60), 'C4');
  assert.equal(D.nameOf('patch', D.initPatch('More than twelve')), 'More than tw'); for (const l of D.ALLOCATION) if (l) assert.ok(l.reduce((a, b) => a + b) <= 16);
  const d = D.initPatch('', 1), p = D.PATCH_PARAMS.find((x) => x.key === 'a60'); assert.equal(readParam(d, p), 32); writeParam(d, p, D.OFF); assert.equal(d[p.offset], 0xff); writeParam(d, p, 5); assert.equal(d[p.offset], 5);
});

test('S-550: messages, and what is never sent', () => {
  assert.deepEqual([...C.askMsg(0, 0x2000, 128)], [0xf0, 0x41, 0, 0x1e, 0x11, 0, 1, 0, 0, 0, 0, 2, 0, 0x7d, 0xf7]); const [m] = C.putMsgs(0, 0x6080, u8([1, 0xab])), x = C.dataOf(m); assert.equal(x.at, 0x6080); eq(x.data, [1, 0xab]);
  const bad = u8(m); bad[9] ^= 1; assert.equal(C.dataOf(bad), null); assert.equal(def.recognise(m), true); assert.match(def.describe(m), /tone I12/); assert.match(def.refusal(u8([0xf0, 0x41, 0, 0x1e, 0x4f, 0xf7])), /refused/); assert.equal(def.gapAfter(m), 50); assert.equal(def.gapAfter(C.askMsg(0, 0, 64)), 0);
  const play = D.initPlay(); play[D.MIDI + D.X.on] = 0; play[D.MIDI + D.X.device] = 9; for (const b of C.objectMsgs(0, 'play', 0, play)) { const y = C.dataOf(b); for (const k of [D.X.on, D.X.device]) assert.ok(P + D.MIDI + k < y.at || P + D.MIDI + k >= y.at + y.data.length, 'Exclusive and Device ID are left out'); }
  const codes = GROUPS.flatMap(([, l]) => l.flatMap((k) => k.slice(1, 3).filter((v) => typeof v === 'number'))); for (const never of [0x1e, 0x1f, 0x8a, 0x8d]) assert.ok(!codes.includes(never), 'Command, Execute, Disk and Utility'); assert.deepEqual(SAFE, [0, 1, 3, 4]); assert.deepEqual([...keyMsg(0, 0x89)].slice(5, 11), [0, 4, 0, 0, 8, 9]);
});

test('S-550: pages read, changes live, patches stored, names listed', async () => {
  const x = unit(); await x.run(async () => {
    for (const key of ['play', 'patch', 'tone']) {
      const o = x.objects[key], d0 = o.init(); assert.deepEqual([...o.sendParam(o.params[0], 1, d0, x.ctx)], [], 'nothing goes out before a read'); assert.match(o.warning(x.ctx), /not read/); await x.read(key); assert.equal(o.warning(x.ctx), null);
      for (const p of o.params.filter((q) => !q.readOnly && (key !== 'patch' || q.section !== 'keys' || /60$/.test(q.key)))) for (const v of list(p).slice(-2)) await x.set(key, p, v); const d = u8(x.g.objectData[key]); eq(await x.read(key), d, key);
    }
    const o = x.objects.patch, api = x.apiFor('patch'), d = o.nameField.set(o.init(), 'Here'); assert.match(o.slots.storeQuestion(1, 3, x.ctx), /II14/); await x.send(o.slots.store(1, 3, x.ctx, d)); assert.equal(await o.slots.stored(api, 1, 3, d), true); assert.equal(await o.slots.stored(api, 1, 2, d), false);
    const names = []; await o.slots.scanBank(api, 1, (k, n) => { names[k] = n; }); assert.equal(names.length, 16); assert.equal(names[3], 'Here'); assert.equal(await o.slots.fetchName(api, 1, 3), 'Here');
    await x.read('patch', 1); api.form = async () => ({ which: 'b', tone: '9', from: '10', to: '5' }); await o.actions[0].run(api); await x.g.client.drain(); const k = await x.read('patch'); assert.deepEqual([...k.subarray(D.SECOND + 4, D.SECOND + 12)], [0, 9, 9, 9, 9, 9, 9, 0]);
    x.def._test.cur.tone = 40; await x.read('tone'); assert.throws(() => x.objects.tone.sendAll.build(D.initTone(), x.ctx), /no sample/); assert.equal(x.objects.tone.slots.writable(), false);
    const l = x.g.objectData.play, label = x.objects.play.nameField[6]; const nd = label.set(l, 'LINE 2'); await x.send(label.send(nd, x.ctx)); assert.equal(String.fromCharCode(...x.sim.mem.subarray(P + D.BLOCK2 + D.F.label, P + D.BLOCK2 + D.F.label + 18)), '            LINE 2');
  });
});

test('S-550: a part takes its patch by a program change on a free channel, and all is put back', async () => {
  const x = unit(); await x.run(async () => {
    await x.read('play'); const p = def.objects[0].params, by = (k) => p.find((q) => q.key === k); await x.set('play', by('channelA'), 1); await x.set('play', by('programC'), 0); await x.set('play', by('prog20'), 3); const before = u8(x.sim.mem.subarray(P, P + D.PLAY)); // (I14 has program 4 too)
    const n = x.sent.length; await x.set('play', by('patchC'), 20); const sent = x.sent.slice(n), pc = sent.filter((b) => (b[0] & 0xf0) === 0xc0); assert.equal(pc.length, 1); assert.ok(![1, 2, 3, 4, 5, 6, 7].includes(pc[0][0] & 15), 'a channel that no part has');
    const after = u8(x.sim.mem.subarray(P, P + D.PLAY)); before[D.F.patch + 2] = 20; eq(after, before); eq(await x.read('play'), before);
    await x.read('patch', 20); const m = x.sent.length; await x.set('patch', D.PATCH_PARAMS.find((q) => q.key === 'keyMode'), 3); assert.equal(x.sent.slice(m).filter((b) => (b[0] & 0xf0) === 0xc0).length, 1, 'the key mode reaches the part that plays the patch'); eq(u8(x.sim.mem.subarray(P, P + D.PLAY)), before);
    await x.objects.patch.slots.play(x.apiFor('patch'), 0, 2); await x.send([]); assert.equal(x.sim.mem[P + D.F.patch], 2); assert.equal(x.objects.play.warning(x.ctx), null);
  });
});

test('S-550: samples to WAV and back over MIDI', async () => {
  const x = unit(); let zip = null; await x.run(async () => {
    const api = x.apiFor('tone'), [save, load, sub] = x.objects.tone.actions; api.save = (b, name) => { zip = { name, bytes: b }; }; await x.read('tone', 0); const d = u8(x.g.objectData.tone); await save.run(api); if (x.g.failed) throw x.g.failed;
    const { audio, sides } = await openFiles([zip], W.readSide); assert.equal(audio.length, 1); assert.equal(sides[0].words, 20000); assert.equal(sides[0].total, 2 * D.SEGMENT);
    // the same sample into an empty tone of block II
    x.def._test.cur.tone = 33; api.pick = async () => [file(zip)]; await load.run(api); if (x.g.failed) throw x.g.failed; const n = u8(x.sim.mem.subarray(T + 33 * 128, T + 34 * 128)); assert.equal(n[0x0d], 2); eq(D.keepSample(n, d), d); const at = D.waveAt(n); eq(x.sim.wave.subarray(at, at + 2 * D.SEGMENT), x.sim.wave.subarray(0, 2 * D.SEGMENT));
    // a new sound, looped, at another rate, read back
    x.def._test.cur.tone = 5; api.pick = async () => [file(wav('New one.wav', 8000, { start: 1000, end: 7999 }, 22050))]; api.form = async (_t, f) => ({ ...Object.fromEntries(f.map((y) => [y.key, y.value])), ...(f.some((y) => y.key === 'check') ? { check: 'yes' } : {}) }); await load.run(api); if (x.g.failed) throw x.g.failed;
    const t = u8(x.sim.mem.subarray(T + 5 * 128, T + 6 * 128)); assert.equal(D.nameOf('tone', t), 'New one'); assert.deepEqual([t[0x0b], t[0x0d], t[0x0e], t[0x0f], t[0x19]], [0, 0, 4, 1, 0]); assert.equal(D.w24(t, 0x13), Math.round((8000 * 30000) / 22050) - 1); assert.match(x.said.at(-1)[1], /tone I16/);
    // a sub tone of it; the import into its original goes to it too
    x.def._test.cur.tone = 6; api.form = async (_t, f) => ({ ...Object.fromEntries(f.map((y) => [y.key, y.value])), from: '5' }); await sub.run(api); const s = () => u8(x.sim.mem.subarray(T + 6 * 128, T + 7 * 128)); assert.deepEqual([s()[9], s()[0x0a]], [5, 1]); await assert.rejects(load.run(api), /sub tone/);
    x.def._test.cur.tone = 5; api.form = async (_t, f) => Object.fromEntries(f.map((y) => [y.key, y.value])); api.pick = async () => [file(wav('Longer.wav', 30000))]; await load.run(api); if (x.g.failed) throw x.g.failed; const l = x.sim.mem.subarray(T + 5 * 128, T + 6 * 128); assert.equal(l[0x0f], 3); eq(s().subarray(0x0d, 0x19), l.subarray(0x0d, 0x19)); assert.equal(D.nameOf('tone', l), 'New one', 'its settings stay');
    api.pick = async () => [file(wav('Too long.wav', 20 * D.SEGMENT, null, 15000))]; await assert.rejects(load.run(api), /long/);
  });
});

const words = (n, seed) => { let r = seed; return Uint16Array.from({ length: n }, () => { r = step(r); return (r >> 12) & 0xfff; }); };
/** A disk with every byte set, sub tones and a tone at the end of bank B. */
function fullDisk() {
  const b = K.blank('TEST DISK   LINE TWO'); for (let i = 0; i < 0xfa00; i++) b[0x200 + i] = (i * 7) & 255; const put = (i, o) => { const d = D.toneFor(`T${i}`, i, o); K.putTone(b, i, d); K.putWords(b, o.bank, o.top, words(D.wordsOf(d), i + 1)); return d; };
  const a = put(0, { bank: 0, top: 0, words: 30000, loop: { start: 100, end: 25000 } }); put(3, { bank: 1, top: 16, words: 2 * D.SEGMENT, rate: 15000, loop: { start: 5, end: 9000, alternate: true } }); const s = Uint8Array.from(a); s[9] = 0; s[0x0a] = 1; D.putName('tone', s, 'SUB'); K.putTone(b, 7, s); K.putWords(b, 0, 9, words(D.SEGMENT, 99)); return b; // (segment 9 belongs to no tone)
}
test('S-550: a disk as WAV files is the same disk again; changed sounds go to their places', async () => {
  const b = fullDisk(), d = K.openDisk(b); assert.equal(d.kind, 'S-550'); assert.equal(d.system, true); const files = await K.toFiles(d, 'Test'); assert.equal(files.length, 3); const r = await K.fromFiles(files); eq(r.d.image, b); assert.equal(r.changed.length, 0);
  eq(K.openDisk(K.hfeOf(b)).image, b, 'HFE'); assert.throws(() => K.openDisk(new Uint8Array(K.SIZE)), /not a disk/); assert.throws(() => K.openDisk(new Uint8Array(1000)), /not an image/);
  const changed = files.map((f) => (/T0/.test(f.name) ? { ...wav('x', 45000, { start: 10, end: 44999 }), name: f.name } : f)), c = await K.fromFiles(changed), t = K.tonesOf(c.d.image); assert.equal(c.changed.length, 1); assert.equal(t[0][0x0f], 4); eq(t[7].subarray(0x0d, 0x19), t[0].subarray(0x0d, 0x19), 'its sub tone follows'); eq(K.valuesOf(c.d.image, t[3]), K.valuesOf(b, t[3]));
  await assert.rejects(K.fromFiles(files.slice(1)), /missing/);
});
test('S-550: a new disk from WAV files; at 15 kHz when it would not fit', async () => {
  const r = await K.newDisk([wav('b.wav', 20000), wav('a.wav', 5000, { start: 0, end: 4999 })]), t = K.tonesOf(r.d.image); assert.deepEqual(t.slice(0, 2).map((d) => D.nameOf('tone', d)), ['a', 'b']); assert.equal(r.d.system, false); assert.deepEqual([t[1][0x0e], t[1][0x0f]], [1, 2]); assert.equal(K.patchOf(r.d.image, 1)[D.FIRST + 5], 1); eq(r.d.image.subarray(K.AT.list, K.AT.list + 16), t[0].subarray(0, 16));
  const many = await K.newDisk(['1', '2', '3'].map((n) => wav(`${n}.wav`, 200000))); assert.equal(K.tonesOf(many.d.image)[2][0x0b], 1); await assert.rejects(K.newDisk(['1', '2', '3', '4', '5'].map((n) => wav(`${n}.wav`, 220000))), /too long/);
});
test('S-50 disks: changed to the S-550 form and back', async () => {
  const b = fullDisk(), s = K.to50(b); assert.equal(String.fromCharCode(...s.subarray(4, 14)), 'S-50 MT25A'); for (let i = 0; i < 0x1000; i++) if (!s[K.AT.patch + i]) s[K.AT.patch + i] = i & 0x1f; const d = K.openDisk(s); assert.equal(d.kind, 'S-50'); eq(K.to50(d.image, d.was).subarray(0, K.AT.tone), s.subarray(0, K.AT.tone), 'patches and all the S-550 does not know');
  eq(K.valuesOf(d.image, K.tonesOf(d.image)[3]), K.valuesOf(b, K.tonesOf(b)[3])); assert.equal(K.tonesOf(d.image)[0][0x26], 127); const r = await K.fromFiles(await K.toFiles(d, 'Old')); eq(r.d.image, d.image); eq(r.d.was, d.was);
});
test('S-550: a disk into block II of the unit and back', async () => {
  const x = unit(), b = fullDisk(), U = def._test.U; await x.run(async () => {
    const api = { g: x.g, ctx: x.ctx }; assert.equal(await sendBlock(U, api, 1, b), true); if (x.g.failed) throw x.g.failed; const t = x.sim.mem.subarray(T + 39 * 128, T + 40 * 128); assert.deepEqual([t[9], t[0x0d]], [32, 2]); assert.equal(D.nameOf('tone', x.sim.mem.subarray(T, T + 128)), 'LO TONE', 'block I stays');
    const back = await readBlock(U, api, 1); if (x.g.failed) throw x.g.failed; eq(back.subarray(K.AT.tone, K.AT.sound), b.subarray(K.AT.tone, K.AT.sound)); eq(back.subarray(K.AT.patch, K.AT.func), b.subarray(K.AT.patch, K.AT.func)); assert.equal(K.labelOf(back), K.labelOf(b)); for (const i of [0, 3]) eq(K.valuesOf(back, K.tonesOf(b)[i]), K.valuesOf(b, K.tonesOf(b)[i]));
  });
});

test('S-550: library items, sounds in the shared form and back', () => {
  const p = D.initPatch('A PATCH'), t = D.toneFor('A TONE', 40, { bank: 2, top: 1, words: 5000 }), msgs = [...C.objectMsgs(0, 'patch', 17, p), ...C.objectMsgs(0, 'tone', 40, t), ...C.objectMsgs(0, 'play', 0, D.initPlay()), ...C.objectMsgs(0, 'tone', 41, D.initTone('', 41))], items = def.libraryItems(msgs, {});
  assert.deepEqual(items.map((i) => i.label), ['Patch II12', 'Settings of tone II21', 'Play settings']); assert.match(def.sendQuestion(msgs), /tones/); assert.equal(def.sendQuestion(C.objectMsgs(0, 'patch', 1, p)), null);
  for (const [key, d] of [['patch', p], ['tone', t]]) { const o = def.objects.find((y) => y.key === key), c = o.toCommon(d); eq(o.fromCommon(c, o.init()).data, d); const r = o.fromCommon({ ...c, extra: null }, o.init()); assert.ok(r.report.mapped.length && r.report.dropped.length); const again = o.toCommon(r.data); assert.equal(again.name, c.name); assert.ok(Math.abs(again.amp.level - c.amp.level) < 0.01); if (key === 'tone') for (const e of ['attack', 'decay', 'sustain', 'release']) assert.ok(Math.abs(again.amp.env[e] - c.amp.env[e]) < 0.02, e); }
});
