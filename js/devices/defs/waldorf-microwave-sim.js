// Demo mode: a Microwave (OS 2.00) in memory, answering as the unit's own program does (tests/waldorf-microwave-emu.test.js
// runs that program). No card: its sounds read as zeros.

import * as X from './waldorf-microwave-codec.js';
import { WAVETABLE_NAMES } from './waldorf-protein-data.js';
import { setPosition, positionData, positionList } from './waldorf-microwave-params.js';

const rename = (d, at, text) => { for (let i = 0; i < 16; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };

function demoSound(n) {
  const d = X.initSound();
  const t = n % 32;
  rename(d, 148, `${WAVETABLE_NAMES[t].replace(/\s+/g, ' ').trim().slice(0, 13)} ${n < 32 ? 'A' : 'B'}`);
  d[23] = t; d[24] = (7 * n) % 61; d[36] = (11 * n) % 61; d[60] = 60 + (n % 6) * 11; d[61] = (n * 5) % 60;
  d[72] = n % 4 ? 0 : 60; d[75] = 30 + n; d[13] = 66;
  return d;
}

export function simulate() {
  const st = {
    mode: 'sound', number: 0, multiNumber: 0,
    sounds: Array.from({ length: 128 }, (_, n) => (n < 64 ? demoSound(n) : new Uint8Array(X.SOUND))),
    multis: Array.from({ length: 64 }, (_, n) => {
      const d = rename(X.initMulti(), 10, `Demo multi ${n + 1}`);
      d[6] = 3;
      for (let i = 0; i < 8; i++) { d[X.instAt(i)] = i < 4 ? 1 : 0; d[X.instAt(i) + 1] = i; d[X.instAt(i) + 2] = (n + 5 * i) % 64; d[X.instAt(i) + 12] = 34 + 20 * (i % 4); }
      return d;
    }),
    global: X.initGlobal(),
    tuning: Array.from({ length: 4 }, () => Uint8Array.from({ length: 256 }, (_, i) => (i & 1 ? 64 : i >> 1))),
    velocity: Array.from({ length: 4 }, () => Uint8Array.from({ length: 128 }, (_, i) => Math.max(1, i))),
    soundMap: Uint8Array.from({ length: 128 }, (_, i) => i), multiMap: Uint8Array.from({ length: 128 }, (_, i) => i),
    positions: Array.from({ length: 24 }, (_, t) => { const d = positionData([]); const first = t < 12 ? 246 : 307; setPosition(d, 0, first + 2 * (t % 12)); setPosition(d, 60, first + 2 * (t % 12) + 1); return d; }),
    waves: new Map(),
  };
  for (let w = 0; w < X.LAST_WAVE + 1; w++) {
    st.waves.set(w, Uint8Array.from({ length: 64 }, (_, i) => { const p = ((i + 0.5) / 128) * 2 * Math.PI; return 128 + Math.round(90 * Math.sin(p) + 34 * Math.sin((2 + (w % 9)) * p)); }));
  }
  st.sound = Uint8Array.from(st.sounds[0]);
  const useMulti = (n) => { st.multiNumber = n; st.multi = Uint8Array.from(st.multis[n]); st.parts = Array.from({ length: 8 }, (_, i) => Uint8Array.from(st.sounds[st.multi[X.instAt(i) + 2]])); };
  useMulti(0);
  const numberOf = (i) => (st.mode === 'multi' ? st.multi[X.instAt(i) + 2] : st.number);
  const used = (i) => st.mode !== 'multi' || i <= st.multi[6]; // the others answer with instrument 1 and take nothing
  const get = (i) => (st.mode === 'multi' ? st.parts[used(i) ? i : 0] : st.sound);
  const set = (i, d) => { if (st.mode !== 'multi') st.sound = d; else if (used(i)) st.parts[i] = d; };
  const cat = (list) => list.flatMap((x) => Array.from(x));

  function handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) {
      const g = st.global;
      if (!g[8] || (g[3] && g[3] - 1 !== (raw[0] & 15))) return null;
      const n = raw[1];
      if (st.mode === 'sound') { st.number = g[16] ? st.soundMap[n] : n; st.sound = Uint8Array.from(st.sounds[st.number]); } else if (g[3]) { const k = g[16] ? st.multiMap[n] : n; if (k < 64) useMulti(k); }
      return null;
    }
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== st.global[20])) return null;
    const d = m.data;
    const own = st.global[20];
    const out = (id, data) => [X.frame(own, id, Array.from(data))];
    switch (m.id) {
      case 0x00: return out(0x40, Array.from(st.version ?? '020094037\0', (c) => c.charCodeAt(0)));
      case 0x01: return out(0x41, st.global.slice(18));
      case 0x02: return out(0x42, get(0));
      case 0x03: return out(0x43, st.multi);
      case 0x04: { const n = X.waveNumber(d); return n <= X.LAST_WAVE ? [X.M.wave(own, n, st.waves.get(n))] : null; }
      case 0x05: return d[0] >= 32 && d[0] < 56 ? [X.M.positions(own, d[0], positionList(st.positions[d[0] - 32]))] : null;
      case 0x06: return d[0] < 4 ? [X.M.tuning(own, d[0], st.tuning[d[0]])] : null;
      case 0x07: return d[0] < 4 ? [X.M.velocity(own, d[0], st.velocity[d[0]])] : null;
      case 0x08: return out(0x48, st.soundMap);
      case 0x09: return out(0x49, st.multiMap);
      case 0x0a: return out(0x4a, st.global.slice(0, 18));
      case 0x0b: return out(0x4b, [d[0], ...get(d[0])]);
      case 0x10: return out(0x50, cat(st.sounds.slice(0, 64)));
      case 0x11: return out(0x51, cat(st.multis));
      case 0x12: return out(0x52, cat([st.tuning[0], st.tuning[1], st.velocity[0], st.velocity[1], st.soundMap, st.multiMap]));
      case 0x13: return out(0x53, [...cat(st.positions.slice(0, 12).map((p) => X.positionWords(positionList(p)))), ...cat(Array.from({ length: 61 }, (_, i) => X.M.wave(0, 246 + i, st.waves.get(246 + i)).slice(9, -2)))]);
      case 0x15: { const n = st.multi[6] + 1; return out(0x55, cat([st.multi, ...st.parts.slice(0, n)])); }
      case 0x41: st.global.set(d, 18); return null;
      case 0x42: st.mode = 'sound'; st.sound = Uint8Array.from(d); return null;
      case 0x43: st.mode = 'multi'; useParts(d); return null;
      case 0x44: { const n = X.waveNumber(d); if (n >= 246 && n < 368) st.waves.set(n, X.waveBytes(d.slice(4))); return null; }
      case 0x45: if (d[0] >= 32 && d[0] < 56) st.positions[d[0] - 32] = positionData(X.positionsFrom(d.slice(1))); return null;
      case 0x46: st.tuning[d[0] & 3] = Uint8Array.from(d.slice(1)); return null;
      case 0x47: st.velocity[d[0] & 3] = Uint8Array.from(d.slice(1)); return null;
      case 0x48: st.soundMap = Uint8Array.from(d); return null;
      case 0x49: st.multiMap = Uint8Array.from(d); return null;
      case 0x4a: st.global.set(d, 0); return null;
      case 0x4b: set(d[0], Uint8Array.from(d.slice(1))); return null;
      case 0x50: for (let n = 0; n < 64; n++) st.sounds[n] = d.slice(n * X.SOUND, (n + 1) * X.SOUND); return null;
      case 0x51: for (let n = 0; n < 64; n++) st.multis[n] = d.slice(n * X.MULTI, (n + 1) * X.MULTI); return null;
      case 0x52: { const t = X.tablesOf(raw); t.tuning.forEach((x, i) => { st.tuning[i] = x; }); t.velocity.forEach((x, i) => { st.velocity[i] = x; }); st.soundMap = t.soundMap; st.multiMap = t.multiMap; return null; }
      case 0x53: { const u = X.wavesOf(raw); u.positions.forEach((p, i) => { st.positions[i] = positionData(p); }); u.waves.forEach((w, i) => st.waves.set(246 + i, w)); return null; }
      case 0x54: X.splitAll(raw).forEach(handle); return null;
      case 0x55: { const u = X.multiSoundsOf(raw); st.mode = 'multi'; useParts(u.multi); u.sounds.forEach((x, i) => { st.parts[i] = x; }); return null; }
      case 0x60: if (used(d[0])) get(d[0])[(d[1] << 4) | d[2]] = d[3]; return null;
      case 0x61: {
        if (st.mode !== 'multi') return null;
        const p = (d[0] << 4) | d[1];
        st.multi[p] = d[2];
        if (p >= 26 && (p - 26) % 25 === 2) st.parts[(p - 28) / 25] = Uint8Array.from(st.sounds[d[2]]);
        return null;
      }
      case 0x62: st.global[d[0]] = d[1]; return null;
      case 0x63: st.tuning[d[0] & 3][(d[1] << 4) | d[2]] = d[3]; return null;
      case 0x64: st.velocity[d[0] & 3][d[1]] = d[2]; return null;
      case 0x70: if (st.mode === 'multi' && d[0] < 64) { st.multis[d[0]] = X.cleanMulti(st.multi); st.multiNumber = d[0]; } return null;
      case 0x71:
        if (d[1] < 64 && used(d[0])) { st.sounds[d[1]] = X.cleanSound(get(d[0])); if (st.mode === 'multi') st.multi[X.instAt(d[0]) + 2] = d[1]; else st.number = d[1]; }
        return null;
      case 0x72: useMulti(st.multiNumber); return null;
      case 0x73: set(d[0], Uint8Array.from(st.sounds[numberOf(d[0])])); return null;
      default: return null;
    }
  }
  function useParts(d) {
    st.multi = Uint8Array.from(d);
    st.parts = Array.from({ length: 8 }, (_, i) => Uint8Array.from(st.sounds[d[X.instAt(i) + 2]]));
  }
  return { state: st, handle };
}
