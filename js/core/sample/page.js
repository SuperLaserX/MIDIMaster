// The Samples page of a unit that takes samples as files from its card: the card's sample folder (listen, waveform, rename,
// move, delete), files and Head Library samples converted to what the unit takes and copied, the sample editor, and the unit's
// own steps. A unit gives its facts in a profile; nothing here knows one unit.
//
//   samplesPage({
//     key, label, model, path: ['ROLAND', 'MV', 'SAMPLE'],    where the samples are on the card
//     uses: [use...] (convert.js; each with limit { seconds, per, rate, text }), kinds: [[key, label, use]]   what new files can be made for
//     name: { length, chars, help }, backup: 'folder name', keep: [folders never deleted],
//     bank: { match, read(file) -> [{ name, rate, channels, frames }] | null, note }, pack: { match, note },
//     medium: 'card' | 'disk' | ...  the word for it; path: [] - any folder of it; loops: true - loops and base note stay (loops.js)
//     codec: { ext, wav(bytes), disk(name, bytes), rate(hz) }   the unit has files of its own kind: here they are WAV files (wav), on its disk
//       their own kind (disk), new ones get the ending ext; replace: true - files of the same name can be replaced by the copy list; sameLength: 'why a file replaced needs its old length'
//     open: [steps], close: [steps], openNote, guide: [{ title, steps, note }], limitsNote, demo: () => ({ path: bytes }) })
//
// The page keeps its state (open folder, copy list, edits) while other pages are shown.

import { h, clear, toast, dialog, confirmDialog, formDialog, keepScroll, pickFiles, downloadBlob, shortNote } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { chooseSub, subLabel } from '../ui/mainlib.js';
import { importFiles } from '../mainlib/importers.js';
import { AUDIO_FILE, probe, readAudio, wavBytes, formatText, timeText } from './file.js';
import { SampleFolder, findFolder, memoryDir, dirOf, nameOf, joinPath, safeName } from './folder.js';
import { refusal, target, targetText, convert, convertFile, memorySeconds, sampleName, partName } from './convert.js';
import { editState, sampleEditor } from './editor.js';
import { carry, loopInfo } from './loops.js';
import * as Play from './player.js';

const plural = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`;
const low = (s) => s.toLowerCase();
const stem = (n) => n.replace(/\.[^.]*$/, '');
const steps = (list) => h('ol.small.smp-steps', list.map((s) => h('li', s)));
let nextId = 1;

/** Tick or untick `id`; with range everything between the last one and it, in the order shown. */
export function tickRange(set, order, id, on, last, range) {
  const a = order.indexOf(id); const l = range ? order.indexOf(last) : -1; const b = l < 0 ? a : l;
  for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) { if (on) set.add(x); else set.delete(x); }
}

export function samplesPage(profile) {
  const states = new WeakMap();
  const stateOf = (g) => {
    if (!states.has(g)) states.set(g, { folder: null, label: '', files: [], folders: [], infos: new Map(), dir: null, q: '', ticked: new Set(), last: null, sel: null, eds: new Map(), plan: [], opts: { kind: profile.kinds[0][0], rate: 0, bits: 0, mono: '', norm: false, db: -0.3, into: '' }, job: null, show: null });
    return states.get(g);
  };
  return { key: profile.key, label: profile.label, icon: '∿', view: (root, g) => view(root, g, profile, stateOf(g)), stateOf };
}

function view(root, g, P, st) {
  let alive = true; let editor = null;
  const guard = (fn, what) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError') g.error(err, what); } };
  const backup = P.backup; const inBackup = (p) => low(p).startsWith(`${low(backup)}/`);
  const useOf = (k) => P.kinds.find((x) => x[0] === k)[2];
  const canWrite = () => !!st.folder && !st.folder.readOnly;
  const kindOf = (f) => (AUDIO_FILE.test(f.name) ? 'audio' : P.pack?.match.test(f.name) ? 'pack' : P.bank?.match.test(f.name) ? 'bank' : 'other');
  const infoOf = (f) => st.infos.get(`${f.path}|${f.size}|${f.modified}`);
  const forget = (path) => { for (const k of st.infos.keys()) if (k.startsWith(`${path}|`)) st.infos.delete(k); };
  const refresh = () => st.show?.();
  const M = P.medium ?? 'card'; const place = P.path.join('/'); const rootName = () => P.path.at(-1) ?? st.label;
  const C = P.codec; const EXT = C?.ext ?? 'wav'; const toWav = (b) => (C ? C.wav(b) : b); const toDisk = (path, b) => (C ? C.disk(nameOf(path), b) : b);
  const typedName = (s) => (P.name.upper ? s.toUpperCase() : s).trim(); const over = () => !!P.replace && !!st.opts.over && canWrite();
  const fileOf = (name, dir) => { const list = st.files.filter((f) => low(f.dir) === low(dir) && low(stem(f.name)) === low(name) && kindOf(f) === 'audio'); return list.find((f) => low(f.name).endsWith(`.${low(EXT)}`)) ?? list[0]; };
  /** A sound written again keeps the loops and base note of its file, where the unit has them. whole = false: its length was edited. */
  const withLoops = (bytes, source, whole = true) => (P.loops && bytes ? carry(bytes, source, whole) : bytes);
  const sameLength = (e) => e.sound.channels[0].length === e.first[0].length;

  // ------------------------------------------------------------ long jobs: one line with Stop; they go on while another page is shown
  async function job(title, run) {
    if (st.job) { toast(`Wait: ${st.job.title} is running.`, 'warn'); return false; }
    const j = st.job = { title, text: title, stopped: false, line: null };
    refresh();
    try { await run((text) => { j.text = `${title}: ${text}`; if (j.line && !j.stopped) j.line.textContent = j.text; return !j.stopped; }); } finally { st.job = null; refresh(); }
    return !j.stopped;
  }

  // ------------------------------------------------------------ the folder
  async function read() {
    const { files, folders } = await st.folder.list();
    st.files = files; st.folders = folders;
    if (st.dir !== null && st.dir !== '' && !folders.includes(st.dir)) st.dir = null;
    if (st.opts.into && !folders.includes(st.opts.into)) st.opts.into = '';
    const have = new Set(files.map((f) => f.path));
    for (const p of [...st.ticked]) if (!have.has(p)) st.ticked.delete(p);
    if (st.sel?.path && !have.has(st.sel.path)) st.sel = null;
    for (const p of [...st.eds.keys()]) if (typeof p === 'string' && !have.has(p)) st.eds.delete(p);
    const fresh = new Map();
    for (const f of files) {
      const k = `${f.path}|${f.size}|${f.modified}`; const kind = kindOf(f);
      let i = st.infos.get(k);
      if (!i && kind === 'audio') { i = await probe(await st.folder.file(f.path)); if (C && i.rate) i.rate = C.rate(i.rate); }
      if (!i && kind === 'bank') { try { const list = await P.bank.read(await st.folder.file(f.path)); i = { bank: list, problem: list ? null : 'Not a sample bank' }; } catch (err) { i = { bank: null, problem: err.message }; } }
      if (i) fresh.set(k, i);
    }
    st.infos = fresh;
  }
  async function use(picked, readOnly) {
    const dir = await findFolder(picked, P.path);
    if (!dir) throw new Error(`No ${place} folder in "${picked.name}". Select the ${M} of the ${P.model} itself, or a copy of it.`);
    Play.stop();
    Object.assign(st, { folder: new SampleFolder(dir, { readOnly, medium: M }), label: picked.name, dir: null, infos: new Map(), ticked: new Set(), last: null, sel: null });
    for (const k of [...st.eds.keys()]) if (typeof k === 'string') st.eds.delete(k);
    await job('Reading the folder', read);
  }
  async function open() {
    if ([...st.eds].some(([k, e]) => typeof k === 'string' && e.edited) && !(await confirmDialog('Open another folder', 'Edits that were not saved are lost.', 'Open'))) return;
    if (typeof globalThis.showDirectoryPicker === 'function') { await use(await globalThis.showDirectoryPicker({ mode: 'readwrite', id: P.pickerId ?? P.key }), false); return; }
    const files = await pickFolder(); if (!files.length) return;
    const map = {}; for (const f of files) map[(f.webkitRelativePath || f.name).split('/').slice(1).join('/')] = f;
    await use(memoryDir((files[0].webkitRelativePath || '').split('/')[0] || 'Folder', map), true);
  }
  const pickFolder = () => new Promise((resolve) => { const i = h('input', { type: 'file', multiple: true }); i.webkitdirectory = true; i.addEventListener('change', () => resolve([...i.files])); i.addEventListener('cancel', () => resolve([])); i.click(); });

  // ------------------------------------------------------------ the copy list
  const planInfo = (r) => { const e = st.eds.get(r); return e?.edited ? { ...r.info, kind: 'wav', bits: e.sound.bits, float: e.sound.float, channels: e.sound.channels.length, frames: e.sound.channels[0].length, edited: true } : r.info; };
  const convOpts = () => ({ rate: st.opts.rate, bits: st.opts.bits, mono: st.opts.mono, normalize: st.opts.norm ? st.opts.db : null });
  const planTarget = (r) => target(planInfo(r), useOf(st.opts.kind), convOpts());
  /** The names the files get: typed ones as they are, the others made unique in the folder they go to. */
  function planNames() {
    const taken = new Set(over() ? [] : st.files.filter((f) => f.dir === st.opts.into).map((f) => low(stem(f.name))));
    const typed = new Map(); for (const r of st.plan) if (r.typed != null) typed.set(low(r.typed), (typed.get(low(r.typed)) ?? 0) + 1);
    const used = new Set([...taken, ...typed.keys()]);
    return new Map(st.plan.map((r) => {
      if (r.typed != null) return [r, { name: r.typed, problem: !safeName(`${r.typed}.wav`) ? 'Not a name for a file' : taken.has(low(r.typed)) ? 'Already in the folder' : typed.get(low(r.typed)) > 1 ? 'Twice in this list' : null }];
      const name = sampleName(r.source, P.name, used); used.add(low(name)); return [r, { name, problem: null }];
    }));
  }
  async function addPlan(list) { // [{ source, blob, sound?, info? }]
    const bad = []; let n = 0;
    await job('Reading files', async (say) => {
      for (const [i, x] of list.entries()) {
        if (!say(`${i + 1}/${list.length} ${x.source}`)) break;
        const info = x.info ?? await probe(x.blob); if (C && info.rate) info.rate = C.rate(info.rate);
        if (info.problem) { bad.push(`${x.source}: ${info.problem}`); continue; }
        st.plan.push({ id: nextId++, source: x.source, blob: x.blob, info, typed: null, on: true }); n++;
      }
    });
    if (bad.length) await dialog(`${plural(bad.length, 'file')} left out`, h('ul.small', bad.slice(0, 200).map((t) => h('li', t))));
    return n;
  }
  const addFiles = async (files) => {
    const list = [...files].filter((f) => AUDIO_FILE.test(f.name));
    if (!list.length) { toast('No WAV or AIFF files there.', 'warn'); return; }
    await addPlan(list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })).map((f) => ({ source: f.name, blob: f })));
  };
  async function dropped(dt) {
    const out = []; const entries = [...(dt.items ?? [])].map((x) => x.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return [...dt.files];
    const walk = async (e) => { if (e.isFile) out.push(await new Promise((ok, no) => { e.file(ok, no); })); else { const r = e.createReader(); for (;;) { const p = await new Promise((ok, no) => { r.readEntries(ok, no); }); if (!p.length) break; for (const x of p) await walk(x); } } };
    for (const e of entries) await walk(e);
    return out;
  }
  async function fromLibrary() {
    const lib = await g.host.shell.mainLibrary(); const rows = (await lib.allRows()).filter((r) => r.samples > 0);
    if (!rows.length) { toast('No Head Library item holds a sample.', 'warn'); return; }
    const key = (r) => `${r.sub}/${r.id}`; const picked = new Set(); let last = null;
    const find = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search the samples', oninput: () => draw() }); const count = h('span.small'); const box = h('div');
    const draw = () => keepScroll(box, () => {
      const q = low(find.value.trim()); const all = rows.filter((r) => !q || low(`${r.name} ${r.model ?? ''} ${r.subName ?? ''}`).includes(q)); const shown = all.slice(0, 1000); const ids = shown.map(key);
      count.textContent = `${picked.size} ticked${all.length > shown.length ? `; the first ${shown.length} of ${all.length} shown` : ''}`;
      const flip = (r, on, ev) => { tickRange(picked, ids, key(r), on, last, ev.shiftKey); last = key(r); draw(); };
      clear(box).append(h('div.table-wrap.ml-table', h('table.list', h('thead', h('tr', h('th', h('input', { type: 'checkbox', title: 'Tick all shown', checked: !!ids.length && ids.every((i) => picked.has(i)), onchange: (ev) => { for (const i of ids) { if (ev.target.checked) picked.add(i); else picked.delete(i); } draw(); } })), h('th', 'Name'), h('th', 'Samples'), h('th.roomy', 'Device'), h('th.roomy', 'Sub-library'))),
        h('tbody', shown.map((r) => { const cb = h('input', { type: 'checkbox', checked: picked.has(key(r)), 'aria-label': `Tick ${r.name}`, onclick: (ev) => { ev.stopPropagation(); flip(r, cb.checked, ev); } }); return h('tr', { onclick: (ev) => flip(r, !picked.has(key(r)), ev) }, h('td', cb), h('td', r.name, h('div.brief.small.muted', [r.model, r.subName].filter(Boolean).join(', '))), h('td.mono', String(r.samples)), h('td.small.roomy', r.model || ''), h('td.small.roomy', r.subName || '')); })))));
    });
    draw();
    if (!(await dialog('Samples of the Head Library', h('div.col.wide', h('div.row', find, count), box), [{ label: 'Cancel', value: false }, { label: 'To the copy list', value: true, primary: true }], { wide: true })) || !picked.size) return;
    const list = [];
    for (const r of rows.filter((x) => picked.has(key(x)))) {
      const p = await lib.getPatch(r.sub, r.id);
      for (const s of p?.samples ?? []) { const got = await lib.getSample(r.sub, s.id); if (got) list.push({ source: `${p.samples.length > 1 ? s.name || p.name : p.name}`, blob: new Blob([got.bytes]) }); else toast(`The sound of ${p.name} is not there.`, 'warn'); }
    }
    await addPlan(list);
  }
  async function planBytes(r, say) {
    const e = st.eds.get(r); const o = convOpts();
    const source = toWav(new Uint8Array(await r.blob.arrayBuffer()));
    if (e?.edited) return withLoops(await convert({ ...e.sound, edited: true }, planTarget(r), o, say), source, sameLength(e));
    const { bytes, target: t } = await convertFile(source, r.info, useOf(st.opts.kind), o, say);
    return t.same ? bytes : withLoops(bytes, source);
  }
  const planReady = (names) => st.plan.filter((r) => r.on && !names.get(r).problem);
  async function copyPlan() {
    const names = planNames(); const rows = planReady(names); const into = st.opts.into; const done = [];
    try {
      await job(`Copying ${plural(rows.length, 'file')}`, async (say) => {
        for (const [i, r] of rows.entries()) {
          const { name } = names.get(r); const line = `${i + 1}/${rows.length} ${name}`;
          if (!say(line)) break;
          const b = await planBytes(r, () => say(line)); if (!b) break;
          const old = over() ? fileOf(name, into) : null; const to = old?.path ?? joinPath(into, `${name}.${EXT}`);
          if (old) await replace(to, toDisk(to, b)); else await st.folder.write(to, toDisk(to, b)); done.push(r);
        }
      });
    } finally { st.plan = st.plan.filter((r) => !done.includes(r)); for (const r of done) st.eds.delete(r); if (done.includes(st.sel?.row)) st.sel = null; await read(); refresh(); }
    toast(`${plural(done.length, 'file')} copied and compared.`, 'good');
  }
  async function savePlan() {
    const names = planNames(); const rows = planReady(names); const out = [];
    const whole = await job('Making the files', async (say) => { for (const [i, r] of rows.entries()) { const line = `${i + 1}/${rows.length} ${names.get(r).name}`; if (!say(line)) return; const b = await planBytes(r, () => say(line)); if (!b) return; out.push({ name: `${names.get(r).name}.wav`, bytes: b }); } });
    if (whole) await download(out);
  }
  async function download(files) {
    if (files.length === 1) { downloadBlob(files[0].bytes, files[0].name, 'audio/wav'); return; }
    const { zipBytes } = await import('../disk/zipwrite.js');
    downloadBlob(zipBytes(files), `${P.model} samples.zip`, 'application/zip');
  }

  // ------------------------------------------------------------ files of the folder
  const ticked = () => st.files.filter((f) => st.ticked.has(f.path));
  const stamp = () => { const d = new Date(); const t = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${t(d.getMonth() + 1)}-${t(d.getDate())} ${t(d.getHours())}${t(d.getMinutes())}${t(d.getSeconds())}`; };
  /** Replace a file: its old content goes into the backup folder first (compared), then the new one is written. */
  async function replace(path, bytes) {
    const old = await st.folder.read(path); const base = joinPath(joinPath(backup, dirOf(path)), `${stem(nameOf(path))} ${stamp()}`); const ext = nameOf(path).slice(stem(nameOf(path)).length); let to = `${base}${ext}`;
    for (let i = 2; await st.folder.exists(to); i++) to = `${base}-${i}${ext}`;
    await st.folder.write(to, old);
    await st.folder.write(path, bytes, { replace: true });
    forget(path); return to;
  }
  const backupsOf = (path) => { const start = low(joinPath(joinPath(backup, dirOf(path)), `${stem(nameOf(path))} `)); return inBackup(path) ? [] : st.files.filter((f) => low(f.path).startsWith(start) && /^\d{4}-\d\d-\d\d \d{6}(-\d+)?\.\w+$/i.test(f.path.slice(start.length))); };
  async function putBack(path) {
    const list = backupsOf(path).reverse(); if (!list.length) return;
    const r = await formDialog(`Put back ${nameOf(path)}`, [{ key: 'from', label: 'As it was before', type: 'select', value: list[0].path, options: list.map((f) => { const m = /(\d{4}-\d\d-\d\d) (\d\d)(\d\d)(\d\d)(?:-\d+)?\.\w+$/i.exec(f.path); return { value: f.path, label: `${m[1]} ${m[2]}:${m[3]}:${m[4]}` }; }) }], 'Put back', 'The file as it is now is kept in the backup folder too.');
    if (!r) return;
    await job('Putting back', async () => { await replace(path, await st.folder.read(r.from)); st.eds.delete(path); await read(); });
    toast(`${nameOf(path)} is as it was.`, 'good');
  }
  const names = (list) => h('div.table-wrap.smp-names', h('ul.small', list.map((f) => h('li', f.path))));
  async function removeFiles(list) {
    if (!(await dialog(`Delete ${plural(list.length, 'file')}`, h('div.col', h('p', `Deleted from ${st.label} for good. Projects on the ${P.model} that already loaded them are not touched.`), names(list)), [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, danger: true }]))) return;
    Play.stop(); let n = 0;
    try { await job('Deleting', async (say) => { for (const f of list) { if (!say(f.name)) break; await st.folder.remove(f.path); st.eds.delete(f.path); n++; } }); } finally { await read(); refresh(); }
    toast(`${plural(n, 'file')} deleted.`, 'good');
  }
  const folderOptions = () => ['', ...st.folders.filter((d) => low(d) !== low(backup) && !inBackup(d))].map((d) => ({ value: d, label: d || rootName() }));
  async function moveFiles(list) {
    const r = await formDialog(`Move ${plural(list.length, 'file')}`, [{ key: 'to', label: 'Into', type: 'select', value: st.dir ?? '', options: folderOptions() }], 'Move'); if (!r) return;
    const todo = list.filter((f) => f.dir !== r.to); const clash = [];
    for (const f of todo) if (await st.folder.exists(joinPath(r.to, f.name))) clash.push(f);
    const go = todo.filter((f) => !clash.includes(f)); let n = 0;
    try { await job('Moving', async (say) => { for (const f of go) { if (!say(`${n + 1}/${go.length} ${f.name}`)) break; await move(f.path, joinPath(r.to, f.name)); n++; } }); } finally { await read(); refresh(); }
    toast(clash.length ? `${n} moved. Already there, so left: ${clash.map((f) => f.name).join(', ')}` : `${plural(n, 'file')} moved.`, clash.length ? 'warn' : 'good', clash.length ? 8000 : 4000);
  }
  async function move(from, to) {
    await st.folder.move(from, to);
    const e = st.eds.get(from); if (e) { st.eds.delete(from); st.eds.set(to, e); }
    if (st.ticked.delete(from)) st.ticked.add(to);
    if (st.sel?.path === from) st.sel = { path: to };
  }
  async function newFolder() {
    const r = await formDialog('New folder', [{ key: 'name', label: 'Name', value: '', maxlength: P.name.length }, { key: 'in', label: 'In', type: 'select', value: st.dir && !inBackup(st.dir) ? st.dir : '', options: folderOptions() }], 'Make', P.name.help); if (!r) return;
    const name = typedName(String(r.name)); if (!name) return;
    if ([...name].some((c) => !P.name.chars(c.charCodeAt(0))) || !safeName(name)) throw new Error(`"${name}" cannot be a folder's name on the ${M}.`);
    await st.folder.makeFolder(joinPath(r.in, name)); await read(); st.dir = joinPath(r.in, name); st.opts.into = st.dir; refresh();
  }
  async function removeFolder(path) {
    const inside = st.files.filter((f) => low(f.path).startsWith(`${low(path)}/`)); const other = inside.filter((f) => kindOf(f) !== 'audio');
    if (other.length) { toast(`${path} holds files that are not samples of your own (${other[0].name}): it is kept.`, 'warn', 6000); return; }
    const subs = st.folders.filter((d) => d === path || d.startsWith(`${path}/`)).reverse();
    if (!(await dialog(`Delete the folder ${path}`, h('div.col', h('p', inside.length ? `Its ${plural(inside.length, 'file')} are deleted for good:` : 'It is empty.'), inside.length ? names(inside) : null), [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, danger: true }]))) return;
    Play.stop();
    try { await job('Deleting', async (say) => { for (const f of inside) { if (!say(f.name)) return; await st.folder.remove(f.path); } for (const d of subs) await st.folder.removeFolder(d); }); } finally { st.dir = null; await read(); refresh(); }
  }
  async function filesToLibrary(files) { // [File]
    const r = await importFiles(files); if (!r.patches.length) { toast('Nothing to add.', 'warn'); return; }
    const lib = await g.host.shell.mainLibrary(); const sub = await chooseSub(lib, `Add ${plural(r.patches.length, 'sample')} to the Head Library`, { name: `${P.model} samples`, okLabel: 'Add', device: g.entry }); if (!sub) return;
    await job('Adding to the Head Library', async (say) => { await lib.addPatches(sub, r.patches, r.samples, { onProgress: (d, n) => say(`${d}/${n}`) }); });
    toast(`${plural(r.patches.length, 'sample')} added to "${subLabel(lib.subs().find((s) => s.id === sub) ?? { name: '' })}".`, 'good');
  }

  // converting files that are already on the card
  function optionFields(o, changed) {
    const u = useOf(o.kind); const set = (k, v) => { o[k] = v; changed(); };
    const sel = (label, k, options, num = true) => h('label.field', label, h('select', { onchange: (ev) => set(k, num && ev.target.value !== 'float' ? Number(ev.target.value) : ev.target.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: v === o[k] }, t))));
    if (o.rate && !u.choices.includes(o.rate)) o.rate = 0;
    if (o.bits && !(o.bits === 'float' ? u.float : u.bits.includes(o.bits))) o.bits = 0;
    return [
      sel('For', 'kind', P.kinds.map(([k, l]) => [k, l]), false),
      sel('Sample rate', 'rate', [...(u.rates.min < u.rates.max ? [[0, 'Keep where possible']] : []), ...u.choices.map((r) => [r, `${r / 1000} kHz`])].filter(([v], i, a) => v || a.length > 1)),
      sel('Bits', 'bits', [[0, 'Keep where possible'], ...u.bits.map((b) => [b, `${b}-bit`]), ...(u.float ? [['float', '32-bit float']] : [])]),
      sel('Channels', 'mono', [['', 'As in the file'], ['mix', 'Mono: both sides mixed'], ['left', 'Mono: left side'], ['right', 'Mono: right side']], false),
      h('div.field', h('label.row', h('input', { type: 'checkbox', checked: o.norm, onchange: (ev) => set('norm', ev.target.checked) }), 'Normalize to'), h('span.row', h('input', { type: 'number', min: -30, max: 0, step: 0.1, value: String(o.db), disabled: !o.norm, 'aria-label': 'Loudest point in dB', onchange: (ev) => set('db', Math.max(-30, Math.min(0, Number(ev.target.value) || 0))) }), h('span.small.muted', 'dB'))),
    ];
  }
  async function convertTicked() {
    const list = ticked().filter((f) => !infoOf(f)?.problem && !inBackup(f.path)); const o = { ...st.opts }; const box = h('div.col'); let todo = [];
    const opts = () => ({ rate: o.rate, bits: o.bits, mono: o.mono, normalize: o.norm ? o.db : null });
    const draw = () => keepScroll(box, () => {
      todo = list.map((f) => ({ f, t: target(infoOf(f), useOf(o.kind), opts()) })); const n = todo.filter((x) => !x.t.same).length;
      clear(box).append(h('div.row.smp-fields', optionFields(o, draw)), h('p.small', n ? `${plural(n, 'file')} change; the old ones go into the folder "${backup}" first.${C ? '' : ' An AIFF file stays, and a WAV file is made beside it.'}` : 'Nothing to change.'),
        h('div.table-wrap.smp-names', h('table.list.small', h('tbody', todo.map(({ f, t }) => h('tr', h('td', f.path), h('td', formatText(infoOf(f))), h('td', t.same ? h('span.muted', 'fits as it is') : `becomes ${formatText(t)}`)))))));
    });
    draw();
    if (!(await dialog('Convert', box, [{ label: 'Cancel', value: false }, { label: 'Convert', value: true, primary: true }], { wide: true }))) return;
    const go = todo.filter((x) => !x.t.same); let n = 0;
    try {
      await job('Converting', async (say) => {
        for (const { f } of go) {
          const line = `${n + 1}/${go.length} ${f.name}`; if (!say(line)) break;
          const source = toWav(await st.folder.read(f.path)); const bytes = withLoops((await convertFile(source, infoOf(f), useOf(o.kind), opts(), () => say(line))).bytes, source); if (!bytes) break;
          if (C || /\.wav$/i.test(f.name)) { await replace(f.path, toDisk(f.path, bytes)); st.eds.delete(f.path); } else await st.folder.write(joinPath(f.dir, `${freeName(stem(f.name), f.dir)}.wav`), bytes);
          n++;
        }
      });
    } finally { await read(); refresh(); }
    toast(`${plural(n, 'file')} converted.`, 'good');
  }
  const freeName = (name, dir) => sampleName(name, P.name, new Set(st.files.filter((f) => low(f.dir) === low(dir)).map((f) => low(stem(f.name)))));

  // ------------------------------------------------------------ the editor
  async function select(sel) {
    st.sel = sel; const key = sel.path ?? sel.row;
    if (sel.bank || st.eds.has(key)) { refresh(); return; }
    const bytes = toWav(sel.path ? await st.folder.read(sel.path) : new Uint8Array(await sel.row.blob.arrayBuffer()));
    for (const [k, e] of st.eds) if (!e.edited) st.eds.delete(k); // only sounds with edits are kept
    st.eds.set(key, Object.assign(editState(readAudio(bytes), sel.path ? nameOf(sel.path) : sel.row.source), { loops: P.loops ? loopInfo(bytes)?.loops.length ?? 0 : 0 }));
    refresh();
  }
  const soundBytes = (e) => { const { bits, float } = e.sound; const b = bits < 16 ? 16 : bits; return wavBytes({ channels: e.sound.channels, rate: e.sound.rate, bits: b, float }); };
  async function saveNew(path, e) {
    const o = { ...st.opts, rate: 0, bits: 0, mono: '', norm: false }; const u = () => useOf(o.kind); const dir = inBackup(path) ? '' : dirOf(path);
    const name = h('input', { type: 'text', maxlength: P.name.length, value: freeName(stem(nameOf(path)), dir), 'aria-label': 'Name' }); const into = h('select', folderOptions().map((x) => h('option', { value: x.value, selected: x.value === dir }, x.label)));
    const info = { kind: 'wav', rate: e.sound.rate, bits: e.sound.bits, float: e.sound.float, channels: e.sound.channels.length, frames: e.sound.channels[0].length, edited: true, problem: null };
    const box = h('div.col'); const draw = () => { clear(box).append(h('div.row.smp-fields', optionFields(o, draw)), h('div.small', `Written as ${formatText(target(info, u(), o))}.`)); }; draw();
    if (!(await dialog('Save as a new file', h('div.col', h('label.field', 'Name', name), h('div.small.muted', P.name.help), h('label.field', 'Folder', into), box), [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true }], { wide: true }))) return;
    const n = typedName(name.value); if (!safeName(`${n}.wav`) || [...n].some((c) => !P.name.chars(c.charCodeAt(0)))) throw new Error(`"${n}" cannot be a file's name on the ${M}.`);
    const opts = { mono: o.mono, normalize: o.norm ? o.db : null }; const to = joinPath(into.value, `${n}.${EXT}`);
    if (await st.folder.exists(to)) throw new Error(`${n}.${EXT} is already there. Use another name.`);
    await job('Saving', async (say) => { const b = withLoops(await convert({ ...e.sound, edited: true }, target(info, u(), { ...opts, rate: o.rate, bits: o.bits }), opts, () => say(n)), toWav(await st.folder.read(path)), sameLength(e)); if (b) { await st.folder.write(to, toDisk(to, b)); await read(); } });
    toast(`${n}.${EXT} saved; ${nameOf(path)} is as it was.`, 'good');
  }
  async function overwrite(path, e) {
    if (!(await confirmDialog(`Replace ${nameOf(path)}`, `The file as it is now goes into the folder "${backup}" first. Put back brings it back.${P.sameLength && !sameLength(e) ? ` The length changed. ${P.sameLength}` : ''}`, 'Replace'))) return;
    const bytes = withLoops(soundBytes(e), toWav(await st.folder.read(path)), sameLength(e));
    await job('Replacing', async () => { await replace(path, toDisk(path, bytes)); st.eds.delete(path); await read(); });
    await select({ path }); toast(`${nameOf(path)} replaced.`, 'good');
  }
  async function partsToPlan(e, name, parts) {
    const base = sampleName(name, P.name); const { rate, bits, float, channels } = e.sound; const b = bits < 16 ? 16 : bits;
    await addPlan(parts.map(([a, z], i) => ({ source: `${partName(base, i, parts.length, P.name)}.wav`, blob: new Blob([wavBytes({ channels: channels.map((x) => x.subarray(a, z)), rate, bits: b, float })]) })));
    toast(`${plural(parts.length, 'part')} in the copy list.`, 'good');
  }

  // ------------------------------------------------------------ drawing
  const box = h('div.col'); root.append(h('div.row.obj-head', h('h1', P.label)), box);
  const planBox = h('div'); const listBox = h('div'); const detailBox = h('div');

  /** How much of the unit's memory a list of sounds takes. */
  function usage(list, kinds = P.uses) {
    if (kinds.every((u) => !u.limit)) { const mb = list.reduce((s, x) => s + (x.frames * x.channels * (x.bits ?? 16)) / 8, 0) / 1048576; return h('span.small', { title: P.limitsNote }, `${mb < 10 ? mb.toFixed(2) : Math.round(mb)} MB of the ${P.model}'s wave memory`); }
    return h('span.row.smp-usage', kinds.map((u) => { const s = memorySeconds(list, u.limit); return h('span.small' + (s > u.limit.seconds ? '.c-warn' : ''), { title: P.limitsNote }, `${u.label} ${timeText(s, s >= 60)} of ${u.limit.text}`, h('span.smp-bar', h('span', { style: { width: `${Math.min(100, (100 * s) / u.limit.seconds)}%` } }))); }));
  }
  const kindUses = (k) => { const u = useOf(k); return P.uses.includes(u) ? [u] : P.uses; };

  function drawPlan() {
    clear(planBox); if (!st.plan.length) return;
    const nm = planNames(); const busy = !!st.job; const ready = planReady(nm); const all = st.plan.every((r) => r.on);
    const sums = ready.map((r) => { const i = planInfo(r); const t = planTarget(r); return { frames: (i.frames * t.rate) / i.rate, rate: t.rate, channels: t.channels, bits: t.bits }; });
    const tick = (r, on, ev) => { const set = new Set(st.plan.filter((x) => x.on).map((x) => x.id)); tickRange(set, st.plan.map((x) => x.id), r.id, on, st.planLast, ev.shiftKey); st.planLast = r.id; for (const x of st.plan) x.on = set.has(x.id); renderPlan(); };
    const into = h('select', { onchange: (ev) => { st.opts.into = ev.target.value; renderPlan(); } }, folderOptions().map((o) => h('option', { value: o.value, selected: o.value === st.opts.into }, o.label)));
    planBox.append(h('div.card.wide.col',
      h('div.row', h('b', 'Copy list'), h('span.small.muted', `${ready.length} of ${st.plan.length} ticked`), h('span.grow'), usage(sums, kindUses(st.opts.kind))),
      h('div.row.smp-fields', optionFields(st.opts, renderPlan), canWrite() ? h('label.field', 'Into the folder', into) : null, P.replace && canWrite() ? h('label.row', { title: `The old file goes into the folder "${backup}" first` }, h('input', { type: 'checkbox', checked: !!st.opts.over, onchange: (ev) => { st.opts.over = ev.target.checked; renderPlan(); } }), 'Replace files of the same name') : null),
      h('div.table-wrap.smp-plan', h('table.list.stacked', h('thead', h('tr', h('th', h('input', { type: 'checkbox', checked: all, title: 'Tick all', onchange: (ev) => { for (const r of st.plan) r.on = ev.target.checked; renderPlan(); } })), h('th', 'File'), h('th.roomy', 'Length'), h('th.roomy', 'Now'), h('th.roomy', 'Becomes'), h('th', { title: P.name.help }, `Name on the ${M}`), h('th'))),
        h('tbody', st.plan.map((r) => {
          const i = planInfo(r); const t = planTarget(r); const { name, problem } = nm.get(r);
          const cb = h('input', { type: 'checkbox', checked: r.on, 'aria-label': `Tick ${r.source}`, onclick: (ev) => tick(r, cb.checked, ev) });
          return h('tr' + (st.sel?.row === r ? '.sel' : ''), h('td', cb), h('td.smp-name.fill', r.source, i.edited ? h('span.small.c-info', ' edited') : null, h('div.brief.small.muted', `${timeText(i.frames / i.rate)}, ${formatText(i)}; becomes ${C && t.same ? 'the same sound' : targetText(i, t)}`)), h('td.mono.small.roomy', timeText(i.frames / i.rate)), h('td.small.roomy', formatText(i)), h('td.small.roomy', C && t.same ? 'the same sound' : targetText(i, t)),
            h('td', h('input.smp-file', { type: 'text', value: name, maxlength: P.name.length, 'aria-label': `Name for ${r.source}`, onchange: (ev) => { const v = [...typedName(ev.target.value)].filter((c) => P.name.chars(c.charCodeAt(0))).join('').trim(); r.typed = v || null; renderPlan(); } }), problem ? h('div.small.c-warn', problem) : over() && fileOf(name, st.opts.into) ? replaces(r, fileOf(name, st.opts.into)) : null),
            h('td', h('span.row.smp-tight', h('button.btn.small', { title: 'Waveform and edits; the file it came from is not changed', disabled: busy, onclick: guard(() => select({ row: r }), 'Open the sample') }, 'Edit'), h('button.btn.small', { title: 'Out of the list', 'aria-label': `Take ${r.source} out of the list`, onclick: () => { st.plan = st.plan.filter((x) => x !== r); st.eds.delete(r); if (st.sel?.row === r) st.sel = null; refresh(); } }, '×'))));
        })))),
      h('div.row', canWrite() ? h('button.btn.primary', { disabled: busy || !ready.length, title: `Each file is read back and compared.${over() ? '' : ' Nothing is replaced.'}`, onclick: guard(copyPlan, 'Copy') }, `Copy ${plural(ready.length, 'file')} onto the ${M}`) : null,
        h('button.btn' + (canWrite() ? '' : '.primary'), { disabled: busy || !ready.length, title: `The converted files on this computer${ready.length > 1 ? ', as one ZIP file' : ''}; put them ${place ? `into ${place} of the ${M}` : `onto the ${M}`}`, onclick: guard(savePlan, 'Save') }, ready.length > 1 ? 'Save as ZIP' : 'Save as WAV'),
        h('button.btn', { disabled: busy, onclick: guard(async () => { if (st.plan.some((r) => st.eds.get(r)?.edited) && !(await confirmDialog('Empty the list', 'Edits made to its samples are lost.', 'Empty'))) return; for (const r of st.plan) st.eds.delete(r); st.plan = []; if (st.sel?.row) st.sel = null; refresh(); }, 'Empty the list') }, 'Empty the list'))));
  }
  function replaces(r, f) {
    const i = planInfo(r); const other = P.sameLength && Math.round((i.frames * planTarget(r).rate) / i.rate) !== infoOf(f)?.frames;
    return h(`div.small${other ? '.c-warn' : '.c-info'}`, { title: other ? P.sameLength : null }, `Replaces ${f.name}${other ? ', another length' : ''}`);
  }
  function renderPlan() { keepScroll(planBox, drawPlan); }

  function mark(f) {
    const i = infoOf(f); const kind = kindOf(f);
    if (kind === 'pack') return h('span.small.muted', P.pack.note);
    if (kind === 'bank') return i?.bank ? h('span.small', `Sample bank, ${plural(i.bank.length, 'sample')}`) : h('span.small.c-warn', i?.problem ?? '');
    if (kind === 'other' || !i) return h('span.small.muted', 'Not a sample');
    const why = P.uses.map((u) => [u, refusal(i, u)]); const ok = why.filter(([, w]) => !w);
    if (!ok.length) return h('span.small.c-warn', { title: `The ${P.model} does not take it: convert it` }, `Not taken: ${[...new Set(why.map(([, w]) => w))].join(', ')}`);
    const not = why.filter(([, w]) => w).map(([u, w]) => `${u.label}: no (${w})`).join('; ');
    return h('span.small', { title: i.extended ? `Its WAV header is the extended kind. The manual does not say whether the ${P.model} takes that. Convert saves a plain one.` : not || null }, ok.map(([u]) => u.label).join(', '), P.name.warn && stem(f.name).length > P.name.length ? h('span.c-warn', ` (${P.name.warn})`) : null, i.extended ? h('span.c-warn', ' (extended header)') : null);
  }
  function drawList() {
    clear(listBox); if (!st.folder) return;
    const q = low(st.q.trim()); const busy = !!st.job; const own = canWrite();
    const shown = st.files.filter((f) => (st.dir === null ? q || !inBackup(f.path) : f.dir === st.dir) && (!q || low(f.path).includes(q) || (kindOf(f) === 'bank' && infoOf(f)?.bank?.some((s) => low(s.name).includes(q)))));
    const audio = shown.filter((f) => kindOf(f) === 'audio').map((f) => f.path); const list = ticked(); const good = list.map(infoOf).filter((i) => i && !i.problem);
    const flip = (f, on, ev) => { tickRange(st.ticked, audio, f.path, on, st.last, ev.shiftKey); st.last = f.path; renderList(); };
    const folderRow = (d, label, n) => h('tr' + (st.dir === d ? '.sel' : ''), { onclick: () => { st.dir = d; if (d && !inBackup(d) && low(d) !== low(backup)) st.opts.into = d; else if (d === '') st.opts.into = ''; refresh(); } }, h('td.smp-name', label), h('td.mono.small', String(n)));
    const count = (d) => st.files.filter((f) => f.dir === d).length;
    const removable = own && st.dir && !P.keep.some((k) => low(k) === low(st.dir));
    listBox.append(
      h('div.row.ml-bulk', h('b', `${plural(list.length, 'file')} ticked`), good.length ? usage(good) : null, h('span.grow'),
        own ? h('button.btn.small', { disabled: busy || !list.length, onclick: guard(convertTicked, 'Convert') }, 'Convert...') : null,
        own ? h('button.btn.small', { disabled: busy || !list.length, onclick: guard(() => moveFiles(list), 'Move') }, 'Move...') : null,
        h('button.btn.small', { disabled: busy || !good.length, onclick: guard(async () => { const files = []; for (const f of list) if (!infoOf(f)?.problem) files.push(new File([toWav(await st.folder.read(f.path))], C ? `${stem(f.name)}.wav` : f.name)); await filesToLibrary(files); }, 'Head Library') }, 'To Head Library...'),
        C ? h('button.btn.small', { disabled: busy || !good.length, title: `WAV files on this computer${good.length > 1 ? ', as one ZIP file' : ''}, with loop and base note`, onclick: guard(async () => { const out = []; const all = await job('Making the files', async (say) => { for (const f of list) { if (infoOf(f)?.problem) continue; if (!say(f.name)) return; out.push({ name: `${f.dir && good.length > 1 ? `${f.dir}/` : ''}${stem(f.name)}.wav`, bytes: toWav(await st.folder.read(f.path)) }); } }); if (all) await download(out); }, 'Save') }, 'Save as WAV...') : null,
        own ? h('button.btn.small.danger', { disabled: busy || !list.length, onclick: guard(() => removeFiles(list), 'Delete') }, 'Delete...') : null,
        h('button.btn.small', { disabled: !list.length, onclick: () => { st.ticked.clear(); renderList(); } }, 'Tick none')),
      h('div.smp-panes',
        h('div.col', h('div.table-wrap.ml-table.smp-folders', h('table.list', h('tbody', folderRow(null, 'All folders', st.files.filter((f) => !inBackup(f.path)).length), folderRow('', rootName(), count('')), st.folders.map((d) => folderRow(d, h('span', { style: { display: 'block', paddingLeft: `${d.split('/').length * 0.8}em` } }, nameOf(d)), count(d)))))),
          own ? h('div.row', h('button.btn.small', { disabled: busy, onclick: guard(newFolder, 'New folder') }, 'New folder...'), removable ? h('button.btn.small.danger', { disabled: busy, onclick: guard(() => removeFolder(st.dir), 'Delete the folder') }, 'Delete folder...') : null) : null),
        h('div.table-wrap.ml-table.smp-files', h('table.list', h('thead', h('tr', h('th', h('input', { type: 'checkbox', title: 'Tick all shown', checked: !!audio.length && audio.every((p) => st.ticked.has(p)), onchange: (ev) => { for (const p of audio) { if (ev.target.checked) st.ticked.add(p); else st.ticked.delete(p); } renderList(); } })), h('th'), h('th', 'File'), h('th.roomy', 'Length'), h('th.roomy', 'Format'), h('th', 'Works for'))),
          h('tbody', shown.map((f) => {
            const i = infoOf(f); const kind = kindOf(f); const isAudio = kind === 'audio'; const fine = isAudio && i && !i.problem; const can = fine || (kind === 'bank' && i?.bank);
            const cb = isAudio ? h('input', { type: 'checkbox', checked: st.ticked.has(f.path), 'aria-label': `Tick ${f.name}`, onclick: (ev) => { ev.stopPropagation(); flip(f, cb.checked, ev); } }) : null;
            return h('tr' + (st.sel?.path === f.path ? '.sel' : ''), { onclick: guard(async (ev) => { if (ev.shiftKey && isAudio) flip(f, true, ev); else if (can) await select({ path: f.path, bank: kind === 'bank' }); }, 'Open the sample') },
              h('td', cb), h('td', fine ? h('button.btn.small', { 'aria-label': `Play ${f.name}`, title: 'Play / stop', onclick: guard(async (ev) => { ev.stopPropagation(); if (Play.playing(f.path)) { Play.stop(); return; } await Play.play(readAudio(await st.folder.read(f.path)), { key: f.path }); }, 'Play') }, icon('play')) : null),
              h('td.smp-name', f.name, st.eds.get(f.path)?.edited ? h('span.small.c-info', ' edited') : null, st.dir === null && f.dir ? h('div.small.muted', f.dir) : null, fine ? h('div.brief.small.muted', `${timeText(i.frames / i.rate)}, ${formatText(i)}`) : null),
              h('td.mono.small.roomy', fine ? timeText(i.frames / i.rate) : ''), h('td.small.roomy', fine ? formatText(i) : ''), h('td', mark(f)));
          })), shown.length ? null : h('tbody', h('tr', h('td', { colSpan: 6 }, h('span.muted', q ? 'Nothing found.' : 'No files here.'))))))));
  }
  function renderList() { keepScroll(listBox, drawList); }

  function drawDetail() {
    editor?.destroy(); editor = null; clear(detailBox);
    const s = st.sel; if (!s) return; const busy = !!st.job;
    const close = h('button.btn.small', { onclick: () => { st.sel = null; refresh(); } }, 'Close');
    if (s.bank) {
      const f = st.files.find((x) => x.path === s.path); const list = f && infoOf(f)?.bank; if (!list) return;
      const q = low(st.q.trim());
      detailBox.append(h('div.card.wide.col', h('div.row', h('b', nameOf(s.path)), h('span.small.muted', plural(list.length, 'sample')), h('span.grow'), close), shortNote(P.bank.note),
        h('div.table-wrap.smp-bank', h('table.list.small', h('thead', h('tr', h('th', '#'), h('th', 'Sample'), h('th', 'Length'), h('th', 'Format'))), h('tbody', list.map((x, i) => h('tr' + (q && low(x.name).includes(q) ? '.sel' : ''), h('td.mono.muted', String(i + 1)), h('td', x.name), h('td.mono', timeText(x.frames / x.rate)), h('td', formatText({ ...x, bits: 16, float: false })))))))));
      return;
    }
    const key = s.path ?? s.row; const e = st.eds.get(key); if (!e) return;
    const foot = h('div.row');
    const drawFoot = () => {
      const now = !!st.job; clear(foot);
      if (e.loops && !sameLength(e)) foot.append(h('span.small.c-warn', 'The length changed: the loop of the file is left out.'));
      if (s.row) foot.append(h('span.small.muted', e.edited ? 'The copy list uses the edited sound. The file it came from stays as it is.' : 'From the copy list.'));
      else {
        const wav = !!C || /\.wav$/i.test(s.path); const kept = canWrite() ? backupsOf(s.path) : [];
        foot.append(...(canWrite() ? [
          h('button.btn.small.primary', { disabled: now || !e.edited, onclick: guard(() => saveNew(s.path, e), 'Save') }, 'Save as a new file...'),
          wav && !inBackup(s.path) ? h('button.btn.small', { disabled: now || !e.edited, title: 'The file as it is now is kept in the backup folder', onclick: guard(() => overwrite(s.path, e), 'Replace') }, 'Replace the file...') : null,
          kept.length ? h('button.btn.small', { disabled: now, title: `From the folder "${backup}"`, onclick: guard(() => putBack(s.path), 'Put back') }, 'Put back...') : null] : []),
        h('button.btn.small', { disabled: now, title: 'With its edits, to convert it or copy it elsewhere', onclick: guard(async () => { await addPlan([{ source: nameOf(s.path), blob: new Blob([withLoops(soundBytes(e), toWav(await st.folder.read(s.path)), sameLength(e))]) }]); }, 'Copy list') }, 'To the copy list'),
        h('button.btn.small', { disabled: now, onclick: guard(async () => filesToLibrary([new File([withLoops(soundBytes(e), toWav(await st.folder.read(s.path)), sameLength(e))], `${stem(nameOf(s.path))}.wav`)]), 'Head Library') }, 'To Head Library...'),
        e.edited ? h('span.small.c-info', 'Not saved yet') : null);
      }
    };
    const rename = s.path && canWrite() && !inBackup(s.path) ? h('input.smp-file', { type: 'text', value: stem(nameOf(s.path)), maxlength: Math.max(P.name.length, stem(nameOf(s.path)).length), title: P.name.help, 'aria-label': 'File name', disabled: busy, onchange: guard(async (ev) => {
      const v = typedName(ev.target.value); const ext = nameOf(s.path).slice(stem(nameOf(s.path)).length); if (!v || v === stem(nameOf(s.path))) { refresh(); return; }
      const bad = v.length > P.name.length || [...v].some((c) => !P.name.chars(c.charCodeAt(0))) || !safeName(v + ext);
      if (bad) { ev.target.value = stem(nameOf(s.path)); throw new Error(`"${v}" cannot be the name. ${P.name.help}`); }
      try { await job('Renaming', () => move(s.path, joinPath(dirOf(s.path), v + ext))); } finally { await read(); refresh(); }
    }, 'Rename') }) : h('b', s.path ? nameOf(s.path) : s.row.source);
    editor = sampleEditor(e, { onChange: () => { drawFoot(); if (s.row) renderPlan(); else renderList(); }, onParts: st.job ? null : guard((parts) => partsToPlan(e, stem(s.path ? nameOf(s.path) : s.row.source), parts), 'Slices') });
    drawFoot();
    detailBox.append(h('div.card.wide.col', h('div.row', rename, editor.head, h('span.grow'), close), editor.el, foot));
    editor.render(); // now it has its width
  }

  function draw() {
    const busy = !!st.job;
    const add = [
      h('button.btn', { disabled: busy, title: 'WAV or AIFF files; each is converted to what the unit takes', onclick: guard(async () => { const f = await pickFiles('.wav,.wave,.aif,.aiff,.aifc', true); if (f?.length) await addFiles(f); }, 'Add files') }, 'Add files...'),
      h('button.btn', { disabled: busy, title: 'Every WAV and AIFF file of a folder', onclick: guard(async () => { const f = await pickFolder(); if (f.length) await addFiles(f); }, 'Add a folder') }, 'Add a folder...'),
      h('button.btn', { disabled: busy, title: 'Samples kept in the Head Library', onclick: guard(fromLibrary, 'Head Library') }, 'From the Head Library...')];
    clear(box).append(
      h('div.row', h('button.btn' + (st.folder ? '' : '.primary'), { disabled: busy, onclick: guard(open, `Open the ${M}`) }, st.folder ? `Open another ${M}...` : `Open the ${M}...`), add,
        st.folder ? h('button.btn', { disabled: busy, title: 'When files were changed outside this page', onclick: guard(() => job('Reading the folder', read), 'Read the folder') }, 'Read again') : null),
      busy ? h('div.row.small.c-info', st.job.line = h('span.grow', st.job.text), h('button.btn.small', { onclick: () => { st.job.stopped = true; st.job.line.textContent = 'Stopping...'; } }, 'Stop')) : null);
    if (!st.folder) box.append(h('div.card.wide.col', h('b', `Open the ${P.model}'s ${M}`), steps(P.open), shortNote(P.openNote)));
    else box.append(h('div.row.small', h('span', h('b', st.label), place ? ` ${place}` : null), st.folder.readOnly ? h('span.c-warn', 'Read only in this browser: use Chrome, Edge or the desktop app to change files.') : null, h('span.grow'),
      h('input', { type: 'search', placeholder: 'Search', value: st.q, 'aria-label': 'Search files and bank samples', oninput: (ev) => { st.q = ev.target.value; renderList(); } })));
    box.append(planBox, listBox, detailBox,
      h('div.card.wide.col', h('b', `On the ${P.model}`), h('div.col', st.folder ? h('details', h('summary', `Leave the ${M}`), steps(P.close)) : null, P.guide.map((x) => h('details', h('summary', x.title), steps(x.steps), x.note ? h('div.small.muted', x.note) : null)))));
    drawPlan(); drawList(); drawDetail();
  }
  const show = () => { if (alive) keepScroll(box, draw); };
  st.show = show;
  box.addEventListener('dragover', (ev) => { ev.preventDefault(); });
  box.addEventListener('drop', guard(async (ev) => { ev.preventDefault(); if (!st.job) await addFiles(await dropped(ev.dataTransfer)); }, 'Add files'));
  show();
  if (g.demo && !st.folder && !st.demoTried && P.demo) { st.demoTried = true; guard(() => use(memoryDir(`Demo ${M}`, Object.fromEntries(Object.entries(P.demo()).map(([p, b]) => [[...P.path, p].join('/'), b]))), false), `Demo ${M}`)(); }
  return { destroy() { alive = false; if (st.show === show) st.show = null; editor?.destroy(); editor = null; Play.stop(); } };
}
