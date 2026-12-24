// Named drum kits (queue row 56e; intdocs/GROOVEBOX_CONTROLS.md, "Row 56e"): a drum map the user made, kept by name
// so it is not lost when the unit loads its kit again (most grooveboxes reload a kit whenever a pattern is chosen).
// Kept in the Branch Library (entries of kind 'drum-kit': the kit's SysEx as the device takes it, so an entry is also
// a .syx file) and, when asked, in the Head Library (patches of kind 'drum-kit' in the sub-library "<model> drum kits");
// sent to the unit again (Apply kit), attached to a pattern or a song (the editor sends it whenever it plays or chooses
// them: groove-pattern.js, groove-song.js, the device's preview), saved as / opened from a .syx file. Generic and opt-in:
// a device gives def.groove.drumKits (the MC-303 first: roland-mc303.js KITS):
//   label                                   the list's label on the Pattern and Song pages (default 'Kit'); a text or
//                                           (what) -> text, what: 'pattern' | 'song' (the page)
//   note                                    the list's tooltip (a text or (what) -> text)
//   words: { save, saveTitle, apply, applyTitle, applyDialog, applyButton, applyNote }   the toolbar's and the send
//                                           dialog's words, the device's own (row 56g: what "Apply" does, said plainly);
//                                           defaults: Save kit…, Apply kit…, "Apply kit", Apply
//   nameLength, nameHelp                    the name box (the unit's own map name length)
//   capture(api, mapKey) -> { bytes, name }   the map shown now as a kit's SysEx and a name to suggest
//   describe(bytes) -> { name, label, title } | null   what a kit is (label: its rhythm set...); null: not a kit of this
//                                           device
//   apply(api, bytes, { map, why }) -> Promise<text>   send it now at the unit's pace (map: the kit view's map key, null:
//                                           the one the unit's patterns play); why: 'apply' (Apply kit), 'select' (its
//                                           pattern or song chosen, or attached), 'start' (the unit started from the
//                                           editor); returns a short text for the toast
//   rename(bytes, name) -> bytes            the name inside a kit's SysEx
//   settings(bytes) -> Head Library settings   (for people; the kit is its SysEx)
//   keyLabel(key) -> text                   'U-05', 'Song 2': the pages' item keys (patterns.itemKey, songs.itemKey)
//   maps(api) -> [[mapKey, label]]          the maps Apply can send to (one: no choice shown)
//   current(api) -> key | null              the pattern (or song) a page shows: Apply's first choice is its kit
//   fileMessages(bytes) -> messages         what a MIDI file of a pattern or song carries at its start (default: the
//                                           kit's SysEx)
// A kit is attached to a pattern or song by its key, kept on the kit's entry (entry.attached: [keys]; a key is on one
// kit at most), so attachments live in the Branch Library and outlast the unit's own memory being read or sent again.
// Without a library (the demo) kits are kept for the session.

import { h, toast, dialog, downloadBlob, pickFiles, safeFileName, confirmDialog } from '../../../core/ui/dom.js';
import { splitSysex } from '../../../core/midi/describe.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { deviceRef } from '../../../core/mainlib/format.js';
import { dataPatch, dataMessages } from '../../patches.js';
import { grooveIdle, grooveApi } from '../views/groove-common.js';

/** The kind of a kit's Branch Library entry and Head Library patch. */
export const KIT_KIND = 'drum-kit';

const kstate = (g) => ((g.grooveState ??= {}).kits ??= { session: [], next: -1, last: null });
const branch = (g) => (!g.demo && g.host?.library && g.entry?.id ? g.host.library : null);
const joinMsgs = (msgs) => { const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of msgs) { out.set(m, o); o += m.length; } return out; };
const sameBytes = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i]);
const specOf = (g) => g.def?.groove?.drumKits ?? null;

/** Wait while the unit is being put back (groove-common.js): what it sends would reload the kit. */
export const kitIdle = (g) => grooveIdle(g);

/** The device's kits: [{ id, name, bytes, attached: [keys], created, notes }], by name. */
export async function listKits(g) {
  const L = branch(g);
  const rows = L ? (await L.list(g.entry.id)).filter((e) => e.kind === KIT_KIND) : kstate(g).session;
  return rows.map((e) => ({ ...e, bytes: Uint8Array.from(e.bytes), attached: [...(e.attached ?? [])] })).sort((a, b) => String(a.name).localeCompare(String(b.name)) || (a.created ?? 0) - (b.created ?? 0));
}

/** A kit entry's notes: what it is and where it is attached. */
function notesOf(spec, bytes, attached) {
  const info = spec?.describe?.(bytes);
  const where = (attached ?? []).map((k) => spec?.keyLabel?.(k) ?? k);
  return `${info?.title ?? 'A drum kit.'}${where.length ? ` Attached to ${where.join(', ')}.` : ''}`;
}

async function put(g, row) {
  const L = branch(g);
  if (L) return L.put({ device: g.entry.id, kind: KIT_KIND, ...row });
  const st = kstate(g);
  const id = st.next--;
  st.session.push({ id, device: g.entry?.id, kind: KIT_KIND, created: Date.now(), ...row, bytes: Uint8Array.from(row.bytes) });
  return id;
}
async function update(g, id, fields) {
  const L = branch(g);
  if (L) { await L.update(id, fields); return; }
  const e = kstate(g).session.find((x) => x.id === id);
  if (e) Object.assign(e, fields);
}

/**
 * Keep a kit: a new entry, or (id) the entry replaced (its attachments stay). Returns the entry's id. The name inside
 * the kit's SysEx follows the name given (spec.rename).
 */
export async function saveKit(g, { name, bytes, id = null }) {
  const spec = specOf(g);
  const b = spec?.rename ? spec.rename(bytes, name) : Uint8Array.from(bytes);
  if (id != null) {
    const old = (await listKits(g)).find((k) => k.id === id);
    await update(g, id, { name, bytes: b, notes: notesOf(spec, b, old?.attached) });
  } else id = await put(g, { name, bytes: b, attached: [], notes: notesOf(spec, b, []) });
  g.emit?.('library');
  g.emit?.('drum-kits');
  return id;
}

/** The kit attached to a pattern or song (its key), or null. */
export async function kitFor(g, key) {
  if (key == null) return null;
  return (await listKits(g)).find((k) => k.attached.includes(key)) ?? null;
}

/** Attach kit `id` to `key` (null: no kit). A key is on one kit at most. */
export async function attachKit(g, key, id) {
  const spec = specOf(g);
  for (const k of await listKits(g)) {
    const want = k.attached.filter((x) => x !== key);
    if (k.id === id) want.push(key);
    if (want.length === k.attached.length && want.every((x) => k.attached.includes(x))) continue;
    await update(g, k.id, { attached: want, notes: notesOf(spec, k.bytes, want) });
  }
  g.emit?.('library');
  g.emit?.('drum-kits');
}

// ------------------------------------------------------------------ the Head Library
async function headLibrary(g) {
  try { return (await g.host?.shell?.mainLibrary?.()) ?? null; } catch { return null; }
}
const subName = (g) => `${g.entry?.model ?? 'Unit'} drum kits`;
/** The device's kits in the Head Library: [{ sub, subName, id, name }]. */
export async function headKits(g) {
  const lib = await headLibrary(g);
  if (!lib) return [];
  return (await lib.allRows()).filter((r) => r.kind === KIT_KIND && r.device === g.entry?.id);
}
/** A Head Library kit's SysEx. */
export async function headKitBytes(g, row) {
  const lib = await headLibrary(g);
  const patch = lib ? await lib.getPatch(row.sub, row.id) : null;
  if (!patch) throw new Error('That Head Library kit is not reachable: reconnect the Head Library folder.');
  return dataMessages(patch);
}
/**
 * Keep a kit in the Head Library: a patch of kind 'drum-kit' (its SysEx, with the device's settings for people) in the
 * sub-library "<model> drum kits" (made once, for this device); a kit of the same name there is replaced. Returns the
 * sub-library's name, or null without a Head Library.
 */
export async function addKitToHead(g, { name, bytes }) {
  const lib = await headLibrary(g);
  if (!lib) return null;
  const spec = specOf(g);
  const label = subName(g);
  let sub = lib.subs().find((s) => s.name === label && (!s.device || s.device.id === g.entry.id))?.id;
  if (!sub) sub = await lib.createSub(label, { device: deviceRef(g.entry) });
  const patch = dataPatch(g.entry, name, splitSysex(bytes), { name, kind: KIT_KIND, settings: spec?.settings?.(bytes), notes: spec?.describe?.(bytes)?.title ?? '', source: { file: `${g.entry.model} editor`, slot: 'Drum kit' } });
  const old = (await lib.allRows()).find((r) => r.sub === sub && r.kind === KIT_KIND && r.name === name);
  if (old) patch.id = old.id;
  await lib.addPatches(sub, [patch], []);
  return label;
}

// ------------------------------------------------------------------ the pages
/**
 * The Kit list of a pattern or song (key: patterns.itemKey / songs.itemKey): No kit, or a kit kept in the Branch
 * Library; choosing one attaches it and sends it (spec.apply, why 'select'). onChange(entry | null) after a change.
 */
export function kitSelect(g, def, key, { onChange, what = 'pattern' } = {}) {
  const spec = def.groove?.drumKits;
  if (!spec || key == null) return null;
  const word = (x) => (typeof x === 'function' ? x(what) : x);
  const sel = h('select', {
    title: word(spec.note) ?? 'The drum kit this plays with (kits are saved on the Drum setup page)',
    onchange: async () => {
      const id = sel.value === '' ? null : kits.find((k) => String(k.id) === sel.value)?.id ?? null;
      try {
        await attachKit(g, key, id);
        const kit = id == null ? null : kits.find((k) => k.id === id);
        onChange?.(kit);
        if (kit && g.connected) toast((await spec.apply(grooveApi(g, def), kit.bytes, { map: null, why: 'select' })) || `${kit.name} sent`, 'good', 2500);
      } catch (err) { g.error?.(err, 'Kit'); }
    },
  }, h('option', { value: '' }, 'No kit'));
  let kits = [];
  const el = h('label.small.groove-kit', { title: sel.title }, `${word(spec.label) ?? 'Kit'} `, sel);
  listKits(g).then((list) => {
    kits = list;
    for (const k of list) sel.append(h('option', { value: String(k.id), title: spec.describe?.(k.bytes)?.title ?? '' }, kitLabel(spec, k)));
    sel.value = String(list.find((k) => k.attached.includes(key))?.id ?? '');
    if (!list.length) sel.title = `${sel.title}. No kit saved yet: Save kit on the Drum setup page.`;
  }).catch(() => {});
  return el;
}
const kitLabel = (spec, k) => { const info = spec?.describe?.(k.bytes); return info?.label ? `${k.name} · ${info.label}` : k.name; };
/** What a MIDI file of a pattern or song carries for its kit (null: no kit). */
export function kitFileMessages(spec, kit) {
  if (!kit) return null;
  return spec?.fileMessages ? spec.fileMessages(kit.bytes) : splitSysex(kit.bytes);
}

// ------------------------------------------------------------------ the Drum kit view's toolbar (views/kit.js)
/** Save kit… and Apply kit… for obj.kit.actions (views/kit.js): run(api, mapKey). */
export function kitActions(spec) {
  const w = spec.words ?? {};
  return [
    { label: w.save ?? 'Save kit…', title: w.saveTitle ?? 'Save this kit by name in the Branch Library (and in the Head Library, if you tick it), or as a .syx file. The unit forgets the kit when it loads its own kit again.', run: (api, map) => saveKitDialog(api, spec, map) },
    { label: w.apply ?? 'Apply kit…', title: w.applyTitle ?? 'Send a saved kit or a .syx file to the unit. Use it after the unit loaded its own kit again, for example when you selected a pattern on its panel.', run: (api, map) => applyKitDialog(api, spec, map) },
  ];
}

/** Save the map shown as a named kit: the name box, the Head Library choice, or a .syx file. */
export async function saveKitDialog(api, spec, map) {
  const g = api.g;
  const cap = spec.capture(api, map);
  const info = spec.describe?.(cap.bytes);
  const kits = await listKits(g);
  const head = await headLibrary(g);
  const nameInp = h('input', { type: 'text', value: cap.name ?? '', maxlength: spec.nameLength ?? 24, title: spec.nameHelp ?? '', 'aria-label': 'Kit name' });
  const headBox = h('input', { type: 'checkbox', checked: !!head });
  const body = h('div.col',
    info?.title ? h('p.small.muted', info.title) : null,
    h('label.field', 'Name', nameInp),
    spec.nameHelp ? h('div.small.muted', spec.nameHelp) : null,
    head ? h('label.row.small', { title: `A patch of kind drum kit in the Head Library's sub-library "${subName(g)}": it is kept with your library folder` }, headBox, ' Also keep it in the Head Library') : null,
    kits.length ? h('div.small.muted', `Kits kept: ${kits.map((k) => k.name).join(', ')}`) : null);
  const r = await dialog('Save kit', body, [{ label: 'Cancel', value: null }, { label: 'Save as .syx file', value: 'file' }, { label: 'Save', value: 'save', primary: true }]);
  if (!r) return null;
  const name = (nameInp.value || cap.name || 'Kit').trim().slice(0, spec.nameLength ?? 24);
  const bytes = spec.rename ? spec.rename(cap.bytes, name) : cap.bytes;
  if (r === 'file') {
    downloadBlob(bytes, `${safeFileName(name)}.syx`, 'application/octet-stream');
    return null;
  }
  const same = kits.find((k) => k.name === name);
  if (same && !(await (api.confirm ?? confirmDialog)('Save kit', `Replace the kit "${name}"?${same.attached.length ? ` ${same.attached.map((k) => spec.keyLabel?.(k) ?? k).join(', ')} then play the new one.` : ''}`, 'Replace'))) return null;
  const id = await saveKit(g, { name, bytes, id: same?.id ?? null });
  spec.saved?.(api, map, { id, name, bytes });
  let where = 'Branch Library';
  if (head && headBox.checked) {
    try { const sub = await addKitToHead(g, { name, bytes }); if (sub) where += ` and the Head Library (${sub})`; } catch (err) { g.error?.(err, 'Head Library'); }
  }
  (api.toast ?? toast)(`Kit "${name}" kept in the ${where}`, 'good', 3000);
  api.refresh?.();
  return id;
}

/** Send a saved kit (Branch Library or Head Library) or a .syx file to the unit. */
export async function applyKitDialog(api, spec, map) {
  const g = api.g;
  const kits = await listKits(g);
  const inBranch = (bytes) => kits.some((k) => sameBytes(k.bytes, bytes));
  const head = (await headKits(g)).filter((r) => !kits.some((k) => k.name === r.name));
  const cur = spec.current?.(api) ?? null;
  const first = kits.find((k) => cur != null && k.attached.includes(cur)) ?? kits.find((k) => k.id === kstate(g).last) ?? kits[0];
  const choices = [
    ...kits.map((k) => [`b:${k.id}`, kitLabel(spec, k)]),
    ...head.map((r) => [`h:${r.sub}/${r.id}`, `${r.name} · Head Library (${r.subName})`]),
  ];
  const sel = h('select', { 'aria-label': 'Kit' }, choices.map(([v, l]) => h('option', { value: v }, l)));
  if (first) sel.value = `b:${first.id}`;
  const maps = spec.maps?.(api) ?? [];
  const mapSel = maps.length > 1 ? h('select', { 'aria-label': 'Map' }, maps.map(([v, l]) => h('option', { value: String(v) }, l))) : null;
  if (mapSel) mapSel.value = String(map ?? maps[0][0]);
  const w = spec.words ?? {};
  const body = h('div.col',
    w.applyNote ? h('p.small.muted', w.applyNote) : null,
    choices.length ? h('label.field', 'Kit', sel) : h('p', 'No kit saved yet. Click Save kit to save the kit shown, or open a .syx file.'),
    mapSel ? h('label.field', 'Send to', mapSel) : null,
    cur != null && first?.attached.includes(cur) ? h('div.small.muted', `The kit of ${spec.keyLabel?.(cur) ?? cur} is selected.`) : null);
  const r = await dialog(w.applyDialog ?? 'Apply kit', body, [{ label: 'Cancel', value: null }, { label: 'Open .syx file…', value: 'file' }, ...(choices.length ? [{ label: w.applyButton ?? 'Apply', value: 'apply', primary: true }] : [])]);
  if (!r) return null;
  const to = mapSel ? (Number.isNaN(Number(mapSel.value)) ? mapSel.value : Number(mapSel.value)) : map;
  let bytes = null, name = '', id = null;
  if (r === 'file') {
    const [f] = await (api.pickFiles ?? pickFiles)('.syx,.mid,.midi', false);
    if (!f) return null;
    const msgs = sysexMessages(new Uint8Array(await f.arrayBuffer()));
    const fileBytes = joinMsgs(msgs);
    const info = spec.describe?.(fileBytes);
    if (!info) { (api.toast ?? toast)(`${f.name} holds no ${g.entry?.model ?? ''} drum kit.`, 'warn', 5000); return null; }
    name = (info.name || f.name.replace(/\.[^.]+$/, '')).trim();
    bytes = fileBytes;
    // kept, so it can be attached and applied again
    id = inBranch(bytes) ? kits.find((k) => sameBytes(k.bytes, bytes)).id : await saveKit(g, { name, bytes });
  } else if (sel.value.startsWith('b:')) {
    const k = kits.find((x) => `b:${x.id}` === sel.value);
    ({ bytes, name, id } = k);
  } else {
    const row = head.find((x) => `h:${x.sub}/${x.id}` === sel.value);
    bytes = await headKitBytes(g, row);
    name = row.name;
    // a Head Library kit is copied into the Branch Library (where kits are attached)
    id = await saveKit(g, { name, bytes });
  }
  kstate(g).last = id;
  const text = await spec.apply(api, bytes, { map: to, why: 'apply' });
  (api.toast ?? toast)(text || `Kit "${name}" sent`, 'good', 2500);
  api.refresh?.();
  return id;
}
