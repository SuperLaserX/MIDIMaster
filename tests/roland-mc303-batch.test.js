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
  // at the unit: a pattern recorded on U-03 (here through its bulk receive, keeping everything else)
  const unitMem = sim.sequencer();
  unitMem.patterns[2] = encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 120, offVel: 64, gate: 6 }], 384);
  sim.bulkReceive(true);
  for (const m of SQ.memoryMsgs(unitMem)) sim.handle(Uint8Array.from(m));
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
  // keep the editor's: what the unit held is saved first, then sent over
  sim.bulkReceive(true);
  for (const m of SQ.memoryMsgs({ ...sim.sequencer(), songs: sim.sequencer().songs.map((x, n) => (n === 0 ? [] : x)) })) sim.handle(Uint8Array.from(m));
  sim.bulkReceive(false);
  const c = scripted(sim, { 'Send to the MC-303': 'check', 'The MC-303 has changed': 'keep' });
  const r3 = await T.sendSequencer(api, { ui: c.ui, gap: 0 });
  assert.equal(r3.differ, 0);
  assert.ok([...library.rows.values()].some((e) => e.name.startsWith('MC-303 before Send') && !MEM.isCacheEntry(e)), 'a backup entry, not taken as the copy');
  assert.equal(sim.sequencer().songs[0].length, 4, 'the editor\'s song 1 sent back');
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
  assert.deepEqual(PV.knobMessages(16, 3, 0), [], 'LFO wave: not sent (its values are not settled)');
  // in Sound Module mode a channel reaches the block of the same pattern part as in Normal mode (found on the unit)
  assert.deepEqual([9, 0, 1, 6, 7, 8, 10, 15].map(PV.smBlock), [9, 8, 10, 15, 0, 1, 2, 7]);
  // prepare and finish against the simulator: MODE SET 00, the setup, then MODE SET 7F and the 48 bulk as read before
  const sim = mc303Simulator();
  const { api, sent } = connect(sim);
  const p = { ...T.userPattern(SQ.patternSetupsInit(), encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 100, gate: 12 }], 384), 0) };
  const bulk = [Uint8Array.from(dt1([0, 3], 0x10, [0, 0x48, 0, 0], [0, 0]))];
  const pv = PV.mc303Preview({ readBulk: async () => bulk, wait: async () => {}, now: () => 0 });
  await pv.prepare(api, p);
  const mode = (v) => sent.findIndex((x) => x[0] === 0xf0 && x[7] === 0x40 && x[8] === 0 && x[9] === 0x7f && x[10] === v);
  assert.ok(mode(0) >= 0, 'Sound Module mode');
  assert.ok(sent.some((x) => x[0] === 0xc9), 'part R\'s rhythm set on channel 10');
  assert.ok(sent.some((x) => x[0] === 0xc0), 'part 1 on channel 1');
  await pv.finish(api);
  assert.ok(mode(0x7f) > mode(0), 'back to the pattern mode');
  assert.deepEqual(sent.at(-1), Array.from(bulk[0]), 'then the 48 bulk as it was');
  // knob events and the top of each pass
  assert.deepEqual(pv.knob(p.parts[0], 'knob3', 0x7f, 9), [[0xb9, 99, 1], [0xb9, 98, 0x20], [0xb9, 6, 0x72]]);
  const moved = { ...p, events: [...p.events, { part: '1', tick: 10, ctl: 'knob4', value: 20 }] };
  assert.deepEqual(pv.start(p.parts[1], moved, 0), [[0xb0, 99, 1], [0xb0, 98, 0x21], [0xb0, 6, 0x40]], 'resonance back to the setup\'s value');
  assert.equal(def.groove.preview.label, 'Editor plays');
});
