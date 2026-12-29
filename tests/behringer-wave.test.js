// Behringer Wave: the layouts and numbers of its manual, messages, the demo unit, storing, user tables, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { read, packWave, unpackWave, initProgram } from '../js/devices/defs/behringer-wave.js';
import { GROUP_ROWS, GLOBAL_ROWS, PSIZE, GROUP } from '../js/devices/defs/behringer-wave-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { M, PARAMS, tableMessages, tableOf, sendTransient, userNames } = def._test, ctx = { channel: 0, settings: {} };
const obj = (key) => def.objects.find((o) => o.key === key), many = (out) => (Array.isArray(out[0]) ? out : [out]);
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (o) => { const d = o.init(); for (const p of o.params) if (!p.readOnly) { const r = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : r.min + rnd(r.max - r.min + 1)); } return d; };

test('every byte of a program, a sequence and the global settings once, all laid out', () => {
  for (const [key, from] of [['program', 16], ['sequence', 0], ['globals', 0]]) {
    const o = obj(key), n = new Uint8Array(o.size), groups = new Set(o.layout.map((l) => l.group));
    for (const p of o.params) { for (let i = 0; i < (p.size || 1); i++) n[p.offset + i]++; assert.ok(groups.has(p.group), p.key); }
    assert.ok(n.every((x, i) => x === (i < from ? 0 : 1)), key);
    assert.equal(o.init().length, o.size);
  }
  const tabs = new Set(obj('program').sections.map((s) => s.key));
  for (const p of obj('program').params) assert.ok(tabs.has(p.section), p.key);
});

const BOOK = 're/circuit/b-Wave.txt';
test('controllers, NRPN numbers and ranges are the printed ones', { skip: !fs.existsSync(BOOK) }, () => {
  const all = fs.readFileSync(BOOK, 'utf8').replace(/\s+/g, ' '), book = all.slice(all.lastIndexOf('MIDI NRPNs The Wave also')), nrpn = book.slice(0, book.indexOf('SysEx Data Format'));
  let n = 0;
  for (const m of nrpn.matchAll(/\b0 (\d+) (\d\d) ([A-Z][A-Z-]*(?: V\d)?) (\d+)-(\d+)/g)) {
    assert.equal(Number(m[1]), Number(m[2]));
    const mine = PARAMS.filter((p) => p.where.nrpn === Number(m[1])); if (!mine.length) continue;
    assert.equal(mine.length, Number(m[1]) < 3 ? 1 : 2, m[3]);
    for (const p of mine) assert.deepEqual([paramRange(p).min, paramRange(p).max], [Number(m[4]), Number(m[5])], m[3]);
    n++;
  }
  assert.ok(n >= 25, String(n));
  assert.deepEqual(GROUP_ROWS.filter((r) => r[4].cc !== undefined).map((r) => r[4].cc).sort((a, b) => a - b), [1, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 71, 74]);
});

test('messages: lengths, checksum, refusals', () => {
  const d = random(obj('program')), m = M.store(1, 99, d), H = [0xf0, 0, 0x20, 0x32, 0, 1, 0x39, 0];
  assert.deepEqual(m.slice(0, 13), [...H, 0x74, 6, 1, 99, 0]); assert.equal(m.length, 13 + 121 + 2);
  assert.equal(m.at(-2), d.reduce((a, b) => a + b, 0) & 127);
  assert.deepEqual(read(m).at, [1, 99]); assert.deepEqual(read(m).data, d);
  const bad = [...m]; bad[40] ^= 1; assert.equal(read(bad), null); assert.equal(read(m.slice(0, -3).concat(0xf7)), null);
  assert.deepEqual(M.askGlobals(), [...H, 0x75, 0xf7]); assert.equal(M.sequenceEdit(new Uint8Array(578)).length, 11 + 578 + 2);
  // calibration, an unknown packet and the unit's answers are not sent
  for (const x of [[0x74, 4, 0], [0x74, 4, 3], [0x77], [0x74, 0x0c, 1], [0x74, 0x40, 0]]) assert.ok(def.skipOnSend([...H, ...x, 0xf7]), String(x));
  for (const x of [m, M.edit(d), M.askEdit(), M.wave(64, 0, new Uint8Array(309))]) assert.equal(def.skipOnSend(x), null);
  assert.ok(def.recognise(m) && def.isRequest(M.askEdit()) && !def.isRequest(m));
});

test('each setting alone reaches its group in the demo unit, and what the unit sends reaches the page', () => {
  const o = obj('program'), unit = def.simulate(), want = random(o), d = Uint8Array.from(unit.state.edit);
  let page = Uint8Array.from(d);
  for (const p of o.params) {
    const v = readParam(want, p); writeParam(d, p, v);
    const out = many(p.send(v, ctx, d));
    for (const m of out) { unit.handle(m); page = o.receive(Uint8Array.from(m), page, ctx) ?? page; }
    if (p.label === 'Mod wheel') { assert.deepEqual(out.at(-1), [0xb0, 1, v]); d[p.offset] = unit.state.edit[p.offset]; }
  }
  assert.deepEqual(unit.state.edit, d); assert.deepEqual(page, d);
  assert.deepEqual(o.params.find((p) => p.key === 'b20').send(9, ctx), [[0xb0, 31, 1], [0xb0, 74, 9]]);
  for (const m of [[0xb0, 31, 2], [0xb0, 71, 77]]) page = o.receive(m, page, ctx) ?? page; // both groups at once
  assert.deepEqual(GROUP.map((g) => page[g + 21]), [77, 77]);
  assert.equal(o.receive([0xb1, 71, 5], page, ctx), null);
});

const api = (unit, extra = {}) => { const put = []; return { put, ctx, g: { entry: { id: 'behringer-wave' }, host: { library: { put: async (x) => put.push(x) } }, client: { send: async (m) => unit.handle(m) }, emit() {}, objectData: {} }, request: async (m, match, dec) => { const a = unit.handle(m).find((x) => match(x)); if (!a) throw new Error('no answer'); return dec(a); }, send: (o) => { for (const m of many(o)) unit.handle(m); }, confirm: async () => true, toast() {}, setData() {}, ...extra }; };
test('stores: a copy first, read back without the name, put back', async () => {
  const unit = def.simulate(), a = api(unit), o = obj('program'), old = Uint8Array.from(unit.state.mem[1][7]), d = random(o), m = o.slots.store(1, 7, ctx, d);
  assert.equal(await def.beforeWrite(a, [m]), true); assert.equal(a.put.length, 1); assert.deepEqual(read(a.put[0].bytes).data, old);
  assert.equal(await o.slots.stored(a, 1, 7, d), false);
  assert.equal(unit.handle(m)[0].at(-2), 1);
  unit.state.mem[1][7].fill(0x31, 0, 16); assert.equal(await o.slots.stored(a, 1, 7, d), true);
  const back = o.actions.find((x) => x.label === 'Put back'); assert.ok(back.available()); await back.run(a); assert.deepEqual(unit.state.mem[1][7], old);
  assert.equal(await def.beforeWrite(a, [M.edit(d)]), true); assert.equal(a.put.length, 1);
  const s = obj('sequence'), sd = random(s); unit.handle(s.slots.store(0, 99, ctx, sd)); assert.deepEqual(await s.slots.fetch(a, 0, 99), sd);
});

test('global settings: BPM in two bytes, the digits of the menu, SYSEX is not changed', () => {
  const o = obj('globals'), p = (l) => o.params.find((x) => x.label === l), d = o.init();
  writeParam(d, p('BPM'), 240); assert.deepEqual([d[16], d[17], readParam(d, p('BPM'))], [1, 112, 240]);
  assert.deepEqual(p('CLK').options.map(([v]) => v), [0, 1, 2, 3, 12, 22, 30, 31, 32, 33]); assert.deepEqual(p('MOD').options.map(([v]) => v), [0, 11, 12, 13, 14, 15, 21, 22, 23, 24, 25]);
  assert.equal(p('SYSEX').send(0, ctx, d), null); assert.equal(GLOBAL_ROWS.length, 19); assert.equal(p('TUNE').format(40), '440 Hz'); assert.equal(p('TUNE').parse('442'), 42);
});

test('user tables: the packing of the manual, a file both ways, names, a transient', async () => {
  const words = Array.from({ length: 128 }, (_, i) => ((i * 517) % 65536) - 32768), b = packWave('Test table', words);
  assert.equal(b.length, 309); assert.ok(b.every((x) => x < 128)); assert.deepEqual(unpackWave(b), { name: 'Test table', words });
  // the first block, 80 FF 01 80 00 00 00: the top bit of its first byte is bit 0
  assert.deepEqual(packWave('', [0x80ff - 65536, 0x0180, ...new Array(126).fill(0)]).slice(16, 24), [0b1011, 0, 0x7f, 1, 0, 0, 0, 0]);
  const frames = Array.from({ length: 64 }, (_, w) => Float32Array.from({ length: 128 }, (_x, i) => Math.round(Math.sin((2 * Math.PI * i) / 128) * w * 500) / 32768 + 0)), msgs = tableMessages(70, 'Mine', frames);
  const [t] = tableOf(msgs), close = (a, c) => a.every((f, w) => f.every((x, i) => x === c[w][i]));
  assert.equal(t.name, 'Mine'); assert.ok(close(t.frames, frames)); assert.deepEqual(tableOf(msgs.slice(1)), []);
  const file = def.wavetables.files[0]; assert.ok(close(file.read(file.write(t, { slot: 0 }).buffer)[0].frames, frames));
  const unit = def.simulate(); for (const m of msgs) assert.equal(unit.handle(m)[0].at(-2), 1);
  const names = obj('program').actions.find((x) => x.label === 'Read user names'); await names.run(api(unit)); assert.equal(userNames.get(70), 'Mine');
  assert.ok(obj('program').params[0].dynamic().options[70][1].startsWith('70 Mine')); userNames.clear();
  let form = null; const wav = new ArrayBuffer(444), v = new DataView(wav); for (const [s, at] of [['RIFF', 0], ['WAVE', 8], ['fmt ', 12], ['data', 36]]) [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  for (const [at, x] of [[4, 436], [16, 16], [24, 44100], [28, 88200], [40, 400]]) v.setUint32(at, x, true); for (const [at, x] of [[20, 1], [22, 1], [32, 2], [34, 16]]) v.setUint16(at, x, true);
  await sendTransient.run(api(unit, { pickFiles: async () => [{ name: 'hit.wav', arrayBuffer: async () => wav }], form: async (_t, f, _b, text) => { form = [f, text]; return null; } }));
  assert.equal(form[0][0].options.length, 33); assert.match(form[1], /200 of 8192/);
});

test('translator: a program comes back exactly; other sounds land in both groups', () => {
  const o = obj('program'); for (let i = 0; i < 20; i++) { const d = random(o), c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.deepEqual(o.fromCommon(c, o.init()).data, d); }
  const c = { model: 1, kind: 'patch', name: 'Two waves', osc: [{ wave: 'saw' }, { wave: 'square', coarse: 12 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.25, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.2 } }, voice: { mode: 'poly' }, lfo: [{ wave: 'square', rate: 0.5 }] };
  const { data: d, report } = o.fromCommon(c, o.init()), g = GROUP[0];
  assert.equal(d.length, PSIZE); assert.deepEqual([d[g + 22] >> 1, d[g + 23] >> 1, d[g + 36], d[g], d[g + 20], d[g + 35]], [63, 62, 1, 6, 64, 0]); assert.deepEqual(d.slice(GROUP[0], GROUP[1]), d.slice(GROUP[1]));
  assert.ok(report.mapped.length); const back = o.toCommon(d); assert.deepEqual(back.osc.map((x) => [x.wave, x.coarse]), [['saw', 0], ['square', 12]]);
  assert.equal(def.fullDump.length, 401); assert.deepEqual(initProgram().slice(0, 4), Uint8Array.from([73, 110, 105, 116]));
});
