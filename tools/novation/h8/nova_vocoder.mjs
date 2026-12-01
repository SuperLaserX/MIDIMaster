// Nova OS 4.1: who reads the performance's vocoder bytes 5 and 8 (message 1B / 1C)? The vocoder block lives in
// the performance at +148h (the slot of part 8: the Nova has 6 parts; its transmitter 16ECC sends the block as
// 1B / 1C and fills part slots 7-8 of message 05 / 07 with copies of parts 5-6). This marks bytes 5 and 8 of the
// edit buffer's block, runs the emulated OS through everything a user or a MIDI stream can do, and records each
// instruction that reads the edit buffer's two bytes (whatever they hold) or a marked byte in a RAM copy of the
// block found on the way, and each instruction that writes the edit buffer's two bytes. Readers and writers are
// listed by address, so block copies (receiver, transmitter, flash load) stand apart from a use.
// Result 2026-11-30: copies only (docs/devices/novation-nova.md, "Vocoder bytes 5 and 8").
//
//   node tools/novation/h8/nova_vocoder.mjs [--quick]
import { factory, exchange, press, knob, globalChannel, watch } from './novation.mjs';

const VOC = 0x37122; // the performance edit buffer (36FDA) + 148h: the vocoder routine E3CE loads it (mov.l #37122)
const BYTES = [5, 8];
const MARK = { 5: 0x5a, 8: 0x3c };

export function trace({ quick = false, log = console.log } = {}) {
  const m = factory('nova');
  const ch = globalChannel(m);
  const hdr = (t) => [0xf0, 0, 0x20, 0x29, 1, 0x21, 0x7f, t];
  const nrpn = (c, lsb, v, msb = 0) => [0xb0 | c, 99, msb, 0xb0 | c, 98, lsb, 0xb0 | c, 6, v];
  const select = (bank, i) => [0xb0 | ch, 0, 0, 0xb0 | ch, 32, bank, 0xc0 | ch, i];

  // ---- readers: every read of the edit buffer's bytes 5 / 8, and of a copy while it holds the marked byte
  const readers = new Map(); // pc -> {addrs: Set, n}
  const writers = new Map(); // pc -> {bytes: Set, values: Set, n}: writes into bytes 5 / 8 of the edit buffer's block
  const kOf = new Map(); // watched address -> 5 | 8
  const live = new Set(); // watched addresses that hold the marked byte now
  let hits = [];
  const rewatch = () => {
    // the edit buffer's block and every RAM copy of the marked block (21h, then the two markers)
    const add = (a) => { for (const k of BYTES) { kOf.set(a + k, k); if (m.mem[a + k] === MARK[k]) live.add(a + k); } };
    add(VOC);
    const scan = (s, e) => { for (let a = s; a < e - 9; a++) if (m.mem[a + 5] === MARK[5] && m.mem[a + 8] === MARK[8] && m.mem[a] === 0x21) add(a); };
    scan(0x20000, 0x200000); scan(0xa00000, 0xa40000); scan(0xfffd00, 0xffff00);
    hits = watch(m, [...kOf.keys()].map((a) => [a, a + 1]));
  };
  const collect = () => {
    for (const h of hits) {
      if (h.w) {
        // the edit buffer's own bytes stay marked while the marker is written back (05 + 1B, 1C, a selection of the
        // marked performance); a copy elsewhere counts only until anything writes over it (the scan finds it again)
        if ((h.a === VOC + 5 || h.a === VOC + 8) && h.v === MARK[kOf.get(h.a)]) live.add(h.a); else live.delete(h.a);
        if (h.a === VOC + 5 || h.a === VOC + 8) { const w = writers.get(h.pc) || { bytes: new Set(), values: new Set(), n: 0 }; w.bytes.add(h.a - VOC); w.values.add(h.v); w.n++; writers.set(h.pc, w); }
        continue;
      }
      if (!live.has(h.a) && h.a !== VOC + 5 && h.a !== VOC + 8) continue; // the edit buffer's bytes count whatever they hold
      const r = readers.get(h.pc) || { addrs: new Set(), n: 0 };
      r.addrs.add(h.a); r.n++; readers.set(h.pc, r);
    }
    hits.length = 0;
  };
  const send = (bytes, opt) => { const out = exchange(m, bytes, { quiet: 8e6, ...opt }); collect(); return out; };

  // ---- the marked block
  const r = exchange(m, [...hdr(0x08), 0xf7]);
  const perf = Array.from(r.find((x) => x[7] === 0x05));
  const marked = Array.from(r.find((x) => x[7] === 0x1b));
  marked[8 + 5] = MARK[5]; marked[8 + 8] = MARK[8];
  const markIn = () => send([...perf, ...marked]);
  markIn();
  const ok = BYTES.every((k) => m.mem[VOC + k] === MARK[k]);
  log(`marked: the edit buffer block at ${VOC.toString(16)} = ${Buffer.from(m.mem.subarray(VOC, VOC + 16)).toString('hex')}${ok ? '' : ' (MARKERS NOT FOUND)'}`);

  const scenarios = [
    ['05 + 1B received (the editor\'s Send)', () => markIn()],
    ['running idle (DSP updates, display)', () => m.run(quick ? 3e8 : 2e9)],
    ['current performance request (08)', () => send([...hdr(0x08), 0xf7])],
    ['notes, bend, wheels, pressure, sustain on all 16 channels', () => {
      for (let c = 0; c < 16; c++) {
        send([0x90 | c, 60, 100, 0x90 | c, 64, 90, 0xe0 | c, 0, 100, 0xb0 | c, 1, 90, 0xd0 | c, 80, 0xb0 | c, 64, 127]);
        send([0x80 | c, 60, 0, 0x80 | c, 64, 0, 0xb0 | c, 64, 0, 0xe0 | c, 0, 64, 0xb0 | c, 1, 0]);
      }
    }],
    ['Voc freeze on parts 1-6 (Sus/sw2), notes held with the sustain pedal and released', () => {
      const p = perf.slice();
      for (let i = 0; i < 6; i++) p[8 + 20 + 44 * i + 4] = 89;
      send([...p, ...marked]);
      for (let c = 0; c < 16; c++) send([0x90 | c, 60, 100, 0xb0 | c, 64, 127, 0x80 | c, 60, 0, 0xb0 | c, 64, 0]);
      markIn();
    }],
    ['stored into performance A 7 (07 + 1C), read back (13 01 07), selected, bank request (12 01)', () => {
      send(nrpn(ch, 1, 121)); // Memory protect off
      send([...hdr(0x07), 1, 7, ...perf.slice(8, -1), 0xf7, ...hdr(0x1c), 1, 7, ...marked.slice(8, -1), 0xf7]);
      rewatch();
      send([...hdr(0x13), 1, 7, 0xf7]);
      send(select(1, 7), { quiet: 30e6 });
      rewatch();
      send([...hdr(0x12), 1, 0xf7], { quiet: 30e6, max: 2e10 });
    }],
    ['total data request (11)', () => { if (!quick) send([...hdr(0x11), 0xf7], { quiet: 30e6, max: 4e10 }); }],
    ['Copy banks (CC 99 = 127, 1D 7F), performance B 7 selected', () => {
      send([0xb0 | ch, 99, 127, ...hdr(0x1d), 0x7f, 0xf7], { quiet: 30e6, max: 2e10 });
      rewatch();
      send(select(2, 7), { quiet: 30e6 });
    }],
    ['every performance of banks A and B selected', () => {
      for (const b of [1, 2]) for (let i = 0; i < (quick ? 8 : 128); i++) { send(select(b, i)); if (i % 8 === 0) rewatch(); }
      markIn();
    }],
    ['every CC 1-127 (not bank select, NRPN, data entry, local control) with 0, 64, 127 on the global channel and parts 1-6', () => {
      const chans = [ch, 0, 1, 2, 3, 4, 5].filter((c, i, a) => a.indexOf(c) === i);
      for (const c of chans) {
        for (let n = 1; n < 128; n++) {
          if ([32, 98, 99, 6, 38, 122].includes(n)) continue;
          send([0xb0 | c, n, 0, 0xb0 | c, n, 64, 0xb0 | c, n, 127]);
        }
        markIn(); rewatch();
      }
    }],
    ['every NRPN 0-127 with every value 0-127 on the global channel (packed NRPN 1 without Memory protect On)', () => {
      for (let n = 0; n < 128; n++) {
        const all = [];
        for (let v = 0; v < 128; v += quick ? 16 : 1) if (!(n === 1 && v === 120)) all.push(...nrpn(ch, n, v));
        send(all, { quiet: 20e6, max: 4e10 });
        if (n % 8 === 7) { send(select(1, 7), { quiet: 30e6 }); markIn(); rewatch(); }
      }
      send(nrpn(ch, 1, 121));
    }],
    ['every panel switch pressed, the knobs turned after each', () => {
      for (let s = 0; s < 128; s++) {
        markIn(); rewatch();
        press(m, s, { hold: 10e6, after: 20e6 });
        for (const k of quick ? [0, 21] : [0, 1, 2, 3, 21, 55, 56]) { knob(m, k, 0, { after: 4e6 }); knob(m, k, 127, { after: 4e6 }); }
        collect();
      }
    }],
    ['program mode (bank 5 program 0), then performance A 7 again', () => {
      send(select(5, 0), { quiet: 30e6 });
      m.run(5e8); collect();
      send(select(1, 7), { quiet: 30e6 });
    }],
  ];

  const report = [];
  for (const [name, fn] of scenarios) {
    const before = readers.size;
    const t = Date.now();
    rewatch();
    fn();
    collect();
    const line = `${name}: ${readers.size - before} new reader(s), ${kOf.size} watched addresses (${((Date.now() - t) / 1000).toFixed(0)} s)`;
    report.push(line); log(line);
  }
  m.setWatch(null);
  return { readers, writers, watched: kOf, report, ok };
}

if (process.argv[1]?.endsWith('nova_vocoder.mjs')) {
  const { readers, writers } = trace({ quick: process.argv.includes('--quick') });
  console.log('\nwriters of bytes 5 / 8 of the edit buffer block (pc: bytes, values):');
  for (const [pc, w] of [...writers.entries()].sort((a, b) => a[0] - b[0])) console.log(`  ${pc.toString(16)}: ${w.n} write(s) of byte ${[...w.bytes].join(', ')}, values ${[...w.values].map((v) => v.toString(16)).join(' ')}`);
  console.log('\nreaders of vocoder bytes 5 / 8 (pc: reads, addresses):');
  for (const [pc, r] of [...readers.entries()].sort((a, b) => a[0] - b[0])) console.log(`  ${pc.toString(16)}: ${r.n} read(s) of ${[...r.addrs].map((a) => a.toString(16)).join(' ')}`);
}
