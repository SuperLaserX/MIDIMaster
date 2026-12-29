// The Head Library panel of a device's Branch Library: browse the registered sub-libraries, load a
// patch into this device's editor (exactly for the same model, translated for another model of a
// family with a translator), store it into a memory slot, send stored SysEx, and add the editor's
// data or a recorded dump to the Head Library.

import { h, clear, toast, dialog, confirmDialog, keepScroll } from '../../../core/ui/dom.js';
import { splitSysex } from '../../../core/midi/describe.js';
import { importSysex } from '../../../core/mainlib/importers.js';
import { CATEGORY_LABEL } from '../../../core/mainlib/categories.js';
import { patchFromObject, objectFromPatch, dataPatch, dataMessages } from '../../patches.js';
import { asList } from '../objects.js';
import { translationView, filterRows, filterBar, chooseSub, folderStatus, kindLabel, settingsView, subLabel } from '../../../core/ui/mainlib.js';
import { deviceRef, newSubName } from '../../../core/mainlib/format.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { fitFor, sendToDevice, fileActions, runFileAction, sendKeeps, sendAsks } from '../sendto.js';
import { auditionSwitch, patchRows } from '../audition.js';
import { choicesForm, settleChoices, rememberOpen, openBadge } from './choices.js';
import { fullDumpSteps } from '../fulldump.js';
import { UNIT_KINDS, registerUnits } from '../../../core/mainlib/logue-units.js';
import { icon } from '../../../core/ui/icons.js';
import { entryName } from '../dumpjob.js';
import { withArticle } from '../../../core/article.js';

/**
 * The bank of a Branch Library entry, for "each bank its own sub-library": a complete dump saved before its steps
 * named their bank (step.entry) kept one entry per request, e.g. 128 EX5 entries "Internal 1 voice 1"...; those
 * go to the bank of the step that made them ("Internal 1"). Any other entry is a bank of its own.
 */
export function bankNamer(def) {
  const byName = new Map();
  for (const s of fullDumpSteps(def) || []) if (s.entry && s.label) byName.set(entryName(s.label), entryName(s.entry));
  return (name) => byName.get(name) || name;
}
/** Whether a Branch Library entry carries the name a complete dump gives a bank (not one the user chose). */
const isBank = (def, name) => (fullDumpSteps(def) || []).some((s) => [s.entry, s.label].some((x) => x && entryName(x) === name));

/**
 * Head Library patches of a Branch Library entry: its SysEx, or for a file kind (def.files) whose entry gives
 * patches(bytes) -> [{object, name, data, tags}], those as patches of the editor's objects.
 */
export async function entryPatchesOf(g, e) {
  const def = g.def;
  const kind = e.kind && e.kind !== 'sysex' ? (def?.files || []).find((k) => k.kind === e.kind) : null;
  if (!kind) return patchesOfMessages(g, e.name, sysexMessages(e.bytes));
  const out = [];
  for (const p of (await kind.patches?.(e.bytes, e)) || []) {
    const obj = def.objects?.find((o) => o.key === p.object);
    if (obj) out.push(patchFromObject(g.entry, def, obj, p.data, { name: p.name, tags: p.tags || [], source: { file: e.name, ...(p.slot ? { slot: p.slot } : {}) } }));
  }
  return out;
}

/** Head Library patches from SysEx messages of this device. */
export async function patchesOfMessages(g, name, msgs) {
  // the dump came from this device: its unreadable SysEx stays its data, its sub-library is a device one
  if (g.def?.recognise) return (await importSysex(msgs, { file: name, hint: g.entry.id, device: g.entry.id })).patches;
  return [dataPatch(g.entry, name, msgs, { source: { file: name } })];
}

/**
 * Add Branch Library entries to the Head Library with the defaults and no dialog (the Complete dump tick and the
 * button of a saved dump's message, dumpjob.js): each bank its own new sub-library, named after the device.
 * User units go to the one sub-library for them, each once (core/mainlib/logue-units.js).
 * Returns {patches, subs, units, known}: how many patches went into how many new sub-libraries, how many new user units were
 * added, and how many were there already.
 */
export async function addEntriesQuiet(g, lib, entries) {
  const def = g.def;
  const bankOf = bankNamer(def);
  const banks = new Map(); // bank name -> entries, in order
  for (const e of entries) { const b = bankOf(e.name); if (!banks.has(b)) banks.set(b, []); banks.get(b).push(e); }
  let patches = 0;
  let subs = 0;
  let units = 0;
  let known = 0;
  let done = 0;
  try {
    for (const [bank, list] of banks) {
      let found = [];
      for (const e of list) {
        g.setBusy(1, `Adding to the Head Library ${++done}/${entries.length}: ${e.name}`);
        found.push(...await entryPatchesOf(g, e));
      }
      const own = found.filter((p) => p.unit);
      if (own.length) { const r = await registerUnits(lib, own); units += r.added; known += r.known; found = found.filter((p) => !p.unit); }
      if (!found.length) continue;
      const sub = await lib.createSub(newSubName(bank, { model: g.entry.model, bank: isBank(def, bank), subs: lib.subs() }), { device: deviceRef(g.entry) });
      subs++;
      await lib.addPatches(sub, found, []);
      patches += found.length;
    }
  } finally { g.setBusy(0); }
  return { patches, subs, units, known };
}

const PAGE = 200;
const categoryText = (r) => (r.unit ? UNIT_KINDS[r.unit.kind] ?? 'Unknown' : CATEGORY_LABEL[r.category] || r.category); // of a user unit: what it is
// performances (and combinations, multis) are not listed here: the panel offers sounds (2026-11-30)
const PERFORMANCE_KINDS = ['performance', 'combination', 'multi'];

/**
 * g: the device module; sendMessages(title, msgs, {asked}): the Branch Library's sender (progress, pacing, the
 * definition's sendQuestion unless `asked`: this panel asked its own question for the send).
 * Returns {el, addMessages(name, msgs), destroy()}.
 */
export function mainLibraryPanel(g, { sendMessages }) {
  const el = h('div.card.col.ml-panel');
  const st = { lib: null, rows: [], f: { q: '', sub: '', device: '', type: '', category: '', kind: '' }, onlyLoadable: true, limit: PAGE, open: null, cur: null, openTimer: null, destroyed: false, checked: new Set(),
    subTicked: new Set(), subQ: '', subMine: null }; // the sub-library list: ticked ids, name filter, this device's only

  // ------------------------------------------------------------ the sub-libraries, to unregister in bulk
  // The user, 2026-12-02: "I'm trying to bulk delete sub-libraries from my branch library ... select several and
  // unregister them all in bulk". A folded list under the panel head: this device's sub-libraries (or all), a name
  // filter, Select all, Unregister N. Made once, so the filter keeps its focus; only the list is drawn again.
  const subsList = h('div');
  const subFilter = h('input', { type: 'search', placeholder: 'Filter by name', 'aria-label': 'Filter the sub-libraries by name', oninput: () => { st.subQ = subFilter.value; renderSubs(); } });
  const mineBox = h('input', { type: 'checkbox', onchange: () => { st.subMine = mineBox.checked; renderSubs(); } });
  const subsCount = h('span.small.muted');
  const subsEl = h('details.ml-subs', h('summary', 'Sub-libraries ', subsCount),
    h('div.row.ml-subs-tools', subFilter, h('label.row.small', mineBox, `Only the ${g.entry.model}'s`)), subsList);
  const mine = (s) => s.device?.id === g.entry.id;
  function renderSubs() {
    const lib = st.lib;
    if (!lib) return;
    const subs = lib.subs();
    if (st.subMine === null) st.subMine = subs.some(mine); // this device's own first, when it has any
    mineBox.checked = st.subMine;
    for (const id of [...st.subTicked]) if (!subs.some((s) => s.id === id)) st.subTicked.delete(id);
    const counts = new Map();
    for (const r of st.rows) counts.set(r.sub, (counts.get(r.sub) || 0) + 1);
    const q = st.subQ.trim().toLowerCase();
    const listed = subs.filter((s) => (!st.subMine || mine(s)) && (!q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    const ticked = subs.filter((s) => st.subTicked.has(s.id));
    const allShown = !!listed.length && listed.every((s) => st.subTicked.has(s.id));
    const tick = (on, list) => { for (const s of list) { if (on) st.subTicked.add(s.id); else st.subTicked.delete(s.id); } keepScroll(subsEl, renderSubs); };
    subsCount.textContent = `${subs.length}${ticked.length ? `, ${ticked.length} ticked` : ''}`;
    clear(subsList).append(
      h('div.row.ml-bulk',
        h('button.btn.small', { disabled: !listed.length, onclick: () => tick(!allShown, listed) }, allShown ? 'Select none' : `Select all ${q || st.subMine ? 'shown ' : ''}(${listed.length})`),
        ticked.length ? h('button.btn.small', { onclick: () => tick(false, ticked) }, `Clear selection (${ticked.length})`) : null,
        h('button.btn.small.danger', { disabled: !ticked.length, title: 'Remove the ticked sub-libraries from the Head Library. Their files stay in the library folder until Find detached files on the Head Library page deletes them.', onclick: guard(() => unregisterSubs(ticked), 'Unregister') }, ticked.length ? `Unregister ${ticked.length}...` : 'Unregister...')),
      listed.length ? h('div.table-wrap.ml-subs-table', h('table.list',
        h('thead', h('tr', h('th', h('input', { type: 'checkbox', title: 'Select all shown', checked: allShown, onchange: (e) => tick(e.target.checked, listed) })), h('th', 'Sub-library'), h('th', 'Device'), h('th', 'Patches'))),
        h('tbody', listed.map((s) => {
          const box = h('input', { type: 'checkbox', checked: st.subTicked.has(s.id), onclick: (ev) => ev.stopPropagation(), onchange: () => tick(box.checked, [s]) });
          return h('tr', { onclick: () => tick(!st.subTicked.has(s.id), [s]) },
            h('td', box), h('td', s.name), h('td.small', s.device?.model || h('span.muted', 'mixed')), h('td.mono', String(counts.get(s.id) ?? 0)));
        })))) : h('div.small.muted', subs.length ? 'No sub-library matches.' : 'No sub-libraries yet.'));
  }
  async function unregisterSubs(subs) {
    const lib = st.lib;
    const local = lib.state === 'none';
    const names = subs.slice(0, 5).map((s) => `"${s.name}"`).join(', ') + (subs.length > 5 ? ` and ${subs.length - 5} more` : '');
    const msg = local
      ? `Unregister deletes ${names}: ${subs.length === 1 ? 'it is' : 'they are'} kept only in this browser (no library folder is selected yet). Continue?`
      : `Remove ${subs.length} sub-librar${subs.length === 1 ? 'y' : 'ies'} from the Head Library (${names})? Their files stay in the library folder until Find detached files on the Head Library page deletes them.`;
    if (!(await confirmDialog(`Unregister ${subs.length} sub-librar${subs.length === 1 ? 'y' : 'ies'}`, msg, local ? 'Delete' : 'Unregister', true))) return;
    g.setBusy(1, `Unregistering ${subs.length} sub-libraries`);
    try { await lib.unregisterMany(subs.map((s) => s.id)); } finally { g.setBusy(0); }
    for (const s of subs) st.subTicked.delete(s.id);
    if (subs.some((s) => s.id === st.f.sub)) st.f.sub = '';
    toast(`${subs.length} sub-librar${subs.length === 1 ? 'y' : 'ies'} unregistered.`, 'good');
  }
  const keyOf = (r) => `${r.sub}/${r.id}`;
  const def = g.def;
  let off = null;
  const guard = (fn, context) => async (...a) => { try { await fn(...a); } catch (err) { g.error(err, context); } };

  // Audition, the same switch as on the Head Library page: a selected sound goes to the edit buffer at once
  const au = auditionSwitch({ device: () => g, lib: () => st.lib, redraw: render, gone: () => st.destroyed, error: (err, context) => g.error(err, context) });
  const detailBox = h('div');
  const offPorts = g.transport?.on?.('connection', () => { if (st.lib && !st.destroyed) render(); }); // the switch follows the MIDI output

  const shell = g.host.shell;
  shell.mainLibrary().then((lib) => {
    if (st.destroyed) return;
    st.lib = lib;
    off = lib.on(() => refresh());
    refresh();
  }).catch((err) => { clear(el).append(h('h2', 'Head Library'), h('div.notice.bad', `The Head Library could not be opened: ${err.message}`)); });

  async function refresh() {
    st.rows = await st.lib.allRows();
    render();
  }

  /** How row `r` fits this device: {obj, mode: 'native'|'translate'} | {mode: 'data'} | null. */
  const fit = (r) => fitFor(g, r);

  function render() {
    const lib = st.lib;
    const subs = lib.subs();
    // the list keeps its scroll position when it is drawn again (ticking a patch, opening one)
    const top = el.querySelector?.('.ml-table')?.scrollTop || 0;
    const sounds = st.rows.filter((r) => !PERFORMANCE_KINDS.includes(r.kind));
    const base = st.onlyLoadable ? sounds.filter((r) => fit(r)) : sounds;
    const shown = filterRows(base, st.f);
    const page = shown.slice(0, st.limit);
    const subName = new Map(subs.map((s) => [s.id, s.name]));
    const only = h('label.row.small', h('input', { type: 'checkbox', checked: st.onlyLoadable, onchange: (e) => { st.onlyLoadable = e.target.checked; st.limit = PAGE; render(); } }), `Only what the ${g.entry.model} can load`);
    const checkedShown = shown.filter((r) => st.checked.has(keyOf(r)));
    const all = h('input', {
      type: 'checkbox', title: 'Select all shown (a whole sub-library or the search results)', checked: !!shown.length && shown.every((r) => st.checked.has(keyOf(r))),
      onchange: () => { for (const r of shown) { if (all.checked) st.checked.add(keyOf(r)); else st.checked.delete(keyOf(r)); } render(); },
    });
    // always there while patches are listed (disabled with none ticked), so ticking the first does not move the list
    const bulk = page.length ? h('div.row.ml-bulk',
      h('b', `${checkedShown.length} selected`),
      h('button.btn.small.primary', { disabled: !checkedShown.length, title: checkedShown.length === 1 ? `Send it to the ${g.entry.model}'s edit buffer, or store it` : `Store them into ${g.entry.model} memory slots one after another`, onclick: guard(() => sendToDevice(g, lib, checkedShown), 'Send') }, `Send to the ${g.entry.model}...`),
      h('button.btn.small', { disabled: !checkedShown.length, onclick: () => { st.checked.clear(); render(); } }, 'Clear selection')) : null;
    const hadFocus = typeof document !== 'undefined' && !!document.activeElement?.classList?.contains('ml-rows');
    const list = page.length ? patchRows({
      rows: page, keyOf, id: 'ml-panel-row', cur: () => st.cur, setCur: (k) => { st.cur = k; },
      head: [h('th', all), h('th', 'Name'), h('th.roomy', 'Category'), h('th.roomy', 'From'), h('th.roomy', 'Kind'), h('th', 'Loads as'), h('th', '')],
      cells: (r) => cells(r, subName),
      moved: (r) => { if (au.on) au.want(r); clearTimeout(st.openTimer); if (st.open) st.openTimer = setTimeout(() => (st.destroyed ? null : openRow(r)), 250); }, // open details follow the keys
      click: (r) => { list.mark(r); if (au.on) au.want(r); openRow(r); },
      open: openRow, once: (r) => { if (g.connected) au.want(r, 0); },
    }) : null;
    au.show();
    clear(el).append(
      h('div.card-head.row', h('h2.grow', 'Head Library'),
        subs.length ? au.button() : null,
        h('button.btn.small', { title: `Save what the editor pages hold (read from the ${g.entry.model} or loaded) as Head Library patches`, onclick: guard(addEditorData, 'Add to Head Library') }, 'Add editor data...'),
        h('a.btn.small', { href: '#/library', title: 'Import files, manage sub-libraries and the library folder' }, 'Open Head Library')),
      folderStatus(lib, 0),
      subs.length ? (renderSubs(), subsEl) : null,
      subs.length ? null : h('div.small.muted', 'No sub-libraries yet. Import files on the Head Library page, or add this device\'s data with "Add editor data" or a dump\'s "Add to Head Library".'),
      subs.length ? h('div.row', only) : null,
      subs.length ? filterBar(base, st.f, () => { st.limit = PAGE; render(); }, { subs }) : null,
      subs.length ? h('div.small.muted', `Tick patches (or all shown: a sub-library or search results), then click Send to store them on the ${g.entry.model}. Patches of other models are translated.`) : null,
      bulk,
      au.line,
      au.kept,
      subs.length ? (list ? h('div.table-wrap.ml-table', list.el) : h('div.empty', st.rows.length ? 'Nothing matches.' : 'The Head Library is empty.')) : null,
      list ? h('div.small.muted.key-hints',
        h('span', h('kbd', icon('arrow-up', { label: 'Up' })), h('kbd', icon('arrow-down', { label: 'Down' })), ' Move'),
        h('span', h('kbd', 'Enter'), ' Open'),
        g.connected ? h('span', h('kbd', 'Space'), ` Send to the ${g.entry.model}`) : null) : null,
      shown.length > page.length ? h('button.btn.small', { onclick: () => { st.limit += PAGE * 3; render(); } }, `Show more (${shown.length - page.length} not shown)`) : null,
      detailBox);
    showDetail();
    if (hadFocus) list?.focus();
    const t = el.querySelector?.('.ml-table');
    if (t && top) t.scrollTop = top;
  }

  function cells(r, subName) {
    const m = fit(r);
    const badge = !m ? h('span.badge', 'no translator')
      : m.mode === 'native' ? h('span.badge.live', `${m.obj.label}`)
        : m.mode === 'translate' ? h('span.badge.ram', { title: `From the ${r.model} through the shared synth model` }, `${m.obj.label}, translated`)
          : m.mode === 'file' ? h('span.badge.live', m.file.label)
            : h('span.badge', 'SysEx');
    const canStore = m?.obj?.slots?.store;
    const box = h('input', { type: 'checkbox', checked: st.checked.has(keyOf(r)), disabled: !m?.obj, onclick: (ev) => ev.stopPropagation(), onchange: () => { if (box.checked) st.checked.add(keyOf(r)); else st.checked.delete(keyOf(r)); render(); } });
    return [
      h('td', box),
      h('td', r.name, h('div.small.muted', subName.get(r.sub) || ''), h('div.brief.small.muted', [categoryText(r), r.model, kindLabel(r.kind)].filter(Boolean).join(', '))),
      h('td.small.roomy', categoryText(r)),
      h('td.small.roomy', r.model),
      h('td.small.roomy', kindLabel(r.kind)),
      h('td', badge, openBadge(r.open?.[g.entry.id] || 0, `Translation choices for the ${g.entry.model} left for later: Load it to set them`)),
      h('td.row', { onclick: (ev) => ev.stopPropagation() },
        m?.obj ? h('button.btn.small.primary', { title: 'Put it in the editor (nothing is sent)', onclick: guard(() => load(r), 'Load') }, 'Load') : null,
        ...fileActions(m).map((a) => h('button.btn.small.primary', { title: a.title, onclick: guard(() => runFileAction(g, st.lib, r, a), a.label) }, a.label)),
        m?.obj?.sendAll ? h('button.btn.small', { title: sendKeeps(m.obj) ? `Load it and send it to the ${g.entry.model}. This replaces data in its memory: it asks first.` : `Load it and send it to the ${g.entry.model}'s edit buffer (heard at once; no memory slot changes)`, onclick: guard(() => sendToBuffer(r), 'Send to device') }, 'Send to device') : null,
        canStore ? h('button.btn.small', { title: `Write it into ${withArticle(g.entry.model)} memory slot`, onclick: guard(() => storeTo(r), 'Store') }, 'Store to...') : null,
        m?.mode === 'data' ? h('button.btn.small', { title: `Send the stored SysEx to the ${g.entry.model}`, onclick: guard(() => sendData(r), 'Send') }, 'Send') : null)];
  }

  function showDetail() { clear(detailBox); if (st.open) detailBox.append(detail()); }

  function detail() {
    const { row: r, patch } = st.open;
    return h('div.card.col',
      h('div.card-head.row', h('h2.grow', patch.name, h('span.small.muted', `  ${patch.device.model}, ${kindLabel(patch.kind)}`)), h('button.btn.small', { onclick: () => { clearTimeout(st.openTimer); st.open = null; showDetail(); } }, 'Close')),
      settingsView(patch, { open: 2 }),
      r.samples ? h('div.small.muted', `${r.samples} sample(s): play them on the Head Library page.`) : null);
  }

  const openRow = guard(async (r) => {
    clearTimeout(st.openTimer);
    const patch = await st.lib.getPatch(r.sub, r.id);
    if (!patch) { toast('That patch file is not reachable. Reconnect the library folder.', 'warn'); return; }
    st.open = { row: r, patch };
    showDetail();
  }, 'Open');

  /** The patch converted for this device: {patch, obj, data, mode, report} or null. */
  async function convert(r) {
    const m = fit(r);
    const patch = await st.lib.getPatch(r.sub, r.id);
    if (!patch) { toast('That patch file is not reachable. Reconnect the library folder.', 'warn'); return null; }
    const res = m?.obj ? objectFromPatch(g.entry, def, m.obj, patch) : null;
    if (!res) { toast(`The ${g.entry.model} cannot load "${patch.name}".`, 'warn'); return null; }
    return { patch, obj: m.obj, sub: r.sub, ...res };
  }

  const lossy = (rep) => rep.approximated.length || rep.dropped.length;

  /**
   * A translated patch's report and open choices, asked before it is loaded or sent (only when something
   * is lost or open). False when cancelled; otherwise the answers are written into c.data and kept.
   */
  async function confirmTranslation(c, verb) {
    if (c.mode !== 'translate' || !(lossy(c.report) || c.choices.length)) return true;
    const form = choicesForm(c.choices);
    const ok = await dialog(`${verb} "${c.patch.name}" from the ${c.patch.device.model}`, h('div.col', translationView(c.report, c.mode), form.el), [
      { label: 'Cancel', value: false }, { label: verb, value: true, primary: true }]);
    if (!ok) return false;
    if (c.choices.length) await answer(c, form.read());
    return true;
  }

  /** Write the answers into c.data and keep them (the patch's decisions, "Always use this"). */
  async function answer(c, answered) {
    c.choices = answered;
    c.pending = await settleChoices({ lib: st.lib, sub: c.sub, patch: c.patch, deviceId: g.entry.id, obj: c.obj, data: c.data, answered, from: c.patch.device.model, to: g.entry.model });
  }

  const openNote = (c) => (c.pending?.length ? ` ${c.pending.length} choice(s) left open: the page shows them.` : '');
  const remember = (c, r) => rememberOpen(g, c.obj, { sub: r.sub, id: r.id, name: c.patch.name, from: c.patch.device.model, choices: c.choices });

  async function load(r) {
    const c = await convert(r);
    if (!c) return;
    if (!(await confirmTranslation(c, 'Load'))) return;
    g.setObjectData(c.obj.key, c.data);
    remember(c, r);
    toast(`"${c.patch.name}" is in the ${c.obj.page || c.obj.label} page${c.mode === 'translate' ? ` (translated from the ${c.patch.device.model})` : ''}. Nothing was sent: use its send or store buttons to put it on the ${g.entry.model}.${openNote(c)}`, 'info', 6000);
    g.nav(c.obj.key);
  }

  /** Load a patch and send it to the device's edit buffer (obj.sendAll). A send that writes what the unit keeps asks first. */
  async function sendToBuffer(r) {
    if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
    const c = await convert(r);
    if (!c) return;
    if (!(await confirmTranslation(c, 'Send'))) return;
    // a whole send that writes into the unit's memory asks first (sendAll.question or sendAll.memory: sendto.js sendAsks)
    const q = sendAsks(g, c.obj, c.data);
    if (q && !(await confirmDialog(c.obj.sendAll.label || 'Send', q, c.obj.sendAll.label || 'Send', true))) return;
    g.setObjectData(c.obj.key, c.data);
    remember(c, r);
    await sendMessages(`"${c.patch.name}" to the ${q ? g.entry.model : 'edit buffer'}`, asList(c.obj.sendAll.build(c.data, g.ctx)).map((m) => Uint8Array.from(m)), { asked: !!q });
  }

  async function storeTo(r) {
    const c = await convert(r);
    if (!c) return;
    const s = c.obj.slots;
    const banks = (typeof s.banks === 'function' ? s.banks(g.ctx) : s.banks).filter(([b]) => s.writable?.(b, g.ctx) !== false);
    if (!banks.length) { toast(`The ${g.entry.model} has no writable ${s.label || c.obj.label} bank.`, 'warn'); return; }
    const bankSel = h('select', banks.map(([v, l]) => h('option', { value: v }, l)));
    const bankKey = () => (banks.find(([v]) => String(v) === bankSel.value) ?? banks[0])[0]; // a number or a text
    const slotSel = h('select');
    const fillSlots = () => {
      const b = bankKey();
      const count = typeof s.count === 'function' ? s.count(b, g.ctx) : s.count;
      const names = g.slotNames?.[c.obj.key];
      clear(slotSel).append(...Array.from({ length: count }, (_, i) => {
        const n = names?.get(`${b}:${i}`);
        return h('option', { value: i }, `${s.slotLabel ? s.slotLabel(b, i) : i + 1}${n ? `  ${n}` : ''}`);
      }));
    };
    bankSel.addEventListener('change', fillSlots);
    fillSlots();
    const form = choicesForm(c.choices);
    const ok = await dialog(`Store "${c.patch.name}"`, h('div.col',
      h('div.row', h('label.field', 'Bank', bankSel), h('label.field', 'Slot', slotSel)),
      h('p.small.c-warn', 'This replaces what is in that slot on the unit.'),
      c.mode === 'translate' ? translationView(c.report, c.mode) : null, form.el), [
      { label: 'Cancel', value: false }, { label: 'Store', value: true, danger: true }]);
    if (!ok) return;
    if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
    if (c.choices.length) await answer(c, form.read());
    const bank = bankKey();
    const i = Number(slotSel.value);
    const label = s.slotLabel ? s.slotLabel(bank, i) : String(i + 1);
    await sendMessages(`"${c.patch.name}" to ${label}`, asList(s.store(bank, i, g.ctx, c.data)).map((m) => Uint8Array.from(m)));
    if (s.name) g.setSlotName(c.obj.key, bank, i, s.name(c.data) ?? '');
  }

  async function sendData(r) {
    const patch = await st.lib.getPatch(r.sub, r.id);
    if (!patch) return;
    await sendMessages(`"${patch.name}"`, splitSysex(dataMessages(patch)));
  }

  // ------------------------------------------------------------ adding to the library
  async function addEditorData() {
    const objs = (def?.objects || []).filter((o) => g.loadedKeys.has(o.key) && g.objectData[o.key] && o.params?.length);
    if (!objs.length) { toast(`Nothing is in the editor yet: read the ${g.entry.model} on the Connect page, or open a patch.`, 'warn'); return; }
    const boxes = objs.map((o) => h('input', { type: 'checkbox', checked: true }));
    const r = await dialog('Add editor data to the Head Library', h('div.col',
      h('p.small.muted', 'Each selected object becomes one Head Library patch with all its settings.'),
      objs.map((o, i) => h('label.row', boxes[i], `${o.label}${o.name ? `: ${o.name(g.objectData[o.key])}` : ''}`))), [
      { label: 'Cancel', value: false }, { label: 'Next', value: true, primary: true }]);
    if (!r) return;
    const chosen = objs.filter((_, i) => boxes[i].checked);
    if (!chosen.length) return;
    const patches = chosen.map((o) => patchFromObject(g.entry, def, o, g.objectData[o.key], { source: { file: `${g.entry.model} editor`, slot: o.label } }));
    await addTo(patches, [], `${g.entry.model} sounds`);
  }

  const entryPatches = (e) => entryPatchesOf(g, e);
  const patchesOf = (name, msgs) => patchesOfMessages(g, name, msgs);

  /** Add SysEx messages (a recorded dump or part of one) to the Head Library. */
  async function addMessages(name, msgs) {
    if (!st.lib) { toast('The Head Library is still opening.', 'warn'); return; }
    const patches = await patchesOf(name, msgs);
    if (!patches.length) { toast('Nothing in it to add.', 'warn'); return; }
    await addTo(patches, [], name);
  }

  /**
   * Add several Branch Library entries (e.g. the banks of a complete dump) in one go, asked with one dialog:
   * each bank becomes its own sub-library (named after the bank, with this device), or all go into one. A bank is
   * an entry, or the entries a complete dump kept one per sound (bankNamer).
   */
  async function addEntries(entries) {
    if (!st.lib) { toast('The Head Library is still opening.', 'warn'); return; }
    if (!entries.length) return;
    const lib = st.lib;
    const bankOf = bankNamer(def);
    const nameFor = (n) => newSubName(n, { model: g.entry.model, bank: isBank(def, n), subs: lib.subs() });
    const banks = new Map(); // bank name -> entries, in order
    for (const e of entries) { const b = bankOf(e.name); if (!banks.has(b)) banks.set(b, []); banks.get(b).push(e); }
    const subs = lib.subs().sort((a, b) => (b.device?.id === g.entry.id) - (a.device?.id === g.entry.id));
    const modeSel = h('wa-radio-group', { value: banks.size > 1 ? 'each' : 'one', orientation: 'vertical', 'aria-label': 'Sub-libraries' },
      h('wa-radio', { value: 'each' }, banks.size > 1 ? `Each bank its own sub-library (${banks.size})` : 'Its own sub-library'),
      h('wa-radio', { value: 'one' }, 'All into one sub-library'));
    const subSel = h('select', [h('option', { value: '', selected: true }, 'New sub-library...'), ...subs.map((x) => h('option', { value: x.id }, subLabel(x)))]);
    const nameInp = h('input', { type: 'text', value: nameFor(banks.size === 1 ? [...banks.keys()][0] : '') });
    const nameRow = h('label.field', 'Name of the new sub-library', nameInp);
    const oneBox = h('div.col', h('label.field', 'Sub-library', subSel), nameRow);
    const sync = () => { const one = (modeSel.value || 'each') === 'one'; oneBox.hidden = !one; nameRow.hidden = subSel.value !== ''; };
    modeSel.addEventListener('change', sync);
    subSel.addEventListener('change', sync);
    sync();
    const r = await dialog(`Add ${entries.length === 1 ? `"${entries[0].name}"` : `${entries.length} dumps`} to the Head Library`, h('div.col',
      h('div.small.muted', { title: entries.map((e) => e.name).join(', ') }, `From the ${g.entry.model}: ${entries.slice(0, 6).map((e) => e.name).join(', ')}${entries.length > 6 ? ', ...' : ''}.`),
      modeSel, oneBox), [
      { label: 'Cancel', value: null },
      { label: 'Add', primary: true, value: () => ({ mode: modeSel.value || 'each', sub: subSel.value, name: nameInp.value.trim() }) }]);
    if (!r) return;
    let target = r.mode === 'one' ? r.sub || null : null;
    let n = 0;
    let subsMade = 0;
    let there = 0;
    let done = 0;
    try {
      for (const [bank, list] of banks) {
        // one bank: its entries' patches together, added in one go
        let patches = [];
        for (const e of list) {
          g.setBusy(1, `Adding to the Head Library ${++done}/${entries.length}: ${e.name}`);
          patches.push(...await entryPatches(e));
        }
        const once = await lib.sortUnits(patches); // a user unit that the library has already is not added again
        patches = once.keep;
        there += once.known.length;
        if (!patches.length) continue;
        let sub = target;
        if (!sub) {
          sub = await lib.createSub(r.mode === 'one' ? r.name || nameFor('') : nameFor(bank), { device: deviceRef(g.entry) });
          subsMade++;
          if (r.mode === 'one') target = sub;
        }
        await lib.addPatches(sub, patches, []);
        n += patches.length;
      }
    } finally { g.setBusy(0); }
    toast(`Added ${n} patch${n === 1 ? '' : 'es'} from ${entries.length} dump${entries.length === 1 ? '' : 's'}${r.mode === 'one' ? ` to "${lib.subs().find((x) => x.id === target)?.name || ''}"` : ` as ${subsMade} sub-librar${subsMade === 1 ? 'y' : 'ies'}`}.${there ? ` ${there} user unit${there === 1 ? ' was' : 's were'} there already.` : ''}`, 'good', 6000);
  }

  async function addTo(patches, samples, name) {
    const once = await st.lib.sortUnits(patches);
    if (once.known.length) { patches = once.keep; toast(`The library has ${once.known.length} of these user units already.`, 'info', 5000); if (!patches.length) return; }
    const counts = {};
    for (const p of patches) counts[p.kind] = (counts[p.kind] || 0) + 1;
    const what = Object.entries(counts).map(([k, n]) => `${n} ${kindLabel(k).toLowerCase()}${n === 1 ? '' : 's'}`).join(', ');
    const sub = await chooseSub(st.lib, 'Add to the Head Library', { name, bank: isBank(def, name), okLabel: 'Add', note: `${what}.`, device: g.entry });
    if (!sub) return;
    await st.lib.addPatches(sub, patches, samples);
    toast(`Added ${what} to "${st.lib.subs().find((s) => s.id === sub)?.name}".`, 'good');
  }

  return { el, addMessages: guard(addMessages, 'Add to Head Library'), addEntries: guard(addEntries, 'Add to Head Library'), destroy() { st.destroyed = true; au.stop(); clearTimeout(st.openTimer); offPorts?.(); off?.(); } };
}
