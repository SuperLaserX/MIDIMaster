// The NTS-3's picture of its routing, and the page Pad: the pad, FX DEPTH and the buttons of its panel, to play with the mouse.
import { h, clear, shortNote } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import { FX, WAYS, getValue, putValue, typeName, upTo } from './korg-nts3-data.js';

const SVG = 'http://www.w3.org/2000/svg';
/** The way of the signal through the four effects; those that are off are drawn dashed. */
export function routingPicture(d) {
  const { before = [], lanes = [], after = [] } = WAYS[getValue(d, 'routing')] ?? WAYS[0], W = 104, H = 32, GAP = 26, ROW = 44, wide = Math.max(0, ...lanes.map((l) => l.length)), columns = before.length + wide + after.length, rows = Math.max(1, lanes.length), width = columns * (W + GAP) + GAP, height = rows * ROW + 4;
  const svg = document.createElementNS(SVG, 'svg'), el = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('width', String(width)); svg.style.maxWidth = '100%'; svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'The way of the signal through the effects');
  const x = (c) => GAP + c * (W + GAP), y = (r) => 4 + r * ROW, line = (points) => el('polyline', { points, fill: 'none', stroke: 'currentColor' });
  const box = (k, c, r) => {
    const on = getValue(d, `f${k + 1}on`), mid = x(c) + W / 2, name = typeName(d, k); el('rect', { x: x(c), y: y(r), width: W, height: H, rx: 4, fill: 'none', stroke: 'currentColor', ...(on ? {} : { 'stroke-dasharray': '4 3' }) });
    el('text', { x: mid, y: y(r) + 13, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, `FX ${k + 1}${on ? '' : ' (off)'}`); el('text', { x: mid, y: y(r) + 25, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor', ...(name.length > 15 ? { textLength: W - 8, lengthAdjust: 'spacingAndGlyphs' } : {}) }, name);
  };
  const mid = (r) => y(r) + H / 2, first = before.length, end = first + wide;
  before.forEach((k, c) => { box(k, c, 0); line(`${x(c) - GAP},${mid(0)} ${x(c)},${mid(0)}`); });
  lanes.forEach((l, r) => { l.forEach((k, i) => { box(k, first + i, r); if (i) line(`${x(first + i) - GAP},${mid(r)} ${x(first + i)},${mid(r)}`); }); const from = x(first) - GAP, half = GAP / 2; line(`${from},${mid(0)} ${from + half},${mid(0)} ${from + half},${mid(r)} ${x(first)},${mid(r)}`); line(`${x(first + l.length - 1) + W},${mid(r)} ${x(end) - half},${mid(r)} ${x(end) - half},${mid(0)} ${x(end)},${mid(0)}`); });
  after.forEach((k, i) => { box(k, end + i, 0); line(`${x(end + i) - GAP},${mid(0)} ${x(end + i)},${mid(0)}`); }); if (!lanes.length || after.length) line(`${x(columns) - GAP},${mid(0)} ${x(columns)},${mid(0)}`);
  return svg;
}

/** Controllers of the pad for all effects (-1) or one of them. */
export const PAD = (k) => (k < 0 ? { x: 12, y: 13, depth: 14, touch: 102, freeze: 103 } : { x: 16 + 4 * k, y: 17 + 4 * k, depth: 18 + 4 * k, touch: 104 + 4 * k, freeze: 105 + 4 * k });
/** A place 0-1 as its two controllers, low bits first. */
export const fine = (cc, t) => { const v = Math.max(0, Math.min(1023, Math.round(t * 1023))); return [[cc + 32, (v & 7) << 4], [cc, v >> 3]]; };
export function padPage(root, g, obj) {
  const st = { fx: -1, x: 0.5, y: 0.5, depth: 0.5, volume: 1, touch: false, freeze: false, mute: false }, api = objectApi(g, obj), data = () => g.objectData?.[obj.key];
  const send = (list, key) => { if (g.connected) api.send(list.map((m) => Uint8Array.from([0xb0 | ((g.channel ?? 0) & 15), ...m])), key && `pad:${key}`); }, sw = (cc, on) => send([[cc, on ? 127 : 0]]);
  /** The program as this editor knows it follows the pad. */
  const note = (what, t) => { const d = data(); if (d) for (const k of st.fx < 0 ? upTo(FX) : [st.fx]) if (st.fx >= 0 || getValue(d, `f${k + 1}on`)) putValue(d, `f${k + 1}${what}`, Math.round(t * 1023)); };
  const place = () => { send(fine(PAD(st.fx).x, st.x), 'x'); send(fine(PAD(st.fx).y, st.y), 'y'); note('x', st.x); note('y', st.y); };
  const dot = h('div', { style: 'position:absolute;width:16px;height:16px;margin:-8px;border-radius:50%;background:var(--accent);pointer-events:none' });
  const pad = h('div', { tabindex: 0, role: 'application', 'aria-label': 'Touch pad: drag, or use the arrow keys; Space touches it', style: 'position:relative;width:min(100%,420px);aspect-ratio:1;border:1px solid var(--line-strong);border-radius:var(--radius-m);background:var(--raised);touch-action:none;cursor:crosshair' }, dot);
  const show = () => { dot.style.left = `${st.x * 100}%`; dot.style.top = `${(1 - st.y) * 100}%`; dot.style.opacity = st.touch ? '1' : '0.45'; };
  const touch = (on) => { if (st.touch === on) return; st.touch = on; sw(PAD(st.fx).touch, on); show(); };
  const at = (e) => { const r = pad.getBoundingClientRect(), to = (v) => Math.max(0, Math.min(1, v)); st.x = to((e.clientX - r.left) / r.width); st.y = to(1 - (e.clientY - r.top) / r.height); place(); show(); };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture?.(e.pointerId); at(e); touch(true); }); pad.addEventListener('pointermove', (e) => { if (st.touch && e.buttons) at(e); }); for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => touch(false));
  pad.addEventListener('keydown', (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (m) { e.preventDefault(); const s = e.shiftKey ? 0.1 : 0.02; st.x = Math.max(0, Math.min(1, st.x + m[0] * s)); st.y = Math.max(0, Math.min(1, st.y + m[1] * s)); place(); show(); } else if (e.key === ' ' && !e.repeat) { e.preventDefault(); touch(true); } });
  pad.addEventListener('keyup', (e) => { if (e.key === ' ') touch(false); }); pad.addEventListener('blur', () => touch(false));
  const slide = (label, key, run, title) => h('label.row', { title }, h('span', { style: 'min-width:6em' }, label), h('input', { type: 'range', min: 0, max: 1000, value: Math.round(st[key] * 1000), oninput: (e) => { st[key] = Number(e.target.value) / 1000; run(); } }));
  const bar = h('div.row'), off = () => !g.connected;
  function buttons() {
    const d = data(), toggle = (text, on, title, run) => h(`button.btn.small${on ? '.primary' : ''}`, { type: 'button', disabled: off(), 'aria-pressed': String(!!on), title, onclick: () => { run(!on); buttons(); } }, text);
    clear(bar).append(toggle('Freeze', st.freeze, 'Holds the effect where it is, as the pad with an FX button', (on) => { st.freeze = on; sw(PAD(st.fx).freeze, on); }), toggle('Mute', st.mute, 'Mutes the audio input, as the button MUTE', (on) => { st.mute = on; sw(15, on); }),
      ...upTo(FX).map((k) => { const on = d ? getValue(d, `f${k + 1}on`) : 0; return toggle(`FX ${k + 1}: ${d ? typeName(d, k) : ''}`, on, `Switches effect ${k + 1} on or off`, (x) => { sw(106 + 4 * k, x); if (d) putValue(d, `f${k + 1}on`, x ? 1 : 0); }); }));
  }
  const which = h('select', { onchange: (e) => { touch(false); if (st.freeze) { st.freeze = false; sw(PAD(st.fx).freeze, false); } st.fx = Number(e.target.value); buttons(); } }, h('option', { value: -1 }, 'All effects'), upTo(FX).map((k) => h('option', { value: k }, `FX ${k + 1}`)));
  root.append(h('div.obj-top', h('h1', 'Pad')), h('div.col', shortNote('Touch the pad with the mouse to play the effects.'), h('label.row', h('span', 'The pad plays'), which), bar, pad,
    slide('FX DEPTH', 'depth', () => { send(fine(PAD(st.fx).depth, st.depth), 'depth'); note('d', st.depth); }, 'The control FX DEPTH beside the pad'), slide('Volume', 'volume', () => send(fine(7, st.volume), 'volume'), 'The volume of the whole unit')));
  buttons(); show();
  return { destroy() { touch(false); } };
}
