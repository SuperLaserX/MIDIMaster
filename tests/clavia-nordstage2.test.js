// Nord Stage 2 / 2 EX: controls, messages, reads through the simulator, files, translators. The unit's own OS is run in
// tests/clavia-nordstage2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordstage2.js';
import * as D from '../js/devices/defs/clavia-nordstage2-data.js';
import { FM, WAVETABLES, FREQ } from '../js/devices/defs/clavia-nordstage2-texts.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P, S] = def.objects;
const par = (o, k) => { const p = o.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
function open() {
  const sim = def.simulate(), ctx = { channel: 0, data: {}, deviceId: 0x7f }, sent = [];
  const api = {
    ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { sent.push(m); sim.handle(Array.from(m)); } },
    request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); },
  };
  return { sim, ctx, api, sent };
}

test('the values fill the dump without gap or overlap, and controls reach every one of them', () => {
  for (const [F, size, o] of [[D.FIELDS, D.SIZE, P], [D.SOUND_FIELDS, D.SOUND_SIZE, S]]) {
    const used = new Uint8Array(size * 8), touched = new Uint8Array(size * 8);
    for (const f of Object.values(F)) for (const x of [f, ...(f.morph || [])]) for (let i = 0; i < x.bits; i++) { assert.equal(used[x.at + i], 0, `${f.id} overlaps`); used[x.at + i] = 1; }
    for (const p0 of o.params) for (const start of [0, 1]) for (const end of ['min', 'max']) {
      const d = o.init(); if (start) for (const f of Object.values(F)) { D.setBits(d, f, f.max); for (const m of f.morph || []) D.setBits(d, m, -1); }
      const was = Uint8Array.from(d), p = view(p0, d), v = paramRange(p)[end]; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
      for (let i = 0; i < size; i++) { const x = d[i] ^ was[i]; for (let b = 0; b < 8; b++) if (x & (128 >> b)) touched[i * 8 + b] = 1; }
    }
    const left = Object.values(F).filter((f) => [f, ...(f.morph || [])].some((x) => !D.range(x.bits).some((i) => touched[x.at + i]))).map((f) => f.id);
    assert.deepEqual(left, []);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const groups = new Set(o.layout.map((l) => l.group)); for (const p of o.params) assert.ok(groups.has(p.group), p.group);
  }
});

test('shown values and what is hidden', () => {
  const d = P.init(), shown = (k) => { const p = view(par(P, k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); }, w = (id, v) => D.write(d, id, v);
  w('organ', 0); assert.notEqual(shown('b1IA'), null); assert.equal(shown('b1IIA'), null); assert.equal(shown('v1IA'), null); w('selBA', 1); assert.equal(shown('b1IA'), null); assert.notEqual(shown('b1IIA'), null);
  w('organ', 2); assert.equal(shown('b1IIA'), null); assert.equal(shown('f1IA'), 'On'); assert.equal(shown('vibFA'), 'Light/Slow');
  w('freqA', 127); assert.equal(shown('freqA'), FREQ[127]); w('kindA', 4); w('waveA', 1); assert.equal(shown('waveA'), FM[1]); writeParam(d, par(P, 'kindA'), 5); assert.equal(shown('waveA'), WAVETABLES[1]);
  w('zones', 0); assert.equal(shown('splitLo'), null); w('zones', 1); assert.notEqual(shown('splitLo'), null); assert.equal(shown('splitHi'), null); assert.deepEqual(view(par(P, 'organZoneA'), d).options.map(([, t]) => t).filter((t) => t !== shown('organZoneA')).slice(0, 2), ['Lo', 'Up']);
  w('fx1ClkA', 0); assert.equal(shown('fx1DivA'), null); w('fx1ClkA', 1); assert.equal(shown('fx1RateA'), null); assert.notEqual(shown('fx1DivA'), null);
  w('typeA', 0); assert.equal(shown('clavSelA'), null); writeParam(d, par(P, 'typeA'), 4); assert.equal(shown('clavSelA'), 'A: neck'); assert.equal(D.idOf(d, 'p', 'A'), 0);
  writeParam(d, par(P, 'pianoIdA'), 0xfedcba98); assert.equal(readParam(d, par(P, 'pianoIdA')), 0xfedcba98); assert.equal(shown('extProgA'), 'Off'); writeParam(d, par(P, 'extProgA'), 0); assert.equal(shown('extProgA'), '1');
});

test('messages: a controller where there is one, else the whole program', () => {
  const d = P.init(), ctx = { channel: 4, data: {}, deviceId: 0x7f }, set = (k, v, o = P, data = d) => { writeParam(data, par(o, k), v); return o.sendParam(par(o, k), v, data, ctx); };
  const m = set('freqA', 50); assert.equal(m.length, 1); assert.equal(m[0][0], 0xb4); assert.equal(D.read(P.receive(m[0], P.init(), ctx), 'freqA'), 50);
  for (const [k, v] of [['mWfreqA', -40], ['typeA', 3], ['mA', 7], ['playing', 1], ['category', 6], ['pianoIdB', 99], ['extVolA', 9]]) { const x = set(k, v); assert.ok(D.isEdit(x) || (Array.isArray(x[0]) && x[0][0] === 0xb4), k); }
  assert.ok(D.isEdit(set('mWfreqA', 40)));
  const all = P.sendAll.build(d, ctx); assert.equal(all.length, 638); assert.ok(all.slice(1, -1).every((x) => x < 128)); assert.deepEqual(P.fromSyx([all]), d); assert.deepEqual(P.receive(all, P.init(), ctx), d);
  assert.equal(P.receive([0xb7, 48, 9], d, ctx), null); assert.equal(D.encodeStored(0, d).length, 640); assert.equal(D.encodeSlotSound(0, S.init()).length, 81); assert.equal(D.encodeStoredSound(0, S.init()).length, 83);
  // a sound edited beside a program that was read changes that program too
  const s = S.init(), prog = P.init(), held = { ...ctx, loaded: new Set(['program', 'sound']), data: { program: prog, sound: s } }; S.target.set(1); writeParam(s, par(S, 'freq'), 33); const x = S.sendParam(par(S, 'freq'), 33, s, held); assert.ok(D.isSlotSound(x)); assert.equal(x[7], 1); assert.equal(D.read(prog, 'freqB'), 33); assert.notEqual(D.read(prog, 'freqA'), 33); S.target.set(0);
});

test('reading, storing and playing through the simulator; empty places', async () => {
  const u = open(), d = P.init(); D.write(d, 'freqA', 77);
  u.api.send(P.slots.store(2, 9, u.ctx, D.withName(d, 'Mine 1'))); assert.equal(await P.slots.fetchName(u.api, 2, 9), 'Mine 1'); assert.equal(D.read(await P.slots.fetch(u.api, 2, 9), 'freqA'), 77);
  assert.equal(await P.slots.fetchName(u.api, 3, 98), '(empty)'); await assert.rejects(P.slots.fetch(u.api, 3, 98), /D:20:4 is empty/);
  // Recall brings the stored program back, also when it is the selected one
  u.api.send(P.slots.recall(2, 9, u.ctx)); assert.equal(D.nameOf(u.sim.state.edit), 'Mine 1'); u.api.send(D.encodeEdit(P.init())); u.api.send([0xc0, 9]); assert.notEqual(D.nameOf(u.sim.state.edit), 'Mine 1'); u.api.send(P.slots.recall(2, 9, u.ctx)); assert.equal(D.nameOf(u.sim.state.edit), 'Mine 1');
  u.api.send(P.slots.store(4, 1, u.ctx, d)); u.api.send(P.slots.recall(0, 0, u.ctx)); assert.equal(D.read(await P.slots.fetch(u.api, 4, 1), 'freqA'), 77);
  const s = D.withName(S.init(), 'My Pad'); u.api.send(S.slots.store(0, 298, u.ctx, s)); assert.deepEqual(await S.slots.fetch(u.api, 0, 298), s); await assert.rejects(S.slots.fetch(u.api, 0, 297), /Synth sound 298 is empty/);
  await S.slots.play(u.api, 0, 298); assert.deepEqual(D.soundOf(u.sim.state.edit, 'A', s), s);
  assert.equal(P.slots.slotLabel(0, 0), 'A:01:1'); assert.equal(P.slots.slotLabel(3, 99), 'D:20:5'); assert.equal(P.slots.slotLabel(4, 0), 'Live 1');
  const dead = { ctx: u.ctx, request: async () => { throw new Error('No reply'); } }; await assert.rejects(P.slots.fetchName(dead, 0, 0), /No reply/);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = def.fullDump.flatMap((st) => (u.sim.handle(st.bytes(u.ctx)) || []).filter(st.accept));
  assert.equal(def.fullDump.length, 701); assert.equal(msgs.length, 1 + 200 + 150); const items = def.libraryItems(msgs); assert.equal(items.length, msgs.length); assert.equal(items[1].label, 'Program A:01:1'); assert.equal(items[201].label, 'Synth sound 1');
  assert.match(def.sendQuestion(msgs).text, /200 programs and 150 synth sounds/); assert.equal(def.sendQuestion(msgs.slice(0, 1)), null);
  const bad = Array.from(msgs[1]); bad[40] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.describe(msgs[8]), 'Nord Stage 2 program A:02:3'); assert.equal(def.recognise([0xf0, 0x33, 0x7f, 0x11, 8, 3, 6, 0, 0, 0xf7]), false);
});

test('translators: exact within the family, close through the shared model', () => {
  const u = open();
  for (const n of [0, 1, 2, 3, 4, 5]) { u.api.send([0xc0, n]); const d = u.sim.state.edit, c = P.toCommon(d); assert.deepEqual(P.fromCommon(c, P.init()).data, d); assert.ok(P.category(d) !== 'none'); }
  const s = D.withName(S.init(), 'Bass 1'), set = { kind: 1, wave: 0, freq: 50, res: 60, freqEnv: 100, filter: 1, ampA: 20, ampD: 70, ampR: 40, modA: 10, modD: 60, voice: 2 };
  for (const [k, v] of Object.entries(set)) D.write(s, k, v, D.SOUND_FIELDS);
  const c = S.toCommon(s); delete c.extra; const t = S.fromCommon(c, S.init());
  assert.equal(D.nameOf(t.data), 'Bass 1'); for (const [k, v] of Object.entries(set)) assert.ok(Math.abs(D.read(t.data, k, D.SOUND_FIELDS) - v) <= 1, `${k}: ${D.read(t.data, k, D.SOUND_FIELDS)}, ${v}`);
  const o = P.init(); [8, 0, 8, 3, 0, 0, 0, 0, 4].forEach((v, n) => D.write(o, `b${n + 1}IA`, v)); const oc = P.toCommon(o); delete oc.extra; const ob = P.fromCommon(oc, P.init()).data; for (let n = 1; n < 10; n++) assert.equal(D.read(ob, `b${n}IA`), D.read(o, `b${n}IA`));
  const pc = P.fromCommon({ model: 1, kind: 'patch', name: 'Rhodes', osc: [{ wave: 'rom:Rhodes Mk1' }], effects: { chorus: { type: 'chorus', level: 0.5, rate: 0.3 } } }, P.init()).data; assert.equal(D.read(pc, 'pianoOnA'), 1); assert.equal(D.read(pc, 'typeA'), 2); assert.equal(P.category(pc), 'el-piano');
});
