// The Prophet-T8 editor against its own 3.6 MAIN OS (the Z80) in the board model (tools/sequential/t8_board.mjs).
// usage: node tools/sequential/check_t8.mjs MAIN.bin FINAL.bin [OUT.json]
//   FINAL.bin: the Z8002 ROM (MSB / LSB interleaved), for the boot routine it hands the Z80.
//   - Programs written by the editor (F0 01 03 pp) land at 0x2000 + 32 pp (0x4000 + 32 (pp - 64) on the right side)
//     byte for byte and are answered with the editor's own messages (F0 01 00 pp).
//   - With MIDI program changes on (the panel's RECORD + 1: 0x6086 bit 0, set here in RAM) a program change makes the
//     Z80 expand the program (0x1E56) into the table the Final processor plays: left 0xE000-0xE07F (0-63), right
//     0xE080-0xE0FF (64-127): knob byte b -> the 16-bit word at +2b (scaled by its width; bipolar knobs offset),
//     switch bits -> packed bits at +0x40-0x44.
//   - Each parameter set alone changes only its own place there (a knob its word, a switch the switch bits, the bit-6
//     values no knob word); a bipolar knob at its centre gives the word 0.
import { readFileSync, writeFileSync } from 'node:fs';
import { T8Board } from './t8_board.mjs';
import { PARAMS, PROGRAM_SIZE, initProgram, programFrame, requestFrame, isProgram, progName } from '../../js/devices/defs/sequential-prophet-t8.js';

const [mainPath, finalPath, out] = process.argv.slice(2);
const b = new T8Board(readFileSync(mainPath), { final: readFileSync(finalPath) });
b.boot(30_000_000);
b.takeSent();
const addr = (pp) => (pp < 64 ? 0x2000 + 32 * pp : 0x4000 + 32 * (pp - 64));
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const progs = [initProgram()];
for (let k = 0; k < 9; k++) { const d = new Uint8Array(PROGRAM_SIZE); for (const p of PARAMS) { const max = p.options ? Math.max(...p.options.map(([v]) => v)) : p.max; p.set(d, Math.floor(rnd() * (max + 1))); } progs.push(d); }
const slots = [0, 7, 21, 63, 64, 70, 99, 120, 127, 33];
const res = { stores: [], requests: [], selects: [], fields: [] };
const blockOf = (s) => { const i = s.indexOf(0xf0); return i < 0 ? null : s.slice(i, s.indexOf(0xf7, i) + 1); };
const store = (d, pp) => { b.send(programFrame(d, pp)); b.settle(); b.run(6_000_000); }; // a store waits about 150 ms (0x05E9) before it writes
const select = (pp) => { b.send([0xc0, pp]); b.settle(); b.run(6_000_000); };
const table = (pp) => b.mem.slice(pp < 64 ? 0xe000 : 0xe080, (pp < 64 ? 0xe000 : 0xe080) + 0x80);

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
  for (let k = 0; k < 0x80; k++) if (e[k] !== zero[k] && !DERIVED.has(k)) changed.push(k);
  let ok;
  if (p.number < 0x100) ok = changed.length > 0 && changed.every((k) => k === 2 * p.offset || k === 2 * p.offset + 1); // a knob: its word
  else if (p.number < 0x200) ok = (p.key === 'single' || changed.length > 0) && changed.every((k) => k >= 0x40 && k <= 0x44); // a switch (Single: the mode as it is)
  else ok = changed.every((k) => k >= 0x40); // bit 6: no knob word
  let centreWord = null;
  if (p.centre != null) { const c = new Uint8Array(PROGRAM_SIZE); p.set(c, p.centre); const ec = expand(c); centreWord = (ec[2 * p.offset] << 8) | ec[2 * p.offset + 1]; ok = ok && centreWord === 0; }
  res.fields.push({ key: p.key, ok, changed: changed.map((k) => (0xe000 + k).toString(16)).join(' '), ...(centreWord != null ? { centreWord } : {}) });
}

const ok = (l) => l.filter((x) => x.ok).length;
console.log('stores', ok(res.stores), '/', res.stores.length, res.stores.filter((x) => !x.ok).map((x) => x.pp).join(' '));
console.log('requests answered with the editor\'s messages', ok(res.requests), '/', res.requests.length, res.requests.filter((x) => !x.ok).map((x) => x.pp).join(' '));
console.log('program changes expand the program for the Final processor', ok(res.selects), '/', res.selects.length, res.selects.map((x) => `${x.pp}:${x.side}:${x.ok}`).join(' '));
console.log('parameters alone change only their own place', ok(res.fields), '/', res.fields.length, res.fields.filter((x) => !x.ok).map((x) => `${x.key}[${x.changed}]${x.centreWord != null ? ` centre ${x.centreWord}` : ''}`).join(' '));
if (out) writeFileSync(out, JSON.stringify(res, null, 1));
process.exit([...res.stores, ...res.requests, ...res.selects, ...res.fields].every((x) => x.ok) ? 0 : 1);
