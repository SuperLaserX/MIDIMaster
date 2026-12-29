// modwave: the "USB link" page (korg-modwave.js def.pages) and what the Performance and Program pages, the Generator
// and the Branch Library take from it, through the app's link bridge (korg-modwave-session.js: one link per editor).
//
// Reads: the connect state and why not; the unit's library by kind (performances with their categories, programs,
// wavetables, Kaoss Physics, motion sequences, lanes, effects, scales, set lists), each a list with number, name,
// factory mark and a filter; Get (a performance or program into its page), Get edit buffer; sounds into the Head
// Library (a background job: one sub-library per kind, or all in one); the complete backup into the Branch Library
// (.mwbackup); the set lists with their 64 slots; the settings in the unit's own words.
// Writes, each a background job whose writes session reads a complete backup first (kept in the Branch Library) and
// whose steps the bridge reads back: Branch Library files and Head Library sounds onto the unit (new, as copies, or
// replacing the user's), a page's sound over a user sound, rename, delete, a set list edited and written, Select on
// the modwave. Factory sounds are never replaced, renamed or deleted (their controls are greyed). Memory Protect and
// the other settings are only shown. Without a bridge (a plain web host) the page says so and its buttons are off.

import { h, clear, toast, dialog, shortNote, badge, keepScroll, pickFiles } from '../../core/ui/dom.js';
import { fitFor } from '../generic/sendto.js';
import { subLabel } from '../../core/ui/mainlib.js';
import { deviceRef, fromBase64 } from '../../core/mainlib/format.js';
import { startTransfer } from '../generic/dumpjob.js';
import { patchFromObject, objectFromPatch } from '../patches.js';
import { b64ToBytes } from '../../core/link/korg-link.js';
import * as F from './korg-modwave-files.js';
import * as PB from './korg-modwave-pb.js';
import * as M from './korg-modwave-model.js';
import { dataOfItem, soundsOf, FAMILY, NAME_LENGTH } from './korg-modwave-perf.js';
import { SET_LIST_ITEMS, editWhole } from './korg-modwave-link.js';
import { categoryNames } from './korg-modwave-categories.js';
import { slotLabel } from './korg-modwave-midi.js';
import { linkOf, writeTransfer, backupAll, editBuffer, userInfo, newUuid } from './korg-modwave-session.js';

const TAG = 'modwave-link';
const today = () => new Date().toLocaleDateString();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const no = (i) => String(i + 1).padStart(3, '0');
const hexOf = (u) => M.hex(u || []);
const sameBytes = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
const quoted = (s) => `"${String(s ?? '').trim()}"`;

/** The library's kinds as the page lists them (SOUND_TYPES numbers), in the Editor/Librarian's order. */
export const KINDS = Object.freeze([
  [5, 'Performances', 'performance'], [4, 'Programs', 'program'], [19, 'WaveTables', 'wavetable'], [18, 'Kaoss Physics', 'Kaoss Physics preset'],
  [17, 'Motion Sequences', 'motion sequence'], [13, 'Master Lanes', 'master lane'], [14, 'Timing Lanes', 'timing lane'], [15, 'Value Lanes', 'value lane'],
  [12, 'Effects', 'effect'], [8, 'Scales', 'scale'], [16, 'Set Lists', 'set list'],
]);
const kindLabel = (type) => KINDS.find((k) => k[0] === type)?.[1] ?? String(type);
const oneLabel = (type) => KINDS.find((k) => k[0] === type)?.[2] ?? 'sound';
/** 'perf' | 'prog' | null of a sound type. */
const objectOf = (type) => (type === 5 ? 'perf' : type === 4 ? 'prog' : null);
const typeOfObject = (kind) => (kind === 'perf' ? 5 : 4);
const pageOf = (kind) => (kind === 'perf' ? 'Performance' : 'Program');
const FACTORY = 'Factory sound: write-protected on the modwave. It cannot be renamed, replaced or deleted.';
const BACKED_UP = 'Everything on the modwave is read first and kept in the Branch Library (.mwbackup).';
/** Why the unit refused a step (LinkError reason) in words. */
const REFUSED = {
  locked: 'a factory sound (write-protected)', 'in-use': 'in use on the modwave', exists: 'already on the modwave', 'other-type': 'another kind of sound has its uuid',
  'no-sound': 'not a sound the modwave keeps', 'bad-block': 'the modwave refused its data', 'memory-protect': 'Memory Protect is On',
};
const isRefusal = (e) => (e?.code === 'refused' || e?.code === 'bad-request') && !e?.stopped;
const refusedText = (e) => REFUSED[e?.reason] || e?.message || 'refused';

function busy(g) {
  if (!g.job) return false;
  toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn');
  return true;
}
const safeInfo = (bytes) => { try { return PB.decode(bytes, 'ObjectInfo'); } catch { return null; } };

// ------------------------------------------------------------------ reads
/** Editor data into the Performance or Program page, shown. */
export function showSound(g, kind, data, name, from) {
  g.setObjectData(kind, data);
  toast(`${String(name || pageOf(kind)).trim()} (${from}) is in the ${pageOf(kind)} page. Nothing was written to the modwave.`, 'good', 4000);
  g.nav?.(kind);
}

/** A stored performance or program as editor data: {kind, data, name, item (the unit's container)}. */
export async function readSound(g, rowId, opt) {
  const r = await linkOf(g).run((reads) => reads.read(rowId, opt));
  const x = F.readItem(r.data);
  const data = x && dataOfItem(x);
  if (!data) throw new Error(`Row ${rowId} of the modwave is not a performance or program.`);
  return { kind: x.type === 'Performance' ? 'perf' : 'prog', data, name: String(safeInfo(x.info)?.name ?? '').trim(), item: r.data };
}

/** Get: a performance or program of the list into its page. */
export async function getSound(g, row) {
  g.setBusy?.(1, `Reading ${String(row.name).trim()}`);
  try {
    const s = await readSound(g, row.rowId);
    showSound(g, s.kind, s.data, s.name || row.name, 'from the modwave');
  } finally { g.setBusy?.(0); }
}

/** Get edit buffer: the performance in use with its unsaved edits, into the Performance page. */
export async function getEditBuffer(g) {
  g.setBusy?.(1, 'Reading the modwave edit buffer');
  try {
    const e = await editBuffer(g);
    showSound(g, 'perf', e.data, e.name, 'edit buffer');
  } finally { g.setBusy?.(0); }
}

// ------------------------------------------------------------------ Head Library
const PATCHES_A_CALL = 10; // a performance is about 2 MB as a Head Library patch (its settings listed): added a few at a time

export async function openHeadLibrary(g) {
  try { return await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return null; }
}

/**
 * Where sounds go in the Head Library: {kinds ('perf' / 'prog'), mode ('each': a sub-library per kind | 'one'), sub,
 * name} or null. counts: {perf, prog}.
 */
export async function askHeadLibrary(g, lib, { title, counts, note }) {
  const offered = ['perf', 'prog'].filter((k) => counts[k]);
  const boxes = Object.fromEntries(offered.map((k) => [k, h('input', { type: 'checkbox', checked: true })]));
  const modeSel = h('select', h('option', { value: 'each' }, 'Performances and programs each their own sub-library'), h('option', { value: 'one' }, 'All into one sub-library'));
  const subs = lib.subs().sort((a, b) => (b.device?.id === g.entry.id) - (a.device?.id === g.entry.id));
  const subSel = h('select', [...subs.map((x) => h('option', { value: x.id }, subLabel(x))), h('option', { value: '', selected: true }, 'New sub-library...')]);
  const nameInp = h('input', { type: 'text', value: `${g.entry.model} sounds ${today()}` });
  const nameRow = h('label.field', 'Name of the new sub-library', nameInp);
  const oneBox = h('div.col', h('label.field', 'Sub-library', subSel), nameRow);
  const sync = () => { oneBox.hidden = modeSel.value !== 'one'; nameRow.hidden = subSel.value !== ''; };
  modeSel.addEventListener('change', sync);
  subSel.addEventListener('change', sync);
  sync();
  return dialog(title, h('div.col',
    note ? h('p.small.muted', note) : null,
    h('div.row.wrap', offered.map((k) => h('label.row.small', boxes[k], `${k === 'perf' ? 'Performances' : 'Programs'} (${counts[k]})`))),
    offered.length > 1 ? h('label.field', 'Sub-libraries', modeSel) : null, offered.length > 1 ? oneBox : h('div.col', h('label.field', 'Sub-library', subSel), nameRow)), [
    { label: 'Cancel', value: null },
    { label: 'Add', primary: true, value: () => ({ kinds: offered.filter((k) => boxes[k].checked), mode: offered.length > 1 ? modeSel.value : 'one', sub: subSel.value, name: nameInp.value.trim() }) },
  ]);
}

/** A Head Library patch of a sound {kind, name, data, category, slot}. */
function patchOf(g, s, file) {
  const obj = g.def.objects.find((o) => o.key === s.kind);
  return patchFromObject(g.entry, g.def, obj, s.data, { name: String(s.name || pageOf(s.kind)).trim(), source: { file, ...(s.slot ? { slot: s.slot } : {}) }, tags: s.category ? [s.category] : [] });
}

/** Sounds [{kind, name, data, category, slot}] into the Head Library as the dialog chose. */
export async function addSounds(g, lib, choice, sounds, file, io = null) {
  let target = choice.mode === 'one' ? choice.sub || null : null;
  let n = 0;
  let made = 0;
  for (const kind of ['perf', 'prog']) {
    const list = sounds.filter((s) => s.kind === kind);
    if (!list.length) continue;
    let sub = target;
    if (!sub) {
      sub = await lib.createSub(choice.mode === 'one' ? choice.name || `${g.entry.model} sounds` : `${g.entry.model} ${kind === 'perf' ? 'performances' : 'programs'} ${today()}`, { device: deviceRef(g.entry) });
      made++;
      if (choice.mode === 'one') target = sub;
    }
    for (let i = 0; i < list.length; i += PATCHES_A_CALL) {
      if (io?.signal.aborted) throw new Error('Stopped.');
      await lib.addPatches(sub, list.slice(i, i + PATCHES_A_CALL).map((s) => patchOf(g, s, file)), []);
      n += Math.min(PATCHES_A_CALL, list.length - i);
      io?.progress(n, sounds.length, 'Into the Head Library');
    }
  }
  return { n, made, target };
}
export const addedText = (r, lib, choice) => `${plural(r.n, 'sound')} added to the Head Library${choice.mode === 'one'
  ? ` (${quoted(lib.subs().find((x) => x.id === r.target)?.name || choice.name)})` : ` as ${r.made} sub-librar${r.made === 1 ? 'y' : 'ies'}`}.`;

/**
 * Performances and programs from the modwave into the Head Library (a background job): rows (list entries of type 5
 * or 4), or every performance and program when none are given.
 */
export async function toHeadLibrary(g, { rows = null } = {}) {
  if (busy(g)) return undefined;
  const L = linkOf(g);
  const lib = await openHeadLibrary(g);
  if (!lib) return undefined;
  let list = rows;
  if (!list) {
    const perf = await L.soundList(5);
    const prog = await L.soundList(4);
    list = [...perf.map((x, i) => ({ ...x, type: 5, at: i })), ...prog.map((x, i) => ({ ...x, type: 4, at: i }))];
  }
  list = list.filter((x) => objectOf(x.type));
  if (!list.length) { toast('Only performances and programs go into the Head Library.', 'warn'); return undefined; }
  const counts = { perf: list.filter((x) => x.type === 5).length, prog: list.filter((x) => x.type === 4).length };
  const choice = await askHeadLibrary(g, lib, { title: 'From the modwave to the Head Library', counts, note: 'Read over the USB link; nothing on the modwave changes.' });
  if (!choice?.kinds.length) return undefined;
  const chosen = list.filter((x) => choice.kinds.includes(objectOf(x.type)));
  const r = await startTransfer(g, {
    title: 'Reading modwave sounds', text: `${plural(chosen.length, 'sound')} over the USB link, then into the Head Library.`,
    exclusive: false, hold: false, tag: TAG, direction: 'read',
    leave: 'Sounds are being read from the modwave over the USB link. Leave and stop?',
    run: async (io) => {
      const sounds = [];
      for (const x of chosen) {
        if (io.signal.aborted) throw new Error('Stopped.');
        const s = await readSound(g, x.rowId, { signal: io.signal });
        sounds.push({ kind: s.kind, name: x.name || s.name, data: s.data, category: x.category, slot: x.at !== undefined ? no(x.at) : '' });
        io.tally(s.item.length);
        io.progress(sounds.length, chosen.length * 2, String(x.name).trim());
      }
      return addSounds(g, lib, choice, sounds, `${g.entry.model} (USB link)`, { signal: io.signal, progress: (n, of, what) => io.progress(chosen.length + n, chosen.length * 2, what) });
    },
    done: () => null,
  });
  if (r) toast(addedText(r, lib, choice), 'good', 8000);
  return r || undefined;
}

/** A Branch Library entry (.mwbackup, .mwbundle, .mwperf ...): its performances and programs into the Head Library. */
export async function entryToHeadLibrary(api, e) {
  const g = api.g;
  const sounds = soundsOf(e.bytes).map((s, i) => ({ kind: s.object, name: s.name, data: s.data, category: s.category, slot: no(i) }));
  if (!sounds.length) { toast('No modwave performance or program in it.', 'warn'); return undefined; }
  const lib = await openHeadLibrary(g);
  if (!lib) return undefined;
  const choice = await askHeadLibrary(g, lib, { title: `${quoted(e.name)} to the Head Library`, counts: { perf: sounds.filter((s) => s.kind === 'perf').length, prog: sounds.filter((s) => s.kind === 'prog').length } });
  if (!choice?.kinds.length) return undefined;
  g.setBusy?.(1, 'Adding to the Head Library');
  try {
    const r = await addSounds(g, lib, choice, sounds.filter((s) => choice.kinds.includes(s.kind)), e.name);
    toast(addedText(r, lib, choice), 'good', 6000);
    return r;
  } finally { g.setBusy?.(0); }
}

// ------------------------------------------------------------------ export to the Branch Library
/** Rows of one type read from the modwave into the Branch Library: one sound as its own file, several as a bundle. */
export async function exportRows(g, rows, type) {
  if (busy(g) || !rows.length) return undefined;
  const L = linkOf(g);
  return startTransfer(g, {
    title: 'Exporting from the modwave', text: `${plural(rows.length, oneLabel(type))} over the USB link into the Branch Library.`,
    exclusive: false, hold: false, tag: TAG, direction: 'read',
    leave: 'Sounds are being read from the modwave over the USB link. Leave and stop?',
    run: async (io) => {
      const items = [];
      for (const x of rows) {
        if (io.signal.aborted) throw new Error('Stopped.');
        const r = await L.run((reads) => reads.read(x.rowId, { signal: io.signal }));
        items.push(r.data);
        io.tally(r.data.length);
        io.progress(items.length, rows.length, String(x.name).trim());
      }
      const one = items.length === 1;
      const bytes = one && type !== 16 ? F.singleFile(items[0]) : F.bundleFile(items);
      const kind = one && objectOf(type) ? 'mwsound' : one && type !== 16 ? 'mwfile' : 'mwbundle';
      const name = one ? String(rows[0].name).trim() || oneLabel(type) : `${g.entry.model} ${plural(items.length, oneLabel(type))} ${today()}`;
      await g.host.library.put({ device: g.entry.id, name, bytes, kind, notes: `${plural(items.length, oneLabel(type))}, read over the USB link${L.unit?.os ? ` (OS ${L.unit.os})` : ''}` });
      g.emit?.('library', name);
      return name;
    },
    done: (t) => `Exported into the Branch Library (${t}).`,
  });
}

// ------------------------------------------------------------------ writes: what changed
/** Rows added, gone and renamed between two lists of one type. */
export function listChanges(before = [], after = []) {
  const was = new Map(before.map((x) => [x.rowId, x]));
  const now = new Map(after.map((x) => [x.rowId, x]));
  return {
    added: after.filter((x) => !was.has(x.rowId)).map((x) => x.name),
    removed: before.filter((x) => !now.has(x.rowId)).map((x) => x.name),
    renamed: after.filter((x) => was.has(x.rowId) && was.get(x.rowId).name !== x.name).map((x) => [was.get(x.rowId).name, x.name]),
  };
}
const names = (l) => `${l.slice(0, 4).map(quoted).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}`;
export function changesText(c) {
  return [c.added.length ? `${c.added.length} new (${names(c.added)})` : '', c.removed.length ? `${c.removed.length} gone (${names(c.removed)})` : '',
    c.renamed.length ? `renamed ${c.renamed.slice(0, 4).map(([a, b]) => `${quoted(a)} to ${quoted(b)}`).join(', ')}` : ''].filter(Boolean).join('; ');
}

/** Inside a write job: the lists of types read again on the writes session (kept for the page); the changes in words. */
async function readBack(L, w, types, before) {
  const out = [];
  for (const t of types) {
    const list = await w.writes.reads.list(t);
    L.keepList(t, list);
    const text = changesText(listChanges(before[t] || [], list));
    if (text) out.push(types.length > 1 ? `${kindLabel(t)}: ${text}` : text);
  }
  try { L.set({ current: await w.writes.reads.current() }); } catch (e) { if (e?.code === 'link-lost') throw e; }
  return out.join('. ');
}
/** The lists of types as before a write (read on the writes session where the page has none). */
async function listsBefore(L, w, types) {
  const before = {};
  for (const t of types) before[t] = L.lists.get(t) || await w.writes.reads.list(t);
  return before;
}
const readBackText = (text) => (text ? ` Read back: ${text}.` : ' Read back: the lists are as before.');

// ------------------------------------------------------------------ writes: stored sounds onto the unit
/** A SoundList message again, its fields in the schema's order (name, is_system, note, items, uuid, copied_from_uuid). */
function soundListBytes(sl, { name = sl.name, items = sl.item || [], uuid = sl.uuid, copiedFrom = sl.copied_from_uuid, system = sl.is_system } = {}) {
  const f = {};
  if (name !== undefined) f.name = name;
  if (system) f.is_system = system;
  if (sl.note !== undefined) f.note = sl.note;
  f.item = items.map((it) => (it?.uuid?.length ? PB.create('SoundList.Item', { uuid: it.uuid }) : PB.create('SoundList.Item', {})));
  if (uuid?.length) f.uuid = uuid;
  if (copiedFrom?.length) f.copied_from_uuid = copiedFrom;
  return PB.encode(PB.create('SoundList', f));
}
/** A set list item whose performances were stored as copies: its slots pointed at the copies. */
function remapSetList(x, remap) {
  let sl;
  try { sl = PB.decode(x.data, 'SoundList'); } catch { return x; }
  const items = (sl.item || []).map((it) => ({ uuid: it.uuid?.length === 16 && remap.has(hexOf(it.uuid)) ? remap.get(hexOf(it.uuid)) : it.uuid }));
  return { ...x, data: soundListBytes(sl, { items }) };
}

/**
 * Stored sounds onto the modwave, asking first: which kinds, factory sounds left out, and what to do with sounds the
 * modwave has already (same uuid): store copies (Make Unique), replace the user's (Overwrite), or leave them.
 * entries: F.itemsOf entries ({type (payload), version, data, info, sound}); fresh: true for sounds made here (a new
 * uuid each). Set lists go last, pointed at the copies made of their performances. Returns the job's result.
 */
export async function sendItems(g, entries, { from = '', backup = false } = {}) {
  if (busy(g)) return undefined;
  const L = linkOf(g);
  const all = entries.filter((x) => x.sound).map((x) => ({ ...x, infoMsg: safeInfo(x.info) }));
  if (!all.length) { toast('Nothing in it is a sound the modwave keeps.', 'warn'); return undefined; }
  for (const x of all) if (x.fresh) { x.info = userInfo(x.info, { uuid: newUuid() }); x.infoMsg = safeInfo(x.info); }
  // what the modwave has of them, by uuid
  const uuids = all.map((x) => (x.infoMsg?.uuid?.length === 16 ? x.infoMsg.uuid : null));
  const here = await L.run(async (reads, session) => {
    const want = uuids.filter(Boolean);
    const ids = want.length ? await session.rowIds(want) : [];
    let k = 0;
    const rows = uuids.map((u) => (u ? ids[k++] || 0 : 0));
    const have = [...new Set(rows.filter(Boolean))];
    const recs = have.length ? await session.records(have) : [];
    return { rows, recs: new Map(recs.map((r) => [Number(r.id), r.info || {}])) };
  });
  const parts = all.map((x, i) => {
    const row = here.rows[i];
    const rec = row ? here.recs.get(row) : null;
    return { x, type: x.sound.type, name: String(x.infoMsg?.name ?? '').trim() || x.sound.label, row, hereName: String(rec?.name ?? '').trim(), hereLocked: !!rec?.write_protected, ownFactory: !!x.infoMsg?.write_protected };
  });
  const types = KINDS.map((k) => k[0]).filter((t) => parts.some((p) => p.type === t));
  const boxes = Object.fromEntries(types.map((t) => [t, h('input', { type: 'checkbox', checked: true })]));
  const anyFactory = parts.some((p) => p.ownFactory);
  const factoryBox = h('input', { type: 'checkbox', checked: true });
  const there = parts.filter((p) => p.row).length;
  const conflictSel = h('select',
    h('option', { value: 'unique', selected: !backup }, 'Store them as new copies (Make Unique)'),
    h('option', { value: 'overwrite' }, 'Replace the modwave\'s (user sounds only)'),
    h('option', { value: 'skip', selected: backup }, 'Leave the modwave\'s as they are'));
  const choice = await dialog(`Send ${from || 'sounds'} to the modwave`, h('div.col',
    h('div.row.wrap', types.map((t) => h('label.row.small', boxes[t], `${kindLabel(t)} (${parts.filter((p) => p.type === t).length})`))),
    anyFactory ? h('label.row.small', { title: 'Sounds marked write-protected in the file: the modwave\'s factory sounds. They are on every modwave already.' }, factoryBox, `Leave out factory sounds (${parts.filter((p) => p.ownFactory).length})`) : null,
    there ? h('label.field', `${plural(there, 'sound')} ${there === 1 ? 'is' : 'are'} on the modwave already (same uuid)`, conflictSel) : null), [
    { label: 'Cancel', value: null },
    { label: 'Next...', primary: true, value: () => ({ types: types.filter((t) => boxes[t].checked), factory: anyFactory && factoryBox.checked, conflict: conflictSel.value }) }]);
  if (!choice) return undefined;
  const plan = [];
  const skipped = [];
  for (const p of parts) {
    if (!choice.types.includes(p.type) || (choice.factory && p.ownFactory)) continue;
    if (!p.row) plan.push({ ...p, mode: 'new' });
    else if (choice.conflict === 'skip') skipped.push(p);
    else if (choice.conflict === 'overwrite' && p.hereLocked) skipped.push(p);
    else plan.push({ ...p, mode: choice.conflict === 'overwrite' ? 'overwrite' : 'unique' });
  }
  if (!plan.length) { toast(skipped.length ? 'Nothing to send: they are all on the modwave already.' : 'Nothing selected.', 'warn'); return undefined; }
  plan.sort((a, b) => (a.type === 16) - (b.type === 16)); // set lists last
  const over = plan.filter((p) => p.mode === 'overwrite');
  const count = (m) => plan.filter((p) => p.mode === m).length;
  const ok = await dialog(`Send ${from || 'sounds'} to the modwave`, h('div.col',
    h('div', [count('new') ? `${count('new')} new` : '', count('unique') ? `${count('unique')} as copies` : '', over.length ? `${over.length} replacing` : ''].filter(Boolean).join(', ') + '.'),
    over.length ? h('div.c-warn', `${plural(over.length, 'sound')} on the modwave ${over.length === 1 ? 'is' : 'are'} replaced:`) : null,
    over.length ? h('div.small.mono', { style: 'max-height:16em;overflow:auto' }, over.map((p) => h('div', `${kindLabel(p.type)}: ${quoted(p.hereName)}  ->  ${quoted(p.name)}`))) : null,
    skipped.length ? h('div.small.muted', `${plural(skipped.length, 'sound')} left as ${skipped.length === 1 ? 'it is' : 'they are'} on the modwave${skipped.some((p) => p.hereLocked) && choice.conflict === 'overwrite' ? ' (factory sounds are never replaced)' : ''}.`) : null,
    h('div.small.muted', BACKED_UP)), [
    { label: 'Cancel', value: false }, { label: 'Write', primary: true, value: true }]);
  if (!ok) return undefined;
  const used = [...new Set(plan.map((p) => p.type))];
  return writeTransfer(g, {
    title: 'Writing to the modwave', text: `${plural(plan.length, 'sound')} from ${from || 'the editor'} over the USB link, each read back.`,
    work: async (w, io) => {
      const before = await listsBefore(L, w, used);
      const remap = new Map();
      const out = { new: 0, unique: 0, overwrite: 0, same: 0, refused: [], current: false, skipped: skipped.length };
      let i = 0;
      for (const p of plan) {
        if (io.signal.aborted) throw new Error('Stopped.');
        const x = p.type === 16 && remap.size ? remapSetList(p.x, remap) : p.x;
        const bytes = F.writeItem({ type: x.type, version: x.version, data: x.data, info: userInfo(x.info) });
        try {
          const r = await w.writes.sound(bytes, p.mode, { signal: io.signal });
          io.tally(bytes.length);
          out[p.mode]++;
          if (p.mode === 'unique' && r.uuid && p.x.infoMsg?.uuid) remap.set(hexOf(p.x.infoMsg.uuid), b64ToBytes(r.uuid));
          if (r.unchanged) out.same++;
          if (r.current) out.current = true;
        } catch (e) {
          if (!isRefusal(e)) throw e;
          out.refused.push(`${quoted(p.name)} (${refusedText(e)})`);
        }
        io.progress(++i, plan.length, p.name);
      }
      if (out.current) await w.writes.reload({ signal: io.signal });
      out.changes = await readBack(L, w, used, before);
      return out;
    },
    done: (r) => `${sentText(r)}.${readBackText(r.changes)}`,
  });
}
function sentText(r) {
  const parts = [r.new ? `${r.new} new` : '', r.unique ? `${r.unique} as copies` : '', r.overwrite ? `${r.overwrite} replaced${r.same ? ` (${r.same} unchanged)` : ''}` : ''].filter(Boolean);
  return [parts.length ? `Written to the modwave: ${parts.join(', ')}` : 'Nothing was written',
    r.current ? 'the performance in use was loaded again' : '',
    r.refused.length ? `refused: ${r.refused.slice(0, 4).join(', ')}${r.refused.length > 4 ? ` and ${r.refused.length - 4} more` : ''}` : ''].filter(Boolean).join('; ');
}

/** A Branch Library entry or an opened file ({name, bytes}) onto the modwave: its sounds, as chosen. */
export async function sendFile(g, e) {
  let items = [];
  try { items = F.itemsOf(e.bytes); } catch { items = []; }
  let backup = false;
  try { backup = F.readFile(e.bytes instanceof Uint8Array ? e.bytes : new Uint8Array(e.bytes))?.kind === 'Backup'; } catch { backup = false; }
  return sendItems(g, items, { from: quoted(e.name), backup });
}

/** A file from the computer (any the Editor/Librarian writes) onto the modwave. */
export async function sendFromDisk(g) {
  const files = await pickFiles(F.FILE_EXTS.join(','), false);
  const f = files?.[0];
  if (!f) return undefined;
  return sendFile(g, { name: f.name.replace(/\.(mw\w+|korgscale|korgwavetable)$/i, ''), bytes: new Uint8Array(await f.arrayBuffer()) });
}

/** A stored-sound entry of editor data (for sendItems). fresh: give it a new uuid (a sound made or translated here). */
function entryOfData(d, { fresh = false, name = '' } = {}) {
  const u = M.unpack(d);
  if (!u) return null;
  const type = M.KINDS[u.kind].type;
  const info = name ? userInfo(u.info, { name: String(name).slice(0, NAME_LENGTH) }) : u.info;
  return { type, version: F.TYPE_BY_PAYLOAD.get(type)?.version ?? 0, data: Uint8Array.from(u.msg), info: Uint8Array.from(info), sound: F.TYPE_BY_PAYLOAD.get(type), fresh };
}

/** Head Library performances and programs (a modwave's, or another model's through the translators) onto the modwave. */
export async function headLibraryToModwave(g) {
  if (busy(g)) return undefined;
  const lib = await openHeadLibrary(g);
  if (!lib) return undefined;
  const objs = g.def.objects.filter((o) => o.key === 'perf' || o.key === 'prog');
  const rows = (await lib.allRows()).filter((r) => objs.includes(fitFor(g, r)?.obj));
  if (!rows.length) { toast('Nothing in the Head Library loads as a modwave performance or program.', 'warn', 6000); return undefined; }
  const subs = lib.subs().filter((s) => rows.some((r) => r.sub === s.id));
  const of = (sub) => rows.filter((r) => r.sub === sub);
  const subSel = h('select', subs.map((s) => h('option', { value: s.id }, `${subLabel(s)} (${of(s.id).length})`)));
  const sub = await dialog('Head Library sounds to the modwave', h('div.col', h('label.field', 'Sub-library', subSel),
    h('div.small.muted', 'Sounds of another model are translated and stored as new sounds.')), [
    { label: 'Cancel', value: null }, { label: 'Next...', primary: true, value: () => subSel.value }]);
  if (!sub) return undefined;
  const entries = [];
  for (const r of of(sub)) {
    const patch = await lib.getPatch(r.sub, r.id);
    const fit = fitFor(g, r);
    if (!patch || !fit) continue;
    let data = null;
    // native: the bytes as kept (a performance can be larger than the page's starting sound)
    if (fit.mode === 'native') { try { data = fromBase64(patch.native.bytes); } catch { data = null; } }
    if (!M.unpack(data || new Uint8Array(0))) data = objectFromPatch(g.entry, g.def, fit.obj, patch)?.data ?? null;
    const e = data && entryOfData(data, { fresh: fit.mode !== 'native', name: fit.mode !== 'native' ? patch.name : '' });
    if (e) entries.push(e);
  }
  if (!entries.length) { toast('None of them could be read.', 'warn'); return undefined; }
  return sendItems(g, entries, { from: `the Head Library (${quoted(subs.find((s) => s.id === sub)?.name)})` });
}

// ------------------------------------------------------------------ writes: one sound
/** A list entry, checked as a user's sound (refused with a toast when it is a factory one). */
function userRow(row, what) {
  if (!row) return false;
  if (row.writeProtected) { toast(`${quoted(row.name)} is a factory sound: it cannot be ${what}.`, 'warn', 6000); return false; }
  return true;
}

/**
 * The Performance or Program page's sound over a user sound of the modwave (in its row, with its uuid), asking first
 * and naming what it replaces. rowId: the sound chosen (else the one the page's sound came from, if it is there).
 */
export async function writeOver(g, data, { rowId = 0 } = {}) {
  const u = M.unpack(data);
  if (!u) { toast('The page holds no modwave sound.', 'warn'); return undefined; }
  if (busy(g)) return undefined;
  const L = linkOf(g);
  const type = typeOfObject(u.kind);
  const list = await L.soundList(type);
  const users = list.filter((x) => !x.writeProtected);
  if (!users.length) { toast(`The modwave has no user ${oneLabel(type)}s to replace: Store on the modwave adds one.`, 'warn', 6000); return undefined; }
  const asked = rowId && list.find((x) => x.rowId === rowId);
  if (asked && !userRow(asked, 'replaced')) return undefined;
  const own = safeInfo(u.info)?.uuid;
  const pre = asked || users.find((x) => sameBytes(x.uuid, own)) || users[0];
  const pageName = String(safeInfo(u.info)?.name ?? '').trim() || pageOf(u.kind);
  const sel = h('select', users.map((x) => h('option', { value: x.rowId, selected: x.rowId === pre.rowId }, `${no(list.indexOf(x))}  ${String(x.name).trim()}`)));
  const warn = h('div.c-warn');
  const show = () => { const x = users.find((y) => y.rowId === Number(sel.value)); warn.textContent = `This replaces ${quoted(x?.name)} on the modwave.`; };
  sel.addEventListener('change', show);
  show();
  const target = await dialog(`Write ${quoted(pageName)} over a ${oneLabel(type)}`, h('div.col',
    h('label.field', `User ${oneLabel(type)}`, sel), warn, h('div.small.muted', `Factory ${oneLabel(type)}s are not offered: they cannot be replaced. ${BACKED_UP}`)), [
    { label: 'Cancel', value: null }, { label: 'Write', primary: true, value: () => users.find((x) => x.rowId === Number(sel.value)) }]);
  if (!target) return undefined;
  const bytes = F.writeItem({ type: M.KINDS[u.kind].type, data: Uint8Array.from(u.msg), info: userInfo(u.info, { uuid: Uint8Array.from(target.uuid) }) });
  return writeTransfer(g, {
    title: `Replacing a ${oneLabel(type)}`, text: `${quoted(pageName)} over ${quoted(target.name)} on the modwave over the USB link.`,
    work: async (w, io) => {
      const before = await listsBefore(L, w, [type]);
      const r = await w.writes.sound(bytes, 'overwrite', { signal: io.signal });
      io.tally(bytes.length);
      if (r.current) await w.writes.reload({ signal: io.signal });
      return { ...r, changes: await readBack(L, w, [type], before) };
    },
    done: (r) => `${quoted(pageName)} replaced ${quoted(target.name)} on the modwave, read back the same${r.current ? ' (in use: loaded again)' : ''}.${readBackText(r.changes)}`,
  });
}

/** User sounds of one type deleted from the modwave, asking first and naming them. */
export async function deleteSounds(g, rows, type) {
  if (busy(g)) return undefined;
  const users = rows.filter((x) => !x.writeProtected);
  if (!users.length) { toast('Factory sounds cannot be deleted.', 'warn'); return undefined; }
  const L = linkOf(g);
  const ok = await dialog(`Delete ${plural(users.length, oneLabel(type))} from the modwave`, h('div.col',
    h('div.c-warn', 'Deleted from the modwave:'),
    h('div.small.mono', { style: 'max-height:16em;overflow:auto' }, users.map((x) => h('div', String(x.name).trim()))),
    users.length < rows.length ? h('div.small.muted', `${plural(rows.length - users.length, 'factory sound')} left out: they cannot be deleted.`) : null,
    h('div.small.muted', `${BACKED_UP} The sound in use is not deleted.`)), [
    { label: 'Cancel', value: false }, { label: 'Delete', danger: true, value: true }]);
  if (!ok) return undefined;
  return writeTransfer(g, {
    title: 'Deleting from the modwave', text: `${plural(users.length, oneLabel(type))} over the USB link.`,
    work: async (w, io) => {
      const before = await listsBefore(L, w, [type]);
      const out = { deleted: 0, refused: [] };
      let i = 0;
      for (const x of users) {
        if (io.signal.aborted) throw new Error('Stopped.');
        try { await w.writes.remove(x.rowId, { signal: io.signal }); out.deleted++; } catch (e) {
          if (!isRefusal(e)) throw e;
          out.refused.push(`${quoted(x.name)} (${refusedText(e)})`);
        }
        io.progress(++i, users.length, String(x.name).trim());
      }
      out.changes = await readBack(L, w, [type], before);
      return out;
    },
    done: (r) => `${plural(r.deleted, oneLabel(type))} deleted${r.refused.length ? `; refused: ${r.refused.join(', ')}` : ''}.${readBackText(r.changes)}`,
  });
}

/** A user sound renamed on the modwave (its ObjectInfo name: what the unit's lists show). */
export async function renameSound(g, row, type, name = null) {
  if (!userRow(row, 'renamed') || busy(g)) return undefined;
  let to = name;
  if (to === null) {
    const inp = h('input', { type: 'text', value: String(row.name).trim(), maxlength: NAME_LENGTH });
    to = await dialog(`Rename ${quoted(row.name)}`, h('div.col', h('label.field', `Name (up to ${NAME_LENGTH} characters)`, inp)), [
      { label: 'Cancel', value: null }, { label: 'Rename', primary: true, value: () => inp.value }]);
  }
  to = String(to ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, NAME_LENGTH);
  if (!to.trim() || to === row.name) return undefined;
  const L = linkOf(g);
  return writeTransfer(g, {
    title: 'Renaming on the modwave', text: `${quoted(row.name)} over the USB link.`,
    work: async (w, io) => {
      const before = await listsBefore(L, w, [type]);
      const r = await w.writes.metadata(row.rowId, { name: to }, { signal: io.signal });
      return { ...r, changes: await readBack(L, w, [type], before) };
    },
    done: (r) => `Renamed.${readBackText(r.changes)}`,
  });
}

/**
 * |modwave|Set List once it shows the set list just selected: its row follows the select at once, its name and 64
 * items a moment later (on the unit 2026-12-16: the set list before them right after the select, the new one 100 ms
 * on). Read until the name is the set list's (up to 3 s; then as read last).
 */
async function setListFollowing(w, row, signal) {
  const want = String(row.name ?? '').trim();
  const end = Date.now() + 3000;
  let now = await w.writes.reads.readSetList({ signal });
  while (!(now.rowId === row.rowId && String(now.name ?? '').trim() === want) && Date.now() < end && !signal?.aborted) {
    await new Promise((res) => setTimeout(res, 60));
    now = await w.writes.reads.readSetList({ signal });
  }
  return now;
}

/** Select On Synth: a performance or a set list chosen on the modwave. */
export async function selectOnUnit(g, row, type) {
  if (busy(g)) return undefined;
  const L = linkOf(g);
  return writeTransfer(g, {
    title: 'Selecting on the modwave', text: `${quoted(row.name)} over the USB link.`,
    work: async (w, io) => {
      const r = await w.writes.select(row.rowId, { signal: io.signal });
      const current = await w.writes.reads.current();
      let setListNow = null;
      try { setListNow = type === 16 ? await setListFollowing(w, row, io.signal) : await w.writes.reads.readSetList(); } catch (e) { if (e?.code === 'link-lost') throw e; }
      L.set({ current, setListNow });
      return { ...r, current, setListNow };
    },
    done: (r) => (type === 16 ? `Set list in use: ${quoted(r.setListNow?.name ?? row.name)}` : `Performance in use: ${quoted(r.current?.name ?? row.name)}`),
  });
}

// ------------------------------------------------------------------ the Generator's Play, the program in layer A
/** A write without a job (the Generator's Play): the first one waits for the backup, shown on the status line. */
async function quietWrite(g, L, fn) {
  let shown = false;
  try {
    return await L.writeJob(fn, {
      onProgress: (n, of) => { shown = true; g.setBusy?.(1, `Backing up the modwave before the first write: ${Math.round((n / of) * 100)} %`); },
    });
  } finally { if (shown) g.setBusy?.(0); }
}

/**
 * A program as layer A of the performance in use (its edit buffer read once per performance; layer B and the
 * performance's settings stay as the unit has them): the edit step's result.
 */
async function programIntoBuffer(g, L, w, u, opt) {
  const now = await w.writes.reads.current(opt);
  let base = L.playBase;
  if (!base || base.rowId !== now.rowId) {
    const e = await w.writes.reads.readEditBuffer(opt);
    base = { rowId: now.rowId, data: M.pack('perf', e.perf, PB.encode(PB.create('ObjectInfo', { name: String(e.name || 'Performance') }))) };
    L.playBase = base;
  }
  const perf = g.def.objects.find((o) => o.key === 'perf');
  const r = perf.fromCommon({ extra: { family: FAMILY, kind: 'prog', msg: Array.from(u.msg), info: Array.from(u.info) } }, base.data);
  const p = M.unpack(r?.data);
  if (!p || M.kindOf(r.data) !== 'perf') throw new Error('The program could not be put into the performance.');
  return editWhole(w.writes, Uint8Array.from(p.msg), opt);
}

/**
 * The Generator's Play (and its morpher as it moves): a performance into the edit buffer, or a program as layer A of
 * the performance in use; quietly (no job, no toast), nothing stored.
 */
export async function playOverLink(g, data) {
  const u = M.unpack(data);
  if (!u) return undefined;
  const L = linkOf(g);
  if (u.kind === 'perf') {
    L.playBase = null; // a program played next takes the unit's buffer again
    return quietWrite(g, L, (w) => editWhole(w.writes, Uint8Array.from(u.msg)));
  }
  return quietWrite(g, L, (w) => programIntoBuffer(g, L, w, u));
}

/** The Program page's program as layer A of the performance in use (a job): heard at once, nothing stored. */
export function sendProgramToBuffer(g, data) {
  const u = M.unpack(data);
  if (u?.kind !== 'prog') { toast('The Program page holds no modwave program.', 'warn'); return Promise.resolve(undefined); }
  const L = linkOf(g);
  L.playBase = null;
  return writeTransfer(g, {
    title: 'Sending to the edit buffer', text: 'The program as layer A of the performance in use, over the USB link; nothing is stored.',
    work: (w, io) => programIntoBuffer(g, L, w, u, { signal: io.signal }),
    done: (r) => `The program is layer A of the performance in use; nothing stored${r?.equal === false ? ' (read back with differences)' : ''}`,
  });
}

// ------------------------------------------------------------------ set lists
/** The set list being edited as the setList step takes it: {name, items: 64 rows (0: empty)}. */
export function setListPayload(edit) {
  return {
    name: String(edit?.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 256),
    items: Array.from({ length: SET_LIST_ITEMS }, (_, i) => Math.max(0, Math.trunc(Number(edit?.items?.[i]) || 0))),
  };
}

/** The rows of uuids: the lists read, the unit for the rest (0: not there). */
async function rowsOfUuids(L, uuids) {
  const known = new Map([...(L.lists.get(5) || []), ...(L.lists.get(4) || [])].map((s) => [hexOf(s.uuid), s.rowId]));
  const missing = [...new Set(uuids.filter((u) => u && !known.has(hexOf(u))).map(hexOf))];
  if (missing.length) {
    const ids = await L.run((reads, session) => session.rowIds(missing.map(M.unhex)));
    missing.forEach((x, i) => known.set(x, ids[i] || 0));
  }
  return uuids.map((u) => (u ? known.get(hexOf(u)) || 0 : 0));
}

/** The slots whose rows are no performance or program of the modwave (deleted since), the lists read again if so. */
async function slotsGone(L, rows) {
  const goneOf = (have) => rows.map((r, i) => (r && !have.has(r) ? i : -1)).filter((i) => i >= 0);
  let have = new Set([...(await L.soundList(5)), ...(L.lists.get(4) || [])].map((x) => x.rowId));
  if (!goneOf(have).length) return [];
  have = new Set([...(await L.soundList(5, { fresh: true })), ...(await L.soundList(4, { fresh: true }))].map((x) => x.rowId));
  return goneOf(have);
}

/**
 * A set list to edit: {rowId, name, items (64 rows), orig (as read), inUse, factory, slot, gone}. The set list in use
 * as the unit has it now (|modwave|Set List); another as stored. gone: the slots holding a performance deleted from the
 * modwave (the unit keeps its uuid in the stored set list and its row in the one in use; checked 2026-12-16).
 */
export async function readSetListRow(g, row) {
  const L = linkOf(g);
  const now = (await L.inUse()).setListNow;
  if (now && now.rowId === row.rowId) {
    return { rowId: row.rowId, name: now.name, items: [...now.items], orig: { name: now.name, items: [...now.items] }, inUse: true, factory: row.writeProtected, slot: now.slot,
      gone: await slotsGone(L, now.items) };
  }
  const r = await L.run((reads) => reads.read(row.rowId));
  const x = F.readItem(r.data);
  if (x?.type !== 'SoundList') throw new Error(`${quoted(row.name)} is not a set list.`);
  const sl = PB.decode(x.data, 'SoundList');
  const uuids = Array.from({ length: SET_LIST_ITEMS }, (_, i) => (sl.item?.[i]?.uuid?.length === 16 ? sl.item[i].uuid : null));
  const items = await rowsOfUuids(L, uuids);
  const name = String(sl.name ?? row.name);
  return { rowId: row.rowId, name, items, orig: { name, items: [...items] }, inUse: false, factory: row.writeProtected, slot: -1,
    gone: uuids.map((u, i) => (u && !items[i] ? i : -1)).filter((i) => i >= 0) };
}

/**
 * A set list written to the modwave as the Editor/Librarian writes one: the stored set list (its record, overwritten
 * in place, or a new one: asNew), then, when it is the set list in use, its name and 64 items on the unit. Asks first;
 * reads both back.
 */
export async function writeSetList(g, edit, { asNew = false, ask = true } = {}) {
  if (busy(g)) return undefined;
  const L = linkOf(g);
  const pay = setListPayload(edit);
  if (!asNew && edit.factory) { toast(`${quoted(edit.orig?.name || edit.name)} is a factory set list: Write as new keeps the edits as a new set list.`, 'warn', 6000); return undefined; }
  const perf = await L.soundList(5);
  const perfRows = new Set(perf.map((x) => x.rowId));
  const prog = pay.items.some((r) => r && !perfRows.has(r)) ? await L.soundList(4) : L.lists.get(4) || []; // a slot may hold a program
  const byRow = new Map([...perf, ...prog].map((s) => [s.rowId, s]));
  // a slot holding a deleted performance, left as read: the stored set list keeps its uuid, as the unit does
  const kept = new Set((edit.gone || []).filter((i) => pay.items[i] === (edit.orig?.items?.[i] ?? 0)));
  const bad = pay.items.map((r, i) => (r && !byRow.has(r) && !kept.has(i) ? slotLabel(i) : '')).filter(Boolean);
  if (bad.length) { toast(`Slot ${bad.join(', ')}: not a performance or program the modwave has; read the lists again.`, 'warn', 6000); return undefined; }
  if (edit.inUse && !asNew && kept.size) {
    // the set list in use takes rows only, and the bridge refuses one the unit no longer has
    toast(`Slot ${[...kept].map(slotLabel).join(', ')}: a performance deleted from the modwave. The set list in use is written once ${kept.size === 1 ? 'that slot holds' : 'those slots hold'} another (Assign or Clear).`, 'warn', 8000);
    return undefined;
  }
  if (!pay.name.trim()) { toast('The set list needs a name.', 'warn'); return undefined; }
  const nameOf = (r) => (r ? String(byRow.get(r)?.name ?? `row ${r}`).trim() : '(empty)');
  const changed = pay.items.map((r, i) => (r !== (edit.orig?.items?.[i] ?? 0) ? i : -1)).filter((i) => i >= 0);
  const renamed = pay.name !== (edit.orig?.name ?? pay.name);
  if (ask) {
    const ok = await dialog(asNew ? `Write ${quoted(pay.name)} as a new set list` : `Write ${quoted(pay.name)} to the modwave`, h('div.col',
      asNew ? h('div', 'Stored as a new set list; the one it came from stays as it is.') : h('div.c-warn', `The stored set list ${quoted(edit.orig?.name || pay.name)} is replaced${edit.inUse ? ', and the set list in use changes at once' : ''}.`),
      renamed ? h('div.small', `Name: ${quoted(edit.orig?.name)} -> ${quoted(pay.name)}`) : null,
      changed.length ? h('div.small.mono', { style: 'max-height:16em;overflow:auto' }, changed.map((i) => h('div', `${slotLabel(i)}  ${nameOf(edit.orig?.items?.[i] ?? 0)}  ->  ${nameOf(pay.items[i])}`))) : h('div.small.muted', 'No slot changed.'),
      h('div.small.muted', BACKED_UP)), [
      { label: 'Cancel', value: false }, { label: 'Write', primary: true, value: true }]);
    if (!ok) return undefined;
  }
  return writeTransfer(g, {
    title: 'Writing a set list', text: `${quoted(pay.name)} over the USB link, read back.`,
    work: async (w, io) => {
      const before = await listsBefore(L, w, [16]);
      const stored = F.readItem((await w.writes.reads.read(edit.rowId, { signal: io.signal })).data);
      if (stored?.type !== 'SoundList') throw new Error('The stored set list could not be read.');
      const sl = PB.decode(stored.data, 'SoundList');
      const items = pay.items.map((r, i) => (kept.has(i) ? (sl.item?.[i]?.uuid?.length === 16 ? { uuid: Uint8Array.from(sl.item[i].uuid) } : {})
        : r ? { uuid: Uint8Array.from(byRow.get(r).uuid) } : {}));
      const uuid = asNew ? newUuid() : null;
      const data = asNew ? soundListBytes(sl, { name: pay.name, items, uuid, copiedFrom: sl.uuid?.length ? sl.uuid : safeInfo(stored.info)?.uuid, system: false })
        : soundListBytes(sl, { name: pay.name, items });
      const info = userInfo(stored.info, { name: pay.name, ...(uuid ? { uuid } : {}) });
      const r = await w.writes.sound(F.writeItem({ type: 'SoundList', version: stored.version, data, info }), asNew ? 'new' : 'overwrite', { signal: io.signal });
      io.tally(data.length);
      let live = null;
      if (!asNew && edit.inUse) live = await w.writes.setList(pay, { signal: io.signal });
      // read back: the stored set list, and the one in use
      const back = F.readItem((await w.writes.reads.read(r.row, { signal: io.signal })).data);
      const bsl = back && PB.decode(back.data, 'SoundList');
      const want = items.map((x) => hexOf(x.uuid));
      const storedSame = !!bsl && String(bsl.name ?? '') === pay.name && want.every((x, i) => hexOf(bsl.item?.[i]?.uuid) === x);
      let liveSame = null;
      if (edit.inUse && !asNew) {
        const now = await w.writes.reads.readSetList({ signal: io.signal });
        L.set({ setListNow: now });
        liveSame = now.name === pay.name && now.items.every((x, i) => x === pay.items[i]);
      }
      const changes = await readBack(L, w, [16], before);
      return { row: r.row, asNew, live, storedSame, liveSame, changed, renamed, changes };
    },
    done: (r) => [
      r.asNew ? `Stored as a new set list ${quoted(pay.name)}` : `Set list ${quoted(pay.name)} written: ${r.changed.length ? `${plural(r.changed.length, 'slot')} changed (${r.changed.slice(0, 8).map(slotLabel).join(', ')}${r.changed.length > 8 ? ' ...' : ''})` : 'no slot changed'}${r.renamed ? ', renamed' : ''}`,
      r.storedSame ? 'read back the same' : 'read back with differences',
      r.liveSame === null ? '' : r.liveSame ? 'the set list in use too' : 'the set list in use differs',
    ].filter(Boolean).join('; ') + (r.changes ? `. Read back: ${r.changes}` : ''),
  });
}

/** The performance a slot is cleared to (the Editor/Librarian's: the Init Performance), or 0. */
const initRow = (perfs) => perfs.find((p) => p.writeProtected && String(p.name).trim() === 'Init Performance')?.rowId
  || perfs.find((p) => String(p.name).trim() === 'Init Performance')?.rowId || 0;

/** Pick a performance (a filter and a list): its row, or null. */
async function pickPerformance(perfs, current, title) {
  const sel = h('select', { size: 12 }, perfs.map((p, i) => h('option', { value: p.rowId, selected: p.rowId === current }, `${no(i)}  ${String(p.name).trim()}`)));
  const find = h('input', { type: 'search', placeholder: 'Filter', oninput: () => {
    const q = find.value.trim().toLowerCase();
    for (const o of sel.childNodes) o.hidden = !!q && !o.textContent.toLowerCase().includes(q);
  } });
  const r = await dialog(title, h('div.col', find, sel), [{ label: 'Cancel', value: null }, { label: 'Assign', primary: true, value: () => Number(sel.value) || null }]);
  return r || null;
}

// ------------------------------------------------------------------ the page
export function linkPage(root, g) {
  const L = linkOf(g);
  const st = { type: 5, find: '', cat: '', coll: '', ticks: new Map(), address: '', reading: '', settings: null, edit: null, slot: 0, setListRow: 0 };
  const statusBox = h('div');
  const libBox = h('div');
  const setBox = h('div');
  const settingsBox = h('div');
  const headBtns = h('div.row.wrap');
  let stopFollow = () => {};
  let gone = false;

  const usable = () => L.open;
  const disabledWhy = () => (L.state === 'no-bridge' ? L.why : 'Find the modwave first (the button above).');
  /** A button: off (and why in its tooltip) without the link, while reading, or for `off` (a reason). */
  const btn = (label, title, run, { primary = false, needsOpen = true, small = false, off = '', danger = false } = {}) => {
    const why = L.state === 'no-bridge' || (needsOpen && !usable()) ? disabledWhy() : off;
    return h(`button.btn${small ? '.small' : ''}${primary ? '.primary' : ''}${danger ? '.danger' : ''}`, {
      title: why || title, disabled: !!why || !!st.reading,
      onclick: () => Promise.resolve().then(run).catch((err) => g.error(err, label)),
    }, label);
  };
  const ticks = (type = st.type) => { if (!st.ticks.has(type)) st.ticks.set(type, new Set()); return st.ticks.get(type); };
  const tickedRows = (type = st.type) => (L.lists.get(type) || []).map((x, i) => ({ ...x, type, at: i })).filter((x) => ticks(type).has(x.rowId));

  async function reading(what, fn) {
    st.reading = what;
    renderAll();
    try { return await fn(); } finally { st.reading = ''; if (!gone) renderAll(); }
  }
  async function find() {
    await L.check({ address: st.address.trim() });
    if (L.open) { stopFollow(); stopFollow = L.follow(); await loadAll(); }
  }
  const loadAll = (fresh = false) => reading('Reading the library', async () => {
    await L.inUse();
    for (const t of [...new Set([st.type, 5, 16])]) await L.soundList(t, { fresh });
  });
  const loadType = (type, fresh = false) => reading(`Reading the ${kindLabel(type).toLowerCase()}`, () => L.soundList(type, { fresh }));

  // ---------------------------------------------------------------- the head
  function renderHead() {
    const job = g.job ? `A ${g.job.title.toLowerCase()} is running.` : '';
    clear(headBtns).append(
      btn(L.open ? 'Find again' : 'Find the modwave', 'Look for the modwave on the USB link', find, { primary: !L.open, needsOpen: false }),
      btn('Get edit buffer', 'The performance in use with its unsaved edits, into the Performance page', () => getEditBuffer(g)),
      btn('To Head Library...', 'Every performance and program into the Head Library (a background job; one sub-library per kind, or all in one)', () => toHeadLibrary(g), { off: job }),
      btn('Back up all', 'Every sound, set list and the settings into the Branch Library as an .mwbackup (a background job)', () => backupAll(g), { off: job }),
      btn('Send a file...', 'A file the Editor/Librarian saves (.mwperf, .mwbundle, .mwbackup ...) onto the modwave: its sounds, as chosen (asks first; a backup is read before writing)', () => sendFromDisk(g), { off: job }),
      btn('From Head Library...', 'Head Library performances and programs onto the modwave (asks first; a backup is read before writing)', () => headLibraryToModwave(g), { off: job }));
  }

  function renderStatus() {
    const kind = L.open ? 'ram' : L.state === 'checking' || L.state === 'idle' ? '' : 'warn';
    const u = L.unit;
    const addr = h('input', { type: 'text', placeholder: '169.254.x.y', value: st.address, size: 14, oninput: (e) => { st.address = e.target.value; } });
    const sl = L.setListNow;
    clear(statusBox).append(h('div.card.col',
      h('div.row', badge(L.open ? 'connected' : L.state === 'no-bridge' ? 'unavailable' : L.state === 'checking' ? 'looking' : 'not connected', kind), h('span.grow', L.why || ''),
        st.reading ? h('span.small.muted', h('span.spinner'), ` ${st.reading}...`) : null),
      L.open && u ? h('div.small', `${u.product}${u.model && u.model !== 'original' ? ` ${u.model}` : ''}${u.os ? `, OS ${u.os}` : ''}, at ${u.address}${u.adapter ? ` (${u.adapter})` : ''}`,
        u.checked ? null : h('span.c-warn', { title: 'The bridge was checked with other OS versions; reads should still work.' }, ' (OS not checked)')) : null,
      L.open && (L.current || sl) ? h('div.small.muted', [L.current ? `In use: ${String(L.current.name).trim()}` : '',
        sl ? `set list ${quoted(sl.name)}${sl.slot >= 0 ? `, slot ${slotLabel(sl.slot)}` : ''}` : ''].filter(Boolean).join('; ')) : null,
      L.state !== 'no-bridge' ? h('details.small', h('summary', 'Address'), h('div.row', h('span.muted', 'Ask one address instead of looking:'), addr)) : null));
  }

  // ---------------------------------------------------------------- the library
  function renderLib() {
    const type = st.type;
    const list = L.lists.get(type);
    const typeSel = h('select', { title: 'Kind of sound', onchange: (e) => {
      st.type = Number(e.target.value); st.cat = ''; st.coll = '';
      if (!L.lists.has(st.type) && L.open) loadType(st.type).catch((err) => g.error(err, 'USB link')); else keepScroll(libBox, renderLib);
    } }, KINDS.map(([t, label]) => h('option', { value: t, selected: t === type }, `${label}${L.lists.has(t) ? ` (${L.lists.get(t).length})` : ''}`)));
    const head = [h('h2.grow', 'Library'), typeSel];
    if (!list) {
      clear(libBox).append(h('div.card.col', h('div.card-head.row', ...head),
        h('div.small.muted', L.open ? 'Read when the modwave is found, or on selecting a kind.' : 'The library is read once the modwave is found.')));
      return;
    }
    // the unit's category names for the kind (GetCategoryNames), then any a stored sound carries beyond them
    const used = new Map();
    for (const x of list) if (x.category) used.set(x.category, (used.get(x.category) || 0) + 1);
    const cats = [...new Set([...categoryNames(type).filter(Boolean), ...[...used.keys()].sort()])];
    const colls = [...new Set(list.map((x) => x.collection).filter(Boolean))].sort();
    const q = st.find.trim().toLowerCase();
    const rows = list.map((x, i) => ({ ...x, type, at: i })).filter((x) => (!st.cat || x.category === st.cat) && (!st.coll || x.collection === st.coll)
      && (!q || `${x.name} ${x.category} ${x.subCategory} ${x.author} ${x.collection}`.toLowerCase().includes(q)));
    const tk = ticks(type);
    const catSel = cats.length ? h('select', { title: 'Category', onchange: (e) => { st.cat = e.target.value; keepScroll(libBox, renderLib); } },
      h('option', { value: '' }, 'All categories'), cats.map((c) => h('option', { value: c, selected: c === st.cat }, `${c} (${used.get(c) || 0})`))) : null;
    const collSel = colls.length > 1 ? h('select', { title: 'Collection', onchange: (e) => { st.coll = e.target.value; keepScroll(libBox, renderLib); } },
      h('option', { value: '' }, 'All collections'), colls.map((c) => h('option', { value: c, selected: c === st.coll }, c))) : null;
    const findInp = h('input', { type: 'search', placeholder: 'Filter', value: st.find, oninput: (e) => {
      st.find = e.target.value; const at = e.target.selectionStart; renderLib();
      const i = libBox.querySelector?.('input[type=search]'); i?.focus(); i?.setSelectionRange?.(at, at);
    } });
    const obj = objectOf(type);
    const inUse = (x) => (type === 5 && x.rowId === L.current?.rowId) || (type === 16 && x.rowId === L.setListNow?.rowId);
    const tickBox = (x) => h('input', { type: 'checkbox', checked: tk.has(x.rowId), title: 'Tick for the buttons above the list', onchange: (e) => {
      if (e.target.checked) tk.add(x.rowId); else tk.delete(x.rowId);
      keepScroll(libBox, renderLib);
    } });
    const allBox = h('input', { type: 'checkbox', title: 'Tick every row shown', checked: rows.length > 0 && rows.every((x) => tk.has(x.rowId)), onchange: (e) => {
      for (const x of rows) { if (e.target.checked) tk.add(x.rowId); else tk.delete(x.rowId); }
      keepScroll(libBox, renderLib);
    } });
    clear(libBox).append(h('div.card.col',
      h('div.card-head.row.wrap', ...head, catSel, collSel, findInp, btn('Read again', 'Read this list again', () => loadType(type, true), { small: true })),
      bulkBar(type),
      h('div.table-wrap', { style: 'max-height:60vh;overflow:auto' }, h('table.list',
        h('thead', h('tr', h('th', allBox), h('th', 'No.'), h('th', 'Name'), h('th', 'Category'), h('th', 'Collection'), h('th', 'Author'), h('th', ''))),
        h('tbody', rows.map((x) => h(`tr${inUse(x) ? '.sel' : ''}`,
          h('td', tickBox(x)), h('td.mono', no(x.at)),
          h('td', String(x.name), x.writeProtected ? h('span.small.muted', { title: FACTORY }, ' factory') : null, inUse(x) ? h('span.small.c-good', ' in use') : null),
          h('td.small', [x.category, x.subCategory].filter((c) => c && c !== 'None').join(' / ')), h('td.small.muted', x.collection), h('td.small.muted', x.author),
          h('td', obj ? btn('Get', `${String(x.name).trim()} into the ${pageOf(obj)} page`, () => getSound(g, x), { small: true })
            : type === 16 ? btn('Open', 'Open this set list below', () => openSetList(x), { small: true }) : null))))))));
  }

  /** The buttons for the ticked rows. */
  function bulkBar(type) {
    const rows = tickedRows(type);
    if (!rows.length) return h('div.small.muted', 'Tick sounds for Get, Head Library, Export, Rename, Replace, Delete and Select.');
    const obj = objectOf(type);
    const one = rows.length === 1 ? rows[0] : null;
    const factory = rows.filter((x) => x.writeProtected).length;
    const job = g.job ? `A ${g.job.title.toLowerCase()} is running.` : '';
    const page = obj ? g.objectData?.[obj] : null;
    return h('div.row.wrap.small',
      h('span', `${rows.length} ticked${factory ? ` (${factory} factory)` : ''}:`),
      obj ? btn('Get', `Into the ${pageOf(obj)} page`, () => getSound(g, one), { small: true, off: one ? '' : 'Tick one sound.' }) : null,
      obj ? btn('To Head Library...', 'The ticked sounds into the Head Library (a background job)', () => toHeadLibrary(g, { rows }), { small: true, off: job }) : null,
      btn('Export...', 'Into the Branch Library: one sound as its own file, several as a bundle', () => exportRows(g, rows, type), { small: true, off: job }),
      btn('Rename...', 'A new name for this sound on the modwave', () => renameSound(g, one, type), { small: true,
        off: job || (type === 16 ? 'A set list is renamed in the set list editor below (Open).' : !one ? 'Tick one sound.' : one.writeProtected ? FACTORY : '') }),
      obj ? btn(`Replace with the ${pageOf(obj)} page...`, `The ${pageOf(obj)} page's sound over this one (names what it replaces first)`, () => writeOver(g, page, { rowId: one.rowId }), { small: true,
        off: job || (!one ? 'Tick one sound.' : one.writeProtected ? FACTORY : !page ? `The ${pageOf(obj)} page holds no sound.` : '') }) : null,
      btn('Delete...', 'Delete the ticked user sounds from the modwave (asks first, naming them)', () => deleteSounds(g, rows, type), { small: true, danger: true,
        off: job || (factory === rows.length ? FACTORY : '') }),
      type === 5 || type === 16 ? btn('Select on the modwave', type === 5 ? 'Make it the performance in use' : 'Make it the set list in use', () => selectOnUnit(g, one, type),
        { small: true, off: job || (one ? '' : 'Tick one.') }) : null,
      h('button.btn.small', { title: 'Untick them all', onclick: () => { ticks(type).clear(); keepScroll(libBox, renderLib); } }, 'Clear ticks'));
  }

  // ---------------------------------------------------------------- set lists
  async function openSetList(row) {
    st.edit = await reading('Reading the set list', () => readSetListRow(g, row));
    st.setListRow = row.rowId;
    st.slot = 0;
    renderSet();
  }
  const perfName = (r) => {
    if (!r) return '';
    const x = (L.lists.get(5) || []).find((p) => p.rowId === r) || (L.lists.get(4) || []).find((p) => p.rowId === r);
    return x ? String(x.name).trim() : `row ${r}`;
  };
  function renderSet() {
    const sets = L.lists.get(16);
    if (!sets) { clear(setBox).append(L.open ? h('div.card', h('div.card-head.row', h('h2.grow', 'Set lists')), h('div.small.muted', 'Read with the library.')) : null); return; }
    const nowRow = L.setListNow?.rowId;
    const chosen = st.setListRow || nowRow || sets[0]?.rowId;
    const setSel = h('select', { title: 'Set list', onchange: (e) => { st.setListRow = Number(e.target.value); renderSet(); } },
      sets.map((x, i) => h('option', { value: x.rowId, selected: x.rowId === chosen }, `${no(i)}  ${String(x.name).trim()}${x.rowId === nowRow ? '  (in use)' : ''}${x.writeProtected ? '  (factory)' : ''}`)));
    const chosenRow = sets.find((x) => x.rowId === chosen);
    const e = st.edit;
    const job = g.job ? `A ${g.job.title.toLowerCase()} is running.` : '';
    const head = h('div.card-head.row.wrap', h('h2.grow', 'Set lists'), setSel,
      btn('Open', 'Show its 64 slots to edit', () => openSetList(chosenRow), { small: true, off: chosenRow ? '' : 'No set list.' }),
      btn('Use on the modwave', 'Make it the set list in use', () => selectOnUnit(g, chosenRow, 16), { small: true, off: job || (chosenRow ? '' : 'No set list.') }));
    if (!e) { clear(setBox).append(h('div.card.col', head, h('div.small.muted', 'Open shows the slots; edit them, then write the set list.'))); return; }
    const dirty = setListPayload(e).items.some((r, i) => r !== e.orig.items[i]) || e.name !== e.orig.name;
    const perfs = L.lists.get(5) || [];
    const ticked = tickedRows(5);
    const nameInp = h('input', { type: 'text', value: e.name, maxlength: 256, title: 'The set list\'s name', oninput: (ev) => { e.name = ev.target.value; } });
    const assign = async () => {
      const r = await pickPerformance(perfs, e.items[st.slot], `Slot ${slotLabel(st.slot)} of ${quoted(e.name)}`);
      if (r) { e.items[st.slot] = r; st.slot = Math.min(SET_LIST_ITEMS - 1, st.slot + 1); renderSet(); }
    };
    const putTicked = () => {
      ticked.slice(0, SET_LIST_ITEMS - st.slot).forEach((x, i) => { e.items[st.slot + i] = x.rowId; });
      renderSet();
    };
    const clearSlot = () => { e.items[st.slot] = initRow(perfs); renderSet(); };
    const factoryOff = e.factory ? 'A factory set list: write-protected. Write as new keeps the edits as a new set list.' : '';
    clear(setBox).append(h('div.card.col', head,
      h('div.row.wrap', h('label.field', 'Name', nameInp),
        h('span.small.muted', `${e.inUse ? 'In use on the modwave' : 'Stored'}${e.factory ? ', factory (write-protected)' : ''}${dirty ? '; edited, not written yet' : ''}`)),
      h('div.small.mono', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(15em,1fr));gap:2px 12px' },
        e.items.map((r, i) => h(`div${i === st.slot ? '.sel' : ''}${r !== e.orig.items[i] ? '.c-warn' : ''}`, {
          style: 'cursor:pointer', title: `Slot ${slotLabel(i)}: click to select it`, onclick: () => { st.slot = i; renderSet(); },
        }, h('span.muted', `${slotLabel(i).padEnd(3)} `), (e.gone || []).includes(i) && r === e.orig.items[i]
          ? h('span.c-warn', { title: 'The performance this slot held was deleted from the modwave; the slot keeps it until another is assigned' }, '(deleted)')
          : r ? perfName(r) : h('span.muted', '-')))),
      h('div.row.wrap.small', h('span', `Slot ${slotLabel(st.slot)}:`),
        btn('Assign...', 'Choose a performance for this slot', assign, { small: true, off: perfs.length ? '' : 'Read the performances first.' }),
        btn(`Put ticked here (${ticked.length})`, 'The performances ticked in the library, from this slot on', putTicked, { small: true, off: ticked.length ? '' : 'Tick performances in the library (Performances).' }),
        btn('Clear', 'This slot back to the Init Performance (as the Editor/Librarian clears one)', clearSlot, { small: true })),
      h('div.row.wrap',
        btn('Write to the modwave', 'The stored set list replaced (and the set list in use, if it is this one); asks first; a backup is read before writing', () => writeSetList(g, e).then(afterSetWrite), { primary: true, off: job || factoryOff }),
        btn('Write as new...', 'A new set list with these slots; this one stays as it is', () => writeSetList(g, e, { asNew: true }).then(afterSetWrite), { off: job }),
        h('button.btn', { title: 'Back to the set list as read', disabled: !dirty, onclick: () => { e.name = e.orig.name; e.items = [...e.orig.items]; renderSet(); } }, 'Discard edits'))));
  }
  function afterSetWrite(r) {
    if (!r || gone || !st.edit) return;
    if (r.asNew) { st.setListRow = Number(r.row); st.edit = null; renderSet(); return; }
    st.edit.orig = { name: st.edit.name, items: [...st.edit.items] };
    renderSet();
  }

  // ---------------------------------------------------------------- settings
  async function readSettings() {
    st.settings = await reading('Reading the settings', () => L.run((reads) => reads.readSettingsText()));
    renderSettings();
  }
  function renderSettings() {
    const s = st.settings;
    clear(settingsBox).append(h('div.card.col',
      h('div.card-head.row', h('h2.grow', 'Settings'), btn(s ? 'Read again' : 'Read', 'The modwave\'s settings in its own words (shown only; nothing is written)', readSettings, { small: true })),
      s ? h('div.table-wrap', h('table.list', h('tbody', s.map((r) => {
        const mp = /Memory Protect/i.test(r.label);
        return h('tr', mp ? { title: 'Never changed by the editor: the modwave\'s own.' } : {}, h('td.small.muted', r.group), h('td', r.label), h('td.mono', r.text, mp ? h('span.small.muted', ' (left as it is)') : null));
      }))))
        : h('div.small.muted', 'Read shows them as the modwave does. They are kept in every backup; the editor does not change them.')));
  }

  function renderAll() {
    if (gone) return;
    renderHead();
    renderStatus();
    keepScroll(libBox, renderLib);
    renderSet();
    renderSettings();
  }

  clear(root).append(
    h('div.row.obj-head', h('h1.grow', 'USB link'), headBtns),
    shortNote('Reads and writes the modwave over its USB network link: the library of every kind, the edit buffer, set lists and settings. Before the first write, everything on the modwave is read and kept in the Branch Library; each write is read back. Factory sounds are never replaced, renamed or deleted. Branch Library files (Send to the modwave...) and the Performance and Program pages write too.'),
    statusBox, libBox, setBox, settingsBox);
  // a job's progress redraws the head only; its start and end also the buttons of the lists
  let hadJob = !!g.job;
  const onJob = () => {
    if (gone) return;
    renderHead();
    if (!!g.job === hadJob) return;
    hadJob = !!g.job;
    keepScroll(libBox, renderLib);
    renderSet();
  };
  const offs = [L.on('change', () => renderAll()), g.on('job', onJob)];
  renderAll();

  // on the first visit: look for the modwave (only when there is a bridge)
  (async () => {
    if (!(await L.probe()) || gone) return;
    if (!L.open && L.state === 'idle') await find();
    else if (L.open) { stopFollow = L.follow(); if (!L.lists.has(st.type) || !L.lists.has(16)) await loadAll(); }
  })().catch((err) => { if (!gone) g.error(err, 'USB link'); });

  return { destroy() { gone = true; offs.forEach((off) => off()); stopFollow(); } };
}

export const _test = { listChanges, changesText, soundListBytes, remapSetList, entryOfData, initRow };
