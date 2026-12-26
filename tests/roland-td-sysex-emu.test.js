// The drum units that take no SysEx but the identity request (TD-9, TD-15, TD-11, TD-25, TD-30, SPD-30, HPD-20): whole messages, F0 to F7, judged by the
// units' own OS (tools/roland/td/unit.mjs). TD-9, SPD-30 and HPD-20: in and out at the serial port of the MIDI sockets. The start-up of the others does not
// open that port here, so the message goes to the routine of the OS that gets every finished SysEx message. Skipped without tools/ and the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let T = null, why = '';
try { T = await import('../tools/roland/td/unit.mjs'); } catch (err) { why = `no emulator here (${err.code ?? err.message})`; }
/** Routine (message address, length) and "send" (address, length) of the units whose port stays closed; then what the start-up would have set: the board's
 *  answer to "is this a TD-11?", or the Device ID 17 (10h) in the settings. */
const ROUTINE = { td15: [0x0c139610, 0x0c0b8190, (b) => b.breaks.set(0x0c142884, () => b.ret(0))], td11: [0x0c139638, 0x0c0b8190, () => {}], td25: [0x0c1bc59c, 0x0c0def14, (b) => b.cpu.w8((b.call(0x0c1b6f54) >>> 0) + 0x327, 16)], td30: [0x0c1a627c, 0x0c0e542c, (b) => b.cpu.w8((b.call(0x0c1afc38) >>> 0) + 0x327, 16)] };
const sum = (b) => (128 - (b.reduce((a, x) => a + x, 0) & 127)) & 127;
const roland = (model, cmd) => [0xf0, 0x41, 0x10, ...model, cmd, 0, 0, 0, 0, 0, 0, 0, 16, sum([16]), 0xf7];

for (const id of ['td9', 'spd30', 'hpd20', 'td15', 'td11', 'td25', 'td30']) test(`${id.toUpperCase()}: answers a whole identity request as the editor expects, and no other SysEx`, { skip: why || false, timeout: 240000 }, async (t) => {
  let u; try { u = T.boot(id, { model: [0, 0, 0], cycles: ROUTINE[id] ? 3e8 : 6e8 }); } catch (err) { if (err.code !== 'ENOENT') throw err; t.skip('no firmware here'); return; }
  const m = await import(`../js/devices/defs/roland-${id}.js`), def = m.default, { b } = u;
  let ask = u.send;
  if (ROUTINE[id]) {
    const [take, send, start] = ROUTINE[id], AT = 0x0fff0000, out = []; start(b);
    b.breaks.set(send, () => { out.push(Array.from({ length: b.cpu.r[5] }, (_, i) => b.cpu.r8((b.cpu.r[4] >>> 0) + i))); return b.ret(0); });
    ask = (msg) => { out.length = 0; msg.forEach((v, i) => b.cpu.w8(AT + i, v)); b.call(take, AT, msg.length); return [...out]; };
  }
  const own = def.identity.family;
  for (const dev of [0x7f, 0x10]) { const got = ask([0xf0, 0x7e, dev, 6, 1, 0xf7]); assert.equal(got.length, 1, `device ID ${dev}`); assert.deepEqual([...got[0]].slice(0, 8), [0xf0, 0x7e, 0x10, 6, 2, 0x41, ...own]); assert.equal(got[0].at(-1), 0xf7); }
  for (const msg of [[0xf0, 0x7e, 0x11, 6, 1, 0xf7], [0xf0, 0x7e, 0x7f, 6, 2, 0xf7], [0xf0, 0x7d, 0x7f, 6, 1, 0xf7], ...[0x11, 0x12].flatMap((cmd) => [roland([0, 0, own[0]], cmd), roland([0, own[0]], cmd)])]) assert.deepEqual(ask(msg), [], msg.map((x) => x.toString(16)).join(' '));
});
