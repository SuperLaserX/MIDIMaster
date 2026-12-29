// The patchbay on the screen: module panels on a grid with connectors, values and cables. Knows nothing of a device:
// what modules there are and how their values read comes from the kit, and every change goes through the host.
//
//   kit    graph.js's kit, and: title(m), typeName(type), fields(type) -> [{ kind: 'bar' | 'switch' | 'list' | 'steps', label, params: [n], cols?, max }],
//          text(m, param) -> shown value, textOf(m, param, value), marks(area, m, param) -> [{ text, title, tone }], cableHidden(color), tint?(m) -> CSS colour of its head or '', pins(type) with { name, kind }
//   host   { areas: [{ key, label }], area(key) -> graph area, change(key, mergeKey, fn(area)), menu(ev, what), selected(sel), say(text) }
//          fn changes the area; the host keeps undo, tells the device, and calls refresh().
import { h, svg, clear } from '../dom.js';
import * as G from './graph.js';
import { parseShown } from '../../model/memmap.js';

export const COL = 372, ROW = 27, HEAD = 18, LINE = 17;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function addStyles() {
  if (typeof document === 'undefined') return null; const old = document.getElementById('patchbay-css'); if (old) return old;
  const link = document.createElement('link'); link.id = 'patchbay-css'; link.rel = 'stylesheet'; link.href = new URL('../../../../css/patchbay.css', import.meta.url).href; link.addEventListener('load', () => { link.done = true; }); document.head.append(link); return link;
}
/** How many columns the values of a module need to fit its height. */
export function columnsFor(fields, rows, row = ROW) {
  const room = Math.floor((rows * row - HEAD - 6 + 1) / LINE), wide = fields.filter((f) => f.kind === 'steps').reduce((n, f) => n + (f.lines || 2), 0), n = fields.filter((f) => f.kind !== 'steps').length;
  return Math.max(n > 1 ? 2 : 1, Math.ceil(n / Math.max(1, room - wide)));
}

export class PatchCanvas {
  constructor(kit, host) {
    const css = addStyles(); if (css && !css.done) css.addEventListener?.('load', () => this.settle(), { once: true });
    this.kit = kit; this.host = host; this.row = kit.row || ROW; this.zoom = 1; this.panels = new Map(); this.sel = { area: null, modules: new Set() }; this.hot = null;
    this.views = host.areas.map(({ key, label }) => {
      const wires = svg('svg', { class: 'pb-wires' }), sheet = h('div.pb-sheet', wires), sizer = h('div.pb-sizer', sheet), scroll = h('div.pb-scroll', { tabindex: 0, 'aria-label': label }, sizer), el = h('section.pb-area', { dataset: { area: key } }, h('div.pb-label', label), scroll);
      const v = { key, label, wires, sheet, sizer, scroll, el };
      sheet.addEventListener('pointerdown', (ev) => this.down(ev, v)); sheet.addEventListener('contextmenu', (ev) => this.context(ev, v)); sheet.addEventListener('dblclick', (ev) => this.type(ev, v));
      sheet.addEventListener('pointerover', (ev) => this.over(ev, v)); scroll.addEventListener('keydown', (ev) => this.key(ev, v));
      scroll.addEventListener('wheel', (ev) => { if (!ev.ctrlKey) return; ev.preventDefault(); this.setZoom(this.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1), ev); }, { passive: false });
      return v;
    });
    const bar = h('div.pb-split', { title: 'Drag to share the room' }); bar.addEventListener('pointerdown', (ev) => this.split(ev));
    this.el = h('div.pb', this.views.flatMap((v, i) => (i ? [bar, v.el] : [v.el])));
  }
  view(key) { return this.views.find((v) => v.key === key); }
  // ---- drawing
  /** Brings the screen up to date with the patch. */
  refresh() {
    const seen = new Set();
    for (const v of this.views) {
      const A = this.host.area(v.key); let w = 0, t = 0;
      for (const m of A.modules) {
        const id = `${v.key}:${m.index}`; let p = this.panels.get(id); seen.add(id);
        if (p && p.type !== m.type) { p.el.remove(); p = null; }
        if (!p) { p = this.build(v, m); this.panels.set(id, p); v.sheet.append(p.el); }
        p.m = m; p.el.style.left = `${m.x * COL}px`; p.el.style.top = `${m.y * this.row}px`; p.name.textContent = this.kit.title(m); p.el.classList.toggle('on', this.sel.area === v.key && this.sel.modules.has(m.index));
        const tint = this.kit.tint?.(m) || ''; p.head.style.background = tint; p.head.classList.toggle('tint', !!tint);
        p.fields.forEach((f) => f.show(m)); w = Math.max(w, m.x + 1); t = Math.max(t, m.y + this.kit.rows(m.type));
      }
      v.size = { w: (w + 1) * COL, h: (t + 6) * this.row }; this.sized(v);
    }
    for (const [id, p] of this.panels) if (!seen.has(id)) { p.el.remove(); this.panels.delete(id); }
    this.drawWires();
  }
  sized(v) { const { w, h: t } = v.size; Object.assign(v.sheet.style, { width: `${w}px`, height: `${t}px`, transform: `scale(${this.zoom})` }); Object.assign(v.sizer.style, { width: `${w * this.zoom}px`, height: `${t * this.zoom}px` }); }
  /** Only the values of one module (a knob is being turned). */
  showValues(area, index) { const p = this.panels.get(`${area}:${index}`); p?.fields.forEach((f) => f.show(p.m)); }
  build(v, m) {
    const { kit } = this, pins = kit.pins(m.type), rows = kit.rows(m.type), fields = kit.fields(m.type), cols = columnsFor(fields, rows, this.row);
    const jack = (out) => (p, pin) => h(`div.pb-pin.${out ? 'out' : 'in'}`, h('span', p.name), h(`i.pb-jack.k-${p.kind}`, { dataset: { out, pin }, title: `${p.name}: ${out ? 'output' : 'input'}, ${p.kind}`, role: 'button', 'aria-label': `${kit.title(m)} ${p.name}` }));
    // more connectors than the height holds stand in more columns
    const lines = Math.max(1, Math.floor((rows * this.row - 3 - HEAD - 4) / 13)), pinBox = (list, out) => (list.length ? h(`div.pb-pins${out ? '.out' : ''}`, { style: list.length > lines ? { display: 'grid', gridTemplateRows: `repeat(${Math.ceil(list.length / Math.ceil(list.length / lines))}, 1fr)`, gridAutoFlow: 'column', maxWidth: 'none' } : {} }, list.map(jack(out ? 1 : 0))) : null);
    const name = h('b'), p = { type: m.type, m, name, spots: null };
    p.fields = fields.map((f) => this.field(v, p, f));
    const lit = kit.light?.(m.type), box = lit && lit.kind !== 'step' ? h('span.pb-light', { title: lit.title }) : null; p.light = box;
    p.el = h('div.pb-mod', { dataset: { index: m.index, group: kit.groupOf?.(m.type) ?? 0 }, style: { width: `${COL - 6}px`, height: `${rows * this.row - 3}px` } },
      p.head = h('div.pb-head', name, box, h('small', kit.typeName(m.type))),
      h('div.pb-body', pinBox(pins.ins, 0), h('div.pb-fields', { style: { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } }, p.fields.map((f) => f.el)), pinBox(pins.outs, 1)));
    return p;
  }
  field(v, p, f) {
    const { kit } = this, marks = (n) => kit.marks(v.key, p.m, n), badge = h('em');
    const mark = () => { const list = f.params.flatMap(marks); badge.textContent = list.length > 1 ? `${list[0].text} +${list.length - 1}` : list[0]?.text || ''; badge.title = list.map((x) => x.title).join('\n'); badge.hidden = !list.length; };
    const n = f.params[0];
    if (f.kind === 'steps') {
      const cells = f.params.map((q, i) => h('i.pb-step', { dataset: { param: q }, tabindex: 0 }, h('s')));
      const el = h('div.pb-steps' + (f.max === 1 ? '.gates' : ''), { style: { gridRow: `span ${f.lines || 2}` } }, cells);
      return { f, el, show: (m) => { f.params.forEach((q, i) => { const c = cells[i], x = m.values[q]; c.classList.toggle('on', f.max === 1 && !!x); c.firstChild.style.height = f.max === 1 ? '' : `${(x / f.max) * 100}%`; c.title = `${kit.labelOf(m.type, q)}: ${kit.text(m, q)}${marks(q).map((y) => `\n${y.title}`).join('')}`; c.classList.toggle('marked', marks(q).length > 0); }); } };
    }
    if (f.kind === 'list') {
      const sel = h('select', { 'aria-label': f.label, onchange: () => this.set(v.key, p.m.index, n, Number(sel.value), null) }), el = h('label.pb-f.list', { dataset: { param: n }, title: f.label }, h('b', f.label), badge, sel); let made = '';
      return { f, el, show: (m) => { const all = f.values.map((x) => kit.textOf(m, n, x)), k = all.join('|'); if (k !== made) { made = k; clear(sel).append(...all.map((t, i) => h('option', { value: f.values[i] }, t))); } sel.value = String(f.values.includes(m.values[n]) ? m.values[n] : f.values.at(-1)); mark(); } };
    }
    if (f.kind === 'switch') {
      const text = h('span'), el = h('button.pb-f.switch', { type: 'button', dataset: { param: n }, title: f.label, onclick: () => this.set(v.key, p.m.index, n, p.m.values[n] ? 0 : 1, null) }, h('b', f.label), badge, text);
      return { f, el, show: (m) => { text.textContent = kit.text(m, n); el.classList.toggle('on', !!m.values[n]); el.setAttribute('aria-pressed', !!m.values[n]); mark(); } };
    }
    const fill = h('i'), text = h('span'), el = h('div.pb-f.bar', { dataset: { param: n }, tabindex: 0, role: 'slider', 'aria-label': f.label, 'aria-valuemin': 0, 'aria-valuemax': f.max }, fill, h('b', f.label), badge, text);
    return { f, el, show: (m) => { const x = m.values[n], t = kit.text(m, n); fill.style.width = `${(x / f.max) * 100}%`; text.textContent = t; el.title = `${f.label}: ${t}`; el.setAttribute('aria-valuenow', x); el.setAttribute('aria-valuetext', t); mark(); } };
  }
  /** The lights of the modules: `read(area, index)` gives what the device said, or null. */
  showLights(read) {
    for (const [id, p] of this.panels) {
      if (!this.kit.light?.(p.type)) continue; const [area, index] = id.split(':').map(Number), x = this.kit.lightOf(p.type, read(area, index)), key = JSON.stringify(x); if (p.lit === key) continue; p.lit = key;
      if (p.light) clear(p.light).append(...(x.bars || []).map((v) => h('i', h('s', { style: { width: `${Math.round(v * 100)}%` } }))), ...(x.lamp == null ? [] : [h(`u${x.lamp ? `.${x.lamp}` : ''}`)]));
      else for (const f of p.fields) if (f.f.kind === 'steps') f.el.childNodes.forEach((c, i) => c.classList.toggle('now', i === x.step));
    }
  }
  /** Where a connector is on the sheet. */
  spot(area, pin) {
    const p = this.panels.get(`${area}:${pin.module}`); if (!p) return null;
    if (!p.spots) { p.spots = {}; for (const j of p.el.querySelectorAll('.pb-jack')) { let x = j.offsetWidth / 2, y = j.offsetHeight / 2, e = j; while (e && e !== p.el) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } p.spots[`${j.dataset.out}:${j.dataset.pin}`] = [x, y]; } if (!p.el.offsetWidth) { const s = p.spots; p.spots = null; return s[`${pin.out ? 1 : 0}:${pin.pin}`]; } }
    const s = p.spots[`${pin.out ? 1 : 0}:${pin.pin}`]; return s && [s[0] + p.el.offsetLeft, s[1] + p.el.offsetTop];
  }
  /** The layout may have changed (styles, fonts): where the connectors are is measured again. */
  settle() { for (const p of this.panels.values()) p.spots = null; this.drawWires(); }
  static path([x1, y1], [x2, y2]) { const d = Math.hypot(x2 - x1, y2 - y1), sag = Math.min(90, 14 + d * 0.16); return `M${x1} ${y1} C${x1 + (x2 - x1) * 0.2} ${y1 + sag} ${x2 - (x2 - x1) * 0.2} ${y2 + sag} ${x2} ${y2}`; }
  drawWires() {
    for (const v of this.views) {
      const A = this.host.area(v.key), hot = this.hot?.area === v.key ? G.chainOf(A, this.hot.pin).cables : null; clear(v.wires); v.wires.classList.toggle('some-hot', !!hot?.size); const used = new Map();
      const paths = A.cables.map((c) => {
        const [a, b] = G.endsOf(c), s = this.spot(v.key, a), t = this.spot(v.key, b); if (!s || !t) return null;
        const hidden = this.kit.cableHidden?.(c.color); for (const e of [s, t]) used.set(e.join(), [e, hidden, c.color]);
        return hidden && !hot?.has(c) ? null : svg('path', { d: PatchCanvas.path(s, t), class: `c${c.color}${hot?.has(c) ? ' hot' : ''}` });
      }).filter(Boolean);
      v.wires.append(...paths, ...[...used.values()].map(([[x, y], hidden, color]) => svg('circle', { cx: x, cy: y, r: hidden ? 2.5 : 3.6, class: `c${color}${hidden ? ' hid' : ''}` })));
    }
  }
  // ---- values
  set(area, index, param, value, merge = `${area}:${index}:${param}`) { this.host.change(area, merge, (A) => { const m = G.moduleAt(A, index); if (m) m.values[param] = value; }, { area, index, param, value }); }
  /** What is under the pointer: { p (panel), m, param, jack, head }. */
  hit(ev, v) {
    const mod = ev.target.closest?.('.pb-mod'); if (!mod) return {};
    const p = this.panels.get(`${v.key}:${mod.dataset.index}`), j = ev.target.closest('.pb-jack') || ev.target.closest('.pb-pin')?.querySelector('.pb-jack'), f = ev.target.closest('[data-param]');
    return { p, m: p?.m, param: f ? Number(f.dataset.param) : null, cell: f, jack: j ? { module: p.m.index, out: Number(j.dataset.out), pin: Number(j.dataset.pin) } : null, head: !!ev.target.closest('.pb-head') };
  }
  at(ev, v) { const r = v.sheet.getBoundingClientRect(); return [(ev.clientX - r.left) / this.zoom, (ev.clientY - r.top) / this.zoom]; }
  over(ev, v) { if (this.drag) return; const j = ev.target.closest?.('.pb-jack') ? this.hit(ev, v).jack : null, k = j ? `${v.key}:${G.pinKey(j)}` : ''; if (k === (this.hotKey || '')) return; this.hotKey = k; this.hot = j ? { area: v.key, pin: j } : null; this.drawWires(); }
  /** Follows the pointer until it is let go; scrolls near the edges. */
  track(ev, v, onMove, onEnd) {
    this.drag = true; let last = ev; const id = ev.pointerId, near = 28;
    const move = (e) => { if (e.pointerId !== id) return; last = e; onMove(e); };
    const timer = v && setInterval(() => { const r = v.scroll.getBoundingClientRect(), dx = last.clientX < r.left + near ? -14 : last.clientX > r.right - near ? 14 : 0, dy = last.clientY < r.top + near ? -14 : last.clientY > r.bottom - near ? 14 : 0; if ((dx || dy) && last !== ev) { v.scroll.scrollBy(dx, dy); onMove(last); } }, 40);
    const end = (e) => { if (e.type !== 'keydown' && e.pointerId !== id) return; if (e.type === 'keydown') { if (e.key !== 'Escape') return; e.preventDefault(); } clearInterval(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', end, true); this.drag = false; onEnd(e, e.type === 'pointerup'); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('keydown', end, true);
  }
  down(ev, v) {
    if (ev.button) return; const { m, param, cell, jack, head } = this.hit(ev, v);
    if (jack) { ev.preventDefault(); this.wire(ev, v, jack); return; }
    if (param != null && cell.matches('.bar')) { this.select(v, m.index, ev, true); this.turn(ev, v, m, param, cell); return; }
    if (param != null && cell.matches('.pb-step')) { this.select(v, m.index, ev, true); this.steps(ev, v, m, cell.parentElement); return; }
    if (param != null) { this.select(v, m.index, ev, true); return; }
    v.scroll.focus({ preventScroll: true });
    if (m) { this.select(v, m.index, ev); if (this.sel.modules.has(m.index)) this.moveBy(ev, v, head); return; }
    this.box(ev, v);
  }
  turn(ev, v, m, param, cell) {
    ev.preventDefault(); cell.focus({ preventScroll: true }); const max = this.panels.get(`${v.key}:${m.index}`).fields.find((f) => f.f.params.includes(param)).f.max; let x = ev.clientX, y = ev.clientY, at = m.values[param];
    this.track(ev, null, (e) => { at = clamp(at + (((e.clientX - x) + (y - e.clientY)) / (e.shiftKey ? 8 : 1)) * (max / 170), 0, max); x = e.clientX; y = e.clientY; const now = Math.round(at); if (now !== G.moduleAt(this.host.area(v.key), m.index)?.values[param]) this.set(v.key, m.index, param, now); }, () => {});
  }
  /** Draws across a row of steps: gates take the first one's new state, bars the pointer's height. */
  steps(ev, v, m, row) {
    ev.preventDefault(); const f = this.panels.get(`${v.key}:${m.index}`).fields.find((x) => x.el === row).f, gate = f.max === 1 ? (m.values[Number(ev.target.closest('.pb-step').dataset.param)] ? 0 : 1) : null;
    const put = (e) => { const cells = [...row.children], c = cells.find((x) => { const r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right + 1; }); if (!c) return; const r = c.getBoundingClientRect(), n = Number(c.dataset.param), x = gate ?? Math.round(clamp((r.bottom - e.clientY) / r.height, 0, 1) * f.max); if (G.moduleAt(this.host.area(v.key), m.index)?.values[n] !== x) this.set(v.key, m.index, n, x, `${v.key}:${m.index}:steps`); };
    put(ev); this.track(ev, null, put, () => {});
  }
  type(ev, v) {
    const { m, param, cell } = this.hit(ev, v); if (param == null || !cell.matches('.bar, .pb-step')) { if (m && this.hit(ev, v).head) this.host.menu(ev, { rename: true, area: v.key, m }); return; }
    ev.preventDefault(); const f = this.panels.get(`${v.key}:${m.index}`).fields.find((x) => x.f.params.includes(param)).f; if (f.max === 1) return;
    const inp = h('input.pb-type', { type: 'text', value: this.kit.text(m, param) }), r = cell.getBoundingClientRect(); Object.assign(inp.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(64, r.width)}px`, height: `${Math.max(20, r.height)}px` });
    let done = false; const end = (take) => { if (done) return; done = true; inp.remove(); if (!take) return; const x = this.kit.parse?.(m, param, inp.value) ?? parseShown(inp.value, { min: 0, max: f.max, format: (y) => this.kit.textOf(m, param, y), current: m.values[param] }); if (x == null) this.host.say('This value is not in the list.'); else this.set(v.key, m.index, param, x, null); cell.focus?.(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }); inp.addEventListener('blur', () => end(true)); document.body.append(inp); inp.focus(); inp.select();
  }
  // ---- cables
  wire(ev, v, pin) {
    const A = this.host.area(v.key), ok = new Map(); for (const [id, p] of this.panels) if (id.startsWith(`${v.key}:`)) for (const j of p.el.querySelectorAll('.pb-jack')) { const to = { module: p.m.index, out: Number(j.dataset.out), pin: Number(j.dataset.pin) }, no = G.whyNot(A, pin, to); ok.set(j, { to, no }); j.classList.toggle('ok', !no); }
    const from = this.spot(v.key, pin), line = svg('path', { class: 'draft' }); v.wires.append(line); v.sheet.classList.add('wiring'); let over = null, moved = false;
    const find = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pb-pin, .pb-jack'); return el ? ok.get(el.matches('.pb-jack') ? el : el.querySelector('.pb-jack')) : null; };
    this.track(ev, v, (e) => { if (Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 4) moved = true; over = find(e); const end = over && !over.no ? this.spot(v.key, over.to) : this.at(e, v); line.setAttribute('d', PatchCanvas.path(from, end)); line.classList.toggle('good', !!over && !over.no); }, (e, dropped) => {
      line.remove(); v.sheet.classList.remove('wiring'); for (const j of ok.keys()) j.classList.remove('ok');
      if (!dropped) return; if (!moved) { this.hotKey = null; this.host.menu(ev, { area: v.key, pin }); return; }
      if (!over) return; if (over.no) { this.host.say(over.no); return; } this.host.change(v.key, null, (B) => G.connect(B, pin, over.to, this.kit));
    });
  }
  // ---- modules
  select(v, index, ev, quiet) {
    const s = this.sel, more = ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey); if (s.area !== v.key) { s.area = v.key; s.modules.clear(); }
    if (index == null) s.modules.clear(); else if (more && !quiet) { if (s.modules.has(index)) s.modules.delete(index); else s.modules.add(index); } else if (!s.modules.has(index)) { s.modules.clear(); s.modules.add(index); }
    this.showSelection();
  }
  setSelection(area, indexes) { this.sel = { area, modules: new Set(indexes) }; this.showSelection(); }
  showSelection() { for (const [id, p] of this.panels) p.el.classList.toggle('on', id === `${this.sel.area}:${p.m.index}` && this.sel.modules.has(p.m.index)); this.host.selected(this.sel); }
  moveBy(ev, v) {
    const ghosts = [...this.sel.modules].map((i) => this.panels.get(`${v.key}:${i}`)?.el).filter(Boolean), [x0, y0] = this.at(ev, v); let dx = 0, dy = 0;
    this.track(ev, v, (e) => { const [x, y] = this.at(e, v); dx = Math.round((x - x0) / COL); dy = Math.round((y - y0) / this.row); for (const g of ghosts) { g.style.transform = `translate(${x - x0}px, ${y - y0}px)`; g.classList.add('moving'); } }, (e, dropped) => {
      for (const g of ghosts) { g.style.transform = ''; g.classList.remove('moving'); } if (dropped && (dx || dy)) this.host.change(v.key, null, (A) => G.move(A, this.sel.modules, dx, dy, this.kit));
    });
  }
  box(ev, v) {
    const [x0, y0] = this.at(ev, v), el = h('div.pb-box'), was = ev.ctrlKey || ev.shiftKey ? new Set(this.sel.modules) : new Set(); v.sheet.append(el);
    this.track(ev, v, (e) => { const [x, y] = this.at(e, v), l = Math.min(x, x0), t = Math.min(y, y0), w = Math.abs(x - x0), q = Math.abs(y - y0); Object.assign(el.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${q}px` });
      this.sel = { area: v.key, modules: new Set([...was, ...this.host.area(v.key).modules.filter((m) => m.x * COL < l + w && (m.x + 1) * COL > l && m.y * this.row < t + q && (m.y + this.kit.rows(m.type)) * this.row > t).map((m) => m.index)]) }; this.showSelection(); }, () => el.remove());
    this.select(v, null);
  }
  /** Drags a new module out of a list onto the sheet; without a drag it goes where there is room. */
  place(ev, type) {
    const ghost = h('div.pb-ghost', { style: { width: `${COL * this.zoom}px`, height: `${this.kit.rows(type) * this.row * this.zoom}px` } }, this.kit.typeName(type)); let moved = false;
    this.track(ev, null, (e) => { if (!moved && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 5) { moved = true; document.body.append(ghost); } ghost.style.left = `${e.clientX - 20}px`; ghost.style.top = `${e.clientY - 8}px`; }, (e, dropped) => {
      ghost.remove(); if (!dropped) return; if (!moved) { this.addHere(type); return; }
      const v = this.views.find((w) => { const r = w.scroll.getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; }); if (!v) return;
      const [x, y] = this.at(e, v); this.host.add(v.key, type, clamp(Math.floor((x - 20) / COL + 0.2), 0, this.kit.columns - 1), Math.max(0, Math.round((y - 8) / this.row)));
    });
  }
  /** Below the chosen module, or at the top of what is in sight. */
  addHere(type, key = this.sel.area ?? this.views[0].key) {
    const v = this.view(key), A = this.host.area(key), last = A.modules.filter((m) => this.sel.modules.has(m.index)).at(-1), x = last ? last.x : Math.floor(v.scroll.scrollLeft / this.zoom / COL + 0.3), y = last ? last.y + this.kit.rows(last.type) : Math.floor(v.scroll.scrollTop / this.zoom / this.row);
    this.host.add(key, type, x, G.gapAt(A, type, x, y, this.kit));
  }
  context(ev, v) { ev.preventDefault(); const { m, param, jack } = this.hit(ev, v); if (m && !this.sel.modules.has(m.index)) this.select(v, m.index, null); const [x, y] = this.at(ev, v); this.host.menu(ev, { area: v.key, m, param, pin: jack, x: Math.floor(x / COL), y: Math.floor(y / this.row) }); }
  key(ev, v) {
    const f = ev.target.closest?.('[data-param]'), step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[ev.key];
    if (f && step && !f.matches('select, .list')) { const { m, param } = this.hit(ev, v), max = this.panels.get(`${v.key}:${m.index}`).fields.find((x) => x.f.params.includes(param)).f.max; ev.preventDefault(); this.set(v.key, m.index, param, clamp(m.values[param] + step * (ev.shiftKey ? 10 : 1), 0, max)); return; }
    if (f && ev.key === 'Enter' && f.matches('.bar, .pb-step')) { ev.preventDefault(); this.type(ev, v); return; }
    if (this.host.key?.(ev, v.key)) { ev.preventDefault(); return; }
    if (step && Math.abs(step) === 1 && this.sel.modules.size && this.sel.area === v.key) { ev.preventDefault(); const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key]; this.host.change(v.key, 'nudge', (A) => G.move(A, this.sel.modules, ...d, this.kit)); }
  }
  // ---- the sheet
  setZoom(z, ev) { z = clamp(Math.round(z * 20) / 20, 0.3, 2); const v = this.views[0], old = this.zoom; if (z === old) return; const keep = this.views.map((w) => { const r = w.scroll.getBoundingClientRect(), px = ev ? ev.clientX - r.left : 0, py = ev ? ev.clientY - r.top : 0; return [(w.scroll.scrollLeft + px) / old, (w.scroll.scrollTop + py) / old, px, py]; }); this.zoom = z; this.views.forEach((w, i) => { this.sized(w); w.scroll.scrollLeft = keep[i][0] * z - keep[i][2]; w.scroll.scrollTop = keep[i][1] * z - keep[i][3]; }); this.host.zoomed?.(z); return v; }
  split(ev) { ev.preventDefault(); const [a] = this.views, r = this.el.getBoundingClientRect(); this.track(ev, null, (e) => { a.el.style.flex = `0 0 ${clamp(((e.clientY - r.top) / r.height) * 100, 12, 85)}%`; }, () => {}); }
  /** Brings a module into sight. */
  reveal(area, index) { const p = this.panels.get(`${area}:${index}`); if (p) this.view(area).scroll.scrollTo({ left: Math.max(0, p.el.offsetLeft * this.zoom - 60), top: Math.max(0, p.el.offsetTop * this.zoom - 60), behavior: 'smooth' }); }
}
