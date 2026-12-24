// Head Library: patches of every device in one place, as readable JSON in a folder the user picks
// (js/core/mainlib/). Sub-libraries are created by importing files (.syx .mid .krz .wav .json and
// disk images .iso .bin/.cue .img), or registered from another folder; any device's Branch Library can
// open them, and a patch loads into another model when a translator exists.

import { h, clear, toast, confirmDialog, dialog, downloadBlob, pickFiles, safeFileName, keepScroll, badge } from '../core/ui/dom.js';
import { pageState, savePageState } from '../core/settings.js';
import { importFiles, importSysex, IMPORTABLE } from '../core/mainlib/importers.js';
import { originalFile } from '../core/mainlib/packs/index.js';
import { fromBase64, newSubName, deviceRef } from '../core/mainlib/format.js';
import { findDuplicates, applyDedup, addKnown, skipKnown } from '../core/mainlib/dedup.js';
import { sameDevice } from '../core/mainlib/compatible.js';
import { splitSysex } from '../core/midi/describe.js';
import { dataMessages } from '../devices/patches.js';
import { CATEGORY_LABEL } from '../core/mainlib/categories.js';
import { loadDef, getDevice } from '../devices/registry.js';
import { sendToDevice, fitFor, fileActions, runFileAction, auditionPatch, auditionKept, auditionPutBack } from '../devices/generic/sendto.js';
import { icon } from '../core/ui/icons.js';
import { equivalentsCard } from './equivalents.js';
import { choicesForm, alwaysGroups, openBadge } from '../devices/generic/views/choices.js';
import { setChoices } from '../devices/patches.js';
import {
  settingsView, importReportView, categorySelect, categoryOf, samplesView, targetsFor, filterRows, filterBar,
  chooseSub, folderStatus, kindLabel, subLabel, deviceSelect, translationView,
} from '../core/ui/mainlib.js';

// the filters, kept between sessions (core/settings.js pageState)
const STORE = 'mainlibFilter';
const SUB_STORE = 'mainlibSubSearch';
const FILTER_KEYS = ['q', 'sub', 'device', 'type', 'category', 'kind'];
/** The filter values of a stored object: texts under the known names only. */
const storedFilter = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => FILTER_KEYS.includes(k) && typeof v === 'string'));
const SUB_SORTS = [
  ['name', 'Name'], ['device', 'Device'], ['count', 'Most patches'], ['matches', 'Most matches'],
  ['newest', 'Newest first'], ['oldest', 'Oldest first'],
];
const PAGE = 300;
const SPLIT_STORE = 'midimaster.importSplit';
/** How a folder import is split into sub-libraries (the user, 2026-12-03: "everything just gets dumped together"). */
const SPLITS = [
  ['one', 'as one sub-library', 'Everything in the folder goes into one sub-library'],
  ['top', 'one per top folder', 'A sub-library for each folder in the selected folder, with its sub-folders. Files beside those folders go into one named after the selected folder.'],
  ['folder', 'one per folder', 'A sub-library for each folder that holds files, named by its path'],
  ['file', 'one per file', 'A sub-library for each file, named after it (sound banks)'],
];
/** The folders (names from the imported folder down) each imported file was found in. */
const DIRS = new WeakMap();
const canPickFolders = typeof window !== 'undefined' && !!window.showDirectoryPicker;

export function mainLibraryView(root, shell) {
  const saved = storedFilter(pageState(STORE));
  const savedSubs = pageState(SUB_STORE);
  const st = {
    lib: null, rows: [], subInfo: new Map(), pending: 0,
    f: { q: '', sub: '', device: '', type: '', category: '', kind: '', ...saved },
    // the sub-library search: patch criteria looked for in every sub-library, and the list order
    sf: { q: '', device: '', type: '', category: '', kind: '', ...storedFilter(savedSubs.sf), sub: '' },
    subSort: SUB_SORTS.some(([v]) => v === savedSubs.sort) ? savedSubs.sort : 'name',
    open: null, // {row, patch}
    checked: new Set(), // `${sub}:${id}`
    limit: PAGE, busy: false, report: null, destroyed: false,
    subChecked: new Set(), // sub-libraries ticked for merging
    importDevice: '', // device the imported files are from ('' = detect)
    importInto: '', // the sub-library imports go into ('' = a new one each time)
    importSplit: (() => { try { return localStorage.getItem(SPLIT_STORE) || 'one'; } catch { return 'one'; } })(), // SPLITS
    dedup: null, // {sub, mode, sameDevice, prefer, groups, running}
    equiv: false, // the Equivalents card is open
    show: { import: false, folder: false }, // the cards behind the two buttons of the page head
    cur: null, // the row the list's keys are on (keyOf)
  };
  const saveFilter = () => savePageState(STORE, st.f);
  const saveSubSearch = () => savePageState(SUB_STORE, { sf: st.sf, sort: st.subSort });
  // A stored filter value that no patch has any more (its sub-library was removed) is dropped: the list would be empty
  // with the filter's own list showing "All".
  const settleFilters = () => {
    for (const f of [st.f, st.sf]) for (const k of ['device', 'type', 'category', 'kind']) if (f[k] && !filterRows(st.rows, { [k]: f[k] }).length) f[k] = '';
  };
  const filtered = () => FILTER_KEYS.some((k) => st.f[k]);
  const clearFilter = () => { for (const k of FILTER_KEYS) st.f[k] = ''; st.limit = PAGE; saveFilter(); renderBrowse(); renderSubs(); };
  const keyOf = (r) => `${r.sub}:${r.id}`;

  const folderBox = h('div.card.col');
  const subsBox = h('div.card.col');
  const importBox = h('div.card.col');
  const browseBox = h('div.card.col');
  const dedupBox = h('div.card.col', { hidden: true });
  const equivBox = h('div', { hidden: true });
  let equiv = null; // the Equivalents card (equivalents.js), made when the library is open
  const detailBox = h('div.ml-detail', { hidden: true });

  // ------------------------------------------------------------ status: what the page is doing
  // One line under the title, kept in view while the page scrolls: opening and reading the library, and every job
  // with progress (merge, move, import, duplicates...). The user, 2026-12-02: "it looks like nothing is happening".
  const statusText = h('span.grow');
  const statusBar = h('wa-progress-bar', { label: 'Progress' });
  const statusLine = h('div.ml-status', { hidden: true, role: 'status', 'aria-live': 'polite' }, h('wa-spinner'), statusText, statusBar);
  /** Show what is going on (frac 0-1, or null for no measure); status(null) hides the line. */
  function status(text, frac = null) {
    statusLine.hidden = !text;
    if (!text) return;
    statusText.textContent = text;
    if (frac === null) statusBar.setAttribute('indeterminate', '');
    else { statusBar.removeAttribute('indeterminate'); statusBar.value = Math.round(frac * 100); }
  }

  // The patches come first: finding a sound is what the page is for. Import and the library folder are behind two
  // buttons of the page head; their cards open by themselves when they need the person (showCards).
  const openCard = (which, box) => {
    st.show[which] = !st.show[which];
    showCards();
    if (!box.hidden) { box.scrollIntoView?.({ block: 'nearest' }); box.querySelector?.('button:not(:disabled), select, input')?.focus?.(); }
  };
  const FOLDER_TITLE = 'Where the library is saved on this computer';
  const importBtn = h('button.btn.toggle', { type: 'button', 'aria-expanded': 'false', title: 'Add files, folders, archives or disk images to the library', onclick: () => openCard('import', importBox) }, icon('file-import'), 'Import');
  const folderBtn = h('button.btn.toggle', { type: 'button', 'aria-expanded': 'false', title: FOLDER_TITLE, onclick: () => openCard('folder', folderBox) }, icon('folder-open'), 'Library folder');
  root.append(
    h('div.row.ml-head', h('h1.grow', 'Head Library'), importBtn, folderBtn),
    h('div.sub', 'Patches of all devices in one place. Send a patch to its own model, or to another model through a translator.'),
    statusLine,
    importBox, folderBox, equivBox, dedupBox,
    h('div.row.editor-split', h('div.grow', browseBox), detailBox),
    subsBox);

  // ------------------------------------------------------------ loading
  // the cards stay hidden (not empty squares) until the library has been read once; the status line says why
  const cards = [folderBox, subsBox, importBox, browseBox];
  for (const c of cards) c.hidden = true;
  /** Which cards are open: Import while it works, shows a report or the library is empty; the folder when it needs the person. */
  function showCards() {
    if (!st.loaded) return;
    const lib = st.lib, empty = !st.rows.length;
    const needImport = empty || !!st.report || (st.busy && st.busyWhere === 'import');
    // the folder: open when the browser must be allowed to use it again, and on an empty library (the first use);
    // patches kept in this browser only are said by a mark on its button
    const needFolder = lib.state === 'disconnected' || ((lib.state === 'none' || !canPickFolders) && empty);
    const unsaved = canPickFolders && lib.state === 'none' && st.pending > 0;
    folderBtn.classList.toggle('attn', unsaved);
    folderBtn.setAttribute('title', unsaved ? `${st.pending} file(s) are kept in this browser only. Select a library folder to save them on this computer.` : FOLDER_TITLE);
    importBox.hidden = !(st.show.import || needImport);
    folderBox.hidden = !(st.show.folder || needFolder);
    subsBox.hidden = false;
    browseBox.hidden = false;
    for (const [btn, box] of [[importBtn, importBox], [folderBtn, folderBox]]) {
      btn.classList.toggle('on', !box.hidden);
      btn.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
    }
  }
  status('Opening the Head Library...');
  let off = null;
  shell.mainLibrary().then((lib) => {
    if (st.destroyed) return;
    st.lib = lib;
    off = lib.on(() => refresh());
    refresh();
  }).catch((err) => {
    status(null);
    folderBox.hidden = false;
    clear(folderBox).append(h('div.notice.bad', `The Head Library could not be opened: ${err.message}`));
  });

  let refreshing = null;
  async function refresh() {
    if (refreshing) { refreshing.again = true; return; }
    refreshing = { again: false };
    // the first read always shows its progress; a later one (after a change) only when it takes a while
    const first = !st.loaded;
    const t0 = Date.now();
    try {
      const lib = st.lib;
      st.pending = await lib.pendingCount();
      st.rows = [];
      st.subInfo = new Map();
      const all = lib.subs();
      for (const [i, s] of all.entries()) {
        if (!st.busy && (first || Date.now() - t0 > 400)) status(`${first ? 'Loading the Head Library' : 'Updating the list'}: sub-library ${i + 1} of ${all.length}`, all.length ? i / all.length : null);
        let sub = null;
        try { sub = await lib.getSub(s.id); } catch { /* not reachable */ }
        const rows = (sub?.patches || []).map((r) => ({ sub: s.id, subName: s.name, ...r }));
        st.rows.push(...rows);
        st.subInfo.set(s.id, { count: rows.length, devices: [...new Set(rows.map((r) => r.model))], reachable: !!sub, created: sub?.created || '' });
      }
      if (st.f.sub && !st.subInfo.has(st.f.sub)) st.f.sub = '';
      settleFilters();
      for (const k of [...st.checked]) if (!st.rows.some((r) => keyOf(r) === k)) st.checked.delete(k);
      for (const k of [...st.subChecked]) if (!st.subInfo.has(k)) st.subChecked.delete(k);
      if (st.open && !st.rows.some((r) => keyOf(r) === keyOf(st.open.row))) st.open = null;
      if (first) st.loaded = true;
      showCards();
      renderFolder(); renderSubs(); renderImport(); renderEquiv(); renderDedup(); renderBrowse(); renderDetail();
      if (!st.busy) status(null);
      st.refreshErrors = 0;
    } catch (err) {
      // the library changed while it was being read (e.g. a merge removing a sub-library): read it again
      st.refreshErrors = (st.refreshErrors || 0) + 1;
      if (st.refreshErrors <= 3) refreshing.again = true; else shell.error(err, 'Head Library');
    } finally {
      const again = refreshing.again;
      refreshing = null;
      if (again && !st.destroyed) refresh();
      else if (!st.busy && !st.destroyed) status(null);
    }
  }

  const guard = (fn, context) => async (...a) => { try { await fn(...a); } catch (err) { shell.error(err, context); } };

  // ------------------------------------------------------------ folder
  function renderFolder() {
    const lib = st.lib;
    const btns = [];
    if (!canPickFolders) {
      clear(folderBox).append(h('h2', 'Library folder'), h('div.notice.warn', 'This browser cannot save to a folder: the library stays in this browser only. To keep it in a folder, use Chrome or Edge.'));
      return;
    }
    if (lib.state === 'none') btns.push(h('button.btn.primary', { onclick: guard(chooseFirst, 'Library folder') }, 'Select library folder'));
    if (lib.state === 'disconnected') btns.push(h('button.btn.primary', { onclick: guard(reconnect, 'Reconnect') }, 'Reconnect folder'));
    if (lib.state !== 'none') btns.push(h('button.btn', { onclick: guard(changeLocation, 'Library folder') }, 'Change location...'));
    else if (st.pending) btns.push(h('span.small.muted', `${st.pending} file(s) not saved there yet.`));
    clear(folderBox).append(
      h('div.card-head.row', h('h2.grow', 'Library folder'), ...btns),
      folderStatus(lib, st.pending),
      h('div.small.muted', lib.state === 'none'
        ? 'Select or create a folder for the Head Library. MIDIMaster saves each patch there as a JSON file and each sample as a WAV file. You can read, back up or share these files.'
        : 'MIDIMaster saves each change to this folder at once.'));
  }

  async function chooseFirst() {
    if (await st.lib.chooseFolder('merge')) toast(`The Head Library is in "${st.lib.folderName}".`, 'good');
  }

  async function reconnect() {
    if (await st.lib.reconnect()) toast('Folder reconnected. Pending changes are saved.', 'good');
    else toast('The browser did not allow the folder.', 'warn');
  }

  async function changeLocation() {
    const how = await dialog('Change location', h('div.col',
      h('p', 'Move the library to another folder, or open a Head Library that is already in another folder.'),
      h('p.small.muted', 'Move copies the library to the new folder. The old folder stays as it is.')), [
      { label: 'Cancel', value: null },
      { label: 'Open a library there', value: 'open' },
      { label: 'Move the library there', value: 'copy', primary: true },
    ]);
    if (!how) return;
    if (how === 'copy' && st.lib.state !== 'connected' && !(await st.lib.reconnect())) { toast('Allow the current folder first, so its files can be copied.', 'warn'); return; }
    setBusy(how === 'copy' ? 'Copying the library...' : 'Opening the library...');
    try {
      if (await st.lib.chooseFolder(how)) toast(how === 'copy' ? `The library is now in "${st.lib.folderName}".` : `Opened the library in "${st.lib.folderName}".`, 'good');
    } finally { setBusy(null); }
  }

  // ------------------------------------------------------------ sub-libraries
  /** True when the sub-library search has any criterion. */
  const searching = () => Object.values(st.sf).some(Boolean);

  /** The sub-libraries in the chosen order; while searching, only those with matching patches. */
  function listedSubs() {
    const info = (s) => st.subInfo.get(s.id) || {};
    const matches = new Map();
    if (searching()) for (const r of filterRows(st.rows, st.sf)) matches.set(r.sub, (matches.get(r.sub) || 0) + 1);
    let list = st.lib.subs();
    // a sub-library is listed when it holds matching patches; a search by device alone also lists the sub-libraries
    // made for that device, even with none (an emptied one shows 0: the user, 2026-12-02, looked for "Altitude 3
    // Trance" under JP-8080; its patches had been merged into another sub-library)
    const byDeviceOnly = !!st.sf.device && !st.sf.q && !st.sf.type && !st.sf.category && !st.sf.kind;
    if (searching()) list = list.filter((s) => matches.get(s.id) || (byDeviceOnly && sameDevice(st.sf.device, s.device?.id)));
    const by = {
      name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
      device: (a, b) => (a.device?.model || '\uffff').localeCompare(b.device?.model || '\uffff') || by.name(a, b),
      count: (a, b) => (info(b).count || 0) - (info(a).count || 0) || by.name(a, b),
      matches: (a, b) => (matches.get(b.id) || 0) - (matches.get(a.id) || 0) || by.name(a, b),
      newest: (a, b) => String(info(b).created).localeCompare(String(info(a).created)) || by.name(a, b),
      oldest: (a, b) => String(info(a).created).localeCompare(String(info(b).created)) || by.name(a, b),
    };
    return { list: list.sort(by[st.subSort] || by.name), matches };
  }

  /** Open the patches of sub-library `id` ('' = all) that match the sub-library search. */
  function showMatches(id) {
    st.f = { ...st.f, ...st.sf, sub: id };
    st.limit = PAGE;
    saveFilter();
    renderSubs();
    renderBrowse();
    browseBox.scrollIntoView?.({ block: 'start' });
  }

  function renderSubs() {
    const lib = st.lib;
    const { list: subs, matches } = listedSubs();
    const all = lib.subs();
    const ticked = all.filter((s) => st.subChecked.has(s.id));
    const total = [...matches.values()].reduce((a, b) => a + b, 0);
    const sortSel = h('select', { title: 'Order of the list', onchange: () => { st.subSort = sortSel.value; saveSubSearch(); renderSubs(); } },
      SUB_SORTS.map(([v, l]) => h('option', { value: v, selected: v === st.subSort }, `Sort: ${l}`)));
    const search = all.length ? h('div.col.ml-subsearch',
      h('div.row',
        filterBar(st.rows, st.sf, () => { saveSubSearch(); renderSubs(); }),
        sortSel),
      searching() ? h('div.row.small',
        h('span', `${total} matching patch(es) in ${subs.filter((s) => matches.get(s.id)).length} of ${all.length} sub-libraries${subs.some((s) => !matches.get(s.id)) ? `; ${subs.filter((s) => !matches.get(s.id)).length} more made for this device hold none` : ''}.`),
        total ? h('a.link', { href: '#', onclick: (ev) => { ev.preventDefault(); showMatches(''); } }, 'Show them all') : null,
        h('a.link', { href: '#', onclick: (ev) => { ev.preventDefault(); st.sf = { q: '', device: '', type: '', category: '', kind: '' }; saveSubSearch(); renderSubs(); } }, 'Clear search')) : null) : null;
    // Select all: the sub-libraries the search lists (all of them without a search); ticks hidden by a search stay
    const allShown = !!subs.length && subs.every((s) => st.subChecked.has(s.id));
    const tickShown = (on) => { for (const s of subs) { if (on) st.subChecked.add(s.id); else st.subChecked.delete(s.id); } keepScroll(subsBox, renderSubs); };
    const allBox = h('input', { type: 'checkbox', checked: allShown, title: searching() ? 'Select all found' : 'Select all', onchange: () => tickShown(allBox.checked) });
    clear(subsBox).append(
      h('div.card-head.row', h('h2.grow', 'Sub-libraries', h('span.small.muted', ` ${all.length}`)),
        subs.length ? h('button.btn', { title: searching() ? 'Tick every sub-library the search found' : 'Tick every sub-library', onclick: () => tickShown(!allShown) },
          allShown ? 'Select none' : searching() ? `Select all ${subs.length} found` : `Select all (${subs.length})`) : null,
        ticked.length ? h('button.btn', { title: `Untick all ${ticked.length}, also those the search hides`, onclick: () => { st.subChecked.clear(); keepScroll(subsBox, renderSubs); } }, `Clear selection (${ticked.length})`) : null,
        ticked.length >= 2 ? h('button.btn.primary', { disabled: st.busy, title: 'Put the ticked sub-libraries together into one', onclick: guard(() => mergeSubs(ticked), 'Merge') }, `Merge ${ticked.length} sub-libraries...`) : null,
        ticked.length ? h('button.btn.danger', { disabled: st.busy, title: 'Remove the ticked sub-libraries from the Head Library. Their files stay until Find detached files deletes them.', onclick: guard(() => unregisterMany(ticked), 'Unregister') }, `Unregister ${ticked.length}...`) : null,
        all.length ? h('button.btn', { disabled: st.busy, title: 'Find and delete files that no sub-library uses: folders of unregistered sub-libraries, patch files that no index lists, unused samples.', onclick: guard(cleanDetached, 'Find detached files') }, 'Find detached files...') : null,
        h('button.btn', { onclick: guard(newSub, 'New sub-library') }, 'New sub-library'),
        canPickFolders ? h('button.btn', { title: 'Add a sub-library folder from another place. The folder stays where it is.', onclick: guard(registerFolder, 'Register') }, 'Register a folder...') : null),
      search,
      subs.length ? h('div.table-wrap', h('table.list',
        h('thead', h('tr', h('th', { title: 'Tick two or more to merge them' }, allBox), h('th', 'Name'), h('th', 'Device'), h('th', 'Patches'), searching() ? h('th', 'Matches') : null, h('th', 'Patches from'), h('th', 'Where'), h('th', ''))),
        h('tbody', subs.map((s) => {
          const info = st.subInfo.get(s.id) || {};
          const box = h('input', { type: 'checkbox', checked: st.subChecked.has(s.id), title: 'Tick two or more to merge them', onchange: () => { if (box.checked) st.subChecked.add(s.id); else st.subChecked.delete(s.id); keepScroll(subsBox, renderSubs); } });
          return h('tr' + (st.f.sub === s.id ? '.sel' : ''),
            h('td', box),
            h('td', h('a.link', { href: '#', title: searching() ? 'Show its matching patches' : 'Show its patches', onclick: (ev) => { ev.preventDefault(); if (searching()) showMatches(s.id); else { st.f.sub = st.f.sub === s.id ? '' : s.id; saveFilter(); renderSubs(); renderBrowse(); } } }, s.name),
              info.reachable === false ? h('div.small.c-warn', 'Files not reachable: reconnect the folder.') : null),
            h('td', s.device ? h('span.badge.live', s.device.model) : h('span.small.muted', 'mixed')),
            h('td.mono', String(info.count ?? '')),
            searching() ? h('td.mono', h('a.link', { href: '#', onclick: (ev) => { ev.preventDefault(); showMatches(s.id); } }, String(matches.get(s.id) || 0))) : null,
            h('td.small', (info.devices || []).join(', ')),
            h('td.small.muted', s.external ? `Own folder: ${s.folder || 'elsewhere'}` : lib.state === 'none' ? 'This browser (no folder yet)' : `${lib.folderName}/${s.path}`),
            h('td.row',
              h('button.btn.small', { title: 'Name and device', onclick: guard(() => editSub(s), 'Edit') }, 'Edit'),
              h('button.btn.small', { title: 'Save all patches of this sub-library in one JSON file', onclick: guard(() => exportSub(s), 'Export') }, 'Export'),
              h('button.btn.small.danger', { onclick: guard(() => unregister(s), 'Unregister') }, 'Unregister')));
        })))) : h('div.empty', all.length ? 'No sub-library has a matching patch.' : 'No sub-libraries yet. Import files below to make one, or register a sub-library folder.'),
      progressBox('subs'));
  }

  /** Name and device of a sub-library: {name, device} or null. */
  async function subDialog(title, { name = '', device = null } = {}, okLabel = 'OK') {
    const nameInp = h('input', { type: 'text', value: name });
    const devSel = deviceSelect(device?.id || '', { first: ['', 'No device (mixed)'] });
    setTimeout(() => nameInp.focus(), 30);
    const r = await dialog(title, h('div.col',
      h('label.field', 'Name', nameInp),
      h('label.field', 'Device', devSel),
      h('p.small.muted', 'The device the sub-library holds sounds for. Sub-libraries added from a device\'s Branch Library get that device.')), [
      { label: 'Cancel', value: null },
      { label: okLabel, primary: true, value: () => ({ name: nameInp.value.trim(), device: deviceRef(getDevice(devSel.value)) }) },
    ]);
    return r?.name ? r : null;
  }

  async function newSub() {
    const r = await subDialog('New sub-library', {}, 'Create');
    if (!r) return;
    st.f.sub = await st.lib.createSub(r.name, { device: r.device });
    saveFilter();
  }

  async function editSub(s) {
    const r = await subDialog(`Edit "${s.name}"`, { name: s.name, device: s.device }, 'Save');
    if (r) await st.lib.editSub(s.id, r);
  }

  async function mergeSubs(subs) {
    const largest = subs.slice().sort((a, b) => (st.subInfo.get(b.id)?.count || 0) - (st.subInfo.get(a.id)?.count || 0))[0];
    const target = h('select', subs.map((s) => h('option', { value: s.id, selected: s === largest }, `${subLabel(s)}, ${st.subInfo.get(s.id)?.count ?? 0} patches`)));
    const nameInp = h('input', { type: 'text', value: largest.name });
    target.addEventListener('change', () => { nameInp.value = subs.find((s) => s.id === target.value)?.name || ''; });
    const ok = await dialog(`Merge ${subs.length} sub-libraries`, h('div.col',
      h('label.field', 'Into', target),
      h('label.field', 'Name of the merged sub-library', nameInp),
      h('p.small.muted', 'Merge moves the patches and samples of the other sub-libraries into this one, and removes the others. The folder of an external sub-library is only unregistered. Then run "Find duplicates" to delete patches that were in more than one.')), [
      { label: 'Cancel', value: false }, { label: 'Merge', value: true, primary: true }]);
    if (!ok) return;
    const into = target.value;
    const others = subs.filter((s) => s.id !== into).map((s) => s.id);
    setBusy(`Merging ${subs.length} sub-libraries...`, 0, 'subs');
    let moved = 0;
    try {
      moved = await st.lib.mergeSubs(others, into, { onProgress: (d, n) => setBusy(`Moving ${d}/${n}`, d / n, 'subs') });
      const name = nameInp.value.trim();
      if (name && name !== st.lib.subs().find((s) => s.id === into)?.name) await st.lib.editSub(into, { name });
    } finally { setBusy(null); }
    st.subChecked.clear();
    st.f.sub = into;
    saveFilter();
    toast(`Merged: ${moved} item(s) moved.`, 'good');
  }

  async function registerFolder() {
    const id = await st.lib.registerFolder();
    if (id) { st.f.sub = id; saveFilter(); toast('Sub-library registered.', 'good'); }
  }

  async function exportSub(s) {
    setBusy(`Exporting "${s.name}"...`, 0, 'subs');
    const patches = [];
    try {
      const sub = await st.lib.getSub(s.id);
      for (const [i, r] of sub.patches.entries()) {
        setBusy(`Exporting "${s.name}": patch ${i + 1} of ${sub.patches.length}`, i / sub.patches.length, 'subs');
        const p = await st.lib.getPatch(s.id, r.id);
        if (p) patches.push(p);
      }
    } finally { setBusy(null); }
    downloadBlob(JSON.stringify(patches, null, 1), `${safeFileName(s.name)}.json`, 'application/json');
  }

  async function unregister(s) {
    const local = !s.external && st.lib.state === 'none';
    const msg = local
      ? `Unregister deletes "${s.name}": it is kept only in this browser (no library folder is selected yet). Continue?`
      : `Remove "${s.name}" from the Head Library? Its files stay ${s.external ? `in "${s.folder || 'its folder'}"` : `in "${st.lib.folderName}/${s.path}"`}. To bring it back, register that folder again.`;
    if (!(await confirmDialog('Unregister sub-library', msg, local ? 'Delete' : 'Unregister', true))) return;
    await st.lib.unregister(s.id);
    toast(`"${s.name}" unregistered.`, 'good');
  }

  /** Unregister the ticked sub-libraries at once (the user, 2026-12-02: select all and unregister them). */
  async function unregisterMany(subs) {
    const local = st.lib.state === 'none';
    const names = subs.slice(0, 5).map((s) => `"${s.name}"`).join(', ') + (subs.length > 5 ? ` and ${subs.length - 5} more` : '');
    const msg = local
      ? `Unregister deletes ${names}: they are kept only in this browser (no library folder is selected yet). Continue?`
      : `Remove ${subs.length} sub-libraries from the Head Library (${names})? Their files stay in the library folder until Find detached files deletes them.`;
    if (!(await confirmDialog(`Unregister ${subs.length} sub-libraries`, msg, local ? 'Delete' : 'Unregister', true))) return;
    setBusy(`Unregistering ${subs.length} sub-libraries...`, null, 'subs');
    try { await st.lib.unregisterMany(subs.map((s) => s.id)); } finally { setBusy(null); }
    for (const s of subs) st.subChecked.delete(s.id);
    if (subs.some((s) => s.id === st.f.sub)) { st.f.sub = ''; saveFilter(); }
    toast(`${subs.length} sub-libraries unregistered.`, 'good');
  }

  /** Find the files no sub-library uses, show them, and delete them when asked (store.js findDetached). */
  async function cleanDetached() {
    let found;
    setBusy('Looking for detached files...', 0, 'subs');
    try {
      found = await st.lib.findDetached({ onProgress: (i, n, name) => setBusy(`Looking for detached files: sub-library ${i + 1} of ${n} (${name})`, n ? i / n : null, 'subs') });
    } finally { setBusy(null); }
    if (!found.length) { toast('No detached files: every file belongs to a sub-library.', 'good'); return; }
    const of = (k) => found.filter((x) => x.kind === k);
    const listed = (xs, line) => h('ul.small', xs.slice(0, 8).map((x) => h('li', line(x))), xs.length > 8 ? h('li.muted', `and ${xs.length - 8} more`) : null);
    const subsOf = (xs) => new Set(xs.map((x) => x.name)).size;
    const parts = [
      of('folder').length ? h('div', h('b', `${of('folder').length} sub-library folder(s) no longer registered`), listed(of('folder'), (x) => `${x.name}${x.patches !== null ? ` (${x.patches} patches)` : ''}: ${x.path}`)) : null,
      of('patch').length ? h('div', h('b', `${of('patch').length} patch file(s) no index lists`), h('div.small.muted', `in ${subsOf(of('patch'))} sub-library(ies)`)) : null,
      of('sample').length ? h('div', h('b', `${of('sample').length} sample file(s) no patch uses`), h('div.small.muted', `in ${subsOf(of('sample'))} sub-library(ies)`)) : null,
      of('cache').length ? h('div', h('b', `${of('cache').length} file(s) of removed sub-libraries kept in this browser`)) : null,
    ];
    const go = await dialog('Detached files', h('div.col', ...parts,
      h('p.small.muted', 'Delete cannot be undone. The list shows only files that the Head Library saved. All other files in the library folder stay.')), [
      { label: 'Cancel', value: false },
      { label: `Delete ${found.length}`, value: true, danger: true },
    ]);
    if (!go) return;
    let n = 0;
    setBusy(`Deleting ${found.length} detached files...`, 0, 'subs');
    try { n = await st.lib.deleteDetached(found, { onProgress: (i, total) => setBusy(`Deleting detached files: ${i + 1} of ${total}`, i / total, 'subs') }); } finally { setBusy(null); }
    toast(`${n} detached file(s) deleted.`, 'good');
  }

  // ------------------------------------------------------------ import
  const progress = { text: h('div.small.mono'), bar: h('div') };
  /** Progress of a long job, shown in the card it belongs to ('import', 'dedup' or 'subs'). */
  function setBusy(text, frac = null, where = 'import') {
    const was = st.busy;
    st.busy = !!text;
    if (text) st.busyWhere = where;
    progress.text.textContent = text || '';
    progress.bar.style.width = frac === null ? '0' : `${Math.round(frac * 100)}%`;
    status(text || null, frac); // the page's status line too, in view wherever the page is scrolled
    if (was !== st.busy) { renderImport(); renderDedup(); renderSubs(); showCards(); }
  }
  const progressBox = (where) => (st.busy && st.busyWhere === where ? h('div.col', h('div.progress', progress.bar), progress.text) : null);
  const controls = h('div.row');
  function renderImportControls() {
    const subs = st.lib?.subs() || [];
    // the import target is its own choice, "into a new sub-library" unless picked here (it used to follow the
    // sub-library shown, so after an import the next one went into the one just made: the user, 2026-12-03)
    if (st.importInto && !subs.some((s) => s.id === st.importInto)) st.importInto = '';
    const into = h('select.ml-into', { onchange: () => { st.importInto = into.value; split.disabled = !!into.value; } },
      [h('option', { value: '', selected: !st.importInto }, 'into a new sub-library'), ...subs.map((s) => h('option', { value: s.id, selected: s.id === st.importInto }, `into "${subLabel(s)}"`))]);
    const split = h('select.ml-split', {
      disabled: !!st.importInto,
      title: 'Folders: one sub-library for everything, or one per folder. An import into a selected sub-library puts everything there.',
      onchange: () => { st.importSplit = split.value; try { localStorage.setItem(SPLIT_STORE, split.value); } catch { /* ignore */ } },
    }, SPLITS.map(([v, l, t]) => h('option', { value: v, title: t, selected: v === st.importSplit }, l)));
    const dev = deviceSelect(st.importDevice, { first: ['', 'from: detect the device'], onchange: (v) => { st.importDevice = v; } });
    dev.title = 'The device the files are from. Detect reads it from the data. If you select a device, SysEx that no editor reads is kept as data of that device, and a new sub-library gets that device.';
    clear(controls).append(
      h('button.btn.primary', { disabled: st.busy, onclick: guard(async () => { const files = await pickFiles('.syx,.mid,.midi,.krz,.k25,.k26,.wav,.aif,.aiff,.json,.j8k,.pat,.pfm,.qpat,.qpre,.wtrs,.map,.pro,.pgdata,.wt,.op6program,.op6all,.op6lib,.nlas,.nlap,.nlab,.nl4s,.nl4p,.nl4b,.mnfbank,.skt,.svz,.zip,.iso,.bin,.cue,.img,.ima', true); if (files?.length) await runImport([...files], into.value); }, 'Import') }, 'Select files...'),
      canPickFolders ? h('button.btn', { disabled: st.busy, title: 'Import every supported file in a folder and its sub-folders', onclick: guard(async () => { const r = await pickFolderFiles(); if (r) await runImport(r.files, into.value, r.name); }, 'Import') }, 'Select a folder...') : null,
      into, split, dev,
      h('span.grow'));
    controls.into = into;
  }
  function renderImport() {
    renderImportControls();
    const drop = h('div.dropzone', { title: 'SysEx (.syx, .mid), Kurzweil .krz/.k25/.k26, .wav, .aif, .json, Quantum / Iridium .qpat .qpre .wtrs .map, 3rd Wave .pro .pgdata .wt .bin, JP-8000/8080 .pat .pfm .j8k, V-Synth XT .p00 .p02 .P10, opsix .op6program .op6all .op6lib, Nord Lead A1 .nlas .nlap .nlab, Nord Lead 4 .nl4s .nl4p .nl4b, MiniFreak .mnfbank, Alesis Strike .skt, ZEN-Core .svz and .bin banks, .zip archives, and disk or CD images (.iso, .bin with its .cue, .img)' }, st.busy ? 'Importing...' : 'Drop patch files, folders, archives or disk images here');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', guard(async (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      if (st.busy) return;
      const r = await filesFromDrop(e.dataTransfer);
      if (r.files.length) await runImport(r.files, controls.into?.value || '', r.name);
    }, 'Import'));
    clear(importBox).append(
      h('div.card-head.row', h('h2.grow', 'Import'), st.report ? h('button.btn.small', { onclick: () => { st.report = null; renderImport(); showCards(); } }, 'Hide report') : null),
      controls, drop,
      progressBox('import'),
      st.report ? h('div.col', h('b', st.report.title), importReportView(st.report.rows)) : null,
      h('div.small.muted', 'Each patch, performance, program or sample becomes one entry with all its settings. Anything that no editor reads is kept as data.'));
  }

  /** The parts of an import: everything, or one per top folder or per folder (st.importSplit), as [{label, files}]. */
  function importGroups(files, label, split) {
    if (split === 'file') return files.map((f) => ({ label: f.name.replace(/\.[^.]+$/, ''), files: [f] }));
    if (split !== 'top' && split !== 'folder') return [{ label, files }];
    const by = new Map();
    for (const f of files) {
      const dirs = DIRS.get(f) || [];
      const key = (split === 'top' ? dirs.slice(0, 1) : dirs).join(' / ');
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(f);
    }
    return [...by].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' }))
      .map(([key, fs]) => ({ label: key || label, files: fs }));
  }

  async function runImport(files, into, label = '') {
    if (st.busy) return;
    const usable = files.filter((f) => IMPORTABLE.test(f.name));
    const skipped = files.filter((f) => !IMPORTABLE.test(f.name));
    if (!usable.length) { toast('The Head Library reads none of these file formats.', 'warn'); return; }
    // into a chosen sub-library everything goes there; else one new sub-library, or one per folder
    const groups = into ? [{ label, files: usable }] : importGroups(usable, label, st.importSplit);
    const rows = [];
    const made = []; // {subId, name, count, dupes, samples}
    let dupes = 0;
    setBusy(`Reading ${usable.length} file(s)...`);
    try {
      for (const [i, g] of groups.entries()) {
        const r = await importGroup(g, into, groups.length > 1 ? `${i + 1}/${groups.length} ${g.label}: ` : '');
        rows.push(...r.rows);
        dupes += r.dupes;
        if (r.subId) made.push(r);
      }
    } finally {
      rows.push(...skipped.slice(0, 50).map((f) => ({ file: f.name, note: 'not a patch file: skipped' })));
      if (skipped.length > 50) rows.push({ file: `${skipped.length - 50} more`, note: 'skipped' });
      const count = made.reduce((n, r) => n + r.count, 0);
      const samples = made.reduce((n, r) => n + r.samples, 0);
      const already = dupes ? `${dupes} already in the sub-library: skipped` : '';
      if (!made.length) st.report = { title: already ? `Nothing new to import (${already})` : 'Nothing to import', rows };
      else {
        st.f.sub = made.length === 1 ? made[0].subId : ''; // show what came in
        saveFilter();
        const where = made.length === 1 ? `"${made[0].name}"` : `${made.length} sub-libraries`;
        st.report = { title: `Imported ${count} item(s)${samples ? ` with ${samples} sample(s)` : ''} into ${where}${already ? ` (${already})` : ''}`, rows };
        toast(`${count} item(s) imported${made.length > 1 ? ` into ${made.length} sub-libraries` : ''}.`, 'good');
      }
      if (!into) st.importInto = ''; // new sub-libraries were made: the next import makes its own again
      setBusy(null);
      await refresh();
    }
  }

  /** Import `files` into sub-library `into`, or a new one named after `label`: {rows, subId, name, count, dupes, samples}. */
  async function importGroup({ label, files }, into, step) {
    // named after the folder or the file; a file name that says nothing ("dump.syx") or several files: after the device
    const called = label || (files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : '');
    const nameFor = (dev) => newSubName(called, { model: label ? '' : dev?.model, subs: st.lib.subs().filter((s) => s.id !== made) }).replace(/^New sub-library/, `Import ${new Date().toLocaleDateString()}`);
    // samples are written to the sub-library as they are read (a big disk image holds hundreds of WAVs): the
    // sub-library is made with the first one, its device set when the import is over
    let made = null;
    let name = nameFor(getDevice(st.importDevice || ''));
    let saved = 0;
    const onSample = async (s) => {
      made ??= into ? null : await st.lib.createSub(name, { device: deviceRef(getDevice(st.importDevice || '')) });
      await st.lib.addSamples(into || made, [s]);
      saved++;
    };
    let r;
    try {
      const device = st.importDevice || undefined;
      r = await importFiles(files, { onProgress: (t) => setBusy(`${step}Reading ${t}${saved ? ` (${saved} sample(s) saved)` : ''}`), hint: device, device, onSample });
    } catch (err) {
      if (made) await st.lib.removeSub(made).catch(() => {});
      throw err;
    }
    const rows = [...r.report];
    // what the sub-library holds already, or another file of this import held, is left out (the same bank
    // as .mid and .syx: the user, 2026-12-03)
    const known = new Map();
    if (into) {
      const there = (await st.lib.getSub(into))?.patches || [];
      for (const [i, row] of there.entries()) {
        if (row.kind === 'sample') continue;
        setBusy(`${step}Comparing with the sub-library (${i + 1}/${there.length})...`, (i + 1) / there.length);
        const p = await st.lib.getPatch(into, row.id);
        if (p) await addKnown(known, p);
      }
    }
    const { keep, dupes } = await skipKnown(r.patches, known);
    for (const d of dupes.slice(0, 50)) rows.push({ file: d.patch.source?.file || '', note: `"${d.patch.name}" is already in the sub-library: skipped` });
    if (dupes.length > 50) rows.push({ file: `${dupes.length - 50} more`, note: 'already in the sub-library: skipped' });
    const sampleCount = r.samples.length + (r.streamed || 0);
    if (!keep.length) {
      if (made) await st.lib.removeSub(made).catch(() => {});
      return { rows, subId: null, name, count: 0, dupes: dupes.length, samples: 0 };
    }
    // samples only the left-out patches used stay out too
    const used = new Set(keep.flatMap((p) => (p.samples || []).map((x) => x.id ?? x)));
    const dropped = new Set(dupes.flatMap((d) => (d.patch.samples || []).map((x) => x.id ?? x)).filter((id) => !used.has(id)));
    const samples = r.samples.filter((x) => !dropped.has(x.id));
    // a new sub-library's device: the one chosen, else the only device the files held
    const found = [...new Set(keep.map((p) => p.device.id).filter((id) => getDevice(id)))];
    const device = deviceRef(getDevice(st.importDevice || (found.length === 1 ? found[0] : '')));
    name = nameFor(device);
    const subId = into || made || (await st.lib.createSub(name, { device }));
    if (made && device && !st.importDevice) await st.lib.editSub(made, { device, name });
    setBusy(`${step}Saving ${keep.length} item(s)${samples.length ? ` and ${samples.length} sample(s)` : ''}...`, 0);
    await st.lib.addPatches(subId, keep, samples, { onProgress: (d, n) => setBusy(`${step}Saving ${d}/${n}`, d / n) });
    return { rows, subId, name: st.lib.subs().find((x) => x.id === subId)?.name || name, count: keep.length, dupes: dupes.length, samples: sampleCount };
  }

  // ------------------------------------------------------------ browsing
  /** The device that is open (its module), if it can take Head Library patches. */
  const openDevice = () => { const g = shell.device?.instance?.context; return g?.def?.objects ? g : null; };

  // ---- Audition: the switch in the list head (when a device is open). On: a patch the person selects goes to that
  // unit's edit buffer at once (sendto.js auditionPatch), a patch of another model converted by its translator.
  // Never stored; off at first and not kept; when the person moves fast only the last selection is sent.
  const au = { on: false, want: null, timer: null, running: false };
  const auditionLine = h('div.small.ml-audition', { 'aria-live': 'polite', hidden: true });
  /** The line under the list head: what was sent, or why not (more: details behind "More"). */
  function auditionSay(text, kind = 'muted', more = null) {
    clear(auditionLine);
    auditionLine.hidden = !text;
    if (!text) return;
    const cls = kind === 'muted' ? 'muted' : `c-${kind}`;
    auditionLine.append(more ? h(`details.note-more.${cls}`, h('summary', text), h('div', more)) : h(`span.${cls}`, text));
  }
  // What the device's editor pages held before Audition replaced it (sendto.js keeps it on the device module): offered
  // back under the Audition line, the newest first, also after Audition is off or the page was left.
  const keptLine = h('div.small.row.ml-kept', { hidden: true });
  function keptShow() {
    const dev = openDevice();
    const kept = dev ? auditionKept(dev) : [];
    clear(keptLine);
    keptLine.hidden = !kept.length;
    if (!kept.length) return;
    const text = (k) => `Before Audition, the ${k.page} page held ${k.name ? `"${k.name}"` : 'other data'}.`;
    const put = (k) => h('button.btn.small', { title: `Put it into the ${k.page} page again${dev.connected ? `, and into the ${dev.entry.model}'s edit buffer` : ''}.`, onclick: guard(() => putBack(dev, k), 'Put back') }, 'Put back');
    keptLine.append(h('span.muted', text(kept[0])), put(kept[0]),
      kept.length > 1 ? h('details.note-more', h('summary', `Earlier: ${kept.length - 1}`), h('div.col', kept.slice(1).map((k) => h('div.row', h('span.muted', text(k)), put(k))))) : null);
  }
  async function putBack(dev, k) {
    au.want = null;
    clearTimeout(au.timer);
    while (au.running) await new Promise((r) => setTimeout(r, 30)); // a send that is going out ends first
    const res = await auditionPutBack(dev, k);
    if (res && !st.destroyed) auditionSay(`${res.name ? `"${res.name}"` : 'What it held'} is in the ${res.page} page again${res.sent ? ` and in the ${dev.entry.model}'s edit buffer` : '. Nothing was sent'}.`, 'good');
    keptShow();
  }
  /** Off, saying why once: nothing more is sent until the person switches it on again. */
  function auditionOff(why) {
    au.on = false;
    au.want = null;
    clearTimeout(au.timer);
    auditionSay(why, 'warn');
    if (!st.destroyed) keepScroll(browseBox, renderBrowse);
  }
  /** Send `row` after a short pause; a later call replaces it (only the last selection is sent). */
  function audition(row, pause = 250) {
    au.want = row;
    clearTimeout(au.timer);
    au.timer = setTimeout(() => auditionPump().catch((err) => shell.error(err, 'Audition')), pause);
  }
  async function auditionPump() {
    if (au.running) return;
    au.running = true;
    try {
      while (au.want && !st.destroyed) {
        const row = au.want;
        au.want = null;
        const dev = openDevice();
        if (!dev) { auditionOff('Audition is off: no device is open.'); break; }
        let res = null;
        try { res = await auditionPatch(dev, st.lib, row); } catch (err) {
          // a send that failed: said once, and nothing more is sent
          auditionOff(`Audition is off. The send failed: ${err?.message || err}`);
          toast(`Audition stopped: "${row.name}" was not sent to the ${dev.entry.model}.`, 'warn', 6000);
          break;
        }
        if (st.destroyed) break;
        const model = dev.entry.model;
        if (res.ok) {
          const open = res.open ? ` ${res.open} choice${res.open === 1 ? '' : 's'} left open: the ${res.obj.page || res.obj.label} page shows ${res.open === 1 ? 'it' : 'them'}.` : '';
          const parts = (res.parts.length ? ` With its patches: ${res.parts.join(', ')}.` : '')
            + (res.left?.length ? ` Not sent: its ${res.left.map((x) => x.role).join(', ')} patch${res.left.length === 1 ? '' : 'es'} (a send that writes into the ${model}'s memory, or that this connection cannot carry).` : '');
          keptShow();
          if (res.translated) {
            const lost = { mapped: [], same: [], approximated: res.report.approximated || [], dropped: res.report.dropped || [] };
            const none = !lost.approximated.length && !lost.dropped.length;
            auditionSay(`Sent to the ${model}: "${res.name}", converted from the ${res.from}.${open}${parts}`, 'good',
              none ? h('div.small.muted', 'Every setting has a place on this model.') : translationView(lost, 'translate'));
          } else auditionSay(`Sent to the ${model}: "${res.name}".${parts}`, 'good');
        } else if (res.code === 'port' || res.code === 'link') auditionOff(`Audition is off. ${res.why}`); // the unit is not reachable
        else auditionSay(`Not sent. ${res.why}`, 'warn'); // this patch only: the line says why, the next selection goes on
      }
    } finally { au.running = false; }
  }

  function renderBrowse() {
    const lib = st.lib;
    const dev = openDevice();
    keptShow();
    const shown = filterRows(st.rows, st.f);
    const page = shown.slice(0, st.limit);
    if (au.on && !dev?.connected) { au.on = false; au.want = null; clearTimeout(au.timer); }
    const auBtn = dev ? h('button.btn.toggle.switch.ml-audition-btn' + (au.on ? '.on' : ''), {
      type: 'button', 'aria-pressed': au.on ? 'true' : 'false', disabled: !dev.connected,
      title: dev.connected
        ? `On: a patch you select is sent to the ${dev.entry.model}'s edit buffer at once. A patch of another model is converted first. Nothing is stored.`
        : 'First select the MIDI output on the Connect page',
      onclick: () => { au.on = !au.on; au.want = null; clearTimeout(au.timer); auditionSay(''); keepScroll(browseBox, renderBrowse); },
    }, h('span.lamp'), h('span', 'Audition')) : null;
    // the list's keys: Up and Down move (and audition when the switch is on), Enter opens the patch, Space sends it once
    const curKey = () => st.cur ?? (st.open ? keyOf(st.open.row) : null);
    const rowEls = new Map();
    const hadFocus = typeof document !== 'undefined' && !!document.activeElement?.classList?.contains('ml-rows');
    const moveTo = (r) => {
      const was = curKey();
      st.cur = keyOf(r);
      if (was !== st.cur) { const a = rowEls.get(was); a?.classList.remove('sel'); a?.setAttribute('aria-selected', 'false'); }
      const b = rowEls.get(st.cur);
      b?.classList.add('sel');
      b?.setAttribute('aria-selected', 'true');
      b?.scrollIntoView?.({ block: 'nearest' });
      if (b) listEl.setAttribute('aria-activedescendant', b.getAttribute('id'));
      if (au.on) audition(r);
      clearTimeout(st.openTimer);
      st.openTimer = setTimeout(guard(() => (st.destroyed ? null : openPatch(r)), 'Open'), 250); // its detail, once the person stops
    };
    const listKey = (ev) => {
      if (ev.target !== listEl || !page.length || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const at = page.findIndex((r) => keyOf(r) === curKey());
      const go = (k) => { ev.preventDefault(); moveTo(page[Math.max(0, Math.min(page.length - 1, k))]); };
      if (ev.key === 'ArrowDown') go(at + 1);
      else if (ev.key === 'ArrowUp') go(at < 0 ? page.length - 1 : at - 1);
      else if (ev.key === 'Home') go(0);
      else if (ev.key === 'End') go(page.length - 1);
      else if (ev.key === 'PageDown') go(at + 10);
      else if (ev.key === 'PageUp') go(at < 0 ? 0 : at - 10);
      else if (ev.key === 'Enter' && at >= 0) { ev.preventDefault(); clearTimeout(st.openTimer); guard(openPatch, 'Open')(page[at]); }
      else if (ev.key === ' ' && at >= 0) {
        ev.preventDefault();
        if (dev?.connected) audition(page[at], 0);
      }
    };
    let listEl = null;
    const subName = new Map(lib.subs().map((s) => [s.id, s.name]));
    const checkedShown = shown.filter((r) => st.checked.has(keyOf(r)));
    const all = h('input', {
      type: 'checkbox', checked: !!page.length && page.every((r) => st.checked.has(keyOf(r))), title: 'Select all shown',
      onchange: () => { for (const r of page) { if (all.checked) st.checked.add(keyOf(r)); else st.checked.delete(keyOf(r)); } keepScroll(browseBox, renderBrowse); },
    });
    const bulk = checkedShown.length ? h('div.row.ml-bulk',
      h('b', `${checkedShown.length} selected`),
      dev
        ? h('button.btn.small.primary', { title: `Load them into the ${dev.entry.model} editor, or store them on the unit. Patches from another model are translated.`, onclick: guard(() => sendToDevice(dev, lib, checkedShown), 'Send') }, `Send to the ${dev.entry.model}...`)
        : h('button.btn.small', { disabled: true, title: 'To send patches, first open a device from the Devices page' }, 'Send to a device...'),
      h('button.btn.small', { onclick: guard(() => bulkMove(checkedShown), 'Move') }, 'Move to...'),
      h('button.btn.small', { onclick: guard(() => bulkCategory(checkedShown), 'Category') }, 'Set category...'),
      h('button.btn.small', { onclick: guard(() => bulkExport(checkedShown), 'Export') }, 'Export JSON'),
      checkedShown.some((r) => r.kind === 'data') ? h('button.btn.small', { title: 'Read the saved SysEx again with the current editors. Use it after an update, or for entries from a MIDI file that were read as raw SysEx.', onclick: guard(() => rereadData(checkedShown), 'Re-read') }, 'Re-read SysEx') : null,
      h('button.btn.small.danger', { onclick: guard(() => bulkDelete(checkedShown), 'Delete') }, 'Delete'),
      h('button.btn.small', { onclick: () => { st.checked.clear(); keepScroll(browseBox, renderBrowse); } }, 'Clear selection')) : null;
    clear(browseBox).append(
      h('div.card-head.row', h('h2', 'Patches', h('span.small.muted', ` ${shown.length} of ${st.rows.length}`)),
        // a filter hides patches: said beside the count, with the way back
        filtered() ? h('span.row.filter-mark', badge('Filtered', 'warn', { title: 'The search text or a list below hides patches.' }), h('button.btn.small', { title: 'Show every patch again', onclick: clearFilter }, 'Clear filters')) : null,
        h('span.grow'),
        auBtn,
        h('button.btn', { title: 'Your own names for the same feature (Union Saw = Super saw). MIDIMaster uses them when it translates patches.', onclick: () => { st.equiv = true; equiv = null; renderEquiv(); equivBox.scrollIntoView?.({ block: 'nearest' }); } }, 'Equivalents...'),
        h('button.btn', { title: 'Find patches that are in the library more than once', onclick: () => { st.dedup ??= { sub: st.f.sub || '', mode: 'name', sameDevice: true, prefer: '', groups: null }; renderDedup(); dedupBox.scrollIntoView?.({ block: 'nearest' }); } }, 'Find duplicates...')),
      filterBar(st.rows, st.f, () => { st.limit = PAGE; saveFilter(); renderBrowse(); renderSubs(); }, { subs: lib.subs() }),
      bulk,
      auditionLine,
      keptLine,
      st.rows.length ? h('div.table-wrap.ml-table', listEl = h('table.list.ml-rows', { role: 'grid', tabindex: 0, 'aria-label': 'Patches', onkeydown: listKey },
        h('thead', h('tr', h('th', all), h('th', 'Name'), h('th', 'Category'), h('th', 'Device'), h('th', 'Kind'), h('th', 'Sub-library'))),
        h('tbody', page.map((r, k) => {
          const box = h('input', { type: 'checkbox', checked: st.checked.has(keyOf(r)), onclick: (ev) => ev.stopPropagation(), onchange: () => { if (box.checked) st.checked.add(keyOf(r)); else st.checked.delete(keyOf(r)); keepScroll(browseBox, renderBrowse); } });
          const on = curKey() === keyOf(r);
          const tr = h('tr' + (on ? '.sel' : ''), { id: `ml-row-${k}`, 'aria-selected': on ? 'true' : 'false', onclick: guard(() => { st.cur = keyOf(r); clearTimeout(st.openTimer); if (au.on) audition(r); return openPatch(r); }, 'Open') },
            h('td', box),
            h('td', r.name, r.samples ? h('span.small.muted', `  ${r.samples} smp`) : null, ' ', openBadge(openCount(r), openTitle(r))),
            h('td.small', CATEGORY_LABEL[r.category] || r.category),
            h('td.small', r.model),
            h('td.small', kindLabel(r.kind)),
            h('td.small.muted', subName.get(r.sub) || ''));
          rowEls.set(keyOf(r), tr);
          return tr;
        })))) : h('div.empty', 'The library is empty. Import files to start.'),
      st.rows.length ? h('div.small.muted.key-hints',
        h('span', h('kbd', icon('arrow-up', { label: 'Up' })), h('kbd', icon('arrow-down', { label: 'Down' })), ' Move'),
        h('span', h('kbd', 'Enter'), ' Open'),
        dev?.connected ? h('span', h('kbd', 'Space'), ` Send to the ${dev.entry.model}`) : null) : null,
      shown.length > page.length ? h('button.btn.small', { onclick: () => { st.limit += PAGE * 3; renderBrowse(); } }, `Show more (${shown.length - page.length} not shown)`) : null);
    if (listEl && rowEls.has(curKey())) listEl.setAttribute('aria-activedescendant', rowEls.get(curKey()).getAttribute('id'));
    if (hadFocus && listEl) listEl.focus({ preventScroll: true });
  }

  async function bulkMove(rows) {
    const to = await chooseSub(st.lib, `Move ${rows.length} item(s)`, { okLabel: 'Move', preferNew: false });
    if (!to) return;
    setBusy(`Moving ${rows.length} item(s)...`, 0);
    try {
      for (const [sub, ids] of groupBySub(rows)) if (sub !== to) await st.lib.movePatches(sub, to, ids, { onProgress: (d, n) => setBusy(`Moving ${d}/${n}`, d / n) });
    } finally { setBusy(null); }
    st.checked.clear();
    toast(`${rows.length} item(s) moved.`, 'good');
  }

  async function bulkCategory(rows) {
    let pick = rows[0].category;
    const r = await dialog(`Category of ${rows.length} item(s)`, h('label.field', 'Category', categorySelect(pick, (v) => { pick = v; })), [
      { label: 'Cancel', value: null }, { label: 'Set', value: true, primary: true }]);
    if (!r) return;
    setBusy(`Setting the category of ${rows.length} item(s)...`, 0);
    try {
      for (const [sub, ids] of groupBySub(rows)) {
        const patches = [];
        for (const id of ids) { const p = await st.lib.getPatch(sub, id); if (p) { p.category = categoryOf(pick); patches.push(p); } }
        await st.lib.addPatches(sub, patches, [], { onProgress: (d, n) => setBusy(`Saving ${d}/${n}`, d / n) });
      }
    } finally { setBusy(null); }
    if (st.open) await openPatch(st.open.row);
  }

  async function bulkExport(rows) {
    const out = [];
    try {
      for (const [i, r] of rows.entries()) {
        setBusy(`Exporting patch ${i + 1} of ${rows.length}`, i / rows.length);
        const p = await st.lib.getPatch(r.sub, r.id);
        if (p) out.push(p);
      }
    } finally { setBusy(null); }
    downloadBlob(JSON.stringify(out, null, 1), `main-library-${out.length}-items.json`, 'application/json');
  }

  async function bulkDelete(rows) {
    if (!(await confirmDialog('Delete', `Delete ${rows.length} item(s) from the Head Library? This removes their JSON files from the folder, and the samples that no other patch uses.`, 'Delete', true))) return;
    setBusy(`Deleting ${rows.length} item(s)...`);
    try { for (const [sub, ids] of groupBySub(rows)) await st.lib.deletePatches(sub, ids); } finally { setBusy(null); }
    st.checked.clear();
  }

  /**
   * Read 'data' patches again with the current editors. Every data patch of the same sub-library
   * and source file is read together (a dump's messages may have been split between several).
   */
  async function rereadData(rows) {
    const lib = st.lib;
    const files = new Map(); // "sub|file" -> data patches
    for (const subId of new Set(rows.filter((r) => r.kind === 'data').map((r) => r.sub))) {
      for (const r of (await lib.getSub(subId)).patches.filter((x) => x.kind === 'data')) {
        const p = await lib.getPatch(subId, r.id);
        if (!p) continue;
        const k = `${subId}|${p.source?.file || ''}`;
        if (!files.has(k)) files.set(k, []);
        files.get(k).push(p);
      }
    }
    const wanted = new Set(rows.map(keyOf));
    let read = 0;
    let made = 0;
    setBusy('Reading the stored SysEx again...', 0);
    try {
      for (const [k, patches] of files) {
        const [subId, file] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
        if (!patches.some((p) => wanted.has(`${subId}:${p.id}`))) continue;
        const sub = lib.subs().find((s) => s.id === subId);
        const msgs = patches.flatMap((p) => splitSysex(dataMessages(p)));
        const r = await importSysex(msgs, { file, device: sub?.device?.id });
        if (r.patches.every((p) => p.kind === 'data') && r.patches.length === patches.length) continue; // nothing new
        for (const p of r.patches) p.source = { ...patches[0].source, ...p.source, file };
        await lib.addPatches(subId, r.patches);
        await lib.deletePatches(subId, patches.map((p) => p.id));
        read += patches.length;
        made += r.patches.length;
      }
    } finally { setBusy(null); }
    st.checked.clear();
    toast(read ? `${read} data item(s) read again: now ${made} item(s).` : 'Nothing new: the editors read these the same way as before.', read ? 'good' : 'info', 6000);
  }

  // ------------------------------------------------------------ equivalents
  function renderEquiv() {
    equivBox.hidden = !st.equiv;
    if (!st.equiv) return;
    if (!equiv) {
      equiv = equivalentsCard(st.lib, { guard, onClose: () => { st.equiv = false; renderEquiv(); } });
      clear(equivBox).append(equiv.el);
    }
    equiv.render();
  }

  // ------------------------------------------------------------ duplicates
  function renderDedup() {
    const d = st.dedup;
    clear(dedupBox);
    dedupBox.hidden = !d;
    if (!d) return;
    const lib = st.lib;
    const scope = h('select', { onchange: () => { d.sub = scope.value; d.groups = null; renderDedup(); } },
      h('option', { value: '' }, 'All sub-libraries'), lib.subs().map((s) => h('option', { value: s.id, selected: s.id === d.sub }, subLabel(s))));
    const radio = (mode, label, help) => h('label.row.small', h('input', { type: 'radio', name: 'ml-dedup-mode', checked: d.mode === mode, onchange: () => { d.mode = mode; d.groups = null; renderDedup(); } }), h('span', h('b', label), ` ${help}`));
    const same = h('input', { type: 'checkbox', checked: d.sameDevice, onchange: () => { d.sameDevice = same.checked; d.groups = null; renderDedup(); } });
    const prefer = deviceSelect(d.prefer, { first: ['', 'keep: the first imported'], onchange: (v) => { d.prefer = v; } });
    dedupBox.append(
      h('div.card-head.row', h('h2.grow', 'Find duplicates'), h('button.btn.small', { onclick: () => { st.dedup = null; renderDedup(); } }, 'Close')),
      h('div.row', h('label.field', 'Look in', scope)),
      radio('name', 'Same name', '(case and spacing ignored). Fast. Groups with different settings are marked and stay unticked.'),
      radio('settings', 'Same settings', '(deep scan): compares every parameter and ignores the name. This also finds renamed copies.'),
      h('label.row.small', same, d.mode === 'name' ? 'Only on the same device' : 'Only on the same device. Untick to also match the same sound on another model that has a translator, for example JP-8000 and JP-8080.'),
      !d.sameDevice ? h('label.field', 'In each group, keep', prefer) : null,
      h('div.row', h('button.btn.primary', { disabled: st.busy, onclick: guard(runDedup, 'Find duplicates') }, 'Find duplicates')),
      progressBox('dedup'),
      d.groups ? dedupResults() : null);
  }

  async function runDedup() {
    const d = st.dedup;
    setBusy('Looking for duplicates...', 0, 'dedup');
    try {
      d.groups = await findDuplicates(st.lib, { sub: d.sub || null, mode: d.mode, sameDevice: d.sameDevice, prefer: d.prefer || null, onProgress: (n, total) => setBusy(`Comparing ${n}/${total}`, n / total, 'dedup') });
      for (const g of d.groups) g.apply = !g.differs;
    } finally { setBusy(null); }
    renderDedup();
  }

  function dedupResults() {
    const d = st.dedup;
    const groups = d.groups;
    if (!groups.length) return h('div.notice', 'No duplicates found.');
    const chosen = groups.filter((g) => g.apply);
    const count = chosen.reduce((n, g) => n + g.members.length - 1, 0);
    const subName = new Map(st.lib.subs().map((s) => [s.id, s.name]));
    const SHOW = 200;
    const differing = groups.filter((g) => g.differs).length;
    return h('div.col',
      h('div.row',
        h('b.grow', `${groups.length} group(s), ${groups.reduce((n, g) => n + g.members.length - 1, 0)} duplicate(s).`),
        h('button.btn.small', { onclick: () => { for (const g of groups) g.apply = true; renderDedup(); } }, 'Tick all'),
        h('button.btn.small', { onclick: () => { for (const g of groups) g.apply = false; renderDedup(); } }, 'Untick all'),
        h('button.btn.danger', { disabled: !count || st.busy, onclick: guard(() => runApply(chosen, count), 'Delete duplicates') }, `Delete ${count} duplicate(s)`)),
      differing ? h('div.small.c-warn', `${differing} group(s) have the same name but different settings: they are different sounds and stay unticked.`) : null,
      h('div.small.muted', 'In each ticked group, the selected patch stays and the others are deleted. A performance that used a deleted patch then uses the patch that stays.'),
      h('div.table-wrap.ml-table', h('table.list',
        h('thead', h('tr', h('th', ''), h('th', 'Keep'), h('th', 'Name'), h('th', 'Device'), h('th', 'Kind'), h('th', 'Sub-library'), h('th', 'From'))),
        h('tbody', groups.slice(0, SHOW).flatMap((g, gi) => {
          const tick = h('input', { type: 'checkbox', checked: g.apply, onchange: () => { g.apply = tick.checked; renderDedup(); } });
          return g.members.map((m, mi) => h('tr' + (mi === 0 ? '.ml-group' : ''),
            h('td', mi === 0 ? tick : null),
            h('td', h('input', { type: 'radio', name: `ml-keep-${gi}`, checked: g.keep === `${m.sub}:${m.id}`, onchange: () => { g.keep = `${m.sub}:${m.id}`; } })),
            h('td', m.name, mi === 0 && g.differs ? h('span.small.c-warn', '  settings differ') : null),
            h('td.small', m.model),
            h('td.small', kindLabel(m.kind)),
            h('td.small', subName.get(m.sub) || ''),
            h('td.small.muted', [m.source?.file, m.source?.slot].filter(Boolean).join(', '))));
        })))),
      groups.length > SHOW ? h('div.small.muted', `Only the first ${SHOW} groups are shown. Delete applies to the ticked groups among all ${groups.length}.`) : null);
  }

  async function runApply(groups, count) {
    if (!(await confirmDialog('Delete duplicates', `Delete ${count} duplicate(s) in ${groups.length} group(s)? This removes their JSON files from the folder, and the samples that nothing else uses.`, 'Delete', true))) return;
    setBusy(`Deleting ${count} duplicate(s)...`, 0, 'dedup');
    let r;
    try { r = await applyDedup(st.lib, groups, { onProgress: (n, total) => setBusy(`Deleting ${n}/${total}`, n / total, 'dedup') }); } finally { setBusy(null); }
    st.dedup.groups = null;
    toast(`${r.deleted} duplicate(s) deleted${r.relinked ? `; ${r.relinked} performance(s) now use the kept patches` : ''}.`, 'good', 6000);
    renderDedup();
  }

  function groupBySub(rows) {
    const m = new Map();
    for (const r of rows) { if (!m.has(r.sub)) m.set(r.sub, []); m.get(r.sub).push(r.id); }
    return m;
  }

  // ------------------------------------------------------------ one patch
  async function openPatch(row) {
    const patch = await st.lib.getPatch(row.sub, row.id);
    if (!patch) { toast('That patch file is not reachable. Reconnect the folder.', 'warn'); return; }
    st.open = { row, patch, targets: null };
    keepScroll(browseBox, renderBrowse); // the opened row stays where it was clicked
    renderDetail();
    const targets = await targetsFor(patch);
    if (st.open?.patch === patch) { st.open.targets = targets; renderDetail(); }
  }

  function renderDetail() {
    clear(detailBox);
    if (!st.open) { detailBox.hidden = true; return; }
    detailBox.hidden = false;
    const { row, patch, targets } = st.open;
    const lib = st.lib;
    const name = h('input', { type: 'text', value: patch.name });
    let cat = patch.category.id;
    const tags = h('input', { type: 'text', value: (patch.tags || []).join(', '), placeholder: 'tags, comma separated' });
    const notes = h('textarea', { rows: 2, placeholder: 'Notes' });
    notes.value = patch.notes || '';
    const save = guard(async () => {
      patch.name = name.value.trim() || patch.name;
      if (cat !== patch.category.id) patch.category = categoryOf(cat);
      patch.tags = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
      patch.notes = notes.value;
      await lib.updatePatch(row.sub, patch);
      toast('Saved.', 'good');
    }, 'Save');
    const src = patch.source || {};
    const info = [
      ['Device', `${patch.device.maker} ${patch.device.model}`.trim()],
      ['Device type', (patch.device.types || []).join(', ')],
      ['Kind', kindLabel(patch.kind)],
      ['Category from', { device: 'the device', 'name-prefix': 'the name prefix', 'name-word': 'a word in the name', manual: 'set by hand', none: '-' }[patch.category.source] || patch.category.source],
      ['From', [src.file, src.bank, src.slot].filter(Boolean).join(', ')],
      ['Imported', src.imported ? new Date(src.imported).toLocaleString() : ''],
      ['Shared model', patch.common ? 'yes: can be translated' : 'no'],
      ...(patch.links || []).map((l) => [`${l.role} ${kindLabel(l.kind).toLowerCase()}`, l.name]),
    ].filter(([, v]) => v);
    detailBox.append(h('div.card.col',
      h('div.card-head.row', h('h2.grow', patch.name), h('button.btn.small', { onclick: () => { st.open = null; renderDetail(); keepScroll(browseBox, renderBrowse); } }, 'Close')),
      h('label.field', 'Name', name),
      h('label.field', 'Category', categorySelect(cat, (v) => { cat = v; })),
      h('label.field', 'Tags', tags),
      notes,
      h('div.row', h('button.btn.primary', { onclick: save }, 'Save changes'),
        openDevice() && fitFor(openDevice(), row)?.obj
          ? h('button.btn', { title: `Load it into the editor, send it to the edit buffer or store it on the ${openDevice().entry.model}`, onclick: guard(() => sendToDevice(openDevice(), lib, [row]), 'Send') }, `Send to the ${openDevice().entry.model}...`)
          : null,
        ...(openDevice() ? fileActions(fitFor(openDevice(), row)).map((a) => h('button.btn', { title: a.title, onclick: guard(() => runFileAction(openDevice(), lib, row, a), a.label) }, `${a.label.replace(/\.\.\.$/, '')} on the ${openDevice().entry.model}...`)) : []),
        h('span.grow'),
        h('button.btn.small', { onclick: guard(() => moveOne(row), 'Move') }, 'Move to...'),
        h('button.btn.small', { onclick: () => downloadBlob(JSON.stringify(patch, null, 1), `${safeFileName(patch.name)}.json`, 'application/json') }, 'JSON'),
        patch.native?.bytes || patch.native?.syx ? h('button.btn.small', { title: 'Save the patch as SysEx for its device', onclick: guard(() => exportSyx(patch), 'Export') }, '.syx') : null,
        patch.native?.gz ? h('button.btn.small', { title: 'Save the file it came from, unchanged', onclick: guard(async () => downloadBlob(await originalFile(patch, async (id) => (await lib.getSample(row.sub, id))?.bytes), patch.native.file, 'application/octet-stream'), 'Export') }, 'Original file') : null,
        h('button.btn.small.danger', { onclick: guard(async () => { if (await confirmDialog('Delete', `Delete "${patch.name}"?`, 'Delete', true)) await lib.deletePatch(row.sub, row.id); }, 'Delete') }, 'Delete')),
      h('div.ml-kv', info.flatMap(([k, v]) => [h('span.muted', k), h('span', v)])),
      h('div.col',
        h('b', 'Loads into'),
        targets === null ? h('div.small.muted', 'Checking...') : targets.length
          ? h('div.row', targets.map((t) => h('a.badge' + (t.mode === 'native' ? '.live' : '.ram'), {
            href: `#/d/${encodeURIComponent(t.id)}/librarian`, title: `To load it, open the ${t.model} Branch Library and use its Head Library card`,
          }, `${t.model}${t.mode === 'native' ? '' : ' (translated)'}`)))
          : h('div.small.muted', patch.kind === 'data' ? 'Saved SysEx: send it from the Branch Library of its device (Export .syx).' : 'No editor can load it yet.')),
      choicesView(row, patch),
      samplesView(lib, row.sub, patch),
      h('b', 'Settings'),
      settingsView(patch)));
  }

  /** The decisions taken when the patch was translated, per device: change them, or set the open ones. */
  function choicesView(row, patch) {
    const devs = Object.entries(patch.choices || {}).filter(([, list]) => list?.length);
    if (!devs.length) return null;
    return h('div.col',
      h('b', { title: 'Values that had no one-to-one match when this patch was translated. MIDIMaster uses them the next time you load the patch into that model.' }, 'Translation choices'),
      devs.map(([dev, list]) => {
        const model = getDevice(dev)?.model || dev;
        const form = choicesForm(list, { title: false });
        const save = guard(async () => {
          const answered = form.read();
          setChoices(patch, dev, answered);
          await st.lib.updatePatch(row.sub, patch);
          const groups = alwaysGroups(answered, patch.device.model, model);
          if (groups.length) await st.lib.addEquivalents(groups);
          toast(`Saved. Used the next time you load it into the ${model}.`, 'good');
        }, 'Choices');
        return h('div.col.ml-choice-dev', h('div.row', h('span.grow', h('b', `For the ${model}`)), h('button.btn.small', { onclick: save }, 'Save')), form.el);
      }));
  }

  async function moveOne(row) {
    const to = await chooseSub(st.lib, 'Move to', { okLabel: 'Move', preferNew: false });
    if (to && to !== row.sub) { await st.lib.movePatch(row.sub, to, row.id); toast('Moved.', 'good'); }
  }

  async function exportSyx(patch) {
    let bytes;
    if (patch.native?.syx) bytes = fromBase64(patch.native.syx);
    else {
      const def = await loadDef(patch.device.id);
      const obj = def?.objects?.find((o) => o.key === patch.native.object);
      if (!obj?.toSyx) { toast(`The ${patch.device.model} editor cannot write this as SysEx.`, 'warn'); return; }
      const entry = getDevice(patch.device.id);
      const data = obj.init();
      data.set(fromBase64(patch.native.bytes).subarray(0, data.length));
      // toSyx gives the messages as one byte list (as the editor's own .syx export uses it)
      bytes = flatBytes(obj.toSyx(data, { deviceId: def.sysex?.deviceIdDefault ?? 0x10, channel: 0, entry, data: {}, names: {}, loaded: new Set(), settings: {} }));
    }
    downloadBlob(bytes, `${safeFileName(patch.name)}.syx`, 'application/octet-stream');
  }

  return { destroy() { st.destroyed = true; clearTimeout(au.timer); clearTimeout(st.openTimer); au.want = null; off?.(); } };
}

/** Open translation choices of an index row (all devices), and which devices they are for. */
const openCount = (r) => Object.values(r.open || {}).reduce((a, b) => a + b, 0);
const openTitle = (r) => `Translation choices left for later (${Object.keys(r.open || {}).map((id) => getDevice(id)?.model || id).join(', ')}): open the patch to set them`;

/** Bytes from a message list in any nesting (numbers, arrays, Uint8Arrays). */
function flatBytes(x) {
  const out = [];
  const walk = (v) => { if (typeof v === 'number') out.push(v); else for (const y of v) walk(y); };
  walk(x);
  return Uint8Array.from(out);
}

// ------------------------------------------------------------ files from folders
/** Every file in a folder the user picks (and its sub-folders): {name, files}. */
async function pickFolderFiles() {
  let dir;
  try { dir = await window.showDirectoryPicker({ mode: 'read', id: 'midimaster-import' }); } catch { return null; }
  const files = [];
  async function walk(d, depth, dirs) {
    for await (const [, hd] of d.entries()) {
      if (hd.kind === 'file') { const f = await hd.getFile(); DIRS.set(f, dirs); files.push(f); } else if (depth < 8) await walk(hd, depth + 1, [...dirs, hd.name]);
    }
  }
  await walk(dir, 0, []);
  return { name: dir.name, files };
}

/** Files dropped on the page, folders included: {name, files}. */
async function filesFromDrop(dt) {
  const entries = [...(dt?.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return { name: '', files: [...(dt?.files || [])] };
  const files = [];
  const fileOf = (e) => new Promise((res) => e.file(res, () => res(null)));
  const readAll = (r) => new Promise((res) => { const out = []; const next = () => r.readEntries((b) => { if (!b.length) res(out); else { out.push(...b); next(); } }, () => res(out)); next(); });
  // folders are named from the dropped one down (from the drop itself when several things were dropped)
  const single = entries.length === 1 && entries[0].isDirectory;
  async function walk(e, depth, dirs) {
    if (e.isFile) { const f = await fileOf(e); if (f) { DIRS.set(f, dirs); files.push(f); } } else if (e.isDirectory && depth < 8) {
      const next = single && depth === 0 ? dirs : [...dirs, e.name];
      for (const c of await readAll(e.createReader())) await walk(c, depth + 1, next);
    }
  }
  for (const e of entries) await walk(e, 0, []);
  const folder = single ? entries[0].name : '';
  return { name: folder, files };
}
