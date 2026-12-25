// DigiTech Studio Vocalist (js/devices/defs/digitech-studiovocalist*.js): messages, exact places, the reads that wait for the unit's Dump
// pages, songs, settings, translator, against the simulator. The unit's own OS runs in digitech-studiovocalist-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../js/devices/defs/digitech-studiovocalist.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { def, X, P } = M, [prog, song, settings] = def.objects, { AT, unit } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), par = (o, k) => o.params.find((p) => p.key === k);
function open() {
  const sim = def.simulate(), subs = new Set(), toasts = [], entries = [], sent = [];
  const ctx = { channel: 0, data: {}, names: {}, loaded: new Set() };
  const transport = { sim, on: (e, f) => { if (e !== 'sysex') return () => {}; subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => [...subs].forEach((f) => f(m)), 0) };
  const send = (m) => { sent.push(m); X.seen('out', Uint8Array.from(m)); sim.handle(Uint8Array.from(m)); };
  const g = { transport, entry: { id: 'digitech-studiovocalist', model: 'Studio Vocalist' }, client: { send: async (m) => send(m) }, host: { library: { put: async (e) => entries.push(e) } }, emit() {} };
  const api = { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send) };
  X.same(ctx); return { api, ctx, sim, subs, toasts, entries, sent, send };
}
const quiet = () => new Promise((r) => setTimeout(r, 20));

test('packing and the frame', () => {
  const d = range(256); assert.deepEqual(X.unpack(X.pack(d)), d); assert.deepEqual(X.pack([0x80, 0, 0, 0, 0, 0, 0xff]), [0x41, 0, 0, 0, 0, 0, 0, 0x7f]);
  const m = X.programMessage(3, P.initProgram()); assert.deepEqual(Array.from(m.slice(0, 7)), [0xf0, 0, 0, 0x10, 3, 0x24, 0x42]); assert.equal(m.length, 893); assert.ok(def.recognise(m)); assert.equal(def.recognise(m.slice(0, -1)), false);
});

test('every control writes and reads its values, and keys are used once', () => {
  X.same({ loaded: new Set() });
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      if (/_from$/.test(p.key)) continue; const d = o.init(), step = /^s(\d+)_[hkp](\d+)$/.exec(p.key); if (step) for (let i = 0; i < Number(step[2]); i++) d.set([i ? 255 : 0, 0, 0], X.stepAt(Number(step[1]), i));
      const type = /^h(\d)_(scale|chord|mode|motion|bending|trans)$/.exec(p.key); if (type) P.setHarmonyType(d, Number(type[1]), { scale: 1, chord: 2, mode: 3, motion: 2, bending: 0, trans: 3 }[type[2]]); const c = /^h(\d)_(n|custom)/.exec(p.key); if (c) P.setHarmonyType(d, Number(c[1]), 0);
      const q = view(p, d, {}), vals = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [paramRange(q).min, paramRange(q).max];
      for (const v of vals) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${o.key} ${p.key} ${v}`); if (q.format) assert.ok(String(q.format(v)).length); }
    }
  }
});

test('custom notes: 12 of 6 bits for each voice, side by side', () => {
  const d = P.initProgram(); writeParam(d, par(prog, 'h4_custom'), 1); assert.equal(d[AT.harmony[4] + 18], X.CUSTOM); assert.equal(P.noteOf(d, 4, 2, 3), 32 + 7);
  range(4).forEach((v) => range(12).forEach((k) => P.setNote(d, 4, v, k, (v * 12 + k + 9) & 63))); range(4).forEach((v) => range(12).forEach((k) => assert.equal(P.noteOf(d, 4, v, k), (v * 12 + k + 9) & 63)));
  P.setHarmonyType(d, 4, 3); assert.equal(d[AT.harmony[4] + 18], X.NONE); assert.ok(X.wellFormed(d));
});

test('programs: the read waits for the Dump page, and a store writes into exact places', async () => {
  const u = open(), names = []; await prog.slots.scanBank(u.api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 99); assert.equal(names[4], 'Demo 5'); assert.match(u.toasts[0], /Utilities, MIDI and Dump.*all programs.*Store/); assert.equal(u.subs.size, 0);
  const d = await prog.slots.fetch(u.api, 1, 4); assert.equal(X.nameOf(d), 'Demo 5'); assert.ok(X.wellFormed(d));
  X.setName(d, 'Mine'); writeParam(d, par(prog, 'vibdepth2'), 77); assert.match(prog.slots.storeQuestion(0, 60, u.ctx, d), /U61\? The place is free/); const before = structuredClone(u.sim.state.rec), msgs = prog.slots.store(0, 60, u.ctx, d);
  assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.entries.length, 1); msgs.forEach(u.send);
  assert.equal(u.sim.state.now, 0); // no program change loads U61 by the unit's first map
  assert.deepEqual(await prog.slots.fetch(u.api, 0, 60), X.clean(Uint8Array.from(d))); let other = 0; for (const [k, t] of Object.entries(X.TYPES)) u.sim.state.rec[k].forEach((r, i) => { if (r.join() !== before[k][i].join()) { assert.ok(i >= t.factory, `${k} ${i}`); other++; } }); assert.equal(other, 4, 'name, program, mix and one vibrato style');
  // stored again with another value: the same style place; then a second program shares it, so a change takes a new place
  writeParam(d, par(prog, 'vibdepth2'), 50); prog.slots.store(0, 60, u.ctx, d).forEach(u.send); assert.equal(u.sim.state.rec.vibrato.filter((r, i) => i >= 11 && !(r[0] & 128)).length, 1);
  prog.slots.store(0, 1, u.ctx, d).forEach(u.send); assert.equal(u.sim.state.now, 100); writeParam(d, par(prog, 'vibdepth2'), 20); prog.slots.store(0, 1, u.ctx, d).forEach(u.send); assert.equal(u.sim.state.rec.vibrato.filter((r, i) => i >= 11 && !(r[0] & 128)).length, 2);
  assert.equal(readParam(await prog.slots.fetch(u.api, 0, 60), par(prog, 'vibdepth2')), 50);
  // Put back
  const last = prog.slots.store(0, 60, u.ctx, P.initProgram('Other')); await def.beforeWrite(u.api, last); last.forEach(u.send); assert.equal(X.programName(99 + 60), 'Other'); await M.putBack.run(u.api); assert.equal(X.nameOf(await prog.slots.fetch(u.api, 0, 60)), 'Mine'); assert.equal(u.entries.length, 1, 'one backup for a connection');
});

test('two stores before either is sent do not take the same place; a full table is told', async () => {
  const u = open(); await X.needPrograms(u.api); const a = P.initProgram('A'), b = P.initProgram('B'); writeParam(a, par(prog, 'delay1'), 11); writeParam(b, par(prog, 'delay1'), 22); X.setName(a, 'A');
  const all = [...prog.slots.store(0, 3, u.ctx, a), ...prog.slots.store(0, 4, u.ctx, b)]; all.forEach(u.send); assert.equal(readParam(X.compose(99 + 3), par(prog, 'delay1')), 11); assert.equal(readParam(X.compose(99 + 4), par(prog, 'delay1')), 22);
  for (let i = 0; i < 8; i++) { const d = P.initProgram(`T${i}`); writeParam(d, par(prog, 'delay1'), 30 + i); prog.slots.store(0, 10 + i, u.ctx, d).forEach(u.send); }
  const d = P.initProgram('Full'); writeParam(d, par(prog, 'delay1'), 60); assert.throws(() => prog.slots.store(0, 30, u.ctx, d), /no free place for timing styles/);
});

test('without the unit\'s programs a program goes out as a new one, and the question says so', () => {
  const u = open(), d = P.initProgram('New'); assert.match(prog.sendAll.question(d, u.ctx), /first free user place/); assert.match(prog.slots.storeQuestion(0, 5, u.ctx, d), /cannot use the place U6/);
  const [m] = prog.slots.store(0, 5, u.ctx, d); u.send(m); assert.equal(u.sim.state.rec.name[99][1], 0x10); assert.deepEqual(prog.fromSyx([m]), d);
});

test('songs: steps, sections in free records, exact places', async () => {
  const u = open(), d = song.init(); song.nameField.set(d, 'One'); writeParam(d, par(song, 'key'), 5); writeParam(d, par(song, 'part1'), 0); writeParam(d, par(song, 'part2'), 2);
  range(3).forEach((i) => writeParam(d, view(par(song, `s0_h${i + 1}`), d), i)); writeParam(d, view(par(song, 's0_p1'), d), 7); writeParam(d, view(par(song, 's0_k2'), d), 5); writeParam(d, view(par(song, 's2_h1'), d), 4); writeParam(d, par(song, 's0_name'), 7);
  assert.deepEqual(X.sectionBytes(d, 0), [0x80, 7, 0x10, 0x20]); // a new step has the key of the song
  u.send(song.sendAll.build(d, u.ctx)); assert.deepEqual(song.fromSyx([song.toSyx(d, u.ctx)]), d); await quiet();
  assert.deepEqual(await song.slots.fetch(u.api, 0, 0), d); assert.equal(u.sim.state.songs[0][34], 0);
  // the same place again: only its own two section records are written; a longer song or an empty place goes in as a new one
  const e = Uint8Array.from(d); song.nameField.set(e, 'Two'); assert.match(song.slots.storeQuestion(0, 0, u.ctx, e), /as song 1\? It replaces "One"/); const all = song.slots.store(0, 0, u.ctx, e); assert.equal(all.length, 3); for (const m of all) assert.equal(def.skipOnSend(m), null); await def.beforeWrite(u.api, all); all.forEach(u.send); assert.deepEqual(await song.slots.fetch(u.api, 0, 0), e);
  await M.putBack.run(u.api); assert.deepEqual(await song.slots.fetch(u.api, 0, 0), d); const longer = Uint8Array.from(e); longer[X.sectionAt(5)] = 3; assert.match(song.slots.storeQuestion(0, 0, u.ctx, longer), /fewer sections.*first free place/); assert.equal(song.slots.store(0, 0, u.ctx, longer)[6], 0x44); assert.match(song.slots.storeQuestion(0, 7, u.ctx, e), /empty.*first free place/);
  const shorter = song.init(); writeParam(shorter, view(par(song, 's0_h1'), shorter), 1); song.slots.store(0, 0, u.ctx, shorter).forEach(u.send); assert.equal(u.sim.state.songs[0].slice(34, 50).filter((r) => r !== 255).length, 2, 'no record is lost');
  range(20).forEach((i) => { writeParam(d, view(par(song, `s1_h${i + 1}`), d), 0); writeParam(d, view(par(song, `s1_p${i + 1}`), d), 3); }); assert.match(song.warning({ data: { song: d } }), /Section B is too long/); assert.throws(() => song.sendAll.build(d, u.ctx), /Section B/);
});

test('settings: only what differs goes out; a value the unit does not have is refused', async () => {
  const u = open(), d = await settings.fetch(u.api), run = settings.actions[0].run; u.api.data = Uint8Array.from(d); await run(u.api); assert.equal(u.sent.length, 0);
  writeParam(u.api.data, par(settings, 'map3'), 150); await run(u.api); assert.equal(u.sent.length, 1); assert.equal(X.parse(u.sent[0]).kind, 'tables'); assert.equal(X.changeFor(150), 3); assert.equal(u.sim.state.settings[X.SET.programs + 3], 150);
  writeParam(u.api.data, par(settings, 'tuning'), -7); await run(u.api); assert.equal(X.parse(u.sent[1]).kind, 'settings'); assert.equal(u.sim.state.settings[48], 249); u.api.data[27] = 9; assert.equal(await run(u.api), false); assert.equal(u.sent.length, 2);
  assert.deepEqual(settings.fromSyx(settings.toSyx(d, u.ctx)), d);
});

test('files: a memory dump gives its programs; messages that would harm the memory stay out', () => {
  const u = open(); u.send(X.programMessage(0, P.initProgram('File'))); const all = u.sim.panel('programs'), items = def.libraryItems(all); assert.equal(items.filter((x) => x.object === 'program').length, 1); assert.equal(items[0].name, 'File'); assert.match(def.describe(all[3]), /harmonies/); assert.match(def.sendQuestion(all).text, /all user programs/);
  for (const m of all) assert.equal(def.skipOnSend(m), null); const past = X.msg(0, 0x41, [1, 0x13, 0, 0, 51, 0, 1, ...range(51).flatMap(() => [1, 0]), 17, ...new Array(17).fill(0)]); assert.match(def.skipOnSend(past), /past the end/);
  assert.ok(def.skipOnSend(X.msg(0, 0x41, [1, 0xf0, 0, 0, 0, 0, 1, 74, ...new Array(74).fill(0)]))); assert.ok(def.skipOnSend(X.msg(0, 0x47, [0, 0, 0]))); assert.equal(def.skipOnSend([0xf0, 0x7e, 0xf7]), null);
});

test('translator: exact for its own programs, voices as a chromatic harmony for others', () => {
  const d = P.initProgram('T'), c = M.toCommon(d); assert.deepEqual(M.fromCommon(c, P.initProgram()).data, d); P.setHarmonyType(d, 0, 0); const e = M.toCommon(d); delete e.extra; e.effects.harmonizer.voices[1].semitones = -5; e.effects.reverb = {};
  const r = M.fromCommon(e, P.initProgram('B')); assert.equal(r.data[AT.harmony[0] + 17], 0); assert.equal(r.data[AT.harmony[0] + 22], 20); assert.equal(X.nameOf(r.data), 'T'); assert.match(r.report.dropped.join(), /reverb/);
});
