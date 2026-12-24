// Demo mode of the P3: its side of the messages, as its program takes them (docs/devices/korg-p3.md).
// It answers the request for its setup and the identity request. It takes a setup in silence.
import * as P from './korg-p3-params.js';

export function p3Sim() {
  const st = { ch: 0, setup: P.initSetup() };
  return {
    state: st,
    /** The answers to one message: [] when the unit says nothing. */
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && (b[2] === 0x7f || b[2] === st.ch) && b[3] === 0x06 && b[4] === 0x01 && b.length === 6) return [[0xf0, 0x7e, st.ch, 0x06, 0x02, 0x42, P.MODEL, 0, 0, 0, 5, 0, 0, 0, 0xf7]];
      if (!P.isOurs(b) || (b[2] & 15) !== st.ch) return [];
      const fn = P.fnOf(b);
      if (fn === 0x19) return [P.M.dump({ channel: st.ch }, st.setup)];
      if (fn === 0x49) st.setup = P.setupOf(b);
      return [];
    },
  };
}
