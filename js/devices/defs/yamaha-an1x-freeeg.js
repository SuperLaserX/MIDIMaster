// The Free EG of the AN1x: a track's curve (192 points, 0-255, 128 = the setting as it is), drawn with the mouse or made from a shape.
// A curve goes to the unit when the drawing is done, with the voice's common block (about half a second).
import { h, svg, toast } from '../../core/ui/dom.js';
import { sampleShape } from './yamaha-an1x-shapes.js';
import * as F from './yamaha-an1x-format.js';

const W = 768, H = 160, N = F.POINTS;
const SHAPES = [['', 'Shape…'], ['flat', 'Flat (no change)'], ['up', 'Ramp up'], ['down', 'Ramp down'], ['tri', 'Triangle'], ['sine', 'Sine'], ['square', 'Square'], ['random', 'Random steps'], ['invert', 'Upside down'], ['back', 'Backwards'], ['smooth', 'Smoother']];
let copied = null; // a curve taken with Copy, for any track of any voice

const shownValue = (v) => (v > 128 ? `+${v - 128}` : String(v - 128));
/** Where point i lies in time. */
function timeText(d, i) {
  const s = F.lengthSeconds(d[0x5e]), part = i / N;
  if (s) return `${(s * part).toFixed(2)} s`;
  const bars = { 2: 0.5, 3: 1, 4: 1.5, 5: 2, 6: 3, 7: 4, 8: 6, 9: 8 }[d[0x5e]] ?? 1, at = bars * part * 4;
  return `bar ${Math.floor(at / 4) + 1}, beat ${(at % 4 + 1).toFixed(2)}`;
}

/** groupInfo.draw for track t. */
export const drawTrack = (t) => ({ data, set, prev }) => {
  const box = prev?.curve ? prev : build(t);
  box.curve.update(data, set);
  return box;
};

function build(t) {
  let data = null, set = null, points = new Array(N).fill(128), last = null, cycles = 4;
  const line = svg('path', { fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' });
  const grid = svg('g', { stroke: 'currentColor', 'stroke-width': 1, opacity: 0.18 });
  const plot = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Curve of track ${t + 1}`, style: `display:block;width:100%;height:${H}px;touch-action:none;cursor:crosshair;border:1px solid var(--line-strong);border-radius:6px` }, grid, line);
  const read = h('span.small.muted.mono', '');
  const paint = () => { line.setAttribute('d', points.map((v, i) => `${i ? 'L' : 'M'}${((i / (N - 1)) * W).toFixed(1)} ${(H - (v / 255) * H).toFixed(1)}`).join('')); };
  const commit = () => { F.DRAWN.set(data, { track: t, points: points.slice() }); set(`f${t}c`, 0); };
  const make = (f) => { points = f(points).map((v) => Math.max(0, Math.min(255, Math.round(v)))); paint(); commit(); };
  const place = (e) => {
    const r = plot.getBoundingClientRect();
    return { i: Math.max(0, Math.min(N - 1, Math.round(((e.clientX - r.left) / r.width) * (N - 1)))), v: Math.max(0, Math.min(255, Math.round(255 * (1 - (e.clientY - r.top) / r.height)))) };
  };
  const say = ({ i, v }) => { read.textContent = `${timeText(data, i)}: ${shownValue(v)}`; };
  plot.addEventListener('pointerdown', (e) => { e.preventDefault(); plot.setPointerCapture?.(e.pointerId); last = place(e); points[last.i] = last.v; paint(); say(last); });
  plot.addEventListener('pointermove', (e) => {
    const at = place(e);
    if (!last) { say({ i: at.i, v: points[at.i] }); return; }
    const a = last.i <= at.i ? last : at, b = a === last ? at : last;
    for (let i = a.i; i <= b.i; i++) points[i] = a.i === b.i ? at.v : Math.round(a.v + ((b.v - a.v) * (i - a.i)) / (b.i - a.i));
    last = at; paint(); say(at);
  });
  const done = () => { if (last) { last = null; commit(); } };
  plot.addEventListener('pointerup', done);
  plot.addEventListener('pointercancel', done);
  plot.addEventListener('pointerleave', () => { if (!last) read.textContent = ''; });
  const shape = h('select', { title: 'Replace the curve by a shape', 'aria-label': 'Shape', onchange: () => { const k = shape.value; shape.value = ''; if (k) make((p) => sampleShape(k, p, cycles)); } }, SHAPES.map(([v, l]) => h('option', { value: v }, l)));
  const count = h('input', { type: 'number', min: 1, max: 48, value: cycles, style: 'width:4.5em', 'aria-label': 'Cycles', onchange: () => { cycles = Math.max(1, Math.min(48, Math.round(Number(count.value) || 1))); count.value = cycles; } });
  const paste = h('button.btn.small', { title: 'Put the copied curve here', onclick: () => { if (copied) make(() => copied.slice()); else toast('Copy a curve first.', 'info'); } }, 'Paste');
  const el = h('div.an1x-track', plot, h('div.row', { style: 'gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px' }, shape, h('label.small', 'Cycles ', count),
    h('button.btn.small', { title: 'Copy this curve for another track or voice', onclick: () => { copied = points.slice(); toast('Curve copied.', 'info', 2000); } }, 'Copy'), paste, read));
  el.curve = {
    update(d, s) {
      data = d; set = s;
      if (last) return; // a curve is being drawn
      points = Array.from({ length: N }, (_, i) => F.getPoint(d, t, i));
      const sec = F.lengthSeconds(d[0x5e]), bars = { 2: 0.5, 3: 1, 4: 1.5, 5: 2, 6: 3, 7: 4, 8: 6, 9: 8 }[d[0x5e]] ?? 1, n = sec ? Math.max(1, sec) : bars * 4;
      grid.replaceChildren(svg('path', { d: `M0 ${H / 2}H${W}`, 'stroke-width': 3 }), ...Array.from({ length: Math.ceil(n) - 1 }, (_, i) => svg('path', { d: `M${(((i + 1) / n) * W).toFixed(1)} 0V${H}` })));
      paint();
    },
  };
  return el;
}
