// The Prophet-600's own OS (the original Z80 ROM) run on tools/sequential/sixtrak_board.mjs (Prophet600) against the
// editor's messages.
// usage: node tools/sequential/check_p600.mjs ROM [FACTORY.syx] [OUT.json]
//   Programs written by the editor (the basic patch, the factory programs when given, random ones) land in their slots
//   (0x31C0 + 16 * pp); requests are answered with the editor's own messages; a program change unpacks the program
//   into the edit buffer (the 22 knobs at 0x2028, the switches at 0x2085 / 0x2086) as the editor's fields; the
//   editor's Send (program 99, then its program change) does the same; the sequencer memory comes back at the
//   editor's size and a changed copy sent back (at 500 us a byte: at the full MIDI rate the OS loses bytes) is stored
//   byte for byte; two sequences built by the editor, loaded and
//   started with the panel's Seq 1 / Seq 2 buttons, play their notes (MIDI out) at the editor's times and loop at
//   the editor's length.
import { readFileSync, writeFileSync } from 'node:fs';
import { Prophet600 } from './sixtrak_board.mjs';
import def, { programFrame, requestFrame, decodeProgram, PARAMS, initProgram, PROGRAM_SIZE, WIDTHS, getField, isProgram, isSequence, dataFrame, decodeData, SEQUENCE_BYTES, buildSequences, parseSequences, TICK_MS } from '../../js/devices/defs/sequential-prophet-600.js';

const [rom, factory, out] = process.argv.slice(2);
// the panel's switch matrix: row 2 holds Seq 1 (bit 0), Seq 2 (bit 1) and Tune; `press` is what is held down
let press = 0;
const txLog = [];
function boot() {
  const bd = new Prophet600(readFileSync(rom), { ports: { 0x0a: (x) => ((x.outs.get(8) & 15) === 2 ? press : 0) } });
  const write = bd.write.bind(bd);
  bd.write = (a, v) => { if (a === 0x6001) txLog.push([bd.cpu.cycles, v]); write(a, v); };
  for (let k = 0; k < 400 && bd.timerAt === Infinity; k++) bd.run(1_000_000); // the power-on tuning, then the timer
  bd.settle();
  bd.takeSent();
  return bd;
}
let b = boot();
const res = { stores: [], requests: [], heard: [], send: null, sequence: null, playback: [] };
let seed = 23;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const progs = [initProgram()];
if (factory) {
  const f = readFileSync(factory);
  let s = -1;
  for (let i = 0; i < f.length && progs.length < 6; i++) { if (f[i] === 0xf0) s = i; if (f[i] === 0xf7 && s >= 0) { const m = [...f.slice(s, i + 1)]; if (isProgram(m) && m[3] % 20 === 3) progs.push(decodeProgram(m).data); s = -1; } }
}
while (progs.length < 12) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const p of PARAMS) p.set(d, Math.floor(rnd() * ((p.max ?? (p.options ? p.options.length - 1 : 1)) + 1)));
  progs.push(d);
}
const slots = [0, 1, 23, 43, 63, 83, 99, 98, 50, 5, 77, 12];
const fields = (d) => WIDTHS.map((_, f) => getField(d, f));
// the edit buffer as the editor's fields: 22 knob bytes (bit 7 is the OS's own flag) and the two switch bytes
const editBuffer = () => [...Array.from(b.ramAt(0x2028, 22), (x) => x & 0x7f), ...Array.from({ length: 16 }, (_, k) => (b.mem[0x2085 + (k >> 3)] >> (k & 7)) & 1)];
const same = (a, c) => a.length === c.length && a.every((x, i) => x === c[i]);
progs.forEach((d, k) => {
  b.send(programFrame(d, slots[k])); b.settle({ quiet: 200000 });
  res.stores.push({ pp: slots[k], ok: same(Array.from(b.ramAt(0x31c0 + 16 * slots[k], 16)), Array.from(d)) });
});
for (const [k, pp] of slots.entries()) {
  b.send(requestFrame(pp)); b.settle({ quiet: 300000 });
  res.requests.push({ pp, ok: same(b.takeSent(), programFrame(progs[k], pp)) });
}
for (const [k, pp] of slots.entries()) {
  b.send([0xc0, pp]); b.settle({ quiet: 200000 });
  res.heard.push({ pp, ok: b.mem[0x208f] === pp && same(editBuffer(), fields(progs[k])) });
}
b.takeSent();
{
  const d = progs[progs.length - 1].slice();
  PARAMS.find((p) => p.key === 'cutoff').set(d, 99);
  b.send([0xc0, 5]); b.settle({ quiet: 200000 });
  for (const m of def.objects[0].sendAll.build(d, { channel: 0 })) { b.send(m); b.settle({ quiet: 200000 }); }
  res.send = { ok: b.mem[0x208f] === 99 && same(editBuffer(), fields(d)) };
}
// the sequencer memory on a freshly started unit: how fast the OS drains its input ring depends on the sound playing
// (its 5 ms interrupt takes about 70% of the CPU), and a whole load arriving at MIDI's full rate (320 us a byte)
// overruns the 64-byte ring; the loads below arrive at 500 us a byte, and the bytes lost at full rate are reported
b = boot();
{
  b.send(requestFrame(0x7f)); b.settle({ quiet: 600000 });
  const sent = b.takeSent();
  const ok1 = isSequence(sent) && same(Array.from(decodeData(sent)), Array.from(b.ramAt(0x21f4, SEQUENCE_BYTES)));
  const seq = decodeData(sent);
  for (let i = 16; i < seq.length; i += 97) seq[i] ^= 0x5a;
  const lost = (() => {
    const snap = b.ramAt(0x21f4, SEQUENCE_BYTES);
    b.send(dataFrame(0x7f, seq)); b.settle({ quiet: 600000 });
    const n = Array.from(b.ramAt(0x21f4, SEQUENCE_BYTES)).filter((x, i) => x !== seq[i]).length;
    b.byteT = 2000; b.send(dataFrame(0x7f, snap)); b.settle({ quiet: 600000 });
    return n;
  })();
  res.fullRateWrongBytes = lost;
  b.send(dataFrame(0x7f, seq)); b.settle({ quiet: 600000 });
  res.sequence = { length: sent.length, ok: ok1 && same(Array.from(b.ramAt(0x21f4, SEQUENCE_BYTES)), Array.from(seq)) };
}
// playback: the notes each sequence sends (MIDI out) against the editor's events, a tick 5 ms, then the loop
{
  const seqs = [
    { events: [{ tick: 0, note: 60, down: true }, { tick: 100, note: 60, down: false }, { tick: 100, note: 64, down: true }, { tick: 400, note: 67, down: true }, { tick: 700, note: 64, down: false }, { tick: 710, note: 67, down: false }], length: 800 },
    { events: [{ tick: 0, note: 48, down: true }, { tick: 300, note: 48, down: false }, { tick: 620, note: 98, down: true }, { tick: 650, note: 98, down: false }], length: 700 },
  ];
  const mem = buildSequences(seqs);
  b.send(dataFrame(0x7f, mem)); b.settle({ quiet: 400000 });
  const T = 4000 * TICK_MS; // T-states a tick (4 MHz)
  for (const [n, bit] of [[0, 1], [1, 2]]) {
    const want = parseSequences(mem)[n];
    txLog.length = 0;
    const t0 = b.cpu.cycles;
    press = bit; b.run(200000); press = 0;
    b.run((want.length + want.events[want.events.length - 1].tick + 60) * T);
    press = bit; b.run(200000); press = 0; b.run(400000); // stop it
    const heard = [];
    for (let i = 0; i + 2 < txLog.length; i++) {
      const [c, v] = txLog[i];
      if ((v & 0xe0) === 0x80) { heard.push({ ms: (c - t0) / 4000, note: txLog[i + 1][1], down: (v & 0xf0) === 0x90 }); i += 2; }
    }
    // each pass plays the events at their times (within 2 ticks and 1% of its first note: the OS reloads the 8253 at
    // each interrupt, so a tick is 5 ms plus the interrupt's latency) and the next starts after the sequence's length
    // (the restart costs the OS a tick or two)
    const k = want.events.length;
    const passes = [heard.slice(0, k), heard.slice(k, 2 * k)];
    const inPass = (p) => p.length === k && p.every((h, i) => h.note === want.events[i].note && h.down === want.events[i].down && Math.abs(h.ms - p[0].ms - want.events[i].tick * TICK_MS) <= 2 * TICK_MS + 0.01 * want.events[i].tick * TICK_MS);
    const period = passes[1][0] ? passes[1][0].ms - passes[0][0].ms : 0;
    res.playback.push({ pp: `seq${n + 1}`, ok: passes.every(inPass) && Math.abs(period - want.length * TICK_MS) <= 3 * TICK_MS + 0.01 * want.length * TICK_MS, period, heard: heard.map((h) => `${h.ms.toFixed(0)}:${h.note}${h.down ? 'v' : '^'}`).join(' ') });
  }
}
const line = (a) => a.map((x) => `${x.pp}:${x.ok}`).join(' ');
console.log('stores', line(res.stores));
console.log('requests', line(res.requests));
console.log('heard after a program change', line(res.heard));
console.log('send (program 99 + program change)', res.send.ok);
console.log('sequencer memory', res.sequence.length, res.sequence.ok);
console.log('playback', line(res.playback));
console.log('(sequencer load at full MIDI rate: bytes wrong', res.fullRateWrongBytes, '- loads above run at 500 us a byte)');
console.log('unknown memory writes', [...b.unknown].length);
if (out) writeFileSync(out, JSON.stringify(res, null, 1));
const all = [...res.stores, ...res.requests, ...res.heard, res.send, res.sequence, ...res.playback].every((x) => x.ok);
process.exit(all ? 0 : 1);
