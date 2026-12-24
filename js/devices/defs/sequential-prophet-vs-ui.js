// Drawings of the Prophet VS program page (js/devices/defs/sequential-prophet-vs.js, groupInfo draw): the mix envelope
// as a path on the joystick square, drawn as the TG33's Vector page draws a vector (yamaha-tg33-vector.js: its pad,
// meters and tools, the user, 2026-12-08: "use some of the controls we've developed for the TG33"). The points are
// dragged as the VS's joystick would set them; the meters show the selected point's A / B / C / D mix as the VS's
// display shows it (mixOf, fitted to the display in the emulator).

import { h, svg } from '../../core/ui/dom.js';
import { readParam } from '../../core/model/memmap.js';
import { mixOf } from './sequential-prophet-vs-format.js';

const PAD = 300, M = 34; // the square, its margin (px)
const W = PAD + 2 * M;
const X = (v) => M + ((v + 64) / 127) * PAD; // -64..63 -> left..right
const Y = (v) => M + PAD - ((v + 64) / 127) * PAD; // -64..63 -> bottom..top
const fromX = (px) => ((px - M) / PAD) * 127 - 64;
const fromY = (py) => ((M + PAD - py) / PAD) * 127 - 64;
const clamp = (v) => Math.max(-64, Math.min(63, v));
const LOOP_FROM = [null, 0, 1, 2, 0, 1, 2]; // the loop options OFF, 0->3, 1->3, 2->3, 0<->3, 1<->3, 2<->3
const COLORS = { A: '#e0a030', B: '#40a0e0', C: '#60c060', D: '#d060a0' }; // as the TG33's page
const pct = (v) => Math.round(v * 100);
let selected = 0; // the selected point (one VS editor is open at a time)

// the TG33 page's tools, for five points; shapes to start from (A left, B bottom, C right, D top)
const TOOLS = [
  ['centre', 'Centre every point', (p) => p.map(() => ({ x: 0, y: 0 }))],
  ['reverse', 'Reverse', (p) => p.slice().reverse()],
  ['mirrorX', 'Mirror left / right (A and C)', (p) => p.map(({ x, y }) => ({ x: -x, y }))],
  ['mirrorY', 'Mirror top / bottom (B and D)', (p) => p.map(({ x, y }) => ({ x, y: -y }))],
  ['rotate', 'Rotate a quarter turn', (p) => p.map(({ x, y }) => ({ x: y, y: -x }))],
  ['shrink', 'Shrink toward the centre', (p) => p.map(({ x, y }) => ({ x: x / 2, y: y / 2 }))],
  ['grow', 'Grow toward the edges', (p) => p.map(({ x, y }) => ({ x: x * 1.5, y: y * 1.5 }))],
  ['corners', 'Shape: A, B, C, D, A', () => [[-64, 0], [0, -64], [63, 0], [0, 63], [-64, 0]].map(([x, y]) => ({ x, y }))],
  ['sweep', 'Shape: A to C', () => [-64, -32, 0, 32, 63].map((x) => ({ x, y: 0 }))],
  ['circle', 'Shape: a circle', () => [0, 1, 2, 3, 4].map((i) => ({ x: Math.cos(Math.PI - (i * Math.PI) / 2) * 45, y: Math.sin(Math.PI - (i * Math.PI) / 2) * 45 }))],
];

/** Another unit's points (the Wavestation's, 0-255): from / to between its values and the square's -64..63, mix(x, y) of the square,
 *  voices(data) -> the waves that play, note. */
const VS = { from: (v) => v, to: (v) => Math.round(v), mix: mixOf, voices: () => ['A', 'B', 'C', 'D'], note: 'Drag a point; the meters show the selected point\'s mix as the VS shows it (A / B / C / D %).' };

/** groupInfo['Mix Envelope'].draw: the path of the five points on the joystick square, meters and tools. */
export function mixEnvelopeDraw(args, unit = VS) {
  const { data, params, set } = args;
  const voices = unit.voices(data);
  let root = null;
  const redraw = () => { const el = mixEnvelopeDraw(args, unit); root.replaceWith(el); }; // a new selection: the data did not change
  const P = (k) => params.find((p) => p.key === k);
  const get = (k) => readParam(data, P(k));
  const pts = [0, 1, 2, 3, 4].map((i) => ({ x: unit.from(get(`mixX${i}`)), y: unit.from(get(`mixY${i}`)) }));
  const loop = get('mixLoop');
  const from = LOOP_FROM[loop] ?? null;
  const setPoint = (i, x, y) => { set(`mixX${i}`, unit.to(clamp(x))); if (voices.includes('B')) set(`mixY${i}`, unit.to(clamp(y))); };
  const els = [
    svg('rect', { x: M, y: M, width: PAD, height: PAD, class: 'tg-pad-bg' }),
    svg('line', { x1: X(0), y1: M, x2: X(0), y2: M + PAD, class: 'tg-pad-axis' }),
    svg('line', { x1: M, y1: Y(0), x2: M + PAD, y2: Y(0), class: 'tg-pad-axis' }),
    svg('polygon', { points: [[X(-64), Y(0)], [X(0), Y(-64)], [X(63), Y(0)], [X(0), Y(63)]].map((p) => p.join(',')).join(' '), class: 'tg-pad-axis', fill: 'none' }),
  ];
  for (const [t, x, y] of [['A', M / 2, Y(0) + 5], ['B', X(0), M + PAD + M - 6], ['C', W - M / 2, Y(0) + 5], ['D', X(0), M - 7]]) {
    if (!voices.includes(t)) continue;
    els.push(svg('text', { x, y, class: 'tg-pad-label', 'text-anchor': 'middle', fill: COLORS[t] }, t));
  }
  for (let i = 1; i < 5; i++) els.push(svg('line', { x1: X(pts[i - 1].x), y1: Y(pts[i - 1].y), x2: X(pts[i].x), y2: Y(pts[i].y), class: 'tg-pad-path' }));
  if (from !== null) {
    els.push(svg('line', { x1: X(pts[3].x), y1: Y(pts[3].y), x2: X(pts[from].x), y2: Y(pts[from].y), class: 'tg-pad-loop' },
      svg('title', `Loop: ${loop >= 4 ? 'back and forth between' : 'from point 3 back to'} point ${from}${loop >= 4 ? ' and point 3' : ''}`)));
  }
  // the points, dragged on the window: the drawing is made again on every change, which would end a pointer capture
  pts.forEach((p, i) => {
    const dot = svg('circle', { cx: X(p.x), cy: Y(p.y), r: 8, class: `tg-pad-step${i === 0 ? ' first' : ''}${i === selected ? ' sel' : ''}` },
      svg('title', `Point ${i}: X ${unit.to(p.x)}, Y ${unit.to(p.y)}`));
    dot.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const box = e.currentTarget.ownerSVGElement.getBoundingClientRect(); // before a redraw takes the drawing away
      if (selected !== i) { selected = i; redraw(); }
      const scale = W / box.width;
      const move = (ev) => setPoint(i, fromX((ev.clientX - box.left) * scale), fromY((ev.clientY - box.top) * scale));
      const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
    els.push(dot, svg('text', { x: X(p.x) + 9, y: Y(p.y) - 7, class: 'tg-pad-num' }, String(i)));
  });
  const pad = h('div.tg-vec-pad', svg('svg', { viewBox: `0 0 ${W} ${W}` }, ...els));

  // the selected point's mix, as the TG33 page's meters
  const sel = pts[selected];
  const mix = unit.mix(sel.x, sel.y, voices);
  const meters = h('div.row.tg-meter-row', voices.map((t) => {
    const v = mix[t.toLowerCase()];
    return h('div.tg-meter', { title: `Wave ${t}: ${pct(v)}%` },
      h('div.tg-meter-bar', h('div', { style: { height: `${pct(v)}%`, background: COLORS[t] } })),
      h('span.small', `${t} ${pct(v)}`));
  }));
  const table = h('table.list.tg-steps',
    h('thead', h('tr', h('th', 'Point'), h('th', 'X'), h('th', 'Y'), ...voices.map((t) => h('th', { style: { color: COLORS[t] } }, `${t} %`)))),
    h('tbody', pts.map((p, i) => {
      const m = unit.mix(p.x, p.y, voices);
      return h(`tr${i === selected ? '.sel' : ''}`, { onclick: () => { selected = i; redraw(); } },
        h('td', String(i)), h('td.mono', String(unit.to(p.x))), h('td.mono', String(unit.to(p.y))), voices.map((t) => h('td', String(pct(m[t.toLowerCase()])))));
    })));
  const tools = h('select', {
    title: 'Change the path (the TG33 page\'s tools)',
    onchange: (e) => {
      const t = TOOLS.find(([k]) => k === e.target.value);
      e.target.value = '';
      if (!t) return;
      t[2](pts).forEach((q, i) => setPoint(i, q.x, q.y));
    },
  }, h('option', { value: '' }, 'Tools...'), TOOLS.map(([k, l]) => h('option', { value: k }, l)));
  root = h('div.tg-vec-main',
    pad,
    h('div.col.tg-vec-table',
      h('p.small.muted', unit.note),
      meters, table, h('div.row', tools)));
  return root;
}
