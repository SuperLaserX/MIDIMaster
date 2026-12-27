// The NTS-1 editor against the unit's own MIDI receiver (1.20) in an emulator: tools/korg/nts1/machine.py.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';

import { unpack } from '../js/devices/defs/korg-ms2000.js';
import * as D from '../js/devices/defs/korg-nts1-data.js';
import * as U from '../js/devices/defs/korg-nts1-units.js';
import { demoUnit, simulate } from '../js/devices/defs/korg-nts1-sim.js';
import { volcaUnit, hex, unhex, dice } from './helpers/korg-volca-unit.js';

const skip = fs.existsSync(new URL('../re/korg/nts1/gh/nts1.bin', import.meta.url)) ? false : 'no image of the NTS-1 here';
const unit = skip ? null : volcaUnit('nts1', 'nts1'); after(() => unit?.end());
const split = (b) => { const l = []; let at = 0; b.forEach((v, i) => { if (v === 0xf7) { l.push(b.slice(at, i + 1)); at = i + 1; } }); return l; };
const said = async (m) => split(unhex((await unit.ask({ send: hex(m) })).said));
const settings = {}, sent = [], g = { client: { request: async (q, o) => { sent.push(q); for (const raw of await said(q)) if (o.match(null, raw)) return { raw }; throw new Error('no answer'); } }, host: { device: { value: settings, update: (x) => Object.assign(settings, x) } } }, ctx = { channel: 0, settings };
const put = (m, s, u) => unit.ask({ unit: [m, s, u ? hex([...le(u.length), ...le(U.crc32(u)), ...u]) : ''] }), le = (v) => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
// where its list keeps the value of each setting (16 bits each), by its own numbers
const PLACE = { osc: 0, shape: 1, alt: 2, lfoRate: 3, lfoDepth: 4, filter: 30, cutoff: 31, peak: 32, sweepDepth: 34, sweepRate: 33, eg: 24, attack: 25, release: 26, tremRate: 27, tremDepth: 28, mod: 36, modTime: 37, modDepth: 38, delay: 42, delayTime: 43, delayDepth: 44, delayMix: 46, reverb: 48, reverbTime: 49, reverbDepth: 50, reverbMix: 52, arp: 54, chord: 55, steps: 56 };
const u16 = (b, i) => b[2 * i] | b[2 * i + 1] << 8;

test('the slots, names and whole units as the unit sends them', { skip }, async () => {
  for (const [k, u] of simulate().state.units) await put(...k.split('.').map(Number), u);
  // the check sum it sends is not compared: hardware makes it, and on a real unit it is not that of the content
  const plain = (m) => { if (m[6] !== 0x4a || m.length < 20) return hex(m); const d = unpack(m.slice(10, -1)); d.fill(0, 4, 8); return hex(m.slice(0, 10)) + hex(d); };
  const mine = simulate(), same = async (q) => assert.deepEqual((await said(q)).map(plain), (mine.handle(q) ?? []).map(plain), hex(q));
  for (const [m, n] of [[1, 16], [2, 8], [3, 8], [4, 16]]) for (let s = 0; s < n; s++) { await same(U.message(0, 0x19, m, s)); await same(U.message(0, 0x1a, m, s)); } await same(U.message(0, 0x17));
  const found = await U.readNames(g, 0); assert.deepEqual(Object.entries(found).map(([k, l]) => [k, Object.keys(l)]), [['osc', ['0', '2']], ['mod', ['0']], ['delay', ['1']], ['reverb', ['0']]]);
  const r = dice(5), big = demoUnit(4, 'Big', [['A', 0, 100, 0]], 0x5000); for (let i = 0x400; i < big.length; i++) big[i] = r(256); await put(4, 15, big); assert.deepEqual(await U.readUnit(g, 0, 4, 15), big); await put(4, 15, null);
});
test('every value of every control change lands where the editor says', { skip }, async () => {
  assert.equal(new Set(Object.values(PLACE)).size, Object.keys(PLACE).length); let n = 0;
  for (const p of D.PARAMS.filter((x) => x.key in PLACE)) {
    for (let v = 0; v < 128; v += p.options ? 1 : 9) { const r = await unit.ask({ send: hex([0xb0, p.cc, v]), get: ['values'] }), got = u16(unhex(r.values), PLACE[p.key]); let want = v === 127 ? 1023 : v * 8; if (p.options) { const x = D.fromCC(p, v, ctx), l = p.kind ? Object.keys(settings.logueUnits[p.kind]).map(Number) : []; want = p.kind && x >= p.own ? p.own + l.indexOf(x - p.own) : x; } assert.equal(got, want, `${p.key} ${v}`); n++; }
    if (p.options) for (const [x] of p.dynamic ? p.dynamic(D.initSound(), ctx).options : p.options) assert.equal(D.fromCC(p, D.toCC(p, x, ctx), ctx), x);
  }
  assert.ok(n > 1000, String(n));
  // a user oscillator selected: its six settings have control changes in the table, and the unit takes none of them
  await unit.ask({ send: hex([0xb0, 53, D.toCC(D.PARAMS[0], D.OSCS.length, ctx)]) });
  for (let i = 0; i < 6; i++) { const { values } = await unit.ask({ get: ['values'] }); assert.equal((await unit.ask({ send: hex([0xb0, 102 + i, 40 + i]), get: ['values'] })).values, values); }
});
test('the texts of the knobs are those of its display', { skip }, async () => {
  const num = (t) => Number(/-?\d+(\.\d+)?/.exec(t.replace(/^([PSUDw]) */, ''))?.[0] ?? 0); let n = 0;
  for (const key of ['lfoRate', 'lfoDepth', 'tremRate', 'tremDepth', 'sweepRate', 'sweepDepth', 'delayMix', 'reverbMix']) {
    const p = D.PARAMS[D.AT[key]], { text } = await unit.ask({ show: [key, ...D.upTo(128).map((v) => (v === 127 ? 1023 : 8 * v))] });
    text.forEach((t, v) => { const mine = p.format(v), letter = { P: 'Pitch', S: 'Shape', U: 'Up', w: 'Wet', D: key.endsWith('Mix') ? 'Dry' : 'Down' }[t[0]]; assert.equal(num(t.replace(/^F */, '')), Number(/[\d.]+/.exec(mine)?.[0] ?? 0), `${key} ${v}: ${t} / ${mine}`); if (letter && !/^trem/.test(key)) assert.ok(mine.startsWith(letter), `${key} ${v}: ${t} / ${mine}`); n++; });
  }
  assert.equal(n, 1024);
});
test('loading: what the unit refuses the editor refuses first', { skip }, async () => {
  const good = demoUnit(4, 'New', [['One', -100, 100, 1]], 700), edit = (o, u = good) => Object.assign(Uint8Array.from(u), o), load = async (m, s, u) => (await said(U.loadMessage(0, m, s, u)))[0]?.[6];
  assert.equal(await load(4, 3, good), 0x23); assert.deepEqual(await U.readUnit(g, 0, 4, 3), good);
  for (const [m, u] of [[1, good], [4, edit({ 1: 4 })], [4, edit({ 1: 0 })], [4, edit({ 3: 2 })], [4, edit({ 4: 2 })], [4, edit({ 32: 7 })], [4, edit({ 36: 100, 37: 0 })], [4, edit({ 36: 101 })], [4, edit({ 38: 3 })], [4, edit({ 0x3fd: 0x90 })], [1, demoUnit(1, 'M', [], 0x1801)], [2, demoUnit(2, 'D', [], 0x3001)]]) { const a = await load(m, 6, u); assert.ok(a > 0x24, `${a?.toString(16)}`); assert.equal(typeof U.refused(u, m), 'string'); }
  for (const [m, size] of [[1, 0x1800], [2, 0x3000], [3, 0x3000], [4, 0x8000]]) { const u = demoUnit(m, 'Full', [], m === 4 ? 0x8000 : m === 1 ? 0x1800 : size); assert.equal(U.refused(u, m), null); assert.equal(await load(m, 7, u), 0x23); assert.deepEqual(await U.readUnit(g, 0, m, 7), u); }
  assert.ok(await load(4, 16, good) > 0x24); assert.ok(await load(2, 8, demoUnit(2, 'D')) > 0x24);
});
test('loading: the whole way with the old unit kept', { skip }, async () => {
  const u = demoUnit(4, 'Next', [], 3000), kept = [], old = await U.readUnit(g, 0, 4, 3), r = await U.loadUnit(g, 0, 4, 3, u, { ask: () => true, keep: (x) => kept.push(x) }); assert.ok(r.loaded); assert.deepEqual(kept, [old]); assert.deepEqual(await U.readUnit(g, 0, 4, 3), u);
});

test('another maker, model or channel in the header is ignored: loading', { skip }, async () => {
  const u = demoUnit(4, 'Other', [['A', 0, 100, 0]], 0x400); await put(4, 15, null);
  await ignoresOthers({ write: U.loadMessage(0, 4, 15, u), request: U.message(0, 0x19, 4, 15), send: said }); await put(4, 15, null);
});
