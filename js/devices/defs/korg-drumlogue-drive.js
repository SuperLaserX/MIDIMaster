// The drive of the drumlogue (switch on with REC held; then it is a USB drive), or a copy of it: user units and samples. From the owner's manual and the
// published SDK (docs/devices/korg-drumlogue.md). The unit reads both when it starts:
//   Units/Synths, Units/DelayFXs, Units/ReverbFXs, Units/MasterFXs   one .drmlgunit file a unit, used in the order of their names
//   Samples   001_name.wav to 128_name.wav; it deletes files with other names or signs
// A drive is { label, list(folder), read(path), write(path, bytes), remove(path), all() }. Every write is read back, and what it replaced goes back with Put back.
import { parseWav, floatToInt16, writeWav, aiffToWav } from '../../core/wav.js';
import { PLATFORMS, MODULES, readUnit2, refused2, shown2 } from './korg-logue-units2.js';
import { NAME, SAMPLES } from './korg-drumlogue-data.js';

export const P = PLATFORMS.drumlogue, SAMPLE_DIR = 'Samples';
export const FOLDERS = { synth: ['Units/Synths', 5, 'Synths'], delay: ['Units/DelayFXs', 2, 'Delays'], reverb: ['Units/ReverbFXs', 3, 'Reverbs'], master: ['Units/MasterFXs', 6, 'Master effects'] };
const MOST = 16 * 1024 * 1024, same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]), byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0), hidden = (n) => n.startsWith('.') || n === 'System Volume Information';

// ---------------------------------------------------------------- the drive
/** The drive in a folder that the person chose. */
export async function openFolder(root) {
  const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
  if (!await child(root, 'Units') && !await child(root, SAMPLE_DIR)) throw new Error(`No folder Units or Samples in there. Select the drive of the ${NAME} itself, or a copy of it.`);
  const dirOf = async (path, make) => { let d = root; for (const n of path.split('/').filter(Boolean)) { const x = await child(d, n); if (!x && !make) return null; d = x ?? await d.getDirectoryHandle(n, { create: true }); } return d; };
  const cut = (path) => { const i = path.lastIndexOf('/'); return [path.slice(0, Math.max(0, i)), path.slice(i + 1)]; };
  return {
    label: root.name || 'USB drive',
    async list(folder) { const d = await dirOf(folder), l = []; if (d) for await (const [name, x] of d.entries()) if (x.kind === 'file' && !hidden(name)) l.push({ name, size: (await x.getFile()).size }); return l.sort(byName); },
    async read(path) { const [f, n] = cut(path), d = await dirOf(f); return d ? new Uint8Array(await (await (await d.getFileHandle(n)).getFile()).arrayBuffer()) : null; },
    async write(path, bytes) { const [f, n] = cut(path), h = await (await dirOf(f, true)).getFileHandle(n, { create: true }), w = await h.createWritable(); await w.write(bytes); await w.close(); },
    async remove(path) { const [f, n] = cut(path); await (await dirOf(f)).removeEntry(n); },
    async all() { const l = [], walk = async (d, at) => { for await (const [n, x] of d.entries()) if (!hidden(n)) { if (x.kind === 'directory') await walk(x, `${at}${n}/`); else l.push(at + n); } }; await walk(root, ''); return l; },
  };
}
/** A drive in memory: demo mode, tests. files: { path: bytes }. */
export function memoryDrive(files, label = 'Demo drive') {
  return {
    label, files, list: async (f) => Object.keys(files).filter((p) => p.startsWith(`${f}/`) && !p.slice(f.length + 1).includes('/')).map((p) => ({ name: p.slice(f.length + 1), size: files[p].length })).sort(byName),
    read: async (p) => files[p] ?? null, write: async (p, b) => { files[p] = Uint8Array.from(b); }, remove: async (p) => { if (!files[p]) throw new Error('No such file.'); delete files[p]; }, all: async () => Object.keys(files),
  };
}

// ---------------------------------------------------------------- what is on it
/** { units: { synth: [{ file, size, name, version, params, why }], ... }, samples: [{ file, size, n, name, why }] }; why: a text when the unit would not take it. */
export async function scan(dr) {
  const units = {}, samples = [];
  for (const [kind, [folder, module]] of Object.entries(FOLDERS)) {
    units[kind] = [];
    for (const f of await dr.list(folder)) { if (!f.name.toLowerCase().endsWith(P.file)) continue; const b = f.size > MOST ? null : await dr.read(`${folder}/${f.name}`), h = b && readUnit2(b, P)?.head; units[kind].push({ file: f.name, size: f.size, name: h?.name ?? f.name.replace(/\.[^.]*$/, ''), version: h?.version ?? '', params: h?.params ?? [], why: b ? refused2(b, P, module) : 'It is too big.' }); }
  }
  for (const f of await dr.list(SAMPLE_DIR)) { const n = numberOf(f.name); samples.push({ file: f.name, size: f.size, n, name: n ? f.name.slice(4, -4) : f.name, why: n ? null : 'Not a name it takes: it deletes this file when it starts.' }); }
  for (const [i, s] of samples.entries()) if (s.n && samples.findIndex((x) => x.n === s.n) < i) s.why = 'Another sample has this number.';
  return { units, samples };
}
/** The units with their settings, short enough for the settings of the device: they name the settings on the page Sound. */
export const namesOf = (seen) => Object.fromEntries(Object.entries(seen.units).map(([k, l]) => [k, l.filter((u) => !u.why).map((u) => ({ name: u.name, params: u.params.map((p) => ({ name: p.name, low: shown2(p, p.min), high: shown2(p, p.max) })) }))]));

// ---------------------------------------------------------------- names
const SIGNS = "[A-Za-z0-9 \\-_!?#$%&'()*+,:;<=>@]", GOOD = new RegExp(`^(\\d{3})_(${SIGNS}+)\\.wav$`, 'i');
/** The number of a sample by the name of its file; null when it breaks the rule. */
export function numberOf(file) { const m = GOOD.exec(file), n = m ? Number(m[1]) : 0; return n >= 1 && n <= SAMPLES ? n : null; }
// a computer's drive takes fewer signs than the unit
const plain = (t, most, or) => String(t).normalize('NFKD').replace(/[^A-Za-z0-9 _!#$%&'()+,;=@-]/g, '').trim().slice(0, most) || or;
export const sampleFile = (n, name) => `${String(n).padStart(3, '0')}_${plain(name, 40, 'sample')}.wav`;
/** The name for a unit's file: a number in front keeps its place in the order. */
export const unitFile = (name, old = '') => `${/^\d+[ _-]*/.exec(old)?.[0] ?? ''}${plain(name.replace(/ /g, '_'), 40, 'unit')}${P.file}`;

// ---------------------------------------------------------------- writing
/** Writes and removes files, and reads each back: steps [[path, bytes or null]]. What was there goes back when one fails; -> the steps back. */
export async function change(dr, steps) {
  const back = []; for (const [path] of steps) back.push([path, await dr.read(path).catch(() => null)]);
  const now = (path) => dr.read(path).catch(() => null);
  const run = async (l) => {
    for (const [path, bytes] of l) {
      if (bytes) await dr.write(path, bytes); else if (await now(path)) await dr.remove(path);
      const is = await now(path); if (bytes ? !same(is, bytes) : is) throw new Error(`${path.split('/').pop()} on the drive is not what was written.`);
    }
  };
  try { await run(steps); } catch (err) { try { await run(back); } catch { throw new Error(`${err.message} What was there could not be put back: write its saved copy to the drive before you use the ${NAME}.`); } throw new Error(`${err.message} The drive is as it was.`); }
  dr.before = back.reverse(); return dr.before;
}
export async function putBack(dr) { const l = dr?.before; if (!l) return false; dr.before = null; await change(dr, l); dr.before = null; return true; }

const keptText = (kept, old) => (kept === 'library' ? `${old.name} is kept in the Head Library.` : `A copy of ${old.file} was saved on this computer.`);
/**
 * A unit into its folder: checked, asked, written, read back. old: the entry it replaces, or null.
 * keep(name, bytes): gets the old file first; it returns 'library' when the Head Library holds it now. ask(text) -> yes or no. -> the new file's name, or null.
 */
export async function addUnit(dr, kind, bytes, old, { keep, ask }) {
  const [folder, module] = FOLDERS[kind], no = refused2(bytes, P, module); if (no) throw new Error(no);
  const h = readUnit2(bytes, P).head, here = await dr.list(folder), was = old ? await dr.read(`${folder}/${old.file}`) : null; if (old && !was) throw new Error('This file is no longer on the drive. Open the drive again.');
  let file = unitFile(h.name, old?.file); const taken = (f) => here.some((x) => x.name.toLowerCase() === f.toLowerCase() && x.name !== old?.file);
  for (let i = 2; taken(file); i++) file = unitFile(`${h.name}_${i}`, old?.file);
  const kept = was ? await keep(old.file, was) : null;
  if (!await ask(was ? `This replaces ${old.name} on the drive with ${h.name} ${h.version}. ${keptText(kept, old)}` : `This adds the ${MODULES[module]} ${h.name} ${h.version} to the drive.`)) return null;
  await change(dr, [...(was && old.file !== file ? [[`${folder}/${old.file}`, null]] : []), [`${folder}/${file}`, bytes]]); return file;
}
export async function removeUnit(dr, kind, old, { keep, ask }) {
  const path = `${FOLDERS[kind][0]}/${old.file}`, was = await dr.read(path); if (!was) throw new Error('This file is no longer on the drive. Open the drive again.');
  const kept = await keep(old.file, was); if (!await ask(`This removes ${old.name} from the drive. ${keptText(kept, old)} A program that uses this unit loses it.`)) return false;
  await change(dr, [[path, null]]); return true;
}
/** A sound file as a WAV that the unit takes: 16, 24 or 32 bits as it is; others become 16-bit. */
export function sampleWav(bytes) {
  const tag = String.fromCharCode(...bytes.slice(0, 4)), b = tag === 'FORM' ? new Uint8Array(aiffToWav(bytes)) : bytes; if (tag !== 'FORM' && tag !== 'RIFF') throw new Error('Not a WAV or AIFF file.');
  let w; try { w = parseWav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); } catch { throw new Error('This sound file cannot be read.'); }
  if (!w.frames) throw new Error('This sound file is empty.');
  let at = 12; const v = new DataView(b.buffer, b.byteOffset, b.byteLength); while (at + 24 <= b.length && v.getUint32(at) !== 0x666d7420) at += 8 + v.getUint32(at + 4, true) + (v.getUint32(at + 4, true) & 1);
  return w.channels.length <= 2 && v.getUint16(at + 22, true) >= 16 ? b : new Uint8Array(writeWav(w.channels.slice(0, 2).map(floatToInt16), w.sampleRate));
}
/** A sample into place n. The one with the number goes. -> the new file's name, or null. */
export async function addSample(dr, n, name, bytes, { keep, ask }) {
  if (!(n >= 1 && n <= SAMPLES)) throw new Error('No such sample.'); const wav = sampleWav(bytes), file = sampleFile(n, name), steps = [];
  for (const f of await dr.list(SAMPLE_DIR)) if (numberOf(f.name) === n) { const was = await dr.read(`${SAMPLE_DIR}/${f.name}`); await keep(f.name, was); if (f.name !== file) steps.push([`${SAMPLE_DIR}/${f.name}`, null]); else steps.push(null); }
  if (steps.length && !await ask(`This replaces sample ${n} on the drive with ${file}. A copy of the old one was saved on this computer. Kits that use sample ${n} play the new one.`)) return null;
  await change(dr, [...steps.filter(Boolean), [`${SAMPLE_DIR}/${file}`, wav]]); return file;
}
