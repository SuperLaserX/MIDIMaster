// Yamaha sequencers whose songs and patterns are only in disk files (QY700, RM1x): what their file pages share. diskUi(unit) gives
// what is open in the editor, page heads, opening and saving, the disk image and the Disk page; the controls stand by themselves.
//
// Nothing opened is ever changed: every save is a new file or a new disk image, downloaded by the browser.

import { h, clear, toast, badge, dialog, confirmDialog, formDialog, downloadBlob, pickFiles, keepScroll, shortNote, safeFileName } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { emptyState } from '../../core/ui/states.js';
import { nameInput } from '../generic/namefield.js';
import { itemUndo, itemWatch } from './yamaha-item-undo.js';
import { openImage } from '../../core/disk/image.js';
import { FLOPPY_FORMATS, dosName, floppyRoom, floppyUse, buildFloppy } from '../../core/disk/fatwrite.js';

export const n2 = (v) => String(v).padStart(2, '0');
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

// ---- Controls -----------------------------------------------------------------------------------------------------
export const card = (title, ...body) => h('div.card.fw-card', title ? h('div.card-head', h('h2', title)) : null, ...body);
/** A button; label: words, or [icon, words]. An icon alone has its tooltip as its name. */
export const button = (label, onclick, attrs = {}) => {
  const [mark, words] = Array.isArray(label) ? label : [null, label];
  return h('button.btn.small.ghost', { onclick, 'aria-label': words ? undefined : attrs.title, ...attrs }, mark ? icon(mark) : null, words);
};
export const field = (label, ctl, title = '') => h('div.pfield', h('div.p-label', { title }, label), ctl);
export function select(options, value, onSet, attrs = {}) {
  const list = options.some(([v]) => v === value) ? options : [...options, [value, `(${value})`]];
  const s = h('select', { ...attrs, onchange: () => onSet(list[s.selectedIndex][0]) }, list.map(([, l], i) => h('option', { value: i }, l)));
  s.selectedIndex = list.findIndex(([v]) => v === value);
  return s;
}
export function number(value, min, max, onSet, attrs = {}) {
  const i = h('input', { type: 'number', min, max, value, title: `${min} to ${max}`, ...attrs, onchange: () => {
    const v = i.value.trim() === '' || Number.isNaN(Number(i.value)) ? value : Math.max(min, Math.min(max, attrs.step ? Math.round(Number(i.value) * 10) / 10 : Math.round(Number(i.value))));
    i.value = v; if (v !== value) { value = v; onSet(v); }
  } });
  return i;
}
export const check = (value, onSet, title = '') => h('input', { type: 'checkbox', checked: value, title, 'aria-label': title, onchange: (e) => onSet(!!e.target.checked) });
export const text = (length, value, onSet, label = 'Name') => nameInput({ length }, value, onSet, { label });
/** A table: columns [label, title]; rows of cells. */
export const table = (columns, rows, cls = '') => h('div.table-wrap', h(`table.list.small${cls}`, h('thead', h('tr', columns.map((c) => (Array.isArray(c) ? h('th', { title: c[1] }, c[0]) : h('th', c))))),
  h('tbody', rows.map((r) => h('tr', r.map((c) => (c instanceof Node && c.tagName === 'TD' ? c : h('td', c))))))));
/** Bank and voice of a part: set(msb, lsb, pgm). lists: { banks, voices(msb, lsb) }. */
export function voicePick(v, set, label, lists) {
  const { banks } = lists, list = lists.voices(v.msb, v.lsb);
  return h('span.row', select(banks, v.msb * 128 + v.lsb, (b) => set(b >> 7, b & 127, v.pgm), { 'aria-label': `${label} bank` }),
    select(list, v.pgm, (p) => set(v.msb, v.lsb, p), { 'aria-label': `${label} voice` }));
}
export const lines = (title, list) => (list.length ? dialog(title, h('ul', list.map((x) => h('li', x)))) : null);

/**
 * unit: { id: the device id, name, key: the property of the open device that keeps the state, W: its work module (newWork, find, freeNo,
 *   put, remove, renumber -> other items it changed, empty(kind, no), MAX, itemLabel, nameOf, readFile, saveAll, saveOne, kindOf,
 *   songFromMidi, songToMidi, memoryUse -> { blocks, of, percent } or null, diskName), S: getField, setField, X: BANK_OPTIONS, voiceOptions,
 *   kinds: { songs: { word, title, ext (null: only in the file with everything), page, holds(item, count) }, ... }, all: that file's extension,
 *   accept, addAccept, fileTypes, notOurs, types: { extension: what it holds }, offline: the note of the file pages,
 *   and where the unit has no floppy drive or saves two files at a time (RS7000): floppy: false, texts: { move, disk, real, rest: what else the file with everything holds },
 *   filesOf(kind | 'all', item, ws) -> [[extension, bytes]], openOther(g, name, bytes) -> true when it took the file,
 *   more: { key of what else can be unsaved: its name }, adopt(ws, file, item or null, name without ending) -> lines about what was changed, inOrder(a, b): file names to open one after the other }
 */
export function diskUi(U) {
  const { name: UNIT, key: KEY, W, S, X, kinds: KINDS, all: ALL, accept: ACCEPT, addAccept: ADD, types: TYPES, offline: OFFLINE } = U;
  const { floppy = true, openOther = null, adopt = null } = U;
  const TEXTS = { page: 'Disk', rest: 'Utility settings', move: 'and move them on a floppy with a computer\'s drive.', disk: `Works on files and disk images on this computer. MIDIMaster cannot reach the drive in the ${UNIT}: move files on a floppy with a computer's drive.`,
    real: 'Files and images were checked against the operating system of the unit in an emulator, not yet with a floppy disk in the unit. Keep a copy of your disks.', badge: 'not checked with a real disk yet', ...U.texts };
  const filesOf = U.filesOf ?? ((kind, x, ws) => [kind === 'all' ? [ALL, W.saveAll(ws)] : [KINDS[kind].ext, W.saveOne(kind, x)]]);
  const MORE = Object.entries(U.more ?? {});
  const LISTS = Object.keys(KINDS), WORDS = LISTS.map((k) => KINDS[k].word).join(', '), FILES = `${KEY}-files`, STATE = `${KEY}-state`;

  // ---- What is open -------------------------------------------------------------------------------------------------
  /** The files open in the editor: { ws, unsaved (items and 'settings' not in a file yet), disk, ... page states }. */
  function work(g) {
    if (!g[KEY]) {
      const w = g[KEY] = { ws: W.newWork(), unsaved: new Set(), disk: null, no: Object.fromEntries(LISTS.map((k) => [k, 0])), section: 0, phrase: 0, tabs: {}, at: {}, grooves: new WeakMap() };
      g.leaveGuards?.set(FILES, { asks: () => unsavedNames(w).length > 0,
        ask: () => confirmDialog(`Leave the ${UNIT}`, `Not saved to a file: ${unsavedNames(w).join(', ')}. Leave and lose the changes?`, 'Leave', true) });
    }
    return g[KEY];
  }
  function unsavedNames(w) {
    return [...LISTS.flatMap((k) => w.ws[k].filter((x) => w.unsaved.has(x)).map((x) => `${KINDS[k].word} ${W.itemLabel(k, x)}`)),
      ...(w.unsaved.has('settings') ? ['the Utility settings'] : []), ...MORE.filter(([k]) => w.unsaved.has(k)).map(([, t]) => t), ...(w.disk?.changed ? ['the disk image'] : [])];
  }
  /** The lists changed (something opened, added, removed, renumbered): every page is drawn again. */
  const refresh = (g) => g.emit(FILES);
  /** An edit of a song, a style or the settings. */
  function mark(g, item) { changed(work(g), item); g.emit(STATE); }
  /** `item` differs from every file: also from the one in the disk image that waits to be saved. */
  function changed(w, item) { w.unsaved.add(item); for (const f of w.disk?.files ?? []) f.holds?.delete(item); }
  /** The song or style a page shows. */
  function current(g, kind) {
    const w = work(g), x = W.find(w.ws, kind, w.no[kind]) ?? w.ws[kind][0] ?? null;
    if (x) w.no[kind] = x.no;
    return x;
  }

  // ---- Page parts ---------------------------------------------------------------------------------------------------
  const REAL_DISK = () => badge(TEXTS.badge, 'warn', { title: TEXTS.real });
  /**
   * A page that is drawn again when the files change. draw(box, render, undo) may return { destroy }. With kind (songs, styles or
   * settings) and page, the key of its tabs, undo is the element with Undo and Redo of what is shown (W has snapshot and putBack).
   * kind can also be { undo, item }: an undo of the page's own (yamaha-item-undo.js samplesUndo).
   */
  function filesPage(root, g, draw, kind = null, page = null) {
    const w = work(g), own = kind?.undo ? kind : null, item = own?.item ?? (() => (kind === 'settings' ? w.ws.settings : current(g, kind)));
    const undo = own?.undo ?? (kind ? itemUndo({ w, page, titles: U.pages, item, W, nameOf: (x) => W.nameOf(kind, x), phraseOf: W.userPhrase, mark: (x) => mark(g, kind === 'settings' ? 'settings' : x), refresh: () => refresh(g) }) : null);
    const watch = undo ? itemWatch(undo, item) : null;
    const box = h('div.qy-files');
    root.append(box);
    let inner = null, again = false, gone = false;
    const render = () => {
      if (again) return;
      again = true;
      try { inner?.destroy?.(); inner = null; keepScroll(box, () => { clear(box); inner = draw(box, render, undo?.el ?? null) ?? null; }); } finally { again = false; }
    };
    const off = g.on(FILES, () => { if (!gone) { watch?.(); render(); } }), offState = watch ? g.on(STATE, watch) : null;
    watch?.();
    render();
    return { destroy() { gone = true; off?.(); offState?.(); undo?.destroy(); inner?.destroy?.(); } };
  }
  /** A badge that follows whether `item` is saved. */
  function savedBadge(g, item) {
    const el = h('span');
    const draw = () => { clear(el); if (work(g).unsaved.has(item)) el.append(badge('not saved', 'warn', { title: 'Changed in the editor and not in a file yet' })); };
    draw();
    return { el, destroy: g.on(STATE, draw) };
  }
  /** A number of a setup (setup field, entry i), shown from its zero. */
  function setupNumber(g, item, d, i = 0, onSet = null, label = '') {
    return number(S.getField(item.setup, d, i) - d.zero, d.min - d.zero, d.max - d.zero, (v) => { S.setField(item.setup, d, i, v + d.zero); mark(g, item); onSet?.(v); }, { 'aria-label': label || null });
  }
  const setupSelect = (g, item, d, i, options, onSet = null, label = '') =>
    select(options, S.getField(item.setup, d, i), (v) => { putByte(item, d, i, v); mark(g, item); onSet?.(v); }, { 'aria-label': label || null });
  /** A byte as it is (a list's special values lie outside the range of its numbers: 255 = off). */
  function putByte(item, d, i, v) { if (d.size === 1) item.setup[d.at + i * d.step] = v; else S.setField(item.setup, d, i, v); }
  /** One bit a track (mutes, Play Effects thru). */
  function setupBit(g, item, d, bit, title, { invert = false } = {}) {
    const on = () => !!(Math.floor(S.getField(item.setup, d) / 2 ** bit) % 2) !== invert;
    return check(on(), (v) => { if (on() !== v) S.setField(item.setup, d, 0, S.getField(item.setup, d) + ((v !== invert) ? 1 : -1) * 2 ** bit); mark(g, item); }, title);
  }
  function tabs(g, key, list, onPick) {
    const w = work(g);
    if (!list.some(([k]) => k === w.tabs[key])) w.tabs[key] = list[0][0];
    return h('div.tabs', list.map(([k, l]) => h(`button${w.tabs[key] === k ? '.active' : ''}`, { onclick: () => { w.tabs[key] = k; onPick(); } }, l)));
  }
  /** Head of a Song / Pattern / Phrases page: what is shown, its name, saving. */
  function pageHead(g, kind, { title, name, buttons = [], undo = null }) {
    const w = work(g), x = current(g, kind), saved = savedBadge(g, x);
    const el = h('div.obj-top', h('div.row', h('h1', title),
      select(w.ws[kind].map((s) => [s.no, W.itemLabel(kind, s)]), x.no, (no) => { w.no[kind] = no; refresh(g); }, { 'aria-label': title }),
      name, saved.el, undo, buttons,
      KINDS[kind].ext ? [button(`Save .${KINDS[kind].ext}`, () => saveItem(g, kind, x), { title: `Save this ${KINDS[kind].word} as a ${UNIT} disk file` }),
        floppy ? button('To disk image', () => addItem(g, kind, x), { title: 'Put it into the disk image of the Disk page' }) : null] : h('span.small.muted', `Saved with everything: ${TEXTS.page} page, .${ALL}`), REAL_DISK()),
    shortNote(`${OFFLINE} Open and save files on the ${TEXTS.page} page, ${TEXTS.move}`));
    return { el, destroy: saved.destroy };
  }
  /** What a page shows while nothing is open. */
  function nothingOpen(g, kind, title) {
    return h('div', h('div.obj-top', h('h1', title), shortNote(OFFLINE)),
      emptyState({
        icon: 'music', title: `No ${KINDS[kind].word} is open`,
        text: `Open a file of the ${UNIT} from the computer (${[KINDS[kind].ext, ALL].filter(Boolean).map((x) => `.${x}`).join(', ')})${kind === 'songs' ? ' or a MIDI file (.mid)' : ''}, or start with an empty ${KINDS[kind].word}.`,
        actions: [{ label: 'Open files...', icon: 'folder-open', primary: true, run: () => openFiles(g) }, { label: `New ${KINDS[kind].word}`, icon: 'plus', run: () => addNew(g, kind) }],
      }));
  }

  // ---- Opening ------------------------------------------------------------------------------------------------------
  async function openFiles(g, accept = ACCEPT) {
    const files = [...await pickFiles(accept, true)];
    if (U.inOrder) files.sort((a, b) => U.inOrder(a.name, b.name));
    for (const f of files) {
      try { await openBytes(g, f.name, new Uint8Array(await f.arrayBuffer()), f); } catch (err) { g.error(err, `Open ${f.name}`); }
    }
  }
  /** Open one file's bytes, from the computer or out of an image. */
  async function openBytes(g, name, data, blob = null) {
    const bytes = Uint8Array.from(data); // edits must not reach the file in the image
    const w = work(g), kind = W.kindOf(bytes), stem = name.replace(/\.[^.]*$/, '');
    if (openOther && await openOther(g, name, bytes)) return;
    if (kind === 'all') {
      const f = W.readFile(bytes), lost = unsavedNames(w).filter((x) => x !== 'the disk image'), has = LISTS.length ? LISTS.some((k) => w.ws[k].length) : lost.length > 0;
      if (has && !(await confirmDialog(`Open ${name}`, `It replaces ${WORDS ? `every ${WORDS} and ` : ''}all ${TEXTS.rest} open in the editor${lost.length ? `. Not saved to a file: ${lost.join(', ')}` : ''}.`, 'Replace', lost.length > 0))) return;
      w.ws = { ...W.newWork(), ...f, name: stem };
      adopt?.(w.ws, f, null, stem);
      w.fresh = false; w.unsaved.clear();
      refresh(g); toast(WORDS ? `${name}: ${LISTS.map((k) => count(f[k].length, KINDS[k].word)).join(', ')}` : `${name} opened`, 'good');
    } else if (LISTS.some((k) => KINDS[k].word === kind)) {
      const list = LISTS.find((k) => KINDS[k].word === kind);
      const f = W.readFile(bytes), report = [];
      if (!(await place(g, list, f[list][0], name, () => { report.push(...(adopt?.(w.ws, f, f[list][0], stem) ?? [])); }))) return;
      toast(`${name} opened`, 'good');
      await lines(`${name}: changed`, report);
    } else if (kind === 'midi' || kind === 'eseq') {
      const { song, report } = W.songFromMidi(bytes, Math.max(0, W.freeNo(w.ws, 'songs')), stem);
      if (!(await place(g, 'songs', song, name))) return;
      mark(g, song);
      toast(`${name} opened as song ${song.no + 1}`, 'good');
      await lines(`${name}: changed for the ${UNIT}`, report);
    } else if (floppy && (/\.(img|ima)$/i.test(name) || bytes.length >= 720 * 1024)) await openDisk(g, name, blob ?? new Blob([bytes]));
    else throw new Error(U.notOurs);
  }

  /** Put a song or style into the editor: at its own number when that is free, else the user chooses. */
  async function place(g, kind, item, name, before = null) {
    const w = work(g);
    if (W.find(w.ws, kind, item.no)) {
      const free = W.freeNo(w.ws, kind);
      const r = await formDialog(`Open ${name}`, [{ key: 'no', label: `Number of the ${KINDS[kind].word}`, type: 'select', value: free < 0 ? item.no : free, options: Array.from({ length: W.MAX[kind] }, (_, no) => {
        const there = W.find(w.ws, kind, no);
        return { value: no, label: there ? `${W.itemLabel(kind, there)} (is replaced)` : `${n2(no + 1)} (free)` };
      }) }], 'Open', `Number ${n2(item.no + 1)}, where it was saved, is taken.`);
      if (!r) return false;
      item.no = Number(r.no);
      const old = W.find(w.ws, kind, item.no);
      if (old && w.unsaved.has(old) && !(await confirmDialog('Replace', `${W.itemLabel(kind, old)} is not saved to a file. Replace it?`, 'Replace', true))) return false;
      w.unsaved.delete(old);
    }
    before?.();
    W.put(w.ws, kind, item);
    w.no[kind] = item.no;
    refresh(g);
    return true;
  }
  function addNew(g, kind) {
    const w = work(g), no = W.freeNo(w.ws, kind);
    if (no < 0) { toast(`All ${W.MAX[kind]} ${KINDS[kind].title.toLowerCase()} are used.`, 'warn'); return; }
    const x = W.empty(kind, no);
    W.put(w.ws, kind, x);
    w.unsaved.add(x); w.no[kind] = no;
    refresh(g);
  }

  // ---- Saving -------------------------------------------------------------------------------------------------------
  function saveItem(g, kind, x) {
    try { for (const [ext, bytes] of filesOf(kind, x, work(g).ws)) downloadBlob(bytes, W.diskName(W.nameOf(kind, x) || `${KINDS[kind].word}${n2(x.no + 1)}`, ext)); } catch (err) { g.error(err, 'Save'); return; }
    work(g).unsaved.delete(x); g.emit(STATE);
  }
  function saveMidi(g, name, bytes, report = []) {
    downloadBlob(bytes, `${safeFileName(name || UNIT)}.mid`, 'audio/midi');
    lines('MIDI file saved', report);
  }
  const everything = (w) => [...LISTS.flatMap((k) => w.ws[k]), 'settings', ...MORE.map(([k]) => k)];
  function everythingSaved(w) { for (const x of everything(w)) w.unsaved.delete(x); }
  function saveEverything(g) {
    const w = work(g);
    for (const [ext, bytes] of filesOf('all', null, w.ws)) downloadBlob(bytes, W.diskName(w.ws.name || `${UNIT}ALL`, ext));
    everythingSaved(w); g.emit(STATE);
  }

  // ---- The disk image -----------------------------------------------------------------------------------------------
  async function openDisk(g, name, blob) {
    const w = work(g);
    if (w.disk?.changed && !(await confirmDialog(`Open ${name}`, 'The disk image in the editor has changes that are not saved. Replace it?', 'Replace', true))) return;
    const { volume } = await openImage(blob, { name }), files = [];
    const list = await volume.list();
    for (const e of list) if (!e.isDir) files.push({ name: (e.shortName ?? e.name).toUpperCase(), date: e.date, bytes: await volume.fileSource(e).read(0, e.size) });
    w.disk = { name, format: blob.size === FLOPPY_FORMATS[720].sectors * 512 ? '720' : '1440', files, changed: false };
    refresh(g);
    toast(`${name}: ${count(files.length, 'file')}`, 'good');
    const dirs = list.filter((e) => e.isDir).map((e) => e.name);
    if (dirs.length) await lines(`${name}: not read`, dirs.map((d) => `The folder ${d}: the ${UNIT} uses no folders.`));
  }
  const newDisk = (format = '1440') => ({ name: `${UNIT}.IMG`, format, files: [], changed: false });
  /** What the QY700 fills a file to on this disk. */
  const cluster = (disk) => ({ cluster: disk.format === '720' ? 1024 : 512 });
  /** Put a file into the image: one of that name is replaced only after asking. `holds`: the songs, styles and settings in it,
   * which count as saved once the image is. */
  async function addToDisk(g, name, bytes, holds = []) {
    const w = work(g), disk = (w.disk ??= newDisk()), full = dosName(name).name;
    const old = disk.files.find((f) => f.name === full);
    if (old && !(await confirmDialog(`Replace ${full}`, `The image already has ${full} (${kb(old.bytes.length)}${old.date ? `, ${old.date.toLocaleDateString()}` : ''}). Replace it with the new file?`, 'Replace', true))) return false;
    const files = [...disk.files.filter((f) => f !== old), { name: full, bytes, date: new Date(), holds: new Set(holds) }];
    const room = floppyRoom(disk.format), use = floppyUse(files, disk.format);
    if (use > room.bytes || files.length > room.files) { toast(`${full} does not fit on the disk image.`, 'warn', 6000); return false; }
    Object.assign(disk, { files, changed: true });
    toast(`${full} is in the disk image`, 'good');
    return true;
  }
  async function addItem(g, kind, x) {
    const w = work(g), disk = (w.disk ??= newDisk());
    const r = await formDialog('To the disk image', [{ key: 'name', label: 'File name (8 characters)', value: W.diskName(W.nameOf(kind, x) || `${KINDS[kind].word}${n2(x.no + 1)}`, KINDS[kind].ext).split('.')[0], maxlength: 8 }], 'Add');
    if (!r) return;
    try { if (!(await addToDisk(g, `${r.name.trim()}.${KINDS[kind].ext}`, W.saveOne(kind, x, cluster(disk)), [x]))) return; } catch (err) { g.error(err, 'Add to the disk image'); return; }
    refresh(g);
  }
  const kb = (n) => `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;

  // ---- Disk page ----------------------------------------------------------------------------------------------------
  function diskPage(root, g) {
    return filesPage(root, g, (box) => {
      const w = work(g), use = W.memoryUse(w.ws);
      const act = (fn) => async () => { try { await fn(); } catch (err) { g.error(err, 'Disk'); } };
      box.append(h('div.obj-top', h('div.row', h('h1', TEXTS.page), h('button.btn.small.primary', { onclick: () => openFiles(g), title: U.fileTypes }, 'Open files'), REAL_DISK()),
        h('p.small.muted', TEXTS.disk)));

      // what is in the editor
      const listOf = (kind) => {
        const list = w.ws[kind];
        if (!list.length) return h('p.small.muted', `No ${KINDS[kind].title.toLowerCase()}.`);
        return table(['Number', 'Name', 'Holds', ''], list.map((x) => [
          select(Array.from({ length: W.MAX[kind] }, (_, no) => { const t = W.find(w.ws, kind, no); return [no, t && t !== x ? `${W.itemLabel(kind, t)} (changes places)` : n2(no + 1)]; }), x.no,
            (no) => { const other = W.find(w.ws, kind, no), more = W.renumber(w.ws, kind, x.no, no) ?? []; changed(w, x); if (other) changed(w, other); for (const s of more) changed(w, s); refresh(g); }, { 'aria-label': `Number of ${W.nameOf(kind, x)}` }),
          h('span', W.nameOf(kind, x) || '(no name)', ' ', w.unsaved.has(x) ? badge('not saved', 'warn') : null),
          KINDS[kind].holds(x, count),
          h('td.row.slot-btns', h('a.btn.small.ghost', { href: `#/d/${U.id}/files-${KINDS[kind].page}`, onclick: () => { w.no[kind] = x.no; } }, 'Edit'),
            KINDS[kind].ext ? button(`.${KINDS[kind].ext}`, () => { saveItem(g, kind, x); refresh(g); }, { title: `Save as a ${UNIT} disk file` }) : null,
            kind === 'songs' ? button('MIDI', () => { const r = W.songToMidi(x); saveMidi(g, W.nameOf(kind, x), r.bytes, r.report); }, { title: 'Save as a MIDI file' }) : null,
            KINDS[kind].ext && floppy ? button('To image', act(() => addItem(g, kind, x)), { title: 'Put it into the disk image below' }) : null,
            button(['xmark'], async () => { if (await confirmDialog(`Close ${KINDS[kind].word}`, `Take ${W.itemLabel(kind, x)} out of the editor?${w.unsaved.has(x) ? ' It is not saved to a file.' : ''} No file is changed.`, 'Close', w.unsaved.has(x))) { W.remove(w.ws, kind, x.no); w.unsaved.delete(x); refresh(g); } }, { title: 'Take out of the editor' }))]));
      };
      const all = (ask) => async () => { if (await confirmDialog('One file with everything', `Loading a .${ALL} on the ${UNIT} replaces all its ${WORDS ? `${LISTS.map((k) => KINDS[k].title.toLowerCase()).join(', ')} and ` : ''}${TEXTS.rest}.`, 'Save')) await ask(); };
      box.append(card('In the editor',
        h('div.row', LISTS.map((k) => button(`New ${KINDS[k].word}`, () => addNew(g, k))),
          button(`Save all as .${ALL}`, act(all(() => { saveEverything(g); refresh(g); })), { title: WORDS ? `Every ${WORDS} and the ${TEXTS.rest} in one file` : `The ${TEXTS.rest} in one file` }),
          !floppy ? null : button(`.${ALL} to image`, act(all(async () => { const d = (w.disk ??= newDisk()); await addToDisk(g, W.diskName(w.ws.name || `${UNIT}ALL`, ALL), W.saveAll(w.ws, cluster(d)), everything(w)); refresh(g); }))),
          use ? [h('span.small.muted', { title: `${use.blocks} of ${use.of} blocks of 128 bytes` }, `${use.percent}% of the ${UNIT}'s memory`), use.blocks > use.of ? badge(`more than the ${UNIT} holds`, 'bad') : null] : null),
        LISTS.map((k) => [h('h3', { style: { marginTop: '12px' } }, KINDS[k].title), listOf(k)])));

      // the image
      if (!floppy) return;
      const d = w.disk;
      if (!d) { box.append(card('Disk image', h('p.small.muted', 'Open an image, or start an empty one to collect files for a floppy.'), h('div.row', button('New 1.44 MB image', () => { w.disk = newDisk('1440'); refresh(g); }), button('New 720 KB image', () => { w.disk = newDisk('720'); refresh(g); })))); return; }
      const room = floppyRoom(d.format), used = floppyUse(d.files, d.format);
      const over = used > room.bytes || d.files.length > room.files;
      box.append(card(`Disk image: ${d.name}`,
        h('div.row', field('Format', select(Object.values(FLOPPY_FORMATS).map((f) => [f.key, f.label]), d.format, (v) => { d.format = v; d.changed = true; refresh(g); })),
          button('Add files', act(async () => { for (const f of await pickFiles(ADD, true)) await addToDisk(g, W.diskName(f.name.replace(/\.[^.]*$/, ''), f.name.split('.').pop().toUpperCase().replace(/^MIDI$/, 'MID'), []), new Uint8Array(await f.arrayBuffer())); refresh(g); }), { title: 'Files from this computer' }),
          h(`button.btn.small${d.changed ? '.primary' : '.ghost'}`, { disabled: over, title: 'Download a new image file; the opened one is not changed', onclick: act(() => { downloadBlob(buildFloppy(d.files, d.format), `${safeFileName(d.name.replace(/(-new)?\.[^.]*$/, ''))}-new.img`); d.changed = false; for (const f of d.files) { for (const x of f.holds ?? []) w.unsaved.delete(x); } refresh(g); }) }, 'Save new image'),
          button('Close image', async () => { if (!d.changed || await confirmDialog('Close the image', 'Its changes are not saved. Close it?', 'Close', true)) { w.disk = null; refresh(g); } }),
          d.changed ? badge('not saved', 'warn') : null,
          h('span.small.muted', `${count(d.files.length, 'file')}, ${kb(used)} of ${kb(room.bytes)}`), over ? badge('too much for this disk', 'bad') : null),
        d.files.length ? table(['Name', 'Type', 'Size', 'Date', ''], d.files.map((f) => [f.name, TYPES[f.name.split('.')[1]] ?? '', kb(f.bytes.length), f.date ? f.date.toLocaleString() : '',
          h('td.row.slot-btns', W.kindOf(f.bytes) ? button('Open', act(() => openBytes(g, f.name, f.bytes)), { title: 'Open in the editor' }) : null,
            button('Save', () => downloadBlob(f.bytes, f.name), { title: 'Save this file to the computer' }),
            button('Rename', act(async () => {
              const r = await formDialog(`Rename ${f.name}`, [{ key: 'name', label: 'Name (8 characters)', value: f.name.split('.')[0], maxlength: 8 }], 'Rename');
              if (!r) return;
              const name = dosName(`${r.name.trim()}.${f.name.split('.')[1] ?? ''}`).name;
              if (d.files.some((x) => x !== f && x.name === name)) throw new Error(`The image already has ${name}.`);
              f.name = name; d.changed = true; refresh(g);
            })),
            button(['xmark'], async () => { if (await confirmDialog(`Remove ${f.name}`, `Take ${f.name} out of the image in the editor? The opened file is not changed.`, 'Remove', true)) { d.files = d.files.filter((x) => x !== f); d.changed = true; refresh(g); } }, { title: 'Take out of the image' }))])) : h('p.small.muted', 'No files yet: add some with "To image".')));
    });
  }

  const own = { banks: X.BANK_OPTIONS, voices: X.voiceOptions };
  return { work, unsavedNames, refresh, mark, current, REAL_DISK, filesPage, savedBadge, setupNumber, setupSelect, putByte, setupBit, tabs, pageHead, nothingOpen,
    openFiles, openBytes, addNew, saveMidi, newDisk, addToDisk, diskPage, voicePick: (v, set, label = '', lists = own) => voicePick(v, set, label, lists) };
}
