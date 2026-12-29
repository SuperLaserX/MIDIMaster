// Head Library importers: files of any supported kind -> Head Library patches and samples.
//
//   .syx              SysEx: each mapped device's definition picks its messages (def.recognise) and
//                     splits them into objects (def.libraryItems); every object becomes a patch with
//                     all its settings (an item no object reads: a data patch, or one of the item's own
//                     kind, e.g. a groovebox's 'drum-kit'). SysEx no definition reads is kept as a data entry. Kurzweil K2000
//                     objects (WRITE messages: a RAM backup, a Branch Library recording) become programs
//                     with their keymaps and soundblocks, as from a .krz file (the sample audio is not in SysEx).
//   .mid .midi        the SysEx inside a Standard MIDI File, as above
//   .krz .k25 .k26    Kurzweil object files: each program with its keymaps and soundblocks; the
//                     sample audio becomes WAV files. Files and SysEx of the K2500 and K2600 go to
//                     their own editors (devices/defs/kurzweil-k2500-import.js decides)
//   .wav .aif .aiff   a sample (AIFF is kept as WAV, its samples unchanged)
//   .qpat .qpre .wtrs .map, .pro .pgdata .wt, W3_MSAMPLE .bin   factory packs of the Waldorf Quantum / Iridium and the
//                     3rd Wave (packs/): patches with the samples and wavetables they use, the whole file kept
//   .json             Head Library patch files (one, or an array)
//   .j8k              SysEx (JP-8000/8080 plug-in banks), as .syx
//   .prlgunit .mnlgxdunit .ntkdigunit .nts1mkiiunit .nts3unit .drmlgunit   user units of the logue instruments, kind
//                     'logue-unit' (logue-units.js): the file is kept as it is; the library holds each unit once
//   .svz (.bin)       ZEN-Core sound files and software banks (devices/defs/zencore-files.js)
//   other formats     a definition's readFile(name, bytes) hook, sync or async (the JP-8000's WinJPLib .pat/.pfm, the
//                     V-Synth XT's .p00 patch files, VC-2 .p02 patch files and VC-1 .P10 bank files, the
//                     .svd files of the Fantom-G and the GAIA SH-01, the .mmp patch files of the Moog Muse)
//   .iso .bin .img (+ .cue)  disk and CD images: every importable file inside is imported
//   .zip              archives: every importable file inside (Mac resource forks skipped)
//
// importFiles(files, opts) -> {patches, samples, report, streamed}
//   opts.onSample(sample) (async): each sample is handed over as soon as it is read (written to the library
//   folder by the caller) instead of being kept in `samples` until the end, so a big disk image does not hold
//   every WAV in memory; `streamed` counts them.
//   files: [{name, blob}] (a File is fine); opts.onProgress(text); opts.hint: device id to prefer
//   when a dump fits several models equally well; opts.device: the device the files are from (see
//   importSysex).

import { splitSysex, manufacturerName, manufacturerId } from '../midi/describe.js';
import { smfSysex, isSmf, repairSmfLengths } from '../midi/smf.js';
import { isDamagedRoland } from '../midi/roland.js';
import { DEVICES, DEF_IDS, loadDef, getDevice } from '../../devices/registry.js';
import { patchFromObject, dataPatch } from '../../devices/patches.js';
import { deviceIndex, makerKey, modelKey } from '../../devices/deviceindex.js';
import { makePatch, isPatch, newId } from './format.js';
import { categorize } from './categories.js';
import { LOGUE_FILE, LOGUE_KIND, readUnitFile } from './logue-units.js';
import { parseWav, aiffToWav } from '../wav.js';
import { BlobSource, BytesSource } from '../disk/source.js';
import { isZip } from '../disk/zip.js';
import { isSvz } from '../../devices/defs/zencore-svz.js';
import { PackSet, PACK_FILE, importPackFile, isMultisample, packOrder } from './packs/index.js';

export const IMPORTABLE = /\.(syx|mid|midi|krz|k25|k26|wav|aif|aiff|json|j8k|pat|pfm|ptn|p00|p02|p10|qpat|qpre|wtrs|map|pro|pgdata|wt|nlas|nlap|nlab|nl4s|nl4p|nl4b|mnfbank|mmp|fav|mnlgxdprog|mnlgxdlib|nts1mkiiprog|prlgunit|mnlgxdunit|ntkdigunit|nts1mkiiunit|nts3unit|drmlgunit|svz|svd|zip|iso|bin|img|ima|cue)$/i;
const INSIDE_IMAGES = /\.(syx|mid|midi|krz|k25|k26|wav|aif|aiff|json|j8k|pat|pfm|ptn|p00|p02|p10|mmp|fav|mnlgxdprog|mnlgxdlib|nts1mkiiprog|prlgunit|mnlgxdunit|ntkdigunit|nts1mkiiunit|nts3unit|drmlgunit|svz|svd|zip)$/i;
// inside a ZIP: the same, disk images too (one level of archives inside archives)
const INSIDE_ZIP = /\.(syx|mid|midi|krz|k25|k26|wav|aif|aiff|json|j8k|pat|pfm|ptn|p00|p02|p10|qpat|qpre|wtrs|map|pro|pgdata|wt|op6program|op6all|op6lib|nlas|nlap|nl4s|nl4p|mnfbank|mmp|fav|mnlgxdprog|mnlgxdlib|nts1mkiiprog|prlgunit|mnlgxdunit|ntkdigunit|nts1mkiiunit|nts3unit|drmlgunit|svz|svd|zip|iso|img|ima)$/i;

// A File (or Blob) has a bytes() method in current browsers, so test for Blob first.
const isBlob = (f) => typeof Blob !== 'undefined' && f instanceof Blob;
const bytesOf = async (f) => (f.blob ? new Uint8Array(await f.blob.arrayBuffer()) : Uint8Array.from(f.bytes));

// ------------------------------------------------------------------ SysEx
const DEF_BATCH = 24; // definitions loaded at the same time: the browser fetches their files side by side
/** The definitions of these ids: [{id, def}] in the order of DEF_IDS, a definition shared by several ids (M1 and M1R)
 *  once, under the first of them (the best fit of a message depends on both). */
async function defsOf(ids, has) {
  const wanted = DEF_IDS.filter((id) => ids.has(id)), taken = new Set(), out = [];
  for (let i = 0; i < wanted.length; i += DEF_BATCH) {
    const part = wanted.slice(i, i + DEF_BATCH), defs = await Promise.all(part.map((id) => loadDef(id)));
    part.forEach((id, k) => { const def = defs[k]; if (def?.[has] && !taken.has(def)) { taken.add(def); out.push({ id, def }); } });
  }
  return out;
}
/**
 * The definitions that may read these messages, found in the table of what each editor accepts (devices/deviceindex.js),
 * so an import loads a few of the 740 definitions and not all. wide: those of the makers of the messages; else only
 * those of their models (the maker 41 has some 200 editors). A definition without a row there is always taken.
 */
export async function defsForMessages(msgs, { wide = false, also = [] } = {}) {
  const table = await deviceIndex(), keys = new Set(msgs.map((m) => (wide ? makerKey(m) : modelKey(m))));
  // messages with MIDI-file length bytes in front (repairSmfLengths): the maker behind those
  if (wide) repairSmfLengths(msgs, (m) => { keys.add(makerKey(m)); return false; });
  return defsOf(new Set([...also, ...DEF_IDS.filter((id) => { const r = table[id]; return !r || r.a || (wide ? r.s : r.m)?.some((k) => keys.has(k)); })]), 'recognise');
}

/**
 * Patches from a list of SysEx messages.
 * opts.hint: the device id to prefer when messages fit several models equally.
 * opts.device: the device the messages came from (a device's Branch Library, or chosen on import): it is
 * also the hint, and SysEx of its manufacturer that no definition reads is kept as its data.
 */
export async function importSysex(msgs, { file = '', hint = null, device = null } = {}) {
  const patches = [];
  const report = [];
  hint = hint || device;
  // Kurzweil K2000 objects, before the definitions: programs with their keymaps and soundblocks
  const k2 = msgs.filter(isK2Write);
  if (k2.length) {
    const r = await importK2Sysex(k2, file, hint);
    patches.push(...r.patches);
    report.push(...r.report);
    msgs = msgs.filter((m) => !isK2Write(m));
  }
  // the K2000's other messages in a recording (ENDOFBANK after a bank read, DACK...) are its protocol, not data
  const k2Other = msgs.filter(isK2Reply);
  if (k2Other.length) { msgs = msgs.filter((m) => !isK2Reply(m)); report.push({ file, note: `${k2Other.length} K2000 reply message(s) (end of bank, acknowledgements) left out` }); }
  const reads = (d, m) => { if (isDamagedRoland(m)) return false; try { return !!d.def.recognise(m); } catch { return false; } };
  const also = [device, hint].filter((id) => DEF_IDS.includes(id));
  let defs = msgs.length ? await defsForMessages(msgs, { also }) : [];
  // a message that none of them knows: every editor of its maker is asked
  const knows = (d, m) => { try { return reads(d, m) || !!d.def.isRequest?.(m) || !!d.def.refusal?.(m, {}); } catch { return false; } };
  if (msgs.some((m) => !defs.some((d) => knows(d, m)))) defs = await defsForMessages(msgs, { wide: true, also });
  // messages cut out of a MIDI file as raw SysEx (older Branch Library entries): F0 <length> <data> F7
  const repaired = repairSmfLengths(msgs, (m) => defs.some((d) => reads(d, m)));
  if (repaired !== msgs) { msgs = repaired; report.push({ file, note: 'the messages still carried MIDI-file length bytes (a .mid read as raw SysEx); removed' }); }
  // messages each definition reads; a message read by several (JP-8000 / JP-8080) goes to the best fit
  const byDef = new Map();
  const unknown = [];
  // requests (a device's own RQ1, identity requests) are not data: e.g. echoed back by MIDI thru
  const requests = msgs.filter((m) => (m[1] === 0x7e && m[3] === 0x06) || defs.some((d) => d.def.isRequest?.(m)));
  if (requests.length) { msgs = msgs.filter((m) => !requests.includes(m)); report.push({ file, note: `${requests.length} request message(s) left out` }); }
  // replies in which a unit refuses a request (def.refusal: wrong mode, a request it does not know) are not data
  // either (an older dump may hold one)
  const refusals = msgs.filter((m) => defs.some((d) => { try { return !!d.def.refusal?.(m, {}); } catch { return false; } }));
  if (refusals.length) { msgs = msgs.filter((m) => !refusals.includes(m)); report.push({ file, note: `${refusals.length} message(s) in which the unit refuses a request left out` }); }
  const claimants = msgs.map((m) => defs.filter((d) => reads(d, m)));
  const groups = new Map(); // claimant set key -> messages
  msgs.forEach((m, i) => {
    if (!claimants[i].length) { unknown.push(m); return; }
    const key = claimants[i].map((d) => d.id).join('|');
    if (!groups.has(key)) groups.set(key, { cands: claimants[i], msgs: [] });
    groups.get(key).msgs.push(m);
  });
  for (const { cands, msgs: gm } of groups.values()) {
    let best = cands[0];
    if (cands.length > 1) {
      const scored = cands.map((d) => ({ d, s: d.def.prefer ? d.def.prefer(gm) : 1 })).sort((a, b) => b.s - a.s || (b.d.id === hint) - (a.d.id === hint));
      best = scored[0].d;
      const tied = scored.filter((x) => x.s === scored[0].s).map((x) => x.d);
      if (tied.length > 1 && best.id !== hint) report.push({ file, note: `${gm.length} message(s) fit ${tied.map((d) => getDevice(d.id).model).join(' and ')} equally; read as ${getDevice(best.id).model}. If that is wrong, select the device under 'from:' and import again.` });
    }
    if (!byDef.has(best.id)) byDef.set(best.id, []);
    byDef.get(best.id).push(...gm);
  }
  for (const [id, dm] of byDef) {
    const entry = getDevice(id);
    const { def } = defs.find((d) => d.id === id);
    const counts = {};
    const items = def.libraryItems ? def.libraryItems(dm, {}) : dm.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, msgs: [m] }));
    const out = [];
    for (const it of items) {
      // an item that makes its own patch (a user unit: it.toPatch(source)), or null: nothing to keep (an empty slot)
      if (it.toPatch) { const p = await it.toPatch({ file, slot: it.label }); if (p) out.push(p); continue; }
      // an item no object reads may name its own kind (e.g. 'drum-kit'), name, settings and notes (patches.js dataPatch)
      const made = objectPatch(entry, def, it, file) || dataPatch(entry, it.label, it.msgs, { source: { file, slot: it.label }, name: it.name, kind: it.kind, settings: it.settings, notes: it.notes });
      out.push(made);
      linkParts(entry, def, made, def.libraryParts?.(it) || [], file, out);
    }
    for (const p of out) counts[p.kind] = (counts[p.kind] || 0) + 1;
    patches.push(...out);
    report.push({ file, device: entry.model, counts });
  }
  // A device's own messages that its definition cannot read (checksum errors, cut short in the
  // file): kept as that device's data, credited to the model the rest of the file was read as.
  const damaged = new Map();
  const rest = [];
  for (const m of unknown) {
    const own = defs.filter((d) => { try { return d.def.isOwn?.(m); } catch { return false; } });
    if (!own.length) { rest.push(m); continue; }
    const pick = own.find((d) => d.id === device) || own.slice().sort((a, b) => (byDef.get(b.id)?.length || 0) - (byDef.get(a.id)?.length || 0))[0];
    if (!damaged.has(pick.id)) damaged.set(pick.id, []);
    damaged.get(pick.id).push(m);
  }
  for (const [id, mm] of damaged) {
    const entry = getDevice(id);
    const p = dataPatch(entry, `Damaged ${entry.model} messages (${mm.length})`, mm, { source: { file } });
    p.notes = `These ${mm.length} message(s) failed their checksum or are cut short in the file, so the ${entry.model} editor cannot read them. They are kept exactly as found.`;
    patches.push(p);
    report.push({ file, device: entry.model, counts: { data: 1 }, note: `${mm.length} damaged message(s) (checksum errors or cut short in the file), kept as data` });
  }
  if (rest.length) {
    // grouped by manufacturer, kept so nothing is lost; the device can be set later
    const byMaker = new Map();
    for (const m of rest) {
      const id = manufacturerId(m) || '??';
      if (!byMaker.has(id)) byMaker.set(id, []);
      byMaker.get(id).push(m);
    }
    const dev = device ? getDevice(device) : null;
    for (const [id, mm] of byMaker) {
      const maker = manufacturerName(id);
      if (dev?.sysex && dev.sysex.toUpperCase() === id.toUpperCase()) {
        // from this device's Branch Library (or chosen on import): its own SysEx, not read by an editor yet
        const p = dataPatch(dev, `${dev.model} SysEx (${mm.length} messages)`, mm, { source: { file } });
        p.notes = `${maker} SysEx from the ${dev.model} that no editor reads yet; kept exactly as found.`;
        patches.push(p);
        report.push({ file, device: dev.model, counts: { data: 1 }, note: `${mm.length} message(s) no editor reads yet, kept as data` });
        continue;
      }
      const candidates = DEVICES.filter((d) => d.sysex && d.sysex.toUpperCase() === id.toUpperCase()).map((d) => d.model);
      const entry = { id: 'unknown', maker, model: `Unknown ${maker} device`, type: 'oth' };
      const p = dataPatch(entry, `${maker} SysEx (${mm.length} messages)`, mm, { source: { file } });
      p.notes = candidates.length ? `No editor reads these yet. ${maker} devices in the catalog: ${candidates.slice(0, 12).join(', ')}${candidates.length > 12 ? '...' : ''}.` : 'No editor reads these yet.';
      patches.push(p);
      report.push({ file, device: `${maker} (not mapped)`, counts: { data: 1 }, note: `${mm.length} message(s) kept as data` });
    }
  }
  return { patches, samples: [], report };
}

/** A patch from one item ({object, data | msgs, label, name}), or null when no object reads it. */
function objectPatch(entry, def, it, file) {
  const objs = it.object ? def.objects.filter((o) => o.key === it.object) : def.libraryItems ? [] : def.objects.filter((o) => o.fromSyx);
  for (const obj of objs) {
    let data = it.data || null;
    if (!data) { try { data = obj.fromSyx?.(it.msgs) ?? null; } catch { data = null; } }
    if (data) return patchFromObject(entry, def, obj, data, { name: it.name || '', source: { file, slot: it.label }, ...(it.tags ? { tags: it.tags } : {}), ...(it.notes ? { notes: it.notes } : {}) });
  }
  return null;
}

/**
 * Objects carried inside another (a performance's own patches): patches of their own, linked from
 * the main one (main.links, and a "Patches" settings group with their names).
 */
function linkParts(entry, def, main, parts, file, out) {
  for (const part of parts) {
    const p = objectPatch(entry, def, { object: part.object, data: part.data, msgs: part.msgs, label: `${main.source.slot || main.name}, ${part.role.toLowerCase()}` }, file);
    if (!p) continue;
    // a part patch left with its default name is listed under its performance's name and category
    if (!p.name.trim() || /^init(ial)?\s*(patch|tone|sound)?\s*\d*$/i.test(p.name.trim())) p.name = `${main.name} (${part.role.toLowerCase()})`;
    if (p.category.id === 'none' && main.category.id !== 'none') p.category = { ...main.category, source: 'performance' };
    out.push(p);
    (main.links ??= []).push({ role: part.role, id: p.id, name: p.name, kind: p.kind });
    (main.settings.Patches ??= {})[part.role] = p.name;
  }
}

/**
 * Files a definition reads itself (readFile(name, bytes, {chosen}) hook; chosen: it is the device asked for):
 * {patches, samples, report} or null. `device` is asked first. The items
 * may carry a note for the report (items.note: what was left out, or why there are none).
 */
async function importByDefs(bytes, file, device = null) {
  // the device asked for, then the editors whose files have this ending, then the others that read files; one part
  // after the other, so the rest is loaded only when nobody has read the file
  const table = await deviceIndex(), ending = /\.[^.]+$/.exec(file.toLowerCase())?.[0];
  const reader = DEF_IDS.filter((id) => !table[id] || table[id].r), byEnding = reader.filter((id) => String(table[id]?.r).split(',').includes(ending));
  const parts = [reader.filter((id) => id === device), byEnding, reader];
  const asked = new Set();
  for (const part of parts) for (const { id, def } of await defsOf(new Set(part), 'readFile')) {
    if (asked.has(def)) continue;
    asked.add(def);
    let items = null;
    try { items = await def.readFile(file, bytes, { chosen: id === device }); } catch { items = null; }
    if (!items) continue;
    const entry = getDevice(id);
    const out = [];
    for (const it of items) {
      // an item without an object (e.g. a JP-8000 RPS pattern from a .ptn file) is kept as its messages
      const made = objectPatch(entry, def, it, file) || (it.msgs?.length ? dataPatch(entry, it.label, it.msgs, { name: it.name, source: { file, slot: it.label }, kind: it.kind, settings: it.settings, notes: it.notes }) : null);
      if (!made) continue;
      out.push(made);
      linkParts(entry, def, made, it.parts || [], file, out);
    }
    const counts = {};
    for (const p of out) counts[p.kind] = (counts[p.kind] || 0) + 1;
    return { patches: out, samples: [], report: [{ file, device: entry.model, counts, ...(items.note ? { [out.length ? 'note' : 'error']: items.note } : {}) }] };
  }
  return null;
}

// ------------------------------------------------------------------ Kurzweil
/**
 * Head Library patches from K2000 objects (describeObjects items), pushed onto `patches`: each program with the
 * keymaps and soundblocks it uses, then the objects no program uses (lone keymaps, samples, effects, setups...).
 * samplesOf(item) -> sample refs of a soundblock. Returns {programs}.
 */
async function k2Patches(items, file, samplesOf, patches) {
  const { closure } = await import('../../devices/defs/kurzweil-k2000-importer.js');
  const { k2000Patch, objectKind } = await import('../../devices/defs/kurzweil-k2000-mainlib.js');
  const { T, typeName } = await import('../../devices/defs/kurzweil-k2000-types.js');
  const entry = getDevice('kurzweil-k2000');
  const programs = items.filter((i) => i.type === T.PROGRAM);
  const used = new Set();
  for (const pg of programs) {
    const keys = closure(items, [pg.key]);
    const objs = [pg, ...items.filter((i) => keys.has(i.key) && i !== pg)];
    const smp = [];
    for (const o of objs.filter((i) => i.type === T.SOUNDBLOCK)) smp.push(...(await samplesOf(o)));
    for (const k of keys) used.add(k);
    patches.push(k2000Patch(entry, { name: pg.name, kind: 'program', file, slot: `Program ${pg.id}`, objs, samples: smp, note: pg.issue || '' }));
  }
  for (const o of items.filter((i) => !used.has(i.key))) {
    const smp = o.type === T.SOUNDBLOCK ? await samplesOf(o) : [];
    patches.push(k2000Patch(entry, {
      name: o.name || `${typeName(o.type)} ${o.id}`, kind: objectKind(o.type),
      file, slot: `${typeName(o.type)} ${o.id}`, objs: [o], samples: smp, note: o.issue || '',
    }));
  }
  return { programs };
}

/** A K2000 WRITE message (F0 07 dev 78 09 ...): one object, as in a RAM backup or a Branch Library recording. */
const isK2Write = (m) => m.length > 8 && m[0] === 0xf0 && m[1] === 0x07 && m[3] === 0x78 && m[4] === 0x09;
/** A K2000 message that is part of its protocol, not an object: DACK, DNAK, INFO, ENDOFBANK, MACRODONE, requests. */
const isK2Reply = (m) => m.length >= 6 && m[0] === 0xf0 && m[1] === 0x07 && m[3] === 0x78 && m[4] !== 0x09 && m[4] !== 0x01;

/** Head Library patches from K2000 WRITE messages: the objects as a .krz file holds them, without sample audio. */
async function importK2Sysex(msgs, file, hint = null) {
  const { parse } = await import('../../devices/defs/kurzweil-k2000-protocol.js');
  const { describeObjects } = await import('../../devices/defs/kurzweil-k2000-importer.js');
  const objects = [];
  let bad = 0;
  for (const m of msgs) {
    const p = parse(Uint8Array.from(m));
    if (!p?.data || !p.checksumOk) { bad++; continue; }
    objects.push({ type: p.type, id: p.id, name: p.objName, data: p.data });
  }
  // the K2500 and K2600 send the same messages: what is theirs goes to their own editors
  const { splitUnits, importObjects } = await import('../../devices/defs/kurzweil-k2500-import.js');
  const { unit, own, plain } = splitUnits(objects, { file, hint });
  const theirs = unit ? await importObjects(unit, { objects: own, sampleOffset: 0, size: Infinity, warnings: bad && !plain.length ? [`${bad} damaged message(s) left out.`] : [] }, file, { audio: false }) : { patches: [], report: [] };
  if (unit && !plain.length) return { patches: theirs.patches, report: theirs.report };
  // no sample audio in SysEx (it goes by Sample Dump): every soundblock is kept as its header, never "missing"
  const items = describeObjects({ objects: plain, sampleOffset: 0, size: Infinity, warnings: [] });
  const patches = [];
  const { programs } = await k2Patches(items, file, async () => [], patches);
  const entry = getDevice('kurzweil-k2000');
  const note = [bad ? `${bad} damaged message(s) left out` : '', items.some((i) => i.audio && !i.audio.romOnly) ? 'RAM sample audio is not in SysEx: send it by Sample Dump' : ''].filter(Boolean).join('; ');
  return { patches: [...patches, ...theirs.patches], report: [{ file, device: entry.model, counts: { program: programs.length, other: patches.length - programs.length }, ...(note ? { note } : {}) }, ...theirs.report] };
}

async function importKrz(src, file, opts = {}) {
  const { readKrz, readAudio, shownIds } = await import('../../devices/defs/kurzweil-k2000-krz.js');
  const { describeObjects, soundblockRanges } = await import('../../devices/defs/kurzweil-k2000-importer.js');
  const { k2000Sample } = await import('../../devices/defs/kurzweil-k2000-mainlib.js');
  const { Soundblock } = await import('../../devices/defs/kurzweil-k2000-soundblock.js');
  const krz = await readKrz(src);
  // the K2500 and K2600 write the same files: what is theirs goes to their own editors
  const { splitUnits, importObjects } = await import('../../devices/defs/kurzweil-k2500-import.js');
  const { unit, own, plain } = splitUnits(krz.objects, { file, hint: opts.device || opts.hint });
  const theirs = unit ? await importObjects(unit, { ...krz, objects: own, warnings: plain.length ? [] : krz.warnings }, file, opts) : { patches: [], samples: [], streamed: 0, report: [] };
  if (unit && !plain.length) return theirs;
  krz.objects = shownIds(plain);
  const items = describeObjects(krz);
  const entry = getDevice('kurzweil-k2000');
  const patches = [];
  const samples = [];
  let streamed = 0;
  const sampleRefs = new Map(); // soundblock key -> sample refs
  async function samplesOf(it) {
    if (sampleRefs.has(it.key)) return sampleRefs.get(it.key);
    const out = [];
    if (it.audio && !it.audio.romOnly && it.status !== 'unsupported') {
      const ranges = soundblockRanges(new Soundblock(it.data, { id: it.id, name: it.name }));
      for (const [n, r] of ranges.entries()) {
        const pcm = await readAudio(krz, r.lo, r.hi - r.lo + 1); // Int16Array, as writeWav takes it
        const s = k2000Sample(pcm, { rate: r.rate || 44100, name: `${it.name}${ranges.length > 1 ? ` ${n + 1}` : ''}`, soundblock: it.id, lo: r.lo, source: file });
        out.push(s.ref);
        if (opts.onSample) { await opts.onSample(s.file); streamed++; } else samples.push(s.file);
      }
    }
    sampleRefs.set(it.key, out);
    return out;
  }
  const { programs } = await k2Patches(items, file, samplesOf, patches);
  return { patches: [...patches, ...theirs.patches], samples: [...samples, ...theirs.samples], streamed: streamed + theirs.streamed, report: [{ file, device: entry.model, counts: { program: programs.length, other: patches.length - programs.length, samples: samples.length + streamed }, note: krz.warnings.join(' ') || undefined }, ...theirs.report] };
}

// ------------------------------------------------------------------ WAV and JSON
async function importWav(bytes, file, { onSample, pack } = {}) {
  const w = parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const id = newId();
  const name = file.replace(/\.[^.]+$/, '');
  const info = { name, rate: w.sampleRate, channels: w.channels.length, frames: w.channels[0]?.length || 0, loop: w.loop || null, source: file };
  // a V-Synth (XT) sample: its original key, tempo and play range travel with it
  const vs = w.vsynth;
  const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  if (vs?.originalKey !== undefined) Object.assign(info, { rootKey: vs.originalKey, tempo: vs.tempo, playRange: [vs.start, vs.end] });
  const vsSettings = vs?.originalKey !== undefined ? {
    'Original key': `${NOTE[vs.originalKey % 12]}${Math.floor(vs.originalKey / 12) - 1} (${vs.originalKey})`,
    Tempo: `${vs.tempo.toFixed(2)} BPM`, Start: String(vs.start), End: String(vs.end),
    Variphrase: vs.encoded ? `encoded (type A0${vs.encodeType}${vs.events ? `, ${vs.events} events` : ''})` : 'not encoded',
  } : {};
  const ref = { id, file: `samples/${id}.wav`, name, rate: w.sampleRate };
  if (pack?.active) pack.addAudio(file, ref); // the patches of a pack find their samples by path
  if (onSample) await onSample({ id, bytes, info });
  return {
    patches: [makePatch({
      name, kind: 'sample', device: { id: 'sample', maker: '', model: 'Sample', types: ['Sample'] }, category: categorize(name),
      source: { file }, settings: { Sample: { Rate: `${w.sampleRate} Hz`, Channels: String(info.channels), Length: `${(info.frames / w.sampleRate).toFixed(2)} s`, Loop: w.loop ? `${w.loop.start}-${w.loop.end}` : 'none', ...vsSettings } },
      samples: [ref],
    })],
    samples: onSample ? [] : [{ id, bytes, info }], streamed: onSample ? 1 : 0,
    report: [{ file, device: 'Sample', counts: { sample: 1 } }],
  };
}

function importJson(bytes, file) {
  const j = JSON.parse(new TextDecoder().decode(bytes));
  const list = (Array.isArray(j) ? j : [j]).filter(isPatch);
  return { patches: list, samples: [], report: [{ file, device: 'Head Library file', counts: { patch: list.length }, note: list.length ? undefined : 'no Head Library patches in it' }] };
}

/** A user unit of a logue instrument. */
async function importUnit(bytes, file) {
  const p = await readUnitFile(file, bytes);
  return { patches: [p], samples: [], report: [{ file, device: p.device.model, counts: { [LOGUE_KIND]: 1 } }] };
}

// ------------------------------------------------------------------ one file, any kind
async function importOne(name, getBytes, src, opts) {
  const lower = name.toLowerCase();
  if (/\.(krz|k25|k26)$/.test(lower)) return importKrz(src || new BytesSource(await getBytes(), name), name, opts);
  const bytes = await getBytes();
  if (/\.wav$/.test(lower)) return importWav(bytes, name, opts);
  if (/\.aiff?$/.test(lower)) return importWav(aiffToWav(bytes), name, opts);
  if (PACK_FILE.test(lower) || isMultisample(bytes)) return importPackFile(name, bytes, opts.pack, opts);
  if (/\.json$/.test(lower)) return importJson(bytes, name);
  if (LOGUE_FILE.test(lower)) return importUnit(bytes, name);
  if (/\.zip$/.test(lower) || isZip(bytes)) {
    // some editors' own files are ZIP archives under another ending (.mnlgxdprog): the definitions come first
    const own = /\.zip$/.test(lower) ? null : await importByDefs(bytes, name, opts.device);
    return own || importZip({ name, bytes }, opts);
  }
  const sx = { file: name, hint: opts.hint, device: opts.device };
  if (/\.(mid|midi)$/.test(lower) || isSmf(bytes)) return importSysex(smfSysex(bytes), sx);
  if (bytes[0] !== 0xf0) {
    const own = await importByDefs(bytes, name, opts.device);
    if (own) return own;
    if (/\.(pat|pfm|svd)$/.test(lower)) return { patches: [], samples: [], report: [{ file: name, error: 'not a file layout the Head Library knows' }] };
  }
  return importSysex(splitSysex(bytes), sx);
}

/** Every importable file in a ZIP archive. */
async function importZip(f, opts, depth = 0) {
  const { readZip } = await import('../disk/zip.js');
  const zip = await readZip(f.src || (f.blob ? new BlobSource(f.blob, f.name) : new BytesSource(f.bytes, f.name)));
  const files = zip.entries.filter((e) => !e.dir && !/(^|\/)__MACOSX\//.test(e.name) && !/(^|\/)\._/.test(e.name));
  // a user unit of the first logue instruments is an archive itself (manifest.json and payload.bin), here under the ending .zip
  if (files.length < 5 && files.some((e) => /(^|\/)payload\.bin$/.test(e.name)) && files.some((e) => /(^|\/)manifest\.json$/.test(e.name))) return importUnit(f.src ? await f.src.read(0, f.src.size) : await bytesOf(f), f.name);
  const wanted = [];
  for (const e of files) {
    if (INSIDE_ZIP.test(e.name)) { if (depth < 1 || !/\.zip$/i.test(e.name)) wanted.push(e); }
    // a .bin inside is a 3rd Wave multisample or a ZEN-Core bank when it says so; other .bin files (firmware...) stay out
    else if (/\.bin$/i.test(e.name) && e.size > 48 && e.size < 1 << 26 && ((b) => isMultisample(b) || isSvz(b))(await zip.read(e).catch(() => new Uint8Array(0)))) wanted.push(e);
  }
  // a pack's samples are read before the patches that use them
  const packed = wanted.some((e) => PACK_FILE.test(e.name));
  const usable = packed ? packOrder(wanted) : wanted;
  if (packed) opts.pack.active = true;
  const trail = opts.pack.trail;
  const out = { patches: [], samples: [], report: [{ file: f.name, note: `ZIP archive: ${usable.length} importable of ${files.length} file(s)` }] };
  for (const [i, e] of usable.entries()) {
    const path = `${f.name}/${e.name}`;
    const base = e.name.split('/').pop();
    opts.onProgress?.(`${f.name}: ${e.name} (${i + 1}/${usable.length})`);
    opts.pack.where = { archive: f.name, path: e.name };
    opts.pack.trail = `${trail}/${path}`;
    try {
      if (/\.zip$/i.test(base)) { // never held in memory whole: archives in archives can be gigabytes
        const r = await importZip({ name: base, src: await zip.source(e) }, opts, depth + 1);
        for (const p of r.patches) p.source = { ...p.source, file: `${path}/${p.source.file.split('/').slice(1).join('/')}` };
        merge(out, { ...r, report: r.report.map((x) => ({ ...x, file: x.file.startsWith(base) ? `${path}${x.file.slice(base.length)}` : path })) });
        continue;
      }
      const bytes = await zip.read(e);
      let r;
      if (/\.(iso|img|ima)$/i.test(base)) r = await importImage({ name: base, blob: new Blob([bytes]) }, null, opts);
      else r = await importOne(base, async () => bytes, new BytesSource(bytes, base), opts);
      for (const p of r.patches) p.source = { ...p.source, file: `${path}${p.source.file && p.source.file !== base ? `/${p.source.file.split('/').slice(1).join('/')}` : ''}`.replace(/\/$/, '') };
      merge(out, { ...r, report: r.report.map((x) => ({ ...x, file: path })) });
    } catch (err) { out.report.push({ file: path, error: err.message }); }
  }
  opts.pack.trail = trail;
  return out;
}

async function importImage(f, cueText, opts) {
  const { openImage, findFiles } = await import('../disk/image.js');
  const { volume, layout } = await openImage(f.blob, { cueText, name: f.name });
  const files = await findFiles(volume, INSIDE_IMAGES);
  const out = { patches: [], samples: [], report: [{ file: f.name, note: `${layout.description}; ${files.length} importable file(s) inside` }] };
  for (const [i, x] of files.entries()) {
    opts.onProgress?.(`${f.name}: ${x.path} (${i + 1}/${files.length})`);
    const src = volume.fileSource(x.entry);
    try {
      const r = await importOne(x.path, async () => src.read(0, src.size), src, opts);
      for (const p of r.patches) p.source = { ...p.source, file: `${f.name}/${x.path}` };
      merge(out, { ...r, report: r.report.map((e) => ({ ...e, file: `${f.name}/${x.path}` })) });
    } catch (err) { out.report.push({ file: `${f.name}/${x.path}`, error: err.message }); }
  }
  return out;
}

/** Import files ([{name, blob}] or Files). A .cue is paired with the .bin it names. */
export async function importFiles(files, opts = {}) {
  let list = [...files].map((f) => (isBlob(f) ? { name: f.name, blob: f } : f));
  opts = { ...opts, pack: new PackSet() }; // the samples and wavetables a factory pack's files share
  if (list.some((f) => PACK_FILE.test(f.name))) { opts.pack.active = true; list = packOrder(list); }
  const cues = list.filter((f) => /\.cue$/i.test(f.name));
  const out = { patches: [], samples: [], report: [] };
  const used = new Set();
  for (const cue of cues) {
    const text = await cue.blob.text();
    const binName = /FILE\s+"([^"]+)"/i.exec(text)?.[1]?.split(/[\\/]/).pop();
    const bin = list.find((f) => f.name.toLowerCase() === binName?.toLowerCase());
    used.add(cue);
    if (!bin) { out.report.push({ file: cue.name, error: `select ${binName || 'its .bin file'} together with the .cue` }); continue; }
    used.add(bin);
    try { merge(out, await importImage(bin, text, opts)); } catch (err) { out.report.push({ file: bin.name, error: err.message }); }
  }
  for (const [i, f] of list.entries()) {
    if (used.has(f)) continue;
    opts.onProgress?.(`${f.name} (${i + 1}/${list.length})`);
    opts.pack.where = { archive: '', path: f.path || f.name };
    opts.pack.trail = f.path || f.name;
    try {
      if (/\.(iso|img|ima)$/i.test(f.name) || (/\.bin$/i.test(f.name) && (f.blob?.size || 0) > 1 << 20 && !((b) => isMultisample(b) || isSvz(b))(new Uint8Array(await f.blob.slice(0, 48).arrayBuffer())))) merge(out, await importImage(f, null, opts));
      else if (/\.zip$/i.test(f.name)) merge(out, await importZip(f.blob ? f : { name: f.name, bytes: Uint8Array.from(f.bytes) }, opts));
      else if (IMPORTABLE.test(f.name)) merge(out, await importOne(f.name, () => bytesOf(f), f.blob ? new BlobSource(f.blob, f.name) : null, opts));
      else out.report.push({ file: f.name, error: 'not a format the Head Library reads yet' });
    } catch (err) { out.report.push({ file: f.name, error: err.message }); }
  }
  return out;
}

function merge(out, r) { out.patches.push(...r.patches); out.samples.push(...r.samples); out.report.push(...r.report); out.streamed = (out.streamed || 0) + (r.streamed || 0); }
