// Mutable Instruments Ambika: parameters, messages, live edits, parts and card, card files, settings, simulator and translator. The unit's own system runs
// in tests/mutable-instruments-ambika-emu*.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { def, internals as I, kindOf, msg, M, RAM, dataOf, programName, putName, initProgram, initMulti, cardFile, readCardFile, programFile, multiFile } from '../js/devices/defs/mutable-instruments-ambika.js';
import { LISTS, KNOB_TARGETS, INPUT_BITS } from '../js/devices/defs/mutable-instruments-ambika-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

const { P_PARAMS, M_PARAMS, G_PARAMS } = I, [program, multi, settings] = def.objects, S = 196;
const ctx = (o = {}) => ({ channel: 2, data: {}, loaded: new Set(), names: {}, ...o });
const withMulti = (m = initMulti(), more = {}) => ctx({ data: { multi: m, ...more }, loaded: new Set(['multi', ...Object.keys(more)]) });
const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const sample = (ps, d, k) => { for (const p of ps) if (!p.readOnly && !p.hidden) { const v = valuesOf(p); writeParam(d, p, v[(k * 37 + p.offset * 11 + (p.slot ?? 0)) % v.length]); } return d; };
const param = (list, key) => list.find((p) => p.key === key), list = (x) => Array.from(x);

test('Ambika: every value of each parameter goes in and comes back, and no parameter changes another', () => {
  for (const [o, ps] of [[program, P_PARAMS], [multi, M_PARAMS], [settings, G_PARAMS]]) {
    const keys = new Set(), touched = new Uint8Array(o.size);
    for (const p of ps) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); touched[p.offset] = 1; if (/^k\dt$/.test(p.key)) touched[p.offset + 1] = 1;
      assert.ok(o.layout.some((l) => l.group === p.group), p.group); if (o.sections && p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
      if (p.readOnly) continue;
      const card = /^voice/.test(p.key), others = ps.filter((x) => x !== p && !x.readOnly), d = sample(ps, o.init(), 5), was = others.map((x) => readParam(d, x));
      for (const v of valuesOf(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (!p.options) assert.ok(formatParam(p, v)); }
      assert.deepEqual(others.map((x) => readParam(d, x)), was, `${p.key}${card ? ' (voicecard)' : ''}`);
    }
    const name = o === program ? new Set(Array.from({ length: 16 }, (_, i) => S + i)) : new Set([3, 7, 11, 15, 19, 23]);
    assert.deepEqual(list(touched.keys()).filter((i) => !touched[i] && !name.has(i)), [], o.key);
  }
});

test('Ambika: lists, ranges and the targets of the knobs are those of the system', (t) => {
  const file = new URL('../re/other/pop/amb/lists.json', import.meta.url);
  if (!existsSync(file)) { t.skip('no firmware'); return; }
  const l = JSON.parse(readFileSync(file)), U = { 5: 'wave', 6: 'operator', 7: 'sub', 8: 'filter', 9: 'sync', 10: 'division', 12: 'source', 14: 'op', 15: 'raga', 16: 'mode', 17: 'direction', 18: 'polyphony', 22: 'groove', 24: 'out' };
  for (const [u, k] of Object.entries(U)) assert.deepEqual(LISTS[k].map((x) => x.lcd), l.units[u], k); assert.deepEqual(LISTS.lfo.slice(0, l.units[11].length).map((x) => x.lcd), l.units[11]); assert.equal(LISTS.dest.length, l.units[13].length);
  const at = new Map(P_PARAMS.filter((p) => /^p\d/.test(p.key)).map((p) => [p.offset, p])); let seen = 0;
  for (const { r: [object, offset, unit, lo, hi, copies, step] } of l.params) for (let i = 0; i < copies; i++) {
    if (object > 1) continue; const p = at.get(offset + i * step); assert.ok(p, `${object} ${offset}`); seen++;
    const v = valuesOf(p), min = v[0] < 0 ? (lo << 24) >> 24 : lo; assert.deepEqual([v[0], v.at(-1)], [min, hi], `${p.group} ${p.label} (unit ${unit})`);
  }
  assert.equal(seen, at.size); assert.equal(KNOB_TARGETS.length > 40, true);
});

test('Ambika: messages: nibbles, sum, parts; what is never sent', () => {
  assert.deepEqual(M.askProgram(0), [0xf0, 0, 0x21, 2, 0, 4, 0x13, 1, 0, 0, 0xf7]); assert.deepEqual(M.askPart(null).slice(6, 8), [0x15, 0]); assert.equal(M.patch(initProgram(), 5).length, 235); assert.equal(M.part(initProgram(), 0).length, 179);
  const m = M.patch(sample(P_PARAMS, initProgram(), 3), 2); assert.ok(m.slice(1, -1).every((x) => x < 128)); assert.equal(kindOf(m), 1); assert.equal(m[7], 3);
  for (let at = 1; at < 6; at++) { const x = [...m]; x[at] ^= 9; assert.equal(kindOf(x), null); } const bad = [...m]; bad[20] ^= 1; assert.equal(kindOf(bad), null, 'wrong sum');
  for (const x of [msg(1, 7, new Uint8Array(112)), msg(5, 90, new Uint8Array(84)), M.poke(0x3e4, 1), M.peek(0, 4), msg(3, 0, [1])]) assert.ok(def.skipOnSend(x)); assert.equal(def.skipOnSend(m), null); assert.equal(def.skipOnSend(M.multi(initMulti())), null);
  assert.ok(def.isRequest(M.askAll())); assert.ok(!def.isRequest(m)); assert.match(def.describe(m), /patch, part 3/);
  assert.ok(def.gapAfter(M.askAll()) > 1200 && def.gapAfter(M.askProgram(1)) > 330, 'the unit hears nothing while it answers'); assert.ok(def.gapAfter(m) >= 45); assert.ok(def.gapAfter([0xc0, 1]) >= 150); assert.equal(def.gapAfter([0xb0, 6, 1]), 0);
});

test('Ambika: single changes: NRPN when the part is alone on its channel, else the whole patch or part', (t) => {
  t.after(() => { I.unit.part = 0; });
  const d = initProgram(), p = param(P_PARAMS, 'p2'); writeParam(d, p, -5); I.unit.part = 3;
  assert.equal(kindOf(p.send(-5, ctx(), d)[0]), 1, 'without the multi the channel is not known'); assert.equal(p.send(-5, ctx(), d)[0][7], 4);
  assert.deepEqual(p.send(-5, withMulti(), d), [[0xb3, 99, 0], [0xb3, 98, 2], [0xb3, 6, 1], [0xb3, 38, 123]]);
  const share = initMulti(); share[0] = 0; const w = p.send(-5, withMulti(share), d); assert.equal(kindOf(w[0]), 1, 'part 1 hears all channels'); assert.equal(w.sendKey, 'whole:patch');
  const g = I.initSettings(); g[0] = 4; assert.equal(kindOf(p.send(-5, withMulti(initMulti(), { global: g }), d)[0]), 1, 'the input filter stops NRPN');
  const step = param(P_PARAMS, 'g3'); writeParam(d, step, 2); assert.deepEqual(step.send(2, withMulti(), d).map((x) => x[2]).filter((_, i) => i % 4 === 1), [(166) & 127, (167) & 127]); assert.equal(kindOf(step.send(2, ctx(), d)[0]), 5); assert.ok(d[166] & 128 && d[167] & 128);
  let now = initProgram(); const c = withMulti(); for (const m of [...p.send(-5, c, d), ...step.send(2, c, d)]) now = program.receive(m, now, c) ?? now; assert.deepEqual(list(now), list(d));
  assert.equal(program.receive([0xb0, 38, 3], now, c), null, 'another channel'); assert.equal(program.receive(M.patch(d, 1), now, c), null, 'another part'); assert.ok(program.receive(M.part(d, 3), now, c));
  const rate = param(P_PARAMS, 'p29'); for (const v of [0, 7, 14, 15, 100, 142]) assert.equal(rate.parse(formatParam(rate, v)), v); assert.equal(formatParam(param(M_PARAMS, 'm24'), 39), 'External');
  const n = param(P_PARAMS, 'n0'); for (const v of [0, 60, 61, 127]) assert.equal(n.parse(formatParam(n, v)), v); assert.equal(formatParam(n, 60), 'C4');
});

test('Ambika: steps are grids, their end follows the lengths', () => {
  const [a, b] = ['Step sequences', 'Note pattern'].map((g) => findStepLanes(P_PARAMS.filter((p) => p.group === g), g, true)); assert.deepEqual([a.lanes.length, a.length, b.lanes.length, b.length], [2, 16, 3, 16]);
  const d = initProgram(); d[124] = 5; d[125] = 9; d[126] = 30; assert.equal(program.groupInfo['Step sequences'].steps.end(d), 9); assert.equal(program.groupInfo['Note pattern'].steps.end(d), 16);
});

test('Ambika: a voicecard plays for one part; the multi goes whole', () => {
  const d = initMulti(), v = param(M_PARAMS, 'voice2'); assert.equal(readParam(d, v), 1); writeParam(d, v, 4); assert.equal(d[3], 0x3b); assert.equal(d[15], 4); writeParam(d, v, 0); assert.equal(d[15], 0);
  const m = v.send(0, ctx(), d); assert.deepEqual(m[0], M.multi(d)); assert.equal(m.sendKey, 'whole:multi'); assert.equal(multi.multi.on(0, d), true); assert.equal(multi.multi.on(1, d), false);
  assert.deepEqual(multi.slots.recall(2, 9), [[0xb0, 0, 27], [0xc0, 9]]);
});

const wire = (s) => {
  const put = [], toasts = [], handle = (m) => (s.handle([...m]) ?? []).map((x) => Uint8Array.from(x)), listeners = new Set();
  const send = (m) => { const r = handle(m); for (const x of r) for (const f of [...listeners]) f(x); return r; };
  const g = { demo: true, entry: { id: 'x', model: 'x' }, emit() {}, setBusy() {}, on: () => () => {}, error: (e) => { throw e; }, host: { library: { put: async (x) => put.push(x) } }, client: { send: async (m) => { send(m); } }, transport: { on: (_e, f) => { listeners.add(f); return () => listeners.delete(f); }, send } };
  return { put, toasts, api: { ctx: ctx({ channel: 0 }), g, toast: (...a) => toasts.push(a), confirm: async () => true, send: async (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) send(x); }, request: async (m, ok, dec) => { const r = handle(m).find(ok); if (!r) throw new Error('No answer.'); return dec(r); }, setData(d) { this.data = d; } } };
};

test('Ambika: parts and card with the simulator: a copy first, put back, empty numbers, names', async (t) => {
  t.after(() => { I.unit.part = 0; I.unit.known = false; });
  const s = def.simulate(), { api, put } = wire(s), d = sample(P_PARAMS, initProgram(), 2), was = list(s.state.parts[4].slice(0, S)), all = () => s.state.parts.map((x) => list(x.slice(0, S)).join());
  const ms = I.both(d, 4); assert.deepEqual(ms.map((m) => [m[6], m[7]]), [[1, 5], [5, 5]]); assert.ok(await def.beforeWrite(api, ms)); assert.equal(put.length, 1); assert.match(put[0].name, /part 5/); await api.send(ms);
  assert.deepEqual(list(s.state.parts[4].slice(0, S)), list(d.slice(0, S))); assert.deepEqual(list((await program.slots.fetch(api, 0, 4)).slice(0, S)), list(d.slice(0, S))); await program.actions.at(-1).run(api); assert.deepEqual(list(s.state.parts[4].slice(0, S)), was);
  I.unit.part = 1; const before = all(), got = await program.slots.fetch(api, 1, 3); assert.deepEqual(list(got.slice(0, S)), list(s.state.card.get(3).slice(0, S))); assert.deepEqual(all(), before, 'what played is back');
  await assert.rejects(program.slots.fetch(api, 1, 90), /A090 did not load/); assert.deepEqual(all(), before); assert.ok(!program.slots.writable(0) && !program.slots.writable(1) && !program.slots.store); assert.deepEqual(program.slots.recall(1, 3, withMulti()), [[0xb1, 0, 0], [0xc1, 3]]);
  const names = []; await program.slots.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 128); assert.equal(names[5], programName(s.state.card.get(5))); assert.equal(names[40], ''); assert.deepEqual(all(), before);
  await def.beforeWrite(api, [M.multi(initMulti())]); assert.match(put.at(-1).name, /multi and all parts/); assert.equal(put.at(-1).bytes.filter((x) => x === 0xf7).length, 13);
});

test('Ambika: the settings are touched only in the system that the editor knows', async (t) => {
  t.after(() => { I.unit.known = false; });
  const s = def.simulate(), { api } = wire(s), out = param(G_PARAMS, 'g1'); I.unit.known = false; assert.ok(settings.warning()); assert.ok(out.dynamic().hidden); assert.equal(out.send(2, ctx(), I.initSettings()), null);
  const d = await settings.fetch(api); assert.deepEqual(list(d), list(s.state.global)); assert.equal(settings.warning(), null); writeParam(d, out, 2); const m = out.send(2, ctx(), d); assert.deepEqual(m, [M.poke(RAM.settings + 1, 2)]); await api.send(m); assert.equal(s.state.global[1], 2);
  assert.ok(param(G_PARAMS, 'in1').readOnly, 'SysEx cannot be stopped from here'); assert.equal(INPUT_BITS.length, 4); for (const at of [0, 1, 2, 6]) { const x = I.initSettings(); x[at] = 77; assert.ok(!I.isSettings(x)); }
  s.state.parts[0][120] ^= 1; const req = api.request; api.request = async (q, ok, dec) => { const r = await req(q, ok, dec); if (q[6] === 0x1f && r.length === 84) r[8] ^= 3; return r; }; await settings.fetch(api); assert.equal(I.unit.known, false);
});

test('Ambika: files of the card: there and back, one part of a file, wrong files', () => {
  const d = putName(sample(P_PARAMS, initProgram(), 6), 'Deep and wide'), f = programFile(d); assert.equal(f.length, 256); const r = readCardFile(f); assert.deepEqual([r.name, r.type], ['Deep and wide', 'PRO']); assert.deepEqual(list(I.programsIn(r)[0].data), list(d));
  const pat = readCardFile(cardFile('Only patch', [[1, 0, d.slice(0, 112)]])), base = initProgram(); assert.equal(pat.type, 'PAT'); const over = I.programsIn(pat, base)[0].data; assert.deepEqual(list(over.slice(0, 112)), list(d.slice(0, 112))); assert.deepEqual(list(over.slice(112, S)), list(base.slice(112, S)));
  const seq = readCardFile(cardFile('Only steps', [[2, 0, d.slice(120, 192)]])); assert.equal(seq.type, 'SEQ'); assert.deepEqual(list(I.programsIn(seq, base)[0].data.slice(120, 192)), list(d.slice(120, 192)));
  const parts = [1, 2, 3, 4, 5, 6].map((k) => sample(P_PARAMS, initProgram(), k)), m = sample(M_PARAMS, initMulti(), 3), mul = readCardFile(multiFile({ multi: m, parts }, 'Six')); assert.equal(mul.type, 'MUL'); assert.deepEqual(I.cardMsgs(mul), I.wholeMsgs({ multi: m, parts }));
  assert.equal(readCardFile(f.slice(0, 60)), null); const odd = Uint8Array.from(f); odd[8] = 65; assert.equal(readCardFile(odd), null); assert.equal(readCardFile(new Uint8Array(3)), null);
  const [kind] = def.files; assert.equal(kind.identify(f).name, 'Deep and wide'); assert.equal(kind.identify(new Uint8Array(300)), null); assert.equal(kind.patches(multiFile({ multi: m, parts }, 'Six')).length, 6);
});

test('Ambika: a dump: the multi and six programs as library items', () => {
  const s = def.simulate(), ms = s.handle(M.askAll()); assert.equal(ms.length, def.fullDump[0].expect); assert.ok(ms.every((m) => def.fullDump[0].accept(m)));
  const items = def.libraryItems(ms); assert.deepEqual(items.map((x) => x.object), ['multi', ...Array(6).fill('program')]); assert.equal(items[3].label, 'Program of part 3'); assert.deepEqual(list(items[3].data.slice(0, S)), list(s.state.parts[2].slice(0, S))); assert.equal(items[3].msgs.length, 2);
  assert.deepEqual(list(program.fromSyx(items[3].msgs)), list(items[3].data)); assert.deepEqual(list(multi.fromSyx(ms)), list(s.state.multi)); assert.equal(multi.sendAll.memory, false);
  const u = def.simulate(); for (const m of ms) u.handle(m); assert.deepEqual(u.handle(M.askAll()), ms); assert.equal(dataOf(ms[0]).length, 56);
});

test('Ambika: the shared model: a program comes back exactly, another sound keeps its settings', () => {
  for (const k of [1, 2, 7]) { const d = putName(sample(P_PARAMS, initProgram(), k), 'Same'); assert.deepEqual(list(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), initProgram()).data), list(d)); }
  const c = { model: 1, kind: 'patch', name: 'Three waves of sound', voice: { mode: 'legato', bendUp: 3, bendDown: 3, portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw', coarse: 0, fine: 0, level: 1 }, { wave: 'triangle', coarse: 7, fine: 12, level: 0.5 }, { wave: 'square', coarse: -5, fine: 0, level: 0.6 }, { wave: 'noise', level: 0.3 }],
    filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.2, envDepth: 0.5, lfo2: 0.25, keyTrack: 0.6, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.4 } }, amp: { level: 0.7, env: { attack: 0.1, decay: 0.2, sustain: 0.9, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.6 }, { wave: 'saw', rate: 0.2 }], pitch: { lfo1: 0.1 }, velocity: { on: true, depths: { level: 0.5 } } };
  const { data, report } = program.fromCommon(c, initProgram()), b = program.toCommon(data); assert.equal(data.length, 212); assert.deepEqual(report.dropped, []);
  assert.deepEqual([b.name, b.voice.mode, b.voice.bendUp, b.filter.type], ['Three waves of', 'legato', 3, 'hpf']); assert.deepEqual(b.osc.map((o) => [o.wave, o.coarse]), [['saw', 0], ['triangle', 7], ['square', -12], ['noise', undefined]]); assert.ok(Math.abs(b.osc[1].fine - 12) <= 1);
  for (const [x, y] of [[b.osc[1].level, 0.5], [b.filter.cutoff, 0.5], [b.filter.resonance, 0.2], [b.filter.envDepth, 0.5], [b.filter.lfo2, 0.25], [b.filter.keyTrack, 0.6], [b.filter.env.sustain, 0.3], [b.amp.env.sustain, 0.9], [b.amp.level, 0.7], [b.lfo[0].rate, 0.6], [b.pitch.lfo1, 0.1], [b.velocity.depths.level, 0.5]]) assert.ok(Math.abs(x - y) < 0.02, `${x} ${y}`);
  assert.deepEqual(b.lfo.map((x) => x.wave), ['triangle', 'saw']);
});
