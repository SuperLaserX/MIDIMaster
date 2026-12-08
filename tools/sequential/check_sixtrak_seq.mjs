// The Six-Trak's sequencer memory against its own OS (v1.1 ROM) in the board model (tools/sequential/sixtrak_board.mjs).
// usage: node tools/sequential/check_sixtrak_seq.mjs ROM [OUT.json]
//   A memory built by the editor (js/devices/defs/sequential-trak-sequences.js: two sequences of tracks, two stacks) is
//   loaded with F0 01 05 7F; the unit restarts and keeps it (its own check at 0x31D8 would clear a memory whose
//   sequences do not abut or fit); a request answers it byte for byte; the panel's Sequence 1 / 2 buttons (switch
//   matrix row 3, bits 0 / 1) play it: each track's voice takes its keys (the note / gate bytes 0x40C0 + voice) at the
//   editor's ticks, a 24th of a beat at the sequence's speed, and loops at its length; Stack 1 (row 3 bit 4) plays a
//   key on the voices the loaded stack gives a program. The number of bytes a load at the full MIDI rate loses is
//   reported (the loads here run at 500 us a byte).
import { readFileSync, writeFileSync } from 'node:fs';
import { SixTrak } from './sixtrak_board.mjs';
import { SIXTRAK_SEQUENCES as C, requestFrame } from '../../js/devices/defs/sequential-six-trak.js';
import { buildTrak, parseTrak, tickMsOf } from '../../js/devices/defs/sequential-trak-sequences.js';

const [rom, out] = process.argv.slice(2);
let press = null; // [row, bit] held on the panel
function boot(byteT = 2000) {
  // the switch matrix: the row in port F's high nibble, read on port A (idle 0: nothing pressed)
  const b = new SixTrak(readFileSync(rom), { byteT, ports: { 0x0a: (x) => (press && ((x.outs.get(0x0f) ?? 0) >> 4) === press[0] ? 1 << press[1] : 0) } });
  for (let k = 0; k < 400 && b.cr !== 0x95 && b.cr !== 0xb5; k++) b.run(1_000_000);
  b.settle({ quiet: 400000 });
  b.takeSent();
  return b;
}
const at = (i) => (i < 60 ? 0x4ac0 + i : 0x4b00 + i - 60);
const load = (b, mem) => { b.send(C.frameOf(mem)); b.settle({ quiet: 400000 }); for (let k = 0; k < 60; k++) b.run(1_000_000); b.settle({ quiet: 400000 }); b.takeSent(); };

// sequence 1: a bass line on track 1 and a held chord on tracks 2-4 at 120 BPM; sequence 2: a run on track 6 at 90 BPM
const seq1 = [];
[36, 36, 43, 41].forEach((note, i) => seq1.push({ tick: i * 24, track: 0, note, down: true }, { tick: i * 24 + 18, track: 0, note, down: false }));
[60, 64, 67].forEach((note, t) => seq1.push({ tick: 0, track: t + 1, note, down: true }, { tick: 84, track: t + 1, note, down: false }));
const seq2 = [];
[72, 74, 76, 77, 79].forEach((note, i) => seq2.push({ tick: 6 + i * 12, track: 5, note, down: true }, { tick: 12 + i * 12, track: 5, note, down: false }));
seq2.push({ tick: 200, track: 5, note: 84, down: true }, { tick: 210, track: 5, note: 84, down: false }); // a gap of more than 127 ticks: a 7F FC event
const stack1 = [{ program: 7, volume: 15 }, { program: 0xff, volume: 15 }, { program: 8, volume: 12 }, { program: 9, volume: 9 }, { program: 0xff, volume: 15 }, { program: 0xff, volume: 15 }];
const mem = buildTrak({ sequences: [{ events: seq1, length: 96, speed: 0x200, tracks: [0, 1, 2, 3, 0xff, 0xff].map((program) => ({ program, volume: 15 })) },
  { events: seq2, length: 240, speed: 0x180 }], stacks: [stack1, []] });
const res = {};

let b = boot();
load(b, mem);
res.kept = { ok: Array.from(mem).every((x, i) => b.mem[at(i)] === x) };
b.send(requestFrame(0x7f)); b.settle({ quiet: 600000 });
res.request = { ok: (() => { const s = b.takeSent(); const f = C.frameOf(mem); return s.length === f.length && s.every((x, i) => x === f[i]); })() };

// playback: the voices' note / gate bytes against the editor's events
const parsed = parseTrak(mem);
res.playback = [];
for (const [n, bit] of [[0, 0], [1, 1]]) {
  b = boot();
  load(b, mem);
  const want = parsed.sequences[n];
  const T = (4000 * tickMsOf(want.speed)); // T-states a tick
  const seen = [];
  const write = b.write.bind(b);
  b.write = (a, v) => { if (a >= 0x40c0 && a < 0x40c6 && b.mem[a] !== v) seen.push({ cyc: b.cpu.cycles, voice: a - 0x40c0, key: v & 0x7f, down: !!(v & 0x80) }); write(a, v); };
  press = [3, bit]; b.run(400000); press = null;
  const t0 = b.cpu.cycles;
  b.run(Math.round((want.length * 2 + 30) * T));
  // the events of the first two passes, in order, as the voices took them
  const k = want.events.length;
  const heard = seen.filter((e) => e.down || seen.some((x) => x.down && x.voice === e.voice && x.cyc < e.cyc)).map((e) => ({ ...e, tick: (e.cyc - t0) / T }));
  const passes = [heard.slice(0, k), heard.slice(k, 2 * k)];
  const sort = (a) => [...a].sort((x, y) => x.tick - y.tick || x.voice - y.voice || (x.down ? 1 : 0) - (y.down ? 1 : 0));
  const wantSorted = sort(want.events.map((e) => ({ voice: e.track, key: e.key, down: e.down, tick: e.tick })));
  // a pass matches when, in order, every voice change is the editor's and its time is within 2 ticks of the editor's
  // after the pass's median offset (the OS takes the first event at once and works through simultaneous events one
  // at a time)
  const ok = (p) => {
    if (p.length !== k) return false;
    const got = [...p].sort((x, y) => x.tick - y.tick);
    const used = new Set();
    const match = wantSorted.map((w) => { const i = got.findIndex((e, j) => !used.has(j) && e.voice === w.voice && e.key === w.key && e.down === w.down); used.add(i); return i; });
    if (match.some((i) => i < 0) || new Set(match).size !== k) return false;
    const offs = wantSorted.map((w, i) => got[match[i]].tick - w.tick).sort((x, y) => x - y);
    const med = offs[Math.floor(k / 2)];
    return offs.every((o) => Math.abs(o - med) <= 2);
  };
  const period = passes[1][0] && passes[0][0] ? passes[1][0].tick - passes[0][0].tick : 0;
  res.playback.push({ seq: n + 1, ok: ok(passes[0]) && ok(passes[1]) && Math.abs(period - want.length) <= 3, events: k, heard: heard.length, period: +period.toFixed(2), length: want.length,
    first: passes[0].map((e) => `${e.tick.toFixed(1)}:v${e.voice + 1}:${e.key}${e.down ? 'v' : '^'}`).join(' ') });
}

// stack 1 from the loaded memory: one key sounds on voices 1, 3, 4 (programs 7, 8, 9), not on the others
b = boot();
load(b, mem);
press = [3, 4]; b.run(400000); press = null; b.run(400000);
press = [12, 0]; b.run(800000);
const voices = Array.from(b.ramAt(0x40c0, 6));
press = null; b.run(400000);
res.stack = { ok: voices.map((v) => !!(v & 0x80)).join() === stack1.map((v) => v.program !== 0xff).join(), voices: voices.map((v) => v.toString(16)).join(',') };

// a load at the full MIDI rate
b = boot(1280);
load(b, mem);
res.fullRateWrongBytes = Array.from(mem).filter((x, i) => b.mem[at(i)] !== x).length;

console.log('memory kept after the load and restart', res.kept.ok);
console.log('request answered with the editor\'s memory', res.request.ok);
for (const p of res.playback) console.log(`sequence ${p.seq}: ${p.ok} (${p.heard} voice changes for ${p.events} events a pass, loop ${p.period} / ${p.length} ticks) ${p.first}`);
console.log('stack 1 voices', res.stack.ok, res.stack.voices);
console.log('(a load at the full MIDI rate: bytes wrong', res.fullRateWrongBytes, ')');
if (out) writeFileSync(out, JSON.stringify(res, null, 1));
process.exit([res.kept, res.request, ...res.playback, res.stack].every((x) => x.ok) ? 0 : 1);
