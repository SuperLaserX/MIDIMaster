// Roland SPD-SX: its USB drive (USB MODE "WAVE MGR", or a copy of it) in the editor: kits, setup and waves in the folder Roland/SPD-SX, the Drive page and the
// Waves page. Waves go both ways as WAV files; new ones are converted to what the unit takes. Every file written is read back and compared.
import { h, clear, toast, shortNote, confirmDialog, formDialog, keepScroll, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { findFolder } from '../../core/sample/folder.js';
import { probe, readAudio, formatText, timeText, AUDIO_FILE } from '../../core/sample/file.js';
import { target, convertFile, sampleName } from '../../core/sample/convert.js';
import * as Play from '../../core/sample/player.js';
import { objectApi } from '../generic/objects.js';
import * as F from './roland-spdsx-files.js';
import * as P from './roland-spdsx-params.js';

const drives = new WeakMap(), EVENT = 'spdsx-drive', low = (s) => s.toLowerCase();
export const driveOf = (g) => drives.get(g) ?? null;
const tell = (g) => { const dr = driveOf(g); P.setWaves(dr?.waves, dr?.order, dr?.tags); P.setKits(dr?.kits); g.emit?.(EVENT); g.emit?.('names', 'kit'); g.emit?.('names', 'system'); };
export const setDrive = (g, drive) => { drives.set(g, drive); tell(g); };
/** What the SPD-SX plays: 16-bit, 44.1 kHz, mono or stereo WAV (its own import refuses anything else). */
export const USE = { rates: { min: 44100, max: 44100 }, choices: [44100], bits: [16], float: false, channels: 2, plain: true, even: true };

// ---------------------------------------------------------------- the files
async function entry(dir, name, kind) { for await (const [n, x] of dir.entries()) if (x.kind === kind && low(n) === low(name)) return x; return null; }
function filesOf(root) {
  const folder = async (parts, create) => { let d = root; for (const n of parts) { const x = await entry(d, n, 'directory'); if (!x && !create) return null; d = x ?? await d.getDirectoryHandle(n, { create: true }); } return d; };
  const cut = (path) => { const p = path.split('/'); return [p.slice(0, -1), p.at(-1)]; };
  return {
    async list(path) { const d = await folder(path.split('/'), false), out = []; if (d) for await (const [n, x] of d.entries()) if (!n.startsWith('.')) out.push([n, x]); return out; },
    async read(path) { const [dir, n] = cut(path), d = await folder(dir, false), f = d && await entry(d, n, 'file'); return f ? new Uint8Array(await (await f.getFile()).arrayBuffer()) : null; },
    async write(path, bytes) {
      const [dir, n] = cut(path), d = await folder(dir, true), f = await entry(d, n, 'file') ?? await d.getFileHandle(n, { create: true }), w = await f.createWritable();
      try { await w.write(bytes); await w.close(); } catch (err) { await w.abort?.().catch(() => {}); throw err; }
      const back = new Uint8Array(await (await f.getFile()).arrayBuffer());
      if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error(`${n}, read back from the drive, is not what was written. Write it again before you unplug the SPD-SX.`);
    },
  };
}
const byName = (waves) => [...waves.keys()].sort((a, b) => { const x = waves.get(a).name.padEnd(F.WAVE_NAME), y = waves.get(b).name.padEnd(F.WAVE_NAME); return x < y ? -1 : x > y ? 1 : a - b; });

/** The drive in a folder the user chose: the drive itself, a copy of it, or its folder Roland/SPD-SX. say(text): progress. */
export async function openFolder(picked, say = () => {}) {
  const root = await findFolder(picked, F.ROOT);
  if (!root) throw new Error('No folder Roland/SPD-SX in there. Select the drive of the SPD-SX itself, or a copy of it.');
  const io = filesOf(root), dr = { ...io, label: picked.name || 'USB drive', kits: [], waves: new Map(), order: [], tags: [], damaged: 0, open: null, before: null };
  for (const [n] of await io.list('KIT')) {
    const m = /^kit(\d\d\d)\.spd$/i.exec(n), k = m ? Number(m[1]) : F.KITS; if (k >= F.KITS) continue;
    let d = null; try { d = F.readKit(F.decode(await io.read(F.kitFile(k)))); } catch { /* shown as damaged */ }
    dr.kits.push({ k, name: d ? F.kitName(d) : null, sub: d ? F.subName(d) : '' });
  }
  dr.kits.sort((a, b) => a.k - b.k);
  if (!dr.kits.length) throw new Error('The folder Roland/SPD-SX/KIT holds no kits (kit000.spd to kit099.spd).');
  let done = 0;
  for (const [dir, x] of await io.list('WAVE/PRM')) {
    if (x.kind !== 'directory' || !/^\d\d$/.test(dir)) continue;
    const list = []; for await (const [n, f] of x.entries()) { const m = /^(\d\d)\.spd$/i.exec(n); if (m && f.kind === 'file') list.push([Number(dir) * 100 + Number(m[1]), f]); }
    await Promise.all(list.map(async ([n, f]) => { try { dr.waves.set(n, F.readWave(F.decode(new Uint8Array(await (await f.getFile()).arrayBuffer())))); } catch { dr.damaged++; } }));
    say(`Reading the waves: ${done += list.length}`);
  }
  const list = await io.read(F.LIST_FILE), tags = await io.read(F.TAG_FILE);
  let known = []; try { known = list ? F.readList(F.decode(list)).filter((n, i, l) => dr.waves.has(n) && l.indexOf(n) === i) : []; } catch { /* the list is made again by the names */ }
  dr.order = known.length === dr.waves.size ? known : byName(dr.waves);
  try { dr.tags = (tags && F.readTags(F.decode(tags))) || []; } catch { /* numbers are shown */ }
  dr.protected = !!(await io.read(F.PROTECT_FILE));
  return dr;
}
export async function chooseDrive(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single kit files.');
  let picked;
  try { picked = await window.showDirectoryPicker({ mode: 'readwrite', id: 'spdsx' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  g.setBusy?.(1, 'Reading the drive');
  try { const drive = await openFolder(picked, (t) => g.setBusy?.(1, t)); Play.stop(); setDrive(g, drive); await openSystem(g).catch(() => {}); return drive; } finally { g.setBusy?.(0); }
}
const need = (g) => { const dr = driveOf(g); if (!dr) throw new Error('Open the drive first (Drive page).'); return dr; };
export async function openKit(g, k) { const dr = need(g), d = F.readKit(F.decode(await dr.read(F.kitFile(k)) ?? new Uint8Array(0))); dr.open = k; g.setObjectData('kit', d); g.emit?.(EVENT); return d; }
export async function openSystem(g) { const f = await need(g).read(F.SYSTEM_FILE); if (!f) throw new Error('The drive holds no setup (SYSTEM/sysparam.spd).'); const d = F.readSystem(F.decode(f)); g.setObjectData('system', d); return d; }

/** Writes one file; the one it replaces is kept for Put back. what: its name for the user. */
async function replace(dr, path, text, what) { const old = await dr.read(path); await dr.write(path, F.encode(text)); dr.before = old ? { path, bytes: old, what } : null; }
export async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
  const dr = need(g), text = (k) => { const x = dr.kits.find((y) => y.k === k); return `${String(k + 1).padStart(3, '0')} ${x ? x.name ?? '(damaged)' : '(empty)'}`; };
  const r = await form('Save to the drive', [{ key: 'k', label: 'Kit', type: 'select', value: String(dr.open ?? 0), options: Array.from({ length: F.KITS }, (_, k) => ({ value: String(k), label: text(k) })) }]);
  if (!r) return null;
  const k = Number(r.k), old = dr.kits.find((x) => x.k === k);
  if (old && !(await confirm('Replace the kit', `Replace kit ${text(k)}?`, 'Replace'))) return null;
  await replace(dr, F.kitFile(k), F.writeKit(d), `Kit ${text(k)}`);
  const now = { k, name: F.kitName(d), sub: F.subName(d) };
  if (old) Object.assign(old, now); else { dr.kits.push(now); dr.kits.sort((a, b) => a.k - b.k); }
  dr.open = k; tell(g); return k;
}
export async function saveSystem(g, d, { confirm = confirmDialog } = {}) {
  const dr = need(g);
  if (!(await confirm('Replace the setup', 'Replace the setup on the drive?', 'Replace'))) return false;
  await replace(dr, F.SYSTEM_FILE, F.writeSystem(d), 'The setup'); tell(g); return true;
}
export async function putBack(g) {
  const dr = need(g), b = dr.before; if (!b) return null;
  await dr.write(b.path, b.bytes); dr.before = null;
  const x = dr.kits.find((y) => F.kitFile(y.k) === b.path), n = [...dr.waves.keys()].find((y) => F.waveFile(y) === b.path);
  if (x) { const d = F.readKit(F.decode(b.bytes)); x.name = F.kitName(d); x.sub = F.subName(d); }
  if (n !== undefined) { dr.waves.set(n, F.readWave(F.decode(b.bytes))); await writeOrder(dr, F.addToList(dr.order, n, (y) => dr.waves.get(y)?.name)); }
  tell(g); return b.what;
}

// ---------------------------------------------------------------- waves
const soundFile = (w, n) => `WAVE/DATA/${(w?.path || F.soundPath(n)).replace(/\\/g, '/')}`;
export async function soundOf(g, n) { const dr = need(g), b = await dr.read(soundFile(dr.waves.get(n), n)); if (!b) throw new Error(`The sound of wave ${P.number(n)} is not on the drive.`); return b; }
async function writeOrder(dr, order) { dr.order = order; await dr.write(F.LIST_FILE, F.encode(F.writeList(order))); }
/** Name, tag, tempo, beats, start and end of a wave. */
export async function saveWave(g, n, change) {
  const dr = need(g), old = dr.waves.get(n), w = { ...old, ...change };
  await replace(dr, F.waveFile(n), F.writeWave(w), `Wave ${P.waveText(n)}`); dr.waves.set(n, w);
  if (w.name !== old.name) await writeOrder(dr, F.addToList(dr.order, n, (x) => dr.waves.get(x)?.name));
  tell(g); return w;
}
const NAME = { length: F.WAVE_NAME, chars: (c) => c >= 32 && c < 127 };
/** New waves from files [{ name, bytes }]: converted, at the first free numbers. -> { added: [numbers], bad: [texts] } */
export async function addWaves(g, files, { mono = '', say = () => true } = {}) {
  const dr = need(g), added = [], bad = [], sounds = new Set(); let next = 0;
  for (const [dir, x] of await dr.list('WAVE/DATA')) if (x.kind === 'directory') for (const [n] of await dr.list(`WAVE/DATA/${dir}`)) sounds.add(low(`${dir}/${n}`));
  try {
    for (const [i, f] of files.entries()) {
      if (!say(`${i + 1} of ${files.length}: ${f.name}`)) break;
      const info = await probe(new Blob([f.bytes])); if (info.problem) { bad.push(`${f.name}: ${info.problem}`); continue; }
      const { bytes } = await convertFile(f.bytes, info, USE, { mono });
      while (next < F.WAVES && (dr.waves.has(next) || sounds.has(low(F.soundPath(next))))) next++;
      if (next >= F.WAVES) { bad.push(`${f.name}: the SPD-SX holds ${F.WAVES} waves`); break; }
      const w = F.newWave(sampleName(f.name, NAME), next);
      await dr.write(soundFile(w, next), bytes); await dr.write(F.waveFile(next), F.encode(F.writeWave(w)));
      dr.waves.set(next, w); dr.order = F.addToList(dr.order, next, (x) => dr.waves.get(x)?.name); added.push(next); next++;
    }
  } finally { if (added.length) { await writeOrder(dr, dr.order); tell(g); } }
  return { added, bad };
}

// ---------------------------------------------------------------- the Drive page
const guarded = (g) => (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError') g.error(err, what); } };
const openButton = (g, guard) => h('button.btn.small.primary', { title: 'The drive of the SPD-SX, or a copy of it on this computer', onclick: guard('Open the drive', () => chooseDrive(g)) }, driveOf(g) ? 'Open another drive...' : 'Open the drive...');
const backButton = (g, guard) => h('button.btn.small', { disabled: !driveOf(g)?.before, title: 'The file the last save replaced', onclick: guard('Put back', async () => { const t = await putBack(g); if (t) toast(`${t} is as it was before.`, 'good', 3000); }) }, 'Put back');
const after = () => shortNote('When you are done, eject the drive and leave the USB mode on the SPD-SX: it then reads its files again.', 'On the SPD-SX, set USB MODE to WAVE MGR and connect it: the drive appears with the folder Roland/SPD-SX.');
export function drivePage(root, g, def) {
  const obj = def.objects[0], top = h('div.obj-top.groove-top'), body = h('div'), guard = guarded(g);
  root.append(top, body);
  const choose = (k) => () => objectApi(g, obj).send([[0xc0 | g.channel, k]]);
  const box = h('div.table-wrap.kit-wrap');
  body.append(box);
  function render() {
    const dr = driveOf(g), list = dr ? dr.kits : Array.from({ length: F.KITS }, (_, k) => ({ k, name: '', sub: '' }));
    clear(top).append(h('h2', 'Drive'), openButton(g, guard), backButton(g, guard), after(),
      h('span.muted.small', dr ? `${dr.label}: ${dr.kits.length} kits, ${dr.waves.size} waves${dr.damaged ? `, ${dr.damaged} damaged wave files` : ''}${dr.protected ? '. Memory protect is on: the SPD-SX itself saves nothing' : ''}` : 'No drive open. Single kits: Open kit file on the Kit page.'));
    keepScroll(box, () => clear(box).append(h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Kit'), h('th', 'Sub name'), h('th', { title: 'A program change over MIDI' }, 'On the SPD-SX'))),
      h('tbody', list.map((x) => h('tr', h('td', { style: 'width: 8em' }, dr ? h('button.btn.small', { disabled: x.name == null, onclick: guard('Open the kit', async () => { await openKit(g, x.k); toast(`Kit ${x.k + 1} is on the Kit page.`, 'good', 2500); }) }, x.k === dr.open ? 'Open again' : 'Open') : ''),
        h('td', `${String(x.k + 1).padStart(3, '0')} ${x.name ?? '(damaged)'}`), h('td', x.sub), h('td', h('button.btn.small', { disabled: !g.connected, title: 'Select this kit (PC TX/RX SW on, USB MODE AUDIO/MIDI or the MIDI sockets)', onclick: choose(x.k) }, 'Select'))))))));
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { off?.(); } };
}

// ---------------------------------------------------------------- the Waves page
const views = new WeakMap(), SHOWN = 400;
const viewOf = (g) => { if (!views.has(g)) views.set(g, { q: '', tag: -1, sel: null, mono: '' }); return views.get(g); };
export function wavesPage(root, g) {
  const st = viewOf(g), guard = guarded(g), top = h('div.obj-top.groove-top'), find = h('input', { type: 'search', placeholder: 'Search', value: st.q, 'aria-label': 'Search the waves', oninput: () => { st.q = find.value; list(); } });
  const pick = h('select', { 'aria-label': 'Tag', onchange: () => { st.tag = Number(pick.value); list(); } }), box = h('div.table-wrap.kit-wrap'), count = h('span.small.muted'), card = h('div.card.wide');
  root.append(top, card, h('div.row', find, pick, count), box);
  const play = guard('Play the wave', async (n) => {
    if (Play.playing(`spdsx${n}`)) { Play.stop(); return; }
    const w = driveOf(g).waves.get(n), a = readAudio(await soundOf(g, n));
    await Play.play(a, { ...(w.end > w.start ? { from: Math.min(w.start, a.frames - 1), to: Math.min(w.end, a.frames) } : {}), key: `spdsx${n}`, onEnd: () => list() }); list();
  });
  const save = guard('Save the wave', async (n) => { downloadBlob(await soundOf(g, n), `${safeFileName(P.waveName(n) || P.number(n))}.wav`, 'audio/wav'); });
  const add = guard('Add waves', async () => {
    const files = [...(await pickFiles('.wav,.aif,.aiff', true) ?? [])].filter((f) => AUDIO_FILE.test(f.name)); if (!files.length) return;
    g.setBusy?.(1, 'Adding waves');
    try {
      const r = await addWaves(g, await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))), { mono: st.mono, say: (t) => { g.setBusy?.(1, `Adding waves: ${t}`); return true; } });
      if (r.added.length) { st.sel = r.added.at(-1); st.q = find.value = ''; st.tag = -1; toast(`${r.added.length} wave(s) added.`, 'good', 3000); }
      if (r.bad.length) toast(`Left out: ${r.bad.slice(0, 5).join('; ')}`, 'warn', 9000);
    } finally { g.setBusy?.(0); render(); }
  });
  async function info() {
    const dr = driveOf(g), n = st.sel, w = n == null ? null : dr?.waves.get(n); clear(card); card.hidden = !w; if (!w) return;
    const edit = { ...w }, number = (key, label, max, help, scale = 1) => h('label.row', { title: help }, label, h('input', { type: 'number', style: 'width: 8em', min: key === 'tempo' ? 20 : 0, max, step: 1 / scale, value: w[key] / scale, oninput: (e) => { edit[key] = Math.round(Number(e.target.value) * scale); } }));
    const name = h('input.name-input', { type: 'text', value: w.name, maxLength: F.WAVE_NAME, size: F.WAVE_NAME + 1, title: '12 characters: letters, digits and signs', oninput: () => { name.value = [...name.value].filter((c) => c >= ' ' && c <= '~').join(''); edit.name = name.value.trimEnd(); } });
    const format = h('span.small.muted', '');
    card.append(h('div.row', h('b', `Wave ${P.number(n)}`), h('label.row', 'Name', name), h('label.row', 'Tag', h('select', { onchange: (e) => { edit.tag = Number(e.target.value); } }, P.tagRows().map(([t, x]) => h('option', { value: t, selected: t === w.tag }, x)))), format),
      h('div.row', number('tempo', 'Tempo', 260, 'For Tempo sync', 10),
        h('label.row', { title: 'The length of a measure, for the tempo' }, 'Beat', h('select', { onchange: (e) => { edit.beat = Number(e.target.value); } }, Array.from({ length: 33 }, (_, b) => h('option', { value: b, selected: b === w.beat }, b ? (b <= 16 ? `${b}/4` : `${b - 16}/8`) : '---')))),
        number('measure', 'Measures', 999, 'The length of the wave in measures'), number('start', 'Start', 2147483647, 'In samples'), number('end', 'End', 2147483647, 'In samples. 0: the whole wave'),
        h('button.btn.small.primary', { onclick: guard('Save the wave settings', async () => { await saveWave(g, n, edit); toast('The wave settings are on the drive.', 'good', 2500); }) }, 'Save to drive')));
    try { const i = await probe(new Blob([await soundOf(g, n)])); format.textContent = i.problem ?? `${formatText(i)}, ${timeText(i.frames / i.rate)} (${i.frames} samples)`; } catch (err) { format.textContent = err.message; }
  }
  function list() {
    const dr = driveOf(g), q = low(st.q.trim()), all = dr ? dr.order.filter((n) => { const w = dr.waves.get(n); return (st.tag < 0 || w.tag === st.tag) && (!q || low(`${P.number(n)} ${w.name}`).includes(q)); }) : [], shown = all.slice(0, SHOWN);
    count.textContent = dr ? `${all.length} wave(s)${all.length > SHOWN ? `, the first ${SHOWN} shown: search for the others` : ''}` : 'Open the drive to see its waves.';
    keepScroll(box, () => clear(box).append(h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Wave'), h('th', 'Tag'), h('th', 'Tempo'), h('th', ''))),
      h('tbody', shown.map((n) => { const w = dr.waves.get(n); return h('tr', { class: n === st.sel ? 'sel' : '' }, h('td', { style: 'width: 5em' }, h('button.btn.small', { title: 'Play or stop, on this computer', onclick: () => play(n) }, Play.playing(`spdsx${n}`) ? 'Stop' : 'Play')),
        h('td', P.waveText(n)), h('td', P.tagText(w.tag)), h('td', (w.tempo / 10).toFixed(1)), h('td', h('button.btn.small', { onclick: () => { st.sel = n; list(); info(); } }, 'Edit'), ' ', h('button.btn.small', { title: 'As a WAV file on this computer', onclick: () => save(n) }, 'Save as WAV'))); })))));
  }
  function render() {
    const dr = driveOf(g);
    clear(top).append(h('h2', 'Waves'), openButton(g, guard), backButton(g, guard), h('button.btn.small', { disabled: !dr, title: 'WAV or AIFF files, at the next free numbers', onclick: add }, 'Add waves...'),
      h('label.row', { title: 'What becomes of stereo files' }, 'Stereo files', h('select', { onchange: (e) => { st.mono = e.target.value; } }, [['', 'stay stereo'], ['mix', 'to mono'], ['left', 'left only'], ['right', 'right only']].map(([v, t]) => h('option', { value: v, selected: v === st.mono }, t)))),
      shortNote('New waves become 16-bit, 44.1 kHz WAV files.', 'The SPD-SX takes nothing else. Deleting waves is left to the SPD-SX itself: its kits may use them. Close the drive as the Drive page says.'));
    clear(pick).append(h('option', { value: -1 }, 'All tags'), ...P.tagRows().map(([t, x]) => h('option', { value: t, selected: t === st.tag }, x)));
    list(); info();
  }
  const off = g.on(EVENT, render); render();
  return { destroy() { off?.(); Play.stop(); } };
}
