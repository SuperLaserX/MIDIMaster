// The RA-50 editor against the unit's own OS in an emulator: the arranger (tools/roland/ra/ra50.mjs, 1.02) with its CM-32L board behind it
// (tools/roland/la/machine.mjs, 1.00). Skipped without the images in re/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { writeParam } from '../js/core/model/memmap.js';
import { rq1, dt1, parseDt1, intToAddr } from '../js/core/midi/roland.js';
import { AT, MODEL, TONE } from '../js/devices/defs/roland-la-common.js';
import def, { initSetup } from '../js/devices/defs/roland-ra50.js';
import { MT_A, MT_B, MT_R, CM_R } from '../js/devices/defs/roland-la-fw.js';
import { wrongHeaders } from './helpers/roland-header.js';

const BOARD = new URL('../re/firmware/roland_ra50/roland_ra50_cm32l_v100.BIN', import.meta.url), ROM = new URL('../re/roland/ra/ra50.bin', import.meta.url);
const skip = { skip: !(existsSync(BOARD) && existsSync(ROM)) && 'the RA-50 images are missing' };
const T = def._test, obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); assert.equal(a.length, b.length, msg); };
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (o) => { const d = o.init(); for (const p of o.params) if (p.label !== 'Partial Reserve') writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const GAP = 80000; // the editor's 40 ms
const real = (l) => l.filter((x) => x < 0xf8);

const arranger = async () => { const { powered } = await import('../tools/roland/ra/ra50.mjs'); return powered(); };
async function unit() {
  const { LaMachine } = await import('../tools/roland/la/machine.mjs');
  const ra = await arranger(), la = new LaMachine({ kind: 'mt32', rom: readFileSync(BOARD) }).boot(1600);
  const pass = (quiet = 40) => { const b = real(ra.out[0]); ra.out = [[], []]; if (b.length) la.midi([b], { quiet }); };
  pass(300);
  const read = (a, n) => { const out = []; for (const x of la.midi([Array.from(rq1(MODEL, 0x10, intToAddr(a, 3), n))], { quiet: 250 })) { const p = parseDt1(Uint8Array.from(x), MODEL, 3); if (p) out.push(...p.data); } assert.equal(out.length, n); return Uint8Array.from(out); };
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: { patch: new Map() }, settings: {} }; T.copyOf(ctx);
  const push = (out, wait = 2e5) => { for (const m of list(out)) { ra.midi(0, Array.from(m), GAP); T.copyOf(ctx).handle(Uint8Array.from(m)); } ra.run(wait); pass(); assert.equal(ra.lost, 0); };
  return { ra, la, read, ctx, push };
}
function equal(read, ctx, what) {
  const c = T.copyOf(ctx);
  same(c.get(AT.system, 23), read(AT.system, 23), `${what}: system`);
  for (let p = 0; p < 8; p++) same(c.get(AT.parts + p * 16, 12), read(AT.parts + p * 16, 12), `${what}: part ${p + 1}`);
  same(c.get(AT.rhythmPart + 8, 1), read(AT.rhythmPart + 8, 1), `${what}: rhythm part`);
  same(c.get(AT.rhythm, 340), read(AT.rhythm, 340), `${what}: rhythm setup`);
  same(c.get(AT.timbres, 1024), read(AT.timbres, 1024), `${what}: patches`);
  for (let i = 0; i < 64; i++) same(c.get(AT.tones + i * 256, TONE), read(AT.tones + i * 256, TONE), `${what}: tone i${i + 1}`);
  let known = 0;
  for (let p = 0; p < 8; p++) if (c.known(p)) { known++; same(c.get(AT.tone + p * TONE, TONE), read(AT.tone + p * TONE, TONE), `${what}: tone of part ${p + 1}`); }
  return known;
}

test('switched on: the pages show what the sound board holds; its tone names', skip, async () => {
  const { read, la, ctx } = await unit();
  equal(read, ctx, 'power on');
  const names = [MT_A.map((n) => (n === 'Honkytonk' ? 'HonkyTonk' : n)), MT_B, [], [...MT_R, ...CM_R]], text = () => String.fromCharCode(...read(AT.tone, 10)).trimEnd();
  for (const g of [0, 1, 3]) for (let i = 0; i < names[g].length; i++) { la.midi([Array.from(T.writeSetup({ deviceId: 0x10 }, T.initSetup())[0])].slice(1), {}); la.midi([[0xf0, 0x41, 0x10, 0x16, 0x12, 3, 0, 0, g, i, (128 - ((3 + g + i) & 127)) & 127, 0xf7]], { quiet: 40 }); assert.equal(text(), names[g][i].trimEnd(), `${g}/${i}`); }
});

test('sounds through the arranger: stores, whole pages, program changes; Send everything after a power cycle', skip, async () => {
  const { read, ctx, push } = await unit(), tone = obj('patch'), timbre = obj('timbre'), parts = obj('performance');
  const setup = random(parts); setup.set([1, 2, 3, 4, 5, 6, 7, 0, 4], 13); for (let p = 0; p < 9; p++) setup[22 + p] = p + 1;
  for (const i of [0, 5, 63]) push(tone.slots.store(0, i, ctx, tone.nameField.set(random(tone), `Slot ${i}`)));
  for (const i of [0, 64, 127]) push(timbre.slots.store(0, i, ctx, random(timbre)));
  push(obj('rhythm').sendAll.build(random(obj('rhythm')), ctx)); push(parts.sendAll.build(setup, ctx)); push(obj('system').sendAll.build(Uint8Array.from([12, 77]), ctx));
  equal(read, ctx, 'stores and whole pages');
  T.target.part = 3; push(tone.sendAll.build(random(tone), ctx)); T.target.part = 0;
  for (const b of [[0xc1, 0], [0xc2, 64], [0xc3, 127], [0xc4, 5], [0xb3, 7, 99], [0xb9, 7, 30], [0xb1, 10, 3]]) push([b], 1e6);
  equal(read, ctx, 'channel messages');
  const other = await unit(), all = T.everything(ctx);
  other.push(all); equal(other.read, ctx, 'Send everything');
});

test('MIDI setup: read as the unit sends it, every switch does what the page says', skip, async () => {
  const ra = await arranger(), o = obj('midi');
  const ask = (r) => { ra.out = [[], []]; ra.midi(0, Array.from(r.bytes()), 3e6); return Uint8Array.from(real(ra.out[0])); };
  const get = () => { const raw = ask(def.requests[0]); assert.ok(def.requests[0].accept(raw)); return o.fromSyx([raw]); };
  const push = (out) => { for (const m of list(out)) ra.midi(0, Array.from(m), GAP); ra.run(4e6); ra.out = [[], []]; };
  assert.deepEqual(get(), initSetup(), 'the factory setup');
  const d = random(o); push(o.sendAll.build(d)); same(get().slice(0, 33), d.slice(0, 33), 'all parts at once');
  same([0, 1, 2].map((w) => ra.mem[0x3b0b + 16 * w]), [0, 1, 2].map((w) => (d[33 + w] & 15) | ((d[33 + w] & 0x70) << 1)), 'Rx 2, which it does not send');
  // it keeps them when it is switched off
  const { RA50 } = await import('../tools/roland/ra/ra50.mjs'), later = new RA50({ ram: ra.mem.slice() }).run(2e7);
  const row = (m, w) => Array.from(m.mem.slice(0x3b00 + 16 * w, 0x3b0c + 16 * w));
  same(row(later, 0), row(ra, 0), 'Receive after a power cycle'); same(row(later, 2), row(ra, 2), 'Expansion'); same(row(later, 1).slice(0, 3), row(ra, 1).slice(0, 3), 'Transmit, arranger parts');
  assert.notDeepEqual(row(later, 1).slice(3), row(ra, 1).slice(3), 'Transmit of the sound parts goes back');
  // Bass alone: note, program change and controller at both outputs
  const off = initSetup().map((v, i) => (i >= 18 && i < 21 ? v : 0x0f)), p = (l) => o.params.find((x) => x.section === 'g6' && x.label === l);
  const base = Uint8Array.from(off); base.set([0x7c, 0x7b, 0x7d], 18);
  const what = (e) => { push(o.sendAll.build(e)); return [0, 1].map((port) => [[0x9c, 60, 99], [0xcc, 5], [0xbc, 1, 33]].map((m) => { ra.out = [[], []]; ra.midi(0, m, 8e5); return real(ra.out[port])[0] ?? null; })); };
  assert.deepEqual(what(base), [[0x9b, 0xcb, 0xbb], [0x9d, 0xcd, 0xbd]]);
  const cases = [['Receive', 'Program Change', [[0x9b, null, 0xbb], [0x9d, null, 0xbd]]], ['Receive', 'Control Change', [[0x9b, 0xcb, null], [0x9d, 0xcd, null]]], ['Receive', 'Switch', [[null, null, null], [null, null, null]]],
    ['Transmit', 'Program Change', [[0x9b, null, 0xbb], [0x9d, 0xcd, 0xbd]]], ['Transmit', 'Control Change', [[0x9b, 0xcb, null], [0x9d, 0xcd, 0xbd]]], ['Transmit', 'Switch', [[null, null, null], [0x9d, 0xcd, 0xbd]]],
    ['Expansion', 'Program Change', [[0x9b, 0xcb, 0xbb], [0x9d, null, 0xbd]]], ['Expansion', 'Control Change', [[0x9b, 0xcb, 0xbb], [0x9d, 0xcd, null]]], ['Expansion', 'Switch', [[0x9b, 0xcb, 0xbb], [null, null, null]]]];
  for (const [way, sw, want] of cases) { const e = Uint8Array.from(base); writeParam(e, p(`${way} ${sw}`), 0); assert.deepEqual(what(e), want, `${way} ${sw} off`); }
});

test('program change maps: written one by one, read back, and used at the expansion output', skip, async () => {
  const ra = await arranger(), o = obj('map'), d = o.init().map(() => rnd(128));
  for (const m of o.sendAll.build(d)) ra.midi(0, Array.from(m), GAP);
  assert.equal(ra.lost, 0); ra.run(2e6);
  const got = []; for (const r of def.requests.slice(1)) { ra.out = [[], []]; ra.midi(0, Array.from(r.bytes()), 3e6); const raw = Uint8Array.from(real(ra.out[0])); assert.ok(r.accept(raw), r.label); got.push(raw); }
  assert.deepEqual(o.fromSyx(got), d);
  const s = initSetup(); for (let i = 0; i < 12; i++) s[i * 3 + 2] = i < 3 ? 0x0f : (s[i * 3 + 2] & 15) | 0x70; for (const i of [0, 1]) s[i * 3] = 0x0f;
  for (const m of obj('midi').sendAll.build(s)) ra.midi(0, Array.from(m), GAP); ra.run(4e6);
  [3, 2, 1, 4, 5, 6].forEach((ch, i) => { for (const n of [0, 77]) { ra.out = [[], []]; ra.midi(0, [0xc0 | ch, n], 1e6); assert.deepEqual(real(ra.out[1]).slice(0, 2), [0xc0 | ch, d[i * 128 + n]], `map ${i}, tone ${n + 1}`); } });
  // several bytes in one message: the OS writes them all to the first address and leaves out the last
  const all = (at, n) => Array.from(ra.mem.slice(0x3800 + at, 0x3800 + at + n));
  ra.midi(0, Array.from([0xf0, 0x41, 0x1f, 0x2d, 0x12, 0x60, 0, 0, 1, 2, 3, 0x1a, 0xf7]), 1e6);
  assert.deepEqual(all(0, 3), [2, d[1], d[2]]);
});

test('whole messages with a wrong header: no answer, nothing changed', skip, async () => {
  // the arranger's own model 2Dh
  const ra = await arranger(), o = obj('midi'), ask = def.requests[0].bytes(), say = (m, wait = 3e6) => { ra.out = [[], []]; ra.midi(0, Array.from(m), wait); return real(ra.out[0]); }, was = say(ask); assert.ok(was.length > 13);
  const write = list(o.sendAll.build(random(o))), other = 0x11;
  for (const [what, m] of wrongHeaders(ask, [0x2d], other)) assert.deepEqual(say(m).join().replace(Array.from(m).join(), ''), '', `a request with ${what}: at most passed on`);
  for (let k = 0; k < 6; k++) { let what; for (const m of write) { const [name, bad] = wrongHeaders(m, [0x2d], other)[k]; what = name; ra.midi(0, Array.from(bad), GAP); } ra.run(4e6); assert.deepEqual(say(ask), was, `a write with ${what}`); }
  for (const m of write) ra.midi(0, Array.from(m), GAP); ra.run(4e6); assert.notDeepEqual(say(ask), was);
  // the sound board's model 16h, through the arranger
  const u = await unit(), at = AT.system + 22, get = () => u.read(at, 1)[0], v = get(), next = v === 40 ? 41 : 40, msg = dt1(MODEL, 0x10, intToAddr(at, 3), [next]);
  for (const [what, m] of wrongHeaders(msg, MODEL)) { u.ra.midi(0, Array.from(m), GAP); u.ra.run(2e5); const b = real(u.ra.out[0]); u.ra.out = [[], []]; if (b.length) u.la.midi([b], { quiet: 40 }); assert.equal(get(), v, `model 16h, a write with ${what}`); }
  u.push([msg]); assert.equal(get(), next);
});
