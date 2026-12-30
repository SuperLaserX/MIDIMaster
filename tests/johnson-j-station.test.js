// Johnson J-Station: messages, every setting by its controller, the demo unit, stores with a copy, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { M, read, PARAMS, SIZE, MODELS, CABS, REVERBS, initProgram } from '../js/devices/defs/johnson-j-station.js';
import { writeParam, paramRange } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const [program, settings] = def.objects, ctx = { channel: 2, loaded: new Set(['program']) }, { toCC, heard, msg } = def._test;
let seed = 9;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = () => { const d = initProgram(); for (const p of [PARAMS.find((x) => x.key === 'p20'), ...PARAMS.filter((x) => x.key !== 'p20')]) { const r = paramRange(p.dynamic ? { ...p, ...p.dynamic(d) } : p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : r.min + rnd(r.max - r.min + 1)); } return d; };

const BOOK = 're/docs_found/Johnson/J-Station/manual-pages-1-76.txt';
test('controllers: each one once, and the guide names them', { skip: !fs.existsSync(BOOK) }, () => {
  const text = fs.readFileSync(BOOK, 'latin1'), used = PARAMS.filter((p) => p.cc).map((p) => p.cc);
  assert.equal(new Set(used).size, used.length); assert.equal(used.length, 41);
  for (const cc of used) assert.match(text, new RegExp(`\\b${cc}\\b`), String(cc));
});

test('every byte has one place; groups and lists', () => {
  const at = program.params.map((p) => p.offset).sort((a, b) => a - b), groups = new Set(program.layout.map((l) => l.group));
  assert.deepEqual(at, Array.from({ length: 44 }, (_, i) => i)); assert.ok(program.params.every((p) => groups.has(p.group)));
  assert.deepEqual([MODELS.length, CABS.length, REVERBS.length], [25, 19, 13]);
});

test('messages: form, sum, bit 7 apart, damaged ones refused', () => {
  const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
  assert.equal(hex(M.askNow()), 'f0 00 00 10 7e 54 60 00 02 58 f7'); assert.equal(hex(M.ask(1, 29)), 'f0 00 00 10 7e 54 01 00 01 00 01 00 1d 26 f7');
  const d = random(); d[41] = 200; assert.deepEqual(read(M.now(d)).data, d); assert.deepEqual(read(M.store(7, d)), { kind: 2, bank: 1, n: 7, data: d }); assert.ok(M.now(d).slice(1, -1).every((x) => x < 128));
  const bad = M.store(7, d); bad[20] ^= 1; assert.equal(read(bad), null); assert.equal(read(M.now(d).slice(0, -3)), null); assert.equal(def.recognise([0xf0, 0, 0, 0x10, 1, 0x12, 1, 2, 3, 4, 5, 0xf7]), false);
  assert.equal(def.skipOnSend(M.store(7, d)), null); assert.ok(def.skipOnSend(M.store(7, d, 0))); assert.ok(def.skipOnSend(msg(0x23, 1, [0])));
});

const open = () => {
  const unit = def.simulate(), put = [], api = { ctx, g: { entry: { id: 'johnson-j-station' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send: async (m) => unit.handle(m) } }, toast() {}, confirm: async () => true,
    send: (ms) => { for (const m of ms) unit.handle(m); }, request: async (b, ok, get) => { const r = unit.handle(b).find(ok); if (!r) throw new Error('none'); return get(r); } };
  return { unit, api, put };
};
test('every setting goes out and comes back with its exact value, for every effect type', () => {
  const { unit } = open();
  for (let k = 0; k < 40; k++) {
    const d = random(); unit.state.edit = initProgram(); unit.state.edit[20] = d[20];
    let page = Uint8Array.from(unit.state.edit);
    for (const p of program.params) for (const m of p.send(d[p.offset], ctx, d) ?? []) { unit.handle(m); page = program.receive(m, page, ctx) ?? page; }
    assert.deepEqual(unit.state.edit, d); assert.deepEqual(page, d);
  }
  for (const p of PARAMS.filter((x) => x.cc)) { const d = initProgram(), r = paramRange(p.dynamic ? { ...p, ...p.dynamic(d) } : p); for (let v = r.min; v <= r.max; v++) { d[p.offset] = v; const c = toCC(p, d); assert.ok(c >= 0 && c < 128); assert.equal(heard(d, p.cc, c)[p.offset], v, p.label); } }
  assert.equal(program.receive([0xb1, 35, 60], initProgram(), ctx), null); program.receive([0xc2, 4], initProgram(), ctx); assert.equal(ctx.loaded.has('program'), false);
});

test('programs: read, store with a copy, read back, put back; factory ones are only read; settings', async () => {
  const { unit, api, put } = open(), d = random();
  assert.deepEqual(await program.slots.fetch(api, 1, 9), unit.state.banks[0][9]); assert.equal(unit.state.bank, 0); assert.equal(await program.slots.fetchName(api, 0, 1), program.name(unit.state.banks[1][1]));
  const old = Uint8Array.from(unit.state.banks[1][12]), out = program.slots.store(0, 12, ctx, d);
  assert.equal(await def.beforeWrite(api, out), true); assert.deepEqual(read(Array.from(put[0].bytes)).data, old); api.send(out); assert.equal(await program.slots.stored(api, 0, 12, d), true); assert.deepEqual(unit.state.edit, d);
  await program.actions.find((x) => x.label === 'Put back').run(api); assert.deepEqual(unit.state.banks[1][12], old);
  assert.deepEqual(program.slots.store(1, 12, ctx, d), []); assert.equal(program.slots.slotLabel(0, 29), '93'); assert.equal(def.fullDump.length, 31);
  const s = Uint8Array.of(0, 1, 9, 0, 1, 16); for (const m of settings.params[2].send(9, ctx, s)) unit.handle(m); assert.deepEqual(unit.state.settings, s); assert.equal(settings.params[5].send(3, ctx, s), null);
});

test('translator: exact on the same unit, close from others', () => {
  for (let i = 0; i < 20; i++) { const d = random(); assert.deepEqual(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), initProgram()).data, d); }
  const r = program.fromCommon({ kind: 'effect', effects: { distortion: { type: 'Fuzz', drive: 0.9 }, delay: { type: 'Tape', time: 0.25, feedback: 0.4, level: 0.5 }, modulation: { type: 'Phaser', depth: 0.3 }, reverb: { type: 'Hall', level: 0.5 } } }, initProgram()).data;
  assert.deepEqual([r[9], r[19], r[20], r[26], r[27], r[32], r[33]], [13, 1, 2, 1, 1, 1, 6]);
});
