// Demo mode: an electribe 2 or electribe sampler that answers as its own program does (tests/korg-e2-emu.test.js holds the two
// side by side). The demo patterns are our own.
import * as B from './korg-e2-data.js';

const { upTo, PATTERNS, partAt, stepAt, put16 } = B;
export function e2Sim(D) {
  const { M, fnOf } = D, four = [0, 4, 8, 12];
  const patterns = upTo(PATTERNS).map((i) => B.setName(B.initPattern(), `Init ${B.patternLabel(i)}`));
  const osc = (d, n, synth, sample) => put16(d, partAt(n) + 8, D.S ? sample : synth);
  const hit = (d, n, steps, note = 60, gate = 72, vel = 96) => steps.forEach((s) => { const o = stepAt(n, s); d.set([1, gate, vel, 1, note + 1], o); });
  const demo = (i, name, bpm, len, make) => { const d = B.setName(patterns[i], name); put16(d, 0x22, bpm * 10); d[0x25] = len - 1; make(d); patterns[i] = d; };
  const beat = (d, len) => { const all = (l) => upTo(len).flatMap((b) => l.map((s) => s + 16 * b)); osc(d, 0, 0, 20); hit(d, 0, all(four)); osc(d, 1, 76, 90); hit(d, 1, all([4, 12])); osc(d, 2, 132, 180); hit(d, 2, all([2, 6, 10, 14]), 60, 40, 80); };
  demo(0, 'Demo 1', 126, 1, (d) => { beat(d, 1); osc(d, 8, 330, 0); hit(d, 8, [0, 3, 6, 11], 36, 60); d[0x100] = 9; d[0x118] = 5; upTo(16).forEach((s) => { d[0x130 + s] = 40 + 5 * s; }); });
  demo(1, 'Demo 2', 94, 2, (d) => { beat(d, 2); [[0, [48, 55, 60]], [16, [46, 53, 58]]].forEach(([s, l]) => { for (const k of upTo(8)) { const o = stepAt(9, s + k); d.set([1, k < 7 ? B.TIE : 90, 90, k ? 0 : 1, ...l.map((v) => v + 1)], o); } }); });
  demo(2, 'Long 1', 140, 4, (d) => { beat(d, 4); d[0x24] = 12; put16(d, 0x3b00, 1); d[0x3b02] = 2; });
  const st = { edit: D.taken(patterns[0]), at: 0, patterns, global: D.initGlobal(), playing: false, bank: [0, 0], notes: [], says: [] };
  const ch = () => st.global[0x29] & 15, ctx = () => ({ channel: ch() }), say = (fn) => Uint8Array.of(0xf0, 0x42, 0x30 | ch(), 0, 1, D.id, fn, 0xf7);
  const PLAIN = Object.fromEntries(D.PATTERN_PARAMS.filter((p) => p.live?.[0] === 'p').map((p) => [p.live[1][0], p])), PART = Object.fromEntries(Object.entries(D.settings).filter(([, x]) => x[3] !== null).map(([k, x]) => [x[3], k]));
  /** One setting (41): out of range, it changes nothing or stops at the end of the range, as there. */
  function set(b) {
    const bank = b[7] | b[8] << 7, id = b[10], v = (b[11] | b[12] << 7 | b[13] << 14) << 11 >> 11;
    if (b[9] === 2) { if (!(bank & 16)) st.edit[0x1b0 + id] = v; }
    else if (bank === 0 && PLAIN[id]) PLAIN[id].set ? PLAIN[id].set(st.edit, v) : (st.edit[PLAIN[id].offset] = v & 255);
    else if (bank >= 16 && bank < 32 && PART[id]) { const o = partAt(bank - 16) + D.settings[PART[id]][2]; if (PART[id] === 'osc') put16(st.edit, o, v); else st.edit[o] = v & 255; if (PART[id] === 'filter') st.edit[o] = D.taken(st.edit)[o]; }
  }
  function one(b) {
    const s = b[0];
    if (s === 0xf0) {
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.of(0xf0, 0x7e, ch(), 6, 2, 0x42, D.id, 1, 0, 0, 2, 2, 0, 0, 0xf7)];
      if (!D.isOurs(b) || (b[2] & 15) !== ch()) return [];
      const fn = fnOf(b), d = D.dump(b), n = b[7] | b[8] << 7;
      if (fn === 0x10) return [M.pattern(ctx(), st.edit)]; if (fn === 0x0e) return [M.global(ctx(), st.global)];
      if (fn === 0x1c) return [n < PATTERNS ? M.store(ctx(), n, st.patterns[n]) : say(0x24)];
      if (fn === 0x41) { set(b); return []; }
      if (![0x40, 0x4c, 0x51].includes(fn)) return [];
      if (!d) return [say(b.length < 200 ? 0x26 : 0x24)];
      if (fn === 0x40) st.edit = Uint8Array.from(D.taken(d)); if (fn === 0x51) { D.KEPT.forEach((i) => { d[i] = st.global[i]; }); st.global = d; }
      if (fn === 0x4c) { if (n >= PATTERNS) return [say(0x24)]; st.patterns[n] = d; }
      return [say(0x23)];
    }
    if (s === 0xfa || s === 0xfb) { if (st.global[0x28] === 1 || st.global[0x28] === 3) st.playing = true; return []; } if (s === 0xfc) { st.playing = false; return []; }
    const rx = st.global[0x2b], c = s & 15;
    if ((s & 0xf0) === 0xc0) { const i = st.bank[1] << 7 | b[1]; if (rx < 2 && c === ch() && i < PATTERNS) { st.at = i; st.edit = Uint8Array.from(D.taken(st.patterns[i])); } return []; }
    if ((s & 0xf0) === 0xb0 && (b[1] === 0 || b[1] === 32)) { if (c === ch()) st.bank[b[1] ? 1 : 0] = b[2]; return []; }
    if (rx) return [];
    if ((s & 0xf0) === 0x90 && b[2]) st.notes.push([c, b[1]]);
    if ((s & 0xf0) === 0xb0) D.takeCC(st.edit, c, b[1], b[2]);
    return [];
  }
  return {
    state: st,
    handle(b) { if (b[0] === 0xf0) return one(b); const out = []; for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; out.push(...one(b.slice(i, i + n))); i += n; } return out; },
  };
}
