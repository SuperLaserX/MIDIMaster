// The matrix of an EaganMatrix preset as a picture: what each row gives to each column. A click chooses the point that the controls above it change.
import { h, svg } from '../../core/ui/dom.js';
import { AT, ROWS, range, cellAt } from './haken-continuum-model.js';
import { COLUMN_NUMBERS, rowName, columnName, pointText } from './haken-continuum-params.js';
import { FORMULA } from './haken-continuum-data.js';

const W = 20, H = 18, LEFT = 104, TOP = 112, GROUPS = [0, 8, 12, 15, 18, 21, 24, 27, 35, 43, 51];
/** A point in as few letters as fit: A, A', X, .50, 1, r². */
export const shortText = (v, hundredths) => (v < 45 ? FORMULA[v - 1] : v < 49 ? 'WXYZ'[v - 45] : v === 49 ? `.${String(hundredths).padStart(2, '0')}` : v < 59 ? String(v - 49) : v === 59 ? 'r²' : 'r³');
/** The picture is drawn anew after each change: it stays where it was scrolled to, and keeps the keys. */
let scrolled = 0, focused = false;
export function drawMatrix({ data: d, set }) {
  const row = d[AT.RSEL], col = d[AT.CSEL], xOf = new Map(COLUMN_NUMBERS.map((c, i) => [c, i * W])), width = COLUMN_NUMBERS.length * W + 2, height = TOP + ROWS * H + 2, choose = (r, c) => { set('row', r); set('col', c); }, parts = [], labels = [], still = 'display:block;max-width:none;flex:none';
  const words = (x, y, t, more = {}) => svg('text', { x, y, 'font-size': 10, fill: 'var(--text)', ...more }, t);
  parts.push(svg('rect', { x: 0, y: TOP + row * H, width: width - 2, height: H, fill: 'var(--accent-soft)' }), svg('rect', { x: xOf.get(col) ?? 0, y: TOP, width: W, height: ROWS * H, fill: 'var(--accent-soft)' }));
  for (const r of range(ROWS)) labels.push(words(LEFT - 5, TOP + r * H + 13, rowName(d, r).slice(0, 18), { 'text-anchor': 'end', 'font-weight': r === row ? 700 : 400 }));
  for (const c of COLUMN_NUMBERS) { const x = xOf.get(c) + 14, y = TOP - 5; parts.push(words(x, y, columnName(d, c).slice(0, 20), { transform: `rotate(-90 ${x} ${y})`, 'font-weight': c === col ? 700 : 400 })); }
  for (const r of range(ROWS + 1)) parts.push(svg('line', { x1: 0, x2: width - 2, y1: TOP + r * H, y2: TOP + r * H, stroke: 'var(--line)' }));
  COLUMN_NUMBERS.forEach((c) => parts.push(svg('line', { x1: xOf.get(c), x2: xOf.get(c), y1: TOP, y2: TOP + ROWS * H, stroke: GROUPS.includes(c) ? 'var(--muted)' : 'var(--line)' })));
  for (const c of COLUMN_NUMBERS) for (const r of range(ROWS)) { const at = cellAt(r, c), v = d[at] & 63; if (v) parts.push(words(xOf.get(c) + W / 2, TOP + r * H + 13, shortText(v, d[at + 1]), { 'text-anchor': 'middle', opacity: d[at] & 64 ? 0.4 : 1, 'text-decoration': d[at] & 64 ? 'line-through' : undefined })); }
  if (xOf.has(col)) parts.push(svg('rect', { x: xOf.get(col), y: TOP + row * H, width: W, height: H, fill: 'none', stroke: 'var(--accent-text)', 'stroke-width': 2 }));
  const el = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'application', tabindex: 0, 'aria-label': `Matrix. Chosen: ${rowName(d, row)} to ${columnName(d, col)}, ${pointText(d, row, col)}. The arrow keys move.`, style: `cursor:pointer;${still}` }, ...parts), tip = svg('title', ''); el.prepend(tip);
  const pointAt = (e) => { const b = el.getBoundingClientRect(), r = Math.floor((e.clientY - b.top - TOP) / H), i = Math.floor((e.clientX - b.left) / W); return r >= 0 && r < ROWS && i >= 0 && i < COLUMN_NUMBERS.length ? [r, COLUMN_NUMBERS[i]] : null; };
  el.addEventListener('mousemove', (e) => { const p = pointAt(e), t = p ? `${rowName(d, p[0])} to ${columnName(d, p[1])}: ${pointText(d, ...p)}` : ''; if (tip.textContent !== t) tip.textContent = t; });
  el.addEventListener('click', (e) => { const p = pointAt(e); if (p) choose(...p); });
  el.addEventListener('keydown', (e) => { const go = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (!go) return; e.preventDefault(); focused = true; const i = COLUMN_NUMBERS.indexOf(col) + go[1]; choose(Math.max(0, Math.min(ROWS - 1, row + go[0])), COLUMN_NUMBERS[Math.max(0, Math.min(COLUMN_NUMBERS.length - 1, i))]); });
  el.addEventListener('blur', () => { if (el.isConnected) focused = false; });
  const view = h('div', { style: 'overflow-x:auto;min-width:0;flex:1' }, el); view.addEventListener('scroll', () => { if (view.isConnected) scrolled = view.scrollLeft; });
  requestAnimationFrame(() => { view.scrollLeft = scrolled; const x = xOf.get(col) ?? 0; if (focused) { if (x < view.scrollLeft || x + W > view.scrollLeft + view.clientWidth) view.scrollLeft = Math.max(0, x - view.clientWidth / 2); el.focus({ preventScroll: true }); } });
  return h('div', { style: 'display:flex;max-width:100%' }, svg('svg', { width: LEFT, height, viewBox: `0 0 ${LEFT} ${height}`, 'aria-hidden': 'true', style: still }, ...labels), view);
}
