// Demo mode of the MSR-2: a mainframe with one module, which answers as the two programs do (docs/devices/marion-msr2.md).
import * as D from './marion-msr2-data.js';
import { writeParam, readParam } from '../../core/model/memmap.js';

const NAMES = ['Demo Brass', 'Demo Strings', 'Demo Bass', 'Demo Sweep', 'Demo Lead', 'Demo Bell', 'Demo Pad', 'Demo Sync'];
export function simulate() {
  const demo = (i, more) => D.fill(D.initPreset(`${NAMES[i % 8]} ${(i >> 3) + 1}`), D.PRESET_PARAMS, { p29: 40 + (i * 7) % 50, p37: (i * 11) % 90, p19: [0, 7, 12, -12][i & 3], ...more });
  const st = {
    presets: Array.from({ length: D.PRESETS + D.ROM }, (_, i) => demo(i)), layers: Array.from({ length: D.LAYERS }, (_, i) => D.initLayer(`Demo Layer ${i + 1}`)), system: D.initSystem(),
    maps: Array.from({ length: 4 }, D.initMap), tunings: Array.from({ length: 4 }, D.initTuning), curve: D.initCurve(), supers: Array.from({ length: D.SUPERS }, (_, i) => D.initSuper(`Demo ${i + 1}`)), setup: D.initSetup(),
    at: 0, layerAt: 400, index: {}, frameIndex: {},
  };
  st.edit = Uint8Array.from(st.presets[0]); st.layer = Uint8Array.from(st.layers[0]); st.superEdit = Uint8Array.from(st.supers[0]);
  const ctx = { deviceId: 0 }, unit = () => st.system[0], ch = () => st.system[0x0b] & 15, prog = () => (st.system[0x14 + 2 * ch()] << 8) | st.system[0x15 + 2 * ch()];
  const put = (c, n) => { st.system[0x14 + 2 * c] = n >> 8; st.system[0x15 + 2 * c] = n & 255; };
  const reload = () => { let n = prog(); if (n >= 400) { const l = st.layers[n - 400]; n = [0, 1, 2, 3].map((i) => readParam(l, D.LAYER_PARAMS[10 * i])).find((v) => v >= 0) ?? 0; } if (n !== st.at) { st.at = n; st.edit = Uint8Array.from(st.presets[n]); } };
  const by = (list) => new Map(list.map((p) => [p.index ? `${p.num}/${p.index[1]}` : `${p.num}`, p])), P = by(D.PRESET_PARAMS), L = by(D.LAYER_PARAMS), S = by(D.SYSTEM_PARAMS), F = by(D.SETUP_PARAMS);
  const INDEX = [113, 132, 143, 154, 163, 164, 166, 167, 178];
  function single(n, v) {
    if (INDEX.includes(n)) { st.index[n] = v; return; }
    if (n === 131) { st.layerAt = v; st.layer = Uint8Array.from(st.layers[v - 400]); return; }
    if (n === 117) { put(ch(), v); reload(); return; }
    const i = (k) => st.index[k] ?? 0;
    if (n < 12) { st.edit[n] = v; return; }
    if (n >= 119 && n <= 130) { st.layer[n - 119] = v; return; }
    if (n >= 114 && n <= 116) { writeParam(st.edit, P.get(`${n}/${i(113)}`), v); return; }
    if (P.has(`${n}`)) { writeParam(st.edit, P.get(`${n}`), v); return; }
    if (n >= 133 && n <= 142) { writeParam(st.layer, L.get(`${n}/${i(132)}`), v); return; }
    if (n === 144 || n === 155) { writeParam(st.system, S.get(`${n}/${i(n - 1)}`), v); return; }
    if (n === 165) { writeParam(st.maps[i(163)], D.MAP_PARAMS[i(164)], v); return; }
    if (n === 168 || n === 169) { const p = D.TUNING_PARAMS[i(167)], t = st.tunings[i(166)], now = readParam(t, p); writeParam(t, p, n === 168 ? (v << 9) | (now & 511) : (now & ~511) | v); return; }
    if (n === 179) { st.curve[i(178)] = v; return; }
    if (S.has(`${n}`)) writeParam(st.system, S.get(`${n}`), v);
  }
  const superOf = (n) => (n < 0 ? st.superEdit : st.supers[n]);
  const take = (n) => { if (!st.supers[n]) return; st.superEdit = Uint8Array.from(st.supers[n]); st.system.set(st.superEdit.subarray(0x1a, 0x3a), 0x14); st.setup.set(st.superEdit.subarray(0x0a, 0x10), 0x10); st.setup.set(st.superEdit.subarray(0x10, 0x12), 0x16); st.setup.set(st.superEdit.subarray(0x12, 0x19), 0x08); reload(); };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.of(0xf0, 0x7e, 0, 6, 2, 0, 0, 0x59, 0, 1, 0, 0, 0, 1, 0x10, 9, 0xf7), Uint8Array.of(0xf0, 0x7e, 0, 6, 2, 0, 0, 0x59, 0, 1, 0, 1, 0, 1, 0x11, 0x13, 0xf7)];
      const control = st.setup[0x0f]; if ((b[0] === 0xf3 && control === 0xff) || (b[0] === (0xb0 | st.setup[1]) && b[1] === control)) { take(b[0] === 0xf3 ? b[1] : b[2]); return null; }
      if ((b[0] & 0xf0) === 0xc0) { if (st.system[0x46]) { put(b[0] & 15, b[1]); } return null; }
      const m = D.parse(b); if (!m) return null;
      if (m.part === D.FRAME) {
        if (m.cmd === D.CMD.ask) return m.kind === 1 ? [Uint8Array.from(D.frameWrite(1, null, [...st.setup, 0, 0]))] : m.kind === 2 && superOf(m.n) ? [Uint8Array.from(D.frameWrite(2, m.n, superOf(m.n)))] : null;
        if (m.cmd !== D.CMD.data) return null;
        if (m.kind === 0) { const p = F.get(`${m.n}`); if (p) writeParam(st.setup, p, m.value); } else if (m.kind === 1) st.setup.set(m.data.slice(0, D.SETUP)); else if (m.kind === 2 && superOf(m.n)) superOf(m.n).set(m.data);
        return null;
      }
      if (m.unit !== D.ALL_UNITS && m.unit !== unit()) return null;
      ctx.deviceId = unit();
      const { KIND: K } = D, own = (kind, n) => (kind === K.system ? st.system : kind === K.preset ? (n < 0 ? st.edit : st.presets[n]) : kind === K.layer ? (n < 0 ? st.layer : st.layers[n - 400]) : kind === K.tuning ? st.tunings[n] : kind === K.map ? st.maps[n] : kind === K.curve ? st.curve : kind === K.name ? (n < 400 ? st.presets[n] : st.layers[n - 400])?.slice(0, 12) : null);
      if (m.cmd === D.CMD.ask) { if (m.kind === K.value) return [Uint8Array.from(D.single(ctx, m.n, m.n === 118 ? ch() : m.n === 131 ? st.layerAt : m.n === 153 ? st.system[1] : 0))]; const d = own(m.kind, m.n); return d ? [Uint8Array.from(D.write(ctx, m.kind, m.n, d))] : null; }
      if (m.cmd === D.CMD.data) { if (m.kind === K.value) single(m.n, m.value); else if (!(m.kind === K.preset && m.n >= D.PRESETS) && !(m.kind === K.layer && m.n < 0)) { const d = own(m.kind, m.n); if (d && m.data) { d.set(m.data.slice(0, d.length)); if (m.kind === K.system) reload(); if (m.kind === K.layer && m.n === st.layerAt) st.layer = Uint8Array.from(d); } } return null; }
      if (m.cmd === D.CMD.command) { if (m.kind === 0x1f) reload(); else if (m.kind === 5 && (b[9] & 0xf0) === 0x40) { put(b[9] & 15, (b[10] << 7) | b[11]); reload(); } }
      return null;
    },
  };
}
