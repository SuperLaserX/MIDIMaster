// Korg prologue: the editor's messages, values and texts against the unit's own OS 2.10 (tools/korg/logue/prologue.py).
// Skips without the system file, the emulator or its Python module (all stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-prologue.js';
import { readParam, writeParam, writeShown, formatParam, paramRange } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/logue/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have('prologue') }, { P, M, parse } = def._logue, [program, liveset, global, scale, octave] = def.objects;
let u; before(async () => { if (!opt.skip) u = await K.unit('prologue', def); }); after(() => u?.close());
const whole = (d) => u.send(program.sendAll.build(d, u.ctx)), rest = (ms) => u.op({ op: 'run', ms });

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
