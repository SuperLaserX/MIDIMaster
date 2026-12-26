// Mutable Instruments Ambika: the unit's own system (1.0) in an emulator takes and gives what the editor writes: programs, parts, multi, single changes.
// Skipped without the firmware (tools/mutable/ambika.mjs). Whole messages, F0 to F7, go into the unit's own receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, kindOf, msg, M, initProgram, initMulti } from '../js/devices/defs/mutable-instruments-ambika.js';
import { skip, connect, hex, sample } from './helpers/mutable-instruments-ambika-emu.js';

const [program, multi] = def.objects, S = 196;

test('Ambika: one write, one request; wrong headers, sums and lengths are ignored', { skip }, () => {
  const b = connect(), d = sample(I.P_PARAMS, initProgram(), 1), was = b.program(2);
  for (const at of [1, 2, 3, 4, 5]) { const m = M.patch(d, 2); m[at] ^= 5; b.send(m); const q = M.askProgram(2); q[at] ^= 5; b.sent = []; b.send(q); b.u.ms(250); b.take(); assert.ok(!b.sent.some((x) => Array.isArray(x) && kindOf(x) === 1), `header ${at}`); }
  const bad = M.patch(d, 2); bad[bad.length - 2] ^= 1; b.send(bad); b.send([...M.patch(d, 2).slice(0, -5), 0xf7]); assert.equal(hex(b.program(2)), hex(was));
  const others = [0, 1, 3, 4, 5].map((p) => hex(b.program(p)));
  b.all(program.sendAll.build(d).map((m) => { const x = [...m]; x[7] = 3; return x; })); assert.equal(hex(b.program(2)), hex(d.slice(0, S)), 'patch and part go in and come back');
  assert.deepEqual([0, 1, 3, 4, 5].map((p) => hex(b.program(p))), others, 'the other parts stay');
  b.send(msg(0x02, 5, d.slice(120, 192))); assert.equal(hex(b.program(4).slice(120, 192)), hex(d.slice(120, 192)));
});

test('Ambika: every value of the multi goes in and comes back; a voicecard belongs to one part', { skip }, () => {
  const b = connect(); let d = initMulti();
  for (let k = 0; k < 6; k++) { d = sample(I.M_PARAMS, d, k); b.send(multi.sendAll.build(d)[0]); assert.equal(hex(b.multi()), hex(d), `round ${k}`); }
  const both = Uint8Array.from(d); both[3] = 0x3f; both[7] = 0x03; b.send(M.multi(both)); const r = b.multi(); assert.equal(r[3], 0x3f); assert.equal(r[7], 0, 'the unit gives the voicecard to the first part');
});

test('Ambika: the whole unit: all messages one after the other, without a loss', { skip }, () => {
  const b = connect(), parts = [0, 1, 2, 3, 4, 5].map((p) => sample(I.P_PARAMS, initProgram(), 3 + p)), m = sample(I.M_PARAMS, initMulti(), 2);
  b.all(I.wholeMsgs({ multi: m, parts }));
  const got = []; b.ask(M.askAll(), (r) => { if (def.fullDump[0].accept(r)) got.push(r); return got.length === 13; }); const back = I.wholeOf(got); assert.equal(hex(back.multi), hex(m)); back.parts.forEach((d, p) => assert.equal(hex(d.slice(0, S)), hex(parts[p].slice(0, S)), `part ${p + 1}`));
});
