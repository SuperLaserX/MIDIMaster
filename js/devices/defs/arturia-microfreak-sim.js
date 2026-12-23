// Demo mode: a MicroFreak in memory, answering as the unit's own program does (tests/arturia-microfreak-emu.test.js).

import * as X from './arturia-microfreak-codec.js';
import * as T from './arturia-microfreak-data.js';
import { initSettings } from './arturia-microfreak-params.js';

const CC = { 2: 0x406, 5: 0x300, 9: 0x000, 10: 0x001, 12: 0x003, 13: 0x005, 23: 0x101, 28: 0x204, 29: 0x603, 83: 0x102, 91: 0x403, 92: 0x402, 93: 0x502, 94: 0x501, 102: 0x201, 103: 0x203, 105: 0x601, 106: 0x602 };
export const SAMPLES = ['Kick_Deep', 'Snare_Crisp', 'Vox_Ah', 'Choir_Low', 'Piano_C3', 'Strings_Long', 'Bell_Glass', 'Rain'];

function demoPreset(n) {
  const d = X.initPreset();
  const type = 1 + (n % 22);
  const name = `${T.OSC[type][0]} ${n + 1}`.replace(/[^A-Za-z0-9._ -]/g, '').slice(0, X.NAME);
  for (let i = 0; i < X.NAME; i++) d[X.AT.name + i] = name.charCodeAt(i) || 0;
  d[X.AT.category] = n % T.CATEGORIES.length; d[X.AT.number] = n & 255; d[X.AT.number + 1] = n >> 8;
  const set = (id, v) => X.putValue(d, id, v);
  set(0x000, X.rawOf(type, 22)); set(0x001, (n * 2311) & 0x7fff); set(0x003, (n * 4001) & 0x7fff); set(0x005, (n * 977) & 0x7fff);
  set(0x101, 12000 + ((n * 1511) % 18000)); set(0x102, (n * 733) % 20000); set(0xd01, 3000 + ((n * 911) % 20000)); set(0xd02, n % 5 ? 0 : -6000); set(0x602, 8000 + ((n * 577) % 16000)); set(0x603, (n * 1201) & 0x7fff);
  if (type >= 19) { set(0x009, ((n % 8) << 8) | ((n % 8) << 1)); set(0x70b, 0x1000 + (n % 8)); }
  const b = X.patternAt(0);
  for (let s = 0; s < 16; s++) if ((s * 5 + n) % 4) { d[b + 16 * s] = 36 + ((s * 7 + n) % 24); d[b + 16 * s + 12] = 1; }
  d[b + 0x400] = 1; d[b + 0x401] = 1; d[b + 0x410] = 0xa5;
  for (let s = 0; s < 16; s += 4) { d[b + 16 * s + 8] = 60 + 10 * s; d[b + 16 * s + 13] = 1; }
  return d;
}

export function simulate() {
  const st = {
    presets: new Map(), settings: initSettings(), number: 0, bank: 0, live: null, names: [...T.FACTORY_TABLES],
    waves: Array.from({ length: 16 }, (_, t) => { const w = new Uint8Array(X.WAVE_BYTES); const dv = new DataView(w.buffer); for (let c = 0; c < 32; c++) for (let i = 0; i < 256; i++) { const p = (i / 256) * 2 * Math.PI; dv.setInt16(2 * (256 * c + i), Math.round(16000 * (Math.sin(p) + (c / 40) * Math.sin((2 + t) * p))), true); } return w; }),
    out: [], into: null,
  };
  const preset = (n) => { if (!st.presets.has(n)) st.presets.set(n, demoPreset(n)); return st.presets.get(n); };
  const load = (n) => { st.number = n; st.live = Uint8Array.from(preset(n)); };
  load(0);
  st.preset = preset;
  const reply = (m, cmd, data = []) => [X.frame(cmd, Array.from(data), m.seq, 1)];
  const seven = (id, v) => [((id >> 8) & 0x80 ? 0x40 : 0) | (id & 0x80 ? 0x20 : 0) | ((v >> 8) & 0x80 ? 0x10 : 0) | (v & 0x80 ? 8 : 0), (id >> 8) & 127, id & 127, (v >> 8) & 127, v & 127];

  function handle(raw) {
    const s = raw[0] & 0xf0;
    if (s === 0xb0 || s === 0xc0) {
      const ch = st.settings[0x20];
      if (ch === 0x7e || (ch !== 0x7f && ch !== (raw[0] & 15))) return null;
      if (s === 0xc0) { const n = st.bank * 128 + raw[1]; if (n < X.PRESETS) load(n); } else if (raw[1] === 0) st.bank = raw[2]; else if (CC[raw[1]] !== undefined) X.putValue(st.live, CC[raw[1]], (raw[2] << 1) | (raw[2] << 8) | (raw[2] >> 6));
      return null;
    }
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0, 0x20, 0x6b, 6, 0, 6, 1, 5, 0, 0, 0x24, 0xf7]];
    const m = X.parse(raw);
    if (!m) return null;
    const d = m.data;
    const n = (d[0] << 7) | d[1];
    const send = (bytes) => { st.out = X.blocks(bytes); return reply(m, 0x15); };
    switch (m.cmd) {
      case 0x19: {
        if (n >= X.PRESETS) return null;
        const p = preset(n);
        if (d[2]) return send(p.subarray(X.HEADER));
        return reply(m, 0x52, X.parse(X.M.headerIs(n, p)).data);
      }
      case 0x18: { const b = st.out.shift(); if (!b) return null; const x = X.parse(b); return reply(m, x.cmd, x.data); }
      case 0x52: {
        if (n >= X.PRESETS) return null;
        const h = X.readHeader(m);
        if (d[2]) { st.into = { preset: n, parts: [] }; return reply(m, 0x18); }
        const p = preset(n);
        p.set(h.header.slice(0, 31)); p[X.AT.version] = X.VERSION; return reply(m, 0x18);
      }
      case 0x15: return st.into ? reply(m, 0x18) : null;
      case 0x16: case 0x17: {
        if (!st.into) return null;
        st.into.parts.push(X.unpack(d));
        if (m.cmd === 0x17) {
          const body = X.joined(st.into.parts);
          if (st.into.preset !== undefined) preset(st.into.preset).set(body.subarray(0, X.BODY), X.HEADER); else if (st.into.part === undefined) st.names[st.into.table] = X.waveNameOf(body); else st.waves[st.into.table].set(body.subarray(0, X.PART_BYTES), st.into.part * X.PART_BYTES);
          st.into = null;
        }
        return reply(m, 0x18);
      }
      case 0x54: if (d[0] > 15 || d[1] > 3) return null; st.into = { table: d[0], part: d[1], parts: [] }; return reply(m, 0x18);
      case 0x55: return d[0] > 15 || d[1] > 3 ? null : send(st.waves[d[0]].subarray(d[1] * X.PART_BYTES, (d[1] + 1) * X.PART_BYTES));
      case 0x56: if (d[0] > 15) return null; st.into = { table: d[0], parts: [] }; return reply(m, 0x18);
      case 0x57: return d[0] > 15 ? null : send(page(X.waveHeader(d[0], st.names[d[0]])));
      case 0x5b: {
        const h = new Uint8Array(24); const name = SAMPLES[d[0]];
        if (name) { h[8] = d[0]; h[9] = 0x10; [...name].forEach((c, i) => { h[10 + i] = c.charCodeAt(0); }); } else h[23] = 0xff;
        return send(page(h));
      }
      case 0x40: X.putValue(st.live, (d[1] << 8) | d[2], (d[3] << 8) | d[4]); return null;
      case 0x41: { const id = (d[1] << 8) | d[2]; return [X.frame(0x40, seven(id, X.valueOf(st.live, id)), 1, 0x7f)]; }
      case 0x42: if (d[0] < st.settings.length) st.settings[d[0]] = d[1]; return null;
      case 0x43: return [X.frame(0x42, [d[0], st.settings[d[0]] ?? 0], 1, 0x7f)];
      default: return null;
    }
  }
  const page = (h) => { const x = new Uint8Array(X.PART_BYTES); x.set(h); return x; };
  return { state: st, handle };
}
