// opsix: the "USB link" page (korg-opsix.js def.pages) and what the program page and the Branch Library take from it,
// through the app's link bridge (korg-opsix-link.js). Reads: the connect state and why not, the 500 programs with their
// categories, Get (a stored program into the Program page), Get edit buffer, programs by bank into the Head Library (a
// background job; one sub-library per bank), a full backup into the Branch Library (.op6all, as Korg's Sound Librarian
// saves it), the favourites and global settings with their files. Writes (row 68d), each a background job that first
// reads a backup into the Branch Library: the Program page to the edit buffer or into a slot, Head Library programs
// into slots, and a Branch Library file (.op6all, .op6lib, .op6global, .op6favs: programs, favourites, global
// settings). Overwriting slots, favourites or settings asks first and names what is replaced. Without a bridge (a
// plain web host) the page says so and its buttons are disabled.

import { h, clear, toast, dialog, downloadBlob, safeFileName, shortNote, badge, keepScroll, pickFiles } from '../../core/ui/dom.js';
import { fitFor } from '../generic/sendto.js';
import { subLabel } from '../../core/ui/mainlib.js';
import { deviceRef } from '../../core/mainlib/format.js';
import { startTransfer } from '../generic/dumpjob.js';
import { patchFromObject, objectFromPatch } from '../patches.js';
import { BANKS, slotLabel, bankOf, bankSlots, linkOf, op6allFile, op6globalFile, op6favsFile, slotContainer, slotOfData, fileParts } from './korg-opsix-link.js';
import { categoryOf, unpack, nameOf } from './korg-opsix-program.js';

const TAG = 'opsix-link';
const today = () => new Date().toLocaleDateString();

/** Put program data into the Program page and show it. */
export function openProgram(g, p, from) {
  g.setObjectData('program', p.data, /^edit buffer/.test(from) ? { fromUnit: true } : { unsent: true });
  // live editing (korg-opsix-live.js) sends a program opened into the page to the edit buffer, as any change
  const sent = !!g.opsixLive?.live && !/^edit buffer/.test(from);
  toast(`${p.name || 'Program'} (${from}) is in the Program page${sent ? ' and the opsix\'s edit buffer (live); no slot changed' : '. Nothing was written to the opsix'}.`, 'good', 4000);
  g.nav('program');
}

/** Get edit buffer: the opsix's current program with its unsaved edits, into the Program page. */
export async function getEditBuffer(g) {
  const L = linkOf(g);
  g.setBusy?.(1, 'Reading the opsix edit buffer');
  try {
    const e = await L.editBuffer();
    openProgram(g, e, e.slot ? `edit buffer, from ${slotLabel(e.slot)}` : 'edit buffer');
  } finally { g.setBusy?.(0); }
}

// ------------------------------------------------------------------ Head Library
/**
 * Ask where programs go in the Head Library: {banks, mode ('each' | 'one'), sub, name} or null.
 * banks: the banks offered (0-4); ticked: the ones ticked at first.
 */
async function askHeadLibrary(g, lib, { title, banks = [0, 1, 2, 3, 4], ticked = banks, note }) {
  const boxes = BANKS.map(([b]) => h('input', { type: 'checkbox', checked: ticked.includes(b), disabled: !banks.includes(b) }));
  const modeSel = h('select', h('option', { value: 'each' }, 'Each bank its own sub-library'), h('option', { value: 'one' }, 'All into one sub-library'));
  const subs = lib.subs().sort((a, b) => (b.device?.id === g.entry.id) - (a.device?.id === g.entry.id));
  const subSel = h('select', [...subs.map((x) => h('option', { value: x.id }, subLabel(x))), h('option', { value: '', selected: true }, 'New sub-library...')]);
  const nameInp = h('input', { type: 'text', value: `${g.entry.model} programs ${today()}` });
  const nameRow = h('label.field', 'Name of the new sub-library', nameInp);
  const oneBox = h('div.col', h('label.field', 'Sub-library', subSel), nameRow);
  const sync = () => { oneBox.hidden = modeSel.value !== 'one'; nameRow.hidden = subSel.value !== ''; };
  modeSel.addEventListener('change', sync);
  subSel.addEventListener('change', sync);
  sync();
  return dialog(title, h('div.col',
    note ? h('p.small.muted', note) : null,
    h('div.row.wrap', BANKS.map(([, label], i) => h('label.row.small', boxes[i], label))),
    h('label.field', 'Sub-libraries', modeSel), oneBox), [
    { label: 'Cancel', value: null },
    { label: 'Add', primary: true, value: () => ({ banks: BANKS.filter((_, i) => boxes[i].checked).map(([b]) => b), mode: modeSel.value, sub: subSel.value, name: nameInp.value.trim() }) },
  ]);
}

/** A Head Library patch of a program: {slot, name, data}. */
function patchOf(g, p, file) {
  const obj = g.def.objects.find((o) => o.key === 'program');
  const cat = categoryOf(p.data);
  return patchFromObject(g.entry, g.def, obj, p.data, { name: p.name || `Program ${slotLabel(p.slot)}`, source: { file, slot: slotLabel(p.slot) }, tags: cat ? [cat] : [] });
}

/** Add programs (each {slot, name, data}) to the Head Library as the dialog chose: one sub-library per bank, or one. */
async function addBanks(g, lib, choice, programs, file) {
  let target = choice.mode === 'one' ? choice.sub || null : null;
  let n = 0;
  let made = 0;
  for (const [b, label] of BANKS) {
    const list = programs.filter((p) => bankOf(p.slot) === b);
    if (!list.length) continue;
    if (!target) {
      const sub = await lib.createSub(choice.mode === 'one' ? choice.name || `${g.entry.model} programs` : `${g.entry.model} ${label} ${today()}`, { device: deviceRef(g.entry) });
      made++;
      if (choice.mode === 'one') target = sub;
      await lib.addPatches(sub, list.map((p) => patchOf(g, p, file)), []);
    } else await lib.addPatches(target, list.map((p) => patchOf(g, p, file)), []);
    n += list.length;
  }
  return { n, made, target };
}

const addedText = (r, lib, choice) => `${r.n} program${r.n === 1 ? '' : 's'} added to the Head Library${choice.mode === 'one'
  ? ` ("${lib.subs().find((x) => x.id === r.target)?.name || ''}")` : ` as ${r.made} sub-librar${r.made === 1 ? 'y' : 'ies'}`}.`;

async function openHeadLibrary(g) {
  try { return await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return null; }
}

/** Programs of chosen banks from the opsix into the Head Library: a background job (status line, Stop). */
export async function banksToHeadLibrary(g, { ticked } = {}) {
  if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return; }
  const lib = await openHeadLibrary(g);
  if (!lib) return;
  const choice = await askHeadLibrary(g, lib, { title: 'Programs from the opsix to the Head Library', ticked, note: 'Read over the USB link; nothing on the opsix changes.' });
  if (!choice?.banks.length) return;
  const L = linkOf(g);
  const slots = bankSlots(choice.banks);
  startTransfer(g, {
    title: 'Reading opsix programs', text: `${slots.length} programs over the USB link, then into the Head Library.`,
    exclusive: false, hold: false, tag: TAG, direction: 'read',
    leave: 'Programs are being read from the opsix over the USB link. Leave and stop?',
    run: async (io) => {
      const programs = [];
      for (const slot of slots) {
        if (io.signal.aborted) throw new Error('Stopped.');
        const p = await L.program(slot, { signal: io.signal });
        programs.push(p);
        io.tally(p.data.length);
        io.progress(programs.length, slots.length, `${slotLabel(slot)} ${p.name}`);
      }
      return addBanks(g, lib, choice, programs, `${g.entry.model} (USB link)`);
    },
    done: () => null,
  }).then((r) => { if (r) toast(addedText(r, lib, choice), 'good', 8000); });
}

/** A full backup (500 programs, favourites, global) into the Branch Library as an .op6all entry: a background job. */
export function backupAll(g) {
  if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return; }
  const L = linkOf(g);
  const slots = bankSlots([0, 1, 2, 3, 4]);
  startTransfer(g, {
    title: 'Backing up the opsix', text: 'All 500 programs, the favourites and the global settings over the USB link (an .op6all, as the Sound Librarian saves it).',
    exclusive: false, hold: false, tag: TAG, direction: 'read',
    leave: 'The opsix is being backed up over the USB link. Leave and stop?',
    run: async (io) => {
      const favourites = (await L.favourites()).bytes;
      const global = await L.run((reads) => reads.readGlobal());
      io.tally(favourites.length + global.systemPreferences.length + global.operator6.length);
      const programs = [];
      for (const slot of slots) {
        if (io.signal.aborted) throw new Error('Stopped.');
        const p = await L.program(slot, { signal: io.signal });
        programs.push(p);
        io.tally(p.data.length);
        io.progress(programs.length, slots.length, `${slotLabel(slot)} ${p.name}`);
      }
      const bytes = op6allFile({ favourites, global, programs });
      const when = new Date();
      await g.host.library.put({ device: g.entry.id, name: `${g.entry.model} backup ${when.toLocaleString()}`, bytes, kind: 'op6all',
        notes: `500 programs, favourites and global settings, read over the USB link${L.unit?.os ? ` (OS ${L.unit.os})` : ''}` });
      return bytes.length;
    },
    done: (t) => `${g.entry.model} backed up (${t}): an .op6all entry in the Branch Library (Export there gives the file).`,
  });
}

// ------------------------------------------------------------------ writes over the link (row 68d)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const slotOptions = (list, chosen) => Array.from({ length: 500 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === chosen }, `${slotLabel(i + 1)}  ${list[i]?.name || ''}`));

/** The names the opsix has now (the list read over the link; read when not yet). */
async function namesNow(L) {
  if (!L.list) { try { await L.programList(); } catch { /* the dialog shows numbers only */ } }
  return L.list || [];
}

/** What the job's toast says of the backup the writes session read first. */
const keptText = (w) => (!w.fresh || !w.kept ? '' : w.kept.again
  ? ' The opsix was backed up first (the same as the last backup in the Branch Library).'
  : ` The opsix was backed up first: "${w.kept.name}" in the Branch Library.`);

/**
 * Ask before writing, naming what is replaced: programs [{slot, name}], favourites / global (true when sent).
 * Returns true to go on.
 */
async function confirmWrite(g, L, { title, programs = [], favourites = false, global = false, from = '' }) {
  const list = programs.length ? await namesNow(L) : [];
  const one = programs.length === 1;
  return dialog(title, h('div.col',
    from ? h('div.small.muted', `From ${from}.`) : null,
    programs.length ? h('div.c-warn', `${plural(programs.length, 'program')} replace${one ? 's' : ''} what is in ${one ? 'this slot' : 'these slots'} on the opsix:`) : null,
    programs.length ? h('div.small.mono', { style: 'max-height:16em;overflow:auto' },
      programs.map((p) => h('div', `${slotLabel(p.slot)}  ${list[p.slot - 1]?.name || ''}  ->  ${p.name || '(no name)'}`))) : null,
    favourites ? h('div.c-warn', 'The 64 favourites are replaced.') : null,
    global ? h('div.c-warn', 'The global settings are replaced (the USB network mode stays as it is).') : null,
    h('div.small.muted', 'Everything on the opsix is read first and kept in the Branch Library (.op6all).')), [
    { label: 'Cancel', value: false }, { label: 'Write', primary: true, value: true }]);
}

/**
 * A write job (background, with the status line and Stop): the writes session reads its backup first when it opens
 * (kept in the Branch Library), then steps(io, w) runs. done(result, w) -> the toast. Resolves with steps' result;
 * undefined when it was stopped or failed (the job says why; what was written before stays written).
 */
function writeTransfer(g, { title, text, steps, done }) {
  if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return Promise.resolve(undefined); }
  const L = linkOf(g);
  let said = null;
  return startTransfer(g, {
    title, text, exclusive: false, hold: false, tag: TAG, direction: 'send',
    leave: 'The opsix is being written over the USB link. Leave and stop? What was written already stays written.',
    stopped: 'Stopped. What was written already stays written; the backup is in the Branch Library.',
    run: (io) => L.writeJob(async (w) => {
      const r = await steps(io, w);
      said = done?.(r, w) ?? null;
      return r;
    }, { signal: io.signal, onProgress: (n, of) => io.progress(n, of, 'Backing up the opsix first') }),
    done: (t) => (said ? `${said} (${t})` : null),
  });
}

/** The programs [{slot, name, data}] into their slots, then the program in use loaded again if it was among them. */
async function sendPrograms(io, w, programs) {
  const written = [];
  let current = false;
  for (const p of programs) {
    if (io.signal.aborted) throw new Error('Stopped.');
    const r = await w.writes.program(slotContainer(p.data, p.slot), p.slot, { signal: io.signal });
    io.tally(r.bytes || 0);
    written.push(p.slot);
    if (r.current) current = true;
    io.progress(written.length, programs.length, `${slotLabel(p.slot)} ${r.name || p.name || ''}`);
  }
  if (current) await w.writes.reload({ signal: io.signal });
  return { written, reloaded: current };
}

const programsText = (r) => (r.written.length ? `${plural(r.written.length, 'program')} written to the opsix${r.reloaded ? ' (the program in use was loaded again)' : ''}.` : '');

/** After programs were written: the names read again (the list, the Panel page's program lists). */
async function afterPrograms(L) { try { await L.programList({ fresh: true }); } catch { /* shown when the page reads it */ } }

/** Programs [{slot, name, data}] into their slots, asking first (ask: false when the caller asked). */
export async function writePrograms(g, programs, { from = '', ask = true } = {}) {
  const L = linkOf(g);
  if (!programs.length) return undefined;
  if (ask && !(await confirmWrite(g, L, { title: `Write ${plural(programs.length, 'program')} to the opsix`, programs, from }))) return undefined;
  const r = await writeTransfer(g, {
    title: 'Writing opsix programs', text: `${plural(programs.length, 'program')} over the USB link, each read back and compared.`,
    steps: (io, w) => sendPrograms(io, w, programs),
    done: (res, w) => `${programsText(res)}${keptText(w)}`,
  });
  if (r) await afterPrograms(L);
  return r;
}

/** The Program page's program into the opsix's edit buffer: heard at once, no slot changes. */
export function sendEditBuffer(g, data) {
  const u = unpack(data);
  if (!u?.perf?.length) { toast('The Program page holds no opsix program.', 'warn'); return Promise.resolve(undefined); }
  const name = nameOf(data) || 'Program';
  return writeTransfer(g, {
    title: 'Sending to the opsix edit buffer', text: `"${name}" over the USB link; no slot changes.`,
    steps: async (io, w) => {
      const r = await w.writes.edit(u.perf, { signal: io.signal });
      io.tally(r.bytes || 0);
      io.progress(1, 1, name);
      return r;
    },
    done: (r, w) => `"${name}" is in the opsix edit buffer; no slot changed (Write on the opsix stores it).${keptText(w)}`,
  });
}

/**
 * The Generator's Play (and its morpher as it moves): a program into the edit buffer, quietly (no job, no toast). The
 * first write of a writes session reads the backup first (shown on the status line).
 */
export async function playOverLink(g, data) {
  const u = unpack(data);
  if (!u?.perf?.length) return undefined;
  // while the Program page edits live: through its live session (no full backup needed for the edit buffer)
  const r = g.opsixLive?.live ? await g.opsixLive.play(u.perf) : null;
  if (r) return r;
  const L = linkOf(g);
  let busy = false;
  try {
    return await L.writeJob((w) => w.writes.edit(u.perf), {
      onProgress: (n, of) => { busy = true; g.setBusy?.(1, `Backing up the opsix before the first write: ${Math.round((n / of) * 100)} %`); },
    });
  } finally { if (busy) g.setBusy?.(0); }
}

/** The Program page's program into a slot: one dialog names the slot and what it replaces. */
export async function writeToSlot(g, data) {
  if (!unpack(data)?.perf?.length) { toast('The Program page holds no opsix program.', 'warn'); return undefined; }
  const L = linkOf(g);
  const list = await namesNow(L);
  const own = slotOfData(data);
  const name = nameOf(data) || 'Program';
  const sel = h('select', slotOptions(list, own || L.current?.slot || 1));
  const warn = h('div.c-warn');
  const show = () => { const s = Number(sel.value); warn.textContent = `This replaces ${slotLabel(s)}${list[s - 1]?.name ? ` "${list[s - 1].name}"` : ''} on the opsix.`; };
  sel.addEventListener('change', show);
  show();
  const slot = await dialog(`Write "${name}" to the opsix`, h('div.col',
    h('label.field', 'Program slot', sel), own ? h('div.small.muted', `It was read from ${slotLabel(own)}.`) : null, warn,
    h('div.small.muted', 'Everything on the opsix is read first and kept in the Branch Library (.op6all).')), [
    { label: 'Cancel', value: null }, { label: 'Write', primary: true, value: () => Number(sel.value) }]);
  if (!slot) return undefined;
  return writePrograms(g, [{ slot, name, data }], { from: 'the Program page', ask: false });
}

/** Head Library programs (an opsix's, or another model's through the translators) into slots from a first slot on. */
export async function headLibraryToOpsix(g) {
  const lib = await openHeadLibrary(g);
  if (!lib) return undefined;
  const obj = g.def.objects.find((o) => o.key === 'program');
  const rows = (await lib.allRows()).filter((r) => fitFor(g, r)?.obj === obj);
  if (!rows.length) { toast('Nothing in the Head Library loads as an opsix program.', 'warn', 6000); return undefined; }
  const L = linkOf(g);
  const list = await namesNow(L);
  const subs = lib.subs().filter((s) => rows.some((r) => r.sub === s.id));
  const of = (sub) => rows.filter((r) => r.sub === sub);
  const subSel = h('select', subs.map((s) => h('option', { value: s.id }, `${subLabel(s)} (${of(s.id).length})`)));
  const startSel = h('select', slotOptions(list, 1));
  const info = h('div.small');
  const show = () => {
    const n = of(subSel.value).length;
    const a = Number(startSel.value);
    const fit = Math.min(n, 501 - a);
    const translated = of(subSel.value).slice(0, fit).filter((r) => fitFor(g, r)?.mode === 'translate').length;
    info.textContent = `${plural(fit, 'program')} into ${slotLabel(a)}${fit > 1 ? ` - ${slotLabel(a + fit - 1)}` : ''}${fit < n ? `; ${n - fit} do not fit and are left out` : ''}${translated ? `; ${translated} translated from another model` : ''}.`;
  };
  subSel.addEventListener('change', show);
  startSel.addEventListener('change', show);
  show();
  const choice = await dialog('Head Library programs to the opsix', h('div.col',
    h('label.field', 'Sub-library', subSel), h('label.field', 'First slot', startSel), info), [
    { label: 'Cancel', value: null }, { label: 'Next...', primary: true, value: () => ({ sub: subSel.value, start: Number(startSel.value) }) }]);
  if (!choice) return undefined;
  const programs = [];
  for (const r of of(choice.sub).slice(0, 501 - choice.start)) {
    const patch = await lib.getPatch(r.sub, r.id);
    const res = patch ? objectFromPatch(g.entry, g.def, obj, patch) : null;
    if (res?.data) programs.push({ slot: choice.start + programs.length, name: nameOf(res.data) || patch.name, data: res.data });
  }
  if (!programs.length) { toast('None of them could be read.', 'warn'); return undefined; }
  return writePrograms(g, programs, { from: `the Head Library ("${subs.find((s) => s.id === choice.sub)?.name || ''}")` });
}

/**
 * A Sound Librarian file (a Branch Library entry, or a file opened: {name, bytes}) to the opsix: its programs (by
 * bank), favourites and global settings, as chosen; asks first, naming what is replaced. Programs, then favourites,
 * then global settings (the librarian's "Send All Data").
 */
export async function sendFile(g, e) {
  const parts = fileParts(e.bytes);
  if (!parts || (!parts.programs.length && !parts.favourites && !parts.global)) { toast('Nothing in it can go to the opsix.', 'warn'); return undefined; }
  const L = linkOf(g);
  const inBank = (b) => parts.programs.filter((p) => bankOf(p.slot) === b).length;
  const boxes = BANKS.map(([b]) => h('input', { type: 'checkbox', checked: inBank(b) > 0, disabled: !inBank(b) }));
  const favBox = h('input', { type: 'checkbox', checked: !!parts.favourites, disabled: !parts.favourites });
  const glBox = h('input', { type: 'checkbox', checked: !parts.programs.length && !parts.favourites, disabled: !parts.global });
  const choice = await dialog(`Send "${e.name}" to the opsix`, h('div.col',
    parts.programs.length ? h('div.col', h('div', `Programs (${parts.programs.length})`),
      h('div.row.wrap', BANKS.map(([b, label], i) => h('label.row.small', boxes[i], `${label}${inBank(b) ? ` (${inBank(b)})` : ''}`)))) : null,
    h('label.row', favBox, parts.favourites ? 'Favourites' : 'Favourites (not in this file)'),
    h('label.row', glBox, parts.global ? 'Global settings (the USB network mode stays as it is)' : 'Global settings (not in this file)')), [
    { label: 'Cancel', value: null },
    { label: 'Next...', primary: true, value: () => ({ banks: BANKS.filter((_, i) => boxes[i].checked).map(([b]) => b), favourites: favBox.checked, global: glBox.checked }) }]);
  if (!choice) return undefined;
  const programs = parts.programs.filter((p) => choice.banks.includes(bankOf(p.slot)));
  const favourites = choice.favourites ? parts.favourites : null;
  const global = choice.global ? parts.global : null;
  if (!programs.length && !favourites && !global) return undefined;
  if (!(await confirmWrite(g, L, { title: `Send "${e.name}" to the opsix`, programs, favourites: !!favourites, global: !!global, from: `"${e.name}"` }))) return undefined;
  const r = await writeTransfer(g, {
    title: 'Writing to the opsix', text: `"${e.name}" over the USB link, each part read back and compared.`,
    steps: async (io, w) => {
      const out = programs.length ? await sendPrograms(io, w, programs) : { written: [], reloaded: false };
      if (favourites) { const f = await w.writes.favourites(favourites, { signal: io.signal }); io.tally(favourites.length); out.favourites = f; }
      if (global) { const s = await w.writes.global(global, { signal: io.signal }); io.tally((global.systemPreferences?.length || 0) + (global.operator6?.length || 0)); out.global = s; }
      return out;
    },
    done: (res, w) => [programsText(res), res.favourites ? 'The favourites were written.' : '', res.global ? `The global settings were written (${res.global.blocks.filter((b) => b.changed.length).length ? 'some changed' : 'nothing changed'}).` : ''].filter(Boolean).join(' ') + keptText(w),
  });
  if (r?.written.length) await afterPrograms(L);
  return r;
}

/** A file from the computer (.op6all, .op6lib, .op6global, .op6favs, .op6program) to the opsix. */
export async function sendFromDisk(g) {
  const files = await pickFiles('.op6all,.op6lib,.op6global,.op6favs,.op6program', false);
  const f = files?.[0];
  if (!f) return undefined;
  return sendFile(g, { name: f.name.replace(/\.op6\w+$/i, ''), bytes: new Uint8Array(await f.arrayBuffer()) });
}

// ------------------------------------------------------------------ Branch Library entries (def.files)
async function pickProgram(list, title) {
  const sel = h('select', list.map((p, i) => h('option', { value: i }, p.label)));
  const r = await dialog(title, h('div.col', h('label.field', 'Program', sel)), [
    { label: 'Cancel', value: null }, { label: 'Open', primary: true, value: () => Number(sel.value) }]);
  return r == null ? null : list[r] ?? null;
}

/** An .op6all / .op6lib entry: one of its programs into the Program page. */
export async function openFromEntry(api, e, programsOfEntry) {
  const list = programsOfEntry(e.bytes);
  if (!list.length) { toast('No opsix program in it.', 'warn'); return; }
  const p = await pickProgram(list, `Open a program of "${e.name}"`);
  if (p) openProgram(api.g, p, e.name);
}

/** An .op6all / .op6lib entry: its programs into the Head Library, by bank of 100 (slots in the file's order). */
export async function entryToHeadLibrary(api, e, programsOfEntry) {
  const g = api.g;
  const programs = programsOfEntry(e.bytes).map((p, i) => ({ ...p, slot: i + 1 }));
  if (!programs.length) { toast('No opsix program in it.', 'warn'); return; }
  const lib = await openHeadLibrary(g);
  if (!lib) return;
  const banks = [...new Set(programs.map((p) => bankOf(p.slot)))].filter((b) => b < BANKS.length);
  const choice = await askHeadLibrary(g, lib, { title: `"${e.name}" to the Head Library`, banks });
  if (!choice?.banks.length) return;
  g.setBusy?.(1, 'Adding to the Head Library');
  try {
    const r = await addBanks(g, lib, choice, programs.filter((p) => choice.banks.includes(bankOf(p.slot))), e.name);
    toast(addedText(r, lib, choice), 'good', 6000);
  } finally { g.setBusy?.(0); }
}

// ------------------------------------------------------------------ the page
export function linkPage(root, g) {
  const L = linkOf(g);
  const st = { bank: -1, find: '', address: '', favs: null, global: null, reading: '' };
  const statusBox = h('div');
  const listBox = h('div');
  const favBox = h('div');
  const globalBox = h('div');
  const headBtns = h('div.row.wrap');
  let stopFollow = () => {};
  let gone = false;

  const usable = () => L.open;
  const disabledWhy = () => (L.state === 'no-bridge' ? L.why : 'Find the opsix first (the button above).');
  const btn = (label, title, run, { primary = false, needsOpen = true, small = false } = {}) => h(`button.btn${small ? '.small' : ''}${primary ? '.primary' : ''}`, {
    title: L.state === 'no-bridge' || (needsOpen && !usable()) ? disabledWhy() : title,
    disabled: L.state === 'no-bridge' || (needsOpen && !usable()) || !!st.reading,
    onclick: () => Promise.resolve().then(run).catch((err) => g.error(err, label)),
  }, label);

  async function reading(what, fn) {
    st.reading = what;
    renderAll();
    try { return await fn(); } finally { st.reading = ''; if (!gone) renderAll(); }
  }

  async function find() {
    await L.check({ address: st.address.trim() });
    if (L.open) { stopFollow(); stopFollow = L.follow(); await loadList(); }
  }
  const loadList = (fresh = false) => reading('Reading the program list', () => L.programList({ fresh }));
  async function get(slot) {
    const p = await reading(`Reading ${slotLabel(slot)}`, () => L.program(slot));
    openProgram(g, p, slotLabel(slot));
  }
  async function readFavs() { st.favs = await reading('Reading the favourites', () => L.favourites()); renderFavs(); }
  async function readGlobal() { st.global = await reading('Reading the global settings', () => L.global()); renderGlobal(); }

  // ---------------------------------------------------------------- parts
  function renderHead() {
    clear(headBtns).append(
      btn(L.open ? 'Find again' : 'Find the opsix', 'Look for the opsix on the USB link', find, { primary: !L.open, needsOpen: false }),
      btn('Get edit buffer', 'The opsix\'s current program with its unsaved edits, into the Program page', () => getEditBuffer(g)),
      btn('To Head Library...', 'Programs by bank into the Head Library (a background job)', () => banksToHeadLibrary(g, { ticked: st.bank >= 0 ? [st.bank] : [0, 1, 2, 3, 4] })),
      btn('Back up all', 'All programs, the favourites and the global settings into the Branch Library as an .op6all (a background job)', () => backupAll(g)),
      btn('From Head Library...', 'Head Library programs into opsix slots from a first slot on (asks first; a backup is read before writing)', () => headLibraryToOpsix(g)),
      btn('Send a file...', 'An .op6all, .op6lib, .op6global, .op6favs or .op6program to the opsix: programs, favourites, global settings (asks first; a backup is read before writing)', () => sendFromDisk(g)));
  }

  function renderStatus() {
    const kind = L.open ? 'ram' : L.state === 'checking' || L.state === 'idle' ? '' : 'warn';
    const u = L.unit;
    const addr = h('input', { type: 'text', placeholder: '169.254.x.y', value: st.address, size: 14, oninput: (e) => { st.address = e.target.value; } });
    clear(statusBox).append(h('div.card.col',
      h('div.row', badge(L.open ? 'connected' : L.state === 'no-bridge' ? 'unavailable' : L.state === 'checking' ? 'looking' : 'not connected', kind), h('span.grow', L.why || ''),
        st.reading ? h('span.small.muted', h('span.spinner'), ` ${st.reading}...`) : null),
      L.open && u ? h('div.small', `${u.product}${u.os ? `, OS ${u.os}` : ''}, at ${u.address}${u.adapter ? ` (${u.adapter})` : ''}`,
        u.checked ? null : h('span.c-warn', { title: 'The bridge was checked with other OS versions; reads should still work.' }, ' (OS not checked)')) : null,
      L.state !== 'no-bridge' ? h('details.small', h('summary', 'Address'), h('div.row', h('span.muted', 'Ask one address instead of looking:'), addr)) : null));
  }

  function renderList() {
    const list = L.list;
    if (!list) { clear(listBox).append(L.open ? h('div.card', h('div.small.muted', 'The program list is read when the opsix is found.')) : null); return; }
    const q = st.find.trim().toLowerCase();
    const rows = list.filter((p) => (st.bank < 0 || bankOf(p.slot) === st.bank) && (!q || `${p.name} ${p.category} ${p.author}`.toLowerCase().includes(q)));
    const cur = L.current?.slot;
    const bankSel = h('select', { title: 'Bank', onchange: (e) => { st.bank = Number(e.target.value); keepScroll(listBox, renderList); } },
      h('option', { value: -1, selected: st.bank < 0 }, 'All 500'), BANKS.map(([b, label]) => h('option', { value: b, selected: st.bank === b }, label)));
    const findInp = h('input', { type: 'search', placeholder: 'Filter', value: st.find, oninput: (e) => { st.find = e.target.value; const at = e.target.selectionStart; renderList(); const i = listBox.querySelector?.('input[type=search]'); i?.focus(); i?.setSelectionRange?.(at, at); } });
    clear(listBox).append(h('div.card.col',
      h('div.card-head.row', h('h2.grow', 'Programs'), bankSel, findInp,
        btn('Read again', 'Read the names and categories again', () => loadList(true), { small: true })),
      cur ? h('div.small.muted', `In use: ${slotLabel(cur)} ${L.current.name || ''}`) : null,
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', h('th', 'No.'), h('th', 'Name'), h('th', 'Category'), h('th', 'Author'), h('th', ''))),
        h('tbody', rows.map((p) => h(`tr${p.slot === cur ? '.sel' : ''}`,
          h('td.mono', slotLabel(p.slot)), h('td', p.name), h('td.small', p.category), h('td.small.muted', p.author),
          h('td', btn('Get', `Program ${slotLabel(p.slot)} into the Program page`, () => get(p.slot), { small: true })))))))));
  }

  function renderFavs() {
    const f = st.favs;
    const name = (slot) => L.list?.[slot - 1]?.name || '';
    clear(favBox).append(h('div.card.col',
      h('div.card-head.row', h('h2.grow', 'Favourites'),
        btn(f ? 'Read again' : 'Read', 'Read the 64 favourites', readFavs, { small: true }),
        f ? h('button.btn.small', { title: 'The favourites as an .op6favs file (Sound Librarian)', onclick: () => downloadBlob(op6favsFile(f.bytes), `${safeFileName(`${g.entry.model} favourites`)}.op6favs`) }, 'Save .op6favs') : null),
      f ? h('div.opsix-favs.small', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(14em,1fr));gap:2px 12px' },
        f.slots.map((slot, i) => h('div', h('span.muted.mono', `${i + 1}. `), slot ? `${slotLabel(slot)} ${name(slot)}` : h('span.muted', '-'))))
        : h('div.small.muted', 'Read shows them. Send a file... (an .op6favs or .op6all) writes them.')));
  }

  function renderGlobal() {
    const gl = st.global;
    clear(globalBox).append(h('div.card.col',
      h('div.card-head.row', h('h2.grow', 'Global settings'),
        btn(gl ? 'Read again' : 'Read', 'Read the opsix\'s global settings with its own texts', readGlobal, { small: true }),
        gl ? h('button.btn.small', { title: 'The global settings as an .op6global file (Sound Librarian)', onclick: () => downloadBlob(op6globalFile(gl), `${safeFileName(`${g.entry.model} global`)}.op6global`) }, 'Save .op6global') : null),
      gl ? h('div.table-wrap', h('table.list', h('tbody', gl.rows.map((r) => h('tr', h('td.small.muted', r.group), h('td', r.label), h('td.mono', r.text))))))
        : h('div.small.muted', 'Read shows them as the opsix does. Send a file... (an .op6global or .op6all) writes them.')));
  }

  function renderAll() {
    if (gone) return;
    renderHead();
    renderStatus();
    renderList();
    renderFavs();
    renderGlobal();
  }

  clear(root).append(
    h('div.row.obj-head', h('h1.grow', 'USB link'), headBtns),
    shortNote('Reads and writes the opsix over its USB network link: programs, the edit buffer, favourites and global settings. Before the first write, everything on the opsix is read and kept in the Branch Library; each write is read back and compared. Branch Library files (Send to the opsix...) and the Program page (Send to edit buffer, Write to slot...) write too. Sent favourites and settings are saved on the opsix at once. While the Program page shows "Live", it edits the opsix\'s edit buffer as you change it.'),
    statusBox, listBox, favBox, globalBox);
  const offs = [L.on('change', () => renderAll()), g.on('job', () => { if (!gone) renderHead(); })];
  renderAll();

  // on the first visit: look for the opsix (only when there is a bridge)
  (async () => {
    if (!(await L.probe()) || gone) return;
    if (!L.open && L.state === 'idle') await find();
    else if (L.open) { stopFollow = L.follow(); if (!L.list) await loadList(); }
  })().catch((err) => { if (!gone) g.error(err, 'USB link'); });

  return { destroy() { gone = true; offs.forEach((off) => off()); stopFollow(); } };
}
