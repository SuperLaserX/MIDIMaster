// The Take 5's two SHARC+ programs (from the Main OS 2.1.0.2 update; python -I tools/sequential/take5_ldr.py writes
// re/sequential/take5/sharc1.bin / sharc2.bin, the L1 of each core from SHARC byte address 0x240000,
// sharcN_ext.bin, the blocks the loader puts into L2 / DDR, and sharcN_blocks.txt, the block list).
//
//   node tools/sequential/take5_sharc.mjs list [1|2]   the listing of every code block (a linear sweep, which agrees
//                                                      with a recursive descent from the vectors) with labels and
//                                                      callers, into re/sequential/take5/sharcN.lst
//   node tools/sequential/take5_sharc.mjs check        decoder consistency on both programs (see below)
//   node tools/sequential/take5_sharc.mjs xref 1 ADDR  instructions that name byte address ADDR (hex) or ADDR..+N
//
// The check: every instruction of every code block has a known encoding; the recursive descent from the reset and
// interrupt vectors reaches only instruction starts of the sweep; every direct branch / call / DO-loop end lands on
// an instruction start; every call sequence ("CJUMP f (DB); DM(I7, M7) = R2; DM(I7, M7) = <address>") pushes one
// less than the address after the sequence (the epilogue returns with JUMP (M14, I12) and M14 = 1).

import fs from 'node:fs';
import path from 'node:path';
import { decodeVisa, decodeIsa, format, imageReaders } from './sharc_dis.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
export const DIR = path.join(ROOT, 're/sequential/take5');

export function loadCore(n) {
  const buf = fs.readFileSync(path.join(DIR, `sharc${n}.bin`));
  const r = imageReaders(buf, 0x240000);
  const blocksText = fs.readFileSync(path.join(DIR, `sharc${n}_blocks.txt`), 'utf8');
  const lines = blocksText.split(/\r?\n/);
  const entry = parseInt(/entry \(VISA short-word address\) (0x[0-9a-f]+)/.exec(blocksText)[1], 16);
  const blocks = [];
  for (const l of lines) {
    const m = /^(L1|EXT)\s+0x([0-9a-f]+) .*count 0x([0-9a-f]+) (data|fill)/.exec(l);
    if (m) blocks.push({ where: m[1], addr: parseInt(m[2], 16), count: parseInt(m[3], 16), fill: m[4] === 'fill' });
  }
  // the blocks outside L1, as the loader writes them (fills as zeros)
  const ext = [];
  const eb = fs.readFileSync(path.join(DIR, `sharc${n}_ext.bin`));
  let o = 0;
  for (const b of blocks.filter((x) => x.where === 'EXT')) {
    const addr = eb.readUInt32LE(o), count = eb.readUInt32LE(o + 4);
    o += 8;
    if (addr !== b.addr || count !== b.count) throw new Error('ext block list mismatch');
    ext.push({ addr, count, data: b.fill ? null : eb.subarray(o, o + count) });
    if (!b.fill) o += count;
  }
  // code: the data blocks in L1 block 3 (0x380000) and, on core 2, the large block at 0x24a0fc in block 0
  // (the IVT at 0x240000 is ISA code, decoded separately)
  // (a zero fill between them is NOPs, reached from the start-up code: merged into one range)
  const code = [];
  // (the 8 zero bytes at 0x380444 are data: a word pair in front of the code at 0x38044c)
  const zero8 = (b) => b.count === 8 && !b.fill && buf.subarray(b.addr - 0x240000, b.addr - 0x240000 + 8).every((x) => x === 0);
  for (const b of blocks.filter((x) => x.where === 'L1' && (x.addr >= 0x380000 || x.addr === 0x24a0fc) && !zero8(x)).sort((x, y) => x.addr - y.addr)) {
    const last = code[code.length - 1];
    if (last && last.to === b.addr / 2) last.to = (b.addr + b.count) / 2;
    else code.push({ from: b.addr / 2, to: (b.addr + b.count) / 2 });
  }
  /** 32-bit word at a byte address in L1 or an EXT block (undefined outside them). */
  const word = (ba) => {
    if (ba >= 0x240000 && ba + 4 <= 0x240000 + buf.length) return buf.readUInt32LE(ba - 0x240000);
    for (const e of ext) if (ba >= e.addr && ba + 4 <= e.addr + e.count) return e.data ? e.data.readUInt32LE(ba - e.addr) : 0;
    return undefined;
  };
  return { n, buf, ...r, ext, entry, blocks, code, word, blocksText };
}

export function vectors(core) {
  const out = [];
  for (let k = 0; k < 0x80; k++) {
    const ins = decodeIsa(core.rd48, 0x90000 + k);
    if (ins.flow && ins.target !== undefined) out.push({ vec: k >> 2, at: 0x90000 + k, target: ins.target, ins });
  }
  return out;
}

/** Recursive descent over VISA code from the given short-word entries; returns Map sw -> ins. */
export function descend(core, entries) {
  const seen = new Map();
  const work = [...entries];
  while (work.length) {
    let a = work.pop();
    let delay = -1;
    while (!seen.has(a)) {
      const ins = decodeVisa(core.rd, a);
      seen.set(a, ins);
      if (ins.bad) break;
      if (ins.target !== undefined && ins.flow) work.push(ins.target);
      const db = /\(DB/.test(ins.text);
      const end = (ins.flow === 'jump' || ins.flow === 'ijump' || ins.flow === 'ret' || ins.flow === 'rti') && !ins.conditional;
      if (delay > 0) { delay--; if (delay === 0) break; }
      if (end) { if (db) delay = 2; else break; }
      a += ins.len;
    }
  }
  return seen;
}

/** Linear sweep of every code block: Map sw -> ins (in address order). */
export function sweep(core) {
  const all = new Map();
  for (const { from, to } of core.code) {
    for (let a = from; a < to;) {
      const ins = decodeVisa(core.rd, a);
      all.set(a, ins);
      a += ins.len;
    }
  }
  return all;
}

const inCode = (core, sw) => core.code.some((c) => sw >= c.from && sw < c.to);

/** Callers / jumpers per target and code addresses named as data (function pointers). */
export function xrefs(core, all) {
  const to = new Map();
  const add = (t, from, kind) => {
    if (!to.has(t)) to.set(t, []);
    to.get(t).push({ from, kind });
  };
  for (const ins of all.values()) {
    if (ins.target !== undefined && ins.flow) add(ins.target, ins.pc, ins.cjump ? 'call' : ins.flow);
    for (const im of ins.imm) if (inCode(core, im.v)) add(im.v, ins.pc, 'ptr');
  }
  return to;
}

export function check(log = console.log) {
  let bad = 0;
  for (const n of [1, 2]) {
    const core = loadCore(n);
    const all = sweep(core);
    const vec = vectors(core);
    const seen = descend(core, [core.entry, ...vec.map((v) => v.target)]);
    let unknown = 0, offTarget = 0, pushes = 0, pushBad = 0, branches = 0, notSwept = 0;
    for (const a of seen.keys()) if (!all.has(a)) { notSwept++; if (notSwept < 4) log(`core ${n}: descent start ${a.toString(16)} not in the sweep`); }
    for (const [a, ins] of all) {
      if (ins.bad || ins.type === 'unknown') { unknown++; if (unknown < 6) log(`core ${n} unknown: ${format(ins)}`); }
      if (ins.target !== undefined) {
        branches++;
        if (!all.has(ins.target)) { offTarget++; if (offTarget < 6) log(`core ${n} target off: ${format(ins)}`); }
      }
      if (ins.cjump) {
        const s1 = all.get(a + ins.len);
        const s2 = s1 && all.get(a + ins.len + s1.len);
        if (s2 && s2.type === '16a' && /DM\(I7, M7\)/.test(s2.text)) {
          pushes++;
          if (s2.mem[0].value + 1 !== a + ins.len + s1.len + s2.len) { pushBad++; if (pushBad < 6) log(`core ${n} push mismatch at ${a.toString(16)}`); }
        }
      }
    }
    // the reset vector's descent (minus the IVT's own entries at 0x380000, data) must be inside the sweep
    log(`core ${n}: ${all.size} instructions in ${core.code.length} code blocks, ${unknown} unknown encodings; ` +
      `${seen.size} reached from the vectors (${notSwept} not on a sweep start); ${branches} direct targets ` +
      `(${offTarget} not on an instruction start); ${pushes} call sequences (${pushBad} with a wrong return address)`);
    bad += unknown + offTarget + pushBad + notSwept;
  }
  log(bad ? `${bad} problems` : 'decoder consistent on both programs');
  return bad;
}

function list(n) {
  const core = loadCore(n);
  const all = sweep(core);
  const to = xrefs(core, all);
  const vec = vectors(core);
  const lines = [`; SHARC+ core ${n} (Take 5 Main OS 2.1.0.2): reset entry ${core.entry.toString(16)} (VISA short-word addresses)`,
    '; interrupt vector table (ISA, 4 instructions a vector, at normal word 0x90000):'];
  for (const v of vec) lines.push(`;   vector ${v.vec} at ${v.at.toString(16)}: ${v.ins.text}`);
  let prev = -1;
  for (const [a, ins] of all) {
    if (prev >= 0 && a !== prev) lines.push('', `; ---- block at ${a.toString(16)} (byte ${(a * 2).toString(16)})`);
    if (to.has(a)) {
      const xs = to.get(a);
      const calls = xs.filter((x) => x.kind === 'call' || x.kind === 'ptr');
      if (calls.length) lines.push('');
      lines.push(`L_${a.toString(16)}:  ; ${xs.slice(0, 6).map((x) => `${x.kind} ${x.from.toString(16)}`).join(', ')}${xs.length > 6 ? ` (+${xs.length - 6})` : ''}`);
    }
    lines.push(format(ins));
    prev = a + ins.len;
  }
  const out = path.join(DIR, `sharc${n}.lst`);
  fs.writeFileSync(out, lines.join('\n') + '\n');
  console.log(`wrote ${out}: ${all.size} instructions`);
}

function xref(n, addrHex, spanHex) {
  const core = loadCore(n);
  const all = sweep(core);
  const lo = parseInt(addrHex, 16), hi = lo + (spanHex ? parseInt(spanHex, 16) : 1);
  for (const ins of all.values()) {
    const hit = ins.mem.some((m) => (m.addr !== undefined && m.addr >= lo && m.addr < hi) || (ins.type === '15a' && m.off >= lo && m.off < hi)) ||
      ins.imm.some((im) => im.v >= lo && im.v < hi) || (ins.modify && ins.modify.v >= lo && ins.modify.v < hi);
    if (hit) console.log(format(ins));
  }
}

// ---- running the cores' own parameter handlers (tools/sequential/sharc_emu.mjs) ----------------------------------

/** A core's memory for the emulator: its L1 image and loader blocks, everything else zero; writes logged. */
export function machine(core) {
  const l1 = Buffer.from(core.buf);
  const other = new Map();
  for (const e of core.ext) if (e.data) for (let k = 0; k < e.count; k++) other.set(e.addr + k, e.data[k]);
  const log = [];
  const STACK = [0x30000000, 0x30020000];
  const getb = (a) => (a >= 0x240000 && a < 0x240000 + l1.length ? l1[a - 0x240000] : other.get(a) || 0);
  const setb = (a, v) => { if (a >= 0x240000 && a < 0x240000 + l1.length) l1[a - 0x240000] = v; else other.set(a, v); };
  const load = (a, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + getb((a + k) >>> 0); return v >>> 0; };
  const store = (a, n, v) => {
    a >>>= 0;
    if (!(a >= STACK[0] && a < STACK[1])) log.push({ a, n, v: n === 4 ? v >>> 0 : v & (n === 2 ? 0xffff : 0xff) });
    for (let k = 0; k < n; k++) setb((a + k) >>> 0, (v >>> (8 * k)) & 0xff);
  };
  return { load, store, log, STACK };
}

export async function newCpu(core, mach) {
  const { Sharc } = await import('./sharc_emu.mjs');
  const cpu = new Sharc({ rd: core.rd, load: mach.load, store: mach.store });
  // the C run-time's fixed modify registers
  cpu.M[5] = 0; cpu.M[6] = 1; cpu.M[7] = -1; cpu.M[13] = 0; cpu.M[14] = 1; cpu.M[15] = -1;
  cpu.I[6] = cpu.I[7] = mach.STACK[1] - 16;
  return cpu;
}

// the program parameters the ARM OS forwards to both cores (every one under 193) but never reads itself (row 44)
export const FORWARDED_UNREAD = [13, 14, 15, 16, 17, 18, 32, 33, 53, 55, 61, 62, 79, 80, 81, 82, 85, 88, 91, 94, 97, 100,
  101, 102, 103, 104, 105, 106, 180, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192];
/** Core 1 (the voices): its message handler and the array it keeps every parameter 0-192 in. */
export const C1 = { handler: 0x1c3cf1, params: 0x2c0000, table: 0x2413bc, tableSize: 0xb6, none: 0x1c3d64, exit: 0x1c3dba };
/** Core 2 (the effects): its handler, the FX and reverb slots and what builds and switches them. */
export const C2 = {
  handler: 0x12cb69, table: 0x247cc4, fx: 0x2d30fc, reverb: 0x2d318c, setType: 0x1c1edf, slotInit: 0x1c1d41,
  engines: 0x1c1e1f, apply: 0x1c2387, bypass: 0x1c1f60, offEngineFx: 0x2d2e10, offEngineReverb: 0x2d2ec0, reverbEngine: 0x2ce158,
  offClass: 0x12c41a, reverbBuffers: [0x81e22c80, 0x81e42c80],
};

/** Run a core's message handler for parameter p = value v, every callee replaced by a recorder. */
export async function runHandler(core, p, v) {
  const mach = machine(core);
  const cpu = await newCpu(core, mach);
  const calls = [];
  const stubs = (a) => (cpu2) => { calls.push({ to: a, r4: cpu2.R[4], r8: cpu2.R[8], r12: cpu2.R[12] }); return 0; };
  if (core.n === 1) { cpu.R[4] = p; cpu.R[8] = v; } else {
    cpu.R[8] = p; cpu.R[12] = v; cpu.R[4] = 0;
    // core 2's drive processor (0x2D30F8, built by the start-up code): an object whose methods are recorded
    const OBJ = 0x30030100, VT = 0x30030000;
    for (let k = 0; k < 16; k++) mach.store(VT + 4 * k, 4, 0x500000 + k);
    mach.store(OBJ, 4, VT); mach.store(0x2d30f8, 4, OBJ);
    mach.log.length = 0;
  }
  cpu.call(core.n === 1 ? C1.handler : C2.handler, { stubs });
  return { writes: mach.log, calls, steps: cpu.steps };
}

/** What core 1 / core 2 do with a forwarded parameter: 'store' (core 1 only keeps it), 'none', or a description. */
export function effectOf(core, p, v, r) {
  if (core.n === 1) {
    const only = r.writes.length === 1 && r.writes[0].a === C1.params + 4 * p && r.writes[0].v === v && !r.calls.length;
    return only ? 'store' : 'more';
  }
  if (!r.writes.length && !r.calls.length) return 'none';
  if (r.calls.length === 1 && r.calls[0].to === C2.setType && !r.writes.length) return `type ${r.calls[0].r8} of the ${r.calls[0].r4 === C2.reverb ? 'reverb' : r.calls[0].r4 === C2.fx ? 'FX' : '?'} slot`;
  return 'more';
}

/**
 * Core 2's effect slot built and switched by its own code: the slot (FX or reverb), its engines, on (or bypassed),
 * then set_type(type) and the apply step. Returns { requested, active, engine }.
 */
export async function slotEngine(c2, slot, type, on = true) {
  const isRev = slot === C2.reverb ? 1 : 0;
  const mach = machine(c2);
  const cpu = await newCpu(c2, mach);
  const inCode = (a) => c2.code.some((r) => a >= r.from && a < r.to);
  const stubs = (a) => (inCode(a) ? undefined : () => 0); // engine methods: their classes are set up at start-up
  cpu.R[4] = slot; cpu.R[8] = isRev; cpu.call(C2.slotInit, { stubs });
  cpu.R[4] = slot; cpu.call(C2.engines, { stubs });
  const FAKE_VT = 0x30030000;
  for (let k = 0; k < 16; k++) mach.store(FAKE_VT + 4 * k, 4, 0x500000 + k);
  for (let k = 0; k < 13; k++) { const eng = mach.load(slot + 0x10 + 4 * k, 4); if (eng && !mach.load(eng, 4)) mach.store(eng, 4, FAKE_VT); }
  cpu.R[4] = slot; cpu.R[8] = on ? 0 : 1; cpu.call(C2.bypass, { stubs });
  cpu.R[4] = slot; cpu.R[8] = type; cpu.call(C2.setType, { stubs });
  const requested = mach.load(slot + 8, 4);
  cpu.R[4] = slot; cpu.call(C2.apply, { stubs });
  return { requested, active: mach.load(slot + 4, 4), engine: mach.load(slot + 12, 4) };
}

async function params() {
  const c1 = loadCore(1), c2 = loadCore(2);
  let bad = 0;
  const used1 = [], used2 = [];
  for (let p = 0; p < 193; p++) {
    const v = 0x55 + (p & 0x1f);
    let e1, e2;
    try { e1 = effectOf(c1, p, v, await runHandler(c1, p, v)); } catch (e) { e1 = `error ${e.message}`; }
    try { e2 = effectOf(c2, p, v, await runHandler(c2, p, v)); } catch (e) { e2 = `error ${e.message}`; }
    if (e1 !== 'store') used1.push(p);
    if (e2 !== 'none') used2.push(p);
    if (FORWARDED_UNREAD.includes(p) && (e1 !== 'store' || e2 !== (p === 55 ? `type ${v} of the reverb slot` : 'none'))) {
      bad++; console.log(`parameter ${p}: core 1 ${e1}, core 2 ${e2}`);
    }
  }
  console.log(`core 1 handler 0x${C1.handler.toString(16)}: every parameter 0-192 is stored at 0x${C1.params.toString(16)} + 4p; it does more for ${used1.length}: ${used1.join(' ')}`);
  console.log(`core 2 handler 0x${C2.handler.toString(16)}: does something for ${used2.length}: ${used2.join(' ')}`);
  for (const [slot, name, n] of [[C2.reverb, 'reverb slot', 4], [C2.fx, 'FX slot', 15]]) {
    const seen = [];
    for (let t = 0; t < n; t++) {
      const r = await slotEngine(c2, slot, t);
      seen.push(`${t}->${r.active}/${r.engine.toString(16)}${r.requested === t ? '' : ' (ignored)'}`);
    }
    const off = await slotEngine(c2, slot, 1, false);
    console.log(`${name}: type -> active type / engine: ${seen.join(', ')}; type 1 bypassed: ${off.active}/${off.engine.toString(16)}`);
  }
  const rev = [await slotEngine(c2, C2.reverb, 0), await slotEngine(c2, C2.reverb, 1), await slotEngine(c2, C2.reverb, 2), await slotEngine(c2, C2.reverb, 1, false)];
  if (rev[0].engine !== C2.offEngineReverb || rev[1].engine !== C2.reverbEngine || rev[2].requested !== 0 || rev[3].engine !== C2.offEngineReverb) {
    bad++; console.log('the reverb slot does not switch as the docs say');
  }
  console.log(bad ? `${bad} problems` : 'the forwarded parameters as the docs say: unused by both cores except 55 (the reverb slot\'s type: 0 Off, 1 Reverb)');
  return bad;
}

if (process.argv[1] && process.argv[1].endsWith('take5_sharc.mjs')) {
  const [cmd, a1, a2, a3] = process.argv.slice(2);
  if (cmd === 'check') process.exit(check() ? 1 : 0);
  else if (cmd === 'params') params().then((b) => process.exit(b ? 1 : 0), (e) => { console.error(e); process.exit(1); });
  else if (cmd === 'list') for (const n of a1 ? [Number(a1)] : [1, 2]) list(n);
  else if (cmd === 'xref') xref(Number(a1), a2, a3);
  else console.log('usage: node tools/sequential/take5_sharc.mjs list [1|2] | check | xref N ADDR [SPAN]');
}
