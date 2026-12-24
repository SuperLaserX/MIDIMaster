// The EVS-1's algorithms as pictures: the oscillators, what modulates what, and what is heard (evolution-evs1-data.js).
import { svg } from '../../core/ui/dom.js';
import { ALGORITHMS } from './evolution-evs1-data.js';

const W = 44, H = 20, DX = 56, DY = 34, PAD = 14;

export function algorithmGraph(n) {
  const a = ALGORITHMS[n] || ALGORITHMS[0];
  const rows = Math.max(...a.ops.map((o) => o[3])) + 1;
  const loops = a.links.some(([f, t]) => f === t);
  const width = Math.max(...a.ops.map((o) => o[2])) * DX + W + 2 * PAD + (loops ? 18 : 0);
  const height = rows * DY + 24;
  const at = new Map(a.ops.map(([id, , col, row]) => [id, { x: PAD + col * DX + W / 2, y: 6 + (rows - 1 - row) * DY + H / 2 }]));
  const line = (d) => svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 });
  const tip = (x, y, dx, dy) => svg('path', { d: `M${x} ${y} L${x - 4 * dx - 3 * dy} ${y - 4 * dy - 3 * dx} L${x - 4 * dx + 3 * dy} ${y - 4 * dy + 3 * dx} Z`, fill: 'currentColor' });
  const text = (x, y, t, size, anchor = 'middle') => svg('text', { x, y, 'text-anchor': anchor, 'font-size': size, fill: 'currentColor' }, t);
  const parts = [];
  for (const [from, to, how] of a.links) {
    const f = at.get(from), t = at.get(to);
    if (from === to) {
      const r = f.x + W / 2;
      parts.push(line(`M${r} ${f.y + 5} h9 v-10 h-6`), tip(r, f.y - 5, -1, 0));
      if (how) parts.push(text(r + 11, f.y + 3, how, 8, 'start'));
    } else if (f.y === t.y) {
      const right = t.x > f.x, dy = right ? -5 : 5, s = right ? 1 : -1;
      parts.push(line(`M${f.x + s * W / 2} ${f.y + dy} H${t.x - s * W / 2}`), tip(t.x - s * W / 2, t.y + dy, s, 0), text((f.x + t.x) / 2, f.y + (right ? -9 : 17), how, 8));
    } else {
      const y1 = f.y + H / 2, y2 = t.y - H / 2, x2 = t.x + Math.max(-14, Math.min(14, (f.x - t.x) / 2)), mid = (y1 + y2) / 2;
      parts.push(line(f.x === t.x ? `M${f.x} ${y1} V${y2}` : `M${f.x} ${y1} V${mid} H${x2} V${y2}`), tip(x2, y2, 0, 1));
      // beside the arrow, on the outer side: several arrows from one box spread, several to one box come together
      const spreads = a.links.filter(([x]) => x === from).length > 1;
      const left = f.x !== t.x && (f.x < t.x) !== spreads;
      const x = f.x !== t.x && !spreads ? f.x : x2;
      if (how) parts.push(text(x + (left ? -5 : 5), y2 - 2, how, 8, left ? 'end' : 'start'));
    }
  }
  for (const id of a.outs) { const o = at.get(id); parts.push(line(`M${o.x} ${o.y + H / 2} v12`), tip(o.x, o.y + H / 2 + 12, 0, 1)); }
  for (const [id, label] of a.ops) {
    const o = at.get(id), out = a.outs.includes(id);
    parts.push(svg('rect', { x: o.x - W / 2, y: o.y - H / 2, width: W, height: H, rx: 4, fill: out ? 'var(--accent-soft)' : 'var(--bg)', stroke: 'currentColor' }),
      text(o.x, o.y + 4, label, label.length > 6 ? 9 : 11));
  }
  return svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': a.name, style: 'max-width:100%;height:auto;display:block' }, ...parts);
}
