// SYSTEM-100 PLUG-OUT: the Modules page. The modules of the instrument with the patch's values (the editor's own
// parameters, set and sent as the Patch page does: g.setParam) and the cords between the jacks, on the shared fixed
// patch panel (core/ui/patchbay/panel.js). A cord is one value of the patch (the input's ROUTING value); its colour a
// nibble of CABLE COLOR A / B (roland-system8-system100-kit.js).
import { h, clear, toast, contextMenu, shortNote } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { fader, knob, selectField, numberField, switchField, offOnPair } from '../../core/ui/controls.js';
import { readParam, paramRange, formatParam, parseParam, paramScale, controlKind, listOptions } from '../../core/model/memmap.js';
import { PatchPanel } from '../../core/ui/patchbay/panel.js';
import { loadObject, canFetch } from '../generic/objects.js';
import { history } from '../generic/history.js';
import * as K from './roland-system8-system100-kit.js';

const HELP = 'Drag from an output to an input to add a cord, or the other way. A cord takes the place of the input\'s internal connection (dotted line). Click a plugged input to select the colour of its cord, or to remove the cord. Drag its plug to another input to move the cord, or away from the jacks to pull it out. Without a drag: click one jack, then the other. Keyboard: the arrow keys move between the jacks, Enter takes a cord and connects it, Delete removes it, Esc cancels. Every change goes at once to the temporary patch.';
const states = new WeakMap(); // per editor: what stays when the page is left (undo, zoom, what is shown)
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

export function modulesPage(root, g, def) {
  const obj = def.objects[0], P = new Map(obj.params.map((p) => [p.key, p]));
  const data = () => (g.objectData[obj.key] ??= obj.init());
  if (!states.has(g)) states.set(g, { hist: history(), last: null, auto: true, zoom: 1, cords: 'show', inner: true });
  const st = states.get(g), H = st.hist; if (!same(st.last, data())) H.reset(data()); // changed elsewhere: a new start
  const shown = new Map(), offs = []; let alive = true, initData = null, pop = null;
  const keys = [...K.CONTROL_KEYS, ...K.INPUTS.map((x) => x.key), ...K.COLOR_KEYS].filter((k) => P.has(k));

  // ---- values
  /** Sets values as one step for Undo: [[parameter, value], ...]; each is sent as its own message. */
  function edit(changes, merge = null) {
    const d = data(), real = changes.filter(([p, v]) => readParam(d, p) !== v); if (!real.length) return false;
    H.mark(d, merge, performance.now()); for (const [p, v] of real) g.setParam(obj, p, v);
    st.last = Uint8Array.from(d); return true;
  }
  function step(back) {
    const x = back ? H.undo(data()) : H.redo(data()); if (!x) return;
    for (const k of keys) { const p = P.get(k), v = readParam(x, p); if (readParam(data(), p) !== v) g.setParam(obj, p, v); }
    st.last = Uint8Array.from(data()); redraw(); say(back ? 'Undone.' : 'Done again.');
  }
  function control(key, label, m, dial = false) {
    const p = P.get(key); if (!p) return null;
    const value = readParam(data(), p), text = label || p.label, title = `${m.title}: ${p.label}`, kind = controlKind(p), change = (v) => { if (edit([[p, v]], key)) { shown.get(key).v = v; bar(); } };
    const pair = kind === 'select' && !p.control ? offOnPair(listOptions(p)) : null; let el;
    if (pair) el = switchField({ label: text, value, options: pair, title, onChange: change });
    else if (kind === 'select') { el = selectField({ label: text, value, options: listOptions(p).map(([v, l]) => ({ value: v, label: l })), onChange: change }); el.title = title; el.querySelector?.('select')?.setAttribute('aria-label', title); }
    else if (kind === 'number') { const { min, max } = paramRange(p); el = numberField({ label: text, value, min, max, onChange: change }); el.title = title; }
    else {
      const { min, max } = paramRange(p);
      el = (dial ? knob : fader)({ label: text, value, min, max, title, format: (v) => formatParam(p, v), parse: (t, cur) => parseParam(p, t, cur), scale: paramScale(p), onChange: change,
        reset: () => { try { return readParam((initData ??= obj.init()), p); } catch { return null; } } });
      el.querySelector?.('[role=slider]')?.setAttribute('aria-label', title);
    }
    // right-click: "Map to a MIDI input..." as on the Patch page
    el.addEventListener('contextmenu', (ev) => {
      const shell = g.host?.shell; if (typeof shell?.mapControl !== 'function' || (shell.canMapControls && !shell.canMapControls())) return;
      ev.preventDefault(); contextMenu(ev, [{ label: 'Map to a MIDI input...', title: `Move a control on your MIDI controller to change ${p.label}`, run: () => Promise.resolve(shell.mapControl(g, obj, p)).catch((err) => g.error(err, 'Map to a MIDI input')) }]);
    });
    shown.set(key, { p, el, v: value }); return el;
  }

  // ---- cords
  const cords = () => K.cordsOf(data(), P), cordIn = (id) => cords().find((c) => c.to === id) || null;
  const pOf = (id) => P.get(K.inputOf(id).key), name = (id) => panel.name(id);
  const after = (text) => { panel.refresh(); list(); bar(); say(text); };
  function plug(from, to) { if (edit([[pOf(to), K.valueOf(from)]])) after(`${name(from)} connected to ${name(to)}.`); }
  function unplug(...ids) { if (edit(ids.map((id) => [pOf(id), 0]))) after(ids.length > 1 ? `${ids.length} cords removed.` : `Cord removed from ${name(ids[0])}.`); }
  /** The plug of a cord into another input: the cord keeps its colour. */
  function move(to, to2) {
    const c = cordIn(to); if (!c) return; const d = Uint8Array.from(data()), a = K.inputOf(to), b = K.inputOf(to2), col = K.colorEdit(d, P, b.n, c.color);
    if (edit([[pOf(to2), K.valueOf(c.from)], [pOf(to), 0], [P.get(col.key), col.value]])) after(`Cord moved from ${name(a.id)} to ${name(b.id)}.`);
  }
  function colour(id, c) { const x = K.colorEdit(data(), P, K.inputOf(id).n, c); if (edit([[P.get(x.key), x.value]])) after(`${name(id)}: ${K.COLORS[c].toLowerCase()} cord.`); }
  const closePop = () => { pop?.close(); pop = null; };
  /** The choice of a cord's colour, and its removal, beside element `at`. */
  function cordBox(id, at) {
    closePop(); const c = cordIn(id); if (!c) return;
    const sw = K.COLORS.map((n, i) => h(`button.pp-sw.q${i}${i === c.color ? '.on' : ''}`, { type: 'button', title: n, 'aria-label': n, 'aria-pressed': i === c.color, onclick: () => { colour(id, i); sw.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', k === i); }); } }));
    const box = h('div.pp-pop', { role: 'dialog', 'aria-label': `Cord into ${name(id)}` }, h('b', `${name(c.from)} to ${name(id)}`), h('div', 'Cord colour'), h('div.pp-sws', sw),
      h('button.btn.small', { type: 'button', onclick: () => { closePop(); unplug(id); } }, 'Remove the cord'));
    const r = at.getBoundingClientRect?.() || { left: 0, top: 0, bottom: 0, width: 0 }, W = globalThis.innerWidth || 1200, T = globalThis.innerHeight || 800; document.body.append(box);
    const w = box.offsetWidth || 200, t = box.offsetHeight || 150, below = r.bottom + 6 + t < T;
    Object.assign(box.style, { left: `${Math.max(8, Math.min(W - w - 8, r.left + r.width / 2 - w / 2))}px`, top: `${below ? r.bottom + 6 : Math.max(8, r.top - t - 6)}px` });
    const out = (ev) => { if (!box.contains(ev.target)) closePop(); }, esc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); closePop(); at.focus?.(); } };
    setTimeout(() => { if (pop?.box === box) document.addEventListener('pointerdown', out, true); }, 0); document.addEventListener('keydown', esc, true);
    pop = { box, close() { box.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc, true); } };
    (sw[c.color] || sw[0]).focus?.({ preventScroll: true }); say(`Cord from ${name(c.from)} to ${name(id)}.`);
  }
  function menu(ev, j) {
    if (!j.out) { if (cordIn(j.id)) cordBox(j.id, j.el); else say(`${j.full}: no cord. Drag from here to an output to add one.`); return; }
    const mine = cords().filter((c) => c.from === j.id); if (!mine.length) { say(`${j.full}: no cord. Drag from here to an input to add one.`); return; }
    const r = j.el.getBoundingClientRect();
    contextMenu({ clientX: ev.clientX || r.left + r.width / 2, clientY: ev.clientY || r.bottom }, [...mine.map((c) => ({ label: `Remove the cord to ${name(c.to)}`, run: () => unplug(c.to) })), ...(mine.length > 1 ? [{ label: `Remove all ${mine.length} cords`, run: () => unplug(...mine.map((c) => c.to)) }] : [])]);
  }

  // ---- the page
  const status = h('p.pp-say', { role: 'status', 'aria-live': 'polite' }), say = (text) => { status.textContent = text || ''; };
  const host = {
    body(m, el) {
      const one = ([k, l]) => control(k, l, m), F = (a) => h('div.pp-faders', a.map(one)), S = (a) => h('div.pp-stack', a.map(one));
      if (m.stack) el.append(S(m.stack));
      if (m.f) el.append(m.under ? h('div.pp-set', F(m.f), S(m.under)) : F(m.f));
      if (m.line) el.append(h('div.pp-line', m.line.map(([k, l]) => control(k, l, m, true)))); // amounts beside lists: a dial
    },
    cords, normals: K.normals, plug, unplug: (id) => unplug(id), move, menu, say,
    zoomed(z, by) { st.zoom = z; if (by) st.auto = false; bar(); },
  };
  const panel = new PatchPanel(K.KIT, host); panel.cordsShown = st.cords; panel.normalsShown = st.inner;
  const top = h('div.pb-bar'), table = h('div.card');
  const gate = (attrs) => (!obj.needs || !g.cannot || g.can(obj.needs) ? attrs : { ...attrs, disabled: true, title: g.cannot(obj.needs) });
  const loaded = () => !!g.loadedKeys?.has(obj.key);

  async function fetch() {
    if (!canFetch(obj) || g.loading.has(obj.key)) return;
    try { g.setBusy(1, `Reading ${obj.label}`); g.loading.add(obj.key); bar(); await loadObject(g, obj); toast(`${obj.label} received`, 'good', 1500); }
    catch (err) { g.error(err, `Read ${obj.label}`); } finally { g.loading.delete(obj.key); g.setBusy(0); if (alive) bar(); }
  }
  function fit() { if (!alive) return; panel.settle(); if (st.auto) panel.fit(page.clientWidth - 2); else panel.setZoom(st.zoom); }
  function bar() {
    const n = cords().length, reading = g.loading.has(obj.key), tgt = obj.target;
    clear(top).append(
      h('h2', 'SYSTEM-100 modules'), h('span.pp-name', { title: 'Change the name on the Patch page.' }, obj.name(data()) || ''),
      !tgt ? null : h('label', { title: tgt.title || '' }, tgt.label, h('select', { onchange: (ev) => { tgt.set(ev.target.value); g.loadedKeys?.delete(obj.key); bar(); if (g.connected) fetch(); } }, tgt.options(g.ctx).map(([v, l]) => h('option', { value: v, selected: String(v) === String(tgt.value()) }, l)))),
      h('span.small.muted', reading ? `Reading from the ${g.entry?.model || 'unit'}...` : `${n} ${n === 1 ? 'cord' : 'cords'}`),
      h('span.grow'),
      canFetch(obj) ? h('button.btn.primary', gate({ type: 'button', onclick: fetch, title: `Read the ${obj.label.toLowerCase()} from the ${g.entry?.model || 'unit'}` }), icon('download'), 'Get from device') : null,
      h('button.btn.small', { type: 'button', disabled: !H.canUndo, title: 'Undo the last change made on this page (Ctrl+Z)', onclick: () => step(true) }, 'Undo'),
      h('button.btn.small', { type: 'button', disabled: !H.canRedo, title: 'Redo (Ctrl+Y)', onclick: () => step(false) }, 'Redo'),
      h('label', { title: 'Dim: faint cords. Hide: no cords. The cords of the jack under the pointer always show.' }, 'Cords',
        h('select', { onchange: (ev) => { st.cords = ev.target.value; panel.showCords(st.cords); } }, [['show', 'Show'], ['dim', 'Dim'], ['hide', 'Hide']].map(([v, l]) => h('option', { value: v, selected: v === st.cords }, l)))),
      h('label', { title: 'The dotted lines: what an input gets while no cord is in it.' }, h('input', { type: 'checkbox', checked: st.inner, onchange: (ev) => { st.inner = ev.target.checked; panel.showNormals(st.inner); } }), 'Internal connections'),
      h('span.pp-zoom', { role: 'group', 'aria-label': 'Size of the panel' },
        h('button.btn.small', { type: 'button', title: 'Smaller (Ctrl + wheel)', 'aria-label': 'Smaller', onclick: () => panel.setZoom(Math.ceil(panel.zoom * 10 - 1.001) / 10, true) }, '−'),
        h('span.small', { title: 'Size of the panel' }, `${Math.round(panel.zoom * 100)}%`),
        h('button.btn.small', { type: 'button', title: 'Larger (Ctrl + wheel)', 'aria-label': 'Larger', onclick: () => panel.setZoom(Math.floor(panel.zoom * 10 + 1.001) / 10, true) }, '+'),
        h('button.btn.small', { type: 'button', disabled: st.auto, title: 'Show the whole panel', onclick: () => { st.auto = true; fit(); bar(); } }, 'Fit')));
  }
  /** The cords as a list: every input with the output plugged in. */
  function list() {
    const ins = panel.order.filter((j) => !j.out), outs = K.OUTPUTS.map((id, v) => ({ value: v, label: v ? name(id) : 'No cord' }));
    clear(table).append(h('h3', 'Cords'), h('div.small.muted', 'Every input and the output plugged into it.'),
      h('div.table-wrap', h('table.list.pp-list', h('thead', h('tr', h('th', 'Input'), h('th', 'On the unit'), h('th', 'Output'), h('th', 'Colour'), h('th', 'Without a cord'))), h('tbody', ins.map((j) => {
        const inp = K.inputOf(j.id), p = P.get(inp.key), v = readParam(data(), p), c = cordIn(j.id), inside = K.INSIDE[j.id];
        const sel = h('select', { 'aria-label': `${j.full}: output`, onchange: () => { const x = Number(sel.value); if (x) plug(K.OUTPUTS[x], j.id); else unplug(j.id); } }, outs.map((o) => h('option', { value: o.value, selected: o.value === v }, o.label)));
        const col = h('button.btn.small', { type: 'button', disabled: !c, title: c ? 'Select the colour of this cord' : 'No cord', onclick: () => cordBox(j.id, col) }, c ? [h(`span.pp-sw.one.q${c.color}`), ` ${K.COLORS[c.color]}`] : '-');
        return h('tr', h('td', j.full), h('td.pp-as', p.label), h('td', sel), h('td', col), h('td.small.muted', typeof inside === 'number' ? name(K.OUTPUTS[inside]) : inside ? inside[0].toUpperCase() + inside.slice(1) : 'Nothing'));
      })))));
  }
  function redraw() {
    const d = data(); for (const s of shown.values()) { const v = readParam(d, s.p); if (v !== s.v) { s.v = v; s.el.setValue?.(v); } }
    closePop(); panel.refresh(); list(); bar();
  }
  const page = h('div.pp-page', top, shortNote(HELP), status, panel.el, table);
  page.addEventListener('keydown', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.target.closest?.('input, select, textarea')) return; const k = ev.key.toLowerCase();
    if (k === 'z') { ev.preventDefault(); step(!ev.shiftKey); } else if (k === 'y') { ev.preventDefault(); step(false); }
  });
  clear(root).append(page); redraw();
  offs.push(g.on('object', (key) => { if (key !== obj.key || !alive) return; if (!same(st.last, data())) H.reset(data()); st.last = Uint8Array.from(data()); redraw(); }));
  offs.push(g.on('refresh', () => alive && bar()));
  let watch = null;
  if (typeof ResizeObserver === 'function') { watch = new ResizeObserver(() => fit()); watch.observe(page); watch.observe(panel.sheet); }
  fit();
  // read the patch when the page opens, as the Patch page does: once the reads of the connection are done
  const openReads = () => { if (!alive || g.job || (g.can && !g.can(obj.needs))) return; if (!loaded() && canFetch(obj) && g.connected && !g.loading.has(obj.key)) fetch(); };
  if (g.restoring) offs.push(g.on('restored', () => (g.loadingStandard ? offs.push(g.on('standard-loaded', openReads)) : openReads())));
  else if (g.loadingStandard) offs.push(g.on('standard-loaded', openReads));
  else { setTimeout(openReads, 0); if (!g.connected && !g.demo) { const off = g.on('standard-loaded', () => { off?.(); openReads(); }); offs.push(off); } }
  return { panel, colour, step, destroy() { alive = false; closePop(); panel.destroy(); watch?.disconnect(); st.last = Uint8Array.from(data()); for (const off of offs) off?.(); } };
}
