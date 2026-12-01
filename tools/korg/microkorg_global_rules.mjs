// What the microKorg OS 1.03 keeps of a global dump (51): every byte set to test values, sent, read back (0E)
// and from the flash user memory; then Memory Protect: set on the unit (RAM), a 51 / 11 / 4C sent.
//
//   node tools/korg/microkorg_global_rules.mjs [OUT.json]     (re/microkorg/work/global_rules.json)
import { writeFileSync } from 'node:fs';
import { MicrokorgOs, RAM } from './microkorg_machine.mjs';

const OUT = process.argv[2] || 're/microkorg/work/global_rules.json';
const os = new MicrokorgOs();
const g0 = os.global();
const out = { base: Array.from(g0), bytes: {} };
for (let o = 0; o < 200; o++) {
  if (o >= 72 && o !== 72 && o !== 199 && o % 16) continue; // the program change map: a few entries
  for (const v of [0x00, 0x01, 0x05, 0x7f, 0x80, 0xff]) {
    const g = Uint8Array.from(g0); g[o] = v;
    const r = os.load(0x51, g).map((x) => x[4]);
    const ch = os.channel;
    const back = os.global();
    const fl = os.flashGlobal();
    const changed = [];
    for (let i = 0; i < 200; i++) if (!back || back[i] !== g[i]) changed.push([i, g[i], back ? back[i] : null, fl[i]]);
    if (changed.length || r.join() !== '35') {
      (out.bytes[o] ??= []).push({ v, answer: r, channel: ch, changed });
      // put the start back (on the channel the unit now uses; SysEx and Memory Protect as before)
      os.m.mem[RAM.global + 16] |= 0x80; os.m.mem[RAM.global + 5] &= 0xfe;
      os.load(0x51, g0);
    }
  }
}
console.log('global bytes the OS does not keep as sent:', Object.keys(out.bytes).join(' '));
writeFileSync(OUT, JSON.stringify(out));
// Memory Protect on the unit (WRITE PROTECT): what each write does
os.m.mem[RAM.global + 5] |= 1;
const prog = os.program();
out.protect = {
  w11: os.write(3).map((x) => x[4]), w40: os.load(0x40, prog).map((x) => x[4]), w51: os.load(0x51, g0).map((x) => x[4]),
  w4c: os.load(0x4c, os.programs()).map((x) => x[4]), after51: os.m.mem[RAM.global + 5] & 1,
};
console.log('protect', JSON.stringify(out.protect));
writeFileSync(OUT, JSON.stringify(out));
