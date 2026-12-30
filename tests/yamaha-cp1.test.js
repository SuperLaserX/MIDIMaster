// Yamaha CP1 (from its own program 1.21): messages, every setting, voices with their pre-amplifiers, effects, knobs, zones, memories, the dump, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { FX } from '../js/devices/defs/yamaha-cp1-map.js';
import { PRE_AMP } from '../js/devices/defs/yamaha-cp1-params.js';
import { PRE, PRESETS } from '../js/devices/defs/yamaha-cp1-data.js';
import def from '../js/devices/defs/yamaha-cp1.js';

const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const F = def.format, [P, S, H] = def.objects, shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, start = '') => o.params.find((p) => p.label === label && p.key.startsWith(start));
const text = (p, d) => { const v = shown(p, d), x = readParam(d, p); return v.options ? v.options.find(([o]) => o === x)?.[1] : formatParam(v, x); };
const card = (d, group, section) => P.params.filter((p) => p.group === group && p.section === section).map((p) => shown(p, d)).filter((p) => !p.hidden).map((p) => p.label);
function open() {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('CP1: its messages', () => {
  assert.deepEqual(F.ask(ctx, [0x0e, 0x40, 5]), [0xf0, 0x43, 0x20, 0x7f, 0x0c, 0x0e, 0x40, 5, 0xf7]);
  const b = F.bulk(ctx, [0x0e, 0x3d, 2], []); assert.deepEqual(b, [0xf0, 0x43, 0, 0x7f, 0x0c, 0, 0, 0x0e, 0x3d, 2, 0x33, 0xf7]); assert.ok(def.recognise(Uint8Array.from(b))); assert.ok(!def.recognise(Uint8Array.from(b, (v, i) => (i === 4 ? 0x10 : v))));
  assert.deepEqual(F.KIND.performance.blocks.map((k) => k.len), [68, 38, 30, 30, 48, 48, 38, 38, 38, 38, 38, 38, 38, 38, 38, 38, 16, 16, 16, 16]); assert.deepEqual(F.KIND.system.blocks.map((k) => k.len), [60, 22]);
  assert.deepEqual(def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0].slice(6, 10), [0, 0x41, 0x3b, 6]); assert.equal(def.unitSetup.length, 3);
});

test('CP1: a voice brings its pre-amplifier, piano settings and power amplifiers', () => {
  const { sim, api } = open(), d = P.init(), voice = param(P, 'Voice', 'p1'), pow = param(P, 'Power amplifier type', 'p1'); api.send(P.sendAll.build(d, ctx));
  assert.equal(text(voice, d), 'Grand piano: CF 3Band'); assert.deepEqual(card(d, 'Piano', 'part1'), ['Decay', 'Release', 'Key-off noise', 'Damper resonance', 'Hammer stiffness']); assert.equal(shown(pow, d).options.length, 2);
  assert.deepEqual(card(d, 'Pre-amplifier', 'part1'), ['Microphone amplifier', 'Bass', 'Mid frequency', 'Mid', 'Treble', 'Volume', 'Input gain']);
  for (let v = 0; v < 17; v++) { writeShown(d, voice, v, ctx); const out = list(P.sendParam(voice, v, d, ctx)); assert.equal(out.length, 3); api.send(out); assert.deepEqual(d, Uint8Array.from(sim.mem.edit.performance)); assert.ok(PRE_AMP[PRE[v][0]]); assert.ok(card(d, 'Piano', 'part1').length >= 5); }
  assert.deepEqual(card(d, 'Pre-amplifier', 'part1').slice(1), ['Low', 'Low mid', 'High mid', 'High', 'Volume', 'Input gain']); assert.equal(shown(pow, d).options.length, 8); assert.equal(P.category(d), 'el-piano');
  writeShown(d, voice, 1, ctx); const f = P.params.filter((p) => p.group === 'Pre-amplifier' && p.section === 'part1').map((p) => shown(p, d)).find((p) => p.label === 'Peak 2 frequency');
  assert.deepEqual([56, 72, 98, 122].map((v) => f.format(v)), ['400 Hz', '1 kHz', '4.5 kHz', '18 kHz']); assert.deepEqual(['400', '1k', '4,5 kHz'].map((t) => f.parse(t)), [56, 72, 98]);
});

test('CP1: effects and what the knobs move', () => {
  const d = P.init(), type = param(P, 'Modulation effect type', 'p1'), block = param(P, 'Knob 1 block'), setting = param(P, 'Knob 1 setting'), moves = () => shown(setting, d).options.map(([i, t]) => `${i} ${t}`);
  assert.deepEqual(Object.values(FX.EFFECTS).map((l) => Object.keys(l).length), [8, 10, 8]);
  for (const l of Object.values(FX.EFFECTS)) for (const [, , rows] of Object.values(l)) for (const [i, lab, min, max, start] of rows) assert.ok(i < 17 && FX.EFFECT_LABELS[lab] && start >= min && start <= max, `${FX.EFFECT_LABELS[lab]} ${start}`);
  writeShown(d, type, 0x2500, ctx); assert.deepEqual(card(d, 'Modulation effect', 'part1').slice(-5), ['Pedal control', 'Bottom', 'Top', 'Resonance offset', 'Drive']);
  writeShown(d, block, 3, ctx); assert.deepEqual(moves(), ['0 Bottom', '1 Top', '2 Resonance offset', '3 Pedal control', '4 Drive']); writeShown(d, block, 9, ctx); assert.equal(moves().length, 5);
  writeShown(d, param(P, 'Reverb type'), 0x103, ctx); assert.deepEqual(moves(), ['0 Reverb time', '1 Part 1 reverb send', '2 Part 2 reverb send', '4 HPF cutoff']); writeShown(d, block, 1, ctx); assert.equal(moves()[3], '3 Damper resonance');
  writeShown(d, block, 2, ctx); assert.equal(moves()[2], '2 Mid frequency'); assert.equal(moves().at(-1), '5 Input gain'); writeShown(d, block, 0, ctx); assert.ok(shown(setting, d).hidden);
});

test('CP1: every setting goes into the unit; both ends; every setting has a page', () => {
  let n = 0;
  for (const o of def.objects) {
    const { sim, api } = open(), d = o.init(); api.send(o === P ? P.sendAll.build(d, ctx) : o.sendAll.build(d, ctx));
    assert.deepEqual(o.fromSyx(list(o.toSyx(d, ctx)).map((x) => Uint8Array.from(x))), d, o.key); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
    const rank = (p) => (p.extra?.voice ? 0 : p.effectType ? 1 : 2);
    for (const end of [-1, 0]) for (const p of [...o.params].sort((a, b) => rank(a) - rank(b))) {
      const v = shown(p, d); if (v.hidden) continue;
      const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min']; writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, {}));
      assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
    }
    assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
  }
  assert.ok(n > 350, String(n));
});

test('CP1: zone switches keep the other bits', () => {
  const d = P.init(), midi = param(P, 'Over MIDI', 'z1'), pedal = param(P, 'Sustain pedal', 'z2'), at = (i) => F.blockAt('performance', '320000', i).at;
  assert.deepEqual([0, 1, 2, 3].map((i) => d[at(i)]), [0x30, 0x21, 2, 3]); writeShown(d, midi, 0, ctx); writeShown(d, pedal, 0, ctx); assert.deepEqual([d[at(0)], d[at(1) + 12]], [0x20, 0x63]);
});

test('CP1: memories, names, the dump and its parts', async () => {
  const o = open(); for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  assert.deepEqual(P.slots.banks.map(([b]) => P.slots.writable(b)), [true, true, true, false, false, false, false, false, false]); assert.equal(P.slots.names(0x3e)[4], '71 Tremolo'); assert.deepEqual(PRESETS.map((l) => l.length), [16, 16, 16]);
  const d = P.setName(P.init(), 'Kept'); P.slots.store(0x42, 15, ctx, d).forEach(o.handle); assert.deepEqual(await P.slots.fetch(o.api, 0x42, 15), d); const p = await P.slots.fetch(o.api, 0x3f, 0); assert.equal(P.name(p), 'APmeetsDX');
  F.toMessages('performance', ctx, d, [0x3f, 0]).forEach(o.handle); assert.deepEqual(await P.slots.fetch(o.api, 0x3f, 0), p); assert.equal((await P.slots.fetch(o.api, 0x43, 3)).length, P.size); // presets stay; an external one plays, then it is read
  assert.deepEqual(P.slots.recall(0x40, 2, ctx), [[0xb0, 0, 63], [0xb0, 32, 64], [0xc0, 2]]);
  const msgs = []; for (const s of fullDumpSteps(def)) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
  const all = def.libraryItems(msgs); assert.equal(all.length, 96 + 2); assert.ok(all.every((x) => x.object && x.msgs.length)); assert.deepEqual(H.fromSyx(all.find((x) => x.object === 'stiffness').msgs), H.init()); assert.ok(msgs.every((m) => def.recognise(m)));
  assert.equal(def.tidySend(msgs).length, msgs.length - 48 * 22); assert.match(def.sendQuestion(msgs).text, /^48 user/); assert.equal(def.sendQuestion(P.sendAll.build(d, ctx)), null);
  o.sim.mem.edit.system[25] = 1; const c = { ...ctx, data: {} }, s = await S.fetch({ ...o.api, ctx: c }); s[25] = 0; const sent = S.sendAll.build(s, c); assert.equal(F.parseBulk(Uint8Array.from(sent[0])).data[25], 1); // a whole send leaves the connection
});

test('CP1: the shared sound model', () => {
  const d = P.setName(P.init(), 'Shared'); d[14] = 1; d[15] = 55; const c = P.toCommon(d); assert.deepEqual(P.fromCommon(c, null).data, d); assert.deepEqual(c.parts.map((p) => [p.low, p.high]), [[0, 54], [55, 127]]);
  const x = P.fromCommon({ kind: 'performance', name: 'Two', keyMode: 'split', splitPoint: 48, parts: [{ level: 0.5, pan: -1 }, { name: 'Dyno', transpose: 12 }] }, null).data, y = P.toCommon(x);
  assert.deepEqual([x[14], x[15]], [1, 48]); assert.deepEqual(y.parts.map((p) => [p.name, p.transpose, p.on]), [['CF 3Band', 0, true], ['Dyno', 12, true]]); assert.ok(Math.abs(y.parts[0].level - 0.5) < 0.01); assert.equal(y.parts[0].pan, -1);
});
