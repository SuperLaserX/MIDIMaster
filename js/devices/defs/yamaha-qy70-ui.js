// Yamaha QY70: the pages for its songs, styles and Utility settings. This file: what is open in the editor, the controls the
// pages share, the transfers with the unit (yamaha-qy70-seq.js), and the Memory and Setup pages. The Song, Pattern and Phrases
// pages: yamaha-qy70-ui-song.js, -ui-style.js. What the pages do to the data: yamaha-qy70-work.js.
//
// These pages work on copies: the unit's memory changes only with "Store". What a store replaces is read first and kept on
// the Memory page.

import { h, clear, toast, badge, confirmDialog, formDialog, dialog, downloadBlob, pickFiles, keepScroll, shortNote, safeFileName } from '../../core/ui/dom.js';
import { button, card, check, field, lines, number, select, table } from './yamaha-qy700-ui.js';
import * as Q from './yamaha-qy70-format.js';
import * as S from './yamaha-qy70-seq.js';
import * as W from './yamaha-qy70-work.js';
import { noteText } from './yamaha-qy70-xg.js';
import { itemUndo, itemWatch } from './yamaha-item-undo.js';

export { PAGE_UNDO } from './yamaha-item-undo.js';

const DRAW = 'qy70-items', STATE = 'qy70-state';
const KIND = { songs: 'song', styles: 'style' }, MAX = { songs: Q.SONGS, styles: Q.STYLES };
const HOW = 'First show the main page of Song or Pattern on the QY70 and stop it.';
const n2 = (v) => String(v).padStart(2, '0'), many = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const place = (kind, no) => (kind === 'songs' ? n2(no + 1) : `U${n2(no + 1)}`);

// ---- What is open -------------------------------------------------------------------------------------------------
/** { songs, styles (open copies), unsaved (neither stored nor in a file), lists (the unit's), replaced, settings, page states } */
export function work(g) {
  if (!g.qy70Work) {
    const w = g.qy70Work = { songs: [], styles: [], unsaved: new Set(), lists: null, replaced: [], settings: null, no: { songs: 0, styles: 0 }, section: 0, phrase: 0, tabs: {}, at: {}, grooves: new WeakMap(), pane: null, busy: false };
    g.leaveGuards?.set('qy70-items', { asks: () => unsavedNames(w).length > 0,
      ask: () => confirmDialog('Leave the QY70', `Not stored and not in a file: ${unsavedNames(w).join(', ')}. Leave and lose the changes?`, 'Leave', true) });
  }
  return g.qy70Work;
}
export const unsavedNames = (w) => [...['songs', 'styles'].flatMap((k) => w[k].filter((x) => w.unsaved.has(x)).map((x) => `${KIND[k]} ${W.itemLabel(x)}`)), ...(w.unsaved.has('settings') ? ['the Utility settings'] : [])];
const find = (w, kind, no) => w[kind].find((x) => x.no === no) ?? null;
const put = (w, kind, item) => { w[kind] = [...w[kind].filter((x) => x.no !== item.no), item].sort((a, b) => a.no - b.no); };
export const refresh = (g) => g.emit(DRAW);
/** An edit of a song, a style or the settings. */
export function mark(g, item) { work(g).unsaved.add(item); g.emit(STATE); }
export function current(g, kind) {
  const w = work(g), x = find(w, kind, w.no[kind]) ?? w[kind][0] ?? null;
  if (x) w.no[kind] = x.no;
  return x;
}

// ---- Page parts ---------------------------------------------------------------------------------------------------
// Undo of the song or style shown, over every tab of its pages (yamaha-item-undo.js).
const TITLES = { song: 'Song', style: 'Pattern', phrases: 'Phrases' };
/** A page that is drawn again when what is open changes. draw(box, render, undo) may return { destroy }. kind: 'songs' or
 *  'styles', page: the key of its tabs: undo is the element with Undo and Redo of the one shown. */
export function itemsPage(root, g, draw, kind = null, page = null) {
  const item = () => current(g, kind);
  const U = kind ? itemUndo({ w: work(g), page, titles: TITLES, item, W, nameOf: Q.nameOf, phraseOf: W.userPhrase, mark: (x) => mark(g, x), refresh: () => refresh(g) }) : null;
  const box = h('div.qy-files');
  root.append(box);
  let inner = null, again = false, gone = false;
  const render = () => {
    if (again || gone) return;
    again = true;
    try { inner?.destroy?.(); inner = null; keepScroll(box, () => { clear(box); inner = draw(box, render, U?.el ?? null) ?? null; }); } finally { again = false; }
  };
  const watch = U ? itemWatch(U, item) : null;
  const off = g.on(DRAW, () => { watch?.(); render(); }), offState = U ? g.on(STATE, watch) : null;
  watch?.();
  render();
  return { destroy() { gone = true; off?.(); offState?.(); U?.destroy(); inner?.destroy?.(); } };
}
function savedBadge(g, item) {
  const el = h('span'), draw = () => { clear(el); if (work(g).unsaved.has(item)) el.append(badge('not stored', 'warn', { title: 'Changed in the editor: neither stored on the QY70 nor saved to a file yet' })); };
  draw();
  return { el, destroy: g.on(STATE, draw) };
}
const get = (item, d, i) => Q.getField(item.setup, d, i);
/** A number of a setup (entry i of a field), shown from its zero. */
export const setupNumber = (g, item, d, i = 0, label = '', onSet = null) =>
  number(get(item, d, i) - d.zero, d.min - d.zero, d.max - d.zero, (v) => { Q.setField(item.setup, d, i, v + d.zero); mark(g, item); onSet?.(v); }, { 'aria-label': label || null });
export const setupSelect = (g, item, d, i, options, label = '', onSet = null) =>
  select(options, get(item, d, i), (v) => { Q.setField(item.setup, d, i, v); mark(g, item); onSet?.(v); }, { 'aria-label': label || null });
/** One bit a track (mutes, play effects bypassed). */
export const setupBit = (g, item, d, bit, title, onSet = null) =>
  check(!!((get(item, d) >> bit) & 1), (v) => { Q.setField(item.setup, d, 0, (get(item, d) & ~(1 << bit)) | (v ? 1 << bit : 0)); mark(g, item); onSet?.(v); }, title);
export function tabs(g, key, list, onPick) {
  const w = work(g);
  if (!list.some(([k]) => k === w.tabs[key])) w.tabs[key] = list[0][0];
  return h('div.tabs', list.map(([k, l]) => h(`button${w.tabs[key] === k ? '.active' : ''}`, { onclick: () => { w.tabs[key] = k; onPick(); } }, l)));
}
/** Head of a Song / Pattern / Phrases page. */
export function pageHead(g, kind, { title, name, buttons = [], undo = null }) {
  const w = work(g), x = current(g, kind), saved = savedBadge(g, x);
  return { destroy: saved.destroy, el: h('div.obj-top', h('div.row', h('h1', title),
    select(w[kind].map((s) => [s.no, W.itemLabel(s)]), x.no, (no) => { w.no[kind] = no; refresh(g); }, { 'aria-label': title }),
    name, saved.el, h('button.btn.small.primary', { disabled: !g.connected, onclick: () => storeItem(g, kind, x), title: `Store this ${KIND[kind]} on the QY70 at its number` }, 'Store'),
    button('Save .syx', () => saveFile(g, kind, x), { title: `Save this ${KIND[kind]} to a file` }), buttons, undo),
  shortNote(`A copy, not live: the QY70 changes only with Store. ${HOW}`)) };
}
export const nothingOpen = (g, kind, title) => h('div', h('div.obj-top', h('h1', title), shortNote(`Works on a copy; Store writes it to the QY70. ${HOW}`)),
  h('div.empty', `No ${KIND[kind]} is open. `, h('button.btn.small.primary', { disabled: !g.connected, onclick: () => pickFromUnit(g, kind) }, 'Read from the QY70'), ' ', button('Open file', () => openFiles(g)), ' ', button(`New ${KIND[kind]}`, () => addNew(g, kind))));

// ---- The unit -----------------------------------------------------------------------------------------------------
/** One transfer at a time; the editor's own playback stops first. */
async function transfer(g, title, fn) {
  const w = work(g);
  if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return undefined; }
  if (w.busy || g.job) { toast('Another transfer is running. Try again when it is done.', 'warn'); return undefined; }
  if (S.liveEdited(g) && !(await confirmDialog(title, 'The QY70 loads its song or pattern again after this. Your live changes to parts and effects stay if it shows the Song page and a song can hold them; the others are lost.', 'Continue'))) return undefined;
  w.busy = true;
  try {
    if (w.pane) { w.pane.destroy(); w.pane = null; await new Promise((r) => { setTimeout(r, 400); }); await g.client.drain(); refresh(g); } // Stop puts the parts back a moment later
    g.setBusy(1, title);
    return await fn(w);
  } catch (err) { g.error(err, title); return undefined; } finally { w.busy = false; g.setBusy(0); }
}
export const readList = (g) => transfer(g, 'Reading the list', async (w) => { w.lists = await S.inBulkMode(g, S.readLists); refresh(g); return w.lists; });
/** Read a song or style off the unit into the editor. */
async function readFromUnit(g, kind, no) {
  const w = work(g), there = find(w, kind, no);
  if (there && w.unsaved.has(there) && !(await confirmDialog('Read from the QY70', `${W.itemLabel(there)} in the editor is not stored. Replace it?`, 'Replace', true))) return;
  const x = await transfer(g, `Reading ${KIND[kind]} ${place(kind, no)}`, () => S.inBulkMode(g, async (io) => { const r = await S.readItem(io, kind, no); if (!r) throw new Error(`${KIND[kind]} ${place(kind, no)} is empty on the QY70.`); return r; }));
  if (!x) return;
  if (there) w.unsaved.delete(there);
  put(w, kind, x); w.no[kind] = no;
  refresh(g); toast(`${W.itemLabel(x)} is in the editor`, 'good');
}
async function pickFromUnit(g, kind) {
  const w = work(g), lists = w.lists ?? await readList(g);
  if (!lists) return;
  const list = lists[kind].filter(Boolean);
  if (!list.length) { toast(`The QY70 has no ${KIND[kind]} in its memory.`, 'warn'); return; }
  const r = await formDialog('Read from the QY70', [{ key: 'no', label: KIND[kind] === 'song' ? 'Song' : 'User style', type: 'select', value: list[0].no, options: list.map((x) => ({ value: x.no, label: `${place(kind, x.no)} ${x.name}` })) }], 'Read');
  if (r) await readFromUnit(g, kind, Number(r.no));
}
async function storeItem(g, kind, item) {
  const w = work(g), lists = w.lists ?? await readList(g);
  if (!lists) return;
  const there = lists[kind][item.no], at = place(kind, item.no);
  if (!(await confirmDialog(`Store ${W.itemLabel(item)}`, there ? `It replaces ${KIND[kind]} ${at} ${there.name || '(no name)'} on the QY70. The old one is read first and kept on the Memory page. ${HOW}` : `${at} is empty on the QY70. ${HOW}`, 'Store', !!there))) return;
  let old = null;
  const r = await transfer(g, `Storing ${W.itemLabel(item)}`, () => S.writeItem(g, kind, item, { progress: (x) => g.setBusy(1, `Storing ${W.itemLabel(item)}: ${Math.round(x * 100)}%`), onBefore: (b) => { old = b; if (b) w.replaced = [{ kind, item: b, at: new Date() }, ...w.replaced]; } }));
  if (r) {
    w.lists = r.lists;
    if (r.ok) { w.unsaved.delete(item); toast(`${W.itemLabel(item)} is stored and read back equal`, 'good'); } else await dialog('Not stored whole', h('p', `What the QY70 has now is not what was sent. Store again${old ? ', or put the old one back on the Memory page' : ''}.`));
  } else { w.lists = null; if (old) await dialog('The transfer did not finish', h('p', `${at} may be empty on the QY70 now. The old ${KIND[kind]} is on the Memory page under "Replaced": put it back, or store again.`)); }
  refresh(g);
}

// ---- Files --------------------------------------------------------------------------------------------------------
const syx = (kind, x) => Uint8Array.from([Q.enterBulk(), ...Q.messagesOf(kind, x), Q.leaveBulk()].flat());
function saveFile(g, kind, x) {
  downloadBlob(syx(kind, x), `${safeFileName(`QY70_${KIND[kind]}_${place(kind, x.no)}_${Q.nameOf(x)}`)}.syx`);
  work(g).unsaved.delete(x); g.emit(STATE);
}
export function saveMidi(name, bytes, report = []) { downloadBlob(bytes, `${safeFileName(name || 'QY70')}.mid`, 'audio/midi'); lines('MIDI file saved', report); }
export async function openFiles(g, accept = '.syx,.mid,.midi') {
  for (const f of await pickFiles(accept, true)) {
    try { await openBytes(g, f.name, new Uint8Array(await f.arrayBuffer())); } catch (err) { g.error(err, `Open ${f.name}`); }
  }
}
const messages = (b) => { const o = []; for (let i = 0; i < b.length; i++) if (b[i] === 0xf0) { let e = b.indexOf(0xf7, i); if (e < 0) e = b.length - 1; o.push(b.slice(i, e + 1)); i = e; } return o; };
export async function openBytes(g, name, bytes) {
  const w = work(g);
  if (bytes[0] === 0xf0) {
    const r = Q.readMessages(messages(bytes));
    if (!r.songs.length && !r.styles.length && !r.settings) throw new Error(r.damaged ? 'The QY70 data in this file is damaged.' : 'No QY70 song, style or settings in this file. Files with parts, effects or drum setups open on their own pages.');
    let n = 0;
    for (const kind of ['songs', 'styles']) for (const x of r[kind]) if (await placeItem(g, kind, x, name)) n++;
    if (r.settings && (!w.unsaved.has('settings') || await confirmDialog(`Open ${name}`, 'It replaces the Utility settings in the editor, which are not stored.', 'Replace', true))) { w.settings = r.settings; w.unsaved.delete('settings'); }
    refresh(g);
    toast(`${name}: ${[n ? n === 1 ? 'one song or style' : `${n} songs and styles` : '', r.settings ? 'Utility settings' : ''].filter(Boolean).join(', ') || 'nothing opened'}`, r.damaged ? 'warn' : 'good');
    if (r.damaged) await lines(`${name}: damaged`, [`${many(r.damaged, 'part')} of the file could not be read and ${r.damaged === 1 ? 'is' : 'are'} left out.`]);
    return;
  }
  const { song, report } = W.songFromMidi(bytes, Math.max(0, freeNo(w, 'songs')), name.replace(/\.[^.]*$/, ''));
  if (!(await placeItem(g, 'songs', song, name))) return;
  mark(g, song); refresh(g);
  toast(`${name} is song ${n2(song.no + 1)} in the editor`, 'good');
  await lines(`${name}: changed for the QY70`, report);
}
function freeNo(w, kind) {
  const free = (no) => !find(w, kind, no) && !w.lists?.[kind][no];
  for (let no = 0; no < MAX[kind]; no++) if (free(no)) return no;
  for (let no = 0; no < MAX[kind]; no++) if (!find(w, kind, no)) return no;
  return -1;
}
/** Put a song or style into the editor: at its number when nothing is open there, else the user chooses. */
async function placeItem(g, kind, item, name) {
  const w = work(g);
  if (find(w, kind, item.no) || item.no >= MAX[kind]) {
    const free = freeNo(w, kind), r = await formDialog(`Open ${name}`, [{ key: 'no', label: `Number of the ${KIND[kind]}`, type: 'select', value: free < 0 ? item.no : free, options: Array.from({ length: MAX[kind] }, (_, no) => {
      const t = find(w, kind, no);
      return { value: no, label: t ? `${W.itemLabel(t)} (is replaced)` : place(kind, no) };
    }) }], 'Open', `Number ${place(kind, item.no)} is open in the editor.`);
    if (!r) return false;
    item.no = Number(r.no);
    const old = find(w, kind, item.no);
    if (old && w.unsaved.has(old) && !(await confirmDialog('Replace', `${W.itemLabel(old)} is not stored. Replace it?`, 'Replace', true))) return false;
    if (old) w.unsaved.delete(old);
  }
  put(w, kind, item); w.no[kind] = item.no;
  return true;
}
export function addNew(g, kind) {
  const w = work(g), no = freeNo(w, kind);
  if (no < 0) { toast(`All ${MAX[kind]} ${kind} are open.`, 'warn'); return; }
  const x = kind === 'songs' ? Q.emptySong(no) : Q.emptyStyle(no);
  put(w, kind, x); w.unsaved.add(x); w.no[kind] = no;
  refresh(g);
}

// ---- Memory page --------------------------------------------------------------------------------------------------
const share = (blocks) => `${((blocks * 100) / Q.MEMORY_BLOCKS).toFixed(1)}%`;
export function memoryPage(root, g) {
  return itemsPage(root, g, (box) => {
    const w = work(g), off = !g.connected, edit = (kind, x) => h('a.btn.small.ghost', { href: `#/d/yamaha-qy70/seq-${kind === 'songs' ? 'song' : 'pattern'}`, onclick: () => { w.no[kind] = x.no; } }, 'Edit');
    box.append(h('div.obj-top', h('div.row', h('h1', 'Memory'), h('button.btn.small.primary', { disabled: off, onclick: () => readList(g) }, w.lists ? 'Read the list again' : 'Read the list'), button('Open file', () => openFiles(g), { title: 'QY70 dumps (.syx) and MIDI files' })),
      shortNote(`The QY70's 20 songs and 64 user styles. ${HOW} The editor works on copies: only Store changes the unit. To delete a song or style, use the QY70's own Clear job.`)));
    const unit = (kind) => {
      const list = w.lists[kind].filter(Boolean);
      return list.length ? table(['Number', 'Name', ['Memory', 'Its part of the QY70\'s memory'], ''], list.map((x) => [place(kind, x.no), x.name || '(no name)', share(x.blocks), h('td.row.slot-btns', button('Read', () => readFromUnit(g, kind, x.no), { disabled: off, title: 'Open a copy in the editor' }))])) : h('p.small.muted', `No ${kind}.`);
    };
    box.append(card('On the QY70', ...(w.lists ? [h('p.small.muted', `${share(S.usedBlocks(w.lists))} of the memory is used.`), h('h3', 'Songs'), unit('songs'), h('h3', { style: { marginTop: '12px' } }, 'User styles'), unit('styles')] : [h('p.small.muted', 'Not read yet.')])));
    const mine = (kind) => (w[kind].length ? table(['Number', 'Name', 'Holds', ['Memory', 'What it needs of the QY70\'s memory'], ''], w[kind].map((x) => [
      select(Array.from({ length: MAX[kind] }, (_, no) => { const t = find(w, kind, no), u = w.lists?.[kind][no]; return [no, t && t !== x ? `${W.itemLabel(t)} (changes places)` : `${place(kind, no)}${u ? ` (on the QY70: ${u.name})` : ''}`]; }), x.no,
        (no) => { const other = find(w, kind, no); if (other) { other.no = x.no; w.unsaved.add(other); } x.no = no; w.unsaved.add(x); w[kind].sort((a, b) => a.no - b.no); refresh(g); }, { 'aria-label': `Number of ${Q.nameOf(x)}` }),
      h('span', Q.nameOf(x) || '(no name)', ' ', w.unsaved.has(x) ? badge('not stored', 'warn') : null),
      kind === 'songs' ? `${many(x.tracks.slice(0, Q.TRACKS).filter((t) => t.length).length, 'track')}, ${many(W.songMeasures(x), 'measure')}` : many(x.phrases.filter((t) => t.length).length, 'user phrase'), share(Q.blocksUsed(x)),
      h('td.row.slot-btns', edit(kind, x), button('Store', () => storeItem(g, kind, x), { disabled: off, title: 'Store it on the QY70 at this number' }), button('.syx', () => { saveFile(g, kind, x); refresh(g); }, { title: 'Save to a file' }),
        kind === 'songs' ? button('MIDI', () => { const r = W.songToMidi(x); saveMidi(Q.nameOf(x), r.bytes, r.report); }, { title: 'Save as a MIDI file' }) : null,
        button(['xmark'], async () => { if (!w.unsaved.has(x) || await confirmDialog(`Close ${KIND[kind]}`, `${W.itemLabel(x)} is not stored. Take it out of the editor?`, 'Close', true)) { w[kind] = w[kind].filter((y) => y !== x); w.unsaved.delete(x); refresh(g); } }, { title: 'Take out of the editor; the QY70 is not changed', 'aria-label': 'Close' }))])) : h('p.small.muted', `No ${kind} are open.`));
    box.append(card('In the editor', h('div.row', button('New song', () => addNew(g, 'songs')), button('New style', () => addNew(g, 'styles'))), h('h3', { style: { marginTop: '12px' } }, 'Songs'), mine('songs'), h('h3', { style: { marginTop: '12px' } }, 'User styles'), mine('styles')));
    if (w.replaced.length) {
      box.append(card('Replaced on the QY70', h('p.small.muted', 'Kept here until you leave this device.'), table(['Number', 'Name', 'Replaced at', ''], w.replaced.map((r) => [place(r.kind, r.item.no), Q.nameOf(r.item) || '(no name)', r.at.toLocaleTimeString(),
        h('td.row.slot-btns', button('Put back', () => storeItem(g, r.kind, r.item), { disabled: off, title: 'Store it on the QY70 again' }), button('.syx', () => saveFile(g, r.kind, r.item), { title: 'Save to a file' }))]))));
    }
    return null;
  });
}

// ---- Setup page (UTILITY) -----------------------------------------------------------------------------------------
const NOTES = Array.from({ length: 128 }, (_, n) => [n, `${n} ${noteText(n)}`]);
/** The control of one Utility setting; b: the 32 bytes. */
export function utilityControl(b, [label, at, how], onSet) {
  const attrs = { 'aria-label': label }, word = (b[at] << 8) | b[at + 1];
  if (how === 'tune') return h('span.row', number((word - 1024) / 10, -102.4, 102.3, (v) => { const n = Math.round(v * 10) + 1024; for (const a of [at, at + 2]) { b[a] = n >> 8; b[a + 1] = n & 255; } onSet(); }, { ...attrs, step: 0.1 }), h('span.small.muted', 'cents'));
  if (how === 'filter') return select(Q.FILTER, word, (v) => { b[at] = v >> 8; b[at + 1] = v & 255; onSet(); }, attrs);
  return select(how === 'note' ? NOTES : how, b[at], (v) => { b[at] = v; onSet(); }, attrs);
}
export function setupPage(root, g) {
  return itemsPage(root, g, (box, render) => {
    const w = work(g), b = w.settings, off = !g.connected, saved = savedBadge(g, 'settings');
    const read = async () => {
      if (w.unsaved.has('settings') && !(await confirmDialog('Read from the QY70', 'The settings in the editor are not stored. Replace them?', 'Replace', true))) return;
      const s = await transfer(g, 'Reading the settings', () => S.readSettings(g));
      if (s) { w.settings = s; w.unsaved.delete('settings'); refresh(g); }
    };
    const store = async () => {
      if (!(await confirmDialog('Store the settings', `They replace the Utility settings of the QY70.${b[15] ? '' : ' XG parameter out is Off: the editor can then no longer read parts and effects.'} ${HOW}`, 'Store'))) return;
      const r = await transfer(g, 'Storing the settings', () => S.writeSettings(g, b));
      if (!r) return;
      if (r.ok) { w.unsaved.delete('settings'); refresh(g); toast('The settings are stored', 'good'); } else toast('The QY70 did not keep the settings as sent. Read them again.', 'warn', 6000);
    };
    box.append(h('div.obj-top', h('div.row', h('h1', 'Setup'), h(`button.btn.small${b ? '.ghost' : '.primary'}`, { disabled: off, onclick: read }, 'Read from the QY70'),
      b ? h('button.btn.small.primary', { disabled: off, onclick: store }, 'Store') : null, saved.el, b ? button('Save .syx', () => { downloadBlob(Uint8Array.from([Q.enterBulk(), Q.settingsMessage(b), Q.leaveBulk()].flat()), 'QY70_settings.syx'); w.unsaved.delete('settings'); g.emit(STATE); }) : null, button('Open file', () => openFiles(g, '.syx'))),
    shortNote(`The Utility settings, not live: the QY70 takes them with Store. ${HOW}`)));
    if (!b) { box.append(h('div.empty', 'The settings are not read yet.')); return { destroy: saved.destroy }; }
    box.append(tabs(g, 'setup', Q.UTILITY.map(([p]) => [p, p]), render), card(null, h('div.params', Q.UTILITY.find(([p]) => p === w.tabs.setup)[1].map((it) => field(it[0], utilityControl(b, it, () => mark(g, 'settings')))))));
    return { destroy: saved.destroy };
  });
}
