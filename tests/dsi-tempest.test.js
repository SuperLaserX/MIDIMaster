// Dave Smith Instruments Tempest (js/devices/defs/dsi-tempest.js, data dsi-tempest-data.js generated from its Main OS
// 1.5.0.2): the sound's 127 parameters and name, the bit-stream and its packing (with the OS export's odd last group,
// from a message its export produced in unicorn), the sample control, the translator; and, when the OS is in re/, the
// data held to the OS's parameter table. tools/sequential/check_tempest.mjs runs both directions through the OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as T from '../js/devices/defs/dsi-tempest.js';
import { SOUND, SAMPLES } from '../js/devices/defs/dsi-tempest-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';

const sound = def.objects.find((o) => o.key === 'sound');
const k = (key) => sound.params.find((p) => p.key === key);

// the default sound named ABCDEFGHIJKLMNOPQRST, as the OS's own export (0x9D040C74) sends it
const OS_EXPORT = 'f001286000241900104906000204143500205006060000000001783c1000400a007c01007801000070787f21400000400100507c0001000000000000714800000040080700027f000000000000007f000000000029003f007c01600f28007f007803401f0a007e0070070000000000001805000000000000000000004000000000004161511058341e114965531259743e21516904140a7400210069f7';

test('Tempest sound: 127 parameters in a 128-byte bit-stream, every one placed once', () => {
  assert.deepEqual(SOUND.map((r) => r[0]), Array.from({ length: 127 }, (_, p) => p));
  const bits = SOUND.reduce((n, r) => n + r[1], 0);
  assert.ok(bits <= 110 * 8, `${bits} bits before the name`);
  assert.equal(T.SOUND_SIZE, 147);
  const owned = new Set();
  for (const p of sound.params) for (let b = p.offset; b < p.offset + p.size; b++) { assert.ok(!owned.has(b), `byte ${b}`); owned.add(b); }
  for (let b = 0; b < 127; b++) assert.ok(owned.has(b), `byte ${b} has a control`);
  assert.equal(k('p0').options[36][1], 'C3');
  assert.equal(k('p50').options.length, 58);
  assert.equal(k('p92').options.length, 23);
});

test('Tempest bit-stream and messages round-trip', () => {
  let seed = 3;
  const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * (n + 1)); };
  for (let i = 0; i < 40; i++) {
    const d = T.initSound();
    for (const [p, , , , , max] of SOUND) d[p] = rnd(max);
    for (let c = 0; c < 20; c++) d[127 + c] = 32 + rnd(94);
    const f = T.soundFrame(d);
    assert.equal(f.length, 157);
    assert.ok(T.isSound(f));
    assert.deepEqual(T.decodeSound(Uint8Array.from(f)), d);
  }
});

test('Tempest: a sound exported by the OS reads back whole (its last group\'s top bits at 2 and 3)', () => {
  const raw = Uint8Array.from(Buffer.from(OS_EXPORT, 'hex'));
  assert.ok(T.isSound(raw));
  const d = T.decodeSound(raw);
  assert.equal(T.nameOf(d), 'ABCDEFGHIJKLMNOPQRST');
  const want = T.initSound(); T.setName(want, 'ABCDEFGHIJKLMNOPQRST');
  assert.deepEqual(d, want);
  assert.deepEqual(T.soundFrame(d).slice(0, 4 + 8 * 18), Array.from(raw.subarray(0, 4 + 8 * 18)), 'the editor packs the first 18 groups as the OS does');
  assert.equal(sound.receive(raw)[127], 65);
  assert.match(def.describe(raw), /Tempest sound ABCDEFGHIJKLMNOPQRST/);
});

test('Tempest sample control: bank x 128 + index over the 464 samples', () => {
  const p = k('p14');
  assert.equal(p.options.length, 464);
  assert.equal(SAMPLES[463], '464. VS 95');
  const d = T.initSound();
  p.set(d, 300);
  assert.deepEqual([d[14], d[15]], [300 & 127, 2]);
  assert.equal(p.get(d), 300);
});

test('Tempest translator and demo unit', () => {
  const d = T.initSound();
  const c = sound.toCommon(d);
  assert.deepEqual(sound.fromCommon(c, new Uint8Array(T.SOUND_SIZE)).data, d);
  assert.ok(sound.fromCommon({ ...c, extra: undefined }, d).report.mapped.includes('cutoff'));
  const sim = def.simulate();
  const e = T.initSound(); T.setName(e, 'Kick 2');
  sim.handle(T.soundFrame(e));
  assert.equal(T.nameOf(sim.state.sound), 'Kick 2');
});

const OS = 're/sequential/tempest/fw/Tempest_OS_1.5.0.2/Tempest_Main_1.5.0.2.syx';
test('Tempest data against its OS table (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Tempest OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const rec = (p) => [0, 4, 8].map((o) => u.readUInt32LE(0x736ec + 20 * p + o));
  for (const [p, bits, , , def0, max] of SOUND) assert.deepEqual([bits, max, def0], [rec(p)[0] & 15, rec(p)[1], rec(p)[2]], `parameter ${p}`);
  for (let i = 0; i < 20; i++) assert.deepEqual(rec(127 + i).slice(0, 2), [7, 127], `name character ${i}`);
  assert.equal(rec(156)[1] + 1, SAMPLES.length);
});

// ------------------------------------------------------------------ beats and projects (js/devices/defs/dsi-tempest-beat.js)
// tools/sequential/check_tempest_beats.mjs runs the OS's own export and import against this codec.
import * as BT from '../js/devices/defs/dsi-tempest-beat.js';
import { BASIC_BEAT, BEAT as BEAT_TEXTS, NOTE } from '../js/devices/defs/dsi-tempest-beat-data.js';

const beatObj = def.objects.find((o) => o.key === 'beat');
const projObj = def.objects.find((o) => o.key === 'project');
const hex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
// a project the OS's 5E sender (0x9D042AA8) produced: 98.5 BPM, play lists 1 and 3 with steps, 2 and 4 empty (FEFE
// at the very end: its top bits where the Tempest's flush puts them)
const OS_PROJECT = 'f001285e2000050000035901000203040506010301345a0101020000000306090c0f121500181b1e2124272a7e2d7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f1f7f7f7f7f7f4669007874757265205000726f6a65637420002020202000020000024669787475720065206c697374200031202020202020000100020203040000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000030000000007e7e0000024669787475720065206c697374200033202020202020000300040200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000030000000007e7e00f7';

function randomBeat(seedIn, events) {
  let seed = seedIn;
  const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * (n + 1)); };
  let d = BT.initBeat();
  for (const p of beatObj.params) {
    if (p.options) p.set(d, p.options[rnd(p.options.length - 1)][0]);
    else p.set(d, p.min + rnd(p.max - p.min));
  }
  for (let i = 0; i < 28; i++) d[BT.NAME_AT + i] = 33 + rnd(93);
  for (let s = 0; s < 32; s++) for (const [p, , , , , max] of SOUND) d[BT.soundAt(s) + p] = rnd(max);
  const evs = [];
  for (let k = 0; k < events; k++) evs.push({ step: k % 384, w: BT.eventWords({ sound: (k * 7) % 32, tuning: rnd(120), timeShift: rnd(15), duration: 1 + rnd(254), velocity: rnd(127), spare1: 0, fx1: rnd(127), fx2: rnd(127), grid32: rnd(1), reverse: rnd(1), fx3: rnd(127), fx4: rnd(127), spare3: 0 }) });
  d = BT.withEvents(d, evs);
  return d;
}

test('Tempest beat: the OS\'s own Basic Beat (its 5F export) reads as the OS holds it', () => {
  const raw = hex(BASIC_BEAT);
  assert.ok(BT.isBeat(raw));
  const d = BT.decodeBeat(raw);
  assert.equal(BT.beatName(d), 'Basic Beat');
  assert.equal(BT.tempoOf(d), 1200);
  assert.deepEqual([d[BT.H.quantize], d[BT.H.beats], d[BT.H.noteValue], d[BT.H.seqLen], d[BT.H.beatVolume], d[BT.H.delayTime], d[BT.H.root]], [3, 4, 4, 1, 127, 3, 48]);
  assert.deepEqual(Array.from(d.subarray(BT.ROWS_AT, BT.ROWS_AT + 32)), Array.from({ length: 32 }, (_, i) => i), 'the Beat Events rows 1-32 show A1-B16');
  const pad0 = BT.PAD_AT;
  assert.deepEqual([d[pad0 + BT.P.volume], d[pad0 + BT.P.pan], d[pad0 + BT.P.delayOn], d[pad0 + BT.P.type]], [120, 64, 1, 16]);
  assert.equal(BT.eventCount(d), 0);
  assert.match(def.describe(raw), /Tempest beat Basic Beat/);
  assert.equal(beatObj.receive(raw).length, d.length);
});

test('Tempest beat messages round-trip (5F and 5C), with event chunks of 400', () => {
  for (const [i, n] of [[1, 0], [2, 5], [3, 399], [4, 400], [5, 401], [6, 1200]]) {
    const d = randomBeat(i * 77, n);
    const count = BT.eventCount(d);
    for (const pad of [null, 7]) {
      const f = BT.beatFrame(d, pad);
      assert.equal(f[3], pad == null ? 0x5f : 0x5c);
      const back = BT.decodeBeat(Uint8Array.from(f));
      assert.deepEqual(back, d, `beat ${i} (${count} events, ${pad == null ? '5F' : '5C'})`);
    }
    // the stream: 538 words, then ceil((count + 1) / 400) chunks (a full chunk of 400 is followed by another)
    const s = BT.beatStream(d);
    const chunks = [];
    let pos = 2 * 538;
    for (;;) { const c = (s[pos] << 8) | s[pos + 1]; chunks.push(c); pos += 2 * c; if (c <= 2000) break; }
    assert.equal(chunks.length, Math.floor(count / 400) + 1, `chunks for ${count} events`);
    assert.equal(s.length - pos, 32 * 128, 'then 32 sounds of 128 bytes');
  }
});

test('Tempest beat: events stay as the OS stores them (sorted, one per sound and step, 8 a step, steps 0-383)', () => {
  const w = (sound) => BT.newEvent(sound);
  const d = BT.withEvents(BT.initBeat(), [
    { step: 10, w: w(3) }, { step: 2, w: w(1) }, { step: 10, w: w(3) }, // a second note of sound 3 at step 10: left out
    ...Array.from({ length: 9 }, (_, k) => ({ step: 50, w: w(k) })), // 9 at one step: 8 kept
    { step: 384, w: w(0) }, { step: 5, w: [0, 0, 0, 0] }, // past the end; duration 0 (no note)
  ]);
  const ev = BT.eventsOf(d);
  assert.deepEqual(ev.map((e) => e.step), [2, 10, ...Array(8).fill(50)]);
  const f = BT.eventFields(BT.newEvent(5, 90));
  assert.deepEqual([f.sound, f.velocity, f.duration, f.tuning, f.timeShift], [5, 90, 2, 60, 7]);
  assert.deepEqual(BT.eventWords(f), BT.newEvent(5, 90));
  assert.equal(NOTE[2].texts[60], '0'); assert.equal(NOTE[3].texts[127], '-1'); assert.equal(NOTE[7].texts[7], '0');
});

test('Tempest beat parameters: every setting byte has one control (or a name box), values from the OS\'s texts', () => {
  const owned = new Set();
  for (const p of beatObj.params) for (let b = p.offset; b < p.offset + p.size; b++) { assert.ok(!owned.has(b), `byte ${b} (${p.key})`); owned.add(b); }
  for (let b = 0; b < BT.SOUNDS_AT; b++) if (b < BT.NAME_AT || b >= BT.ROWS_AT) assert.ok(owned.has(b), `byte ${b} has a control`);
  const k = (key) => beatObj.params.find((p) => p.key === key);
  assert.equal(k('b_swing').options[12][1], '75.0%');
  assert.equal(k('b_scale').options.length, 36);
  assert.equal(k('pad0_pan').options[0][1], '64L');
  assert.equal(k('pad31_voice').options[1][1], 'V1');
  assert.equal(k('pad0_fx1_dest').options.length, 58);
  assert.equal(k('bfx1_source').options.length, 12);
  assert.equal(k('tempo').format(1205), '120.5');
  assert.deepEqual(k('b_noteValue').options.map(([v]) => v), [2, 3, 4]);
  const d = BT.initBeat(); d[BT.H.noteValue] = 2; d[BT.H.seqLen] = 7; // quarter notes, 8 bars: at most 4 beats
  assert.equal(k('b_beats').dynamic(d).max, 4);
  assert.equal(BEAT_TEXTS[0x26].texts[0], 'Kick');
  assert.equal(beatObj.notLive, true);
  assert.equal(beatObj.fetchOnOpen, false);
});

test('Tempest project: the OS\'s own 5E export reads whole (its odd last group), and the editor\'s messages round-trip', () => {
  const raw = hex(OS_PROJECT);
  assert.ok(BT.isProject(raw));
  const d = BT.decodeProject([raw]);
  assert.equal(BT.projectName(d), 'Fixture Project');
  assert.equal(BT.tempoOf(d), 985);
  assert.deepEqual([d[BT.PJ.swing], d[BT.PJ.unused2], d[BT.PJ.playList], d[BT.PJ.beatQuantize], d[BT.PJ.quantize], d[BT.PJ.noteRecQuantize], d[BT.PJ.beatRoll], d[BT.PJ.distortion], d[BT.PJ.compression],
    d[BT.PJ.bpmSource], d[BT.PJ.swingSource], d[BT.PJ.distortionSource], d[BT.PJ.compressionSource], d[BT.PJ.nextBeat]], [6, 1, 1, 2, 3, 4, 5, 90, 180, 1, 1, 2, 0, 3]);
  assert.deepEqual(Array.from(d.subarray(BT.RESERVED_AT, BT.RESERVED_AT + 16)), Array.from({ length: 16 }, (_, i) => i * 3));
  assert.deepEqual([0, 1, 2, 3].map((l) => [BT.listName(d, l), BT.listSteps(d, l)]), [['Fixture list 1', 3], ['Play List 2', 0], ['Fixture list 3', 2], ['Play List 4', 0]]);
  const o = BT.LISTS_AT + 2 * BT.LIST_SIZE;
  assert.deepEqual([d[o], d[o + 21], d[o + 22], d[o + 23], d[o + 24]], [2, 3, 0, 4, 2]);
  // the editor writes the word the OS's import expects after each play list with steps, and reads it back
  const full = BT.withBeats(d, Array.from({ length: 16 }, (_, b) => (b % 5 ? null : randomBeat(b, b * 3))));
  const frames = BT.projectFrames(full);
  assert.equal(frames.length, 1 + 4);
  assert.deepEqual(BT.decodeProject(frames.map((f) => Uint8Array.from(f))), full);
  assert.equal(BT.projectStream(d, true).length - BT.projectStream(d, false).length, 2 * 2, 'one word more for each of the 2 play lists with steps');
  assert.deepEqual(BT.decodeProject([Uint8Array.from(BT.projectFrames(d, false)[0])]).subarray(0, BT.PROJECT_FIXED), d.subarray(0, BT.PROJECT_FIXED), 'the OS\'s layout reads too');
});

test('Tempest beat and project: Head Library items, parts and translators', () => {
  const beat = randomBeat(9, 20);
  const proj = BT.withBeats(BT.initProject().subarray(0, BT.PROJECT_FIXED), Array.from({ length: 16 }, (_, b) => (b < 2 ? randomBeat(b + 20, 4) : null)));
  const msgs = [BT.beatFrame(beat), T.soundFrame(T.initSound()), ...BT.projectFrames(proj)].map((m) => Uint8Array.from(m));
  assert.ok(msgs.every((m) => def.recognise(m)));
  const items = def.libraryItems(msgs);
  assert.deepEqual(items.map((it) => it.object), ['beat', 'project', 'sound']);
  assert.deepEqual(items[0].data, beat);
  assert.deepEqual(items[1].data, proj);
  const parts = def.libraryParts(items[0]);
  assert.equal(parts.length, 32);
  assert.deepEqual(parts[3].data, BT.beatSound(beat, 3));
  assert.equal(parts[3].role, 'Sound A4');
  assert.equal(def.libraryParts(items[1]).length, 2);
  // translators: exact within the family, mixer and tempo from another model
  for (const [obj, d] of [[beatObj, beat], [projObj, proj]]) {
    const c = obj.toCommon(d);
    assert.deepEqual(obj.fromCommon(c, obj.init()).data, d);
    const other = obj.fromCommon({ ...c, extra: undefined, tempo: 133.3 }, obj.init());
    assert.equal(BT.tempoOf(other.data), 1333);
    assert.ok(other.report.dropped.length);
  }
  const c = beatObj.toCommon(beat);
  assert.equal(c.parts.length, 32);
  const back = beatObj.fromCommon({ ...c, extra: undefined }, BT.initBeat()).data;
  assert.equal(back[BT.PAD_AT + BT.P.volume], beat[BT.PAD_AT + BT.P.volume]);
  // demo unit
  const sim = def.simulate();
  sim.handle(BT.beatFrame(beat));
  assert.equal(BT.beatName(sim.state.beat), BT.beatName(beat));
});

// a sound file the OS's file export (0x9D040F20) sent: /S/Kicks/Fixture Kick, the Basic sound renamed
const OS_SOUND_FILE = 'f001286316002f532f4b69636b00732f4669787475007265204b69636b000024190010490604000414350020500c06000000000178203c00400a007c01700001000070787f0121000040010050017c01000000000062004800000040080107027f000000000000007f000000005200003f007c0160500f007f00780340141f007e007007000000000000180500000000000000000040000000000000465a341e5e1717414b1174780d020140200010080402004000f7';

test('Tempest saved files (61 / 62 / 63): the OS\'s sound file export reads, the editor\'s files round-trip', () => {
  const raw = hex(OS_SOUND_FILE);
  assert.ok(BT.isFile(raw) && def.recognise(raw));
  const f = BT.decodeFile(raw);
  assert.equal(f.kind, 'sound');
  assert.equal(f.path, '/S/Kicks/Fixture Kick');
  const want = T.initSound(); T.setName(want, 'Fixture Kick');
  assert.deepEqual(f.data, want);
  assert.match(def.describe(raw), /Tempest sound file \/S\/Kicks\/Fixture Kick/);
  assert.deepEqual(sound.receive(raw), want);
  const beat = randomBeat(31, 450);
  const proj = BT.withBeats(BT.initProject().subarray(0, BT.PROJECT_FIXED), Array.from({ length: 16 }, (_, b) => randomBeat(b + 40, b * 30)));
  for (const [kind, data] of [['beat', beat], ['project', proj], ['sound', want]]) {
    const path = BT.filePath(kind, BT.FOLDERS[kind][2], `Round ${kind}`);
    const back = BT.decodeFile(Uint8Array.from(BT.fileFrame(kind, path, data)));
    assert.equal(back.path, path);
    assert.deepEqual(back.data, data, kind);
  }
  const items = def.libraryItems([raw, Uint8Array.from(BT.fileFrame('beat', '/B/Beats 1/Lib', beat))]);
  assert.deepEqual(items.map((it) => [it.object, it.name]), [['sound', 'Fixture Kick'], ['beat', 'Lib']]);
  assert.ok(beatObj.actions.some((a) => /file/.test(a.label)) && projObj.actions.some((a) => /file/.test(a.label)) && sound.actions.some((a) => /file/.test(a.label)));
});
