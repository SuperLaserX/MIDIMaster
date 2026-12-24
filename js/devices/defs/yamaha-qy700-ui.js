// Yamaha QY700: the pages for what only its disk files hold. This file: the files open in the editor, the controls the pages
// share, and the Disk and Setup pages. The Song, Pattern and Phrases pages: yamaha-qy700-ui-song.js, -ui-style.js. What the
// pages do to the data: yamaha-qy700-work.js.
//
// Nothing opened is ever changed: every save is a new file or a new disk image, downloaded by the browser.

import { h, clear, toast, badge, dialog, confirmDialog, formDialog, downloadBlob, pickFiles, keepScroll, shortNote, safeFileName } from '../../core/ui/dom.js';
import { nameInput } from '../generic/namefield.js';
import { openImage } from '../../core/disk/image.js';
import { FLOPPY_FORMATS, dosName, floppyRoom, floppyUse, buildFloppy } from '../../core/disk/fatwrite.js';
import * as W from './yamaha-qy700-work.js';
import * as S from './yamaha-qy700-setup.js';
import * as X from './yamaha-qy700-xg.js';

const FILES = 'qy700-files', STATE = 'qy700-state';
export const ACCEPT = '.q7a,.q7s,.q7p,.mid,.midi,.esq,.img,.ima';
const KIND = { songs: 'song', styles: 'style' }, EXT = { songs: 'Q7S', styles: 'Q7P' };
export const n2 = (v) => String(v).padStart(2, '0');

// ---- What is open -------------------------------------------------------------------------------------------------
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** The files open in the editor: { ws, unsaved (songs, styles, 'settings' not in a file yet), disk, ... page states }. */
export function work(g) {
  if (!g.qy700Work) {
    const w = g.qy700Work = { ws: W.newWork(), unsaved: new Set(), disk: null, no: { songs: 0, styles: 0 }, section: 0, phrase: 0, tabs: {}, at: {}, grooves: new WeakMap() };
    g.leaveGuards?.set('qy700-files', { asks: () => unsavedNames(w).length > 0,
      ask: () => confirmDialog('Leave the QY700', `Not saved to a file: ${unsavedNames(w).join(', ')}. Leave and lose the changes?`, 'Leave', true) });
  }
  return g.qy700Work;
}
export function unsavedNames(w) {
  return [...['songs', 'styles'].flatMap((k) => w.ws[k].filter((x) => w.unsaved.has(x)).map((x) => `${KIND[k]} ${W.itemLabel(k, x)}`)),
    ...(w.unsaved.has('settings') ? ['the Utility settings'] : []), ...(w.disk?.changed ? ['the disk image'] : [])];
}
/** The lists changed (something opened, added, removed, renumbered): every page is drawn again. */
export const refresh = (g) => g.emit(FILES);
/** An edit of a song, a style or the settings. */
export function mark(g, item) { changed(work(g), item); g.emit(STATE); }
/** `item` differs from every file: also from the one in the disk image that waits to be saved. */
function changed(w, item) { w.unsaved.add(item); for (const f of w.disk?.files ?? []) f.holds?.delete(item); }
/** The song or style a page shows. */
export function current(g, kind) {
  const w = work(g), x = W.find(w.ws, kind, w.no[kind]) ?? w.ws[kind][0] ?? null;
  if (x) w.no[kind] = x.no;
  return x;
}

// ---- Page parts ---------------------------------------------------------------------------------------------------
export const REAL_DISK = () => badge('not checked with a real disk yet', 'warn', { title: 'Files and images were checked against the QY700\'s own operating system in an emulator, not yet with a floppy disk in the unit. Keep a copy of your disks.' });
/** A page that is drawn again when the files change. draw(box) may return { destroy }. */
export function filesPage(root, g, draw) {
  const box = h('div.qy-files');
  root.append(box);
  let inner = null, again = false, gone = false;
  const render = () => {
    if (again) return;
    again = true;
    try { inner?.destroy?.(); inner = null; keepScroll(box, () => { clear(box); inner = draw(box, render) ?? null; }); } finally { again = false; }
  };
  const off = g.on(FILES, () => { if (!gone) render(); });
  render();
  return { destroy() { gone = true; off?.(); inner?.destroy?.(); } };
}
/** A badge that follows whether `item` is saved. */
export function savedBadge(g, item) {
  const el = h('span');
  const draw = () => { clear(el); if (work(g).unsaved.has(item)) el.append(badge('not saved', 'warn', { title: 'Changed in the editor and not in a file yet' })); };
  draw();
  return { el, destroy: g.on(STATE, draw) };
}
export const card = (title, ...body) => h('div.card.fw-card', title ? h('div.card-head', h('h2', title)) : null, ...body);
export const button = (label, onclick, attrs = {}) => h('button.btn.small.ghost', { onclick, ...attrs }, label);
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
/** A number of a setup (yamaha-qy700-setup.js field, entry i), shown from its zero. */
export function setupNumber(g, item, d, i = 0, onSet = null, label = '') {
  return number(S.getField(item.setup, d, i) - d.zero, d.min - d.zero, d.max - d.zero, (v) => { S.setField(item.setup, d, i, v + d.zero); mark(g, item); onSet?.(v); }, { 'aria-label': label || null });
}
export const setupSelect = (g, item, d, i, options, onSet = null, label = '') =>
  select(options, S.getField(item.setup, d, i), (v) => { putByte(item, d, i, v); mark(g, item); onSet?.(v); }, { 'aria-label': label || null });
/** A byte as it is (a list's special values lie outside the range of its numbers: 255 = off). */
export function putByte(item, d, i, v) { if (d.size === 1) item.setup[d.at + i * d.step] = v; else S.setField(item.setup, d, i, v); }
/** One bit a track (mutes, Play Effects thru). */
export function setupBit(g, item, d, bit, title, { invert = false } = {}) {
  const on = () => !!(Math.floor(S.getField(item.setup, d) / 2 ** bit) % 2) !== invert;
  return check(on(), (v) => { if (on() !== v) S.setField(item.setup, d, 0, S.getField(item.setup, d) + ((v !== invert) ? 1 : -1) * 2 ** bit); mark(g, item); }, title);
}
/** A table: columns [label, title]; rows of cells. */
export const table = (columns, rows, cls = '') => h('div.table-wrap', h(`table.list.small${cls}`, h('thead', h('tr', columns.map((c) => (Array.isArray(c) ? h('th', { title: c[1] }, c[0]) : h('th', c))))),
  h('tbody', rows.map((r) => h('tr', r.map((c) => (c instanceof Node && c.tagName === 'TD' ? c : h('td', c))))))));
export function tabs(g, key, list, onPick) {
  const w = work(g);
  if (!list.some(([k]) => k === w.tabs[key])) w.tabs[key] = list[0][0];
  return h('div.tabs', list.map(([k, l]) => h(`button${w.tabs[key] === k ? '.active' : ''}`, { onclick: () => { w.tabs[key] = k; onPick(); } }, l)));
}
/** Bank and voice of a part: set(msb, lsb, pgm). lists: the banks and voices of another unit. */
export function voicePick(v, set, label = '', lists = { banks: X.BANK_OPTIONS, voices: X.voiceOptions }) {
  const { banks } = lists, list = lists.voices(v.msb, v.lsb);
  return h('span.row', select(banks, v.msb * 128 + v.lsb, (b) => set(b >> 7, b & 127, v.pgm), { 'aria-label': `${label} bank` }),
    select(list, v.pgm, (p) => set(v.msb, v.lsb, p), { 'aria-label': `${label} voice` }));
}
export const lines = (title, list) => (list.length ? dialog(title, h('ul', list.map((x) => h('li', x)))) : null);
/** Head of a Song / Pattern / Phrases page: what is shown, its name, saving. */
export function pageHead(g, kind, { title, name, buttons = [] }) {
  const w = work(g), x = current(g, kind), saved = savedBadge(g, x);
  const el = h('div.obj-top', h('div.row', h('h2', title),
    select(w.ws[kind].map((s) => [s.no, W.itemLabel(kind, s)]), x.no, (no) => { w.no[kind] = no; refresh(g); }, { 'aria-label': title }),
    name, saved.el, buttons,
    button(`Save .${EXT[kind]}`, () => saveItem(g, kind, x), { title: `Save this ${KIND[kind]} as a QY700 disk file` }),
    button('To disk image', () => addItem(g, kind, x), { title: 'Put it into the disk image of the Disk page' }), REAL_DISK()),
  shortNote('Works on disk files, not live: the QY700 has no MIDI message for songs, patterns and phrases. Open and save files on the Disk page, and move them on a floppy with a computer\'s drive.'));
  return { el, destroy: saved.destroy };
}
/** What a page shows while nothing is open. */
export function nothingOpen(g, kind, title) {
  return h('div', h('div.obj-top', h('h2', title), shortNote('Works on disk files, not live: the QY700 has no MIDI message for songs, patterns and phrases.')),
    h('div.empty', `No ${KIND[kind]} is open. `, button('Open files', () => openFiles(g)), ' ', button(`New ${KIND[kind]}`, () => addNew(g, kind)), kind === 'songs' ? h('div.small.muted', 'A MIDI file opens as a new song.') : null));
}

// ---- Opening ------------------------------------------------------------------------------------------------------
export async function openFiles(g, accept = ACCEPT) {
  for (const f of await pickFiles(accept, true)) {
    try { await openBytes(g, f.name, new Uint8Array(await f.arrayBuffer()), f); } catch (err) { g.error(err, `Open ${f.name}`); }
  }
}
/** Open one file's bytes, from the computer or out of an image. */
export async function openBytes(g, name, data, blob = null) {
  const bytes = Uint8Array.from(data); // edits must not reach the file in the image
  const w = work(g), kind = W.kindOf(bytes), stem = name.replace(/\.[^.]*$/, '');
  if (kind === 'all') {
    const f = W.readFile(bytes), has = w.ws.songs.length + w.ws.styles.length, lost = unsavedNames(w).filter((x) => x !== 'the disk image');
    if (has && !(await confirmDialog(`Open ${name}`, `It replaces every song, style and Utility setting open in the editor${lost.length ? `. Not saved to a file: ${lost.join(', ')}` : ''}.`, 'Replace', lost.length > 0))) return;
    w.ws = { ...W.newWork(), ...f, name: stem };
    w.fresh = false; w.unsaved.clear();
    refresh(g); toast(`${name}: ${count(f.songs.length, 'song')}, ${count(f.styles.length, 'style')}`, 'good');
  } else if (kind === 'song' || kind === 'style') {
    const list = kind === 'song' ? 'songs' : 'styles';
    if (await place(g, list, W.readFile(bytes)[list][0], name)) toast(`${name} opened`, 'good');
  } else if (kind === 'midi' || kind === 'eseq') {
    const { song, report } = W.songFromMidi(bytes, Math.max(0, W.freeNo(w.ws, 'songs')), stem);
    if (!(await place(g, 'songs', song, name))) return;
    mark(g, song);
    toast(`${name} opened as song ${song.no + 1}`, 'good');
    await lines(`${name}: changed for the QY700`, report);
  } else if (/\.(img|ima)$/i.test(name) || bytes.length >= 720 * 1024) await openDisk(g, name, blob ?? new Blob([bytes]));
  else throw new Error('Not a QY700 file (.Q7A, .Q7S, .Q7P), MIDI file, ESEQ file or floppy image.');
}

/** Put a song or style into the editor: at its own number when that is free, else the user chooses. */
async function place(g, kind, item, name) {
  const w = work(g);
  if (W.find(w.ws, kind, item.no)) {
    const free = W.freeNo(w.ws, kind);
    const r = await formDialog(`Open ${name}`, [{ key: 'no', label: `Number of the ${KIND[kind]}`, type: 'select', value: free < 0 ? item.no : free, options: Array.from({ length: W.MAX[kind] }, (_, no) => {
      const there = W.find(w.ws, kind, no);
      return { value: no, label: there ? `${W.itemLabel(kind, there)} (is replaced)` : `${n2(no + 1)} (free)` };
    }) }], 'Open', `Number ${n2(item.no + 1)}, where it was saved, is taken.`);
    if (!r) return false;
    item.no = Number(r.no);
    const old = W.find(w.ws, kind, item.no);
    if (old && w.unsaved.has(old) && !(await confirmDialog('Replace', `${W.itemLabel(kind, old)} is not saved to a file. Replace it?`, 'Replace', true))) return false;
    w.unsaved.delete(old);
  }
  W.put(w.ws, kind, item);
  w.no[kind] = item.no;
  refresh(g);
  return true;
}
export function addNew(g, kind) {
  const w = work(g), no = W.freeNo(w.ws, kind);
  if (no < 0) { toast(`All ${W.MAX[kind]} ${kind} are used.`, 'warn'); return; }
  const x = kind === 'songs' ? W.emptySong(no) : W.emptyStyle(no);
  W.put(w.ws, kind, x);
  w.unsaved.add(x); w.no[kind] = no;
  refresh(g);
}

// ---- Saving -------------------------------------------------------------------------------------------------------
function saveItem(g, kind, x) {
  downloadBlob(W.saveOne(kind, x), W.diskName(W.nameOf(kind, x) || `${KIND[kind]}${n2(x.no + 1)}`, EXT[kind]));
  work(g).unsaved.delete(x); g.emit(STATE);
}
export function saveMidi(g, name, bytes, report = []) {
  downloadBlob(bytes, `${safeFileName(name || 'QY700')}.mid`, 'audio/midi');
  lines('MIDI file saved', report);
}
const everything = (w) => [...w.ws.songs, ...w.ws.styles, 'settings'];
function everythingSaved(w) { for (const x of everything(w)) w.unsaved.delete(x); }
function saveEverything(g) {
  const w = work(g);
  downloadBlob(W.saveAll(w.ws), W.diskName(w.ws.name || 'QY700ALL', 'Q7A'));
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
  if (dirs.length) await lines(`${name}: not read`, dirs.map((d) => `The folder ${d}: the QY700 uses no folders.`));
}
export const newDisk = (format = '1440') => ({ name: 'QY700.IMG', format, files: [], changed: false });
/** What the QY700 fills a file to on this disk. */
const cluster = (disk) => ({ cluster: disk.format === '720' ? 1024 : 512 });
/** Put a file into the image: one of that name is replaced only after asking. `holds`: the songs, styles and settings in it,
 * which count as saved once the image is. */
export async function addToDisk(g, name, bytes, holds = []) {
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
  const r = await formDialog('To the disk image', [{ key: 'name', label: 'File name (8 characters)', value: W.diskName(W.nameOf(kind, x) || `${KIND[kind]}${n2(x.no + 1)}`, EXT[kind]).split('.')[0], maxlength: 8 }], 'Add');
  if (!r) return;
  try { if (!(await addToDisk(g, `${r.name.trim()}.${EXT[kind]}`, W.saveOne(kind, x, cluster(disk)), [x]))) return; } catch (err) { g.error(err, 'Add to the disk image'); return; }
  refresh(g);
}
const kb = (n) => `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
const TYPES = { Q7A: 'all songs, styles and settings', Q7S: 'song', Q7P: 'style with its phrases', MID: 'MIDI file', ESQ: 'ESEQ song' };

// ---- Disk page ----------------------------------------------------------------------------------------------------
export function diskPage(root, g) {
  return filesPage(root, g, (box) => {
    const w = work(g), use = W.memoryUse(w.ws);
    const act = (fn) => async () => { try { await fn(); } catch (err) { g.error(err, 'Disk'); } };
    box.append(h('div.obj-top', h('div.row', h('h2', 'Disk'), h('button.btn.small.primary', { onclick: () => openFiles(g), title: 'QY700 files (.Q7A, .Q7S, .Q7P), MIDI files, ESEQ files, floppy images (.IMG)' }, 'Open files'), REAL_DISK()),
      h('p.small.muted', 'Works on files and disk images on this computer. MIDIMaster cannot reach the drive in the QY700: move files on a floppy with a computer\'s drive.')));

    // what is in the editor
    const listOf = (kind) => {
      const list = w.ws[kind];
      if (!list.length) return h('p.small.muted', `No ${kind}.`);
      return table(['Number', 'Name', 'Holds', ''], list.map((x) => [
        select(Array.from({ length: W.MAX[kind] }, (_, no) => { const t = W.find(w.ws, kind, no); return [no, t && t !== x ? `${W.itemLabel(kind, t)} (changes places)` : n2(no + 1)]; }), x.no,
          (no) => { const other = W.find(w.ws, kind, no), before = w.ws.songs.map((s) => s.tracks[32]); W.renumber(w.ws, kind, x.no, no); changed(w, x); if (other) changed(w, other); w.ws.songs.forEach((s, i) => { if (s.tracks[32] !== before[i] && kind === 'styles') changed(w, s); }); refresh(g); }, { 'aria-label': `Number of ${W.nameOf(kind, x)}` }),
        h('span', W.nameOf(kind, x) || '(no name)', ' ', w.unsaved.has(x) ? badge('not saved', 'warn') : null),
        kind === 'songs' ? `${count(x.tracks.slice(0, 32).filter((t) => t.length).length, 'track')}, ${count(W.songMeasures(x), 'measure')}` : `${count(x.sections.filter((t) => t.length).length, 'section')}, ${count(x.phrases.filter((t) => t.length).length, 'phrase')}`,
        h('td.row.slot-btns', h('a.btn.small.ghost', { href: `#/d/yamaha-qy700/files-${kind === 'songs' ? 'song' : 'pattern'}`, onclick: () => { w.no[kind] = x.no; } }, 'Edit'),
          button(`.${EXT[kind]}`, () => { saveItem(g, kind, x); refresh(g); }, { title: 'Save as a QY700 disk file' }),
          kind === 'songs' ? button('MIDI', () => { const r = W.songToMidi(x); saveMidi(g, W.nameOf(kind, x), r.bytes, r.report); }, { title: 'Save as a MIDI file' }) : null,
          button('To image', act(() => addItem(g, kind, x)), { title: 'Put it into the disk image below' }),
          button('✕', async () => { if (await confirmDialog(`Close ${KIND[kind]}`, `Take ${W.itemLabel(kind, x)} out of the editor?${w.unsaved.has(x) ? ' It is not saved to a file.' : ''} No file is changed.`, 'Close', w.unsaved.has(x))) { W.remove(w.ws, kind, x.no); w.unsaved.delete(x); refresh(g); } }, { title: 'Take out of the editor' }))]));
    };
    const all = (ask) => async () => { if (await confirmDialog('One file with everything', 'Loading a .Q7A on the QY700 replaces all its songs, styles and Utility settings.', 'Save')) await ask(); };
    box.append(card('In the editor',
      h('div.row', button('New song', () => addNew(g, 'songs')), button('New style', () => addNew(g, 'styles')),
        button('Save all as .Q7A', act(all(() => { saveEverything(g); refresh(g); })), { title: 'Every song, style and the Utility settings in one file' }),
        button('.Q7A to image', act(all(async () => { const d = (w.disk ??= newDisk()); await addToDisk(g, W.diskName(w.ws.name || 'QY700ALL', 'Q7A'), W.saveAll(w.ws, cluster(d)), everything(w)); refresh(g); }))),
        h('span.small.muted', { title: `${use.blocks} of ${use.of} blocks of 128 bytes` }, `${use.percent}% of the QY700's memory`), use.blocks > use.of ? badge('more than the QY700 holds', 'bad') : null),
      h('h3', { style: { marginTop: '12px' } }, 'Songs'), listOf('songs'), h('h3', { style: { marginTop: '12px' } }, 'Styles'), listOf('styles')));

    // the image
    const d = w.disk;
    if (!d) { box.append(card('Disk image', h('p.small.muted', 'Open an image, or start an empty one to collect files for a floppy.'), h('div.row', button('New 1.44 MB image', () => { w.disk = newDisk('1440'); refresh(g); }), button('New 720 KB image', () => { w.disk = newDisk('720'); refresh(g); })))); return; }
    const room = floppyRoom(d.format), used = floppyUse(d.files, d.format);
    const over = used > room.bytes || d.files.length > room.files;
    box.append(card(`Disk image: ${d.name}`,
      h('div.row', field('Format', select(Object.values(FLOPPY_FORMATS).map((f) => [f.key, f.label]), d.format, (v) => { d.format = v; d.changed = true; refresh(g); })),
        button('Add files', act(async () => { for (const f of await pickFiles('.q7a,.q7s,.q7p,.mid,.esq', true)) await addToDisk(g, W.diskName(f.name.replace(/\.[^.]*$/, ''), f.name.split('.').pop().toUpperCase().replace(/^MIDI$/, 'MID'), []), new Uint8Array(await f.arrayBuffer())); refresh(g); }), { title: 'Files from this computer' }),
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
          button('✕', async () => { if (await confirmDialog(`Remove ${f.name}`, `Take ${f.name} out of the image in the editor? The opened file is not changed.`, 'Remove', true)) { d.files = d.files.filter((x) => x !== f); d.changed = true; refresh(g); } }, { title: 'Take out of the image' }))])) : h('p.small.muted', 'No files yet: add songs and styles with "To image".')));
  });
}

// ---- Setup page (UTILITY) -----------------------------------------------------------------------------------------
const NOTES = Array.from({ length: 128 }, (_, n) => [n, `${n} ${X.noteText(n)}`]);
const WHEEL = [[0xff, 'Off'], [0x80, 'Cat (channel after touch)'], [0x81, 'Vel (velocity)'], [0x82, 'Tmp (tempo)'], ...Array.from({ length: 128 }, (_, n) => [n, `CC ${n}`])];
const CHANNELS = Array.from({ length: 16 }, (_, c) => [c, `Ch ${c + 1}`]);
/** The control of one Utility setting; b: the 112 bytes. */
export function utilityControl(b, [, label, at, how], onSet) {
  const byte = (v) => { b[at] = v; onSet(); }, attrs = { 'aria-label': label };
  if (Array.isArray(how)) return typeof how[0] === 'number' ? number(b[at], how[0], how[1], byte, attrs) : select(how.map((t, v) => [v, t]), b[at], byte, attrs);
  if (how === 'note') return select(NOTES, b[at], byte, attrs);
  if (how === 'wheel') return select(WHEEL, b[at], byte, attrs);
  if (how === 'click') return select([[0xff, 'Off'], ...CHANNELS], b[at], byte, attrs);
  if (how === 'channel') return select([[0xff, 'ALL'], ...CHANNELS], b[at], byte, attrs);
  if (how.bit !== undefined) {
    const word = (b[at] << 8) | b[at + 1];
    return select([[1, 'Pass'], [0, 'Cut']], (word >> how.bit) & 1, (v) => { const x = ((b[at] << 8) | b[at + 1]) & ~(1 << how.bit) | (v << how.bit); b[at] = (x >> 8) & 255; b[at + 1] = x & 255; onSet(); }, attrs);
  }
  if (how.unit) return select(Array.from({ length: how.max - how.min + 1 }, (_, i) => [how.min + i, how.off && i === 0 ? how.off : `${how.min + i}${how.unit}`]), b[at], byte, attrs);
  const zero = how.zero ?? 0, v = how.size === 2 ? (b[at] << 8) | b[at + 1] : b[at];
  return number(v - zero, how.min - zero, how.max - zero, (x) => { const n = x + zero; if (how.size === 2) { b[at] = n >> 8; b[at + 1] = n & 255; } else b[at] = n; onSet(); }, attrs);
}
export function setupPage(root, g) {
  return filesPage(root, g, (box, render) => {
    const w = work(g), mine = !w.ws.settings, b = (w.ws.settings ??= W.newSettings()), saved = savedBadge(g, 'settings');
    if (mine) w.fresh = true;
    box.append(h('div.obj-top', h('div.row', h('h2', 'Setup'), saved.el, REAL_DISK()),
      shortNote('The UTILITY settings of a .Q7A file, not live: the QY700 has no MIDI message for them. Loading a .Q7A on the unit replaces its Utility settings, songs and styles.'),
      w.fresh ? h('p.small.muted', 'No .Q7A is open: these are the settings as delivered, with XG Parameter OUT at Out-A,B.') : null),
    tabs(g, 'setup', S.UTILITY.map((p) => [p.page, p.page]), render));
    const page = S.UTILITY.find((p) => p.page === w.tabs.setup), set = () => mark(g, 'settings');
    if (page.page === 'MIDI filter') {
      const ports = ['IN-A', 'IN-B', 'OUT-A', 'OUT-B'], n = page.items.length / 4;
      box.append(card(null, table(['', ...ports], Array.from({ length: n }, (_, i) => [page.items[i][1].replace(' IN-A', ''), ...ports.map((_p, k) => utilityControl(b, page.items[k * n + i], set))]))));
    } else box.append(card(null, h('div.params', page.items.map((it) => field(it[1], utilityControl(b, it, set))))));
    return { destroy: saved.destroy };
  });
}
