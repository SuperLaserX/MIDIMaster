// The bytes the MIDI implementation calls dummy / not used (12-13, 18, timbre +11 and +52-107, vocoder +11, +13 and
// 180-253; it calls 142-253 dummy, but the E.F. hold levels run to 179 and the OS reads them): does the microKorg
// OS 1.03 use them? Two runs of the emulated OS that differ only in these bytes (sent
// with 40) are compared over the whole RAM after loading, playing notes, the arpeggiator, turning every knob and a
// program write; only the bytes themselves (in the program buffers), the SysEx receive buffer (4023A0-40258F, the
// message as it came), the flash write staging buffer (430900-4309FF) and the stack (FFFB00-FFFBFF, temporaries)
// may differ. The global the same way: its dummy bytes 6, 7, 12, 13, 59 and the not used bits of 2, 5, 8, 9, 16, 17
// sent with 51, then notes, control changes, a program change and the GLOBAL / MIDI pages (the global itself and
// its copies left out: RAM, the user memory image for the flash write, the unpacked message). Results: re/microkorg/work/unused.json.
//
//   node tools/korg/microkorg_unused.mjs [OUT.json]
import { writeFileSync } from 'node:fs';
import { MicrokorgOs, RAM } from './microkorg_machine.mjs';
import { pack } from '../../js/devices/defs/korg-ms2000.js';

const OUT = process.argv[2] || new URL('../../re/microkorg/work/unused.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const h = (x) => x.toString(16);
const BUFFERS = [0x4027b8, 0x4028b6, 0x4029b4, 0x402ab2]; // synth edit / compare, vocoder edit / compare
const MESSAGE = [[0x4023a0, 0x402590], [0x430900, 0x430a00], [0xfffb00, 0xfffc00]];
export function dummies(mode) {
  const out = [12, 13, 18];
  if (mode === 3) { out.push(38 + 11, 38 + 13); for (let o = 180; o < 254; o++) out.push(o); } else for (const b of [38, 146]) { out.push(b + 11); for (let o = 52; o < 108; o++) out.push(b + o); }
  return out;
}
function run(base, mode, fill) {
  const os = new MicrokorgOs();
  const m = os.m;
  const d = Uint8Array.from(base);
  for (const o of dummies(mode)) d[o] = fill(o);
  os.send([0xf0, 0x42, 0x30 | os.channel, 0x58, 0x40, ...pack(d), 0xf7]);
  m.run(5e6);
  const snaps = [];
  const snap = (label) => snaps.push([label, m.mem.slice(0x400000, 0x480000), m.mem.slice(0xffdc00, 0xfffc00)]);
  snap('load');
  for (const n of [48, 60, 64, 67, 72]) { m.send([0x90, n, 100]); m.run(1e6); }
  m.run(4e6); snap('notes');
  for (const n of [48, 60, 64, 67, 72]) m.send([0x80, n, 0]);
  m.run(2e6);
  m.press('arpeggiator'); m.send([0x90, 60, 90, 0x90, 64, 90]); m.run(12e6); m.send([0x80, 60, 0, 0x80, 64, 0]); m.press('arpeggiator'); snap('arpeggiator');
  for (let page = 1; page < 20; page++) { m.editPage(page, 0.4e6); for (let k = 0; k < 5; k++) { m.ad[3 + k] = 900; m.run(0.2e6); m.ad[3 + k] = 100; m.run(0.2e6); } }
  snap('knobs');
  os.write(5); m.run(2e6); snap('write');
  return snaps;
}
// the global: dummy bytes and the not used bits (Table 6)
export const GLOBAL_UNUSED = { 2: 0xfe, 5: 0xfa, 6: 0xff, 7: 0xff, 8: 0xfc, 9: 0xf0, 12: 0xff, 13: 0xff, 16: 0x7c, 17: 0xba, 59: 0xff };
function runGlobal(base, fill) {
  const os = new MicrokorgOs();
  const m = os.m;
  const g = Uint8Array.from(base);
  for (const [o, mask] of Object.entries(GLOBAL_UNUSED)) g[o] = (g[o] & ~mask) | (fill(Number(o)) & mask);
  os.send([0xf0, 0x42, 0x30 | os.channel, 0x58, 0x51, ...pack(g), 0xf7]);
  m.run(5e6);
  const snaps = [];
  const snap = (label) => snaps.push([label, m.mem.slice(0x400000, 0x480000), m.mem.slice(0xffdc00, 0xfffc00)]);
  snap('load');
  for (const n of [48, 60, 64]) { m.send([0x90 | os.channel, n, 100]); m.run(1e6); }
  for (const n of [48, 60, 64]) m.send([0x80 | os.channel, n, 0]);
  for (let cc = 0; cc < 96; cc += 5) { m.send([0xb0 | os.channel, cc, 64]); m.run(0.1e6); }
  m.send([0xe0 | os.channel, 0, 80]); m.run(1e6); snap('notes and controls');
  os.send([0xc0 | os.channel, 3]); m.run(12e6); snap('program change');
  for (const page of [20, 21]) { m.editPage(page, 0.4e6); for (let k = 0; k < 5; k++) { m.ad[3 + k] = 900; m.run(0.2e6); m.ad[3 + k] = 100; m.run(0.2e6); } }
  snap('GLOBAL and MIDI pages');
  return snaps;
}
// the global and its copies: RAM 402BB0, the user memory image built for the flash write (430000 "KORG 01 00 58 02",
// the global at 430010) and the unpacked 51 (440000)
const GLOBAL_COPIES = [RAM.global, 0x430010, 0x440000];
const skipGlobal = (a) => GLOBAL_COPIES.some((c) => a >= c && a < c + 200 && GLOBAL_UNUSED[a - c] !== undefined) || MESSAGE.some(([x, y]) => a >= x && a < y);
const skip = (a, mode) => BUFFERS.some((b) => a >= b && a < b + 254 && dummies(mode).includes(a - b)) || MESSAGE.some(([x, y]) => a >= x && a < y);

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('tools/korg/microkorg_unused.mjs');
if (isMain) {
  const all = new MicrokorgOs().flashPrograms();
  const first = (mode) => { for (let i = 0; i < 128; i++) if (((all[i * 254 + 16] >> 4) & 3) === mode) return all.slice(i * 254, (i + 1) * 254); return null; };
  const out = {};
  for (const mode of [0, 2, 3]) {
    const A = run(first(mode), mode, () => 0);
    const B = run(first(mode), mode, (o) => (o * 37 + 11) & 0xff);
    out[mode] = A.map(([label, ra, ia], i) => {
      const [, rb, ib] = B[i];
      const diff = [];
      for (let k = 0; k < ra.length; k++) if (ra[k] !== rb[k] && !skip(0x400000 + k, mode)) diff.push(h(0x400000 + k));
      for (let k = 0; k < ia.length; k++) if (ia[k] !== ib[k] && !skip(0xffdc00 + k, mode)) diff.push(h(0xffdc00 + k));
      return { label, differences: diff.length, first: diff.slice(0, 20) };
    });
    console.log('voice mode', mode, out[mode].map((x) => `${x.label} ${x.differences}`).join(', '));
  }
  const g0 = new MicrokorgOs().global();
  const GA = runGlobal(g0, () => 0), GB = runGlobal(g0, (o) => (o * 53 + 29) & 0xff);
  out.global = GA.map(([label, ra, ia], i) => {
    const [, rb, ib] = GB[i];
    const diff = [];
    for (let k = 0; k < ra.length; k++) if (ra[k] !== rb[k] && !skipGlobal(0x400000 + k)) diff.push(h(0x400000 + k));
    for (let k = 0; k < ia.length; k++) if (ia[k] !== ib[k] && !skipGlobal(0xffdc00 + k)) diff.push(h(0xffdc00 + k));
    return { label, differences: diff.length, first: diff.slice(0, 20) };
  });
  console.log('global', out.global.map((x) => `${x.label} ${x.differences}`).join(', '));
  writeFileSync(OUT, JSON.stringify({ dummies: { 0: dummies(0), 2: dummies(2), 3: dummies(3), global: GLOBAL_UNUSED }, runs: out }, null, 1));
  console.log('->', OUT);
}
