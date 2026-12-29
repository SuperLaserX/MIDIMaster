// The pretend DPM V3 and DPM 4 for the demo, as their programs behave in the emulator.
import * as D from './peavey-dpm-data.js';
import { simulateSamples } from './peavey-dpm-samples.js';

const WORDS = ['Saw', 'Bells', 'Strings', 'Bass', 'Organ', 'Kit'], WAVES = [2, 29, 52, 35, 26, 105];
/** Programs of ours, not the factory's. */
export function demoProgram(M, n) {
  const k = n % 6, d = D.initProgram(M, `${M.v3 ? 'Demo ' : ''}${WORDS[k]}`.slice(0, M.nameLength - 2).trimEnd() + String(n % 100).padStart(2, '0')), put = (at, v) => { d[at] = v & 255; };
  if (M.v3) { put(13, WAVES[k]); put(25, WAVES[(k + 1) % 6]); put(32, (n * 13) % 80); put(27, (n % 9) - 4); put(38, 99 - (n * 7) % 60); put(94, 20 + (n * 3) % 60); put(184, n % 3); put(198, (n * 5) % 60); } else { put(7, WAVES[k] + 1); put(15, n % 2 ? WAVES[(k + 1) % 6] + 1 : 0); put(17, (n % 9) - 4); put(0x16, 99 - (n * 7) % 60); put(0x77, 20 + (n * 3) % 60); put(0xcc, n % 3); put(0xd7, (n * 5) % 60); }
  put(M.fxAt.type, [0, 1, 3, 11][n % 4]); put(M.fxAt.type + 1, [2, 0, 4, 0][n % 4]); put(M.fxAt.mix, 30); put(M.fxAt.mix + 1, 40);
  if (n % 25 === 24) { put(M.v3 ? 124 : 0x8a, 1); if (M.v3) put(149, n); else put(0x9a, (n + 1) % 100); }
  return d;
}
export function demoKits(M) {
  const d = new Uint8Array(M.size.kits);
  for (let k = 0; k < D.KITS; k++) for (let p = 0; p < D.PIECES; p++) { const o = (k * D.PIECES + p) * M.piece; if (M.v3) d.set([73 + ((p + k) % 32), 35 + p, 0, 50, 0, 90, 10, 0], o); else d.set([0, 73 + ((p + k) % 32), 35 + p, 0, 0, 50, 0, 99, 90, 10], o); }
  return d;
}
export function demoGlobal(M) {
  const d = new Uint8Array(M.size.global);
  if (M.v3) { d[3] = 255; d[4] = 1; d[12] = 4; for (let i = 0; i < 128; i++) d[298 + i] = i; for (let c = 0; c < 4; c++) d[15 + 2 * c] = c + 1; } else {
    d[4] = 1; for (let i = 5; i < 12; i++) d[i] = 3; d[12] = 1; d[0x2ad] = 4; for (let s = 0; s < 10; s++) for (let c = 0; c < 16; c++) { d[0x1c + 32 * s + c] = c < 4 ? c : 255; d[0x2c + 32 * s + c] = 100; }
    for (let i = 0; i < 128; i++) d[0x1a3 + 2 * i] = i % 100;
  }
  return d;
}
export function simulate(M) {
  const P = D.protocol(M), st = { programs: Array.from({ length: M.programs }, (_, n) => demoProgram(M, n)), edit: demoProgram(M, 0), kits: demoKits(M), global: demoGlobal(M), bank: 0, program: 0, cc: 0 };
  const channel = () => st.global[1], samples = simulateSamples(channel); st.samples = samples.list;
  /** What the receiver keeps: the last bytes stay as they were. */
  const taken = (kind, was, d) => { const x = was.slice(); x.set(d.subarray(0, M.taken[kind])); return x; };
  const legal = (d) => { const { type } = M.fxAt; if (M.v3 && D.weight(d[type], d[type + 1]) > 100) { d[type] = 0; d[type + 1] = 0; } return d; };
  function handle(raw) {
    const [a, b, c] = raw;
    if (a < 0xf0) {
      if ((a & 15) !== channel()) return [];
      if ((a & 0xf0) === 0xb0) { st.cc = b; if (M.v3 && b === 32 && c < M.banks && (st.global[3] & 8) && !st.global[297] && st.global[0] < 2) st.bank = c; }
      if ((a & 0xf0) === 0xc0 && b < 100) { st.program = 100 * st.bank + b; st.edit = st.programs[st.program].slice(); }
      return [];
    }
    const s = samples.handle(raw); if (s) return s;
    const m = P.parse(raw); if (!m || m.ch !== channel()) return [];
    const at = 100 * st.bank + m.n, ch = m.ch;
    if (m.kind === 'ask') {
      if (m.what === 'programs') return M.v3 ? [P.pack(ch, [0, D.ALL], D.joined(st.programs))] : st.programs.map((x, n) => P.program(ch, n, x));
      if (m.what === 'playing') return [P.program(ch, 6, st.edit)];
      if (m.what === 'program') return m.n < 100 ? [P.program(ch, m.n, st.programs[at])] : [];
      if (m.what === 'kits') return [P.kits(ch, st.kits)];
      if (m.what === 'global') return [P.global(ch, st.global)];
      return m.what === 'names' ? [P.pack(ch, [0x7f], D.joined(st.programs.map((x) => x.subarray(0, M.nameLength))))] : [];
    }
    if (m.kind === 'program' && M.v3) st.edit = legal(taken('program', st.edit, m.data));
    else if (m.kind === 'program' && m.n < 100) { st.programs[m.n] = taken('program', st.programs[m.n], m.data); st.program = m.n; }
    else if (m.kind === 'programs') for (let n = 0; n < M.programs; n++) st.programs[n] = m.data.slice(n * M.size.program, (n + 1) * M.size.program);
    else if (m.kind === 'kits') st.kits = taken('kits', st.kits, m.data);
    else if (m.kind === 'global') { st.global = taken('global', st.global, m.data); if (!M.v3) { st.global[4] = 1; for (let i = 5; i < 12; i++) st.global[i] = 3; } }
    else if (m.kind === 'bank') for (let n = 0; n < 100; n++) st.programs[100 * m.n + n] = m.data.slice(n * M.size.program, (n + 1) * M.size.program);
    else if (m.kind === 'save' && m.n < 100) st.programs[at] = st.edit.slice();
    else if (m.kind === 'value' && m.n < M.size.program && m.n !== 117) { st.edit[m.n] = m.data; const { type } = M.fxAt; if ((m.n === type || m.n === type + 1) && D.weight(st.edit[type], st.edit[type + 1]) > 100) st.edit[m.n] = 0; }
    return [];
  }
  return { state: st, handle };
}
