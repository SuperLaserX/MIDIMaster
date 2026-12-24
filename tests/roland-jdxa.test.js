// The Roland JD-XA editor (roland-jdxa.js, roland-sn-blocks.js) with its simulator: connecting, sounds, effects, files, translators,
// and the things the unit must never get: a write into a stored program, a part's three tone bytes, a request outside its documented memory.
// What the unit's own OS does with the messages: tests/roland-jdxa-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import * as FW from '../js/devices/defs/roland-jdxa-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jdxa.js';

const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const KINDS = def.objects.map((o) => o.key);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const addrOf = (m) => addrToInt(Array.from(m.slice(8, 12)));

/** The simulator behind the calls an object's fetch and the slots make. */
function unit() {
  const sim = def.simulate();
  const sent = [];
  const c = ctx();
  const client = { request: async (bytes, { collect }) => { sent.push(Array.from(bytes)); for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) collect({ raw: Uint8Array.from(m) }); } };
  const api = { g: { client, demo: true }, ctx: c, toast: () => {}, send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } };
  return { sim, sent, api, ctx: c };
}
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Every parameter somewhere in its range; effect parameters in the range of their type. */
function fill(o) {
  const d = o.init();
  for (const p of o.params.filter((x) => x.fx)) { const opts = p.options; writeParam(d, { ...p, dynamic: undefined }, opts[rnd(opts.length)][0]); p.after(d, readParam(d, p)); }
  for (const p of o.params) {
    if (p.fx || p.picker || p.program || p.hidden || p.readOnly) continue;
    const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p;
    if (q.hidden || q.readOnly) continue;
    writeParam(d, { ...q, dynamic: undefined }, q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
    p.after?.(d, readParam(d, p), ctx()); // what the page does after a change
  }
  return d;
}

test('connecting reads the program and the tone of Analog Part 1', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jdxa', model: 'JD-XA', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['program', 'analog']);
  assert.equal(obj('program').name(g.ctx.data.program), 'INIT PROGRAM');
  g.destroy();
});

test('the blocks are the sizes the OS answers with, and every byte has a parameter or a kept first value', () => {
  const sizes = {
    program: 107 + 85 + 100 + 124 + 43 + 39 * 2 + 16 * (1 + 79 + 8 + 33) + 20 + 8 + 16 * 66 + 50 * 5 + 16 * 16,
    analog: 78 + 101 + 145, digital: 64 + 145 + 61 * 3 + 37, system: 15 + 61 + 15 + 11 + 32,
  };
  assert.equal(sizes.program, 4063);
  for (const key of KINDS) {
    const o = obj(key), built = T.BUILT[key];
    assert.equal(o.size, sizes[key], key);
    const owner = new Array(o.size).fill(0);
    for (const [at, n] of built.fixed) for (let i = 0; i < n; i++) owner[at + i]++;
    for (const p of o.params) for (let i = 0; i < (p.nibbles || 1); i++) owner[p.offset + i]++;
    const bank = o.params.filter((p) => p.picker).length; // a bank is two bytes
    assert.equal(owner.filter((x) => x === 0).length, bank, `${key}: bytes without a parameter`);
    assert.equal(owner.filter((x) => x > 1 && x !== 2).length, 0, `${key}: bytes with more than one parameter`);
  }
  assert.equal(T.BUILT.program.parts.length, 155);
  assert.equal(def.objects.reduce((n, o) => n + o.params.length, 0), 2580);
});

test('every parameter starts in its range and in its list, with a text for every value', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), c = ctx();
    const seen = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${key} ${p0.key} twice`); seen.add(p0.key);
      const p = p0.dynamic ? { ...p0, ...p0.dynamic(d, c) } : p0;
      if (p.hidden) continue;
      const v = readParam(d, p);
      assert.ok(p.label && !/dummy|reserve/i.test(p.label), `${key} ${p.key} label ${p.label}`);
      if (p.options) assert.ok(p.options.some(([x]) => x === v), `${key} ${p.key} ${p.label}: ${v} is not in its list`);
      else { assert.ok(v >= p.min && v <= p.max, `${key} ${p.key} ${p.label}: ${v} outside ${p.min}..${p.max}`); if (p.format) for (const x of [p.min, v, p.max]) assert.equal(typeof p.format(x), 'string', `${key} ${p.label}`); }
    }
    // no two controls of a card with one name
    const names = new Map();
    for (const p of o.params.filter((x) => x.fxSlot === undefined && x.group !== 'Name')) { const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!names.has(k), `${key}: ${k} twice`); names.set(k, 1); }
  }
  // lists and names of the OS on the page
  const dg = obj('digital'), an = obj('analog'), pr = obj('program'), sys = obj('system');
  assert.deepEqual(par(dg, 't0', 'Wave').options.map(([, s]) => s), ['SAW', 'SQR', 'PW-SQR', 'TRI', 'SINE', 'NOISE', 'SUPER-SAW', 'PCM']);
  assert.deepEqual(par(an, 'synth', 'Type', 'Filter').options.map(([, s]) => s), ['BYPASS', 'LPF1', 'LPF2', 'LPF3', 'HPF', 'BPF']);
  assert.deepEqual(par(an, 'synth', 'Tempo Sync Note', 'Mod LFO').options.map(([, s]) => s).slice(0, 7), ['16', '12', '8', '4', '2', '1', '3/4']);
  assert.deepEqual([0, 1, 17].map((v) => par(sys, 'eq', 'Low Freq').format(v)), ['16Hz', '20Hz', '800Hz']);
  assert.equal(par(dg, 't0', 'Wave Number').dynamic(dg.init()).options[1][1], `001 ${FW.WAVES.pcm[0]}`);
  assert.equal(FW.WAVES.pcm.length, 450);
  assert.deepEqual(par(dg, 'common', 'Enve Loop').options.map(([, s]) => s), ['OFF', 'FREE-RUN', 'TEMPO-SYNC']);
  // where the OS prints the bare number: the display of Roland's documents
  const part = (l) => par(pr, 'p0', l);
  assert.deepEqual([part('Receive Channel').options[0], part('Receive Channel').options[15], part('Pitch Bend Range').format(25), part('Portamento Time').format(128), part('Portamento Time').format(127)], [[0, '1'], [15, '16'], 'TONE', 'TONE', '127']);
  assert.deepEqual(par(dg, 't0', 'Mode').options.map(([, s]) => s), ['BYPASS', 'LPF1', 'HPF', 'BPF', 'PKG', 'LPF2', 'LPF3', 'LPF4']);
  assert.equal(par(pr, 'common', 'Program Tempo').format(12000), '120.00');
  const step = par(pr, 'arp', 'Step1 Data', 'Note 1');
  assert.deepEqual([step.format(0), step.format(100), step.format(128), par(pr, 'arp', 'Original Note', 'Note 3').format(60), par(pr, 'arp', 'Original Note', 'Note 3').format(128)], ['OFF', '100', 'TIE', 'C4', '---']);
  assert.deepEqual([par(pr, 'trig', 'CC Number', 'Trigger 1').options[0], par(pr, 'trig', 'CC Number', 'Trigger 1').options[31], par(pr, 'trig', 'CC Number', 'Trigger 1').options[125]], [[0, 'CC01'], [31, 'CC33'], [125, 'CC127']]);
  assert.match(pr.groupInfo['Note 16'].note, /TIE/);
  assert.equal(pr.groupInfo['Note 1'].steps.end(pr.init()), 1);
  // the three tone bytes of a part and the settings with one value have no control
  assert.ok(!pr.params.some((p) => /Tone Bank|Tone Program|Fade Width (Lower|Upper)$/.test(p.plain) && p.block === 'part' && /Keyboard|Tone/.test(p.plain)));
  assert.equal(pr.params.filter((p) => p.section === 'p9' && p.group === 'Part EQ').length, 0, 'the parts that play other instruments have no EQ');
});

test('only the chosen effect type\'s parameters show; a new type starts with the OS\'s first values', () => {
  assert.deepEqual(Object.entries(FW.FX).map(([k, l]) => `${k} ${l.length}`), ['mfx 68', 'reverb 7', 'delay 1', 'vocoder 1', 'tfx 30']);
  const o = obj('program'), d = o.init(), c = ctx();
  const type = par(o, 'fx', 'TFX Type', 'TFX 1');
  assert.deepEqual(type.options.slice(0, 4).map(([v, s]) => `${v} ${s}`), ['0 THRU', '1 FILTER+DRIVE', '2 ISOLATOR', '3 DJFX LOOPER']);
  assert.equal(type.options.length, 30);
  const slots = o.params.filter((p) => p.group === 'TFX 1' && p.fxSlot !== undefined);
  assert.equal(slots.length, 8);
  const shown = (ps) => ps.map((p) => ({ ...p, ...p.dynamic(d, c) })).filter((p) => !p.hidden);
  assert.equal(shown(slots).length, 0, 'THRU has none');
  writeParam(d, type, 1); type.after(d, 1);
  const t = FW.FX.tfx.find((x) => x.v === 1);
  assert.deepEqual(shown(slots).map((p) => p.label), ['Cutoff', 'Resonance', 'Drive', 'Limit Mode Sw']);
  shown(slots).forEach((p, i) => { assert.equal(p.read(d), t.p[i][4], p.label); });
  const msgs = type.send(1, c, d);
  assert.deepEqual(msgs.map((m) => [addrOf(m), m.length - 14]), [[A('18 00 05 01'), 1], [A('18 00 05 07'), 32]]);
  // the second TFX and the reverb read their own type byte
  assert.equal(shown(o.params.filter((p) => p.group === 'TFX 2' && p.fxSlot !== undefined)).length, 0);
  const rv = o.params.filter((p) => p.group === 'Reverb' && p.fxSlot !== undefined), rt = par(o, 'fx', 'Reverb Type');
  assert.deepEqual(rt.options.map(([, s]) => s), ['OFF', 'ROOM 1', 'ROOM 2', 'HALL 1', 'HALL 2', 'PLATE', 'GM2 REVERB']);
  assert.deepEqual(shown(rv).map((p) => p.label), FW.FX.reverb[rt.default].p.map((x) => x[1]));
  writeParam(d, par(o, 'fx', 'Switch', 'Reverb'), 0);
  assert.equal(shown(rv).length, 8, 'the switch is not the type');
  // delay and vocoder: one type each, its parameters named
  assert.deepEqual(o.params.filter((p) => p.group === 'Delay').map((p) => p.label), ['Switch', 'Delay Level', ...FW.FX.delay[0].p.map((x) => x[1])]);
  assert.deepEqual(o.params.filter((p) => p.group === 'Vocoder').map((p) => p.label).slice(2), FW.FX.vocoder[0].p.map((x) => x[1]));
  // a tone's MFX: 68 types, control assigns only where the type has something to control
  const an = obj('analog'), a = an.init(), mt = par(an, 'mfx', 'MFX Type');
  assert.equal(mt.options.length, 68);
  const assign = an.params.filter((p) => /Control Assign/.test(p.plain));
  assert.ok(assign.every((p) => p.dynamic(a, c).hidden));
  writeParam(a, mt, 1); mt.after(a, 1);
  assert.deepEqual(assign[0].dynamic(a, c).options.map(([, s]) => s), ['OFF', '1', '2', '3']);
  assert.deepEqual(mt.send(1, c, a).map((m) => [addrOf(m), m.length - 14]), [[A('19 02 02 00'), 1], [A('19 02 02 11'), 128]]);
});

test('a whole send goes to what plays now only, and never carries the bytes that load a program or a tone', () => {
  for (const key of KINDS) {
    const o = obj(key), d = fill(o);
    assert.equal(o.sendAll.memory, false, key);
    const msgs = o.sendAll.build(d, ctx());
    const back = o.init();
    for (const m of msgs) {
      const p = parseDt1(Uint8Array.from(m), MODEL);
      assert.ok(p.ok, key);
      const a = addrToInt(p.addr);
      assert.ok(a < T.USER.at && T.place(a) && !T.place(a).user, `${key}: ${a.toString(16)}`);
      assert.equal(def.skipOnSend(m), null, key);
      for (const h of T.HELD) assert.ok(a + p.data.length <= h.at || a >= h.at + h.n, `${key}: a block with bytes that load something`);
      o.receive(Uint8Array.from(m), back).forEach((v, i) => { back[i] = v; });
    }
    assert.deepEqual(Array.from(back), Array.from(d), key); // the bytes held back are the start values on both sides
  }
  assert.equal(T.HELD.length, 17); // the program, 16 parts
  // the tone pages write to the part chosen
  const an = obj('analog'), d = an.init(), cut = par(an, 'synth', 'Cutoff');
  assert.equal(addrOf(cut.send(5, ctx(), d)), A('19 02 01 47'));
  T.target.analog = 3;
  try { assert.equal(addrOf(cut.send(5, ctx(), d)), A('19 62 01 47')); assert.equal(addrOf(an.sendAll.build(d, ctx())[0]), A('19 62 00 00')); } finally { T.target.analog = 0; }
  T.target.digital = 2;
  try { assert.equal(addrOf(obj('digital').sendAll.build(obj('digital').init(), ctx())[0]), A('1A 41 00 00')); } finally { T.target.digital = 0; }
});

test('stored programs are read and never written; no request leaves the documented memory', async () => {
  const { sim, sent, api } = unit();
  for (const key of KINDS) { const d = await obj(key).fetch(api); assert.equal(d.length, obj(key).size); api.send(obj(key).sendAll.build(d, api.ctx)); }
  for (const key of KINDS) for (const p of obj(key).params.filter((x) => !x.hidden).slice(0, 500)) { const d = obj(key).init(); api.send(p.send(readParam(d, p), api.ctx, d)); }
  for (const s of [...def.requests, ...def.fullDump.filter((x) => typeof x !== 'string')]) for (const m of list(s.bytes(api.ctx))) { sent.push(m); sim.handle(Uint8Array.from(m)); }
  const slots = obj('program').slots;
  assert.deepEqual(slots.banks(), [[0, 'Internal A01-H16'], [1, 'Internal I01-P16']]);
  assert.deepEqual([slots.slotLabel(0, 0), slots.slotLabel(0, 127), slots.slotLabel(1, 0), slots.slotLabel(1, 127)], ['A01', 'H16', 'I01', 'P16']);
  for (const [bank] of slots.banks()) { api.send(slots.recall(bank, 1, api.ctx)); assert.equal(slots.writable(bank), false); assert.equal(slots.store, undefined); }
  assert.equal(await slots.fetchName(api, 1, 3), 'INIT PROGRAM');
  assert.equal(obj('program').name(await slots.fetch(api, 0, 2)), 'INIT PROGRAM');
  assert.equal(sim.userWrites(), 0, 'no write into a stored program');
  assert.equal(sim.stopped(), false);
  assert.ok(sent.length > 1500);
  for (const m of sent) {
    if (m[0] !== 0xf0 || m[1] !== 0x41) continue;
    const a = addrOf(m);
    assert.ok(T.place(a), `${m[7] === 0x12 ? 'DT1' : 'RQ1'} ${a.toString(16)}`);
    assert.ok(!T.isUnsafeArea(a) && !T.isHaltArea(a));
    if (m[7] === 0x12) { assert.ok(!T.isUserAddress(a), `DT1 ${a.toString(16)}`); for (const h of T.HELD.filter((x) => x.part)) assert.ok(a + m.length - 14 <= h.at || a >= h.at + 3, 'a tone byte went out'); }
  }
  // the dump asks for what plays now and the 256 stored programs, each with its eight tones, bank by bank
  const steps = def.fullDump.filter((x) => typeof x !== 'string');
  assert.equal(steps.filter((s) => /^Stored programs/.test(s.entry)).length, 256 * 9);
  assert.deepEqual(steps.filter((s) => /^Stored program B03/.test(s.label)).map((s) => intToAddr(addrOf(s.bytes(api.ctx))).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ')),
    ['30 12 00 00', '70 48 00 00', '70 49 00 00', '70 4A 00 00', '70 4B 00 00', '60 48 00 00', '60 49 00 00', '60 4A 00 00', '60 4B 00 00']);
  assert.deepEqual([...new Set(steps.map((s) => s.entry))].slice(0, 3), ['What plays now', 'Stored programs A01-A16', 'Stored programs B01-B16']);
  assert.equal(new Set(steps.map((s) => s.entry)).size, 17);
  // what the simulator does with the messages the editor must not send
  sim.handle(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt(3)), [65])));
  assert.equal(sim.userWrites(), 1);
  // a stored program plays with its own four tones of each kind (the OS: tones 4i to 4i + 3)
  sim.handle(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.storedTone('digital', 3, 2)), [90, 90])));
  sim.handle(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.storedTone('analog', 3, 1)), [89])));
  assert.equal(sim.userWrites(), 3);
  sim.handle(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.SETUP + 4), [85, 0, 3])));
  const nameAt = (a) => String.fromCharCode(...parseDt1(Uint8Array.from(sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(a), 12)))[0]), MODEL).data).trim();
  assert.deepEqual([nameAt(T.PROGRAM), nameAt(T.toneAt('digital', 2)), nameAt(T.toneAt('digital', 1)), nameAt(T.toneAt('analog', 1))], ['ANIT PROGRAM', 'ZZIT TONE', 'INIT TONE', 'YNIT TONE']);
  assert.deepEqual(sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(A('20 00 00 00')), 256))), []);
  assert.equal(sim.stopped(), false);
  sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(A('20 00 00 00')), 512)));
  assert.equal(sim.stopped(), true);
  assert.deepEqual(sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(T.PROGRAM), 12))), [], 'no more answers to requests');
  assert.equal(sim.handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])).length, 1, 'the identity request is still answered');
  // 40 / 41: the OS ends in an endless loop, for a request as for a write
  for (const m of [rq1(MODEL, 0x10, intToAddr(A('41 00 00 00')), 4), dt1(MODEL, 0x10, intToAddr(A('40 00 00 00')), [0])]) {
    const two = def.simulate();
    assert.match(def.skipOnSend(m), /stops the JD-XA/);
    assert.deepEqual(two.handle(Uint8Array.from(m)), []);
    assert.equal(two.halted(), true);
    assert.deepEqual(two.handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), [], 'not even the identity request');
  }
});

test('files: sounds back from their messages, stored programs named, dangerous messages left out on the way to the unit', async () => {
  for (const key of KINDS) {
    const o = obj(key), d = fill(o);
    const bytes = o.toSyx(d, ctx());
    const msgs = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); msgs.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; }
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
  }
  const { sim, api } = unit();
  const dump = [];
  for (const s of def.fullDump.filter((x) => typeof x !== 'string' && /^Stored program (C05|P16)/.test(x.label))) for (const m of sim.handle(Uint8Array.from(s.bytes(api.ctx)))) dump.push(Uint8Array.from(m));
  const items = def.libraryItems(dump);
  const one = (p) => [`Stored program ${p}|program|INIT PROGRAM|155`, ...[1, 2, 3, 4].map((n) => `Stored program ${p}: Analog Part ${n} tone|analog|INIT TONE|3`), ...[1, 2, 3, 4].map((n) => `Stored program ${p}: Digital Part ${n} tone|digital|INIT TONE|6`)];
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.name.trim()}|${i.msgs.length}`), [...one('C05'), ...one('P16')]);
  for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size, i.label); // each loads into its editor page
  for (const m of dump) assert.match(def.skipOnSend(m), /stored program/);
  assert.deepEqual(def.tidySend(dump.map((m) => Array.from(m))), []);
  for (const a of ['17 00 00 00', '20 00 00 00', '27 00 00 00', '0F 00 10 00', '50 00 00 00', '68 00 00 00', '78 00 00 00']) assert.match(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(A(a)), 64)), /outside/, a);
  for (const a of ['60 00 00 00', '67 7F 00 00', '70 00 00 00', '77 7F 02 00']) { assert.equal(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(A(a)), 64)), null, a); assert.match(def.skipOnSend(dt1(MODEL, 0x10, intToAddr(A(a)), [0])), /stored program/, a); }
  assert.equal(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(T.userAt(9)), A('00 01 00 00'))), null);
  for (const a of ['0F 00 10 00', '17 00 00 00', '1B 01 00 00', '20 00 00 00']) assert.match(def.skipOnSend(dt1(MODEL, 0x10, intToAddr(A(a)), [0])), /does not know/, a);
  assert.match(def.skipOnSend(dt1(MODEL, 0x10, intToAddr(A('18 00 22 06')), [95, 64, 0])), /loads a tone/);
  assert.equal(def.skipOnSend(dt1(MODEL, 0x10, intToAddr(A('01 00 00 04')), [85, 0, 3])), null, 'the program select of the System page');
  // a recorded dump of what plays now goes back without the bytes that would load a program or a tone
  const now = [];
  for (const s of def.requests) for (const m of sim.handle(Uint8Array.from(s.bytes(api.ctx)))) now.push(Array.from(m));
  assert.equal(now.length, 1 + 4 + 155 + 4 * 3 + 4 * 6);
  const safe = def.tidySend(now);
  assert.equal(safe.length, now.length + 1 + 16);
  for (const m of safe) for (const h of T.HELD) { const a = addrOf(m); assert.ok(a + m.length - 14 <= h.at || a >= h.at + 3, 'a select byte went out'); }
  assert.match(def.describe(Uint8Array.from(now[0])), /^JD-XA DT1 01 00 00 00 \(15 bytes\): System$/);
  assert.match(def.describe(Uint8Array.from(now[now.length - 1])), /Digital Part 4: tone$/);
});

test('names: 12 characters for a program and for a tone', () => {
  const pr = obj('program'), d = pr.init();
  pr.nameField.set(d, 'A long program name!');
  assert.equal(pr.name(d), 'A long progr');
  const sent = pr.nameField.send(d, ctx(), pr.init());
  assert.ok(sent.length >= 8 && sent.every((m) => addrOf(m) < A('18 00 00 0C')));
  for (const key of ['analog', 'digital']) { const o = obj(key), x = o.init(); o.setName(x, 'Bass 1'); assert.equal(o.name(x).trimEnd(), 'Bass 1'); assert.deepEqual(Array.from(x.slice(0, 12)), [...'Bass 1      '].map((ch) => ch.charCodeAt(0))); assert.equal(o.nameField.length, 12); }
});

test('translators: exact within the JD-XA, the main settings for other instruments', () => {
  for (const key of ['program', 'digital', 'analog']) {
    const o = obj(key), d = fill(o);
    const c = o.toCommon(d);
    assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d), key);
    const r = o.fromCommon({ ...c, extra: {} }, o.init());
    assert.equal(r.data.length, o.size);
    assert.ok(r.report.mapped.length, key);
  }
  const an = obj('analog'), d = an.init();
  writeParam(d, par(an, 'synth', 'Waveform', 'Oscillator 1'), 3); writeParam(d, par(an, 'synth', 'Cutoff'), 64); writeParam(d, par(an, 'synth', 'Pitch Coarse', 'Oscillator 2'), 12);
  writeParam(d, par(an, 'synth', 'Type', 'Filter'), 4);
  const c = an.toCommon(d);
  assert.deepEqual([c.osc.length, c.osc[1].coarse, c.filter.type, c.lfo.length], [2, 12, 'hpf', 2]);
  assert.ok(Math.abs(c.filter.cutoff - 64 / 127) < 1e-9);
  const back = an.fromCommon({ ...c, extra: {} }, an.init()).data;
  for (const [l, g] of [['Waveform', 'Oscillator 1'], ['Cutoff', 'Filter'], ['Pitch Coarse', 'Oscillator 2'], ['Type', 'Filter']]) assert.equal(readParam(back, par(an, 'synth', l, g)), readParam(d, par(an, 'synth', l, g)), l);
  const dg = obj('digital').fromCommon({ ...c, extra: {} }, obj('digital').init());
  assert.equal(readParam(dg.data, par(obj('digital'), 't0', 'Cutoff')), 64);
  const pc = obj('program').toCommon(obj('program').init());
  assert.deepEqual([pc.kind, pc.parts.length, pc.parts[15].channel], ['performance', 16, 15]);
});

test('what the unit sets by itself, the editor sets too: the notes of a scale tune type', () => {
  const pr = obj('program'), d = pr.init(), c = ctx();
  const p9 = (l) => par(pr, 'p9', l, 'Scale tune');
  const [type, key] = [p9('Type'), p9('Key')];
  const notes = () => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((l) => readParam(d, p9(l)));
  writeParam(d, type, 2); type.after(d, 2, c);
  assert.deepEqual(notes(), T.scaleNotes(2, 0));
  assert.notDeepEqual(notes(), new Array(12).fill(0));
  writeParam(d, key, 5); key.after(d, 5, c);
  assert.deepEqual(notes(), T.scaleNotes(2, 5));
  assert.equal(p9('C').dynamic(d, c).readOnly, true);
  writeParam(d, type, 0); type.after(d, 0, c);
  assert.deepEqual(p9('C').dynamic(d, c), {});
  assert.deepEqual(notes(), T.scaleNotes(2, 5), 'CUSTOM keeps the notes');
  assert.equal(def.unitSetup.length, 2);
  assert.equal(def.deviceId, undefined, 'the unit has a Device ID setting');
});
