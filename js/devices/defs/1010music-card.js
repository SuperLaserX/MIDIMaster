// 1010music units: their SD card (or a copy of it) in the editor. Presets are folders under Presets, each with a preset.xml and often its own
// WAV files; the unit's settings are settings.tml in the top folder, or the name given as settings in the options. A card is { label,
// presets: [name], waves: [{ path, frames }], readPreset(name), writePreset(name, bytes), copyWaves(from, to, files), readSettings(), writeSettings(bytes) }.
// Written for every 1010music unit that keeps its presets this way: codec = { read(bytes, name) -> image, write(image) -> bytes, nameOf, setName,
// files(image) -> paths }, given by the unit's def.
// Units that keep each preset as one file in the card's top folder (nanobox) give single: { ext, settings } (the ending of a preset, the name
// of the settings file) in their options; their presets name WAV files by the path from the top without a \ in front.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';

const cards = new WeakMap(); // the card of each open device
export const cardOf = (g) => cards.get(g) ?? null;
export const setCard = (g, card) => { cards.set(g, card); g.emit?.('1010-card'); };
/** The order of the unit's own list (and so of program changes): by name, small and capital letters alike or not as its OS compares them. */
export const byName = (a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Length of a WAV file in sample frames, from its first bytes; 0 when it is none. */
export async function wavFrames(file) {
  const head = async (at, n) => new DataView(await file.slice(at, at + n).arrayBuffer()), word = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  if (file.size < 44) return 0;
  const r = await head(0, 12); if (word(r, 0) !== 'RIFF' || word(r, 8) !== 'WAVE') return 0;
  let align = 0;
  for (let at = 12, k = 0; at + 8 <= file.size && k < 64; k++) {
    const c = await head(at, 24), id = word(c, 0), n = c.getUint32(4, true);
    if (id === 'fmt ' && c.byteLength >= 24) align = c.getUint16(20, true);
    if (id === 'data') return align ? Math.floor(Math.min(n, file.size - at - 8) / align) : 0;
    at += 8 + n + (n & 1);
  }
  return 0;
}

const sub = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
const fileIn = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'file' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
const bytesOf = async (handle) => new Uint8Array(await (await handle.getFile()).arrayBuffer());
async function put(dir, name, data) { const f = await dir.getFileHandle(name, { create: true }), w = await f.createWritable(); await w.write(data); await w.close(); return f; }
const checkWritten = (n) => new Error(`${n} was not copied right. Save again before you take the card out.`);
/** The card in a folder the user chose. */
export async function openFolder(root, { unit, single = null, settings = 'settings.tml', onProgress = () => {} } = {}) {
  const dir = single ? root : await sub(root, 'Presets'); if (!dir) throw new Error(`No Presets folder in there. Choose the ${unit}'s SD card itself, or a copy of it.`);
  const presets = new Map(), waves = [];
  async function walk(d, path) {
    for await (const [n, x] of d.entries()) {
      if (n.startsWith('.') || n === 'System Volume Information') continue;
      if (x.kind === 'directory') await walk(x, `${path}\\${n}`);
      else if (/\.wav$/i.test(n)) { waves.push({ path: `${path}\\${n}`, frames: await wavFrames(await x.getFile()) }); if (waves.length % 50 === 0) onProgress(waves.length); }
    }
  }
  await walk(root, '');
  waves.sort((a, b) => byName(a.path, b.path));
  if (single) {
    for await (const [n, x] of root.entries()) if (x.kind === 'file' && !n.startsWith('.') && n.toLowerCase().endsWith(single.ext)) presets.set(n.slice(0, -single.ext.length), x);
    if (!presets.size && !await fileIn(root, single.settings)) throw new Error(`No ${unit} presets (${single.ext} files) in there. Choose the ${unit}'s SD card itself, or a copy of it.`);
    return {
      label: root.name, single, presets: [...presets.keys()].sort(byName), waves,
      readPreset: async (name) => bytesOf(presets.get(name)),
      async writePreset(name, bytes) { presets.set(name, await put(root, presets.get(name)?.name ?? `${name}${single.ext}`, bytes)); },
      async readSettings() { const f = await fileIn(root, single.settings); return f ? bytesOf(f) : null; },
      writeSettings: (bytes) => put(root, single.settings, bytes),
    };
  }
  for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && !n.startsWith('.') && await fileIn(x, 'preset.xml')) presets.set(n, x);
  return {
    label: root.name, presets: [...presets.keys()].sort(byName), waves,
    readPreset: async (name) => bytesOf(await fileIn(presets.get(name), 'preset.xml')),
    async writePreset(name, bytes) { if (!presets.has(name)) presets.set(name, await dir.getDirectoryHandle(name, { create: true })); await put(presets.get(name), 'preset.xml', bytes); },
    async copyWaves(from, to, files) {
      const src = presets.get(from), dst = presets.get(to), missing = []; let copied = 0;
      for (const f of files) {
        if (await fileIn(dst, f)) continue;
        const x = src && await fileIn(src, f); if (!x) { missing.push(f); continue; }
        const data = await bytesOf(x), at = await put(dst, f, data); if (!same(await bytesOf(at), data)) throw checkWritten(f);
        waves.push({ path: `\\Presets\\${to}\\${f}`, frames: await wavFrames(await at.getFile()) }); copied++;
      }
      return { copied, missing };
    },
    async readSettings() { const f = await fileIn(root, settings); return f ? bytesOf(f) : null; },
    writeSettings: (bytes) => put(root, settings, bytes),
  };
}
/** A card in memory (demo mode, tests). files: { 'Preset name': bytes }, waves: [{ path, frames }]. */
export function memoryCard(files, waves = [], settings = null, label = 'Demo card', single = null) {
  const c = {
    label, single, files, waves, settings, presets: Object.keys(files).sort(byName),
    readPreset: async (n) => files[n], writePreset: async (n, b) => { files[n] = b; },
    async copyWaves(from, to, list) { const missing = []; let copied = 0; for (const f of list) { const has = (n) => c.waves.find((w) => w.path.toLowerCase() === `\\presets\\${n}\\${f}`.toLowerCase()); if (has(to)) continue; const x = has(from); if (!x) missing.push(f); else { c.waves.push({ ...x, path: `\\Presets\\${to}\\${f}` }); copied++; } } return { copied, missing }; },
    readSettings: async () => c.settings, writeSettings: async (b) => { c.settings = b; },
  };
  return c;
}
/** The WAV files as a preset in the folder `name` names them: its own as .\file, all others by their path from the card's top. */
export function wavesFor(card, name) {
  if (card.single) return card.waves.map((w) => ({ ...w, path: w.path.replace(/^\\/, '') }));
  const own = `\\presets\\${name ?? ''}\\`.toLowerCase(), mine = (w) => name != null && w.path.toLowerCase().startsWith(own) && !w.path.slice(own.length).includes('\\');
  return [...card.waves.filter(mine).map((w) => ({ ...w, path: `.\\${w.path.slice(own.length)}` })), ...card.waves.filter((w) => !mine(w))];
}
export async function chooseCard(g, { unit, id, single, settings }) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single preset files.');
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card');
  try { const card = await openFolder(root, { unit, single, settings, onProgress: (n) => g.setBusy?.(1, `Reading the card: ${n} WAV files`) }); setCard(g, card); return card; } finally { g.setBusy?.(0); }
}

/** What a folder name on the card can hold. */
export const NAME_CHARS = (c) => c >= 32 && c < 127 && !'"*/:<>?\\|'.includes(String.fromCharCode(c));
export const cleanName = (t) => [...String(t)].filter((c) => NAME_CHARS(c.charCodeAt(0))).join('').trim().replace(/[. ]+$/, '').slice(0, 64);
export async function openPreset(g, name, { codec, key }) { const c = cardOf(g), d = codec.read(await c.readPreset(name), name); c.open = name; g.setObjectData(key, d); g.emit?.('1010-card'); return d; }
/** Write a preset onto the card and read it back. The preset.xml it replaces is kept for Put back. */
export async function savePreset(g, d, { codec, key, form = formDialog, confirm = confirmDialog }) {
  const c = cardOf(g); if (!c) throw new Error('Open the card first (Card page).');
  const r = await form('Save to the card', [{ key: 'name', label: 'Preset', type: 'text', value: codec.nameOf(d) }], 'Save'); if (!r) return null;
  const name = cleanName(r.name); if (!name) throw new Error('A preset needs a name.');
  const old = c.presets.find((n) => n.toLowerCase() === name.toLowerCase());
  if (old && !(await confirm('Replace the preset', `${old} is already on the card. Replace it?`, 'Replace'))) return null;
  const to = old ?? name, before = old ? Uint8Array.from(await c.readPreset(old)) : null, bytes = codec.write(d);
  await c.writePreset(to, bytes);
  if (before) c.before = { name: to, bytes: before };
  if (!old) { c.presets.push(to); c.presets.sort(byName); }
  if (!same(await c.readPreset(to), bytes)) throw new Error('The preset read back from the card is not the one written. Save it again before you take the card out.');
  let w;
  if (c.single) { const there = new Set(wavesFor(c).map((x) => x.path.toLowerCase())); w = { copied: 0, missing: [...new Set(codec.files(d))].filter((f) => !there.has(f.replace(/^\\/, '').toLowerCase())) }; }
  else { const own = [...new Set(codec.files(d).filter((f) => f.startsWith('.\\')).map((f) => f.slice(2)))]; w = await c.copyWaves(c.open ?? null, to, own); }
  c.open = to; codec.setName(d, to); g.setObjectData(key, d); g.emit?.('1010-card');
  return { name: to, ...w };
}
export async function putBack(g) { const c = cardOf(g), b = c?.before; if (!b) return null; await c.writePreset(b.name, b.bytes); if (!same(await c.readPreset(b.name), b.bytes)) throw new Error('The preset read back from the card is not the one written.'); c.before = null; g.emit?.('1010-card'); return b.name; }

/** The Card page. opts: { unit, id, codec, key, page (the preset page's name), program(g, i) (choose preset i on the unit), programNote } */
export function cardPage(root, g, opts) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (label, fn) => async () => { try { await fn(); } catch (err) { g.error(err, label); } };
  root.append(top, body);
  let scroll = 0;
  const open = (n) => guard('Open the preset', async () => { await openPreset(g, n, opts); toast(`${n} is on the ${opts.page} page.`, 'good', 2500); render(); });
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h2', 'Card'),
      h('button.btn.small.primary', { title: `The ${opts.unit}'s SD card in a card reader, or a copy of it on this computer`, onclick: guard('Open the card', async () => { if (await chooseCard(g, opts)) render(); }) }, c ? 'Open another card...' : 'Open the card...'),
      h('button.btn.small', { disabled: !c?.before, title: 'The preset the last Save to card replaced', onclick: guard('Put back', async () => { const n = await putBack(g); if (n) toast(`${n} is as it was before.`, 'good', 3000); render(); }) }, 'Put back'),
      shortNote(`Presets are ${opts.single ? `${opts.single.ext} files` : 'folders'} on the card: the ${opts.unit} sends and takes none over MIDI. Put its card into this computer and open it here. Put it back when you are done and load the preset again on the ${opts.unit}.`));
    if (!c) { body.append(h('div.card.wide', h('div.empty', `No card open. Single presets: Open preset file on the ${opts.page} page.`))); return; }
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', { title: opts.programNote ?? '' }, 'Program'), h('th', 'Preset'))),
      h('tbody', c.presets.map((n, i) => h('tr', h('td', { style: 'width: 16em; white-space: nowrap' }, h('button.btn.small', { onclick: open(n) }, n === c.open ? 'Open again' : 'Open'), ' ', opts.program && i < 128 ? h('button.btn.small.ghost', { title: opts.programNote, onclick: () => opts.program(g, i) }, 'Load on the unit') : null), h('td', i < 128 ? `${i + 1}` : ''), h('td', n))))));
    body.append(h('div.card.wide', h('div.row', h('b', c.label), h('span.muted', `${c.presets.length} presets, ${c.waves.length} WAV files`)), wrap));
    setTimeout(() => { if (scroll) wrap.scrollTop = scroll; }, 0);
  }
  const off = g.on('1010-card', render);
  render();
  return { destroy() { off?.(); } };
}
