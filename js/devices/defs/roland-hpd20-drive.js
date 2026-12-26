// Roland HPD-20: its USB memory (roland-td-drive.js) and the page of the user instruments, which live in a backup made "With User Inst": as WAV files both ways.
import { h, clear, toast, shortNote, confirmDialog, keepScroll, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { probe, readAudio, wavBytes, timeText, AUDIO_FILE } from '../../core/sample/file.js';
import { convertFile, sampleName } from '../../core/sample/convert.js';
import * as Play from '../../core/sample/player.js';
import { tdDrive } from './roland-td-drive.js';
import * as F from './roland-hpd20-files.js';
import * as P from './roland-hpd20-params.js';

const T = tdDrive(F), { EVENT, driveOf, replace, goodBackups, chooseDrive } = T;
export const { setDrive, openFolder, placeText, readKit, openKit, openSetup, places, saveKit, saveSetup, putBack, drivePage, selectMsgs } = T;
export { driveOf, chooseDrive };
const three = (n) => String(n + 1).padStart(3, '0');
/** What the HPD-20 plays: 16-bit, 44.1 kHz, mono or stereo (its own import refuses anything else). */
export const USE = { rates: { min: F.RATE, max: F.RATE }, choices: [F.RATE], bits: [16], float: false, channels: 2, plain: true, even: true };

// ---------------------------------------------------------------- names for the lists of the Kit and Setup pages: from the backup in use
const used = new WeakMap(), last = new WeakMap(), followed = new WeakSet();
/** The backup whose user instruments the pages name: the chosen one, else the first with some. */
export function backupOf(g) { const dr = driveOf(g); if (!dr) return null; const n = used.get(g), good = goodBackups(dr); return good.includes(n) ? n : good.find((x) => dr.backups.get(x).waves) ?? good[0] ?? null; }
function names(g) {
  const n = backupOf(g), x = n == null ? null : driveOf(g).backups.get(n);
  P.setUsers(x?.waves ? new Map(F.wavesIn(x.waves).map((w) => [w.n, w.name])) : null); P.setKits(x ? F.upTo(F.M.kits).map((k) => F.kitName(F.kitIn(x, k))) : null);
}
export function useBackup(g, n) { used.set(g, n); names(g); g.emit?.(EVENT); }
/** Keeps the names with the files: the backup whose kit or setup was opened last. */
export function follow(g) {
  if (followed.has(g)) return; followed.add(g);
  const now = () => { const dr = driveOf(g), was = last.get(g) ?? {}; if (dr) { if (dr.open !== was.open && dr.open?.kind === 'backup') used.set(g, dr.open.n); else if (dr.setup !== was.setup && dr.setup != null) used.set(g, dr.setup); last.set(g, { open: dr.open, setup: dr.setup }); } names(g); };
  now(); g.on?.(EVENT, now);
}

// ---------------------------------------------------------------- the user instruments of a backup
const backup = (g, n) => { const x = driveOf(g)?.backups.get(n); if (!x) throw new Error('Open a backup first.'); return x; };
const write = (g, n, waves, what) => replace(g, 'backup', n, { ...backup(g, n), waves: waves.blocks.size ? waves : null }, what);
const pcm = (s) => Int16Array.from(s, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
/** New user instruments in backup n from files [{ name, bytes }], at the first free numbers. -> { added: [numbers], bad: [texts] } */
export async function addWaves(g, n, files, { mono = '', loop = false, say = () => true } = {}) {
  let w = backup(g, n).waves ?? F.emptyWaves(), next = 0; const added = [], bad = [];
  for (const [i, f] of files.entries()) {
    if (!say(`${i + 1} of ${files.length}: ${f.name}`)) break;
    const info = await probe(new Blob([f.bytes])); if (info.problem) { bad.push(`${f.name}: ${info.problem}`); continue; }
    while (next < F.USERS && F.waveOf(w, next)) next++;
    if (next >= F.USERS) { bad.push(`${f.name}: the HPD-20 holds ${F.USERS} user instruments`); break; }
    try { const sound = readAudio((await convertFile(f.bytes, info, USE, { mono })).bytes); w = F.addWave(w, next, { name: sampleName(f.name, { length: F.WAVE_NAME, chars: (c) => c >= 32 && c < 127 }), channels: sound.channels.map(pcm), loop }); added.push(next); } catch (err) { bad.push(`${f.name}: ${err.message}`); }
  }
  if (added.length) await write(g, n, w, `The user instruments of backup ${three(n)}`);
  return { added, bad };
}
export const removeWaves = (g, n, list) => write(g, n, list.reduce((w, x) => F.removeWave(w, x), backup(g, n).waves), `The user instruments of backup ${three(n)}`);
export const saveWave = (g, n, x, change) => write(g, n, F.changeWave(backup(g, n).waves, x, change), `The user instruments of backup ${three(n)}`);
/** A user instrument as a WAV file: the same samples. */
export function wavOf(w, n) { const s = F.soundOf(w, n); return wavBytes({ channels: s.map((c) => Float32Array.from(c, (v) => v / 32768)), rate: F.RATE, bits: 16, dither: false }); }
/** The kits of a backup that use a user instrument: [kit names]. */
export function usersOf(x, n) { return F.upTo(F.M.kits).filter((k) => { const d = F.kitIn(x, k); return F.upTo(F.PADS).some((p) => [0, 1].some((l) => F.instOf(d, p, l) === F.USER + n)); }).map((k) => `${three(k)} ${F.kitName(F.kitIn(x, k))}`); }

// ---------------------------------------------------------------- the page
const views = new WeakMap(), viewOf = (g) => { if (!views.has(g)) views.set(g, { q: '', mono: '', loop: false, sel: null }); return views.get(g); };
export function wavesPage(root, g) {
  const st = viewOf(g), guard = (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError') g.error(err, what); } };
  const top = h('div.obj-top.groove-top'), bar = h('div.row', { style: 'align-items: flex-end' }), card = h('div.card.wide'), box = h('div.table-wrap.kit-wrap'), count = h('span.small.muted');
  const find = h('input', { type: 'search', placeholder: 'Search', value: st.q, 'aria-label': 'Search the user instruments', oninput: () => { st.q = find.value; list(); } });
  root.append(top, bar, card, box);
  const busy = async (text, fn) => { g.setBusy?.(1, text); try { return await fn(); } finally { g.setBusy?.(0); } };
  const waves = () => { const n = backupOf(g); return n == null ? null : driveOf(g).backups.get(n).waves; }, key = (n) => `hpd20-${n}`;
  const play = guard('Play the user instrument', async (n) => { if (Play.playing(key(n))) Play.stop(); else await Play.play(readAudio(wavOf(waves(), n)), { key: key(n), onEnd: () => list() }); list(); });
  const save = guard('Save as WAV', async (n) => { downloadBlob(wavOf(waves(), n), `${safeFileName(F.waveOf(waves(), n).name || three(n))}.wav`, 'audio/wav'); });
  const add = guard('Add user instruments', async () => {
    const files = [...(await pickFiles('.wav,.aif,.aiff', true) ?? [])].filter((f) => AUDIO_FILE.test(f.name)), n = backupOf(g); if (!files.length || n == null) return;
    const r = await busy('Adding user instruments', async () => addWaves(g, n, await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))), { mono: st.mono, loop: st.loop, say: (t) => { g.setBusy?.(1, `Adding: ${t}`); return true; } }));
    if (r.added.length) { st.q = find.value = ''; list(); toast(`${r.added.length} user instrument(s) added.`, 'good', 3000); }
    if (r.bad.length) toast(`Left out: ${r.bad.slice(0, 5).join('; ')}`, 'warn', 9000);
  });
  const remove = guard('Delete the user instrument', async (n) => {
    const b = backupOf(g), x = driveOf(g).backups.get(b), kits = usersOf(x, n), name = `${three(n)} ${F.waveOf(x.waves, n).name}`;
    if (await confirmDialog('Delete the user instrument', `Delete ${name} from backup ${three(b)}?${kits.length ? ` These kits use it and stay silent there: ${kits.slice(0, 5).join(', ')}${kits.length > 5 ? ` and ${kits.length - 5} more` : ''}.` : ''}`, 'Delete')) { if (st.sel === n) st.sel = null; await busy('Writing the backup', () => removeWaves(g, b, [n])); }
  });
  function edit() {
    const w = st.sel == null ? null : F.waveOf(waves(), st.sel); clear(card); card.hidden = !w; if (!w) return;
    const name = h('input.name-input', { type: 'text', value: w.name, maxLength: F.WAVE_NAME, size: F.WAVE_NAME + 1, title: `${F.WAVE_NAME} characters: letters, digits and signs`, oninput: () => { name.value = [...name.value].filter((c) => c >= ' ' && c <= '~').join(''); } }), loop = h('input', { type: 'checkbox', checked: w.loop });
    card.append(h('div.row', h('b', `User ${three(w.n)}`), h('label.row', 'Name', name), h('label.row', { title: 'Starts again at the end while the pad sounds (Trigger mode GATE or ALT)' }, loop, 'Loop'),
      h('button.btn.small.primary', { onclick: guard('Save the name and loop', async () => { await busy('Writing the backup', () => saveWave(g, backupOf(g), w.n, { name: name.value, loop: loop.checked })); toast('The backup is written and read back the same.', 'good', 2500); }) }, 'Save to USB memory')));
  }
  function list() {
    const w = waves(), q = st.q.trim().toLowerCase(), all = F.wavesIn(w), shown = all.filter((x) => !q || `${three(x.n)} ${x.name}`.toLowerCase().includes(q));
    count.textContent = w ? `${all.length} of ${F.USERS}, ${(F.freeBlocks(w) / 8).toFixed(1)} of 64 MB free` : '';
    keepScroll(box, () => clear(box).append(shown.length ? h('table.list', h('thead', h('tr', h('th', ''), h('th', 'User instrument'), h('th', 'Length'), h('th', ''), h('th', ''))),
      h('tbody', shown.map((x) => h('tr', { class: x.n === st.sel ? 'sel' : '' }, h('td', { style: 'width: 5em' }, h('button.btn.small', { title: 'Play or stop, on this computer', onclick: () => play(x.n) }, Play.playing(key(x.n)) ? 'Stop' : 'Play')),
        h('td', `${three(x.n)} ${x.name}`), h('td', timeText(x.frames / F.RATE)), h('td', `${x.stereo ? 'Stereo' : 'Mono'}${x.loop ? ', loop' : ''}`),
        h('td', h('button.btn.small', { onclick: () => { st.sel = x.n; list(); edit(); } }, 'Edit'), ' ', h('button.btn.small', { title: 'As a WAV file on this computer', onclick: () => save(x.n) }, 'Save as WAV'), ' ', h('button.btn.small', { onclick: () => remove(x.n) }, 'Delete')))))) : h('p.muted', !driveOf(g) ? 'Open the USB memory to see them.' : backupOf(g) == null ? 'No backup here. Make one on the HPD-20: USB MEMORY, SAVE BACKUP, With User Inst ON.' : w && all.length ? 'Nothing found.' : 'This backup has no user instruments yet.')));
  }
  function render() {
    const dr = driveOf(g), now = backupOf(g), pick = h('select', { 'aria-label': 'Backup', onchange: () => { st.sel = null; Play.stop(); useBackup(g, Number(pick.value)); } }, (dr ? goodBackups(dr) : []).map((n) => h('option', { value: n, selected: n === now }, `Backup ${three(n)}${dr.backups.get(n).waves ? '' : ' (none)'}`)));
    clear(top).append(h('h1', 'User instruments'), h('button.btn.small.primary', { title: 'The USB memory of the HPD-20, or a copy of it on this computer', onclick: guard('Open the USB memory', () => chooseDrive(g, F.M)) }, dr ? 'Open another one...' : 'Open the USB memory...'),
      h('button.btn.small', { disabled: !dr?.before, title: 'The file the last save replaced', onclick: guard('Put back', async () => { const t = await putBack(g); if (t) toast(`${t} is as it was before.`, 'good', 3000); }) }, 'Put back'),
      shortNote('They are part of a backup. Load it on the HPD-20 with With User Inst ON. On the HPD-20: USB MEMORY, SAVE BACKUP and LOAD BACKUP. A backup replaces everything in the unit. New sounds become 16-bit, 44.1 kHz.'));
    clear(bar); if (dr) bar.append(h('label.field', h('span', 'In'), pick), h('button.btn.small', { disabled: now == null, title: 'WAV or AIFF files, at the next free numbers', onclick: add }, 'Add sounds...'),
      h('label.field', { title: 'What becomes of stereo files' }, h('span', 'Stereo files'), h('select', { onchange: (e) => { st.mono = e.target.value; } }, [['', 'stay stereo'], ['mix', 'to mono'], ['left', 'left only'], ['right', 'right only']].map(([v, t]) => h('option', { value: v, selected: v === st.mono }, t)))),
      h('label.row', { title: 'New sounds start again at their end' }, h('input', { type: 'checkbox', checked: st.loop, onchange: (e) => { st.loop = e.target.checked; } }), 'Loop'), find, count);
    list(); edit();
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { off?.(); Play.stop(); } };
}
