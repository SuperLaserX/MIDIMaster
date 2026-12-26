// Kurzweil units and messages that are not theirs: a request and a stored object, with every wrong header, go whole into the receiver
// of the unit's own operating system. The PC2 and PC1X, the K2500, the KSP8 and the K1000 family are here; the PC3, PC361 and the
// PC4, K2700 and K2088 are in kurzweil-pc3-emu, kurzweil-pc361-emu and kurzweil-pc4-emu. Skipped where a unit's files are not here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { build, parse, MSG } from '../js/devices/defs/kurzweil-k2000-protocol.js';
import { wrongWays, checkHeaders } from './helpers/kurzweil-header.js';

const from = async (file) => { const u = new URL(`../tools/${file}`, import.meta.url); return existsSync(u) ? import(u) : null; };
const PC = await from('kurzweil/pc_unit.mjs'), K25 = await from('kurzweil/k25_unit.mjs'), KSP = await from('ksp8/unit.mjs'), K1 = await from('k1000/board.mjs');
const why = (there) => (there ? false : 'the operating system and its tools are not here');
const defOf = async (id) => (await import(`../js/devices/defs/${id}.js`)).default, sysex = (list) => list.filter((m) => m[0] === 0xf0);
const hex = (b) => Buffer.from(b).toString('hex');

/** The units with the K2000's messages: F0 07 device product message. */
async function k2Family(def, ask, { type, id, slot, models, product = 0x78 }) {
  const o = def.objects[0], ctx = { deviceId: 0, channel: 0, names: {} }, own = (m) => { const b = Uint8Array.from(m); b[3] = product; return b; };
  const held = () => { const m = ask(own(build.read(0, type, id))).map((r) => { const x = Uint8Array.from(r); x[3] = 0x78; return parse(x); }).find((r) => r?.msg === MSG.WRITE); return m ? `${m.objName}: ${hex(m.data)}` : 'nothing'; };
  const ways = wrongWays({ device: 2, model: 3, models }), write = sysex(o.slots.store(...slot, ctx, o.setName?.(o.init(), 'Header Test') ?? o.init()));
  assert.ok(write.length); assert.notEqual(await checkHeaders({ ways, say: ask, held, request: own(build.dir(0, type, 1)), write }), 'nothing');
  const load = own(build.read(0, type, id)), whole = ask(load).at(-1), bad = Uint8Array.from(write[0]), was = held(); bad[bad.length - 2] ^= 1;
  assert.ok(whole.length > 20); const said = ask(bad).map((r) => r[4]); assert.ok(!said.includes(MSG.DACK), `a wrong checksum: ${said}`); assert.equal(held(), was, 'a wrong checksum changes nothing');
}

for (const [model, id] of [['pc2_76', 'kurzweil-pc2'], ['pc1x', 'kurzweil-pc1x']]) test(`${id}: what is not its own is ignored`, { skip: why(PC?.present(model)) }, async () => {
  const b = PC.boot(model), say = (m) => PC.ask(b, m); await k2Family(await defOf(id), say, { type: 138, id: 134, slot: [1, 5], models: [0x79, 0x40, 0x33] });
  // the PC1X hears the KSP8's product number too: whatever comes, it answers with a macro for a KSP8 and does nothing itself
  const held = () => say(build.dir(0, 138, 135)).map(hex).join(), was = held(), ksp8 = build.new(0, 138, 135, 100, 0, 'Wrong unit'); ksp8[3] = 0x32;
  assert.deepEqual(say(ksp8).map((r) => [r[3], r[4]]), model === 'pc1x' ? [[0x32, MSG.LOADMACRO]] : []); assert.equal(held(), was);
});
test('kurzweil-k2500: what is not its own is ignored', { skip: why(K25?.present()) }, async () => {
  const b = K25.boot(); await k2Family(await defOf('kurzweil-k2500'), (m) => K25.ask(b, m), { type: 132, id: 205, slot: [2, 5], models: [0x79, 0x40, 0x32] });
});
test('kurzweil-ksp8: what is not its own is ignored', { skip: why(KSP?.present()) }, async () => {
  const u = new KSP.Unit(), say = (m) => { const r = u.ask(m); if (r.length && [MSG.LOAD, MSG.WRITE].includes(m[4])) u.b.run(2500); return r; }; // it is busy after a studio
  await k2Family(await defOf('kurzweil-ksp8'), say, { type: 145, id: 205, slot: [2, 5], models: [0x79, 0x40, 0x33], product: 0x32 });
  // but a K2000's messages are taken as its own (docs/devices/kurzweil-ksp8.md): two units on one line need two device IDs
  const [r] = u.ask(build.dir(0, 145, 1)); assert.deepEqual([r[3], r[4]], [0x32, MSG.INFO]);
});

const UNITS = [['kurzweil-1000px', 'pro1_8'], ['kurzweil-1000sx', 'pro2_8'], ['kurzweil-1000hx', 'pro3_23'], ['kurzweil-1000gx', 'gx8'], ['kurzweil-k1200', 'pro76'], ['kurzweil-k1000-os2', 'k1000v21']];
for (const [id, image] of UNITS) test(`${id}: what is not its own is ignored (${image})`, { skip: why(K1?.present(image)) }, async () => {
  const { askDump, opening } = await import('../js/devices/defs/kurzweil-k1000-codec.js'), def = await defOf(id), b = new K1.Board(image, { big: true }), o = def.objects.find((x) => x.key === 'program'), ctx = { deviceId: 0, channel: 0, names: {} };
  b.run(2500);
  const say = (m) => { const at = b.out.length; b.send(Array.from(m)); b.run(m.length * 0.32 + Math.max(def.gapAfter(Uint8Array.from(m)), 120)); return b.out.slice(at).filter((v) => v < 0xf8); };
  const heard = (m) => { const v = say(m); return v.length ? [v] : []; };
  const { slotOf } = await import('../js/devices/defs/kurzweil-k1000-params.js'), { T } = await import('../js/devices/defs/kurzweil-k1000-model.js');
  const d = o.init(); o.nameField.set(d, 'HeaderTest');
  const write = sysex(o.slots.store(...slotOf(T.PROGRAM, 200), ctx, d)), held = () => String(Buffer.from(b.ram).includes('HeaderTest'));
  assert.equal(held(), 'false');
  const request = image === 'k1000v21' ? opening(0)[0] : askDump(0, T.PROGRAM, 1); // OS 2.1 knows no request without a conversation
  // a request names the product, a conversation (open, packets) only the maker and the device
  assert.equal(await checkHeaders({ ways: wrongWays({ device: 2, model: image === 'k1000v21' ? null : 3, models: [0x79, 0x40, 0x32] }), writeWays: wrongWays({ device: 2, model: null }), say: heard, held, request, write }), 'true');
});
