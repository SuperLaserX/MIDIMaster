// Korg modwave: the USB link's reads and writes for the editor's pages (no DOM).
//
// Built on the page client (js/core/link/korg-link.js): a session from createKorgLink().open(address) (reads) or
// open(address, {writes: true}) (writes). The bridge (server/link/korg.mjs, korg-writes.mjs) decides what is sent;
// this module only asks. Writes are the bridge's steps, each read back on the unit, and only after this session read
// a complete backup: backup() below reads it, the way the modwave Editor/Librarian's "Backup" does, and returns it
// as an .mwbackup file (korg-modwave-files.js), so the page can keep it before anything is written.
// Reference: docs/devices/korg-link-products.md, section 2.2.
//
//   const reads = modwaveReads(session);
//   await reads.list('Performance')              // [{rowId, uuid, name, category, ...}]
//   const w = modwaveWrites(session);            // a writes session
//   const { bytes } = await w.backup({ onProgress, signal });   // keep bytes (.mwbackup) first
//   await w.sound(item, 'overwrite');            // a stored sound (readItem / writeItem of korg-modwave-files.js)

import { LinkError, b64ToBytes, bytesToB64, productReads } from '../../core/link/korg-link.js';
import { BACKUP_SECTIONS, SOUND_TYPES, newFile, writeFile } from './korg-modwave-files.js';
import * as PB from './korg-modwave-pb.js';

/** The modwave's objects the link reads and the write steps name (the bridge's profile has the same). */
export const PATHS = Object.freeze({
  select: '|Current Performance|Select',
  object: '|Current Performance|Object',
  system: '|System Preferences',
  product: '|modwave',
  setList: '|modwave|Set List',
  setListSelect: '|modwave|Set List Select',
  setListSlot: '|modwave|Set List Slot',
  setListName: '|modwave|Set List|Name',
  setListItem: (i) => `|modwave|Set List|Items|${i}`,
});
/** Items of a set list (|modwave|Set List|Items|0 .. 63). */
export const SET_LIST_ITEMS = 64;

// ------------------------------------------------------------------ a whole buffer: the Vector EG master's steps
// A Performance loaded into the edit buffer (ReadFromBuffer: a whole send, the live tier's edit and restore) does not
// take the Vector EG master's End Step below the Start Step the unit held at that moment, and Loop End follows it
// (live 2026-12-21: steps 2 / 8 / 3 / 5 raised, a buffer with them all 0 loaded -> Start 0, End 2, Loop Start 0, Loop
// End 2; End Step and Loop End set again after the load gave the buffer byte for byte). stepFixes says what to set
// again: the four steps, End first (each set takes the later ones no further than End), when any differs.
const VEG_STEPS = [['end_step', 'End Step'], ['loop_end_step', 'Loop End Step'], ['loop_start_step', 'Loop Start Step'], ['start_step', 'Start Step']];
function vegSteps(perf) {
  const m = PB.decode(Uint8Array.from(perf), 'Performance')?.vector_eg?.rhythmic_step_generator?.master_control?.master_sequence_control;
  return VEG_STEPS.map(([f]) => Number(m?.[f]?.value ?? 0));
}
/** [{path, value}] to set after a whole buffer (sent) whose read-back (got) has other Vector EG master steps; [] else. */
export function stepFixes(sent, got) {
  if (!sent || !got) return [];
  let a, b;
  try { a = vegSteps(sent); b = vegSteps(got); } catch { return []; }
  if (a.every((x, i) => x === b[i])) return [];
  return VEG_STEPS.map(([, label], i) => ({ path: `${PATHS.object}|Vector EG|Master Control|Sequence Control|${label}`, value: { int_value: a[i] } }));
}
/**
 * A whole Performance into the edit buffer on a writes session, its Vector EG master steps set again when the load
 * did not bring them (stepFixes): the edit step's answer, with the buffer as it is after and `fixed` (sets made).
 */
export async function editWhole(writes, perf, opt) {
  const r = await writes.edit(perf, opt);
  const fix = stepFixes(perf, r.buffer);
  if (!fix.length) return r;
  let buffer = r.buffer;
  for (let i = 0; i < fix.length; i++) {
    const x = await writes.param(fix[i].path, fix[i].value, { ...opt, buffer: i === fix.length - 1 });
    if (x.buffer) buffer = x.buffer;
  }
  const equal = buffer.length === perf.length && buffer.every((v, i) => v === perf[i]);
  return { ...r, buffer, equal, fixed: fix.length };
}
/** The data types a backup holds every row of, in the librarian's order (the bridge's writes.rows). */
export const BACKUP_TYPES = Object.freeze([5, 4, 18, 17, 13, 14, 15, 19, 12, 8, 16]);

const stopped = () => new LinkError('aborted', 'Stopped.');
const checkProfile = (session) => {
  if (session?.profile !== 'modwave') throw new LinkError('wrong-product', 'This unit is not a modwave.');
};
const intOf = (v) => Number(v?.int_64_value ?? v?.int_value ?? 0);

/**
 * The modwave's reads: productReads (types, rows, list, read, categories, collections, current, readEditBuffer,
 * readGlobal) and the backup's own reads (calibration, the set list in use).
 */
export function modwaveReads(session) {
  checkProfile(session);
  const base = productReads(session);
  const api = {
    ...base,
    /** The front panel calibration as the unit gives it (Dwx.FrontPanelCalibration; the backup's "Calibration"). */
    async readCalibration(opt) {
      return b64ToBytes((await session.ok('FileSystemService', 'GetCalibrationData', {}, opt)).calibration_data);
    },
    /** The settings blocks of a backup: {systemPreferences, product, calibration} (bytes). */
    async readSettings(opt) {
      const { systemPreferences, product } = await base.readGlobal(opt);
      return { systemPreferences, product, calibration: await api.readCalibration(opt) };
    },
    /**
     * The set list in use: {rowId (the stored set list it was chosen as), name, slot (the item in use, -1: none),
     * items: [row of a program or performance, 0: empty] x 64}. Two calls.
     */
    async readSetList(opt) {
      const paths = [PATHS.setListSelect, PATHS.setListSlot, PATHS.setListName, ...Array.from({ length: SET_LIST_ITEMS }, (_, i) => PATHS.setListItem(i))];
      const d = (await session.ok('ObjectService', 'GetMultipleDigests', { object_path: paths.map((path) => ({ path })) }, opt)).digest || [];
      if (d.length !== paths.length) throw new LinkError('bad-reply', 'The unit did not answer for every item of the set list.');
      return { rowId: intOf(d[0].value), slot: d[1].value?.int_value ?? -1, name: d[2].value?.string_value ?? '', items: d.slice(3).map((x) => intOf(x.value)) };
    },
    /**
     * The settings as the unit shows them, in its own words: [{group ('modwave' | 'System'), label, text, path}].
     * |modwave| in one deep read (the set list in use left out: readSetList), |System Preferences| child by child
     * (the bridge refuses a deep read there: the system updater's objects are below it); refused parts are left out.
     */
    async readSettingsText(opt) {
      const rows = [];
      const take = (list, group, prefix) => {
        for (const d of list) {
          const path = String(d.full_path || '');
          if (!path.startsWith(prefix) || /\|Set List(\||$| Select$| Slot$)/.test(path)) continue;
          const text = d.value_as_text;
          if (text === undefined || text === null || (text === '' && !d.value)) continue;
          rows.push({ group, label: path.slice(prefix.length).replace(/^\|/, '').split('|').join(' / '), text: String(text), path });
        }
      };
      const lost = (e) => { if (e?.code === 'link-lost' || e?.code === 'aborted') throw e; };
      try { take(await session.deepDigest(PATHS.product, opt), 'modwave', PATHS.product); } catch (e) { lost(e); }
      let top = null;
      try { top = await session.digest(PATHS.system, opt); } catch (e) { lost(e); }
      for (const id of top?.child_id || []) {
        try { take(await session.deepDigest(String(id), opt), 'System', PATHS.system); } catch (e) { lost(e); }
      }
      return rows;
    },
  };
  return api;
}

/**
 * The modwave's writes, on a writes session. backup() first; the bridge takes no write before the session read
 * every row of every stored type, both settings blocks and the calibration. Every step reads back what it wrote
 * (the answer says what came back); a step that fails stops the session's writes (error.stopped).
 *   sound(item, mode)            a stored sound ("Korg" container: the sound and its ObjectInfo). mode 'overwrite'
 *                                (a user sound with its uuid, in its row), 'new' (its uuid is not on the unit),
 *                                'unique' (the unit gives it a new uuid if needed) -> {row, was, uuid, name, equal ...}
 *   reload()                     the performance in use loaded again from its stored record
 *   select(row)                  a performance or a set list chosen on the unit ("Select On Synth")
 *   setList({name, items})       the set list in use, item by item (64 rows, 0 for none)
 *   global({systemPreferences, product})   the settings fields of the two blocks (Memory Protect On is refused)
 *   edit(perf)                   the edit buffer replaced by a Performance block -> {bytes, equal, buffer}
 *   param(path, value, opt)      one parameter of the edit buffer (a path below |Current Performance|Object)
 *   metadata(row, info)          name, author, note, categories of a user sound
 *   remove(row)                  a user sound deleted (factory sounds and the sounds in use are refused)
 */
export function modwaveWrites(session) {
  checkProfile(session);
  if (!session.writing) throw new LinkError('refused', 'This link session was not opened for writes.', { reason: 'not-writes' });
  const reads = modwaveReads(session);
  const step = (name, args, opt) => session.write(name, args, opt);
  return {
    reads,
    state: (opt) => session.writeState(opt),

    /**
     * The whole unit as the librarian backs it up: every row of every stored type (listed one type at a time, then
     * each exported), the two settings blocks and the calibration. Returns {bytes (an .mwbackup), sections
     * ([{type, items}]), rows (per data type), settings}. onProgress(done, total, what). samples: the user sample
     * bank as well (not read yet: refused). note: the backup's note (ExtendedFileInfo).
     */
    async backup({ onProgress, signal, samples = false, note = '', now } = {}) {
      if (samples) throw new LinkError('not-implemented', 'The user sample bank is not read from the unit yet: back it up with the Editor/Librarian.');
      const rows = new Map();
      for (const type of BACKUP_TYPES) {
        if (signal?.aborted) throw stopped();
        rows.set(type, await reads.rows(type, { signal }));
      }
      const total = [...rows.values()].reduce((a, l) => a + l.length, 0) + 3;
      let done = 0;
      const tick = (what) => { done++; onProgress?.(done, total, what); };
      const bySection = new Map(BACKUP_SECTIONS.map((s) => [s, []]));
      for (const type of BACKUP_TYPES) {
        const t = SOUND_TYPES.find((x) => x.type === type);
        for (const row of rows.get(type)) {
          if (signal?.aborted) throw stopped();
          const data = await session.exportRow(row, { signal });
          if (!data.length) throw new LinkError('bad-reply', `The unit gave no data for row ${row} (${t.label}).`);
          bySection.get(t.section).push(data);
          tick(t.label);
        }
      }
      if (signal?.aborted) throw stopped();
      const { systemPreferences, product } = await reads.readGlobal({ signal });
      tick('System Preferences');
      tick('modwave');
      if (signal?.aborted) throw stopped();
      const calibration = await reads.readCalibration({ signal });
      tick('Calibration');
      bySection.get('SystemPreferences').push(systemPreferences);
      bySection.get('Product').push(product);
      bySection.get('Calibration').push(calibration);
      const sections = BACKUP_SECTIONS.map((type) => ({ type, items: bySection.get(type) }));
      const file = newFile('Backup', sections, { note, ...(now !== undefined ? { now } : {}) });
      return { bytes: writeFile(file), sections, rows: Object.fromEntries(rows), settings: { systemPreferences, product, calibration } };
    },

    sound: (item, mode, opt) => step('sound', { data: bytesToB64(item), mode }, opt),
    reload: (opt) => step('reload', {}, opt),
    select: (row, opt) => step('select', { row: String(row) }, opt),
    setList: ({ name, items } = {}, opt) => step('setlist', { ...(name !== undefined ? { name } : {}), ...(items ? { items: items.map(String) } : {}) }, opt),
    global: ({ systemPreferences, product }, opt) => step('global', { blocks: {
      ...(systemPreferences ? { [PATHS.system]: bytesToB64(systemPreferences) } : {}),
      ...(product ? { [PATHS.product]: bytesToB64(product) } : {}),
    } }, opt),
    async edit(perf, opt) {
      const r = await step('edit', { buffer: bytesToB64(perf) }, opt);
      return { ...r, buffer: b64ToBytes(r.buffer) };
    },
    async param(path, value, { buffer = false, ...opt } = {}) {
      const r = await step('param', { path, value, ...(buffer ? { buffer: true } : {}) }, opt);
      return buffer ? { ...r, buffer: b64ToBytes(r.buffer) } : r;
    },
    metadata: (row, info, opt) => step('metadata', { row: String(row), info }, opt),
    remove: (row, opt) => step('delete', { row: String(row) }, opt),
  };
}
