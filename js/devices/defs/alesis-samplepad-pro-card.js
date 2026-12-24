// Alesis SamplePad Pro: its SD card (in a reader, over the unit's own USB mode, or a copy of it) in the editor: the kits in KITS and
// the WAV files in WAV. A card is { label, kits: [{ file, name, ok }], waves: [{ key, name }], long, read(file), write(file, bytes) }.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import * as F from './alesis-samplepad-pro-files.js';
import * as P from './alesis-samplepad-pro-params.js';

const cards = new WeakMap(); // the card of each open device
export const cardOf = (g) => cards.get(g) ?? null;
export const setCard = (g, card) => { cards.set(g, card); if (card) P.setWaves(card.waves); g.emit?.('samplepad-card'); };
const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
const bytesOf = async (handle) => new Uint8Array(await (await handle.getFile()).arrayBuffer());
const isKitName = (n) => /^[^.].*\.kit$/i.test(n);
// the unit sorts its kits by name, by the character codes
const order = (a, b) => { const x = F.fileKitName(a.file), y = F.fileKitName(b.file); return x < y ? -1 : x > y ? 1 : 0; };
const entry = (file, bytes) => ({ file, name: F.fileKitName(file), ok: F.isKitFile(bytes) });

/** The card in a folder the user chose: the card itself, or its KITS folder. */
export async function openFolder(root) {
  const dir = root.name.toLowerCase() === 'kits' ? root : await child(root, 'KITS');
  if (!dir) throw new Error('No KITS folder in there. Select the SamplePad Pro\'s SD card itself, or a copy of it.');
  const handles = new Map(), kits = [], waves = []; let long = 0;
  for await (const [n, x] of dir.entries()) if (x.kind === 'file' && isKitName(n)) { handles.set(n, x); kits.push(entry(n, await bytesOf(x))); }
  const wav = dir === root ? null : await child(root, 'WAV');
  if (wav) for await (const [n, x] of wav.entries()) if (x.kind === 'file' && /^[^.].*\.wav$/i.test(n)) { const w = F.waveOfFile(n); if (w) waves.push(w); else long++; }
  waves.sort((a, b) => a.name.localeCompare(b.name)); kits.sort(order);
  return {
    label: root.name || 'SD card', kits, waves, long, read: async (f) => bytesOf(handles.get(f)),
    async write(f, bytes) { const handle = handles.get(f) ?? await dir.getFileHandle(f, { create: true }), w = await handle.createWritable(); await w.write(bytes); await w.close(); handles.set(f, handle); },
  };
}
/** A card in memory (demo mode, tests). files: { file name: kit file }. */
export const memoryCard = (files, waves, label = 'Demo card') => ({ label, waves, long: 0, files, kits: Object.entries(files).map(([n, b]) => entry(n, b)).sort(order), read: async (f) => files[f], write: async (f, bytes) => { files[f] = bytes; } });
export async function chooseCard(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single kit files.');
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'samplepad' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card');
  try { const card = await openFolder(root); setCard(g, card); return card; } finally { g.setBusy?.(0); }
}
/** A kit's number on the unit: the card's kits follow its ten own ones. */
export const kitNumber = (i) => String(F.PRESETS + i + 1).padStart(2, '0');
export async function openKit(g, file) { const c = cardOf(g), d = F.readKit(await c.read(file), F.fileKitName(file)); c.open = file; g.setObjectData('kit', d); return d; }

/** Write a kit onto the card and read it back. The file it replaces is kept for Put back. */
export async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const c = cardOf(g);
  if (!c) throw new Error('Open the card first (Card page).');
  const own = F.kitName(d), fresh = `${F.cleanName(own) || 'KIT'}.KIT`, taken = c.kits.some((x) => x.file.toLowerCase() === fresh.toLowerCase());
  const options = [...(taken || c.kits.length >= F.CARD_KITS ? [] : [{ value: '', label: `New kit: ${F.fileKitName(fresh)}` }]), ...c.kits.map((x, i) => ({ value: x.file, label: `${kitNumber(i)} ${x.name}` }))];
  const same = c.kits.find((x) => x.file.toLowerCase() === fresh.toLowerCase());
  const r = await form('Save to the card', [{ key: 'file', label: 'Kit', type: 'select', value: same?.file ?? options[0].value, options }]);
  if (!r) return null;
  const old = c.kits.find((x) => x.file === r.file), file = old?.file ?? fresh;
  if (old && !(await confirm('Replace the kit', `Replace ${old.name}?`, 'Replace'))) return null;
  const copy = Uint8Array.from(d); if (old && F.cleanName(old.name) === old.name) F.setKitName(copy, old.name); // on the unit a kit is called what its file is called
  const bytes = F.writeKit(copy), before = old ? Uint8Array.from(await c.read(file)) : null;
  await c.write(file, bytes);
  const back = await c.read(file);
  if (before) c.before = { file, bytes: before };
  if (!old) { c.kits.push(entry(file, bytes)); c.kits.sort(order); }
  if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error('The kit read back from the card is not the one written. Write it again, or use Put back, before you take the card out.');
  c.kits.find((x) => x.file === file).ok = true; c.open = file; g.emit?.('samplepad-card');
  return file;
}
export async function putBack(g) {
  const c = cardOf(g), b = c?.before; if (!b) return null;
  await c.write(b.file, b.bytes); const back = await c.read(b.file);
  if (back.length !== b.bytes.length || back.some((x, i) => x !== b.bytes[i])) throw new Error('The kit read back from the card is not the one written.');
  const x = c.kits.find((y) => y.file === b.file); if (x) x.ok = F.isKitFile(b.bytes);
  c.before = null; g.emit?.('samplepad-card'); return b.file;
}

const view = { scroll: 0 };
export function cardPage(root, g, def) {
  const obj = def.objects[0], top = h('div.obj-top.groove-top'), body = h('div'), guard = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
  root.append(top, body);
  const open = (x) => guard('Open the kit', async () => { await openKit(g, x.file); toast(`${x.name} is on the Kit page.`, 'good', 2500); render(); });
  const select = (n) => h('button.btn.small', { disabled: !g.connected, title: 'Select this kit on the SamplePad Pro with a program change', onclick: () => objectApi(g, obj).send([[0xc0 | g.channel, n]]) }, 'Select');
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h2', 'Card'),
      h('button.btn.small.primary', { title: 'The SamplePad Pro\'s SD card, or a copy of it on this computer', onclick: guard('Open the card', async () => { if (await chooseCard(g)) render(); }) }, c ? 'Open another card...' : 'Open the card...'),
      h('button.btn.small', { disabled: !c?.before, title: 'The kit file the last Save to card replaced', onclick: guard('Put back', async () => { const f = await putBack(g); if (f) toast(`${F.fileKitName(f)} is as it was before.`, 'good', 3000); render(); }) }, 'Put back'),
      shortNote('Use a card reader, or LOAD SAMPLES/KITS VIA USB in the unit\'s menu.', 'While the SamplePad Pro is connected that way it does not play. Dismount the drive on the computer first, then hold UP and LEFT on the unit to leave it. Select the kit again to hear the saved one.'));
    const row = (first, name, n) => h('tr', h('td', { style: 'width: 8em' }, first), h('td', name), h('td', n < 99 ? select(n) : ''));
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { view.scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Kit'), h('th', { title: 'A program change over MIDI' }, 'On the SamplePad Pro'))),
      h('tbody', Array.from({ length: F.PRESETS }, (_, i) => row('', `${String(i + 1).padStart(2, '0')} (in the unit)`, i)),
        (c?.kits ?? []).map((x, i) => row(h('button.btn.small', { disabled: !x.ok, onclick: open(x) }, x.file === c.open ? 'Open again' : 'Open'), `${kitNumber(i)} ${x.name}${x.ok ? '' : ' (damaged)'}`, F.PRESETS + i)))));
    const waves = c && (c.waves.length || c.long ? `${c.waves.length} WAV files${c.long ? `, ${c.long} more with names the editor cannot use` : ''}` : 'no WAV folder');
    body.append(h('div.card.wide', h('div.row', h('b', c ? c.label : 'No card open'), h('span.muted', { title: c?.long ? 'Give them names of up to 8 letters and digits to use them here' : '' }, c ? `${c.kits.length} kits, ${waves}` : 'Single kits: Open kit file on the Kit page.')), wrap));
    setTimeout(() => { if (view.scroll) wrap.scrollTop = view.scroll; }, 0);
  }
  const off = g.on('samplepad-card', render);
  render();
  return { destroy() { off?.(); } };
}
