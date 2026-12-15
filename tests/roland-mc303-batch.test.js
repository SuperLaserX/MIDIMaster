// Roland MC-303 (queue row 56a): the editor keeps the sequencer memory it read (a dated Branch Library entry, opened
// again when the editor opens), edits batch up with a list of changes and Undo, a quick check of the unit's user
// patterns and songs before the one guided Send, and the editor playing a pattern itself through the sound module.
// Against the simulator and a library kept in memory; synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SQ from '../js/devices/defs/roland-mc303-seq.js';
import * as MEM from '../js/devices/defs/roland-mc303-memory.js';
import * as PV from '../js/devices/defs/roland-mc303-preview.js';
import * as SM from '../js/devices/defs/roland-mc303-sm.js';
import { mc303Simulator } from '../js/devices/defs/roland-mc303-sim.js';
import { dt1 } from '../js/core/midi/roland.js';
import { encodeEvents } from '../js/devices/defs/roland-mc303-pattern.js';

function fakeLibrary() {
  const rows = new Map();
  let id = 0;
  return {
    rows,
    async list(device) { return [...rows.values()].filter((e) => e.device === device).map((e) => ({ ...e })); },
    async put(e) { const row = { created: Date.now(), kind: 'sysex', notes: '', ...e, bytes: Uint8Array.from(e.bytes), id: ++id }; rows.set(row.id, row); return row.id; },
    async update(i, patch) { Object.assign(rows.get(i), patch); },
    async remove(i) { rows.delete(i); },
  };
}
function connect(sim, library = fakeLibrary()) {
  const sent = [];
  const events = [];
  const client = {
    async request(bytes, opts) {
      sent.push(Array.from(bytes));
      const replies = sim.handle(Uint8Array.from(bytes)) || [];
      for (const r of replies) opts.collect?.(null, Uint8Array.from(r));
      if (!replies.length) throw new Error('timeout');
      return {};
    },
    async send(bytes) { sent.push(Array.from(bytes)); sim.handle(Uint8Array.from(bytes)); },
    sendNow(bytes) { sent.push(Array.from(bytes)); },
    sendAt(bytes) { sent.push(Array.from(bytes)); sim.handle(Uint8Array.from(bytes)); },
  };
  const g = {
    client, objectData: {}, loadedKeys: new Set(), demo: false, connected: true,
    host: { library }, entry: { id: 'roland-mc303', model: 'MC-303' }, ctx: { deviceId: 0x10 },
    setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); },
    emit: (...a) => events.push(a),
    error: (err) => { throw err; },
  };
  const api = { g, ctx: { deviceId: 0x10 }, send: (m) => { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); }, setBusy: () => {}, toast: () => {} };
  return { api, g, sent, events, library };
}
const scripted = (sim, answers = {}) => {
  const asked = [];
  return {
    asked,
    ui: {
      ask: async (title, lines, buttons) => {
        asked.push({ title, lines, buttons: buttons.map(([v]) => v) });
        if (answers[title]) return answers[title];
        if (title === 'Put the MC-303 in receive') { sim.bulkReceive(true); return 'send'; }
        return buttons.at(-1)[0];
      },
      progress: () => {},
    },
  };
};

test('Get all keeps the memory as a dated Branch Library entry; the editor opens from the newest one', async () => {
  const sim = mc303Simulator();
  const { api, g, library } = connect(sim);
  await T.readMemory(api, { keep: true });
  const rows = [...library.rows.values()];
  assert.equal(rows.length, 1);
  assert.match(rows[0].name, /^Sequencer memory \d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.ok(MEM.isCacheEntry(rows[0]));
  // read again, nothing changed: the same entry, dated anew (no pile of copies)
  await T.readMemory(api, { keep: true });
  assert.equal(library.rows.size, 1);
  // a new session: the copy opens without asking the unit, the pages show it at once
  const sim2 = mc303Simulator();
  const c2 = connect(sim2, library);
  await def.restore(c2.g);
  assert.equal(c2.sent.length, 0, 'nothing asked of the unit');
  const p = def.groove.patterns.open(c2.api, 'U', 0);
  assert.equal(p.name, 'U-01');
  assert.ok(p.events.some((e) => e.part === 'R' && e.note === 36));
  assert.equal(p.setup.length, 160, 'the setup of its 8 parts, for playing');
  assert.deepEqual(def.groove.songs.open(c2.api, 1).steps.map((x) => x.pattern), [4000, 3000]);
  assert.equal(def.groove.pads[0].open(c2.api, 0).pads.length, 16);
  assert.ok(c2.g.loadedKeys.has('variations') && c2.g.loadedKeys.has('patternSetups'), 'the table pages show the copy too');
  assert.match(def.groove.batch.age(c2.api).text, /^Copy read \d{4}-/);
  assert.equal(def.groove.batch.pending(c2.api).length, 0);
  assert.ok(c2.events.some(([e, w]) => e === 'groove-batch' && w?.reload));
  // no copy at all: the pages say so
  const c3 = connect(mc303Simulator());
  assert.equal(def.groove.patterns.open(c3.api, 'U', 0), null);
  assert.match(def.groove.batch.empty(c3.api), /Get all/);
});

test('edits batch up: a list of what changed, each undone alone', async () => {
  const sim = mc303Simulator();
  const { api, g } = connect(sim);
  await T.readMemory(api, { keep: true });
  const p = def.groove.patterns.open(api, 'U', 0);
  // a mute only: the pattern's notes stay as read (not re-encoded), its setup changes
  def.groove.patterns.keep(api, 'U', 0, { ...p, parts: p.parts.map((x) => (x.key === '2' ? { ...x, mute: true } : x)) });
  let pending = def.groove.batch.pending(api);
  assert.deepEqual(pending.map((it) => [it.label, it.detail]), [['U-01', 'setup']]);
  assert.equal(def.groove.patterns.open(api, 'U', 0).parts.find((x) => x.key === '2').mute, true, 'the part mute is the pattern setup\'s');
  // notes and tempo, a song, an RPS pad, a variation on its page
  def.groove.patterns.keep(api, 'U', 4, { ...def.groove.patterns.open(api, 'U', 4), tempo: 98.5, events: [{ part: '1', tick: 0, note: 60, vel: 100, offVel: 64, gate: 24 }] });
  def.groove.songs.keep(api, 3, { steps: [{ pattern: SQ.refValue(SQ.KIND.USER, 4), rest: [0, 0, 0] }] });
  const set = def.groove.pads[0].open(api, 2);
  def.groove.pads[0].keep(api, 2, { pads: set.pads.map((x, k) => (k === 5 ? { ...x, part: 3 } : x)) });
  const v = Uint8Array.from(g.objectData.variations);
  v[13 + 8] = 7;
  g.setObjectData('variations', v);
  pending = def.groove.batch.pending(api);
  assert.deepEqual(pending.map((it) => [it.label, it.detail]), [['U-01', 'setup'], ['U-05', 'notes, setup'], ['Song 4', 'steps'], ['RPS set 3', 'pads'], ['Variation L-02', 'pads']]);
  assert.equal(def.groove.patterns.open(api, 'U', 4).tempo, 98.5);
  // undo one: back to the copy read
  pending.find((it) => it.label === 'U-05').undo();
  assert.deepEqual(def.groove.batch.pending(api).map((it) => it.label), ['U-01', 'Song 4', 'RPS set 3', 'Variation L-02']);
  assert.equal(def.groove.patterns.open(api, 'U', 4).events.length, 0);
  // Get all again keeps the changes not sent on top of what is read
  await T.readMemory(api, { keep: true });
  assert.equal(def.groove.batch.pending(api).length, 4);
});

test('quick check before Send: the unit changed at its panel; read them, or keep the editor\'s (a backup entry first)', async () => {
  const sim = mc303Simulator();
  const { api, library } = connect(sim);
  await T.readMemory(api, { keep: true });
  def.groove.songs.keep(api, 5, { steps: [{ pattern: 3, rest: [0, 0, 0] }] });
  // at the unit: a pattern recorded on U-03 (here through its bulk receive, which keeps everything else)
  sim.bulkReceive(true);
  for (const m of SQ.userPatternMsgs(encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 120, offVel: 64, gate: 6 }], 384), 2)) sim.handle(Uint8Array.from(m));
  sim.bulkReceive(false);
  const est = MEM.checkSeconds(MEM.seqState(api.g).base);
  assert.ok(est >= 2 && est < 10, `about ${est} s`);
  // read them: the editor takes U-03, nothing is sent, the song change stays
  const a = scripted(sim, { 'Send to the MC-303': 'check', 'The MC-303 has changed': 'read' });
  const r = await T.sendSequencer(api, { ui: a.ui, gap: 0 });
  assert.ok(r.cancelled);
  assert.deepEqual(r.refreshed, ['U-03']);
  assert.match(a.asked[0].lines[2], /about \d+ s/);
  assert.ok(def.groove.patterns.open(api, 'U', 2).events.length === 1, 'U-03 as the unit has it now');
  assert.deepEqual(def.groove.batch.pending(api).map((it) => it.label), ['Song 6']);
  // the check again: nothing differs; send
  const b = scripted(sim, { 'Send to the MC-303': 'check' });
  const r2 = await T.sendSequencer(api, { ui: b.ui, gap: 0 });
  assert.equal(r2.differ, 0);
  assert.deepEqual(b.asked.map((x) => x.title), ['Send to the MC-303', 'Put the MC-303 in receive', 'Sent']);
  assert.equal(sim.sequencer().patterns[2].length > 0, true, 'U-03 kept on the unit');
  assert.deepEqual(sim.sequencer().songs[5], [{ kind: 0, n: 3, rest: [0, 0, 0] }]);
  // keep the editor's: what the unit held is saved first, then the editor's song 1 goes back with the change
  sim.bulkReceive(true);
  for (const m of SQ.songToMsgs([{ kind: 0, n: 7, rest: [0, 0, 0] }], 0)) sim.handle(Uint8Array.from(m));
  sim.bulkReceive(false);
  def.groove.songs.keep(api, 6, { steps: [{ pattern: 5, rest: [0, 0, 0] }] });
  const c = scripted(sim, { 'Send to the MC-303': 'check', 'The MC-303 has changed': 'keep' });
  const r3 = await T.sendSequencer(api, { ui: c.ui, gap: 0 });
  assert.equal(r3.differ, 0);
  assert.ok([...library.rows.values()].some((e) => e.name.startsWith('MC-303 before Send') && !MEM.isCacheEntry(e)), 'a backup entry, not taken as the copy');
  assert.equal(sim.sequencer().songs[0].length, 4, 'the editor\'s song 1 sent back');
  assert.deepEqual(sim.sequencer().songs[6], [{ kind: 0, n: 5, rest: [0, 0, 0] }]);
  assert.equal(r3.sent, 2, 'song 1 and song 7: one packet each');
  assert.deepEqual(def.groove.batch.pending(api), []);
});

test('the records of a change: only what differs, in the unit\'s order; a song whole; an emptied song not sent', () => {
  const base = MEM.emptyMemory();
  base.songs[2] = [{ kind: 0, n: 1, rest: [0, 0, 0] }, { kind: 0, n: 2, rest: [0, 0, 0] }];
  base.songs[4] = [{ kind: 0, n: 1, rest: [0, 0, 0] }];
  const cur = MEM.copyMemory(base);
  cur.tables[SQ.PSU.aa][3 * SQ.PSU.size + SQ.PSU.header + 2 * SQ.PSU.part + 3] = 4; // U-04 part 3: LFO wave SQUARE
  cur.tables[SQ.RPS.aa][(5 * 16 + 7) * SQ.RPS.size + 5] = 3; // RPS set 6 pad 8: part P-2
  cur.songs[2] = [];
  cur.songs[4] = [{ kind: 0, n: 7, rest: [0, 0, 0] }];
  const r = MEM.sendMessages(base, cur, ['pat:3', 'song:4', 'rps:5', 'song:2'].map(MEM.itemOf));
  const at = (m) => m.slice(6, 10).map((x) => x.toString(16).padStart(2, '0')).join(' ');
  assert.deepEqual(r.msgs.map(at), ['11 05 07 00', '14 03 42 00', '15 04 00 00'], 'one pad, one setup part, song 5 whole');
  assert.deepEqual(r.cannot.map((it) => [it.label, it.why]), [['Song 3', 'emptied']]);
  // a pattern's notes go whole, its setup only where it changed
  cur.patterns[0] = Uint8Array.from(Array(40).fill(1));
  const p = MEM.sendMessages(base, cur, [MEM.itemOf('pat:0')]);
  assert.deepEqual(p.msgs.map(at), ['40 00 00 00']);
  assert.equal(MEM.itemAll(cur, MEM.itemOf('pat:0')).length, 10, 'all of it: 9 setup messages and the data');
});

test('Send whole memory: every record of the copy, paced; never without a whole copy', async () => {
  // no whole copy: refused (it would send defaults for everything never read)
  const s0 = mc303Simulator();
  const c0 = connect(s0);
  const a0 = scripted(s0);
  const r0 = await T.sendSequencer(c0.api, { ui: a0.ui, gap: 0, whole: true });
  assert.ok(r0.cancelled);
  assert.match(a0.asked[0].lines[0], /Get all/);
  assert.equal(c0.sent.length, 0);
  const sim = mc303Simulator();
  const { api, sent } = connect(sim);
  await T.readMemory(api, { keep: true });
  const v = Uint8Array.from(api.g.objectData.variations);
  v[2 * 13 + 8] = 5;
  api.g.setObjectData('variations', v);
  const a = scripted(sim, { 'Send to the MC-303': 'skip', Sent: 'later' });
  const n0 = sent.length;
  const r = await T.sendSequencer(api, { ui: a.ui, gap: 0, whole: true });
  const all = SQ.memoryMsgs(MEM.currentMemory(api.g));
  assert.equal(r.sent, all.length);
  assert.equal(r.differ, null, 'not read back (Later)');
  assert.equal(sent.length - n0, all.length, 'every message, nothing else');
  assert.match(a.asked[0].lines[0], /^The whole copy: \d+ messages \(about \d+ (s|min)\)/);
  assert.equal(sim.sequencer().tables[SQ.VAR.aa][2 * 13 + 8], 5, 'the change landed');
  assert.ok(sim.sequencer().songs[0].length > 0, 'the songs sent too');
});

test('a complete dump is the new copy too', async () => {
  const sim = mc303Simulator();
  const { api, g, library } = connect(sim);
  const results = [];
  for (const q of T.SEQ_REQUESTS) {
    const msgs = sim.handle(Uint8Array.from(q.bytes({ deviceId: 0x10 }))) ?? [];
    results.push({ label: q.label, step: q, messages: msgs.map((m) => Uint8Array.from(m)), count: msgs.length });
  }
  await T.afterFullDump({ g, results, send: () => {} });
  assert.ok(MEM.seqState(g).whole);
  assert.equal(library.rows.size, 1);
  assert.equal(def.groove.patterns.open(api, 'U', 0).name, 'U-01');
});

test('the editor plays a pattern: Sound Module mode, the setup as the OS sends it, knobs, and the sound module put back', async () => {
  // a part's setup: program change with bank select, the knobs as NRPN (clamped 0E-72) and LFO depths by DT1,
  // RPN 0 for the bend range, level / pan / portamento / sends / LFO mod as controllers
  const s = Uint8Array.from([0, 0, 0x30, 1, 0x7d, 0x40, 0x40, 0x40, 0x0b, 0x60, 2, 100, 0, 5, 0, 20, 10, 0, 0x41, 0x0c]);
  const m = PV.setupMessages(s, 1);
  assert.deepEqual(m.slice(0, 4), [[0xb1, 121, 0], [0xb1, 0, 0x41], [0xb1, 32, 0], [0xc1, 0x0c]]);
  const nrpn = (lsb) => m.findIndex((x, i) => x[1] === 98 && x[2] === lsb && m[i - 1]?.[1] === 99);
  assert.deepEqual(m[nrpn(0x20) + 1], [0xb1, 6, 0x72], 'cutoff 7Dh clamped to 72h, as the unit loads it');
  assert.deepEqual(m[nrpn(0x66) + 1], [0xb1, 6, 0x0e], 'release 0Bh clamped to 0Eh');
  assert.deepEqual(m[nrpn(0x08) + 1], [0xb1, 6, 0x60], 'LFO rate');
  assert.ok(m.some((x) => x[0] === 0xf0 && x[8] === 0x2a && x[9] === 0x46 && x[10] === 0x30), 'LFO amp 30h: 40 2A 46 (channel 2 reaches block A, part 2)');
  assert.ok(m.at(-1)[0] === 0xf0 && m.at(-1)[8] === 0x1a && m.at(-1)[9] === 0x1c && m.at(-1)[10] === 0, 'PANPOT 00 = RND by its own parameter, last');
  assert.equal(m.filter((x) => x[0] === 0xf0).length, 3, 'LFO pitch 0 (default 40h) and LFO amp 30h sent, LFO filter 0 (the default) not');
  assert.ok(!m.some((x) => x[0] === 0xb1 && x[1] === 10), 'not as CC 10');
  // the LFO wave (byte 03: 1 SINE .. 6 TRIANGLE, row 56j) as the part's LFO WAVE FORM 40 1x 39 = byte 03 - 1
  assert.deepEqual(PV.knobMessages(16, 3, 0), [dt1([0, 3], 0x10, [0, 0x40, 0x18, 0x39], [2])], 'LFO wave RANDOM2 on channel 1 (block 8)');
  assert.deepEqual(PV.knobMessages(16, 0, 0), [], 'a value outside 1-6: not sent');
  assert.ok(!m.some((x) => x[0] === 0xf0 && x[9] === 0x39), 'SINE (1, the default): not sent');
  const tri = PV.setupMessages(Uint8Array.from([...s.subarray(0, 3), 6, ...s.subarray(4)]), 1);
  assert.ok(tri.some((x) => x[0] === 0xf0 && x[8] === 0x1a && x[9] === 0x39 && x[10] === 5), 'TRIANGLE: 40 1A 39 = 5');
  // in Sound Module mode a channel reaches the block of the same pattern part as in Normal mode (found on the unit)
  assert.deepEqual([9, 0, 1, 6, 7, 8, 10, 15].map(PV.smBlock), [9, 8, 10, 15, 0, 1, 2, 7]);
  // prepare and the put-back against the simulator: MODE SET 00, the setup, then (a job's io) MODE SET 7F and the
  // sound module put back
  const sim = mc303Simulator();
  const { api, sent } = connect(sim);
  const p = { ...T.userPattern(SQ.patternSetupsInit(), encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 100, gate: 12 }], 384), 0) };
  const bulk = [Uint8Array.from(dt1([0, 3], 0x10, [0, 0x48, 0, 0], [0, 0]))];
  let done = 0;
  const pv = PV.mc303Preview({ back: () => ({ parts: bulk }), done: () => done++, wait: async () => {}, now: () => 0 });
  await pv.prepare(api, p);
  const mode = (v) => sent.findIndex((x) => x[0] === 0xf0 && x[7] === 0x40 && x[8] === 0 && x[9] === 0x7f && x[10] === v);
  assert.ok(mode(0) >= 0, 'Sound Module mode');
  assert.ok(sent.some((x) => x[0] === 0xc9), 'part R\'s rhythm set on channel 10');
  assert.ok(sent.some((x) => x[0] === 0xc0), 'part 1 on channel 1');
  const io = { send: (m, at) => { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); }, wait: async () => {}, until: async () => {}, progress: () => {} };
  await pv.putBack(api)(io);
  assert.ok(mode(0x7f) > mode(0), 'back to the pattern mode');
  assert.deepEqual(sent.at(-1), Array.from(bulk[0]), 'then the sound module as the editor holds it');
  assert.equal(done, 1);
  // knob events and the top of each pass
  assert.deepEqual(pv.knob(p.parts[0], 'knob3', 0x7f, 9), [[0xb9, 99, 1], [0xb9, 98, 0x20], [0xb9, 6, 0x72]]);
  const moved = { ...p, events: [...p.events, { part: '1', tick: 10, ctl: 'knob4', value: 20 }] };
  assert.deepEqual(pv.start(p.parts[1], moved, 0), [[0xb0, 99, 1], [0xb0, 98, 0x21], [0xb0, 6, 0x40]], 'resonance back to the setup\'s value');
  assert.equal(def.groove.preview.label({ song: false }), "Editor plays (your edits, through the MC-303's sounds)");
  assert.equal(def.groove.preview.unitLabel({ song: true }), 'MC-303 plays (the song or pattern selected on it)');
});

// Row 56c: after MODE SET 00 / 7F the unit holds the current pattern's parts, its RPS parts as before when they are at
// the editor's defaults, and fixed system values (measured on the unit): only what differs from the editor's copy goes
test('the put-back sends only what differs from the editor\'s copy, at the times the unit needs', async () => {
  const { soundModuleBack, SYSTEM_AFTER_MODE } = T;
  const parts = SM.partsDefaults();
  parts[9 * 256 + 0x19] = 0x55; // part R's level, as a pattern loads it
  const system = Uint8Array.from(SYSTEM_AFTER_MODE);
  system[50] = 0x40; // the chorus level as read (MODE SET sets it to 0)
  const g = { objectData: { parts, system }, loadedKeys: new Set(['parts', 'system']) };
  const addrOf = (m) => m.slice(6, 10).map((x) => x.toString(16).padStart(2, '0')).join(' ');
  let b = soundModuleBack(g, 0x10, { after: 'mode' });
  assert.equal(b.parts.length, 16, 'the eight pattern parts (two messages each), the RPS parts at their defaults left');
  assert.deepEqual(new Set(b.parts.map((m) => m[7])), new Set([0x48]), 'as the 48 bulk');
  assert.deepEqual(b.system.map(addrOf), ['00 40 01 3a'], 'the chorus level only');
  assert.deepEqual(b.master, []);
  // an RPS part off its defaults, a reverb macro, the master volume, the voice reserve
  parts[2 * 256 + 0x19] = 0x50;
  system[40] = 2; system[4] = 100; system[24] = 2;
  b = soundModuleBack(g, 0x10, { after: 'mode' });
  assert.equal(b.parts.length, 18, 'RPS part 3 too');
  assert.deepEqual(b.system.map(addrOf), ['00 40 01 10', '00 40 01 30', '00 40 01 31', '00 40 01 32', '00 40 01 33', '00 40 01 34', '00 40 01 35', '00 40 01 36', '00 40 01 3a'], 'the reserve as one message; a macro brings the rest of its effect after it');
  assert.deepEqual(b.master.map(addrOf), ['00 40 00 04'], 'the master volume, sent last');
  // after a sequencer read only the pattern parts it loaded
  b = soundModuleBack(g, 0x10, { after: 'read' });
  assert.equal(b.parts.length, 16);
  assert.deepEqual([...b.system, ...b.master], []);
  // the put-back's order and times: notes off, MODE SET 7F, 1.2 s, the parts back to back, the system, the master last
  const sent = [];
  const io = { send: (m, at) => sent.push({ m: Array.from(m), at }), wait: async () => {}, until: async () => {}, progress: () => {} };
  const pv = PV.mc303Preview({ back: (gg, dev) => soundModuleBack(gg, dev, { after: 'mode' }), now: () => 1000 });
  await pv.putBack({ g, ctx: { deviceId: 0x10 } })(io);
  const modeAt = sent.findIndex((x) => x.m[0] === 0xf0 && x.m[9] === 0x7f);
  assert.equal(modeAt, 8, 'All Notes Off on the eight pattern channels first');
  assert.ok(sent.slice(0, 8).every((x) => x.m[1] === 123));
  const t7f = sent[modeAt].at;
  const rest = sent.slice(modeAt + 1);
  assert.equal(rest.length, 9 + 18 + 1);
  assert.ok(rest[0].at >= t7f + PV.BACK_TIMES.mode, 'nothing before the unit has settled (1.2 s after MODE SET 7F)');
  const firstSystem = rest.findIndex((x) => x.m[7] === 0x40);
  assert.ok(rest.slice(0, firstSystem).every((x) => x.m[7] === 0x48) && firstSystem === 18, 'the parts first: a system message before them made the unit drop two');
  const partAt = rest.filter((x) => x.m[7] === 0x48).map((x) => x.at);
  assert.ok(partAt.slice(1).every((t, i) => t - partAt[i] < 50), 'the part messages back to back (about 45 ms each on the cable)');
  assert.ok(rest.at(-1).m[7] === 0x40 && rest.at(-1).m[8] === 0 && rest.at(-1).at >= t7f + PV.BACK_TIMES.master, 'the master volume 1.2 s after MODE SET 7F');
});

test('a read\'s put-back (afterRead) is a job: the pattern parts only, and not after the editor\'s own copy', async () => {
  const sim = mc303Simulator();
  const { api, g } = connect(sim);
  g.setObjectData('parts', SM.partsDefaults());
  g.setObjectData('system', T.SYSTEM_AFTER_MODE);
  assert.equal(def.groove.afterRead(api), null, 'nothing read from the unit: nothing to put back');
  MEM.seqState(g).unitRead = true;
  const run = def.groove.afterRead(api);
  assert.equal(typeof run, 'function', 'a job to run');
  const sent = [];
  await run({ send: (m) => sent.push(Array.from(m)), wait: async () => {}, until: async () => {}, progress: () => {} });
  assert.equal(sent.length, 16);
  assert.ok(sent.every((m) => m[7] === 0x48));
  assert.equal(def.groove.putBack.title, 'Putting the MC-303 back');
});

test('the put-back leaves the master tune to the unit (MODE SET 7F sets it from its Tuning setting)', () => {
  const system = Uint8Array.from(T.SYSTEM_AFTER_MODE);
  system[3] = 1; // 00 04 00 01, as the unit's Tuning setting may give
  const b = T.soundModuleBack({ objectData: { system }, loadedKeys: new Set(['system']) }, 0x10, { after: 'mode' });
  assert.deepEqual([...b.system, ...b.master], []);
});
