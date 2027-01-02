// Nord Piano, Piano 2 and Piano 3: controls, messages, reads through the simulator, files, older formats, translators. The units'
// own programs are run in tests/clavia-nordpiano*-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import one from '../js/devices/defs/clavia-nordpiano.js';
import two from '../js/devices/defs/clavia-nordpiano2.js';
import three from '../js/devices/defs/clavia-nordpiano3.js';
import { UNITS, range, setBits, getBits } from '../js/devices/defs/clavia-nordpiano123-data.js';
import * as S from '../js/devices/defs/clavia-nord-sysex.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ALL = [['p1', one], ['p2', two], ['p3', three]].map(([key, def]) => ({ key, def, P: def.objects[0], U: UNITS[key] }));
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
const par = (P, k) => { const p = P.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const shown = (P, k, d) => { const p = view(par(P, k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
const each = (name, run) => { for (const x of ALL) test(`${x.U.NAME}: ${name}`, () => run(x)); };
function open(def) {
  const sim = def.simulate(), ctx = { channel: 0, data: {}, deviceId: 0x7f };
  const api = { ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) sim.handle(Array.from(m)); }, request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); } };
  return { sim, ctx, api };
}

each('the values fill the program without overlap, and controls reach all that the unit has a name for', ({ P, U }) => {
  const used = new Uint8Array(U.SIZE * 8), touched = new Uint8Array(U.SIZE * 8);
  for (const f of Object.values(U.FIELDS)) for (let i = 0; i < f.bits; i++) { assert.equal(used[f.at + i], 0, `${f.id} overlaps`); used[f.at + i] = 1; }
  for (const p0 of P.params) for (const start of [0, 1]) for (const end of ['min', 'max']) {
    const d = P.init(); if (start) for (const f of Object.values(U.FIELDS)) setBits(d, f, f.max); if (/^(var|point)$/.test(p0.key)) { U.write(d, 'type', 4); if (U.has('split')) U.write(d, 'split', 1); }
    const was = Uint8Array.from(d), p = view(p0, d), v = paramRange(p)[end]; assert.ok(!p.hidden, p.key); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
    for (let i = 0; i < U.SIZE; i++) { const x = d[i] ^ was[i]; for (let b = 0; b < 8; b++) if (x & (128 >> b)) touched[i * 8 + b] = 1; }
  }
  assert.deepEqual(Object.values(U.FIELDS).filter((f) => !range(f.bits).some((i) => touched[f.at + i])).map((f) => f.id), Object.keys(U.FIELDS).filter((id) => /^x(?!PianoSus|PianoVol|SynSus|SynVol)/.test(id)));
  const groups = new Set(P.layout.map((l) => l.group)); for (const p of P.params) assert.ok(groups.has(p.group), p.group);
  assert.equal(new Set(P.params.map((p) => p.key)).size, P.params.length);
});

test('shown values, and what is hidden', () => {
  const [a, b, c] = ALL, d = a.P.init(), e = b.P.init(), f = c.P.init(), w = (x, D, id, v) => x.U.write(D, id, v);
  assert.equal(shown(a.P, 'type', d), 'Grand'); assert.equal(shown(a.P, 'var', d), null); w(a, d, 'type', 4); assert.equal(shown(a.P, 'var', d), 'A');
  for (const [v, t] of [[0, '-15.0dB'], [59, '-0.2dB'], [64, '0.0dB'], [69, '+0.3dB'], [127, '+15.0dB']]) { w(a, d, 'bass', v); assert.equal(shown(a.P, 'bass', d), t); }
  for (const [v, t] of [[0, '200Hz'], [63, '999Hz'], [64, '1.0kHz'], [127, '8.0kHz']]) { w(a, d, 'midFreq', v); assert.equal(shown(a.P, 'midFreq', d), t); }
  assert.equal(shown(a.P, 'trans', d), '0 semi'); assert.equal(shown(a.P, 'amp', d), 'Small'); w(a, d, 'amp', 3); assert.equal(view(par(a.P, 'drive'), d).label, 'Compression');
  assert.equal(shown(b.P, 'pianoLvl', e), '0.0dB'); w(b, e, 'pianoLvl', 1); assert.equal(shown(b.P, 'pianoLvl', e), '-84.2dB'); w(b, e, 'pianoLvl', 0); assert.equal(shown(b.P, 'pianoLvl', e), 'Off');
  assert.equal(shown(b.P, 'point', e), null); w(b, e, 'split', 1); assert.equal(shown(b.P, 'point', e), 'B3'); assert.equal(shown(b.P, 'split', e), 'Pno/Syn'); assert.equal(shown(b.P, 'amp', e), 'Dist'); w(b, e, 'tempo', 0); assert.equal(shown(b.P, 'tempo', e), '80bpm 750ms'); w(b, e, 'tempo', 127); assert.equal(shown(b.P, 'tempo', e), '20ms');
  w(c, f, 'split', 2); w(c, f, 'point', 6); assert.equal(shown(c.P, 'point', f), 'C6'); assert.equal(shown(c.P, 'split', f), 'Synth/Piano'); assert.equal(shown(c.P, 'release', f), 'Sustain'); assert.equal(shown(c.P, 'amp', f), 'Dist'); assert.equal(shown(c.P, 'verb', f), 'Room'); assert.equal(shown(c.P, 'touch', f), '1');
  w(c, f, 'pianoPed', 3); assert.deepEqual(['xPianoSus', 'xPianoVol', 'xSynSus'].map((id) => c.U.read(f, id)), [1, 1, 0]);
  writeParam(f, par(c.P, 'pianoId'), 0xfedcba98); assert.equal(readParam(f, par(c.P, 'pianoId')), 0xfedcba98); writeParam(f, par(c.P, 'm'), 4); assert.equal(c.U.idOf(f, 'p'), 0);
});

each('messages: a control change where there is one, else the whole program; damage and other units', ({ P, U, def }) => {
  const d = P.init(), ctx = { channel: 4, data: {}, deviceId: 0x7f }, set = (k, v) => { writeParam(d, par(P, k), v); return P.sendParam(par(P, k), v, d, ctx); }, m = set('drive', 50);
  assert.deepEqual(m, [[0xb4, 111, 50]]); assert.equal(U.read(P.receive(m[0], P.init(), ctx), 'drive'), 50); assert.equal(P.receive([0xb7, 111, 9], d, ctx), null);
  for (const k of ['type', 'm', 'trans', 'sample', 'tempo'].filter((x) => U.has(x) && U.ccOf(x) == null)) assert.ok(U.isEdit(set(k, 1)), k);
  for (const f of Object.values(U.FIELDS)) if (f.cc != null) for (let v = 0; v <= Math.min(127, f.max); v++) assert.equal(U.fromCc(f, U.toCc(f, v)), v, `${f.id} ${v}`);
  const all = P.sendAll.build(d, ctx); assert.equal(all.length, 1); assert.equal(P.sendAll.memory, false); assert.ok(all[0].slice(1, -1).every((x) => x < 128)); assert.deepEqual(P.fromSyx(all), d); assert.deepEqual(P.receive(all[0], P.init(), ctx), d); assert.equal(all[0].length, { p1: 78, p2: 91, p3: 103 }[U === UNITS.p1 ? 'p1' : U === UNITS.p2 ? 'p2' : 'p3']);
  const s = U.encodeStored(9, d); assert.deepEqual(U.decode(s), d); assert.equal(U.numberOf(s), 9); assert.equal(def.describe(s), `${U.NAME} program ${U.placeOf(9)}`);
  const bad = Array.from(s); bad[50] ^= 1; assert.equal(def.recognise(bad), false); for (const x of ALL) assert.equal(x.def.recognise(s), x.U === U, x.U.NAME);
});

test('the Piano tells its type in the head of a program', () => { const { U, P } = ALL[0], d = P.init(); for (const [v, c] of [[0, 21], [1, 22], [2, 23], [3, 29], [4, 27], [5, 28]]) { U.write(d, 'type', v); assert.equal(U.encodeEdit(d)[9], c); assert.equal(U.files.file(d)[16], c); } });

for (const { P, U, def } of ALL) test(`${U.NAME}: reading, storing and playing through the simulator; empty places; the places that the messages do not reach`, async () => {
  const u = open(def), d = P.init(); U.write(d, 'drive', 77);
  u.api.send(P.slots.store(1, 3, u.ctx, U.withName(d, 'Mine 1'))); assert.equal(await P.slots.fetchName(u.api, 1, 3), 'Mine 1'); assert.equal(U.read(await P.slots.fetch(u.api, 1, 3), 'drive'), 77);
  u.api.send(P.slots.recall(1, 3, u.ctx)); assert.equal(U.nameOf(u.sim.state.edit), 'Mine 1'); assert.equal(P.slots.banks.reduce((n, [b]) => n + P.slots.count(b), 0), U.count);
  const last = P.slots.banks.length - 1, far = P.slots.banks.map(([b]) => b).filter((b) => !P.slots.writable(b)); assert.equal(far.length, U.count > 128 ? 2 : 0);
  if (far.length) { assert.match(await P.slots.fetchName(u.api, far[0], 0), /\w/); assert.notEqual(await P.slots.fetchName(u.api, far[0], 0), '(empty)'); assert.equal(u.sim.state.selected, 128); assert.equal(await P.slots.fetchName(u.api, last, 9), '(empty)'); await assert.rejects(P.slots.fetch(u.api, last, 9), /is empty/); assert.match(P.slots.scanNote(far[0]), /lost/); }
  assert.equal(P.slots.scanNote(0), null); const dead = { ctx: u.ctx, request: async () => { throw new Error('No reply'); } }; await assert.rejects(P.slots.fetchName(dead, 0, 0), /No reply/);
});
test('places as the units write them', () => { const at = (k, n) => UNITS[k].placeOf(n); assert.deepEqual([at('p1', 0), at('p1', 119), at('p2', 119), at('p2', 120), at('p3', 49), at('p3', 128), at('p3', 199)], ['1:1', '24:5', 'A 24:5', 'B 1:1', 'A 10:5', 'C 6:4', 'D 10:5']); for (const { P, U } of ALL) { let n = 0; for (const [b] of P.slots.banks) for (let i = 0; i < P.slots.count(b); i++) assert.equal(P.slots.slotLabel(b, i), U.placeOf(n++)); } });

each('a complete dump, its items and what a send of it replaces', ({ def, U }) => {
  const u = open(def), msgs = def.fullDump.flatMap((st) => { const b = st.bytes(u.ctx); return (Array.isArray(b[0]) ? b : [b]).flatMap((m) => u.sim.handle(m) || []).filter(st.accept); });
  assert.equal(def.fullDump.length, U.count + 1); assert.equal(msgs.length, 1 + Math.min(130, U.count)); const items = def.libraryItems(msgs); assert.equal(items.length, msgs.length); assert.equal(items[8].label, `Program ${U.placeOf(7)}`);
  assert.match(def.sendQuestion(msgs).text, new RegExp(`${Math.min(128, U.count)} programs`)); assert.equal(def.sendQuestion(msgs.slice(0, 1)), null);
});

each('files of the sound manager: back and forth, a Live program, damage, another version', ({ def, P, U }) => {
  const d = U.withName(def.simulate().state.edit, 'My Sound'), b = U.files.file(d); assert.equal(U.files.refuse(b), null); assert.equal(b.length, U.SIZE - 32 + 28);
  const [x] = def.readFile(`x/My Sound.${U.kind}`, b); assert.deepEqual(x.data, d); assert.equal(x.name, 'My Sound');
  const crc = (o) => { let c = 0xffff; for (const v of o.slice(0, -2)) { c ^= v << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } o[o.length - 2] = c & 255; o[o.length - 1] = c >> 8; return o; };
  const live = Uint8Array.from(b); [...U.live].forEach((c, i) => { live[8 + i] = c.charCodeAt(0); }); assert.match(U.files.refuse(live), /damaged/); assert.deepEqual(def.readFile('My Sound', crc(live))[0].data, d);
  const bad = Uint8Array.from(b); bad[30] ^= 1; assert.match(U.files.refuse(bad), /damaged/); assert.equal(def.readFile('x', bad), null); const other = Uint8Array.from(b); other[25] = 99; assert.match(U.files.refuse(crc(other)), /another system version/); assert.match(U.files.refuse(b.slice(0, 20)), /not a/);
  assert.equal(P.actions.length, 3);
});

test('programs in an older format change as the units change them', () => {
  const old = (U, format, d) => { const a = U.encodeStored(5, d).slice(0, -2), at = U === UNITS.p1 ? 11 : 9; a[at - 1] = format; const bits = S.toSeven([0, format, ...d.slice(32)]); a.splice(at + 32, bits.length, ...bits); return [...a, S.crc(a), 0xf7]; };
  const a = UNITS.p1, d = a.initProgram(); for (const [amount, on, want] of [[6, 1, 0], [6, 0, 0], [3, 0, 1], [9, 1, 1]]) { a.write(d, 'trans', amount); a.write(d, 'transOn', on); const r = a.decode(old(a, 0x67, d)); assert.equal(a.read(r, 'transOn'), want); assert.equal(a.read(r, 'trans'), amount); assert.equal(a.read(a.decode(a.encodeStored(5, d)), 'transOn'), on); }
  const b = UNITS.p2, e = b.initProgram(); for (const f of [0, 1]) for (const [v, want] of [[0, 0], [1, 1], [2, 1], [3, 2]]) { b.write(e, 'touch', v); assert.equal(b.read(b.decode(old(b, f, e)), 'touch'), want); assert.equal(b.read(b.decode(b.encodeStored(5, e)), 'touch'), v); }
  const c = UNITS.p3, g = c.initProgram(); setBits(g, c.FIELDS.pianoPed, 2); const r = c.decode(old(c, 3, g)); assert.equal(getBits(r, c.FIELDS.xPianoVol), 1); assert.equal(c.isStored(old(c, 2, g)), false);
});

each('translators: exact within one model, close through the shared model', ({ def, P, U }) => {
  const u = open(def); for (const n of range(8)) { u.api.send(P.slots.recall(0, n, u.ctx)); const d = u.sim.state.edit; assert.deepEqual(P.fromCommon(P.toCommon(d), P.init()).data, d); }
  const o = P.init(), W = (id, v) => { if (U.has(id)) U.write(o, id, v); }, ids = ['type', 'm', 'fx2On', 'fx2', 'rate2', 'verbOn', 'verb', 'wet', 'delOn', 'delWet', 'feedback', 'synOn', 'sample'].filter((id) => U.has(id));
  W('type', 2); W('m', 3); W('fx2On', 1); W('fx2', 2); W('rate2', 40); W('verbOn', 1); W('verb', 2); W('wet', 33); W('delOn', 1); W('delWet', 50); W('feedback', 2); W('synOn', 1); W('sample', 12);
  const c = P.toCommon(o); delete c.extra; const b = P.fromCommon(c, P.init()).data; for (const id of ids) assert.equal(U.read(b, id), U.read(o, id), id);
  const r = P.fromCommon({ model: 1, kind: 'patch', name: 'Rhodes', osc: [{ wave: 'rom:Rhodes Mk1' }], effects: { chorus: { type: 'chorus', level: 0.5, rate: 0.3 } } }, P.init()).data; assert.equal(U.read(r, 'type'), 2); assert.equal(U.read(r, 'fx2On'), 1); assert.equal(P.category(r), 'el-piano');
});
