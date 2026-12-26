// The position map of the RSS-10 editor: the sources around the listener, from above (front up) and from the left side
// (front to the left). A source is dragged in either view. Distances from the center are logarithmic.
import { svg } from '../../core/ui/dom.js';

export const FAR = 65528; // cm
const R = 92, CX = [106, 330], CY = 106, RAD = Math.PI / 180;
const scale = (cm) => (Math.log10(1 + cm / 30) / Math.log10(1 + FAR / 30)) * R;
export const unscale = (r) => { const cm = 30 * (10 ** ((Math.min(R, Math.max(0, r)) / R) * Math.log10(1 + FAR / 30)) - 1), step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, cm))) - 1); return Math.min(FAR, Math.round(cm / step) * step); };
/** Where a source {az, el, dist} is drawn: [from above, from the side], each [x, y]. az: degrees to the right, el: up. */
export function places({ az, el, dist }) {
  const r = scale(dist), c = Math.cos(el * RAD) * r;
  return [[CX[0] + c * Math.sin(az * RAD), CY - c * Math.cos(az * RAD)], [CX[1] - c * Math.cos(az * RAD), CY - r * Math.sin(el * RAD)]];
}
/** The settings for a source dropped at x, y of view 0 (azimuth and distance) or 1 (elevation; front and rear stay). */
export function dropped(view, x, y, { az, el }) {
  const dx = x - CX[view], dy = CY - y, r = Math.hypot(dx, dy);
  if (view === 0) { const a = Math.round(Math.atan2(dx, dy) / RAD); return { az: a === -180 ? 180 : a, dist: unscale(r / Math.max(0.2, Math.cos(el * RAD))) }; }
  return { el: Math.round(Math.atan2(dy, Math.max(0.01, Math.abs(az) > 90 ? dx : -dx)) / RAD), dist: unscale(r) };
}

const text = (x, y, t, more = {}) => svg('text', { x, y, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--muted)', ...more }, t);
/** sources: [{key, label, az, el, dist, off}]; put(key, {az, el, dist}) sets what a drag changes. prev: the picture to update. */
export function positionMap({ sources, put, prev }) {
  const el = prev?.sources ? prev : make();
  el.sources = sources; el.put = put;
  for (const [k, dot] of Object.entries(el.dots)) {
    const s = sources.find((x) => x.key === k);
    for (const v of [0, 1]) {
      const g = dot[v]; g.style.display = s ? '' : 'none';
      if (s) { const [x, y] = places(s)[v]; g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`); g.style.opacity = s.off ? 0.35 : 1; }
    }
  }
  return el;
}
function make() {
  const el = svg('svg', { viewBox: '0 0 436 214', role: 'img', 'aria-label': 'The positions of the sources, from above and from the left side', style: 'width:100%;max-width:620px;height:auto;touch-action:none;background:var(--bg);border:1px solid var(--line);border-radius:var(--radius-m)' });
  for (const v of [0, 1]) {
    for (const cm of [100, 1000, 10000, FAR]) el.append(svg('circle', { cx: CX[v], cy: CY, r: scale(cm), fill: 'none', stroke: 'var(--line)' }), text(CX[v] + scale(cm) * 0.707 - 9, CY + scale(cm) * 0.707 - 1, cm === FAR ? '655 m' : `${cm / 100} m`, { 'font-size': 8 }));
    el.append(svg('path', { d: `M${CX[v] - R} ${CY}h${2 * R}M${CX[v]} ${CY - R}v${2 * R}`, stroke: 'var(--line)', fill: 'none' }), svg('circle', { cx: CX[v], cy: CY, r: 5, fill: 'var(--muted)' }));
  }
  el.append(text(CX[0], 10, 'Front'), text(CX[0], 210, 'Rear'), text(10, 24, 'From above', { 'text-anchor': 'start' }), text(CX[1], 10, 'Up'), text(CX[1], 210, 'Down'), text(222, 24, 'From the left', { 'text-anchor': 'start' }),
    svg('path', { d: `M${CX[0] - 4} ${CY - 5}l4 -7l4 7z`, fill: 'var(--muted)' }), svg('path', { d: `M${CX[1] - 5} ${CY - 4}l-7 4l7 4z`, fill: 'var(--muted)' }));
  el.dots = {}; el.sources = [];
  for (const k of ['A', 'B']) {
    el.dots[k] = [0, 1].map((v) => {
      const g = svg('g', { style: 'cursor:grab' }, svg('circle', { r: 9, fill: k === 'A' ? 'var(--accent)' : 'var(--good)' }), svg('text', { y: 3.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: 'var(--bg)' }, k));
      g.addEventListener('pointerdown', (ev) => { ev.preventDefault(); g.setPointerCapture(ev.pointerId); g.drag = true; });
      g.addEventListener('pointermove', (ev) => {
        const s = el.sources.find((x) => x.key === k), b = el.getBoundingClientRect();
        if (g.drag && s && b.width) el.put(k, dropped(v, (ev.clientX - b.left) * 436 / b.width, (ev.clientY - b.top) * 214 / b.height, s));
      });
      for (const t of ['pointerup', 'pointercancel']) g.addEventListener(t, () => { g.drag = false; });
      el.append(g);
      return g;
    });
  }
  return el;
}
