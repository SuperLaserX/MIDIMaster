// The Six-Trak's own OS (v1.1 ROM) run on tools/sequential/sixtrak_board.mjs against the editor's messages.
// usage: node tools/sequential/check_sixtrak.mjs ROM [OUT.json]
//   1. boot from reset; 2. every program the editor writes (F0 01 05 pp ...) lands in slot pp (0x4480 + 16 * pp) as the
//   editor's 16 bytes; 3. the editor's request (F0 01 00 pp F7) is answered with the editor's program message;
//   4. the acknowledge F0 01 7F F7.
import { readFileSync, writeFileSync } from 'node:fs';
import { SixTrak } from './sixtrak_board.mjs';
import def, { programFrame, requestFrame, decodeProgram, PARAMS, initProgram, PROGRAM_SIZE } from '../../js/devices/defs/sequential-six-trak.js';

const rom = readFileSync(process.argv[2]);
const b = new SixTrak(rom);
const res = { boot: {}, stores: [], requests: [], ack: null };
b.run(64_000_000); b.settle({ quiet: 400000 });
res.boot = { cycles: b.cpu.cycles, pc: b.cpu.pc.toString(16), sentAtBoot: b.takeSent(), unknown: Object.fromEntries([...b.unknown].slice(0, 20)) };
console.log('boot', res.boot.pc, 'sent', res.boot.sentAtBoot.length, 'unknown', JSON.stringify(res.boot.unknown));

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const progs = [initProgram()];
for (let k = 0; k < 9; k++) { const d = new Uint8Array(PROGRAM_SIZE); for (const p of PARAMS) p.set(d, Math.floor(rnd() * ((p.max ?? 1) + 1))); progs.push(d); }
const slots = [0, 1, 42, 63, 77, 98, 99, 10, 50, 5];
progs.forEach((d, k) => {
  const pp = slots[k];
  b.send(programFrame(d, pp));
  b.settle({ quiet: 200000 });
  const got = b.ramAt(0x4480 + 16 * pp, 16);
  const ok = Buffer.compare(Buffer.from(got), Buffer.from(d)) === 0;
  res.stores.push({ pp, ok, editor: Buffer.from(d).toString('hex'), unit: Buffer.from(got).toString('hex'), sent: b.takeSent() });
});
console.log('stores', res.stores.map((s) => `${s.pp}:${s.ok}`).join(' '));
for (const [k, pp] of slots.entries()) {
  b.send(requestFrame(pp));
  b.settle({ quiet: 300000 });
  const sent = b.takeSent();
  const want = programFrame(progs[k], pp);
  const ok = sent.length === want.length && sent.every((x, i) => x === want[i]);
  res.requests.push({ pp, ok, sent: Buffer.from(sent).toString('hex'), want: Buffer.from(want).toString('hex') });
}
console.log('requests', res.requests.map((s) => `${s.pp}:${s.ok}`).join(' '));
b.send([0xf0, 0x01, 0x7f, 0xf7]);
b.settle({ quiet: 200000 });
res.ack = b.takeSent();
console.log('ack', Buffer.from(res.ack).toString('hex'));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(res, null, 1));
process.exit(res.stores.every((s) => s.ok) && res.requests.every((s) => s.ok) ? 0 : 1);
