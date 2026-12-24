// Roland MC-303, queue row 56b (the user's observations): the preset patterns from the data ROM kept in the Branch
// Library (a preset opens at once, never asked of the unit), the song as the editor plays it (variations with their
// mutes, the song setup's tempo and effects, a setup where the pattern changes), the notes on the pages.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SQ from '../js/devices/defs/roland-mc303-seq.js';
import * as MEM from '../js/devices/defs/roland-mc303-memory.js';
import { mc303Simulator } from '../js/devices/defs/roland-mc303-sim.js';
import { PRESET_RECORDS, PTIF_SIZE, openDataRom } from '../js/devices/defs/roland-mc303-rom.js';
import { RHYTHM_MAPS } from '../js/devices/defs/roland-mc303-lists.js';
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
    emit: () => {}, error: (err) => { throw err; },
  };
  const api = { g, ctx: { deviceId: 0x10 }, send: (m) => { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); }, setBusy: () => {}, toast: () => {} };
  return { api, g, sent, library };
}

/** A small data ROM: the directory, preset A-01's record (its place from the OS's table) with two notes on part R. */
function fakeRom() {
  const b = new Uint8Array(0x4000);
  b.set([...'RolandMC-303N'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'00-100-09'].map((c) => c.charCodeAt(0)), 0x10);
  const dir = [['PTBD', 0x3000], ['RPBD', 0x3200], ['PTIF', 0x100], ['RPSU', 0x3800], ['nPTN', 0x3ffa], ['nRPS', 0x3ffc]];
  b[0x20] = dir.length;
  dir.forEach(([tag, at], i) => { b.set([...tag].map((c) => c.charCodeAt(0)), 0x22 + i * 16); b.set([at & 255, at >> 8, 0, 0], 0x22 + i * 16 + 8); });
  b.set([133, 0, 213, 0], 0x3ffa);
  b.set([1, 2, 4, 0x40, 0x24, 0], 0x3800);
  b.set([0x00, 0x35, 0x00, 0x00], 0x3200);
  b.set([192, 48, 0, 0, 90, 64, 24, 0, 0, 0x8f, 0, 0, 0, 0, 0, 0], 0x3500);
  const r = PRESET_RECORDS[0] - 1;
  const rec = 0x100 + r * PTIF_SIZE;
  b.set([0, 4, 1, 0, 0xe0, 0x2e], rec); // beat 4, one measure, 120.00 BPM
  b.set([0x40, 0x00], rec + 24 + 7 * 20 + 18); // part R: the TR909 Set
  b.set([0x00, 0x32], rec + 24 + 0 * 20 + 18);
  b.set([0x00, 0x34, 0x00, 0x00], 0x3000 + r * 4);
  b.set([96, 36, 9, 0, 100, 64, 12, 0, 255, 0x80, 0, 0, 0, 0, 0, 0, 33, 0x80, 0, 0, 0, 0, 0, 0, 0, 0x8f, 0, 0, 0, 0, 0, 0], 0x3400);
  return b;
}
const word = (d, o, v) => d.set([12, 8, 4, 0].map((sh) => (v >> sh) & 15), o);

test('presets: the data ROM opened once is kept in the Branch Library; a preset then opens at once, never from the unit', async () => {
  const P = def.groove.patterns;
  const { api, sent, library } = connect(mc303Simulator());
  assert.equal(P.open(api, 'A', 0), null, 'no data ROM yet: the page starts empty, Get opens it');
  assert.ok(P.offline('A') && !P.offline('U'), 'Get on a preset needs no unit');
  assert.match(P.getTitle('A'), /data ROM/);
  let asked = 0;
  const a = { ...api, confirm: async () => { asked++; return true; }, pickFiles: async () => [{ arrayBuffer: async () => fakeRom().buffer }] };
  const before = sent.length;
  const p = await P.read(a, 'A', 0);
  assert.equal(p.name, 'A-01 Goa Trance Pattern 1');
  assert.equal(asked, 1);
  await def.groove.afterRead(a);
  assert.equal(sent.length, before, 'nothing asked of the unit, no sound module to put back');
  const kept = (await library.list('roland-mc303')).filter((e) => e.kind === T.ROM_KIND);
  assert.equal(kept.length, 1, 'kept in the Branch Library');
  assert.match(kept[0].name, /^MC-303 data ROM \(IC 8\) 00-100-09/);
  // another session: the editor opens with it, a preset shows at once (a copy each time: an edit does not change it)
  const s2 = connect(mc303Simulator(), library);
  await T.restoreCopy(s2.g);
  const q = P.open(s2.api, 'A', 0);
  assert.equal(q.name, 'A-01 Goa Trance Pattern 1');
  assert.equal(q.length, 384, 'its own length: the record\'s measures');
  q.events.length = 0;
  assert.ok(P.open(s2.api, 'A', 0).events.length > 0);
  assert.equal((await P.read({ ...s2.api, confirm: async () => { throw new Error('asked again'); } }, 'E', 0)).events.length, 1, 'a phrase, no question');
  assert.equal(s2.sent.length, 0);
  // the Branch Library imports the file as its own kind
  const kind = def.files.find((f) => f.kind === T.ROM_KIND);
  assert.match(kind.identify(fakeRom()).name, /^MC-303 data ROM/);
  assert.throws(() => kind.identify(new Uint8Array(400)), /not an MC-303 data ROM/);
});

test('variations: a pattern with its part and rhythm group mutes', () => {
  const kit = RHYTHM_MAPS[0];
  const bd = kit.find((m) => m.mute === 'BD').note, sd = kit.find((m) => m.mute === 'SD').note;
  const p = { name: 'x', parts: [{ key: 'R', kit: 1 }, { key: '1' }, { key: '2' }], events: [{ part: 'R', tick: 0, note: bd }, { part: 'R', tick: 0, note: sd }, { part: 'R', tick: 0, ctl: 'knob3', value: 1 }, { part: '1', tick: 0, note: 60 }] };
  // word A: bit 1 = part 2 muted; word B: only SD (bit 1) plays
  const v = T.withMutes(p, 0xfd82, 0x0002, 'L-01 Variation');
  assert.deepEqual(v.parts.map((x) => [x.key, x.mute]), [['R', false], ['1', false], ['2', true]]);
  assert.deepEqual(v.events.map((e) => e.note ?? e.ctl), [sd, 'knob3', 60], 'the BD group left out, knob events kept');
  assert.equal(v.name, 'L-01 Variation');
});

test('the song as the editor plays it: variations resolved, the song setup\'s tempo and effects, a setup where the pattern changes', async () => {
  const sim = mc303Simulator();
  const { api, g, sent } = connect(sim);
  // the editor's copy: variation L-02 plays A-01 with part R muted; song 1's setup 135.00 BPM, Hall 2, chorus 3
  const mem = MEM.emptyMemory();
  const t = mem.tables[SQ.VAR.aa];
  t.set([SQ.KIND.PRESET, 0, 0, 0, 0], 1 * SQ.VAR.size);
  word(t, 1 * SQ.VAR.size + 5, 0xfdff & ~0x7f | (1 << 9)); // bit 9: part R muted, parts 1-7 play
  word(t, 1 * SQ.VAR.size + 9, 0x00ff);
  const ss = mem.tables[SQ.SSET.aa];
  ss.set([4, 0x50, 0x60, 2, 0x30, 0x10], 0);
  word(ss, 6, 13500);
  mem.songs[0] = [{ kind: SQ.KIND.VARIATION, n: 1, rest: [0, 0, 0] }, { kind: SQ.KIND.USER, n: 0, rest: [0, 0, 0] }];
  MEM.setBase(g, mem, { at: Date.now(), keep: false });
  T.seqState(g).dataRom = openDataRom(fakeRom());
  const S = def.groove.songs;
  assert.equal(S.tempo(api, 0), 135);
  const v = await S.pattern(api, SQ.refValue(SQ.KIND.VARIATION, 1));
  assert.equal(v.name, 'L-02 Variation');
  assert.equal(v.parts.find((x) => x.key === 'R').mute, true);
  assert.equal(v.length, 384);
  assert.equal(sent.length, 0, 'from the editor\'s copy and the data ROM: nothing asked of the unit');
  // the transport's tempo is the song's: kept in its song setup (a change of Song 1)
  S.setTempo(api, 0, 98.5);
  assert.equal(S.tempo(api, 0), 98.5);
  assert.ok(MEM.pendingItems(g).some((it) => it.key === 'song:0' && /tempo/.test(it.detail)));
  // its effects, as the sound module takes them, before the song plays
  await S.before(api, 0);
  const fx = sent.filter((m) => m[0] === 0xf0 && m[7] === 0x40 && m[8] === 0x01).map((m) => [m[9], m[10]]);
  assert.deepEqual(fx, [[0x30, 4], [0x33, 0x50], [0x34, 0x60], [0x38, 2], [0x3a, 0x30], [0x3d, 0x10]]);
  // where the song turns to another pattern: a part's sound only when its setup differs
  const pv = def.groove.preview;
  const A = T.userPattern(SQ.patternSetupsInit(), encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 100, gate: 12 }], 384), 0);
  const B = { ...A, setup: Uint8Array.from(A.setup) };
  const part1 = A.parts.find((x) => x.key === '1');
  assert.deepEqual(pv.setup(part1, B, 0, A), [], 'the same sound: nothing sent');
  B.setup[0 * SQ.PSU.part + 19] = 5; // part 1's program change
  assert.ok(pv.setup(part1, B, 0, A).some((m) => m[0] === 0xc0 && m[1] === 5));
  // a variation the editor does not hold is read from the unit (13 bytes)
  const fresh = connect(mc303Simulator());
  T.seqState(fresh.g).dataRom = openDataRom(fakeRom());
  const w = await S.pattern(fresh.api, SQ.refValue(SQ.KIND.VARIATION, 0));
  assert.equal(w.name, 'L-01 Variation');
  assert.ok(fresh.sent.some((m) => m[5] === 0x11 && m[6] === 0x10 && m[7] === 0 && m[8] === 0 && m[13] === SQ.VAR.size), 'one variation requested');
  // reading a song from the unit takes its song setup too
  const steps = await S.read(fresh.api, 1);
  assert.ok(steps.steps.length);
  assert.ok(fresh.sent.some((m) => m[5] === 0x11 && m[6] === 0x13 && m[7] === 1));
});

test('the pages say what they are: Drum setup, Variations, RPS sets, Pattern sets, and what to set for MC-303 plays', () => {
  const obj = (k) => def.objects.find((o) => o.key === k);
  assert.match(obj('drums').note, /^The drum kit the MC-303 plays now, a row per instrument of the rhythm set/);
  assert.match(obj('drums').note, /MAP1 is the kit of part R; MAP2 the kit of a part set to Use for rhythm part MAP2/);
  assert.match(obj('drums').kit.note, /^Temporary: .*whenever a rhythm set or a pattern is selected, and when its mode changes/);
  assert.match(obj('variations').note({}, null), /^Variations L-01\.\.Q-50: 300 slots/);
  assert.match(obj('rpsSets').note({}, null), /Realtime Phrase Sequencing/);
  assert.match(obj('patternSets').note({}, null), /arpeggiator settings/);
  for (const k of ['variations', 'rpsSets', 'patternSets']) assert.ok(obj(k).params.filter((p) => p.section === 's0' || p.section === 'v0').every((p) => p.help), `${k}: every parameter has a help tooltip`);
  assert.match(def.groove.transport.unitNote, /^The MC-303 plays the pattern or song selected on its own panel, as stored in it: the editor cannot select it over MIDI/);
  assert.match(def.groove.transport.unitNote, /Sync Mode REMOTE.*SHIFT.*pad 16.*5y1.*rEt/);
});
