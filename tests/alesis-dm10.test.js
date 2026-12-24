// Alesis DM10 editor (js/devices/defs/alesis-dm10*.js): the memory's bytes, kits and their live edits, the demo unit, writing
// changes, sequences, the firmware file, the library and the translator. Against the unit's own OS: alesis-dm10-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/alesis-dm10.js';
import * as M from '../js/devices/defs/alesis-dm10-memory.js';
import * as P from '../js/devices/defs/alesis-dm10-params.js';
import * as S from '../js/devices/defs/alesis-dm10-model.js';
import * as D from '../js/devices/defs/alesis-dm10-data.js';
import { openSoundRom, IMAGE_BYTES } from '../js/devices/defs/alesis-dm10-rom.js';
import { withFacts } from '../js/devices/defs/alesis-dm10-lists.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key);
const par = (key) => T.KIT_PARAMS.find((p) => p.key === key);
const u8 = (x) => Uint8Array.from(x);

function device({ answers = [true, true, true], presses = true } = {}) {
  const sim = def.simulate(), sent = [], said = [], asked = [], subs = new Set();
  const back = (list) => list.forEach((m) => subs.forEach((cb) => cb(u8(m))));
  const run = (b) => { sent.push(Array.from(b)); const r = sim.handle(u8(b)) || []; if (r.length && presses) queueMicrotask(() => back(r)); };
  const g = { demo: true, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { send: async (b) => run(b) };
  g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const ctx = { loaded: g.loadedKeys };
  const api = { g, ctx, get data() { return g.objectData[this.key ?? 'kit']; }, confirm: async (...a) => { asked.push(a); return answers[(asked.length - 1) % answers.length]; }, toast: (t) => said.push(t), refresh() {}, send: (ms) => { for (const m of Array.isArray(ms[0]) ? ms : [ms]) run(m); }, form: async () => ({ to: '150' }) };
  return { sim, g, api, ctx, sent, said, asked, back, st: S.stateOf(g), writes: () => sent.filter((m) => m[5] === 5).length };
}

test('DM10: a memory there and back, damaged ones refused', () => {
  const m = T.memoryOf(T.flat(T.simulate().panel()));
  assert.equal(S.memoryWord(m), '3 kits, 2 sequences');
  const msgs = M.buildBackup(m);
  assert.ok(msgs.every((x) => def.recognise(x) && x.slice(1, -1).every((b) => b < 128)));
  assert.deepEqual(S.differences(m, M.parseBackup(msgs)), []);
  assert.throws(() => M.parseBackup(msgs.filter((_, i) => i !== 5)), /damaged|missing/);
  assert.throws(() => M.parseBackup(msgs.slice(0, -1)), /complete/);
  const bad = msgs.map((x) => u8(x)); bad[9][40] ^= 1; assert.throws(() => M.parseBackup(bad), /damaged/);
  for (const n of [0, 1, 7, 8, 188]) { const d = u8(Array.from({ length: n }, (_, i) => (i * 37) & 255)); eq(M.unpack(M.pack(d)).slice(0, n), d); }
  const long = u8(Array.from({ length: 2048 }, (_, i) => (i % 97 < 50 ? 7 : (i * i) & 255))); eq(M.depack(M.packPart(long), long.length), long);
  const setup = T.startSetup(); setup[0x50] = 99; const t = u8(M.triggersMessage(setup)); assert.ok(M.isTriggers(t)); eq(M.triggersOf(t), setup.slice(M.TRIGGERS_AT, M.TRIGGERS_AT + 188));
});

test('DM10: every value of the kit and the setup is read back as written, each at a place of its own', () => {
  assert.equal(D.INSTRUMENTS.length, 1080); assert.equal(D.INSTRUMENT_CATEGORY.length, 1080); assert.equal(D.LAYER_START_OF.length, 2160);
  assert.equal(new Set(D.PAD_NOTES.slice(0, 56)).size, 56); assert.equal(D.KIT_NAMES.length, 100); assert.equal(D.SEQUENCE_NAMES.length, 75);
  const kit = obj('kit');
  for (const pad of [0, 12, 56]) {
    for (const p of kit.params) {
      if (p.readOnly || (pad && !p.key.startsWith('pad.')) || /cat$/.test(p.key)) continue;
      const d = kit.init(); d[P.PAD] = pad;
      if (p.key === 'pad.note' && !P.noteFree(pad)) continue;
      const { min, max } = paramRange(p);
      for (const v of [max, min, Math.floor((min + max) / 2)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v) !== undefined); }
    }
  }
  const setup = obj('setup');
  for (const p of setup.params) {
    const d = setup.init(), before = setup.params.map((q) => readParam(d, q)), { min, max } = paramRange(p);
    for (const v of [max, min]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); setup.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); }); }
  }
});

test('DM10: an instrument and an effect type bring their own values, OFF and NONE keep them', () => {
  const d = obj('kit').init(), at = P.layerAt(0, 0);
  d[at + 2] = 1; writeParam(d, par('p0.ainst'), 500); assert.ok(d[at + 2] > 1);
  const was = d.slice(at + 2, at + 16); writeParam(d, par('p0.ainst'), -1); eq(d.slice(at + 2, at + 16), was);
  writeParam(d, par('rev.type'), 0); eq([readParam(d, par('rev.size')), readParam(d, par('rev.level'))], [66, 99]);
  writeParam(d, par('rev.type'), -1); assert.equal(readParam(d, par('rev.size')), 66);
  const shown = (t) => { writeParam(d, par('fx.type'), t); return T.KIT_PARAMS.filter((p) => p.group === 'Effect' && !p.dynamic?.(d).hidden).map((p) => p.dynamic?.(d).label ?? p.label); };
  assert.deepEqual(shown(-1), ['Type']); assert.deepEqual(shown(0), ['Type', 'Rate', 'Depth', 'Feedback', 'Level']); assert.deepEqual(shown(7), ['Type', 'Rate', 'Depth', 'Level']);
  assert.deepEqual(shown(9), ['Type', 'Delay', 'Level']); assert.deepEqual(shown(14), ['Type', 'Delay L', 'Delay R', 'FdBck L', 'FdBck R', 'Damp', 'Level']); assert.deepEqual(shown(16), ['Type', 'Delay', 'Feedback', 'Damp', 'Level']);
});

test('DM10: live edits go only to the kit the unit plays', async () => {
  const x = device(); await T.readMemory(x.api);
  x.g.setObjectData('kit', await T.kitFrom(x.api, 1));
  const d = x.g.objectData.kit, p = par('p3.blevel');
  writeParam(d, p, 44); assert.equal(p.send(44, x.ctx, d), null, 'another kit may play'); assert.equal(T.pending(x.api).length, 1);
  await T.playKit(x.api, 0, 1); assert.equal(x.sim.state.kit, 1);
  const e = x.g.objectData.kit; writeParam(e, p, 45);
  assert.deepEqual(p.send(45, x.ctx, e), [...P.nrpn(118, 3), ...P.nrpn(122, 1), ...P.nrpn(61, 45)]);
  assert.deepEqual(par('p0.apan').send(-50, x.ctx, e).slice(-4), P.nrpn(62, 14));
  assert.equal(par('pad.out').send(3, x.ctx, e), null, 'AUX R is not among the edits');
  await T.playKit(x.api, 1, 50); assert.equal(x.sim.state.kit, 150);
  x.st.copy.setup[0x0f] = 0; x.g.objectData.setup = x.st.copy.setup; await assert.rejects(T.playKit(x.api, 0, 0), /RECEIVE/);
});

test('DM10: changes wait, then the whole memory is written and read back; a "no" writes nothing', async () => {
  const x = device(); await T.readMemory(x.api);
  assert.equal(T.pending(x.api).length, 0);
  const setup = x.g.objectData.setup; writeParam(setup, T.SETUP_PARAMS.find((p) => p.key === 'contrast'), 33);
  x.g.setObjectData('kit', await T.kitFrom(x.api, 0)); await T.putInto(x.api);
  const p = T.model(x.api, 75); T.keepSequence(x.api, 75, p); assert.equal(T.pending(x.api).length, 2, 'an untouched sequence is no change');
  T.keepSequence(x.api, 75, { ...p, events: p.events.slice(1) });
  assert.deepEqual(T.pending(x.api).map((i) => i.key), ['kit:150', 'seq:75', 'setup']);
  x.sim.state.memory.kits[7] = T.newKit('On the unit'); const panel = u8(x.sim.state.memory.setup); panel[0x46] = 2; x.sim.state.memory.setup = panel; // changed on its panel meanwhile
  const no = device({ answers: [true, false] }); await T.readMemory(no.api); S.keep(no.st, 'kits', 9, T.newKit()); assert.equal(await T.sendChanges(no.api), null); assert.equal(no.writes(), 0); assert.equal(T.pending(no.api).length, 1);
  assert.deepEqual(await T.sendChanges(x.api), []);
  const m = x.sim.state.memory; assert.equal(M.getName(m.kits[150]), 'Demo Kit'); assert.equal(M.getName(m.kits[7]), 'On the unit'); assert.equal(m.setup[0x16], 33); assert.equal(m.setup[0x46], 2);
  assert.equal(T.pending(x.api).length, 0); assert.equal(x.g.objectData.setup[0x46], 2); assert.equal(x.asked.length, 3);
});

test('DM10: a kit renamed in the box waits as a change, and can be undone', async () => {
  const x = device(); await T.readMemory(x.api); x.g.setObjectData('kit', await T.kitFrom(x.api, 1));
  const f = obj('kit').nameField; x.g.setObjectData('kit', f.set(u8(x.g.objectData.kit), 'Renamed'));
  x.g.setObjectData('kit', await T.kitFrom(x.api, 0)); // another kit comes before the changes are looked at
  const [i, ...more] = T.pending(x.api); assert.equal(more.length, 0); assert.equal(i.key, 'kit:1'); assert.equal(i.detail, 'Renamed');
  i.undo(); assert.equal(T.pending(x.api).length, 0);
});

test('DM10: a memory that does not come is not taken, and nothing is written', async () => {
  const x = device({ presses: false }), real = globalThis.setTimeout; globalThis.setTimeout = (cb, ms, ...a) => real(cb, ms > 1000 ? 5 : 0, ...a);
  try { await assert.rejects(T.readMemory(x.api), /Nothing arrived/); S.keep(x.st, 'kits', 3, T.newKit()); await assert.rejects(T.sendChanges(x.api), /Nothing arrived/); } finally { globalThis.setTimeout = real; }
  assert.equal(x.writes(), 0); assert.ok(x.said.some((t) => /All Memory/.test(t)));
});

test('DM10: sequences there and back, with the pitch wheel, the pedal and the accompaniment', () => {
  const s = { name: 'Señor 7/8', beats: 7, unit: 8, bars: 3, loop: 1, tempo: 300, drums: [{ tick: 5, note: 42, vel: 1, pedal: 61, gate: 6 }, { tick: 400, note: 36, vel: 127, pedal: 0, gate: 1 }], accomp: [{ tick: 0, note: 40, vel: 90, pedal: 0, gate: 96 }, { tick: 40, bend: 9000 }] };
  const b = M.encodeSequence(s); assert.deepEqual(M.decodeSequence(b), s);
  eq(S.patternBytes(S.patternModel(b, {}, 3)), b);
  const p = S.patternModel(b, {}, 3); assert.equal(p.length, 3 * 7 * 192); assert.equal(p.events.find((e) => e.note === 40).gate, 384);
  assert.deepEqual(def.groove.preview.knob(null, 'bend', 9000, 2), [[0xe2, 9000 & 127, 9000 >> 7]]);
  const cut = M.decodeSequence(withFacts(b, { bars: 1, beats: 2, unit: 8, name: 'Short' })); assert.equal(cut.drums.length, 1); assert.equal(cut.accomp.length, 2);
  assert.equal(new Set(S.SEQUENCE_PADS.map((x) => x.note)).size, S.SEQUENCE_PADS.length);
});

test('DM10: a wrong firmware file is refused in plain words', () => {
  assert.throws(() => openSoundRom(new Uint8Array(IMAGE_BYTES)), /not the DM10's sound ROM/);
  assert.throws(() => openSoundRom(u8([0xf0, 0, 0, 0x0e, 0x2f, 4, 1, 0xf7])), /not the DM10's sound ROM/);
});

test('DM10: kits translate', () => {
  const kit = obj('kit'), d = kit.init(), c = kit.toCommon(d);
  assert.equal(c.kind, 'rhythm'); assert.ok(c.notes.length > 10);
  eq(P.kitFile(kit.fromCommon(c, d).data), P.kitFile(d));
  const { extra: _x, ...other } = c; void _x;
  const r = kit.fromCommon(other, null); // by names only
  for (let p = 0; p < 56; p++) assert.equal(P.instrumentAt(r.data, P.layerAt(p, 0)), P.instrumentAt(d, P.layerAt(p, 0)), D.PADS[p]);
  const gm = kit.fromCommon({ name: 'GM', notes: [{ note: 36, name: 'Rock Kick' }, { note: 42, name: 'Closed Hat', muteGroup: 1 }, { note: 100, name: 'Snare' }] }, null);
  const cat = (p) => P.categoryOf(P.instrumentAt(gm.data, P.layerAt(p, 0)));
  assert.equal(cat(0), 'KICKS'); assert.equal(cat(10), 'HI-HATS'); assert.match(gm.report.dropped.join(), /100/);
});

test('DM10: library entries, monitor words and the pages', () => {
  const items = T.libraryItems(T.simulate().panel());
  assert.deepEqual(items.map((x) => x.label), ['Whole memory', 'Kit 000', 'Kit 001', 'Kit 100']);
  assert.equal(items[1].data[P.SLOT], P.NONE);
  assert.match(def.describe(T.simulate().panel()[0]), /V1\.00q/);
  assert.equal(def.isRequest(u8([0xf0, 0, 0, 0x0e, 0x2f, 7, 0xf7])), false);
  const mem = obj('memory'), d = mem.init(); assert.equal(mem.params.length, 4);
  eq(mem.fromCommon(mem.toCommon(d), d).data, d);
  for (const p of mem.params) assert.ok(p.dynamic(d).options[0][1] !== '?', p.key);
  assert.ok(obj('kit').kit.maps()[0].kit.notes.every((n) => obj('kit').kit.columns.every((c) => obj('kit').kit.param('pads', c.key, n.note))));
});
