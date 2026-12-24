// The fixed patch panel: an instrument whose modules stand where they stand (a semi-modular one), with their jacks and
// the cords between them. The sister of the patchbay (canvas.js) for instruments without free modules: no grid, no
// module list, one cord per input. It shares the patchbay's cable look (css/patchbay.css .pb-wires) and knows nothing
// of a device: the kit says what modules and jacks there are, every change goes through the host.
//
//   kit    { label, rows: [{ jacks: 'bottom' | 'top' | null, modules: [{ id, title, ins: [jack], outs: [jack] }] }] }
//          jack: { id, name, full? }: ids are unique over the panel; full: the name said alone ("KYBD CV OUT"), else
//          the module's title and the jack's name. A row's jacks stand along its bottom or its top edge: two rows whose
//          jacks face each other leave a field between them where the cords run, clear of the controls.
//   host   { body(module, el)                   fills a module's controls (el: its body), once
//            cords()   -> [{ from, to, color }]  from: an output's id, to: an input's id; one cord per input at most
//            normals() -> [{ from, to }]         connections inside the instrument that hold while the input has no cord
//            plug(from, to)                      a cord into input `to` (it takes the place of the one there)
//            unplug(to), move(to, to2)           a cord out, or its plug into another input
//            menu(ev, jack)                      a click on a plugged input, or the context menu of a jack
//            say(text) }                         a line for the person (also read by screen readers)
//          After a change the host calls refresh().
import { h, svg, clear } from '../dom.js';
import { addStyles } from './canvas.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] || '');

export function addPanelStyles() {
  if (typeof document === 'undefined' || !document.head) return null; addStyles(); const old = document.getElementById('patchpanel-css'); if (old) return old;
  const link = document.createElement('link'); link.id = 'patchpanel-css'; link.rel = 'stylesheet'; link.href = new URL('../../../../css/patchpanel.css', import.meta.url).href; link.addEventListener('load', () => { link.done = true; }); document.head.append(link); return link;
}

/**
 * What a cord from jack a to jack b would do, or why it cannot be: { plug: [from, to] } | { move: [to, to2] } | { no: text }.
 * cordAt(id): the cord in an input, if any.
 */
export function joinOf(a, b, cordAt) {
  if (a.id === b.id) return { no: '' };
  if (a.out && b.out) return { no: 'Connect an output to an input.' };
  if (a.out) return { plug: [a.id, b.id] };
  if (b.out) return { plug: [b.id, a.id] };
  return cordAt(a.id) ? { move: [a.id, b.id] } : { no: 'This input has no cord to move. Connect it to an output.' };
}

/**
 * The line of a cord between two points. da, db: the way the cord leaves each jack (1: downwards, -1: upwards, 0: an
 * open end at the pointer). Two jacks on the same edge give an arc into the field, jacks that face each other an S.
 * lane (-1 .. 1) moves the level part of an S up or down, so that cords that cross the field do not lie on each other.
 */
export function cordPath([x1, y1], [x2, y2], da = 1, db = 1, lane = 0) {
  const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1), k = da === db ? Math.min(70, 16 + dx * 0.2) : Math.max(16, Math.min(60, dy * 0.55));
  const r = (n) => Math.round(n * 10) / 10, ka = da === db || !db ? k : k * (1 + 0.6 * lane), kb = da === db ? k : k * (1 - 0.6 * lane);
  return `M${r(x1)} ${r(y1)} C${r(x1)} ${r(y1 + da * ka)} ${r(x2)} ${r(y2 + db * kb)} ${r(x2)} ${r(y2)}`;
}

export class PatchPanel {
  constructor(kit, host) {
    const css = addPanelStyles(); if (css && !css.done) css.addEventListener?.('load', () => this.settle(), { once: true });
    this.kit = kit; this.host = host; this.zoom = 1; this.jacks = new Map(); this.hot = null; this.carry = null; this.cordsShown = 'show'; this.normalsShown = true;
    this.wires = svg('svg', { class: 'pb-wires pp-wires', 'aria-hidden': 'true' });
    this.sheet = h('div.pp-sheet', kit.rows.map((row) => h(`div.pp-row${row.jacks ? `.${row.jacks}` : ''}`, row.modules.map((m) => this.build(row, m)))), this.wires);
    this.sizer = h('div.pp-sizer', this.sheet);
    this.el = h('div.pp', { role: 'group', 'aria-label': kit.label || 'Modules' }, this.sizer);
    this.order = [...this.jacks.values()]; this.order.forEach((x, i) => { x.el.tabIndex = i ? -1 : 0; }); // one tab stop; the arrow keys move between the jacks
    const jackOf = (ev) => this.jacks.get(ev.target?.closest?.('.pp-jack')?.dataset.jack) || null;
    this.sheet.addEventListener('pointerdown', (ev) => { const j = jackOf(ev); if (j) this.down(ev, j); else if (this.carry && !ev.button) this.cancel(); });
    this.sheet.addEventListener('pointermove', (ev) => { if (this.carry && !this.dragging) this.draft(this.at(ev), jackOf(ev)); });
    this.sheet.addEventListener('pointerover', (ev) => { if (!this.dragging) this.point(jackOf(ev)); });
    this.sheet.addEventListener('pointerleave', () => { if (!this.dragging) this.point(null); });
    this.sheet.addEventListener('focusin', (ev) => { const j = jackOf(ev); if (j) this.focused(j); });
    this.sheet.addEventListener('focusout', (ev) => { if (jackOf(ev)) this.point(null); });
    this.sheet.addEventListener('keydown', (ev) => { const j = jackOf(ev); if (j) this.key(ev, j); else if (ev.key === 'Escape' && this.carry) this.cancel(); });
    this.sheet.addEventListener('contextmenu', (ev) => { const j = jackOf(ev); if (!j) return; ev.preventDefault(); this.cancel(); this.host.menu?.(ev, j); });
    this.el.addEventListener('wheel', (ev) => { if (!ev.ctrlKey) return; ev.preventDefault(); this.setZoom(Math.round(this.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1) * 20) / 20, true); }, { passive: false });
  }
  build(row, m) {
    const dir = row.jacks === 'top' ? -1 : 1;
    const jack = (out) => (j) => {
      const el = h(`button.pp-jack.${out ? 'out' : 'in'}`, { type: 'button', dataset: { jack: j.id } }, h('i.pp-socket'), h('span', j.name));
      this.jacks.set(j.id, { ...j, out, module: m, el, dir, full: j.full || `${m.title} ${j.name}`, at: null }); return el;
    };
    const strip = row.jacks ? h(`div.pp-jacks.${row.jacks}`, h('div.pp-ins', (m.ins || []).map(jack(false))), h('div.pp-outs', (m.outs || []).map(jack(true)))) : null;
    const body = h('div.pp-body'); this.host.body?.(m, body);
    const head = h('h3.pp-head', m.title);
    return h('section.pp-mod', { dataset: { id: m.id }, 'aria-label': m.title }, row.jacks === 'top' ? [strip, head, body] : [head, body, strip]);
  }
  // ---- the patch
  cordAt(id) { return this.host.cords().find((c) => c.to === id) || null; }
  /** Normalled connections that hold now: those into an input without a cord. */
  normals() { const taken = new Set(this.host.cords().map((c) => c.to)); return (this.host.normals?.() || []).filter((n) => !taken.has(n.to)); }
  name(id) { return this.jacks.get(id)?.full ?? String(id); }
  /** One sentence on a jack: its cords and what it gets without one. */
  describe(j) {
    if (j.out) {
      const to = this.host.cords().filter((c) => c.from === j.id).map((c) => this.name(c.to)), inside = this.normals().filter((n) => n.from === j.id).map((n) => this.name(n.to));
      return `${j.full}: ${to.length ? `cord to ${list(to)}` : 'no cord'}.${inside.length ? ` Internal connection to ${list(inside)}.` : ''}`;
    }
    const c = this.cordAt(j.id), n = this.normals().find((x) => x.to === j.id);
    return c ? `${j.full}: cord from ${this.name(c.from)}.` : `${j.full}: no cord.${n ? ` Internal connection from ${this.name(n.from)}.` : ''}`;
  }
  // ---- drawing
  /** Brings the cords and the jacks up to date with the patch. */
  refresh() {
    const cords = this.host.cords(), ins = new Map(cords.map((c) => [c.to, c])), outs = new Set(cords.map((c) => c.from)), inner = new Set(this.normals().flatMap((n) => [n.to, n.from]));
    for (const j of this.jacks.values()) {
      const on = j.out ? outs.has(j.id) : ins.has(j.id), text = this.describe(j);
      j.el.classList.toggle('plugged', on); j.el.classList.toggle('inner', !on && inner.has(j.id));
      j.el.title = text; j.el.setAttribute('aria-label', text);
    }
    this.drawWires();
  }
  /** Where a jack's socket is on the sheet (not scaled). */
  spot(id) {
    const j = this.jacks.get(id); if (!j) return null; if (j.at) return j.at;
    const s = j.el.firstChild; let x = (s.offsetWidth || 0) / 2, y = (s.offsetHeight || 0) / 2, e = s;
    while (e && e !== this.sheet) { x += e.offsetLeft || 0; y += e.offsetTop || 0; e = e.offsetParent; }
    if (this.sheet.offsetWidth) j.at = [x, y];
    return [x, y];
  }
  /** The layout may have changed (styles, fonts, the window): the sockets are measured again. */
  settle() { for (const j of this.jacks.values()) j.at = null; this.sized(); this.drawWires(); }
  drawWires() {
    const hot = this.hot, isHot = (c) => !!hot && (c.from === hot || c.to === hot), lit = new Set(), leaving = this.carry && !this.carry.from.out ? this.carry.from.id : null;
    const line = (c, cls, r) => {
      const a = this.spot(c.from), b = this.spot(c.to), ja = this.jacks.get(c.from), jb = this.jacks.get(c.to); if (!a || !b) return;
      if (isHot(c)) { lit.add(c.from); lit.add(c.to); }
      const k = `${cls}${isHot(c) ? ' hot' : ''}${c.to === leaving ? ' leaving' : ''}`;
      paths.push(svg('path', { d: cordPath(a, b, ja.dir, jb.dir, ((this.order.indexOf(jb) * 3) % 5 - 2) / 2), class: k })); if (r) for (const [x, y] of [a, b]) plugs.push(svg('circle', { cx: x, cy: y, r, class: k }));
    };
    const paths = [], plugs = []; // the lines first, the plugs over them
    for (const n of this.normals()) if (this.normalsShown || isHot(n)) line(n, 'inner', 0);
    for (const c of this.host.cords()) if (this.cordsShown !== 'hide' || isHot(c) || c.to === leaving) line(c, `q${c.color ?? 0}`, 4.5);
    clear(this.wires).append(...paths, ...plugs);
    if (this.line) this.wires.append(this.line);
    this.wires.classList.toggle('some-hot', lit.size > 0); this.wires.classList.toggle('dim', this.cordsShown === 'dim');
    for (const j of this.jacks.values()) j.el.classList.toggle('lit', lit.has(j.id) && j.id !== hot);
  }
  /** Cords: 'show', 'dim' (faint, so that what is under them reads) or 'hide'; the cords of the jack pointed at always show. */
  showCords(mode) { this.cordsShown = mode; this.drawWires(); }
  showNormals(on) { this.normalsShown = !!on; this.drawWires(); }
  // ---- pointing
  point(j, quiet = false) { const id = j?.id || null; if (id === this.hot) return; this.hot = id; this.drawWires(); if (j && !this.carry && !quiet) this.host.say?.(this.describe(j)); }
  focused(j) { for (const x of this.order) x.el.tabIndex = x === j ? 0 : -1; this.point(j); if (this.carry) this.draft(this.spot(j.id), j); }
  at(ev) { const r = this.sheet.getBoundingClientRect(); return [(ev.clientX - r.left) / this.zoom, (ev.clientY - r.top) / this.zoom]; }
  jackAt(ev) { return this.jacks.get(document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.pp-jack')?.dataset.jack) || null; }
  // ---- cords
  /** A cord is in the hand: from jack j (a plugged input gives the plug of its cord). */
  begin(j) {
    this.cancel(); this.carry = { from: j }; this.sheet.classList.add('wiring'); j.el.classList.add('from');
    for (const x of this.jacks.values()) { x.el.classList.toggle('ok', x !== j && !joinOf(j, x, (id) => this.cordAt(id)).no); x.el.removeAttribute('title'); } // no tooltip of before the change over the jacks
    this.line = svg('path', { class: 'draft' }); this.carry.over = undefined; this.draft(this.spot(j.id), null); this.drawWires();
  }
  hint(over) {
    const { from } = this.carry, cord = !from.out && this.cordAt(from.id);
    if (over && over !== from) { const x = joinOf(from, over, (id) => this.cordAt(id)); return x.no || (x.move ? `Move the cord to ${over.full}.` : `Connect ${this.name(x.plug[0])} to ${this.name(x.plug[1])}.${this.cordAt(x.plug[1]) && x.plug[1] !== from.id ? ' This replaces the cord there.' : ''}`); }
    return `${from.full}: select ${from.out ? 'an input' : cord ? 'another input, or an output' : 'an output'}. Esc cancels.`;
  }
  draft(to, over) {
    if (!this.carry || !this.line) return; const { from } = this.carry, good = !!over && over.el.classList.contains('ok');
    if ((over || null) !== this.carry.over) { this.carry.over = over || null; this.host.say?.(this.hint(over)); }
    this.line.setAttribute('d', cordPath(this.spot(from.id), good ? this.spot(over.id) : to, from.dir, good ? over.dir : 0)); this.line.setAttribute('class', `draft${good ? ' good' : ''}`);
  }
  cancel() {
    if (!this.carry) return; this.carry.from.el.classList.remove('from'); this.carry = null; this.line?.remove?.(); this.line = null; this.sheet.classList.remove('wiring');
    for (const x of this.jacks.values()) { x.el.classList.remove('ok'); x.el.title = x.el.getAttribute('aria-label') || ''; } this.drawWires();
  }
  /** The cord in the hand goes into jack j. */
  drop(j) {
    const { from } = this.carry, x = joinOf(from, j, (id) => this.cordAt(id)); this.cancel();
    if (x.no) { this.host.say?.(x.no); return false; }
    if (x.move) this.host.move(...x.move); else this.host.plug(...x.plug);
    return true;
  }
  down(ev, j) {
    if (ev.button) return; ev.preventDefault(); j.el.focus?.({ preventScroll: true });
    if (this.carry) { if (this.carry.from === j) this.cancel(); else this.drop(j); return; } // the second click of two
    const plugged = !j.out && !!this.cordAt(j.id), start = this.at(ev); let moved = false, over = null;
    this.begin(j); this.dragging = true;
    this.track(ev, (e) => { if (Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 4) moved = true; over = this.jackAt(e); this.draft(this.at(e), over); }, (e, dropped) => {
      this.dragging = false; const under = e.type === 'keydown' ? null : this.jackAt(e);
      if (!dropped) { this.cancel(); this.point(under, true); return; }
      if (!moved) { if (plugged) { this.cancel(); this.host.menu?.(ev, j); } return; } // a click: the cord stays in the hand, or the menu of a cord
      if (over && over !== j) { this.drop(over); this.point(under, true); return; }
      const [x, y] = this.at(e), far = Math.hypot(x - start[0], y - start[1]) > 28; this.cancel();
      this.point(under, true); if (plugged && far && !over) this.host.unplug(j.id); // pulled out
    });
  }
  /** Follows the pointer until it is let go (Esc: given up). */
  track(ev, onMove, onEnd) {
    const id = ev.pointerId, move = (e) => { if (e.pointerId === id) onMove(e); };
    const end = (e) => { if (e.type === 'keydown') { if (e.key !== 'Escape') return; e.preventDefault(); } else if (e.pointerId !== id) return; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', end, true); onEnd(e, e.type === 'pointerup'); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('keydown', end, true);
  }
  key(ev, j) {
    const i = this.order.indexOf(j), go = (x) => { if (x) { ev.preventDefault(); x.el.focus(); } };
    if (ev.key === 'ArrowRight') go(this.order[i + 1]); else if (ev.key === 'ArrowLeft') go(this.order[i - 1]);
    else if (ev.key === 'Home') go(this.order[0]); else if (ev.key === 'End') go(this.order.at(-1));
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { // the nearest jack of the row below or above
      const [x, y] = this.spot(j.id), down = ev.key === 'ArrowDown', others = this.order.map((o) => [o, this.spot(o.id)]).filter(([, s]) => (down ? s[1] > y + 4 : s[1] < y - 4));
      const near = Math.min(...others.map(([, s]) => Math.abs(s[1] - y))); go(others.filter(([, s]) => Math.abs(s[1] - y) < near + 4).sort((a, b) => Math.abs(a[1][0] - x) - Math.abs(b[1][0] - x))[0]?.[0]);
    } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (!this.carry) this.begin(j); else if (this.carry.from === j) this.cancel(); else this.drop(j); }
    else if (ev.key === 'Escape') { if (this.carry) { ev.preventDefault(); this.cancel(); this.host.say?.('Cancelled.'); } }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { if (!j.out && this.cordAt(j.id)) { ev.preventDefault(); this.cancel(); this.host.unplug(j.id); } }
  }
  // ---- the sheet
  get size() { return [this.sheet.offsetWidth || 0, this.sheet.offsetHeight || 0]; }
  sized() { const [w, t] = this.size; this.sheet.style.transform = this.zoom === 1 ? '' : `scale(${this.zoom})`; if (w) Object.assign(this.sizer.style, { width: `${Math.ceil(w * this.zoom)}px`, height: `${Math.ceil(t * this.zoom)}px` }); }
  /** by: the person chose it (true), or the page fitted the sheet. */
  setZoom(z, by = false) { z = clamp(Math.round(z * 100) / 100, 0.5, 2); if (z === this.zoom) return z; this.zoom = z; this.sized(); this.host.zoomed?.(z, by); return z; }
  /** The zoom at which the whole width shows in `room` px (not above 1, not below `least`). */
  fit(room, least = 0.8) { const [w] = this.size; if (!w || !room) return this.zoom; return this.setZoom(Math.floor(clamp(room / w, least, 1) * 100) / 100); }
  destroy() { this.cancel(); }
}
