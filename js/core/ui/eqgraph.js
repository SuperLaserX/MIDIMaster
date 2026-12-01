// EQ curve: the response of shelves, peaks and cuts over 20 Hz-20 kHz, drawn as SVG, with a handle per band
// to drag (left / right: frequency, up / down: gain) and the mouse wheel over a handle for its Q.
//
// A spec (groupInfo[group].eq in an object definition, see generic/views/editor.js):
//   {bands: [{type: 'lowshelf' | 'peak' | 'highshelf' | 'lowcut' | 'highcut', freq, gain, q, on, label}],
//    range: 18, hz(v, key, text), db(v, key, text), qv(v, key, text)}
//   freq / gain / q: a parameter key or a fixed number (Hz, dB, Q); on: a key whose 0 turns the band off.
//   hz / db / qv (on the spec or on a band): the stored value in Hz, dB and Q; default: the number the value
//   shows ("8.0 kHz" -> 8000, "-3.5 dB" -> -3.5; a text without a number gives 0 dB / Q 0.707).
//   range: the dB shown above and below 0 (default: the widest gain range, at least 12).
//
// Values are read through get(key) -> {v, min, max, text, label} and changed with set(key, v).

import { h, svg } from './dom.js';
import { nearestValue, shownNumber } from '../model/memmap.js';

const H = 120;
const PAD = 6;
const F0 = 20;
const F1 = 20000;
const SHELF_Q = Math.SQRT1_2;

/** dB of one band at frequency f (analog prototypes of the RBJ cookbook filters). */
export function bandDb(band, f) {
  const { type, f: f0, g = 0 } = band;
  const q = band.q > 0 ? band.q : type === 'peak' ? 1 : SHELF_Q;
  if (!(f0 > 0)) return 0;
  const w = f / f0;
  const w2 = w * w;
  const A = 10 ** (g / 40);
  const sA = Math.sqrt(A);
  let nr; let ni; let dr; let di;
  switch (type) {
    case 'peak': nr = 1 - w2; ni = (w * A) / q; dr = 1 - w2; di = w / (A * q); break;
    case 'lowshelf': nr = A * (A - w2); ni = (A * w * sA) / q; dr = 1 - A * w2; di = (w * sA) / q; break;
    case 'highshelf': nr = A * (1 - A * w2); ni = (A * w * sA) / q; dr = A - w2; di = (w * sA) / q; break;
    case 'lowcut': nr = -w2; ni = 0; dr = 1 - w2; di = w / q; break;
    case 'highcut': nr = 1; ni = 0; dr = 1 - w2; di = w / q; break;
    default: return 0;
  }
  const mag = Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di || 1e-30));
  return 20 * Math.log10(mag || 1e-12);
}

/** The summed response (dB) of bands [{type, f, g, q, on}] at each frequency. */
export function eqResponse(bands, freqs) {
  return freqs.map((f) => bands.reduce((s, b) => (b.on === false ? s : s + bandDb(b, f)), 0));
}

const toHz = (s) => (s ? s.n * ({ khz: 1000, k: 1000, mhz: 1e6 }[s.unit] || 1) : NaN);

/** The numbers of a spec's bands from the current values: [{type, f, g, q, on, keys, label}]. */
export function eqBands(spec, get) {
  return spec.bands.map((b, i) => {
    const read = (k, conv, fallback, parse) => {
      if (typeof k === 'number') return k;
      const x = k == null ? null : get(k);
      if (!x) return fallback;
      const fn = b[conv] || spec[conv];
      if (fn) return fn(x.v, k, x.text);
      const n = parse(shownNumber(x.text));
      return Number.isFinite(n) ? n : fallback;
    };
    const on = b.on == null ? true : (get(b.on)?.v ?? 1) !== 0;
    return {
      type: b.type || 'peak', label: b.label || `Band ${i + 1}`, on, band: b,
      f: read(b.freq, 'hz', 1000, toHz), g: read(b.gain, 'db', 0, (s) => (s ? s.n : NaN)), q: read(b.q, 'qv', 0, (s) => (s ? s.n : NaN)),
    };
  });
}

function sized(st, redraw) {
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(() => {
    const r = st.root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const w = Math.round((r.width * H) / r.height);
    if (w !== st.W) { st.W = w; redraw(); }
  });
  ro.observe(st.root);
}

/**
 * An EQ graph. opts: {spec, get(key), set(key, v), prev}. Returns the element; pass it back as prev to update
 * it in place.
 */
export function eqGraph(opts) {
  let el = opts.prev?.eqGraph ? opts.prev : null;
  if (!el) {
    const root = svg('svg', { class: 'env-svg eq-svg', viewBox: `0 0 400 ${H}`, preserveAspectRatio: 'none' });
    const caption = h('div.env-caption.small.muted', { hidden: true });
    el = h('div.env-wrap', root, caption);
    const st = { root, caption, drag: null, opts: null, W: 400 };
    el.eqGraph = st;
    const bandAt = (ev) => { const i = Number(ev.target?.getAttribute?.('data-band')); return Number.isInteger(i) ? i : null; };
    // a stored value whose reading (Hz / dB / Q) is nearest to target; f maps readings to the axis (log for Hz)
    const nearest = (k, conv, band, target, f = (x) => x) => {
      const x = st.opts.get(k);
      const spec = st.opts.spec;
      const fn = band[conv] || spec[conv];
      const read = fn ? (v) => f(fn(v, k, '')) : (v) => { const s = shownNumber(x.format ? x.format(v) : String(v)); const n = conv === 'hz' ? toHz(s) : s ? s.n : NaN; return f(n); };
      const span = x.max - x.min;
      return nearestValue(read, x.min, x.max, f(target), span > 4096 ? Math.sign(read(x.max) - read(x.min)) || 1 : 0);
    };
    const say = (b) => {
      const { get } = st.opts;
      const parts = [b.band.freq, b.band.gain, b.band.q].filter((k) => typeof k === 'string').map((k) => get(k)?.text).filter(Boolean);
      st.caption.textContent = `${b.label}: ${parts.join(', ')}`;
      st.caption.hidden = false;
    };
    root.addEventListener('pointerdown', (ev) => {
      const i = bandAt(ev);
      if (i == null || !st.opts.set) return;
      ev.preventDefault();
      root.setPointerCapture?.(ev.pointerId);
      st.drag = { i, rect: root.getBoundingClientRect() };
    });
    root.addEventListener('pointermove', (ev) => {
      const d = st.drag;
      if (!d) return;
      const { set } = st.opts;
      const b = st.bands[d.i];
      const r = d.rect;
      const fx = Math.max(0, Math.min(1, ((ev.clientX - r.left) / (r.width || 1) * st.W - PAD) / (st.W - 2 * PAD)));
      const fy = Math.max(0, Math.min(1, ((ev.clientY - r.top) / (r.height || 1) * H - PAD) / (H - 2 * PAD)));
      if (typeof b.band.freq === 'string') {
        const v = nearest(b.band.freq, 'hz', b.band, F0 * (F1 / F0) ** fx, (x) => Math.log(Math.max(1e-6, x)));
        if (v != null && v !== st.opts.get(b.band.freq)?.v) set(b.band.freq, v);
      }
      if (typeof b.band.gain === 'string' && b.type !== 'lowcut' && b.type !== 'highcut') {
        const v = nearest(b.band.gain, 'db', b.band, st.range * (1 - 2 * fy));
        if (v != null && v !== st.opts.get(b.band.gain)?.v) set(b.band.gain, v);
      }
      say(st.bands[d.i]);
    });
    const end = () => { if (st.drag) { st.drag = null; st.caption.hidden = true; } };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('wheel', (ev) => {
      const i = bandAt(ev);
      const b = i == null ? null : st.bands[i];
      if (!b || typeof b.band.q !== 'string' || !st.opts.set) return;
      ev.preventDefault();
      const x = st.opts.get(b.band.q);
      const v = Math.max(x.min, Math.min(x.max, x.v + (ev.deltaY < 0 ? 1 : -1) * (ev.shiftKey ? 10 : 1)));
      if (v !== x.v) st.opts.set(b.band.q, v);
      say(st.bands[i]);
      clearTimeout(st.hideTimer);
      st.hideTimer = setTimeout(() => { if (!st.drag) st.caption.hidden = true; }, 2000);
    }, { passive: false });
    sized(st, () => draw(st));
  }
  const st = el.eqGraph;
  st.opts = opts;
  draw(st);
  return el;
}

function draw(st) {
  const { spec, get, set } = st.opts;
  const bands = eqBands(spec, get);
  st.bands = bands;
  const gainRange = Math.max(12, ...spec.bands.map((b) => { const x = typeof b.gain === 'string' ? get(b.gain) : null; if (!x) return 0; const read = (v) => { const fn = b.db || spec.db; if (fn) return fn(v, b.gain, ''); const s = shownNumber(x.format ? x.format(v) : ''); return s ? s.n : 0; }; return Math.max(Math.abs(read(x.min)), Math.abs(read(x.max))); }).filter(Number.isFinite));
  const range = spec.range || Math.ceil(gainRange / 6) * 6;
  st.range = range;
  const W = st.W;
  const { root } = st;
  root.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const X = (f) => PAD + (Math.log(f / F0) / Math.log(F1 / F0)) * (W - 2 * PAD);
  const Y = (db) => PAD + (0.5 - Math.max(-range, Math.min(range, db)) / (2 * range)) * (H - 2 * PAD);
  while (root.firstChild) root.removeChild(root.firstChild);
  // grid: 100 Hz, 1 kHz, 10 kHz; 0 dB and half the range
  for (const f of [100, 1000, 10000]) {
    root.appendChild(svg('line', { class: 'env-axis', x1: X(f), x2: X(f), y1: 0, y2: H, 'stroke-dasharray': '2 3' }));
    root.appendChild(svg('text', { x: X(f) + 3, y: H - 3 }, document.createTextNode(f >= 1000 ? `${f / 1000}k` : String(f))));
  }
  root.appendChild(svg('line', { class: 'env-axis', x1: 0, x2: W, y1: Y(0), y2: Y(0) }));
  for (const db of [range / 2, -range / 2]) root.appendChild(svg('line', { class: 'env-axis', x1: 0, x2: W, y1: Y(db), y2: Y(db), 'stroke-dasharray': '2 3' }));
  root.appendChild(svg('text', { x: 3, y: Y(range / 2) - 2 }, document.createTextNode(`+${range / 2} dB`)));
  const N = 160;
  const freqs = Array.from({ length: N + 1 }, (_, i) => F0 * (F1 / F0) ** (i / N));
  const resp = eqResponse(bands, freqs);
  const d = freqs.map((f, i) => `${i ? 'L' : 'M'}${X(f).toFixed(1)} ${Y(resp[i]).toFixed(1)}`).join(' ');
  root.appendChild(svg('path', { class: 'env-line eq-line', d: `${d} L${X(F1).toFixed(1)} ${Y(0).toFixed(1)} L${X(F0).toFixed(1)} ${Y(0).toFixed(1)} Z` }));
  bands.forEach((b, i) => {
    if (!(b.f > 0)) return;
    const cut = b.type === 'lowcut' || b.type === 'highcut';
    const pt = svg('circle', { class: `env-pt eq-pt${b.on ? '' : ' off'}`, cx: X(Math.max(F0, Math.min(F1, b.f))).toFixed(1), cy: Y(cut ? 0 : b.g).toFixed(1), r: 5, 'data-band': i });
    const parts = [b.band.freq, b.band.gain, b.band.q].filter((k) => typeof k === 'string').map((k) => { const x = get(k); return x ? `${x.label} ${x.text}` : ''; }).filter(Boolean);
    const how = set ? ` (drag: frequency${cut ? '' : ' and gain'}${typeof b.band.q === 'string' ? '; wheel: Q' : ''})` : '';
    pt.appendChild(svg('title', {}, document.createTextNode(`${b.label}: ${parts.join(', ')}${b.on ? '' : ' (off)'}${how}`)));
    root.appendChild(pt);
  });
}
