// Korg prologue: the editor's messages, values and texts against the unit's own OS 2.10 (tools/korg/logue/prologue.py).
// Skips without the system file, the emulator or its Python module (all stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import { crc32 } from 'node:zlib';
import { pack } from '../js/devices/defs/korg-ms2000.js';
import def from '../js/devices/defs/korg-prologue.js';
import { demoUnit } from '../js/devices/defs/korg-logue-units.js';
import { readParam, writeParam, writeShown, formatParam, paramRange } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/logue/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have('prologue') }, { P, M, parse } = def._logue, [program, liveset, global, scale, octave] = def.objects;
let u; before(async () => { if (!opt.skip) u = await K.unit('prologue', def); }); after(() => u?.close());
const whole = (d) => u.send(program.sendAll.build(d, u.ctx)), rest = (ms) => u.op({ op: 'run', ms });

/** A user unit made here: its code does nothing. */
function userUnit(module, name, params = []) {
  const b = Buffer.alloc(0x440), h = Buffer.alloc(8); b.set([module, 1, 0, 1, 1, 0]); b.set([3, 2, 1, 0], 14); b.write(name, 18, 'latin1'); b.writeUInt32LE(params.length, 32); params.forEach(([l, min, max, kind], i) => { b.writeInt8(min, 36 + 16 * i); b.writeInt8(max, 37 + 16 * i); b[38 + 16 * i] = kind; b.write(l, 39 + 16 * i, 'latin1'); });
  b.writeUInt32LE(64, 0x3fc); for (let i = 0x400; i < 0x440; i += 2) b.writeUInt16LE(0x4770, i); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(crc32(b), 4); return pack(Buffer.concat([h, b]));
}

test('user oscillators and effects: the names, parameters and texts of the unit; reading disturbs nothing', opt, async () => {
  const u = await K.unit('prologue', def); // one of its own: the units loaded here have no working code
  const load = (module, slot, ...x) => u.tx([0xf0, 0x42, 0x30, 0, 1, 0x4b, 0x4a, module, slot, ...userUnit(module, ...x), 0xf7], 200, true);
  await load(4, 2, 'Test Osc', [['Shape one', 0, 100, 0], ['Second', -50, 50, 1], ['Third', 0, 9, 2]]); await load(1, 15, 'Mod Test'); await load(2, 7, 'Echo'); await load(3, 0, 'Hall');
  const device = { value: {}, update(v) { Object.assign(this.value, v); } }, before = await u.edit(), ctx = { ...u.ctx, get settings() { return device.value; } };
  assert.equal(await def._logue.userUnits({ ...u.api, ctx, g: { ...u.api.g, host: { device }, error: (e) => { throw e; } }, toast() {} }), true); assert.deepEqual(K.differ(await u.edit(), before), []);
  const got = device.value.logueUnits; assert.deepEqual([got.osc[2].name, got.osc[2].version, got.mod[15].name, got.delay[7].name, got.reverb[0].name], ['Test Osc', '1.2-3', 'Mod Test', 'Echo', 'Hall']);
  assert.deepEqual(Object.values(got).map((k) => Object.keys(k).length), [1, 1, 1, 1]);
  const d = P.initProgram(); P.put(d, 'subon', 0); P.put(d, 'm_engine', 2); P.put(d, 'm_user', 2); await u.send(program.sendAll.build(d, u.ctx));
  for (const i of [0, 1, 2]) { const p = P.BY_KEY.get(`m_up${i}`), v = { ...p, ...p.dynamic(d, ctx) }; for (const x of [v.min, v.min + 1, v.max]) { const [t] = (await u.text([['menu', 0, 6, i, x]]))[0]; assert.equal(v.format(x), t.join(''), `${v.label} ${x}`); } }
  u.close();
});

test('identity, version, and the unit\'s own data within what the pages offer', opt, async () => {
  const [id] = await u.tx([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(def.describeIdentity(id), 'Korg prologue (OS 2.10)');
  for (const o of def.objects) { const d = await o.fetch(u.api); for (const p of o.params) { const v = K.shown(p, d), x = readParam(d, p); if (v.hidden) continue; assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= paramRange(v).min && x <= paramRange(v).max, `${o.key} ${p.key} ${x}`); } }
});

test('every setting of both timbres changes the edit buffer as the page shows it', opt, async () => {
  const d = P.initProgram(), rnd = K.dice(11), bad = []; await whole(d); await program.fetch(u.api);
  let cc = 0; for (const p of program.params) {
    const v = K.pick(p, d, rnd); if (v === null) continue; writeShown(d, p, v, u.ctx);
    const out = K.list(program.sendParam(p, readParam(d, p), d, u.ctx)); await u.send(out); const got = await u.edit();
    if (out[0][0] < 0xf0) { cc++; assert.equal(out[0][0] & 15, p.timbre === 1 ? 1 : 0); if (!p.options) { const x = readParam(got, p); if (Math.abs(x - readParam(d, p)) > 7) bad.push(`${p.key}: ${x} for ${readParam(d, p)}`); writeParam(d, p, x); } }
    bad.push(...K.differ(got, d).map((x) => `${p.key} ${x}`));
  }
  assert.ok(cc > 90, String(cc)); assert.deepEqual(bad, []);
});

test('every place of every switch and list that has a control change', opt, async () => {
  const d = P.initProgram(), bad = []; P.put(d, 'subon', 1); await whole(d); // Edit Timbre stays on Main without the sub timbre
  // those that share a control change: each with its own type chosen
  const shared = (test) => program.params.filter((p) => p.options && p.cc !== undefined && p.dynamic && test(p));
  for (const [k, types, mine] of [['m_engine', [0, 1, 2], (p) => p.timbre === 0], ['s_engine', [0, 1, 2], (p) => p.timbre === 1], ['modtype', [1, 2, 3, 4, 5], (p) => p.group === 'Mod Effect'], ['dlrv', [1, 2], (p) => p.group === 'Delay/Reverb']]) for (const type of types) {
    P.put(d, k, type); await whole(d);
    for (const p of shared(mine)) if (!K.shown(p, d).hidden) for (const [v] of p.options) { writeParam(d, p, v); await u.send(program.sendParam(p, v, d, u.ctx)); const x = readParam(await u.edit(), p); if (x !== v) bad.push(`${p.key} ${v}: ${x}`); }
  }
  for (const p of program.params) if (p.options && p.cc !== undefined && (!p.dynamic || p.key === 'edit')) for (const [v] of p.options) { writeParam(d, p, v); await u.send(program.sendParam(p, v, d, u.ctx)); bad.push(...K.differ(await u.edit(), d).map((x) => `${p.key} ${x}`)); }
  assert.deepEqual(bad, []);
});

test('whole programs come back unchanged', opt, async () => {
  const rnd = K.dice(5); for (let i = 0; i < 15; i++) { const x = K.randomize(program, P.initProgram(`Random ${i}`), rnd, u.ctx); await whole(x); assert.deepEqual(K.differ(await u.edit(), x), []); }
});

test('the texts are the unit\'s', opt, async () => {
  /** The first turn of a control after a program came shows nothing: each is asked once before it counts. */
  const text = async (l) => { const first = l.filter((q, i) => /knob/.test(q[0]) && l.findIndex((x) => x[0] === q[0] && x[1] === q[1]) === i); return (await u.text([...first, ...l])).slice(first.length); };
  const norm = (t) => String(t).toUpperCase().replace(/[\s+]/g, ''), ask = [], mine = [], add = (q, text) => { ask.push(q); mine.push(text); };
  const raw = (o, d, p) => (p.get ? readParam(d, p) : p.size === 2 ? d[p.offset] | (d[p.offset + 1] << 8) : d[p.offset]);
  const menu = (o, isGlobal, page, keys) => keys.forEach((k, i) => {
    if (!k) return; const p = (isGlobal ? P.GLOBAL_BY : P.BY_KEY).get(k), { min, max } = p.options ? {} : paramRange(p), d = o.init(); if (/_vp\d/.test(k)) P.put(d, 'm_engine', 1);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, min + 1, (min + max) >> 1, max - 1, max]) { writeParam(d, p, v); add(['menu', +isGlobal, page, i, raw(o, d, p)], p.options ? p.options.find(([x]) => x === v)[1] : formatParam(K.shown(p, d), v)); }
  });
  [['scale', 'scalekey', 'tuning', 'transpose'], ['subon', 'edit', 'type', 'balance', 'position', 'split'], ['m_wheel', 'm_wheelrange', 'm_pedal', 'm_bendup', 'm_benddown'], ['m_lfoosc', 'm_lfokey', 'm_lfovoice', 'm_egvel', 'ampvel', 'm_aftertouch'], ['category', 'arptarget', 'arprate', 'arpgate', 'm_mroute', 'm_legato', 'portamode', 'm_spread', 'level']].forEach((keys, i) => menu(program, false, i + 1, keys));
  // the effect texts carry no Wet or Dry: the display has it in the name of the knob
  menu(program, false, 7, [null, null, 'modroute', 'dlrvroute']);
  [['tune', 'transpose'], ['damper'], ['local', 'velocity', 'knob'], ['syncinunit', 'syncoutunit', 'syncinpol', 'syncoutpol'], ['route', 'channel', 'sub', 'clock'], ['rxprog', 'rxcc', 'rxbend', 'txprog', 'txcc', 'txbend'], ['disp', 'scope'], ['brightness', 'off']].forEach((keys, i) => menu(global, true, i, keys));
  for (const [k, id] of Object.entries({ m_porta: 0x42, m_v1pitch: 0x4b, m_v1shape: 0x4c, m_pegint: 0x4e, m_v2pitch: 0x51, m_v2shape: 0x52, m_xmod: 0x54, m_v1level: 0x5d, m_cutoff: 0x60, m_resonance: 0x61, m_egint: 0x62, m_ampA: 0x67 })) { const p = P.BY_KEY.get(k), top = paramRange(p).max; for (let v = 0; v <= top; v += top > 200 ? 31 : 9) add(['knob', id, v], `*${formatParam(p, v)}`); }
  for (let m = 0; m < 4; m++) { const d = P.initProgram(); P.put(d, 'm_mode', m); P.put(d, 'subon', 0); await whole(d); await rest(1100); const p = K.shown(P.BY_KEY.get('m_depth'), d), a = [], b = []; for (let v = 0; v < 1024; v += 33) { a.push(['depth', 0, v]); b.push(p.format(v).replace(' Ct', 'C')); } let last = ''; /* shown only when it changes */ (await u.text([['depth', 0, 1023], ...a])).slice(1).forEach((t, i) => { last = norm(t.map((x) => x.join(' ')).join(' ')) || last; assert.equal(last, norm(b[i]), a[i].join()); }); }
  // the multi engine: the shown type decides the text, so the program is sent for each
  for (const [e, key, n, rows] of [[0, 'm_noise', 4, [['m_nshape', 0x5b], ['m_nshift', 0x5c]]], [1, 'm_vpm', 16, [['m_vshape', 0x86], ['m_vshift', 0x87]]], [2, 'm_user', 1, [['m_ushape', 0x88], ['m_ushift', 0x89]]]]) for (let s = 0; s < n; s++) {
    const d = P.initProgram(); P.put(d, 'm_engine', e); P.put(d, key, s); await whole(d); await rest(1100); const a = [], b = [];
    for (const [k, id] of rows) { const p = K.shown(P.BY_KEY.get(k), d); if (!p.hidden) for (let v = 0; v < 1024; v += 93) { a.push(['knob', id, v]); b.push(formatParam(p, v)); } }
    (await text(a)).forEach((t, i) => assert.equal(norm(t[0]?.[1]), norm(b[i]), `${key} ${s}: ${a[i]}`));
  }
  const dd = P.initProgram(), fx = (k) => K.shown(P.BY_KEY.get(k), dd);
  for (const [kind, which, n] of [['delay', 1, 12], ['reverb', 2, 10]]) for (let s = 0; s < n; s++) { P.put(dd, 'dlrv', which); P.put(dd, kind, s); for (let v = 0; v < 1024; v += 93) { add(['fx', kind, s, 0, v / 1023], fx('dlrvtime').format(v)); add(['fx', kind, s, 1, v / 1023], formatParam(fx('dlrvdepth'), v)); add(['fx', kind, s, 2, v / 1023], fx('drywet').format(v + 1).replace(/^(Wet|Dry) /, '')); } }
  P.put(dd, 'subon', 1); await whole(dd); await rest(1100); // Edit Timbre has its other values with the sub timbre on
  const t = await text(ask), bad = mine.flatMap((x, i) => { const s = t[i].map((l) => l.join(' ')).join(' '), ok = x[0] === '*' ? norm(s).endsWith(norm(x.slice(1))) : norm(s) === norm(x); return ok ? [] : [`${ask[i]}: ${s} not ${x}`]; });
  assert.deepEqual(bad, []); assert.ok(ask.length > 1000, String(ask.length));
});

test('stores one place, opens by bank, names', opt, async () => {
  const rnd = K.dice(9), s = program.slots, d = K.randomize(program, P.initProgram('Stored one'), rnd, u.ctx), was = await u.edit(); await u.send(M.program(0, 106, P.initProgram('Next'))); await rest(1200); const near = await s.fetch(u.api, 1, 6);
  await u.send(s.store(1, 5, u.ctx, d)); await rest(1200); assert.equal(await s.stored(u.api, 1, 5, d), true); assert.deepEqual(K.differ(await u.edit(), was), []); assert.deepEqual(K.differ(await s.fetch(u.api, 1, 6), near), []);
  await u.send(M.program(0, 499, P.initProgram('Last (500)'))); await u.send(M.program(0, 0, P.initProgram('First'))); await rest(2200);
  for (const [b, i, name] of [[4, 99, 'Last (500)'], [1, 5, 'Stored one'], [0, 0, 'First']]) { await rest(1000); await u.send(s.recall(b, i, u.ctx)); await rest(1500); assert.equal(program.name(await u.edit()), name); }
  const x = P.initProgram(); program.nameField.set(x, 'Az 09 !#$%&\'"~'); await whole(x); assert.equal(program.name(await u.edit()), 'Az 09 !#$%&\'');
});

test('a run of stores as a file sends them', opt, async () => {
  const all = Array.from({ length: 40 }, (_, i) => [200 + i, P.initProgram(`Run ${i}`)]); for (const [n, d] of all) await u.send(M.program(0, n, d));
  await rest(3000); for (const [n, d] of all) assert.equal(program.name(await program.slots.fetch(u.api, Math.floor(n / 100), n % 100)), program.name(d));
});

test('live sets, global settings and tunings come back as sent', opt, async () => {
  const rnd = K.dice(3), l = K.randomize(liveset, P.initLiveSets(), rnd, u.ctx); await u.send(liveset.sendAll.build(l, u.ctx)); await rest(1200); assert.deepEqual(K.differ(await liveset.fetch(u.api), l), []);
  const was = await global.fetch(u.api), g = Uint8Array.from(was); for (const p of global.params) if (!/^(channel|route)$/.test(p.key)) writeShown(g, p, K.pick(p, g, rnd), u.ctx); g[16] = 0; if (!g[17]) g[17] = 5; g[19] = 1; g[26] = 1;
  await u.send(global.sendAll.build(g, u.ctx)); await rest(1200); assert.deepEqual(K.differ(await global.fetch(u.api), g), []);
  const d = P.initProgram(), p = P.BY_KEY.get('s_cutoff'); await whole(d); writeParam(d, p, 0); const out = program.sendParam(p, 0, d, u.ctx); assert.equal(out[0][0], 0xb0 | g[17]); await u.send(out); assert.deepEqual(K.differ(await u.edit(), d), [], 'the sub timbre on its new channel');
  await u.send(global.sendAll.build(was, u.ctx)); await rest(1200);
  for (const o of [scale, octave]) for (const n of [0, 5]) { o.target.set(n); const t = o.init(); for (const q of o.params) writeParam(t, q, K.pick(q, t, rnd)); await u.send(o.sendAll.build(t, u.ctx)); await rest(1200); assert.deepEqual(K.differ(await o.fetch(u.api), t), [], `${o.key} ${n}`); }
});

test('MIDI IN: requests are answered at MIDI OUT', opt, async () => {
  const a = await u.op({ op: 'din', data: K.hex(M.editReq(0)), quiet: 40 }), m = parse(K.un(a.din)); assert.ok(m?.good && m.kind === 'program'); assert.equal(a.usb, ''); assert.deepEqual(K.differ(m.data, await u.edit()), []);
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const d = Uint8Array.from(await program.fetch(u.api)), at = 4; d[at] = d[at] === 65 ? 66 : 65; // the name, after "PROG"
  await ignoresOthers({ write: M.edit(u.ctx, d), request: M.editReq(u.ctx), send: (m) => u.tx(m) });
});

test('user units: loaded, read back, put back; the unit refuses what the editor refuses; another header is ignored', opt, async () => {
  const u = await K.unit('prologue', def); try {
  const U = def._logue.UNITS, kept = [], o = { ask: () => true, keep: (x) => kept.push(x) }, g = { ...u.api.g, setBusy() {} };
  const raw = async (m, s, x) => (await u.tx(U.loadMessage(0, m, s, x), 200, true))[0]?.[6];
  const a = demoUnit(4, 'First', [['One', -100, 100, 1]], 700, 1), b = demoUnit(4, 'Second', [], 0x3000, 1), was = await u.edit();
  assert.deepEqual(await U.loadUnit(g, 0, 4, 3, a, o), { loaded: true, old: null }); assert.deepEqual(await U.loadUnit(g, 0, 4, 3, b, o), { loaded: true, old: a }); assert.deepEqual(kept, [a]); assert.deepEqual(await U.readUnit(g, 0, 4, 3), b);
  for (const [m, size] of [[1, 0x1800], [2, 0x3000], [3, 0x3000], [4, 0x8000]]) { const x = demoUnit(m, 'Full', [], size, 1); assert.equal(U.refused(x, m), null); assert.ok((await U.loadUnit(g, 0, m, 7, x, o)).loaded, `${m}`); }
  const edit = (e) => Object.assign(Uint8Array.from(a), e);
  for (const [m, x] of [[1, a], [4, edit({ 1: 4 })], [4, edit({ 1: 0 })], [4, edit({ 3: 2 })], [4, edit({ 4: 2 })], [4, edit({ 32: 7 })], [4, edit({ 0x3fd: 0x90 })], [1, demoUnit(1, 'M', [], 0x1801, 1)], [2, demoUnit(2, 'D', [], 0x3001, 1)], [4, edit({ 36: 100, 37: 0 })], [4, edit({ 36: 101 })], [4, edit({ 38: 3 })]]) { const got = await raw(m, 6, x); assert.ok(got > 0x24 && got <= 0x2f, `${m} ${got?.toString(16)}`); assert.equal(typeof U.refused(x, m), 'string'); if (got !== 0x2e) assert.equal(await U.readUnit(g, 0, 4, 6), null); }
  assert.ok(await U.readUnit(g, 0, 4, 6), 'a setting without a range is answered as an error, and stored all the same'); assert.deepEqual(K.differ(await u.edit(), was), [], 'the program is as it was');
  await ignoresOthers({ write: U.loadMessage(0, 4, 9, a), request: U.message(0, 0x19, 4, 9), send: (m) => u.tx(m, 200, m[1] === 0x42 && m[5] === 0x4b && m[4] === 1 && m[3] === 0 && m[2] === 0x30) });
  } finally { u.close(); }
});
