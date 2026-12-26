// The NTS-1 of the demo mode: its settings, its user units and its answers, as its program 1.20 gives them.
import { pack } from './korg-ms2000.js';
import { simulatedUnits, demoUnit } from './korg-logue-units.js';
import { PRODUCT, PARAMS, BY_CC, initSound, fromCC, paramsOf, upTo } from './korg-nts1-data.js';
import { UNITS, kindOf } from './korg-nts1-units.js';

export function simulate({ channel = 0 } = {}) {
  const st = { channel, sound: initSound(), notes: [] }, slots = simulatedUnits(UNITS, () => st.channel, 36); st.units = slots.units;
  const names = () => { const l = { osc: {}, mod: {}, delay: {}, reverb: {} }; for (const [k, u] of st.units) { const [m, s] = k.split('.').map(Number); l[kindOf(m)][s] = { name: 'x', params: m === 4 ? paramsOf(u) : undefined }; } return { settings: { logueUnits: l } }; };
  const answer = (fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | st.channel, 0, 1, PRODUCT, fn, ...x, 0xf7]);
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) {
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, st.channel, 6, 2, 0x42, PRODUCT, 1, 0, 0, 1, 0, 0x14, 0, 0xf7])];
        if (b[1] !== 0x42 || b[2] !== (0x30 | st.channel) || b[5] !== PRODUCT) return null;
        const [fn, m] = [b[6], b[7]], kind = kindOf(m);
        if (fn === 0x17) return [answer(0x47, 3, 1, 1, 0)];
        if (fn === 0x18) return [kind ? answer(0x48, m, ...pack([kind === 'osc' ? 0x8ff0 : 0, 0, 0, 0])) : answer(0x2c)];
        return slots.handle(b) ?? [answer(0x26)];
      }
      if ((b[0] & 15) !== st.channel) return null; const kind = b[0] & 0xf0;
      if (kind === 0xb0) { const p = BY_CC.get(b[1]); if (p) st.sound[p.offset] = fromCC(p, b[2], names()); } if (kind === 0x90 && b[2]) st.notes.push(b[1]);
      return null;
    },
  };
}
export { PARAMS, demoUnit };
