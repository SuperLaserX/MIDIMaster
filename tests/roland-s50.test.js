// Roland S-50 editor (js/devices/defs/roland-s50*.js, on the modules of the S-550) with the demo unit: settings, messages, parts, samples as
// WAV files, disks. Against the unit's own program: roland-s50-emu.test.js. All sounds and names here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-s50.js';
import def550 from '../js/devices/defs/roland-s550.js';
import * as D from '../js/devices/defs/roland-s50-data.js';
import * as K from '../js/devices/defs/roland-s550-disk.js';
import * as D550 from '../js/devices/defs/roland-s550-data.js';
import { DISK, patchOf, toneOf } from '../js/devices/defs/roland-s50-disk.js';
import { GROUPS } from '../js/devices/defs/roland-s50-panel.js';
import { protocol } from '../js/devices/defs/roland-s550-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';
import { bench, demoUnit, u8 } from './helpers/roland-dj70-bench.js';

const C = protocol(D), eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
const wav = (name, n, loop = null, rate = 30000) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / 9)) & ~15)], rate, loop)) }), file = (f) => ({ name: f.name, arrayBuffer: async () => u8(f.bytes).buffer });
const unit = (d = def) => { const sim = d.simulate(), x = bench(d, demoUnit(sim), 0); x.sim = sim; return x; };
const list = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]), P = D.REGION.play.at, T = D.REGION.tone.at, by = (k) => D.PLAY_PARAMS.find((p) => p.key === k);

test('S-50: every setting keeps its value and changes no other', () => {
  for (const o of def.objects) {
    const ps = o.params.filter((p) => !p.readOnly && !/^trig(Key|Vel)/.test(p.key)); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); const d = o.init(); if (o.key === 'tone') { d[0x0d] = 0; d[0x0f] = 18; }
    const probe = o.key === 'patch' ? ps.filter((p) => p.section !== 'keys' || /^[ab](0|60|127)$/.test(p.key)) : ps;
    for (const p of probe) for (const v of list(p)) { const others = probe.filter((q) => q !== p).map((q) => readParam(d, q)); writeParam(d, p, v); assert.equal(readParam(d, p), p.input ? Math.min(v, D.wordsOf(d) - 1) : v, `${o.key} ${p.key} ${v}`); assert.deepEqual(probe.filter((q) => q !== p).map((q) => readParam(d, q)), others, `${o.key} ${p.key} ${v} changes another`); }
  }
  // no byte of a patch or tone is without a setting, a purpose or a place in the list of unused ones
  const left = (params, size, more) => { const s = new Set(more); for (const p of params) for (const [o, n] of p.places ?? [[p.offset, 1]]) for (let k = 0; k < n; k++) s.add(o + k); return D.range(size).filter((i) => !s.has(i)); };
  assert.deepEqual(left(D.PATCH_PARAMS, D.PATCH, [...D.range(12), ...D.SPARE.patch]), []); assert.deepEqual(left(D.TONE_PARAMS, D.TONE, [...D.range(8), 9, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x43, ...D.SPARE.tone]), []); // (43: the level of the 8th point, always 0)
});

test('S-50: numbers, texts and lists as on the unit', () => {
  assert.deepEqual([0, 7].map((i) => D.numberOf('patch', i)), ['P1', 'P8']); assert.deepEqual([0, 7, 8, 31].map((i) => D.numberOf('tone', i)), ['11', '18', '21', '48']); const fine = D.TONE_PARAMS.find((p) => p.key === 'fine'); assert.deepEqual([-64, -32, 0, 32, 63].map(fine.format), ['-50', '-25', '0', '+25', '+50']); for (const l of D.ALLOCATION) assert.equal(l.length, 4);
  const o = def.objects[0], pad = o.nameField.slice(1); let d = o.init(); for (const [i, t] of ['ABCDEFGHIJKL', 'two', '', 'four'].entries()) d = pad[i].set(d, t); assert.deepEqual(pad.map((f) => f.get(d)), ['ABCDEFGHIJKL', 'two', '', 'four']); assert.equal(String.fromCharCode(...d.subarray(D.PADAT, D.PADAT + 8)), 'At fBw o', 'column by column');
  // the notes of Trigger play stay without gaps
  for (const [k, v] of [['trigKey5', 60], ['trigKey1', 48], ['trigKey8', 72], ['trigVel2', 9], ['trigVel7', 50], ['trigKey1', D.OFF]]) writeParam(d, by(k), v); assert.deepEqual(D.trigNotes(d), [[0x90, 72, 9]]); for (let i = 0; i < 9; i++) writeParam(d, by('trigKey8'), 40 + i); assert.equal(D.trigNotes(d).length, 8); assert.equal(d[D.TRIG + 24], 0);
});

test('S-50: messages, and what is never sent', () => {
  assert.deepEqual([...C.askMsg(0, 0x1200, 128)], [0xf0, 0x41, 0, 0x18, 0x11, 0, 0x48, 0, 0, 2, 0, 0x36, 0xf7]); const [m] = C.putMsgs(0, 0x1480, u8([1, 0xab])), x = C.dataOf(m); assert.equal(x.at, 0x1480); eq(x.data, [1, 0xab]); assert.equal(m.length, 14);
  const bad = u8(m); bad[9] ^= 1; assert.equal(C.dataOf(bad), null); assert.equal(def.recognise(m), true); assert.equal(def550.recognise(m), false); assert.match(def.describe(m), /tone 12/); assert.match(def.refusal(u8([0xf0, 0x41, 0, 0x18, 0x4f, 0xf7])), /S-50 refused/); assert.equal(def.gapAfter(m), 20); assert.equal(def.gapAfter(C.askMsg(0, 0x200, 64)), 0);
  const play = D.initPlay(); play[D.MIDI + D.X.device] = 9; for (const b of C.objectMsgs(0, 'play', 0, play)) { const y = C.dataOf(b); for (const k of [D.X.on, D.X.device]) assert.ok(P + D.MIDI + k < y.at || P + D.MIDI + k >= y.at + y.data.length, 'Exclusive and Device ID are left out'); }
  const codes = GROUPS.flatMap(([, l]) => l.map((k) => k[1])); for (const never of [0x9f, 0x0d, 0x8a, 0x8d, 0x8e]) assert.ok(!codes.includes(never), 'Command / Execute, Enter, Disk, Rec and Aux');
});

test('S-50: pages read, changes live, patches stored, names listed', async () => {
  const x = unit(); await x.run(async () => {
    for (const key of ['play', 'patch', 'tone']) {
      const o = x.objects[key], d0 = o.init(); assert.deepEqual([...o.sendParam(o.params[0], 1, d0, x.ctx)], [], 'nothing goes out before a read'); assert.match(o.warning(x.ctx), /not read/); await x.read(key); assert.equal(o.warning(x.ctx), null);
      for (const p of o.params.filter((q) => !q.readOnly && (key !== 'patch' || q.section !== 'keys' || /60$/.test(q.key)))) for (const v of list(p).slice(-2)) await x.set(key, p, v); const d = u8(x.g.objectData[key]); eq(await x.read(key), d, key);
    }
    const o = x.objects.patch, api = x.apiFor('patch'), d = o.nameField.set(o.init(), 'Here'); assert.match(o.slots.storeQuestion(0, 3, x.ctx), /P4/); await x.send(o.slots.store(0, 3, x.ctx, d)); assert.equal(await o.slots.stored(api, 0, 3, d), true); const names = []; await o.slots.scanBank(api, 0, (k, n) => { names[k] = n; }); assert.equal(names.length, 8); assert.equal(names[3], 'Here');
    await x.read('patch', 1); api.form = async () => ({ which: 'b', tone: '9', from: '10', to: '5' }); await o.actions[0].run(api); await x.g.client.drain(); const k = await x.read('patch'); assert.deepEqual([...k.subarray(D.SECOND + 4, D.SECOND + 12)], [0, 9, 9, 9, 9, 9, 9, 0]);
    await x.read('play'); await x.set('play', by('channelC'), 9); assert.deepEqual([x.sim.mem[P + 0x13], x.sim.mem[P + 0x122]], [9, 9], 'the channel is in both places'); const n = x.sent.length; await x.set('play', by('patchB'), 6); assert.equal(x.sent.length - n, 1, 'its engine needs nothing more'); await o.slots.play(x.apiFor('patch'), 0, 2); await x.send([]); assert.equal(x.sim.mem[P + D.F.patch], 2);
    const page = def.pages[0]; await page.press(x.g, GROUPS[0][1][1]); await x.send([]); assert.deepEqual(x.sim.last, [0, 0x89]); await page.turn(x.g, -10); await x.send([]); assert.deepEqual(x.sim.last, [3, 0xf6]);
  });
});

test('S-50: samples to WAV and back over MIDI, also from and to the S-550', async () => {
  const x = unit(); let zip = null; await x.run(async () => {
    const api = x.apiFor('tone'), [save, load, sub] = x.objects.tone.actions; api.save = (b, name) => { zip = { name, bytes: b }; }; await x.read('tone', 0); const d = u8(x.g.objectData.tone); await save.run(api); if (x.g.failed) throw x.g.failed;
    x.def._test.cur.tone = 13; api.pick = async () => [file(zip)]; await load.run(api); if (x.g.failed) throw x.g.failed; const n = u8(x.sim.mem.subarray(T + 13 * 128, T + 14 * 128)); eq(D.keepSample(n, d), d); const at = D.waveAt(n); assert.ok(at > 0); eq(x.sim.wave.subarray(at, at + 2 * D.SEGMENT), x.sim.wave.subarray(0, 2 * D.SEGMENT));
    x.def._test.cur.tone = 5; api.pick = async () => [file(wav('New one.wav', 8000, { start: 1000, end: 7999 }, 22050))]; api.form = async (_t, f) => ({ ...Object.fromEntries(f.map((y) => [y.key, y.value])), ...(f.some((y) => y.key === 'check') ? { check: 'yes' } : {}) }); await load.run(api); if (x.g.failed) throw x.g.failed; const t = u8(x.sim.mem.subarray(T + 5 * 128, T + 6 * 128)); assert.equal(D.nameOf('tone', t), 'New one'); assert.equal(D.w24(t, 0x13), Math.round((8000 * 30000) / 22050) - 1); assert.match(x.said.at(-1)[1], /tone 16 of the S-50/);
    x.def._test.cur.tone = 6; api.form = async (_t, f) => ({ ...Object.fromEntries(f.map((y) => [y.key, y.value])), from: '5' }); await sub.run(api); assert.deepEqual([...x.sim.mem.subarray(T + 6 * 128 + 9, T + 6 * 128 + 11)], [5, 1]); await assert.rejects(load.run(api), /sub tone/);
  });
  const y = unit(def550); await y.run(async () => { const api = y.apiFor('tone'), load = y.objects.tone.actions[1]; y.def._test.cur.tone = 20; api.pick = async () => [file(zip)]; await load.run(api); if (y.g.failed) throw y.g.failed; const at = D550.REGION.tone.at + 20 * 128, t = y.sim.mem.subarray(at, at + 128); assert.equal(t[0x26], 127, 'its filter is open there'); assert.equal(D550.nameOf('tone', t), 'LO TONE'); });
});

test('S-50: disks keep every byte; those of the S-550 open too', async () => {
  const r = await K.newDisk([wav('b.wav', 20000), wav('a.wav', 5000, { start: 0, end: 4999 })]), d = DISK.made(r.d), b = d.was; assert.equal(d.kind, 'S-50'); assert.equal(b[K.AT.midi + D.X.on], 1, 'Exclusive on'); assert.deepEqual([0, 1].map((i) => D.nameOf('tone', toneOf(d, i))), ['a', 'b']); assert.equal(patchOf(d, 1)[D.FIRST + 5], 1);
  for (let i = 0x200; i < K.AT.patch; i++) b[i] = (i * 7) & 255; for (let i = 0x15; i < D.FIRST; i++) b[K.AT.patch + i] = i; for (let i = 0; i < 100; i++) b[K.AT.func + 0x90 + i] = i; b[K.AT.tone + 0x26] = 77; // (bytes that nothing here knows)
  const o = DISK.open(b); assert.equal(o.system, true); eq(DISK.imageFor(o, 'S-50'), b); const again = DISK.made((await K.fromFiles(await K.toFiles(o, 'Mine', D.numberOf))).d); eq(again.was, b, 'as WAV files and back'); eq(DISK.open(K.hfeOf(b)).was, b, 'HFE');
  const p = D.initPatch('EDITED'), t = Uint8Array.from(toneOf(o, 0)); p[D.FIRST + 60] = 1; t[0x47] = 11; DISK.put(o, 'patch', 2, p); DISK.put(o, 'tone', 0, t); eq(patchOf(o, 2), p); assert.equal(o.was[K.AT.tone + 0x26], 77); const n550 = K.openDisk(DISK.imageFor(o, 'S-550')).image; assert.equal(D550.nameOf('patch', K.patchOf(n550, 2)), 'EDITED'); assert.equal(K.patchOf(n550, 2)[D550.FIRST + 48], 1); assert.equal(K.toneOfDisk(n550, 0)[0x47], 11);
  const big = K.blank('BIG'); K.putPatch(big, 0, D550.initPatch('ONE')); K.putPatch(big, 12, D550.initPatch('THIRTEEN')); const f = DISK.open(big); assert.equal(f.kind, 'S-550'); assert.equal(D.nameOf('patch', patchOf(f, 0)), 'ONE'); DISK.put(f, 'patch', 0, D.initPatch('NEW')); assert.equal(D550.nameOf('patch', K.patchOf(DISK.imageFor(f, 'S-550'), 12)), 'THIRTEEN', 'its other patches stay');
});
test('S-50: a disk into the unit and back', async () => {
  const x = unit(), d = DISK.made((await K.newDisk([wav('ONE.wav', 9000), wav('TWO.wav', 30000)])).d), U = def._test.U; await x.run(async () => {
    const api = { g: x.g, ctx: x.ctx }; assert.equal(await DISK.send(U, api, 0, d), true); if (x.g.failed) throw x.g.failed; const back = await DISK.read(U, api, 0); if (x.g.failed) throw x.g.failed; eq(back.subarray(K.AT.tone), d.was.subarray(K.AT.tone)); eq(back.subarray(K.AT.patch, K.AT.func), d.was.subarray(K.AT.patch, K.AT.func)); assert.match(K.labelOf(back), /NEW DISK/);
  });
});

test('S-50: library items, sounds in the shared form and back', () => {
  const p = D.initPatch('A PATCH'), t = D.toneFor('A TONE', 20, { bank: 1, top: 1, words: 5000 }), msgs = [...C.objectMsgs(0, 'patch', 7, p), ...C.objectMsgs(0, 'tone', 20, t), ...C.objectMsgs(0, 'play', 0, D.initPlay()), ...C.objectMsgs(0, 'tone', 21, D.initTone('', 21))], items = def.libraryItems(msgs, {}); assert.deepEqual(items.map((i) => i.label), ['Patch P8', 'Settings of tone 35', 'Play settings']);
  for (const [key, d] of [['patch', p], ['tone', t]]) { const o = def.objects.find((y) => y.key === key), c = o.toCommon(d); eq(o.fromCommon(c, o.init()).data, d); const r = o.fromCommon({ ...c, extra: null }, o.init()); assert.ok(r.report.mapped.length && r.report.dropped.length); const again = o.toCommon(r.data); assert.equal(again.name, c.name); assert.ok(Math.abs(again.amp.level - c.amp.level) < 0.01); }
  // a tone of the S-550: its envelope and level come over, its filter is told
  const s = D550.toneFor('OTHER', 3, { bank: 0, top: 0, words: 900 }); s[0x31] = 1; s[0x26] = 40; const r = def.objects[2].fromCommon(def550.objects[2].toCommon(s), D.initTone()); assert.equal(D.nameOf('tone', r.data), 'OTHER'); assert.ok(r.report.dropped.some((l) => /filter/.test(l)));
});
