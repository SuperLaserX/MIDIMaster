// The demo MEGAfm: made-up presets, the answers of firmware 5.3.
import * as M from './twisted-electrons-megafm-data.js';

const { AT, OPS } = M;
/** A made-up preset for a place, different everywhere. */
export function demoSound(n) {
  const d = M.initSound();
  const r = (k, lo, hi) => lo + ((n * (13 + 2 * k) + k * 71) % (hi - lo + 1));
  d[42] = r(1, 0, 7) << 5; d[43] = r(2, 0, 6) << 5;
  OPS.forEach(({ at, rs }, i) => {
    d[at + 1] = r(3 + i, 1, 6) << 4; d[at + 2] = r(7 + i, 90, 127) << 1; d[at + 4] = r(11 + i, 0, 8) << 3; d[at + 5] = r(15 + i, 8, 24) << 3;
    d[at + 6] = r(19 + i, 14, 28) << 3; d[at + 7] = r(23 + i, 6, 15) << 4; d[at + 8] = r(27 + i, 3, 11) << 4; d[at] = r(31 + i, 0, 7) << 5; d[rs] = r(35 + i, 0, 3) << 6;
  });
  for (let i = 0; i < 3; i++) { d[36 + 2 * i] = r(40 + i, 20, 200); d[37 + 2 * i] = r(43 + i, 0, 120); d[AT.shape + i] = r(46 + i, 0, 4); }
  M.setLink(d, 0, 48, 1); M.setLink(d, 1, OPS[n % 4].at + 2, 1); M.setLink(d, 2, 43, 1);
  d[50] = r(50, 0, 60); d[AT.volume] = r(51, 0, 20) << 1;
  if (n % 5 === 0) { d[AT.arp] = 6; d[AT.steps] = 8; [0, 3, 7, 12, 7, 3, 0, -5].forEach((x, i) => { d[AT.seq + i] = 127 + x; }); d[46] = 140; }
  return d;
}

/** The dump the unit sends (5C): every value of the sound, and the settings with a message of their own. */
export function dumpMessage(d, settings) {
  const m = M.loadMessage(d);
  const own = M.SETTINGS.filter((s) => s.n).flatMap((s) => [s.n >> 7, s.n & 127, settings[s.at] >> 7, settings[s.at] & 127]);
  const out = [...m.slice(0, -1), ...own, 0xf7];
  out[4] = M.CMD.dump;
  return out;
}

export function simulate() {
  const st = { sound: demoSound(0), settings: M.initSettings(), slots: new Map(), tool: false, last: [0, 0], nrpn: [0, 0, 0], step: 0, place: 0 };
  st.settings[M.VERSION_AT] = 5; st.settings[M.VERSION_AT + 1] = 3;
  const get = (n) => st.slots.get(n) || M.fromRaw(M.toRaw(demoSound(n)));
  const at = (key) => M.SETTING.get(key).at;
  function apply(n, v) {
    const s = M.SETTINGS.find((x) => x.n === n);
    if (s) { M.applySettings(st.settings, [[n, v]]); return []; }
    if (n === 10) return [dumpMessage(st.sound, st.settings)];
    if (n === 20) { if (v >= 600) return []; st.place = v; st.sound = Uint8Array.from(get(v)); return [dumpMessage(st.sound, st.settings)]; }
    M.applyEntry(st.sound, n, v);
    return [];
  }
  const toolReply = () => {
    const say = (k, v) => [0x8f, k, v], v = (key) => st.settings[at(key)];
    return [say(0, 3), say(82, 5), say(83, 3), say(1, v('thru')), say(2, v('ignoreVol')), say(3, v('lfoClock1')), say(4, v('lfoClock2')), say(5, v('lfoClock3')), say(6, v('vibClock')), say(7, v('arpClock')), say(8, v('pickup')),
      say(9, v('mpe')), say(10, v('lfoVel')), say(11, v('lfoMod')), say(12, v('lfoAt')), say(13, v('stereo')), say(14, v('fatTuning')), say(15, v('channel')), say(16, v('bendUp')), say(17, v('bendDown')), say(18, v('brightness')), say(19, v('fatMode')), say(20, v('wideModes'))];
  };
  function control(c, n, v) {
    const out = [];
    if (st.tool && c === 16) {
      const s = M.SETTINGS.find((x) => x.cc === n);
      if (s) st.settings[s.at] = s.max === 1 ? (v ? 1 : 0) : Math.max(1, Math.min(s.max, v));
      if (n === 19) st.settings[at('fatMode')] = v ? 1 : 0; // the handshake itself does it, once the mode is on
    }
    if (c === 16 && n === 19 && v === 82 && st.last[0] === 19 && st.last[1] === 82) { out.push(...toolReply()); st.tool = true; }
    if (c === st.settings[at('channel')]) {
      if (n === 99) { st.nrpn = [v, 0, 0]; st.step = 1; }
      else if (n === 98 && st.step === 1) { st.nrpn[1] = v; st.step = 2; }
      else if (n === 6 && st.step === 2) { st.nrpn[2] = v; st.step = 3; }
      else if (n === 38 && st.step === 3) { st.step = 0; out.push(...apply((st.nrpn[0] << 7) | st.nrpn[1], (st.nrpn[2] << 7) | v)); }
    }
    st.last = [n, v];
    return out;
  }
  return {
    state: st, get,
    handle(raw) {
      if ((raw[0] & 0xf0) === 0xb0) return control((raw[0] & 15) + 1, raw[1], raw[2]);
      if ((raw[0] & 0xf0) === 0xc0 && raw[1] < 100 && (raw[0] & 15) + 1 === st.settings[at('channel')]) { st.place = Math.floor(st.place / 100) * 100 + raw[1]; st.sound = Uint8Array.from(get(st.place)); return [dumpMessage(st.sound, st.settings)]; }
      if (raw[0] !== 0xf0) return [];
      const m = M.parse(raw);
      if (m?.cmd === M.CMD.load) { M.putSeq(st.sound, m.seq); return m.entries.flatMap(([n, v]) => apply(n, v)); }
      if (m?.cmd === M.CMD.seqLoad) M.putSeq(st.sound, m.seq);
      return [];
    },
  };
}
