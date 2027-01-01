// Pictures of the FS1R's pages: a formant sequence (all its curves, one of them drawn with the mouse) and an operator's envelope.
import { h, svg, toast } from '../../core/ui/dom.js';
import { sampleShape } from './yamaha-an1x-shapes.js';
import * as F from './yamaha-fs1r-format.js';
import * as Q from './yamaha-fs1r-fseq.js';

const W = 768, HF = 240, HL = 90;
const SHAPES = [['', 'Shape…'], ['flat', 'Flat'], ['up', 'Ramp up'], ['down', 'Ramp down'], ['tri', 'Triangle'], ['sine', 'Sine'], ['square', 'Square'], ['random', 'Random steps'], ['back', 'Backwards'], ['smooth', 'Smoother']];
const STYLE = (px) => `display:block;width:100%;height:${px}px;touch-action:none;cursor:crosshair;border:1px solid var(--line-strong);border-radius:6px`;
const hzText = (hz) => (hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${hz.toFixed(hz < 100 ? 1 : 0)} Hz`);
let copied = null; // { freq, level } taken with Copy

/** groupInfo.draw of the Curves card. */
export const drawCurves = ({ data, set, prev }) => { const box = prev?.fseq ? prev : build(); box.fseq.update(data, set); return box; };

function build() {
  let data = null, set = null, n = 128, curve = 1, busy = false;
  const select = h('select', { 'aria-label': 'Curve', title: 'The curve the mouse draws', onchange: () => { curve = Number(select.value); show(); } }, Q.CURVES.map((name, i) => h('option', { value: i, selected: i === curve }, name)));
  const read = h('span.small.muted.mono', '');
  const commit = (kind, points) => { Q.DRAWN.set(data, { curve, kind, points: points.slice() }); set('curve', 0); };
  const freq = plot('Frequency', HF, (v) => hzText(20 * 1000 ** (v / 255)), (pts) => commit('freq', pts)), level = plot('Level', HL, (v) => String(Math.round(v / 2)), (pts) => commit('level', pts));

  function plot(name, height, text, done) {
    let points = [], last = null;
    const line = svg('path', { fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }), others = svg('g', { fill: 'none', stroke: 'currentColor', 'stroke-width': 1 }), grid = svg('g', { stroke: 'currentColor', 'stroke-width': 1, opacity: 0.18 });
    const root = svg('svg', { viewBox: `0 0 ${W} ${height}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': name, style: STYLE(height) }, grid, others, line);
    const path = (pts) => pts.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, n - 1)) * W).toFixed(1)} ${(height - (v / 255) * height).toFixed(1)}`).join('');
    const paint = () => line.setAttribute('d', path(points));
    const at = (e) => { const r = root.getBoundingClientRect(); return { i: Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))), v: Math.max(0, Math.min(255, 255 * (1 - (e.clientY - r.top) / r.height))) }; };
    const say = (x) => { read.textContent = `Frame ${x.i}: ${name.toLowerCase()} ${text(x.v)}`; };
    root.addEventListener('pointerdown', (e) => { e.preventDefault(); root.setPointerCapture?.(e.pointerId); last = at(e); busy = true; points[last.i] = last.v; paint(); say(last); });
    root.addEventListener('pointermove', (e) => {
      const x = at(e);
      if (!last) { say({ i: x.i, v: points[x.i] }); return; }
      const [a, b] = last.i <= x.i ? [last, x] : [x, last];
      for (let i = a.i; i <= b.i; i++) points[i] = a.i === b.i ? x.v : a.v + ((b.v - a.v) * (i - a.i)) / (b.i - a.i);
      last = x; paint(); say(x);
    });
    const end = () => { if (last) { last = null; busy = false; done(points); } };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
    return { root, others, grid, path, get points() { return points; }, set(pts) { points = pts; paint(); }, make(f) { points = f(points).map((v) => Math.max(0, Math.min(255, v))); paint(); done(points); } };
  }
  function show() {
    if (!data || busy) return;
    n = F.frames(data);
    const row = (f) => Array.from({ length: n }, (_, i) => f(i)), loops = [0x10, 0x12, 0x1e].map((a) => ((data[a] * 128 + data[a + 1]) / Math.max(1, n - 1)) * W);
    freq.set(row((i) => Q.freqHeight(Q.getFreq(data, curve, i))));
    freq.others.replaceChildren(...Q.CURVES.map((_, c) => c).filter((c) => c && c !== curve).map((c) => [c, row((i) => Q.getLevel(data, c, i)).reduce((a, b) => a + b, 0) / n]).filter(([, mean]) => mean > 1).map(([c, mean]) => svg('path', { d: freq.path(row((i) => Q.freqHeight(Q.getFreq(data, c, i)))), opacity: (0.15 + 0.6 * (mean / 127)).toFixed(2), 'vector-effect': 'non-scaling-stroke', ...(c > 8 ? { 'stroke-dasharray': '4 4' } : {}) })));
    freq.grid.replaceChildren(...[100, 1000, 10000].map((hz) => svg('path', { d: `M0 ${(HF - (Q.freqHeight(Q.hzCurve(hz)) / 255) * HF).toFixed(1)}H${W}` })), ...loops.map((x) => svg('path', { d: `M${x.toFixed(1)} 0V${HF}`, 'stroke-width': 3 })));
    level.root.style.display = curve ? 'block' : 'none';
    if (curve) level.set(row((i) => 2 * Q.getLevel(data, curve, i)));
  }
  const cycles = h('input', { type: 'number', min: 1, max: 48, value: 4, style: 'width:4.5em', 'aria-label': 'Cycles' });
  const shape = (target, name) => { const s = h('select', { title: `Replace the ${name} by a shape`, 'aria-label': `${name} shape`, onchange: () => { const k = s.value; s.value = ''; if (k) target.make((pts) => (k === 'flat' ? pts.map(() => pts.reduce((a, b) => a + b, 0) / pts.length) : sampleShape(k, pts, Math.max(1, Math.min(48, Number(cycles.value) || 1))))); } }, SHAPES.map(([v, l]) => h('option', { value: v }, v ? l : `${name[0].toUpperCase()}${name.slice(1)} shape…`))); return s; };
  const fit = (pts) => Array.from({ length: n }, (_, i) => pts[Math.round((i / Math.max(1, n - 1)) * (pts.length - 1))]);
  const el = h('div', h('div.row', { style: 'gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px' }, select, shape(freq, 'frequency'), shape(level, 'level'), h('label.small', 'Cycles ', cycles),
    h('button.btn.small', { title: 'Copy this curve for another operator or sequence', onclick: () => { copied = { freq: freq.points.slice(), level: curve ? level.points.slice() : null }; toast('Curve copied.', 'info', 2000); } }, 'Copy'),
    h('button.btn.small', { title: 'Put the copied curve here', onclick: () => { if (!copied) { toast('Copy a curve first.', 'info'); return; } const c = copied; freq.make(() => fit(c.freq)); if (curve && c.level) level.make(() => fit(c.level)); } }, 'Paste'), read), freq.root, h('div', { style: 'height:6px' }), level.root);
  el.fseq = { update(d, s) { data = d; set = s; show(); } };
  return el;
}

/** The shape of an operator's envelope: four times and levels after the hold. */
export function envelopePath(times, levels, hold, w = 300, height = 70) {
  const x = (t) => 2 + t * 0.5, y = (l) => height - 5 - (l / 99) * (height - 10), pts = [[4, levels[3]]];
  let at = 4;
  const go = (t, l) => { at += x(t); pts.push([at, l]); };
  if (hold) go(hold, levels[3]);
  for (let i = 0; i < 3; i++) go(times[i], levels[i]);
  at += 30; pts.push([at, levels[2]]);
  const off = at;
  go(times[3], levels[3]);
  const k = (w - 8) / at;
  return { d: pts.map(([a, l], i) => `${i ? 'L' : 'M'}${(4 + (a - 4) * k).toFixed(1)} ${y(l).toFixed(1)}`).join(' '), off: 4 + (off - 4) * k };
}
export const drawEnvelope = (o, un) => ({ data }) => {
  const at = F.op(o), [l, t, k] = un ? [0x30, 0x34, 0x38] : [0x0c, 0x10, 0x14], four = (a) => [0, 1, 2, 3].map((i) => data[at + a + i]), { d, off } = envelopePath(four(t), four(l), data[at + k]);
  return h('div', svg('svg', { class: 'env-svg', viewBox: '0 0 300 70', preserveAspectRatio: 'none', style: 'height:70px', role: 'img', 'aria-label': 'Envelope' }, svg('line', { class: 'env-axis', x1: off, x2: off, y1: 0, y2: 70, 'stroke-dasharray': '2 3' }), svg('path', { d, style: 'fill:none;stroke:var(--accent);stroke-width:2' })), h('div.small.muted', 'Shape only; dashed line: key off.'));
};
