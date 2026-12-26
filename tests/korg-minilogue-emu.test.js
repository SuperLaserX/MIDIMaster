// Korg minilogue: the editor's messages, values and texts against the unit's own OS 2.01 (tools/korg/logue/machine.py).
// Skips without the system file, the emulator or its Python module (all stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-minilogue.js';
import { readParam, formatParam, paramRange } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/logue/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have('minilogue') }, { P, M } = def._logue, [program, global, scale, octave] = def.objects;
let u; before(async () => { if (!opt.skip) u = await K.unit('minilogue', def); }); after(() => u?.close());
const whole = async (d) => { await u.send(program.sendAll.build(d, u.ctx)); };

test('identity, version, and the unit\'s own data within what the pages offer', opt, async () => {
  const [id] = await u.tx([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(def.describeIdentity(id), 'Korg minilogue (OS 2.01)');
  for (const o of def.objects) { const d = await o.fetch(u.api); for (const p of o.params) { const v = K.shown(p, d), x = readParam(d, p); if (v.hidden) continue; assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= v.min && x <= v.max, `${o.key} ${p.key} ${x}`); } }
});

test('every setting changes the edit buffer as the page shows it; whole programs unchanged', opt, async () => {
  const d = P.initProgram(), rnd = K.dice(11), bad = []; await whole(d);
  for (const p of program.params) {
    const step = /^(Steps|Motion)$/.test(p.group); if (step && rnd(12)) continue;
    const v = K.pick(p, d, rnd); if (v !== null) bad.push(...(await K.change(u, def, p, v, d)));
  }
  for (const p of program.params.filter((x) => x.options && x.cc !== undefined)) for (const [v] of p.options) bad.push(...(await K.change(u, def, p, v, d)));
  assert.deepEqual(bad, []);
  for (let i = 0; i < 25; i++) { const x = K.randomize(program, P.initProgram(`Random ${i}`), rnd, u.ctx); await whole(x); assert.deepEqual(K.differ(await u.edit(), x), []); }
});

test('the texts are the unit\'s', opt, async () => {
  await u.op({ op: 'poke', at: 'globals', offset: 26, data: '02' }); // Parameter Disp All: the display names every knob
  const norm = (t) => String(t).toUpperCase().replace(/[\s+]/g, ''), ask = [], mine = [], raw = (d, p) => (p.key === 'bendup' ? d[66] & 15 : p.key === 'benddown' ? d[66] >> 4 : p.signed ? (d[p.offset] << 24) >> 24 : p.bias || p.set ? d[p.offset] : readParam(d, p));
  const pages = [[5, 1, ['assign', 'range', 'bendup', 'benddown']], [5, 2, ['lfobpm', 'lfokey', 'lfovoice']], [5, 3, ['porta', 'portamode', 'portabpm', 'ampvel', 'level']], [5, 4, ['scale', 'scalekey', 'tuning', 'transpose']], [6, 1, ['length', 'resolution', 'swing', 'gate']],
    [8, 0, ['tune', 'transpose']], [8, 1, ['knob', 'audio', 'local', 'velocity']], [8, 2, ['syncinunit', 'syncoutunit', 'syncinpol', 'syncoutpol']], [8, 3, ['channel', 'clock', 'route']], [8, 4, ['rxtransport', 'rxprog', 'rxcc', 'rxbend', 'txprog', 'txcc', 'txbend']], [8, 5, ['disp', 'brightness', 'off', 'scope']]];
  for (const [page, n, keys] of pages) keys.forEach((k, i) => {
    const p = (page === 8 ? P.GLOBAL_BY : P.BY_KEY).get(k), { min, max } = p.options ? {} : paramRange(p), d = page === 8 ? P.initGlobal() : P.initProgram();
    for (const v of p.options ? p.options.map(([x]) => x) : [min, min + 1, (min + max) >> 1, max - 1, max]) { if (p.set) p.set(d, v); else P.write(d, p, v); ask.push(['menu', page, n, i, raw(d, p)]); mine.push(p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v)); }
  });
  const KNOBS = { resonance: 0, cutoff: 2, noise: 3, v2eg: 5, xmod: 6, v2pitch: 7, v2shape: 8, v1pitch: 9, v1shape: 11, egint: 0x19, lforate: 0x17 };
  for (const [k, n] of Object.entries(KNOBS)) for (let v = 0; v < 1024; v += 31) { ask.push(['knob', n, v]); mine.push(`*${formatParam(P.BY_KEY.get(k), v)}`); }
  for (let m = 0; m < 8; m++) for (let v = 0; v < 1024; v += 33) { const d = P.initProgram(); P.put(d, 'mode', m); const x = K.shown(P.BY_KEY.get('depth'), d); ask.push(['depth', m, v]); mine.push(m === 4 ? x.format(v) : `*${x.format(v).replace(' Ct', 'C')}`); }
  const t = await u.text(ask), bad = mine.flatMap((x, i) => { const s = t[i].join(' '), ok = x[0] === '*' ? norm(s).endsWith(norm(x.slice(1))) : norm(s) === norm(x); return ok ? [] : [`${ask[i]}: ${s} not ${x}`]; });
  assert.deepEqual(bad, []); assert.ok(ask.length > 700, String(ask.length));
});

test('stores one place, opens by bank, names', opt, async () => {
  const rnd = K.dice(9), s = program.slots, d = K.randomize(program, P.initProgram('Stored one'), rnd, u.ctx), was = await u.edit(); await u.send(M.program(0, 106, P.initProgram('Next'))); const near = await s.fetch(u.api, 1, 6);
  await u.send(s.store(1, 5, u.ctx, d)); assert.equal(await s.stored(u.api, 1, 5, d), true); assert.deepEqual(K.differ(await u.edit(), was), []);
  assert.deepEqual(K.differ(await s.fetch(u.api, 1, 6), near), []);
  await u.send(M.program(0, 199, P.initProgram('Last (200)'))); await u.send(M.program(0, 0, P.initProgram('First')));
  for (const [b, i, name] of [[1, 99, 'Last (200)'], [1, 5, 'Stored one'], [0, 0, 'First']]) { await u.send(s.recall(b, i, u.ctx)); await u.op({ op: 'run', ms: 3000 }); assert.equal(P.nameAt(await u.edit()), name); }
  const x = P.initProgram(); program.nameField.set(x, 'Az 09 !#$%&\'"~'); await whole(x); assert.equal(P.nameAt(await u.edit()), 'Az 09 !#$%&\'');
});

test('a step button switches a step as the page does', opt, async () => {
  const d = P.initProgram(); for (const s of [0, 3]) P.put(d, `s${s}n0`, 60 + s); await whole(d);
  for (const [at, data] of [['buttons', '02'], ['stepedit', '01']]) await u.op({ op: 'poke', at, offset: 0, data }); // the buttons switch steps
  await u.op({ op: 'press', button: 0 }); await u.op({ op: 'press', button: 8 }); // step 1 has a note, step 2 has none
  P.put(d, 's0on', 0); assert.deepEqual(K.differ(await u.edit(), d), []);
  await u.op({ op: 'press', button: 0 }); P.put(d, 's0on', 1); assert.deepEqual(K.differ(await u.edit(), d), []);
});

test('global settings and tunings are taken and stored', opt, async () => {
  const rnd = K.dice(21), was = await global.fetch(u.api), d = K.randomize(global, Uint8Array.from(was), rnd, u.ctx); P.write(d, P.GLOBAL_BY.get('channel'), 0);
  await u.send(global.sendAll.build(d, u.ctx)); assert.deepEqual(K.differ(await global.fetch(u.api), d), []);
  await u.send(global.sendAll.build(was, u.ctx));
  for (const o of [scale, octave]) { o.target.set(3); const x = K.randomize(o, o.init(), rnd, u.ctx); await u.send(o.sendAll.build(x, u.ctx)); assert.deepEqual(K.differ(await o.fetch(u.api), x), []); o.target.set(0); assert.deepEqual(K.differ(await o.fetch(u.api), o.init()), []); }
});

test('what the panel sends is followed', opt, async () => {
  const d = P.initProgram(); await whole(d);
  for (const n of [5, 40, 99, 127]) { await u.send([0xb0, 43, n]); const got = await u.edit(), mine = program.receive([0xb0, 43, n], d, u.ctx) ?? d; assert.equal(readParam(mine, P.BY_KEY.get('cutoff')) >> 3, readParam(got, P.BY_KEY.get('cutoff')) >> 3); }
});

test('MIDI IN takes everything; nothing goes out of MIDI OUT', opt, async () => {
  const d = P.initProgram('From DIN'), a = await u.op({ op: 'din', data: K.hex(program.sendAll.build(d, u.ctx)[0]) }); assert.equal(a.din, '');
  assert.equal(P.nameAt(await u.edit()), 'From DIN');
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const d = Uint8Array.from(await program.fetch(u.api)), at = 4; d[at] = d[at] === 65 ? 66 : 65; // the name, after "PROG"
  await ignoresOthers({ write: M.edit(u.ctx, d), request: M.editReq(u.ctx), send: (m) => u.tx(m) });
});
