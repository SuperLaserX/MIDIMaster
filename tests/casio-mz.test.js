// Casio MZ-2000: messages, settings, the demo unit behind the app's own client, effects, files, whole sets and translators, against Casio's
// MIDI Implementation (docs/devices/casio-mz-2000.md). The messages written out below are the document's own examples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import mz from '../js/devices/defs/casio-mz-2000.js';
import * as P from '../js/devices/defs/casio-mz-params.js';
import { AREA, fxArea, system } from '../js/devices/defs/casio-mz-codec.js';
import { TYPES } from '../js/devices/defs/casio-mz-data.js';
import { CMD } from '../js/devices/defs/casio-codec.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const { X } = P, obj = (k) => mz.objects.find((o) => o.key === k), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), param = (o, group, label, section) => { const p = obj(o).params.find((q) => q.group === group && q.label === label && (!section || q.section === section)); assert.ok(p, `${o} ${group} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, { names: {} }) ?? {}) }), place = (k, v) => obj(k).target.set(v);
function demo() {
  const sim = mz.simulate(), t = new Emitter(), log = []; let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = mz.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), ctx = { channel: 0, names: {} }, send = (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); };
  return { state: sim.state, handle: sim.handle, log, send, t, done: async () => { await client.drain(); let t0; do { t0 = tail; await t0; await new Promise((r) => { setTimeout(r); }); } while (t0 !== tail); }, api: { g: { client, ctx, transport: t, demo: true }, ctx, send, toast: (m) => log.push(m) } };
}
const HEAD = 'f0 44 7e 02 00 7f ', set = (o, group, label, v, section) => { const d = obj(o).init(), p = param(o, group, label, section); writeParam(d, p, v); return hex(list(obj(o).sendParam(p, v, d))[0]); };

test('MZ: the examples of the document, byte for byte', () => {
  assert.equal(set('mixer', 'Sound source', 'Key shift', 3), `${HEAD}40 20 01 00 00 00 2f 00 00 00 00 11 00 08 00 00 00 07 43 00 f7`, 'stored 64 + 3 (the example sends 3, which its own table does not allow)');
  assert.equal(set('mixer', 'Sound', 'Channel', 5, 'p2'), `${HEAD}40 20 01 00 00 00 2f 00 00 00 00 18 00 08 00 00 02 04 05 f7`);
  assert.equal(hex(X.setParam({ cat: AREA.patch, blocks: [7], param: 0x77, index: 3 }, [1, 2, 3, 4], 8)), `${HEAD}40 20 01 00 00 00 2f 00 00 00 00 77 00 48 00 00 07 00 03 04 07 01 00 02 00 03 00 04 00 f7`);
  assert.equal(set('organ', 'Tone', 'Click on', 1), `${HEAD}40 20 02 02 00 00 2f 01 00 00 00 0e 00 08 00 00 00 00 01 f7`);
  place('drums', 16 + 7); assert.equal(set('drums', 'Key 5', 'Level', 127), `${HEAD}40 20 05 05 00 00 2f 00 00 01 00 02 00 04 00 3c 06 7f f7`); assert.equal(readParam(obj('drums').init(), param('drums', 'Key 5', 'Note')), 60); place('drums', 0);
  assert.equal(hex(system(0x22, 127)), `${HEAD}00 00 22 7f f7`); assert.equal(hex(system(0x20, 0)), `${HEAD}00 00 20 00 f7`);
});

test('MZ: messages come apart as they were put together', () => {
  for (const at of [{ cat: AREA.patch, param: 0x9a, block: 19 }, { cat: AREA.patch, param: 0x91, block: 31 }, { cat: AREA.organ, param: 32, block: 128 + 59 }, { cat: fxArea(0x0e41), param: 10, block: 16 }, { cat: AREA.mixer, param: 0x1a, block: 32 << 7 }, { cat: AREA.mixer, param: 0x1b, block: 128 + 127 }, { cat: AREA.drum, param: 8, block: 3 * 128 + 127 }, { cat: AREA.macro, param: 8, block: 3 * 128 + 1 }]) {
    for (const [bits, v] of [[1, 1], [8, 255], [9, 360], [16, 65535]]) { const m = X.readParam(X.setParam({ cat: at.cat, blocks: [at.block], param: at.param }, v, bits)); assert.deepEqual([m.cmd, m.cat, m.param, m.blocks[0], m.values()], [CMD.set, at.cat, at.param, at.block, [v]]); }
    const q = X.readParam(X.askParam({ cat: at.cat, blocks: [at.block], param: at.param }, 1, 16)); assert.deepEqual([q.cmd, q.blocks[0], q.values()], [CMD.ask, at.block, []]);
  }
});

test('MZ: every setting has its own place, a list value or a range, and a text', () => {
  const ids = new Set();
  for (const o of mz.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`); assert.equal(init.length, o.size);
    for (const p0 of o.params) {
      const p = shown(p0, init); if (p.hidden) continue; const v = readParam(init, p), { min, max } = paramRange(p), what = `${o.key} ${p.key} ${p.group} ${p.label}`; ids.add(p.key);
      assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${v} is no option`); assert.ok(!/undefined|NaN/.test(`${p.label} ${formatParam(p, v)}`), what);
      if (!p.readOnly) for (const x of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const d = Uint8Array.from(init); writeParam(d, p, x); assert.equal(readParam(d, p), x, `${what} = ${x}`); assert.ok(!/undefined|NaN/.test(formatParam(p, x)), what); }
    }
  }
  assert.ok(ids.size > 600);
  // the 118 parameters of a part (4.4.4): 24, 27 to 44, six groups of 11, 119, 121 to 143, 145 to 151. 144 has one value only
  const { runs } = P.part(0); assert.deepEqual([...runs.map((r) => r.param), 24, 0x8d, 0x8e, 0x93].sort((a, b) => a - b), [24, ...Array.from({ length: 18 }, (_, i) => 27 + i), ...[47, 59, 71, 83, 95, 107].flatMap((b) => Array.from({ length: 11 }, (_, i) => b + i)), 119, ...Array.from({ length: 23 }, (_, i) => 121 + i), ...Array.from({ length: 7 }, (_, i) => 145 + i)]);
});

test('MZ: values as the document gives them', () => {
  const text = (o, g, l, v) => { const d = obj(o).init(), p = param(o, g, l); writeParam(d, p, v); return formatParam(p, readParam(d, p)); };
  assert.equal(text('part', 'Modulation wheel', 'Cutoff', -64), '-9600 cents'); assert.equal(text('part', 'Modulation wheel', 'Cutoff', 63), '+9600 cents'); assert.equal(text('part', 'Pitch bend', 'LFO 1 to pitch', 127), '600 cents'); assert.equal(text('part', 'Controller 1', 'LFO 2 rate', 63), '+10 Hz'); assert.equal(text('mixer', 'Sound source', 'Tuning', -1000), '-100 cents');
  assert.equal(text('mixer', 'Chorus', 'Delay', 127), '23.8 ms'); assert.equal(text('mixer', 'Chorus', 'Depth', 127), '40.0 ms'); assert.equal(text('mixer', 'Chorus', 'Rate', 127), '15.50 Hz'); assert.equal(text('part', 'Level and sends', 'Pan', -64), 'Random');
  // drawbar positions as 2.3.20.9 lists them
  const d = obj('organ').init(), p = param('organ', 'Drawbars', "1'"), run = p.run, at = [0, 0x0e, 0x0f, 0x1c, 0x1d, 0x47, 0x48, 0x71, 0x72, 0x7f].map((v) => { P.put(d, run, 8, v); return readParam(d, p); }); assert.deepEqual(at, [0, 0, 1, 1, 2, 4, 5, 7, 8, 8]);
  for (let i = 0; i <= 8; i++) { writeParam(d, p, i); assert.equal(readParam(d, p), i); }
});

test('MZ: effects by type', () => {
  assert.equal(TYPES.size, 33); assert.deepEqual([...TYPES.values()].filter((t) => t.places.includes('D')).length, 29); assert.deepEqual(P.typesAt(16).map(([, n]) => n), ['None', 'Stereo thru', 'Stereo compressor / limiter', 'Stereo 3-band EQ', 'Stereo enhancer', 'Surround', 'Stereo Lo-Fi']); assert.deepEqual(P.typesAt(17).map(([v]) => v), [0, 0x902]); assert.deepEqual(P.typesAt(19).map(([v]) => v), [0, 0x12]);
  for (const t of TYPES.values()) { assert.equal(new Set(t.settings.map((x) => x.n)).size, t.settings.length, t.name); for (const x of t.settings) assert.ok(x.n >= 2 && x.n <= 21 && x.max < 2 ** x.bits && x.min < x.max && (!x.choices || x.choices.length === x.max + 1), `${t.name} ${x.label}`); }
  const names = (id) => TYPES.get(id).settings.map((x) => x.label); assert.deepEqual(names(0x0e40).slice(0, 4), ['Lo-fi type', 'Lo-fi mix', 'Hum frequency', 'Hum level']); assert.equal(TYPES.get(0x0b00).presets.length, 44); assert.equal(TYPES.get(0x0c00).presets[14][1], 'Church');
  const o = obj('fx'), d = o.init(), at = (label) => o.params.map((p) => shown(p, d)).find((p) => !p.hidden && p.label === label); P.put(d, o.params[0].run, 0, 0x0200);
  const f = at('Low frequency'); P.put(d, f.run, 0, 8); assert.equal(formatParam(f, readParam(d, f)), '50 Hz'); P.put(d, f.run, 0, 40); assert.equal(formatParam(f, readParam(d, f)), '2.0K Hz'); const g = at('Mid gain'); P.put(d, g.run, 0, 46); assert.equal(formatParam(g, readParam(d, g)), '-18 dB');
});

test('MZ: an effect is loaded, read and changed', async () => {
  const u = demo(), o = obj('fx'); place('fx', 5); let d = await o.fetch(u.api); assert.equal(P.fxType(P.effect(() => 5), d), 1); assert.equal(o.name(d), 'Thru');
  // a type: from the unit's own memory (1F00), its first preset, then its values are asked for
  const type = o.params[0]; writeParam(d, type, 0x0e30); const out = o.sendParam(type, 0x0e30, d); assert.deepEqual(out.map((m) => { const x = X.readParam(m); return [x.cmd === CMD.set, x.param, ...x.values()]; }), [[true, 0x98, 0x1f00], [true, 0x99, 0x0e30], [true, 0x9a, 0], [false, 0], [false, 1], [false, 2], [false, 3], [false, 4], [false, 5]]);
  assert.equal(hex(out[1]), `${HEAD}40 20 01 00 00 00 2f 00 00 00 00 19 01 10 00 00 05 00 00 0f 30 1c 00 f7`); assert.equal(mz.gapAfter(out[2]), 200);
  const got = []; u.t.on('sysex', (r) => got.push(r)); u.send(out); await u.done(); for (const r of got) d = o.receive(r, d) ?? d; same(d, await o.fetch(u.api)); assert.equal(o.name(d), 'Tremolo 1');
  // the phase has 9 bits
  const phase = shown(o.params.find((p) => shown(p, d).label === 'Phase'), d); writeParam(d, phase, 360); assert.equal(formatParam(phase, 360), '+180°'); assert.equal(hex(list(o.sendParam(phase, 360, d))[0]), `${HEAD}40 20 03 30 0e 00 2f 05 00 00 00 04 00 00 00 08 68 02 f7`);
  // none: the clear of 4.8.3.3
  const e = Uint8Array.from(d); writeParam(e, type, 0); assert.deepEqual(o.sendParam(type, 0, e).map((m) => X.readParam(m).values()[0]), [0x2f00, 0, 0]);
  o.setName(d, 'Mine'); u.send(o.sendAll.build(d)); await u.done(); same(await o.fetch(u.api), d); place('fx', 18); const r = await o.fetch(u.api); assert.equal(o.name(r), 'Room 1'); place('fx', 0);
});

test('MZ: reads and sends each page through the client', async () => {
  const u = demo();
  for (const [key, where] of [['mixer'], ['part', 30], ['organ', 25], ['macro', 2], ['drums', 4], ['drums', 40]]) {
    const o = obj(key); if (where !== undefined) place(key, where); const d = await o.fetch(u.api); for (const [i, p0] of o.params.entries()) { const p = shown(p0, d); if (p.readOnly || p.hidden || p.noRandom) continue; const r = paramRange(p); writeParam(d, p, p.options ? p.options[i % p.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1))); }
    o.nameField?.set(d, 'My macro'); u.send(o.sendAll.build(d)); await u.done(); same(await o.fetch(u.api), d, `${key} ${where}`); if (where !== undefined) place(key, 0);
  }
  assert.deepEqual(u.log.filter((x) => typeof x === 'string'), [], 'nothing was left out');
});

test('MZ: drawbar tones are chosen, read and stored; a reverb type asks for its values', async () => {
  const u = demo(), o = obj('organ'), { slots } = o; assert.deepEqual(slots.recall(1, 7, { channel: 2 }), [[0xb2, 0, 0x61], [0xb2, 32, 0], [0xc2, 7]]); assert.equal(o.target.value(), 27); const d = await slots.fetch(u.api, 0, 3); assert.equal(o.target.value(), 3);
  writeParam(d, param('organ', 'Drawbars', "8'"), 5); u.send(slots.store(1, 39, {}, d)); await u.done(); same(await slots.fetch(u.api, 1, 39), d); assert.equal(hex(slots.store(1, 39, {}, d)[0]).slice(0, 65), `${HEAD}40 20 02 02 00 00 2f 00 00 27 00 08 00 48 00 00`.slice(0, 65)); assert.ok(!slots.writable(0)); place('organ', 0);
  const m = obj('mixer'), out = m.sendParam(param('mixer', 'Reverb', 'Type'), 3, m.init()).map((x) => X.readParam(x)); assert.deepEqual(out.map((x) => [x.cmd === CMD.set, x.param]), [[true, 0], [false, 1], [false, 2], [false, 3], [false, 4], [false, 5], [false, 6]]);
});

test('MZ: an effect macro loads a preset and names what its controls move', async () => {
  const u = demo(), o = obj('macro'); place('macro', 1); let d = o.init(); const got = []; u.t.on('sysex', (r) => got.push(r)); const act = o.actions[0]; await act.run({ ...u.api, form: async () => ({ n: 12 }) }); await u.done(); assert.equal(hex(u.log[0]), `${HEAD}40 20 01 00 00 00 2f 00 00 00 00 1d 01 50 00 00 00 00 00 00 01 01 0f 0c 00 00 f7`);
  for (const r of got) d = o.receive(r, d) ?? d; assert.equal(o.name(d), 'Macro 12'); assert.equal(formatParam(shown(param('macro', 'Segment 1', 'Preset'), d), 12), 'Chorus 9'); const moves = shown(param('macro', 'Control 1', 'Moves'), d); assert.deepEqual(moves.options.map(([, l]) => l), ['Nothing', 'On and off', 'Delay', 'Depth', 'Rate', 'Delay level']); place('macro', 0);
});

test('MZ: files hold whole pages, each for its own part or place', () => {
  place('part', 20); place('fx', 9); const all = mz.objects.flatMap((o) => o.toSyx(o.init())); place('part', 0); place('fx', 0);
  assert.deepEqual(mz.libraryItems(all).map((x) => x.object), mz.objects.map((o) => o.key)); assert.ok(all.every((m) => mz.isOwn(m) && mz.recognise(m) && mz.describe(m) && !/undefined/.test(mz.describe(m)) && !mz.skipOnSend(m))); assert.equal(mz.sendQuestion(all), null);
  for (const o of mz.objects) same(o.fromSyx(all), o.init(), o.key); assert.equal(obj('mixer').fromSyx([all[0]]), null, 'one setting is no page');
  const items = mz.libraryItems(all); assert.match(mz.describe(items[1].msgs[0]), /part 21/); assert.match(mz.describe(items[3].msgs[0]), /DSP 3, segment 2/);
  assert.ok(mz.skipOnSend(X.askParam({ cat: AREA.patch, blocks: [0], param: 1 }))); assert.ok(mz.skipOnSend(X.setParam({ cat: AREA.patch, blocks: [0], param: 0x79 << 7 }, 0, 7)));
});

test('MZ: whole sets go both ways, packet by packet', async () => {
  const u = demo(), step = mz.fullDump[0], got = []; u.t.on('sysex', (r) => { if (step.accept(r)) got.push(r); });
  assert.equal(hex(step.bytes()[0]), `${HEAD}45 01 00 00 00 2f 00 00 00 00 01 00 f7`); u.send(step.bytes()); await u.done(); assert.equal(got.length, 6); assert.ok(step.expect(got) && !step.expect(got.slice(0, 5))); assert.equal(got[0].length, 7 + 13 + 192 + 2); assert.ok(got[0].length <= 256); assert.equal(u.log.filter((m) => hex(m) === `${HEAD}46 f7`).length, 6);
  assert.equal(got[0].slice(7, -1).reduce((a, x) => a + x, 0) & 127, 0, 'the sum of a packet'); const [s] = X.sets(got); same(s.data, u.state.whole.get('1:0')); assert.equal(mz.libraryItems(got)[0].label, 'Whole setup'); const out = mz.tidySend(got); assert.match(mz.sendQuestion(out).text, /replaces the whole setup/);
  u.state.whole.set('1:0', new Uint8Array(2)); for (const m of out) { const w = mz.awaitOnSend(m), a = u.handle(m); assert.ok(w.answer(a[0]) && w.ok(a[0])); } same(u.state.whole.get('1:0'), s.data);
  const bad = Uint8Array.from(got[1]); bad[30] ^= 1; assert.equal(X.parse(mz.answer(bad)).cmd, CMD.error); assert.deepEqual(mz.tidySend([got[0], bad, ...got.slice(2)]), []); assert.deepEqual(mz.tidySend([got[0], ...got.slice(2)]), [], 'a packet is missing'); same(X.sets([got[0], bad, ...got.slice(1)])[0].data, s.data); assert.match(mz.sendQuestion(got.slice(0, 5)).text, /cannot be checked/);
  // a one-way dump goes out as a handshake; stored tones are read one by one
  const oneWay = got.map((m) => { const x = Uint8Array.from(m); x[6] = 0x42; return x; }); assert.equal(mz.answer(oneWay[0]), null); assert.deepEqual(mz.tidySend(oneWay).map(hex), out.map(hex));
  const tone = mz.fullDump.find((x) => x.label === 'User drawbar tone 05'), t = []; u.t.on('sysex', (r) => { if (tone.accept(r)) t.push(r); }); u.send(tone.bytes()); await u.done(); assert.equal(t.length, tone.expect); assert.equal(mz.libraryItems(t)[0].label, 'User drawbar tone 05'); assert.match(mz.sendQuestion(t).text, /user drawbar tone 05/);
  assert.equal(mz.fullDump.filter((x) => x.optional).length, 512); assert.equal(mz.fullDump.find((x) => x.label === 'Map 3, C4').expect, 8);
});

test('MZ: pages come back whole through the shared model, and others find near ones', () => {
  for (const o of mz.objects.filter((x) => x.toCommon)) {
    const d = o.init(); for (const [i, p] of o.params.entries()) if (i % 3 === 0) { const r = paramRange(p); writeParam(d, p, p.options ? p.options.at(-1)[0] : r.max); }
    const c = JSON.parse(JSON.stringify(o.toCommon(d))); same(o.fromCommon(c, o.init()).data, d, o.key); delete c.extra; const { report } = o.fromCommon(c, o.init()); assert.ok(report.mapped.length + report.approximated.length, o.key);
  }
  const o = obj('part'), { data } = o.fromCommon({ name: 'Pad', filter: { cutoff: 1, resonance: 0.8 }, amp: { env: { attack: 1 } } }, o.init()); assert.equal(readParam(data, param('part', 'Changes of the tone', 'Resonance')), 38); assert.equal(readParam(data, param('part', 'Changes of the tone', 'Attack time')), 63);
});
