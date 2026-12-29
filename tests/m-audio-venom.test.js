// M-Audio Venom (m-audio-venom*.js): messages, programs, patterns, stores and the translator against appendix B of the maker's user guide.
// There is no program of the unit here: these tests prove the document, not the unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/m-audio-venom.js';
import * as F from '../js/devices/defs/m-audio-venom-data.js';
import * as N from '../js/devices/defs/m-audio-venom-pattern.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { single, multi, header, globals, unit } = T, u8 = (l) => Uint8Array.from(l), hex = (l) => [...l].map((x) => x.toString(16).padStart(2, '0')).join(' '), bytes = (s) => u8(s.trim().split(/\s+/).map((x) => parseInt(x, 16))), same = (a, b, w = '') => { const n = [...a], m = [...b], i = n.findIndex((x, k) => x !== m[k]); assert.ok(n.length === m.length && i < 0, `${w} ${n.length} and ${m.length} bytes, first difference at ${i}: ${hex(n.slice(Math.max(0, i), i + 8))} / ${hex(m.slice(Math.max(0, i), i + 8))}`); };
const by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) });
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const pick = (r, p) => (p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1));
/** The demo unit behind the calls of a page; the editor's own answers go back to it, as in the app. */
function bench(sim = def.simulate()) {
  const heard = [], send = (l) => { const out = []; for (const m of typeof l[0] === 'number' ? [l] : l) { let again = sim.handle(u8(m)); for (let i = 0; again.length && i < 9; i++) { out.push(...again); again = again.flatMap((r) => { const a = def.answer(r); return a ? sim.handle(a) : []; }); } } heard.push(...out); return out; };
  const api = { ctx: { channel: 0, data: {} }, data: null, g: {}, toast() {}, confirm: async () => true, needsConnection: () => true, setData(d) { api.data = d; }, send, request: async (b, match, decode) => { const r = send(b).filter((x) => match(x)).at(-1); if (!r) throw new Error('No answer'); return decode(r); } };
  return { sim, api, heard };
}
const reset = () => { unit.target = 0; unit.undo.length = 0; unit.good = F.CMD.ack; unit.last = null; };

test('the examples of the guide, byte for byte', () => {
  const at = (s) => { const b = bytes(s); b[5] = 0x7f; return b; };
  same(F.msg.askStored('header', 0, 0), at('F0 00 01 05 21 00 01 03 00 00 F7')); same(F.msg.askParam('single', 180, 2), at('F0 00 01 05 21 00 01 0C 01 34 F7')); same(F.msg.param('single', 180, 0x2ff, 2), at('F0 00 01 05 21 00 02 0C 01 34 05 7F F7'));
  same(F.msg.recall('single', 4, 15), at('F0 00 01 05 21 00 05 01 04 0F F7')); same(F.msg.store('multi', 2, 40), at('F0 00 01 05 21 00 06 02 02 28 F7')); same(F.msg.buffer('header', F.initHeader(), 1).slice(6, 10), bytes('02 00 09 00'));
  const name = bytes('F0 00 01 05 21 7F 02 07 01 00 14 53 6F 66 74 20 42 00 61 73 73 20 31 4C F7'); assert.ok(F.sound(name), 'the checksum of the example'); assert.equal(F.parse(name).form, 'name'); assert.match(String.fromCharCode(...F.unpack(name.slice(9, -2)).slice(1)), /^Soft Bass 1$/);
});
test('packing and checksum', () => { const d = u8([0x80, 1, 0xff, 3, 4, 5, 0x86, 0x87]); same(F.pack(d), bytes('45 00 01 7f 03 04 05 06 01 07')); same(F.unpack(F.pack(d)), d); const m = F.msg.buffer('single', F.initSingle()); assert.equal(m.slice(6, -1).reduce((a, x) => a + x, 0) & 127, 0); m[20] ^= 1; assert.equal(F.parse(m), null); });
test('the places of the tables', () => {
  const at = { single: { glide: 1, att1: 4, rel3: 18, startmod: 19, bend: 21, ring: 22, fm: 23, shape: 25, wave1: 26, wave2: 29, boost: 32, wave3: 33, ofine3: 35, lwave1: 37, lphase2: 46, lrate3: 48, src1: 52, dst16: 83, amt1: 84, lev1: 100, extsrc: 104, ftype: 105, reso: 108, coarse: 109, unison: 112, vol: 115, fx: 120, elofreq: 121, trwave: 125, wahtype: 129, cattack: 133, cgain: 137, dtype: 138, bpfreq: 143, bits: 146, a1on: 0x94, a2on: 0xa0, progvol: 0xab, mhigain: 0xb1, arpon: 0xb2, arproot: 0xbb },
    multi: { p0on: 9, p0bank: 13, p1bank: 0x21, p2bank: 0x35, p3bank: 0x49, p3fx: 0x56, p3ch: 0x57, p3vhigh: 0x5b, src1: 4, srcm: 6, a1on: 0x5d, a2on: 0x69, progvol: 0x74, mhigain: 0x7a, p0arpon: 0x7b, p1arpon: 0x85, p2arpon: 0x8f, p3arproot: 0xa2 } };
  for (const o of [single, multi]) for (const [k, n] of Object.entries(at[o.key])) assert.equal(by(o, k)?.offset, n, `${o.key} ${k}`);
  const used = new Set(single.params.map((p) => p.offset)); assert.deepEqual([...Array(188).keys()].filter((i) => !used.has(i)), [2, 3, 36, 49, 50, 51], 'only the place, a reserved byte and what LFO 3 does not have are left out'); assert.equal(globals.params.length, 19);
});
test('every setting is written and read at its own place', () => {
  for (const o of [single, multi, header, globals]) { const r = dice(5), keys = new Set(); for (const p of o.params) { assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = o.init(); for (let i = 0; i < 4; i++) { const v = pick(r, p); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); assert.ok(d.every((x, k) => x === o.init()[k] || k === p.offset || k === p.offset + 1), p.key); } } }
  const d = single.init(); d[178] = 1; assert.equal(readParam(d, by(single, 'arpon')), 127, 'a unit that keeps 1 for On'); d[184] = 0xfe; assert.equal(readParam(d, by(single, 'arpoct')), -2); d[52] = 77; assert.ok(look(by(single, 'src1'), d).options.some(([v]) => v === 77));
});
test('only the insert effect chosen is shown', () => { const d = single.init(), shown = () => single.params.filter((p) => p.group === 'Insert FX' && !look(p, d).hidden).map((p) => p.key); assert.deepEqual(shown(), []); d[120] = 3; assert.deepEqual(shown(), ['wahtype', 'wahcut', 'wahres', 'wahsens', 'cattack', 'crelease']); d[120] = 2; assert.equal(shown().length, 5); d[120] = 5; assert.deepEqual(shown(), ['bits', 'srate']); });
test('read, change live, store, check and put back', async () => {
  reset(); const { sim, api } = bench(), d = await single.slots.fetch(api, 3, 7); assert.equal(single.name(d), 'DEMO C7'); same(sim.buf('single'), d); writeParam(d, by(single, 'cutoff'), 33); api.send(single.sendParam(by(single, 'cutoff'), 33, d)); assert.equal(sim.buf('single')[106], 33);
  F.putName(d, 188, 'MINE'); api.send(single.nameField.send(d)); assert.equal(single.name(sim.buf('single')), 'MINE'); const was = u8(sim.slot('single', 4, 9)), out = single.slots.store(4, 9, api.ctx, d); await def.beforeWrite(api, out); same(sim.slot('single', 4, 9), was); const wait = def.awaitOnSend(out[0]), ack = api.send(out[0]).find((r) => wait.answer(r)); assert.ok(wait.ok(ack));
  assert.equal(await single.slots.stored(api, 4, 9, d), true); assert.equal(await single.slots.stored(api, 4, 8, d), false); await T.putBack.run(api); same(sim.slot('single', 4, 9), was); assert.equal(single.slots.writable(2), false); assert.equal(typeof def.skipOnSend(F.msg.stored('single', 2, 0, d)), 'string'); assert.equal(def.skipOnSend(out[0]), null);
  assert.match(def.refusal(api.send(F.msg.stored('single', 1, 0, d))[0]), /did not take/);
});
test('the parts of the Multi have their own buffers', async () => {
  reset(); const { sim, api } = bench(), m = await multi.slots.fetch(api, 2, 3); assert.equal(multi.name(m), 'MULTI B3'); unit.target = 3; same(single.request(), F.msg.askBuffer('single', 3)); const d = single.decode(api.send(single.request()).find(single.match)); d[26] = 9; api.send(single.sendParam(by(single, 'wave1'), 9, d)); assert.equal(sim.buf('single', 3)[26], 9); assert.notEqual(sim.buf('single')[26], 9);
  api.send(header.sendParam(by(header, 'arpmode'), 1, u8([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, ...Array(10).fill(32)]))); assert.equal(sim.buf('header', 3)[4], 1); reset();
});
test('a unit with 7E for "received": the editor changes over by itself', async () => {
  reset(); const { sim, api } = bench(def.simulate({ swapped: true })), d = await T.readStored(api, 'single', 3, 0); assert.equal(unit.good, F.CMD.nak); assert.equal(sim.state.refused, 0); const m = F.msg.stored('single', 3, 1, d), r = api.send(m)[0]; assert.ok(def.awaitOnSend(m).ok(r)); assert.equal(def.refusal(r), null); reset();
});
test('fewer bytes than the guide lists: nothing is taken', () => { const m = F.msg.buffer('single', F.initSingle().slice(0, 150)); assert.equal(F.parse(m).short, 150); assert.throws(() => single.decode(m), /150 bytes/); assert.equal(single.receive(m, single.init(), { channel: 0 }), null); });
test('switches go by NRPN, and their byte is read back', async () => {
  reset(); const { sim, api } = bench(); api.data = single.init(); api.form = async () => ({ sync2: '1', key1: '1', glide: '1' }); await T.switches(api); assert.equal(sim.buf('single')[24], 1); assert.equal(api.data[24], 1); assert.equal(api.data[0], 127); assert.deepEqual(F.switchMessages(0x17d, 127, 2), [[0xb2, 99, 2], [0xb2, 98, 0x7d], [0xb2, 6, 127]]);
});
test('global settings one by one, the tempo with more than seven bits', async () => { reset(); const { sim, api } = bench(); const d = await globals.fetch(api); same(d, sim.state.global); writeParam(d, by(globals, 'tempo'), 300); api.send(globals.sendParam(by(globals, 'tempo'), 300, d)); same(await globals.fetch(api), d); same(globals.fromSyx(globals.toSyx(d)), d); });
test('control changes of the unit move the page', () => { const d = single.init(); assert.equal(single.receive([0xb0, 74, 5], d, { channel: 0 })[106], 5); assert.equal(single.receive([0xb1, 74, 5], d, { channel: 0 }), null); assert.equal(single.receive([0xb0, 118, 5], d, { channel: 0 })[99], 5); });
test('pattern notes: the bits of the guide, both byte orders', async () => {
  for (const order of ['be', 'le']) {
    reset(); N.seen.order = null; const { sim, api: page } = bench(def.simulate({ order })), P = def.groove.patterns, api = { ctx: page.ctx, toast() {}, confirm: page.confirm, send: page.send, g: { ctx: page.ctx, client: { s: { timeout: 1 }, request: async (b, { match }) => ({ raw: await page.request(b, (x) => match(null, x), (x) => x) }) } } }, p = await P.read(api, 2, 5); assert.equal(p.name, 'PATT B5'); assert.equal(p.venom.order, order); assert.deepEqual(p.events[0], { part: 'A', tick: 0, note: 60, vel: 100, gate: 40 }); assert.equal(p.length, 192);
    const was = u8(sim.slot('notes', 2, 5)); same(N.fromModel(p), was, 'unchanged, with the word that the guide does not explain'); p.events.push({ part: 'A', tick: 20, ctl: N.BEND, value: 8192 }, { part: 'A', tick: 30, ctl: 1, value: 99 }); await P.write(api, 2, 5, p);
    const back = await P.read(api, 2, 5); assert.deepEqual(back.events.filter((e) => e.ctl !== undefined), [{ part: 'A', tick: 20, ctl: N.BEND, value: 8192 }, { part: 'A', tick: 30, ctl: 1, value: 99 }]); await T.putBack.run(api); same(sim.slot('notes', 2, 5), was);
    await P.write(api, 2, 6, { ...P.empty(), events: [{ part: 'A', tick: 0, note: 50, vel: 9, gate: 10 }] }); assert.deepEqual([...sim.slot('notes', 2, 6)].slice(0, 4), order === 'be' ? [0, 0, 9, 50] : [50, 9, 0, 0]);
  }
  const w = N.encode({ notes: [], moves: [{ tick: 258, ctl: 7, value: 5 }, { tick: 259, ctl: N.BEND, value: 1 }] }); assert.equal(hex(w.slice(0, 8)), '01 02 05 87 01 03 80 81'); assert.throws(() => N.encode({ notes: Array.from({ length: 128 }, (_, i) => ({ tick: i, note: 1, vel: 1, gate: 1 })), moves: [] }), /Too long/);
});
test('files: what an item is and what a send asks', () => {
  const l = [F.msg.stored('single', 3, 5, F.initSingle()), F.msg.stored('multi', 2, 1, F.initMulti()), F.msg.buffer('header', F.initHeader())], it = def.libraryItems(l); assert.deepEqual(it.map((x) => x.label), ['Single C 5', 'Multi B 1', 'Pattern settings']); assert.ok(it.every((x) => F.parse(x.msgs[0]).form === 'buffer')); assert.match(def.sendQuestion(l).text, /1 Single, 1 Multi/); assert.equal(def.sendQuestion([l[2]]), null);
  for (const c of [0, 1, 5, 6, 9, 0x7d]) assert.equal(typeof def.skipOnSend(u8([0xf0, 0, 1, 5, 0x21, 0x7f, c, 1, 0, 0, 0xf7])), 'string', `command ${c}`); assert.ok(def.requests.every((r) => r.entry && def.isRequest(r.bytes()) && r.bytes()[6] === 1));
});
test('translator: its own whole, another synthesizer with a report', () => {
  const d = single.init(), r = dice(9); for (const p of single.params) if (!p.readOnly) writeParam(d, p, pick(r, p)); F.putName(d, 188, 'Own'); same(single.fromCommon(JSON.parse(JSON.stringify(single.toCommon(d)))).data, d); const e = multi.init(); e[4] = 2; same(multi.fromCommon(JSON.parse(JSON.stringify(multi.toCommon(e)))).data, e);
  const c = { model: 1, kind: 'patch', name: 'Other', voice: { mode: 'mono', bendUp: 2, bendDown: 2 }, osc: [{ wave: 'saw', coarse: -12, fine: 25 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.25, envDepth: -0.5, env: { attack: 0.1 } }, amp: { env: { release: 1 } }, lfo: [{ wave: 'triangle', rate: 1 }], effects: { delay: { level: 0.5, time: 0.5 } } }, x = single.fromCommon(c), v = (k) => readParam(x.data, by(single, k));
  assert.deepEqual(['ocoarse1', 'ofine1', 'lev2', 'ftype', 'cutoff', 'vmode', 'bend', 'lwave1', 'lrate1', 'src1', 'dst1', 'amt1', 'a2type', 'a2on', 'rel1'].map(v), [52, 96, 0, 3, 64, 1, 66, 2, 110, 2, 1, 32, 3, 127, 126]); assert.ok(x.report.dropped.some((t) => /wave saw/.test(t))); const back = single.toCommon(x.data); assert.equal(back.filter.type, 'hpf'); assert.equal(back.filter.envDepth, -0.5);
});
test('ports: the socket port is refused', () => { assert.deepEqual(def.link({ output: 'Venom MIDI Out' }).can, []); assert.ok(def.link({ output: 'Venom Synth Out' }).can.includes('sysex')); assert.ok(def.link({ output: 'OCTA-CAPTURE' }).can.includes('sysex')); });
