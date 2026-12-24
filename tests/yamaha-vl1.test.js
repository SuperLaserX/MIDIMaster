// Yamaha VL1: the editor against its simulator. The unit's own operating system: tests/yamaha-vl1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { slotText } from '../js/devices/defs/yamaha-vl1.js';
import * as F from '../js/devices/defs/yamaha-vl1-format.js';
import { VL_MAP } from '../js/devices/defs/yamaha-vl-map.js';
import vl70 from '../js/devices/defs/yamaha-vl70m.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const V = obj('voice'), ctx = { deviceId: 0, channel: 0, data: {} };
const P = new Map(F.VOICE_PARAMS.map((p) => [p.key, p]));
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const init = (o = {}) => { const d = F.voiceInit(); for (const [k, v] of Object.entries(o)) d[k] = v; return d; };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function open() {
  const sim = def.simulate();
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: {}, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  return { sim, handle, api: { g, ctx } };
}

test('VL1: every byte of a voice, the system and a micro tuning has its parameter or is known as unused', () => {
  const seen = new Set(F.VOICE_PARAMS.flatMap((p) => range(p.offset, p.offset + p.size - 1)));
  const names = [...range(0, 9), ...F.EL.flatMap((at) => range(at + 231, at + 240))];
  const unused = [...range(90, 94), 106, 107, ...F.EL.flatMap((at) => [15, 442, ...range(719, 725), 754].map((o) => at + o))];
  assert.deepEqual(range(0, F.VOICE_SIZE - 1).filter((o) => !seen.has(o) && !names.includes(o)), unused);
  assert.equal(P.size, F.VOICE_PARAMS.length);
  const sys = new Set(F.SYSTEM_PARAMS.map((p) => p.offset));
  assert.deepEqual(range(20, 63).filter((o) => !sys.has(o)), [39, ...range(51, 63)]);
  assert.equal(F.TUNING_PARAMS.length * 2 + 10, F.TUNING_SIZE);
  // every card of the layout is there with every parameter in a row
  const drawn = new Set(F.LAYOUT.flatMap((l) => l.rows?.flatMap((r) => r.keys) ?? F.VOICE_PARAMS.filter((p) => p.group === l.group).map((p) => p.key)));
  assert.deepEqual(F.VOICE_PARAMS.filter((p) => !drawn.has(p.key)), []);
});

test('VL1: every parameter goes into the unit, in every effect type and voice mode', () => {
  let n = 0;
  for (const [mod, fbd, rev, cls] of [[0, 0, 0, 0], ...range(1, 9).map((i) => [i, 1 + (i % 3), 1 + (i % 8), 1 + (i % 4)])]) {
    const o = open(), d = init({ [F.VOICE_MODE]: 1, [F.MOD]: mod, [F.FBD]: fbd, [F.REV]: rev, 53: cls, 56: cls });
    for (const m of [V.sendAll.build(d, ctx)]) o.handle(m);
    assert.deepEqual(o.sim.mem.voice, d);
    for (const end of ['max', 'min']) for (const p of F.VOICE_PARAMS) {
      if (/^c(16|17|53|56|61|75|95)$/.test(p.key) || (mod && p.key[0] === 'e')) continue;
      const v = shown(p, d);
      if (v.hidden) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
      writeParam(d, v, value);
      o.handle(V.sendParam(p, readParam(d, v), d, ctx));
      assert.equal(readParam(o.sim.mem.voice, p), value, `${p.key} ${p.label}`);
      assert.notEqual(v.options ? v.options.find(([x]) => x === value)?.[1] : formatParam(v, value), undefined, p.key);
      n++;
    }
    assert.deepEqual(o.sim.mem.voice, d);
  }
  assert.ok(n > 5000, String(n));
});

test('VL1: texts as the unit shows them', () => {
  const text = (key, v, set = {}) => { const d = init({ [F.VOICE_MODE]: 1, ...set }), p = shown(P.get(key), d); return p.options ? p.options.find(([x]) => x === v)?.[1] : formatParam(p, v); };
  assert.deepEqual(P.get('c16').options.map(([, t]) => t), ['Mono', 'Poly', 'Unison', 'Part']);
  assert.equal(text('c45', 3), 'P-01 PureMaj C');
  assert.equal(text('c45', 2), 'I-2');
  assert.equal(text('mod5_65', 4, { 61: 5 }), '12');
  assert.equal(text('mod5_65', 1, { 61: 5, 64: 1 }), '6');
  assert.equal(shown(P.get('mod5_69'), init({ 61: 5 })).label, 'Diffusion');
  assert.equal(shown(P.get('mod5_69'), init({ 61: 5, 64: 1 })).label, 'Phase');
  assert.equal(text('c59', 1, { 61: 1 }), 'Flanger Freq');
  assert.equal(text('c54', 6, { 53: 1 }), 'Elem2 Detune');
  assert.equal(shown(P.get('c54'), init({ 53: 1 })).options[6][1], 'No Assign (6)');
  assert.equal(shown(P.get('c53'), init()).options.length, 3);
  assert.equal(text('e1_878', 47), '2.000 ms');
  assert.equal(F.pitchText(1024), 'C#-1');
  assert.equal(F.pitchText(60), 'D-2 -30');
  assert.equal(formatParam(shown(P.get('e1_197'), init({ [F.EL[0] + 196]: 2 })), 127), '100.0%');
  // element 2 is there with Voice Mode Dual only
  assert.equal(shown(P.get('e2_0'), init()).hidden, true);
  assert.equal(shown(P.get('c22'), init()).hidden, true);
});

test('VL1: breakpoints stay in order; what the unit stores wrongly goes as the whole voice', () => {
  const d = init({ [F.VOICE_MODE]: 1 }), at = [66, 68, 70].map((o) => F.EL[0] + o);
  d.set([20, 50, 90].map((v) => v), 0); F.setName(d, 'x');
  at.forEach((o, i) => { d[o] = [20, 50, 90][i]; });
  const v = shown(P.get('e1_68'), d);
  assert.deepEqual([v.min, v.max, v.options[0][1]], [20, 90, 'G#-1']);
  const len = (key) => V.sendParam(P.get(key), 0, d, ctx).length;
  assert.deepEqual(['e1_68', 'e1_386', 'e1_387', 'e2_635', 'e1_819', 'e1_820', 'c47'].map(len), [11, 3102, 11, 3102, 3102, 11, 11]);
  d[F.EL[1] + 819] = 1; // the other element's cutoff follows the key: this one's scale is misread
  assert.equal(len('e1_820'), 3102);
  d[F.EL[0] + 819] = 1;
  assert.equal(len('e1_820'), 11);
  // pan: left end up to the right one
  d[49] = 100; d[50] = 10;
  assert.deepEqual([shown(P.get('c49'), d).max, shown(P.get('c50'), d).min], [10, -28]);
});

test('VL1: reading, memories, files, the dump by bank, libraries', async () => {
  const o = open();
  for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  assert.equal(F.voiceName(await V.fetch(o.api)), 'Demo Duet');
  const d = F.setName(init({ 47: 33 }), 'Kept'), raw = V.slots.store(7, 15, ctx, d);
  o.handle(raw);
  assert.deepEqual(o.sim.mem.voices[127], d);
  assert.equal(await V.slots.stored(o.api, 7, 15, d), true);
  o.sim.mem.system[24] = 1; // Memory Protect
  o.handle(V.slots.store(0, 0, ctx, d));
  assert.equal(await V.slots.stored(o.api, 0, 0, d), false);
  o.handle(V.slots.recall(7, 15, ctx));
  assert.deepEqual(o.sim.mem.voice, d);
  assert.deepEqual(V.fromSyx(splitSysex(Uint8Array.from(V.toSyx(d, ctx)))), d);
  const steps = fullDumpSteps(def, ctx), msgs = steps.map((s) => { const [r] = o.handle(s.bytes(ctx)); assert.ok(s.accept(r), s.label); assert.ok(s.entry); return r; });
  assert.equal(msgs.length, 132);
  assert.equal(new Set(steps.map((s) => s.entry)).size, 11);
  const items = def.libraryItems(msgs);
  assert.deepEqual([items.length, items.at(-1).label, items.at(-1).name, items.at(-1).bank, items.at(-1).slot], [132, 'Voice H16', 'Kept', 7, 15]);
  assert.deepEqual([slotText(0), slotText(16)], ['A01', 'B01']);
  // a system file with Device Number off still leaves the unit answering
  assert.equal(F.parseDump(obj('system').sendAll.build(F.systemInit().fill(0, 38, 39), { deviceId: 2 })).data[38], 3);
});

test('VL1: what the unit sends, whose messages, pauses', () => {
  const d = init(), c = F.change(ctx, F.ELEMENT, 1, 3 * 128 + 5, [7]);
  assert.equal(V.receive(c, d)[F.EL[1] + 389], 7);
  assert.equal(V.receive(F.change(ctx, F.SYSTEM, 0, 21, [0]), d), null);
  assert.equal(obj('system').receive(F.masterTuning(ctx, -5), F.systemInit())[23], 123);
  assert.ok(def.recognise(c) && def.recognise(V.toSyx(d, ctx)) && !def.recognise(vl70.objects[1].toSyx(vl70.objects[1].init(), ctx)));
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  assert.ok(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 1, 0xf7]));
  assert.equal(def.neverSend(c), null);
  assert.ok(def.gapAfter(F.askDump(ctx, 'voice', F.EDIT)) > 1400);
  const bad = V.toSyx(d, ctx); bad[500] ^= 1;
  assert.equal(F.parseDump(bad), null);
  const p = V.nameField[2].send(F.setText(init(), F.EL[1] + 231, 10, 'Unit'), ctx, init());
  assert.deepEqual(p[0], [0xf0, 0x43, 0x10, 0x54, 1, 1, 1, 1, 103, 85, 0xf7]);
});

test('VL1: translators: its own voices exact, the VL element with the VL70-m', () => {
  const d = F.setName(init({ 47: 90, [F.KEY_MODE]: 1, [F.EL[0] + 0]: 122, [F.EL[0] + 400]: 9, [F.EL[1] + 900]: 3 }), 'Round');
  assert.deepEqual(V.fromCommon(V.toCommon(d)).data, d);
  // the shared parameters have the same size and range in both elements
  const ex = new Map(VL_MAP.map((r) => [r[0], r])), own = new Map(F.ELEMENT_ROWS.map((r) => [r[0], r])), narrower = [];
  let n = 0;
  for (const [a, b, len] of F.SHARED) for (let i = 0; i < len && a + i < 1096; i++) {
    const r = own.get(a + i), e = ex.get(b + i);
    assert.equal(!r, !e, `${a + i} ${b + i}`);
    if (!r) continue;
    const t = F.TYPES[r[1]];
    assert.equal(F.sizeOf(r[1]), e[1]);
    if (t[0] !== e[3] || t[1] !== e[4]) narrower.push(a + i);
    n++;
  }
  assert.deepEqual([n, narrower], [856, [64, 196, 455]]);
  const O = vl70.objects.find((x) => x.key === 'voice'), there = O.fromCommon(V.toCommon(d)).data, { data, report } = V.fromCommon(O.toCommon(there), F.voiceInit());
  assert.equal(F.voiceName(data), 'Round');
  assert.equal(data[F.EL[0]], 122);
  for (const [a, , len] of F.SHARED) for (let i = 0; i < len; i++) assert.equal(data[F.EL[0] + a + i], d[F.EL[0] + a + i], `${a + i}`);
  assert.ok(report.mapped.length && report.approximated.length);
  // a voice of another kind: name and envelope on the voice of the page
  const other = V.fromCommon({ name: 'Pad', amp: { env: { attack: 1, decay: 0.5, sustain: 0.5, release: 1 } }, osc: [{ wave: 'saw' }], mix: { level: 0.5, pan: -1 } }, d).data;
  assert.deepEqual([F.voiceName(other), readParam(other, P.get('c49')), readParam(other, P.get('c50')), other[47]], ['Pad', -64, -64, 64]);
});
