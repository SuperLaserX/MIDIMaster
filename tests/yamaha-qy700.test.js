// Yamaha QY700: the XG side of the editor (js/devices/defs/yamaha-qy700.js) against its simulator. The simulator itself is held to
// the unit's own operating system in tests/yamaha-qy700-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-qy700.js';
import * as X from '../js/devices/defs/yamaha-qy700-xg.js';
import { EFFECTS } from '../js/devices/defs/yamaha-qy700-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const ctx = { deviceId: 0 };
const obj = (key) => def.objects.find((o) => o.key === key);
const param = (key, k) => obj(key).params.find((p) => p.key === k);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx) : {}) });
const list = (m) => (Array.isArray(m[0]) ? m : [m]);
/** An api on a simulator, as the editor's pages have it. */
function unit() {
  const sim = def.simulate();
  const g = { objectData: {}, loadedKeys: new Set(), client: { on() {} }, emit() {}, setBusy() {} };
  const ask = (m) => sim.handle(Uint8Array.from(m));
  const api = { g, ctx, request: async (m, match, decode) => { const r = ask(m).map((x) => Uint8Array.from(x)).find(match); assert.ok(r, `no answer to ${m}`); return decode(r); } };
  const change = (key, d, k, v) => { const p = param(key, k); assert.ok(writeParam(d, p, v), `${k} = ${v}`); const out = list(obj(key).sendParam(p, readParam(d, p), d, ctx)); p.after?.(d, readParam(d, p), ctx); return out.flatMap(ask); };
  return { sim, g, api, ask, change };
}

test('messages: parameter change, request and bulk with the length and address in the checksum', () => {
  assert.deepEqual(X.xgSet(ctx, [8, 0, 11], [100]), [0xf0, 0x43, 0x10, 0x4c, 8, 0, 11, 100, 0xf7]);
  assert.deepEqual(X.xgRequest({ deviceId: 3 }, [0, 0, 0]), [0xf0, 0x43, 0x23, 0x4c, 0, 0, 0, 0xf7]);
  // as the unit answered (2026-12-22)
  const sys = [0xf0, 0x43, 0, 0x4c, 0, 7, 0, 0, 0, 0, 4, 0, 0, 0x7f, 0x7f, 0x40, 0x37, 0xf7];
  assert.deepEqual(X.xgBulk(ctx, [0, 0, 0], [0, 4, 0, 0, 0x7f, 0x7f, 0x40]), sys);
  assert.deepEqual(X.parseXg(sys).data, [0, 4, 0, 0, 0x7f, 0x7f, 0x40]);
  assert.equal(X.parseXg([...sys.slice(0, -2), 0x38, 0xf7]), null, 'a wrong checksum');
});

test('every object: read, send, .syx and back, equal', async () => {
  for (const o of def.objects) {
    const { api, sim, ask } = unit();
    const d = await o.fetch(api);
    assert.deepEqual(Array.from(d), Array.from(o.init()), `${o.key}: the simulator starts with the defaults`);
    assert.deepEqual(Array.from(o.fromSyx(splitSysex(Uint8Array.from(o.toSyx(d, ctx))))), Array.from(d), `${o.key} .syx`);
    for (const p of o.params) { const v = view(p, d); if (v.hidden) continue; const x = readParam(d, v); if (v.options) assert.ok(v.options.some(([y]) => y === x), `${p.key}: ${x} in its list`); else { const r = paramRange(v); assert.ok(x >= r.min && x <= r.max, `${p.key}: ${x}`); assert.ok(formatParam(v, x) !== ''); } }
    d.forEach((_, i) => { if (o.key === 'drums') d[i] = (i * 7) % 2; });
    for (const m of o.sendAll.build(d, ctx)) ask(m);
    assert.deepEqual(Array.from(await o.fetch(api)), Array.from(d), `${o.key}: sent whole, read back`);
    assert.ok(sim);
  }
});

test('effects: a type brings its parameters, named with their value texts; every type reads', async () => {
  const { api, change } = unit();
  const d = await obj('effects').fetch(api);
  const shown = (k) => { const v = view(param('effects', k), d); const x = readParam(d, v); return `${v.label} ${v.options ? v.options.find(([y]) => y === x)[1] : formatParam(v, x)}`; };
  assert.equal(shown('variationP1'), 'Lch Delay 333.3ms');
  for (const kind of ['reverb', 'chorus', 'variation']) for (const t of EFFECTS[kind].filter((x) => x[3])) {
    if (readParam(d, param('effects', `${kind}Type`)) !== t[0] * 128 + t[1]) change('effects', d, `${kind}Type`, t[0] * 128 + t[1]);
    const back = await obj('effects').fetch(api);
    assert.deepEqual(Array.from(back), Array.from(d), `${kind} ${t[2]}`);
  }
  change('effects', d, 'variationType', 5 * 128);
  change('effects', d, 'variationP2', 7150);
  assert.equal(shown('variationP2'), 'Rch Delay 715.0ms');
  assert.deepEqual(Array.from((await obj('effects').fetch(api)).subarray(0x44, 0x46)), [7150 >> 7, 7150 & 127]);
  assert.ok(!param('effects', 'reverbType').options.some(([, l]) => l === 'CANYON'), 'CANYON is not taken over MIDI');
  change('effects', d, 'chorusType', 0x41 * 128);
  assert.equal(view(param('effects', 'chorusP15'), d).label, 'Input Mode');
  assert.match(view(param('effects', 'chorusP15'), d).group, /Not on the unit/);
});

test('voices: a bank and a program go together, then the part is read; kits change its mode', async () => {
  const { api, change } = unit();
  const d = await obj('parts').fetch(api);
  const said = change('parts', d, 'p0_bank', 64 * 128);
  assert.equal(said.length, 1, 'the part answers');
  assert.deepEqual(said[0].slice(10, 13), [64, 0, 0]);
  change('parts', d, 'p0_bank', 3);
  change('parts', d, 'p0_voice', 40);
  assert.equal(X.voiceName(0, 0, 0), 'GrandPno');
  const kit = change('parts', d, 'p9_voice', 25)[0];
  assert.equal(X.parseXg(kit).data[3], 25);
  // from a kit bank to a normal one: the unit makes the part NORMAL, its answer says so
  const o = 9 * X.PART_SIZE;
  const back = X.parseXg(change('parts', d, 'p9_bank', 0)[0]).data;
  assert.equal(back[7], 0);
  assert.equal(d[o + 7], 2, 'the editor waits for the answer');
  // a program the kit bank has not becomes the first kit
  d[o + 3] = 60;
  writeParam(d, param('parts', 'p9_bank'), 127 * 128);
  assert.equal(d[o + 3], 0);
});

test('following the unit: answers and panel edits change the pages; a new kit asks for the drum setups again', () => {
  const { g, api } = unit();
  let on = null;
  g.client.on = (_e, f) => { on = f; };
  const said = [];
  g.emit = (_e, k) => said.push(k);
  g.objectData = { parts: X.partsInit(), effects: X.effectsInit() };
  g.loadedKeys = new Set(['parts', 'drums']);
  T.follow(api); T.follow(api);
  on(null, Uint8Array.from(X.xgSet(ctx, [8, 4, 11], [77])));
  assert.equal(g.objectData.parts[4 * X.PART_SIZE + 11], 77);
  assert.ok(g.loadedKeys.has('drums'));
  const p = X.partsInit().subarray(9 * X.PART_SIZE, 9 * X.PART_SIZE + 41); p[3] = 16;
  on(null, Uint8Array.from(X.xgBulk(ctx, [8, 9, 0], Array.from(p))));
  assert.ok(!g.loadedKeys.has('drums'));
  on(null, Uint8Array.from(X.xgBulk(ctx, [2, 1, 0x70], [1, 2, 3, 4, 5, 6])));
  assert.deepEqual(Array.from(g.objectData.effects), Array.from(X.effectsInit()), 'variation 11-16 is the chorus\'s: not taken');
  assert.deepEqual(said, ['parts', 'parts']);
});

test('MIDI channels: 32 parts, A01-A16 and B01-B16', () => {
  const m = obj('parts').multi;
  assert.equal(m.count, 32);
  const ch = param('parts', 'p16_04');
  assert.equal(ch.options.find(([v]) => v === obj('parts').init()[16 * X.PART_SIZE + 4])[1], 'B01');
  assert.deepEqual(ch.options.map(([, l]) => l).filter((_, i) => [0, 15, 16, 31, 32].includes(i)), ['A01', 'A16', 'B01', 'B16', 'Off']);
  for (const c of m.columns) for (const l of c.params) assert.ok(obj('parts').params.some((p) => p.section === 'p31' && p.label === l), l);
  // "Channels in order" gives part 17 B01, not channel 17 of 16
  assert.equal(m.channels.length, 32);
});

test('the drum table: instruments of the kit the part plays, notes 13-91', () => {
  const g = { objectData: { parts: X.partsInit() } };
  const [one, two] = obj('drums').kit.maps(null, ctx, g);
  assert.equal(one.kit.label, 'StandKit');
  assert.ok(one.kit.notes.length > 60 && !one.warning && two.warning);
  assert.equal(obj('drums').kit.param(1, 2, 91).addr.join(), [0x31, 91, 2].join());
  assert.equal(obj('drums').kit.param(0, 2, 92), null);
  assert.equal(obj('drums').kit.channel(0, g), 9);
  for (const k of X.KITS) assert.ok(X.kitNotes(k.msb, k.pgm).length, k.name);
});

test('the complete dump asks for every block but variation 11-16, and its items open again', () => {
  const { ask } = unit();
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 1 + 5 + 64 + 158);
  const msgs = steps.map((s) => { const r = ask(s.bytes(ctx)); assert.equal(r.length, 1, s.label); assert.ok(s.accept(Uint8Array.from(r[0]))); return Uint8Array.from(r[0]); });
  const items = def.libraryItems(msgs);
  assert.deepEqual(items.map((x) => x.object), ['system', 'effects', 'parts', 'drums']);
  for (const it of items) assert.ok(obj(it.object).fromSyx(it.msgs), it.label);
});

test('never sent: the test program message, on any device number', () => {
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0x00, 0xf7]), /Factory Set/);
  assert.match(def.skipOnSend([0xf0, 0x43, 0x12, 0x18, 0x5a, 0x00, 0xf7]), /Factory Set/);
  assert.equal(def.neverSend(X.xgSet(ctx, [8, 0, 11], [1])), null);
  assert.match(def.skipOnSend(X.xgBulk(ctx, [1, 0, 0], Array(16).fill(32))), /read only/);
});

test('translators: the same family keeps every byte; a foreign part lands on part 1', () => {
  for (const key of ['parts', 'drums', 'effects']) {
    const o = obj(key), d = o.init();
    d[11] = 42; d[d.length - 40] = 5;
    assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d), key);
  }
  const r = obj('parts').fromCommon({ kind: 'performance', parts: [{ level: 0.5, pan: -1, channel: 3, transpose: 30 }, { rhythm: true, level: 1 }] }, X.partsInit());
  assert.equal(r.data[11], 64); assert.equal(r.data[14], 1); assert.equal(r.data[4], 3); assert.equal(r.data[8], 0x58);
  assert.equal(r.data[9 * X.PART_SIZE + 11], 127);
  assert.ok(r.report.approximated.length);
});

test('effects translate: every type to common, a foreign setting to the nearest types', () => {
  const o = obj('effects');
  for (const kind of ['reverb', 'chorus', 'variation']) for (const t of EFFECTS[kind].filter((x) => x[3])) {
    const d = o.init();
    writeParam(d, param('effects', `${kind}Type`), t[0] * 128 + t[1]); X.loadType(kind, t, d);
    const c = o.toCommon(d);
    for (const e of Object.values(c.effects)) for (const v of Object.values(e)) assert.ok(typeof v === 'string' || Number.isFinite(v), `${kind} ${t[2]}`);
  }
  const first = o.toCommon(o.init()).effects;
  assert.equal(first.reverb.seconds, 2.1); assert.equal(first.delay.ms, 333.3);
  const { data, report } = o.fromCommon({ effects: { reverb: { type: 'Big Room', seconds: 3.5, level: 1 }, chorus: { type: 'Flanger', rate: 0.5 }, delay: { ms: 250, feedback: 0.5 }, eq: {} } }, o.init());
  assert.equal(X.typeOf('reverb', data)[2], 'ROOM 1'); assert.equal(X.typeOf('chorus', data)[2], 'FLANGER 1'); assert.equal(X.typeOf('variation', data)[2], 'DELAY L,R');
  const back = o.toCommon(data).effects;
  assert.equal(back.reverb.seconds, 3.5); assert.equal(back.delay.ms, 250);
  assert.deepEqual(report.dropped, ['Effect: eq']);
});
