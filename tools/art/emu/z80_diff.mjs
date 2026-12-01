// Differential check of the JS Z80 (z80.mjs) against the Python core the ART generator used (tools/art/z80.py): random
// memory, random registers, a few hundred steps per case, the registers and the memory writes compared after every
// step. A case stops before what only one core models: HALT, DI / EI, RETN / RETI, IM, LD A,I / A,R, I/O.
//
//   node tools/art/emu/z80_diff.mjs [cases] [steps]      (needs python; a development check, not a test)
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Z80 } from './z80.mjs';

const N = Number(process.argv[2] || 300), STEPS = Number(process.argv[3] || 200);
let seed = 0x2545f491;
const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed; };
const mem0 = new Uint8Array(0x10000).map(() => rnd() & 0xff);
const cases = Array.from({ length: N }, () => {
  const r8 = () => rnd() & 0xff, r16 = () => rnd() & 0xffff;
  return { steps: STEPS, regs: { a: r8(), f: r8(), b: r8(), c: r8(), d: r8(), e: r8(), h: r8(), l: r8(), ix: r16(), iy: r16(), sp: r16(), pc: r16() } };
});
const dir = mkdtempSync(join(tmpdir(), 'z80diff-'));
writeFileSync(join(dir, 'mem.bin'), mem0);
writeFileSync(join(dir, 'cases.json'), JSON.stringify(cases));
const py = fileURLToPath(new URL('./z80_diff.py', import.meta.url));
execFileSync('python', ['-I', py, join(dir, 'mem.bin'), join(dir, 'cases.json'), join(dir, 'out.json')], { stdio: 'inherit' });
const ref = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
rmSync(dir, { recursive: true });

/** Opcodes only one of the cores models (stop the case before them). */
function skip(m, pc) {
  const at = (k) => m[(pc + k) & 0xffff];
  let o = at(0), k = 0;
  while (o === 0xdd || o === 0xfd) { k++; o = at(k); if (k > 1) return 'DD DD'; }
  if (o === 0x76 || o === 0xf3 || o === 0xfb || o === 0xd3 || o === 0xdb) return 'halt/di/ei/io';
  if (o === 0xed) {
    if (k) return 'DD ED';
    const e = at(1);
    if ((e & 0xc7) === 0x45 || (e & 0xc7) === 0x46 || e === 0x57 || e === 0x5f || e === 0x47 || e === 0x4f) return 'retn/im/ir';
    if ((e & 0xc6) === 0x40) return 'in/out (c)';
    if ((e & 0xe4) === 0xa0 && (e & 3) >= 2) return 'block io';
    if (!((e >= 0x40 && e < 0x80) || ((e & 0xe4) === 0xa0 && (e & 3) < 2))) return 'ed nop';
  }
  return null;
}

let compared = 0, steps = 0, bad = 0;
const skips = {};
const hex = (v, n = 2) => v.toString(16).padStart(n, '0');
for (let i = 0; i < N; i++) {
  const m = mem0.slice();
  let writes = [];
  const cpu = new Z80({ read: (a) => m[a], write: (a, v) => { m[a] = v; writes.push([a, v]); }, input: (p) => (p & 0xff) ^ 0x5a, output: () => {}, irq: () => false });
  Object.assign(cpu, cases[i].regs, { a2: 0, f2: 0 }); // the Python core starts its alternate registers at 0
  for (let s = 0; s < ref[i].length; s++) {
    const why = skip(m, cpu.pc);
    if (why) { skips[why] = (skips[why] || 0) + 1; break; }
    const want = ref[i][s];
    if (want.error) { skips['python error'] = (skips['python error'] || 0) + 1; break; }
    const pc0 = cpu.pc, code = Array.from({ length: 4 }, (_, k) => hex(m[(pc0 + k) & 0xffff])).join(' ');
    writes = [];
    // a repeating block instruction runs to its end in one Python step
    const block = m[pc0] === 0xed && (m[(pc0 + 1) & 0xffff] & 0xe4) === 0xa0;
    do cpu.step(); while (block && (m[(pc0 + 1) & 0xffff] & 0x10) && cpu.pc === pc0);
    steps++;
    // the block instructions' X / Y flags (undocumented) are not kept by the Python core
    if (block) { want[3] &= ~0x28; cpu.f &= ~0x28; }
    // (a push writes the high byte first, as the Z80 does; the Python core the low byte: compare the writes as a set)
    const order = (w) => w.slice().sort((x, y) => x[0] - y[0]);
    want[12] = order(want[12]);
    const got = [cpu.pc, cpu.sp, cpu.a, cpu.f, cpu.b, cpu.c, cpu.d, cpu.e, cpu.h, cpu.l, cpu.ix, cpu.iy, order(writes)];
    const names = ['pc', 'sp', 'a', 'f', 'b', 'c', 'd', 'e', 'h', 'l', 'ix', 'iy', 'writes'];
    const d = names.filter((_, k) => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
    if (d.length) {
      bad++;
      if (bad <= 25) console.log(`case ${i} step ${s} at ${hex(pc0, 4)} [${code}]: ${d.map((n) => `${n} js ${JSON.stringify(got[names.indexOf(n)])} py ${JSON.stringify(want[names.indexOf(n)])}`).join(', ')}`);
      break;
    }
  }
  compared++;
}
console.log(`${compared} cases, ${steps} steps compared, ${bad} differences; stopped before: ${JSON.stringify(skips)}`);
