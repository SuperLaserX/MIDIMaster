// Roland drum modules with kit files and backups on a USB memory (TD-15, TD-11, HPD-20): the memory (or a copy of it) in the editor, in the folder Roland/<model>,
// and the page that lists it. Every file written is read back and compared; the file it replaced is kept for Put back.
//   tdDrive(F)   F: the file functions of a family (roland-td15-files.js, roland-hpd20-files.js); what a backup's content is, only they know
import { h, clear, toast, shortNote, confirmDialog, formDialog, keepScroll } from '../../core/ui/dom.js';
import { findFolder } from '../../core/sample/folder.js';
import { objectApi } from '../generic/objects.js';
import { openRoot, filesOf } from './roland-usb-files.js';

const EVENT = 'td-drive', three = (n) => String(n + 1).padStart(3, '0'), count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
export function tdDrive(F) {
  const drives = new WeakMap(), NUMBER = { kit: new RegExp(`^kit-(\\d\\d\\d)\\.${F.EXT}$`, 'i'), backup: new RegExp(`^bkup-(\\d\\d\\d)\\.${F.EXT}$`, 'i') }, PATH = { kit: F.kitFile, backup: F.backupFile };
  const driveOf = (g) => drives.get(g) ?? null;
  const tell = (g) => { g.emit?.(EVENT); g.emit?.('names', 'kit'); };
  const setDrive = (g, drive) => { drives.set(g, drive); tell(g); };

  /** One file into the lists of the drive; a damaged one is listed without content. */
  async function take(dr, kind, n) {
    const map = kind === 'kit' ? dr.kits : dr.backups, b = await dr.read(PATH[kind](n)); if (!b) { map.delete(n); return; }
    let f = null; try { f = F.ownFile(b, dr.m); if (f.kind !== kind) f = null; } catch { /* listed as damaged */ }
    map.set(n, f?.data ?? null);
  }
  /** The files in a folder the user chose: the USB memory, a copy of it, or its folder Roland/<model>. create: make the folder when it is missing. */
  async function openFolder(picked, m, create = async () => false) {
    let io = await openRoot(picked, m.name);
    if (!io) {
      if (!(await create(picked.name))) throw new Error(`No folder Roland/${m.name} in there. Select the USB memory itself, or a copy of it.`);
      const top = await findFolder(picked, ['Roland']) ?? await picked.getDirectoryHandle('Roland', { create: true }); io = filesOf(await top.getDirectoryHandle(m.name, { create: true }));
    }
    const dr = { ...io, m, label: picked.name || 'USB memory', kits: new Map(), backups: new Map(), open: null, setup: null, show: 'kit', before: null };
    for (const [kind, dir] of [['kit', 'Kit'], ['backup', 'Backup']]) {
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
    g.setBusy?.(1, 'Reading the USB memory');
    try { const drive = await openFolder(picked, m, (name) => confirmDialog('New folder', `${name || 'The USB memory'} has no folder Roland/${m.name}. Make it?`, 'Make')); setDrive(g, drive); return drive; } finally { g.setBusy?.(0); }
  }
  const need = (g) => { const dr = driveOf(g); if (!dr) throw new Error('Open the USB memory first (USB memory page).'); return dr; };
  const nameIn = (data) => (data ? F.kitName(data) || '(no name)' : '(damaged)');
  /** A place of a kit: { kind: 'kit', n } = a kit file, { kind: 'backup', n, k } = kit k in a backup. */
  const same = (a, b) => !!a && !!b && a.kind === b.kind && a.n === b.n && a.k === b.k;
  const placeText = (p) => (p.kind === 'kit' ? `Kit file ${three(p.n)}` : `Backup ${three(p.n)}, kit ${three(p.k)}`);
  function readKit(g, p) { const dr = need(g), x = (p.kind === 'kit' ? dr.kits : dr.backups).get(p.n); if (!x) throw new Error(`${placeText(p)} is damaged.`); return p.kind === 'kit' ? F.kitOf(x) : F.kitIn(x, p.k); }
  function openKit(g, p) { const d = readKit(g, p); need(g).open = p; g.setObjectData('kit', d); tell(g); return d; }
  function openSetup(g, n) { const dr = need(g), x = dr.backups.get(n); if (!x) throw new Error(`Backup ${three(n)} is damaged.`); const d = F.setupIn(x); dr.setup = n; g.setObjectData('setup', d); tell(g); return d; }
  const goodBackups = (dr) => [...dr.backups].filter(([, x]) => x).map(([n]) => n);

  async function replace(g, kind, n, data, what) {
    const dr = need(g), path = PATH[kind](n), old = await dr.read(path);
    await dr.write(path, F.writeFile(dr.m, kind, data)); dr.before = old ? { kind, n, bytes: old, what } : null; await take(dr, kind, n); tell(g);
  }
  /** All places a kit can go to: the kit files, a new one, the kits of each backup. */
  function places(dr) {
    let free = 0; while (dr.kits.has(free)) free++;
    return [...[...dr.kits].map(([n, x]) => ({ p: { kind: 'kit', n }, text: `${placeText({ kind: 'kit', n })}: ${nameIn(x)}`, old: true })), { p: { kind: 'kit', n: free }, text: `Kit file ${three(free)}: new`, old: false },
      ...goodBackups(dr).flatMap((n) => F.upTo(dr.m.kits).map((k) => ({ p: { kind: 'backup', n, k }, text: `${placeText({ kind: 'backup', n, k })}: ${nameIn(F.kitIn(dr.backups.get(n), k))}`, old: true })))];
  }
  async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
    const dr = need(g), list = places(dr), now = Math.max(0, list.findIndex((x) => (dr.open ? same(x.p, dr.open) : !x.old)));
    const r = await form('Save to the USB memory', [{ key: 'to', label: 'To', type: 'select', value: String(now), options: list.map((x, i) => ({ value: String(i), label: x.text })) }]);
    if (!r) return null;
    const { p, text, old } = list[Number(r.to)];
    if (old && !(await confirm('Replace the kit', `Replace ${text}?`, 'Replace'))) return null;
    await replace(g, p.kind, p.n, p.kind === 'kit' ? F.bytesOf(d) : F.withKit(dr.backups.get(p.n), p.k, d), placeText(p));
    dr.open = p; tell(g); return p;
  }
  async function saveSetup(g, d, { form = formDialog } = {}) {
    const dr = need(g), list = goodBackups(dr);
    if (!list.length) throw new Error(`The setup is part of a backup, and there is none here. Save a backup on the ${dr.m.name} first (USB MEMORY, SAVE BACKUP).`);
    const r = await form('Save the setup', [{ key: 'n', label: 'Into', type: 'select', value: String(list.includes(dr.setup) ? dr.setup : list[0]), options: list.map((n) => ({ value: String(n), label: `Backup ${three(n)}` })) }]);
    if (!r) return null;
    const n = Number(r.n); await replace(g, 'backup', n, F.withSetup(dr.backups.get(n), d), `The setup in backup ${three(n)}`); dr.setup = n; tell(g); return n;
  }
  async function putBack(g) {
    const dr = need(g), b = dr.before; if (!b) return null;
    await dr.write(PATH[b.kind](b.n), b.bytes); dr.before = null; await take(dr, b.kind, b.n); tell(g); return b.what;
  }

  // ---------------------------------------------------------------- the page
  function drivePage(root, g, def, m) {
    const obj = def.objects[0], top = h('div.obj-top.groove-top'), bar = h('div.row'), box = h('div.table-wrap.kit-wrap'); root.append(top, bar, box);
    const guard = (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (err?.name !== 'AbortError') g.error(err, what); } };
    const choose = (k) => () => objectApi(g, obj).send([[0xc0 | g.channel, k]]);
    const open = (p) => guard('Open the kit', async () => { openKit(g, p); toast(`${placeText(p)} is on the Kit page.`, 'good', 2500); });
    function render() {
      const dr = driveOf(g);
      clear(top).append(h('h2', 'USB memory'), h('button.btn.small.primary', { title: `The USB memory of the ${m.name}, or a copy of it on this computer`, onclick: guard('Open the USB memory', () => chooseDrive(g, m)) }, dr ? 'Open another one...' : 'Open the USB memory...'),
        h('button.btn.small', { disabled: !dr?.before, title: 'The file the last save replaced', onclick: guard('Put back', async () => { const t = await putBack(g); if (t) toast(`${t} is as it was before.`, 'good', 3000); }) }, 'Put back'),
        shortNote(`On the ${m.name}, load the file under USB MEMORY: 1 KIT LOAD or LOAD BACKUP.`, 'A kit file replaces one kit. A backup replaces everything in the unit.'),
        h('span.muted.small', dr ? `${dr.label}: ${count(dr.kits.size, 'kit file')}, ${count(dr.backups.size, 'backup')}` : 'Nothing open. Single files: Open kit file on the Kit page.'));
      clear(bar); if (!dr) { clear(box); return; }
      if (dr.show !== 'kit' && !dr.backups.has(Number(dr.show))) dr.show = 'kit';
      const pick = h('select', { 'aria-label': 'Show', onchange: () => { dr.show = pick.value; render(); } }, [['kit', 'Kit files'], ...[...dr.backups].map(([n, x]) => [String(n), `Backup ${three(n)}${x ? '' : ' (damaged)'}`])].map(([v, t]) => h('option', { value: v, selected: v === dr.show }, t)));
      const inBackup = dr.show !== 'kit', n = Number(dr.show), memory = inBackup ? dr.backups.get(n) : null;
      bar.append(h('label.field', h('span', 'Show'), pick), inBackup ? h('button.btn.small', { disabled: !memory, title: 'Triggers, MIDI and the rest of this backup', onclick: guard('Open the setup', async () => { openSetup(g, n); toast(`The setup of backup ${three(n)} is on the Setup page.`, 'good', 2500); }) }, 'Open its setup') : '');
      const rows = inBackup ? (memory ? F.upTo(m.kits).map((k) => ({ p: { kind: 'backup', n, k }, no: three(k), d: F.kitIn(memory, k) })) : []) : [...dr.kits].map(([i, x]) => ({ p: { kind: 'kit', n: i }, no: three(i), d: x }));
      keepScroll(box, () => clear(box).append(rows.length ? h('table.list', h('thead', h('tr', h('th', ''), h('th', inBackup ? 'Kit' : 'Kit file'), h('th', 'Sub name'), inBackup ? h('th', { title: 'A program change over MIDI' }, `On the ${m.name}`) : '')),
        h('tbody', rows.map(({ p, no, d }) => h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { disabled: !d, onclick: open(p) }, same(p, dr.open) ? 'Open again' : 'Open')), h('td', `${no} ${nameIn(d)}`), h('td', d ? F.subName(d) : ''),
          inBackup ? h('td', h('button.btn.small', { disabled: !g.connected || p.k > 127, title: p.k > 127 ? 'MIDI program changes end at 128: select this kit on the unit' : `Select kit ${no} of the ${m.name} (Prog Change Rx on)`, onclick: choose(p.k) }, 'Select')) : '')))) : h('p.muted', inBackup ? 'This backup is damaged.' : 'No kit files here yet.')));
    }
    const off = g.on(EVENT, render); render();
    return { destroy() { off?.(); } };
  }
  return { EVENT, driveOf, setDrive, openFolder, chooseDrive, placeText, readKit, openKit, openSetup, goodBackups, replace, places, saveKit, saveSetup, putBack, drivePage };
}
