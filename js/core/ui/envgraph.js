// Envelope graphs: the shape an envelope's settings give, drawn as SVG, with a handle at the end of each
// stage to drag or to move with the arrow keys (left / right: the stage's time or rate; up / down: its level; Shift:
// by 10), and the name of each stage at the top. An ADSR, a DAHDSR, an AD or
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
//   unused(stage) -> true   optional, stage list: a stage that does nothing now: its handle is faint, and where it lies on
//                another one a press takes the other
//   label: 'Filter'  a caption over the graph
//
// The graph reads values through get(key) -> {v, min, max, text, label} and changes them with set(key, v).

import { svg } from './dom.js';
import { graphFrame, placeHandles, captionOf, stepValue } from './graphs.js';
import { nearestValue } from '../model/memmap.js';

const PAD = 8;
const NAMES = 18; // the row of the stage names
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

// "Rate 1", "PAN EG L4", "Level 3 (held)", "P EG Rate 2": the name in front, time / rate / level, the number of the stage
const NUMBERED = /^(.*?)\s*\b(time|rate|level|t|r|l)\s*(\d)(?:\s*\([^)]*\))?$/i, KIND = { t: 'times', r: 'rates', l: 'levels' };
/**
 * The envelopes of numbered stages in a card, from its labels: Rate 1-4 and Level 1-4 (or Time), as many of one as of
 * the other, three stages or more. The last but one is held (envelopeShape's default). A pitch or pan envelope is drawn
 * around its centre and starts where it ends; the others start at zero. Other shapes need a groupInfo.envelope.
 */
export function findStages(group, params) {
  const sets = new Map();
  for (const p of params) {
    const m = p.knob && NUMBERED.exec(String(p.label).trim()); if (!m || !/\b(env|eg|envelope|peg)\b/i.test(`${group} ${m[1]}`)) continue;
    const id = m[1].toLowerCase(), set = sets.get(id) ?? sets.set(id, { name: m[1], times: [], rates: [], levels: [] }).get(id), list = set[KIND[m[2][0].toLowerCase()]], at = Number(m[3]) - 1;
    if (at < 0 || list[at]) set.no = true; else list[at] = p.key;
  }
  const out = [], whole = (l) => l.length >= 3 && Array.from(l).every(Boolean);
  for (const s of sets.values()) {
    const by = whole(s.rates) && !s.times.length ? 'rates' : whole(s.times) && !s.rates.length ? 'times' : null;
    if (s.no || !by || !whole(s.levels) || s.levels.length !== s[by].length) continue;
    const centred = /pitch|\bpan\b|\bp ?eg\b/i.test(`${group} ${s.name}`);
    out.push({ [by]: s[by], levels: s.levels, start: centred ? s.levels.at(-1) : 0, bipolar: centred, label: s.name });
  }
  return out.length > 1 ? out : out.map((e) => ({ ...e, label: '' }));
}

const words = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean);

/**
 * The names of the stages, from the labels of their settings (the unit's words): what all of them start with is left
 * out ("VCF EG Attack Time" -> "Attack"), and "Time" / "Rate" where another word stays. keys: the setting of each stage.
 */
export function stageNames(labels) {
  const all = labels.map(words), named = all.filter((w) => w.length);
  let n = 0;
  if (named.length > 1) while (named.every((w) => w.length > n + 1 && w[n] === named[0][n])) n++;
  return all.map((w) => { const rest = w.slice(n), short = rest.filter((x) => !/^(time|rate)$/i.test(x)); return (short.length ? short : rest).join(' '); });
}

/** A name that fits a width in pixels: whole, its first three letters, its first letter; '' when none fits. */
const fit = (name, w) => [name, name.length > 4 ? name.slice(0, 3) : name, name.slice(0, 1)].find((s) => s.length * 6.4 + 4 <= w) ?? '';

/**
 * An envelope graph. opts: {spec, get(key), set(key, v), prev, label}. Returns the element; pass it back as
 * prev to update it in place (a drag and the keyboard focus go on through the redraws their own changes cause).
 */
export function envelopeGraph(opts) {
  let el = opts.prev?.envGraph ? opts.prev : null;
  if (!el) {
    const st = graphFrame({
      cls: 'env-graph', width: 300, height: 118, redraw: () => draw(st),
      press(i, ev) {
        const pt = st.shape?.points[i], { get, set } = st.opts;
        if (!pt || !set) return false;
        const v = (k) => (k ? get(k)?.v ?? null : null);
        st.drag = { i, x: ev.clientX, y: ev.clientY, pt, total: st.shape.total, rect: st.root.getBoundingClientRect(), time: v(pt.time), level: v(pt.level), slope: v(pt.slope) };
        return true;
      },
      say: (i) => { const p = st.places.find((x) => x.i === i); return p ? p.said : null; },
      step(i, [dx, dy], n) {
        const pt = st.shape?.points[i], { get, set } = st.opts;
        if (!pt || !set) return false;
        const up = pt.level || pt.slope;
        // a handle of one setting takes both pairs of arrows
        if ((dx || !up) && pt.time && (dx || dy)) { const x = get(pt.time); return stepValue(x, pt.time, dx || dy, n, timeFn(st, pt, x), set); }
        if (up && (dy || dx)) { const x = get(up); return stepValue(x, up, dy || (pt.time ? 0 : dx), n, levelFn(st, pt, up, x), set); }
        return false;
      },
    });
    st.root.addEventListener('pointermove', (ev) => {
      const d = st.drag;
      if (!d) return;
      const { spec, get, set } = st.opts;
      const plotW = (d.rect.width || st.W) * (1 - (2 * PAD) / st.W);
      const plotH = (d.rect.height || st.H) * (1 - (st.top + PAD) / st.H);
      if (d.pt.time && d.time != null) {
        const x = get(d.pt.time), dt = ((ev.clientX - d.x) / (plotW || 1)) * d.total, fn = timeFn(st, st.shape.points[d.i] ?? d.pt, x); // (the stage as it is now)
        // (a stage that takes no time at any rate, from a level to the same level, keeps its rate)
        const v = fn(x.max) === fn(x.min) ? null : nearestValue(fn, x.min, x.max, fn(d.time) + dt, x.max - x.min > 4096 ? Math.sign(fn(x.max) - fn(x.min)) || 1 : 0);
        if (v != null && v !== x.v) set(d.pt.time, v);
      }
      const dl = -((ev.clientY - d.y) / (plotH || 1)) * (spec.bipolar ? 2 : 1);
      for (const [k, v0] of [[d.pt.level, d.level], [d.pt.slope, d.slope]]) {
        if (!k || v0 == null) continue;
        const x = get(k), fn = levelFn(st, d.pt, k, x);
        const v = nearestValue(fn, x.min, x.max, fn(v0) + dl, x.max - x.min > 4096 ? 1 : 0);
        if (v != null && v !== x.v) set(k, v);
      }
      st.show(d.i);
    });
    el = st.el;
    el.envGraph = st;
  }
  const st = el.envGraph;
  st.opts = opts;
  st.label = opts.label || opts.spec.label || '';
  captionOf(st, st.label);
  draw(st);
  return el;
}

/** The width a stage takes / the level of a setting, as a function of its stored value. */
const timeFn = (st, pt, x) => (v) => widthOf(st.opts.spec, (k) => (k === pt.time ? { ...x, v } : st.opts.get(k)), pt.time, pt.rate, pt.stage || {});
const levelFn = (st, pt, key, x) => (key === pt.slope
  ? (v) => (v - (x.min + x.max) / 2) / ((x.max - x.min) / 2 || 1)
  : (v) => levelOf(st.opts.spec, (k) => (k === key ? { ...x, v } : st.opts.get(k)), key));

function draw(st) {
  const { spec, get, set } = st.opts, { back, W, H } = st;
  const shape = envelopeShape(spec, get), pts = shape.points;
  st.shape = shape;
  // the stages: from each point to the next; the held one is the sustain
  const held = (p, i) => i > 0 && !p.time && shape.keyOff === p.t;
  const sustain = spec.keys?.sustain;
  const labels = pts.map((p, i) => (i && p.time ? get(p.time)?.label : ''));
  const names = stageNames(labels), heldName = sustain ? stageNames([...labels, get(sustain)?.label]).pop().replace(/\s*\b(level|lvl)\b/i, '') : '';
  const top = st.top = names.some(Boolean) ? NAMES : PAD;
  const X = (t) => PAD + (t / shape.total) * (W - 2 * PAD);
  const Y = spec.bipolar ? (l) => (top + H - PAD) / 2 - l * ((H - top - PAD) / 2) : (l) => H - PAD - l * (H - top - PAD);
  while (back.firstChild) back.removeChild(back.firstChild);
  const axis = (x1, y1, x2, y2, dash) => back.appendChild(svg('line', { class: 'env-axis', x1, y1, x2, y2, ...(dash ? { 'stroke-dasharray': '2 3' } : {}) }));
  axis(0, Y(0), W, Y(0));
  pts.forEach((p, i) => {
    if (!i) return;
    const x0 = X(pts[i - 1].t), x1 = X(p.t);
    if (x1 - x0 < 0.5) return;
    if (p.time || held(p, i)) axis(x1, 0, x1, H, true);
    const name = fit(held(p, i) ? heldName : names[i], x1 - x0);
    if (name) back.appendChild(svg('text', { class: 'env-name', x: ((x0 + x1) / 2).toFixed(1), y: 13 }, document.createTextNode(name)));
  });
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.l).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  back.appendChild(svg('path', { class: 'env-shape', d: `${line} L${X(last.t).toFixed(1)} ${Y(0).toFixed(1)} L${X(0).toFixed(1)} ${Y(0).toFixed(1)} Z` }));
  back.appendChild(svg('path', { class: 'env-curve', d: line }));
  const places = [];
  pts.forEach((p, i) => {
    const keys = [p.time, p.level, p.slope].filter((k) => k && get(k));
    if (!keys.length) return;
    const xs = keys.map(get), x = xs[0], said = xs.map((v) => `${v.label} ${v.text}`).join(' · ');
    const readOnly = !set || xs.every((v) => v.readOnly);
    const how = [p.time ? 'left / right: time' : '', p.level || p.slope ? 'up / down: level' : ''].filter(Boolean).join(', ');
    places.push({
      i, keys, x: X(p.t), y: Y(p.l), readOnly, said, off: !!(p.stage && spec.unused?.(p.stage.index)),
      label: xs.map((v) => v.label).join(', '), text: xs.map((v) => v.text).join(', '), min: x.min, max: x.max, now: x.v,
      title: `${xs.map((v) => `${v.label} ${v.text}`).join(', ')}${readOnly ? '' : ` (drag, or the arrow keys: ${how})`}`,
    });
  });
  placeHandles(st, places);
  st.root.setAttribute('viewBox', `0 0 ${W} ${H}`);
  st.root.setAttribute('aria-label', st.label ? `${st.label} envelope` : 'Envelope');
}
