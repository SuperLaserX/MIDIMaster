// What a program write (11 00 pp) does in the microKorg OS 1.03 (tools/korg/microkorg_machine.mjs): programs with
// random bytes (every byte but the name and the voice mode, in a Single, a Layer and a vocoder program; the lane
// knob bytes also at 0, 1, 2 and out of range) go into the edit buffer (40), are read back (10), written (11) and
// the flash program compared with the edit buffer. Recorded for tests/korg-microkorg.test.js, which checks unitWrite
// (js/devices/defs/korg-microkorg.js) against every case.
//
//   node tools/korg/microkorg_write_rules.mjs [OUT.json] [--n=20]    (re/microkorg/work/write_rules.json)
import { writeFileSync } from 'node:fs';
import { MicrokorgOs } from './microkorg_machine.mjs';
import { pack } from '../../js/devices/defs/korg-ms2000.js';
import { _test } from '../../js/devices/defs/korg-microkorg.js';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) || new URL('../../re/microkorg/work/write_rules.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const N = Number(args.find((a) => a.startsWith('--n='))?.slice(4) || 20);
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed >> 7; };
const hex = (b) => Buffer.from(b).toString('hex');

const os = new MicrokorgOs();
const all = os.flashPrograms();
const first = (mode) => { for (let i = 0; i < 128; i++) if (((all[i * 254 + 16] >> 4) & 3) === mode) return all.slice(i * 254, (i + 1) * 254); return null; };
const cases = [];
let same = 0;
for (const mode of [0, 2, 3]) {
  for (let n = 0; n < N; n++) {
    const d = Uint8Array.from(first(mode));
    for (let o = 12; o < 254; o++) if (o !== 16) d[o] = rnd() & 0xff;
    for (const b of [38, 146]) for (let lane = 0; lane < 3; lane++) d[b + 54 + lane * 18] = [0, 1, 2, 3, 30, 31, 127, 128, 255][(n + lane) % 9];
    os.send([0xf0, 0x42, 0x30 | os.channel, 0x58, 0x40, ...pack(d), 0xf7]);
    const edit = os.program();
    const answer = os.write(5).map((r) => r[4]);
    const flash = os.flashPrograms().slice(5 * 254, 6 * 254);
    const model = _test.unitWrite(Uint8Array.from(edit));
    const ok = model.every((x, i) => x === flash[i]);
    if (ok) same++;
    cases.push({ mode, edit: hex(edit), flash: hex(flash), answer, ok });
  }
  console.log('mode', mode, 'done');
}
writeFileSync(OUT, JSON.stringify({ cases }));
console.log(`${same} of ${cases.length} writes as unitWrite models them ->`, OUT);
