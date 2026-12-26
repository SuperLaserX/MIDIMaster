// Mutable Instruments Ambika: the settings through the memory of the unit's own system in an emulator, its knobs in the editor, a file that it saved,
// the values of a program in the voicecard. Skipped without the firmware (tools/mutable/ambika.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, M, RAM, initProgram, putName, programName, readCardFile } from '../js/devices/defs/mutable-instruments-ambika.js';
import { skip, tool, connect, hex, sample, valuesOf, readParam, writeParam } from './helpers/mutable-instruments-ambika-emu.js';

const [program, , settings] = def.objects, S = 196, G = RAM.settings;

test('Ambika: every value of the settings goes in, is used and comes back; other systems are left alone', { skip }, async () => {
  const b = connect(), ctx = await b.know(), d = Uint8Array.from(ctx.data.global), ram = (at, n = 1) => b.u.u.data.slice(at, at + n); assert.equal(hex(d), hex(ram(G, 16)));
  for (const p of I.G_PARAMS.filter((x) => !x.readOnly)) for (const v of [...valuesOf(p)].reverse()) { const last = readParam(d, p); writeParam(d, p, v); if (p.key === 'g1' && [3, 4].includes(v)) { writeParam(d, p, last); continue; } b.all(p.send(v, ctx, d)); assert.equal(hex(ram(G, 16)), hex(d), `${p.key} = ${v}`); }
  assert.equal(hex(await settings.fetch(b.api)), hex(d));
  // the filter: without NRPN a change goes whole
  const nr = I.G_PARAMS.find((p) => p.key === 'in4'), cut = I.P_PARAMS.find((p) => p.key === 'p16'); writeParam(d, nr, 0); b.all(nr.send(0, ctx, d)); ctx.data.global = d; const q = new Uint8Array(212); q.set(b.program(0)); q[16] = 41;
  const out = cut.send(41, ctx, q); assert.equal(out[0][0], 0xf0); b.all(I.nrpn(0, 16, 77)); assert.notEqual(b.program(0)[16], 77, 'stopped'); b.all(out); assert.equal(b.program(0)[16], 41);
  // a system with its memory elsewhere
  const real = b.api.request; b.api.request = async (m, ok, dec) => real(m[6] === 0x1f ? M.peek((m[8] << 4 | m[9]) + (m[10] << 12 | m[11] << 8) + 3, m[7]) : m, ok, dec);
  await settings.fetch(b.api); assert.equal(I.unit.known, false); assert.equal(cut && settings.params.find((p) => p.key === 'g1').send(0, ctx, d), null); assert.ok(settings.warning()); b.api.request = real; await settings.fetch(b.api); assert.equal(I.unit.known, true);
});

test('Ambika: a knob of the unit reaches the editor; the voicecard gets the values; a file that the unit saved', { skip }, async () => {
  const card = new tool.Fat16().put('/PROGRAM/BANK/A/009.PRO', new Uint8Array(4)), b = connect({ card }), ctx = await b.know(); I.unit.part = 0; b.send(M.poke(G + 1, 2)); b.u.ms(100); b.take(); b.sent = [];
  const d = new Uint8Array(212); d.set(b.program(0)); let now = d; b.sent = [];
  for (const [k, v] of [[3, 100], [3, 800], [2, 300], [2, 900]]) { b.u.pots[k] = v; b.u.ms(200); b.take(); }
  const bytes = b.sent.filter((x) => !Array.isArray(x)); b.sent = []; assert.ok(bytes.length > 5, 'the unit sends its knobs');
  let st = 0, part = []; for (const x of bytes) { if (x >= 0xf8) continue; if (x & 0x80) { st = x; part = []; continue; } part.push(x); if (part.length === 2) { now = program.receive([st, ...part], now, ctx) ?? now; part = []; } }
  assert.equal(hex(now.slice(0, S)), hex(b.program(0))); assert.notEqual(hex(now), hex(d), 'something moved');
  // voicecard 1 plays part 1
  const x = sample(I.P_PARAMS, initProgram(), 9); b.u.ms(300); b.u.voices[0].length = 0; b.all(program.sendAll.build(x)); b.u.ms(300); assert.ok(hex(b.u.voices[0]).length > 200);
  // saved on the unit
  b.u.key(8, 600); b.u.key(4, 300); b.u.key(7, 3000); const f = card.list().find((n) => /\/PROGRAM\/BANK\/A\/000\.PRO$/.test(n)); assert.ok(f, card.list().join(' '));
  const file = readCardFile(card.get(f)); assert.equal(file.type, 'PRO'); const [got] = I.programsIn(file); assert.equal(hex(got.data.slice(0, S)), hex(x.slice(0, S)));
});
