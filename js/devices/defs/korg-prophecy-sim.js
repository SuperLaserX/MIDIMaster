// Demo mode: a Prophecy in memory, answering as its own program does (tests/korg-prophecy-emu.test.js). The sounds are our own.

import * as C from './korg-prophecy-codec.js';
import * as P from './korg-prophecy-params.js';
import { writeParam } from '../../core/model/memmap.js';

const { FN, M, SIZE } = C;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// name, category, oscillator set, settings [page, item, value] of the shared engine (korg-trinity-voices.js)
const KINDS = [
  ['Mono Lead', 0, 0, [[0x31, 0, 0], [0x1c, 7, 7], [0x22, 6, 90], [0x23, 3, 55], [0x23, 14, 45], [0x23, 9, 40], [0x29, 3, 40], [0x29, 6, 20], [0x28, 7, 25], [0x28, 13, 20]]],
  ['Comb Reso', 1, 1, [[0x22, 0, 40], [0x22, 6, 99], [0x32, 14, 70], [0x23, 3, 70], [0x28, 13, 30]]],
  ['Glass Bell', 8, 2, [[0x22, 0, 0], [0x22, 6, 99], [0x33, 36, 28], [0x26, 6, 0], [0x26, 5, 70], [0x28, 0, 1], [0x28, 19, 35]]],
  ['Ring Metal', 10, 3, [[0x22, 0, 40], [0x22, 6, 80], [0x34, 0, 0], [0x1c, 6, 5], [0x26, 6, 0], [0x26, 5, 55]]],
  ['Round Bass', 2, 0, [[0x31, 0, 1], [0x1c, 1, 1], [0x22, 12, 70], [0x23, 3, 38], [0x23, 9, 45], [0x29, 3, 30], [0x29, 6, 0]]],
  ['Small Horn', 5, 9, [[0x22, 0, 99], [0x28, 0, 1], [0x28, 19, 20]]],
  ['Reed Pipe', 6, 10, [[0x22, 0, 99], [0x28, 0, 1], [0x28, 19, 25]]],
  ['Steel Pluck', 4, 11, [[0x22, 0, 99], [0x28, 0, 1], [0x28, 19, 20]]],
];
function demoProgram(n) {
  const [name, category, set, more] = KINDS[n % KINDS.length], d = P.initProgram(`${name} ${Math.floor(n / KINDS.length) + 1}`);
  P.VOICE.put(d, 0x1b, 0, category); P.VOICE.put(d, 0x1c, 0, set);
  for (const m of more) P.VOICE.put(d, ...m);
  return d;
}
function demoPattern(n) {
  const d = P.initPattern(n);
  if (n < P.USER) return d;
  const tones = [[1, 2, 3, 4, 3, 2], [1, 1, 3, 2, 1, 4, 2, 3], [1, 3, 2, 4], [1, 5, 2, 4, 3, 2, 1, 2], range(16, (i) => 1 + ((i * 5) % 7))][n - P.USER];
  tones.forEach((t, i) => d.set([0, t, i % 4 ? 80 : 120, i % 2 ? 40 : 70], P.STEP_AT + 4 * i)); d[P.STEP_AT + 4 * tones.length + 1] = P.END;
  return d;
}

export function simulate() {
  const st = { edit: null, at: [0, 0], banks: range(2, (b) => range(64, (i) => demoProgram(i + 3 * b))), global: P.initGlobal(), patterns: range(10, demoPattern), msb: 0, lsb: 0 };
  st.global[163] = 0;
  st.edit = Uint8Array.from(st.banks[0][0]);
  const lists = [P.GLOBAL, P.PROGRAM];
  const same = (d) => Uint8Array.from(d);
  /** A program change as the unit follows it: the bank by its bank select numbers, the program by the number map. */
  function select(pc) {
    const G = st.global, s8 = (v) => (v << 24) >> 24;
    const b = [0, 1].find((x) => [[180, st.lsb], [181, st.msb]].every(([at, v]) => s8(G[at + 2 * x]) < 0 || G[at + 2 * x] === v));
    if (!(G[179] & 2) || b === undefined) return;
    const i = range(64, (n) => G[186 + 64 * b + n]).indexOf(pc);
    if (i >= 0) { st.at = [b, i]; st.edit = same(st.banks[b][i]); }
  }
  function handle(raw) {
    const ch = st.global[176];
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, ch, 6, 2, 0x42, C.MODEL_ID, 0, 1, 0, 13, 0, 1, 0, 0xf7]];
    if (raw[0] === (0xb0 | ch) && raw[1] === 0) { st.msb = raw[2]; return []; }
    if (raw[0] === (0xb0 | ch) && raw[1] === 32) { st.lsb = raw[2]; return []; }
    if (raw[0] === (0xc0 | ch)) { select(raw[1]); return []; }
    const m = C.parse(raw);
    if (!m) return raw[0] === 0xf0 ? null : [];
    if (m.ch !== ch || !(st.global[178] & 2)) return [];
    const say = (fn) => [C.frame(ch, fn)], h = m.head ?? [], protect = st.global[163];
    if (m.fn === FN.change) {
      if (m.group === 2 || m.group === undefined) return [];
      const p = lists[m.group]?.find((x) => x.no === m.no), d = m.group ? st.edit : st.global;
      if (p) writeParam(d, { ...p, readOnly: false }, P.fromByte(p, m.value));
      return [];
    }
    if (m.data && !m.good) return say(FN.error);
    switch (m.fn) {
      case FN.editReq: return [M.edit(ch, st.edit)];
      case FN.globalReq: return [M.global(ch, st.global)];
      case FN.allReq: return [M.all(ch, { global: st.global, programs: st.banks.flat(), patterns: st.patterns })];
      case FN.patternReq: return h[0] & 0x10 ? [M.patterns(ch, st.patterns)] : st.patterns[h[0]] ? [M.pattern(ch, h[0], st.patterns[h[0]])] : [];
      case FN.programReq: return h[0] & 0x10 ? [M.bank(ch, h[0] & 1, st.banks[h[0] & 1])] : h[1] < 64 ? [M.program(ch, h[0], h[1], st.banks[h[0] & 1][h[1]])] : [];
      case FN.modeReq: return h.length ? say(FN.format) : [C.frame(ch, FN.mode, 0, 0, 0, 4)];
      case FN.edit: st.edit = same(m.program); return say(FN.ok);
      case FN.store: if (protect & 1) return []; st.banks[h[0] & 1][h[1] & 63] = same(st.edit); return say(FN.written);
      case FN.program: if (protect & 1) return []; for (const x of m.programs) st.banks[x.bank][x.n] = same(x.d); return say(FN.ok);
      case FN.pattern: if (protect & 2) return []; for (const x of m.patterns) { st.patterns[x.n] = same(x.d); } return say(FN.ok);
      case FN.global: { const keep = [st.global[176], st.global[178]]; st.global = same(m.global); [st.global[176], st.global[178]] = keep; return say(FN.ok); }
      case FN.all: { const keep = [st.global[176], st.global[178]]; st.global = same(m.global); [st.global[176], st.global[178]] = keep; for (const x of m.programs) st.banks[x.bank][x.n] = same(x.d); for (const x of m.patterns) st.patterns[x.n] = same(x.d); return say(FN.ok); }
      default: return [];
    }
  }
  return { state: st, handle };
}
