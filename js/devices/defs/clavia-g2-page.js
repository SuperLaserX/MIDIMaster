// Nord Modular G2: the Patch page (modules and cables, variations), the Knobs page (knob pages, controllers, morphs) and the
// USB link page, on the shared patchbay.
import { h, clear, formDialog, confirmDialog, toast, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { knob, selectField, switchField } from '../../core/ui/controls.js';
import * as G from '../../core/ui/patchbay/graph.js';
import { PatchCanvas, addStyles } from '../../core/ui/patchbay/canvas.js';
import { editing } from '../../core/ui/patchbay/editing.js';
import { MODULES, SETTINGS } from './clavia-g2-modules.js';
import * as F from './clavia-g2-format.js';
import * as S from './clavia-g2-sysex.js';
import { Unit, BANKS, PLACES, placeName } from './clavia-g2-unit.js';
import { STATE_TEXT } from './clavia-g2-link.js';
import { completeDump } from './clavia-g2-library.js';
import * as K from './clavia-g2-kit.js';

const { SLOTS } = F, AREAS = [{ key: F.VOICE, label: 'Voices' }, { key: F.FX, label: 'FX' }], MOST = 127, MORPHED = 25;
const VOICE_MODES = ['Poly', 'Mono', 'Legato'], VARS = ['k-audio', 'k-control', 'k-logic', 'k-slave', 'c4', 'c5', 'c6'];
const at = (t, area, m, n) => t.area === area && t.module === m && t.param === n;
const clips = { now: null }; let zoom = 1; // copied modules, shared by the slots

/** What a .pch2, .prf2 or .syx file holds: { patch } or { perf, patches }. */
export function readAny(bytes, name = '') {
  if (bytes[0] !== 0xf0) return F.fromFile(bytes, name.replace(/\.(pch2|prf2)$/i, '')); const msgs = []; let s = 0; bytes.forEach((b, i) => { if (b === 0xf0) s = i; if (b === 0xf7) msgs.push(Array.from(bytes.slice(s, i + 1))); }); const x = S.undump(msgs)[0]; if (!x) throw new Error('There is no Nord Modular G2 patch in this file.'); return x;
}
export const openFile = async (file) => readAny(new Uint8Array(await file.arrayBuffer()), file.name);
export const saveFile = (p) => downloadBlob(F.toFile(p), `${safeFileName(p.name || 'patch')}.pch2`), savePerf = (q, patches) => downloadBlob(F.perfToFile(q, patches), `${safeFileName(q.name || 'performance')}.prf2`);
/** A file into the shown slot; a performance into all four. */
export async function openInto(u) {
  const [f] = await pickFiles('.pch2,.prf2,.syx') || []; if (!f) return; const x = await openFile(f); if (x.patch) { await u.load(x.patch); return; }
  if (await confirmDialog('Open performance', `"${x.perf.name}" replaces the patches in all four slots.`, 'Open')) { u.takePerf(x); if (u.live) await u.sendPerf(); }
}

const nameOfTarget = (p, t) => { if (t.area === F.SET) { const g = SETTINGS[t.module - 1]; return g ? (t.module === 1 && t.param < 8 ? K.MORPH_NAMES[t.param] : `${g.name}: ${g.params[t.param]?.[0]}`) : '(gone)'; } const m = p.areas[t.area]?.modules.find((x) => x.index === t.module); return m ? `${m.name || MODULES[m.type].title}: ${K.labelOf(m.type, t.param)}` : '(gone)'; };
const fail = (u, what) => (e) => u.report(e, what);
const slotTabs = (u, redraw) => h('div.tabs.pb-slots', { role: 'tablist', 'aria-label': 'Slot' }, u.slots.map((s, i) => h(`button${i === u.at ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': i === u.at, title: `Slot ${SLOTS[i]}${s.known ? `: ${s.want.name || '(no name)'}` : ''}`, onclick: () => u.choose(i).then(redraw, fail(u, 'Reading the slot')) }, SLOTS[i])));

/** Gives a value to a controller, or takes it away; t: { area, module, param }. */
export const assign = {
  knob: (p, t, k) => { p.knobs = p.knobs.map((x, i) => (i === k ? { ...t, led: 0 } : x && at(x, t.area, t.module, t.param) ? null : x)); },
  noKnob: (p, t) => { p.knobs = p.knobs.map((x) => (x && at(x, t.area, t.module, t.param) ? null : x)); },
  control: (p, t, cc) => { p.controls = p.controls.filter((x) => F.FIXED.includes(x.cc) || (x.cc !== cc && !at(x, t.area, t.module, t.param))); if (cc) p.controls.push({ cc, area: t.area, module: t.module, param: t.param }); },
  /** `old`: the morph the value had so far. */
  morph: (p, t, morph, range, old = morph) => { const v = p.head.variation, l = p.morphs[v].filter((x) => !(at(x, t.area, t.module, t.param) && (x.morph === old || x.morph === morph))); if (morph >= 0 && range) { if (l.length >= MORPHED) throw new Error(`A variation has room for ${MORPHED} morphed values.`); l.push({ area: t.area, module: t.module, param: t.param, morph, range }); } p.morphs[v] = l; },
};
const CCS = Array.from({ length: 120 }, (_, i) => i).filter((i) => !F.FIXED.includes(i) && i !== 0 && i !== 32);
const moduleOf = (p, t) => (t.area === F.SET ? null : p.areas[t.area]?.modules.find((x) => x.index === t.module));

async function assignDialog(u, t, old = null) {
  const p = u.patch, m = moduleOf(p, t), max = m ? K.maxOf(m.type, t.param) : SETTINGS[t.module - 1].params[t.param][1], value = m ? m.values[t.param] : 0, mine = (x) => x && at(x, t.area, t.module, t.param), k = p.knobs.findIndex(mine), c = p.controls.find(mine), mo = (p.morphs[p.head.variation] || []).find((x) => mine(x) && (old == null || x.morph === old));
  const taken = (x) => (x && !mine(x) ? `: ${nameOfTarget(p, x)}` : ''), r = await formDialog(nameOfTarget(p, t), [
    { key: 'k', label: 'Knob', type: 'select', value: String(k), options: [{ value: '-1', label: 'None' }, ...p.knobs.map((x, n) => ({ value: String(n), label: `${K.knobName(n)}${taken(x)}` }))] },
    { key: 'c', label: 'MIDI controller', type: 'select', value: String(c?.cc ?? 0), options: [{ value: '0', label: 'None' }, ...CCS.map((i) => ({ value: String(i), label: `CC ${i}${taken(p.controls.find((x) => x.cc === i))}` }))] },
    ...(m ? [{ key: 'm', label: `Morph (variation ${p.head.variation + 1})`, type: 'select', value: String(mo?.morph ?? -1), options: [{ value: '-1', label: 'None' }, ...K.MORPH_NAMES.map((l, i) => ({ value: String(i), label: l }))] },
      { key: 'e', label: 'Value with the morph fully up', type: 'select', value: String(Math.max(0, Math.min(max, value + (mo?.range ?? 0)))), options: Array.from({ length: max + 1 }, (_, v) => ({ value: String(v), label: K.textOf(m, t.param, v) })) }] : []),
  ], 'Assign'); if (!r) return;
  try { u.change(null, (q) => { if (Number(r.k) >= 0) assign.knob(q, t, Number(r.k)); else assign.noKnob(q, t); assign.control(q, t, Number(r.c)); if (m) assign.morph(q, t, Number(r.m), Number(r.e) - value, mo?.morph ?? Number(r.m)); }); } catch (err) { toast(err.message, 'warn'); }
}
/** Asks for a place in the memory: the bank first, then the place with the names that are there. */
export async function askPlace(u, type, title, ok) {
  const b = await formDialog(title, [{ key: 'b', label: 'Bank', type: 'select', value: String(u.lastBank?.[type] ?? 0), options: Array.from({ length: BANKS[type] }, (_, i) => ({ value: String(i), label: `Bank ${i + 1}` })) }], 'Next'); if (!b) return null; const bank = Number(b.b); (u.lastBank ||= {})[type] = bank;
  const names = await u.names(type, bank), free = Array.from({ length: PLACES }, (_, i) => i).find((i) => !names.has(i)) ?? 0;
  const r = await formDialog(`${title}: bank ${bank + 1}`, [{ key: 'n', label: 'Place', type: 'select', value: String(free), options: Array.from({ length: PLACES }, (_, i) => ({ value: String(i), label: `${String(i + 1).padStart(3, '0')}  ${names.get(i)?.[0] ?? '(empty)'}` })) }], ok, 'This replaces what is there.'); return r ? { bank, place: Number(r.n), name: names.get(Number(r.n))?.[0] } : null;
}
export async function storeDialog(u, type = 'patch') {
  try { const to = await askPlace(u, type, type === 'perf' ? 'Store the performance' : 'Store the patch', 'Store'); if (!to) return; if (type === 'perf') await u.storePerf(to.bank, to.place); else await u.store(to.bank, to.place); toast(`Stored in ${placeName(to.bank, to.place)}.`, 'good'); } catch (e) { u.report(e, 'Store'); }
}

// ---- the Patch page
export function patchPage(root, g) {
  const u = Unit.of(g), kit = K.kitFor(() => u.patch); addStyles(); const area = (key) => u.patch.areas[key], variation = () => u.patch.head.variation;
  const host = {
    areas: AREAS, area, say: (t) => toast(t, 'info'),
    change(key, merge, fn, one) { if (one) { u.value(merge, one.area, one.index, one.param, one.value); return; } try { u.change(merge, () => fn(area(key))); } catch (err) { toast(err.message, 'warn'); canvas.refresh(); } },
    add: (...a) => edits.add(...a), menu: (...a) => menu(...a), selected: () => inspector(), zoomed: (z) => { zoom = z; zoomText.textContent = `${Math.round(z * 100)}%`; }, key: (...a) => edits.keys(...a),
  };
  const edits = editing({
    kit, area, change: (merge, fn) => u.change(merge, fn), limit: MOST, nameLength: 16, newModule: F.newModule, clips, home: F.VOICE, sweep: () => {}, undo: (back) => u.step(back), colors: K.OWN.map((c) => [c, K.COLOR_NAMES[c]]),
    mayAdd: (key, type) => (area(key).modules.length >= MOST ? `This area is full (${MOST} modules).` : type === 127 && key === F.VOICE ? 'Fx-In belongs in the FX area.' : ''),
    valueMenu: (a, m, param) => { const def = MODULES[m.type].params[param]; return def ? [{ label: 'Knob, controller, morph…', run: () => assignDialog(u, { area: a, module: m.index, param }) }, { label: `Starting value (${K.textOf(m, param, def[2])})`, run: () => u.value(null, a, m.index, param, def[2]) }] : [{ label: 'This setting takes no knob, controller or morph.', disabled: true, run: () => {} }]; },
  }), { menu, chosen } = edits;
  const paint = (a, list, v) => u.change(null, () => { for (const m of area(a).modules) if (list.has(m.index)) m.color = v; });
  const colorPick = (a, list, now) => {
    const chip = h('span.pb-chip', { style: { background: K.MODULE_COLORS[now]?.[1] || 'transparent' } }), sel = h('select', { 'aria-label': 'Module colour', title: 'The colour of the module in the patch', onchange: () => paint(a, list, Number(sel.value)) }, now == null ? h('option', { value: '', disabled: true }, 'Different') : null, K.MODULE_COLOR_LIST.map(([v, l]) => h('option', { value: v }, l)));
    sel.value = now == null ? '' : String(now); return h('label.pfield', h('span.p-label', 'Colour'), h('span.row', sel, chip));
  };
  const canvas = new PatchCanvas(kit, host), zoomText = h('span'); canvas.zoom = zoom; edits.attach(canvas); zoomText.textContent = `${Math.round(zoom * 100)}%`;

  const bar = h('div.pb-bar');
  const small = (label, onclick, title, more = {}) => h('button.btn.small', { onclick, title, ...more }, label);
  function top() {
    const p = u.patch, s = u.slot, given = u.live && s.unit ? u.voices[u.at] : null, way = u.way;
    const name = h('input', { type: 'text', value: p.name, maxLength: 16, size: 16, 'aria-label': 'Patch name', title: 'Up to 16 characters', onchange: () => u.change(null, (q) => { q.name = F.cleanName(name.value); }) });
    const pick = (label, list, now, set, title) => h('label', { title }, label, h('select', { 'aria-label': label || title, onchange: (ev) => set(Number(ev.target.value)) }, list.map(([v, l]) => h('option', { value: v, selected: v === now }, l))));
    clear(bar).append(slotTabs(u, redraw), name, pick('Category', K.CATEGORIES.map((l, i) => [i, l]), p.head.category, (v) => u.change(null, (q) => { q.head.category = v; }), 'The unit sorts its patches by it'),
      pick('Play', VOICE_MODES.map((l, i) => [i, l]), p.head.mono, (v) => u.change(null, (q) => { q.head.mono = v; }), 'Poly, or one voice at a time'),
      p.head.mono ? '' : pick('Voices', Array.from({ length: 32 }, (_, i) => [i + 1, String(i + 1)]), p.head.voices, (v) => u.change(null, (q) => { q.head.voices = v; }), 'How many voices the patch asks for'), given == null || p.head.mono ? '' : h(given ? 'span' : 'b.c-warn', given ? `gets ${given}` : 'too big to run'),
      h('span.pb-dots', { title: 'Show or hide cables by colour' }, K.COLOR_NAMES.map((c, i) => { const on = p.head.cables >> i & 1; return h(`button${on ? '.on' : ''}`, { type: 'button', title: `${c} cables`, 'aria-pressed': !!on, style: { color: `var(--${VARS[i]})` }, onclick: () => u.change(null, (q) => { q.head.cables ^= 1 << i; }) }); })),
      h('span.grow'),
      small('Undo', () => u.step(true), 'Undo (Ctrl+Z)', { disabled: !s.history.past.length }), small('Redo', () => u.step(false), 'Redo (Ctrl+Y)', { disabled: !s.history.next.length }),
      small('−', () => canvas.setZoom(canvas.zoom - 0.1), 'Smaller (Ctrl + wheel)'), zoomText, small('+', () => canvas.setZoom(canvas.zoom + 0.1), 'Larger (Ctrl + wheel)'),
      small('Open…', () => openInto(u).catch(fail(u, 'Opening the file')), 'Open a .pch2, .prf2 or .syx file'), small('Save…', () => saveFile(u.patch), 'Save as a .pch2 file'),
      small('New', async () => { if (await confirmDialog('New patch', 'Empty this slot? Undo brings the patch back.', 'New')) u.load(F.emptyPatch()).catch(fail(u, 'New patch')); }, 'Start again with an empty patch'),
      way ? small('Read', () => u.read().catch(fail(u, 'Reading the slot')), 'Read the slot from the unit again') : '', way ? small('Send', () => u.send().then(() => toast('Sent.', 'good', 1500), fail(u, 'Sending the patch')), 'Send the whole patch to the slot', { class: u.live ? 'btn small' : 'btn small primary' }) : '',
      u.live ? small('Store…', () => storeDialog(u), 'Keep the patch in one of the memories of the unit', { class: 'btn small primary' }) : '');
    clear(vars).append(h('span', 'Variation'), h('div.tabs.pb-slots', { role: 'tablist', 'aria-label': 'Variation' }, K.VARIATIONS.map((l, i) => h(`button${i === variation() ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': i === variation(), title: `Variation ${l}: the same modules and cables with other values`, onclick: () => u.variation(i) }, l))),
      small('Copy…', copyVariation, 'Copy the values of this variation into another'), h('span.grow'),
      h('span.small.muted', u.live ? 'Live over USB: changes are heard at once.' : way ? 'Over MIDI: changes stay here until Send.' : 'Not connected: patches and files can be edited here.'),
      u.live || u.L.state === 'unsupported' ? '' : small(u.L.state === 'opening' ? 'Connecting…' : 'Connect USB', () => u.L.connect({ ask: true }).catch((e) => { if (e.code !== 'none') u.report(e, 'USB link'); }), 'Select the G2 in the list that opens. More on the USB link page.', { disabled: u.L.state === 'opening' }));
  }
  async function copyVariation() {
    const now = variation(), r = await formDialog(`Copy variation ${now + 1}`, [{ key: 'to', label: 'To', type: 'select', value: String(now ? 0 : 1), options: [...K.VARIATIONS.map((l, i) => ({ value: String(i), label: `Variation ${l}` })).filter((_, i) => i !== now), { value: 'all', label: 'All others' }] }], 'Copy'); if (!r) return;
    u.copyVariation(r.to === 'all' ? K.VARIATIONS.map((_, i) => i).filter((i) => i !== now) : [Number(r.to)]); toast('Copied.', 'good', 1500);
  }
  const vars = h('div.pb-bar'), list = edits.palette(K.PALETTE, (t) => `${MODULES[t].title}.`), side = h('div.pb-side.right');
  // the chosen module, large
  function inspector() {
    const [a, s] = chosen(), m = s.size === 1 ? G.moduleAt(area(a), [...s][0]) : null; side.shown = m ? `${a}:${m.index}` : ''; clear(side);
    if (!m && s.size) { const all = new Set(area(a).modules.filter((x) => s.has(x.index)).map((x) => x.color)); side.append(h('p.small.muted', `${s.size} modules selected.`), colorPick(a, new Set(s), all.size === 1 ? [...all][0] : null)); return; }
    if (!m) { side.append(h('p.small.muted', 'Select a module to see its values here. Drag from a connector to another to add a cable. Right-click for more.')); return; }
    const now = () => G.moduleAt(area(a), m.index) || m, M = MODULES[m.type], name = h('input', { type: 'text', value: m.name, maxLength: 16, 'aria-label': 'Module name', title: 'Up to 16 characters', onchange: () => u.change(null, () => { now().name = F.cleanName(name.value); }) });
    side.controls = new Map(); const values = K.fieldsOf(m.type).flatMap((f) => f.params.map((n) => {
      const set = (v) => (n < M.params.length ? u.value(`${a}:${m.index}:${n}`, a, m.index, n, v) : u.change(null, () => { now().values[n] = v; })), label = K.labelOf(m.type, n), max = K.maxOf(m.type, n);
      const c = f.kind === 'list' ? selectField({ label, value: m.values[n], options: f.values.map((v) => ({ value: v, label: K.textOf(m, n, v) })), onChange: set }) : f.kind === 'switch' || max === 1 ? switchField({ label, value: m.values[n] ? 1 : 0, options: [[0, K.textOf(m, n, 0)], [1, K.textOf(m, n, 1)]], onChange: set }) : knob({ label, value: m.values[n], min: 0, max, format: (v) => K.textOf(now(), n, v), onChange: set });
      c.addEventListener('contextmenu', (ev) => { ev.preventDefault(); menu(ev, { area: a, m, param: n }); }); side.controls.set(n, c); return c;
    }));
    const labels = m.labels.flatMap((l, i) => (l.texts || []).map((t, k) => h('label.pfield', h('span.p-label', l.texts.length > 1 ? `${K.labelOf(m.type, l.param)} ${k + 1}` : K.labelOf(m.type, l.param)), h('input', { type: 'text', value: t, maxLength: F.LABEL, size: 8, title: `Up to ${F.LABEL} characters`, onchange: (ev) => u.change(null, () => { now().labels[i].texts[k] = F.cleanName(ev.target.value, F.LABEL); }) }))));
    const wires = edits.wires(a, m);
    side.append(h('div.pb-insp', h('b', M.title), name, h('div.row', values), labels.length ? h('b', 'Names of its switches') : null, h('div.row', labels), wires.length ? h('b', 'Inputs') : null, wires, colorPick(a, new Set([m.index]), m.color), m.uprate ? h('p.small.muted', 'Runs at audio rate: it gets an audio signal.') : null));
  }
  const redraw = () => { top(); canvas.refresh(); inspector(); };
  // orange, the unit's colour of audio-rate logic, in place of the first Nord Modular's grey
  root.append(h('div.pb-page', { style: { '--k-slave': '#ef7d22' } }, bar, vars, h('div.pb-main', list, canvas.el, side))); canvas.el.style.setProperty('--k-slave', '#ef7d22');
  redraw(); requestAnimationFrame(() => canvas.drawWires());
  const offs = [u.on('patch', (i) => { if (i === u.at) redraw(); }), u.on('state', top), u.on('values', (i, t) => { if (i !== u.at || t.area === F.SET || (t.variation != null && t.variation !== variation())) return; canvas.showValues(t.area, t.module); if (side.shown === `${t.area}:${t.module}`) side.controls?.get(t.param)?.setValue?.(t.value); }), g.transport?.on?.('connection', () => redraw())];
  // the page is as tall as what is left above the audition keyboard
  const page = root.querySelector('.pb-page'), main = root.closest('main'), fit = () => { if (main) { const y = page.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop; page.style.height = `${Math.max(420, main.clientHeight - y - 14)}px`; } };
  const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((l) => { if (l.some((e) => e.target === main)) fit(); canvas.settle(); }); seen?.observe(canvas.el); if (main) seen?.observe(main);
  if (!u.live) u.L.auto();
  return { destroy() { for (const f of offs) f?.(); seen?.disconnect(); }, canvas, unit: u };
}

// ---- the Knobs page
export function knobsPage(root, g) {
  addStyles(); const u = Unit.of(g), box = h('div.col'); root.append(box); let page = 0, globalPage = 0;
  const targets = (p) => [...SETTINGS.flatMap((s, i) => s.params.slice(0, i ? undefined : 8).map((_, n) => { const t = { area: F.SET, module: i + 1, param: n }; return [key(t), nameOfTarget(p, t)]; })), ...AREAS.flatMap(({ key: a }) => p.areas[a].modules.flatMap((m) => MODULES[m.type].params.map((_, n) => { const t = { area: a, module: m.index, param: n }; return [key(t), nameOfTarget(p, t)]; })))];
  const key = (t) => (t ? `${t.slot ?? ''}:${t.area}:${t.module}:${t.param}` : ''), read = (v) => { const [slot, area, module, param] = v.split(':'); return { area: +area, module: +module, param: +param, led: 0, ...(slot === '' ? {} : { slot: +slot }) }; };
  const picker = (all, now, text, set, label) => { const s = h('select', { 'aria-label': label, onchange: () => set(s.value) }, h('option', { value: '' }, 'Nothing'), now ? h('option', { value: key(now), hidden: true }, text(now)) : ''), fill = () => { if (s.filled) return; s.filled = true; for (const [v, l] of all()) s.append(h('option', { value: v }, l)); s.value = key(now); }; s.addEventListener('pointerdown', fill, { once: true }); s.addEventListener('focus', fill, { once: true }); s.value = key(now); return s; };
  const pageTabs = (now, set, label) => h('div.tabs.pb-slots', { role: 'tablist', 'aria-label': label }, K.KNOB_PAGES.map((l, i) => h(`button${i === now ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': i === now, onclick: () => { set(i); draw(); } }, l)));
  const grid = (list, first, all, text, set) => h('div.pb-grid', Array.from({ length: 8 }, (_, i) => first * 8 + i).map((n) => h('div.pfield', h('span.p-label', `Knob ${n % 8 + 1}`), picker(all, list[n], text, (v) => set(n, v), K.knobName(n)))));
  function draw() {
    const p = u.patch, v = p.head.variation, all = () => targets(p), text = (t) => nameOfTarget(p, t), dials = p.settings[0][v], morphs = p.morphs[v] || [], q = u.perf;
    const globalText = (t) => `${SLOTS[t.slot]}: ${nameOfTarget(u.slots[t.slot].want, t)}`, globalAll = () => u.slots.flatMap((s, i) => (s.known ? targets(s.want).map(([k, l]) => [`${i}${k}`, `${SLOTS[i]}: ${l}`]) : []));
    clear(box).append(h('div.row', slotTabs(u, draw), h('b', p.name || '(no name)')),
      h('div.card.col', h('h2', 'Knob pages'), pageTabs(page, (i) => { page = i; }, 'Knob page'), grid(p.knobs, page, all, text, (n, x) => u.change(null, (r) => { if (x) assign.knob(r, read(x), n); else r.knobs[n] = null; }))),
      h('div.card.col', h('h2', `Morphs of variation ${v + 1}`), h('div.row', K.MORPH_NAMES.map((l, i) => { const src = SETTINGS[0].params[8 + i], name = p.labels.find((x) => x.param === 8 + i); return h('div.col', knob({ label: l, value: dials[i], min: 0, max: 127, format: (x) => K.settingText(0, i, x), onChange: (x) => u.value(`morph${i}`, F.SET, 1, i, x) }),
        selectField({ label: 'Played by', value: dials[8 + i], options: Array.from({ length: src[1] + 1 }, (_, x) => ({ value: x, label: K.settingText(0, 8 + i, x) })), onChange: (x) => u.value(null, F.SET, 1, 8 + i, x) }),
        name?.texts ? h('input', { type: 'text', value: name.texts[0], maxLength: F.LABEL, size: 8, 'aria-label': `Name of ${l}`, title: `Its name on the unit, up to ${F.LABEL} characters`, onchange: (ev) => u.change(null, (r) => { r.labels.find((x) => x.param === 8 + i).texts[0] = F.cleanName(ev.target.value, F.LABEL); }) }) : null); }))),
      h('div.card.col', h('h2', `Morphed values (${morphs.length} of ${MORPHED})`), morphs.length ? h('div.table-wrap', h('table', h('thead', h('tr', h('th', 'Value'), h('th', 'Morph'), h('th', 'Now'), h('th', 'Morph fully up'), h('th', ''))), h('tbody', morphs.map((x) => { const m = moduleOf(p, x), now = m?.values[x.param] ?? 0, max = m ? K.maxOf(m.type, x.param) : 127; return h('tr', h('td', nameOfTarget(p, x)), h('td', K.MORPH_NAMES[x.morph]), h('td', m ? K.textOf(m, x.param, now) : ''), h('td', m ? K.textOf(m, x.param, Math.max(0, Math.min(max, now + x.range))) : ''), h('td', h('button.btn.small', { onclick: () => assignDialog(u, { area: x.area, module: x.module, param: x.param }, x.morph) }, 'Change…'))); })))) : h('p.small.muted', 'None. Right-click a value on the Patch page to give it to a morph.')),
      h('div.card.col', h('h2', 'MIDI controllers'), h('div.pb-grid', [...p.controls].sort((a, b) => a.cc - b.cc).map((c) => h('div.pfield', h('span.p-label', `CC ${c.cc}`), F.FIXED.includes(c.cc) ? h('span', { title: 'Fixed in every patch' }, text(c)) : picker(all, c, text, (x) => u.change(null, (r) => { r.controls = r.controls.filter((o) => o.cc !== c.cc); if (x) assign.control(r, read(x), c.cc); }), `CC ${c.cc}`)))), h('p.small.muted', 'To add one, right-click a value on the Patch page.')),
      h('div.card.col', h('h2', 'Global knob pages'), h('p.small.muted', 'Kept with the performance: knobs that reach all four slots. The unit uses them when Knobs on the Performance page says Global.'), pageTabs(globalPage, (i) => { globalPage = i; }, 'Global knob page'), grid(q.knobs, globalPage, globalAll, globalText, (n, x) => u.changePerf((r) => { r.knobs[n] = x ? read(x) : null; }))),
      h('div.card.col', h('h2', 'Notes'), h('textarea', { rows: 5, value: p.text, 'aria-label': 'Notes', onchange: (ev) => u.change(null, (r) => { r.text = ev.target.value.replace(/\r?\n/g, '\r\n'); }) }), h('p.small.muted', 'A text that the unit keeps with the patch.')));
  }
  draw(); const offs = [u.on('patch', (i) => { if (i === u.at) draw(); }), u.on('perf', draw)]; return { destroy() { for (const f of offs) f?.(); } };
}

// ---- the USB link page
export function linkPage(root, g) {
  const u = Unit.of(g), { L } = u, box = h('div.card.col', { style: { marginTop: '12px' } }), run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') u.report(err, 'USB link'); } };
  const draw = () => {
    const busy = L.state === 'opening';
    clear(box).append(h('div', h('strong', L.open ? STATE_TEXT.open : STATE_TEXT[L.state])), L.why ? h('div.c-warn.small', L.why) : '', h('div.row.wrap',
      L.open ? h('button.btn', { onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: busy || L.state === 'unsupported', title: 'Select the Nord Modular G2 in the list that opens; once is enough', onclick: run(() => L.connect({ ask: true })) }, 'Connect'),
      h('button.btn', { disabled: !L.open || !!g.job, title: 'The slot, the performance and the settings, into their pages', onclick: run(async () => { await u.first(); toast('Read.', 'good', 1500); }) }, 'Read again'),
      h('button.btn', { disabled: !L.open || !!g.job, title: 'Every stored patch and performance and the settings, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump')));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB link')),
    h('p', 'The G2 edits live, stores and names its memory only over its own USB connection. Tested with its OS in an emulator, not yet with a real G2: make a complete dump first.'),
    h('p', 'Windows needs its WinUSB driver for the G2.'),
    shortNote('Windows does not choose this driver by itself for the G2. A driver tool can set it: select the Nord Modular G2 there, then WinUSB. It takes the place of Clavia\'s driver, and Clavia\'s own editor then stops seeing the G2. To go back: Device Manager, the G2, Uninstall device with "Delete the driver", then install Clavia\'s driver again. Not tried on a real unit. macOS needs no driver. On Linux, allow the unit with a udev rule: SUBSYSTEM=="usb", ATTR{idVendor}=="0ffc", ATTR{idProduct}=="0002", TAG+="uaccess". Close other programs that use the G2. Without the link, files work, and whole patches go over MIDI.'),
    box); draw(); const offs = [L.on('change', draw), g.on?.('job', draw)]; return { destroy: () => offs.forEach((f) => f?.()) };
}
