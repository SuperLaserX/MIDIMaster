// Mutable Instruments Shruthi-1: parameters, messages, live edits, stores, the memory, the user wave, simulator and translator. The unit's
// own system runs in tests/mutable-instruments-shruthi-1-emu*.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { def, internals as I, kindOf, isPatch, current, patchAt, sequenceAt, stepBytes, waveBytes, waveFrom } from '../js/devices/defs/mutable-instruments-shruthi-1.js';
import { LISTS, DEST_ORDER, CONTROLS, BOARDS, scaled } from '../js/devices/defs/mutable-instruments-shruthi-1-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

const { M, msg, PATCH_PARAMS, SEQUENCE_PARAMS, G_PARAMS } = I, [patch, sequence, global] = def.objects;
const ctx = (o = {}) => ({ channel: 2, data: {}, loaded: new Set(), names: {}, ...o });
const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const sample = (ps, d, k) => { for (const p of ps) if (!p.readOnly && !p.hidden) { const v = valuesOf(p); writeParam(d, p, v[(k * 37 + p.offset * 11 + (p.slot ?? 0)) % v.length]); } return d; };
const param = (list, key) => list.find((p) => p.key === key);

test('Shruthi-1: every value of each parameter goes in and comes back, and no parameter changes another', () => {
  for (const [o, ps] of [[patch, PATCH_PARAMS], [sequence, SEQUENCE_PARAMS], [global, G_PARAMS]]) {
    const keys = new Set(), touched = new Uint8Array(o.size);
    for (const p of ps) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); touched[p.offset] = 1;
      assert.ok(o.layout.some((l) => l.group === p.group), p.group); if (o.sections && p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
      if (p.readOnly) continue;
      const d = sample(ps, o.init(), 5), was = ps.filter((x) => x !== p).map((x) => readParam(d, x));
      for (const v of valuesOf(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (!p.options) assert.ok(formatParam(p, v)); }
      assert.deepEqual(ps.filter((x) => x !== p).map((x) => readParam(d, x)), was, p.key);
    }
    const free = o === patch ? new Set([68, 69, 70, 71, 72, 73, 74, 75, 88, 90]) : new Set();
    assert.deepEqual([...touched.keys()].filter((i) => !touched[i] && !free.has(i)), [], o.key);
  }
});

test('Shruthi-1: the lists are the texts of the display, the controllers those of the system', (t) => {
  const file = new URL('../re/other/pop/shr/lists.json', import.meta.url);
  if (!existsSync(file)) { t.skip('no firmware'); return; }
  const l = JSON.parse(readFileSync(file)), U = { 4: 'wave', 5: 'sub', 6: 'operator', 10: 'source', 13: 'raga', 15: 'out', 16: 'mode', 17: 'division', 18: 'groove', 20: 'retrigger', 21: 'start', 23: 'board', 24: 'svf1', 25: 'svf2', 26: 'op', 27: 'fx', 28: 'route', 29: 'pole', 30: 'flavour', 31: 'sp' };
  for (const [u, k] of Object.entries(U)) assert.deepEqual(LISTS[k].map((x) => x.lcd), l.units[u], k);
  assert.deepEqual(DEST_ORDER.map((v) => LISTS.dest[v].lcd), l.units[11]); assert.equal(new Set(DEST_ORDER).size, 27);
  const cc = new Map(); l.params.forEach(([off, unit, min, max, a, b]) => { for (const c of [a, b]) if (c) cc.set(c, { nrpn: off, min: unit === 2 ? (min << 24) >> 24 : min, max, raw: unit === 0 }); });
  assert.deepEqual([...cc].sort((a, b) => a[0] - b[0]), [...CONTROLS].sort((a, b) => a[0] - b[0]));
  assert.equal(scaled(CONTROLS.get(22), 0), -24); assert.equal(scaled(CONTROLS.get(22), 127), 24);
});

test('Shruthi-1: messages: nibbles, sum, both headers, slots', () => {
  assert.deepEqual(M.askPatch(), [0xf0, 0, 0x21, 2, 0, 2, 0x11, 0, 0, 0, 0xf7]);
  assert.deepEqual(M.storePatch(79), [0xf0, 0, 0x21, 2, 0, 2, 0x21, 0, 0, 0, 4, 15, 4, 15, 0xf7]);
  const m = M.patch(I.initPatch()); assert.equal(m.length, 195); assert.ok(m.slice(1, -1).every((x) => x < 128)); assert.equal(kindOf(m), 1);
  for (let at = 1; at < 6; at++) { const x = [...m]; x[at] ^= 9; assert.equal(kindOf(x), null); }
  const bad = [...m]; bad[20] ^= 1; assert.equal(kindOf(bad), null, 'wrong sum'); const old = [...m]; old.splice(1, 5, 0, 0x20, 0x77, 0, 2); assert.equal(kindOf(old), 1);
  assert.deepEqual(patch.slots.recall(1, 5, ctx()), [[0xb2, 0, 0], [0xc2, 21]]); assert.deepEqual(patch.slots.recall(3, 0, ctx()), [[0xb2, 0, 1], [0xc2, 16]]); assert.equal(patch.slots.slotLabel(1, 0), '017');
  assert.ok(def.skipOnSend([0xf0, 0, 0x20, 0x77, 0, 2, 0x7e, 0, 1, 2, 0, 3, 0xf7])); assert.ok(def.skipOnSend([0xf0, 0, 0x20, 0x77, 0, 2, 0x7f, 0, 0, 0, 0xf7])); assert.equal(def.skipOnSend(m), null);
  assert.ok(def.skipOnSend(msg(1, 0, new Uint8Array(92).fill(200)))); assert.ok(def.gapAfter(M.storePatch(3)) > 400); assert.ok(def.gapAfter(msg(0x40, 3, new Uint8Array(128))) >= 500);
  assert.equal(global.sendAll.memory, true); assert.ok(def.isRequest(M.askMemory())); assert.ok(!def.isRequest(m)); assert.match(def.describe(M.storePatch(16)), /slot 17/);
});

test('Shruthi-1: live edits go by NRPN on the channel of the unit and come back as an edit', () => {
  const d = I.initPatch(), p = param(PATCH_PARAMS, 'p2'); writeParam(d, p, -5);
  assert.deepEqual(p.send(-5, ctx(), d), [[0xb2, 99, 0], [0xb2, 98, 2], [0xb2, 6, 1], [0xb2, 38, 123]]);
  const g = I.initGlobal(); g[5] = 9; const c = ctx({ data: { global: g }, loaded: new Set(['global']) }); assert.equal(p.send(-5, c, d)[0][0], 0xb8);
  let now = I.initPatch(); for (const m of p.send(-5, ctx(), d)) now = patch.receive(m, now, ctx()) ?? now; assert.deepEqual([...now], [...d]);
  assert.equal(patch.receive([0xb2, 74, 12], now, ctx())[12], 12); assert.equal(patch.receive([0xb3, 74, 12], now, ctx()), null);
  const step = param(SEQUENCE_PARAMS, 'g3'), s = I.initSequence(); writeParam(s, step, 2); assert.deepEqual(step.send(2, ctx(), s), [msg(5, 3, [s[8], s[9]])]); assert.equal(s[8] & 128, 128); assert.equal(s[9] & 128, 128);
  assert.deepEqual(sequence.receive(msg(5, 3, [1, 2]), s).slice(8, 10).join(), '1,2');
  assert.equal(formatParam(param(PATCH_PARAMS, 'p25'), 0), '1 step'); assert.equal(formatParam(param(PATCH_PARAMS, 'p25'), 143), '127'); assert.equal(formatParam(param(PATCH_PARAMS, 'p101'), 39), 'External');
  const rate = param(PATCH_PARAMS, 'p25'); for (const v of [0, 7, 15, 16, 100, 143]) assert.equal(rate.parse(formatParam(rate, v)), v);
  const n = param(SEQUENCE_PARAMS, 'n0'); for (const v of [0, 60, 61, 127]) assert.equal(n.parse(formatParam(n, v)), v); assert.equal(formatParam(n, 60), 'C4');
});

test('Shruthi-1: the filter board of the settings names the places of the patch', () => {
  const cells = PATCH_PARAMS.filter((p) => p.dynamic), d = I.initPatch(), g = I.initGlobal(), c = ctx({ data: { global: g }, loaded: new Set(['global']) });
  assert.equal(cells.length, 4); assert.ok(cells.every((p) => !p.dynamic(d, ctx()).hidden), 'without the settings all four show'); assert.ok(cells.every((p) => p.dynamic(d, c).hidden));
  g[9] = 5; assert.deepEqual(cells.filter((p) => !p.dynamic(d, c).hidden).map((p) => p.dynamic(d, c).label), ['Mode', 'Flavour']); assert.equal(BOARDS.length, LISTS.board.length);
});

test('Shruthi-1: a sequence: a rest inside stays, steps past the end are not stored, the steps are a grid', () => {
  const d = I.initSequence(); d.set([0, 0], 2 + 8); d[0] = 6; const b = stepBytes(d); assert.deepEqual(b.slice(8, 12), [60, 0, 60, 64]); assert.deepEqual(b.slice(12), Array(20).fill(0));
  assert.equal(sequence.fromSyx([sequence.toSyx(d)])[0], 6); assert.equal(I.fromSteps(new Uint8Array(32))[0], 1);
  const f = findStepLanes(SEQUENCE_PARAMS.filter((p) => p.group === 'Steps'), 'Steps', true); assert.equal(f.lanes.length, 4); assert.equal(f.length, 16);
});

test('Shruthi-1: older patches are read as the unit reads them', () => {
  const d = I.initPatch(); d[91] = 0x21; d.fill(9, 76, 84); d[89] = 0x6e; d[90] = 0x67; const c = current(d); assert.equal(c[91], 0x25); assert.equal(c[78], 120); assert.deepEqual([...c.slice(84, 91)], Array(7).fill(0));
  assert.ok(isPatch(d)); d[8] = 200; assert.ok(!isPatch(d));
});

const wire = (s) => {
  const put = [], toasts = [], handle = (m) => s.handle([...m]).map((x) => Uint8Array.from(x));
  const listeners = new Set(), g = { entry: { id: 'x', model: 'x' }, emit() {}, setSlotName(...a) { (this.names ??= []).push(a); }, host: { library: { put: async (x) => put.push(x) } }, client: { send: async (m) => { handle(m); } }, transport: { on: (_e, f) => { listeners.add(f); return () => listeners.delete(f); } } };
  return { put, toasts, api: { ctx: ctx({ channel: 0 }), g, toast: (...a) => toasts.push(a), confirm: async () => true, send: async (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) handle(x); }, request: async (m, ok, dec) => { const r = handle(m).find(ok); if (!r) throw new Error('No answer.'); return dec(r); }, setData() {} } };
};
test('Shruthi-1: slots with the simulator: a copy first, put back, empty and missing slots', async () => {
  const s = def.simulate(), { api, put, toasts } = wire(s), d = I.clean(sample(PATCH_PARAMS, I.initPatch(), 2)), was = Uint8Array.from(s.state.patches[20]), seq = Uint8Array.from(s.state.seq);
  const ms = patch.slots.store(1, 4, api.ctx, d); assert.equal(ms.length, 2); assert.ok(await def.beforeWrite(api, ms)); assert.equal(put.length, 1); await api.send(ms); assert.deepEqual([...s.state.patches[20]], [...d]);
  assert.deepEqual([...await patch.slots.fetch(api, 1, 4)], [...d]); assert.deepEqual([...s.state.seq], [...seq], 'the sequence that plays stays'); assert.ok(await patch.slots.stored(api, 1, 4, d));
  await patch.actions.at(-1).run(api); assert.deepEqual([...s.state.patches[20]], [...was]);
  await assert.rejects(patch.slots.fetch(api, 1, 50), /Slot 67 is empty/); await assert.rejects(patch.slots.fetch(api, 2, 0), /ends at 80/);
  assert.equal(await def.beforeWrite(api, patch.slots.store(2, 0, api.ctx, d)), false); assert.equal(toasts.at(-1)[1], 'bad');
  const q = sample(SEQUENCE_PARAMS, I.initSequence(), 4); q[0] = 12; await api.send(sequence.slots.store(0, 9, api.ctx, q)); assert.ok(await sequence.slots.stored(api, 0, 9, q));
  assert.deepEqual(patch.slots.banks(), [[0, 'Internal'], [1, 'External']]);
});

test('Shruthi-1: the whole memory: patches and sequences out of the parts', () => {
  const s = def.simulate(), blocks = s.handle(M.askMemory()); assert.equal(blocks.length, 80); assert.ok(blocks.every((m) => def.fullDump[0].accept(m)));
  const items = def.libraryItems(blocks); assert.equal(items.filter((x) => x.object === 'patch').length, 60); assert.equal(items.filter((x) => x.object === 'sequence').length, 80);
  const one = items.find((x) => x.key === 'p30'); assert.equal(one.label, 'Patch 31'); assert.deepEqual([...one.data], [...s.state.patches[30]]); assert.equal(patchAt(15) + 92, 1488); assert.equal(sequenceAt(15) + 32, 2000);
  const alone = def.libraryItems(one.msgs); assert.equal(alone.length, 1); assert.equal(alone[0].label, 'Patch 31'); assert.equal(alone[0].msgs.length, 2);
  const u = def.simulate(); u.state.patches[30] = null; for (const m of blocks) u.handle(m); assert.deepEqual([...u.state.patches[30]], [...s.state.patches[30]]);
  assert.deepEqual([...patch.fromSyx(blocks)], [...s.state.patches[0]]);
});

test('Shruthi-1: the user wave: 8 waves there and back, through a file', () => {
  const frames = Array.from({ length: 8 }, (_, w) => Float32Array.from({ length: 128 }, (_, i) => Math.sin((2 * Math.PI * (w + 1) * i) / 128))), b = waveBytes({ frames }); assert.equal(b.length, 1032); assert.equal(b[128], b[0]);
  const back = waveFrom(b); back.frames.forEach((f, w) => assert.ok(f.every((x, i) => Math.abs(x - frames[w][i]) < 0.006))); assert.deepEqual(waveBytes(back), b);
  const [syx] = def.wavetables.files; assert.deepEqual(waveBytes(syx.read(syx.write({ frames }))[0]), b); assert.throws(() => syx.read(Uint8Array.from([0xf0, 0xf7])));
});

test('Shruthi-1: the shared model: a patch comes back exactly, another sound keeps its settings', () => {
  for (const k of [1, 2, 7]) { const d = I.clean(sample(PATCH_PARAMS, I.initPatch(), k)); assert.deepEqual([...patch.fromCommon(JSON.parse(JSON.stringify(patch.toCommon(d))), I.initPatch()).data], [...d]); }
  const c = { model: 1, kind: 'patch', name: 'Three waves', tempo: 98, voice: { mode: 'legato', bendUp: 3, bendDown: 3, portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw', coarse: 0, fine: 0, level: 1 }, { wave: 'triangle', coarse: 7, fine: 12, level: 0.5 }, { wave: 'square', coarse: -5, fine: 0, level: 0.6 }, { wave: 'noise', level: 0.3 }],
    filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.2, envDepth: 0.5, lfo2: 0.25, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.4 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.9, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.6 }, { wave: 'saw', rate: 0.2 }], pitch: { lfo1: 0.1 }, velocity: { on: true, depths: { level: 0.5 } } };
  const { data, report } = patch.fromCommon(c, I.initPatch()), b = patch.toCommon(data); assert.ok(isPatch(data)); assert.deepEqual(report.dropped, []);
  assert.deepEqual([b.name, b.tempo, b.voice.mode, b.voice.bendUp], ['Three wa', 98, 'legato', 3]); assert.deepEqual(b.osc.map((o) => [o.wave, o.coarse]), [['saw', 0], ['triangle', 7], ['square', -12], ['noise', undefined]]); assert.ok(Math.abs(b.osc[1].fine - 12) <= 1);
  for (const [x, y] of [[b.osc[1].level, 0.5], [b.filter.cutoff, 0.5], [b.filter.resonance, 0.2], [b.filter.envDepth, 0.5], [b.filter.lfo2, 0.25], [b.filter.env.sustain, 0.3], [b.amp.env.sustain, 0.9], [b.lfo[0].rate, 0.6], [b.pitch.lfo1, 0.1], [b.velocity.depths.level, 0.5]]) assert.ok(Math.abs(x - y) < 0.02, `${x} ${y}`);
  assert.deepEqual(b.lfo.map((x) => x.wave), ['triangle', 'saw']);
});
