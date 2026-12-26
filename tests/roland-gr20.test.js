// Roland GR-20 without its firmware: the messages, the demo unit, reading, storing, the patch link, the Head Library.
// Against the unit's own program: roland-gr20-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const { default: def, _test } = await import('../js/devices/defs/roland-gr20.js'), P = await import('../js/devices/defs/roland-gr20-params.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const [patch, link, system] = def.objects, upTo = (n) => Array.from({ length: n }, (_, i) => i), by = (k) => P.PATCH_PARAMS.find((p) => p.key === k);

/** The demo unit; `open` false: the unit does not show Ld and stays silent. */
const bench = () => {
  const unit = def.simulate(), data = {}, b = { unit, open: true }; b.ctx = { channel: 2, data };
  const request = async (bytes, match, decode) => { const r = b.open ? unit.handle(bytes).find(match) : null; if (!r) throw new Error('No reply from the device (timeout)'); return decode(r); };
  b.send = (msgs) => { for (const m of msgs) unit.handle(m); };
  b.api = { get ctx() { return { ...b.ctx }; }, request, setData: (d) => { b.set = d; } }; return b;
};

test('every parameter holds each value and changes only its own bytes', () => {
  for (const obj of [patch, system]) for (const p of obj.params) {
    const all = p.options ? p.options.map(([v]) => v) : upTo(p.max - p.min + 1).map((v) => v + p.min);
    for (const v of all) { const d = obj.init(), was = Uint8Array.from(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${obj.key} ${p.key} ${v}`); const n = upTo(16).filter((i) => d[i] !== was[i]); assert.ok(n.every((i) => i === p.offset || (p.offset === 0 && i === 1)), p.key); assert.deepEqual(obj === patch ? P.legalPatch(d) : P.legalSystem(d), d); }
  }
  for (const i of [0, 1, 127]) for (const v of [0, 468, 567]) { const d = P.plainLink(3), was = Uint8Array.from(d), p = P.LINK_PARAMS[i]; writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(upTo(256).every((k) => d[k] === was[k] || k >> 1 === i)); }
  assert.equal(P.PRESETS, 469); assert.deepEqual(P.STARTS, [0, 35, 79, 125, 159, 190, 224, 317, 373, 419]);
});

test('Bank and Preset: the list follows the bank, the number in the bank stays', () => {
  const d = P.initPatch(); writeParam(d, by('preset'), 224 + 92); assert.equal(readParam(d, by('bank')), 6); assert.equal(by('preset').dynamic(d).options.length, 93);
  writeParam(d, by('bank'), 0); assert.equal(P.presetOf(d), 34); writeParam(d, by('bank'), 3); assert.equal(P.presetOf(d), 125 + 33); assert.equal(P.placeLabel(158), 'BRASS 34'); assert.equal(P.placeLabel(567), 'USER 99'); assert.equal(patch.name(d), P.BANKS[3][1][33]);
});

test('what goes out is in range, whatever comes in: the OS checks neither a preset nor a link', () => {
  const full = P.legalPatch(new Uint8Array(16).fill(127)); assert.equal(P.presetOf(full), 468); assert.deepEqual([...full.slice(2)], [99, 99, 99, 99, 99, 99, 99, 4, 5, 8, 3, 19, 99, 0]);
  assert.ok(upTo(128).every((i) => P.linked(P.legalLink(new Uint8Array(256).fill(127)), i) === 567)); assert.deepEqual([...P.legalSystem(new Uint8Array(16).fill(127))], [8, 8, 8, 8, 8, 8, 1, 1, 10, 1, 127, 7, 1, 0, 0, 0]);
  const wild = P.dt1(P.patchAt(4), new Uint8Array(16).fill(127)); assert.deepEqual(def.tidySend([wild], {}), P.patchMessages(full, 4));
});

test('the messages: built, read, damaged', () => {
  const [m] = P.patchMessages(P.initPatch(), 98); assert.equal(m.length, 28); assert.deepEqual(m.slice(0, 10), [0xf0, 0x41, 0x10, 0, 0x72, 0x12, 1, 0, 98, 0]); assert.deepEqual(P.rq1(P.linkAt(10, 1), 128).slice(5, 14), [0x11, 0, 1, 21, 0, 0, 0, 1, 0]);
  assert.ok(def.recognise(m)); for (const i of [6, 12, 26]) { const bad = [...m]; bad[i] ^= 1; assert.equal(P.parse(bad), null); } assert.equal(def.describe(m), 'USER 99: Grand E.P'); assert.equal(def.describe(P.linkMessages(P.plainLink(4), 4)[1]), 'Patch link, bank MSB 4 (BRASS)');
  assert.ok(def.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x72, 1, 0, 0, 0, 0, 0, 0, 0xf7])); assert.ok(!def.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x53, 2, 0, 0, 0, 0, 0, 0, 0xf7]));
});

test('reading; a unit that does not show Ld is explained', async () => {
  const b = bench(), { unit, api } = b; assert.deepEqual(await patch.fetch(api), unit.patches[0]); assert.deepEqual(await patch.slots.fetch(api, 0, 7), unit.patches[7]); assert.deepEqual(await patch.fetch(api), unit.patches[7]);
  assert.equal(P.presetOf(await patch.slots.fetch(api, 7, 92)), 316); assert.deepEqual(await system.fetch(api), unit.system); _test.target.link = 5; assert.deepEqual(await link.fetch(api), unit.links[5]); _test.target.link = 0;
  b.open = false; for (const run of [() => patch.fetch(api), () => link.fetch(api), () => system.fetch(api)]) await assert.rejects(run, /must show Ld/);
});

test('Send and Store, with a question that names Ld and [WRITE]', () => {
  const { unit, send, ctx } = bench(), d = P.initPatch(); writeParam(d, by('preset'), 300); send(patch.sendAll.build(d, ctx)); assert.deepEqual(unit.patches[98], d); send(patch.slots.store(0, 4, ctx, d)); assert.deepEqual(unit.patches[4], d);
  const s = P.initSystem(); s[12] = 1; send(system.sendAll.build(s)); assert.deepEqual(unit.system, s); const l = P.plainLink(0); writeParam(l, P.LINK_PARAMS[9], 100); send(link.sendAll.build(l, ctx)); assert.deepEqual(unit.links[0], l);
  for (const q of [patch.sendAll.question(), system.sendAll.question(), link.sendAll.question(), patch.slots.storeQuestion(0, 4, { names: { patch: new Map([['0:4', 'Clavi']]) } }), def.sendQuestion(P.systemMessages(s))]) assert.match(q, /Ld.*\[WRITE\]/);
  assert.ok(patch.slots.writable(0) && !patch.slots.writable(1));
});

test('selecting goes through the patch link that is known', () => {
  const { unit, send, ctx } = bench(); assert.deepEqual(patch.slots.recall(4, 8, ctx), [[0xb2, 0, 4], [0xc2, 8]]); send(patch.slots.recall(4, 8, ctx)); assert.equal(unit.now, 133); send(patch.slots.recall(0, 98, ctx)); assert.equal(unit.now, 567);
  const l = P.plainLink(0); writeParam(l, P.LINK_PARAMS[5], 0); writeParam(l, P.LINK_PARAMS[120], P.PRESETS + 5); send(link.sendAll.build(l, ctx)); assert.deepEqual(patch.slots.recall(0, 5, ctx), [[0xb2, 0, 0], [0xc2, 120]]);
  const names = new Map([['0:2', 'Clavi']]); assert.equal(P.LINK_PARAMS[0].dynamic(l, { names: { patch: names } }).options[2][1], 'USER 3 Clavi'); assert.equal(P.LINK_PARAMS[0].dynamic(l, {}).options.length, 568);
});

test('files: a whole dump goes back, updater messages never go', () => {
  const { unit, ctx } = bench(), dump = unit.dump(); assert.equal(dump.length, 122); assert.deepEqual(def.tidySend(dump, ctx), dump); assert.match(def.sendQuestion(dump), /99 user patches and 11 bank/); assert.equal(def.libraryItems(dump).length, 99 + 11 + 1);
  assert.deepEqual(def.fullDump.flatMap((s) => def.simulate().handle(s.bytes())).length, 122); const note = [0xb0, 7, 1], id = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
  assert.deepEqual(def.tidySend([[0xf0, 0x41, 0x10, 0x7f, 0x12, 0, 0, 0, 0, 0xf7], [0xf0, 0x41, 9, 0x7f, 0x12, 0xf7], note, id, P.linkMessages(P.plainLink(2), 2)[0]], ctx), [note, id]);
});

test('Head Library: whole at home, the preset and the amounts elsewhere', () => {
  for (const d of bench().unit.patches.slice(0, 12)) {
    const c = patch.toCommon(d); assert.deepEqual(patch.fromCommon(c).data, d); const { extra: _x, ...plain } = c, r = patch.fromCommon(plain).data; assert.equal(P.nameOf(r), P.nameOf(d)); for (const k of ['level', 'transpose', 'reverb', 'delay']) assert.equal(readParam(r, by(k)), readParam(d, by(k)), k);
  }
  const o = patch.fromCommon({ model: 1, kind: 'patch', name: 'zzqx', osc: [{ wave: 'saw' }] }); assert.equal(o.data.length, 16); assert.ok(o.report.dropped.length);
});
