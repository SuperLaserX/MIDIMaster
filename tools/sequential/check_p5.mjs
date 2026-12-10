// Prophet-5 Rev 3: the editor (js/devices/defs/sequential-prophet-5.js, -tape.js) against the Rev 3.0 OS V8.1 run in
// tools/sequential/p5_board.mjs. No unit: the OS's own code is the check.
//
//   node tools/sequential/check_p5.mjs [rom] [--quick]
//   rom: re/sequential/prophet-5/work/p5_v81.bin (the three 2708s of `Sequential Circuits Prophet-5 3.0 V8.1.zip`)
//
// 1. Names: each panel knob (MAME's pot names, from the schematic) and switch moved on the emulated panel and the
//    program stored by the OS (RECORD + a program button): the byte and bits that change are the editor's parameter
//    of that name.
// 2. Meaning: programs written into the program memory and selected with BANK SELECT and the program buttons: the
//    switch bits reach the program latches U335 / U334 / U333 (OUT 30-32) as the editor reads them; knobs 0-20 reach
//    CV channels 0-20 (inverted for attack, decay, release; the short release with RELEASE off); the frequency knobs
//    as the OS computes them at 0x03A1 (semitones) and Osc B Fine at 0x04DA (twice the value).
// 3. Tape: SAVE TO TAPE (all 40 / one bank) decoded by the editor's reader; the editor's WAV loaded by LOAD FROM TAPE
//    (all / one bank) and verified after a save; the factory tapes (re/sequential/prophet-5/dl/telenet/banks, 11 kHz
//    8-bit) loaded by the OS give the same programs as the factory SysEx files (MIDI kit dumps 0-39 / 80-119).
// 4. SysEx: the factory files and SCI's example (program A41) through the editor's parser.
import { readFileSync, existsSync } from 'node:fs';
import { Prophet5, CLOCK, POT_NAMES } from './p5_board.mjs';
import * as P from '../../js/devices/defs/sequential-prophet-5.js';
import * as T from '../../js/devices/defs/sequential-prophet-5-tape.js';
import { parseWav, mixToMono } from '../../js/core/wav.js';

const args = process.argv.slice(2);
const quick = args.includes('--quick');
const romPath = args.find((a) => !a.startsWith('--')) || 're/sequential/prophet-5/work/p5_v81.bin';
const BANKS = 're/sequential/prophet-5/dl/telenet/banks/';
const rom = readFileSync(romPath);
let fails = 0, checks = 0;
const ok = (cond, what) => { checks++; if (!cond) { fails++; console.log('  DIFFERS:', what); } return cond; };
const hex = (a) => Buffer.from(a).toString('hex');

// the editor's names -> MAME's (the schematic's) pot and switch names
const POT_OF = {
  filtAtk: 'FILT ATTACK', filtDec: 'FILT DECAY', filtSus: 'FILT SUSTAIN', filtRel: 'FILT RELEASE', ampAtk: 'AMP ATTACK', ampDec: 'AMP DECAY', ampSus: 'AMP SUSTAIN', ampRel: 'AMP RELEASE',
  cutoff: 'FILT CUTOFF', filtEnvAmt: 'FILT ENV AMT', mixB: 'MIX OSC B', pwB: 'OSC B PW', mixA: 'MIX OSC A', pwA: 'OSC A PW', noise: 'MIX NOISE', reso: 'FILT RESONANCE',
  glide: 'GLIDE', lfoFreq: 'LFO FREQ', wmodMix: 'WMOD SRC MIX', pmodOscB: 'PMOD OSC B', pmodEnv: 'PMOD FILT ENV', freqA: 'OSC A FREQ', freqB: 'OSC B FREQ', fineB: 'OSC B FINE',
};
const SWITCH_OF = {
  pulseA: 'OSC A SQR', sawA: 'OSC A SAW', sync: 'OSC A SYNC', sawB: 'OSC B SAW', triB: 'OSC B TRI', pulseB: 'OSC B SQR', kbdB: 'OSC B KBD', unison: 'UNISON',
  pmodFreqA: 'PMOD FREQ A', pmodPwA: 'PMOD PW A', pmodFilt: 'PMOD FILT', lfoSaw: 'LFO SAW', lfoTri: 'LFO TRI', lfoSqr: 'LFO SQR', filtKbd: 'FILT KBD', release: 'RELEASE',
  wmodFreqA: 'WMOD FREQ A', wmodFreqB: 'WMOD FREQ B', wmodPwA: 'WMOD PW A', wmodPwB: 'WMOD PW B', wmodFilt: 'WMOD FILT', loFreqB: 'OSC B LO',
};

// a deterministic program memory: 40 programs whose bytes differ
function memory(seed) {
  const m = new Uint8Array(1024);
  let x = seed;
  for (let i = 0; i < 960; i++) { x = (x * 1103515245 + 12345) >>> 0; m[i] = (x >>> 16) & 0xff; }
  for (let p = 0; p < 40; p++) { m[p * 24 + 22] &= 0x7f; m[p * 24 + 23] &= 0x7f; } // bits no switch can set
  return m;
}
const slotBytes = (b, pp) => b.nv.slice(pp * 24, pp * 24 + 24);
/** Select bank / program the way a player does (BANK SELECT steps the bank; a program button loads). */
function select(b, pp) {
  const bank = Math.floor(pp / 8), prog = pp % 8;
  while (b.bank !== bank) b.press('BANK SELECT');
  b.press(`PS${prog + 1}`);
  b.run(0.15);
}
function store(b, pp) {
  const bank = Math.floor(pp / 8);
  while (b.bank !== bank) b.press('BANK SELECT');
  b.press('RECORD');
  b.press(`PS${(pp % 8) + 1}`);
  b.run(0.1);
}

// ------------------------------------------------------------------ 1. names through the panel and a store
console.log('1. names: each knob and switch moved, the program stored by the OS');
{
  const pots = new Uint8Array(24).fill(64);
  const b = new Prophet5(rom, { nvram: memory(1), pots });
  ok(b.boot(), 'boot reaches the main loop');
  const PP = 13;
  select(b, PP);
  store(b, PP); // the panel's program as it is now
  for (const p of P.PARAMS.filter((q) => q.control === 'knob')) {
    const mame = POT_NAMES.indexOf(POT_OF[p.key]);
    const before = slotBytes(b, PP);
    const v = (b.pots[mame] + 37) & 0x7f;
    b.pots[mame] = v;
    b.run(0.15);
    store(b, PP);
    const after = slotBytes(b, PP);
    const changed = [...after.keys()].filter((i) => (after[i] & 0x7f) !== (before[i] & 0x7f));
    ok(changed.length === 1 && changed[0] === p.offset && (after[p.offset] & 0x7f) === v,
      `${POT_OF[p.key]} -> stored byte(s) ${changed.join(',')} = ${after[changed[0]] & 0x7f}, the editor's ${p.group} ${p.label} is byte ${p.offset} (${v})`);
  }
  for (const p of P.PARAMS.filter((q) => q.control === 'switch')) {
    const before = slotBytes(b, PP);
    b.press(SWITCH_OF[p.key]);
    store(b, PP);
    const after = slotBytes(b, PP);
    const changed = [...after.keys()].filter((i) => (after[i] ^ before[i]) & 0x80);
    ok(changed.length === 1 && changed[0] === p.offset && (after[p.offset] & 0x7f) === (before[p.offset] & 0x7f),
      `${SWITCH_OF[p.key]} -> bit 7 of byte(s) ${changed.join(',')}, the editor's ${p.group} ${p.label} is byte ${p.offset}`);
  }
  ok(b.romWrites === 0, 'no writes to ROM');
}

// ------------------------------------------------------------------ 2. meaning: latches, CVs, pitch
console.log('2. meaning: programs selected, latches and CVs as the editor reads them');
{
  const nv = memory(7);
  const b = new Prophet5(rom, { nvram: nv, record: false });
  b.boot();
  const LOAD = 0x03a1, FINE = 0x04da;
  let regs = {};
  const step = b.cpu.step.bind(b.cpu);
  b.cpu.step = () => { const pc = b.cpu.pc; const r = step(); if (b.cpu.pc === LOAD) regs.semis = [b.cpu.c, b.cpu.a]; if (b.cpu.pc === FINE) regs.fine = b.cpu.d; void pc; return r; };
  const list = quick ? [0, 9, 18, 27, 36, 39] : Array.from({ length: 40 }, (_, i) => i);
  for (const pp of list) {
    regs = {};
    b.cv.fill(-1);
    select(b, pp);
    b.run(0.1);
    const d = nv.slice(pp * 24, pp * 24 + 24);
    const latch = [0, 1, 2].map((k) => P.SWITCH_KEYS.slice(8 * k, 8 * k + 8).reduce((a, key, bit) => a | (P.get(d, key) << bit), 0) | (k === 2 ? (d[22] >> 7) << 6 | (d[23] >> 7) << 7 : 0));
    ok(hex(b.latch) === hex(latch), `program ${P.programLabel(pp)}: latches ${hex(b.latch)}, the editor's switches give ${hex(latch)}`);
    const rel = P.get(d, 'release');
    for (let n = 0; n <= 20; n++) {
      const v = d[n] & 0x7f;
      const want = [0, 1, 4, 5].includes(n) ? 0x7a - v : [3, 7].includes(n) ? (rel ? 0x7a - v : 0x64) : v;
      ok(((b.cv[n] >> 7) & 0x7f) === (want & 0x7f), `program ${P.programLabel(pp)}: CV ${n} = ${(b.cv[n] >> 7) & 0x7f}, from ${P.PARAMS[n].group} ${P.PARAMS[n].label} ${v} expected ${want & 0x7f}`);
    }
    const lo = !!P.get(d, 'loFreqB');
    const wantB = lo ? d[22] & 0x7f : P.freqSemis(d[22]);
    ok(regs.semis && regs.semis[0] === P.freqSemis(d[21]) && regs.semis[1] === wantB,
      `program ${P.programLabel(pp)}: the OS's semitones ${regs.semis}, the editor's Osc A ${P.freqSemis(d[21])} / Osc B ${wantB}${lo ? ' (Lo Freq: the whole value)' : ''}`);
    ok(regs.fine === 2 * (d[23] & 0x7f), `program ${P.programLabel(pp)}: the OS adds ${regs.fine} to oscillator B (0x04DE), twice Osc B Fine ${d[23] & 0x7f}`);
  }
}

// ------------------------------------------------------------------ 3. tape
console.log('3. tape: SAVE / LOAD / verify, all 40 and one bank, and the factory tapes');
const levelFn = (edges, start) => { let k = 0, lvl = 1; return (s) => { const t = s - start; while (k < edges.length && edges[k] <= t) { lvl ^= 1; k++; } return lvl; }; };
{
  const nv = memory(3);
  const b = new Prophet5(rom, { nvram: nv, record: false });
  b.boot();
  b.setSwitch('RECORD', true); b.run(0.05); b.press('TO CASS'); b.setSwitch('RECORD', false);
  const t0 = b.seconds;
  ok(b.until((x) => x.inCassetteWait(), { limit: 80, step: 0.05 }), 'SAVE TO TAPE ends');
  const secs = b.seconds - t0;
  const e = b.cassOut.map((c) => (c - b.cassOut[0]) / CLOCK);
  const r = T.decodeEdges(Float64Array.from(e));
  ok(r && r.ok && r.length === 960 && hex(r.bytes) === hex(nv.subarray(0, 960)), `SAVE (all): the editor reads ${r?.length} bytes, sum ${r?.ok ? 'OK' : 'wrong'}, same as the memory: ${hex(r?.bytes || []) === hex(nv.subarray(0, 960))}`);
  const mine = T.edgeTimes(nv.subarray(0, 960));
  let worst = 0;
  for (let i = 0; i < mine.length; i++) worst = Math.max(worst, Math.abs(mine[i] - e[i]));
  ok(mine.length === e.length && worst < 2e-6, `the editor's writer: ${mine.length} changes (OS ${e.length}), at most ${(worst * 1e6).toFixed(2)} us apart (save took ${secs.toFixed(1)} s)`);
  // verify: the editor's audio played into LOAD FROM TAPE right after the save
  const audio = T.tapeAudio(nv.subarray(0, 960));
  const start = b.seconds;
  b.cassetteIn = (s) => { const i = Math.floor((s - start) * 44100); return i < 0 || i >= audio.length ? 1 : audio[i] >= 0 ? 1 : 0; };
  const r0 = b.restarts;
  b.press('FROM CASS');
  b.until((x) => x.restarts > r0 || x.inCassetteWait(), { limit: 80, step: 0.01 });
  ok(b.restarts > r0, 'verify of the editor\'s WAV after a save: the OS restarts (every byte matched)');
}
{
  // one bank: BANK SELECT held steps to the next bank and saves it
  const nv = memory(4);
  const b = new Prophet5(rom, { nvram: nv, record: false });
  b.boot();
  select(b, 8); // bank 2: holding BANK SELECT steps to bank 3
  b.setSwitch('RECORD', true); b.setSwitch('BANK SELECT', true); b.run(0.1); b.press('TO CASS'); b.setSwitch('RECORD', false); b.setSwitch('BANK SELECT', false);
  ok(b.until((x) => x.inCassetteWait(), { limit: 40, step: 0.05 }), 'SAVE TO TAPE (bank) ends');
  const e = Float64Array.from(b.cassOut.map((c) => (c - b.cassOut[0]) / CLOCK));
  const r = T.decodeEdges(e);
  const bank = b.bank;
  ok(r && r.ok && r.length === 192 && hex(r.bytes) === hex(nv.subarray(bank * 192, bank * 192 + 192)), `SAVE (bank ${bank + 1}): the editor reads ${r?.length} bytes, sum ${r?.ok ? 'OK' : 'wrong'}`);
  const mine = T.edgeTimes(nv.subarray(bank * 192, bank * 192 + 192), { start: 0x0c00 + bank * 192 });
  let worst = 0;
  for (let i = 0; i < mine.length; i++) worst = Math.max(worst, Math.abs(mine[i] - e[i]));
  ok(mine.length === e.length && worst < 2e-6, `the editor's bank writer: ${mine.length} changes (OS ${e.length}), at most ${(worst * 1e6).toFixed(2)} us apart`);
}
function loadTest(label, bytes, { bank = null, edges = null, rate = 44100, audio = null } = {}) {
  const b = new Prophet5(rom, { nvram: memory(9), record: true });
  b.boot();
  if (bank != null) select(b, ((bank + 4) % 5) * 8); // the bank before: BANK SELECT held steps to it
  const before = Uint8Array.from(b.nv);
  const start = b.seconds;
  if (edges) b.cassetteIn = levelFn(edges, start + 0.3);
  else b.cassetteIn = (s) => { const i = Math.floor((s - start) * rate); return i < 0 || i >= audio.length ? 1 : audio[i] >= 0 ? 1 : 0; };
  const r0 = b.restarts;
  b.setSwitch('RECORD', true);
  if (bank != null) b.setSwitch('BANK SELECT', true);
  b.run(0.05); b.press('FROM CASS');
  b.setSwitch('RECORD', false); b.setSwitch('BANK SELECT', false);
  b.until((x) => x.restarts > r0 || x.inCassetteWait(), { limit: 80, step: 0.01 });
  const at = bank == null ? 0 : bank * 192;
  const got = b.nv.slice(at, at + bytes.length);
  const rest = [...b.nv.keys()].filter((i) => (i < at || i >= at + bytes.length) && b.nv[i] !== before[i]);
  ok(b.restarts > r0 && hex(got) === hex(bytes) && !rest.length, `${label}: the OS ${b.restarts > r0 ? 'restarts (sum OK)' : 'refuses it'}, memory ${hex(got) === hex(bytes) ? 'as sent' : 'differs'}${rest.length ? `, ${rest.length} other bytes changed` : ''}`);
  return b;
}
{
  const nv = memory(5);
  loadTest('LOAD (all) of the editor\'s WAV', nv.subarray(0, 960), { audio: T.tapeAudio(nv.subarray(0, 960)) });
  const bank = 3, bytes = nv.subarray(bank * 192, bank * 192 + 192);
  loadTest(`LOAD (bank ${bank + 1}) of the editor's WAV`, bytes, { bank, audio: T.tapeAudio(bytes, { start: 0x0c00 + bank * 192 }) });
  // a 22.05 kHz WAV (half the editor's rate) still loads
  const lowRate = T.tapeAudio(nv.subarray(0, 960), { rate: 22050 });
  loadTest('LOAD (all) of the editor\'s WAV at 22.05 kHz', nv.subarray(0, 960), { audio: lowRate, rate: 22050 });
}
const syxBank = (f) => { const out = new Uint8Array(960); const list = P.splitDumps(readFileSync(BANKS + f)); for (const { pp, data } of list) out.set(data, (pp % 40) * 24); return { out, list }; };
if (existsSync(BANKS)) {
  for (const [n, syx, first] of [[1, 'Prophet-5 factory set1 sysex.syx', 0], [3, 'Prophet-5 factory set3  sysex.syx', 80]]) {
    const buf = readFileSync(`${BANKS}Prophet-5 Factory bank ${n} 11kHz 8bit.wav`);
    const w = parseWav(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    const f = mixToMono(w.channels);
    const edges = T.edgesFromAudio(f, w.sampleRate);
    const s = syxBank(syx);
    ok(s.list.length === 40 && s.list[0].pp === first && s.list[39].pp === first + 39, `factory set ${n} SysEx: ${s.list.length} dumps, programs ${s.list[0]?.pp}-${s.list[39]?.pp}`);
    const r = T.decodeEdges(edges);
    ok(r && r.ok && hex(r.bytes) === hex(s.out), `factory bank ${n} tape: the editor reads ${r?.length} bytes, sum ${r?.ok ? 'OK' : 'wrong'}, ${hex(r?.bytes || []) === hex(s.out) ? 'the same programs as' : 'not'} the SysEx file`);
    loadTest(`factory bank ${n} tape loaded by the OS = the SysEx file`, s.out, { edges });
  }
} else console.log('  (factory tapes not found: skipped)');

// ------------------------------------------------------------------ 4. SysEx
console.log('4. SysEx: SCI\'s example and the editor\'s messages');
{
  // "System Exclusive Description.pdf": program A41 of the factory presets, as the MIDI kit sends it (no F7)
  const a41 = [0xf0, 0x01, 0x01, 0x18, 0x00, 0x08, 0, 0, 0, 0, 0, 0, 0x07, 0x09, 0x0e, 0x02, 0x09, 0x05, 0x0a, 0x06, 0x01, 0x03, 0x00, 0x08, 0, 0, 0x0e, 0x03, 0x08, 0x0f,
    0x09, 0x03, 0x00, 0x08, 0x03, 0x0c, 0x00, 0x00, 0x05, 0x05, 0x00, 0x08, 0x08, 0x05, 0x00, 0x00, 0x01, 0x0b, 0x0b, 0x01, 0x0e, 0x00];
  ok(P.isProgram(a41), 'SCI\'s A41 example (52 bytes, no F7) is a program message');
  const { pp, data } = P.decodeProgram(a41);
  const want = { pulseA: 1, filtAtk: 0, triB: 1, ampAtk: 23, ampDec: 46, ampSus: 89, ampRel: 106, cutoff: 49, pmodPwA: 1, filtEnvAmt: 0, pwB: 62, lfoTri: 1, mixA: 120, pwA: 57, filtKbd: 1, reso: 67, release: 1, lfoFreq: 85, wmodPwA: 1, pmodOscB: 88, loFreqB: 1, freqA: 49, freqB: 27, fineB: 14 };
  const bad = Object.entries(want).filter(([k, v]) => v !== undefined && P.get(data, k) !== v);
  ok(pp === 24 && !bad.length, `A41 (program ${pp}): every value as SCI's table lists it${bad.length ? `; differs: ${bad.map(([k, v]) => `${k} ${P.get(data, k)} (table ${v})`).join(', ')}` : ''}`);
  if (existsSync(BANKS)) { const s = syxBank('Prophet-5 factory set1 sysex.syx'); ok(hex(s.out.subarray(24 * 24, 25 * 24)) === hex(data), 'A41 example = program 24 of factory set 1'); }
  const d = memory(11).subarray(0, 24);
  const f = P.programFrame(d, 77);
  ok(f.length === 53 && P.isProgram(f) && hex(P.decodeProgram(f).data) === hex(d) && P.decodeProgram(f).pp === 77, 'the editor\'s dump round trip (53 bytes with F7)');
  ok(P.splitDumps([...f.slice(0, 52), ...P.programFrame(d, 3).slice(0, 52)]).length === 2, 'two dumps without F7 back to back are both read');
}

console.log(`${checks} checks: ${fails ? `${fails} differences` : 'all as the OS'}`);
process.exitCode = fails ? 1 : 0;
