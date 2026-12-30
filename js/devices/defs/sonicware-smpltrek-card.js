// Sonicware SmplTrek: its SD card, in a reader or as a copy: the drum kits and WAV files of SmplTrek/Pool and SmplTrek/Preset, and the
// projects with their recordings. Kits are written into SmplTrek/Pool/Kit only, after a question when a file is there, read back and
// kept for Put back. Nothing is deleted, and projects are only read. docs/devices/sonicware-smpltrek.md.
import { h, clear, toast, shortNote, confirmDialog, formDialog, downloadBlob } from '../../core/ui/dom.js';
import { findFolder, memoryDir, joinPath, nameOf } from '../../core/sample/folder.js';
import { AUDIO_FILE, probe, readAudio, wavBytes } from '../../core/sample/file.js';
import { convert } from '../../core/sample/convert.js';
import * as F from './sonicware-smpltrek-files.js';

const EVENT = 'smpltrek-card', TOP = 'SmplTrek', POOL = `${TOP}/Pool/Kit`, cards = new WeakMap();
export const cardOf = (g) => cards.get(g) ?? null;
let waves = []; // the WAV files of the open card, for the lists of the Kit page
export const waveList = () => waves;
export const setCard = (g, c) => { cards.set(g, c); waves = c?.waves.map((w) => w.path) ?? []; g.emit?.(EVENT); };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), low = (s) => s.toLowerCase(), order = (a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const u32 = (b, at) => (at + 4 <= b.length ? new DataView(b.buffer, b.byteOffset).getUint32(at, true) : 0);

/** The tempo in a project's Config file, or null. */
export function tempoOf(b) {
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'STPJ' || String.fromCharCode(...b.subarray(16, 20)) !== 'PJST') return null; const t = u32(b, 40); return t >= 100 && t <= 9999 ? t / 10 : null;
}
/** The card in a folder the user chose: the card, or the folder SmplTrek of it or of a copy. */
export async function openFolder(picked) {
  const root = await findFolder(picked, [TOP]); if (!root) throw new Error('No SmplTrek folder in there. Choose the SD card of the SmplTrek itself, or a copy of it.');
  const files = new Map(), kits = [], found = [], projects = new Map();
  const walk = async (dir, at) => { for await (const [n, x] of dir.entries()) { if (n.startsWith('.')) continue; const path = joinPath(at, n); if (x.kind === 'directory') await walk(x, path); else files.set(path, x); } };
  await walk(root, TOP);
  const read = async (path) => { const x = files.get(path) ?? [...files].find(([p]) => low(p) === low(path))?.[1]; if (!x) throw new Error(`${nameOf(path)} is not on the card.`); return new Uint8Array(await (await x.getFile()).arrayBuffer()); };
  for (const path of files.keys()) {
    const [, area, name, ...rest] = path.split('/');
    if (/^(pool|preset)$/i.test(area) && /\.stk$/i.test(path)) kits.push({ path, preset: low(area) === 'preset' });
    else if (/^(pool|preset)$/i.test(area) && /\.wav$/i.test(path)) found.push({ path, preset: low(area) === 'preset' });
    else if (low(area) === 'project' && rest.length) {
      const p = projects.get(name) ?? projects.set(name, { name, tempo: null, waves: [] }).get(name); if (/\.wav$/i.test(path)) p.waves.push({ path }); else if (rest.length === 1 && low(rest[0]) === 'config') p.tempo = tempoOf(await read(path));
    }
  }
  const c = { label: picked.name || TOP, kits: kits.sort(order), waves: found.sort(order), projects: [...projects.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), read, before: null, open: null };
  c.write = async (path, bytes) => {
    if (!path.startsWith(`${POOL}/`)) throw new Error('Kits are written into the pool only.'); let dir = root; for (const n of path.split('/').slice(1, -1)) { let next = null; for await (const [m, x] of dir.entries()) if (x.kind === 'directory' && low(m) === low(n)) next = x; dir = next ?? await dir.getDirectoryHandle(n, { create: true }); }
    const f = files.get(path) ?? await dir.getFileHandle(nameOf(path), { create: true }), w = await f.createWritable(); await w.write(bytes); await w.close(); files.set(path, f);
  };
  for (const p of c.projects) p.waves.sort(order);
  return c;
}
export const memoryCard = async (files, label = 'Demo card') => { const c = await openFolder(memoryDir(TOP, files)); c.label = label; return c; };
export async function chooseCard(g) {
  if (!globalThis.window?.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single kit files.');
  let root; try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'smpltrek' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card'); try { const c = await openFolder(root); setCard(g, c); return c; } finally { g.setBusy?.(0); }
}

/** A sound for a pad: a WAV file the unit plays goes in as it is, others as WAV, 16 bits, 48 kHz. */
export async function padSound(bytes, name) {
  const s = readAudio(bytes), ch = s.channels.length, long = s.channels[0].length / s.rate, most = F.LONGEST / Math.min(ch, 2);
  if (long > most) throw new Error(`${name} is ${long.toFixed(1)} seconds long. A pad takes ${F.LONGEST} seconds, or ${F.LONGEST / 2} in stereo. Cut it on the Samples page.`);
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && !s.float && (s.bits === 16 || s.bits === 24) && s.rate >= 44100 && s.rate <= 96000 && ch <= 2) return bytes;
  const t = readAudio(await convert(s, { rate: 48000, bits: 16, float: false, channels: Math.min(ch, 2) })); return wavBytes({ channels: t.channels, rate: 48000, bits: 16 });
}
/** Every sound that a kit names, from the open card; the ones that are not there: an error. */
export async function fillSounds(g, d) {
  const c = cardOf(g), lost = [];
  for (const p of F.missing(d)) { const path = F.pathOf(d, p); let b = null; try { b = c ? await c.read(path) : null; } catch { /* listed below */ } if (b) F.setSound(d, p, await padSound(b, nameOf(path))); else lost.push(`pad ${p + 1}: ${nameOf(path)}`); }
  if (lost.length) throw new Error(`${c ? 'These sounds are not on the card' : 'Open the card first. These sounds are not here'}: ${lost.join(', ')}.`);
  return d;
}
export async function openKit(g, path) { const c = cardOf(g), d = F.readKit(await c.read(path), nameOf(path)); c.open = path; g.setObjectData('kit', d); return d; }

/** Write the kit into the pool of the card and read it back. */
export async function saveKit(g, data, { form = formDialog, confirm = confirmDialog } = {}) {
  const c = cardOf(g); if (!c) throw new Error('Open the card first (Card page).'); const d = await fillSounds(g, Uint8Array.from(data));
  const r = await form('Save to the pool', [{ key: 'name', label: 'Name', type: 'text', value: F.kitName(d) || 'Kit' }], 'Save'); if (!r) return null;
  const name = F.cleanName(r.name); if (!name) throw new Error('The kit needs a name.');
  const old = c.kits.find((x) => low(x.path) === low(`${POOL}/${name}.stk`)), path = old?.path ?? `${POOL}/${name}.stk`, before = old ? await c.read(path) : null;
  if (old && !(await confirm('Replace the kit', `${name}.stk is on the card. Replace it?`, 'Replace'))) return null;
  F.setKitName(d, name); const bytes = F.writeKit(d); c.before = before && { path, bytes: before }; await c.write(path, bytes);
  if (!old) { c.kits.push({ path, preset: false }); c.kits.sort(order); }
  if (!same(await c.read(path), bytes)) throw new Error('The kit read back from the card is not the one written. Save it again before you take the card out.');
  c.open = path; g.setObjectData?.('kit', d); g.emit?.(EVENT); return name;
}
export async function putBack(g) {
  const c = cardOf(g), b = c?.before; if (!b) return null; await c.write(b.path, b.bytes); if (!same(await c.read(b.path), b.bytes)) throw new Error('The kit read back from the card is not the one written.');
  c.before = null; g.emit?.(EVENT); return nameOf(b.path);
}

/** WAV files with a button each that saves one on this computer. */
function waveTable(c, list, guard) {
  return h('div.table-wrap', h('table.list', h('tbody', list.map((w) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { title: 'Save this WAV file on this computer', onclick: guard('Save the file', async () => downloadBlob(await c.read(w.path), nameOf(w.path), 'audio/wav')) }, 'Save')), h('td', w.path.split('/').slice(3).join('/')))))));
}
export function cardPage(root, g) {
  const top = h('div.obj-top.groove-top'), body = h('div'), guard = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } }; root.append(top, body);
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h1', 'Card'),
      h('button.btn.small.primary', { title: 'The SD card of the SmplTrek, or a copy of it on this computer', onclick: guard('Open the card', () => chooseCard(g)) }, c ? 'Open another card...' : 'Open the card...'),
      h('button.btn.small', { disabled: !c?.before, title: 'The kit file that the last Save to card replaced', onclick: guard('Put back', async () => { const n = await putBack(g); if (n) toast(`${n} is as it was before.`, 'good', 3000); }) }, 'Put back'),
      shortNote('Put the card into a card reader. Or connect USB and use SYSTEM MENU > CARD > CARD READER on the SmplTrek. Eject the card on the computer before you use it again.'));
    if (!c) { body.append(h('div.card.wide', h('b', 'No card open'), h('p.small.muted', 'The card has the drum kits, the samples and the projects. Single kits: Open kit file on the Kit page.'))); return; }
    const kits = (title, list) => list.length > 0 && h('div.card.wide', h('b', title), h('div.table-wrap', h('table.list', h('tbody', list.map((x) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick: guard('Open the kit', async () => { await openKit(g, x.path); toast(`${F.stem(x.path)} is on the Kit page.`, 'good', 2500); render(); }) }, x.path === c.open ? 'Open again' : 'Open')), h('td', x.path.split('/').slice(3).join('/').replace(/\.stk$/i, ''))))))));
    body.append(...[h('div.card.wide', h('b', c.label), h('span.muted', ` ${many(c.kits.length, 'kit')}, ${many(c.waves.length, 'sample')}, ${many(c.projects.length, 'project')}`)), kits('Kits in the pool', c.kits.filter((x) => !x.preset)), kits('Preset kits', c.kits.filter((x) => x.preset)),
      ...c.projects.map((p) => h('div.card.wide', h('b', p.name), h('span.muted', `${p.tempo ? ` Tempo ${p.tempo.toFixed(1)}.` : ''} ${p.waves.length ? many(p.waves.length, 'WAV file') : 'No WAV files'}`), p.waves.length > 0 && waveTable(c, p.waves, guard)))].filter(Boolean));
  }
  const off = g.on(EVENT, render); render(); return { destroy() { off?.(); } };
}
/** WAV or AIFF from this computer for a pad. */
export async function soundFile(file) {
  if (!AUDIO_FILE.test(file.name)) throw new Error(`${file.name} is not a WAV or AIFF file.`); const info = await probe(file); if (info.problem) throw new Error(`${file.name}: ${info.problem}.`);
  return padSound(new Uint8Array(await file.arrayBuffer()), file.name);
}
