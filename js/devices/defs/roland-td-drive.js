// Roland drum modules with kit files and backups on a USB memory (TD-15, TD-11, HPD-20, TD-30): the memory (or a copy of it) in the editor, in the folder Roland/<model>,
// and the page that lists it. Every file written is read back and compared; the file it replaced is kept for Put back.
//   tdDrive(F)   F: the file functions of a family (roland-td15-files.js, roland-hpd20-files.js); what a backup's content is, only they know. What a family has more:
//                F.NUMBER, F.noText(kind, n)   other file names and numbers; F.LOAD = [line, more]: how the unit loads them; F.SAVE: how it saves a backup
//                F.OTHERS = { key: [list, one, page] }   other parts of a backup, with F.partIn(memory, key, i), F.withPart(memory, key, i, d), F.PARTS[key].count
//                F.patternFile                 pattern files too (kind 'pattern')
//                F.programOf(memory, k)        the program change of a kit is set in the setup; else kit k has program k, from 129 on with bank select
//                F.PTN                         words for them (roland-td-ptns.js); else 'pattern'
//                F.openFiles(picked, folder), F.NO_FOLDER, F.DIRS   a folder of its own way, with { folders, folder } when the memory has several sets of files; F.kitNo(k), F.MAX_FILES
//                no F.kitFile                  a unit without kit files: kits only in backups (TD-9); an empty path in F.DIRS is the folder itself
//                an error of F.ownFile with .brief   what the lists say of such a file instead of 'damaged'; F.backName(data)  a name of its own of a backup
//   hooks        { openPart(g, key, n, i), openPattern(g, n) } instead of the plain way, openLabel: the button of a pattern file; { mayLeave(g) -> bool } before another memory is opened, { onDrive(g, before, now) }
import { h, clear, toast, shortNote, confirmDialog, formDialog, keepScroll } from '../../core/ui/dom.js';
import { findFolder } from '../../core/sample/folder.js';
import { objectApi } from '../generic/objects.js';
import { openRoot, filesOf } from './roland-usb-files.js';

const EVENT = 'td-drive', three = (n) => String(n + 1).padStart(3, '0'), count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
export function tdDrive(F, hooks = {}) {
  const drives = new WeakMap(), noText = F.noText ?? ((_kind, n) => three(n)), backNo = (n) => noText('backup', n), kitNo = F.kitNo ?? three, one = F.PTN?.one ?? 'pattern', One = one[0].toUpperCase() + one.slice(1), MAPS = { kit: 'kits', backup: 'backups', pattern: 'patterns' }, NUMBER = F.NUMBER ?? { kit: new RegExp(`^kit-(\\d\\d\\d)\\.${F.EXT}$`, 'i'), backup: new RegExp(`^bkup-(\\d\\d\\d)\\.${F.EXT}$`, 'i') }, FIRST = F.kitFile || !F.patternFile ? 'kit' : 'pattern', PATH = { kit: F.kitFile, backup: F.backupFile, pattern: F.patternFile };
  const keyOf = (x) => x?.loadedKeys ?? x?.loaded ?? x; // the app, or the ctx its parameters get
  const driveOf = (g) => (g ? drives.get(keyOf(g)) ?? null : null);
  const tell = (g) => { g.emit?.(EVENT); g.emit?.('names', 'kit'); };
  const setDrive = (g, drive) => { const before = driveOf(g); drives.set(keyOf(g), drive); hooks.onDrive?.(g, before, drive); tell(g); };

  /** One file into the lists of the drive; a damaged one is listed without content. */
  async function take(dr, kind, n) {
    const map = dr[MAPS[kind]], b = await dr.read(PATH[kind](n)); dr.why.delete(kind + n); if (!b) { map.delete(n); return; }
    let f = null; try { f = F.ownFile(b, dr.m); if (f.kind !== kind) f = null; } catch (err) { if (err?.brief) dr.why.set(kind + n, err); /* else listed as damaged */ }
    map.set(n, f?.data ?? null);
  }
  /** The files in a folder the user chose: the USB memory, a copy of it, or its folder Roland/<model>. create: make the folder when it is missing. */
  async function openFolder(picked, m, create = async () => false, folder = undefined) {
    let io = F.openFiles ? await F.openFiles(picked, folder) : await openRoot(picked, m.name); if (!io && F.openFiles) throw new Error(F.NO_FOLDER);
    if (!io) {
      if (!(await create(picked.name))) throw new Error(`No folder Roland/${m.name} in there. Select the USB memory itself, or a copy of it.`);
      const top = await findFolder(picked, ['Roland']) ?? await picked.getDirectoryHandle('Roland', { create: true }); io = filesOf(await top.getDirectoryHandle(m.name, { create: true }));
    }
    const dr = { ...io, m, picked, label: picked.name || 'USB memory', kits: new Map(), backups: new Map(), patterns: new Map(), why: new Map(), open: null, setup: null, part: 'kit', at: {}, use: null, show: FIRST, before: null };
    for (const [kind, dir] of Object.entries(F.DIRS ?? { kit: 'Kit', backup: 'Backup', ...(F.patternFile ? { pattern: 'Pattern' } : {}) })) {
      const list = (await io.list(dir)).map((n) => NUMBER[kind].exec(n)).filter(Boolean).map((x) => Number(x[1]) - 1).filter((n) => n >= 0).sort((a, b) => a - b);
      for (const n of list) await take(dr, kind, n);
    }
    if (!dr.kits.size && dr.backups.size) dr.show = String([...dr.backups.keys()][0]);
    return dr;
  }
  async function chooseDrive(g, m) {
    if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single files.');
    let picked;
    try { picked = await window.showDirectoryPicker({ mode: 'readwrite', id: m.id }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
    if (hooks.mayLeave && !(await hooks.mayLeave(g))) return null;
    g.setBusy?.(1, 'Reading the USB memory');
    try { const drive = await openFolder(picked, m, (name) => confirmDialog('New folder', `${name || 'The USB memory'} has no folder Roland/${m.name}. Make it?`, 'Make')); setDrive(g, drive); return drive; } finally { g.setBusy?.(0); }
  }
  /** Another set of files of the same memory. */
  async function chooseSet(g, folder) {
    const dr = driveOf(g); if (hooks.mayLeave && !(await hooks.mayLeave(g))) return dr;
    g.setBusy?.(1, 'Reading the USB memory'); try { const next = await openFolder(dr.picked, dr.m, undefined, folder); setDrive(g, next); return next; } finally { g.setBusy?.(0); }
  }
  const bad = (dr, kind, n) => dr.why.get(kind + n)?.brief ?? 'damaged', whole = (dr, n) => dr.why.get(`backup${n}`)?.message ?? 'This backup is damaged.';
  const need = (g) => { const dr = driveOf(g); if (!dr) throw new Error('Open the USB memory first (USB memory page).'); return dr; };
  const nameIn = (data) => (data ? F.kitName(data) || '(no name)' : '(damaged)');
  /** A place of a kit: { kind: 'kit', n } = a kit file, { kind: 'backup', n, k } = kit k in a backup. */
  const same = (a, b) => !!a && !!b && a.kind === b.kind && a.n === b.n && a.k === b.k;
  const placeText = (p) => (p.kind === 'kit' ? `Kit file ${noText('kit', p.n)}` : `Backup ${backNo(p.n)}, kit ${kitNo(p.k)}`);
  function readKit(g, p) { const dr = need(g), x = (p.kind === 'kit' ? dr.kits : dr.backups).get(p.n); if (!x) throw new Error(`${placeText(p)} is ${bad(dr, p.kind, p.n)}.`); return p.kind === 'kit' ? F.kitOf(x) : F.kitIn(x, p.k); }
  function openKit(g, p) { const d = readKit(g, p); const dr = need(g); dr.open = p; if (p.kind === 'backup') dr.use = p.n; g.setObjectData('kit', d); tell(g); return d; }
  function openSetup(g, n) { const dr = need(g), x = dr.backups.get(n); if (!x) throw new Error(`Backup ${backNo(n)} is ${bad(dr, 'backup', n)}.`); const d = F.setupIn(x); dr.setup = dr.use = n; g.setObjectData('setup', d); tell(g); return d; }
  const goodBackups = (dr) => [...dr.backups].filter(([, x]) => x).map(([n]) => n);

  async function replace(g, kind, n, data, what) {
    const dr = need(g), path = PATH[kind](n), old = await dr.read(path);
    await dr.write(path, F.writeFile(dr.m, kind, data)); dr.before = old ? { kind, n, bytes: old, what } : null; await take(dr, kind, n); tell(g);
  }
  async function reread(g, kind, n) { await take(need(g), kind, n); tell(g); }
  /** All places a kit can go to: the kit files, a new one, the kits of each backup. */
  function places(dr) {
    let free = F.kitFile ? 0 : Infinity; while (dr.kits.has(free)) free++;
    return [...[...dr.kits].map(([n, x]) => ({ p: { kind: 'kit', n }, text: `${placeText({ kind: 'kit', n })}: ${nameIn(x)}`, old: true })), ...(free < (F.MAX_FILES ?? Infinity) ? [{ p: { kind: 'kit', n: free }, text: `${placeText({ kind: 'kit', n: free })}: new`, old: false }] : []),
      ...goodBackups(dr).flatMap((n) => F.upTo(dr.m.kits).map((k) => ({ p: { kind: 'backup', n, k }, text: `${placeText({ kind: 'backup', n, k })}: ${nameIn(F.kitIn(dr.backups.get(n), k))}`, old: true })))];
  }
  async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
    const dr = need(g), list = places(dr); if (!list.length) throw new Error(`Kits are part of a backup, and there is none here. Save a backup on the ${dr.m.name} first (${F.SAVE}).`);
    const now = Math.max(0, list.findIndex((x) => (dr.open ? same(x.p, dr.open) : !x.old)));
    const r = await form('Save to the USB memory', [{ key: 'to', label: 'To', type: 'select', value: String(now), options: list.map((x, i) => ({ value: String(i), label: x.text })) }]);
    if (!r) return null;
    const { p, text, old } = list[Number(r.to)];
    if (old && !(await confirm('Replace the kit', `Replace ${text}?`, 'Replace'))) return null;
    await replace(g, p.kind, p.n, p.kind === 'kit' ? F.bytesOf(d) : F.withKit(dr.backups.get(p.n), p.k, d), placeText(p));
    dr.open = p; tell(g); return p;
  }
  async function saveSetup(g, d, { form = formDialog } = {}) {
    const dr = need(g), list = goodBackups(dr);
    if (!list.length) throw new Error(`The setup is part of a backup, and there is none here. Save a backup on the ${dr.m.name} first (${F.SAVE ?? 'USB MEMORY, SAVE BACKUP'}).`);
    const r = await form('Save the setup', [{ key: 'n', label: 'Into', type: 'select', value: String(list.includes(dr.setup) ? dr.setup : list[0]), options: list.map((n) => ({ value: String(n), label: `Backup ${backNo(n)}` })) }]);
    if (!r) return null;
    const n = Number(r.n); await replace(g, 'backup', n, F.withSetup(dr.backups.get(n), d), `The setup in backup ${backNo(n)}`); dr.setup = n; tell(g); return n;
  }
  // ---------------------------------------------------------------- the other parts of a backup
  function openPart(g, key, n, i) { const dr = need(g), x = dr.backups.get(n); if (!x) throw new Error(`Backup ${backNo(n)} is damaged.`); const d = F.partIn(x, key, i); dr.at[key] = { n, i }; dr.use = n; g.setObjectData(key, d); tell(g); return d; }
  async function savePart(g, key, d, { form = formDialog } = {}) {
    const dr = need(g), one = F.OTHERS[key][1], now = dr.at[key], list = goodBackups(dr).flatMap((n) => F.upTo(F.PARTS[key].count).map((i) => ({ n, i, text: `Backup ${backNo(n)}, ${one.toLowerCase()} ${i + 1}: ${F.nameOf(F.partIn(dr.backups.get(n), key, i))}` })));
    if (!list.length) throw new Error(`This is part of a backup, and there is none here. Save a backup on the ${dr.m.name} first (${F.SAVE}).`);
    const r = await form(`Save the ${one.toLowerCase()}`, [{ key: 'to', label: 'Replace', type: 'select', value: String(Math.max(0, list.findIndex((x) => x.n === now?.n && x.i === now?.i))), options: list.map((x, i) => ({ value: String(i), label: x.text })) }]);
    if (!r) return null;
    const { n, i } = list[Number(r.to)], what = `Backup ${backNo(n)}, ${one.toLowerCase()} ${i + 1}`; await replace(g, 'backup', n, F.withPart(dr.backups.get(n), key, i, d), what); dr.at[key] = { n, i }; tell(g); return what;
  }
  /** The messages that select kit k of the unit, null when none does. */
  function selectMsgs(m, ch, k, memory) {
    if (F.programOf) { const p = memory && F.programOf(memory, k); return p == null ? null : [[0xc0 | ch, p]]; }
    return m.kits > 128 ? [[0xb0 | ch, 0, k >> 7], [0xb0 | ch, 32, 0], [0xc0 | ch, k & 127]] : [[0xc0 | ch, k]];
  }
  async function putBack(g) {
    const dr = need(g), b = dr.before; if (!b) return null;
    await dr.write(PATH[b.kind](b.n), b.bytes); dr.before = null; await take(dr, b.kind, b.n); tell(g); return b.what;
  }

  // ---------------------------------------------------------------- the page
  function drivePage(root, g, def, m) {
    const obj = def.objects[0], top = h('div.obj-top.groove-top'), bar = h('div.row'), box = h('div.table-wrap.kit-wrap'); root.append(top, bar, box);
    const guard = (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError') g.error(err, what); } };
    const choose = (msgs) => () => objectApi(g, obj).send(msgs), [loadText, loadMore] = F.LOAD ?? [`On the ${m.name}, load the file under USB MEMORY: 1 KIT LOAD or LOAD BACKUP.`, 'A kit file replaces one kit. A backup replaces everything in the unit.'];
    const open = (p) => guard('Open the kit', async () => { openKit(g, p); toast(`${placeText(p)} is on the Kit page.`, 'good', 2500); });
    function render() {
      const dr = driveOf(g);
      clear(top).append(h('h1', 'USB memory'), h('button.btn.small.primary', { title: `The USB memory of the ${m.name}, or a copy of it on this computer`, onclick: guard('Open the USB memory', () => chooseDrive(g, m)) }, dr ? 'Open another one...' : 'Open the USB memory...'),
        h('button.btn.small', { disabled: !dr?.before, title: 'The file the last save replaced', onclick: guard('Put back', async () => { const t = await putBack(g); if (t) toast(`${t} is as it was before.`, 'good', 3000); }) }, 'Put back'),
        shortNote(loadText, loadMore),
        h('span.muted.small', dr ? `${dr.label}: ${F.kitFile ? `${count(dr.kits.size, 'kit file')}, ` : ''}${count(dr.backups.size, 'backup')}${F.patternFile ? `, ${count(dr.patterns.size, `${one} file`)}` : ''}` : F.kitFile ? 'Nothing open. Single files: Open kit file on the Kit page.' : 'Nothing open.'));
      clear(bar); if (!dr) { clear(box); return; }
      if (dr.show !== 'kit' && !(F.patternFile && dr.show === 'pattern') && !dr.backups.has(Number(dr.show))) dr.show = FIRST;
      const pick = h('select', { 'aria-label': 'Show', onchange: () => { dr.show = pick.value; if (dr.backups.has(Number(dr.show))) dr.use = Number(dr.show); tell(g); } }, [...(F.kitFile ? [['kit', 'Kit files']] : []), ...(F.patternFile ? [['pattern', `${One} files`]] : []), ...[...dr.backups].map(([n, x]) => [String(n), `Backup ${backNo(n)}${x ? (F.backName ? ` ${F.backName(x)}` : '') : ` (${bad(dr, 'backup', n)})`}`])].map(([v, t]) => h('option', { value: v, selected: v === dr.show }, t)));
      const inBackup = !['kit', 'pattern'].includes(dr.show), n = Number(dr.show), memory = inBackup ? dr.backups.get(n) : null;
      if (dr.folders?.length > 1) { const set = h('select', { 'aria-label': 'Folder', onchange: guard('Open the folder', async () => { await chooseSet(g, set.value); render(); }) }, dr.folders.map((n) => h('option', { value: n, selected: n === dr.folder }, n))); bar.append(h('label.field', h('span', 'Folder'), set)); }
      bar.append(h('label.field', h('span', 'Show'), pick), inBackup ? h('button.btn.small', { disabled: !memory, title: 'Triggers, MIDI and the rest of this backup', onclick: guard('Open the setup', async () => { openSetup(g, n); toast(`The setup of backup ${backNo(n)} is on the Setup page.`, 'good', 2500); }) }, 'Open its setup') : '');
      const other = inBackup && dr.part !== 'kit' ? dr.part : null;
      if (inBackup && F.OTHERS) { const part = h('select', { 'aria-label': 'Part', onchange: () => { dr.part = part.value; render(); } }, [['kit', 'Kits'], ...Object.entries(F.OTHERS).map(([k, [list]]) => [k, list])].map(([v, t]) => h('option', { value: v, selected: v === dr.part }, t))); bar.insertBefore(h('label.field', h('span', 'Part'), part), bar.lastChild); }
      if (other || dr.show === 'pattern') { listOther(dr, other, n, memory); return; }
      const rows = inBackup ? (memory ? F.upTo(m.kits).map((k) => ({ p: { kind: 'backup', n, k }, no: kitNo(k), d: F.kitIn(memory, k) })) : []) : [...dr.kits].map(([i, x]) => ({ p: { kind: 'kit', n: i }, no: noText('kit', i), d: x }));
      keepScroll(box, () => clear(box).append(rows.length ? h('table.list', h('thead', h('tr', h('th', ''), h('th', inBackup ? 'Kit' : 'Kit file'), F.subName ? h('th', 'Sub name') : '', inBackup ? h('th', { title: 'A program change over MIDI' }, `On the ${m.name}`) : '')),
        h('tbody', rows.map(({ p, no, d }) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { disabled: !d, onclick: open(p) }, same(p, dr.open) ? 'Open again' : 'Open')), h('td', `${no} ${nameIn(d)}`), F.subName ? h('td', d ? F.subName(d) : '') : '',
          inBackup ? h('td', selectButton(p.k, no, memory)) : '')))) : h('p.muted', inBackup ? whole(dr, n) : 'No kit files here yet.')));
    }
    function selectButton(k, no, memory) {
      const msgs = selectMsgs(m, g.channel, k, memory);
      return h('button.btn.small', { disabled: !g.connected || !msgs, title: msgs ? `Select kit ${no} of the ${m.name}: it must receive program changes` : 'No program change selects this kit: an earlier kit has the same number (Setup page)', onclick: choose(msgs) }, 'Select');
    }
    /** The percussion sets, trigger banks ... of a backup, or the pattern files. */
    function listOther(dr, key, n, memory) {
      const [, name, pageName] = key ? F.OTHERS[key] : [], rows = key ? (memory ? F.upTo(F.PARTS[key].count).map((i) => ({ no: String(i + 1), i, d: F.partIn(memory, key, i) })) : []) : [...dr.patterns].map(([i, x]) => ({ no: noText('pattern', i), i, d: x }));
      const go = (i) => guard('Open', async () => { if (!key) { await hooks.openPattern(g, i); return; } (hooks.openPart?.(g, key, n, i)) ?? openPart(g, key, n, i); toast(`${name} ${i + 1} is on the ${pageName} page.`, 'good', 2500); }), now = key && dr.at[key];
      keepScroll(box, () => clear(box).append(rows.length ? h('table.list', h('thead', h('tr', h('th', ''), h('th', name ?? `${One} file`))), h('tbody', rows.map(({ no, i, d }) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { disabled: !d, onclick: go(i) }, key ? (now?.n === n && now.i === i ? 'Open again' : 'Open') : hooks.openLabel ?? 'Open...')), h('td', `${no} ${d ? F.nameOf(d) || '(no name)' : `(${key ? 'damaged' : bad(dr, 'pattern', i)})`}`))))) : h('p.muted', key ? 'This backup is damaged.' : `No ${one} files here yet.`)));
    }
    const off = g.on(EVENT, render); render();
    return { destroy() { off?.(); } };
  }
  return { EVENT, tell, replace, reread, driveOf, openPart, savePart, selectMsgs, setDrive, openFolder, chooseDrive, chooseSet, placeText, readKit, openKit, openSetup, goodBackups, places, saveKit, saveSetup, putBack, drivePage };
}
