// Nord Wave: controls, messages, reads and stores through the simulator, files, translator. The unit's own OS is run in
// tests/clavia-nordwave-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordwave.js';
import * as D from '../js/devices/defs/clavia-nordwave-data.js';
import * as T from '../js/devices/defs/clavia-nordwave-texts.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P] = def.objects;
const par = (k) => { const p = P.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
function open() {
  const sim = def.simulate(), ctx = { channel: 0, data: {}, deviceId: 0x7f }, sent = [];
  const api = {
    ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { sent.push(m); sim.handle(Array.from(m)); } },
    request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); },
  };
  return { sim, ctx, api, sent };
}

test('the values do not overlap, and controls reach every one of them', () => {
  const used = new Uint8Array(D.SIZE * 8), touched = new Uint8Array(D.SIZE * 8), F = Object.values(D.FIELDS);
  for (const f of F) for (const x of [f, ...(f.morph || [])]) for (let i = 0; i < x.bits; i++) { assert.equal(used[x.at + i], 0, `${f.id} overlaps`); used[x.at + i] = 1; }
  for (const p0 of P.params) for (const start of [0, 1]) for (const end of ['min', 'max']) {
    const d = P.init(); if (start) for (const f of F) { D.setBits(d, f, f.max); for (const m of f.morph || []) D.setBits(d, m, -1); }
    const was = Uint8Array.from(d), p = view(p0, d); if (p.hidden && p.key === 'note3') continue; const v = paramRange(p)[end]; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
    for (let i = 0; i < D.SIZE; i++) { const x = d[i] ^ was[i]; for (let b = 0; b < 8; b++) if (x & (128 >> b)) touched[i * 8 + b] = 1; }
  }
  const left = F.filter((f) => !/^chord\d/.test(f.id) && [f, ...(f.morph || [])].some((x) => !D.range(x.bits).some((i) => touched[x.at + i]))).map((f) => f.id);
  assert.deepEqual(left, ['split']); // a number the OS keeps and was never seen to use
  for (const n of D.range(48)) { const d = P.init(); writeParam(d, par('note2'), n + 1); assert.deepEqual(D.chordOf(d), [n + 1]); }
  assert.equal(new Set(P.params.map((p) => p.key)).size, P.params.length);
  const groups = new Set(P.layout.map((l) => l.group)), tabs = new Set(P.sections.map((s) => s.key)); for (const p of P.params) { assert.ok(groups.has(p.group), p.group); assert.ok(tabs.has(p.section), p.section); }
});

test('shown values and what is hidden', () => {
  const d = P.init(), w = (id, v) => D.write(d, id, v);
  const shown = (k) => { const p = view(par(k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
  for (const l of [T.LFO, T.ATTACK, T.DECAY, T.MOD_DECAY, T.SCALE, T.FREQ, T.TWO_WAY, T.FINE, T.MIX, T.EQ, T.DELAY]) { assert.equal(l.length, 128); assert.ok(l.every(Boolean)); }
  w('wave1A', 1); w('table1A', 9); assert.equal(shown('table1A'), 'EP1'); assert.equal(shown('shape1A'), null); assert.equal(shown('syncA'), null); assert.equal(shown('misc1A'), null); assert.equal(shown('mWshape1A'), null);
  w('table1A', 98); assert.equal(shown('table1A'), 'Reso20'); w('wave1A', 3); w('misc1A', 2); assert.equal(shown('misc1A'), 'Metal Noise'); w('wave1A', 5); assert.equal(shown('syncA'), 'Off');
  w('wave2A', 1); w('sample2A', 98); assert.equal(shown('sample2A'), '99'); assert.equal(shown('shape2A'), null); assert.notEqual(shown('sampleDecayA'), null); w('wave2A', 2); w('fm2A', 1); assert.equal(shown('fm2A'), '2-OP 1:1'); assert.equal(shown('sampleDecayA'), null);
  for (const [id, v, key, text] of [['freqA', 0, 'freqA', '14Hz'], ['freqA', 114, 'freqA', '10.0kHz'], ['modDA', 127, 'modDA', 'Inf s'], ['ampDA', 127, 'ampDA', '45s'], ['mixA', 64, 'mixA', '50%'], ['mixA', 3, 'mixA', '1:97%'], ['fineA', 127, 'fineA', '+50'], ['modAmtA', 24, 'modAmtA', '-6.2'], ['trebleA', 65, 'trebleA', '+0.5dB'], ['semiA', 0, 'semiA', '-24'], ['trackA', 1, 'trackA', '1/3'], ['slopeA', 1, 'slopeA', '12dB/oct'], ['tempo', 0, 'tempo', '2.26s'], ['tempo', 65535, 'tempo', '64ms']]) { w(id, v); assert.equal(shown(key), text, `${id} ${v}`); }
  // a muted destination is the same one plus seven
  w('lfo1DestA', 12); assert.equal(shown('lfo1DestA'), 'Filter'); assert.equal(shown('lfo1MuteA'), 'On'); writeParam(d, par('lfo1DestA'), 2); assert.equal(D.read(d, 'lfo1DestA'), 9); writeParam(d, par('lfo1MuteA'), 0); assert.equal(D.read(d, 'lfo1DestA'), 2);
  w('tempo', 1000); writeParam(d, par('tempoFine'), 5); assert.equal(D.read(d, 'tempo'), 517); writeParam(d, par('tempo'), 3); assert.equal(D.read(d, 'tempo'), 1536);
  D.setChord(d, [7, 4, 12]); assert.equal(shown('note2'), '+4 semi'); assert.equal(shown('note3'), '+7 semi'); writeParam(d, par('note3'), 0); assert.deepEqual(D.chordOf(d), [4]);
  w('freqA', 20); D.setBits(d, D.FIELDS.freqA.morph[1], 10); assert.equal(shown('mVfreqA'), `+10: ${T.FREQ[30]}`);
});

test('messages: controllers on two channels, else the whole program', () => {
  const d = P.init(), ctx = { channel: 15, data: {}, deviceId: 0x7f }, set = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  assert.deepEqual(set('freqA', 50), [[0xbf, 74, 50]]); assert.deepEqual(set('freqB', 51), [[0xb0, 74, 51]]); assert.deepEqual(set('verb', 4), [[0xbf, 96, 103]]); assert.deepEqual(set('playing', 3), [[0xbf, 115, 64], [0xbf, 119, 64]]);
  assert.deepEqual(set('tempo', 9), [[0xbf, 77, 9]]); assert.deepEqual(set('lfo2MuteB', 1), [[0xb0, 24, D.toCc(D.FIELDS.lfo2DestB, 8)]]);
  assert.equal(D.read(P.receive([0xb0, 74, 9], P.init(), ctx), 'freqB'), 9); assert.equal(P.receive([0xb0, 96, 9], P.init(), ctx), null); assert.equal(P.receive([0xb5, 74, 9], P.init(), ctx), null);
  for (const [k, v] of [['mWfreqA', -40], ['tempoFine', 3], ['category', 6], ['note2', 5]]) assert.ok(D.isEdit(set(k, v)), k);
  for (const f of Object.values(D.FIELDS)) if (f.cc != null && f.id !== 'tempo') for (const v of [0, f.max >> 1, f.max]) assert.equal(D.fromCc(f, D.toCc(f, v)), v, `${f.id} ${v}`);
  const all = P.sendAll.build(d, ctx); assert.equal(all.length, 415); assert.ok(all.slice(1, -1).every((x) => x < 128)); assert.deepEqual(P.fromSyx([all]), d); assert.deepEqual(P.receive(all, P.init(), ctx), d);
});

test('reading, storing and playing through the simulator; empty places', async () => {
  const u = open(), d = P.init(); D.write(d, 'freqA', 77); const mine = D.withName(d, 'Mine 1');
  u.api.send(P.slots.store(6, 9, u.ctx, mine)); assert.equal(await P.slots.stored(u.api, 6, 9, mine), true); assert.equal(await P.slots.fetchName(u.api, 6, 9), 'Mine 1');
  // off its Receive Bank page the unit keeps what it has, and the check says so
  u.sim.state.receiving = false; u.api.send(P.slots.store(6, 9, u.ctx, d)); assert.equal(await P.slots.stored(u.api, 6, 9, d), false); u.api.send(P.slots.store(6, 10, u.ctx, d)); assert.equal(await P.slots.stored(u.api, 6, 10, d), false);
  assert.match(P.slots.storeQuestion(6, 9), /7:10.*Recv Bank.*erases/s);
  assert.equal(await P.slots.fetchName(u.api, 7, 127), '(empty)'); await assert.rejects(P.slots.fetch(u.api, 7, 127), /8:128 is empty/);
  u.api.send(P.slots.recall(6, 9, u.ctx)); assert.equal(D.nameOf(u.sim.state.edit), 'Mine 1'); u.api.send(D.encodeEdit(P.init())); u.api.send([0xc0, 9]); assert.notEqual(D.nameOf(u.sim.state.edit), 'Mine 1'); u.api.send(P.slots.recall(6, 9, u.ctx)); assert.equal(D.nameOf(u.sim.state.edit), 'Mine 1');
  // with an empty place selected there is no edited program to ask for
  u.api.send([0xc0, 100]); assert.equal(u.sim.state.edit, null); assert.equal(await P.slots.fetchName(u.api, 7, 1), '(empty)');
  const dead = { ctx: u.ctx, request: async () => { throw new Error('No reply'); } }; await assert.rejects(P.slots.fetchName(dead, 0, 0), /No reply/);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = def.fullDump.flatMap((st) => (u.sim.handle(st.bytes(u.ctx)) || []).filter(st.accept));
  assert.equal(def.fullDump.length, 1025); assert.equal(msgs.length, 257); const items = def.libraryItems(msgs); assert.equal(items.length, 257); assert.equal(items[1].label, 'Program 1:1'); assert.equal(items[129].label, 'Program 2:1');
  assert.match(def.sendQuestion(msgs).text, /256 programs/); assert.equal(def.sendQuestion(msgs.slice(0, 1)), null);
  const bad = Array.from(msgs[1]); bad[60] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.describe(msgs[8]), 'Nord Wave program 1:8');
});

test('translator: exact within the family, close through the shared model', () => {
  const u = open();
  for (const n of [0, 1, 2, 3, 4, 5]) {
    u.api.send([0xc0, n]); const d = u.sim.state.edit, c = P.toCommon(d); assert.deepEqual(P.fromCommon(c, P.init()).data, d); assert.ok(P.category(d) !== 'none');
    delete c.extra; const t = P.fromCommon(c, P.init()).data; assert.equal(D.nameOf(t), D.nameOf(d)); for (const id of ['freqA', 'resA', 'ampAA', 'ampDA', 'ampSA', 'ampRA', 'filEnvA', 'monoA']) assert.ok(Math.abs(D.read(t, id) - D.read(d, id)) <= 1, `${n} ${id}`);
  }
  const d = P.init(), set = { wave1: 0, shape1: 40, sync: 0, wave2: 5, semi: 31, fine: 80, mix: 90, oscMod: 1, oscModAmt: 50, filter: 1, slope: 1, freq: 60, res: 70, track: 2, filEnv: 80, filD: 44, lfo1Dest: 5, lfo1Amt: 33, lfo1Wave: 2, lfo1Rate: 70, octave: 3, mono: 2, glide: 20, treble: 90, chorus: 2 };
  for (const [k, v] of Object.entries(set)) D.write(d, `${k}A`, v);
  const c = P.toCommon(d); delete c.extra; const t = P.fromCommon(c, P.init()).data; for (const [k, v] of Object.entries(set)) assert.ok(Math.abs(D.read(t, `${k}A`) - v) <= 1, `${k}: ${D.read(t, `${k}A`)}, ${v}`);
});
