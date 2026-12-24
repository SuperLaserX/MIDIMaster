// Alesis Strike MultiPad: its USB drive (USB Mode "Mass Storage", or a copy of it) in the editor: the 100 kits in KIT and the names
// of the waves in WAV/LIST. A drive is { label, kits: [{ k, name }], waves, read(k), write(k, bytes) }.
import { h, clear, toast, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import * as F from './alesis-strike-multipad-files.js';
import * as P from './alesis-strike-multipad-params.js';

const drives = new WeakMap(); // the drive of each open device
export const driveOf = (g) => drives.get(g) ?? null;
export const setDrive = (g, drive) => { drives.set(g, drive); if (drive) P.setWaves(drive.waves); g.emit?.('multipad-drive'); };
const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
const bytesOf = async (handle) => new Uint8Array(await (await handle.getFile()).arrayBuffer());
const nameIn = (f) => (F.isKitFile(f) ? F.kitName(f) : null);

/** The drive in a folder the user chose: the drive itself, or its KIT folder. */
export async function openFolder(root) {
  const kit = root.name.toLowerCase() === 'kit' ? root : await child(root, 'KIT');
  if (!kit) throw new Error('No KIT folder in there. Select the MultiPad\'s USB drive itself, or a copy of it.');
  const handles = new Map(), kits = [];
  for await (const [n, x] of kit.entries()) if (x.kind === 'file' && F.isKitName(n)) handles.set(parseInt(n, 10) - 1, x);
  for (const k of [...handles.keys()].sort((a, b) => a - b)) kits.push({ k, name: nameIn(await bytesOf(handles.get(k))) });
  if (!kits.length) throw new Error('The KIT folder holds no kits (001.kit to 100.kit).');
  const wav = kit === root ? null : await child(root, 'WAV'), list = wav && await child(wav, 'LIST'), found = {};
  if (list) for await (const [n, x] of list.entries()) { const key = { 'wave_list.lst': 'all', 'wave_list_sort_name.lst': 'names', 'wave_list_sort_group.lst': 'groups' }[n.toLowerCase()]; if (key && x.kind === 'file') found[key] = await bytesOf(x); }
  return {
    label: root.name || 'USB drive', kits, waves: F.readWaves(found), read: async (k) => bytesOf(handles.get(k)),
    async write(k, bytes) {
      const handle = handles.get(k) ?? await kit.getFileHandle(F.fileName(k), { create: true }), w = await handle.createWritable();
      await w.write(bytes); await w.close(); handles.set(k, handle);
    },
  };
}
/** A drive in memory (demo mode, tests). files: { kit number from 0: kit file }. */
export function memoryDrive(files, waves, label = 'Demo drive') {
  return { label, waves, files, kits: Object.keys(files).map(Number).sort((a, b) => a - b).map((k) => ({ k, name: nameIn(files[k]) })), read: async (k) => files[k], write: async (k, bytes) => { files[k] = bytes; } };
}
export async function chooseDrive(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single kit files.');
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'multipad' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the drive');
  try { const drive = await openFolder(root); setDrive(g, drive); return drive; } finally { g.setBusy?.(0); }
}
const label = (x) => `${F.kitNumber(x.k)} ${x.name ?? '(damaged)'}`;
export async function openKit(g, k) { const dr = driveOf(g), d = F.readKit(await dr.read(k)); dr.open = k; g.setObjectData('kit', d); return d; }

/** Write a kit onto the drive and read it back. The file it replaces is kept for Put back. */
export async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const dr = driveOf(g);
  if (!dr) throw new Error('Open the drive first (Drive page).');
  const all = Array.from({ length: F.KITS }, (_, k) => dr.kits.find((x) => x.k === k) ?? { k, name: '(empty)' }), first = dr.open ?? F.PRESETS;
  const r = await form('Save to the drive', [{ key: 'k', label: 'Kit', type: 'select', value: String(first), options: all.map((x) => ({ value: String(x.k), label: label(x) })) }]);
  if (!r) return null;
  const k = Number(r.k), old = dr.kits.find((x) => x.k === k), bytes = F.writeKit(d);
  if (old && !(await confirm('Replace the kit', `Replace ${label(old)}${old.k < F.PRESETS ? ', a preset kit' : ''}?`, 'Replace'))) return null;
  const before = old ? Uint8Array.from(await dr.read(k)) : null;
  await dr.write(k, bytes);
  const back = await dr.read(k);
  if (before) dr.before = { k, bytes: before };
  if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error('The kit read back from the drive is not the one written. Write it again, or use Put back, before you unplug the MultiPad.');
  if (old) old.name = nameIn(bytes); else { dr.kits.push({ k, name: nameIn(bytes) }); dr.kits.sort((a, b) => a.k - b.k); }
  dr.open = k; g.emit?.('multipad-drive');
  return k;
}
export async function putBack(g) {
  const dr = driveOf(g), b = dr?.before; if (!b) return null;
  await dr.write(b.k, b.bytes); const back = await dr.read(b.k);
  if (back.length !== b.bytes.length || back.some((x, i) => x !== b.bytes[i])) throw new Error('The kit read back from the drive is not the one written.');
  const x = dr.kits.find((y) => y.k === b.k); if (x) x.name = nameIn(b.bytes);
  dr.before = null; g.emit?.('multipad-drive'); return b.k;
}

const view = { scroll: 0, level: 127 };
export function drivePage(root, g, def) {
  const obj = def.objects[0], top = h('div.obj-top.groove-top'), body = h('div'), guard = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
  root.append(top, body);
  const open = (x) => guard('Open the kit', async () => { await openKit(g, x.k); toast(`${label(x)} is on the Kit page.`, 'good', 2500); render(); });
  const choose = (k) => () => objectApi(g, obj).send([[0xc0 | g.channel, k]]);
  function render() {
    const dr = driveOf(g); clear(top); clear(body);
    top.append(h('h2', 'Drive'),
      h('button.btn.small.primary', { title: 'The MultiPad\'s USB drive, or a copy of it on this computer', onclick: guard('Open the drive', async () => { if (await chooseDrive(g)) render(); }) }, dr ? 'Open another drive...' : 'Open the drive...'),
      h('button.btn.small', { disabled: !dr?.before, title: 'The kit file the last Save to drive replaced', onclick: guard('Put back', async () => { const k = await putBack(g); if (k != null) toast(`${F.kitNumber(k)} is as it was before.`, 'good', 3000); render(); }) }, 'Put back'),
      h('label.row', { title: 'CC 7 on its channel (Control Change Switch on). Not stored in the kit' }, 'Level', h('input', { type: 'range', min: 0, max: 127, value: view.level, disabled: !g.connected, oninput: (e) => { view.level = Number(e.target.value); objectApi(g, obj).send([[0xb0 | g.channel, 7, view.level]]); } })),
      shortNote('The MultiPad reads its kits when it is switched on: after saving, eject the drive and switch the MultiPad off and on.', 'Save your kits on the MultiPad first, then set its USB Mode to Mass Storage and open the drive that appears. It writes kits it still holds changed over the files when it is switched off.'));
    const list = dr ? dr.kits : Array.from({ length: F.KITS }, (_, k) => ({ k, name: '' }));
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { view.scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Kit'), h('th', { title: 'A program change over MIDI' }, 'On the MultiPad'))),
      h('tbody', list.map((x) => h('tr', h('td', { style: 'width: 8em' }, dr ? h('button.btn.small', { disabled: x.name == null, onclick: open(x) }, x.k === dr.open ? 'Open again' : 'Open') : ''), h('td', x.name || !dr ? label(x) : `${F.kitNumber(x.k)} ${x.name == null ? '(damaged)' : ''}`),
        h('td', h('button.btn.small', { disabled: !g.connected, title: 'Select this kit on the MultiPad (Program Change Switch on)', onclick: choose(x.k) }, 'Select')))))));
    body.append(h('div.card.wide', h('div.row', h('b', dr ? dr.label : 'No drive open'), h('span.muted', dr ? `${dr.kits.length} kits, ${dr.waves.waves.length ? `${dr.waves.waves.length} waves` : 'no wave names (open the whole drive for them)'}` : 'Single kits: Open kit file on the Kit page.')), wrap));
    setTimeout(() => { if (view.scroll) wrap.scrollTop = view.scroll; }, 0);
  }
  const off = g.on('multipad-drive', render);
  render();
  return { destroy() { off?.(); } };
}
