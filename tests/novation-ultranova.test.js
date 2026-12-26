// Novation UltraNova: parameters, messages, live edits, stores, simulator and translator. The unit's own system runs in
// tests/novation-ultranova-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { M, PARAMS, initPatch, initGlobal, kindOf, convert, decodePatch, sendable, applyControl, slotName, slotTypes, patchName } from '../js/devices/defs/novation-ultranova.js';
import { ROWS, FX, CTL, TWEAKS, UNUSED } from '../js/devices/defs/novation-ultranova-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 2, data: {}, loaded: new Set(), names: {}, ...o });
const [patch, global] = def.objects;
const param = (key) => PARAMS.find((p) => p.key === key);
const now = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const edit = (d, key, v, c = ctx()) => { const p = param(key); writeParam(d, p, v); return p.send(v, c, d); };

test('every bit of a patch and of the settings has one parameter; every group and section is listed; no unused byte is shown', () => {
  for (const o of def.objects) {
    const seen = new Uint8Array(o.size), keys = new Set();
    for (const p of o.params) {
      const mask = p.bits ? ((1 << p.bits) - 1) << (p.shift ?? 0) : 127;
      for (let i = 0; i < (p.key === 'start' || (p.get && p.offset >= 0x1b2) ? 2 : 1); i++) { assert.equal(seen[p.offset + i] & mask, 0, p.key); seen[p.offset + i] |= mask; }
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(o.layout.some((l) => l.group === p.group), p.group);
      if (o.sections) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
    }
    if (o.nameField) seen.fill(127, 2, 18);
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 127), []);
  }
  for (const b of UNUSED) assert.ok(PARAMS.filter((p) => p.offset === b).every((p) => p.hidden), String(b));
  assert.equal(new Set([...CTL.values()]).size, CTL.size);
});

test('messages: whole, 7 bits, the bank of a store counts, never an update message', () => {
  const d = initPatch();
  assert.deepEqual(M.patch(d).slice(0, 13), [0xf0, 0, 0x20, 0x29, 3, 1, 0x7f, 0, 0, 0x10, 0, 0, 0]);
  assert.equal(M.patch(d).length, 526);
  assert.deepEqual([...decodePatch(M.patch(d))], [...d]);
  const s = patch.slots.store(4, 127, ctx(), d);
  assert.deepEqual(s.slice(7, 13), [1, 1, 0x10, 0, 4, 127]);
  assert.ok(def.gapAfter(s) >= 100);
  assert.deepEqual(patch.slots.recall(2, 5, ctx()), [[0xb2, 32, 2], [0xc2, 5]]);
  assert.equal(M.global(initGlobal()).length, 254);
  for (const f of def.fullDump.filter((x) => x.bytes)) assert.equal(f.bytes(ctx())[7], 0x41);
  assert.equal(def.fullDump.length, 513);
  for (const t of [0x7c, 0x7d, 0x7e, 0x7f]) { const u = [...M.askPatch()]; u[7] = t; assert.equal(kindOf(u), null); assert.ok(def.skipOnSend(u)); assert.ok(!def.recognise(u)); }
  assert.equal(def.skipOnSend(s), null);
  const answer = [...s]; answer[8] = 0;
  assert.deepEqual(sendable(answer), s); assert.deepEqual(def.rewriteOnSend(answer), [s]); assert.equal(def.rewriteOnSend(s), null);
});

test('a name never holds the characters that stop the unit', () => {
  const d = initPatch(); d[5] = 0x11; d[17] = 0x12; d[6] = 0x7f;
  for (const m of [M.patch(d), M.store(1, 0, d), M.name(d), patch.sendAll.build(d), patch.toSyx(d)]) assert.ok(m.slice(13, 13 + 18).every((x, i) => (i > 1 || m[7] === 0x21) ? (m[7] === 0x21 && i > 15) || (x >= 32 && x < 127) : true));
  const raw = [...HEAD(1), ...d, 0xf7];
  assert.equal(decodePatch(raw)[5], 32);
  assert.ok(def.rewriteOnSend(raw)[0].slice(15, 31).every((x) => x >= 32 && x < 127));
  assert.ok(def.libraryItems([raw])[0].msgs[0].slice(15, 31).every((x) => x >= 32 && x < 127));
  assert.equal(patchName(patch.nameField.set(d, 'Caf\u00e9 \x11 bar')), 'Caf    bar');
});
const HEAD = (t) => [0xf0, 0, 0x20, 0x29, 3, 1, 0x7f, t, 1, 0x10, 0, 1, 0];

test('live edits: CC, NRPN, switches, steps, chord, values of two bytes', () => {
  const d = initPatch();
  assert.deepEqual(edit(d, 'p04f', 9), [[0xb2, 74, 9]]);
  assert.deepEqual(edit(d, 'p0ba', 3), [[0xb2, 99, 0], [0xb2, 98, 0x46], [0xb2, 6, 3]]);
  assert.deepEqual(edit(d, 'p063.2', 1), [[0xb2, 99, 0], [0xb2, 98, 0x7a], [0xb2, 6, 5]]);
  assert.deepEqual(edit(d, 'p0cb.4', 2), [[0xb2, 99, 0], [0xb2, 98, 0x7b], [0xb2, 6, 6]]);
  assert.deepEqual(edit(d, 'p1b7.3', 6), [[0xb2, 99, 5], [0xb2, 98, 3], [0xb2, 6, 6]]);
  assert.deepEqual(edit(d, 'p1b2', 200), [[0xb2, 99, 2], [0xb2, 98, 0x3f], [0xb2, 6, 1], [0xb2, 38, 72]]);
  assert.equal(edit(d, 'target', 74).length, 526);
  // what goes out comes back in the same way
  for (const p of PARAMS.filter((x) => !x.readOnly && x.key !== 'target')) {
    const v = p.options ? p.options.at(-1)[0] : p.max, a = Uint8Array.from(d);
    let b = Uint8Array.from(d);
    writeParam(a, p, v);
    for (const m of p.send(v, ctx(), a)) b = patch.receive(m, b, ctx()) ?? b;
    assert.deepEqual([...b], [...a], p.key);
  }
  assert.equal(patch.receive([0xb5, 74, 9], d, ctx()), null, 'another channel');
  assert.equal(applyControl(d, { c: 1, v: 3 }), false);
  const g = initGlobal(), c = ctx({ data: { global: g }, loaded: new Set(['global']) }), ch = global.params.find((p) => p.offset === 6);
  writeParam(g, ch, 7);
  assert.deepEqual(ch.send(7, c, g)[2], [0xb0, 6, 7], 'the new channel goes out on the old one');
  assert.equal(edit(d, 'p04f', 9, c)[0][0], 0xb7);
});

test('an effect shows its card while a slot holds it; links and the chord change what is shown', () => {
  const d = initPatch();
  for (const [i, name] of FX.entries()) {
    d.fill(0, 0xd7, 0xdc); d[0xd9] = i;
    const cards = new Set(PARAMS.filter((p) => p.section === 'fx' && !now(p, d).hidden).map((p) => p.group));
    assert.deepEqual([...cards].sort(), [...new Set(['Effects', 'Slots', 'Pan', ...(i && name !== 'Gator' ? [name] : [])])].sort());
    assert.ok(slotTypes(d).has(name));
  }
  d[0x4b] = 3;
  assert.equal(formatParam(now(param('p057'), d), 60), '-4');
  d[0x1e6] = 3;
  assert.deepEqual([1, 2, 3, 9].map((i) => now(param(`p1e${(6 + i).toString(16)}`), d).hidden), [false, false, true, true]);
  assert.equal(readParam(d, param('p019')), 0); writeParam(d, param('p019'), -3); assert.equal(d[0x19], 125);
  assert.equal(TWEAKS.length, 126); assert.ok(param('tweak1').options.every(([, x]) => x && !/undefined/.test(x)));
});

test('patches of older systems are converted as the unit does', () => {
  const o = initPatch(); o[0] = 0; o[1] = 0x20; o[0x12] = 3; o[0x47] = 0; o[0xfe] = 0x7f; o[0x141] = 0; o[0x12b] = 0x43;
  const d = convert(o);
  assert.deepEqual([d[0], d[1], d[0x12], d[0x47], d[0x48], d[0xfe], d[0x141], d[0x13a], d[0x13b], d[0x13c]], [9, 7, 4, 64, 127, 0, 64, 2 * 0x3c, 0, 6]);
  assert.deepEqual([...convert(d)], [...d]);
});

test('the simulator answers as the unit does; Protect refuses a store', () => {
  const s = def.simulate(), one = (m) => s.handle(m);
  assert.equal(patchName(decodePatch(one(M.askStored(2, 9))[0])), patchName(s.state.mem[137]));
  one(M.store(2, 9, initPatch())); assert.equal(patchName(s.state.mem[137]), 'Init');
  for (const m of [[0xb0, 99, 0x40], [0xb0, 98, 0], [0xb0, 6, 1]]) one(m);
  assert.equal(s.state.global[2], 1);
  one(M.store(2, 10, initPatch())); assert.notEqual(patchName(s.state.mem[138]), 'Init');
  for (const m of patch.slots.recall(3, 4, ctx({ channel: 0 }))) one(m);
  assert.deepEqual([...s.state.edit], [...s.state.mem[260]]);
});

test('a store keeps a copy of what it replaces first; Protect stops it', async () => {
  const s = def.simulate(), put = [], toasts = [], was = Uint8Array.from(s.state.mem[5]);
  const c = ctx();
  const api = { ctx: c, g: { entry: { id: 'novation-ultranova' }, host: { library: { put: async (x) => { put.push(x); } } }, emit() {}, client: { send: async (m) => { s.handle(m); } } }, toast: (t) => toasts.push(t), confirm: async () => true,
    request: async (m, ok, dec) => { const r = s.handle(m).find(ok); if (!r) throw new Error('no answer'); return dec(r); } };
  const m = M.store(1, 5, initPatch());
  assert.equal(await def.beforeWrite(api, [m]), true);
  assert.equal(put.length, 1); assert.deepEqual([...decodePatch(put[0].bytes)], [...was]);
  s.handle(m);
  assert.equal(await patch.slots.stored(api, 1, 5, initPatch()), true);
  await patch.actions[1].run(api);
  assert.deepEqual([...s.state.mem[5]], [...was]);
  assert.equal(await def.beforeWrite(api, [M.patch(initPatch())]), true); assert.equal(put.length, 1);
  const g = initGlobal(); g[2] = 1; c.data.global = g; c.loaded.add('global');
  assert.equal(await def.beforeWrite(api, [m]), false); assert.equal(toasts.length, 2);
});

test('the shared model: an UltraNova patch comes back exactly, another sound keeps its settings', () => {
  const s = def.simulate();
  for (const i of [0, 7, 40, 311]) { const d = s.state.mem[i], c = JSON.parse(JSON.stringify(patch.toCommon(d))); assert.deepEqual([...patch.fromCommon(c, initPatch()).data], [...d]); }
  const c = { model: 1, kind: 'patch', name: 'Two saws', voice: { mode: 'mono', bendUp: 2, bendDown: 2 }, osc: [{ wave: 'saw', coarse: 0, fine: -5, level: 1 }, { wave: 'square', pulseWidth: 0.4, pwmDepth: 0.3, coarse: 12, fine: 7, level: 0.5 }],
    filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.2, envDepth: 0.5, lfo2: 0.25, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.4 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.9, release: 0.3 } },
    lfo: [{ wave: 'sine', rate: 0.6 }, { wave: 'triangle', rate: 0.3 }], pitch: { lfo1: 0.1 }, velocity: { on: true, depths: { cutoff: 0.5 } }, effects: { reverb: { type: 'large hall', level: 0.4, time: 0.5 }, delay: { level: 0.3, time: 0.4, feedback: 0.2 } } };
  const { data, report } = patch.fromCommon(c, initPatch());
  assert.equal(patchName(data), 'Two saws'); assert.equal(report.dropped.length, 0, report.dropped.join());
  const back = patch.toCommon(data);
  assert.deepEqual([back.voice.mode, back.osc[0].wave, back.osc[1].wave, back.osc[1].coarse, back.filter.type, back.filter.slope, back.lfo[0].wave], ['mono', 'saw', 'square', 12, 'hpf', 12, 'sine']);
  for (const [a, b] of [[back.osc[1].pulseWidth, 0.4], [back.osc[1].pwmDepth, 0.3], [back.filter.lfo2, 0.25], [back.pitch.lfo1, 0.1], [back.velocity.depths.cutoff, 0.5], [back.effects.reverb.level, 0.4], [back.effects.delay.feedback, 0.2]]) assert.ok(Math.abs(a - b) < 0.02, `${a} ${b}`);
  assert.ok(ROWS.length > 400); assert.equal(slotName(1, 0), 'A000');
});
