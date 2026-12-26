// Mutable Instruments Ambika: the memory card. The unit's own system in an emulator, with a card, loads the files that the editor writes and writes files
// that the editor reads. Skipped without the firmware (tools/mutable/ambika.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, M, initProgram, initMulti, putName, programName, programFile, multiFile, readCardFile } from '../js/devices/defs/mutable-instruments-ambika.js';
import { skip, tool, connect, hex, sample } from './helpers/mutable-instruments-ambika-emu.js';

const [program, multi] = def.objects, S = 196;
const make = (k, name) => putName(sample(I.P_PARAMS, initProgram(), k), name);

test('Ambika: programs of the card: read with put back, an empty number, the names of a bank', { skip }, async () => {
  const card = new tool.Fat16(), a = make(3, 'Night Bass'), c = make(5, 'Glass 15 chars!'); card.put('/PROGRAM/BANK/A/000.PRO', programFile(a)); card.put('/PROGRAM/BANK/C/127.PRO', programFile(c));
  const b = connect({ card }), ctx = await b.know(); I.unit.part = 0;
  const m = Uint8Array.from(ctx.data.multi); m[4] = 1; b.send(M.multi(m)); ctx.data.multi = b.multi(); // parts 1 and 2 on channel 1: both load it, both get their sound back
  const was = [0, 1, 2].map((p) => hex(b.program(p)));
  assert.equal(hex((await program.slots.fetch(b.api, 1, 0)).slice(0, S)), hex(a.slice(0, S))); assert.equal(hex((await program.slots.fetch(b.api, 3, 127)).slice(0, S)), hex(c.slice(0, S)));
  await assert.rejects(program.slots.fetch(b.api, 2, 5), /did not load/);
  assert.deepEqual([0, 1, 2].map((p) => hex(b.program(p))), was, 'the parts have their sounds again');
  await assert.rejects(program.slots.scanBank(b.api, 1, () => {}), /library page/);
  b.u.key(8, 600); b.take(); const names = [];
  await I.scanCard(b.api, 1, (i, n) => { names[i] = n; }, 4); assert.deepEqual(names.slice(0, 2), ['Night Bass', '']); assert.deepEqual([0, 1, 2].map((p) => hex(b.program(p))), was);
  b.all(program.slots.recall(3, 127, ctx)); assert.equal(hex(b.program(0)), hex(c.slice(0, S)), 'Play loads it');
});

test('Ambika: a multi from a card file of the editor', { skip }, async () => {
  const card = new tool.Fat16(), parts = [0, 1, 2, 3, 4, 5].map((p) => make(p + 2, `P${p}`)), m = sample(I.M_PARAMS, initMulti(), 4); card.put('/MULTI/BANK/B/007.MUL', multiFile({ multi: m, parts }, 'All six'));
  const b = connect({ card }); b.all(multi.slots.recall(2, 7)); b.u.ms(400); b.take();
  assert.equal(hex(b.multi()), hex(m)); parts.forEach((d, p) => assert.equal(hex(b.program(p)), hex(d.slice(0, S)), `part ${p + 1}`));
});
