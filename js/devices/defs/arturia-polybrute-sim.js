// Demo mode: a PolyBrute in memory, answering as the unit's own program does (tests/arturia-polybrute-emu.test.js).

import * as X from './arturia-polybrute-codec.js';
import * as T from './arturia-polybrute-data.js';
import { initSettings } from './arturia-polybrute-params.js';
import { applyCc } from './arturia-polybrute-live.js';

const WORDS = ['Amber', 'Brass', 'Copper', 'Drift', 'Ember', 'Fathom', 'Glass', 'Hollow', 'Iron', 'Jade', 'Keel', 'Lumen'];
export const FILLED = 192; // demo: the first two banks hold presets

function demoPreset(n) {
  const d = X.initPreset();
  const text = (o, len, s) => { for (let i = 0; i < len; i++) d[o + i] = s.charCodeAt(i) || 0; };
  text(X.AT.name, X.NAME, `${WORDS[n % 12]} ${n + 1}`); text(X.AT.designer, X.DESIGNER, 'Demo');
  d[X.AT.category] = n % T.CATEGORIES.length; d[X.AT.slot] = n & 255; d[X.AT.slot + 1] = n >> 8;
  for (const [g, k] of [['A', 0], ['B', 7]]) {
    X.putValue(d, g, 2, ((n + k) * 1531) & 0x3fff); X.putValue(d, g, 37, 4000 + (((n + k) * 911) % 12000)); X.putValue(d, g, 39, ((n + k) * 433) % 9000);
    X.putValue(d, g, 60, ((n + k) * 277) % 6000); X.putValue(d, g, 66, 2000 + (((n + k) * 613) % 9000)); X.putValue(d, g, 137, ((n + k) * 350) % 8000);
  }
  const route = (i, row, col, dest, a, b) => { X.putValue(d, 'C', 40 + i, ((row << 7) | col) << 2); X.putValue(d, 'C', 104 + col, dest << 2); X.putValue(d, 'A', 143 + i, a); X.putValue(d, 'B', 143 + i, b); };
  route(0, 3, 0, 0x1000 + 141, 700, 1500); route(1, 8, 1, 46, 6000, 9000); route(2, 9, 2, 0x1000 + 170, 8000, 8000);
  if (n % 3 === 0) {
    X.putValue(d, 'Z', 5, 15 * 512 + 256);
    for (let s = 0; s < 16; s++) { const o = X.SEQ_AT + X.STEP * s; if ((s * 5 + n) % 4) { d[o] = 36 + ((s * 7 + n) % 24); d[o + 24] |= 1; } }
    d[X.TAIL + 0xd] = 16;
  }
  for (let i = 0; i < 600; i++) X.put(d, X.MOTION[0] + 2 * i, Math.round(12000 * Math.sin(i / 60) * Math.sin(i / 190)));
  return d;
}

export function simulate() {
  const st = { presets: new Map(), settings: initSettings(), bank: 0, playing: null, out: [], into: null, nr: {} };
  const preset = (n) => { if (!st.presets.has(n)) st.presets.set(n, n < FILLED ? demoPreset(n) : null); return st.presets.get(n); };
  const load = (n) => { const p = preset(n); st.playing = p ? Uint8Array.from(p) : X.initPreset(); };
  load(0);
  st.preset = preset;
  const PART = [[0, X.HEADER], [X.HEADER, X.BODY], [X.SEQ_AT, X.SEQ]];
  const slot = (d) => (d[0] === 127 ? X.PLAYING : d[0] < 8 && d[1] < X.BANK ? d[0] * X.BANK + d[1] : null);
  const reply = (cmd, data = [], seq = 0) => [X.frame(cmd, Array.from(data), seq, 1)];

  function handle(raw) {
    const s = raw[0] & 0xf0;
    if (s === 0xc0) { const n = st.bank * X.BANK + raw[1]; if (raw[1] < X.BANK && n < X.PRESETS) load(n); return null; }
    if (s === 0xb0) {
      if (raw[1] === 0) st.bank = raw[2];
      else { const v = X.nrpnIn(st.nr, raw); if (v) { const p = X.paramOf(v.number); if (p) X.putValue(st.playing, p.group, p.i, X.liveValue(p.group, v.value)); } else if (st.settings[0x3f]) applyCc(st.playing, raw[1], raw[2]); }
      return null;
    }
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0, 0x20, 0x6b, 4, 0, 4, 6, 3, 1, 1, 0x53, 0xf7]];
    const m = X.parse(raw);
    if (!m) return null;
    const d = m.data;
    switch (m.cmd) {
      case 0x19: {
        const n = slot(d);
        if (n === null || d[2] > 2) return null;
        const p = n === X.PLAYING ? st.playing : preset(n);
        const bytes = new Uint8Array(d[2] ? 4116 : 84); if (p) bytes.set(p.subarray(PART[d[2]][0], PART[d[2]][0] + PART[d[2]][1])); else bytes.fill(0xff);
        st.out = Array.from({ length: bytes.length / 28 }, (_, i) => X.pack(bytes.subarray(28 * i, 28 * i + 28)));
        return reply(0x15, [], m.seq);
      }
      case 0x18: { const b = st.out.shift(); return b ? reply(st.out.length ? 0x16 : 0x17, b, m.seq) : null; }
      case 0x52: { const n = slot(d); if (n === null) return null; if (d[2] === 0 || !st.into || st.into.n !== n) st.into = { n, parts: [] }; st.into.kind = d[2]; st.into.parts[d[2]] = []; return reply(0x18, [], m.seq); }
      case 0x15: return st.into ? reply(0x18, [], m.seq) : null;
      case 0x16: case 0x17: {
        const w = st.into;
        if (!w) return null;
        w.parts[w.kind].push(X.unpack(d));
        if (m.cmd === 0x17 && w.kind === 2) {
          const p = w.parts[0] && w.parts[1] ? X.assemble(...w.parts.map(X.joined)) : null;
          if (p) { p[X.AT.flags] &= ~2; if (w.n === X.PLAYING) st.playing = p; else st.presets.set(w.n, p); }
          st.into = null;
        }
        return reply(0x18, [], m.seq);
      }
      case 0x42: if (d[0] < st.settings.length) st.settings[d[0]] = d[1]; return null;
      case 0x43: return [X.frame(0x42, [d[0], st.settings[d[0]] ?? 0], 1, 0x7f)];
      default: return null;
    }
  }
  return { state: st, handle };
}
