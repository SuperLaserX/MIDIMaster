// The Prophet-5 / Prophet-10 Rev4's SHARC+ program (core 1 of the ADSP-SC57x, from the Main OS 2.1.0 update; python -I
// tools/sequential/p5r4_ldr.py writes re/sequential/prophet5rev4/sharc1.bin, the L1 from SHARC byte address 0x240000,
// sharc1_ext.bin, the blocks the loader puts into L2, and sharc1_blocks.txt, the block list), read with the Take 5 row's
// SHARC+ disassembler and emulator (tools/sequential/sharc_dis.mjs, sharc_emu.mjs, take5_sharc.mjs).
//
//   node tools/sequential/p5r4_sharc.mjs list         the listing of every code block with labels and callers, into
//                                                     re/sequential/prophet5rev4/sharc1.lst
//   node tools/sequential/p5r4_sharc.mjs check        decoder consistency (as take5_sharc.mjs check)
//   node tools/sequential/p5r4_sharc.mjs params       every program parameter through the voice code's handler (in
//                                                     tools/sequential/sharc_emu.mjs): which it only stores, which
//                                                     it acts on, and which offsets of its parameter array are read
//   node tools/sequential/p5r4_sharc.mjs xref ADDR [SPAN]  instructions that name byte address ADDR (hex) or ADDR..+N

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeVisa, format, imageReaders } from './sharc_dis.mjs';
import { sweep, descend, xrefs, vectors, machine, newCpu } from './take5_sharc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIR = path.join(ROOT, 're/sequential/prophet5rev4');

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
  // code: the blocks in L1 block 3 (0x380000 on); the IVT at 0x240000 is ISA code, decoded separately; the 8 bytes at
  // 0x380354 are a data word pair between two code blocks (the code at 0x38035C is called; 0x380000's 8 bytes are code)
  const code = [];
  for (const b of blocks.filter((x) => x.where === 'L1' && x.addr >= 0x380000 && x.addr !== 0x380354).sort((x, y) => x.addr - y.addr)) {
    const last = code[code.length - 1];
    if (last && last.to === b.addr / 2) last.to = (b.addr + b.count) / 2;
    else code.push({ from: b.addr / 2, to: (b.addr + b.count) / 2 });
  }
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
  const lines = [`; SHARC+ core 1 (Prophet-5 Rev4 Main OS 2.1.0): reset entry ${core.entry.toString(16)} (VISA short-word addresses)`,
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

// ---- the program parameters: what the voice code does with each (row 45) ------------------------------------------
// The ARM OS sends every program parameter of both layers (0x2003C994: layer << 24 | parameter << 16 | value) into the
// L2 mailbox 0x20004000; the SHARC's mailbox reader (0x1C4D80) passes a word whose top byte is under 8 to the parameter
// handler 0x1C3D9F (R4 = layer, R8 = parameter, R12 = value), which stores it in the parameter array 0x2C3CC8 + 4p
// (layer B 0x18C further) and jumps through the table 0x241C40 (99 entries) to the parameter's own code.
export const VOICE = { handler: 0x1c3d9f, params: 0x2c3cc8, layer: 0x18c, table: 0x241c40, exit: 0x1c3e78, none: 0x1c3e17 };
/** The parameters whose table entry is the handler's exit (or the 0x800 path, which exits for p < 99): stored only. */
export const storedOnly = (core) => Array.from({ length: 99 }, (_, p) => p).filter((p) => [VOICE.exit, VOICE.none].includes(core.word(VOICE.table + 4 * p)));

/** Run the handler for layer / parameter / value, every callee replaced by a recorder. */
export async function runHandler(core, layer, p, v) {
  const mach = machine(core);
  const cpu = await newCpu(core, mach);
  const calls = [];
  cpu.R[4] = layer; cpu.R[8] = p; cpu.R[12] = v;
  cpu.call(VOICE.handler, { stubs: (a) => (c) => { calls.push({ to: a, r4: c.R[4], r8: c.R[8], r12: c.R[12] }); return 0; } });
  return { writes: mach.log, calls, steps: cpu.steps };
}
/** 'store' when the handler only writes the parameter's word, else 'more'. */
export const effectOf = (layer, p, v, r) => (r.writes.length === 1 && r.writes[0].a === VOICE.params + VOICE.layer * layer + 4 * p && r.writes[0].v === v && !r.calls.length ? 'store' : 'more');

/** Instructions reading the parameter array at a constant word offset (DM(off, Ix) with Ix from the array base, or an
 *  absolute address inside it): Map offset -> [addresses]. */
export function constantReads(core) {
  const all = sweep(core);
  const lst = [...all.values()];
  const out = new Map();
  const add = (off, pc) => { if (!out.has(off)) out.set(off, []); out.get(off).push(pc); };
  for (const ins of lst) for (const m of ins.mem) {
    if (m.dir !== 'r') continue;
    if (m.addr !== undefined && m.addr >= VOICE.params && m.addr < VOICE.params + 2 * VOICE.layer) add(((m.addr - VOICE.params) % VOICE.layer) / 4, ins.pc);
  }
  // DM(off, Ix) after "MODIFY(Ix, 0x2C3CC8)" or "Ix = MODIFY(Iy, 0x2C3CC8)" within the next 12 instructions
  for (let i = 0; i < lst.length; i++) {
    const t = lst[i].text;
    const mm = /(?:MODIFY\((I\d+), 0x2c3cc8\)|(I\d+) = MODIFY\(I\d+, 0x2c3cc8\))/.exec(t);
    if (!mm) continue;
    const reg = mm[1] || mm[2];
    for (let k = i + 1; k < Math.min(lst.length, i + 13); k++) {
      for (const re of [new RegExp(`= DM\\((-?0x[0-9a-f]+|\\d+), ${reg}\\)`, 'g')]) {
        let x;
        while ((x = re.exec(lst[k].text))) add(Number(x[1]), lst[k].pc);
      }
      if (new RegExp(`\\b${reg} = `).test(lst[k].text)) break; // the register is reloaded
    }
  }
  return out;
}

async function params() {
  const core = loadCore();
  const only = storedOnly(core);
  const reads = constantReads(core);
  let bad = 0;
  const more = [];
  for (const layer of [0, 1]) for (let p = 0; p < 99; p++) {
    const v = p === 89 ? 2 : 0x55 + (p & 0x1f); // Mode: a stack (other values are taken as Normal and only stored)
    const e = effectOf(layer, p, v, await runHandler(core, layer, p, v));
    // Mode (89) is the program's (layer A's): its code returns at once for layer B
    const expectStore = only.includes(p) || (p === 89 && layer === 1);
    if (expectStore !== (e === 'store')) { bad++; console.log(`layer ${layer} parameter ${p}: table ${only.includes(p) ? 'exit' : 'code'}, handler ${e}`); }
    if (layer === 0 && e !== 'store') more.push(p);
  }
  console.log(`handler 0x${VOICE.handler.toString(16)}: stores every parameter at 0x${VOICE.params.toString(16)} + 4p (layer B + 0x${VOICE.layer.toString(16)}); acts on ${more.length}: ${more.join(' ')}`);
  console.log(`stored only: ${only.join(' ')}`);
  console.log(`read elsewhere at a constant offset: ${[...reads.keys()].sort((a, b) => a - b).map((o) => `${o} (${reads.get(o).map((a) => a.toString(16)).join(',')})`).join('; ')}`);
  for (const p of [93, 94]) if (!only.includes(p) || reads.has(p)) { bad++; console.log(`parameter ${p} is used`); }
  console.log(bad ? `${bad} problems` : 'parameters 93 and 94: stored, never acted on or read by the voice code');
  return bad;
}

export { machine, newCpu, decodeVisa };

if (process.argv[1] && process.argv[1].endsWith('p5r4_sharc.mjs')) {
  const [cmd, a1, a2] = process.argv.slice(2);
  if (cmd === 'check') process.exit(check() ? 1 : 0);
  else if (cmd === 'params') params().then((b) => process.exit(b ? 1 : 0), (e) => { console.error(e); process.exit(1); });
  else if (cmd === 'list') list();
  else if (cmd === 'xref') xref(a1, a2);
  else console.log('usage: node tools/sequential/p5r4_sharc.mjs list | check | params | xref ADDR [SPAN]');
}
