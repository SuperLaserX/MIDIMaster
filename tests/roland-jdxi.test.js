// The Roland JD-Xi editor (roland-jdxi.js, roland-sn-blocks.js) with its simulator: connecting, sounds, effects, files, translators,
// and what the unit must not get by itself: a write into its user memory (roland-jdxi-store.test.js: only after the question) and a request across the hole of a drum kit.
// What the unit's own OS does with the messages: tests/roland-jdxi-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import * as FW from '../js/devices/defs/roland-jdxi-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jdxi.js';
import { step } from './helpers/random.js';

const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label === label); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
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
let seed = 7;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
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

test('connecting reads the program and the tone of Digital Synth 1', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jdxi', model: 'JD-Xi', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['program', 'digital']);
  assert.equal(obj('program').name(g.ctx.data.program).trim(), FW.NAMES.program[64][0]);
  g.destroy();
});

test('the blocks are the sizes the OS answers with, and every byte has a parameter or a kept first value', () => {
  const sizes = { program: 36 + 24 + 145 * 2 + 100 + 99 + 16 * (1 + 76 + 35) + 12, digital: 64 + 145 + 61 * 3 + 37, analog: 64 + 145, kit: 18 + 145 + 88 * 195, system: 59 + 43 };
  assert.equal(sizes.program, 2353);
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
  }
  // lists and names of the OS on the page
  const dg = obj('digital'), kit = obj('kit'), pr = obj('program');
  assert.deepEqual(par(dg, 't0', 'Wave').options.map(([, s]) => s), ['SAW', 'SQR', 'PW-SQR', 'TRI', 'SINE', 'NOISE', 'SUPER-SAW', 'PCM']);
  assert.equal(par(dg, 't0', 'Cutoff Keyfollow').format(-10), '-100');
  // where the OS prints the bare number: the display of Roland's document
  const part = (l) => par(pr, 'p0', l), sys = obj('system');
  assert.deepEqual([part('Receive Channel').options[0], part('Receive Channel').options[15], part('Pitch Bend Range').format(25), part('Portamento Time').format(128), part('Portamento Time').format(127)], [[0, '1'], [15, '16'], 'TONE', 'TONE', '127']);
  assert.deepEqual(par(sys, 'system', 'Program Control Channel').options.slice(-2), [[15, '16'], [16, 'OFF']]);
  assert.deepEqual([par(pr, 'vocal', 'Gender').format(0), par(pr, 'vocal', 'Octave').format(2), par(pr, 'vocal', 'Balance').format(30)], ['-10', '+1', 'D70:30W']);
  assert.deepEqual([par(kit, 'k36', 'Mute Group').format(0), par(kit, 'k36', 'Alternate Pan Depth').format(1), par(kit, 'k36', 'Alternate Pan Depth').format(127), par(kit, 'k36', 'FXM Color').format(0)], ['OFF', 'L63', '63R', '1']);
  assert.equal(par(dg, 't0', 'Wave Number').dynamic(dg.init()).options[1][1], `001 ${FW.WAVES.pcm[0]}`);
  assert.equal(par(kit, 'k36', 'Number L (Mono)').dynamic(kit.init()).options.length, FW.WAVES.drum.length + 1);
  assert.deepEqual(par(dg, 'common', 'Enve Loop').options.map(([, s]) => s), ['OFF', 'FREE-RUN', 'TEMPO-SYNC']);
  assert.equal(par(pr, 'common', 'Program Tempo').format(12000), '120.00');
  assert.match(kit.sections[1 + 36 - 21].label, /^BD1 C2 \(36\)$/);
  assert.equal(par(dg, 't0', 'Cutoff Keyfollow').help, 'On the unit: Cutoff KF');
});

test('only the chosen effect type\'s parameters show; a new type starts with the OS\'s first values', () => {
  const o = obj('program'), d = o.init(), c = ctx();
  const type = par(o, 'fx', 'Type'); // Effect 1
  assert.deepEqual(type.options.map(([v, s]) => `${v} ${s}`), ['0 Thru', '1 Distortion', '2 Fuzz', '3 Compressor', '4 Bit Crusher']);
  const e2 = o.params.filter((p) => p.fx === 'efx')[1];
  assert.deepEqual(e2.options.map(([v, s]) => `${v} ${s}`), ['0 Thru', '5 Flanger', '6 Phaser', '7 Ring Mod', '8 Slicer']);
  const slots = o.params.filter((p) => p.group === 'Effect 1' && p.fxSlot !== undefined);
  assert.equal(slots.length, 32);
  const shown = () => slots.map((p) => ({ ...p, ...p.dynamic(d, c) })).filter((p) => !p.hidden);
  assert.equal(shown().length, 0, 'Thru has none');
  writeParam(d, type, 3); type.after(d, 3);
  const comp = FW.FX.efx.find((t) => t.v === 3);
  assert.deepEqual(shown().map((p) => p.label), comp.p.map((x) => x[1]));
  shown().forEach((p, i) => { assert.equal(p.read(d), comp.p[i][4], p.label); assert.ok(p.read(d) >= p.min && p.read(d) <= p.max); });
  const msgs = type.send(3, c, d);
  assert.equal(msgs.length, 2);
  assert.deepEqual([addrOf(msgs[0]), msgs[0].length - 14], [A('18 00 02 00'), 1]);
  assert.deepEqual([addrOf(msgs[1]), msgs[1].length - 14], [A('18 00 02 11'), 128]);
  // control sources and assigns only where the type has something to control (the Slicer)
  const assign = o.params.filter((p) => p.group === 'Effect 2' && /Control Assign/.test(p.label));
  assert.ok(assign.every((p) => p.dynamic(d, c).hidden));
  writeParam(d, e2, 8); e2.after(d, 8);
  assert.deepEqual(assign[0].dynamic(d, c).options.map(([, s]) => s), ['OFF', '1', '2', '3', '4']);
  // delay and reverb: one type each, its parameters named
  const delay = o.params.filter((p) => p.group === 'Delay').map((p) => ({ ...p, ...(p.dynamic?.(d, c) ?? {}) })).filter((p) => !p.hidden).map((p) => p.label);
  assert.deepEqual(delay.slice(-8), FW.FX.delay[0].p.map((x) => x[1]));
});

test('a whole send goes to what plays now only, and never reloads a sound by itself', () => {
  for (const key of KINDS) {
    const o = obj(key), d = fill(o);
    assert.equal(o.sendAll.memory, false, key);
    const msgs = o.sendAll.build(d, ctx());
    const back = o.init();
    for (const m of msgs) {
      const p = parseDt1(Uint8Array.from(m), MODEL);
      assert.ok(p.ok, key);
      const a = addrToInt(p.addr);
      assert.ok(a < T.USER.program.at && T.place(a) && !T.place(a).user, `${key}: ${a.toString(16)}`);
      assert.equal(def.skipOnSend(m), null, key);
      for (const h of T.HELD) assert.ok(a + p.data.length <= h.at || a >= h.at + h.n, `${key}: a block with bytes that load something`);
      o.receive(Uint8Array.from(m), back).forEach((v, i) => { back[i] = v; });
    }
    assert.deepEqual(Array.from(back), Array.from(d), key); // the bytes held back are the start values on both sides
  }
  assert.equal(T.HELD.length, 18); // the program, 16 parts, the vocal effect number
  // a part that plays a preset tone says so in a message of its own; the program's own tone is left alone
  const o = obj('program'), d = o.init();
  const own = o.sendAll.build(d, ctx()).filter((m) => T.partPick.some((s) => addrOf(m) === s.address));
  assert.equal(own.length, 0);
  d.set([95, 64, 5], T.partPick[0].at);
  const preset = o.sendAll.build(d, ctx()).filter((m) => addrOf(m) === T.partPick[0].address);
  assert.deepEqual(preset.map((m) => Array.from(m.slice(12, -2))), [[95, 64, 5]]);
});

test('in normal use the user memory is read and never written; no request crosses the hole of a drum kit', async () => {
  const { sim, sent, api } = unit();
  // everything the editor asks for and sends in normal use
  for (const key of KINDS) { const d = await obj(key).fetch(api); assert.equal(d.length, obj(key).size); api.send(obj(key).sendAll.build(d, api.ctx)); }
  for (const key of KINDS) for (const p of obj(key).params.filter((x) => !x.hidden).slice(0, 400)) { const d = obj(key).init(); api.send(p.send(readParam(d, p), api.ctx, d)); }
  for (const s of [...def.requests, ...def.fullDump.filter((x) => typeof x !== 'string')]) for (const m of list(s.bytes(api.ctx))) { sent.push(m); sim.handle(Uint8Array.from(m)); }
  for (const key of ['program', 'digital', 'analog', 'kit']) {
    const slots = obj(key).slots;
    for (const [bank] of slots.banks()) { api.send(slots.recall(bank, 1, api.ctx)); assert.equal(slots.writable(bank), !T.BANKS[key][bank].known); }
    const user = T.BANKS[key].findIndex((b) => !b.known);
    assert.match(await slots.fetchName(api, user, 3), /^INIT|^Init/);
    assert.equal(obj(key).name(await slots.fetch(api, 0, 2)).trim(), T.BANKS[key][0].known[2]);
  }
  assert.equal(sim.rewrites(), 0, 'no write into the user memory');
  assert.equal(sim.stopped(), false, 'no request across the hole');
  assert.ok(sent.length > 2500);
  for (const m of sent) {
    if (m[0] !== 0xf0 || m[1] !== 0x41) continue;
    const a = addrOf(m);
    if (m[7] === 0x12) assert.ok(a < T.USER.program.at, `DT1 ${a.toString(16)}`);
    else assert.ok(!T.spansHole(a, addrToInt(m.slice(12, 16))), `RQ1 ${a.toString(16)}`);
    assert.ok((a >> 21) !== 0x0f, 'the command area is never used');
  }
  // the dump asks for all 256 user programs with their tones and kits, bank by bank
  const steps = def.fullDump.filter((x) => typeof x !== 'string');
  assert.equal(steps.filter((s) => /^User programs/.test(s.entry)).length, 256 * 7);
  assert.deepEqual([...new Set(steps.map((s) => s.entry))], ['What plays now', 'User programs E01-E64', 'User programs F01-F64', 'User programs G01-G64', 'User programs H01-H64']);
  // what the simulator does with the messages the editor must not send
  sim.handle(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt('program', 3)), [65])));
  assert.equal(sim.rewrites(), 1);
  sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(T.tempAt(3)), A('00 02 00 00'))));
  assert.equal(sim.stopped(), true);
});

test('files: sounds back from their messages, user memories named, dangerous messages left out on the way to the unit', async () => {
  for (const key of KINDS) {
    const o = obj(key), d = fill(o);
    const bytes = o.toSyx(d, ctx());
    const msgs = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); msgs.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; }
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
  }
  const { sim, api } = unit();
  const dump = [];
  for (const s of def.fullDump.filter((x) => typeof x !== 'string' && /E05$| E05:/.test(x.label))) for (const m of sim.handle(Uint8Array.from(s.bytes(api.ctx)))) dump.push(Uint8Array.from(m));
  const items = def.libraryItems(dump);
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.name.trim()}`), ['User program E05|program|INIT PROGRAM', 'Digital tone 1 of E05|digital|Init Tone', 'Digital tone 2 of E05|digital|Init Tone', 'Analog tone of E05|analog|INIT TONE', 'Drum kit of E05|kit|INIT KIT']);
  assert.equal(obj('kit').name(obj('kit').fromSyx(items[4].msgs)).trim(), 'INIT KIT');
  assert.equal(obj('program').fromSyx(items[0].msgs).length, 2353);
  for (const m of dump) assert.equal(def.skipOnSend(m), null); // def.beforeWrite asks and stores them itself
  assert.equal(def.tidySend(dump.map((m) => Array.from(m))).length, dump.length);
  assert.match(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(T.userAt('kit', 9)), A('00 01 00 00'))), /stops the JD-Xi/);
  assert.equal(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(T.userAt('kit', 9) + A('00 00 10 00')), 88 * 256)), null);
  assert.match(def.skipOnSend(dt1(MODEL, 0x10, [0x0f, 0, 0x10, 0], [0x55, 0, 0, 0])), /does not know/);
  // a recorded dump of what plays now goes back without the bytes that would reload the sounds
  const now = [];
  for (const s of def.requests) for (const m of sim.handle(Uint8Array.from(s.bytes(api.ctx)))) now.push(Array.from(m));
  const safe = def.tidySend(now);
  assert.ok(safe.length > now.length);
  for (const m of safe) for (const s of [T.programPick, ...T.partPick]) { const a = addrOf(m); assert.ok(a + m.length - 14 <= s.address || a >= s.address + 3, 'a select byte went out'); }
  assert.match(def.describe(Uint8Array.from(now[0])), /^JD-Xi DT1 01 00 00 00 \(59 bytes\): System$/);
});

test('names: 16 characters for a program, 12 for tones, kits and drum partials', () => {
  const pr = obj('program'), d = pr.init();
  pr.nameField.set(d, 'A long program name!');
  assert.equal(pr.name(d), 'A long program n');
  const sent = pr.nameField.send(d, ctx(), pr.init());
  assert.ok(sent.length >= 10 && sent.every((m) => addrOf(m) < A('18 00 00 10')));
  const kit = obj('kit'), k = kit.init();
  const f = kit.nameField.find((x) => x.section === 'k36');
  f.set(k, 'Kick');
  assert.equal(f.get(k), 'Kick');
  assert.deepEqual(addrOf(f.send(k, ctx(), kit.init())[0]), A('19 70 2E 00'));
  assert.equal(kit.nameField.length, 89);
});

test('translators: exact within the JD-Xi, the main settings for other instruments', () => {
  for (const key of ['program', 'digital', 'analog', 'kit']) {
    const o = obj(key), d = fill(o);
    const c = o.toCommon(d);
    assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d), key);
    const sem = { ...c, extra: {} };
    const r = o.fromCommon(sem, o.init());
    assert.equal(r.data.length, o.size);
    assert.ok(r.report.mapped.length, key);
  }
  const dg = obj('digital'), d = dg.init();
  writeParam(d, par(dg, 'common', 'Partial1 Switch'), 1);
  writeParam(d, par(dg, 't0', 'Wave'), 6); writeParam(d, par(dg, 't0', 'Cutoff'), 64); writeParam(d, par(dg, 't0', 'Pitch'), 12);
  const c = dg.toCommon(d);
  assert.equal(c.osc.length, 1);
  assert.equal(c.osc[0].coarse, 12);
  assert.ok(Math.abs(c.filter.cutoff - 64 / 127) < 1e-9);
  const back = dg.fromCommon({ ...c, extra: {} }, dg.init()).data;
  for (const l of ['Wave', 'Cutoff', 'Pitch']) assert.equal(readParam(back, par(dg, 't0', l)), readParam(d, par(dg, 't0', l)), l);
  const an = obj('analog').fromCommon({ ...c, extra: {} }, obj('analog').init());
  assert.equal(readParam(an.data, par(obj('analog'), 'common', 'Cutoff')), 64);
});

test('what the unit sets by itself, the editor sets too: scale tune notes, velocity ranges; a vocal effect is loaded and read', async () => {
  const pr = obj('program'), d = pr.init(), c = ctx();
  const p1 = (l) => par(pr, 'p1', l);
  const [type, key] = [p1('Type'), p1('Key')], notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map(p1);
  const read = () => notes.map((n) => readParam(d, n));
  assert.deepEqual(type.options.map(([, x]) => x), ['CUSTOM', 'EQUAL', 'JUST-MAJ', 'JUST-MIN', 'PYTHAGORE', 'KIRNBERGE', 'MEANTONE', 'WERCKMEIS', 'ARABIC']);
  assert.ok(notes.every((n) => n.dynamic(d, c).readOnly), 'EQUAL: the notes are the type\'s');
  writeParam(d, type, 3); type.after(d, 3, c);
  assert.deepEqual(read(), FW.SCALES[2]);
  writeParam(d, key, 4); key.after(d, 4, c);
  assert.deepEqual(read(), [15, -14, 19, -10, 2, 35, 6, 17, -12, 0, 33, 4]); // read from the OS: turned to E, A kept at 0
  writeParam(d, type, 8); type.after(d, 8, c); writeParam(d, key, 1); key.after(d, 1, c);
  assert.deepEqual(read(), [-49, -6, 45, -2, -12, -51, -8, 43, -4, 47, 0, -10]); // ARABIC only turns
  writeParam(d, type, 0); type.after(d, 0, c);
  assert.deepEqual(read(), [-49, -6, 45, -2, -12, -51, -8, 43, -4, 47, 0, -10], 'CUSTOM keeps the notes');
  assert.ok(notes.every((n) => !n.dynamic(d, c).readOnly));
  assert.ok(par(pr, 'p0', 'Type').read(d) === 1 && readParam(d, par(pr, 'p0', 'C')) === 0, 'the other parts keep theirs');
  // a drum wave's velocity range
  const kit = obj('kit'), k = kit.init();
  const wave = kit.params.filter((p) => p.section === 'k40' && /^WMT2 Velocity Range/.test(p.plain));
  const [lower, upper] = wave;
  writeParam(k, upper, 50); upper.after(k, 50, c); writeParam(k, lower, 80); lower.after(k, 80, c);
  assert.deepEqual([readParam(k, lower), readParam(k, upper)], [80, 80]);
  writeParam(k, upper, 10); upper.after(k, 10, c);
  assert.deepEqual([readParam(k, lower), readParam(k, upper)], [10, 10]);
  // the vocal effect number: shown, not set on the page, never in a whole send; the action sends it and reads the program
  const number = par(pr, 'common', 'Vocal Effect Number');
  assert.ok(number.readOnly);
  assert.equal(number.format(0), '1');
  const { sim, sent, api } = unit();
  const before = await pr.fetch(api);
  let got = null, asked = null;
  const action = pr.actions.find((a) => a.label === 'Load vocal effect');
  await action.run({ ...api, data: before, form: async (title, fields) => { asked = fields[0]; return { n: '6' }; }, setData: (x) => { got = x; } });
  assert.deepEqual([asked.options.length, asked.options[0].label, asked.options[20].label, asked.value], [21, '1', '21', '0']);
  assert.equal(number.read(got), 6);
  assert.deepEqual(sent.filter((m) => m[7] === 0x12).map((m) => m.slice(8, -2)), [[0x18, 0, 0, 0x1c, 6]]);
  assert.equal(def.gapAfter(Uint8Array.from(sent.find((m) => m[7] === 0x12))), 100);
  assert.equal(sim.rewrites(), 0);
});
