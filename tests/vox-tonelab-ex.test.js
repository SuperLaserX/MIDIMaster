// Vox ToneLab EX: the maker's table, messages, the demo unit, stores with a copy, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { M, read, pack, unpack, PARAMS, SIZE, MODELS, initProgram, slotText } from '../js/devices/defs/vox-tonelab-ex.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const [program] = def.objects, ctx = { channel: 0 };
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initProgram(); for (const p of PARAMS) { const r = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : r.min + rnd(r.max - r.min + 1)); } return d; };

const BOOK = 're/docs_found/Vox/ToneLab/ToneLabEX_midi.txt';
test('the table of the maker: every byte, its limits, its messages', { skip: !fs.existsSync(BOOK) }, () => {
  const all = fs.readFileSync(BOOK, 'latin1'), table = all.slice(all.indexOf('[ TABLE 1 ]')); let n = 0;
  for (const m of table.matchAll(/^\| (\d\d)(?:~\d\d)?\s+\|\s+(.+?)\s+\|\s+([0-9A-F]+)~([0-9A-F]+)\s+\|/gm)) {
    const p = PARAMS.find((x) => x.offset === Number(m[1]) && !x.bits); assert.ok(p, m[2]);
    const list = p.options?.map(([v]) => v), [min, max] = list ? [Math.min(...list), Math.max(...list)] : [p.min, p.max];
    assert.deepEqual([min, max], [parseInt(m[3], 16), parseInt(m[4], 16)], `${m[1]} ${m[2]}`); n++;
  }
  assert.equal(n, 21);
  for (const [b, name] of [...table.matchAll(/ b(\d)  \|\s+(\S.*?)\s+\|\s+00,01/g)].map((m) => [Number(m[1]), m[2]])) assert.ok(PARAMS.some((p) => p.offset === 0 && p.shift === b), name);
  for (const m of table.slice(table.indexOf('Target')).matchAll(/^\|\s+(?:26\s+\|\s+Target|\|)\s+\|\s+([0-9A-F]{2})(?:([~,])([0-9A-F]{2}))?\s+\|/gm)) {
    const a = parseInt(m[1], 16), b = m[3] ? parseInt(m[3], 16) : a; for (let v = a; v <= b; v++) assert.ok(PARAMS.find((p) => p.key === 'p26').options.some(([o]) => o === v), String(v));
  }
});

test('every byte has one place; groups and tabs exist; the lists have the counts of the manual', () => {
  const bits = new Uint8Array(SIZE), groups = new Set(program.layout.map((l) => l.group));
  for (const p of program.params) { const m = p.bits ? ((1 << p.bits) - 1) << p.shift : 255; for (let i = 0; i < (p.size || 1); i++) { assert.equal(bits[p.offset + i] & m, 0, p.key); bits[p.offset + i] |= m; } assert.ok(groups.has(p.group), p.key); }
  assert.ok(bits.every((b) => b === 255)); assert.equal(MODELS.length, 44); assert.equal(new Set(MODELS).size, 44);
});

test('messages: as the document writes them; damaged ones are refused', () => {
  const d = random(), hex = (m) => m.map((x) => x.toString(16).padStart(2, '0')).join(' ');
  assert.equal(M.now(d).length, 45); assert.equal(M.store(7, d).length, 47); assert.deepEqual(read(M.store(7, d)), { f: 0x4c, n: 7, data: d }); assert.deepEqual(read(M.now(d)).data, d);
  assert.equal(hex(M.askMode()), 'f0 42 30 00 01 10 12 f7'); assert.equal(hex(M.ask(99)), 'f0 42 30 00 01 10 1c 20 63 f7'); assert.equal(hex(M.go(true, 3)), 'f0 42 30 00 01 10 4e 01 03 f7');
  const b = Uint8Array.from({ length: 32 }, () => rnd(256)); assert.deepEqual(unpack(pack(b)), b); assert.ok(pack(b).every((x) => x < 128));
  assert.equal(read(M.now(d).slice(0, -2)), null); assert.equal(read([...M.store(100, d)]), null); assert.equal(def.recognise([0xf0, 0x42, 0x30, 0, 1, 0x34, 0x12, 0xf7]), false);
  assert.ok(def.skipOnSend([0xf0, 0x42, 0x30, 0, 1, 0x10, 0x11, 0, 5, 0xf7])); assert.equal(def.skipOnSend(M.store(7, d)), null); assert.equal(slotText(true, 99), '50-4'); assert.equal(slotText(false, 0), '01-1');
});

const open = () => {
  const unit = def.simulate(), put = [], heard = new Set(), api = { ctx, g: { entry: { id: 'vox-tonelab-ex' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { on: (_k, f) => heard.add(f), off: (_k, f) => heard.delete(f), send: async (m) => { api.sent.push(Array.from(m)); return unit.handle(m); } } }, sent: [], toast() {}, confirm: async () => true,
    send: (ms) => { for (const m of ms) unit.handle(m); }, request: async (b, ok, get) => { const r = unit.handle(b).find(ok); if (!r) throw new Error('none'); return get(r); } };
  return { unit, api, put, heard };
};
test('the page: reads, sends and stores; a copy first, read back, put back', async () => {
  const { unit, api, put, heard } = open(), d = random();
  assert.deepEqual(await program.fetch(api), unit.state.edit); await program.fetch(api); assert.equal(heard.size, 1);
  for (const f of heard) f(null, M.go(false, 4)); assert.deepEqual(api.sent, [M.askNow()]); // the pedals chose another program
  const p = PARAMS.find((x) => x.key === 'p24'); for (const m of program.params.find((x) => x.key === 'p24').send(0, ctx, d)) unit.handle(m); assert.equal(readParam(unit.state.edit, p), readParam(d, p));
  const old = Uint8Array.from(unit.state.user[42]), m = program.slots.store(0, 42, ctx, d);
  assert.equal(await def.beforeWrite(api, [m]), true); assert.deepEqual(read([...put[0].bytes]).data, old); unit.handle(m); assert.equal(await program.slots.stored(api, 0, 42, d), true);
  await program.actions.find((x) => x.label === 'Put back').run(api); assert.deepEqual(unit.state.user[42], old);
  assert.deepEqual(program.slots.store(1, 42, ctx, d), []); assert.equal(program.slots.writable(1), false);
  assert.deepEqual(await program.slots.fetch(api, 1, 9), unit.state.presets[9]); assert.equal(await program.slots.fetchName(api, 0, 1), program.name(unit.state.user[1]));
  assert.equal(def.fullDump.length, 100);
});

test('translator: exact on the same unit, close from others', () => {
  for (let i = 0; i < 20; i++) { const d = random(); assert.deepEqual(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), initProgram()).data, d); }
  const r = program.fromCommon({ kind: 'effect', effects: { distortion: { type: 'Fuzz', drive: 0.9 }, delay: { type: 'Tape', time: 0.25, feedback: 0.4, level: 0.5 }, modulation: { type: 'Phaser', depth: 0.3 }, reverb: { type: 'Hall', level: 0.5 } } }, initProgram()).data, g = (k) => readParam(r, PARAMS.find((p) => p.key === k));
  assert.deepEqual([g('p5'), g('p21'), g('p24'), g('p22'), g('p16'), g('p14'), g('on4'), g('on5')], [24, 1, 500, 15, 3, 2, 1, 1]);
});
