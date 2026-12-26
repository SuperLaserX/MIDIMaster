// The NTS-3 of the demo mode: its programs, its global settings, its user effects and its answers, as Korg's MIDI implementation gives them.
import { unpack, pack } from './korg-ms2000.js';
import { PRODUCT, PROGRAMS, FX, SILENT, EFFECTS, upTo, isProgram, isGlobal, initProgram, initGlobal, decoder, putValue, setType, nameAt, loaded } from './korg-nts3-data.js';

/** units: simulatedUnits2 of its loader; ctxOf(units): the loaded effects as the editor would know them; whole: it rounds 128 / total down before it chooses an effect. */
export function nts3Sim({ units: make, ctxOf, channel = 0, whole = false }) {
  const demo = [['Demo Filter', [0, 11, 15, 5], 0], ['Demo Dub', [13, 14, 17, 26], 3], ['Demo Drone', [32, 8, 12, 19], 1], ['Demo Glitch', [20, 21, 25, 24], 5]];
  const programs = upTo(PROGRAMS).map((i) => { const x = demo[i]; if (!x) return initProgram('Init'); const d = initProgram(x[0]); x[1].forEach((t, k) => { setType(d, k, t); putValue(d, `f${k + 1}on`, k < 2 ? 1 : 0); putValue(d, `f${k + 1}x`, 200 * k + 100); }); putValue(d, 'routing', x[2]); return d; });
  const st = { programs, edit: Uint8Array.from(programs[0]), global: initGlobal(), n: 0, bank: 0 }, ch = () => st.global[13], say = (fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | ch(), 0, 1, PRODUCT, fn, ...x, 0xf7]), slots = make(ch), next = decoder(); st.units = slots.units; st.global[13] = channel;
  /** An effect chosen by its controller: the settings are those of the unit, not the editor's plain start. */
  function choose(k, v) {
    const ctx = ctxOf(slots.units), mine = loaded(ctx), total = EFFECTS.length + mine.length, n = Math.min(total - 1, Math.floor(whole ? v / Math.floor(128 / total) : v * total / 128));
    setType(st.edit, k, n < SILENT ? n : n === total - 1 ? SILENT : mine[n - SILENT].value, ctx); if (n < SILENT) putValue(st.edit, `f${k + 1}s1v`, 300);
  }
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0) {
        if ((b[0] & 15) !== ch() || !st.global[10]) return null;
        if ((b[0] & 0xf0) === 0xc0) { const n = 100 * st.bank + b[1]; if (n < PROGRAMS) { st.n = n; st.edit = Uint8Array.from(st.programs[n]); } return null; } if ((b[0] & 0xf0) !== 0xb0) return null;
        if (b[1] === 32) st.bank = b[2]; const hit = next(b[1], b[2], st.edit); if (hit?.p.fx !== undefined) choose(hit.p.fx, b[2]); else if (hit) putValue(st.edit, hit.p.key, hit.v);
        if (b[1] === 12 || b[1] === 13) upTo(FX).forEach((k) => putValue(st.edit, `f${k + 1}${b[1] === 12 ? 'x' : 'y'}`, b[2] << 3)); return null;
      }
      const version = [1, 0, 1, 0]; if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, PRODUCT, 1, 1, 0, ...version, 0xf7])];
      if (b[1] === 0x42 && b[2] === 0x50 && b[3] === 0) return [Uint8Array.from([0xf0, 0x42, 0x50, 1, ch(), b[4], PRODUCT, 1, 1, 0, ...version, 0xf7])];
      if (b[1] !== 0x42 || b[2] !== (0x30 | ch()) || b[5] !== PRODUCT) return null;
      const fn = b[6], data = (at) => Uint8Array.from(unpack(b.slice(at, -1))), n = b[7] + 128 * b[8];
      if (fn === 0x10) return [say(0x40, ...pack(st.edit))]; if (fn === 0x1c) return n < PROGRAMS ? [say(0x4c, b[7], b[8], ...pack(st.programs[n]))] : [say(0x26)]; if (fn === 0x0e) return [say(0x51, ...pack(st.global))]; if (fn === 0x0d) return [say(0x5d, st.n & 127, st.n >> 7)];
      if (fn === 0x17) return [say(0x47, 6, 2, 0, 0)]; if (fn === 0x18) return [say(0x48, ...pack([0, 0, 1, 0, 0, 128, 0, 0, 50]))];
      if (fn === 0x40) { const d = data(7); if (!isProgram(d)) return [say(0x26)]; st.edit = d; return [say(0x23)]; } if (fn === 0x4c) { const d = data(9); if (!isProgram(d) || n >= PROGRAMS) return [say(0x26)]; st.programs[n] = d; return [say(0x23)]; }
      if (fn === 0x51) { const d = data(7); if (!isGlobal(d)) return [say(0x26)]; st.global = d; return [say(0x23)]; }
      return slots.handle(b) ?? [say(0x26)];
    },
    names: () => st.programs.map(nameAt),
  };
}
