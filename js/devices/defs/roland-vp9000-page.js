// The page Disks of the VP-9000: the samples and performances of a disk image, or of files copied from a disk; samples as WAV files out and in
// (roland-vp9000-wav.js, roland-vp9000-disk.js). The picked files never change: a changed disk is saved as a new file.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName, confirmDialog, menuButton } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { isZip, readZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';
import { IMAGE_FILE } from '../../core/disk/image.js';
import { PICK, khz, openFiles, readSound } from '../../core/sample/keep.js';
import { play, stop } from '../../core/sample/player.js';
import * as D from './roland-vp9000-data.js';
import * as F from './roland-vp9000-wav.js';
import { DiskImage } from './roland-vp9000-disk.js';

const LIMIT = 768 * 1024 * 1024, ENCODE = ['Not encoded', 'SOLO', 'BACKING', 'ENSEMBLE'], count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, base = (p) => p.replace(/^.*[\\/]/, ''), folder = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/'))), join = (d, n) => (d ? `${d}/${n}` : n);
const opened = new WeakMap(), nobody = {}, stateOf = (g) => { const k = g ?? nobody; if (!opened.has(k)) opened.set(k, { open: null }); return opened.get(k); };

/** What is open: a disk image, or a list of files. The same five functions for both. */
export function fromList(list, name) {
  const files = new Map(list.map((f) => [f.path, f.bytes])); return { name, image: false, changed: false, files: async () => [...files].map(([path, b]) => ({ path, size: b.length })), read: async (path) => files.get(path), put: async (path, b) => { files.set(path, b); }, remove: async (path) => files.delete(path), blob: () => new Blob([zipBytes([...files].map(([n, bytes]) => ({ name: n, bytes })))], { type: 'application/zip' }) };
}
export async function fromImage(file, name = file.name) { const d = await DiskImage.open(file, name); return { name: name.replace(/\.[^.]*$/, ''), ext: /\.[^.]*$/.exec(name)?.[0] ?? '.img', image: true, changed: false, files: () => d.files(), read: (p) => d.read(p), put: (p, b) => d.put(p, b), remove: (p) => d.remove(p), blob: () => d.blob(), free: () => d.free }; }
/** Its samples and performances: [{ path, size, kind, name, wav, error }]. Only the head of each file is kept. */
export async function survey(store, say = () => {}) {
  const l = (await store.files()).filter((f) => F.named(f.path)).sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true })), out = [];
  for (const [i, f] of l.entries()) { say(i, l.length); const n = F.named(f.path), row = { ...f, ...n }; if (n.kind !== 'PFM' && !/\.aiff?$/i.test(f.path)) try { const b = await store.read(f.path); row.wav = F.parse(b); row.data = F.settingsOf(b, D.initSound(), n.name); } catch (e) { row.error = e.message; } out.push(row); } return out;
}
/** The WAV files for a sample editor with vp9000.json: { files, left: [names that cannot go] }. */
export async function toFiles(store, rows) {
  const files = [], sounds = [], left = [], taken = new Set();
  for (const r of rows) { if (r.kind === 'PFM' || !r.wav) continue; const b = await store.read(r.path), w = F.plainWav(b); if (!w) { left.push(r.name); continue; } const stem = `${folder(r.path) ? `${folder(r.path)}/` : ''}${F.cleanName(r.name, 80).trim() || 'Sample'}`; let name = `${stem}.wav`; for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${stem} ${i}.wav`; taken.add(name.toLowerCase()); files.push({ name, bytes: w }); sounds.push(F.keep(b, name, r.path)); }
  return { files: [...files, { name: F.SIDECAR, bytes: F.sidecar(store.name, sounds) }], left };
}
/** Puts picked WAV and AIFF files into what is open. With their vp9000.json, unchanged ones give their own files again. */
export async function takeFiles(store, { audio, sides }, say = () => true) {
  const kept = new Map(sides.flatMap((s) => s.sounds.map((x) => [x.file.toLowerCase(), x]))), there = new Set((await store.files()).map((f) => f.path.toLowerCase())), r = { same: 0, back: [], changed: [], added: [] };
  const find = (n) => kept.get(n.toLowerCase()) ?? [...kept.values()].filter((x) => base(x.file).toLowerCase() === base(n).toLowerCase()).filter((_x, _i, l) => l.length === 1)[0], dir = (p) => (!store.image || [...there].some((x) => folder(x) === folder(p).toLowerCase()) ? folder(p) : '');
  for (const f of audio) {
    const k = find(f.name), own = k && F.restore(k, f.bytes); if (own) { const old = there.has(k.path.toLowerCase()) ? await store.read(k.path) : null; if (old && old.length === own.length && old.every((v, i) => v === own[i])) { r.same++; continue; } const p = join(dir(k.path), base(k.path)); await store.put(p, own); there.add(p.toLowerCase()); r.back.push(F.named(p).name); continue; }
    if (!k && F.isOwn(f.bytes)) { const p = join('', base(f.name)); if (there.has(p.toLowerCase())) { const old = await store.read(p); if (old.length === f.bytes.length && old.every((v, i) => v === f.bytes[i])) { r.same++; continue; } } await store.put(p, f.bytes); there.add(p.toLowerCase()); r.added.push(F.named(p)?.name ?? p); continue; }
    const like = k ? F.restoreHead(k) : null, v = await F.fromSound(f.bytes, like, say); if (!v) return r; const name = k ? F.named(k.path).name : F.named(f.name)?.name ?? base(f.name); let title = F.cleanName(name), p = join(k ? dir(k.path) : '', F.fileName('RAW', title));
    if (k) { if (k.path.toLowerCase() !== p.toLowerCase() && there.has(k.path.toLowerCase())) { await store.remove(k.path); there.delete(k.path.toLowerCase()); } } else for (let i = 2; there.has(p.toLowerCase()); i++) { title = `${F.cleanName(name).slice(0, 14 - String(i).length)} ${i}`; p = F.fileName('RAW', title); }
    await store.put(p, v.bytes); there.add(p.toLowerCase()); r[k ? 'changed' : 'added'].push(`${title.trim()}${v.text ? `: ${v.text}` : ''}`);
  }
  if (r.back.length + r.changed.length + r.added.length) store.changed = true; return r;
}

/** Demo mode: a disk with four samples and a performance, made here. */
export async function demoStore() {
  const tone = (n, k, fall) => Int16Array.from({ length: n }, (_, i) => Math.round(14000 * Math.exp(-i / fall) * Math.sin((2 * Math.PI * i) / k))), list = [];
  for (const [name, n, k, fall, two] of [['Demo voice', 44100, 200, 1e6, 0], ['Demo beat', 66150, 400, 9000, 1], ['Demo bass', 33075, 800, 20000, 0], ['Demo pad', 88200, 100, 1e6, 1]]) { const w = F.demoWav(tone(n, k, fall), !!two), d = F.settingsOf(w); d[D.S + 0x26] = two ? 1 : 0; list.push({ path: F.fileName('RAW', name), bytes: F.withSettings(w, d) }); }
  const p = new Uint8Array(F.PFMSIZE).fill(32); list.push({ path: F.fileName('PFM', 'Demo set'), bytes: F.writePfm(p, D.initPerf()) }); return fromList(list, 'Demo disk');
}

function view(root, g) {
  const st = stateOf(g), content = h('div.col'), buttons = h('div.row'); let busy = '', dead = false;
  const run = (what, f) => async () => { if (busy) return; busy = what; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = ''; if (!dead) draw(); } };
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: !!off || !!busy, onclick: f }, label);
  const say = (t) => { busy = t; const e = root.querySelector('.vp-busy'); if (e) e.textContent = t; };
  const use = async (store) => { const rows = await survey(store, (i, n) => say(`Reading file ${i + 1} of ${n}`)); if (!rows.length) toast('There are no samples or performances in it.', 'warn', 7000); st.open = { store, rows, note: [] }; };
  const again = async () => { const o = st.open; o.rows = await survey(o.store); };
  const bytesOf = async (files) => { let n = 0; for (const f of files) n += f.size; if (n > LIMIT) throw new Error('These files are larger than 768 MB. Open the disk as an image, or fewer files.'); return Promise.all(files.map(async (f) => ({ name: f.webkitRelativePath || f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))); };

  const open = run('Open disk', async () => {
    const files = await pickFiles('.img,.ima,.hda,.hds,.iso,.bin,.dsk,.wav,.pfm,.vpw,.zip', true); if (!files.length) return; if (files.length === 1 && !/\.(wav|pfm|vpw|zip)$/i.test(files[0].name) && (IMAGE_FILE.test(files[0].name) || files[0].size > 100000)) { await use(await fromImage(files[0])); return; }
    const list = []; for (const f of await bytesOf(files)) { if (!isZip(f.bytes)) { list.push({ path: f.name, bytes: f.bytes }); continue; } const z = await readZip(new BytesSource(f.bytes, f.name)); for (const e of z.entries) if (!e.dir && !e.encrypted && F.named(e.name)) list.push({ path: e.name, bytes: await z.read(e) }); }
    await use(fromList(list, files.length === 1 ? files[0].name.replace(/\.[^.]*$/, '') : 'VP-9000 files'));
  });
  const saveWav = run('Save as WAV', async () => {
    const { store, rows } = st.open, sum = rows.reduce((n, r) => n + (r.wav ? r.size : 0), 0); if (sum > LIMIT) throw new Error('The samples are larger than 768 MB. Save them one at a time with WAV in the list.'); const { files, left } = await toFiles(store, rows); if (files.length < 2) throw new Error('There is no sample that can be a WAV file.');
    downloadBlob(zipBytes(files), `${safeFileName(store.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(files.length - 1, 'sample')} as WAV files.${left.length ? ` Not saved: ${left.join(', ')}. The unit compressed ${left.length === 1 ? 'it' : 'them'}.` : ''}`, left.length ? 'warn' : 'good', 9000);
  });
  const addWav = run('Open WAV files', async () => {
    const files = await pickFiles(PICK, true); if (!files.length) return; const picked = await openFiles(await bytesOf(files), F.readSide, true); if (!picked.audio.length) throw new Error('No WAV or AIFF file was selected.'); if (!st.open) st.open = { store: fromList([], picked.sides[0]?.name ?? 'New samples'), rows: [], note: [] };
    const o = st.open, r = await takeFiles(o.store, picked); await again(); o.note = [r.same && `${count(r.same, 'sample')} did not change.`, r.back.length && `The same as before: ${r.back.join(', ')}.`, r.changed.length && `Changed: ${r.changed.join('; ')}. Encode ${r.changed.length === 1 ? 'it' : 'them'} again on the unit.`, r.added.length && `New: ${r.added.join('; ')}.`, picked.ignored.length && `Not used: ${picked.ignored.join(', ')}.`].filter(Boolean);
  });
  const saveDisk = run('Save', async () => { const { store } = st.open; downloadBlob(await store.blob(), `${safeFileName(store.name)}${store.image ? store.ext : '.zip'}`, store.image ? 'application/octet-stream' : 'application/zip'); store.changed = false; });

  const listen = async (r) => { const b = await st.open.store.read(r.path), w = F.plainWav(b); if (!w) throw new Error('The unit compressed this sample. Only the unit can play it.'); const s = await readSound(w); await play({ channels: s.channels, rate: s.rate }); };
  const wavOf = (r) => run('WAV', async () => { const w = F.plainWav(await st.open.store.read(r.path)); if (!w) throw new Error('The unit compressed this sample. It cannot become a WAV file here.'); downloadBlob(w, `${safeFileName(r.name)}.wav`, 'audio/wav'); });
  const replace = (r) => run('Import WAV', async () => {
    const [f] = await bytesOf(await pickFiles('.wav,.wave,.aif,.aiff,.aifc', false)); if (!f) return; const { store } = st.open, v = await F.fromSound(f.bytes, await store.read(r.path)); if (!v) return; const p = join(folder(r.path), F.fileName('RAW', r.name)); await store.remove(r.path); await store.put(p, v.bytes); store.changed = true; await again(); toast(`${r.name}: ${base(f.name)}${v.text ? `, ${v.text}` : ''}. Encode it again on the unit.`, 'good', 8000);
  });
  const remove = (r) => run('Remove', async () => { if (!(await confirmDialog(`Remove ${r.name}`, 'This removes the file from the disk open here. The file that you picked does not change.', 'Remove'))) return; await st.open.store.remove(r.path); st.open.store.changed = true; await again(); });
  const toPage = (r) => run('Settings to the page Samples', async () => { const d = Uint8Array.from(r.data), now = g.objectData?.sample; if (now) d.set(now.subarray(0, D.S), 0); g.setObjectData('sample', d); toast(`The page Samples shows the settings of ${r.name}. Send to sample gives them to a sample of the unit.`, 'info', 8000); });
  const fromPage = (r) => run('Settings from the page Samples', async () => { const d = g.objectData?.sample; if (!d) throw new Error('The page Samples has no settings yet.'); const { store } = st.open; await store.put(r.path, F.withSettings(await store.read(r.path), d)); store.changed = true; await again(); toast(`${r.name} has the settings of the page Samples.`, 'good'); });
  const perfOut = (r) => run('Open performance', async () => { const b = await st.open.store.read(r.path), d = F.readPfm(b); D.setText(d, 0x68, 16, r.name); g.setObjectData('performance', d); const names = F.pfmNames(b), used = [...new Set(D.range(D.PARTS, (i) => D.bits7(d, D.partAt(i), 2)))].map((n) => names[n]).filter((n) => n && n !== D.NOWAVE); toast(`The page Performance shows ${r.name}.${used.length ? ` Its parts play ${used.join(', ')}.` : ''}`, 'info', 9000); });
  const perfIn = (r) => run('Replace performance', async () => { const d = g.objectData?.performance; if (!d) throw new Error('The page Performance has no data yet.'); const { store } = st.open; if (!(await confirmDialog(`Replace ${r.name}`, 'The file gets the performance of the page Performance. Its sample names and other settings stay.', 'Replace'))) return; await store.put(r.path, F.writePfm(await store.read(r.path), d)); store.changed = true; toast(`${r.name} has the performance of the page Performance.`, 'good'); });
  const cell = (r) => {
    if (r.kind === 'PFM') return [h('td', 'Performance'), h('td'), h('td'), h('td'), h('td', h('div.row', button('Open', 'Shows it on the page Performance', perfOut(r), r.size < F.PFM), button('Replace', 'Puts the performance of the page Performance into this file', perfIn(r), r.size < F.PFMSIZE), button('Remove', 'Removes the file from the disk open here', remove(r))))];
    if (!r.wav) return [h('td', { colspan: 4 }, r.error ?? 'AIFF file'), h('td', h('div.row', button('Remove', 'Removes the file from the disk open here', remove(r))))]; const w = r.wav, t = D.bits7(r.data, D.W, 4) / 10000;
    return [h('td', w.packed ? 'Compressed' : ENCODE[r.data[D.W + 9]] ?? 'Encoded'), h('td', `${(w.frames / w.rate).toFixed(2)} s${w.channels > 1 ? ', stereo' : ''}`), h('td', khz(w.rate)), h('td', w.encoded ? `${t.toFixed(2)} BPM` : ''), h('td', h('div.row', button('Play', `Plays ${r.name} on this computer`, () => listen(r).catch((e) => toast(e.message, 'warn', 7000)), w.packed), button('WAV', `Saves ${r.name} as a WAV file`, wavOf(r), w.packed), button('Import', `Another sound for ${r.name}, with the same settings`, replace(r)),
      menuButton('Settings', { title: `The settings of ${r.name}` }).set([button('Show on the page Samples', 'Opens the settings of this file there', toPage(r)), button('Take from the page Samples', 'Puts the settings of that page into this file', fromPage(r))]).el, button('Remove', 'Removes the file from the disk open here', remove(r))))];
  };
  function draw() {
    const o = st.open; clear(buttons).append(button('Open disk', 'A disk image, or files copied from a disk (.WAV, .PFM, .zip)', open), button('Open WAV files', 'Edited or new WAV or AIFF files, with their vp9000.json', addWav), button('Save as WAV', 'One WAV file for each sample, in a ZIP file', saveWav, !o?.rows.some((r) => r.wav && !r.wav.packed)), button(o?.store.image ? 'Save disk' : 'Save files', o?.store.image ? 'The disk image with the changes, as a new file' : 'The files for a disk of the unit, in a ZIP file', saveDisk, !o?.rows.length), h('span.small.muted.vp-busy', busy ? `${busy}...` : ''));
    clear(content); if (!o) { content.append(h('p.muted', 'No disk is open.')); return; } const n = o.rows.filter((r) => r.kind !== 'PFM').length;
    content.append(h('div.card-title', h('h2', o.store.name)), h('div', `${count(n, 'sample')}, ${count(o.rows.length - n, 'performance')}${o.store.free ? `, ${Math.floor(o.store.free() / 1048576).toLocaleString('en')} MB free` : ''}.${o.store.changed ? ' Changed, not saved yet.' : ''}`)); for (const t of o.note) content.append(h('p.small', t));
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Name', 'Encode Type', 'Length', 'Rate', 'Tempo', ''].map((t) => h('th', t)))), h('tbody', o.rows.map((r) => h('tr', h('td', { title: r.path }, r.name || base(r.path)), ...cell(r)))))));
  }
  root.append(h('div.card.col', buttons,
    shortNote('No MIDI message carries the sound of a sample. It goes to the unit and back on a disk: a Zip or other SCSI disk with a DOS file system. Open an image of it, or copy its files with a computer.'),
    shortNote(`Edit the WAV files in any sample editor and keep their names. With ${F.SIDECAR}, a sample that did not change gives the same file again, byte for byte. A changed or new one keeps its settings, but is not encoded: encode it on the unit.`)), h('div.card.col', content));
  draw(); if (g.demo && !st.open) run('Open demo disk', async () => use(await demoStore()))(); return () => { dead = true; stop(); };
}
export const disksPage = { key: 'vpdisks', label: 'Disks', icon: '⇪', view };
