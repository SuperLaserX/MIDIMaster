// Waldorf RackAttack: messages, sounds, programs and settings, places, simulator, translators. The unit's own OS is run in
// tests/waldorf-rackattack-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { readProgram, sortOut, patternsToSmf, clockTicks, rxChannel, _test } from '../js/devices/defs/waldorf-rackattack.js';
import * as C from '../js/devices/defs/waldorf-rackattack-codec.js';
import * as P from '../js/devices/defs/waldorf-rackattack-params.js';
import { smfNotes } from '../js/core/midi/smf.js';
import { writeParam, readParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const { M, EDIT, BUFFER, soundAt } = C;
const { program, sound, global, unit } = _test;
const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), ...o });
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
let seed = 7;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const random = (params, d) => { for (const p of params) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const anySound = () => random(P.SOUND_PARAMS, C.initSound());
const anyProgram = () => { const d = random(P.PROGRAM_PARAMS, C.initProgram()); for (let n = 0; n < 24; n++) d.set(anySound(), soundAt(n)); program.nameField.set(d, `Any ${rnd(999)}`); return C.cleanProgram(d); };

test('every byte of a sound, a program and the settings has its parameter and its place on a page', () => {
  assert.ok(P.RANGES_OK);
  const at = (l) => new Set(l.flatMap((p) => (p.size === 2 ? [p.offset, p.offset + 1] : [p.offset])));
  assert.deepEqual([...at(P.SOUND_PARAMS)].sort((a, b) => a - b), Array.from({ length: C.SOUND }, (_, i) => i));
  const head = at(P.PROGRAM_PARAMS); for (let i = 1; i < 17; i++) head.add(i);
  for (let i = 0; i < C.HEAD; i++) assert.ok(head.has(i), `header ${i}`);
  assert.equal(at(P.SETTING_PARAMS).size, 25);
  for (const o of [sound, program, global]) {
    const groups = new Set(o.layout.map((l) => l.group));
    for (const p of o.params) assert.ok(p.hidden || p.group === 'Sounds' || groups.has(p.group), `${o.key} ${p.key}`);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  }
  for (let i = 0; i < 128; i++) { const c = C.cleanSound(new Uint8Array(251).fill(i)); c.forEach((v, k) => { const [lo, hi] = C.soundRange(k); assert.ok((v >= lo && v <= hi) || (k === 13 && v === 31), `byte ${k}`); }); }
  assert.deepEqual([...C.cleanProgram(C.initProgram())], [...C.initProgram()]);
  assert.deepEqual([...C.cleanSettings(C.initSettings())], [...C.initSettings()]);
});

test('messages: sums, damage, what is never sent, rests', () => {
  const m = M.soundByte(ctx(), 3, 109, 15); assert.deepEqual(m, [0xf0, 0x3e, 0x11, 0x7f, 0x23, 0x20, 3, 0, 1, 15, (0x23 + 0x20 + 3 + 1 + 15) & 127, 0xf7]);
  assert.ok(C.parse(m)); m[10] ^= 1; assert.equal(C.parse(m), null);
  assert.ok(def.neverSend([0xf0, 0x3e, 0x11, 0x7f, 0x73, 0, 0xf7])); assert.equal(def.neverSend(m), null);
  assert.equal(def.gapAfter(M.command(ctx(), 1, BUFFER, 4)), 600); assert.equal(def.gapAfter(M.command(ctx(), 2, BUFFER, 4)), 350); assert.equal(def.gapAfter(M.soundByte(ctx(), 0, 1, 1)), 0);
  assert.match(def.describe(M.command(ctx(), 1, BUFFER, 4)), /store P05/); assert.match(def.describe([0xf0, 0x3e, 0x11, 0x7f, 0x73, 0, 0xf7]), /OS update/);
  const [store, q] = def.rewriteOnSend(M.command(ctx(), 1, BUFFER, 4)); assert.deepEqual([...store], M.command(ctx(), 1, BUFFER, 4)); const w = def.awaitOnSend(q); assert.ok(w.timeout > 15000 && w.answer(M.header(ctx(), BUFFER, 4, C.initProgram())) && !w.answer(M.header(ctx(), BUFFER, 5, C.initProgram())));
  assert.equal(def.rewriteOnSend(M.askSettings(ctx())), null); assert.equal(def.awaitOnSend(M.askSettings(ctx())), null);
  const s = C.initSound(); s[13] = 31; assert.equal(C.cleanSound(s)[13], 31); s[23] = 31; assert.equal(C.cleanSound(s)[23], 0);
  assert.ok(def.identity([0xf0, 0x7e, 0, 6, 2, 0x3e, 0x11, 0, 0, 0, 0x31, 0x2e, 0x30, 0x33, 0xf7]));
  assert.ok(def.recognise(M.settings(ctx(), C.initSettings()))); assert.ok(!def.recognise(M.askSettings(ctx()))); assert.ok(def.isRequest(M.askSettings(ctx())));
});

test('one memory, two pages: a change on one is in the other', () => {
  unit.pad = 2;
  const c = ctx({ data: { program: C.initProgram(), sound: C.initSound(), global: C.initSettings() }, loaded: new Set(['program', 'sound', 'global']) });
  const vol = P.PROGRAM_PARAMS.find((p) => p.key === 's2.53'); writeParam(c.data.program, vol, 11);
  assert.deepEqual(program.sendParam(vol, 11, c.data.program, c), M.soundByte(c, 2, 53, 11)); assert.equal(c.data.sound[53], 11);
  const step = P.SOUND_PARAMS.find((p) => p.key === 'step5'); writeParam(c.data.sound, step, 3);
  assert.deepEqual(sound.sendParam(step, 3, c.data.sound, c), M.soundByte(c, 2, 127, 3)); assert.equal(c.data.program[soundAt(2) + 127], 3);
  // the unit's own knobs
  const got = sound.receive(M.soundByte(c, 2, 39, 77), c.data.sound, c); assert.equal(got[39], 77); assert.equal(c.data.program[soundAt(2) + 39], 77);
  assert.equal(sound.receive(M.soundByte(c, 5, 39, 66), c.data.sound, c), null); assert.equal(c.data.program[soundAt(5) + 39], 66);
  c.data.program = program.receive(M.soundByte(c, 2, 40, 55), c.data.program, c); assert.equal(c.data.sound[40], 55);
  c.data.global = global.receive(M.setting(c, 7, 4), c.data.global, c); assert.equal(c.data.global[7], 4); assert.equal(rxChannel(c), 3);
  assert.equal(program.receive(M.command(c, 3, EDIT, 0), c.data.program, c), null);
  // as the unit's own routines send them (Ctl. Send on SysEx), run in the emulator: signature 1, sound 4 cutoff 0, master volume 0
  const hex = (t) => Uint8Array.from(t.match(/../g), (x) => parseInt(x, 16)); c.data.program[soundAt(3) + 39] = 9;
  c.data.program = program.receive(hex('f03e1100212000001d015ff7'), c.data.program, c); assert.equal(c.data.program[29], 1);
  assert.equal(program.receive(hex('f03e11002020030027006af7'), c.data.program, c)[soundAt(3) + 39], 0);
  assert.equal(global.receive(hex('f03e1100240009007ff7'), c.data.global, c)[9], 0);
  unit.pad = 0;
});

test('an effect type brings its start values, the tempo two bytes', () => {
  const d = C.initProgram(); const type = P.PROGRAM_PARAMS.find((p) => p.key === 'fx1.type');
  writeParam(d, type, 7); const out = program.sendParam(type, 7, d, ctx());
  assert.deepEqual(out[0], M.fxByte(ctx(), 0, 0, 7)); assert.equal(out.length, 9); assert.equal(d[C.fxAt(0) + 2], 53);
  const shown = P.PROGRAM_PARAMS.filter((p) => p.group === 'FX1' && !p.dynamic?.(d)?.hidden).map((p) => p.label);
  assert.deepEqual(shown, ['Type', 'Output', 'Lo cut', 'Hi cut', 'Predelay', 'Diffusion', 'Size', 'Shape', 'Decay', 'Damping']);
  const tempo = P.PROGRAM_PARAMS.find((p) => p.key === 'tempo'); writeParam(d, tempo, 1205); assert.equal(formatParam(tempo, readParam(d, tempo)), '120.5 BPM');
  assert.deepEqual(program.sendParam(tempo, 1205, d, ctx()), [M.headerByte(ctx(), 18, 9), M.headerByte(ctx(), 19, 53)]);
});

/** An api as the generic pages give one, on the demo unit. */
function demo() {
  const sim = def.simulate(); const hear = new Set();
  const c = ctx();
  const transport = { on: (_t, f) => { hear.add(f); return () => hear.delete(f); } };
  const send = (out) => { for (const m of list(out)) for (const r of sim.handle(m) || []) setTimeout(() => [...hear].forEach((f) => f(Uint8Array.from(r))), 1); };
  const request = (bytes, { match, timeout }) => new Promise((ok, no) => {
    const t = setTimeout(() => { hear.delete(f); no(new Error('timeout')); }, Math.min(300, timeout));
    const f = (raw) => { if (match(null, raw)) { clearTimeout(t); hear.delete(f); ok({ raw }); } };
    hear.add(f); send(bytes);
  });
  return { sim, hear, api: { ctx: c, g: { transport, client: { request } }, send, setData: () => {} } };
}

test('places: programs and single sounds, read, named and stored', async () => {
  const { sim, api, hear } = demo(); unit.pad = 0;
  const d = await program.slots.fetch(api, 0, 3); assert.deepEqual([...d], [...C.cleanProgram(sim.state.edit)]); assert.equal(program.name(d), 'Bright Kit');
  assert.equal(await program.slots.fetchName(api, 0, 1), 'Tight Kit');
  const mine = anyProgram(); api.send(program.slots.store(0, 44, api.ctx, mine)); assert.ok(await program.slots.stored(api, 0, 44, mine)); assert.ok(!(await program.slots.stored(api, 0, 45, mine)));
  const playing = await readProgram(api, EDIT);
  const s = anySound(); api.send(sound.slots.store(44, 7, api.ctx, s)); assert.ok(await sound.slots.stored(api, 44, 7, s));
  const after = await readProgram(api, BUFFER, { n: 44, first: [M.command(api.ctx, 2, BUFFER, 44)] }); mine.set(s, soundAt(7)); assert.ok(C.kept(after, mine), 'the other sounds stay');
  assert.deepEqual([...await readProgram(api, EDIT)], [...playing], 'what plays is not touched');
  const names = []; await sound.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 24); assert.equal(names[0], 'BassDrum 1');
  unit.pad = 9; await sound.slots.fetch(api, 0, 0); assert.equal((await sound.fetch(api))[0], 0); unit.pad = 0;
  assert.equal(hear.size, 0); assert.equal(unit.reading, 0);
});

test('a complete dump, sent back, makes the same unit', async () => {
  const sim = def.simulate(); const results = [];
  for (const s of def.fullDump) {
    const step = s.request ? { ...def.requests.find((r) => r.label === s.request), ...s } : s;
    const messages = list(step.bytes(ctx())).flatMap((m) => sim.handle(m)).filter(step.accept).map((m) => Uint8Array.from(m));
    assert.equal(messages.length, step.expect, step.label); results.push({ label: step.label, messages });
  }
  await def.afterFullDump({ results });
  const all = results.flatMap((r) => r.messages); const items = def.libraryItems(all);
  assert.equal(items.length, 51); assert.equal(items[1].label, 'Program P01'); assert.equal(items[1].name, 'Demo Kit'); assert.ok(items.slice(1).every((i) => i.msgs.length === (C.usesLast(i.data) ? 78 : 54)));
  assert.match(def.sendQuestion(all).text, /50 programs/); assert.equal(def.sendQuestion(items[0].msgs), null);
  const two = def.simulate(); two.state.settings[8] = 9; for (const i of items) for (const m of i.msgs) { assert.equal(def.neverSend(m), null); two.handle(m); }
  assert.deepEqual(two.state.mem.map((x) => [...x]), sim.state.mem.map((x) => [...x])); assert.deepEqual([...two.state.settings], [...sim.state.settings]);
});

test('step 128: left out of a pattern the unit receives, so sent on its own and stored from the edit buffer', async () => {
  const { sim, api } = demo(); const d = C.initProgram(); d[soundAt(3) + 109] = 127; d[soundAt(3) + C.LAST] = 3;
  const out = program.slots.store(0, 20, api.ctx, d); assert.equal(out.length, 78); api.send(out); assert.equal(sim.state.mem[20][soundAt(3) + C.LAST], 3); assert.ok(await program.slots.stored(api, 0, 20, d));
  const [x] = sortOut(out.map((m) => Uint8Array.from(m))); assert.equal(x.program[soundAt(3) + C.LAST], 3); assert.equal(x.stored, 20); assert.equal(x.msgs.length, 78);
  const s = C.padOf(d, 3); const playing = await readProgram(api, EDIT); const c = ctx({ data: { program: playing }, loaded: new Set(['program']) }); api.send(sound.slots.store(11, 2, c, s));
  assert.ok(await sound.slots.stored(api, 11, 2, s)); assert.deepEqual([...sim.state.edit], [...playing], 'what played plays again');
  assert.ok(C.kept(C.initSound(), Object.assign(C.initSound(), { [C.LAST]: 2 }))); assert.ok(!C.kept(s, Object.assign(Uint8Array.from(s), { [C.LAST]: 2 })));
});

test('files: programs, loose sounds, pieces and foreign bytes', () => {
  const p = anyProgram(); const s = anySound();
  assert.deepEqual([...program.fromSyx(program.toSyx(p, ctx()))], [...p]); assert.deepEqual([...sound.fromSyx(sound.toSyx(s, ctx()))], [...s]);
  assert.equal(program.fromSyx(sound.toSyx(s, ctx())), null);
  const x = sortOut([...M.wholeSound(ctx(), EDIT, 1, s), ...M.program(ctx(), BUFFER, 6, p), M.command(ctx(), 1, BUFFER, 8), M.settings(ctx(), C.initSettings()), [0xf0, 0x3e, 0x11, 0xf7]].map((m) => Uint8Array.from(m)));
  assert.deepEqual(x.map((y) => Object.keys(y)[0]), ['sound', 'program', 'settings', 'msgs']); assert.equal(x[1].stored, 8);
  // out of range bytes, which the unit would take: never sent on
  const bad = Uint8Array.from(p).fill(127); for (const m of program.toSyx(bad)) assert.ok(C.parse(m)); assert.deepEqual([...program.fromSyx(program.toSyx(bad))], [...C.cleanProgram(bad)]);
});

test('simulator: every value sent alone arrives', () => {
  const sim = def.simulate(); const c = ctx(); unit.pad = 4;
  const s = Uint8Array.from(sim.state.edit.slice(soundAt(4), soundAt(5)));
  for (const p of P.SOUND_PARAMS.filter((x) => !x.readOnly)) { const { min, max } = paramRange(p); for (const v of [max, min, (min + max) >> 1]) if (writeParam(s, p, v)) list(sound.sendParam(p, v, s, c)).forEach((m) => sim.handle(m)); }
  assert.deepEqual([...sim.state.edit.slice(soundAt(4), soundAt(5))], [...s]);
  const d = Uint8Array.from(sim.state.edit);
  for (const p of P.PROGRAM_PARAMS.filter((x) => !x.readOnly && !x.dynamic?.(d)?.hidden)) { const { min, max } = paramRange(p); for (const v of [max, min]) if (writeParam(d, p, v)) list(program.sendParam(p, v, d, c)).forEach((m) => sim.handle(m)); }
  const before = Uint8Array.from(d); program.nameField.set(d, 'New name'); program.nameField.send(d, c, before).forEach((m) => sim.handle(m));
  assert.deepEqual([...sim.state.edit], [...d]); assert.equal(program.name(sim.state.edit), 'New name');
  const g = random(P.SETTING_PARAMS, C.initSettings()); for (const p of P.SETTING_PARAMS.filter((x) => !x.readOnly)) list(global.sendParam(p, 0, g, c)).forEach((m) => sim.handle(m));
  assert.deepEqual([...sim.state.settings.slice(0, 25)].map((v, i) => ([0, 1, 6, 12].includes(i) ? 0 : v)), [...g.slice(0, 25)].map((v, i) => ([0, 1, 6, 12].includes(i) ? 0 : v))); unit.pad = 0;
});

test('patterns as a MIDI file', () => {
  assert.equal(clockTicks('1/16'), 48); assert.equal(clockTicks('1/8T'), 64); assert.equal(clockTicks('1/8.'), 144); assert.equal(clockTicks('2 bars', 3), 1152);
  const d = C.initProgram(); assert.equal(patternsToSmf(d), null);
  const at = soundAt(2); d.set([1, 3, 4, 4, 0], at + 108); d.set([3, 0, 1, 2], at + 123); d[at + 115] = 40; d[at + 116] = 80; d[at + 117] = 120;
  const notes = smfNotes(patternsToSmf(d, { bars: 1, base: 36 })).filter((x) => x.on);
  assert.equal(notes.length, 12); assert.deepEqual(notes.slice(0, 3).map((x) => x.velocity), [120, 40, 80]); assert.ok(notes.every((x) => x.note === 38));
});

test('translators: sounds and programs come back; without `extra` the shared values do', () => {
  for (let i = 0; i < 60; i++) {
    const d = anySound(); const c = JSON.parse(JSON.stringify(sound.toCommon(d))); assert.deepEqual([...sound.fromCommon(c, sound.init()).data], [...d]);
    delete c.extra; const o = sound.fromCommon(c, sound.init()).data; assert.deepEqual([...C.cleanSound(o)], [...o]);
    for (const b of [53, 69, 70, 71, 72]) assert.equal(o[b], d[b], `byte ${b}`);
    if (d[26] && d[1] !== 5) assert.ok(Math.abs((o[2] * 128 + o[3]) - (d[2] * 128 + d[3])) <= 1);
  }
  for (let i = 0; i < 4; i++) {
    const p = anyProgram(); const c = JSON.parse(JSON.stringify(program.toCommon(p))); assert.equal(c.kind, 'rhythm');
    assert.deepEqual([...program.fromCommon(c, program.init()).data], [...p]); delete c.extra;
    const o = program.fromCommon(c, program.init()); assert.deepEqual([...C.cleanProgram(o.data)], [...o.data]); assert.equal(program.name(o.data), program.name(p));
  }
  const kick = sound.fromCommon({ model: 1, name: 'Deep Kick', osc: [{ wave: 'sine' }], filter: { type: 'lpf', cutoff: 0.5 } }, sound.init()); assert.equal(sound.name(kick.data), 'BassDrum 1'); assert.equal(kick.data[1], 1); assert.equal(kick.data[38], 1);
});
