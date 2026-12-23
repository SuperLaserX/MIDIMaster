// Demo mode: a Micro Q (rack, no memory card) in memory, answering as its own program does (tests/waldorf-microq-emu.test.js). The Q
// and Q+ use it too (waldorf-q-sim.js).

import * as MicroQ from './waldorf-microq-codec.js';

const rename = (d, at, text) => { for (let i = 0; i < 16; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };
const KINDS = [
  // name, category, bytes
  ['Saw brass', 'Poly', { 8: 2, 24: 2, 40: 2, 63: 100, 65: 80, 78: 60, 80: 20, 87: 90, 199: 30, 201: 70, 202: 60, 128: 1, 129: 40 }],
  ['Pulse bass', 'Bass', { 8: 1, 9: 70, 17: 40, 24: 1, 63: 90, 58: 1, 78: 34, 80: 60, 87: 100, 201: 50, 202: 10 }],
  ['Soft pad', 'Pad ', { 8: 3, 24: 2, 19: 70, 63: 110, 77: 2, 78: 80, 211: 70, 217: 80, 144: 8, 145: 60 }],
  ['Alt wave keys', 'Keys', { 8: 5, 24: 6, 63: 70, 78: 90, 209: 64, 213: 80, 214: 30, 144: 7, 145: 30 }],
];
export function demoSound(n) {
  const [name, category, bytes] = KINDS[n % KINDS.length];
  const d = MicroQ.initSound();
  for (const [b, v] of Object.entries(bytes)) d[b] = v;
  d[161] = 30 + (n % 70); d[78] = Math.min(127, d[78] + (n % 9) * 4);
  rename(d, 363, `${name} ${Math.floor(n / KINDS.length) + 1}`);
  for (let i = 0; i < 4; i++) d[379 + i] = category.charCodeAt(i);
  return MicroQ.cleanSound(d);
}

/** A unit in memory: X, its codec; sound(n): its stored sounds; status: of an instrument that plays; heard(p, i, link): a change of effect
 *  byte p of instrument i is taken in Multi mode; identity: false when it does not answer the question who it is;
 *  copies: what plays is the place itself, with its changes, as the Q keeps them. */
export function simulate({ X = MicroQ, sound = demoSound, version = '2.23', status = 1, heard = (p, i, link) => (p < 144 ? i < 4 : i === link - 1), identity = true, copies = false } = {}) {
  const { AT } = X;
  const soundOf = copies ? (d) => d : (d) => Uint8Array.from(d);
  const st = {
    mode: 0, inst: 0, number: 0, version, loseStores: 0, // stores to lose, as when the unit tidies its flash memory
    sounds: Array.from({ length: 300 }, (_, n) => sound(n)),
    multis: Array.from({ length: 100 }, (_, n) => {
      const d = rename(X.initMulti(), 16, `Demo multi ${n + 1}`);
      for (let i = 0; i < X.INSTRUMENTS; i++) { const b = X.instAt(i); d[b] = i % 3; d[b + 1] = (n + 5 * i) % 100; d[b + 7] = i < 4 ? status : 0; d[b + 8] = 34 + 20 * (i % 4); }
      if (n % 4 === 3) { d[X.instAt(3)] = 4; d[X.instAt(3) + 1] = n % 20; }
      return d;
    }),
    drums: Array.from({ length: 20 }, (_, n) => rename(X.initDrum(), 368, `Demo drums ${n + 1}`)),
    global: X.initGlobal(),
    patterns: X.PATTERN ? Array.from({ length: 101 }, (_, n) => (n ? rename(X.initPattern(), 8, `Demo pattern ${n}`) : X.initPattern())) : null, // 0: off
  };
  st.sound = soundOf(st.sounds[0]);
  const blank = () => new Uint8Array(X.DRUM);
  function loadPart(i) {
    const b = X.instAt(i); const [bank, n] = [st.multi[b], st.multi[b + 1]];
    if (bank === 4 && n < 20) { st.drum = Uint8Array.from(st.drums[n]); st.drumPart = i; return; }
    if (st.drumPart === i) st.drumPart = -1;
    if (bank < 3) st.parts[i] = soundOf(st.sounds[100 * bank + n]);
  }
  let place = 0; // the multi chosen
  const useMulti = (d, n = place) => { place = n; st.multi = Uint8Array.from(d); if (copies) st.multis[n] = st.multi; st.drum = blank(); st.drumPart = -1; st.parts ??= Array.from({ length: X.INSTRUMENTS }, () => X.initSound()); for (let i = 0; i < X.INSTRUMENTS; i++) loadPart(i); };
  useMulti(st.multis[0]);
  let bank = 0;
  const clip = (v, [a, b]) => Math.max(a, Math.min(b, v));
  const chosen = () => (st.mode ? st.multi[X.instAt(st.inst) + 11] : 0); // the pattern of the chosen instrument
  const edited = () => (st.mode ? st.parts[st.inst] : st.sound);

  function handle(raw) {
    const ch = st.global[AT.channel];
    if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 32) { bank = Math.min(3, raw[2]); return null; }
    if ((raw[0] & 0xf0) === 0xc0) {
      if (copies && st.mode && st.global[AT.rxProgram] === 1 && raw[1] < 100 && (!ch || ch - 1 === (raw[0] & 15))) { useMulti(st.multis[raw[1]], raw[1]); return null; }
      if (st.mode || !st.global[AT.rxProgram] || (ch && ch - 1 !== (raw[0] & 15))) return null;
      const n = 100 * (st.global[AT.rxProgram] === 2 ? bank : Math.floor(st.number / 100)) + raw[1];
      if (raw[1] < 100 && n < 300) { st.sound = soundOf(st.sounds[n]); st.number = n; if (AT.bank) { st.global[AT.bank] = Math.floor(n / 100); st.global[AT.number] = n % 100; } }
      return null;
    }
    const own = st.global[AT.id];
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return !identity ? null : [[0xf0, 0x7e, own, 6, 2, 0x3e, X.HDR[2], 0, 0, 0, ...Array.from(st.version, (c) => c.charCodeAt(0)), 0xf7]];
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== own)) return null;
    const d = m.data;
    const [b, n] = d;
    const out = (id, x) => [X.frame(own, id, [b, n, ...x])];
    if ([X.ID.sound, X.ID.multi, X.ID.drum, X.ID.pattern].includes(m.id) && b < 0x20 && st.loseStores > 0) { st.loseStores--; return null; }
    const was = st.mode;
    if ([X.ID.multiReq, X.ID.multi, X.ID.multiParam].includes(m.id)) st.mode = 1; // any multi message
    switch (m.id) {
      case X.ID.soundReq:
        if (b === 0x20) return out(X.ID.sound, edited());
        if (b === 0x30 && n < 16) return out(X.ID.sound, st.parts[n]);
        return b < 3 && n < 100 ? out(X.ID.sound, st.sounds[100 * b + n]) : null;
      case X.ID.multiReq:
        // straight from Sound mode, instruments 2-4 are not there yet
        if (b === 0x20) return out(X.ID.multi, was ? st.multi : st.multi.map((v, i) => ([54, 55, 76, 77, 98, 99].includes(i) ? 0 : v)));
        if (b === 1 && n < 10) return out(X.ID.multi, X.initMulti());
        return !b && n < 100 ? out(X.ID.multi, st.multis[n]) : null;
      case X.ID.drumReq:
        if (b === 0x20) return out(X.ID.drum, st.drum);
        if (b === 1 && n < 10) return out(X.ID.drum, X.initDrum());
        return !b && n < 20 ? out(X.ID.drum, st.drums[n]) : null;
      case X.ID.globalReq: { const g = Uint8Array.from(st.global); if (AT.inst > 0) g[AT.inst] = st.inst; g[AT.mode] = st.mode; return [X.frame(own, X.ID.global, Array.from(g))]; }
      case X.ID.modeReq: return [X.frame(own, X.ID.mode, [...d, st.mode | (st.inst << 1)])];
      case X.ID.mode: { const v = X.modeOf(d); st.mode = v & 1; st.inst = (v >> 1) & 15; return null; }
      case X.ID.patternReq: return st.patterns && (b === 0x20 || (!b && n < 101)) ? out(X.ID.pattern, st.patterns[b ? chosen() : n]) : null;
      case X.ID.pattern: if (b === 0x20) st.patterns[chosen()] = Uint8Array.from(d.slice(2)); else if (!b && n && n < 101) st.patterns[n] = Uint8Array.from(d.slice(2)); return null;
      case X.ID.sound:
        if (b === 0x20) edited().set(d.slice(2)); else if (b === 0x30 && n < 16) st.parts[n].set(d.slice(2)); else if (b < 3 && n < 100) st.sounds[100 * b + n].set(d.slice(2));
        return null;
      case X.ID.multi: if (b === 0x20) useMulti(d.slice(2)); else if (!b && n < 100) { st.multis[n] = Uint8Array.from(d.slice(2)); if (copies && n === place) useMulti(st.multis[n]); } return null;
      case X.ID.drum: if (b === 0x20) { if (st.drumPart >= 0) st.drum = Uint8Array.from(d.slice(2)); } else if (!b && n < 20) st.drums[n] = Uint8Array.from(d.slice(2)); return null;
      case X.ID.global: if (d[0] === X.initGlobal()[0]) { st.global = Uint8Array.from(d); if (AT.inst > 0) st.inst = d[AT.inst] & 15; st.mode = d[AT.mode] & 1; } return null;
      case X.ID.soundParam: {
        const p = X.paramAt(d.slice(1));
        const deaf = st.mode && p >= 128 && p < 160 && !heard(p, b, st.global[AT.link]);
        if (b < 16 && p < X.SOUND && !deaf) {
          const v = p === 58 ? d[3] : clip(d[3], X.soundCheck(p));
          (st.mode ? st.parts[b] : st.sound)[p] = v;
          const k = p >= 128 && p < 160 ? p + 160 : p >= AT.arp && p < AT.arp + 48 ? p - AT.arp + X.DRUM_ARP : -1; // the effects and arpeggiator of a playing drum map
          if (st.mode && b === st.drumPart && k > 0) st.drum[k] = v;
        }
        return null;
      }
      case X.ID.multiParam: { const p = X.paramAt(d); if (p < X.MULTI) {
        const v = clip(d[2], X.multiCheck(p)); const [i, o] = [Math.floor((p - 32) / 22), (p - 32) % 22];
        st.multi[p] = v;
        if (p >= 32 && o < 2) for (const k of new Set([i, st.inst])) { st.multi[X.instAt(k) + o] = v; loadPart(k); } // the chosen instrument takes it too
        } return null; }
      case X.ID.drumParam: { const p = X.paramAt(d); if ((p < 288 || (p > 367 && p < X.DRUM)) && st.drumPart >= 0) st.drum[p] = d[3]; return null; }
      case X.ID.globalParam: { const p = X.paramAt(d); if (p < X.GLOBAL && p && (X !== MicroQ || p !== 13)) st.global[p] = clip(d[2], X.globalCheck(p)); return null; }
      default: return null;
    }
  }
  return { state: st, handle };
}
