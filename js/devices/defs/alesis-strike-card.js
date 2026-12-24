// Alesis Strike: its SD card (or a copy of it) in the editor: the kits in Kits/<folder>/<name>.skt and the names of the
// instruments in Instruments/<folder>/<name>.sin. A card is { label, kits: [{ folder, name }], read(k), write(k, bytes) }.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import * as F from './alesis-strike-files.js';
import * as P from './alesis-strike-params.js';
import * as U from './alesis-strike-usb.js';

const cards = new WeakMap(); // the card of each open device
export const cardOf = (g) => cards.get(g) ?? null;
export const setCard = (g, card) => { cards.set(g, card); g.emit?.('strike-card'); };
const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
async function* filesIn(dir, ext, folder = '') {
  for await (const [n, x] of dir.entries()) {
    if (n.startsWith('.')) continue;
    if (x.kind === 'directory') yield* filesIn(x, ext, folder ? `${folder}/${n}` : n);
    else if (n.toLowerCase().endsWith(ext)) yield { folder, name: n.slice(0, -ext.length), handle: x, dir };
  }
}
const order = (a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name);
/** The card in a folder the user chose: the card itself, or its Kits folder. */
export async function openFolder(root, onProgress = () => {}) {
  const kitsDir = root.name.toLowerCase() === 'kits' ? root : await child(root, 'Kits');
  if (!kitsDir) throw new Error('No Kits folder in there. Choose the Strike\'s SD card itself, or a copy of it.');
  const kits = [], instruments = kitsDir === root ? null : await child(root, 'Instruments');
  for await (const k of filesIn(kitsDir, '.skt')) kits.push(k);
  let own = 0;
  if (instruments) for await (const x of filesIn(instruments, '.sin')) { const path = x.folder ? `${x.folder}/${x.name}` : x.name; if (path.length < F.PATH && P.indexOf(path) >= P.FACTORY) own++; if (own % 100 === 99) onProgress(own); }
  return {
    label: root.name, kits: kits.sort(order), own, instruments: !!instruments,
    read: async (k) => new Uint8Array(await (await k.handle.getFile()).arrayBuffer()),
    async write(k, bytes) {
      let dir = kitsDir; for (const f of k.folder.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(f, { create: true });
      const handle = await dir.getFileHandle(`${k.name}.skt`, { create: true }), w = await handle.createWritable();
      await w.write(bytes); await w.close();
      return handle;
    },
  };
}
/** A card in memory (demo mode, tests). files: { 'FOLDER/Name': kit file }. */
export function memoryCard(files, label = 'Demo card') {
  const kits = Object.keys(files).map((p) => { const i = p.lastIndexOf('/'); return { folder: p.slice(0, i), name: p.slice(i + 1) }; }).sort(order);
  return { label, kits, own: 0, instruments: true, files, read: async (k) => files[`${k.folder}/${k.name}`], write: async (k, bytes) => { files[`${k.folder}/${k.name}`] = bytes; } };
}
export async function chooseCard(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single kit files.');
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'strike-sd' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card');
  try { const card = await openFolder(root); setCard(g, card); return card; } finally { g.setBusy?.(0); }
}
export async function openKit(g, k) { const d = F.readKit(await cardOf(g).read(k), k.name); g.setObjectData('kit', d); return d; }

export const NAME_FIELD = { length: 32, chars: (c) => c >= 32 && c < 127 && !'"*/:<>?\\|'.includes(String.fromCharCode(c)), help: '32 characters: letters, digits and the signs a file name can have' };
/** Write a kit onto the card and read it back. The file it replaces is kept for Put back. */
export async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const card = cardOf(g);
  if (!card) throw new Error('Open the card first (Card page).');
  const folders = [...new Set(['USER', ...card.kits.map((k) => k.folder)])].filter(Boolean).sort(), at = card.open ?? {}, name = F.kitName(d);
  const r = await form('Save to the card', [{ key: 'folder', label: 'Folder', type: 'select', value: folders.includes(at.folder) ? at.folder : 'USER', options: folders.map((f) => ({ value: f, label: f })) }, { key: 'name', label: 'Name', type: 'text', value: name }], 'Save');
  if (!r) return null;
  const clean = [...String(r.name).trim()].filter((c) => NAME_FIELD.chars(c.charCodeAt(0))).join('').slice(0, NAME_FIELD.length).replace(/[. ]+$/, '');
  if (!clean) throw new Error('A kit needs a name.');
  const old = card.kits.find((k) => k.folder.toLowerCase() === r.folder.toLowerCase() && k.name.toLowerCase() === clean.toLowerCase());
  if (old && !(await confirm('Replace the kit', `${old.name} is already in ${old.folder}. Replace it?`, 'Replace'))) return null;
  const k = old ?? { folder: r.folder, name: clean }, bytes = F.writeKit(d), before = old ? Uint8Array.from(await card.read(old)) : null;
  const handle = await card.write(k, bytes); if (handle) k.handle = handle;
  const back = await card.read(k);
  if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error('The kit read back from the card is not the one written. Write it again before you take the card out.');
  if (!old) { card.kits.push(k); card.kits.sort(order); }
  if (before) card.before = { k, bytes: before };
  card.open = k; F.setKitName(d, clean); g.setObjectData('kit', d); g.emit?.('strike-card');
  return k;
}
export async function putBack(g) { const c = cardOf(g), b = c?.before; if (!b) return null; await c.write(b.k, b.bytes); c.before = null; g.emit?.('strike-card'); return b.k; }

const view = { folder: null, scroll: 0, open: null };
export function cardPage(root, g, def) {
  const obj = def.objects[0], top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } };
  root.append(top, body);
  const open = (k) => guard('Open the kit', async () => { const c = cardOf(g); await openKit(g, k); c.open = k; toast(`${k.name} is on the Kit page.`, 'good', 2500); render(); });
  const step = (cc) => () => objectApi(g, obj).send([[0xb9, cc, 127]]);
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h2', 'Card'),
      h('button.btn.small.primary', { title: 'The Strike\'s SD card: the drive that appears when the Strike is connected by USB, a card reader, or a copy of the card', onclick: guard('Open the card', async () => { if (await chooseCard(g)) render(); }) }, c ? 'Open another card...' : 'Open the card...'),
      h('button.btn.small', { disabled: !c?.before, title: 'The kit file the last Save to card replaced', onclick: guard('Put back', async () => { const k = await putBack(g); if (k) toast(`${k.name} is as it was before.`, 'good', 3000); render(); }) }, 'Put back'),
      h('button.btn.small', { title: 'The kit before this one in the folder shown on the Strike (CC 119)', onclick: step(119) }, 'Previous kit on the unit'), h('button.btn.small', { title: 'The next kit of the folder shown on the Strike (CC 118)', onclick: step(118) }, 'Next kit on the unit'),
      U.button(g, guard),
      shortNote('Connect the Strike by USB: its SD card appears on this computer as a drive. Open that drive here. A card reader works as well. Kits are files on the card; the Strike sends and takes none over MIDI. Do not save on the Strike and here at the same time. Use card as a USB drive makes the Strike leave the card to the computer meanwhile; the card also appears without it.'));
    const usb = U.line(g); if (usb) body.append(usb);
    if (!c) { body.append(h('div.card.wide', h('div.empty', 'No card open. Single kits: Open kit file on the Kit page.'))); return; }
    const folders = [...new Set(c.kits.map((k) => k.folder))]; if (c.open && c.open !== view.open) { view.open = c.open; view.folder = c.open.folder; } if (!folders.includes(view.folder)) view.folder = c.open?.folder ?? folders[0] ?? null;
    const list = c.kits.filter((k) => k.folder === view.folder);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { view.scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Kit'))),
      h('tbody', list.map((k) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick: open(k) }, k === c.open ? 'Open again' : 'Open')), h('td', k.name))))));
    body.append(h('div.card.wide', h('div.row', h('b', c.label), h('span.muted', `${c.kits.length} kits${c.own ? `, ${c.own} instruments of your own` : ''}${c.instruments ? '' : ' (Instruments folder not opened)'}`),
      h('label.row', 'Folder', h('select', { onchange: (e) => { view.folder = e.target.value; view.scroll = 0; render(); } }, folders.map((f) => h('option', { value: f, selected: f === view.folder }, f || 'Kits'))))), wrap));
    setTimeout(() => { if (view.scroll) wrap.scrollTop = view.scroll; }, 0);
  }
  const off = g.on('strike-card', render);
  render();
  return { destroy() { off?.(); } };
}
