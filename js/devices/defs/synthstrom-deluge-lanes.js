// Synthstrom Deluge: automation as a lane of points, for a clip, a kit row, a note (MPE), an audio clip or the song. The model: synthstrom-deluge-song.js.
import { h, clear, svg } from '../../core/ui/dom.js';
import * as S from './synthstrom-deluge-song.js';

const ROWS = 200, H = 170, PAD = 8;
// ---------------------------------------------------------------- positions as text: bar.step, and + ticks beside a step
export function posText(t, q) { const step = q / 4, bar = q * 4, s = Math.floor((t % bar) / step), rest = t % step; return `${Math.floor(t / bar) + 1}.${s + 1}${rest ? `+${+rest.toFixed(2)}` : ''}`; }
export function parsePos(text, q) { const m = /^\s*(\d+)(?:\.(\d+))?(?:\s*\+\s*(\d+))?\s*$/.exec(text); if (!m || !Number(m[1]) || (m[2] !== undefined && (!Number(m[2]) || Number(m[2]) > 16))) return null; return (Number(m[1]) - 1) * q * 4 + (Number(m[2] ?? 1) - 1) * q / 4 + Number(m[3] ?? 0); }
export const POS_HELP = 'Bar.step, a step is a 16th. "+3" behind it: 3 ticks later';
export const GRIDS = (q) => [[q * 4, 'Bar'], [q, '1/4'], [q / 2, '1/8'], [q / 4, '1/16'], [q / 8, '1/32'], [1, 'Off']].filter(([t]) => Number.isInteger(t));
export const posField = (label, t, q, onChange) => { const el = h('input', { type: 'text', size: 7, value: posText(t, q), title: POS_HELP, 'aria-label': label, onchange: () => { const v = parsePos(el.value, q); if (v === null) el.value = posText(t, q); else onChange(v); } }); return el; };
export const field = (label, el, title = '') => h('label.small', { title, style: 'display: inline-flex; gap: 0.4em; align-items: center' }, h('span.muted', label), el);
export const pick = (label, options, now, onChange, title = '') => h('select', { 'aria-label': label, title, onchange: (e) => onChange(options[e.target.selectedIndex][0]) }, ...options.map(([v, t]) => h('option', { value: String(v), selected: v === now }, t)));

export const tick = (label, on, onChange, title = '') => h('label.small', { title, style: 'display: inline-flex; gap: 0.5em; align-items: center' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => onChange(e.target.checked) }), label);
export const heading = (t) => h('h3', { style: 'margin: 0 0 0.7em' }, t);

/** Points as a line over the length: [[position, value]], with two at one position where it jumps. round: the clip goes round, so its start follows its end. */
export function lineOf(l, length, until = length) {
  if (!l.points.length) return [[0, l.now], [until, l.now]];
  const out = [[0, S.valueAt(l, 0, length)]]; let last = l.points[0].at ? out[0][1] : null;
  for (const p of l.points) { if (p.at > until) break; if (last !== null && !p.ramp) out.push([p.at, last]); out.push([p.at, p.value]); last = p.value; }
  const first = l.points[0]; out.push([until, until === length && first.ramp && l.points.length > 1 ? S.valueAt(l, length - 1, length) : last ?? out[0][1]]); return out;
}

/**
 * The lane editor. o: { clip() (a number of clips(), or 'song'), data(), store(d), state (kept between visits), quarter(d), until?(d) (what to show of a song),
 * guard(what, fn) }. gives { render(), destroy() }.
 */
export function laneEditor(root, g, o) {
  const st = o.state; st.host ??= ''; st.lane ??= null; st.sel ??= -1; st.zoom ??= 1;
  let drag = null, redraw = () => {};
  const run = (fn) => o.guard('Automation', fn)();
  const put = (l) => run(() => { const [clip, host, id] = [o.clip(), st.host, st.lane]; o.store(S.setLane(o.data(), clip, host, id, l)); });
  function render() {
    clear(root); drag = null; const d = o.data(), clip = o.clip(); if (st.clip !== clip) { st.clip = clip; st.sel = -1; if (!S.hosts(d, clip).some((x) => x.key === st.host) || !S.lanes(d, clip, st.host).find((x) => x.id === st.lane)?.points) st.lane = null; }
    const q = o.quarter(d), hosts = S.hosts(d, clip);
    if (!hosts.some((x) => x.key === st.host)) { st.host = ''; st.sel = -1; }
    const all = S.lanes(d, clip, st.host);
    if (!all.length) { root.append(h('div.empty', 'Nothing in this clip can have automation.')); return; }
    if (!all.some((x) => x.id === st.lane)) { st.lane = (all.find((x) => x.points) ?? all[0]).id; st.sel = -1; }
    const info = all.find((x) => x.id === st.lane), l = S.lane(d, clip, st.host, st.lane), length = S.laneLength(d, clip, st.host), max = clip === 'song' ? Math.max(o.until?.(d) ?? 0, (l.points.at(-1)?.at ?? 0) + q * 4, q * 16) : length;
    const X = S.SCALE[info.view], T = (raw) => S.shown(info.view, raw), grids = GRIDS(q); if (!grids.some(([t]) => t === st.grid)) st.grid = q / 4;
    st.sel = Math.min(st.sel, l.points.length - 1);
    const group = (list) => [...new Set(list.map((x) => x.group))].map((t) => h('optgroup', { label: t }, ...list.filter((x) => x.group === t).map((x) => h('option', { value: x.id, selected: x.id === st.lane }, `${x.label}${x.points ? ` (${x.points} point${x.points > 1 ? 's' : ''})` : ''}`))));
    const busy = hosts.flatMap((k) => S.lanes(d, clip, k.key).filter((x) => x.points).map((x) => ({ ...x, host: k })));
    const go = (host, id) => { if (host !== st.host && !S.lanes(d, clip, host).find((x) => x.id === id)?.points) id = null; st.host = host; st.lane = id; st.sel = -1; render(); };
    root.append(h('div.row', { style: 'flex-wrap: wrap; gap: 0.8em' },
      hosts.length > 1 ? field('Of', pick('Automation of', hosts.map((x) => [x.key, x.label]), st.host, (v) => go(v, st.lane))) : null,
      field('Setting', h('select', { 'aria-label': 'Setting', onchange: (e) => go(st.host, e.target.value) }, ...group(all))),
      field('Snap', pick('Snap', grids, st.grid, (v) => { st.grid = v; })),
      field('Zoom', pick('Zoom', [1, 2, 4, 8, 16].map((z) => [z, z === 1 ? 'Whole' : `${z}x`]), st.zoom, (v) => { st.zoom = v; render(); })),
      h('button.btn.small', { disabled: !l.points.length, title: 'Removes its points: the setting stays at one value', onclick: () => { st.sel = -1; put({ now: l.points.length ? l.now : info.def, points: [] }); } }, 'Clear lane'),
      h('button.btn.small', { disabled: !l.points.length, title: 'For Paste, also in another clip', onclick: () => { g.delugeLane = { points: l.points.map((p) => ({ ...p })), now: l.now }; render(); } }, 'Copy'),
      h('button.btn.small', { disabled: !g.delugeLane, title: 'The copied points in place of the ones here', onclick: () => { st.sel = -1; put(g.delugeLane); } }, 'Paste')));
    if (busy.length) root.append(h('div.row', { style: 'flex-wrap: wrap; gap: 0.3em; margin-top: 0.4em' }, h('span.small.muted', 'Automated:'), ...busy.slice(0, 60).map((x) => h(`button.btn.small${x.host.key === st.host && x.id === st.lane ? '.primary' : '.ghost'}`, { onclick: () => go(x.host.key, x.id) }, `${hosts.length > 1 && x.host.key ? `${x.host.label}: ` : ''}${['Song', 'Modulation', 'MPE', 'Expression', 'Controllers'].includes(x.group) || x.label.startsWith(x.group) ? '' : `${x.group} `}${x.label}`)), busy.length > 60 ? h('span.small.muted', `and ${busy.length - 60} more`) : null));

    // the drawing
    const W = Math.max(600, (root.clientWidth || 940) - 40), w = W * st.zoom, px = (t) => t / max * w, lo = X.min, hi = Math.min(X.max, info.view === 'tempo' ? 300 : X.max), py = (raw) => PAD + (1 - Math.max(0, Math.min(1, (X.from(raw) - lo) / (hi - lo)))) * (H - 2 * PAD);
    let pts = l.points.map((p) => ({ ...p })); const sheet = svg('svg', { width: w, height: H + 16, viewBox: `0 0 ${w} ${H + 16}`, tabindex: 0, role: 'application', 'aria-label': `${info.label}: ${pts.length} points`, style: 'display: block; cursor: crosshair; touch-action: none; user-select: none' });
    const raster = [], bar = q * 4, bars = max / bar, stepBar = Math.max(1, 2 ** Math.ceil(Math.log2(Math.max(1, bars * 34 / w)))); // (bar numbers do not run into each other)
    raster.push(svg('rect', { x: 0, y: 0, width: w, height: H, fill: 'var(--panel-2)' }));
    if (w / (max / q) > 7) for (let t = 0; t < max; t += q) raster.push(svg('line', { x1: px(t), x2: px(t), y1: 0, y2: H, stroke: 'var(--line)', 'stroke-width': 1 }));
    for (let b = 0; b < bars; b += stepBar) raster.push(svg('line', { x1: px(b * bar), x2: px(b * bar), y1: 0, y2: H + 4, stroke: 'var(--line-strong)' }), svg('text', { x: px(b * bar) + 3, y: H + 13, 'font-size': 10, fill: 'var(--muted)' }, String(b + 1)));
    if (X.center !== undefined) raster.push(svg('line', { x1: 0, x2: w, y1: py(X.to(X.center)), y2: py(X.to(X.center)), stroke: 'var(--line-strong)', 'stroke-dasharray': '4 4' }));
    const layer = svg('g'); sheet.append(...raster, layer);
    redraw = () => { clear(layer); layer.append(svg('polyline', { points: lineOf({ now: l.now, points: pts }, length, max).map(([t, v]) => `${px(t).toFixed(1)},${py(v).toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-dasharray': pts.length ? 'none' : '6 4' }), ...pts.map((p, i) => svg('circle', { cx: px(p.at), cy: py(p.value), r: i === st.sel ? 6 : 4, fill: i === st.sel ? 'var(--accent)' : 'var(--panel)', stroke: 'var(--accent)', 'stroke-width': 2 }, svg('title', {}, `${posText(p.at, q)}: ${T(p.value)}${p.ramp ? ', ramp' : ''}`)))); };
    redraw();
    const at = (e) => { const r = sheet.getBoundingClientRect(), x = (e.clientX - r.left) * w / (r.width || w), y = (e.clientY - r.top) * (H + 16) / (r.height || H + 16); return { x, y, tick: Math.max(0, Math.min(max - 1, Math.floor(x / w * max))), value: X.to(Math.round(lo + (1 - Math.max(0, Math.min(1, (y - PAD) / (H - 2 * PAD)))) * (hi - lo))) }; };
    const snap = (t) => Math.max(0, Math.min(length - 1, st.grid === 1 ? t : Math.round(t / st.grid) * st.grid >= max ? Math.floor((max - 1) / st.grid) * st.grid : Math.round(t / st.grid) * st.grid)), near = (p) => { let b = -1, best = 10; pts.forEach((x, i) => { const n = Math.hypot(px(x.at) - p.x, py(x.value) - p.y); if (n < best) { best = n; b = i; } }); return b; };
    const commit = (list) => { const k = S.tidy(list, length); put({ now: l.points.length || !k.length || info.id === 'tempo' ? l.now : k[0].value, points: k }); };
    const drop = (i) => { if (i < 0) return; st.sel = -1; commit(pts.filter((_, k) => k !== i)); };
    sheet.addEventListener('pointerdown', (e) => {
      if (e.button) return; e.preventDefault(); sheet.focus?.({ preventScroll: true }); const p = at(e); let i = near(p);
      if (i < 0) { const t = snap(p.tick); i = pts.findIndex((x) => x.at === t); if (i < 0) { pts.push({ at: t, value: p.value, ramp: pts.length > 0 && !!st.ramp }); pts.sort((a, b) => a.at - b.at); i = pts.findIndex((x) => x.at === t); } else pts[i].value = p.value; drag = { i, moved: true }; } else drag = { i, moved: false, x: p.x, y: p.y };
      st.sel = i; sheet.setPointerCapture?.(e.pointerId); redraw();
    });
    sheet.addEventListener('pointermove', (e) => {
      if (!drag) return; const p = at(e); if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) < 3) return; drag.moved = true;
      const t = snap(p.tick), was = pts[drag.i], free = (pts[drag.i - 1]?.at ?? -1) < t && t < (pts[drag.i + 1]?.at ?? length); pts[drag.i] = { ...was, value: p.value, at: free ? t : was.at }; redraw();
    });
    sheet.addEventListener('pointerup', () => { if (!drag) return; const { moved } = drag; drag = null; if (moved) commit(pts); else render(); });
    sheet.addEventListener('pointercancel', () => { drag = null; render(); });
    sheet.addEventListener('contextmenu', (e) => { e.preventDefault(); drop(near(at(e))); });
    sheet.addEventListener('keydown', (e) => {
      const p = pts[st.sel]; if (!p) return; if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(st.sel); return; }
      const up = { ArrowUp: 1, ArrowDown: -1 }[e.key], side = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!up && !side) return; e.preventDefault();
      if (up) p.value = X.to(Math.max(lo, Math.min(hi, X.from(p.value) + up))); else { const t = p.at + side * st.grid; if (t < 0 || t >= length || pts.some((x) => x.at === t)) return; p.at = t; pts.sort((a, b) => a.at - b.at); st.sel = pts.indexOf(p); } commit(pts); st.focus = true;
    });
    const scroll = h('div', { style: 'overflow-x: auto; margin: 0.6em 0', onscroll: () => { st.left = scroll.scrollLeft; } }, sheet); root.append(scroll); if (st.left) scroll.scrollLeft = st.left; if (st.focus) { st.focus = false; sheet.focus?.({ preventScroll: true }); }

    // the exact values
    const value = (label, raw, done) => { const el = h('input', { type: 'text', size: 7, value: T(raw), 'aria-label': label, title: `${lo} to ${hi}`, onchange: () => { const v = S.typed(info.view, el.value); if (v === null) el.value = T(raw); else done(v); } }); return el; };
    root.append(h('div.row', { style: 'flex-wrap: wrap; gap: 0.8em' }, field(l.points.length ? 'Value at load' : 'Value', value('Value', l.now, (v) => put({ now: v, points: l.points })), l.points.length ? 'What the setting has when the song is loaded. The points take over when it plays' : 'It has no points: this value holds all the time'),
      tick('New points as ramps', !!st.ramp, (v) => { st.ramp = v; }, 'For points you add in the drawing'),
      h('span.small.muted', 'Click: add. Drag: move. Right-click or Delete: remove.')));
    if (l.points.length) root.append(h('div.table-wrap', { style: 'max-height: 18em' }, h('table.list', h('thead', h('tr', h('th', 'Position'), h('th', 'Value'), h('th', { title: 'On: runs from the point before to this one. Off: jumps here' }, 'Ramp'), h('th', ''))), h('tbody', ...l.points.slice(0, ROWS).map((p, i) => {
      const change = (x) => { const list = l.points.map((y, k) => (k === i ? { ...y, ...x } : y)); if (x.at !== undefined && (x.at >= length || l.points.some((y, k) => k !== i && y.at === x.at))) { render(); return; } st.sel = -1; commit(list); };
      return h('tr', { style: i === st.sel ? 'background: var(--accent-soft)' : '' }, h('td', posField(`Position of point ${i + 1}`, p.at, q, (v) => change({ at: Math.round(v) }))), h('td', value(`Value of point ${i + 1}`, p.value, (v) => change({ value: v }))), h('td', h('input', { type: 'checkbox', checked: p.ramp, 'aria-label': `Ramp to point ${i + 1}`, onchange: (e) => change({ ramp: e.target.checked }) })), h('td', h('button.btn.small.ghost', { title: 'Remove this point', onclick: () => drop(i) }, 'Remove')));
    }))), l.points.length > ROWS ? h('div.small.muted', `${l.points.length - ROWS} more points: they show in the drawing.`) : null));
  }
  return { render, destroy() { drag = null; clear(root); } };
}
