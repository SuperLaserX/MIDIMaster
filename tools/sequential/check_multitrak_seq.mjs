// The Multi-Trak's sequencer memory against its own OS (2.2 ROM) in the board model (tools/sequential/sixtrak_board.mjs,
// MultiTrak), with the panel modelled: seven switch rows selected by the address of OUT (C) (D0, B0 ... 10), five
// switches each read on port 11h; RECORD is row 90h bit 4, the next sequence row 90h bit 1.
// usage: node tools/sequential/check_multitrak_seq.mjs ROM [OUT.json]
//   - a cold start's memory is the codec's empty memory (js/devices/defs/sequential-multi-trak-sequences.js);
//   - a recording (RECORD, MIDI Start, notes on clocks, MIDI Stop) reads back with the codec as played: keys,
//     velocity levels (the table at 0x3880), durations, starts on the 6-clock auto-correct grid;
//   - a memory built by the editor (four sequences: several voices, long notes and gaps) is loaded with F0 01 09 7F,
//     kept, and answered byte for byte; selecting sequence 2 moves the memory (0x29B8) and the codec reads the same
//     four sequences from the moved layout;
//   - playback (MIDI Start and clocks): the player (0x2382) takes each of the editor's notes - its key (0x4070), voice
//     and velocity level (C), duration (DE) - at the editor's clock, in order, and loops at the length.
import { readFileSync, writeFileSync } from 'node:fs';
import { MultiTrak } from './sixtrak_board.mjs';
import { dataFrame, requestFrame, decodeData, isBlock } from '../../js/devices/defs/sequential-multi-trak.js';
import { buildMultiTrak, parseMultiTrak, BASE, MEMORY_BYTES, LEVEL_OF } from '../../js/devices/defs/sequential-multi-trak-sequences.js';

const [romPath, out] = process.argv.slice(2);
const rom = readFileSync(romPath);
let press = null;
function boot() {
  const b = new MultiTrak(rom, { byteT: 2000, ports: { 0x11: (x) => (press && x.row === press[0] ? 1 << press[1] : 0) } });
  const output = b.output.bind(b);
  b.output = (p, v) => { if (p >= 0x10 && p <= 0xd0 && (p & 0x1f) === 0x10) b.row = p; output(p, v); };
  for (let k = 0; k < 400 && b.cr !== 0x95 && b.cr !== 0xb5; k++) b.run(1_000_000);
  b.settle({ quiet: 400000 });
  b.mem[0x4cfc] = 1; // MIDI mode 1 (omni), as set on the panel
  b.takeSent();
  return b;
}
const tap = (b, k) => { press = k; b.run(600_000); press = null; b.run(1_000_000); };
const memOf = (b) => b.mem.slice(BASE, BASE + MEMORY_BYTES);
const CLOCK_T = 80000; // T-states between MIDI clocks here
const res = {};

// a cold start
let b = boot();
const fresh = memOf(b), empty = buildMultiTrak({ sequences: [] });
res.coldStart = { ok: fresh.every((x, i) => x === empty[i]), differ: [...fresh].map((x, i) => (x !== empty[i] ? (BASE + i).toString(16) : null)).filter(Boolean).slice(0, 12) };

// a recording: notes at clocks (velocity 30, 100, 127; one long note, one long gap)
const played = [[0, 60, 30, 10], [24, 64, 100, 300], [330, 67, 127, 6], [606, 72, 100, 12]];
tap(b, [0x90, 4]);
b.send([0xfa]); b.run(400000);
let clock = 0;
const script = played.flatMap(([t, n, v, d]) => [[t, [0x90, n, v]], [t + d, [0x80, n, 0]]]).sort((x, y) => x[0] - y[0]);
for (const [t, m] of script) { while (clock < t) { b.send([0xf8]); b.run(CLOCK_T); clock++; } b.send(m); b.run(20000); }
for (let k = 0; k < 30; k++) { b.send([0xf8]); b.run(CLOCK_T); }
b.send([0xfc]); b.run(3_000_000);
b.send(requestFrame(0x7f)); b.settle({ quiet: 800000 });
// the dump among what the unit sent (it also sends the notes it plays)
const blockOf = (s) => { for (let i = s.indexOf(0xf0); i >= 0; i = s.indexOf(0xf0, i + 1)) { const j = s.indexOf(0xf7, i); const m = s.slice(i, j + 1); if (isBlock(m, 0x7f)) return m; } return null; };
const recBlock = blockOf(b.takeSent());
const rec = recBlock ? decodeData(recBlock) : null;
const recSeq = rec && parseMultiTrak(rec).sequences[0];
const grid = (t) => Math.round(t / 6) * 6;
res.recorded = { ok: !!recSeq && recSeq.notes.length === played.length && recSeq.notes.every((n, i) => n.note === played[i][1] && n.level === LEVEL_OF[played[i][2]] && Math.abs(n.dur - played[i][3]) <= 1 && n.start - recSeq.notes[0].start === grid(played[i][0]) - grid(played[0][0])),
  notes: recSeq?.notes.map((n) => `${n.start}:${n.note}/${n.dur}/L${n.level}`).join(' ') };

// an editor-built memory
const ev = (tick, track, note, dur, velocity = 100) => [{ tick, track, note, down: true, velocity }, { tick: tick + dur, track, note, down: false }];
const seqs = [
  { events: [...ev(0, 0, 48, 20), ...ev(24, 1, 60, 12, 64), ...ev(24, 2, 64, 12, 64), ...ev(48, 0, 55, 400, 127), ...ev(600, 3, 72, 6, 20)], length: 720, speed: 0x40,
    tracks: [{ program: 5, volume: 15 }, { program: 6, volume: 12 }, { program: 7, volume: 9 }, { program: 8, volume: 15 }, { program: 0xff }, { program: 0xff }] },
  { events: [...ev(6, 5, 84, 3), ...ev(12, 4, 36, 30)], length: 48, speed: 0x40, tracks: [{ program: 0xff }, { program: 0xff }, { program: 0xff }, { program: 0xff }, { program: 1, volume: 15 }, { program: 2, volume: 15 }] },
  { events: [], length: 0 },
  { events: [...ev(0, 0, 40, 96)], length: 96, speed: 0x40, tracks: [{ program: 9, volume: 15 }] },
];
const mem = buildMultiTrak({ sequences: seqs });
const want = parseMultiTrak(mem).sequences;
b = boot();
b.send(dataFrame(0x7f, mem)); b.settle({ quiet: 400000 }); b.run(20_000_000); b.settle({ quiet: 400000 }); b.takeSent();
res.kept = { ok: memOf(b).every((x, i) => x === mem[i]) };
b.send(requestFrame(0x7f)); b.settle({ quiet: 800000 });
res.request = { ok: (() => { const s = b.takeSent(); const f = dataFrame(0x7f, mem); return s.length === f.length && s.every((x, i) => x === f[i]); })() };
const same = (a, c) => a.map((s) => JSON.stringify([s.notes, s.tracks.map((t) => [t.program, t.volume]), s.length])).join() === c.map((s) => JSON.stringify([s.notes, s.tracks.map((t) => [t.program, t.volume]), s.length])).join();
tap(b, [0x90, 1]);
const moved = memOf(b);
res.select = { ok: moved[0] === 1 && same(parseMultiTrak(moved).sequences, want), selected: moved[0], gap: (moved[0x10] | (moved[0x11] << 8)).toString(16) };

// playback of the selected sequence, from the player's registers when it takes an event
res.playback = [];
for (const [n, keys] of [[0, []], [1, [[0x90, 1]]]]) {
  b = boot();
  b.send(dataFrame(0x7f, mem)); b.settle({ quiet: 400000 }); b.run(20_000_000); b.settle({ quiet: 400000 });
  for (const k of keys) tap(b, k);
  const taken = [];
  let clk = 0;
  const step = b.cpu.step.bind(b.cpu);
  b.cpu.step = () => { if (b.cpu.pc === 0x23c4) taken.push({ clock: clk, key: b.mem[0x4070], voice: b.cpu.c & 7, level: (b.cpu.c >> 3) & 15, dur: (b.cpu.d << 8) | b.cpu.e }); return step(); };
  b.send([0xfa]); b.run(400000);
  const w = want[n];
  for (; clk < w.length * 2 + 24; clk++) { b.send([0xf8]); b.run(CLOCK_T); }
  b.send([0xfc]); b.run(2_000_000);
  b.cpu.step = step;
  const k = w.notes.length;
  const pass = (p) => p.length === k && p.every((t, i) => t.key === w.notes[i].key && t.voice === w.notes[i].voice && t.level === w.notes[i].level && t.dur === w.notes[i].dur
    && Math.abs((t.clock - p[0].clock) - (w.notes[i].start - w.notes[0].start)) <= 1);
  const passes = [taken.slice(0, k), taken.slice(k, 2 * k)];
  const loop = passes[1][0] ? passes[1][0].clock - passes[0][0].clock : 0;
  res.playback.push({ seq: n + 1, ok: pass(passes[0]) && pass(passes[1]) && Math.abs(loop - w.length) <= 1, notes: k, taken: taken.length, loop, length: w.length,
    first: passes[0].map((t) => `${t.clock}:k${t.key}v${t.voice}L${t.level}d${t.dur}`).join(' ') });
}

console.log('a cold start is the codec\'s empty memory', res.coldStart.ok, res.coldStart.differ.join(' '));
console.log('a recording reads back as played', res.recorded.ok, res.recorded.notes);
console.log('an editor-built memory kept after the load', res.kept.ok);
console.log('request answered with the editor\'s memory', res.request.ok);
console.log('sequence 2 selected: the moved memory reads the same', res.select.ok, `(selected ${res.select.selected}, gap at ${res.select.gap})`);
for (const p of res.playback) console.log(`sequence ${p.seq}: ${p.ok} (${p.taken} events taken for ${p.notes} a pass, loop ${p.loop} / ${p.length} clocks) ${p.first}`);
if (out) writeFileSync(out, JSON.stringify(res, null, 1));
process.exit([res.coldStart, res.recorded, res.kept, res.request, res.select, ...res.playback].every((x) => x.ok) ? 0 : 1);
