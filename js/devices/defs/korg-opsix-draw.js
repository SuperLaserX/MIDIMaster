// Korg opsix graphics: an algorithm as an operator diagram (carriers on the output line, modulators above them, every
// feedback path drawn round the side), for the 40 preset algorithms (korg-opsix-data.js ALGORITHMS) and the user
// algorithm (a 6 x 6 matrix of modulation amounts and a direct-out switch per operator), and the user algorithm's
// matrix editor. The layout reuses the DX family's (yamaha-dx-draw.js algorithmLayout); graphOf / layoutOf are pure
// (tested), the SVG builders need a DOM.

import { svg, h } from '../../core/ui/dom.js';
import { algorithmLayout } from './yamaha-dx-draw.js';

/**
 * An algorithm as a graph. spec: six operators (OP1 first), each {in: [[source op 1-6, amount 0..1]], out}
 * (a preset algorithm: amounts 1; the user algorithm: its intensities). Returns {carriers, mods: [[from, to, amount]],
 * fb: [[from, to, amount]]}: a path that closes a loop (an operator modulating itself, or one that an operator
 * below it in the chain feeds back into) is feedback, drawn round the side.
 */
export function graphOf(spec) {
  const carriers = [];
  spec.forEach((o, i) => { if (o.out) carriers.push(i + 1); });
  const inputs = (op) => (spec[op - 1]?.in || []).filter(([, a]) => a > 0);
  const mods = [];
  const fb = [];
  const state = new Map(); // op -> 1 on the path being walked, 2 done
  const walk = (op) => {
    state.set(op, 1);
    for (const [src, a] of inputs(op)) {
      if (state.get(src) === 1) fb.push([src, op, a]); // src is on the path below: it closes a loop
      else {
        mods.push([src, op, a]);
        if (!state.has(src)) walk(src);
      }
    }
    state.set(op, 2);
  };
  for (const c of carriers) if (!state.has(c)) walk(c);
  // operators that reach no output (a user algorithm): walked from the ends of their chains, then any left (a loop)
  const feedsOpen = (op) => spec.some((o, i) => !state.has(i + 1) && i + 1 !== op && (o.in || []).some(([s, a]) => s === op && a > 0));
  for (let op = 1; op <= 6; op++) if (!state.has(op) && !feedsOpen(op)) walk(op);
  for (let op = 1; op <= 6; op++) if (!state.has(op)) walk(op);
  return { carriers, mods, fb };
}

/** Positions of the six operators: {nodes: Map(op -> {x, y, carrier, dead}), width, height}. An operator that does not
 *  reach the output (user algorithms) sits on the bottom row after the carriers, dashed. */
export function layoutOf(graph) {
  const targets = (op) => graph.mods.filter(([f]) => f === op);
  const ends = [];
  for (let op = 1; op <= 6; op++) if (!graph.carriers.includes(op) && !targets(op).length) ends.push(op);
  const L = algorithmLayout({ ops: 6, carriers: [...graph.carriers, ...ends], mods: graph.mods.map(([f, t]) => [f, t]) });
  for (const [op, n] of L.nodes) { n.carrier = graph.carriers.includes(op); n.dead = !n.carrier && !reachesOut(graph, op); }
  return L;
}

function reachesOut(graph, op, seen = new Set()) {
  if (graph.carriers.includes(op)) return true;
  if (seen.has(op)) return false;
  seen.add(op);
  return graph.mods.some(([f, t]) => f === op && reachesOut(graph, t, seen)) || graph.fb.some(([f, t]) => f === op && t !== op && reachesOut(graph, t, seen));
}

/** A preset algorithm (ALGORITHMS[i]: per operator [inputs, out]) as a spec for graphOf. */
export const presetSpec = (alg) => alg.map(([ins, out]) => ({ in: ins.map((s) => [s, 1]), out: !!out }));

const ACCENT = 'var(--accent)';
const MUTED = 'var(--muted)';
const TEXT = 'var(--text)';

/**
 * SVG of an algorithm graph. opts: {number (1-40, shown), title, level(op) -> 0..1, small, amounts (show the
 * modulation amounts: the user algorithm), scale}.
 */
export function algorithmSvg(graph, opts = {}) {
  const { nodes, width, height } = layoutOf(graph);
  const small = !!opts.small;
  const box = small ? 14 : 26;
  const gapX = small ? 19 : 42;
  const gapY = small ? 22 : 46;
  const pad = small ? 6 : 14;
  const top = small ? 0 : 12;
  const loops = graph.fb.length;
  const side = (small ? 5 : 9) * Math.max(1, loops);
  const W = pad * 2 + (width - 1) * gapX + box + side;
  const H = pad * 2 + top + (height - 1) * gapY + box + (small ? 9 : 18);
  const cx = (n) => pad + n.x * gapX + box / 2;
  const cy = (n) => pad + top + (height - 1 - n.y) * gapY + box / 2;
  const sw = small ? 1 : 1.5;
  const fs = small ? 8 : 13;
  const kids = [];
  if (!small && opts.number) kids.push(svg('text', { x: 2, y: 11, 'font-size': 10, style: `fill:${MUTED}` }, document.createTextNode(opts.number === 'user' ? 'USER ALGORITHM' : `ALGORITHM ${opts.number}`)));
  const op = (a) => (opts.amounts ? 0.25 + 0.75 * Math.max(0, Math.min(1, a)) : 1);
  for (const [f, t, a] of graph.mods) {
    const A = nodes.get(f);
    const B = nodes.get(t);
    kids.push(svg('line', { x1: cx(A), y1: cy(A) + box / 2, x2: cx(B), y2: cy(B) - box / 2, style: `stroke:${MUTED};stroke-width:${sw};opacity:${op(a)}` }));
    if (opts.amounts && !small && a < 1) {
      kids.push(svg('text', { x: (cx(A) + cx(B)) / 2 + 3, y: (cy(A) + box / 2 + cy(B) - box / 2) / 2, 'font-size': 9, style: `fill:${MUTED}` }, document.createTextNode(`${Math.round(a * 100)}`)));
    }
  }
  // feedback: from the output of `from` round the right of both to the input of `to`, one lane each
  graph.fb.forEach(([f, t, a], k) => {
    const A = nodes.get(f);
    const B = nodes.get(t);
    const off = (small ? 4 : 7) + k * (small ? 4 : 8);
    const xr = Math.max(cx(A), cx(B)) + box / 2 + off;
    const yb = cy(A) + box / 2 + (small ? 3 : 5) + k * 2;
    const yt = cy(B) - box / 2 - (small ? 3 : 6) - k * 2;
    kids.push(svg('path', { d: `M${cx(A)} ${cy(A) + box / 2} V${yb} H${xr} V${yt} H${cx(B)} V${cy(B) - box / 2}`, style: `fill:none;stroke:${ACCENT};stroke-width:${sw};opacity:${op(a)}` }));
  });
  const carriers = [...nodes.values()].filter((n) => n.carrier);
  if (carriers.length) {
    const busY = Math.max(...carriers.map(cy)) + box / 2 + (small ? 6 : 12);
    kids.push(svg('line', { x1: Math.min(...carriers.map(cx)), y1: busY, x2: Math.max(...carriers.map(cx)), y2: busY, style: `stroke:${TEXT};stroke-width:${sw}` }));
    for (const n of carriers) kids.push(svg('line', { x1: cx(n), y1: cy(n) + box / 2, x2: cx(n), y2: busY, style: `stroke:${TEXT};stroke-width:${sw}` }));
  }
  for (const [o, n] of nodes) {
    const lvl = opts.level ? Math.max(0, Math.min(1, opts.level(o))) : 0;
    const x = cx(n) - box / 2;
    const y = cy(n) - box / 2;
    kids.push(svg('rect', { x, y, width: box, height: box, rx: 2, style: `fill:var(--panel);stroke:${n.carrier ? ACCENT : TEXT};stroke-width:${sw};${n.dead ? 'stroke-dasharray:3 2;opacity:.5' : ''}` }));
    if (lvl > 0 && !small) kids.push(svg('rect', { x: x + 1, y: y + box - 1 - (box - 2) * lvl, width: box - 2, height: (box - 2) * lvl, style: `fill:${n.carrier ? ACCENT : MUTED};opacity:.28` }));
    kids.push(svg('text', { x: cx(n), y: cy(n) + fs * 0.35, 'text-anchor': 'middle', 'font-size': fs, style: `fill:${TEXT};font-family:var(--mono)` }, document.createTextNode(String(o))));
  }
  const el = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: Math.round(W * (opts.scale || 1)), height: Math.round(H * (opts.scale || 1)) }, ...kids);
  if (opts.title) el.appendChild(svg('title', {}, document.createTextNode(opts.title)));
  return el;
}

export const ALG_TITLE = 'Boxes: operators (outlined in the accent colour: carriers, on the output line); lines: modulation; accent paths: feedback (an operator on itself, or back up its chain). Shading: level.';
