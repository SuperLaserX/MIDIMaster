// The MAX's sequencer memory against its own OS (MAX 5 ROM) in the board model (tools/sequential/sixtrak_board.mjs, Max).
// usage: node tools/sequential/check_max_seq.mjs ROM [OUT.json]
//   The ROM's own demo (copied in at a cold start, 0x0119) is read with the editor's codec; a memory built by the editor
//   (js/devices/defs/sequential-six-trak.js MAX_SEQUENCES: two sequences of six tracks, the first running across the
//   RAM split at 0x4800 -> 0x8000) is loaded with F0 01 08 7F and kept; a request answers it byte for byte; the panel's
//   sequencer switches (matrix row 8 on port 4: bit 0 plays, bit 5 picks sequence 2) play it: each track's voice takes
//   its keys (0x40A0 + voice: key = note - 35, bit 7 the gate) at the editor's ticks and loops at its length. A tick is
//   256 / speed interrupts of the board's timer (its period an assumption of the model).
import { readFileSync, writeFileSync } from 'node:fs';
import { Max, BOARDS } from './sixtrak_board.mjs';
import { MAX_SEQUENCES as C, requestFrame } from '../../js/devices/defs/sequential-six-trak.js';
import { MAX_LAYOUT, memoryBytes } from '../../js/devices/defs/sequential-trak-sequences.js';

const [romPath, out] = process.argv.slice(2);
const rom = readFileSync(romPath);
let press = null; // [row, bit] held on the panel
function boot(byteT = 2000) {
  // the switch matrix: the row in port 10h's low nibble, read on port 4 (idle 0: nothing pressed)
  const b = new Max(rom, { byteT, ports: { 0x04: (x) => (press && ((x.outs.get(0x10) ?? 0) & 15) === press[0] ? 1 << press[1] : 0) } });
  for (let k = 0; k < 400 && b.cr !== 0x95 && b.cr !== 0xb5; k++) b.run(1_000_000);
  b.settle({ quiet: 400000 });
  b.takeSent();
  return b;
}
const at = (i) => { let o = i; for (const [x, y] of MAX_LAYOUT.segments) { if (o < y - x) return x + o; o -= y - x; } return -1; };
const memOf = (b) => Uint8Array.from({ length: memoryBytes(MAX_LAYOUT) }, (_, i) => b.mem[at(i)]);
const load = (b, mem) => { b.send(C.frameOf(mem)); b.settle({ quiet: 400000 }); for (let k = 0; k < 60; k++) b.run(1_000_000); b.settle({ quiet: 400000 }); b.takeSent(); };
const tap = (b, key) => { press = key; b.run(400000); press = null; b.run(400000); };
const res = {};

// the ROM's demo, as the OS put it in RAM at the cold start
let b = boot();
const demo = C.parse(memOf(b));
res.demo = { ok: demo.sequences.every((s) => s.valid && s.ended) && demo.sequences[0].end === demo.sequences[1].start && demo.sequences[0].end >= 0x8000,
  sequences: demo.sequences.map((s) => ({ events: s.events.length, length: s.length, speed: s.speed, programs: s.tracks.map((t) => t.program).join(',') })) };

// sequence 1 long enough to run across the split (0x45E4-0x47FF holds 270 events): an arpeggio on track 1 and a
// chord on tracks 2-4; sequence 2: a run on track 6 with a gap of more than 127 ticks (a 7F FC event)
const seq1 = [];
for (let i = 0; i < 150; i++) seq1.push({ tick: i * 6, track: 0, note: [48, 55, 60, 64][i % 4], down: true }, { tick: i * 6 + 4, track: 0, note: [48, 55, 60, 64][i % 4], down: false });
[60, 64, 67].forEach((note, t) => seq1.push({ tick: 0, track: t + 1, note, down: true }, { tick: 880, track: t + 1, note, down: false }));
const seq2 = [];
[72, 74, 76, 77, 79].forEach((note, i) => seq2.push({ tick: 6 + i * 12, track: 5, note, down: true }, { tick: 12 + i * 12, track: 5, note, down: false }));
seq2.push({ tick: 200, track: 5, note: 84, down: true }, { tick: 210, track: 5, note: 84, down: false });
const mem = C.build({ sequences: [{ events: seq1, length: 900, speed: 0x200, tracks: [0, 1, 2, 3, 0xff, 0xff].map((program) => ({ program, volume: 15 })) },
  { events: seq2, length: 240, speed: 0x180 }], stacks: [] });
const parsed = C.parse(mem);
res.split = { ok: parsed.sequences[0].end >= 0x8000, end: parsed.sequences[0].end.toString(16) };

b = boot();
load(b, mem);
res.kept = { ok: memOf(b).every((x, i) => x === mem[i]) };
b.send(requestFrame(0x7f)); b.settle({ quiet: 600000 });
res.request = { ok: (() => { const s = b.takeSent(); const f = C.frameOf(mem); return s.length === f.length && s.every((x, i) => x === f[i]); })() };

// playback: the voices' key / gate bytes against the editor's events
res.playback = [];
for (const [n, keys] of [[0, [[8, 0]]], [1, [[8, 5], [8, 0]]]]) {
  b = boot();
  load(b, mem);
  const want = parsed.sequences[n];
  const T = (BOARDS.max.timer.period * 256) / want.speed; // T-states a tick
  const seen = [];
  const write = b.write.bind(b);
  b.write = (a, v) => { if (a >= 0x40a0 && a < 0x40a6 && b.mem[a] !== v) seen.push({ cyc: b.cpu.cycles, voice: a - 0x40a0, key: v & 0x7f, down: !!(v & 0x80) }); write(a, v); };
  for (const k of keys.slice(0, -1)) tap(b, k);
  seen.length = 0;
  press = keys.at(-1); b.run(400000); press = null;
  const t0 = b.cpu.cycles;
  b.run(Math.round((want.length * 2 + 30) * T));
  // a key down, or a key up of a key that was down (the gate bit cleared)
  const heard = seen.filter((e, i) => e.down || seen.slice(0, i).some((x) => x.down && x.voice === e.voice)).map((e) => ({ ...e, tick: (e.cyc - t0) / T }));
  const k = want.events.length;
  const passes = [heard.slice(0, k), heard.slice(k, 2 * k)];
  const wantSorted = [...want.events.map((e) => ({ voice: e.track, key: e.key, down: e.down, tick: e.tick }))].sort((x, y) => x.tick - y.tick || x.voice - y.voice || (x.down ? 1 : 0) - (y.down ? 1 : 0));
  const ok = (p) => {
    if (p.length !== k) return false;
    const got = [...p].sort((x, y) => x.tick - y.tick);
    const used = new Set();
    const match = wantSorted.map((w) => { const i = got.findIndex((e, j) => !used.has(j) && e.voice === w.voice && e.key === w.key && e.down === w.down); used.add(i); return i; });
    if (match.some((i) => i < 0)) return false;
    const offs = wantSorted.map((w, i) => got[match[i]].tick - w.tick).sort((x, y) => x - y);
    const med = offs[Math.floor(k / 2)];
    return offs.every((o) => Math.abs(o - med) <= 3);
  };
  const period = passes[1][0] && passes[0][0] ? passes[1][0].tick - passes[0][0].tick : 0;
  res.playback.push({ seq: n + 1, ok: ok(passes[0]) && ok(passes[1]) && Math.abs(period - want.length) <= 3, events: k, heard: heard.length, period: +period.toFixed(2), length: want.length,
    first: passes[0].slice(0, 16).map((e) => `${e.tick.toFixed(1)}:v${e.voice + 1}:${e.key}${e.down ? 'v' : '^'}`).join(' ') });
}

console.log('the ROM demo read with the codec', res.demo.ok, JSON.stringify(res.demo.sequences));
console.log('sequence 1 runs across the split (ends at', res.split.end, ')', res.split.ok);
console.log('memory kept after the load and restart', res.kept.ok);
console.log('request answered with the editor\'s memory', res.request.ok);
for (const p of res.playback) console.log(`sequence ${p.seq}: ${p.ok} (${p.heard} voice changes for ${p.events} events a pass, loop ${p.period} / ${p.length} ticks) ${p.first}`);
if (out) writeFileSync(out, JSON.stringify(res, null, 1));
process.exit([res.demo, res.split, res.kept, res.request, ...res.playback].every((x) => x.ok) ? 0 : 1);
