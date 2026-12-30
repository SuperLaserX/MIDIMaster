// Chordcat: files (.chordcat a project, .chordset chordsets: the blocks of the USB transfer one after the other), the complete dump,
// what the USB page does, and that page.
import { h, clear, toast, confirmDialog, shortNote, dialog } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { nameInput } from '../generic/namefield.js';
import * as X from './alphatheta-chordcat-protocol.js';
import * as F from './alphatheta-chordcat-format.js';
import * as P from './alphatheta-chordcat-params.js';
import { linkOf, ready, STATE_TEXT } from './alphatheta-chordcat-link.js';

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`, when = () => new Date().toLocaleString();
const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const stopped = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'chordcat-link', ...opt });
const keep = (g, name, kind, blocks, notes) => g.host.library.put({ device: g.entry.id, name, bytes: F.joinBlocks(blocks), kind, notes });
const count = (blocks) => plural(blocks.length - 1, 'pattern');
export const project = (g) => { if (!g.objectData.project) g.setObjectData('project', F.newProject()); return g.objectData.project; };
export const chordset = (g) => { if (!g.objectData.chordset) g.setObjectData('chordset', F.newChordset()); return g.objectData.chordset; };

/** Every saved project, an entry each, and the chordsets in one entry. */
export async function completeDump(g) {
  if (!free(g)) return null;
  await ready(g); const L = linkOf(g);
  return job(g, {
    title: 'Complete dump', text: 'Every saved project and the chordsets.', direction: 'read',
    run: (io) => L.work(async () => {
      const { list } = await L.lists(), sets = await L.chordsets(), all = list.length + sets.list.length; let n = 0, none = 0;
      for (const p of list) {
        stopped(io); const blocks = await L.project(p.slot, (k, of) => { stopped(io); io.progress(n, all, `${p.name}, pattern ${Math.min(k + 1, of)} of ${of}`); }); n++;
        if (!blocks) { none++; continue; } io.tally(blocks.length * X.BLOCK); await keep(g, `Project ${p.slot + 1} ${p.name}`, 'chordcat', blocks, `${count(blocks)}, ${when()}`);
      }
      const out = []; for (const c of sets.list) { stopped(io); io.progress(n++, all, c.name); const b = await L.chordset(c.slot); if (!b) throw new Error(`The chordset ${c.name} came damaged. Try again.`); out.push(b); io.tally(X.BLOCK); }
      if (out.length) await keep(g, `Chordsets ${when()}`, 'chordset', out, plural(out.length, 'chordset'));
      if (none) toast('The project open on the Chordcat was never saved: it is not in the dump. Save it there and read again.', 'warn', 8000);
      return n;
    }),
    done: (t) => `Chordcat read (${t}): the entries are in the Branch Library.`,
  });
}
const open = (g, key, d, page) => { g.setObjectData(key, d); toast(`On the ${page} page.`, 'good', 2500); };
export async function readProject(g, slot) {
  if (!free(g)) return null; await ready(g); const L = linkOf(g);
  return job(g, { title: 'Reading a project', direction: 'read', run: (io) => L.work(async () => { const b = await L.project(slot, (k, n) => { stopped(io); io.progress(k, n + 1, `Pattern ${k} of ${n}`); }); if (!b) throw new Error('This project is not saved yet. Save it on the Chordcat first.'); io.tally(b.length * X.BLOCK); g.setObjectData('project', F.blocksProject(b), { fromUnit: true }); return b.length; }), done: () => 'The project is on the Project page.' });
}
export async function addProject(g, d) {
  if (!free(g)) return null; const blocks = F.projectBlocks(d), name = F.projectName(d);
  if (!name) { toast('Give the project a name first.', 'warn'); return null; }
  if (!(await confirmDialog('Add to the Chordcat', `Add "${name}" (${count(blocks)}) as a new project? It goes to a free place: nothing on the Chordcat is replaced. Load it there to play it.`, 'Add'))) return null;
  await ready(g); const L = linkOf(g); let slot = 0;
  return job(g, { title: 'Adding a project', stopped: 'Stopped. The Chordcat kept nothing of it.', run: (io) => L.work(async () => { slot = await L.addProject(blocks, (k, n) => { stopped(io); io.progress(k, n, `Block ${k + 1} of ${n}`); }); io.tally(blocks.length * X.BLOCK); return blocks.length; }), done: () => `Added as project ${slot + 1} and read back.` });
}
export async function addChordsets(g, list) {
  if (!free(g)) return null;
  if (!(await confirmDialog('Add to the Chordcat', `Add ${list.length === 1 ? `the chordset "${F.chordsetName(list[0])}"` : plural(list.length, 'chordset')}? They go to free places: nothing on the Chordcat is replaced.`, 'Add'))) return null;
  await ready(g); const L = linkOf(g);
  return job(g, { title: 'Adding chordsets', stopped: 'Stopped. The chordsets sent already stay.', run: (io) => L.work(async () => { let n = 0; for (const d of list) { stopped(io); io.progress(n++, list.length, F.chordsetName(d)); await L.addChordset(F.chordsetBlock(d)); io.tally(X.BLOCK); } return n; }), done: (t) => `Added to the Chordcat and read back (${t}).` });
}
/** The same dialog for both: a name, then a copy into the Branch Library, then the new name, read back. */
async function rename(g, what, item, size, copy, write) {
  if (!free(g)) return; let name = item.name; await ready(g); const L = linkOf(g);
  const ok = await dialog(`Rename ${what} ${item.slot + 1}`, h('div.col', nameInput({ length: size }, name, (t) => { name = t; }, { label: 'Name' }), h('p.small', 'It is read first and kept in the Branch Library.')), [{ label: 'Cancel', value: false }, { label: 'Rename', value: true, primary: true }]);
  name = name.trim(); if (!ok || !name || name === item.name) return;
  await L.work(async () => { await copy(L); await write(L, name); }); toast('Renamed and read back.', 'good');
}
export const renameProject = (g, p) => rename(g, 'project', p, 12, async (L) => { const b = await L.project(p.slot); if (!b) throw new Error('This project could not be read: nothing was changed.'); await keep(g, `Project ${p.slot + 1} ${p.name}`, 'chordcat', b, `Before it was renamed, ${when()}`); }, (L, t) => L.renameProject(p.slot, t));
export const renameChordset = (g, c) => rename(g, 'chordset', c, 15, async (L) => { const b = await L.chordset(c.slot); if (!b) throw new Error('This chordset could not be read: nothing was changed.'); await keep(g, `Chordset ${c.slot + 1} ${c.name}`, 'chordset', [b], `Before it was renamed, ${when()}`); }, (L, t) => L.renameChordset(c.slot, t));

const placeOf = (t, p) => `track ${t + 1}, pattern ${p + 1}`;
/** The pattern selected on the unit, into the same place of the project here. */
export async function readPattern(g) {
  if (!free(g)) return; await ready(g); const L = linkOf(g), now = await L.work(() => L.pattern()), d = Uint8Array.from(project(g)), where = placeOf(now.track, now.pattern);
  if (!F.isEmpty(d, now.track, now.pattern) && !(await confirmDialog('Read the pattern', `Replace ${where} of the project here with the one on the Chordcat?`, 'Replace'))) return;
  d.set(now.data, F.patternAt(now.track, now.pattern)); d.set([now.track, now.pattern, 0], F.SHOWN); g.setObjectData('project', d); toast(`Read: ${where}. It is on the Project page, Patterns.`, 'good');
}
/** The pattern shown here, in place of the one selected on the unit. */
export async function sendPattern(g) {
  if (!free(g)) return; await ready(g); const L = linkOf(g), d = project(g), t = P.shownTrack(d), p = P.shownPattern(d), now = await L.work(() => L.pattern()), there = placeOf(now.track, now.pattern);
  if (!(await confirmDialog('Send the pattern', `Send ${placeOf(t, p)} of the project here in place of ${there}, which is selected on the Chordcat? The one there is kept in the Branch Library first. Save the project on the Chordcat to keep the change.`, 'Send', true))) return;
  const old = F.newProject(); F.setProjectName(old, 'OLD PATTERN'); old.set(now.data, F.patternAt(now.track, now.pattern));
  await keep(g, `Pattern before a send, ${there}`, 'chordcat', F.projectBlocks(old), `Only this pattern is from the Chordcat, ${when()}`);
  await L.work(() => L.sendPattern(F.patternOf(d, t, p), now)); toast(`Sent to ${there} and read back.`, 'good');
}

const nameOf = (file, ext) => String(file ?? '').replace(new RegExp(`\\.${ext}$`, 'i'), '');
const quiet = (f) => { try { return f(); } catch { return null; } };
const patches = (b) => { const p = F.readProjectFile(b); if (p) return [{ object: 'project', name: F.projectName(p), data: p, tags: [] }]; return (F.readChordsetFile(b) ?? []).map((d) => ({ object: 'chordset', name: F.chordsetName(d), data: d, tags: [] })); };
export const FILES = [
  { kind: 'chordcat', label: 'Chordcat project', accept: '.chordcat', ext: '.chordcat', patches, identify: (b, file) => { const l = F.splitBlocks(b); if (!F.isProjectBlock(l[0])) return null; const d = F.blocksProject(l); return { name: nameOf(file, 'chordcat') || F.projectName(d), notes: count(l) }; },
    actions: [{ label: 'Open', title: 'On the Project page', run: async (api, e) => open(api.g, 'project', F.readProjectFile(e.bytes), 'Project') }, { label: 'Add to unit...', title: 'As a new project in a free place', needs: 'link', run: (api, e) => addProject(api.g, F.readProjectFile(e.bytes)) }] },
  { kind: 'chordset', label: 'Chordcat chordsets', accept: '.chordset', ext: '.chordset', patches, identify: (b, file) => { const l = F.readChordsetFile(b); return l ? { name: nameOf(file, 'chordset') || F.chordsetName(l[0]), notes: plural(l.length, 'chordset') } : null; },
    actions: [{ label: 'Open...', title: 'On the Chordset page', run: async (api, e) => { const l = F.readChordsetFile(e.bytes); let i = 0; if (l.length > 1 && !(await dialog('Open a chordset', h('select', { 'aria-label': 'Chordset', onchange: (x) => { i = Number(x.target.value); } }, l.map((d, k) => h('option', { value: String(k) }, `${k + 1} ${F.chordsetName(d)}`))), [{ label: 'Cancel', value: false }, { label: 'Open', value: true, primary: true }]))) return; open(api.g, 'chordset', l[i], 'Chordset'); } }, { label: 'Add to unit...', title: 'In free places', needs: 'link', run: (api, e) => addChordsets(api.g, F.readChordsetFile(e.bytes)) }] },
];
export const readLibraryFile = (_name, b) => { const l = quiet(() => patches(b)); return l?.length ? l : null; };

export function linkPage(root, g) {
  const L = linkOf(g), box = h('div.card.col'), lists = h('div'), st = (g.chordcatLists ??= { projects: null, sets: null }); let gone = false;
  const run = (f, what = 'USB') => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, what); } finally { if (!gone) draw(); } };
  const refresh = async () => { if (L.open) await L.work(async () => { const by = (l) => ({ ...l, list: [...l.list].sort((a, b) => a.slot - b.slot) }); st.projects = by(await L.lists()); st.sets = by(await L.chordsets()); }); };
  const button = (label, title, f, off = false) => h('button.btn.small', { title, disabled: off || !L.open || !!g.job, onclick: run(f) }, label);
  const again = (f) => async () => { const j = await f(); await (j?.finished ?? null); await refresh(); };
  const table = (what, rows) => h('div.card.wide', h('h3', what), rows.length ? h('table.list', h('tbody', rows)) : h('div.empty', 'None.'));
  const draw = () => {
    const busy = L.state === 'opening', off = !L.open || !!g.job;
    clear(box).append(h('strong', STATE_TEXT[L.state]), ...(L.why ? [h('div.c-warn.small', L.why)] : []),
      h('div.row.wrap', L.open ? h('button.btn', { disabled: !!g.job, onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: busy || L.state === 'unsupported', title: 'Select the Chordcat in the list that opens', onclick: run(async () => { await L.connect(); await refresh(); }) }, 'Connect'),
        h('button.btn', { disabled: off, title: 'Every saved project and the chordsets, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump'),
        h('button.btn', { disabled: off, title: 'The pattern selected on the Chordcat, into the project here', onclick: run(() => readPattern(g)) }, 'Read pattern'),
        h('button.btn', { disabled: off, title: 'The pattern shown on the Project page, in place of the one selected on the Chordcat', onclick: run(() => sendPattern(g)) }, 'Send pattern...'),
        h('button.btn', { disabled: off, title: 'Read the lists again', onclick: run(refresh) }, 'Refresh')));
    clear(lists); if (!L.open || !st.projects) return;
    const { list, free: places, freePatterns, current } = st.projects;
    lists.append(
      table(`Projects (${places} free places, ${freePatterns} free patterns)`, list.map((p) => { const own = p.slot >= X.FIRST_OWN, here = p.slot === current; return h('tr', h('td.mono', String(p.slot + 1)), h('td', p.name, here ? h('span.muted', ' (open on the Chordcat)') : null), h('td.small', plural(p.patterns, 'pattern')), h('td', h('div.row', button('Open', 'Read the saved project into the Project page', () => readProject(g, p.slot)), own ? button('Rename...', here ? 'This project is open on the Chordcat: rename it there' : 'A copy is kept first', again(() => renameProject(g, p)), here) : null))); })),
      table(`Chordsets (${st.sets.free} free places)`, st.sets.list.map((c) => h('tr', h('td.mono', String(c.slot + 1)), h('td', c.name), h('td', h('div.row', button('Open', 'Read it into the Chordset page', async () => { const b = await L.work(() => L.chordset(c.slot)); if (!b) throw new Error('This chordset came damaged. Try again.'); open(g, 'chordset', F.blockChordset(b), 'Chordset'); }), button('Rename...', 'A copy is kept first', again(() => renameChordset(g, c)))))))));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB')),
    h('p', 'Reads projects and chordsets, and adds new ones in free places. Checked with the Chordcat\'s own firmware 1.41 in an emulator only, not with a real Chordcat: save your project there and make a complete dump first.'),
    shortNote('Connect the Chordcat by USB and close other programs that use it. Stop playback on the Chordcat before a transfer. What you did not save on the Chordcat is not read. To delete a project or a chordset, use the menu of the Chordcat. Windows and macOS need no driver. On Linux, allow the unit with a udev rule: SUBSYSTEM=="hidraw", ATTRS{idVendor}=="2b73", ATTRS{idProduct}=="0049", TAG+="uaccess".'),
    box, lists);
  draw(); if (L.open && !st.projects && !g.job) run(refresh)();
  let was = !!g.job; const offs = [L.on('change', draw), g.on('job', () => { const end = was && !g.job; was = !!g.job; draw(); if (end && L.open) run(refresh)(); })];
  return { destroy: () => { gone = true; offs.forEach((f) => f()); } };
}
