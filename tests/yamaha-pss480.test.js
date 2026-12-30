// Yamaha PSS-480 / PSS-580 / PSS-680 (js/devices/defs/yamaha-pss*.js): settings, messages, the editor's copy of the memory, the Custom
// Drummer grid, the translator. tests/yamaha-pss480-emu.test.js checks the same against the units' own programs.

import { groovePages } from '../js/devices/generic/groove/views.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-pss480.js';
import def680 from '../js/devices/defs/yamaha-pss680.js';
import * as M from '../js/devices/defs/yamaha-pss480-format.js';
import * as V from '../js/devices/defs/yamaha-pss480-voice.js';
import * as G from '../js/devices/defs/yamaha-pss480-groove.js';
import { PRESETS, PRESET_HASH } from '../js/devices/defs/yamaha-pss480-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const [voice, drums] = def.objects, bytes = (d) => Uint8Array.from(d);
function open(d = def, sim = d.simulate()) {
  const on = new Set(), sent = [], said = [];
  const g = { objectData: {}, loadedKeys: new Set(['drums']), leaveGuards: new Map(), emit() {}, setObjectData(k, x) { g.objectData[k] = bytes(x); }, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const send = (list) => { for (const m of list) { assert.equal(M.refuse(m), null); sent.push(bytes(m)); sim.handle(bytes(m)); } };
  return { g, sim, sent, said, send, api: { g, ctx: g.ctx, get data() { return g.objectData.voice; }, send, toast: (t) => said.push(t), confirm: async () => true, refresh() {} } };
}
const valuesOf = (p) => { if (p.options) return p.options.map(([v]) => v); const { min, max } = paramRange(p); return M.seq(max - min + 1, (i) => min + i); };

test('PSS-480: every setting keeps its value and changes only its own bits', () => {
  for (const o of [voice, drums]) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params.filter((x) => !x.hidden)) for (const v of valuesOf(p)) {
      const d = bytes(M.seq(o.size, (i) => i * 37 & 255)), was = d.slice(); writeParam(d, p, v);
      assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`);
      assert.ok(d.every((x, i) => x === was[i] || i === p.offset), `${p.key} touches its byte only`);
    }
    const d = o.init(); assert.equal(d.length, o.size); assert.deepEqual([...o.fromSyx([o.toSyx(d)])], [...d]);
  }
  // no bit in two settings
  const seen = new Map();
  for (const p of voice.params.filter((x) => !x.hidden)) { const bits = ((1 << (p.bits ?? 8)) - 1) << (p.shift ?? 0); assert.equal((seen.get(p.offset) ?? 0) & bits, 0, p.key); seen.set(p.offset, (seen.get(p.offset) ?? 0) | bits); }
  assert.deepEqual([V.levelText(0), V.levelText(98), V.levelText(127), V.levelText(103)], ['99', '1', '0 (off)', '0 (3.0 dB under 0)']);
  assert.equal(PRESETS.length, 100); assert.equal(PRESET_HASH.length, 200); assert.equal(new Set(PRESETS).size, 100);
});

test('PSS-480 messages: known, named, split into library entries; damaged ones are refused', async () => {
  for (const [d, name] of [[def, 'PSS-480'], [def680, 'PSS-680']]) {
    const all = d.simulate().panel(); assert.equal(all.length, 12); assert.equal(all.reduce((a, m) => a + m.length, 0), 13158);
    for (const m of all) { assert.ok(d.recognise(m)); assert.ok(d.isOwn(m)); assert.equal(M.refuse(m), null); assert.ok(d.describe(m).startsWith(name)); }
    const items = d.libraryItems(all); assert.deepEqual(items.map((x) => x.object), [...Array(5).fill('voice'), ...Array(6).fill(null), 'drums']);
    for (const x of items) assert.ok(d.recognise(x.msgs[0]));
    assert.match(d.sendQuestion(all), /the whole memory/); assert.match(d.sendQuestion([all[1], all[6]]), /voice bank 2 and accompaniment memory 1/); assert.equal(d.sendQuestion([[0xc0, 1]]), null);
  }
  const m = M.message('voice', 3, voice.init()), wrong = m.slice(); wrong[20] ^= 1;
  for (const bad of [wrong, m.slice(0, -2), [...m.slice(0, 40), 0xf7], [0xff]]) { assert.ok(M.refuse(bad)); assert.ok(!def.recognise(bad)); await assert.rejects(def.beforeWrite({}, [m, bad])); }
  assert.equal(await def.beforeWrite({}, [m]), true); assert.equal(M.refuse([0xc0, 5]), null);
  assert.ok(!def.recognise([0xf0, 0x43, 0x73, 0x0e, 0x06, 0xf7])); assert.throws(() => M.message('voice', 5, voice.init()));
});

test('PSS-480 voices: Edit reads the memory once, Store writes one bank, Hear edits puts bank 5 back', async () => {
  const x = open(), want = x.sim.state.voice[2].slice();
  assert.equal(voice.slots.names('u', x.g.ctx), null);
  assert.deepEqual(await voice.slots.fetch(x.api, 'u', 2), want); assert.match(x.said[0], /MIDI transmit channel button twice, then \+/);
  assert.equal(voice.slots.names('u', x.g.ctx).length, 5);
  const d = voice.init(); x.send([voice.slots.store('u', 1, x.g.ctx, d)]); assert.deepEqual([...x.sim.state.voice[1]], [...d]);
  assert.match(voice.slots.storeQuestion('u', 1, x.g.ctx), /voice bank 2/);
  assert.deepEqual(voice.slots.recall('u', 1, { channel: 2 }), [0xc2, 101]); assert.deepEqual(voice.slots.recall('p', 7, {}), [0xc0, 7]);
  await assert.rejects(voice.slots.fetch(x.api, 'p', 0), /does not send its presets/);
  const act = (t) => voice.actions.find((a) => a.label === t), was = x.sim.state.voice[4].slice();
  assert.equal(voice.sendParam(null, 0, d, x.g.ctx), null); x.g.objectData.voice = d;
  await act('Hear edits').run(x.api); assert.ok(x.g.leaveGuards.has('pss480-voice')); assert.deepEqual([...x.sim.state.voice[4]], [...d]); assert.equal(x.sim.state.voiceNow, 104);
  x.send(voice.sendParam(null, 0, d, x.g.ctx)); await act('Stop hearing edits').run(x.api); assert.deepEqual(x.sim.state.voice[4], was); assert.ok(!x.g.leaveGuards.size);
});
test('PSS-480: a damaged dump changes nothing', async () => {
  const x = open(); x.sim.panel = () => { const l = def.simulate().panel(); l[3] = l[3].slice(); l[3][9] ^= 1; return l; };
  await assert.rejects(voice.slots.fetch(x.api, 'u', 0), /damaged/); assert.equal(def._test.stateOf(x.g).mem.size, 0);
});

test('PSS-480 Custom Drummer: the grid keeps every byte, and takes new hits', async () => {
  assert.deepEqual(groovePages(def).map((v) => v.label), ['Pattern']);
  const x = open(), Pt = def.groove.patterns, p = await Pt.read(x.api, 'u', 0), was = M.tidyDrums(x.sim.state.drums[0]);
  assert.deepEqual([...G.fromGroove(p).bytes], [...was]);
  // a triplet beat, a soft hit, a roll, another length
  const add = (part, tick, sound, vel = 110) => ({ part, tick, note: 32 + sound, vel, gate: 3 });
  const q = { ...p, length: 6 * 24, timeSig: [6, 4], events: [...p.events.filter((e) => e.tick < 144), add('r', 28, 20), add('r', 36, 20), add('r', 13, 19, 60), ...[72, 75, 78].map((t) => add('s', t, 25))] };
  const { bytes: b, lines } = G.fromGroove(q); assert.equal(M.beatsOf(b), 6); assert.match(lines[0], /nearest one in 1 beat/);
  const row = (s) => b.indexOf(s, 1) - 1; assert.ok([20, 19 | 0x40, 25 | 0x80].every((s) => row(s) >= 0 && row(s) < 32));
  assert.ok(M.isTriplet(b, row(20), 1)); assert.deepEqual(M.hitsOf(b, row(20)), [28, 36]); assert.deepEqual(M.hitsOf(b, row(19 | 0x40)), [12]); assert.deepEqual(M.hitsOf(b, row(25 | 0x80)), [72, 75, 78]);
  assert.deepEqual([...G.fromGroove(G.toGroove(b)).bytes], [...b]);
  const lost = [6, 7].some((k) => was[M.STEPS_AT + 16 + k] !== b[M.STEPS_AT + 16 + k]); assert.ok(!lost, 'beats after the end stay');
  assert.throws(() => G.fromGroove({ ...p, events: M.seq(33, (i) => add('r', 0, i + 1)) }), /32 rows/);
  await Pt.write(x.api, 'u', 0, q); assert.deepEqual([...x.sim.state.drums[0]], [...b]); assert.deepEqual([...x.g.objectData.drums], [...b]);
  assert.deepEqual(def.groove.audition({}, 45, 100), [[0x9f, 45, 100], [0x8f, 45, 0]]);
});

test('PSS-480 translator: a voice comes back exactly, a DX voice arrives, the way back is close', () => {
  const sim = def.simulate();
  for (const d of [voice.init(), ...sim.state.voice]) assert.deepEqual([...voice.fromCommon(voice.toCommon(d), voice.init()).data], [...d]);
  for (const d of sim.state.voice) {
    const c = structuredClone(voice.toCommon(d)); delete c.extra.pss480;
    const { data: o, report } = voice.fromCommon(c, voice.init());
    for (const i of [0, 1]) assert.equal(o[i] & 15, d[i] & 15); assert.equal(o[14], d[14]); assert.equal(o[23], d[23]); assert.equal(o[15], d[15]);
    for (const i of [2, 3]) assert.ok(Math.abs(o[i] - d[i]) <= 2, `level ${o[i]} ${d[i]}`); for (const i of [6, 7, 8, 9, 10, 11]) assert.ok(Math.abs(o[i] - d[i]) <= 1); assert.deepEqual([o[12], o[13]], [d[12], d[13]]);
    assert.ok(report.dropped.some((t) => /LFO speed/.test(t)));
  }
  const x = voice.fromCommon({ osc: [{ wave: 'saw' }], amp: { env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.3 } } }, voice.init()).data; assert.equal(x.length, 32); assert.ok(x[3] < 60);
  const s = drums.fromCommon(drums.toCommon(sim.state.drums[0]), drums.init()).data; assert.deepEqual([...s], [...sim.state.drums[0]]); assert.equal(drums.fromCommon({}, drums.init()).data.length, 341);
});
