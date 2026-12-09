// The Prophet-T8 editor against its own 3.6 code: the MAIN OS (Z80) and the Final processor (Z8002) in the board
// model (tools/sequential/t8_board.mjs: both CPUs in lockstep, the common RAM shared; the Final processor's tune is
// skipped: no analog voices).
// usage: node tools/sequential/check_t8.mjs MAIN.bin FINAL.bin [OUT.json]
//   FINAL.bin: the Z8002 ROM (MSB / LSB interleaved).
//   - Programs written by the editor (F0 01 03 pp) land at 0x2000 + 32 pp (0x4000 + 32 (pp - 64) on the right side)
//     byte for byte and are answered with the editor's own messages (F0 01 00 pp).
//   - With MIDI program changes on (the panel's RECORD + 1: 0x6086 bit 0, set here in RAM) a program change makes the
//     Z80 expand the program (0x1E56) into the table the Final processor plays: left 0xE000-0xE047 (0-63), right
//     0xE080-0xE0C7 (64-127): knob byte b -> the 16-bit word at +2b (scaled by its width; bipolar knobs offset),
//     switch bits -> packed bits at +0x40-0x44. (Past +0x48 the Final processor keeps its own working values.)
//   - Each parameter set alone changes only its own place there (a knob its word, a switch the switch bits, the bit-6
//     values no knob word); a bipolar knob at its centre gives the word 0.
//   - Temperament: the editor's messages (F0 01 07 nn) land at 0xE5A0 + 2 nn as the editor's own bytes; every key
//     (MIDI 33-108) then starts a voice whose oscillator CVs (the block the Final processor sends to the DAC) are the
//     equal-temperament ones plus its pitch class's entry, for oscillator B only with its Keyboard switch on; the
//     presets sent with Send all 12; the limits (+-16383); a fresh start is equal temperament.
import { readFileSync, writeFileSync } from 'node:fs';
import { T8Board } from './t8_board.mjs';
import def, { PARAMS, PROGRAM_SIZE, initProgram, programFrame, requestFrame, isProgram, progName, TEMP_PARAMS, TEMPERAMENT_SIZE, PITCH_CLASSES, TEMP_LIMIT, _test } from '../../js/devices/defs/sequential-prophet-t8.js';
import { writeParam } from '../../js/core/model/memmap.js';

const [mainPath, finalPath, out] = process.argv.slice(2);
const MAIN = readFileSync(mainPath), FINAL = readFileSync(finalPath);
const b = new T8Board(MAIN, { final: FINAL });
b.boot(30_000_000);
b.takeSent();
const addr = (pp) => (pp < 64 ? 0x2000 + 32 * pp : 0x4000 + 32 * (pp - 64));
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const progs = [initProgram()];
for (let k = 0; k < 9; k++) { const d = new Uint8Array(PROGRAM_SIZE); for (const p of PARAMS) { const max = p.options ? Math.max(...p.options.map(([v]) => v)) : p.max; p.set(d, Math.floor(rnd() * (max + 1))); } progs.push(d); }
const slots = [0, 7, 21, 63, 64, 70, 99, 120, 127, 33];
const res = { stores: [], requests: [], selects: [], fields: [], temperament: [] };
const blockOf = (s) => { const i = s.indexOf(0xf0); return i < 0 ? null : s.slice(i, s.indexOf(0xf7, i) + 1); };
const store = (d, pp) => { b.send(programFrame(d, pp)); b.settle(); b.run(6_000_000); }; // a store waits about 150 ms (0x05E9) before it writes
const select = (pp) => { b.send([0xc0, pp]); b.settle(); b.run(6_000_000); };
const TABLE = 0x48; // the part the Z80 writes
const table = (pp) => b.mem.slice(pp < 64 ? 0xe000 : 0xe080, (pp < 64 ? 0xe000 : 0xe080) + TABLE);

slots.forEach((pp, k) => {
  store(progs[k], pp);
  res.stores.push({ pp: progName(pp), ok: Array.from(b.mem.slice(addr(pp), addr(pp) + 32)).every((x, i) => x === progs[k][i]) });
});
slots.forEach((pp, k) => {
  b.takeSent();
  b.send(requestFrame(pp)); b.settle(); b.run(2_000_000); b.settle();
  const m = blockOf(b.takeSent());
  const f = programFrame(progs[k], pp);
  res.requests.push({ pp: progName(pp), ok: !!m && isProgram(m) && m.length === f.length && m.every((x, i) => x === f[i]) });
});

// program changes: each expands its program; the same program in another slot gives the same table, others differ
b.mem[0x6086] |= 1; // MIDI program changes on (RECORD + 1 on the panel)
const tables = [];
for (const [pp, k] of [[7, 1], [70, 5], [21, 2], [127, 8]]) { select(pp); tables.push({ pp, k, t: Array.from(table(pp)).join() }); }
store(progs[1], 30); select(30);
const again = Array.from(table(30)).join();
tables.forEach((x, i) => res.selects.push({ pp: progName(x.pp), side: x.pp < 64 ? 'left' : 'right', ok: i === 0 ? again === x.t : tables.slice(0, i).every((y) => y.t !== x.t) }));

// each parameter alone: where the expanded table changes
const DERIVED = new Set([0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x56]); // values the Z80 works out from several (the wheel, LFO amounts, the mode)
let slot = 40;
function expand(prog) {
  slot = slot === 40 ? 41 : 40; // a program change to another number each time
  store(prog, slot); select(slot);
  return table(slot);
}
const zero = expand(new Uint8Array(PROGRAM_SIZE));
for (const p of PARAMS) {
  const d = new Uint8Array(PROGRAM_SIZE);
  p.set(d, p.options ? Math.max(...p.options.map(([v]) => v)) : p.max);
  const e = expand(d);
  const changed = [];
  for (let k = 0; k < TABLE; k++) if (e[k] !== zero[k] && !DERIVED.has(k)) changed.push(k);
  let ok;
  if (p.number < 0x100) ok = changed.length > 0 && changed.every((k) => k === 2 * p.offset || k === 2 * p.offset + 1); // a knob: its word
  else if (p.number < 0x200) ok = (p.key === 'single' || changed.length > 0) && changed.every((k) => k >= 0x40 && k <= 0x44); // a switch (Single: the mode as it is)
  else ok = changed.every((k) => k >= 0x40); // bit 6: no knob word
  let centreWord = null;
  if (p.centre != null) { const c = new Uint8Array(PROGRAM_SIZE); p.set(c, p.centre); const ec = expand(c); centreWord = (ec[2 * p.offset] << 8) | ec[2 * p.offset + 1]; ok = ok && centreWord === 0; }
  res.fields.push({ key: p.key, ok, changed: changed.map((k) => (0xe000 + k).toString(16)).join(' '), ...(centreWord != null ? { centreWord } : {}) });
}

// ------------------------------------------------------------------ temperament
const tobj = def.objects.find((o) => o.key === 'temperament');
const T = (n) => b.mem[0xe5a0 + 2 * n] | (b.mem[0xe5a1 + 2 * n] << 8);
const s16 = (w) => (w & 0x8000 ? w - 0x10000 : w);
const cvIndex = (v) => (v < 4 ? 6 * v : 0x22 + 6 * (v - 4)); // the FIFO block: 6 CVs a left voice, 0x14 bytes of shared CVs, the right voices
const sendMsgs = (msgs) => { for (const m of msgs) { b.send(m); b.settle({ quiet: 60000 }); } };
function play(note) { // the voice the note starts: its words +4 / +6 (osc A / B: bias + temperament) and its CVs to the DAC
  b.send([0x90, note, 100]); b.settle({ quiet: 60000 }); b.run(500_000);
  let v = null;
  for (let k = 0; k < 8; k++) { const w = b.word(0xc236 + 0x40 * k); if (w & 0x8000 && ((w >> 8) & 0x7f) === note - 33) v = k; }
  const r = v == null ? null : { voice: v, a: s16(b.word(0xc204 + 0x40 * v)), b: s16(b.word(0xc206 + 0x40 * v)), cvA: b.cvs?.[cvIndex(v)], cvB: b.cvs?.[cvIndex(v) + 1] };
  b.send([0x80, note, 0]); b.settle({ quiet: 60000 }); b.run(300_000);
  return r;
}
const temp = { equal: true };
temp.equal = Array.from({ length: 12 }, (_, n) => T(n)).every((x) => x === 0); // the start: the Final processor clears it
res.temperament.push({ what: 'a fresh start is equal temperament (E5A0-E5B7 all 0)', ok: temp.equal });
// a program with both oscillators following the keyboard; play every key in equal temperament first
const prog = initProgram();
for (const [k, v] of [['kbdB', 1], ['sawB', 1], ['mixB', 63]]) _test.BY_KEY.get(k).set(prog, v);
store(prog, 5); select(5);
const KEYS = Array.from({ length: 76 }, (_, k) => 33 + k);
const base = new Map(KEYS.map((n) => [n, play(n)]));
// the editor's live changes: each parameter's own message, values over the range (negatives, both limits apart)
const data = tobj.init();
const VALUES = [-128, 7, -1000, 64, 1, -37, 999, -2, 127, 0, 300, -64];
TEMP_PARAMS.forEach((p, n) => { writeParam(data, p, VALUES[n]); sendMsgs([p.send(VALUES[n])]); });
res.temperament.push({ what: 'each entry\'s message (F0 01 07 nn) lands at 0xE5A0 + 2 nn as the editor\'s bytes', ok: Array.from(b.mem.slice(0xe5a0, 0xe5a0 + TEMPERAMENT_SIZE)).every((x, i) => x === data[i]) && TEMP_PARAMS.every((p, n) => s16(T(n)) === VALUES[n]) });
const bad = [];
for (const n of KEYS) {
  const r = play(n), r0 = base.get(n), want = VALUES[(n - 33 + 9) % 12];
  const ok = r && r0 && r.a === want && r.b === want && r.cvA - r0.cvA === want && r.cvB - r0.cvB === want && PITCH_CLASSES[n % 12] === TEMP_PARAMS[n % 12].label;
  if (!ok) bad.push({ note: n, r, r0, want });
}
res.temperament.push({ what: 'every key (MIDI 33-108) gets its pitch class\'s entry on both oscillators (C = entry 0, 128 a semitone)', ok: !bad.length, bad: bad.slice(0, 5) });
const step = KEYS.slice(1).every((n) => base.get(n).cvA - base.get(n - 1).cvA === 128);
res.temperament.push({ what: 'a semitone is 128 CV steps (equal temperament, keys 33-108)', ok: step });
// oscillator B's Keyboard switch off: only oscillator A moves
const progB = Uint8Array.from(prog); _test.BY_KEY.get('kbdB').set(progB, 0);
store(progB, 6); select(6);
sendMsgs([TEMP_PARAMS[4].send(0)]); const e0 = play(64); sendMsgs([TEMP_PARAMS[4].send(50)]); const e1 = play(64);
res.temperament.push({ what: 'Osc B Keyboard off: oscillator A moves, B does not', ok: e1.cvA - e0.cvA === 50 && e1.cvB === e0.cvB && e1.b === 0 });
select(5);
// the limits: +16383 holds every key's CVs at the DAC's top, -16383 takes the pitch to 0
sendMsgs([TEMP_PARAMS[9].send(TEMP_LIMIT)]); const hi = [33, 57, 105].map(play);
sendMsgs([TEMP_PARAMS[9].send(-TEMP_LIMIT)]); const lo = [33, 57, 105].map(play);
res.temperament.push({ what: 'the limits: +16383 every A at 0x3FFF, -16383 every A at the lowest CV', ok: hi.every((r) => r.cvA === 0x3fff && r.cvB === 0x3fff) && lo.every((r) => r.cvA === lo[0].cvA && r.cvA < base.get(33).cvA) });
// the presets, sent with Send all 12
for (const [label, , cents] of _test.PRESETS) {
  const act = tobj.actions.find((a) => a.label === label);
  let set = null; act.run({ setData: (d) => { set = d; } });
  sendMsgs(tobj.sendAll.build(set));
  const okRam = Array.from(b.mem.slice(0xe5a0, 0xe5a0 + TEMPERAMENT_SIZE)).every((x, i) => x === set[i]);
  const g = play(67), g0 = base.get(67); // G
  res.temperament.push({ what: `preset ${label}: the RAM table is the editor's, G plays ${cents[7]} cents`, ok: okRam && g.cvA - g0.cvA === Math.round(cents[7] * 1.28) });
}
// a fresh start after all this is equal temperament again
const fresh = new T8Board(MAIN, { final: FINAL }); fresh.boot(30_000_000);
res.temperament.push({ what: 'power-on clears it (a new start)', ok: Array.from(fresh.mem.slice(0xe5a0, 0xe5a0 + TEMPERAMENT_SIZE)).every((x) => x === 0) });
// entries outside 0-11 (not sent by the editor): where the Z80 puts them
sendMsgs([[0xf0, 0x01, 0x07, 12, 4, 3, 2, 1, 0xf7], [0xf0, 0x01, 0x07, 48, 8, 7, 6, 5, 0xf7]]);
res.temperament.push({ what: 'entries 12-127 (the editor never sends them): 12 -> 0xE5B8, 48 -> 0xE500 (the low address byte wraps)', ok: b.mem[0xe5b8] === 0x34 && b.mem[0xe5b9] === 0x12 && b.mem[0xe500] === 0x78 && b.mem[0xe501] === 0x56, info: true });

const ok = (l) => l.filter((x) => x.ok).length;
console.log('stores', ok(res.stores), '/', res.stores.length, res.stores.filter((x) => !x.ok).map((x) => x.pp).join(' '));
console.log('requests answered with the editor\'s messages', ok(res.requests), '/', res.requests.length, res.requests.filter((x) => !x.ok).map((x) => x.pp).join(' '));
console.log('program changes expand the program for the Final processor', ok(res.selects), '/', res.selects.length, res.selects.map((x) => `${x.pp}:${x.side}:${x.ok}`).join(' '));
console.log('parameters alone change only their own place', ok(res.fields), '/', res.fields.length, res.fields.filter((x) => !x.ok).map((x) => `${x.key}[${x.changed}]${x.centreWord != null ? ` centre ${x.centreWord}` : ''}`).join(' '));
console.log('temperament', ok(res.temperament), '/', res.temperament.length);
for (const t of res.temperament) console.log(`  ${t.ok ? 'ok  ' : 'FAIL'} ${t.what}${t.bad?.length ? ' ' + JSON.stringify(t.bad) : ''}`);
console.log('Final processor tunes skipped', b.tunes);
if (out) writeFileSync(out, JSON.stringify(res, null, 1));
process.exit([...res.stores, ...res.requests, ...res.selects, ...res.fields, ...res.temperament].every((x) => x.ok) ? 0 : 1);
