// EQ curve: the response of shelves, peaks and cuts over 20 Hz-20 kHz, drawn as SVG, with a handle per band
// to drag (left / right: frequency, up / down: gain) and the mouse wheel over a handle for its Q. With the keyboard: the arrow
// keys, Page Up and Page Down for the Q; Shift: by 10.
//
// A spec (groupInfo[group].eq in an object definition, see generic/views/editor.js):
//   {bands: [{type: 'lowshelf' | 'peak' | 'highshelf' | 'lowcut' | 'highcut', freq, gain, q, on, label}],
//    range: 18, hz(v, key, text), db(v, key, text), qv(v, key, text)}
//   freq / gain / q: a parameter key or a fixed number (Hz, dB, Q); on: a key whose 0 turns the band off;
//   off: a key that turns it off when it is not 0 (a bypass).
//   hz / db / qv (on the spec or on a band): the stored value in Hz, dB and Q; default: the number the value
//   shows ("8.0 kHz" -> 8000, "-3.5 dB" -> -3.5; a text without a number gives 0 dB / Q 0.707).
//   range: the dB shown above and below 0 (default: the widest gain range, at least 12).
//
// Values are read through get(key) -> {v, min, max, text, label} and changed with set(key, v).

import { svg } from './dom.js';
import { graphFrame, placeHandles, sayValue, stepValue } from './graphs.js';
import { nearestValue, shownNumber } from '../model/memmap.js';

const PAD = 8;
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
    const on = (b.on == null || (get(b.on)?.v ?? 1) !== 0) && !(b.off != null && get(b.off)?.v);
    return {
      type: b.type || 'peak', label: b.label || `Band ${i + 1}`, on, band: b,
      f: read(b.freq, 'hz', 1000, toHz), g: read(b.gain, 'db', 0, (s) => (s ? s.n : NaN)), q: read(b.q, 'qv', 0, (s) => (s ? s.n : NaN)),
    };
  });
}

/** The reading (Hz, dB or Q) of a setting, as a function of its stored value. */
function readingOf(st, band, key, conv) {
  const x = st.opts.get(key), fn = band[conv] || st.opts.spec[conv];
  if (fn) return (v) => fn(v, key, '');
  return (v) => { const s = shownNumber(x.format ? x.format(v) : String(v)); return conv === 'hz' ? toHz(s) : s ? s.n : NaN; };
}
const cuts = (b) => b.type === 'lowcut' || b.type === 'highcut';

/**
 * An EQ graph. opts: {spec, get(key), set(key, v), prev}. Returns the element; pass it back as prev to update
 * it in place (a drag and the keyboard focus go on).
 */
export function eqGraph(opts) {
  let el = opts.prev?.eqGraph ? opts.prev : null;
  if (!el) {
    const st = graphFrame({
      cls: 'eq-svg', width: 400, height: 118, redraw: () => draw(st),
      press(i) {
        if (!st.opts.set || !st.bands[i]) return false;
        st.drag = { i, rect: st.root.getBoundingClientRect() };
        return true;
      },
      say: (i) => st.places.find((x) => x.i === i)?.said ?? null,
      step(i, [dx, dy, dq], n) {
        const b = st.bands[i], { get, set } = st.opts;
        if (!b || !set) return false;
        const [key, conv, dir] = dx ? [b.band.freq, 'hz', dx] : dy ? [cuts(b) ? null : b.band.gain, 'db', dy] : [b.band.q, 'qv', dq];
        return typeof key === 'string' && stepValue(get(key), key, dir, n, readingOf(st, b.band, key, conv), set);
      },
    });
    el = st.el;
    el.eqGraph = st;
    // a stored value whose reading (Hz / dB) is nearest to target; f maps readings to the axis (log for Hz)
    const nearest = (k, conv, band, target, f = (x) => x) => {
      const x = st.opts.get(k), read = readingOf(st, band, k, conv), at = (v) => f(read(v));
      return nearestValue(at, x.min, x.max, f(target), x.max - x.min > 4096 ? Math.sign(at(x.max) - at(x.min)) || 1 : 0);
    };
    st.root.addEventListener('pointermove', (ev) => {
      const d = st.drag;
      if (!d) return;
      const { set } = st.opts, { W, H } = st, b = st.bands[d.i], r = d.rect;
      const fx = Math.max(0, Math.min(1, ((ev.clientX - r.left) / (r.width || 1) * W - PAD) / (W - 2 * PAD)));
      const fy = Math.max(0, Math.min(1, ((ev.clientY - r.top) / (r.height || 1) * H - PAD) / (H - 2 * PAD)));
      if (typeof b.band.freq === 'string') {
        const v = nearest(b.band.freq, 'hz', b.band, F0 * (F1 / F0) ** fx, (x) => Math.log(Math.max(1e-6, x)));
        if (v != null && v !== st.opts.get(b.band.freq)?.v) set(b.band.freq, v);
      }
      if (typeof b.band.gain === 'string' && !cuts(b)) {
        const v = nearest(b.band.gain, 'db', b.band, st.range * (1 - 2 * fy));
        if (v != null && v !== st.opts.get(b.band.gain)?.v) set(b.band.gain, v);
      }
      st.show(d.i);
    });
    st.root.addEventListener('wheel', (ev) => {
      const i = Number(ev.target?.closest?.('[data-pt]')?.getAttribute('data-pt') ?? NaN);
      const b = st.bands[i];
      if (!b || typeof b.band.q !== 'string' || !st.opts.set) return;
      ev.preventDefault();
      const x = st.opts.get(b.band.q);
      const v = Math.max(x.min, Math.min(x.max, x.v + (ev.deltaY < 0 ? 1 : -1) * (ev.shiftKey ? 10 : 1)));
      if (v !== x.v) st.opts.set(b.band.q, v);
      st.show(i);
      clearTimeout(st.hideTimer);
      st.hideTimer = setTimeout(() => { if (!st.drag) sayValue(st, null); }, 2000);
    }, { passive: false });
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
  const { W, H, back } = st;
  const X = (f) => PAD + (Math.log(f / F0) / Math.log(F1 / F0)) * (W - 2 * PAD);
  const Y = (db) => PAD + (0.5 - Math.max(-range, Math.min(range, db)) / (2 * range)) * (H - 2 * PAD);
  while (back.firstChild) back.removeChild(back.firstChild);
  // grid: 100 Hz, 1 kHz, 10 kHz; 0 dB and half the range
  for (const f of [100, 1000, 10000]) {
    back.appendChild(svg('line', { class: 'env-axis', x1: X(f), x2: X(f), y1: 0, y2: H, 'stroke-dasharray': '2 3' }));
    back.appendChild(svg('text', { x: X(f) + 3, y: H - 4 }, document.createTextNode(f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`)));
  }
  back.appendChild(svg('line', { class: 'env-axis', x1: 0, x2: W, y1: Y(0), y2: Y(0) }));
  for (const db of [range / 2, -range / 2]) back.appendChild(svg('line', { class: 'env-axis', x1: 0, x2: W, y1: Y(db), y2: Y(db), 'stroke-dasharray': '2 3' }));
  back.appendChild(svg('text', { x: 4, y: Y(range / 2) - 3 }, document.createTextNode(`+${range / 2} dB`)));
  const N = 160;
  const freqs = Array.from({ length: N + 1 }, (_, i) => F0 * (F1 / F0) ** (i / N));
  const resp = eqResponse(bands, freqs);
  const d = freqs.map((f, i) => `${i ? 'L' : 'M'}${X(f).toFixed(1)} ${Y(resp[i]).toFixed(1)}`).join(' ');
  back.appendChild(svg('path', { class: 'env-shape', d: `${d} L${X(F1).toFixed(1)} ${Y(0).toFixed(1)} L${X(F0).toFixed(1)} ${Y(0).toFixed(1)} Z` }));
  back.appendChild(svg('path', { class: 'env-curve', d }));
  const places = [];
  bands.forEach((b, i) => {
    if (!(b.f > 0)) return;
    const cut = cuts(b), q = typeof b.band.q === 'string';
    const keys = [b.band.freq, b.band.gain, b.band.q].filter((k) => typeof k === 'string' && get(k)), xs = keys.map(get), x = xs[0];
    const readOnly = !set || !xs.length || xs.every((v) => v.readOnly);
    places.push({
      i, keys, x: X(Math.max(F0, Math.min(F1, b.f))), y: Y(cut ? 0 : b.g), off: !b.on, readOnly,
      said: `${b.label}: ${xs.map((v) => v.text).join(', ')}`,
      label: b.label, text: `${xs.map((v) => v.text).join(', ')}${b.on ? '' : ', off'}`, min: x?.min, max: x?.max, now: x?.v,
      title: `${b.label}: ${xs.map((v) => `${v.label} ${v.text}`).join(', ')}${b.on ? '' : ' (off)'}${readOnly ? '' : ` (drag, or the arrow keys: frequency${cut ? '' : ' and gain'}${q ? '; wheel, or Page Up / Down: Q' : ''})`}`,
    });
  });
  placeHandles(st, places);
  st.root.setAttribute('viewBox', `0 0 ${W} ${H}`);
  st.root.setAttribute('aria-label', 'EQ');
}
