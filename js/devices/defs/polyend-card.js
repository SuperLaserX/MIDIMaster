// Polyend units that keep their sounds as files: the unit's storage (its card, or the drive it shows over USB, or a copy of it) in the
// editor. Written for every such unit: opts = { unit, id, folder ('Patches'), samples ('Samples' or null), ext, key and page (the object
// of a sound), codec: { read(bytes, name) -> data | null, write(data) -> bytes, nameOf, setName, folderOf(data) -> its folder } }.
// A card is { label, items: [{ folder, name }], waves: [path], read(item), write(item, bytes) }.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';

const EVENT = 'polyend-card', cards = new WeakMap();
export const cardOf = (g) => cards.get(g) ?? null;
export const setCard = (g, card) => { cards.set(g, card); g.emit?.(EVENT); };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), low = (t) => t.toLowerCase();
const order = (a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name, undefined, { numeric: true });
const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && low(n) === low(name)) return x; return null; };
async function* files(dir, ext, path = '', depth = 0) {
  for await (const [n, x] of dir.entries()) {
    if (n.startsWith('.')) continue;
    if (x.kind === 'directory') { if (depth < 6) yield* files(x, ext, path ? `${path}/${n}` : n, depth + 1); } else if (low(n).endsWith(ext)) yield { folder: path, file: n, handle: x };
  }
}
/** What the name of a file can hold. */
export const NAME_LENGTH = 40, NAME_CHARS = (c) => c >= 32 && c < 127 && !'"*/:<>?\\|'.includes(String.fromCharCode(c));
export const cleanName = (t) => [...String(t)].filter((c) => NAME_CHARS(c.charCodeAt(0))).join('').trim().slice(0, NAME_LENGTH).replace(/[. ]+$/, '');

/** Any file of the storage, by its path: list(folder) -> [{ name, dir }], read(path) -> bytes or null, write(path, bytes). */
const treeOf = (root) => {
  const walk = async (parts, make) => { let d = root; for (const f of parts) { const next = await child(d, f) ?? (make ? await d.getDirectoryHandle(f, { create: true }) : null); if (!next) return null; d = next; } return d; };
  const split = (path) => { const p = path.split('/').filter(Boolean); return [p.slice(0, -1), p.at(-1)]; }, find = async (d, name) => { for await (const [n, x] of d.entries()) if (x.kind !== 'directory' && low(n) === low(name)) return x; return null; };
  return {
    async list(path) { const d = await walk(path.split('/').filter(Boolean)), o = []; if (d) for await (const [n, x] of d.entries()) if (!n.startsWith('.')) o.push({ name: n, dir: x.kind === 'directory' }); return o; },
    async read(path) { const [dir, name] = split(path), d = await walk(dir), f = d && await find(d, name); return f ? new Uint8Array(await (await f.getFile()).arrayBuffer()) : null; },
    async write(path, bytes) { const [dir, name] = split(path), d = await walk(dir, true), f = await find(d, name) ?? await d.getFileHandle(name, { create: true }), w = await f.createWritable(); await w.write(bytes); await w.close(); },
  };
};
const memoryTree = (all) => ({
  async list(path) { const at = path ? `${path}/` : '', o = new Map(); for (const p of Object.keys(all)) if (p.startsWith(at)) { const [n, ...rest] = p.slice(at.length).split('/'); o.set(n, { name: n, dir: rest.length > 0 }); } return [...o.values()]; },
  read: async (path) => (path in all ? Uint8Array.from(all[path]) : null), write: async (path, bytes) => { all[path] = Uint8Array.from(bytes); },
});
/** Write files and read each back; what stood there before is kept for Put back. files: [[path, bytes]]. */
export async function writeAll(g, files, what, unit) {
  const c = cards.get(g), before = []; for (const [p] of files) before.push([p, await c.tree.read(p)]);
  if (before.some(([, b]) => b)) c.before = { what, files: before.filter(([, b]) => b) };
  for (const [p, b] of files) { await c.tree.write(p, b); const now = await c.tree.read(p); if (!now || !same(now, b)) throw new Error(`${p}: the file read back is not the one written. Save it again before you disconnect the ${unit} or take the card out.`); }
  g.emit?.(EVENT);
}

/** The storage in a folder the user chose. */
export async function openFolder(root, { unit, folder, samples, ext, onProgress = () => {} }) {
  const dir = await child(root, folder); if (!dir) throw new Error(`No ${folder} folder in there. Select the ${unit}'s card itself, or a copy of it.`);
  const items = [], waves = [];
  for await (const f of files(dir, ext)) items.push({ folder: f.folder, name: f.file.slice(0, -ext.length), handle: f.handle });
  const from = samples && await child(root, samples);
  if (from) for await (const f of files(from, '.wav')) { waves.push(f.folder ? `${f.folder}/${f.file}` : f.file); if (waves.length % 100 === 0) onProgress(waves.length); }
  return {
    label: root.name, tree: treeOf(root), items: items.sort(order), waves: waves.sort(),
    read: async (k) => new Uint8Array(await (await k.handle.getFile()).arrayBuffer()),
    async write(k, bytes) {
      let to = dir; for (const f of k.folder.split('/').filter(Boolean)) to = await child(to, f) ?? await to.getDirectoryHandle(f, { create: true });
      k.handle ??= await to.getFileHandle(`${k.name}${ext}`, { create: true });
      const w = await k.handle.createWritable(); await w.write(bytes); await w.close();
    },
  };
}
/** A card in memory (demo, tests). all: { 'FOLDER/Name': bytes }. */
export function memoryCard(all, waves = [], label = 'Demo card', more = {}) {
  const path = (k) => `${k.folder}/${k.name}`;
  return { label, waves, files: all, more, tree: memoryTree(more), items: Object.keys(all).map((p) => ({ folder: p.slice(0, p.lastIndexOf('/')), name: p.slice(p.lastIndexOf('/') + 1) })).sort(order), read: async (k) => all[path(k)], write: async (k, bytes) => { all[path(k)] = Uint8Array.from(bytes); } };
}
export async function chooseCard(g, opts) {
  if (!window.showDirectoryPicker) throw new Error(`This browser cannot open folders: use Chrome, Edge or the desktop app, or open single ${opts.ext} files.`);
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: opts.id }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card');
  try { const card = await openFolder(root, { ...opts, onProgress: (n) => g.setBusy?.(1, `Reading the card: ${n} samples`) }); setCard(g, card); return card; } finally { g.setBusy?.(0); }
}
export async function openItem(g, k, { codec, key, unit }) {
  const c = cardOf(g), d = codec.read(await c.read(k), k.name); if (!d) throw new Error(`${k.name} is no file the ${unit} would load.`);
  c.open = k; g.setObjectData(key, d); g.emit?.(EVENT); return d;
}
/** Write a sound onto the card and read it back. The file it replaces is kept for Put back. */
export async function saveItem(g, d, { codec, key, unit }, { form = formDialog, confirm = confirmDialog } = {}) {
  const c = cardOf(g); if (!c) throw new Error('Open the card first (Card page).');
  const folder = codec.folderOf(d), r = await form('Save to the card', [{ key: 'name', label: `Name (in ${folder})`, type: 'text', value: codec.nameOf(d) }], 'Save'); if (!r) return null;
  const name = cleanName(r.name); if (!name) throw new Error('A sound needs a name.');
  const old = c.items.find((k) => low(k.folder) === low(folder) && low(k.name) === low(name));
  if (old && !(await confirm('Replace the sound', `${old.name} is already in ${old.folder}. Replace it?`, 'Replace', true))) return null;
  const k = old ?? { folder, name }, bytes = codec.write(d), before = old ? Uint8Array.from(await c.read(old)) : null;
  await c.write(k, bytes);
  if (before) c.before = { k, bytes: before };
  if (!old) { c.items.push(k); c.items.sort(order); }
  if (!same(await c.read(k), bytes)) throw new Error(`The file read back is not the one written. Save it again before you disconnect the ${unit} or take the card out.`);
  c.open = k; codec.setName(d, k.name); g.setObjectData(key, d); g.emit?.(EVENT);
  return k;
}
export async function putBack(g) {
  const c = cardOf(g), b = c?.before; if (!b) return null;
  if (b.files) {
    for (const [p, bytes] of b.files) { await c.tree.write(p, bytes); if (!same(await c.tree.read(p) ?? [], bytes)) throw new Error('The file read back is not the one put back. Try again.'); }
    c.before = null; g.emit?.(EVENT); return { name: b.what };
  }
  await c.write(b.k, b.bytes); if (!same(await c.read(b.k), b.bytes)) throw new Error('The file read back is not the one put back. Try again.');
  c.before = null; g.emit?.(EVENT); return b.k;
}

const views = new WeakMap(); // a card -> the folder and the place in the list last shown
/** The Card page. opts also: note, title, choose(g) (another way to open it), missing (when there is no card). */
export function cardPage(root, g, opts) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } };
  root.append(top, body);
  const open = (k) => guard('Open', async () => { await openItem(g, k, opts); toast(`${k.name} is on the ${opts.page} page.`, 'good', 2500); });
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h1', opts.title ?? 'Card'),
      h('button.btn.small.primary', { title: `The drive the ${opts.unit} shows over USB, its card in a card reader, or a copy of it`, onclick: guard('Open the card', () => (opts.choose ?? ((x) => chooseCard(x, opts)))(g)) }, c ? 'Open another card' : 'Open the card'),
      h('button.btn.small', { disabled: !c?.before, title: 'The files that the last save replaced', onclick: guard('Put back', async () => { const k = await putBack(g); if (k) toast(`${k.name} is as it was before.`, 'good', 3000); }) }, 'Put back'),
      shortNote(opts.note));
    if (!c) { body.append(h('div.card.wide', h('div.empty', `${opts.missing?.(g) ?? 'No card open.'} Single files: Open file on the ${opts.page} page.`))); return; }
    const folders = [...new Set(c.items.map((k) => k.folder))], at = views.get(c) ?? { folder: null, scroll: 0, open: null }; views.set(c, at);
    if (c.open && c.open !== at.open) { at.open = c.open; at.folder = c.open.folder; } if (!folders.includes(at.folder)) at.folder = folders[0] ?? null;
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { at.scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Name'))),
      h('tbody', c.items.filter((k) => k.folder === at.folder).map((k) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick: open(k) }, k === c.open ? 'Open again' : 'Open')), h('td', k.name))))));
    body.append(h('div.card.wide', h('div.row', h('b', c.label), h('span.muted', `${c.items.length} sounds${opts.samples ? `, ${c.waves.length} samples` : ''}`),
      h('label.row', 'Folder', h('select', { onchange: (e) => { at.folder = e.target.value; at.scroll = 0; render(); } }, folders.map((f) => h('option', { value: f, selected: f === at.folder }, f || opts.folder))))), wrap));
    setTimeout(() => { if (at.scroll) wrap.scrollTop = at.scroll; }, 0);
  }
  const off = g.on(EVENT, render);
  render();
  return { destroy() { off?.(); } };
}
