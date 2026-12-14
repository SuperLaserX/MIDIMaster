// Roland TR-8S user samples (js/devices/defs/roland-tr-8s-samples.js): the 7-in-8 packing and chunking of the block
// commands, the header / record formats, the memory map and allocation, the import plan (conversions, names,
// categories, slots), and the import / read / delete against the simulator (the unit's write protocol: 72 / 70 / 60).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as S from '../js/devices/defs/roland-tr-8s-samples.js';

const tone = (freq, rate, secs, amp = 0.5, lead = 0) => {
  const n = Math.round(rate * secs);
  const x = new Float32Array(n);
  for (let i = Math.round(lead * rate); i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return x;
};
const decoded = (rate, chans) => ({ sampleRate: rate, channels: chans, frames: chans[0].length });

/** A unit with a few user samples (ID zeroed) at the given block addresses. */
function unit(samples = []) {
  const sim = new S.SampleSim();
  samples.forEach(([t, addr, bytes, ch, name], k) => {
    sim.records[t] = S.encodeRecord({ address: addr, size: bytes / ch, start: 0, end: bytes / ch / 2 - 1, endMax: bytes / ch / 2 - 1, rate: 44100, channels: ch, gain: 0, id: new Uint8Array(12), counter: 1000 + k });
    sim.headers[t] = S.encodeHeader({ name, category: 1, type: 2 });
  });
  sim.saveAll();
  return sim;
}

test('7-in-8 packing round trip and the chunk plan', () => {
  const b = Uint8Array.from({ length: 1000 }, (_, i) => (i * 37) & 255);
  assert.deepEqual(S.unpack7(S.pack7(b)), b);
  assert.equal(S.pack7(new Uint8Array(1024)).length, 1171); // 146 groups of 7 + 1 group of 2: 1024 / 7 * 8 rounded up
  assert.deepEqual(S.chunkPlan(36).map((c) => c.size), [32, 4]);
  assert.deepEqual(S.chunkPlan(752).map((c) => c.size), [512, 128, 64, 32, 16]);
  assert.deepEqual(S.chunkPlan(0x20000).length, 128);
  assert.equal(S.chunkPlan(0x5FB8).reduce((a, c) => a + c.size, 0), 0x5FB8);
  // the message as the unit takes it (checked: 60 for tone 624, 36 bytes -> chunks 05 and 02, progress 88 then 100)
  assert.deepEqual(S.command(0x60, [...S.n7(624), ...S.n7(1)]).slice(0, 16), [0xf0, 0x41, 0x10, 0, 0, 0, 0x45, 0x12, 0x50, 0, 0, 0x60, 0, 0, 4, 0x70]);
  assert.throws(() => S.command(0x74, []), /never sent/);
});

test('header and record formats', () => {
  const h = S.encodeHeader({ name: 'Kick 01', category: 1, loop: 1 });
  assert.equal(h.length, 36);
  assert.deepEqual(S.decodeHeader(h), { name: 'Kick 01', category: 1, type: 2, loop: 1, raw: h });
  const r = S.encodeRecord({ address: 0x1380000, size: 1000, start: 0, end: 499, endMax: 499, rate: 48000, channels: 2, gain: -3, counter: 7 });
  const d = S.decodeRecord(r);
  assert.deepEqual([d.address, d.addressR, d.size, d.end, d.rate, d.channels, d.gain, d.counter], [0x1380000, 0x1380000 + 1000, 1000, 499, 48000, 2, -3, 7]);
  assert.equal(r[29], 15);
  // the unit's ID as command 14 sends it (three words, high nibble first) -> the record's little-endian words
  assert.deepEqual(S.idFromNibbles([0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 0, 0, 0, 0, 0]), Uint8Array.from([1, 0, 0, 0, 0x78, 0x56, 0x34, 0x12, 0, 0, 0, 0]));
});

test('names: the unit characters, 16 long, unique; categories from file names', () => {
  const taken = new Set(['kick']);
  assert.equal(S.uniqueName('Kick.wav', taken), 'Kick 2');
  assert.equal(S.uniqueName('Kick.wav', taken), 'Kick 3');
  assert.equal(S.uniqueName('Café_snare~01.aif', taken), 'Cafe snare-01');
  assert.equal(S.uniqueName('a very long sample name here.wav', taken).length, 16);
  assert.equal(S.cleanName('abé中c'), 'abe_c');
  assert.equal(S.guessCategory('BD_hard_01.wav'), 1);
  assert.equal(S.guessCategory('909 Snare.wav'), 2);
  assert.equal(S.guessCategory('closed hat 3.wav'), 6);
  assert.equal(S.guessCategory('ride bell.wav'), 7);
  assert.equal(S.guessCategory('ambience.wav'), 0);
});

test('memory map: blocks, holes, the free end; first fit allocation', () => {
  const sim = unit([[624, S.MEM_START, 16128, 1, 'A'], [625, S.MEM_START + 0x60000, 300000, 2, 'B']]);
  const slots = S.userSlots(sim.headers.slice(624), sim.records.slice(624));
  const m = S.memoryMap(slots);
  assert.equal(m.count, 2);
  assert.deepEqual(m.used.map((u) => [u.start - S.MEM_START, u.end - S.MEM_START]), [[0, 0x20000], [0x60000, 0x60000 + 3 * S.BLOCK]]);
  assert.deepEqual(m.gaps[0], { start: S.MEM_START + 0x20000, end: S.MEM_START + 0x60000 });
  assert.equal(m.holes, 0x40000);
  assert.equal(m.rounding, 4 * S.BLOCK - 16128 - 300000);
  const gaps = m.gaps.map((g) => ({ ...g }));
  assert.equal(S.allocate(gaps, 0x30000), S.MEM_START + 0x20000); // two blocks fit the hole
  assert.equal(S.allocate(gaps, 0x30000), S.MEM_START + 0xC0000); // the hole is used up: after B
  assert.equal(S.allocate(gaps, 0x4000000), null);
});

test('conversion: 96 -> 48 kHz, trim, mono, normalize; the unit layout (left then right)', () => {
  const l = tone(1000, 96000, 0.5, 0.5, 0.1);
  const c = S.convert(decoded(96000, [l, Float32Array.from(l, (v) => -v)]), { halfRate: true, trim: true });
  assert.equal(c.rate, 48000);
  assert.equal(c.channels.length, 2);
  assert.ok(Math.abs(c.frames - 0.4 * 48000) < 10, `the leading silence trimmed: ${c.frames}`);
  let peak = 0;
  for (const v of c.channels[0]) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak > 0.45 && peak < 0.55, `1 kHz passes the decimation filter: ${peak}`);
  const hi = S.convert(decoded(96000, [tone(40000, 96000, 0.2)]), { trim: false });
  let p2 = 0;
  for (const v of hi.channels[0].subarray(100, -100)) p2 = Math.max(p2, Math.abs(v));
  assert.ok(p2 < 0.01, `40 kHz is filtered out: ${p2}`);
  const m = S.convert(decoded(44100, [tone(100, 44100, 0.1, 0.25), tone(100, 44100, 0.1, 0.25)]), { mono: true, normalize: true, trim: false });
  assert.equal(m.channels.length, 1);
  assert.equal(m.rate, 44100);
  const pcm = S.pcmBytes({ frames: 2, channels: [Float32Array.of(0.5, -1), Float32Array.of(0, 1)] });
  assert.deepEqual(Array.from(pcm), [0x00, 0x40, 0x00, 0x80, 0, 0, 0xff, 0x7f]);
  assert.deepEqual(S.pcmToChannels(pcm, 2).map((x) => Array.from(x).map((v) => Math.round(v * 2) / 2)), [[0.5, -1], [0, 1]]);
  // the unit's 16-bit audio read, kept (a WAV, the Head Library) and sent again is the same, bit for bit
  const raw = Uint8Array.from({ length: 2000 }, (_, i) => (i * 97 + 13) & 255);
  const back = S.pcmBytes({ frames: 500, channels: S.pcmToChannels(raw, 2) });
  assert.deepEqual(back, raw);
});

test('import plan: slots, memory, names, problems', () => {
  const sim = unit([[624, S.MEM_START, 16128, 1, 'Kick']]);
  const slots = S.userSlots(sim.headers.slice(624), sim.records.slice(624));
  const files = [
    { name: 'Kick.wav', decoded: decoded(48000, [tone(60, 48000, 0.3)]) },
    { name: 'snare.wav', decoded: decoded(96000, [tone(200, 96000, 0.3), tone(200, 96000, 0.3)]) },
    { name: 'long.wav', decoded: decoded(44100, [new Float32Array(44100 * 200).fill(0.1)]) },
  ];
  const p = S.planImport(files, slots, { halfRate: true, trim: true });
  assert.deepEqual(p.rows.map((r) => [r.name, r.category, r.tone, r.problem ? 'problem' : r.address - S.MEM_START]), [
    ['Kick 2', 1, 625, 0x20000], ['snare', 2, 626, 0x40000], ['long', 0, null, 'problem']]);
  assert.match(p.rows[2].problem, /too long/);
  assert.equal(p.rows[1].conv.rate, 48000);
  assert.equal(p.count, 2);
});

test('simulator: import, read back the slots and the audio, export WAV, delete', async () => {
  const sim = unit([[624, S.MEM_START, 16128, 1, 'Old']]);
  const io = S.simIo(sim);
  const slots = await S.readUserSlots(io);
  assert.equal(slots.filter((s) => s.used).length, 1);
  const files = [
    { name: 'clap.wav', decoded: decoded(44100, [tone(300, 44100, 0.2)]) },
    { name: 'pad.wav', decoded: decoded(48000, [tone(220, 48000, 1.5), tone(330, 48000, 1.5)]), category: 15 },
  ];
  const plan = S.planImport(files, slots, { trim: false });
  const res = await S.importRows(io, plan, slots);
  assert.equal(res.length, 2);
  // per sample: audio, record, header, save (03) and the header read that waits for it
  assert.deepEqual(sim.log.filter((c) => c >= 0x60 || c === 3), [0x61, 0x71, 0x72, 0x70, 0x60, 3, 0x61, 0x72, 0x70, 0x60, 3, 0x61]);
  sim.powerCycle(); // saved: still there
  const after = await S.readUserSlots(io);
  const pad = after.find((s) => s.header.name === 'pad');
  assert.deepEqual([pad.tone, pad.header.category, pad.record.channels, pad.record.rate, pad.record.size, pad.record.counter], [626, 15, 2, 48000, 72000 * 2, 1002]);
  assert.equal(pad.record.addressR, pad.record.address + pad.record.size);
  const audio = await S.readAudio(io, pad.record);
  assert.deepEqual(audio, S.pcmBytes(plan.rows[1].conv));
  const wav = S.wavBytes(pad.record, audio);
  assert.equal(wav.length, 44 + audio.length);
  assert.equal(new DataView(wav.buffer).getUint16(22, true), 2);
  // the padding of the last block is written too (zeros, not left erased)
  assert.equal(sim.memRead(pad.record.address + S.audioBytes(pad.record), 4).join(), '0,0,0,0');
  await S.deleteTones(io, [pad.tone]);
  sim.powerCycle();
  const gone = await S.readUserSlots(io);
  assert.equal(gone.filter((s) => s.used).length, 2);
  // a header written without a save is lost at power off (as on the unit)
  await S.writeHeader(io, 624, S.encodeHeader({ name: 'Renamed' }));
  assert.equal((await S.readUserSlots(io))[0].header.name, 'Renamed');
  sim.powerCycle();
  assert.equal((await S.readUserSlots(io))[0].header.name, 'Old');
});

test('simulator: a refused size and a missing answer are errors', async () => {
  const sim = unit();
  const io = S.simIo(sim);
  await assert.rejects(S.writeBlock(io, 0x72, [...S.n7(S.MEM_START), ...S.n7(1024)], new Uint8Array(1024)), /whole 128 KiB blocks/);
  const silent = S.makeIo({ send() {}, on: () => () => {} });
  await assert.rejects(S.readBlock(silent, 0x61, [...S.n7(624), ...S.n7(1)], 36, { timeout: 30 }), /did not answer/);
});

test('kits: instruments by category or in order; assign and save a kit; which kits use a sample', async () => {
  assert.deepEqual(S.assignPlan([{ tone: 700, category: 6 }, { tone: 701, category: 1 }, { tone: 702, category: 6 }, { tone: 703, category: 0 }]),
    [{ inst: 0, tone: 701 }, { inst: 1, tone: 703 }, { inst: 7, tone: 700 }, { inst: 8, tone: 702 }]);
  assert.deepEqual(S.assignPlan([{ tone: 700, category: 6 }, { tone: 701, category: 1 }], 'order'), [{ inst: 0, tone: 700 }, { inst: 1, tone: 701 }]);
  assert.equal(S.assignPlan(Array.from({ length: 14 }, (_, i) => ({ tone: 700 + i, category: 0 }))).length, 11);
  // the DT1 as the unit takes it (checked: 10 7C 12 00 = kit 125 LT, 486 = 00 01 0E 06)
  assert.deepEqual(S.instToneMessage(124, 2, 486).slice(8, 16), [0x10, 0x7c, 0x12, 0, 0, 1, 0x0e, 6]);
  assert.deepEqual(S.writeKitMessage(127).slice(8, 14), [0x50, 0, 0, 2, 0, 0x7f]);
  const sim = new S.SampleSim();
  const io = S.simIo(sim);
  const k = await S.assignTones(io, 5, [{ inst: 0, tone: 700 }, { inst: 10, tone: 701 }]);
  assert.equal(k.name, 'Kit 6');
  assert.deepEqual([k.tones[0], k.tones[10]], [700, 701]);
  const kits = await S.readKits(io);
  assert.deepEqual(S.usedBy(kits).get(701), [{ kit: 5, inst: 10 }]);
});

test('definition: what each port carries, the demo unit, credits', async () => {
  const { default: def, _test } = await import('../js/devices/defs/roland-tr-8s.js');
  assert.deepEqual(_test.link({ output: 'TR-8S CTRL 37' }).can, ['sysex', 'notes', 'cc', 'pc']);
  assert.deepEqual(_test.link({ output: 'TR-8S 36' }).can, ['notes', 'cc', 'pc']);
  assert.equal(_test.link({ output: '2- MIDISPORT' }).key, 'din');
  assert.match(def.credits, /Roland's TR Editor/);
  const sim = _test.demoSim();
  const slots = await S.readUserSlots(S.simIo(sim));
  assert.deepEqual(slots.filter((s) => s.used).map((s) => s.header.name), ['Demo Kick', 'Demo Snare', 'Demo Hat', 'Demo Clap', 'Demo Pad']);
  const kits = await S.readKits(S.simIo(sim));
  assert.deepEqual(S.usedBy(kits).get(S.USER_FIRST), [{ kit: 0, inst: 0 }]);
  // the loopback's handler: replies for block commands, null for what it does not answer
  const h = _test.simulate();
  assert.ok(h.handle(S.command(S.CMD.readHeaders, [...S.n7(624), ...S.n7(1)])).length > 1);
  assert.equal(h.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]), null);
});

test('replace a sample in every kit: the current kit keeps its tone parameters, the kits are saved, the current kit stays', async () => {
  const { Tr8sSim } = await import('../js/devices/defs/roland-tr-8s-sim.js');
  const M = await import('../js/devices/defs/roland-tr-8s-mem.js');
  const J = await import('../js/devices/defs/roland-tr-8s-jobs.js');
  const sim = new Tr8sSim();
  const io = S.simIo(sim);
  const put = (k, inst, t) => { sim.kits[k][S.INST_TONE_AT + S.INST_STRIDE * inst] = t & 255; sim.kits[k][S.INST_TONE_AT + S.INST_STRIDE * inst + 1] = t >> 8; };
  put(2, 0, 700); put(2, 4, 700); put(9, 7, 700); put(9, 8, 701);
  // kit 003 is current, its BD tone parameters set apart from the defaults
  sim.state[0] = 2;
  const d = M.fromBinary(M.KIT, sim.kits[2]);
  const share = M.structAt(M.KIT, 'instShare', 0).offset;
  M.setField(d, share, 'n2', 31);
  sim.kits[2] = M.toBinary(M.KIT, d, sim.kits[2]);
  const found = await J.findTone(io, 700);
  assert.deepEqual(found.changes.map((c) => [c.kit, c.inst]), [[2, 0], [2, 4], [9, 7]]);
  sim.log.length = 0;
  const res = await J.replaceTone(io, 700, 702);
  assert.deepEqual(res.kits, [{ kit: 2, ok: true }, { kit: 9, ok: true }]);
  assert.equal(sim.log.filter((c) => c === S.CMD.writeKit).length, 2);
  assert.deepEqual(S.kitTones(sim.saved.kits[9]).slice(7, 9), [702, 701]);
  assert.deepEqual([0, 4].map((i) => S.kitTones(sim.saved.kits[2])[i]), [702, 702]);
  assert.equal(M.getField(M.fromBinary(M.KIT, sim.kits[2]), share, 'n2'), 31); // not reset to the sample default (24)
  assert.equal(sim.state[0], 2);
  // each WRITE kit made the saved kit the current pattern's kit: its own is back
  assert.equal(await J.readPatternKit(io, sim.state[1]), 1);
  // nothing plays it: nothing written
  sim.log.length = 0;
  assert.deepEqual((await J.replaceTone(io, 750, 702)).kits, []);
  assert.ok(!sim.log.includes(S.CMD.writeKit));
});

test('settings kept with a sample (Head Library): start / end fitted to the audio sent', () => {
  assert.deepEqual(S.fitSettings({ loop: 1, gain: 3, start: 100, end: 900 }, 1000, 1000), { loop: 1, gain: 3, start: 100, end: 900 });
  assert.deepEqual(S.fitSettings({ start: 100, end: 900 }, 1000, 500), { loop: 0, gain: 0, start: 50, end: 450 });
  assert.deepEqual(S.fitSettings({ start: 900, end: 100, gain: 40 }, 1000, 1000), { loop: 0, gain: 18, start: 0, end: 999 });
  const sim = unit();
  const slots = S.userSlots(sim.headers.slice(624), sim.records.slice(624));
  const p = S.planImport([{ name: 'x.wav', decoded: decoded(44100, [tone(100, 44100, 0.1)]), settings: { loop: 1, gain: -2, start: 10, end: 2000 } }], slots, { trim: false });
  const { record, header } = S.rowRecords(p.rows[0], new Uint8Array(12), 1);
  const r = S.decodeRecord(record);
  assert.deepEqual([r.start, r.end, r.gain, S.decodeHeader(header).loop], [10, 2000, -2, 1]);
});

test('the SD card: files for the unit\'s import, then the planned names, settings and kit applied to what it imported', async () => {
  const sim = unit([[624, S.MEM_START, 16128, 1, 'Old']]);
  const io = S.simIo(sim);
  const slots = await S.readUserSlots(io);
  const files = [
    { name: 'Kick: hard?.wav', decoded: decoded(48000, [tone(60, 48000, 0.3)]), category: 1, settings: { loop: 0, gain: 2, start: 5, end: 9000 } },
    { name: 'hat.wav', decoded: decoded(44100, [tone(3000, 44100, 0.1), tone(3000, 44100, 0.1)]), category: 6 },
    { name: 'long.wav', decoded: decoded(44100, [new Float32Array(44100 * 200).fill(0.1)]) },
  ];
  const plan = S.planImport(files, slots, { trim: false });
  const c = S.cardImport(plan, slots, { folder: 'My kicks!', kit: 4, mode: 'category' });
  assert.equal(c.folder, 'My kicks_');
  assert.deepEqual(c.files.map((f) => f.path), ['ROLAND/TR-8S/SAMPLE/My kicks_/Kick_ hard_.wav', 'ROLAND/TR-8S/SAMPLE/My kicks_/hat.wav']);
  assert.equal(String.fromCharCode(...c.files[0].bytes.subarray(0, 4)), 'RIFF');
  assert.equal(c.plan.counter, 1000);
  assert.deepEqual(c.plan.rows.map((r) => [r.name, r.category, r.frames, r.channels, r.gain]), [['Kick: hard?', 1, 14400, 1, 2], ['hat', 6, 4410, 2, 0]]);
  // without the unit (not connected): no import numbers, every file the unit can take
  const offline = S.cardImport(plan, null);
  assert.equal(offline.plan.counter, null);
  assert.equal(offline.files.length, 2);
  // the unit's own import (simulated): the files' names, IMPORT category, new import numbers
  const imported = [[700, 'Kick_ hard_', 14400, 1, 48000, 1001], [701, 'hat', 4410, 2, 44100, 1002], [702, 'Other', 4410, 2, 44100, 1003]];
  for (const [t, name, n, ch, rate, counter] of imported) {
    sim.records[t] = S.encodeRecord({ address: S.MEM_START + 0x100000 * (t - 699), size: n * 2, start: 0, end: n - 1, endMax: n - 1, rate, channels: ch, gain: 0, id: new Uint8Array(12), counter });
    sim.headers[t] = S.encodeHeader({ name, category: 0, type: 2 });
  }
  const now = await S.readUserSlots(io);
  const m = S.matchCardImport(c.plan, now);
  assert.deepEqual(m.matches.map((x) => [x.row.name, x.slot.tone]), [['Kick: hard?', 700], ['hat', 701]]);
  assert.equal(m.missing.length, 0);
  await S.applyCardImport(io, m.matches);
  sim.powerCycle(); // saved (03)
  const done = await S.readUserSlots(io);
  const k = done.find((s) => s.tone === 700);
  assert.deepEqual([k.header.name, k.header.category, k.record.gain, k.record.start, k.record.end, k.record.counter], ['Kick: hard?', 1, 2, 5, 9000, 1001]);
  // a plan made without the unit matches by name and length only
  assert.deepEqual(S.matchCardImport({ ...offline.plan }, now).matches.map((x) => x.slot.tone), [700, 701]);
  assert.deepEqual(S.matchCardImport({ ...offline.plan, rows: [{ ...offline.plan.rows[1], file: 'nothing' }] }, now).matches, []);
});

test('a TR-8S sample as a Head Library item keeps its settings', async () => {
  const { libraryPatch } = await import('../js/devices/defs/roland-tr-8s-ui.js');
  const slot = { tone: 700, header: { name: 'Kick 1', category: 1, loop: 0 }, record: { rate: 48000, channels: 1, size: 9600, gain: -3, start: 4, end: 4000 } };
  const x = libraryPatch({ id: 'roland-tr-8s', maker: 'Roland', model: 'TR-8S', type: 'drm' }, slot, 'BD');
  assert.equal(x.patch.kind, 'sample');
  assert.equal(x.patch.category.id, 'drums');
  assert.equal(x.patch.samples[0].id, x.id);
  assert.deepEqual(x.info.tr8s, { number: 701, category: 1, loop: 0, gain: -3, start: 4, end: 4000 });
  assert.equal(x.info.device, 'roland-tr-8s');
});
