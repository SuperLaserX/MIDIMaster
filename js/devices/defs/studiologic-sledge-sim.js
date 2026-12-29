// Demo mode: a Sledge in memory, answering as its own program does (tests/studiologic-sledge-emu.test.js).

import * as X from './studiologic-sledge-codec.js';
import { CATEGORIES, LFOS, route, secondOf } from './studiologic-sledge-params.js';

const [SAW, TRIANGLE, WAVETABLE] = [2, 3, 5];
const KINDS = [
  // name, category, bytes
  ['Saw brass', 'Poly', { 8: SAW, 24: SAW, 19: 70, 61: 100, 63: 100, 64: 1, 78: 60, 80: 20, 87: 90, 199: 30, 201: 70, 202: 60, 128: 1, 130: 20, 131: 50 }],
  ['Pulse bass', 'Bass', { 8: 1, 9: 70, 17: 40, 24: 1, 63: 90, 64: 1, 58: 1, 78: 34, 80: 60, 87: 100, 201: 50, 202: 10 }],
  ['Wave pad', 'Pad', { 8: WAVETABLE, 14: 12, 168: 3, 169: 90, 78: 90, 211: 60, 217: 70, 144: 1, 146: 80, 147: 50 }],
  ['Echo lead', 'Lead', { 8: SAW, 24: TRIANGLE, 49: 1, 53: 1, 57: 40, 58: 1, 78: 80, 144: 2, 145: 50, 148: 60, 168: 9, 169: 70 }],
];
export function demoSound(n) {
  const [name, category, bytes] = KINDS[n % KINDS.length];
  const d = X.initSound();
  for (const [b, v] of Object.entries(bytes)) d[b] = v;
  d[161] = 30 + (n % 70); d[78] = Math.min(127, d[78] + (n % 9) * 4);
  LFOS.forEach((_, i) => route(d, i));
  d[X.AT.category] = CATEGORIES.indexOf(category);
  if (n % 16 === 9) { d[X.AT.dual] = 52; [d[X.AT.second], d[X.AT.second + 1]] = [0, 1]; }
  const text = `${name}${Math.floor(n / KINDS.length) + 1}`;
  for (let i = 0; i < 16; i++) d[X.AT.name + i] = text.charCodeAt(i) || 32;
  return X.cleanSound(d);
}

const FIXED_SETTING = 72; // stays 0
export function simulate({ version = '2.10' } = {}) {
  const { AT } = X;
  const st = { version, bank: 0, sounds: Array.from({ length: X.SOUNDS }, (_, n) => demoSound(n)), global: X.initGlobal(), parts: [] };
  const place = (b, n) => (b < X.BANKS && n < X.countOf(b) ? X.COUNT * b + n : -1);
  function open(i) {
    st.parts[0] = Uint8Array.from(st.sounds[i]);
    if (st.parts[0][AT.dual]) st.parts[1] = Uint8Array.from(st.sounds[place(...secondOf(st.parts[0]))]);
    [st.global[AT.sound], st.global[AT.sound + 1]] = [Math.floor(i / X.COUNT), i % X.COUNT];
  }
  st.parts[1] = X.initSound();
  open(0);
  const inRange = (p, v) => { const [a, b] = X.soundCheck(p); return v >= a && v <= b && !(AT.octaves.includes(p) && (v - 16) % 12); };

  function handle(raw) {
    const [status, ch] = [raw[0] & 0xf0, raw[0] & 15];
    const own = st.global[AT.channel];
    if (status === 0xb0 && (raw[1] === 0 || raw[1] === 32)) { st.bank = raw[2]; return null; }
    if (status === 0xc0) { const i = place(st.bank, raw[1]); if ((!own || own - 1 === ch) && i >= 0) open(i); return null; }
    const id = st.global[AT.id];
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, id, 6, 2, 0x3e, 0x15, 0, 0, 0, ...Array.from(st.version, (c) => c.charCodeAt(0)), 0xf7]];
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== id)) return null;
    const [b, n] = m.at;
    switch (m.id) {
      case X.ID.globalReq: return [X.frame(id, X.ID.global, [], Array.from(st.global))];
      case X.ID.soundReq: {
        const d = b === X.EDIT ? st.parts[n & 1] : st.sounds[place(b, n)];
        return d ? [X.frame(id, X.ID.sound, [b, n], Array.from(d))] : null;
      }
      case X.ID.sound: if (b === X.EDIT) st.parts[n & 1] = X.cleanSound(m.data); else if (place(b, n) >= 0) st.sounds[place(b, n)] = X.cleanSound(m.data); return null;
      case X.ID.global: st.global.set(m.data); st.global[FIXED_SETTING] = 0; return null;
      case X.ID.panel: if (m.data[1] < FIXED_SETTING) st.global[m.data[1]] = m.data[2]; return null;
      case X.ID.param: {
        const [p, d] = [(m.data[1] << 7) | m.data[2], st.parts[b & 1]];
        if (p >= X.SOUND || !inRange(p, m.data[3])) return null;
        d[p] = m.data[3];
        LFOS.forEach((at, i) => { if (p === at + 8 || p === at + 9) route(d, i); });
        return null;
      }
      default: return null;
    }
  }
  return { state: st, handle };
}
