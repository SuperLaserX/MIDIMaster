// The Sequential Pro 3's SHARC+ program (core 1 of the ADSP-SC57x, from the Main OS 1.2.1.0 update; python -I
// tools/sequential/pro3_ldr.py writes re/sequential/pro3/sharc1.bin, the L1 from SHARC byte address 0x240000,
// sharc1_ext.bin, the blocks the loader puts into L2 / DDR, and sharc1_blocks.txt, the block list), read with the
// Take 5 row's SHARC+ disassembler and emulator (tools/sequential/sharc_dis.mjs, sharc_emu.mjs, take5_sharc.mjs; used
// unchanged).
//
//   node tools/sequential/pro3_sharc.mjs list         the listing of every code block with labels and callers, into
//                                                     re/sequential/pro3/sharc1.lst
//   node tools/sequential/pro3_sharc.mjs check        decoder consistency (as take5_sharc.mjs check)
//   node tools/sequential/pro3_sharc.mjs params       every program parameter under 444 through the voice program's
//                                                     handler (in sharc_emu.mjs): which it only stores, which it acts
//                                                     on, and which of the kept bytes any instruction reads
//   node tools/sequential/pro3_sharc.mjs xref ADDR [SPAN]  instructions that name byte address ADDR (hex) or ADDR..+N

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeVisa, format, imageReaders } from './sharc_dis.mjs';
import { sweep, descend, xrefs, vectors, machine, newCpu } from './take5_sharc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIR = path.join(ROOT, 're/sequential/pro3');

export function loadCore() {
  const buf = fs.readFileSync(path.join(DIR, 'sharc1.bin'));
  const r = imageReaders(buf, 0x240000);
  const blocksText = fs.readFileSync(path.join(DIR, 'sharc1_blocks.txt'), 'utf8');
  const entry = parseInt(/entry \(VISA short-word address\) (0x[0-9a-f]+)/.exec(blocksText)[1], 16);
  const blocks = [];
  for (const l of blocksText.split(/\r?\n/)) {
    const m = /^(L1|EXT)\s+0x([0-9a-f]+) .*count 0x([0-9a-f]+) (data|fill)/.exec(l);
    if (m) blocks.push({ where: m[1], addr: parseInt(m[2], 16), count: parseInt(m[3], 16), fill: m[4] === 'fill' });
  }
  const ext = [];
  const eb = fs.readFileSync(path.join(DIR, 'sharc1_ext.bin'));
  let o = 0;
  for (const b of blocks.filter((x) => x.where === 'EXT')) {
    const addr = eb.readUInt32LE(o), count = eb.readUInt32LE(o + 4);
    o += 8;
    if (addr !== b.addr || count !== b.count) throw new Error('ext block list mismatch');
    ext.push({ addr, count, data: b.fill ? null : eb.subarray(o, o + count) });
    if (!b.fill) o += count;
  }
  // code: the blocks in L1 block 3 (0x380000 on) and the large block at 0x242c44 in block 0 (as the Take 5's core 2
  // 0x24a0fc), each decoded on its own (the reset entry 0x1C0FAC starts its block); the IVT at 0x240000 is ISA code,
  // decoded separately; the 8 bytes at 0x380300 are a data word pair between two code blocks (as the Prophet-5 Rev4's
  // 0x380354)
  const code = blocks.filter((x) => x.where === 'L1' && (x.addr >= 0x380000 || x.addr === 0x242c44) && !(x.count === 8 && !x.fill))
    .sort((x, y) => x.addr - y.addr).map((b) => ({ from: b.addr / 2, to: (b.addr + b.count) / 2 }));
  const word = (ba) => {
    if (ba >= 0x240000 && ba + 4 <= 0x240000 + buf.length) return buf.readUInt32LE(ba - 0x240000);
    for (const e of ext) if (ba >= e.addr && ba + 4 <= e.addr + e.count) return e.data ? e.data.readUInt32LE(ba - e.addr) : 0;
    return undefined;
  };
  return { n: 1, buf, ...r, ext, entry, blocks, code, word, blocksText };
}

export function check(log = console.log) {
  const core = loadCore();
  const all = sweep(core);
  const vec = vectors(core);
  const seen = descend(core, [core.entry, ...vec.map((v) => v.target)]);
  let unknown = 0, offTarget = 0, pushes = 0, pushBad = 0, branches = 0, notSwept = 0;
  for (const a of seen.keys()) if (!all.has(a)) { notSwept++; if (notSwept < 4) log(`descent start ${a.toString(16)} not in the sweep`); }
  for (const [a, ins] of all) {
    if (ins.bad || ins.type === 'unknown') { unknown++; if (unknown < 6) log(`unknown: ${format(ins)}`); }
    if (ins.target !== undefined) {
      branches++;
      if (!all.has(ins.target)) { offTarget++; if (offTarget < 6) log(`target off: ${format(ins)}`); }
    }
    if (ins.cjump) {
      const s1 = all.get(a + ins.len);
      const s2 = s1 && all.get(a + ins.len + s1.len);
      if (s2 && s2.type === '16a' && /DM\(I7, M7\)/.test(s2.text)) {
        pushes++;
        if (s2.mem[0].value + 1 !== a + ins.len + s1.len + s2.len) { pushBad++; if (pushBad < 6) log(`push mismatch at ${a.toString(16)}`); }
      }
    }
  }
  log(`core 1: ${all.size} instructions in ${core.code.length} code blocks, ${unknown} unknown encodings; ${seen.size} reached from the vectors ` +
    `(${notSwept} not on a sweep start); ${branches} direct targets (${offTarget} not on an instruction start); ${pushes} call sequences (${pushBad} with a wrong return address)`);
  const bad = unknown + offTarget + pushBad + notSwept;
  log(bad ? `${bad} problems` : 'decoder consistent on the program');
  return bad;
}

function list() {
  const core = loadCore();
  const all = sweep(core);
  const to = xrefs(core, all);
  const vec = vectors(core);
  const lines = [`; SHARC+ core 1 (Pro 3 Main OS 1.2.1.0): reset entry ${core.entry.toString(16)} (VISA short-word addresses)`,
    '; interrupt vector table (ISA, 4 instructions a vector, at normal word 0x90000):'];
  for (const v of vec) lines.push(`;   vector ${v.vec} at ${v.at.toString(16)}: ${v.ins.text}`);
  let prev = -1;
  for (const [a, ins] of all) {
    if (prev >= 0 && a !== prev) lines.push('', `; ---- block at ${a.toString(16)} (byte ${(a * 2).toString(16)})`);
    if (to.has(a)) {
      const xs = to.get(a);
      if (xs.some((x) => x.kind === 'call' || x.kind === 'ptr')) lines.push('');
      lines.push(`L_${a.toString(16)}:  ; ${xs.slice(0, 6).map((x) => `${x.kind} ${x.from.toString(16)}`).join(', ')}${xs.length > 6 ? ` (+${xs.length - 6})` : ''}`);
    }
    lines.push(format(ins));
    prev = a + ins.len;
  }
  const out = path.join(DIR, 'sharc1.lst');
  fs.writeFileSync(out, lines.join('\n') + '\n');
  console.log(`wrote ${out}: ${all.size} instructions`);
}

function xref(addrHex, spanHex) {
  const core = loadCore();
  const all = sweep(core);
  const lo = parseInt(addrHex, 16), hi = lo + (spanHex ? parseInt(spanHex, 16) : 1);
  for (const ins of all.values()) {
    const hit = ins.mem.some((m) => (m.addr !== undefined && m.addr >= lo && m.addr < hi) || (ins.type === '15a' && m.off >= lo && m.off < hi)) ||
      ins.imm.some((im) => im.v >= lo && im.v < hi) || (ins.modify && ins.modify.v >= lo && ins.modify.v < hi);
    if (hit) console.log(format(ins));
  }
}

// ---- the program parameters: what the voice code does with each (row 46a) -----------------------------------------
// The ARM OS sends every program parameter under 444 (0x8842602C -> 0x8842543C: parameter << 16 | value, the live
// value) through its mailbox object to the SHARC+; the SHARC's message loop (0x125782) passes R4 = (word >> 16) & 0xFFF
// and R8 = word & 0xFFFF to the parameter handler 0x124A59. For R4 under 0x4DE the handler first stores the value in
// the parameter array 0x2CEF30 + 4p (the store in the delay slots of its branch at 0x124A8D), then for p under 390 jumps
// through the table 0x2418CC to the parameter's own code (0x124AF2: the common exit, no code); 390-443 only stored.
export const VOICE = { handler: 0x124a59, params: 0x2cef30, table: 0x2418cc, tableSize: 390, exit: 0x124af2 };
/** The bytes the ARM OS never shows or reads (row 46) and forwards to the SHARC+. */
export const KEPT = [30, 31, 32, 33, 34, 35, 36, 37, 38, 61, 62, 78, 79, 88, 89, 117, 118, 119, 120, 121, 122, 123, 124, 125,
  158, 159, 160, 161, 162, 163, 164, 165, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 341, 342, 343, 344, 345, 346,
  353, 354, 355, 356, 357, ...Array.from({ length: 16 }, (_, k) => 406 + k), 425, 440, 441, 442, 443];
/** The parameters whose table entry is the handler's exit, and 390-443 (past the table): stored only. */
export const storedOnly = (core) => Array.from({ length: 444 }, (_, p) => p).filter((p) => p >= VOICE.tableSize || core.word(VOICE.table + 4 * p) === VOICE.exit);

/** Run the handler for parameter / value, every callee replaced by a recorder. */
export async function runHandler(core, p, v) {
  const mach = machine(core);
  const cpu = await newCpu(core, mach);
  const calls = [];
  cpu.R[4] = p; cpu.R[8] = v;
  cpu.call(VOICE.handler, { stubs: (a) => (c) => { calls.push({ to: a, r4: c.R[4], r8: c.R[8], r12: c.R[12] }); return 0; } });
  return { writes: mach.log, calls, steps: cpu.steps };
}
/** 'store' when the handler only writes the parameter's word, else 'more'. */
export const effectOf = (p, v, r) => (r.writes.length === 1 && r.writes[0].a === VOICE.params + 4 * p && r.writes[0].v === v && !r.calls.length ? 'store' : 'more');

/**
 * Every instruction that names an address in the parameter array 0x2CEF30-0x2CF61F (xref: 58; no pointer to it is kept
 * as data), with the parameters it reads, followed by hand from the listing (re/sequential/pro3/sharc1.lst):
 * absolute reads are taken from the instruction; a base loaded into an I register is followed to its reads.
 */
export const SITES = {
  0x121fc1: { reads: [], what: 'start-up: the array cleared (writes only)' },
  0x1225d3: { reads: [99, 100, 101, 111, 112, 113], what: '0x1225BA(R4 = 99 or 111; callers 0x124D57, 0x125D2C, 0x125D40): R4, R4 + 1, R4 + 2 (LFO Sync or Wave Reset)' },
  0x1225ea: { reads: [105, 106, 107, 114, 115, 116], what: 'the same loop: 105-107 (DM(M5, I5)), 114-116 (DM(9, I5)), I5 one word on each pass' },
  0x122927: { reads: [90, 91, 92, 99, 100, 101, 105, 106, 107, 114, 115, 116], what: 'the LFO loop (3 passes): I0 = 114 - 15 = 99 + k: DM(I0, M6) 99-101, DM(-10, I0) 90-92, DM(5, I0) 105-107, PM(14, I14) 114-116; I0 restored from I14' },
  0x1247d9: { reads: [21, 22, 23], what: 'I2 = 18, MODIFY(I2, 12) (bytes): 21-23 (Key Follow) in a 3-pass loop' },
  0x1248e9: { reads: [18, 19, 20], what: 'DM(M4, I3) with M4 = 18 + the paraphonic voice index 0x2C02B4 (0-2): 18-20 (Glide)' },
  0x124a90: { reads: [], what: 'the handler\'s own store (0x2CEF30 + 4p)' },
  0x12516c: { reads: [18, 19, 20], what: 'I5 = 18: DM(M7, I5) after each one-word MODIFY: 18, 19, 20' },
  0x12560f: { reads: [105, 106, 107], what: 'I5 = 105: DM(I5, M6) three times' },
  0x125c8e: { reads: [105, 106, 107], what: 'I2 = 105: DM(M5, I2) after MODIFY(I2, 4) twice' },
  0x1c29de: { reads: [73, 74, 75, 83, 84, 85], what: 'DM(M4, I4) with M4 = 73 / 74 / 75 or 83 / 84 / 85 (FX 1 / FX 2 Param 1-3)' },
  0x1c2ddd: { reads: [71, 81], what: 'DM(M4, I3) with M4 = 71 or 81 (FX 1 / FX 2 Type)' },
  0x1c35be: { reads: [132, 133], what: 'I3 = 0x208 + I4 (8, 12) + the base: 132, 133 (Aux Env Velocity)' },
  0x1c3726: { reads: [134, 135, 136, 137, 154, 155, 156, 157], what: 'M9 = 0x218 + I4 (0-12) + the base: PM(I12, M13) 134-137 (Delay), PM(20, I12) 154-157 (Env Loop)' },
};

/** Absolute reads of the array: Map parameter -> [instruction addresses]. */
export function absoluteReads(core) {
  const out = new Map();
  for (const ins of sweep(core).values()) for (const m of ins.mem) {
    if (m.dir !== 'r' || m.addr === undefined || m.addr < VOICE.params || m.addr >= VOICE.params + 4 * 0x1bc) continue;
    const p = (m.addr - VOICE.params) / 4;
    if (!out.has(p)) out.set(p, []);
    out.get(p).push(ins.pc);
  }
  return out;
}
/** Every instruction naming an address in the array (as `xref`). */
export function arrayRefs(core) {
  const lo = VOICE.params, hi = VOICE.params + 4 * 0x1bc;
  return [...sweep(core).values()].filter((ins) => ins.mem.some((m) => m.addr !== undefined && m.addr >= lo && m.addr < hi) ||
    ins.imm.some((im) => im.v >= lo && im.v < hi) || (ins.modify && ins.modify.v >= lo && ins.modify.v < hi));
}

export async function params(log = console.log) {
  const core = loadCore();
  const only = storedOnly(core);
  let bad = 0;
  const more = [];
  for (let p = 0; p < 444; p++) {
    const v = 0x55 + (p & 0x1f);
    const e = effectOf(p, v, await runHandler(core, p, v));
    if (only.includes(p) !== (e === 'store')) { bad++; log(`parameter ${p}: table ${only.includes(p) ? 'exit' : 'code'}, handler ${e}`); }
    if (e !== 'store') more.push(p);
  }
  log(`handler 0x${VOICE.handler.toString(16)}: stores every parameter 0-443 at 0x${VOICE.params.toString(16)} + 4p; acts on ${more.length}: ${more.join(' ')}`);
  const abs = absoluteReads(core);
  log(`read at a constant address: ${[...abs.keys()].sort((a, b) => a - b).map((p) => `${p} (${abs.get(p).map((a) => a.toString(16)).join(',')})`).join('; ')}`);
  const refs = arrayRefs(core);
  const based = refs.filter((ins) => !ins.mem.some((m) => m.addr !== undefined && m.dir === 'r'));
  const unlisted = based.filter((ins) => !SITES[ins.pc]);
  for (const ins of unlisted) { bad++; log(`not followed: ${format(ins)}`); }
  for (const pc of Object.keys(SITES).map(Number)) if (!based.some((ins) => ins.pc === pc)) { bad++; log(`site ${pc.toString(16)} not found`); }
  const indexed = new Set(Object.values(SITES).flatMap((s) => s.reads));
  log(`${refs.length} instructions name the array: ${refs.length - based.length} absolute reads, ${based.length} bases followed (${[...indexed].sort((a, b) => a - b).join(' ')})`);
  for (const p of KEPT) {
    if (!only.includes(p)) { bad++; log(`kept byte ${p} has code in the handler`); }
    if (abs.has(p) || indexed.has(p)) { bad++; log(`kept byte ${p} is read`); }
  }
  log(bad ? `${bad} problems` : `the ${KEPT.length} kept bytes: stored by the handler, never acted on or read by the voice program`);
  return bad;
}

export { machine, newCpu, decodeVisa };

if (process.argv[1] && process.argv[1].endsWith('pro3_sharc.mjs')) {
  const [cmd, a1, a2] = process.argv.slice(2);
  if (cmd === 'check') process.exit(check() ? 1 : 0);
  else if (cmd === 'params') params().then((b) => process.exit(b ? 1 : 0), (e) => { console.error(e); process.exit(1); });
  else if (cmd === 'list') list();
  else if (cmd === 'xref') xref(a1, a2);
  else console.log('usage: node tools/sequential/pro3_sharc.mjs list | check | params | xref ADDR [SPAN]');
}
