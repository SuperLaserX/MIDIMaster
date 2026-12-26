// Boss Loop Stations (RC-50, RC-300, RC-505): their USB drive (or a copy of it) in the editor: the 99 memories and the setup in ROLAND/DATA, the
// loops as WAV files in ROLAND/WAVE. Loops go both ways as WAV; new ones are converted to what the unit takes. Every file written is read back and compared, and
// the last change can be put back. What differs between the units comes in with rcDrive().
import { h, clear, toast, shortNote, confirmDialog, formDialog, keepScroll, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { findFolder, memoryDir } from '../../core/sample/folder.js';
import { probe, readAudio, wavBytes, AUDIO_FILE } from '../../core/sample/file.js';
import { target, convert } from '../../core/sample/convert.js';
import * as Play from '../../core/sample/player.js';
import { objectApi } from '../generic/objects.js';
import { filesOf } from './roland-usb-files.js';
import { seconds } from './boss-rc-text.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), id = (k, t) => `${k}_${t}`;
export const KEEP_LIMIT = 256 * 1024 * 1024; // larger replaced files are not kept in memory
/** Two measures of 4/4 at 120: a pulse of a tone (hz 0: noise) on some of its eighths. For the demo drives. */
export function demoLoop(hz, steps, seed) {
  const n = 176400, step = n / 16, x = [new Float32Array(n), new Float32Array(n)]; let r = seed;
  for (let i = 0; i < n; i++) { const s = Math.floor(i / step), t = (i % step) / step; if (!(steps >> s & 1)) continue; r = (r * 48271) % 2147483647; const v = 0.5 * Math.exp(-5 * t) * (hz ? Math.sin((2 * Math.PI * hz * i) / 44100) : r / 1073741823.5 - 1); x[0][i] = v; x[1][i] = 0.8 * v; }
  return wavBytes({ channels: x, rate: 44100, bits: 16 });
}
export const DEMO_LOOPS = [[110, 0b0100100101001001], [220, 0b1000001000100010], [0, 0b0001000000010000]];

/**
 * The drive of a unit. F: its files (names, readers and writers, loop facts); P: names of the memories (setNames, memoryText, memoryList); U: unit (name), id,
 * shortest (text), ours(mem or sys), inUse(setup), keep(setup, old) (what a saved setup takes from the one on the drive), tempo(d) / setTempo(d, v), beat(d), length(d, t) (frames; 0: not known), known(d, t),
 * measures(d, t, frames) (text), loopTempo(d, t), factsTempo(facts), newTempo({ before, after, t, facts, measures, others }) (the tempo the memory gets from its loops, or null; others: how many other loops it has),
 * demo() (files). Where a unit differs: words ({ memory, track }: its names for them), setTempoOfLoops (the user sets the tempo of a loop on the page of the memory), usb and loadTitle (texts),
 * F.FLAT: all loops are in the folder WAVE itself; F.MONO: it plays mono files; F.TELLS_LENGTH false: its files do not say how long a loop is, so the loops themselves are read.
 */
const Up = (t) => t[0].toUpperCase() + t.slice(1);
export function rcDrive(F, P, U) {
const { memory: MEM, track: TRK } = { memory: 'memory', track: 'track', ...U.words }, MEMS = /[^aeiou]y$/.test(MEM) ? `${MEM.slice(0, -1)}ies` : `${MEM}${/ch$/.test(MEM) ? 'es' : 's'}`, OWN_FILES = F.TELLS_LENGTH !== false;
const drives = new WeakMap(), EVENT = `${U.id}-drive`;
const driveOf = (g) => drives.get(g) ?? null;
const tell = (g) => { P.setNames(driveOf(g)?.list.map((d) => (d ? F.nameOf(d) : '(damaged)'))); g.emit?.(EVENT); g.emit?.('names', 'memory'); g.emit?.('names', 'system'); };
const setDrive = (g, drive) => { drives.set(g, drive); tell(g); };
/** What the unit plays. */
const USE = { rates: { min: F.RATE, max: F.RATE }, choices: [F.RATE], bits: [16], float: false, channels: 2, plain: true, even: true };

// ---------------------------------------------------------------- the files
async function child(dir, name, kind) { for await (const [n, x] of dir.entries()) if (x.kind === kind && n.toLowerCase() === name.toLowerCase()) return x; return null; }
async function remove(root, path) {
  let d = root; const p = path.split('/'), name = p.pop(); for (const n of p) { d = await child(d, n, 'directory'); if (!d) return; }
  const f = await child(d, name, 'file'); if (!f) return; await d.removeEntry(f.name);
  if (await child(d, name, 'file')) throw new Error(`${name} is still on the drive.`);
}
const isWav = (n) => /\.wav$/i.test(n) && !n.startsWith('.');
const byName = (a, b) => (a[0] < b[0] ? -1 : 1);
async function scan(root) {
  const wavs = new Map(), dir = await child(root, 'WAVE', 'directory'); if (!dir) return wavs;
  if (F.FLAT) {
    for await (const [n, x] of dir.entries()) { const m = /^(\d{3})_([1-9])\.WAV$/i.exec(n), k = m ? Number(m[1]) - 1 : -1; if (x.kind === 'file' && k >= 0 && k < F.MEMORIES && Number(m[2]) <= F.TRACKS) wavs.set(id(k, Number(m[2]) - 1), [[n, x, (await probe(await x.getFile())).frames || 0]]); }
    return wavs;
  }
  for await (const [n, x] of dir.entries()) {
    const m = /^0(\d\d)_([1-9])$/.exec(n), k = m ? Number(m[1]) - 1 : -1; if (k < 0 || x.kind !== 'directory') continue;
    const files = []; for await (const [f, y] of x.entries()) if (y.kind === 'file' && isWav(f)) files.push([f, y]);
    if (files.length && Number(m[2]) <= F.TRACKS && k < F.MEMORIES) wavs.set(id(k, Number(m[2]) - 1), files.sort(byName));
  }
  return wavs;
}
/** The drive in a folder the user chose: the drive itself, a copy of it, or its folder ROLAND. */
async function openFolder(picked) {
  const root = await findFolder(picked, ['ROLAND']), io = root && filesOf(root), bytes = io && await io.read(F.MEMORY_FILE), mem = bytes && F.decode(bytes);
  if (!mem) throw new Error(`No ${U.unit} ${MEMS} in there (ROLAND/${F.MEMORY_FILE}). Select the drive of the ${U.unit} itself, or a copy of it.`);
  if (!U.ours(mem)) throw new Error(`These ${MEMS} are not from an ${U.unit}.`);
  const sys = await io.read(F.SYSTEM_FILE), dr = { root, io, label: picked.name || 'USB drive', mem, sys: sys && U.ours(F.decode(sys)) ? F.decode(sys) : null, list: F.readAll(mem), wavs: await scan(root), open: null, before: null };
  if (!dr.list.some(Boolean)) throw new Error(`The file with the ${MEMS} holds none: it is damaged.`);
  return dr;
}
async function chooseDrive(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app.');
  let picked;
  try { picked = await window.showDirectoryPicker({ mode: 'readwrite', id: U.id }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the drive');
  try { const drive = await openFolder(picked); Play.stop(); setDrive(g, drive); if (drive.sys) openSystem(g); return drive; } finally { g.setBusy?.(0); }
}
const need = (g) => { const dr = driveOf(g); if (!dr) throw new Error('Open the drive first (Drive page).'); return dr; };
function openMemory(g, k) { const dr = need(g), d = dr.list[k]; if (!d) throw new Error(`${Up(MEM)} ${k + 1} is damaged.`); dr.open = k; g.setObjectData('memory', Uint8Array.from(d)); g.emit?.(EVENT); return d; }
function openSystem(g) { const dr = need(g); if (!dr.sys) throw new Error(`The drive holds no setup (${F.SYSTEM_FILE}).`); const d = F.readSystem(dr.sys).setup; g.setObjectData('system', d); return d; }

/** Writes files ([{ path, bytes or null (delete) }]) and keeps those they replace for Put back. */
async function commit(g, what, files) {
  const dr = need(g), old = []; let kept = 0;
  for (const f of files) { const bytes = await dr.io.read(f.path); kept += bytes?.length ?? 0; old.push({ path: f.path, bytes }); }
  dr.before = kept <= KEEP_LIMIT ? { what, files: old } : null;
  await store(g, files);
}
async function store(g, files) {
  const dr = need(g);
  try { for (const f of files) { if (f.bytes) await dr.io.write(f.path, f.bytes); else await remove(dr.root, f.path); } } finally {
    const mem = files.some((f) => f.path === F.MEMORY_FILE) && await dr.io.read(F.MEMORY_FILE), sys = files.some((f) => f.path === F.SYSTEM_FILE) && await dr.io.read(F.SYSTEM_FILE);
    if (mem) { dr.mem = F.decode(mem); dr.list = F.readAll(dr.mem); } if (sys) dr.sys = F.decode(sys);
    dr.wavs = await scan(dr.root); tell(g);
  }
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/**
 * The files for memory k with the values d. The setup file of the RC-505 also holds a copy of the memory in use, which the unit goes on with: it is changed too,
 * unless it has changes that were never saved on the unit (stale: true).
 */
function memoryFiles(dr, k, d) {
  const files = [{ path: F.MEMORY_FILE, bytes: F.encode(F.writeMemory(dr.mem, k, d)) }], s = dr.sys && F.readSystem(dr.sys); let stale = false;
  if (s && s.now && U.inUse(s.setup) === k) { if (dr.list[k] && same(s.now, dr.list[k])) files.push({ path: F.SYSTEM_FILE, bytes: F.encode(F.writeSystem(dr.sys, { now: d })) }); else stale = true; }
  return { files, stale };
}
const STALE = `This ${MEM} is selected on the ${U.unit} and has changes there that were not saved: select it again on the ${U.unit} to get this version.`;
const wavOf = (dr, k, t) => dr.wavs.get(id(k, t))?.[0] ?? null;
const wavPath = (dr, k, t) => `${F.wavFolder(k, t)}/${wavOf(dr, k, t)?.[0] ?? F.wavName(k, t)}`;
const others = (dr, k, t) => (dr.wavs.get(id(k, t)) ?? []).slice(1).map(([n]) => ({ path: `${F.wavFolder(k, t)}/${n}`, bytes: null }));
const size = async (dr, k, t) => { let n = 0; for (const [, f] of dr.wavs.get(id(k, t)) ?? []) n += (await f.getFile()).size; return n; };
/** The length of a loop in samples; 0: not known. */
const lengthOf = (dr, k, t) => (OWN_FILES ? U.length(dr.list[k], t) : wavOf(dr, k, t)?.[2] ?? 0);
const loops = (dr, k) => upTo(F.TRACKS).filter((t) => wavOf(dr, k, t));

/** Saves the settings d as a memory the user chooses. Its loops stay, or come from the memory that d was opened from. -> { k, stale } or null */
async function saveMemory(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const dr = need(g), from = dr.open, mine = from == null ? [] : loops(dr, from);
  const r = await form('Save to the drive', [{ key: 'k', label: Up(MEM), type: 'select', value: String(from ?? 0), options: P.memoryList().map(([v, label]) => ({ value: String(v), label: label + (loops(dr, v).length ? ` (${loops(dr, v).length} loops)` : '') })) },
    ...(mine.length ? [{ key: 'loops', label: 'Loops', type: 'select', value: 'keep', options: [{ value: 'keep', label: `Keep those of the ${MEM} it replaces` }, { value: 'copy', label: `Copy those of ${P.memoryText(from)}` }] }] : [])]);
  if (!r) return null;
  const k = Number(r.k), copy = r.loops === 'copy' && k !== from, theirs = loops(dr, k), files = [], out = Uint8Array.from(d);
  let large = false;
  if (copy) { let n = 0; for (const t of theirs) n += await size(dr, k, t); large = n + dr.mem.length > KEEP_LIMIT; }
  if (!(await confirm(`Replace the ${MEM}`, `Replace ${MEM} ${P.memoryText(k)}?${copy && theirs.length ? ` Its ${theirs.length} loop(s) are deleted.` : ''}${large ? ' They are too large to put back afterwards.' : ''}`, 'Replace', copy && theirs.length > 0))) return null;
  for (const t of upTo(F.TRACKS)) {
    const src = copy ? wavOf(dr, from, t) : null, keep = !copy && wavOf(dr, k, t);
    if (src) { F.setFacts(out, t, F.factsOf(dr.list[from], t)); files.push({ path: wavPath(dr, k, t), bytes: new Uint8Array(await (await src[1].getFile()).arrayBuffer()) }, ...others(dr, k, t)); } else if (keep) { if (!U.setTempoOfLoops || k !== from) F.setFacts(out, t, F.factsOf(dr.list[k] ?? F.makeMemory(), t)); } else { F.withoutLoop(out, t); if (copy) for (const [n] of dr.wavs.get(id(k, t)) ?? []) files.push({ path: `${F.wavFolder(k, t)}/${n}`, bytes: null }); }
  }
  const m = memoryFiles(dr, k, out); await commit(g, `${Up(MEM)} ${P.memoryText(k)}`, [...files, ...m.files]);
  dr.open = k; g.setObjectData('memory', Uint8Array.from(dr.list[k])); tell(g); return { k, stale: m.stale };
}
async function saveSystem(g, d, { confirm = confirmDialog } = {}) {
  const dr = need(g); if (!dr.sys) throw new Error(`The drive holds no setup (${F.SYSTEM_FILE}).`);
  if (!(await confirm('Replace the setup', 'Replace the setup on the drive?', 'Replace'))) return false;
  const setup = Uint8Array.from(d); U.keep(setup, F.readSystem(dr.sys).setup); // the memory in use and what the unit keeps for itself
  await commit(g, 'The setup', [{ path: F.SYSTEM_FILE, bytes: F.encode(F.writeSystem(dr.sys, { setup })) }]); return true;
}
async function putBack(g) {
  const dr = need(g), b = dr.before; if (!b) return null;
  const was = dr.list[dr.open]; await store(g, b.files); dr.before = null; refreshOpen(g, false, was); tell(g); return b.what;
}

// ---------------------------------------------------------------- loops
/** The facts about loops on the open page follow the drive; everything else on the page stays as the user set it. was: the memory on the drive before the change. */
function refreshOpen(g, tempo, was) {
  const dr = need(g), d = g.objectData?.memory; if (dr.open == null || !d || !dr.list[dr.open]) return;
  const x = Uint8Array.from(d), now = dr.list[dr.open]; const facts = (d, t) => JSON.stringify(F.factsOf(d, t));
  for (const t of upTo(F.TRACKS)) if (U.setTempoOfLoops ? facts(now, t) !== facts(was, t) : U.length(now, t) || U.length(x, t)) F.setFacts(x, t, F.factsOf(now, t));
  if (tempo) U.setTempo(x, U.tempo(now));
  if (!same(x, d)) g.setObjectData('memory', x);
}
async function loopBytes(g, k, t) { const f = wavOf(need(g), k, t); if (!f) throw new Error(`${Up(TRK)} ${t + 1} has no loop.`); return new Uint8Array(await (await f[1].getFile()).arrayBuffer()); }
/** A sound file as the unit plays it: 16-bit WAV, 44.1 kHz, stereo unless it takes mono too. -> { bytes, frames } */
async function prepare(file) {
  const info = await probe(new Blob([file.bytes])); if (info.problem) throw new Error(`${file.name}: ${info.problem}`);
  const a = readAudio(file.bytes), ch = a.channels.length === 1 && !F.MONO ? [a.channels[0], a.channels[0]] : a.channels, bytes = await convert({ ...a, channels: ch }, { ...target({ ...info, channels: ch.length }, USE), ...(F.MONO ? {} : { channels: 2 }) });
  const frames = (await probe(new Blob([bytes]))).frames;
  if (frames < F.MIN_FRAMES) throw new Error(`${file.name} is too short: a loop has at least ${U.shortest}.`);
  if (frames > F.MAX_FRAMES) throw new Error(`${file.name} is too long.`);
  return { bytes, frames };
}
/** The measures a loop has most likely, at the tempo of the other loops or by its length. */
function likelyMeasures(d, t, frames, others = 0) { const beat = U.beat(d); return (F.syncedLoop ? F.syncedLoop(d, t) : others) ? F.measuresAt(frames, beat, F.measureLength(beat, U.tempo(d))) : F.guessMeasures(frames, beat); }
/** measures: 0 - the unit works them out. */
async function setLoop(g, k, t, { bytes, frames }, measures = 0) {
  const dr = need(g), was = dr.list[k], d = Uint8Array.from(was), facts = F.loopFacts(frames, U.beat(d), measures);
  if (!facts) throw new Error(`${measures} measures in ${seconds(frames)} is not a tempo from 40 to 250.`);
  F.setFacts(d, t, facts); const tempo = U.newTempo({ before: was, after: d, t, facts, measures, others: loops(dr, k).filter((x) => x !== t).length }); if (tempo) U.setTempo(d, tempo);
  const m = memoryFiles(dr, k, d); await commit(g, `${Up(MEM)} ${P.memoryText(k)}, ${TRK} ${t + 1}`, [{ path: wavPath(dr, k, t), bytes }, ...others(dr, k, t), ...m.files]);
  if (dr.open === k) refreshOpen(g, !!tempo, was); return m;
}
async function removeLoop(g, k, t) {
  const dr = need(g), was = dr.list[k], d = F.withoutLoop(Uint8Array.from(was), t), m = memoryFiles(dr, k, d);
  await commit(g, `${Up(MEM)} ${P.memoryText(k)}, ${TRK} ${t + 1}`, [...m.files, { path: wavPath(dr, k, t), bytes: null }, ...others(dr, k, t)]);
  if (dr.open === k) refreshOpen(g, false, was); return m;
}

// ---------------------------------------------------------------- the Drive page
const guarded = (g) => (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError' && !err?.cancelled) g.error(err, what); } };
const openButton = (g, guard) => h('button.btn.small.primary', { title: `The drive of the ${U.unit}, or a copy of it on this computer`, onclick: guard('Open the drive', () => chooseDrive(g)) }, driveOf(g) ? 'Open another drive...' : 'Open the drive...');
const backButton = (g, guard) => h('button.btn.small', { disabled: !driveOf(g)?.before, title: 'What the last change replaced', onclick: guard('Put back', async () => { const t = await putBack(g); if (t) toast(`${t}: as it was before.`, 'good', 3000); }) }, 'Put back');
const after = () => shortNote(`When you are done, eject the drive on the computer: the ${U.unit} then reads its files again. ${U.usb ?? `To see the drive, set USB mode to Storage on the ${U.unit} and connect it by USB: it appears with the folder ROLAND. While it is connected this way, the ${U.unit} does not play.`}`);
const loopText = (dr, k, t) => { if (!wavOf(dr, k, t)) return ''; const n = lengthOf(dr, k, t); return n ? seconds(n) : 'Loop'; };
function drivePage(root, g, def) {
  const obj = def.objects[0], top = h('div.obj-top.groove-top'), box = h('div.table-wrap.kit-wrap'), guard = guarded(g);
  root.append(top, box);
  function render() {
    const dr = driveOf(g);
    clear(top).append(h('h1', 'Drive'), openButton(g, guard), backButton(g, guard), after(), h('span.muted.small', dr ? `${dr.label}: ${dr.list.filter(Boolean).length} ${MEMS}, ${dr.wavs.size} loops` : 'No drive open.'));
    keepScroll(box, () => clear(box).append(h('table.list', h('thead', h('tr', h('th', ''), h('th', Up(MEM)), h('th', 'Tempo'), ...upTo(F.TRACKS).map((t) => h('th', { title: 'The length of its loop' }, `${Up(TRK)} ${t + 1}`)), h('th', { title: 'A program change over MIDI' }, `On the ${U.unit}`))),
      h('tbody', upTo(F.MEMORIES).map((k) => { const d = dr?.list[k]; return h('tr', h('td', { style: 'width: 8em' }, dr ? h('button.btn.small', { disabled: !d, onclick: guard(`Open the ${MEM}`, () => { openMemory(g, k); toast(`${Up(MEM)} ${k + 1} is on the ${Up(MEM)} page.`, 'good', 2500); }) }, k === dr.open ? 'Open again' : 'Open') : ''),
        h('td', dr ? P.memoryText(k) : String(k + 1).padStart(2, '0')), h('td', d ? (U.tempo(d) / 10).toFixed(1) : ''), ...upTo(F.TRACKS).map((t) => h('td', d ? loopText(dr, k, t) : '')),
        h('td', h('button.btn.small', { disabled: !g.connected, title: `Selects this ${MEM} (${U.loadTitle ?? 'MIDI sockets, or USB mode Audio/MIDI'})`, onclick: () => objectApi(g, obj).send([[0xc0 | g.channel, k]]) }, 'Load on the unit'))); })))));
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { off?.(); } };
}

// ---------------------------------------------------------------- the Loops page
const chosen = new WeakMap();
function loopsPage(root, g) {
  const guard = guarded(g), top = h('div.obj-top.groove-top'), box = h('div.table-wrap'), k = () => chosen.get(g) ?? driveOf(g)?.open ?? 0;
  root.append(top, box);
  const file = (t) => `${safeFileName(`${P.memoryText(k())} ${TRK} ${t + 1}`)}.wav`;
  const done = (text, m) => toast(m.stale ? `${text} ${STALE}` : text, m.stale ? 'warn' : 'good', m.stale ? 9000 : 3000);
  const play = guard('Play the loop', async (t) => {
    const key = `${U.id}-${k()}-${t}`; if (Play.playing(key)) { Play.stop(); return; }
    await Play.play(readAudio(await loopBytes(g, k(), t)), { loop: true, key, onEnd: render }); render();
  });
  const save = guard('Save the loop', async (t) => downloadBlob(await loopBytes(g, k(), t), file(t), 'audio/wav'));
  const add = guard('Add a loop', async (t) => {
    const [f] = [...(await pickFiles('.wav,.aif,.aiff') ?? [])].filter((x) => AUDIO_FILE.test(x.name)); if (!f) return;
    const dr = need(g), at = k(), d = dr.list[at], ready = await prepare({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }), beat = U.beat(d), guess = likelyMeasures(d, t, ready.frames, loops(dr, at).filter((x) => x !== t).length);
    const at1 = (m) => F.loopFacts(ready.frames, beat, m), list = upTo(999).map((i) => i + 1).filter(at1), old = await size(dr, at, t);
    const r = await formDialog(`Loop on ${TRK} ${t + 1}`, [{ key: 'm', label: 'Measures', type: 'select', value: String(guess), options: [...(OWN_FILES ? [{ value: '0', label: `Let the ${U.unit} work it out` }] : []), ...list.map((m) => ({ value: String(m), label: `${m} (tempo ${(U.factsTempo(at1(m)) / 10).toFixed(1)})` }))] }], old ? 'Replace' : 'Add',
      `${f.name}: ${seconds(ready.frames)}.${old ? ` It replaces the loop of ${P.memoryText(at)}, ${TRK} ${t + 1}.` : ''}${old + dr.mem.length > KEEP_LIMIT ? ' That loop is too large to put back afterwards.' : ''}`);
    if (!r) return;
    g.setBusy?.(1, 'Writing the loop'); try { done('The loop is on the drive.', await setLoop(g, at, t, ready, Number(r.m))); } finally { g.setBusy?.(0); }
  });
  const drop = guard('Remove the loop', async (t) => {
    const at = k(), large = await size(need(g), at, t) + need(g).mem.length > KEEP_LIMIT;
    if (!(await confirmDialog('Remove the loop', `Remove the loop of ${P.memoryText(at)}, ${TRK} ${t + 1}, from the drive?${large ? ' It is too large to put back afterwards: save it as WAV first.' : ''}`, 'Remove', true))) return;
    Play.stop(); done('The loop is removed.', await removeLoop(g, at, t));
  });
  function row(dr, d, t) {
    const files = dr.wavs.get(id(k(), t)), frames = files ? lengthOf(dr, k(), t) : 0, known = files && U.known(d, t), key = `${U.id}-${k()}-${t}`;
    return h('tr', h('td', `${Up(TRK)} ${t + 1}`), h('td', files ? (frames ? seconds(frames) : '') : h('span.muted', 'No loop')), h('td', known ? U.measures(d, t, frames) : files ? h('span.muted', `Set by the ${U.unit}`) : ''), h('td', known ? (U.loopTempo(d, t) / 10).toFixed(1) : ''),
      h('td', files ? [h('button.btn.small', { title: 'Play or stop, on this computer', onclick: () => play(t) }, Play.playing(key) ? 'Stop' : 'Play'), ' ', h('button.btn.small', { title: 'On this computer', onclick: () => save(t) }, 'Save as WAV'), ' '] : null,
        h('button.btn.small', { title: 'A WAV or AIFF file', onclick: () => add(t) }, files ? 'Replace...' : 'Add...'), files ? [' ', h('button.btn.small', { onclick: () => drop(t) }, 'Remove...')] : null));
  }
  function render() {
    const dr = driveOf(g), d = dr?.list[k()];
    clear(top).append(h('h1', 'Loops'), openButton(g, guard), backButton(g, guard), ...(dr ? [h('label.row', Up(MEM), h('select', { 'aria-label': Up(MEM), onchange: (e) => { Play.stop(); chosen.set(g, Number(e.target.value)); render(); } }, P.memoryList().map(([v, x]) => h('option', { value: v, selected: v === k() }, loops(dr, v).length ? `${x} (${loops(dr, v).length})` : x))))] : []),
      shortNote(`Loops you add become 16-bit, 44.1 kHz ${F.MONO ? '' : 'stereo '}WAV files. The tempo of a loop comes from its measures and the beat of the ${MEM}. The first loop also sets the tempo of the ${MEM}. Close the drive as the Drive page says.`));
    clear(box).append(!dr ? h('p.muted', 'Open the drive to see its loops.') : !d ? h('p.muted', `This ${MEM} is damaged.`) : h('table.list', h('thead', h('tr', h('th', Up(TRK)), h('th', 'Length'), h('th', 'Measures'), h('th', 'Tempo'), h('th', ''))), h('tbody', upTo(F.TRACKS).map((t) => row(dr, d, t)))));
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { off?.(); Play.stop(); } };
}

// ---------------------------------------------------------------- the actions of the Memory and Setup pages, the demo drive, the simulator
async function withDrive(api) { if (!driveOf(api.g)) await chooseDrive(api.g); return !!driveOf(api.g); }
async function saveMemoryPage(api) {
  const data = api.data; if (!(await withDrive(api))) return;
  const r = await saveMemory(api.g, data, { form: api.form, confirm: api.confirm });
  if (r) api.toast(r.stale ? `${Up(MEM)} ${r.k + 1} is written. ${STALE}` : `${Up(MEM)} ${r.k + 1} is written and read back the same. Eject the drive to play it.`, r.stale ? 'warn' : 'good', r.stale ? 9000 : 5000);
}
async function saveSystemPage(api) {
  const data = api.data;
  if (!driveOf(api.g)) { if (await withDrive(api)) api.toast('The setup of the drive is on the page now. Make your changes, then save.', 'good', 5000); return; }
  if (await saveSystem(api.g, data, { confirm: api.confirm })) api.toast('The setup is written and read back the same.', 'good', 4000);
}
async function readSystemPage(api) { if (!driveOf(api.g)) { await chooseDrive(api.g); return; } openSystem(api.g); api.toast('The setup of the drive is on the page.', 'good', 2500); }
const demoFiles = () => { const out = U.demo(); DEMO_LOOPS.forEach(([hz, steps], t) => { out[`${F.wavFolder(0, t)}/${F.wavName(0, t)}`] = demoLoop(hz, steps, 11 + t); }); return Object.fromEntries(Object.entries(out).map(([p, x]) => [`ROLAND/${p}`, x])); };
const demoDrive = () => openFolder(memoryDir('Demo drive', demoFiles()));
const demoReady = new WeakMap();
const withDemo = (view) => (root, g) => {
  if (g.demo && !driveOf(g) && !demoReady.has(g)) demoReady.set(g, demoDrive().then((d) => { if (!driveOf(g)) setDrive(g, d); }).catch((err) => g.error(err, 'The demo drive')));
  return view(root, g);
};
/** A unit that takes program changes and, where it has one, tells its identity. */
function simulate(identity) { const st = { memory: 0 }; return { state: st, handle(b) { if (b[0] === 0xf0) return identity && b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, ...identity, 0xf7]] : []; if ((b[0] & 0xf0) === 0xc0 && b[1] < F.MEMORIES) st.memory = b[1]; return []; } }; }
return { driveOf, setDrive, USE, KEEP_LIMIT, openFolder, chooseDrive, openMemory, openSystem, STALE, loops, saveMemory, saveSystem, putBack, loopBytes, prepare, likelyMeasures, setLoop, removeLoop, drivePage, loopsPage, saveMemoryPage, saveSystemPage, readSystemPage, demoFiles, demoDrive, withDemo, simulate };
}
