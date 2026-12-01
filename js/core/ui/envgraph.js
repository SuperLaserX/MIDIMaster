// Envelope graphs: the shape an envelope's settings give, drawn as SVG, with a handle at the end of each
// stage to drag (left / right: the stage's time or rate; up / down: its level). An ADSR, a DAHDSR, an AD or
// AR and rate / level or time / level envelopes with any number of stages each draw their own shape.
//
// A spec (groupInfo[group].envelope in an object definition, see generic/views/editor.js):
//   stage form:  {keys: {delay, attack, hold, decay, sustain, slope, release}}  any of them; slope = a sustain
//                time / slope (centre = flat, lower falls, higher rises). Without sustain: AD (decay to zero,
//                no hold), AR (held at the peak), ADR (decay to zero, then release).
//   stage list:  {times: [keys] | rates: [keys], levels: [keys | 0..1 numbers], start: key | number,
//                sustain: index}  stage i goes to levels[i] in times[i] (rates: higher = faster); the level
//                of stage `sustain` (default: the last but one) is held while the key is down.
//   type:        'adsr' | 'dahdsr' | 'ahdsr' | 'ad' | 'ar' | 'rates-levels' | 'times-levels' (a name only; the
//                keys decide the shape)
//   time(v, key, stage) -> seconds   optional: real times (shown compressed); stage = {index, from, to} with
//                the stored values of the levels the stage runs between (rate envelopes such as the DX's)
//   level(v, key) -> 0..1 (bipolar: -1..1)   optional; default: the value's place in its range
//   bipolar: true  levels around a centre line (pitch envelopes)
//   label: 'Filter'  a caption over the graph
//
// The graph reads values through get(key) -> {v, min, max, text, label} and changes them with set(key, v).

import { h, svg } from './dom.js';
import { nearestValue } from '../model/memmap.js';

const H = 92;
const PAD = 8;
const compress = (s) => Math.log1p(Math.max(0, s) / 0.02); // seconds -> width: short and long stages both show

/** The width a stage time takes (0..1 for stored values, compressed seconds when the spec reads times). */
function widthOf(spec, get, key, rate, stage) {
  const x = get(key);
  if (!x) return 0;
  if (spec.time) return compress(spec.time(x.v, key, stage)) / compress(10);
  const n = (x.v - x.min) / (x.max - x.min || 1);
  return rate ? 1 - n : n;
}

/** A level 0..1 (bipolar -1..1) of a key or a number; null for a missing key. */
function levelOf(spec, get, k) {
  if (typeof k === 'number') return k;
  const x = k == null ? null : get(k);
  if (!x) return null;
  if (spec.level) return spec.level(x.v, k);
  if (spec.bipolar) { const mid = x.min < 0 && x.max > 0 ? 0 : (x.min + x.max) / 2; const half = Math.max(x.max - mid, mid - x.min) || 1; return (x.v - mid) / half; }
  return (x.v - x.min) / (x.max - x.min || 1);
}

const raw = (get, k) => (typeof k === 'string' ? get(k)?.v ?? null : null);

/**
 * The shape of an envelope: {points: [{t, l, time?, level?, rate?}], keyOff: t | null, total}. A point with
 * `time` / `level` keys ends a stage that can be dragged. Times are widths (0..1 per stage), levels 0..1.
 */
export function envelopeShape(spec, get) {
  const pts = [];
  let t = 0;
  let keyOff = null;
  const stageCount = spec.keys ? 0 : (spec.times || spec.rates || []).length;
  if (spec.keys) {
    const k = spec.keys;
    const has = (n) => k[n] && get(k[n]);
    const w = (n) => (has(n) ? widthOf(spec, get, k[n], false, {}) : 0);
    pts.push({ t, l: 0 });
    if (has('delay')) { t += w('delay'); pts.push({ t, l: 0, time: k.delay }); }
    if (has('attack')) { t += w('attack'); pts.push({ t, l: 1, time: k.attack }); } else pts.push({ t, l: 1 });
    if (has('hold')) { t += w('hold'); pts.push({ t, l: 1, time: k.hold }); }
    const sus = has('sustain') ? levelOf(spec, get, k.sustain) : has('decay') ? 0 : 1;
    if (has('decay')) { t += w('decay'); pts.push({ t, l: sus, time: k.decay, ...(has('sustain') ? { level: k.sustain } : {}) }); }
    else if (has('sustain')) pts[pts.length - 1].level = k.sustain;
    const oneShot = !has('sustain') && !has('release'); // AD: no stage holds
    if (!oneShot) {
      const busy = t;
      const hold = Math.max(0.3, busy * 0.3);
      let end = sus;
      if (has('slope')) {
        const x = get(k.slope);
        const mid = (x.min + x.max) / 2;
        const s = Math.max(-1, Math.min(1, (x.v - mid) / ((x.max - x.min) / 2 || 1)));
        end = Math.max(0, Math.min(1, sus + s * (s < 0 ? sus : 1 - sus)));
      }
      t += hold;
      keyOff = t;
      pts.push({ t, l: end, ...(has('slope') ? { slope: k.slope } : {}) });
      if (has('release')) { t += w('release'); pts.push({ t, l: 0, time: k.release }); }
    }
  } else {
    const rate = !!spec.rates;
    const times = spec.times || spec.rates || [];
    const levels = spec.levels || [];
    const startKey = spec.start ?? 0;
    let from = levelOf(spec, get, startKey) ?? 0;
    let fromRaw = raw(get, startKey);
    const sustainAt = spec.sustain ?? stageCount - 2;
    pts.push({ t, l: from, ...(typeof startKey === 'string' ? { level: startKey } : {}) });
    times.forEach((tk, i) => {
      const lk = levels[i] ?? 0;
      const to = levelOf(spec, get, lk) ?? 0;
      const toRaw = raw(get, lk);
      const stage = { index: i, from: fromRaw, to: toRaw };
      t += widthOf(spec, get, tk, rate, stage);
      pts.push({ t, l: to, time: tk, rate, stage, ...(typeof lk === 'string' ? { level: lk } : {}) });
      from = to; fromRaw = toRaw;
      if (i === sustainAt && i < times.length - 1) {
        const hold = Math.max(0.3, t * 0.3);
        t += hold;
        keyOff = t;
        pts.push({ t, l: to });
      }
    });
  }
  return { points: pts, keyOff, total: Math.max(t, 0.05) };
}

// Envelopes found by their labels: Attack and Decay or Release (Delay, Hold, Sustain, Sustain Time too)
const STAGES = [['slope', /\b(sustain|sus)\s*(time|slope|rate)\b/i], ['delay', /\b(delay|dly)\b/i], ['attack', /\b(attack|att|atk)\b/i], ['hold', /\bhold\b/i], ['decay', /\b(decay|dec|dcy)\b/i], ['sustain', /\b(sustain|sus)\b/i], ['release', /\b(release|rel)\b/i]];
const NOT_STAGE = /velo|key ?(follow|flw|track)|sens|depth|amount|amt|curve|mode|type|shape|switch|\bsw\b|loop|trig|repeat|fade|lfo|level\s*\d|time\s*\d/i;

/**
 * The envelopes in a card from its parameters' labels: [{keys: {attack, decay, ...}, label}], one per name in
 * front of the stage words ("Filter Attack" and "Amp Attack" are two). params: [{key, label, knob}] (knob:
 * the parameter is an amount shown as a knob; lists and typed bytes are left out). None for cards about
 * dynamics (compressor, gate: attack and release that are no envelope) or modulation depths, for envelopes
 * with levels at other stages than the sustain (Start / Attack / Break point / Release level: they need a
 * groupInfo.envelope with levels) and for names that repeat (one card holding several tones' envelopes).
 */
export function findEnvelopes(group, params) {
  if (/comp|limit|gate|expand|dynamic|follower|duck|transient|depth|velocity|ribbon|morph|per knob|matrix/i.test(group) || params.some((p) => /threshold|ratio/i.test(p.label))) return [];
  if (params.some((p) => /\b(start|initial|attack|peak|break|decay|release|end)\s*(level|lvl|point)\b|\bbreak\s*point\b/i.test(p.label))) return [];
  const groupWords = String(group).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const sets = new Map(); // name in front of the stage words -> {name, keys: {stage: key}, twice}
  for (const p of params) {
    const label = String(p.label).replace(/([a-z])([A-Z])/g, '$1 $2'); // "FiltSustain" -> "Filt Sustain"
    if (!p.knob || NOT_STAGE.test(label)) continue;
    const stage = STAGES.find(([, re]) => re.test(label));
    if (!stage) continue;
    // the name: what is left beside the stage words, without abbreviations of the card's title ("Filt" in "Filter Envelope")
    const name = label.replace(stage[1], ' ').replace(/\b(time|level|lvl|rate|env|envelope|eg)\b/gi, ' ').split(/[^a-z0-9&]+/i).filter((w) => w && !(w.length >= 3 && groupWords.some((gw) => gw.startsWith(w.toLowerCase())))).join(' ');
    const id = name.toLowerCase();
    if (!sets.has(id)) sets.set(id, { name, keys: {}, twice: false });
    const set = sets.get(id);
    if (set.keys[stage[0]]) set.twice = true; else set.keys[stage[0]] = p.key;
  }
  const out = [];
  for (const { name, keys, twice } of sets.values()) if (!twice && keys.attack && (keys.decay || keys.release)) out.push({ keys, label: name });
  return out.length > 1 ? out.map((e) => ({ ...e, label: e.label || 'Envelope' })) : out.map((e) => ({ ...e, label: '' }));
}

/** Watch the element's size: the drawing keeps its proportions (round handles) at any card width. */
function sized(el, st, redraw) {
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
 * An envelope graph. opts: {spec, get(key), set(key, v), prev, label}. Returns the element; pass it back as
 * prev to update it in place (a drag keeps going through the redraws its own changes cause).
 */
export function envelopeGraph(opts) {
  let el = opts.prev?.envGraph ? opts.prev : null;
  if (!el) {
    const root = svg('svg', { class: 'env-svg env-graph', viewBox: `0 0 300 ${H}`, preserveAspectRatio: 'none' });
    const caption = h('div.env-caption.small.muted');
    el = h('div.env-wrap', root, caption);
    const st = { root, caption, drag: null, opts: null, W: 300 };
    el.envGraph = st;
    root.addEventListener('pointerdown', (ev) => {
      const i = Number(ev.target?.getAttribute?.('data-pt'));
      const pt = st.shape?.points[i];
      if (!pt || !st.opts.set) return;
      ev.preventDefault();
      root.setPointerCapture?.(ev.pointerId);
      const r = root.getBoundingClientRect();
      st.drag = { i, x: ev.clientX, y: ev.clientY, pt, total: st.shape.total, rect: r, time: pt.time ? st.opts.get(pt.time)?.v : null, level: pt.level ? st.opts.get(pt.level)?.v : null, slope: pt.slope ? st.opts.get(pt.slope)?.v : null };
    });
    root.addEventListener('pointermove', (ev) => {
      const d = st.drag;
      if (!d) return;
      const o = st.opts;
      const { spec, get } = o;
      const plotW = (d.rect.width || st.W) * (1 - (2 * PAD) / st.W);
      const plotH = (d.rect.height || H) * (1 - (2 * PAD) / H);
      const said = [];
      if (d.pt.time && d.time != null) {
        const x = get(d.pt.time);
        const dt = ((ev.clientX - d.x) / (plotW || 1)) * d.total;
        const fn = (v) => widthOf(spec, (k) => (k === d.pt.time ? { ...x, v } : get(k)), d.pt.time, d.pt.rate, d.pt.stage || {});
        const v = nearestValue(fn, x.min, x.max, fn(d.time) + dt, x.max - x.min > 4096 ? Math.sign(fn(x.max) - fn(x.min)) || 1 : 0);
        if (v != null && v !== x.v) o.set(d.pt.time, v);
        said.push(`${get(d.pt.time)?.label}: ${get(d.pt.time)?.text}`);
      }
      const dl = -((ev.clientY - d.y) / (plotH || 1)) * (spec.bipolar ? 2 : 1);
      for (const [k, v0] of [[d.pt.level, d.level], [d.pt.slope, d.slope]]) {
        if (!k || v0 == null) continue;
        const x = get(k);
        const fn = k === d.pt.slope
          ? (v) => (v - (x.min + x.max) / 2) / ((x.max - x.min) / 2 || 1)
          : (v) => levelOf(spec, (kk) => (kk === k ? { ...x, v } : get(kk)), k);
        const v = nearestValue(fn, x.min, x.max, fn(v0) + dl, x.max - x.min > 4096 ? 1 : 0);
        if (v != null && v !== x.v) o.set(k, v);
        said.push(`${get(k)?.label}: ${get(k)?.text}`);
      }
      st.caption.textContent = said.join('  ·  ') || st.label;
      st.caption.hidden = !st.caption.textContent;
    });
    const end = () => { if (st.drag) { st.drag = null; st.caption.textContent = st.label; st.caption.hidden = !st.label; } };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    sized(el, st, () => draw(st));
  }
  const st = el.envGraph;
  st.opts = opts;
  st.label = opts.label || opts.spec.label || '';
  if (!st.drag) { st.caption.textContent = st.label; st.caption.hidden = !st.label; }
  draw(st);
  return el;
}

function draw(st) {
  const { spec, get } = st.opts;
  const shape = envelopeShape(spec, get);
  st.shape = shape;
  const { root } = st;
  const W = st.W;
  root.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const X = (t) => PAD + (t / shape.total) * (W - 2 * PAD);
  const Y = spec.bipolar ? (l) => H / 2 - l * (H / 2 - PAD) : (l) => H - PAD - l * (H - 2 * PAD);
  while (root.firstChild) root.removeChild(root.firstChild);
  const axis = (x1, y1, x2, y2, dash) => root.appendChild(svg('line', { class: 'env-axis', x1, y1, x2, y2, ...(dash ? { 'stroke-dasharray': '2 3' } : {}) }));
  axis(0, Y(0), W, Y(0));
  if (shape.keyOff != null) axis(X(shape.keyOff), 0, X(shape.keyOff), H, true);
  const line = shape.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.l).toFixed(1)}`).join(' ');
  const last = shape.points[shape.points.length - 1];
  root.appendChild(svg('path', { class: 'env-line', d: `${line} L${X(last.t).toFixed(1)} ${Y(0).toFixed(1)} L${X(0).toFixed(1)} ${Y(0).toFixed(1)} Z` }));
  shape.points.forEach((p, i) => {
    if (!p.time && !p.level && !p.slope) return;
    const pt = svg('circle', { class: 'env-pt', cx: X(p.t).toFixed(1), cy: Y(p.l).toFixed(1), r: 4.5, 'data-pt': i });
    const parts = [p.time, p.level, p.slope].filter(Boolean).map((k) => { const x = get(k); return x ? `${x.label} ${x.text}` : ''; }).filter(Boolean);
    const how = [p.time ? 'left / right: time' : '', p.level || p.slope ? 'up / down: level' : ''].filter(Boolean).join(', ');
    pt.appendChild(svg('title', {}, document.createTextNode(`${parts.join(', ')}${st.opts.set ? ` (drag: ${how})` : ''}`)));
    root.appendChild(pt);
  });
}
