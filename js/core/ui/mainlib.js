// Head Library pieces shared by the global page (js/shell/mainlibrary.js) and the Head Library
// panel of a device's Branch Library: a patch's settings, import and translation reports, sample
// playback, the patch filters and a sub-library chooser.

import { h, toast, dialog } from './dom.js';
import { icon } from './icons.js';
import { CATEGORIES, CATEGORY_LABEL } from '../mainlib/categories.js';
import { ALL_TYPES } from '../mainlib/devicetypes.js';
import { DEF_IDS, DEVICES, loadDef, getDevice } from '../../devices/registry.js';
import { newSubName, deviceRef } from '../mainlib/format.js';
import { modeFor } from '../../devices/patches.js';
import { deviceIndex, rowOf, traitsOfRow } from '../../devices/deviceindex.js';
import { sameDevice, compatibleIds } from '../mainlib/compatible.js';
import { withArticle } from '../article.js';

const KIND_LABELS = { patch: 'Patch', performance: 'Performance', program: 'Program', system: 'System', data: 'Data', sample: 'Sample', rhythm: 'Rhythm', motion: 'Motion', combination: 'Combination', global: 'Global', keymap: 'Keymap', setup: 'Setup', 'drum-kit': 'Drum kit', 'velocity-map': 'Velocity map', 'pressure-map': 'Pressure map', 'intonation-table': 'Intonation table', 'qa-bank': 'Quick Access bank', song: 'Song', wavetable: 'Wavetable', multisample: 'Multisample', 'sample-map': 'Sample map', 'module-preset': 'Module preset', 'logue-unit': 'Logue unit' };
export const kindLabel = (k) => KIND_LABELS[k] || (k ? k[0].toUpperCase() + k.slice(1) : '');
const plural = (n, word) => `${n} ${word.toLowerCase()}${n === 1 ? '' : 's'}`;

/** A patch's settings: one collapsible block per group, label and shown value. */
export function settingsView(patch, { open = 3 } = {}) {
  const groups = Object.entries(patch.settings || {});
  if (!groups.length) return h('div.small.muted', 'No settings stored.');
  return h('div.ml-settings', groups.map(([g, kv], i) => h('details', { open: i < open },
    h('summary', g, h('span.small.muted', ` ${Object.keys(kv).length}`)),
    h('div.ml-kv', Object.entries(kv).flatMap(([k, v]) => [h('span.muted', k), h('span', String(v))])))));
}

/** The report of an import: what each file held, per device, and what was left out. */
export function importReportView(report) {
  if (!report?.length) return null;
  return h('div.table-wrap.ml-report', h('table.list',
    h('thead', h('tr', h('th', 'File'), h('th', 'Read as'), h('th', 'Contents'), h('th', 'Note'))),
    h('tbody', report.map((e) => h('tr',
      h('td.small', e.file || ''),
      h('td', e.device || ''),
      h('td.small', Object.entries(e.counts || {}).filter(([, n]) => n).map(([k, n]) => plural(n, kindLabel(k))).join(', ')),
      h('td.small' + (e.error ? '.c-bad' : '.muted'), e.error || e.note || ''))))));
}

/** What a translation kept, approximated and left out. */
export function translationView(report, mode) {
  if (!report) return null;
  const list = (title, items, cls) => (items?.length ? h('div.col', h('b' + cls, `${title} (${items.length})`), h('ul.ml-list', items.map((x) => h('li.small', x)))) : null);
  return h('div.col.ml-translation',
    h('div.small.muted', mode === 'native' ? 'Same model: the patch data is loaded exactly as saved.' : 'Another model: the settings went through the shared synth model.'),
    list('Mapped', report.mapped, ''), list('Same feature, another name', report.same, '.c-good'),
    list('Approximated', report.approximated, '.c-warn'), list('Left out', report.dropped, '.c-bad'));
}

export function categorySelect(value, onchange) {
  const sel = h('select', { onchange: () => onchange(sel.value) }, CATEGORIES.map(([id, label]) => h('option', { value: id, selected: id === value }, label)));
  return sel;
}

export const categoryOf = (id, source = 'manual') => ({ id, label: CATEGORY_LABEL[id] || id, source });

// ------------------------------------------------------------ samples
let playing = null;
/** Play one of a patch's samples (WAV in the sub-library). */
export async function playSample(lib, subId, sample) {
  if (playing) { playing.pause(); playing = null; }
  const s = await lib.getSample(subId, sample.id);
  if (!s) { toast(`The audio of "${sample.name || sample.id}" is not reachable. Reconnect the library folder.`, 'warn'); return; }
  const url = URL.createObjectURL(new Blob([s.bytes], { type: 'audio/wav' }));
  const a = new Audio(url);
  a.onended = () => URL.revokeObjectURL(url);
  playing = a;
  try { await a.play(); } catch (err) { toast(`Cannot play it: ${err.message}`, 'warn'); }
}

export function samplesView(lib, subId, patch) {
  if (!patch.samples?.length) return null;
  return h('div.col',
    h('b', `Samples (${patch.samples.length})`),
    h('div.ml-samples', patch.samples.map((s) => h('div.row',
      h('button.btn.small', { title: 'Play', 'aria-label': 'Play', onclick: () => playSample(lib, subId, s) }, icon('play')),
      h('span.grow', s.name || s.id),
      s.rate ? h('span.small.muted', `${s.rate} Hz`) : null))));
}

// ------------------------------------------------------------ where a patch can go
/**
 * Devices (and their object) a patch can be loaded into: [{id, model, object, label, mode}]. Read from the table of what
 * each editor accepts (devices/deviceindex.js); only a definition that has no row there yet is loaded.
 */
export async function targetsFor(patch) {
  const table = await deviceIndex(), out = [];
  for (const id of DEF_IDS) {
    const entry = getDevice(id);
    let row = table[id];
    if (!row) { try { const def = await loadDef(id); row = def && rowOf(def); } catch { row = null; } } // one that does not load is skipped
    if (!row) continue;
    // a file of the device that its definition takes with its own actions (def.files, action.headLibrary: PLUG-OUT files)
    const file = patch.device?.id === id && patch.native?.bytes ? row.f?.find(([kind]) => kind === patch.kind) : null;
    if (file) { out.push({ id, model: entry.model, object: null, label: file[1], mode: 'native' }); continue; }
    // the unit's own sound: the object it came from first
    const home = row.o.filter((o) => o[0] === patch.kind);
    for (const o of [...home, ...row.o.filter((x) => !home.includes(x))]) {
      const obj = traitsOfRow(o, row.o), mode = modeFor(entry, { deviceIds: row.n }, obj, patch);
      if (mode) { out.push({ id, model: entry.model, object: obj.key, label: obj.label, mode }); break; }
    }
  }
  return out;
}

// ------------------------------------------------------------ filters
export function filterRows(rows, f) {
  const words = (f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (f.sub && r.sub !== f.sub) return false;
    if (f.device && !sameDevice(f.device, r.device)) return false; // compatible devices count too (JP-8000 / JP-8080)
    if (f.type && !(r.types || []).includes(f.type)) return false;
    if (f.category && r.category !== f.category) return false;
    if (f.kind && r.kind !== f.kind) return false;
    if (!words.length) return true;
    const hay = `${r.name} ${r.model} ${CATEGORY_LABEL[r.category] || ''} ${(r.tags || []).join(' ')} ${r.subName || ''}`.toLowerCase();
    // every word must be there; "#word" looks in the tags only (a tag that starts with it)
    const tags = (r.tags || []).map((t) => String(t).toLowerCase());
    return words.every((w) => (w.length > 1 && w[0] === '#' ? tags.some((t) => t.startsWith(w.slice(1))) : hay.includes(w)));
  });
}

/** The device choices of a filter: the devices of `rows` and the devices compatible with them (a search for
 *  either finds both), as [id, model] by model. */
function deviceChoices(rows) {
  const out = new Map();
  for (const r of rows) {
    if (!r.device || out.has(r.device)) continue;
    out.set(r.device, r.model || r.device);
    for (const id of compatibleIds(r.device)) if (!out.has(id)) out.set(id, getDevice(id)?.model || id);
  }
  return [...out].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
}

const SEARCH = new WeakMap(); // filter -> the search line drawn last for it

/** Filter controls over `rows` (which decide the choices); onChange() after every change. */
export function filterBar(rows, f, onChange, { subs = null } = {}) {
  const opt = (v, l, cur) => h('option', { value: v, selected: v === cur }, l);
  const uniq = (fn) => [...new Map(rows.map((r) => [fn(r)[0], fn(r)[1]])).entries()].filter(([v]) => v).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const sel = (key, all, choices) => {
    const s = h('select', { onchange: () => { f[key] = s.value; onChange(); } }, opt('', all, f[key]), choices.map(([v, l]) => opt(v, l, f[key])));
    return s;
  };
  // the page may draw the bar again after each letter: the search line of the new bar takes the focus and the cursor over
  const typed = () => {
    const had = typeof document !== 'undefined' && document.activeElement === q, at = q.selectionStart;
    f.q = q.value;
    onChange();
    const now = SEARCH.get(f);
    if (had && now && now !== q && q.isConnected === false) { now.focus(); if (at != null) now.setSelectionRange?.(at, at); }
  };
  const q = h('input', { type: 'search', placeholder: 'Search names, tags...', 'aria-label': 'Search names and tags', value: f.q || '', oninput: (ev) => { if (!ev?.isComposing) typed(); }, oncompositionend: () => typed() });
  SEARCH.set(f, q);
  const types = ALL_TYPES.filter((t) => rows.some((r) => (r.types || []).includes(t)));
  return h('div.row.ml-filters', q,
    subs ? sel('sub', 'All sub-libraries', subs.map((s) => [s.id, subLabel(s)])) : null,
    sel('device', 'All devices', deviceChoices(rows)),
    sel('type', 'All device types', types.map((t) => [t, t])),
    sel('category', 'All categories', CATEGORIES.filter(([id]) => rows.some((r) => r.category === id)).map(([id, l]) => [id, l])),
    sel('kind', 'All kinds', uniq((r) => [r.kind, kindLabel(r.kind)])));
}

// ------------------------------------------------------------ devices and sub-libraries
/** A sub-library's name with its device: "Alan M set (JP-8000)". */
export const subLabel = (s) => `${s.name}${s.device?.model ? ` (${s.device.model})` : ''}`;

/**
 * A device picker: devices with an editor first, then every catalog device by maker.
 * first: [value, label] of a leading option (e.g. ['', 'Detect from the data']).
 */
export function deviceSelect(value = '', { first = ['', 'No device (mixed)'], onchange } = {}) {
  const mapped = new Set(DEF_IDS);
  const byMaker = new Map();
  for (const d of DEVICES) {
    if (mapped.has(d.id) || !d.openable) continue;
    if (!byMaker.has(d.maker)) byMaker.set(d.maker, []);
    byMaker.get(d.maker).push(d);
  }
  const opt = (d) => h('option', { value: d.id, selected: d.id === value }, `${d.maker} ${d.model}`);
  const sel = h('select.ml-dev', { onchange: () => onchange?.(sel.value) },
    first ? h('option', { value: first[0], selected: !value }, first[1]) : null,
    h('optgroup', { label: 'Devices with an editor' }, DEF_IDS.map(getDevice).filter(Boolean).map(opt)),
    [...byMaker].sort((a, b) => a[0].localeCompare(b[0])).map(([maker, list]) => h('optgroup', { label: maker }, list.map(opt))));
  return sel;
}

/**
 * Ask for a sub-library: one of the registered ones or (allowNew) a new one with a name.
 * device: the catalog entry the data comes from; a new sub-library gets it as its device, and that
 * device's sub-libraries are listed first. The new one is chosen at first (the user, 2026-12-23), unless preferNew is
 * false (moving patches); bank: `name` is a bank of the device (newSubName). Returns the sub-library id, or null.
 */
export async function chooseSub(lib, title, { allowNew = true, name = '', okLabel = 'OK', note = null, device = null, preferNew = true, bank = false } = {}) {
  const offered = newSubName(name, { model: device?.model, bank, subs: lib.subs() });
  const subs = lib.subs().sort((a, b) => (b.device?.id === device?.id && !!device) - (a.device?.id === device?.id && !!device));
  const sel = h('select', [
    allowNew ? h('option', { value: '', selected: preferNew || !subs.length }, 'New sub-library...') : null,
    ...subs.map((s, i) => h('option', { value: s.id, selected: !i && !(allowNew && preferNew) }, subLabel(s))),
  ]);
  const nameInp = h('input', { type: 'text', value: offered });
  const nameRow = h('label.field', `Name of the new sub-library${device ? ` (${withArticle(device.model)} sub-library)` : ''}`, nameInp);
  const sync = () => { nameRow.hidden = sel.value !== ''; };
  sel.addEventListener('change', sync);
  sync();
  const r = await dialog(title, h('div.col', note ? h('p.small.muted', note) : null, h('label.field', 'Sub-library', sel), allowNew ? nameRow : null), [
    { label: 'Cancel', value: null },
    { label: okLabel, primary: true, value: () => ({ id: sel.value, name: nameInp.value.trim() }) },
  ]);
  if (!r) return null;
  if (r.id) return r.id;
  if (!allowNew) return null;
  return lib.createSub(r.name || offered, { device: deviceRef(device) });
}

/** One line telling where the library is kept, for headers. */
export function folderStatus(lib, pending) {
  if (lib.state === 'connected') return h('span.small', 'Folder: ', h('b', lib.folderName), pending ? h('span.c-warn', ` (${pending} file(s) waiting)`) : null);
  if (lib.state === 'disconnected') return h('span.small.c-warn', `Folder "${lib.folderName}" needs permission again${pending ? `; ${pending} change(s) wait for it` : ''}.`);
  return h('span.small.muted', 'No folder selected yet: the library is kept in this browser.');
}

