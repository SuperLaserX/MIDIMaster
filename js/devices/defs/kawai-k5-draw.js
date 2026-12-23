// Pictures of the Kawai K5's pages (the bars serve the K5000 as well): the harmonics of a source with their envelope and MOD marks (the DHG 1 page), and the
// segment envelopes. Drawn with the pointer where the page can be edited that way.

const SVG = 'http://www.w3.org/2000/svg';
const W = 1020;

function canvas(prev, height, label) {
  const svg = prev || document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${W} ${height}`, width: '100%', role: 'img', 'aria-label': label })) svg.setAttribute(k, v);
  svg.style.display = 'block';
  const el = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
  svg.replaceChildren();
  return { svg, el };
}

const LEFT = 60;
const MOD_Y = 14, TOP = 28, FLOOR = 158, ENV_Y = 174, ROW = 16;
/**
 * The harmonics of source s (count of them, 63 on the K5): level(d, h) 0-max as bars. With route (the K5), above them the
 * MOD dots, below them the envelope (1-4) each belongs to. first(d): the number of the first harmonic (1, or 65 for source
 * 2 in FULL mode). key(h): the parameter a bar is; ticks: the bars that get a number; span(d) -> [low, high]: the values
 * the picture's foot and top stand for, when not 0 and max.
 */
export const drawHarmonics = (s, { level, route = null, first = () => 1, count: COUNT = 63, max = 99, key = (h) => `s${s + 1}h${h}`, ticks = [1, 8, 16, 24, 32, 40, 48, 56, 63], span = null, label = `Harmonic levels of source ${s + 1}` }) => ({ data, prev, set }) => {
  const STEP = (W - 72) / COUNT, HIGH = route ? 262 : FLOOR + 28, GAP = STEP > 10 ? 2 : 0.75;
  const { svg, el } = canvas(prev, HIGH, label);
  if (!prev) {
    svg.setAttribute('style', 'touch-action:none;cursor:crosshair;display:block');
    let last = 0, zone = '', mod = 0;
    const draw = (ev) => {
      const box = svg.getBoundingClientRect();
      const x = (ev.clientX - box.left) / box.width * W, y = (ev.clientY - box.top) / box.height * HIGH;
      const h = Math.max(1, Math.min(COUNT, Math.floor((x - LEFT) / STEP) + 1));
      if (!last) { zone = !route ? 'level' : y < TOP - 6 ? 'mod' : y > FLOOR + 6 ? 'env' : 'level'; mod = route && route(svg.data, h) & 8 ? 0 : 8; }
      const from = last || h, dir = Math.sign(h - from) || 1; // a quick stroke skips no harmonic
      for (let k = last && h !== from ? from + dir : h; ; k += dir) {
        if (zone === 'level') { const [lo, hi] = span?.(svg.data) || [0, max]; svg.setBar(key(k, svg.data), Math.max(lo, Math.min(hi, lo + Math.round((FLOOR - y) / (FLOOR - TOP) * (hi - lo))))); }
        else svg.setBar(`s${s + 1}e${k}`, zone === 'mod' ? (route(svg.data, k) & 3) | mod : (route(svg.data, k) & 8) | Math.max(0, Math.min(3, Math.floor((y - ENV_Y + 7) / ROW))));
        if (k === h) break;
      }
      last = h;
    };
    svg.addEventListener('pointerdown', (ev) => { if (ev.button) return; ev.preventDefault(); last = 0; svg.setPointerCapture(ev.pointerId); draw(ev); });
    svg.addEventListener('pointermove', (ev) => { if (svg.hasPointerCapture(ev.pointerId)) draw(ev); });
  }
  svg.setBar = set;
  svg.data = data;
  const text = (x, y, t, anchor = 'end') => el('text', { x, y, 'font-size': 16, 'text-anchor': anchor, fill: 'currentColor' }, t);
  if (route) text(LEFT - 8, MOD_Y + 5, 'MOD');
  const [low, top] = span?.(data) || [0, max];
  if (!route) { text(LEFT - 8, TOP + 5, String(top)); text(LEFT - 8, FLOOR + 5, String(low)); }
  if (low < 0) el('line', { x1: LEFT, x2: W, y1: (TOP + FLOOR) / 2, y2: (TOP + FLOOR) / 2, stroke: 'currentColor', opacity: 0.4 });
  for (let e = 0; route && e < 4; e++) { text(LEFT - 8, ENV_Y + e * ROW + 5, e ? String(e + 1) : 'ENV 1'); el('line', { x1: LEFT, x2: W, y1: ENV_Y + e * ROW, y2: ENV_Y + e * ROW, stroke: 'currentColor', opacity: 0.12 }); }
  el('line', { x1: LEFT, x2: W, y1: FLOOR + 0.5, y2: FLOOR + 0.5, stroke: 'currentColor', opacity: 0.4 });
  for (let h = 1; h <= COUNT; h++) {
    const x = LEFT + (h - 1) * STEP, tall = (level(data, h) - low) / (top - low) * (FLOOR - TOP);
    el('rect', { x: x + GAP, y: FLOOR - tall, width: STEP - 2 * GAP, height: tall, fill: 'currentColor', opacity: 0.9 });
    if (!route) continue;
    const r = route(data, h);
    if (r & 8) el('circle', { cx: x + STEP / 2, cy: MOD_Y, r: 3.5, fill: 'currentColor' });
    el('circle', { cx: x + STEP / 2, cy: ENV_Y + (r & 3) * ROW, r: 3.5, fill: 'currentColor', opacity: 0.8 });
  }
  const n = first(data);
  for (const h of ticks) text(LEFT + (h - 0.5) * STEP, HIGH - 6, String(h + n - 1), 'middle');
  return svg;
};

/**
 * A segment envelope: points(d) -> [{rate, level, max}], levels from low (0 or -31) to 31. A segment is drawn longer the
 * slower its rate; the MAX SEG has a *.
 */
export const drawSegments = (points, { low = 0 } = {}) => ({ data, prev }) => {
  const H = 132, top = 12, floor = 108, x0 = 8;
  const segs = points(data);
  const { svg, el } = canvas(prev, H, `Envelope of ${segs.length} segments`);
  const y = (v) => floor - (v - low) / (31 - low) * (floor - top);
  const room = (W - 2 * x0) / segs.length;
  if (low < 0) el('line', { x1: x0, x2: W - x0, y1: y(0), y2: y(0), stroke: 'currentColor', opacity: 0.25 });
  el('line', { x1: x0, x2: W - x0, y1: floor, y2: floor, stroke: 'currentColor', opacity: 0.4 });
  let x = x0, line = `${x0},${y(0)}`;
  segs.forEach((s, i) => {
    const end = x0 + room * i + room * (0.15 + 0.85 * (31 - s.rate) / 31), v = s.max ? 31 : s.level;
    line += ` ${end.toFixed(1)},${y(v).toFixed(1)} ${(x0 + room * (i + 1)).toFixed(1)},${y(v).toFixed(1)}`;
    x = x0 + room * (i + 1);
    if (i < segs.length - 1) el('line', { x1: x, x2: x, y1: top, y2: floor, stroke: 'currentColor', opacity: 0.12 });
    el('text', { x: x - room / 2, y: H - 6, 'font-size': 16, 'text-anchor': 'middle', fill: 'currentColor' }, `SEG ${i + 1}${s.max ? ' *' : ''}`);
  });
  el('polyline', { points: line, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.5, 'stroke-linejoin': 'round' });
  return svg;
};
