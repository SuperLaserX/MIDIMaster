// A simulated KingKORG family unit (demo mode, tests): what OS 1.13 does with what it receives (docs/devices/korg-kingkorg.md).

import { FN, M, kingCodec } from './korg-king-codec.js';
import { KEPT } from './korg-king-params.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** Puts a change (41) into a program, held to the setting's range as the unit does. Returns the setting or null. */
export function applyChange(P, d, id, sub, v) {
  if (id === 0 && sub < 12) { d[sub] = Math.max(32, Math.min(125, v)); return null; }
  const p = P.IDS.get(`${id}/${sub}`);
  if (!p) return null;
  const shown = p.sub !== undefined && p.min === -63 && p.max === 127 ? { ...p, ...p.dynamic(d) } : p; // an oscillator control
  if (shown.hidden && shown !== p) return null;
  if (id === 7 && sub === 8) v += 2; // Formant Shift counts from -2 in a message
  P.writeValue(d, p, Math.max(shown.min, Math.min(shown.max, v)));
  return p;
}

export function kingSim(T, P) {
  const { parse } = kingCodec(T);
  const demo = (i) => {
    const d = P.initProgram(`Demo ${P.progLabel(i)}`), set = (k, v) => P.writeValue(d, P.BY_KEY.get(k), v);
    if (i) { set('t1_12', 1 + (i % (T.oscTypes.length - 1))); set('t1_30', i % 18); set('fx_0', i % 6); set('fx_3', i % 6); set('fx_4', 3); set('fx_7', i % 6); set('c_13', i % 3); set('c_12', i % 8); set('a_0', +(i % 5 === 4)); }
    return d;
  };
  const s = { current: 0, bank: -1, programs: range(T.programs, demo), global: P.initGlobal() };
  s.edit = Uint8Array.from(s.programs[0]);
  let msb = 0, lsb = 0;
  const ch = () => s.global[16], open = () => s.global[27] === 1, locked = () => s.global[P.protectAt] === 1;
  return {
    state: s,
    handle(b) {
      if (b[0] < 0xf0) {
        if ((b[0] & 15) !== ch()) return null;
        if ((b[0] & 0xf0) === 0xb0 && b[1] === 0) msb = b[2]; if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) { lsb = b[2]; s.bank = msb === 0 ? lsb : -1; }
        if ((b[0] & 0xf0) !== 0xc0) return null;
        const n = s.bank * 100 + b[1] - 1; // programs count from 1
        if (s.bank >= 0 && b[1] >= 1 && b[1] <= 100 && n < T.programs && s.global[23]) { s.current = n; s.edit = Uint8Array.from(s.programs[n]); }
        return [];
      }
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, 0x18, 1, T.member, 0, ...T.version, 0xf7])];
      const m = parse(b), c = ch();
      if (!m || m.ch !== c || !open()) return m ? [] : null;
      const say = (fn) => [M.answer(c, fn)], put = (run) => { if (!m.good) return say(m.data?.length === T.size[m.kind] ? FN.error : FN.format); if (locked() && m.fn !== FN.edit) return say(FN.error); run(); return say(FN.ok); };
      switch (m.fn) {
        case FN.editReq: return [M.edit(c, s.edit)];
        case FN.programReq: return m.n < T.programs ? [M.program(c, m.n, s.programs[m.n])] : say(FN.error);
        case FN.globalReq: return [M.global(c, s.global)];
        case FN.edit: return put(() => { s.edit = m.data; });
        case FN.program: return put(() => { s.programs[m.n] = m.data; });
        case FN.global: return put(() => { for (const at of KEPT) m.data[at] = s.global[at]; s.global = m.data; });
        case FN.change: if (m.good) applyChange(P, s.edit, m.id, m.sub, m.value); return []; // no answer
        case FN.write: if (locked() || !m.good || m.n >= T.programs) return say(FN.error); s.programs[m.n] = Uint8Array.from(s.edit); return say(FN.ok);
        default: return [];
      }
    },
  };
}
