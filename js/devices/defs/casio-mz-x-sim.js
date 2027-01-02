// Demo mode: an MZ-X keyboard in memory, built from Casio's MIDI Implementation: a few sets of every kind in the user memory, and the parts.
import { CMD } from './casio-codec.js';
import * as P from './casio-mz-x-params.js';
import * as MIX from './casio-mz-x-parts.js';

export const HELD = 12;
export function simulate() {
  const made = new Map();
  /** Set n of a kind, made when it is first asked for; null: no such place. */
  const setOf = (k, n) => { const id = `${k}:${n}`, im = P.IMAGES[k]; if (!im || n >= HELD) return null; if (!made.has(id)) { const d = im.init(); im.nameField?.set(d, `Demo tone ${n + 1}`); made.set(id, d); } return made.get(id); };
  const state = { setOf, parts: MIX.init(), live: MIX.liveInit(), stage: null }, st = MIX.newState();
  function handle(raw) {
    const m = P.X.readParam(raw);
    if (!m) { if ((raw[0] & 0xf0) === 0xc0 && st.bank[raw[0] & 15] === MIX.STAGE_BANK) state.stage = raw[1]; const x = MIX.take(raw, state.parts, state.live, st); if (x?.parts) state.parts = x.parts; if (x?.live) state.live = x.live; return []; }
    const k = P.keyOfCat(m.cat), d = m.mem === P.USER ? setOf(k, m.number) : null;
    if (m.cmd === CMD.set) { if (d) P.take(P.IMAGES[k], d, raw, m.number); return []; }
    const r = d && P.placeIn(P.IMAGES[k], m); if (!r || m.index + m.count > r.count) return [P.X.frame(CMD.error, [1])];
    return [P.X.setParam(m, Array.from({ length: m.count }, (_, i) => P.stored(d, r, m.index + i)), r.bits)];
  }
  return { state, handle };
}
