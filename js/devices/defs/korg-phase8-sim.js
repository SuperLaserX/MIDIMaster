// Demo mode: a phase8 that answers as its own program 1.3 does, with its error: after a program was read (1C), a program change
// answers with a dump and loads nothing
// (tests/korg-phase8-emu.test.js holds the two side by side).
import * as D from './korg-phase8-data.js';

const { AT, VOICES, PROGRAMS, upTo } = D;
/** A program as the unit has it after loading: values near the ends go to the ends. */
export function taken(d) {
  const e = Uint8Array.from(d);
  for (const l of D.LANES) {
    e[l.at] = l.key === 'mod' ? D.modKept(d[l.at]) : D.kept(d[l.at]); e[l.at + 1] = d[l.at + 1] ? 1 : 0;
    for (let i = l.at + 2; i < l.at + AT.LANE; i++) e[i] = D.kept(d[i]);
  }
  for (const v of upTo(VOICES)) e[AT.SHIFTS + v] = D.kept(d[AT.SHIFT_LANE + 1] ? d[AT.SHIFT_LANE] : d[AT.SHIFTS + v]);
  e[AT.SHIFT_LANE] = D.kept(d[AT.SHIFTS]); return e;
}
export function simulate() {
  const demo = (n) => {
    const d = D.initProgram(), hit = (v, ...l) => D.putHits(d, 0, v, l.map((s) => ({ tick: s * 48, gate: 40 }))); if (n > 2) return d;
    [[[0, 4, 8, 12], [2, 6, 10, 14], [3, 11], [7]], [[0, 6, 12], [3, 9, 15], [5]], [[0], [2], [4], [6], [8], [10], [12], [14]]][n].forEach((l, v) => hit(v, ...l));
    d[0x3024] = 40 * n; d[0x3326] = 60; upTo(VOICES).forEach((v) => { d[4 + AT.LANE * v] = 30 + 8 * v; }); return d;
  };
  const st = { programs: upTo(PROGRAMS).map(demo), global: D.initGlobal(), at: 0, tempo: 64, notes: [], playing: false, dumps: false }; st.edit = taken(st.programs[0]);
  const ch = () => st.global[0x1c], ctx = () => ({ channel: ch() }), say = (fn) => D.M.say(ctx(), fn);
  function one(b) {
    if (b[0] === 0xf0) {
      if (b[1] === 0x7e && (b[2] === 0x7f || b[2] === ch()) && b[3] === 6 && b[4] === 1) return [Uint8Array.of(0xf0, 0x7e, ch(), 6, 2, 0x42, D.PRODUCT, 1, 1, 0, 3, 0, 1, 0, 0xf7)];
      const fn = D.fnOf(b); if (fn === null || (b[2] & 15) !== ch()) return [];
      if (fn === 0x10) return [D.M.edit(ctx(), st.edit)]; if (fn === 0x0e) return [D.M.global(ctx(), st.global)]; if (fn === 0x1c) { st.dumps = true; return D.numberOf(b) < PROGRAMS ? [D.M.store(ctx(), D.numberOf(b), st.programs[D.numberOf(b)])] : []; }
      if (![0x40, 0x4c, 0x51].includes(fn)) return []; if (b.length !== { 0x40: D.SIZE + 8, 0x4c: D.SIZE + 10, 0x51: D.GLOBAL + 8 }[fn]) return [say(0x26)];
      const d = Uint8Array.from(b.slice(fn === 0x4c ? 9 : 7, -1));
      if (fn === 0x40) st.edit = taken(d); if (fn === 0x4c && b[7] < PROGRAMS) st.programs[b[7]] = d; if (fn === 0x51) { d.set(D.initGlobal().slice(0, 4)); st.global = d; }
      return [say(0x23)];
    }
    if (b[0] === 0xfa || b[0] === 0xfb) { if (!st.global[0x0e]) st.playing = true; return []; } if (b[0] === 0xfc) { if (!st.global[0x0e]) st.playing = false; return []; }
    if (b[0] >= 0xf0 || (b[0] & 15) !== ch()) return []; const kind = b[0] & 0xf0;
    if (kind === 0xc0 && b[1] < PROGRAMS && !st.global[0x12]) { if (st.dumps) return [D.M.store(ctx(), b[1], st.programs[b[1]])]; st.at = b[1]; st.edit = taken(st.programs[b[1]]); }
    if (kind === 0x90 && b[2]) st.notes.push(b[1]);
    if (kind === 0xb0 && !st.global[0x10]) {
      if (b[1] === 31) st.tempo = b[2]; else if (b[1] === 122) st.global[0x16] = b[2] ? 0 : 1;
      else if (b[1] === 121) { for (const l of D.LANES) if (l.key !== 'shift') st.edit[l.at] = l.voice === undefined ? 0 : l.label === 'Envelope' ? 50 : 63; st.tempo = 64; }
      else st.edit = D.takeCC(st.edit, b[1], b[2]) ?? st.edit;
    }
    return [];
  }
  return { state: st, handle(b) { if (b[0] === 0xf0) return one(b); const out = []; for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; out.push(...one(b.slice(i, i + n))); i += n; } return out; } };
}
