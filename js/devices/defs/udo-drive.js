// The "Drive" page of the UDO units: the patch and performance files on the unit's own drive, or in a copy of it.
// Only a folder the user chooses is opened. A file is written to one place at a time, after a question that names both files: the old
// file goes into the Branch Library first, the new one is read back, and only then the old one is removed. If anything fails, the old
// file is still there. Firmware, waveforms, the init patch and everything else on the drive are never touched.
import { h, clear, toast, shortNote, confirmDialog, formDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import * as F from './udo-drive-files.js';

const EVENT = 'udo-drive', drives = new WeakMap(), low = (s) => s.toLowerCase(), same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const driveOf = (g) => drives.get(g) ?? null;
export const setDrive = (g, d) => { drives.set(g, d); g.emit?.(EVENT); };
const bytesOf = async (f) => new Uint8Array(await (await f.getFile()).arrayBuffer());
const folderIn = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && low(n) === low(name)) return x; return null; };
const fileIn = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'file' && low(n) === low(name)) return x; return null; };
/** Everything written, or an error; what stood in the file before stays until close(). */
async function put(file, bytes) { const w = await file.createWritable(); try { await w.write(bytes); await w.close(); } catch (err) { await w.abort?.()?.catch?.(() => {}); throw err; } }

/** The drive in a folder that the user chose. kinds: the files of this unit, of KINDS. */
export async function openFolder(picked, kinds, { demo = false } = {}) {
  const roots = {}; for (const k of kinds) { const list = []; for (const [group, name] of [['', F.KINDS[k].folder], ['b/', F.KINDS[k].second]]) { const dir = name && await folderIn(picked, name); if (dir) list.push([group, dir]); } if (list.length) roots[k] = list; }
  if (!Object.keys(roots).length) throw new Error(`There is no folder ${kinds.map((k) => F.KINDS[k].folder).join(' or ')} in there. Choose the drive of the unit itself, or a copy of it.`);
  const d = { label: picked.name || 'Drive', kinds, roots, demo, banks: {}, before: null };
  d.scan = async () => {
    for (const k of kinds) {
      const banks = new Map(); d.banks[k] = banks; const names = [];
      for (const [group, root] of roots[k] ?? []) for await (const [n, x] of root.entries()) if (x.kind === 'directory' && F.BANK.test(n)) names.push([group + low(n), x]);
      const order = ([id]) => `${id.includes('/') ? 1 : 0}${id.at(-1)}${id}`;
      for (const [n, dir] of names.sort((a, b) => order(a).localeCompare(order(b)))) {
        const places = new Map(); banks.set(n, { name: n, dir, places });
        for await (const [file, x] of dir.entries()) { if (x.kind !== 'file') continue; const p = F.parseFile(k, file); if (!p) continue; places.set(p.slot, [...(places.get(p.slot) ?? []), { file, name: p.name, handle: x }]); }
      }
    }
  };
  /** The file in a place: {file, name, handle}, null when it is empty. Two files for one place: an error. */
  d.at = (k, bank, slot) => {
    const b = d.banks[k]?.get(low(bank)); if (!b) throw new Error(`Bank ${F.bankText(bank)} is not on the drive.`); if (!(slot >= 1 && slot <= 8)) throw new Error('A bank has the places 1 to 8.');
    const list = b.places.get(slot) ?? []; if (list.length > 1) throw new Error(`${F.placeText(bank, slot)} has ${list.length} files: ${list.map((x) => x.file).join(', ')}. Remove all but one on the computer, then open the drive again.`);
    return list[0] ?? null;
  };
  d.read = async (k, bank, slot) => { const x = d.at(k, bank, slot); if (!x) throw new Error(`${F.placeText(bank, slot)} is empty.`); const b = await bytesOf(x.handle), why = F.problem(k, b); if (why) throw new Error(`${x.file}: ${why}.`); return b; };
  await d.scan(); return d;
}

/** A place's new file. keep({kind, bank, slot, name, bytes}) saves the old one; an error there and nothing is written. */
async function swap(d, k, bank, slot, name, bytes, keep) {
  const why = F.problem(k, bytes); if (why) throw new Error(`This file cannot go to the unit: ${why}.`);
  await d.scan(); const old = d.at(k, bank, slot), dir = d.banks[k].get(low(bank)).dir, file = F.fileName(k, slot, name), over = old && low(old.file) === low(file);
  const before = old ? await bytesOf(old.handle) : null;
  if (old) { try { await keep({ kind: k, bank: low(bank), slot, name: old.name, bytes: before }); } catch (err) { throw new Error(`Nothing was written: the copy of ${old.file} could not be saved (${err.message}).`); } }
  if (!over && await fileIn(dir, file)) throw new Error(`${file} is on the drive already. Open the drive again.`);
  const f = over ? old.handle : await dir.getFileHandle(file, { create: true });
  try { await put(f, bytes); if (!same(await bytesOf(f), bytes)) throw new Error('it did not read back the same'); } catch (err) {
    let back = true;
    if (over) { if (!same(await bytesOf(f).catch(() => []), before)) { try { await put(f, before); back = same(await bytesOf(f), before); } catch { back = false; } } } else await dir.removeEntry(file).catch(() => {});
    await d.scan().catch(() => {});
    throw new Error(`${file} was not written: ${err.message}. ${!old ? 'The place is still empty.' : back ? `${old.file} is still there.` : `${old.file} is damaged: its copy is in the Branch Library.`} Is the drive full or locked?`);
  }
  if (old && !over) await dir.removeEntry(old.file); // only now, with the new one read back
  await d.scan(); return { old: old && { file: old.file, name: old.name, bytes: before }, file: over ? old.file : file, name };
}
export async function writePlace(d, k, bank, slot, name, bytes, keep) {
  const r = await swap(d, k, bank, slot, name, bytes, keep); d.before = { kind: k, bank, slot, old: r.old, file: r.file, bytes: Uint8Array.from(bytes) }; return r;
}
/** The place as it was before the last write. */
export async function putBack(d, keep) {
  const b = d.before; if (!b) return null; await d.scan(); const now = d.at(b.kind, b.bank, b.slot);
  if (!now || now.file !== b.file || !same(await bytesOf(now.handle), b.bytes)) throw new Error(`${F.placeText(b.bank, b.slot)} has changed since then: it is left as it is.`);
  if (b.old) await swap(d, b.kind, b.bank, b.slot, b.old.name, b.old.bytes, keep); else { await d.banks[b.kind].get(low(b.bank)).dir.removeEntry(now.file); await d.scan(); }
  d.before = null; return F.placeText(b.bank, b.slot);
}

// ------------------------------------------------------------------ with the app
const libraryKeep = (g) => async (x) => { if (g.demo) return; const lib = g.host?.library; if (!lib) throw new Error('no Branch Library'); await lib.put({ device: g.entry.id, name: `${F.placeText(x.bank, x.slot)} ${x.name}, replaced ${new Date().toLocaleString()}`, bytes: F.pack([x]), kind: 'mmudo', notes: `${F.KINDS[x.kind].label} that stood there before` }); };
export async function chooseDrive(g, kinds) {
  if (!globalThis.window?.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app.');
  let dir; try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'udo-drive' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the drive'); try { const d = await openFolder(dir, kinds); setDrive(g, d); return d; } finally { g.setBusy?.(0); }
}
/** Ask for the place and the name, then write. item: {kind, name, bytes}. */
export async function writeAsked(g, kinds, item, { form = formDialog, confirm = confirmDialog } = {}) {
  const d = driveOf(g) ?? await chooseDrive(g, kinds); if (!d) return null; const k = F.KINDS[item.kind]; await d.scan(); const banks = [...(d.banks[item.kind] ?? new Map()).keys()];
  if (!banks.length) throw new Error(`The drive has no bank folders in ${k.folder}.`);
  const r = await form(`Write a ${low(k.label)}`, [
    { key: 'bank', label: 'Bank', type: 'select', value: banks.includes(item.bank) ? item.bank : banks[0], options: banks.map((b) => ({ value: b, label: F.bankText(b) })) },
    { key: 'slot', label: 'Place', type: 'select', value: String(item.slot || 1), options: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: String(n) })) },
    { key: 'name', label: 'Name', type: 'text', value: F.cleanName(item.name) }], 'Continue'); if (!r) return null;
  const name = F.cleanName(r.name), slot = Number(r.slot); if (!name) throw new Error('The file needs a name of letters and digits.');
  const old = d.at(item.kind, r.bank, slot), file = F.fileName(item.kind, slot, name), where = F.placeText(r.bank, slot);
  if (!(await confirm(old ? 'Replace the file' : 'Write the file', old ? `Replace ${old.file} at ${where} by ${file}? A copy of ${old.file} goes into the Branch Library first.` : `Write ${file} to ${where}? The place is empty.`, old ? 'Replace' : 'Write', !!old))) return null;
  const bytes = Uint8Array.from(item.bytes); if (k.inner) F.writeName(bytes, name);
  g.setBusy?.(1, 'Writing'); try { await writePlace(d, item.kind, r.bank, slot, name, bytes, libraryKeep(g)); } finally { g.setBusy?.(0); g.emit?.(EVENT); }
  toast(`${file} is written and read back the same. Eject the drive, then switch the unit off and on.`, 'good', 6000); return file;
}
/** Every file of the drive, one entry a bank, into the Branch Library. */
export async function backup(g) {
  const d = driveOf(g); if (!d) return 0; let n = 0; const day = new Date().toLocaleString(), bad = [];
  g.setBusy?.(1, 'Reading the drive');
  try {
    for (const k of d.kinds) for (const [bank, b] of d.banks[k]) {
      const items = []; for (const [slot, list] of [...b.places].sort((a, c) => a[0] - c[0])) for (const x of list) { const bytes = await bytesOf(x.handle); if (F.problem(k, bytes)) bad.push(x.file); else items.push({ kind: k, bank, slot, name: x.name, bytes }); }
      if (!items.length) continue; await g.host.library.put({ device: g.entry.id, name: `${F.KINDS[k].many} ${F.bankText(bank)} ${day}`, bytes: F.pack(items), kind: 'mmudo', notes: `${items.length} files of the drive` }); n += items.length;
    }
  } finally { g.setBusy?.(0); }
  toast(`${n} files are in the Branch Library.${bad.length ? ` Left out, not a known version: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? '...' : ''}.` : ''}`, bad.length ? 'warn' : 'good', 5000); return n;
}
const zipName = (x) => `${F.folderOf(x.kind, x.bank)}/${F.fileName(x.kind, x.slot, x.name)}`;

/** The kinds of files for def.files. objects: which object a kind is, where the editor has one ({ud4: 'patch'}). */
export function driveFiles(kinds, objects = {}) {
  const items = (list) => list.filter((x) => objects[x.kind]).map((x) => ({ object: objects[x.kind], name: x.name, data: x.bytes, ...(x.bank ? { label: `${F.KINDS[x.kind].label} ${F.placeText(x.bank, x.slot)}` } : {}) }));
  const bare = (file, ext) => String(file ?? '').replace(new RegExp(`\\${ext}$`, 'i'), '').replace(/^[px][1-8][_ ]+/i, ''), listed = Object.keys(objects).length > 0;
  const pick = async (list, api) => { if (list.length === 1) return list[0]; const r = await (api.form ?? formDialog)('Choose the file', [{ key: 'i', label: 'File', type: 'select', value: '0', options: list.map((x, i) => ({ value: String(i), label: `${F.placeText(x.bank, x.slot)} ${x.name}` })) }], 'Continue'); return r ? list[Number(r.i)] : null; };
  const write = (get) => ({ label: 'Write to the drive...', title: 'To one place on the drive of the unit, after a question', run: async (api, e) => { const x = await pick(get(e), api); if (x) await writeAsked(api.g, kinds, x); } });
  const own = (list) => list && list.every((x) => kinds.includes(x.kind));
  return [
    { kind: 'mmudo', label: 'Files of the drive', accept: '.mmudo', ext: '.mmudo', identify: (b, file) => { const l = F.unpack(b); return own(l) ? { name: String(file ?? '').replace(/\.mmudo$/i, ''), notes: l.length === 1 ? '1 file of the drive' : `${l.length} files of the drive` } : null; },
      ...(listed ? { patches: (b) => items(F.unpack(b) ?? []) } : {}),
      actions: [write((e) => F.unpack(e.bytes)), { label: 'Save the files', title: 'As a ZIP with the folders of the drive', run: async (api, e) => (api.download ?? downloadBlob)(zipBytes(F.unpack(e.bytes).map((x) => ({ name: zipName(x), bytes: x.bytes }))), 'UDO files.zip', 'application/zip') }] },
    ...kinds.map((k) => ({ kind: `udo-${k}`, label: `${F.KINDS[k].label} file`, accept: F.KINDS[k].ext, ext: F.KINDS[k].ext, identify: (b, file) => (F.problem(k, b) ? null : { name: bare(file, F.KINDS[k].ext) || F.KINDS[k].label, notes: `${F.KINDS[k].label} file of the drive` }),
      ...(objects[k] ? { patches: (b) => (F.problem(k, b) ? [] : items([{ kind: k, name: F.readName(b), bytes: b }])) } : {}), actions: [write((e) => [{ kind: k, name: bare(e.name, F.KINDS[k].ext), bytes: Uint8Array.from(e.bytes) }])] })),
  ];
}

/** The page. unlock: how the drive of the unit is made writable; open(g, kind, bytes): the file into the editor, where it can. */
export function drivePage({ kinds, drive, unlock, open = null, demoFiles }) {
  return { key: 'udo-drive', label: 'Drive', icon: '▤', view: (root, g) => {
    if (g.demo && !drives.has(g)) { drives.set(g, null); demoFiles().then((d) => setDrive(g, d)); }
    const top = h('div.obj-top.groove-top'), body = h('div'); root.append(top, body); const guard = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
    const save = async (k, bank, slot) => { const d = driveOf(g); downloadBlob(await d.read(k, bank, slot), d.at(k, bank, slot).file); };
    const fromComputer = async (kind, bank, slot) => { const [f] = await pickFiles(F.KINDS[kind].ext, false) ?? []; if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer()), why = F.problem(kind, bytes); if (why) throw new Error(`${f.name}: ${why}.`); await writeAsked(g, kinds, { kind, bank, slot, name: F.parseFile(kind, f.name)?.name ?? f.name.replace(/\.[^.]+$/, ''), bytes }); };
    function render() {
      const d = driveOf(g); clear(top); clear(body);
      top.append(h('h1', 'Drive'),
        h('button.btn.small.primary', { title: `The drive ${drive} of the unit, or a copy of it on this computer`, onclick: guard('Open the drive', () => chooseDrive(g, kinds)) }, d ? 'Open another folder...' : 'Open the drive...'),
        h('button.btn.small', { disabled: !d, title: 'Every patch and performance file, one entry a bank', onclick: guard('Back up', () => backup(g)) }, 'All to the Branch Library'),
        h('button.btn.small', { disabled: !d?.before, title: 'The place as it was before the last write', onclick: guard('Put back', async () => { const b = d.before; if (!(await confirmDialog('Put back', b.old ? `Put ${b.old.file} back in the place of ${b.file}? A copy of ${b.file} goes into the Branch Library first.` : `Remove ${b.file} again? The place was empty before.`, 'Put back'))) return; const n = await putBack(d, libraryKeep(g)); g.emit(EVENT); toast(`${n} is as it was before.`, 'good', 3000); }) }, 'Put back'),
        shortNote(unlock, 'Without this the drive can only be read. Eject the drive on the computer when you are ready, then switch the unit off and on.'));
      if (!d) { body.append(h('div.card.wide', h('b', 'No drive open'), h('p.small.muted', 'The unit shows its patches as files on a USB drive. They are read and written here one at a time.'))); return; }
      for (const k of kinds) for (const [bank, b] of d.banks[k] ?? []) body.append(h('div.card.wide', h('b', `${F.KINDS[k].many} ${F.bankText(bank)}`), h('div.table-wrap', h('table.list', h('tbody', [1, 2, 3, 4, 5, 6, 7, 8].map((slot) => {
        const list = b.places.get(slot) ?? [], one = list.length === 1;
        return h('tr', h('td', { style: 'width: 3em' }, String(slot)), h('td', list.length ? list.map((x) => x.name || x.file).join(' / ') : h('span.muted', 'Empty')), h('td', { style: 'width: 20em' },
          one && open && h('button.btn.small', { title: 'On its page of the editor', onclick: guard('Open', async () => open(g, k, await d.read(k, bank, slot))) }, 'Open'), ' ',
          one && h('button.btn.small', { title: 'The file on this computer', onclick: guard('Save', () => save(k, bank, slot)) }, 'Save'), ' ',
          list.length < 2 && h('button.btn.small', { title: `A ${F.KINDS[k].ext} file of this computer into this place`, onclick: guard('Write', () => fromComputer(k, bank, slot)) }, 'Write...')));
      }))))));
    }
    const off = g.on(EVENT, render); render(); return { destroy() { off?.(); } };
  } };
}
