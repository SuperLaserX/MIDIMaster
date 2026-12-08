// The Multi-Trak's own OS (2.2 ROM) run on tools/sequential/sixtrak_board.mjs (MultiTrak) against the editor's messages.
// usage: node tools/sequential/check_multitrak.mjs ROM [OUT.json]
//   MIDI is switched on as the panel does (mode 1 at 0x4CFC; mode 0 is MIDI off). Then: programs written by the editor
//   land in their slots (0x4500 + 19 * pp); requests are answered with the editor's own messages; a program change
//   unpacks the program into the voice (0x4200 + 0x20 * voice) as the editor's fields; the Voices object (Multi mode,
//   a program per voice); the block dumps (all programs and stacks, stacks, sequences) have the editor's sizes.
import { readFileSync, writeFileSync } from 'node:fs';
import { MultiTrak } from './sixtrak_board.mjs';
import def, { programFrame, requestFrame, decodeProgram, PARAMS, initProgram, PROGRAM_SIZE, WIDTHS, getField, isBlock } from '../../js/devices/defs/sequential-multi-trak.js';

const b = new MultiTrak(readFileSync(process.argv[2]));
for (let k = 0; k < 400 && b.cr !== 0x95 && b.cr !== 0xb5; k++) b.run(1_000_000);
b.settle();
b.mem[0x4cfc] = 1; // MIDI mode 1 (omni), as set on the panel
b.takeSent();
const res = { stores: [], requests: [], heard: [], voices: [], blocks: [] };
let seed = 11;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const progs = [initProgram()];
for (let k = 0; k < 9; k++) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const p of PARAMS) p.set(d, Math.floor(rnd() * ((p.max ?? (p.options ? p.options.length - 1 : 1)) + 1)));
  progs.push(d);
}
const slots = [0, 1, 42, 63, 77, 98, 99, 10, 50, 5];
progs.forEach((d, k) => {
  b.send(programFrame(d, slots[k])); b.settle({ quiet: 200000 });
  res.stores.push({ pp: slots[k], ok: b.ramAt(0x4500 + 19 * slots[k], 19).every((x, i) => x === d[i]) });
});
for (const [k, pp] of slots.entries()) {
  b.send(requestFrame(pp)); b.settle({ quiet: 300000 });
  const sent = b.takeSent(), want = programFrame(progs[k], pp);
  res.requests.push({ pp, ok: sent.length === want.length && sent.every((x, i) => x === want[i]) });
}
// a program change plays the stored program: voice 1's buffer holds its 30 fields, so every parameter reads back
for (const [k, pp] of slots.entries()) {
  b.send([0xc0, pp]); b.settle({ quiet: 150000 });
  const e = b.ramAt(0x4200, 30);
  const fieldsOk = WIDTHS.every((_, f) => e[f] === getField(progs[k], f));
  res.heard.push({ pp, ok: fieldsOk });
}
b.takeSent();
// the Voices object: Multi mode on basic channel 3, a program per voice
{
  const vo = def.objects[1];
  const Q = (key) => vo.params.find((p) => p.key === key);
  const d = vo.init();
  const send = (p, v) => { d[p.offset] = v; const out = vo.sendParam(p, v, d, { channel: 0 }); if (out) b.send([].concat(out).flat()); b.settle({ quiet: 150000 }); };
  send(Q('base'), 2);
  send(Q('mode'), 4);
  slots.slice(0, 6).forEach((pp, i) => send(Q(`prog${i}`), pp));
  res.mode = b.mem[0x4cfc];
  res.voices = slots.slice(0, 6).map((pp, i) => ({ voice: i + 1, pp, ok: WIDTHS.every((_, f) => b.mem[0x4200 + 0x20 * i + f] === getField(progs[i], f)) }));
  b.takeSent();
}
for (const pp of [0x64, 0x78, 0x7f]) {
  b.send(requestFrame(pp)); b.settle({ quiet: 400000 });
  const sent = b.takeSent();
  res.blocks.push({ pp: pp.toString(16), length: sent.length, ok: isBlock(sent, pp) });
}
const line = (a) => a.map((x) => `${x.pp ?? x.voice}:${x.ok}`).join(' ');
console.log('stores', line(res.stores));
console.log('requests', line(res.requests));
console.log('heard after a program change', line(res.heard));
console.log('voices (mode', res.mode, ')', line(res.voices));
console.log('blocks', res.blocks.map((x) => `${x.pp}:${x.length}:${x.ok}`).join(' '));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(res, null, 1));
const all = [...res.stores, ...res.requests, ...res.heard, ...res.voices, ...res.blocks].every((x) => x.ok) && res.mode === 4;
process.exit(all ? 0 : 1);
