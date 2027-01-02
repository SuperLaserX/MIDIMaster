// Electro-Harmonix 45000: its SD card (or a copy of it) in the editor: the 100 loops with their tracks as WAV files and their settings. New sounds are converted to what the unit
// takes, the five files of a loop keep the same length, every file written is read back and compared, and the last change can be put back.
import { h, clear, toast, shortNote, confirmDialog, formDialog, keepScroll, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { findFolder, memoryDir } from '../../core/sample/folder.js';
import { probe, readAudio, AUDIO_FILE } from '../../core/sample/file.js';
import { target, convert } from '../../core/sample/convert.js';
import * as Play from '../../core/sample/player.js';
import { objectApi } from '../generic/objects.js';
import { filesOf } from './roland-usb-files.js';
import { seconds } from './boss-rc-text.js';
import * as F from './electro-harmonix-45000-files.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), LOOPS = upTo(F.LOOPS), TRACKS = upTo(F.TRACKS), EVENT = 'ehx45000-card';
const KEEP_LIMIT = 256 * 1024 * 1024; // larger replaced files are not kept in memory
const WARN = { color: 'var(--bad)' }, goTo = (page) => { location.hash = `#/electro-harmonix-45000/${page}`; };
const cards = new WeakMap(), chosen = new WeakMap();
export const cardOf = (g) => cards.get(g) ?? null;
export function setCard(g, card) { cards.set(g, card); g.emit?.(EVENT); }
const need = (g) => { const c = cardOf(g); if (!c) throw new Error('Open the card first (Card page).'); return c; };
const title = (k) => `Loop ${F.pad(k)}`;

// ---------------------------------------------------------------- reading
/** One loop: { files: [null or { name, handle, size, head, problem, frames }], data, known, frames, problem } or null where nothing of it is there. */
async function readLoop(dir) {
  const files = TRACKS.map(() => null); let text = null, any = false;
  for await (const [n, x] of dir.entries()) {
    if (x.kind !== 'file') continue; if (n.toUpperCase() === F.TEXT) { text = new Uint8Array(await (await x.getFile()).slice(0, 512).arrayBuffer()); continue; }
    const t = TRACKS.find((i) => F.fileName(i) === n.toUpperCase()); if (t === undefined) continue;
    const f = await x.getFile(), head = F.wavHead(new Uint8Array(await f.slice(0, 32760).arrayBuffer())), problem = F.problemOf(head, t); any = true;
    files[t] = { name: n, handle: x, size: f.size, head, problem, frames: problem ? 0 : F.framesOf(head, f.size, t) };
  }
  if (!any) return null;
  const bad = TRACKS.filter((t) => !files[t] || files[t].problem), frames = bad.length ? 0 : F.loopFrames(files.map((f) => f.frames));
  const problem = bad.length ? `${F.trackName(bad[0])}: ${files[bad[0]]?.problem ?? 'missing'}${bad.length > 1 ? `, and ${bad.length - 1} more` : ''}` : frames < F.MIN_FRAMES ? 'shorter than 0.5 s' : '';
  return { files, ...F.readText(text ?? new Uint8Array(0)), frames, problem };
}
async function scan(root, only = null, list = LOOPS.map(() => null)) {
  const out = [...list]; if (only) for (const k of only) out[k] = null;
  for await (const [n, x] of root.entries()) { const m = /^LOOP(\d\d)$/i.exec(n), k = m ? Number(m[1]) : -1; if (x.kind === 'directory' && k >= 0 && (!only || only.has(k))) out[k] = await readLoop(x); }
  return out;
}
export async function openFolder(picked, { confirm = confirmDialog } = {}) {
  if (/^LOOP\d\d$/i.test(picked.name)) throw new Error('This is the folder of one loop. Select the card itself, or the folder that holds LOOP00 to LOOP99.');
  const root = await findFolder(picked, []); let any = false; for await (const [n, x] of root.entries()) if (x.kind === 'directory' && /^LOOP\d\d$/i.test(n)) { any = true; break; }
  if (!any && !(await confirm('No loops here', `There are no loops of a 45000 in "${picked.name || 'this folder'}". Use it as an empty card?`, 'Use it'))) return null;
  return { root, io: filesOf(root), label: picked.name || 'SD card', list: await scan(root), open: null, before: null };
}
async function chooseCard(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app.');
  let picked; try { picked = await window.showDirectoryPicker({ mode: 'readwrite', id: 'ehx45000' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the card'); try { const card = await openFolder(picked); if (card) { Play.stop(); setCard(g, card); } return card; } finally { g.setBusy?.(0); }
}
export function openLoop(g, k) { const c = need(g), x = c.list[k]; if (!x) throw new Error(`${title(k)} is empty.`); c.open = k; g.setObjectData('loop', Uint8Array.from(x.data)); g.emit?.(EVENT); }
async function bytesOf(c, k, t) { const f = c.list[k]?.files[t]; if (!f) throw new Error(`${title(k)} has no ${F.trackName(t).toLowerCase()}.`); return new Uint8Array(await (await f.handle.getFile()).arrayBuffer()); }
export const trackBytes = (g, k, t) => bytesOf(need(g), k, t);

// ---------------------------------------------------------------- writing
async function child(dir, name, kind) { for await (const [n, x] of dir.entries()) if (x.kind === kind && n.toUpperCase() === name) return x; return null; }
async function remove(root, k, name) { const d = await child(root, F.folder(k), 'directory'), f = d && await child(d, name, 'file'); if (!f) return; await d.removeEntry(f.name); if (await child(d, name, 'file')) throw new Error(`${name} is still on the card.`); }
/** Writes files of loops ([{ k, name, bytes (null: delete) }]). */
async function store(g, files) {
  const c = need(g);
  try { for (const f of files) { if (f.bytes) await c.io.write(`${F.folder(f.k)}/${f.name}`, f.bytes); else await remove(c.root, f.k, f.name); } } finally { c.list = await scan(c.root, new Set(files.map((f) => f.k)), c.list); g.emit?.(EVENT); }
}
/** Writes files and keeps those they replace for Put back. */
async function commit(g, what, files) {
  const c = need(g), old = []; let size = 0; c.before = null;
  for (const f of files) size += c.list[f.k]?.files.find((x) => x?.name.toUpperCase() === f.name)?.size ?? 0;
  if (size <= KEEP_LIMIT) { for (const f of files) old.push({ k: f.k, name: f.name, bytes: await c.io.read(`${F.folder(f.k)}/${f.name}`) }); c.before = { what, files: old }; }
  await store(g, files);
}
export async function putBack(g) { const c = need(g), b = c.before; if (!b) return null; await store(g, b.files); c.before = null; refreshPage(g, b.files.map((f) => f.k)); return b.what; }
/** The open page takes the settings of its loop again after a change on the card. */
function refreshPage(g, ks) { const c = need(g), x = c.open !== null && ks.includes(c.open) ? c.list[c.open] : null; if (x && g.objectData?.loop) g.setObjectData('loop', Uint8Array.from(x.data)); }
const isLarge = (c, k) => (c.list[k]?.files ?? []).reduce((n, f) => n + (f?.size ?? 0), 0) > KEEP_LIMIT;

/** The settings of the page as the loop k: its tracks stay. */
export async function saveLoop(g, k, d) { const c = need(g); if (!c.list[k]) throw new Error(`${title(k)} has no tracks: add a sound on the Tracks page first.`); await commit(g, `The settings of ${title(k)}`, [{ k, name: F.TEXT, bytes: F.writeText(d) }]); c.open = k; refreshPage(g, [k]); g.emit?.(EVENT); }

/** A sound file as the unit takes it on track t: 16-bit, 44.1 kHz, mono (the mix down: stereo). -> { samples, frames } */
export async function prepare(file, t) {
  const info = await probe(new Blob([file.bytes])); if (info.problem) throw new Error(`${file.name}: ${info.problem}`);
  const a = readAudio(file.bytes), n = F.channelsOf(t), use = { rates: { min: F.RATE, max: F.RATE }, choices: [F.RATE], bits: [16], float: false, channels: n, plain: true, even: true };
  const channels = n === 2 && a.channels.length === 1 ? [a.channels[0], a.channels[0]] : a.channels, out = await convert({ ...a, channels }, { ...target({ ...info, channels: channels.length }, use), channels: n });
  const samples = F.samplesOf(out, t); return { samples, frames: samples.length / (2 * n) };
}
/** All five files of a loop, so many frames long. sounds: samples by track; a track without one is silent. */
const loopFiles = (k, frames, sounds) => TRACKS.map((t) => ({ k, name: F.fileName(t), bytes: F.wavOf(sounds[t] ?? new Uint8Array(0), t, frames) }));
const NONE = new Uint8Array(0);
/** Puts a sound (null: silence) on a track. frames: the new length of the loop, when it changes: then all tracks are written. */
export async function setTrack(g, k, t, samples, frames = 0) {
  const c = need(g), x = c.list[k]; if (!x || x.problem) throw new Error(`${title(k)} has problems: repair it first.`);
  const n = frames ? Math.max(F.MIN_FRAMES, frames + (frames & 1)) : x.frames, sounds = TRACKS.map(() => null);
  if (n !== x.frames) { for (const i of TRACKS) if (i !== t) sounds[i] = F.samplesOf(await bytesOf(c, k, i), i); sounds[t] = samples ?? NONE; await commit(g, title(k), loopFiles(k, n, sounds)); } else await commit(g, `${title(k)}, ${F.trackName(t).toLowerCase()}`, [{ k, name: F.fileName(t), bytes: F.wavOf(samples ?? NONE, t, n) }]);
}
/** A new loop from one sound: the other tracks are silent. tempo: 1/100000 BPM. */
export async function newLoop(g, k, t, { samples, frames }, tempo) { const c = need(g); await commit(g, title(k), [...loopFiles(k, Math.max(F.MIN_FRAMES, frames + (frames & 1)), { [t]: samples }), { k, name: F.TEXT, bytes: F.writeText(F.makeData(tempo)) }]); c.open ??= k; if (c.open === k) g.setObjectData('loop', Uint8Array.from(c.list[k].data)); }
export async function removeLoop(g, k) { const c = need(g); await commit(g, title(k), [...TRACKS.map(F.fileName), F.TEXT].map((name) => ({ k, name, bytes: null }))); if (c.open === k) c.open = null; }
export async function copyLoop(g, from, to) { const c = need(g), files = []; for (const t of TRACKS) files.push({ k: to, name: F.fileName(t), bytes: await bytesOf(c, from, t) }); files.push({ k: to, name: F.TEXT, bytes: F.writeText(c.list[from].data) }); await commit(g, title(to), files); refreshPage(g, [to]); }
/** Makes a loop that the unit refuses playable: converts its sounds, and puts silence where there is none. */
export async function repairLoop(g, k) {
  const c = need(g), x = c.list[k], sounds = TRACKS.map(() => null), lost = []; let frames = 0;
  for (const t of TRACKS) { if (!x.files[t]) continue; try { const p = await prepare({ name: F.fileName(t), bytes: await bytesOf(c, k, t) }, t); sounds[t] = p.samples; frames = Math.max(frames, p.frames); } catch { lost.push(t); } }
  if (!frames) throw new Error(`No file of ${title(k)} can be read.`);
  const note = lost.length ? ` ${lost.map(F.trackName).join(', ')}: not readable, now silent.` : ''; await commit(g, title(k), [...loopFiles(k, Math.max(F.MIN_FRAMES, frames + (frames & 1)), sounds), ...(x.known ? [] : [{ k, name: F.TEXT, bytes: F.writeText(x.data) }])]); refreshPage(g, [k]); return note;
}

// ---------------------------------------------------------------- the pages
const guarded = (g) => (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError' && !err?.cancelled) g.error(err, what); } };
const busy = async (g, text, fn) => { g.setBusy?.(1, text); try { return await fn(); } finally { g.setBusy?.(0); } };
const openButton = (g, guard) => h('button.btn.small.primary', { title: 'The SD card of the 45000, or a copy of it on this computer', onclick: guard('Open the card', () => chooseCard(g)) }, cardOf(g) ? 'Open another card...' : 'Open the card...');
const backButton = (g, guard) => h('button.btn.small', { disabled: !cardOf(g)?.before, title: 'What the last change replaced', onclick: guard('Put back', async () => { Play.stop(); const t = await busy(g, 'Writing the card', () => putBack(g)); if (t) toast(`${t}: as before.`, 'good', 3000); }) }, 'Put back');
const HOW = 'Put the SD card in the computer, or connect the 45000 by USB. When you are done, eject the card on the computer and disconnect the USB cable.';
export function cardPage(root, g, def) {
  const loop = def.objects.find((o) => o.key === 'loop'), top = h('div.obj-top.groove-top'), box = h('div.table-wrap.kit-wrap'), guard = guarded(g); root.append(top, box);
  const copy = guard('Copy the loop', async (k) => {
    const c = need(g), r = await formDialog(`Copy ${title(k)}`, [{ key: 'to', label: 'To', type: 'select', value: String(LOOPS.find((i) => !c.list[i]) ?? k), options: LOOPS.filter((i) => i !== k).map((i) => ({ value: String(i), label: `${title(i)}${c.list[i] ? ' (in use)' : ''}` })) }], 'Copy'); if (!r) return; const to = Number(r.to);
    if (c.list[to] && !(await confirmDialog('Replace the loop', `Replace ${title(to)}?${isLarge(c, to) ? ' It is too large to put back afterwards.' : ''}`, 'Replace', true))) return;
    await busy(g, 'Copying the loop', () => copyLoop(g, k, to)); toast(`${title(to)} is a copy of ${title(k)} now.`, 'good', 3000);
  });
  const drop = guard('Remove the loop', async (k) => { const c = need(g); if (!(await confirmDialog('Remove the loop', `Remove ${title(k)} with all its tracks from the card?${isLarge(c, k) ? ' It is too large to put back afterwards.' : ''}`, 'Remove', true))) return; Play.stop(); await busy(g, 'Removing the loop', () => removeLoop(g, k)); toast(`${title(k)} is removed.`, 'good', 3000); });
  const repair = guard('Repair the loop', async (k) => { const c = need(g); if (!(await confirmDialog('Repair the loop', `Convert the sounds of ${title(k)} to what the 45000 takes, and put silence where a track is missing?${isLarge(c, k) ? ' The old files are too large to put back afterwards.' : ''}`, 'Repair'))) return; const t = await busy(g, 'Writing the loop', () => repairLoop(g, k)); toast(`${title(k)} is ready for the 45000.${t}`, t ? 'warn' : 'good', t ? 8000 : 3000); });
  const show = (k) => { chosen.set(g, k); goTo('ehx45000-tracks'); };
  function row(c, k) {
    const x = c?.list[k]; return h('tr', h('td', title(k)), h('td', x ? (x.problem ? h('span', { style: WARN, title: 'The 45000 does not load this loop' }, x.problem) : seconds(x.frames)) : ''), h('td', x ? (x.known ? F.tempoText(F.getTempo(x.data), 2) : h('span.muted', { title: 'TEMPO.TXT gives no tempo' }, 'None')) : ''),
      h('td', x ? [h('button.btn.small', { onclick: guard('Open the settings', () => { openLoop(g, k); goTo('loop'); }) }, 'Settings'), ' ', h('button.btn.small', { onclick: () => show(k) }, 'Tracks'), ' ', x.problem ? h('button.btn.small', { onclick: () => repair(k) }, 'Repair...') : h('button.btn.small', { onclick: () => copy(k) }, 'Copy...'), ' ', h('button.btn.small', { onclick: () => drop(k) }, 'Remove...')] : c ? h('button.btn.small', { title: 'Make this loop from a sound file', onclick: () => show(k) }, 'New...') : ''),
      h('td', h('button.btn.small', { disabled: !g.connected, title: `Program change ${k + 1}`, onclick: () => objectApi(g, loop).send([[0xc0 | g.channel, k]]) }, 'Select on the unit')));
  }
  function render() {
    const c = cardOf(g), used = c?.list.filter(Boolean) ?? [], bad = used.filter((x) => x.problem).length;
    clear(top).append(h('h1', 'Card'), openButton(g, guard), backButton(g, guard), shortNote(HOW), h('span.muted.small', c ? `${c.label}: ${used.length} loop${used.length === 1 ? '' : 's'}${bad ? `, ${bad} not playable` : ''}` : 'No card open.'));
    keepScroll(box, () => clear(box).append(h('table.list', h('thead', h('tr', h('th', 'Loop'), h('th', 'Length'), h('th', { title: 'The tempo it was recorded with, in BPM' }, 'Tempo'), h('th', 'On the card'), h('th', { title: 'Over MIDI' }, 'On the 45000'))), h('tbody', LOOPS.map((k) => row(c, k))))));
  }
  const off = g.on(EVENT, render); render(); return { destroy() { off?.(); } };
}
export function tracksPage(root, g) {
  const guard = guarded(g), top = h('div.obj-top.groove-top'), box = h('div.table-wrap'), at = () => chosen.get(g) ?? cardOf(g)?.open ?? 0; root.append(top, box);
  const name = (t) => `${safeFileName(`${title(at())} ${F.trackName(t)}`)}.wav`, keyOf = (t) => `ehx45000-${at()}-${t}`;
  const play = guard('Play the track', async (t) => { if (Play.playing(keyOf(t))) { Play.stop(); return; } await Play.play(readAudio(await trackBytes(g, at(), t)), { loop: true, key: keyOf(t), onEnd: render }); render(); });
  const save = guard('Save the track', async (t) => downloadBlob(await trackBytes(g, at(), t), name(t), 'audio/wav'));
  const add = guard('Add a sound', async (t) => {
    const [f] = (await pickFiles('.wav,.aif,.aiff')).filter((x) => AUDIO_FILE.test(x.name)); if (!f) return; const c = need(g), k = at(), x = c.list[k], ready = await busy(g, 'Converting the sound', async () => prepare({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, t));
    const text = `${f.name}: ${seconds(ready.frames)}.${ready.frames < F.MIN_FRAMES ? ' Silence is added: a loop has at least 0.5 s.' : ''}`;
    if (!x) {
      const n = Math.max(F.MIN_FRAMES, ready.frames), list = F.beatsList(n), r = await formDialog(`New ${title(k).toLowerCase()}`, [{ key: 'n', label: 'Beats in the loop', type: 'select', value: String(list.length ? F.likelyBeats(n) : 0), options: [{ value: '0', label: 'Not known (tempo 120)' }, ...list.map((b) => ({ value: String(b), label: `${b} (tempo ${F.tempoText(F.beatsTempo(n, b), 2)})` }))] }], 'Make the loop', `${text} The other tracks are silent.`); if (!r) return;
      await busy(g, 'Writing the loop', () => newLoop(g, k, t, ready, Number(r.n) ? F.beatsTempo(n, Number(r.n)) : 12000000)); toast(`${title(k)} is on the card.`, 'good', 3000); return;
    }
    const same = Math.abs(ready.frames - x.frames) < 2, r = same ? (await confirmDialog('Replace the track', `${text} Replace ${F.trackName(t).toLowerCase()} of ${title(k)}?`, 'Replace') ? { len: 'keep' } : null)
      : await formDialog(`${F.trackName(t)} of ${title(k).toLowerCase()}`, [{ key: 'len', label: 'Length of the loop', type: 'select', value: 'keep', options: [{ value: 'keep', label: `Keep ${seconds(x.frames)}: ${ready.frames > x.frames ? 'cut the sound' : 'add silence to the sound'}` }, { value: 'file', label: `Change to ${seconds(Math.max(F.MIN_FRAMES, ready.frames))}: ${ready.frames > x.frames ? 'add silence to the other tracks' : 'cut the other tracks'}` }] }], 'Replace', `${text} It replaces what is on this track.`); if (!r) return;
    Play.stop(); await busy(g, 'Writing the track', () => setTrack(g, k, t, ready.samples, r.len === 'file' ? ready.frames : 0)); toast('The track is on the card.', 'good', 3000);
  });
  const silence = guard('Clear the track', async (t) => { const k = at(); if (!(await confirmDialog('Clear the track', `Replace ${F.trackName(t).toLowerCase()} of ${title(k)} with silence?`, 'Clear', true))) return; Play.stop(); await busy(g, 'Writing the track', () => setTrack(g, k, t, null)); toast('The track is silent now.', 'good', 3000); });
  function row(x, t) {
    const f = x?.files[t], wrong = !!x?.problem; return h('tr', h('td', F.trackName(t)), h('td', f ? (f.problem ? h('span', { style: WARN }, f.problem) : seconds(f.frames)) : x ? h('span', { style: WARN }, 'missing') : h('span.muted', 'Empty')),
      h('td', f && !f.problem ? [h('button.btn.small', { title: 'Play or stop, on this computer', onclick: () => play(t) }, Play.playing(keyOf(t)) ? 'Stop' : 'Play'), ' '] : null, f ? [h('button.btn.small', { title: 'On this computer', onclick: () => save(t) }, 'Save as WAV'), ' '] : null, h('button.btn.small', { disabled: wrong, title: 'A WAV or AIFF file', onclick: () => add(t) }, x ? 'Replace...' : 'New loop from a sound...'), f ? [' ', h('button.btn.small', { disabled: wrong, onclick: () => silence(t) }, 'Clear...')] : null));
  }
  function render() {
    const c = cardOf(g), k = at(), x = c?.list[k];
    clear(top).append(h('h1', 'Tracks'), openButton(g, guard), backButton(g, guard), ...(c ? [h('label.row', 'Loop', h('select', { 'aria-label': 'Loop', onchange: (e) => { Play.stop(); chosen.set(g, Number(e.target.value)); render(); } }, LOOPS.map((i) => h('option', { value: i, selected: i === k }, `${F.pad(i)}${c.list[i] ? c.list[i].problem ? ' (not playable)' : ` (${seconds(c.list[i].frames)})` : ''}`))))] : []),
      shortNote('The tracks of a loop have the same length. New sounds become 16-bit, 44.1 kHz WAV files: mono, the mix down stereo.'));
    clear(box).append(!c ? h('p.muted', 'Open the card to see its loops.') : h('div', x?.problem ? h('p', { style: WARN }, 'The 45000 does not load this loop. Repair it on the Card page.') : null, h('table.list', h('thead', h('tr', h('th', 'Track'), h('th', 'Length'), h('th', ''))), h('tbody', TRACKS.map((t) => row(x, t))))));
  }
  const off = g.on(EVENT, render); render(); return { destroy() { off?.(); Play.stop(); } };
}

// ---------------------------------------------------------------- the actions of the Loop page
export async function readPage(api) { const c = cardOf(api.g) ?? await chooseCard(api.g); if (!c) return; const k = c.open ?? LOOPS.find((i) => c.list[i]); if (k === undefined) throw new Error('The card holds no loops.'); openLoop(api.g, k); api.toast(`The settings of ${title(k)} are on the page.`, 'good', 2500); }
export async function savePage(api) {
  const d = Uint8Array.from(api.data), c = cardOf(api.g) ?? await chooseCard(api.g); if (!c) return; const used = LOOPS.filter((k) => c.list[k]); if (!used.length) throw new Error('The card holds no loops.');
  const r = await api.form('Save to the card', [{ key: 'k', label: 'Loop', type: 'select', value: String(c.open ?? used[0]), options: used.map((k) => ({ value: String(k), label: title(k) })) }], 'Save', 'The tracks stay as they are.'); if (!r) return;
  await saveLoop(api.g, Number(r.k), d); api.toast(`The settings of ${title(Number(r.k))} are written and read back the same.`, 'good', 3500);
}
export const nowOpen = (g) => { const c = g && cardOf(g); return c && c.open !== null ? title(c.open) : ''; };

// ---------------------------------------------------------------- demo card
function demoSound(t, frames) { // a short pattern for each track, at 120 BPM
  const ch = F.channelsOf(t), b = new Uint8Array(2 * ch * frames), v = new DataView(b.buffer), step = 11025, hz = [110, 220, 330, 0, 440][t], steps = [0b0001000100010001, 0b0100100101001001, 0b1000001000100010, 0b0101010101010101, 0b0000000100000001][t]; let r = 7 + t;
  for (let i = 0; i < frames; i++) { if (!(steps >> (Math.floor(i / step) % 16) & 1)) continue; r = (r * 48271) % 2147483647; const s = Math.round(9000 * Math.exp((-5 * (i % step)) / step) * (hz ? Math.sin((2 * Math.PI * hz * i) / F.RATE) : r / 1073741823.5 - 1)); for (let c = 0; c < ch; c++) v.setInt16(2 * (ch * i + c), c ? Math.round(s * 0.6) : s, true); }
  return b;
}
export function demoFiles() {
  const out = {}, n = 176400, add = (k, sounds, d) => { for (const t of TRACKS) out[`${F.folder(k)}/${F.fileName(t)}`] = F.wavOf(sounds.includes(t) ? demoSound(t, n) : NONE, t, n); out[`${F.folder(k)}/${F.TEXT}`] = F.writeText(d); };
  add(0, [0, 1, 2, 3], F.makeData()); const slow = F.makeData(9600000); slow[F.O.pot] = 32; slow[F.O.octave] = 1; add(1, [0, 2, 4], slow); return out;
}
export const demoCard = () => openFolder(memoryDir('Demo card', demoFiles()));
const ready = new WeakSet();
export const withDemo = (view) => (root, g, ...a) => { if (g.demo && !cardOf(g) && !ready.has(g)) { ready.add(g); demoCard().then((c) => { if (!cardOf(g)) { setCard(g, c); openLoop(g, 0); } }).catch((err) => g.error(err, 'The demo card')); } return view(root, g, ...a); };
