// Sony HR-MP5: messages, every parameter of every effect, a change of the type, controllers, the intervals of the Intelligent Pitch,
// live messages, reading the playing program, system settings, translator, demo-mode model, files.
// The OS in an emulator: tests/sony-hrmp5-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import mp5, * as D from '../js/devices/defs/sony-hrmp5.js';
import * as FW from '../js/devices/defs/sony-hrmp5-fw.js';
import { speedPlan } from '../js/devices/generic/speedtest.js';

const { _test: T } = D, { unit, program, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
/** What the messages say, without the key pressure that ends a message cut off before. */
const said = (out) => out.filter((x) => { if (x[0] === 0xf0) return true; assert.deepEqual(Array.from(x), [0xa0, 0, 0]); return false; }).map((x) => D.parse(U8(x)));
const range = (n) => Array.from({ length: n }, (_, i) => i);
const reset = () => Object.assign(unit, T.fresh());
const ctx = (names = new Map()) => ({ channel: 0, data: { system: system.init() }, names: { program: names } });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p), P = (key) => program.params.find((p) => p.key === key);
const set = (d, key, v) => { writeParam(d, view(P(key), d), v); return d; };
const show = (d, key) => { const v = view(P(key), d); return formatParam(v, readParam(d, v)); };
const named = (b, type, long) => program.params.find((p) => p.block === b && (type === null || p.type === type) && p.row?.[2] === long);
const typeNo = (b, name) => FW.KINDS[D.BLOCKS[b].g].findIndex(([n]) => n === name);
const rig = (c = ctx()) => {
  const sim = mp5.simulate(), asked = [];
  return { sim, asked, api: { ctx: c, send: (o) => { for (const x of o) { asked.push(...said([x])); sim.handle(U8(x)); } }, g: { client: { request: async (msg, { match }) => { asked.push(D.parse(U8(msg))); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('timeout'); } } } } };
};

test('HR-MP5: every demo preset is a program of its pages and comes back from its message', () => {
  assert.deepEqual([D.ROM, FW.KINDS.E1.length, FW.KINDS.E2.length, FW.ICONS.length], [100, 29, 20, 26]);
  for (let i = 0; i < D.ROM; i++) {
    const d = D.preset(i), x = D.parse(U8(D.programDump(3, 7, d)));
    assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 7, 3, hex(d)]);
    assert.ok(T.genuine(d)); assert.equal(hex(D.fit(d)), hex(d));
    assert.equal(hex(program.fromSyx([U8(program.toSyx(d, ctx()))])), hex(d));
  }
  assert.equal(D.nameText(D.preset(0)), 'Plate Hall     E2→RvT');
  assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x23, 0x1c, 0, 1, 2, 0xf7])), null, 'cut short'); assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x14, 0x12, 0xf7])), null, 'another Sony unit');
});

test('HR-MP5: every parameter of every effect reads, shows, writes and takes its text', () => {
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const seen = new Set(), started = new Set();
  for (const b of [2, 4]) for (let type = 0; type < FW.KINDS[D.BLOCKS[b].g].length; type++) {
    const d = set(D.start(+!type, +!type), `type${b}`, type); set(d, 'pedal1_block', b); set(d, 'midi1_block', 5); set(d, 'midi2_block', 1); set(d, 'midi3_block', 2); set(d, 'midi4_block', 3); set(d, 'pedal2_block', 4);
    // the unit starts three types one step over the top of their page
    const over = program.params.filter((p) => p.row && !view(p, d).hidden && readParam(d, p) > p.row[7]); for (const p of over) { started.add(`${b} ${FW.KINDS[D.BLOCKS[b].g][type][0]} ${p.row[1]}`); assert.match(formatParam(p, readParam(d, p)), /^[\d.]+ ms$/); }
    if (!over.length) assert.equal(hex(D.fit(d)), hex(d), `type ${b} ${type}`);
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; seen.add(p.key);
      assert.ok(p.section && p.group && p.label && p.help && program.sections.some((s) => s.key === p.section), p.key); assert.match(p.label, /^[A-Z0-9]/, p.label);
      if (p.readOnly || p.relayout) continue;
      const vals = v.options ? v.options.map(([x]) => x) : (({ min, max }) => [min, max, (min + max) >> 1])(paramRange(v));
      for (const x of [readParam(d, v), ...vals]) {
        const o = U8(d); if (v.options || x <= v.max) writeParam(o, v, x); assert.equal(readParam(o, v), x, `${p.key} ${x}`);
        const t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`);
        if (!v.options && x <= v.max) assert.equal(v.format(v.parse(t)), t, `${p.key}: ${t} typed`);
      }
    }
  }
  assert.deepEqual([...started], ['2 MdDLY Time1', '2 MdDLY Time2', '2 TpDLY Time1', '2 TpDLY Time2', '2 S.ATK Time2', '4 TpDLY Time1', '4 TpDLY Time2']);
  assert.deepEqual(program.params.filter((p) => !seen.has(p.key)).map((p) => p.key), [], 'never shown');
});

test('HR-MP5: values as the display has them, with units; what may be typed', () => {
  const d = set(D.preset(0), 'type4', typeNo(4, 'HALL')), time = named(4, typeNo(4, 'HALL'), 'Reverb Time');
  assert.match(formatParam(time, readParam(d, time)), /^[\d.]+ s$/); assert.equal(time.format(time.parse('2.5')), '2.5 s'); assert.equal(time.format(time.parse('1200 ms')), '1.2 s');
  const eq = named(1, null, 'Low Freq ch1'); assert.equal(eq.format(eq.parse('250 Hz')), '0.250 kHz'); assert.equal(eq.format(eq.parse('1.6')), '1.60 kHz');
  assert.equal(P('level6').format(P('level6').min), '-Inf.'); assert.equal(P('level6').parse('off'), P('level6').min); assert.equal(P('level6').format(P('level6').parse('-3')), '-3.0 dB');
  const bal = named(2, typeNo(2, 'CHORS'), 'Effect Balance'); assert.equal(bal.format(bal.parse('30')), '70:30');
  assert.equal(readParam(set(d, 'on2', 0), P('on2')), 0); assert.equal(d[0x4a], 0xff, 'off is FF'); set(d, 'on2', 1); assert.equal(d[0x4a], 0);
});

test('HR-MP5: another type has the unit\'s starting values; controllers of the old one are free; the switch stays', () => {
  const d = D.preset(0); set(d, 'midi1_block', 2); set(d, 'midi1_param', D.targetsOf(d, 2).at(-1)[0]); set(d, 'pedal1_block', 4); set(d, 'on2', 0); const eq = hex(d.subarray(0x38, 0x4a));
  set(d, 'type2', typeNo(2, 'FLANG'));
  assert.deepEqual([readParam(d, P('midi1_block')), readParam(d, P('pedal1_block')), readParam(d, P('on2'))], [0, 4, 0]);
  assert.equal(hex(d.subarray(0x4c, 0x74)), FW.KINDS.E1[typeNo(2, 'FLANG')][2]); assert.equal(hex(d.subarray(0x38, 0x4a)), eq);
  const was = hex(d); set(d, 'type2', typeNo(2, 'FLANG')); assert.equal(hex(d), was);
});

test('HR-MP5: controllers offer what the unit lets them move', () => {
  const d = set(D.preset(0), 'type4', typeNo(4, 'HALL')); set(d, 'midi2_block', 4);
  const names = view(P('midi2_param'), d).options.map(([, t]) => t); assert.ok(names.includes('On/off') && names.includes('Reverb time') && !names.includes('Type'), names.join());
  set(d, 'midi2_param', 2); set(d, 'midi2_block', 5); assert.equal(readParam(d, P('midi2_param')), 0, 'another part starts at its first'); assert.deepEqual(view(P('midi2_param'), d).options.map(([, t]) => t), ['Effect level ch1', 'Effect level ch2', 'Direct level ch1', 'Direct level ch2']);
  set(d, 'midi2_link', 1); set(d, 'midi2_center', 100); set(d, 'midi2_sens', -100); assert.deepEqual(Array.from(d.subarray(0x25, 0x28)), [0xa0, 0xe4, 0x9c]);
  set(d, 'midi2_block', 0); assert.ok(view(P('midi2_sens'), d).hidden);
});

test('HR-MP5: Intelligent Pitch: pitch, key and scale set the intervals, an interval makes the scale User', () => {
  const d = set(D.preset(0), 'type2', T.PITCHER), q = (long) => named(2, T.PITCHER, long); const third = 2;
  writeParam(d, q('Scale Type'), 0); writeParam(d, q('Base Key'), 0); writeParam(d, q('Pitch'), third);
  assert.deepEqual(D.intervals(third, 0, 0), [4, 3, 3, 2, 3, 4, 3, 4, 3, 3, 2, 3]); assert.equal(formatParam(q('Note Interval (Tonic)'), readParam(d, q('Note Interval (Tonic)'))), '↑ 3rd');
  const sent_ = program.sendParam(q('Pitch'), third, d, ctx()); assert.equal(sent_[0][0], 0xa0); const sent = said(sent_); assert.deepEqual([sent.length, sent[0].at, sent.at(-1).n], [22, 0x4c, 0x65]);
  writeParam(d, q('Note Interval (2nd)'), -12); assert.equal(formatParam(q('Scale Type'), readParam(d, q('Scale Type'))), 'User'); const own = hex(d.subarray(0x56, 0x62));
  writeParam(d, q('Pitch'), 5); assert.equal(hex(d.subarray(0x56, 0x62)), own, 'User keeps its intervals');
});

test('HR-MP5: live: a value goes to both copies, a type or structure as the whole program; files and memories', async () => {
  reset(); const { sim, asked, api } = rig(), d = D.preset(5);
  api.g.demo = true; assert.equal(hex(await program.slots.fetch(api, 0, 5)), hex(d)); assert.equal(hex(sim.state.playing), hex(d));
  const delay = program.params.find((p) => p.size === 2 && !view(p, d).hidden); writeParam(d, delay, 77); api.send(program.sendParam(delay, 77, d, api.ctx)); assert.deepEqual([hex(sim.state.edit), hex(sim.state.playing)], [hex(d), hex(d)]);
  assert.deepEqual(said(program.sendParam(P('structure'), 2, d, api.ctx)).map((x) => x.kind), ['program', 'program']);
  D.setName(d, 'Mine ¥'); api.send(program.nameField.send(d, api.ctx)); assert.equal(D.nameOf(sim.state.playing), 'Mine ¥');
  assert.equal(hex(await program.fetch(api)), hex(d));
  api.send(program.slots.store(1, 40, api.ctx, d)); assert.equal(hex(sim.state.users[40].subarray(6)), hex(d.subarray(6))); assert.match(show(sim.state.users[40], 'date'), /^20\d\d-\d\d-\d\d \d\d:\d\d$/);
  await assert.rejects(program.slots.fetch(api, 1, 70), /empty/); const names = []; await program.slots.scanBank(api, 1, (i, t) => { names[i] = t; }); assert.deepEqual([names[40], names[70], names.length], ['Mine ¥', '', 100]); assert.deepEqual(program.slots.recall(1, 70, api.ctx), [], 'an empty program is not loaded');
  assert.match(program.slots.storeQuestion(1, 40, ctx(new Map([['1:40', 'Mine ¥']])), d), /holds "Mine ¥"/);
  assert.ok(asked.every((x) => x), 'only known messages'); reset();
});

// ------------------------------------------------------------------ reading what plays borrows a user program
/** A unit behind a cable: `cut` is the number of messages after which nothing gets through (either way), `half` cuts the answer only. */
function cable({ full = false, cut = Infinity, half = false } = {}) {
  reset(); const { sim, api } = rig(), log = [], settings = {}; let n = 0;
  if (full) for (let i = 0; i < 100; i++) sim.state.users[i] = D.preset((i * 3 + 1) % 100);
  sim.state.edit = D.preset(33); sim.state.playing = D.preset(33);
  const line = { cut, half }, through = (m) => { if (m[0] !== 0xf0) return []; log.push(D.parse(U8(m))); n++; if (n <= line.cut) return sim.handle(U8(m)); if (n === line.cut + 1 && line.half) sim.handle(U8(m)); return []; };
  const toasts = [], g = {
    connected: true, leaveGuards: new Map(), emit() {}, host: { device: { value: settings, update: (p) => Object.assign(settings, structuredClone(p)) } },
    client: { request: async (m, { match }) => { for (const x of through(m)) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('No reply'); }, send: async (m) => { through(m); } },
  };
  return { sim, log, line, settings, toasts, g, api: { ctx: ctx(), g, send: (o) => { for (const x of o) through(x); }, toast: (t) => toasts.push(t) }, users: () => sim.state.users.map(hex).join() };
}

test('HR-MP5: a preset is loaded on the unit, then read once and kept; or all come from the firmware', async () => {
  D.presets.clear(); D.firmware.clear(); const c = cable({ full: true }), asked = [], was = c.users(); let yes = true; c.api.confirm = async (_t, text) => { asked.push(text); return yes; };
  c.sim.state.edit = D.preset(33); assert.equal(hex(await program.slots.fetch(c.api, 0, 33)), hex(D.preset(33))); assert.match(asked[0], /press EXIT and load preset P34/); assert.equal(c.users(), was);
  await program.slots.fetch(c.api, 0, 33); assert.equal(asked.length, 1, 'kept'); await assert.rejects(program.slots.fetch(c.api, 0, 34), /not preset P35/); assert.equal(D.presets.get(34), null);
  yes = false; const n = c.log.length; await assert.rejects(program.slots.fetch(c.api, 0, 35), /was not read/); assert.equal(c.log.length, n, 'nothing is sent');
  const image = new Uint8Array(0x20000); range(100).forEach((i) => image.set(D.preset(i), 0x1234 + i * D.SIZE)); D.firmware.use(await D.firmware.read([{ name: 'mp5.bin', bytes: image }]));
  assert.equal(hex(await program.slots.fetch(c.api, 0, 34)), hex(D.preset(34))); assert.equal(hex(c.sim.state.playing), hex(D.preset(34)));
  D.presets.clear(); D.firmware.clear(); reset();
});

test('HR-MP5: only Get from device reads what plays; an empty user program is borrowed for it, U100 when none is empty', async () => {
  assert.equal(program.fetchOnOpen, false); assert.ok(!program.autoLoad && !mp5.connectTasks); assert.ok(program.readNeedsButton);
  assert.equal(speedPlan(mp5).method, 'read'); assert.notEqual(speedPlan(mp5).obj, program, 'the speed test does not read what plays');
  assert.match(program.note.split('. ')[0], /Get from device.*empty user program.*U100/); assert.ok(program.note.split('. ')[0].length < 170);
  for (const s of mp5.fullDump) { const [, m] = s.bytes({ channel: 0 }); assert.equal(D.parse(U8(m)).kind, 'request'); }
  for (const full of [false, true]) {
    const c = cable({ full }), was = c.users(); const d = await program.fetch(c.api);
    assert.equal(hex(d), hex(D.preset(33))); assert.equal(c.users(), was); assert.equal(hex(c.sim.state.edit), hex(d)); assert.equal(unit.owed, null); assert.equal(c.settings.hrmp5Owed, null);
    const moved = c.log.filter((x) => x.kind === 'copy'); assert.deepEqual(moved.map((x) => [x.a, x.b]), [[0x64, 99]]); assert.ok(c.log.findIndex((x) => x.kind === 'request' && x.n === 99) < c.log.indexOf(moved[0]), 'its bytes are asked for first');
  }
  // U100 holds a program, U70 is empty: U100 is left alone
  const c = cable({ full: true }); c.sim.state.users[69] = new Uint8Array(D.SIZE); await program.fetch(c.api);
  assert.ok(c.log.filter((x) => x.kind !== 'request').every((x) => (x.b ?? x.n) === 69)); reset();
});

test('HR-MP5: the cable pulled at any message of the read: the user programs come back whole', async () => {
  let cuts = 0;
  for (const full of [false, true]) for (const half of [false, true]) {
    const known = cable({ full }); if (full) unit.used = range(100).map(() => true); await program.fetch(known.api); const steps = known.log.length;
    for (let cut = 0; cut < steps; cut++) {
      const c = cable({ full, cut, half }), was = c.users(); if (full) unit.used = range(100).map(() => true); let err = null, d = null;
      try { d = await program.fetch(c.api); } catch (e) { err = e; } cuts++;
      const at = `${full ? 'full' : 'empty'} ${half ? 'answer' : 'both'} ${cut}`;
      if (d) assert.equal(hex(d), hex(D.preset(33)), at);
      if (!unit.owed) { assert.equal(c.users(), was, at); continue; }
      assert.equal(hex(unit.owed.was), full ? hex(D.preset(98)) : hex(new Uint8Array(D.SIZE)), at); assert.ok(c.settings.hrmp5Owed, at);
      assert.match(program.warning(), full ? /U100 may still hold.*held "/ : /U100 may still hold.*was empty/, at); assert.ok(c.g.leaveGuards.get('hrmp5').asks());
      assert.match(err?.message ?? c.toasts.join(), /keeps what was there/, at);
      if (cut % 2) { // the unit answers again
        c.line.cut = Infinity; assert.equal(await T.giveBack(c.api), true, at);
      } else if (c.settings.hrmp5Owed.lent) { // MIDIMaster was closed meanwhile
        const s = c.settings; reset(); c.line.cut = Infinity; await mp5.restore(c.g); assert.equal(hex(unit.owed.was), hex(Uint8Array.from(Buffer.from(s.hrmp5Owed.was, 'base64')))); assert.equal(await T.giveBack(c.api), true, at);
      } else { // the same, not knowing what stood there: nothing is written before the user says so
        reset(); c.line.cut = Infinity; const now = c.users(); await mp5.restore(c.g);
        if (!(await T.giveBack(c.api))) { assert.equal(c.users(), now, at); await program.actions[0].run(c.api); }
      }
      clearInterval(unit.timer); assert.equal(c.users(), was, at); assert.equal(unit.owed, null, at); assert.equal(c.settings.hrmp5Owed, null, at); assert.equal(c.g.leaveGuards.size, 0); assert.equal(program.warning(), null);
    }
  }
  assert.ok(cuts >= 20, String(cuts));
  // a program stored there in the meantime stays; one the editor stores there itself too
  for (const own of [true, false]) {
    const c = cable({ full: true, cut: 103 }); await program.fetch(c.api).catch(() => null); assert.ok(unit.owed.lent); c.line.cut = Infinity;
    if (own) { c.api.send(program.slots.store(1, 99, c.api.ctx, D.preset(7))); assert.equal(unit.owed, null); } else { c.sim.state.users[99] = D.preset(7); assert.equal(await T.giveBack(c.api), true); }
    assert.equal(D.nameOf(c.sim.state.users[99]), D.nameOf(D.preset(7))); assert.equal(c.settings.hrmp5Owed, null);
  }
  clearInterval(unit.timer); reset();
});

test('HR-MP5: system settings: not written before they are read, every one in its place', async () => {
  reset(); const { sim, api } = rig(), s = system.init(); assert.equal(s.length, 141); assert.deepEqual([s[0], s[99], s[100], s[127]], [0, 99, 0, 27]);
  assert.deepEqual(system.sendParam(system.params[0], 0, s, ctx()), []); assert.ok(system.warning()); const d = await system.fetch(api); assert.equal(hex(d), hex(s)); assert.equal(system.warning(), null);
  for (const p of system.params) { if (p.readOnly) continue; const v = p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p; writeParam(d, v, v.options ? v.options.at(-1)[0] : v.max); api.send(system.sendParam(p, 0, d, api.ctx)); assert.equal(hex(sim.state.system), hex(d), p.key); }
  assert.equal(formatParam(system.params.find((p) => p.key === 'tunerPitch'), s[128 + 10]), '440 Hz'); assert.match(system.params.find((p) => p.key === 'p0').options[100][1], /^U1/);
  system.actions[0].run(api); assert.equal(sim.state.clock.length, 6); assert.deepEqual(D.parse(U8(D.clockMessage(0, new Date(2026, 11, 23, 14, 5, 9)))).data, [0x26, 0x12, 0x23, 0x14, 0x05, 0x09]); reset();
});

test('HR-MP5: translator: exact within the unit, the nearest effects from others', () => {
  for (let i = 0; i < D.ROM; i++) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const from = (effects) => { const { data, report } = program.fromCommon({ kind: 'effect', name: 'X', effects }, program.init()); assert.equal(hex(D.fit(data)), hex(data)); return { d: data, c: program.toCommon(data).effects, report }; };
  const a = from({ modulation: { type: 'Flanger', hz: 0.5, depth: 0.4, level: 1 }, reverb: { type: 'Plate', seconds: 2, preDelayMs: 20, level: 0.6 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 4 }] } });
  assert.equal(D.kindText(a.d), 'Flanger, Plate Reverb'); assert.ok(Math.abs(a.c.modulation.hz - 0.5) < 0.02 && Math.abs(a.c.reverb.seconds - 2) < 0.1, JSON.stringify(a.c)); assert.equal(a.c.eq.bands[0].gain, 4); assert.equal(D.nameOf(a.d), 'X');
  const b = from({ delay: { ms: 300, feedback: 0.3, level: 1 }, dynamics: { stages: [{ type: 'compressor', threshold: -20, ratio: 4, attack: 10, release: 200 }] } });
  assert.equal(D.kindText(b.d), 'Stereo Delay, Limiter'); assert.ok(Math.abs(b.c.delay.ms - 300) < 1 && b.c.dynamics.stages[0].ratio === 4 && b.c.dynamics.stages[0].threshold === -20, JSON.stringify(b.c));
  const c = from({ eq: { bands: [{ kind: 'peak', hz: 1000, gain: -4, q: 1 }] } }); assert.equal(D.kindOf(c.d, 4)[1], '4 Band Equalizer'); assert.deepEqual(c.c.eq.bands.filter((x) => x.gain).map((x) => [x.hz, x.gain]), [[1000, -4]]);
  assert.ok(from({ reverb: { level: 1 }, distortion: { type: 'Overdrive', level: 1 } }).report.dropped.some((x) => /distortion/i.test(x)));
});

test('HR-MP5: pictures, demo model, dump by its banks, descriptions, pacing', () => {
  reset(); const d = D.preset(0);
  for (let v = 0; v < 5; v++) assert.ok(D.drawStructure(v, d).childNodes.length > 4); assert.ok(D.drawIcon(0).childNodes.length);
  const sim = mp5.simulate(), raws = mp5.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })[1]))[0]); assert.ok(s.entry && s.accept(r)); assert.ok(r.length * 0.32 < s.timeout); return r; });
  assert.deepEqual([raws.length, new Set(mp5.fullDump.map((s) => s.entry)).size], [101, 2]);
  const items = mp5.libraryItems(raws); assert.equal(items.length, 6, 'five programs and the settings; empty programs left out'); assert.equal(items[0].name, D.nameOf(d));
  assert.match(mp5.describe(raws[0]), /^HR-MP5 program U1: Plate Hall/); assert.ok(raws.every((r) => mp5.recognise(r) && mp5.isOwn(r))); assert.ok(!mp5.recognise(U8(D.programRequest(0, 1))));
  assert.ok(mp5.gapAfter(raws[0]) > raws[0].length * 0.32); assert.ok(mp5.unitSetup.every((x) => x.required)); reset();
});
