// Nord Modular: the Patch page (modules and cables) and the Controls page (knobs, controllers, morphs), on the shared patchbay.
import { h, clear, formDialog, confirmDialog, toast, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { knob, selectField, switchField } from '../../core/ui/controls.js';
import * as G from '../../core/ui/patchbay/graph.js';
import { PatchCanvas, addStyles } from '../../core/ui/patchbay/canvas.js';
import { editing } from '../../core/ui/patchbay/editing.js';
import * as D from './clavia-nordmodular-data.js';
import { Unit } from './clavia-nordmodular-unit.js';
import { kitFor, fieldsOf, knobsOf, labelOf, textOf, PALETTE, MORPHS, MORPH_KEYS, COLOR_NAMES } from './clavia-nordmodular-kit.js';

const SLOTS = ['A', 'B', 'C', 'D'], AREAS = [{ key: D.POLY, label: 'Voices' }, { key: D.COMMON, label: 'Common' }];
const at = (t, area, m, n) => t.area === area && t.module === m && t.param === n;
const clips = { now: null }; // copied modules, shared by the slots
let zoom = 1;

/** A file or library patch, read from .pch text or SysEx. */
export async function patchFromFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); if (bytes[0] === 0xf0) { const msgs = []; let s = 0; bytes.forEach((b, i) => { if (b === 0xf0) s = i; if (b === 0xf7) msgs.push(bytes.slice(s, i + 1)); }); const p = D.patchesIn(msgs)[0]?.patch; if (!p) throw new Error('There is no Nord Modular patch in this file.'); return p; }
  const p = D.fromFile(new TextDecoder('latin1').decode(bytes)); p.name = file.name.replace(/\.pch$/i, '').slice(0, 16); return p;
}
export function saveFile(p) { const t = D.toFile(p); downloadBlob(Uint8Array.from(t, (c) => c.charCodeAt(0) & 255), `${safeFileName(p.name || 'patch')}.pch`); }

/** A saved bank (.pchList and its .pch files) into the memories; the memories the list does not name stay. */
export async function openBank(u) {
  if (!u.connected) { toast('Connect the unit first.', 'warn'); return; }
  const files = await pickFiles('.pchList,.pch', true) || [], lists = files.filter((f) => /\.pchlist$/i.test(f.name)), byName = new Map(files.map((f) => [f.name.toLowerCase(), f])); if (!files.length) return;
  if (lists.length !== 1) { toast('Select one .pchList together with all its .pch files.', 'warn'); return; }
  let list; try { list = D.bankList(new TextDecoder('latin1').decode(await lists[0].arrayBuffer())); } catch (e) { toast(e.message, 'warn'); return; }
  const have = list.filter(([, n]) => byName.has(n.toLowerCase())), gone = list.length - have.length; if (!have.length) { toast('Select the .pch files together with the list.', 'warn'); return; }
  const r = await formDialog(lists[0].name, [{ key: 'b', label: `${have.length} patches${gone ? ` (${gone} not chosen)` : ''}, replace those in`, type: 'select', value: '0', options: Array.from({ length: u.model.banks }, (_, b) => ({ value: String(b), label: u.model.banks > 1 ? `Bank ${b + 1}` : 'Memory' })) }], 'Store'); if (!r) return;
  const bad = await storeBank(u, Number(r.b), have.map(([i, n]) => [i, byName.get(n.toLowerCase())])); toast(bad.length ? `Not stored: ${bad.join(', ')}` : `${have.length} patches stored.`, bad.length ? 'warn' : 'good');
}
/** [[place, file], ...] into a bank; returns the names of files that hold no patch. */
export async function storeBank(u, bank, list) { const bad = []; for (const [i, f] of list) { let p; try { p = await patchFromFile(f); } catch { bad.push(f.name); continue; } await u.keep(p, bank, i); } return bad; }

const nameOfTarget = (p, t) => { if (t.area === 2) return MORPHS[t.param]; const m = p.areas[t.area]?.modules.find((x) => x.index === t.module); return m ? `${m.name || D.typeName(m.type)}: ${labelOf(m.type, t.param)}` : '(gone)'; };
const slotTabs = (u, redraw) => (u.slots.length < 2 ? null : h('div.tabs.pb-slots', { role: 'tablist', 'aria-label': 'Slot' }, u.slots.map((s, i) => h(`button${i === u.at ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': i === u.at, title: `Slot ${SLOTS[i]}${s.known ? `: ${s.want.name}` : ''}`, onclick: () => u.choose(i).then(redraw, (e) => u.g.error(e, 'Reading the slot')) }, SLOTS[i]))));

/** Gives a value to a controller, or takes it away; `where`: { area, m, param } or { area: 2, module: 1, param }. */
export const assign = {
  knob: (p, t, k) => { p.knobs = p.knobs.map((x, i) => (i === k ? t : x && at(x, t.area, t.module, t.param) ? null : x)); },
  noKnob: (p, t) => { p.knobs = p.knobs.map((x) => (x && at(x, t.area, t.module, t.param) ? null : x)); },
  control: (p, t, cc) => { p.controls = p.controls.filter((x) => x.cc !== cc && !at(x, t.area, t.module, t.param)); if (cc) p.controls.push({ cc, ...t }); },
  morph: (p, t, group, range) => { p.morphMap = p.morphMap.filter((x) => !at(x, t.area, t.module, t.param)); if (group < 0) return; if (p.morphMap.length >= 25) throw new Error('A patch has room for 25 morphed values.'); p.morphMap.push({ ...t, group, range }); },
};

async function assignDialog(u, t) {
  const p = u.patch, m = t.area === 2 ? null : p.areas[t.area].modules.find((x) => x.index === t.module), max = m ? D.paramsOf(m.type)[t.param][1] : 127, value = m ? m.values[t.param] : 0;
  const mine = (x) => x && at(x, t.area, t.module, t.param), k = p.knobs.findIndex(mine), c = p.controls.find(mine), mo = p.morphMap.find(mine);
  const taken = (x) => (x && !mine(x) ? `: ${nameOfTarget(p, x)}` : ''), r = await formDialog(nameOfTarget(p, t), [
    { key: 'k', label: 'Knob', type: 'select', value: String(k), options: [{ value: '-1', label: 'None' }, ...knobsOf(u.model.micro).map(([n, l]) => ({ value: String(n), label: `${l}${taken(p.knobs[n])}` }))] },
    { key: 'c', label: 'MIDI controller', type: 'select', value: String(c?.cc ?? 0), options: [{ value: '0', label: 'None' }, ...Array.from({ length: 120 }, (_, i) => i + 1).filter((i) => i !== 32).map((i) => ({ value: String(i), label: `CC ${i}${taken(p.controls.find((x) => x.cc === i))}` }))] },
    ...(m ? [{ key: 'm', label: 'Morph', type: 'select', value: String(mo?.group ?? -1), options: [{ value: '-1', label: 'None' }, ...MORPHS.map((l, i) => ({ value: String(i), label: l }))] },
      { key: 'e', label: 'Value with the morph fully up', type: 'select', value: String(Math.max(0, Math.min(max, value + (mo?.range ?? 0)))), options: Array.from({ length: max + 1 }, (_, v) => ({ value: String(v), label: textOf(m, t.param, v) })) }] : []),
  ], 'Assign'); if (!r) return;
  try { u.change(null, (q) => { if (Number(r.k) >= 0) assign.knob(q, t, Number(r.k)); else assign.noKnob(q, t); assign.control(q, t, Number(r.c)); if (m) assign.morph(q, t, Number(r.m), Number(r.e) - value); }); } catch (err) { toast(err.message, 'warn'); }
}

// ---- the Patch page
export function patchPage(root, g, model) {
  const u = Unit.of(g, model), kit = kitFor(() => u.patch, model.micro); addStyles();
  const area = (key) => u.patch.areas[key];
  const host = {
    areas: AREAS, area, say: (t) => toast(t, 'info'),
    change(key, merge, fn, one) { if (one) { u.value(merge, one.area, one.index, one.param, one.value); return; } try { u.change(merge, () => fn(area(key))); } catch (err) { u.slot.history.undo(u.patch); toast(err.message, 'warn'); canvas.refresh(); } },
    add: (...a) => edits.add(...a),
    menu: (...a) => menu(...a), selected: () => inspector(), zoomed: (z) => { zoom = z; zoomText.textContent = `${Math.round(z * 100)}%`; }, key: (...a) => edits.keys(...a),
  };
  const edits = editing({
    kit, area, change: (merge, fn) => u.change(merge, fn), limit: 127, nameLength: 16, newModule: D.newModule, clips, home: D.POLY, sweep: () => D.sweep(u.patch), undo: (back) => u.step(back), colors: [4, 5].map((c) => [c, COLOR_NAMES[c]]),
    mayAdd: (key, type) => (type === 127 && key === D.POLY ? 'PolyAreaIn belongs in the common area.' : ''),
    valueMenu: (a, m, param) => { const d = D.paramsOf(m.type)[param][3]; return [{ label: 'Knob, controller, morph…', run: () => assignDialog(u, { area: a, module: m.index, param }) }, { label: `Starting value (${textOf(m, param, d)})`, run: () => { u.value(null, a, m.index, param, d); } }]; },
  }), { menu, chosen } = edits;
  const canvas = new PatchCanvas(kit, host), zoomText = h('span'); canvas.zoom = zoom; edits.attach(canvas); zoomText.textContent = `${Math.round(zoom * 100)}%`;

  // the bar above
  const bar = h('div.pb-bar'), meter = (label, percent, title) => h('label', { title }, label, h(`span.pb-load${percent > 100 ? '.over' : ''}`, h('i', { style: { width: `${Math.min(100, percent)}%` } })), `${Math.round(percent)}%`);
  function top() {
    const p = u.patch, poly = D.needsOf(p.areas[D.POLY].modules), common = D.needsOf(p.areas[D.COMMON].modules), can = D.voicesFor(p, model.engines), s = u.slot, given = u.connected && s.unit ? u.voices[u.at] : null, n = given ?? can;
    const name = h('input', { type: 'text', value: p.name, maxLength: 16, size: 16, 'aria-label': 'Patch name', title: 'Up to 16 characters', onchange: () => u.change(null, (q) => { q.name = name.value.slice(0, 16); }) });
    clear(bar).append(slotTabs(u, redraw), name,
      h('label', { title: 'How many voices the patch asks for, and how many the unit can give it' }, 'Voices', h('select', { onchange: (ev) => u.change(null, (q) => { q.head.voices = Number(ev.target.value); }) }, Array.from({ length: 32 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === p.head.voices }, String(i + 1)))), h(n ? 'span' : 'b.c-warn', n ? `gets ${n}` : 'too big to run')),
      meter('Per voice', poly.percent, 'Load of one voice on one sound engine. Over 100% the patch cannot run.'), meter('Common', common.percent, 'Load of the common area on one sound engine'),
      h('span.pb-dots', { title: 'Show or hide cables by colour' }, D.COLORS.map((c, i) => h(`button${p.head[c] ? '.on' : ''}`, { type: 'button', title: `${COLOR_NAMES[i]} cables`, 'aria-pressed': !!p.head[c], style: { color: `var(--${['k-audio', 'k-control', 'k-logic', 'k-slave', 'c4', 'c5', 'c6'][i]})` }, onclick: () => u.change(null, (q) => { q.head[c] = q.head[c] ? 0 : 1; }) }))),
      h('span.grow'),
      h('button.btn.small', { disabled: !s.history.past.length, title: 'Undo (Ctrl+Z)', onclick: () => u.step(true) }, 'Undo'), h('button.btn.small', { disabled: !s.history.next.length, title: 'Redo (Ctrl+Y)', onclick: () => u.step(false) }, 'Redo'),
      h('button.btn.small', { title: 'Smaller (Ctrl + wheel)', onclick: () => canvas.setZoom(canvas.zoom - 0.1) }, '−'), zoomText, h('button.btn.small', { title: 'Larger (Ctrl + wheel)', onclick: () => canvas.setZoom(canvas.zoom + 0.1) }, '+'),
      h('button.btn.small', { onclick: async () => { const [f] = await pickFiles('.pch,.syx') || []; if (f) try { await u.load(await patchFromFile(f)); } catch (e) { g.error(e, 'Opening the file'); } }, title: 'Open a .pch or .syx file in this slot' }, 'Open…'), h('button.btn.small', { title: 'Save as a .pch file', onclick: () => saveFile(u.patch) }, 'Save…'),
      h('button.btn.small', { title: 'Start again with an empty patch', onclick: async () => { if (await confirmDialog('New patch', 'Empty this slot? Undo brings the patch back.', 'New')) u.load(D.emptyPatch()).catch((e) => g.error(e, 'New patch')); } }, 'New'),
      u.connected ? h('button.btn.small', { title: 'Read the slot from the unit again', onclick: () => { s.live = true; u.read().catch((e) => g.error(e, 'Reading the slot')); } }, 'Read') : null,
      u.connected ? h('button.btn.small.primary', { title: 'Keep the patch in one of the memories of the unit', onclick: storeDialog }, 'Store…') : null,
      u.busy ? h('span.small.muted', u.busy) : u.connected && !s.live ? h('button.btn.small', { title: 'The unit refused a change. Send the whole patch again.', onclick: () => u.load(D.unpack(D.pack(u.patch))).catch((e) => g.error(e, 'Sending the patch')) }, 'Send again') : null);
  }
  async function storeDialog() {
    const names = g.slotNames.patch, r = await formDialog('Store the patch', [{ key: 'n', label: 'Memory', type: 'select', value: '0', options: Array.from({ length: model.banks * 99 }, (_, i) => { const b = Math.floor(i / 99), n = names?.get(`${b}:${i % 99}`); return { value: String(i), label: `${model.banks > 1 ? `${b + 1}:` : ''}${i % 99 + 1}${n ? `  ${n}` : ''}` }; }) }], 'Store', 'This replaces what is there.'); if (!r) return;
    const b = Math.floor(Number(r.n) / 99), i = Number(r.n) % 99; try { await u.store(b, i); g.setSlotName('patch', b, i, u.patch.name); toast(`Stored "${u.patch.name}".`, 'good'); } catch (e) { g.error(e, 'Store'); }
  }
  const list = edits.palette(PALETTE, (t) => `${D.typeName(t)}: ${Math.max(0, D.needsOf([{ type: t }]).percent).toFixed(1)}% of a sound engine.`);
  // the chosen module, large
  const side = h('div.pb-side.right');
  function inspector() {
    const [a, s] = chosen(), m = s.size === 1 ? G.moduleAt(area(a), [...s][0]) : null; side.shown = m ? `${a}:${m.index}` : ''; clear(side);
    if (!m) { side.append(h('p.small.muted', s.size ? `${s.size} modules selected.` : 'Select a module to see its values here. Drag from a connector to another to add a cable. Right-click for more.')); return; }
    const name = h('input', { type: 'text', value: m.name, maxLength: 16, 'aria-label': 'Module name', title: 'Up to 16 characters', onchange: () => u.change(null, () => { G.moduleAt(area(a), m.index).name = name.value; }) });
    side.controls = new Map(); const values = fieldsOf(m.type).flatMap((f) => f.params.map((n) => {
      const set = (v) => u.value(`${a}:${m.index}:${n}`, a, m.index, n, v), label = labelOf(m.type, n);
      const c = f.kind === 'list' ? selectField({ label, value: m.values[n], options: f.values.map((v) => ({ value: v, label: textOf(m, n, v) })), onChange: set }) : f.kind === 'switch' || f.max === 1 ? switchField({ label, value: m.values[n] ? 1 : 0, options: [[0, textOf(m, n, 0)], [1, textOf(m, n, 1)]], onChange: set }) : knob({ label, value: m.values[n], min: 0, max: f.max, format: (v) => textOf(G.moduleAt(area(a), m.index) || m, n, v), onChange: set });
      c.addEventListener('contextmenu', (ev) => { ev.preventDefault(); menu(ev, { area: a, m, param: n }); }); side.controls.set(n, c); return c;
    }));
    const wires = edits.wires(a, m);
    side.append(h('div.pb-insp', h('b', D.typeName(m.type)), name, h('div.row', values), wires.length ? h('b', 'Inputs') : null, wires));
  }
  const lights = () => canvas.showLights(u.lights()), redraw = () => { top(); canvas.refresh(); lights(); inspector(); };
  // a circuit made to run by itself (a sequencer, an oscillator without an envelope) sounds without a note
  root.append(h('div.pb-page', bar, h('div.pb-main', list, canvas.el, side)));
  redraw(); requestAnimationFrame(() => canvas.drawWires());
  const offs = [u.on('patch', (i) => { if (i === u.at) redraw(); }), u.on('state', top), u.on('lights', lights), u.on('values', (i, t) => { if (i !== u.at || t.area === 2) return; canvas.showValues(t.area, t.module); if (side.shown === `${t.area}:${t.module}`) side.controls?.get(t.param)?.setValue?.(t.value); }), g.transport.on('connection', () => redraw())];
  // the page is as tall as what is left above the audition keyboard
  const page = root.querySelector('.pb-page'), main = root.closest('main'), fit = () => { if (main) { const top = page.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop; page.style.height = `${Math.max(420, main.clientHeight - top - 14)}px`; } };
  const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((list) => { if (list.some((e) => e.target === main)) fit(); canvas.settle(); }); seen?.observe(canvas.el); if (main) seen?.observe(main);
  if (u.connected && !u.slot.known && !g.loadingStandard) u.read().catch((e) => g.error(e, 'Reading the slot'));
  return { destroy() { for (const f of offs) f?.(); seen?.disconnect(); }, canvas, unit: u };
}

// ---- the Controls page
export function controlsPage(root, g, model) {
  addStyles();
  const u = Unit.of(g, model), box = h('div.col'); root.append(box);
  const everything = () => { const p = u.patch; return [...MORPHS.map((l, i) => [`2:1:${i}`, l]), ...AREAS.flatMap(({ key }) => p.areas[key].modules.flatMap((m) => m.values.map((_, n) => [`${key}:${m.index}:${n}`, nameOfTarget(p, { area: key, module: m.index, param: n })])))]; };
  const read = (v) => { const [area, module, param] = v.split(':').map(Number); return { area, module, param }; }, key = (t) => (t ? `${t.area}:${t.module}:${t.param}` : '');
  function draw() {
    const p = u.patch, all = everything(), pick = (now, set) => { const s = h('select', { onchange: () => set(s.value) }, h('option', { value: '' }, 'Nothing'), h('option', { value: key(now) || '-', hidden: true }, now ? nameOfTarget(p, now) : '')); s.addEventListener('pointerdown', fill, { once: true }); s.addEventListener('focus', fill, { once: true }); function fill() { if (s.options.length > 2) return; for (const [v, l] of all) s.append(h('option', { value: v }, l)); s.value = key(now); } s.value = key(now); return s; };
    clear(box).append(h('div.row', slotTabs(u, draw), h('b', p.name || '(no name)')),
      h('div.card.col', h('h2', 'Morphs'), h('div.row', MORPHS.map((l, i) => h('div.col', knob({ label: l, value: p.morphs[i], min: 0, max: 127, onChange: (v) => { u.slot.history.mark(p, `morph${i}`); u.patch.morphs[i] = v; u.stale(); u.push(); } }),
        selectField({ label: 'Played by', value: p.morphKeys[i], options: MORPH_KEYS.map((x, v) => ({ value: v, label: x })), onChange: (v) => u.change(null, (q) => { q.morphKeys[i] = v; }) }))))),
      h('div.card.col', h('h2', `Morphed values (${p.morphMap.length} of 25)`), p.morphMap.length ? h('div.table-wrap', h('table', h('thead', h('tr', h('th', 'Value'), h('th', 'Morph'), h('th', 'Now'), h('th', 'Morph fully up'), h('th', ''))), h('tbody', p.morphMap.map((x) => { const m = p.areas[x.area].modules.find((o) => o.index === x.module), v = m?.values[x.param] ?? 0, max = m ? D.paramsOf(m.type)[x.param][1] : 127; return h('tr', h('td', nameOfTarget(p, x)), h('td', MORPHS[x.group]), h('td', m ? textOf(m, x.param, v) : ''), h('td', m ? textOf(m, x.param, Math.max(0, Math.min(max, v + x.range))) : ''), h('td', h('button.btn.small', { onclick: () => assignDialog(u, { area: x.area, module: x.module, param: x.param }) }, 'Change…'))); })))) : h('p.small.muted', 'None. Right-click a value on the Patch page to give it to a morph.')),
      h('div.card.col', h('h2', model.micro ? 'Knobs' : 'Knobs and pedals'), h('div.pb-grid', knobsOf(model.micro).map(([n, l]) => h('div.pfield', h('span.p-label', l), pick(p.knobs[n], (v) => u.change(null, (q) => { if (v) assign.knob(q, read(v), n); else q.knobs[n] = null; })))))),
      h('div.card.col', h('h2', 'MIDI controllers'), h('div.pb-grid', [...p.controls].sort((a, b) => a.cc - b.cc).map((c) => h('div.pfield', h('span.p-label', `CC ${c.cc}`), pick(c, (v) => u.change(null, (q) => { q.controls = q.controls.filter((x) => x.cc !== c.cc); if (v) assign.control(q, read(v), c.cc); }))))), p.controls.length ? null : h('p.small.muted', 'None. Right-click a value on the Patch page to give it a controller.')),
      h('div.card.col', h('h2', 'Notes'), h('textarea', { rows: 5, value: p.text, 'aria-label': 'Notes', onchange: (ev) => u.change(null, (q) => { q.text = ev.target.value; }) }), h('p.small.muted', 'Kept in files and libraries. The unit has no place for it.')));
  }
  draw(); const offs = [u.on('patch', (i) => { if (i === u.at) draw(); })]; return { destroy() { for (const f of offs) f?.(); } };
}
