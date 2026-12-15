// Roland MC-303 (queue row 56): the sequencer section. Tables, songs and user patterns to messages and back, the byte
// names from the OS and the manual, the simulator's bulk-receive rule, the guided Send against the simulator, the
// groove pages' reads. Synthetic data only (the unit's backups stay in re/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SQ from '../js/devices/defs/roland-mc303-seq.js';
import { mc303Simulator } from '../js/devices/defs/roland-mc303-sim.js';
import { rq1, dt1, parseDt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { encodeEvents, decodeEvents } from '../js/devices/defs/roland-mc303-pattern.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const P = (k, key) => obj(k).params.find((p) => p.key === key);

function connect(sim) {
  const sent = [];
  const client = {
    async request(bytes, opts) {
      sent.push(Array.from(bytes));
      const replies = sim.handle(Uint8Array.from(bytes)) || [];
      for (const r of replies) opts.collect?.(null, Uint8Array.from(r));
      if (!replies.length) throw new Error('timeout');
      return {};
    },
  };
  const g = { client, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); } };
  return { api: { g, ctx: { deviceId: 0x10 }, send: (m) => { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); }, setBusy: () => {}, toast: () => {} }, sent };
}

test('pattern references: kinds and labels as the MC-303 shows its banks', () => {
  assert.equal(SQ.refLabel(0, 0), 'A-01 Goa Trance Pattern 1');
  assert.equal(SQ.refLabel(0, 50).slice(0, 4), 'B-01');
  assert.equal(SQ.refLabel(1, 0), 'E-01 Goa Trance Drums Pattern');
  assert.equal(SQ.refLabel(3, 0), 'L-01 Variation');
  assert.equal(SQ.refLabel(3, 299), 'Q-50 Variation');
  assert.equal(SQ.refLabel(4, 49), 'U-50 User pattern');
  assert.equal(SQ.refChoices().length, 133 + 211 + 300 + 50);
  const p = P('songSetups', 's0_rt');
  assert.ok(p);
  // a reference parameter reads and writes the kind byte and four nibbles
  const d = SQ.patternSetsInit();
  const ref = P('patternSets', 'p2_5');
  writeParam(d, ref, SQ.refValue(SQ.KIND.VARIATION, 245));
  assert.deepEqual(Array.from(d.subarray((2 * 16 + 5) * 11, (2 * 16 + 5) * 11 + 5)), [3, 0, 0, 15, 5]);
  assert.equal(readParam(d, ref), 3245);
  assert.ok(ref.dynamic(d).options.some(([v, l]) => v === 3245 && l === 'P-46 Variation'));
});

test('every table to messages and back, byte for byte, at the unit\'s addresses', () => {
  const cases = [[SQ.VAR, SQ.variationsInit(), [0x10, 2, 0x2b, 0], 300], [SQ.RPS, SQ.rpsInit(), [0x11, 0x1d, 0x0f, 0], 480],
    [SQ.PSET, SQ.patternSetsInit(), [0x12, 0x1d, 0x0f, 0], 480], [SQ.SSET, SQ.songSetupsInit(), [0x13, 9, 0, 0], 10],
    [SQ.PSU, SQ.patternSetupsInit(), [0x14, 0x31, 0x47, 0], 450]];
  for (const [t, d0, last, count] of cases) {
    const d = Uint8Array.from(d0, (x, i) => (x + i * 7) & (t.aa === SQ.PSU.aa || t.aa === SQ.SSET.aa ? 0x0f : 0x0f));
    const msgs = SQ.tableToMsgs(t.aa, d);
    assert.equal(msgs.length, count, `${t.aa.toString(16)} messages`);
    assert.deepEqual(Array.from(parseDt1(msgs.at(-1), [0, 3]).addr), last);
    assert.deepEqual(SQ.tableFromMsgs(t.aa, msgs.map((m) => Uint8Array.from(m)), d0), d, `${t.aa.toString(16)} round trip`);
  }
});

test('byte names: pattern setup parts, pattern set arpeggio, RPS pad part, song setup, variation mutes', () => {
  // the part setup's realtime modify bytes and the knob numbers the OS gives them (F966A7)
  const cut = P('patternSetups', 'u0_1_cut');
  assert.equal(cut.offset, SQ.PSU.header + 4);
  assert.equal(cut.knob, 3);
  assert.equal(P('patternSetups', 'u0_1_res').knob, 4);
  assert.equal(P('patternSetups', 'u0_1_lrate').knob, 0);
  assert.equal(P('patternSetups', 'u0_R_tone').offset, SQ.PSU.header + 7 * 20 + 18, 'part R is the 8th part');
  assert.ok(P('patternSetups', 'u0_R_tone').options.some(([v, l]) => v === 0x4000 && /TR909/.test(l)));
  assert.equal(P('patternSetups', 'u0_1_porta').format(127), 'ON (127)');
  assert.equal(P('patternSetups', 'u3_tempo').format(13500), '135.00 BPM');
  // pattern sets: the set's arpeggio settings are sent with every pad: a change writes all 16
  const d = SQ.patternSetsInit();
  writeParam(d, P('patternSets', 'p1_style'), 27);
  for (let k = 0; k < 16; k++) assert.equal(d[(16 + k) * 11 + 5], 27);
  assert.equal(P('patternSets', 'p1_style').options[33][1], 'LIMITLESS');
  assert.equal(P('patternSets', 'p1_motif').options[33][1], '34 BASS+UP+TOP');
  assert.equal(P('patternSets', 'p1_beat').options[72][1], '73 RANDOM');
  assert.equal(P('patternSets', 'p1_octave').format(0x3d), '-3');
  // RPS pads: the part (1 = R, 2-8 = parts 1-7), as the data ROM's phrases are drums on R (1) or parts on 1 (2)
  assert.deepEqual(P('rpsSets', 'r0_0_part').options.slice(0, 2), [[1, 'P-R'], [2, 'P-1']]);
  // song setup: types, levels, tempo
  assert.equal(P('songSetups', 's2_ct').options[5][1], 'Flanger');
  const ss = SQ.songSetupsInit();
  assert.equal(readParam(ss, P('songSetups', 's0_tempo')), 12000);
  // a variation as Variation Write made it at the unit (U-50 with parts 2, 3 and SD muted; synthetic copy of the layout):
  // word A (05-08) the part mute by part code, word B (09-12) the rhythm mute in its low byte
  const v = SQ.variationsInit();
  v.set([4, 0, 0, 3, 1, 0, 0, 0, 6, 0, 0, 0x0f, 0x0d], 0);
  assert.deepEqual(['R', '1', '2', '3', '4'].map((p) => readParam(v, P('variations', `v0_pm${p}`))), [0, 0, 1, 1, 0], 'parts 2 and 3 muted');
  assert.equal(readParam(v, P('variations', 'v0_rm0')), 1, 'BD plays');
  assert.equal(readParam(v, P('variations', 'v0_rm1')), 0, 'SD muted (FD = 1111 1101)');
  assert.equal(readParam(v, P('variations', 'v0_rmx')), 0, 'the high byte, kept');
  const w = Uint8Array.from(v);
  writeParam(w, P('variations', 'v0_pmR'), 1);
  assert.deepEqual(Array.from(w.subarray(5, 9)), [0, 2, 0, 6], 'part R is bit 9');
  // the pattern setup header has the same two words
  const u = SQ.patternSetupsInit();
  u.set([0, 0, 0, 6, 0, 0, 0x0f, 0x0d], 5);
  assert.equal(readParam(u, P('patternSetups', 'u0_pm3')), 1);
  assert.equal(readParam(u, P('patternSetups', 'u0_rm1')), 0);
});

test('songs: 16 steps a packet, back from the messages', () => {
  const steps = Array.from({ length: 20 }, (_, i) => ({ kind: SQ.KIND.VARIATION, n: 231 + i, rest: [0, 0, 0] }));
  const msgs = SQ.songToMsgs(steps, 4);
  assert.equal(msgs.length, 2);
  assert.deepEqual(Array.from(parseDt1(msgs[1], [0, 3]).addr), [0x15, 4, 1, 0]);
  assert.deepEqual(Array.from(parseDt1(msgs[0], [0, 3]).data).slice(0, 8), [3, 0, 0, 14, 7, 0, 0, 0]);
  assert.deepEqual(SQ.songFromMsgs(msgs.map((m) => Uint8Array.from(m)), 4), steps);
  assert.deepEqual(SQ.songFromMsgs(msgs.map((m) => Uint8Array.from(m)), 3), []);
});

test('simulator: the sequencer answers; DT1s are taken only while waiting for a bulk dump, which keeps what it is not sent', () => {
  const sim = mc303Simulator();
  const reply = sim.handle(Uint8Array.from(SQ.seqRq1(0x10, [0x12, 0x1d, 0x0f, 0], [0, 0, 0, 0x0a])));
  assert.equal(reply.length, 1);
  assert.equal(parseDt1(reply[0], [0, 3]).data.length, 11);
  assert.equal(sim.handle(Uint8Array.from(SQ.seqRq1(0x10, [0x15, 9, 0, 0], [0, 0, 0x3e, 7]))).length, 0, 'an empty song sends nothing');
  const before = sim.sequencer();
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0x13, 0, 0, 0], [7, 1, 2, 3, 4, 5, 2, 14, 14, 0])));
  assert.deepEqual(sim.sequencer().tables[SQ.SSET.aa], before.tables[SQ.SSET.aa], 'ignored outside bulk receive');
  assert.equal(before.songs[0].length, 4);
  sim.bulkReceive(true);
  assert.equal(sim.sequencer().songs[0].length, 4, 'bulk receive keeps the songs (row 56j: not what the manual says)');
  assert.ok(sim.sequencer().patterns[0].length > 0, 'and the user patterns');
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0x13, 0, 0, 0], [7, 1, 2, 3, 4, 5, 2, 14, 14, 0])));
  assert.equal(sim.sequencer().tables[SQ.SSET.aa][0], 7);
  // a song's first packet starts it anew: a shorter song replaces a longer one
  for (const m of SQ.songToMsgs([{ kind: 0, n: 5, rest: [0, 0, 0] }], 0)) sim.handle(Uint8Array.from(m));
  assert.deepEqual(sim.sequencer().songs[0], [{ kind: 0, n: 5, rest: [0, 0, 0] }]);
  assert.equal(sim.sequencer().songs[1].length, 2, 'song 2 kept');
});

test('user pattern U-01 from the simulator into the groove model (setup tempo and tones, events, the drum part)', async () => {
  const sim = mc303Simulator();
  const { api } = connect(sim);
  const p = await def.groove.patterns.read(api, 'U', 0);
  assert.equal(p.name, 'U-01');
  assert.equal(p.ppq, 96);
  assert.equal(p.tempo, 120);
  assert.equal(p.length, 384);
  assert.equal(p.parts.find((x) => x.key === 'R').kit, 1, 'TR909 set');
  assert.ok(p.events.some((e) => e.part === 'R' && e.note === 36 && e.tick === 0));
  assert.ok(p.events.some((e) => e.part === '1' && e.note === 48 && e.tick === 144));
  const empty = await def.groove.patterns.read(api, 'U', 5);
  assert.equal(empty.events.length, 0);
  assert.equal(empty.length, 384, 'an empty pattern: one bar');
});

test('guided Send against the simulator: only the changed records, paced; read back what was sent', async () => {
  const sim = mc303Simulator();
  const { api, sent } = connect(sim);
  // an edit on the Song page and a new pattern on U-02 (kept in the editor's copy), then Send
  await def.groove.songs.read(api, 0);
  const asked = [];
  const ui = {
    ask: async (title, lines, buttons) => {
      asked.push(title);
      if (title === 'Put the MC-303 in receive') { sim.bulkReceive(true); return 'send'; } // the user at the unit
      return buttons.at(-1)[0];
    },
    progress: () => {},
  };
  def.groove.songs.keep(api, 2, { steps: [{ pattern: SQ.refValue(SQ.KIND.USER, 1), rest: [0, 0, 0] }] });
  def.groove.patterns.keep(api, 'U', 1, { ...T.userPattern(SQ.patternSetupsInit(), null, 1), events: [{ part: '2', tick: 0, note: 60, vel: 99, offVel: 99, gate: 48 }] });
  assert.deepEqual(def.groove.batch.pending(api).map((it) => it.label), ['U-02', 'Song 3']);
  const n0 = sent.length;
  const r = await T.sendSequencer(api, { ui, gap: 0 });
  assert.equal(r.differ, 0, 'read back equals what was sent');
  assert.deepEqual(asked, ['Send to the MC-303', 'Put the MC-303 in receive', 'Sent'], 'no whole copy: no check, nothing read first');
  assert.deepEqual(def.groove.batch.pending(api), [], 'sent: nothing left to send');
  const mem = sim.sequencer();
  assert.deepEqual(mem.songs[2], [{ kind: 4, n: 1, rest: [0, 0, 0] }]);
  assert.equal(mem.songs[0].length, 4, 'the songs the unit had are kept');
  assert.ok(mem.patterns[0].length > 0 && mem.patterns[1].length > 0, 'U-01 kept, U-02 written');
  const dt1s = sent.slice(n0).filter((m) => m[5] === 0x12 && m[6] !== 0);
  // U-02: its data (one packet; its setup equals the defaults the editor started from), song 3: its steps
  assert.deepEqual(dt1s.map((m) => m[6].toString(16)), ['15', '41'], 'only the changed records, in the unit\'s order');
  assert.equal(r.sent, 2);
  // the pause after each message grows with its size: 45 ms and 4 ms a data byte
  assert.equal(SQ.sendGap(dt1([0, 3], 0x10, [0x10, 0, 0, 0], Array(13).fill(0))), 97);
  assert.equal(SQ.sendGap(dt1([0, 3], 0x10, [0x40, 0, 0, 0], Array(128).fill(0))), 557);
  const all = SQ.memoryMsgs(mem);
  assert.ok(SQ.sendSeconds(all) > 120 && SQ.sendSeconds(all) < 240, `the whole memory about 3 min (${SQ.sendSeconds(all)} s)`);
  // cancelled: nothing sent
  const sim2 = mc303Simulator();
  const c2 = connect(sim2);
  const r2 = await T.sendSequencer(c2.api, { ui: { ask: async () => 'cancel' }, gap: 0 });
  assert.ok(r2.cancelled);
  assert.equal(c2.sent.length, 0);
});

test('tables as editor objects: read from the unit; variations and pattern setups put the sound module back', async () => {
  const sim = mc303Simulator();
  const { api, sent } = connect(sim);
  api.g.loadedKeys.add('parts');
  api.g.objectData.parts = (await import('../js/devices/defs/roland-mc303-sm.js')).partsDefaults();
  const d = await obj('patternSetups').fetch(api);
  assert.equal(readParam(d, P('patternSetups', 'u0_tempo')), 12000);
  assert.ok(sent.some((m) => m[5] === 0x12 && m[6] === 0x00 && m[7] === 0x48), 'the 48 bulk sent back after the read');
  const ps = await obj('patternSets').fetch(api);
  assert.equal(ps.length, 30 * 16 * 11);
  assert.ok(obj('variations').notLive && obj('variations').actions.some((a) => a.label.includes('guided')));
  // .syx and the library split
  const syx = obj('songSetups').toSyx(SQ.songSetupsInit(), { deviceId: 0x10 });
  assert.equal(syx.filter((b) => b === 0xf0).length, 10);
  const items = T.libraryItems([Uint8Array.from(dt1([0, 3], 0x10, [0x13, 0, 0, 0], Array(10).fill(0)))]);
  assert.equal(items[0].label, 'Song setup');
});

test('songs and pads pages: reads from the simulator', async () => {
  const sim = mc303Simulator();
  const { api } = connect(sim);
  const song = await def.groove.songs.read(api, 1);
  assert.deepEqual(song.steps.map((s) => s.pattern), [4000, 3000]);
  const pat = await def.groove.songs.pattern(api, 4000);
  assert.equal(pat.name, 'U-01');
  // preset patterns are not readable over MIDI: they come from the data ROM, asked for (here declined)
  await assert.rejects(def.groove.songs.pattern({ ...api, confirm: async () => false }, 0), /No data ROM/);
  const rps = await def.groove.pads[0].read(api, 0);
  assert.equal(rps.pads.length, 16);
  assert.equal(rps.pads[0].part, 1);
  const pset = await def.groove.pads[1].read(api, 3);
  assert.equal(pset.pads[4].target, 4);
  assert.ok(def.groove.transport.start()[0] === 0xfa);
  assert.ok(def.groove.motion.controls.some((c) => c.key === 'knob3' && c.label === 'Cutoff'));
  assert.ok(rq1);
});

test('sequencer tables: whole-table translators between MC-303s, dropped elsewhere', () => {
  const d = SQ.patternSetsInit();
  d[5] = 7;
  const c = obj('patternSets').toCommon(d);
  assert.equal(c.kind, 'sequence');
  const back = obj('patternSets').fromCommon(c, SQ.patternSetsInit());
  assert.deepEqual(back.data, d);
  const other = obj('rpsSets').fromCommon(c, null);
  assert.deepEqual(other.data, SQ.rpsInit(), 'another table: nothing taken');
  assert.ok(other.report.dropped.length);
});

test('Send of one pattern keeps the other patterns\' setups (the Pattern setup page never read)', async () => {
  const sim = mc303Simulator();
  sim.bulkReceive(true);
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0x14, 0, 0, 0], [0, 3, 4, 11, 12, 0, 0, 0, 0, 15, 15, 15, 15, 0, 0, 0, 0, 0, 0, 0, 0])));
  sim.bulkReceive(false);
  const { api } = connect(sim);
  const p = await def.groove.patterns.read(api, 'U', 1);
  const ui = { ask: async (title, _l, buttons) => { if (title === 'Put the MC-303 in receive') sim.bulkReceive(true); return buttons.at(-1)[0]; }, progress: () => {} };
  // the page keeps the edit (events and tempo 100.00: 2710h) in the editor's copy; Send runs the guided send
  def.groove.patterns.keep(api, 'U', 1, { ...p, tempo: 100, events: [{ part: 'R', tick: 0, note: 36, vel: 100, offVel: 100, gate: 10 }] });
  const r = await T.sendSequencer(api, { ui, gap: 0 });
  assert.equal(r.differ, 0);
  const t = sim.sequencer().tables[SQ.PSU.aa];
  assert.deepEqual(Array.from(t.subarray(1, 5)), [3, 4, 11, 12], 'U-01 keeps 135.00 BPM');
  assert.deepEqual(Array.from(t.subarray(SQ.PSU.size + 1, SQ.PSU.size + 5)), [2, 7, 1, 0], 'U-02 at 100.00 BPM');
  assert.ok(p);
});

test('user patterns as the unit sends them: the events as a 7-bit stream; the bytes it records kept', () => {
  // synthetic events in the shape the unit recorded (U-50, 2026-12-10): two opening 80h steps, a note on part 1 with
  // its track in byte 3, a knob event on part R with bit 6 in the part byte and a byte 5, steps to the end, no 8Fh
  const ev = [[0, 0x80, 0, 0, 0, 0, 0, 0xff], [0, 0x80, 0, 0, 0, 0, 0, 0], [19, 65, 0, 2, 127, 64, 10, 0], [77, 0xfa, 0x49, 0, 3, 0x8b, 0, 120],
    [255, 0x80, 0, 0, 0, 0, 0, 0], [33, 0x80, 0, 0, 0, 0, 0, 0xff], [0, 0x80, 0, 0, 0, 0, 0, 0xff]].flat();
  const bytes = Uint8Array.from(ev);
  const midi = SQ.pack7(bytes);
  assert.equal(midi.length, Math.ceil((bytes.length * 8) / 7));
  assert.ok(midi.every((b) => b < 0x80));
  assert.deepEqual(midi.slice(0, 3), [0, 0x20, 0], 'the stream, highest bits first (00 80: 0000000 0100000 ...)');
  assert.deepEqual(SQ.unpack7(midi), bytes);
  // to messages of 128 bytes at (40 + n) 00 pp 00 and back
  const big = Uint8Array.from({ length: 1448 }, (_, i) => (i * 37) & 0xff);
  const msgs = SQ.userPatternMsgs(big, 49);
  assert.equal(msgs.length, 13);
  assert.deepEqual(msgs[1].slice(6, 10), [0x71, 0, 1, 0]);
  assert.deepEqual(SQ.userPatternBytes(msgs, 49), big);
  // the groove model keeps the recorded bytes and the length the ticks add up to
  const d = decodeEvents(bytes);
  assert.deepEqual(d.events, [{ part: '1', tick: 0, note: 65, vel: 127, offVel: 64, gate: 10, b3: 2 }, { part: 'R', tick: 19, ctl: 'knob3', value: 120, pb: 0x40, b5: 0x8b }]);
  assert.equal(d.length, 384);
  assert.deepEqual(decodeEvents(encodeEvents(d.events, d.length)).events, d.events);
});
