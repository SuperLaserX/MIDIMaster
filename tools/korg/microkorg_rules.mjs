// What the microKorg OS 1.03 rewrites when it takes a program (40 into the edit buffer): every byte of a program
// of each voice mode set to test values, loaded, read back from the edit buffer; each byte that comes back other
// than sent is recorded with what it became. Also: a vocoder program loaded over a synth one and back.
//
//   node tools/korg/microkorg_rules.mjs [OUT.json] [--modes=0,2,3]   (re/microkorg/work/load_rules.json; about 20 minutes:
//   a load runs about 0.5 M cycles; the result is written after each part)
import { writeFileSync } from 'node:fs';
import { MicrokorgOs } from './microkorg_machine.mjs';

const P = 254;
const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) || 're/microkorg/work/load_rules.json';
const MODES = (args.find((a) => a.startsWith('--modes='))?.slice(8) || '0,2,3').split(',').map(Number);
const save = () => writeFileSync(OUT, JSON.stringify(out));
const os = new MicrokorgOs();
const flash = os.flashPrograms();
const baseOf = (mode) => { for (let i = 0; i < 128; i++) { const d = flash.slice(i * P, (i + 1) * P); if (((d[16] >> 4) & 3) === mode) return { n: i, d }; } return null; };
const load = (d) => { const r = os.load(0x40, d).map((x) => x[4]); return { r, got: os.edit() }; };
const out = { bytes: {}, swaps: [] };
for (const mode of MODES) {
  const base = baseOf(mode);
  load(base.d);
  const rules = {};
  for (let o = 12; o < P; o++) {
    for (const v of [0x00, 0x01, 0x10, 0x7f, 0x80, 0xff]) {
      const d = Uint8Array.from(base.d);
      d[o] = v;
      if (o === 16) continue; // the voice mode: below
      const { got } = load(d);
      const changed = [];
      for (let i = 0; i < P; i++) if (got[i] !== d[i]) changed.push([i, d[i], got[i]]);
      if (changed.length) { (rules[o] ??= []).push({ v, changed }); load(base.d); }
    }
  }
  out.bytes[mode] = { base: base.n, rules };
  console.log('mode', mode, 'bytes rewritten:', Object.keys(rules).join(' '));
  save();
}
// byte 16: voice mode and bits 6-7 for every value
const b16 = [];
for (const mode of [0, 2, 3]) {
  const base = baseOf(mode);
  for (let v = 0; v < 256; v += 16) {
    const d = Uint8Array.from(base.d); d[16] = v;
    load(baseOf(mode).d);
    const { got } = load(d);
    b16.push({ mode, v, got16: got[16], others: [...got].map((x, i) => (x !== d[i] && i !== 16 ? i : -1)).filter((i) => i >= 0).length });
  }
}
out.byte16 = b16;
// timbre voice bits (16 b6-7) against the two Assign modes in Layer
const lay = baseOf(2);
out.timbreVoice = [];
for (const a1 of [0, 1, 2]) for (const a2 of [0, 1, 2]) for (const tv of [0, 1, 2, 3]) {
  const d = Uint8Array.from(lay.d);
  d[16] = (d[16] & 0x3f) | (tv << 6);
  d[39] = (d[39] & 0x3f) | (a1 << 6);
  d[147] = (d[147] & 0x3f) | (a2 << 6);
  const { got } = load(d);
  out.timbreVoice.push({ a1, a2, tv, got: got[16] >> 6 });
}
// a vocoder program over a synth one, a synth over a vocoder, the same kind again
for (const [a, b] of [[0, 3], [3, 0], [3, 3], [2, 3], [3, 2]]) {
  load(baseOf(a).d);
  const d = baseOf(b).d;
  const { got } = load(d);
  const changed = [];
  for (let i = 0; i < P; i++) if (got[i] !== d[i]) changed.push([i, d[i], got[i]]);
  out.swaps.push({ from: a, to: b, changed });
  console.log('swap', a, '->', b, changed.length, JSON.stringify(changed.slice(0, 12)));
}
writeFileSync(OUT, JSON.stringify(out));
console.log('written', OUT);
