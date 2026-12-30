// Elektron SidStation: the manual's list of settings, patches both ways, only listed values go out, the demo unit, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { PARAMS, SIZE, DESTS, placeOf, dump, read, initPatch, playNow } from '../js/devices/defs/elektron-sidstation.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const [page] = def.objects, ctx = { channel: 0 }, { listed } = def._test;
let seed = 7;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const roll = (d, p) => { const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p; if (q.hidden) return; const r = paramRange(q); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : r.min + rnd(r.max - r.min + 1)); };
/** A random patch; what follows the end of a table is empty, as in a patch that was read. */
const random = () => { const d = initPatch(); for (const p of page.params) roll(d, p); return read(dump(d)); };
const same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b));

const BOOK = 're/docs_found/Elektron/SidStation/manual-pages-1-45.txt';
test('every setting of the manual has a control with its place, mask and shift', { skip: !fs.existsSync(BOOK) }, () => {
  const all = fs.readFileSync(BOOK, 'latin1'), list = all.slice(all.indexOf('Direct Program sequences:'), all.indexOf('Table Direct Program Details'));
  let n = 0;
  for (const m of list.matchAll(/^ (0[0-4]) ([0-9a-f]{2}) ([0-9a-f]{2}) (0[0-9]) %/gm)) {
    const [hi, lo, mask, shift] = m.slice(1).map((x) => parseInt(x, 16)), place = (hi << 7) | lo;
    if (place < 10) continue;
    assert.ok(page.params.some((p) => !p.row && placeOf(p.offset) === place && (p.wire ? (1 << p.wire) - 1 === mask : (p.shift ?? 0) === shift && (p.bits === undefined || ((1 << p.bits) - 1) === mask))), m[0]); n++;
  }
  assert.ok(n > 150, String(n)); assert.equal(DESTS.length, 82);
  const cc = [...all.matchAll(/^ (\d+) \| .+? \| +\| x \|/gm)].map((m) => Number(m[1])).filter((c) => c >= 24); assert.equal(cc.length, 82); // one name for each controller
});

test('one place for each bit; a patch goes out and comes back', () => {
  const bits = new Uint8Array(SIZE);
  for (const p of page.params.filter((x) => !x.row)) { const m = p.bits ? ((1 << p.bits) - 1) << (p.shift ?? 0) : 255; assert.equal(bits[p.offset] & m, 0, p.key); bits[p.offset] |= m; }
  for (let i = 0; i < 40; i++) { const d = random(), m = dump(d); same(read(m), d); assert.ok(m.slice(1, -1).every((x) => x < 128)); assert.equal((m[8] << 7) | m[9], 10 + (m.length - 36 - 10) / 2 + 0); }
  assert.equal(read(dump(initPatch()).slice(0, -9)), null); assert.equal(def.recognise([0xf0, 0, 0x20, 0x3c, 2, 0, 2, 0, 0xf7]), false);
});

test('the example of the manual: a table of four steps', () => {
  const d = initPatch(), unit = def.simulate(), at = 143, rows = [0x80, 0x2d, 0x24, 0xc3, 0xff, 0xff];
  d.set(rows, at); const sent = page.params.filter((p) => p.row?.t === 0 && p.row.r < 3 && p.key.endsWith('.w')).flatMap((p) => p.send(0, ctx, d));
  const want = ['01 76 0f 04 08', '01 76 0f 00 00', '01 77 0f 04 02', '01 77 0f 00 0d', '01 78 0f 04 02', '01 78 0f 00 04', '01 79 0f 04 0c', '01 79 0f 00 03', '01 7a 0f 04 0f', '01 7a 0f 00 0f', '01 7b 0f 04 0f', '01 7b 0f 00 0f'];
  const hex = sent.map((m) => m.slice(7, 12).map((x) => x.toString(16).padStart(2, '0')).join(' ')); for (const w of want) assert.ok(hex.includes(w), w);
  for (const m of sent) unit.handle(m); same(unit.state.page().slice(at, at + 6), rows);
  const get = (k) => readParam(d, page.params.find((p) => p.key === k)); assert.deepEqual([get('t1.0.w'), get('t1.0.m'), get('t1.0.n'), get('t1.1.x'), get('t1.1.y'), get('t1.1.m'), get('t1.1.n'), get('t1.2.w')], [8, 0, 45, 1, 0, 3, 3, 15]);
});

test('a loop only goes back, and only listed values leave', () => {
  const d = initPatch(); d.set([0x20, 0xc0, 0xfe, 5], 143); assert.equal(read(dump(d))[145], 0xff); assert.ok(page.params.find((p) => p.key === 't1.1.w').send(0, ctx, d).every((m) => m[7] !== 0xfe));
  const w = page.params.find((p) => p.key === 't1.0.w'); assert.ok(!w.options.some(([v]) => v === 14));
  for (let i = 0; i < 40; i++) for (const m of playNow(random(), ctx)) assert.ok(m[0] === 0xb0 || listed(m) || (((m[7] << 7) | m[8]) >= 246 && m[9] === 15));
  const bad = initPatch(); bad[36 + 15] = 0x30; bad[10] = 90; bad[99] = 7; for (const k of ['osc1.wave', 'dc1', 'lfo1.type', 'speed', 'dc1.a']) assert.equal(page.params.find((p) => p.key === k).send(0, ctx, bad), null, k);
  const init = [0xf0, 0, 0x20, 0x3c, 1, 0]; assert.ok(def.skipOnSend([...init, 1, 0x45, 0xf7])); assert.ok(def.skipOnSend([...init, 3, 0xf7])); assert.ok(def.skipOnSend([...init, 4, 0, 23, 127, 0, 1, 0xf7])); assert.equal(def.skipOnSend([...init, 4, 0, 26, 127, 0, 1, 0xf7]), null); assert.equal(def.skipOnSend(dump(d)), null);
});

test('the demo unit follows each setting; a store takes a free place', async () => {
  const unit = def.simulate(), d = random(), at = new Set(page.params.filter((p) => p.live === false).map((p) => p.offset));
  for (const m of playNow(d, ctx)) unit.handle(m);
  const got = unit.state.page(); for (let i = 0; i < 143; i++) if (!at.has(i) && i !== 23 && !PARAMS.some((p) => p.liveMax && p.offset === i)) assert.equal(got[i], d[i], String(i));
  for (let i = 0; i < 60; i++) { const p = PARAMS[rnd(PARAMS.length)]; roll(d, p); for (const m of p.live === false ? [] : page.params.find((x) => x.key === p.key).send(0, ctx, d) ?? []) unit.handle(m); if (p.live !== false && !p.liveMax) assert.equal(readParam(unit.state.page(), p), readParam(d, p), p.key); }
  const before = unit.state.places.map((x) => x && Array.from(x)), api = { data: d, ctx, confirm: async () => true, toast() {}, g: { client: { send: async (m) => unit.handle(m) } } };
  await page.actions[0].run(api); assert.deepEqual(unit.state.places.slice(0, 8).map((x) => Array.from(x)), before.slice(0, 8)); same(unit.state.places[8], read(dump(d))); assert.equal(unit.state.cleared, 0);
  same(page.receive(unit.state.dump()[0]), read(unit.state.dump()[0]));
});

test('knob limits: the lower one stays the lower one, in either order', () => {
  const p = (k) => page.params.find((x) => x.key === k), d = initPatch(); assert.equal(p('dc1.a').dynamic(d).label, 'Lowest value'); assert.equal(p('dc1.a').dynamic(d).max, 126);
  d[11] = 100; d[12] = 20; assert.equal(p('dc1.a').dynamic(d).label, 'Highest value'); assert.equal(p('dc1.a').dynamic(d).min, 21); assert.equal(p('dc1.b').dynamic(d).max, 99);
});

test('translator: exact on the same unit, close from others', () => {
  for (let i = 0; i < 20; i++) { const d = random(); same(page.fromCommon(JSON.parse(JSON.stringify(page.toCommon(d))), initPatch()).data, d); }
  const r = page.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'square', coarse: 12, fine: 25, pulseWidth: 0.25 }, { wave: 'noise' }], filter: { type: 'hpf', cutoff: 0.5, resonance: 1, envDepth: -0.5 }, amp: { env: { attack: 0, decay: 0.4, sustain: 1, release: 0.2 } } }, initPatch()).data, g = (k) => readParam(r, PARAMS.find((p) => p.key === k));
  assert.deepEqual([page.name(r), g('osc1.wave'), g('osc1.trans'), g('osc1.detune'), g('osc1.pw'), g('osc2.wave'), g('osc3.on'), g('ftype'), g('reso'), g('finv'), g('osc1.s')], ['Lead', 4, 12, 16, 32, 8, 0, 4, 15, 1, 15]);
});
