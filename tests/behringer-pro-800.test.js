// Behringer PRO-800: the published dumps and controller table, messages, old patch forms, the demo unit, stores, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { read, pack, unpack, modern, initPatch, PARAMS, PSIZE } from '../js/devices/defs/behringer-pro-800.js';
import gligli, { initPreset } from '../js/devices/defs/sequential-prophet-600-gligli.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const { M, controllers, low, everything } = def._test, ctx = { channel: 0, settings: {} }, [patch, system] = def.objects;
let seed = 9;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = () => { const d = initPatch(); for (const p of PARAMS) { const r = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : r.min + rnd(r.max - r.min + 1)); } return d; };

test('every byte of a patch once, all laid out', () => {
  const bits = new Uint8Array(PSIZE), groups = new Set(patch.layout.map((l) => l.group)), tabs = new Set(patch.sections.map((s) => s.key));
  for (const p of patch.params) {
    const n = p.key === 'p171' ? 2 : p.size || 1, m = p.bits ? ((1 << p.bits) - 1) << p.shift : 255;
    for (let i = 0; i < n; i++) { assert.equal(bits[p.offset + i] & m, 0, p.key); bits[p.offset + i] |= m; }
    assert.ok(groups.has(p.group) && tabs.has(p.section), p.key);
  }
  for (let i = 0; i < PSIZE; i++) assert.equal(bits[i], i >= 150 && i < 166 ? 0 : i === 66 ? 63 : 255, String(i));
});

const BOOK = 're/docs_found/Behringer/Pro-800/pro800syx-defros.md';
test('the published dumps: three forms of a patch, the settings', { skip: !fs.existsSync(BOOK) }, () => {
  const seen = {};
  for (const m of fs.readFileSync(BOOK, 'utf8').matchAll(/^F0 00 20 32 00 01 24 00 .*F7\**$/gm)) {
    const h = m[0].replace(/\*/g, '').split(/\s+/); if (h.some((x) => !/^[0-9A-F]{2}$/i.test(x)) || h[8] !== '78') continue;
    const raw = h.map((x) => parseInt(x, 16)), x = read(raw); assert.ok(x, h.slice(8, 11).join(' ')); assert.deepEqual([...pack(x.bytes)], raw.slice(11, -1));
    seen[x.kind === 'system' ? 'system' : x.bytes[4]] = x;
  }
  const name = (v) => patch.name(modern(seen[v].bytes));
  assert.deepEqual([name(0x6d), name(0x6e), name(0x6f)], ['basic', 'Meantone', 'Polysix F1A']);
  assert.deepEqual(modern(seen[0x6f].bytes), seen[0x6f].bytes); assert.equal(modern(seen[0x6e].bytes)[4], 0x6f);
  const d = seen[0x6f].bytes, v = (k) => readParam(d, PARAMS.find((p) => p.key === k)); assert.deepEqual([v('p57'), v('p60'), v('p64'), v('p66.2'), v('p66.3'), v('p171'), v('p169')], [1, 1, 1, 1, 0, 12, 1]);
  const s = (o) => readParam(seen.system.bytes, system.params.find((p) => p.offset === o)); assert.deepEqual([s(8), s(10), s(34), s(18), s(16), s(27), s(38), s(39)], [2, 2, 50, 3, 16, 1, 1, 1]); assert.ok(s(13) >= 500 && s(13) <= 4000);
  // the tuning examples: numbers near -0.247 for C# of the meantone scale
  const t = modern(seen[0x6e].bytes); assert.equal(readParam(t, PARAMS.find((p) => p.key === 't1')), -247); assert.equal(readParam(t, PARAMS.find((p) => p.key === 't0')), 0);
});

test('controllers are the ones of the table', { skip: !fs.existsSync(BOOK) }, () => {
  const rows = [...fs.readFileSync(BOOK, 'utf8').matchAll(/<tr.*?<\/tr>/gs)].map((r) => [...r[0].matchAll(/<td.*?<\/td>/gs)].map((c) => c[0].replace(/<[^>]+>/g, ' ').trim().replace(/\s+/g, ' '))).filter((r) => r.length > 6);
  const high = new Map(rows.filter((r) => /^MSB/.test(r[3])).map((r) => [r[2], Number(r[0])])); let n = 0;
  for (const r of rows.filter((x) => x[3] === 'LSB')) { const name = r[2].replace(/ \(PC800.*/, ''), at = [...high].find(([k]) => k === name)?.[1]; assert.equal(low(at), Number(r[0]), name); n++; assert.ok(PARAMS.some((p) => (p.where.cc ?? p.where.bend) === at), name); }
  assert.equal(n, 34);
  const steps = (cc) => PARAMS.find((p) => p.where.cc === cc).where.at.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  for (const cc of [57, 59, 60, 66, 67, 68, 69, 73, 78]) assert.equal(steps(cc), rows.find((r) => Number(r[0]) === cc)[6], String(cc));
});

test('each setting alone and the whole patch reach the demo unit; its controllers reach the page', () => {
  const unit = def.simulate(), want = random(), d = Uint8Array.from(unit.state.edit); let page = Uint8Array.from(d);
  const near = (a, b, why) => { for (const p of PARAMS) { if (!controllers(p, a, 0).length) continue; const x = readParam(a, p), y = readParam(b, p); assert.ok(p.size === 2 ? Math.abs(x - y) < 4 : x === y, `${why} ${p.key} ${x} ${y}`); } };
  for (const p of patch.params) { if (p.readOnly) continue; writeParam(d, p, readParam(want, p)); for (const m of p.send(0, ctx, d) || []) { unit.handle(m); page = patch.receive(Uint8Array.from(m), page, ctx) ?? page; } }
  near(d, unit.state.edit, 'unit'); near(d, page, 'page');
  const other = def.simulate(); for (const m of everything(want, 0)) other.handle(m); near(want, other.state.edit, 'send');
  assert.deepEqual(patch.params.find((p) => p.key === 'p19').send(0, ctx, initPatch()), [[0xb0, 15, 127], [0xb0, 87, 127]]);
  assert.equal(patch.params.find((p) => p.key === 'c2').send(0, ctx, d), null);
  // controller 80 alone is the clock divider, not the frequency
  assert.equal(patch.receive([0xb0, 80, 4], page, ctx), null); assert.equal(patch.receive([0xb1, 15, 4], page, ctx), null);
});

const many = (o) => (Array.isArray(o[0]) ? o : [o]);
const api = (unit) => { const put = [], said = []; return { put, said, ctx, g: { entry: { id: 'behringer-pro-800' }, host: { library: { put: async (x) => put.push(x) } }, client: { send: async (m) => unit.handle(m) }, emit() {} }, request: async (m, match, dec) => { const a = unit.handle(m).find((x) => match(x)); if (!a) throw new Error('no answer'); return dec(a); }, send: (o) => { for (const m of many(o)) unit.handle(m); }, confirm: async () => true, toast: (t) => said.push(t) }; };
test('reading the selected patch; stores with a copy, refused on an old OS', async () => {
  const unit = def.simulate(), a = api(unit), d = random(), m = patch.slots.store(3, 99, ctx, d), old = [...unit.state.mem[399]];
  for (const r of patch.slots.recall(2, 45, ctx)) unit.handle(r); assert.equal(patch.name(await patch.fetch(a)), patch.name(modern(read(unit.state.mem[245]).bytes)));
  assert.deepEqual(M.ask(510).slice(8), [0x77, 0x7e, 0x03, 0xf7]); assert.equal(m.length, 11 + 198 + 1); assert.deepEqual(read(m).bytes, d); assert.equal(read(m).n, 399);
  assert.equal(await def.beforeWrite(a, [m]), true); assert.deepEqual([...a.put[0].bytes], old); unit.handle(m); assert.equal(await patch.slots.stored(a, 3, 99, d), true);
  await patch.actions.find((x) => x.label === 'Put back').run(a); assert.deepEqual(unit.state.mem[399], old);
  for (const [os, ok] of [[[1, 2, 7], false], [[1, 3, 5], false], [[1, 3, 6], true], [[2, 0, 0], true]]) { unit.state.os = os; assert.equal(await def.beforeWrite(a, [m]), ok, String(os)); }
  assert.match(a.said.at(-1), /OS 1\.3\.5/);
});

test('refusals: settings, updates and tuning messages are not sent', () => {
  const H = [0xf0, 0, 0x20, 0x32, 0, 1, 0x24, 0];
  for (const x of [[0x0a, 0], [0x0b, 0], [0x38, 0, 0x11, 0], M.store(510, system.init()).slice(8, -1)]) assert.ok(def.skipOnSend([...H, ...x, 0xf7]), String(x));
  assert.equal(def.skipOnSend(M.store(0, initPatch())), null); assert.equal(def.skipOnSend(M.ask(510)), null);
  for (const p of system.params) assert.equal(p.send(0, ctx, system.init()), null);
  const b = Uint8Array.from({ length: 173 }, () => rnd(256)); assert.deepEqual(unpack(pack(b)), b); assert.ok(pack(b).every((x) => x < 128));
});

test('translator: exact on the same synth; the older firmware\'s presets and other sounds cross', () => {
  for (let i = 0; i < 20; i++) { const d = random(); assert.deepEqual(patch.fromCommon(JSON.parse(JSON.stringify(patch.toCommon(d))), initPatch()).data, d); }
  const G = gligli.objects.find((o) => o.toCommon), g = initPreset(), out = patch.fromCommon(G.toCommon(g), initPatch()).data; assert.deepEqual([out[55], out[68], out[70], out[73], out[20]], [1, 1, 1, 2, 0xff]);
  const c = { model: 1, kind: 'patch', name: 'Noisy', osc: [{ wave: 'saw' }, { wave: 'pulse', pulseWidth: 0.25, coarse: 7 }, { wave: 'noise', level: 0.5 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.25 }, voice: { mode: 'poly', bendUp: 24, bendDown: 24 } };
  const r = patch.fromCommon(c, initPatch()), back = patch.toCommon(r.data); assert.equal(patch.name(r.data), 'Noisy'); assert.deepEqual(back.osc.map((x) => x.wave), ['saw', 'pulse', 'noise']); assert.equal(back.voice.bendUp, 24); assert.ok(!JSON.stringify(r.report).includes('Prophet'));
  assert.equal(def.fullDump.length, 401);
});
