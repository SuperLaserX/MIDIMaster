// Roland SYSTEM-8: patches for a PLUG-OUT slot. An install puts a PLUG-OUT into a slot but never its patches: the
// slot keeps the 64 patches made for the PLUG-OUT that was there, and those can be silent on the new engine. This
// module gives a slot patches: from the patch bank file of the PLUG-OUT's own plug-in (the user's file, read here and
// never shipped), or 64 basic sounds (the engine editor's init sound). See docs/devices/roland-system8.md,
// "Patches for a PLUG-OUT slot".
//
// Patch bank file ("<n> Preset.bin" in the plug-in's Patch folder; plain data, every byte 7-bit):
//   "KoaBankFile" + 5 digits, a model tag ("PG-" + name, no length, no end mark), then 64 records.
//   Record of the PLUG-OUTs with the SYSTEM-1's patch (SH-101, SH-2, SYSTEM-100, PROMARS), 683 bytes:
//     name[16], 27 bytes of the plug-in's list (category ...), the `patch` struct (640 bytes, SysEx layout).
//   Record of the others (JUPITER-8, JUNO-106, JX-3P, JUNO-60, JUPITER-4, SYSTEM-8), 20223 bytes:
//     name[16], 12 bytes, the whole sound (patch + patch2 + patch3 = 20195 bytes, SysEx layout).

import * as M from './roland-system8-mem.js';

const RECORDS = 64;
const NAME_AT = 0x80;
/** The two record layouts: {record, head (bytes between the name and the data), size (data bytes)}. */
export const LAYOUTS = [
  { record: 16 + 27 + M.S_PATCH.size, head: 27, size: M.S_PATCH.size },
  { record: 16 + 12 + M.FULL_SIZE, head: 12, size: M.FULL_SIZE },
];
/** Model tag of a patch bank -> the PLUG-OUT's model id (the slot record's). */
export const BANK_TAGS = {
  'PG-SH101': 1, 'PG-SH2': 2, 'PG-SYS100': 3, 'PG-PRMRS': 4, 'PG-SYS8': 5, 'PG-SYSTEM8': 5, 'PG-JP8': 6, 'PG-JU106': 7, 'PG-JX3P': 8, 'PG-JU60': 10, 'PG-JP4': 11,
};
const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; };

export class NotBank extends Error {}

/**
 * Read a plug-in patch bank. Throws NotBank when the bytes are no such file, Error (with the reason) when the file
 * cannot be used. Returns {tag, model (PLUG-OUT model id), whole (records hold the whole sound), records: 64 x
 * {name, data}}.
 */
export function readPresetBank(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (b.length < 32 || !/^KoaBankFile\d{5}$/.test(ascii(b, 0, 16))) throw new NotBank('This file is not a patch bank of a plugin (a "Preset.bin" file starts with KoaBankFile).');
  const layout = LAYOUTS.find((l) => { const n = b.length - 16 - RECORDS * l.record; return n >= 4 && n <= 16; });
  if (!layout) throw new Error(`This patch bank has another layout than the PLUG-OUT plugins use (${b.length} bytes): it is not read.`);
  const at = b.length - RECORDS * layout.record;
  const tag = ascii(b, 16, at - 16);
  if (!/^PG-[\x21-\x7e]+$/.test(tag)) throw new Error('This patch bank has no model tag: it is not read.');
  // plain data only: the records are SysEx data (7-bit). A packed or locked file is left alone.
  for (let i = at; i < b.length; i++) if (b[i] & 0x80) throw new Error('This patch bank is not plain data (it can be packed or locked): it is not read.');
  const model = BANK_TAGS[tag];
  if (model === undefined) throw new Error(`This patch bank is for "${tag.slice(3)}", which is no SYSTEM-8 PLUG-OUT.`);
  const records = Array.from({ length: RECORDS }, (_, i) => {
    const o = at + i * layout.record;
    return { name: ascii(b, o, 16).replace(/[^\x20-\x7d]/g, ' '), data: b.slice(o + 16 + layout.head, o + 16 + layout.head + layout.size) };
  });
  return { tag, model, whole: layout.size === M.FULL_SIZE, records };
}

/** Write a 16-character name into a sound (the OS's name characters 32-125; the 48 unused characters stay). */
export function setName(d, text) {
  const s = String(text).padEnd(16).slice(0, 16);
  for (let i = 0; i < 16; i++) { const c = s.charCodeAt(i) >= 32 && s.charCodeAt(i) <= 125 ? s.charCodeAt(i) : 32; d[NAME_AT + 2 * i] = c >> 4; d[NAME_AT + 2 * i + 1] = c & 15; }
  return d;
}
export const nameOf = (d) => { let s = ''; for (let i = 0; i < 16; i++) s += String.fromCharCode(((d[NAME_AT + 2 * i] & 15) << 4) | (d[NAME_AT + 2 * i + 1] & 15)); return s.replace(/[^\x20-\x7e]/g, ' ').trimEnd(); };

// the fine LFO rate and cutoff of patch2 (32-bit floats 0.0-1.0, 8 nibbles): the unit's patches keep them at panel
// value / 255 (panel LFO RATE at 4, FILTER CUTOFF at 58: 2 nibbles each, the same in every engine)
const FINE = [{ panel: 4, word: M.S_PATCH2.compact(0) }, { panel: 58, word: M.S_PATCH2.compact(5 * 0x800 + 2) }];
const floatBits = (f) => { const v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, f); return v.getUint32(0); };
function setFine(d) {
  for (const { panel, word } of FINE) {
    let w = floatBits((((d[panel] & 15) << 4) | (d[panel + 1] & 15)) / 255);
    for (let i = 7; i >= 0; i--) { d[word + i] = w & 15; w >>>= 4; }
  }
  return d;
}

/**
 * The 64 sounds of a bank, each as the editor keeps a sound (patch + patch2 + patch3). `init` = the engine's init
 * sound: a bank that holds only the `patch` struct takes its effects, chord memory and step sequencer from it.
 */
export function bankSounds(bank, init) {
  return bank.records.map((r) => {
    const d = Uint8Array.from(init);
    d.set(r.data, 0);
    if (!bank.whole) setFine(d);
    return setName(d, r.name);
  });
}

/** 64 copies of the engine's init sound, named "Basic sound 01" ... "Basic sound 64". */
export function basicSounds(init) {
  return Array.from({ length: RECORDS }, (_, i) => setName(Uint8Array.from(init), `Basic sound ${String(i + 1).padStart(2, '0')}`));
}

// ------------------------------------------------------------------ the engine editors' data
/** The editor's data for PLUG-OUT model id `model` (5 = the SYSTEM-8 engine): {name, init, params}, or null. */
export async function engineOf(model) {
  const { SHARED } = await import('./roland-system8.js');
  if (model === 5) return { name: 'SYSTEM-8', init: SHARED.initPatch(), params: SHARED.PARAMS };
  const { ENGINES } = await import('./roland-system8-plugouts.js');
  const E = Object.values(ENGINES).find((x) => x.model === model);
  if (!E) return null;
  const EN = await import('./roland-system8-engines.js');
  return { name: E.name, init: EN.engineInit(E), params: EN.engineParams(E) };
}

/**
 * Values of the `patch` struct that are out of the engine's range take the init sound's value (old plug-in banks keep
 * text where the SYSTEM-8 keeps values: a clamp would switch the arpeggio on). Returns the number of sounds changed.
 */
export async function fitSounds(sounds, engine) {
  const { readParam, writeParam } = await import('../../core/model/memmap.js');
  const own = engine.params.filter((p) => !p.get && !p.hidden && p.offset < M.S_PATCH.size && (p.offset < NAME_AT || p.offset >= 0x100) && typeof p.min === 'number' && typeof p.max === 'number');
  let changed = 0;
  for (const d of sounds) {
    let hit = false;
    for (const p of own) { const v = readParam(d, p); if (v < p.min || v > p.max) { writeParam(d, p, readParam(engine.init, p)); hit = true; } }
    if (hit) changed++;
  }
  return changed;
}

// ------------------------------------------------------------------ the job
const LABEL = (i) => `${'ABCDEFGH'[i >> 3]}-${(i & 7) + 1}`;
/**
 * Inside a transfer job: read the 64 patches of `slot` (keep(messages) saves them before anything is written), then
 * write `sounds` into the slot, one DT1 per leaf (whole OS parameters), at the pace of a restore.
 */
export async function fillSlot(io, slot, sounds, { dev = M.DEV, listen, keep = null, rate = 50000, gap = 4, sleep, now, readTimeout } = {}) {
  const I = await import('./roland-system8-install.js');
  const old = await I.readSlotPatches(io, slot, { dev, listen, ...(readTimeout ? { timeout: readTimeout } : {}) });
  if (keep) await keep(old);
  const pace = I.pacer({ rate, gap, sleep, now, signal: io.signal });
  let sent = 0;
  for (const [i, d] of sounds.entries()) {
    for (const m of M.fullMessages(M.slotBases(slot, i), d, dev)) { const b = Uint8Array.from(m); await pace(b.length); io.send(b); sent++; }
    io.progress(i + 1, sounds.length, `Storing ${LABEL(i)}`);
  }
  return { slot, old: old.length, sent };
}

// ------------------------------------------------------------------ the texts
/** The visible warning before and after an install of another PLUG-OUT (`old`: the PLUG-OUT the slot held, or null).
 *  The editor cannot know which PLUG-OUT the slot's patches were made for: it says what it knows. */
export const noPatchesTitle = (slot, name) => `PLUG-OUT ${slot} has no new patches for ${name}`;
export const noPatchesText = (name, old) => `The slot keeps its 64 patches${old ? `, last used with ${old}` : ''}. These can be silent with ${name} until the slot gets new patches.`;
/** What the unit does with patches written over MIDI. */
export const LOST_AT_POWER_OFF = 'The SYSTEM-8 loses these patches when it is switched off. To keep a patch, select it on the unit and press WRITE. To keep all of them, use "Save to SD card..." with "Everything, for RESTORE".';
export const BASIC_SENT = 'A basic sound is now in the temporary patch. The stored patches did not change.';
const BANK_HINT = (name) => `Select a patch bank file of the ${name} plugin: "1 Preset.bin" or another number in its Patch folder. On Windows the folder is C:\\Program Files\\Common Files\\VST3\\Roland\\${name}\\Patch. Each file holds 64 patches.`;
const PAGE_HINT = 'To give it patches later, use "Import default patches..." on the PLUG-OUT patches page.';

// ------------------------------------------------------------------ the actions
const devOf = (api) => (api.ctx?.deviceId ?? M.DEV) & 0x7f;
const stamp = () => new Date().toLocaleString();
const joinMsgs = (msgs) => { const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of msgs) { out.set(m, o); o += m.length; } return out; };

/** After an install of another PLUG-OUT: select the slot's first patch and send the engine's init sound to the
 *  temporary patch, so that the new engine is heard at once. Nothing is stored. Resolves true when it was sent. */
export async function sendBasicSound(api, slot, engine) {
  if (!api.send || !engine) return false;
  const { SHARED } = await import('./roland-system8.js');
  await SHARED.playSlot(api, slot, 0);
  const cur = await SHARED.currentPatch(api).catch(() => null);
  if (!cur || cur.number !== slot * 64 || cur.perform !== 0) return false; // the unit did not switch: its temporary patch belongs to another engine
  api.send(M.fullMessages(M.tempBases(0), engine.init, devOf(api)), 'plugout:basic');
  return true;
}

/**
 * Give PLUG-OUT `slot` 64 patches. opts.source: 'file' (the plug-in's patch bank file, the user selects it), 'basic'
 * (64 basic sounds) or a library bank {entry, patches}; opts.slot / opts.unit when the caller knows them; opts.model:
 * the PLUG-OUT whose slot the slot question shows first; the rest
 * goes to fillSlot (tests). Resolves {slot, what, backup, sent, changed} or null (cancelled).
 */
export async function patchesAction(api, { slot = null, source = 'file', unit = null, pick = null, model = null, ...opts } = {}) {
  const I = await import('./roland-system8-install.js');
  const { startTransfer } = await import('../generic/dumpjob.js');
  const u = unit || await I.readSlots(api);
  let n = slot;
  if (!n) {
    const first = [1, 2, 3].find((s) => model !== null && u.slots[s]?.model === model) || [1, 2, 3].find((s) => !u.slots[s]?.empty) || 1;
    const a = await api.form(source === 'basic' ? 'Fill with basic sounds' : 'Import default patches', [
      { key: 'slot', label: 'Slot', type: 'select', value: String(first), options: [1, 2, 3].map((s) => ({ value: String(s), label: `PLUG-OUT ${s}: ${I.slotText(u.slots[s])}` })) },
    ], 'Next', source === 'basic'
      ? 'Replaces the 64 patches of the slot by 64 copies of the basic sound of its PLUG-OUT. These are not the default patches of the PLUG-OUT.'
      : 'Replaces the 64 patches of the slot by the 64 patches of a patch bank file. The file comes with the plugin of the PLUG-OUT.');
    if (!a) return null;
    n = Number(a.slot);
  }
  const info = u.slots[n];
  if (!info || info.empty) throw new Error(`PLUG-OUT ${n} is empty. Install a PLUG-OUT first.`);
  const engine = await engineOf(info.model);
  if (!engine) throw new Error(`The editor does not know the PLUG-OUT in slot ${n} (${I.slotText(info)}).`);
  const g = api.g;
  let sounds; let what; let changed = 0;
  let from = source;
  if (from === 'file') {
    // patches of this PLUG-OUT that the user has: slot backups in the Branch Library
    const banks = I.bankSources(await g.host.library.list(g.entry.id), I._test.splitter).filter((s) => s.backup?.model === info.model);
    if (banks.length) {
      const a = await api.form('Import default patches', [
        { key: 'from', label: 'From', type: 'select', value: 'file', options: [{ value: 'file', label: 'A patch bank file of the plugin' }, ...banks.map((s, i) => ({ value: String(i), label: s.entry.name }))] },
      ], 'Next', `The Branch Library holds ${banks.length === 1 ? 'a backup' : 'backups'} made with ${engine.name} in a slot.`);
      if (!a) return null;
      if (a.from !== 'file') from = banks[Number(a.from)];
    }
  }
  if (from === 'basic') {
    sounds = basicSounds(engine.init);
    what = '64 basic sounds';
  } else if (from && typeof from === 'object') {
    sounds = from.patches.map((d) => Uint8Array.from(d));
    what = `the 64 patches of "${from.entry.name}"`;
  } else {
    if (!(await api.confirm('Select the patch bank file', BANK_HINT(engine.name), 'Select the file'))) return null;
    const f = (await (pick || (async () => (await import('../../core/ui/dom.js')).pickFiles('.bin', false)))())?.[0];
    if (!f) return null;
    const bank = readPresetBank(new Uint8Array(await f.arrayBuffer()));
    if (bank.model !== info.model) {
      const other = await engineOf(bank.model);
      throw new Error(`"${f.name}" holds ${other?.name || bank.tag.slice(3)} patches. PLUG-OUT ${n} holds ${info.name}: select the patch bank file of ${engine.name}.`);
    }
    sounds = bankSounds(bank, engine.init);
    changed = await fitSounds(sounds, engine);
    what = `the 64 patches of "${f.name}"`;
  }
  const ok = await api.confirm(`Replace the patches of PLUG-OUT ${n}`,
    `The 64 patches of PLUG-OUT ${n} (${info.name}) are replaced by ${what}. The editor first saves the patches of the slot in the Branch Library. ${LOST_AT_POWER_OFF}`, 'Replace', true);
  if (!ok) return null;
  const dev = devOf(api);
  const backup = `PLUG-OUT ${n} backup ${stamp()}: ${I.slotText(info)} (64 patches)`;
  const res = await startTransfer(g, {
    title: `Patches for PLUG-OUT ${n}`,
    text: `Reading the 64 patches of PLUG-OUT ${n}, then storing ${what}. About 1 minute.`,
    warning: 'Do not switch the SYSTEM-8 off and do not use it until this ends.',
    done: () => null,
    run: (io) => fillSlot(io, n, sounds, {
      dev, listen: (fn) => g.transport.on('sysex', fn),
      keep: async (msgs) => {
        await g.host.library.put({ device: g.entry.id, name: backup, bytes: joinMsgs(msgs), kind: 'sysex', notes: `The 64 patches of PLUG-OUT ${n} as the unit sent them before ${what} replaced them (${msgs.length} DT1 messages). To put them back: Install the container with this entry as its patch bank. ${I.backupTag(n, info)}` });
        g.emit?.('library');
      },
      ...opts,
    }),
  });
  if (!res) return null;
  // the unit must show the first and the last patch by name, then it plays the first
  const { SHARED } = await import('./roland-system8.js');
  for (const i of [0, 63]) {
    const got = await SHARED.readName(api, M.slotPatchAddr(n, i));
    if (got !== nameOf(sounds[i])) throw new Error(`PLUG-OUT ${n} ${LABEL(i)} reads "${got}", not "${nameOf(sounds[i])}". The SYSTEM-8 did not take every patch: check the connection, then do this again. The old patches are in the Branch Library: "${backup}".`);
  }
  if (api.send) await SHARED.playSlot(api, n, 0);
  api.toast(`PLUG-OUT ${n} now has ${what}. ${LOST_AT_POWER_OFF} The old patches are in the Branch Library: "${backup}".${changed ? ` ${changed} patches had values out of range: these values are set to the basic sound.` : ''}`, 'good', 30000, { sticky: true });
  return { slot: n, what, backup, sent: res.sent, changed };
}

/**
 * After an install that put another PLUG-OUT into `slot` and wrote no patch bank: the basic sound into the temporary
 * patch, then the offer of patches. opts.old: the PLUG-OUT the slot held; the rest goes to patchesAction. Resolves what
 * patchesAction resolves, or null.
 */
export async function afterSwap(api, slot, info, { old = null, ...opts } = {}) {
  const I = await import('./roland-system8-install.js');
  const warn = noPatchesText(info.name, old);
  const engine = await engineOf(info.model);
  const basic = await sendBasicSound(api, slot, engine).catch(() => false);
  const held = `PLUG-OUT ${slot} now holds ${I.slotText(info)}.`;
  const a = await api.form(noPatchesTitle(slot, info.name), [
    { key: 'source', label: 'Patches', type: 'select', value: 'file', options: [
      { value: 'file', label: 'Import default patches (a file of the plugin)' },
      { value: 'basic', label: 'Fill with 64 basic sounds' },
      { value: '', label: 'None now' },
    ] },
  ], 'Next', `${held} ${warn}${basic ? ` ${BASIC_SENT}` : ''}`);
  if (a?.source) {
    const unit = { slots: { [slot]: info } };
    const res = await patchesAction(api, { slot, source: a.source, unit, ...opts });
    if (res) return res;
  }
  api.toast(`${held} ${warn}${basic ? ` ${BASIC_SENT}` : ''} ${PAGE_HINT}`, 'warn', 30000, { sticky: true });
  return null;
}
