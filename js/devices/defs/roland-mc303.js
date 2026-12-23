// Roland MC-303 Groovebox (OS 1.03): queue row 56. The sound module section (system and effects, the 16 parts with
// their MIDI channels page and mixer, the two drum maps) read and written over SysEx (model 00 03, device 10h); the
// sequencer section (user patterns, songs, RPS and pattern sets, variations, song and pattern setups: roland-mc303-
// seq.js) read freely and written by a guided bulk send of the changed records (sendSequencer); the groove pages (Pattern, Song, Pads,
// Mixer) over def.groove; the preset patterns A-01..C-33 from a copy of the unit's data ROM the user opens
// (roland-mc303-rom.js). docs/devices/roland-mc303.md.
//
// Row 56a: the editor keeps the sequencer memory it read (roland-mc303-memory.js: a dated Branch Library entry, opened
// again when the editor opens), edits batch up in that copy with a list of what changed, one guided Send sends them
// all (after a quick check of the unit's user patterns and songs), and the editor plays a pattern itself through the
// sound module (roland-mc303-preview.js, the generic groove/player.js).
//
// Row 56b (the user's observations): the copy of the data ROM the user opens is kept in the Branch Library (an entry
// of its own kind, def.files) and opened with the editor, so a preset pattern shows at once and is never asked of the
// unit; the editor plays a song (its steps' patterns, variations with their mutes, at the song setup's tempo, with its
// effects); "MC-303 plays" says what to set on the unit (Sync Mode REMOTE: it takes no Start / Stop in INT, and its
// Sync Mode has no MIDI address).
//
// Row 56i: Sound Module mode (Editor plays, the System page's Mode) sets the MC-303's stored Sync Mode to INT and Sync
// Out to OFF (OS 1.03, roland-mc303-preview.js): the transport warns while Editor plays is chosen and says it again
// after Stop; the System page and the texts after a Start that was not taken say so too.
//
// Row 56e (named drum kits): the Drum setup page saves the map shown as a named kit (roland-mc303-kits.js: the rhythm
// set and the values that differ from its own, which the editor knows from the OS's tables), kept in the Branch Library
// and the Head Library, applied again, attached to a user pattern or a song (sent whenever the editor plays or chooses
// them, or starts the MC-303 from the editor), in MIDI files of a pattern or song, and as .syx files (the generic
// groove/kits.js; def.groove.drumKits = KITS). The editor's own put-backs send its drum maps back after the parts.
//
// Reads: the unit answers an individual RQ1 with one parameter only, so the parts come from the 48 bulk (34 packets,
// nibbles; layout found on the unit, roland-mc303-sm.js partFromBulk), the system and effects by one RQ1 each, the
// drum maps from the 49 bulk read at 49 m2 00 (the OS's sender walks each note's record from the field the address
// names: from there all seven arrays come, LEVEL first). Writes: one DT1 per parameter (live edits); a whole part set
// as the 48 bulk, the drum maps as the 49 bulk in the order the OS takes (roland-mc303-sm.js).

import { dt1, rq1, parseDt1, readBlock, addrToInt, intToAddr, checksum } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import { byteName, charRange } from '../generic/namefield.js';
import * as SM from './roland-mc303-sm.js';
import { mc303Translators, drumsToCommon, drumsFromCommon, seqTableTranslators } from './roland-mc303-translate.js';
import { mc303Simulator } from './roland-mc303-sim.js';
import { RHYTHM_SETS, RHYTHM_MAPS, rhythmSetOf, TONES, toneLabel, PRESETS, presetLabel } from './roland-mc303-lists.js';
import { openDataRom, presetRecord, phraseData } from './roland-mc303-rom.js';
import * as SQ from './roland-mc303-seq.js';
import { decodeEvents, encodeEvents, PPQ, PATTERN_PARTS, NOTE_OFF_VEL } from './roland-mc303-pattern.js';
import * as MEM from './roland-mc303-memory.js';
import { mc303Preview, sendBack, wireMs, BACK_TIMES, readMode, waitMode, SYNC_KEYS, SYNC_BOTH_KEYS, SM_RESETS } from './roland-mc303-preview.js';
import { grooveJob } from '../generic/views/groove-common.js';
import * as KIT from './roland-mc303-kits.js';
import { kitActions, kitFor, kitIdle, addKitToHead, KIT_KIND } from '../generic/groove/kits.js';
import { splitSysex } from '../../core/midi/describe.js';
import { sysexMessages } from '../../core/midi/smf.js';
import { h, dialog, pickFiles, confirmDialog } from '../../core/ui/dom.js';

const { MODEL } = SM;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (a) => a.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

// ------------------------------------------------------------------ parameters
const sysParams = SM.systemParams();
const partParams = SM.partParams();
const TR = mc303Translators(partParams);

/** The bytes a parameter sends (its address's data). */
function paramBytes(d, p) {
  if (p.nibbles) return Array.from(d.subarray(p.offset, p.offset + p.nibbles));
  if (p.size === 2) return [d[p.offset], d[p.offset + 1]];
  return [d[p.offset]];
}
const sendParam = (p, _v, d, ctx) => dt1(MODEL, ctx.deviceId, p.addr, paramBytes(d, p));

// ------------------------------------------------------------------ reads
async function readSystem(api) {
  const d = SM.systemDefaults();
  for (const [addr, size, off] of SM.SYSTEM_READS) {
    const got = await readBlock(api.g.client, MODEL, api.ctx.deviceId, addr, size, { timeout: 1500, quiet: 300 });
    d.set(got, off);
  }
  return d;
}

async function readBulk48(api) {
  const n = addrToInt(SM.BULK48.size);
  return SM.decodeBulk48Raw(await readBlock(api.g.client, MODEL, api.ctx.deviceId, SM.BULK48.addr, n, { timeout: 3000, quiet: 600 }));
}

async function readParts(api) {
  const img = await readBulk48(api);
  const d = new Uint8Array(SM.PARTS_SIZE);
  for (let b = 0; b < 16; b++) {
    const p = img.parts[SM.bulkIndexOf(b)];
    if (!p) throw new Error(`The 48 bulk came without part block ${b.toString(16).toUpperCase()}.`);
    d.set(SM.partFromBulk(p), b * 256);
  }
  return d;
}

/** The 49 bulk's six arrays of map m into d, then the level of each note by RQ1. */
async function readDrums(api, maps = [0, 1]) {
  const d = Uint8Array.from(api.g.objectData.drums ?? drumsInit());
  for (const m of maps) {
    // from 49 m2 00 the OS sends every array, LEVEL first (roland-mc303-sm.js, the 49 bulk)
    const raw = await readBlock(api.g.client, MODEL, api.ctx.deviceId, [0, 0x49, (m << 4) | (2 * SM.BULK49_READ.k), 0], SM.BULK49_READ.size, { timeout: 3000, quiet: 600 });
    SM.drumsFromBulk49(raw, m, d);
  }
  return d;
}
const drumsInit = () => SM.drumsDefaults();

// ------------------------------------------------------------------ writes
function systemMessages(d, dev) {
  const out = [];
  for (const p of sysParams) if (p.key !== 'mode' && !p.readOnly) out.push(dt1(MODEL, dev, p.addr, paramBytes(d, p)));
  return out;
}
/** Part block b as the 48 bulk's two DT1s (128 nibbles, then 96). */
function blockMessages(d, b, dev) {
  const img = SM.partToBulk(d.subarray(b * 256, b * 256 + 256));
  const nib = [];
  for (const x of img) nib.push(x >> 4, x & 15);
  const addr = SM.bulk48PartAddr(SM.bulkIndexOf(b));
  return [dt1(MODEL, dev, addr, nib.slice(0, 128)), dt1(MODEL, dev, intToAddr(addrToInt(addr) + 128), nib.slice(128))];
}
function partsMessages(d, dev) {
  const out = [];
  for (let b = 0; b < 16; b++) out.push(...blockMessages(d, b, dev));
  return out;
}
/** The drum maps as the 49 bulk the OS takes (from 49 m0 00, packets of 128 nibbles: 15 a map). */
function drumMessages(d, dev, maps = [0, 1]) {
  const out = [];
  for (const m of maps) {
    const raw = SM.drumsToBulk49(d, m);
    const base = addrToInt([0, 0x49, m << 4, 0]);
    for (let i = 0; i < raw.length; i += 128) out.push(dt1(MODEL, dev, intToAddr(base + i), Array.from(raw.subarray(i, i + 128))));
  }
  return out;
}

// The system as MODE SET 00 then 7F leaves it (the editor's layout; on the unit 2026-12-14, mc303preview.py modesys:
// every parameter set off its value first, the same after): volume 127, key shift and pan centre, the name, the voice
// reserve 0 / 3, Room 1 and Chorus 1 with these values (chorus level 0). The master tune is the unit's own: MODE SET 7F
// sets it from the Tuning system setting (tUn, kept when the power is off; owner's manual p.72; a DT1 to 40 00 00 does
// not change that setting), so the put-back leaves it alone.
const SYSTEM_AFTER_MODE = (() => {
  const d = SM.systemDefaults();
  d.set([0, 4, 0, 0, 0x7f, 0x40, 0x40, 0x7f], 0);
  d.set([0, 0, 3, 0x40, 0x50, 0, 0], 40);
  d.set([0, 0, 0, 0, 0x70, 3, 5, 0], 48);
  return d;
})();
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/**
 * What puts the sound module back as the editor holds it, where the unit differs from it: after a sequencer read
 * (after 'read': the pattern parts it loaded) or after MODE SET 00 / 7F (after 'mode', roland-mc303-preview.js: the
 * pattern parts, the RPS parts that are off the editor's defaults, the system parameters that differ from
 * SYSTEM_AFTER_MODE; a macro sent brings the rest of its effect after it). Returns { system, parts, master, drums }
 * (master: 40 00 xx, which the unit sets again until about 1 s after MODE SET 7F; drums: the drum maps, drumMapsBack).
 * Parts, system and drum maps only when the editor read them.
 */
function soundModuleBack(g, dev, { after = 'read', effects = false } = {}) {
  const out = { system: [], parts: [], master: [], drums: drumMapsBack(g, dev) };
  // effects (row 56f): a song setup read loads that song's reverb and chorus into the sound module (on the unit
  // 2026-12-14, every song setup read; pattern setup reads do not): the editor's reverb and chorus go back, each macro
  // first (it sets the rest of its effect)
  if (after === 'read' && effects && g.loadedKeys?.has('system') && g.objectData.system) {
    const d = g.objectData.system;
    for (const group of ['Reverb', 'Chorus']) for (const p of sysParams.filter((x) => x.group === group && !x.readOnly)) out.system.push(dt1(MODEL, dev, p.addr, paramBytes(d, p)));
  }
  if (after === 'mode' && g.loadedKeys?.has('system') && g.objectData.system) {
    const d = g.objectData.system;
    for (const p of sysParams.filter((x) => x.addr[2] === 0 && x.key !== 'mode' && x.key !== 'tune')) if (!same(paramBytes(d, p), paramBytes(SYSTEM_AFTER_MODE, p))) out.master.push(dt1(MODEL, dev, p.addr, paramBytes(d, p)));
    const name = d.subarray(SM.SYS_NAME.offset, SM.SYS_NAME.offset + 16);
    if (!same(name, SYSTEM_AFTER_MODE.subarray(SM.SYS_NAME.offset, SM.SYS_NAME.offset + 16))) out.system.push(dt1(MODEL, dev, SM.SYS_NAME.addr, Array.from(name)));
    const reserve = d.subarray(24, 40);
    if (!same(reserve, SYSTEM_AFTER_MODE.subarray(24, 40))) out.system.push(dt1(MODEL, dev, [0, 0x40, 0x01, 0x10], Array.from(reserve)));
    for (const group of ['Reverb', 'Chorus']) {
      const ps = sysParams.filter((x) => x.group === group && !x.readOnly);
      const macro = ps.find((x) => /Macro$/.test(x.key));
      const all = macro && d[macro.offset] !== SYSTEM_AFTER_MODE[macro.offset];
      for (const p of ps) if (all || d[p.offset] !== SYSTEM_AFTER_MODE[p.offset]) out.system.push(dt1(MODEL, dev, p.addr, paramBytes(d, p)));
    }
  }
  if (g.loadedKeys?.has('parts') && g.objectData.parts) {
    const d = g.objectData.parts, dflt = SM.partsDefaults();
    for (const b of SM.PATTERN_BLOCKS) out.parts.push(...blockMessages(d, b, dev));
    if (after === 'mode') for (const b of SM.RPS_BLOCKS) if (!same(d.subarray(b * 256, b * 256 + 256), dflt.subarray(b * 256, b * 256 + 256))) out.parts.push(...blockMessages(d, b, dev));
  }
  return out;
}

/**
 * The drum maps as the editor holds them, where they differ from their rhythm sets' own (row 56e): the part image of
 * part R (and a rhythm part's tone) reloads its map (on the unit 2026-12-14, tools/roland/mc303/kit_apply.py bulk), so
 * after the editor's put-back of the parts its maps go back too: the values that differ from the set (single DT1s;
 * MAP2 with its part's tone first: MODE SET 7F leaves it at the Sound Module kit). Only when the editor read its drum
 * maps and parts; a map whose part's tone is no rhythm set is left alone.
 */
function drumMapsBack(g, dev) {
  const drums = g.objectData?.drums, parts = g.objectData?.parts;
  if (!g.loadedKeys?.has('drums') || !g.loadedKeys?.has('parts') || !drums || !parts) return [];
  const out = [];
  for (const m of [0, 1]) {
    const b = mapUser(parts, m);
    if (b == null || (m === 0 && parts[b * 256 + 0x15] !== 1)) continue;
    const set = rhythmSetOf(parts[b * 256 + 1]);
    if (!set) continue;
    const kit = KIT.makeKit({ set: set.n, map: m, block: b, values: KIT.mapValues(drums, m) });
    const changes = KIT.kitMessages(kit, { dev, name: false, tone: false });
    if (m === 1 || changes.length) out.push(...(m === 1 ? KIT.kitMessages(kit, { dev, name: false }) : changes));
  }
  return out;
}

/** Messages back to back with Web MIDI timestamps (each its time on the cable plus `gap` ms), then wait for them. */
async function sendTimed(api, msgs, gap = BACK_TIMES.part) {
  const c = api.g.client;
  if (!c?.sendAt) { for (const m of msgs) { api.send(m); await sleep(5); } return; }
  let at = performance.now() + 10;
  for (const m of msgs) { c.sendAt(Uint8Array.from(m), at); at += wireMs(m) + gap; }
  await sleep(Math.max(0, at - performance.now()) + 20);
}

/** Put the sound module back as the editor holds it after a sequencer read (it loaded pattern parts): the pattern parts
 *  back to back with timestamps (measured on the unit, roland-mc303-preview.js), about 0.7 s, then its drum maps. */
async function sendSoundModule(api, { effects = false } = {}) {
  const { parts, drums, system } = soundModuleBack(api.g, api.ctx.deviceId, { after: 'read', effects });
  await sendTimed(api, [...parts, ...drums]);
  // the effects after the parts, apart (a system message right before part messages made the unit drop two)
  if (system.length) await sendTimed(api, system, BACK_TIMES.small);
}

// ------------------------------------------------------------------ SysEx files and the libraries
const isMine = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1];

function fromSyxSystem(msgs) {
  const d = SM.systemDefaults();
  let any = false;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok) continue;
    const a = addrToInt(p.addr);
    for (const [addr, , off] of SM.SYSTEM_READS) {
      const k = a - addrToInt(addr);
      if (k === 0) { d.set(p.data.subarray(0, Math.min(p.data.length, 16)), off); any = true; }
    }
  }
  return any ? d : null;
}
function fromSyxParts(msgs) {
  const img = SM.decodeBulk48(msgs.filter(isMine), (m) => parseDt1(m, MODEL));
  if (!img.parts.some(Boolean)) return null;
  const d = SM.partsDefaults();
  for (let b = 0; b < 16; b++) { const p = img.parts[SM.bulkIndexOf(b)]; if (p) d.set(SM.partFromBulk(p), b * 256); }
  return d;
}
function fromSyxDrums(msgs) {
  const d = drumsInit();
  let any = false;
  const bulk = [new Map(), new Map()]; // 49 bulk nibbles of each map, by index from 49 m0 00
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok) continue;
    const mm = p.addr[2] >> 4;
    if (p.addr[1] === 0x49 && mm < 2) { const base = addrToInt([0, 0x49, mm << 4, 0]), a = addrToInt(p.addr); p.data.forEach((x, i) => bulk[mm].set(a - base + i, x)); continue; }
    if (p.addr[1] !== 0x41) continue;
    const k = (p.addr[2] & 15) - 1;
    if (mm > 1 || k < 0 || k > 7) continue;
    p.data.forEach((x, i) => { if (p.addr[3] + i < 128) d[SM.drumOffset(mm, k, p.addr[3] + i)] = x; });
    any = true;
  }
  // the 49 bulk in the order the OS takes it (the editor's own .syx and complete dumps); a stream as the OS sends it
  // from 49 m0 00 (dumps made before 2026-12-10 session 5) is not drum data in that order and is left out
  bulk.forEach((nib, mm) => { if (nib.size && SM.drumsFromBulk49Taken(nib, mm, d)) any = true; });
  return any ? d : null;
}

/** Split a dump into its objects (Branch Library). A named kit's SysEx (roland-mc303-kits.js) is one item of its own
 *  kind ('drum-kit': a Head Library patch of that kind, importers.js). */
function libraryItems(msgs) {
  const kit = KIT.kitFromMessages(msgs);
  if (kit) {
    const info = KIT.kitInfo(kit);
    return [{ key: 'kit', label: `Drum kit (${info.set})`, name: kit.name, object: null, kind: KIT_KIND, settings: KIT.kitSettings(kit), notes: info.title, msgs }];
  }
  const items = [];
  const by = new Map();
  const add = (key, label, object, m) => {
    let it = by.get(key);
    if (!it) { it = { key, label, object, name: '', msgs: [] }; by.set(key, it); items.push(it); }
    it.msgs.push(m);
  };
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok) { add('other', isMine(m) ? 'Requests and other MC-303 messages' : 'Other messages', null, m); continue; }
    const [a0, aa, bb] = p.addr;
    if (a0 >= 0x10 && a0 <= 0x15) {
      const key = ['variations', 'rpsSets', 'patternSets', 'songSetups', 'patternSetups', null][a0 - 0x10];
      add(`seq${a0}`, ['Variation setup', 'RPS sets', 'Pattern sets', 'Song setup', 'Pattern setup', 'Songs'][a0 - 0x10], key, m);
      continue;
    }
    if (a0 >= 0x40 && a0 <= 0x71) { add(`pat${a0}`, `User pattern U${String(a0 - 0x3f).padStart(2, '0')}`, null, m); continue; }
    if (aa === 0x40 && (bb === 0x00 || bb === 0x01)) add('sys', 'System and effects', 'system', m);
    else if (aa === 0x40 || aa === 0x48) add('parts', 'Parts (sound module)', aa === 0x48 && bb === 0 && p.addr[3] < 0x10 ? null : 'parts', m);
    else if (aa === 0x41) add('drums', 'Drum setup', 'drums', m);
    else if (aa === 0x49) add(`d49${bb >> 4}`, `Drum setup MAP${(bb >> 4) + 1} (bulk)`, 'drums', m);
    else add(`x${hex(p.addr)}`, `Data at ${hex(p.addr)}`, null, m);
  }
  return items;
}

const RQ = (label, addr, size, extra = {}) => ({ label, bytes: (ctx) => rq1(MODEL, ctx.deviceId, addr, size), ...extra });
const A4 = (s) => s.split(' ').map((x) => parseInt(x, 16));
const isReply = (aa) => (raw) => isMine(raw) && raw[5] === 0x12 && (aa === 0x40 ? raw[6] >= 0x40 && raw[6] <= 0x71 : raw[6] === aa);
const REQUESTS = [
  RQ('Sound module: system and parts (bulk)', [0, 0x48, 0, 0], addrToInt([0, 0, 0x1d, 0x10]), { expect: 34, seconds: 3 }),
  // from 49 m2 00 the OS sends all seven arrays (LEVEL first); afterFullDump stores them in the order it takes
  RQ('Drum setup MAP1 (bulk)', [0, 0x49, 0x02, 0], SM.BULK49_READ.size, { expect: 14, seconds: 2, drumMap: 0 }),
  RQ('Drum setup MAP2 (bulk)', [0, 0x49, 0x12, 0], SM.BULK49_READ.size, { expect: 14, seconds: 2, drumMap: 1 }),
];
// The sequencer section (owner's manual p.112: the requests of all of each kind; sizes as the manual gives them). The
// unit loads each pattern's part settings while it sends them: the complete dump puts the sound module back after.
const SEQ_REQUESTS = [
  ['Variation setup', '10 00 00 00', '00 02 2B 1C', 300, 12],
  ['RPS sets', '11 00 00 00', '00 1D 0F 05', 480, 20],
  ['Pattern sets', '12 00 00 00', '00 1D 0F 0A', 480, 20],
  ['Song setup', '13 00 00 00', '00 09 00 28', 10, 1],
  ['Pattern setup', '14 00 00 00', '00 31 47 14', 450, 18],
  ['Songs', '15 00 00 00', '00 09 3E 07', null, 3],
  ['User patterns', '40 00 00 00', '31 7F 7F 7F', null, 10],
].map(([label, addr, size, expect, seconds]) => ({
  label, seconds, group: 'Sequencer', accept: isReply(A4(addr)[0]),
  bytes: (ctx) => [0xf0, 0x41, ctx.deviceId, ...MODEL, 0x11, ...A4(addr), ...A4(size), checksum([...A4(addr), ...A4(size)]), 0xf7],
  ...(expect ? { expect } : { quiet: 2500, silentOk: true }),
}));
/**
 * A rhythm set's note map (def.groove.kits): kit = the set's number (1-12), or null for the set part R plays now (its
 * tone's program number, from the parts the editor holds). Instruments as the Rhythm Set List names them.
 */
export function kitMap(kit, parts = null) {
  const set = kit ? RHYTHM_SETS[kit - 1] : rhythmSetOf(parts ? parts[9 * 256 + 1] : 0) ?? RHYTHM_SETS[0];
  if (!set) return null;
  return { key: set.n, label: `${set.name} (${set.text})`, map: RHYTHM_MAPS[set.n - 1].map((m) => ({ note: m.note, sound: m.sound, label: m.sound, group: m.mute })) };
}

// ------------------------------------------------------------------ the Drum kit view (row 56d; generic views/kit.js)
// The Drum setup page shows a drum map as one table: a row per instrument of the rhythm set the map holds now (MAP1:
// the set part R plays; MAP2: the set of the part using MAP2), named as the Rhythm Set List names them (the names the
// Pattern page's drum grid uses, kitMap). Found on the unit (2026-12-14, tools/roland/mc303/kit_live.py): writing a
// rhythm part's tone, even the one it holds, reloads its map from that rhythm set at once (part R's tone: MAP1; a MAP2
// part's tone, or setting a part to MAP2: MAP2), and nothing else changes; a map read right after it holds the set's
// values. Every kit the unit loaded also plays notes 126 and 127 (pitch 85 / 88, level 99), which the Rhythm Set List
// does not name: the OS's metronome click routine (F817A4) plays note 7Fh or 7Eh.
const DRUM_PARAM_LIST = SM.drumParams();
const drumParamByKey = new Map(DRUM_PARAM_LIST.map((p) => [p.key, p]));
const METRONOME = [126, 127].map((note) => ({ note, label: 'Metronome click', title: 'Not in the Rhythm Set List: every kit plays it (the MC-303\'s metronome click, notes 126 and 127)' }));
/** The block (part) whose rhythm set map m holds: MAP1 part R (else the first part using MAP1), MAP2 the first part
 *  using MAP2, or null when no part uses it. */
export function mapUser(parts, m) {
  const use = (b) => parts[b * 256 + 0x15];
  if (m === 0) return use(9) === 1 ? 9 : SM.BLOCK_ORDER.find((b) => use(b) === 1) ?? 9;
  return SM.BLOCK_ORDER.find((b) => use(b) === 2) ?? null;
}
/** The MIDI channel (0-15) that reaches block b in Sound Module mode (found on the unit, roland-mc303-preview.js). */
export const smChannel = (b) => (b === 9 ? 9 : b === 8 ? 0 : b >= 10 ? b - 9 : b <= 1 ? b + 7 : b + 8);
/** The maps the Drum kit view shows (views/kit.js maps()): MAP1, and MAP2 when a part uses it. */
export function kitMaps(g) {
  const parts = g.objectData.parts ?? SM.partsDefaults();
  const read = !g.loadedKeys || g.loadedKeys.has('parts');
  return [0, 1].map((m) => {
    const b = mapUser(parts, m);
    if (b == null) return null;
    const pc = parts[b * 256 + 1], cc0 = parts[b * 256];
    const set = rhythmSetOf(pc);
    const part = SM.blockLabel(b);
    return {
      key: m, block: b, set, part, label: `MAP${m + 1} · ${part}`,
      title: `MAP${m + 1}: the drum map ${part} plays (Use for rhythm part on the Parts page)`,
      kit: set ? {
        label: `${set.name} (${set.text})`, title: `The rhythm set ${part} plays (its tone, program ${set.pc})`,
        notes: [...RHYTHM_MAPS[set.n - 1].map((x) => ({ note: x.note, label: x.sound, title: `PART button ${x.mute}` })), ...METRONOME],
      } : null,
      warning: !read ? 'The rhythm set shown is a guess: the editor has not read the Parts yet (Parts page, Get from device).'
        : !set ? `${part}'s tone (CC#0 ${cc0} / PC ${pc + 1}) is not a rhythm set: every note is shown.` : null,
    };
  }).filter(Boolean);
}
/**
 * Kit defaults: the MC-303 loads the rhythm set's own values into map m again. The editor writes the part's tone as the
 * unit holds it (read first: the editor's copy of the parts may be older), which reloads the map, then reads the map.
 */
async function kitDefaults(api, m) {
  const g = api.g, dev = api.ctx.deviceId;
  const map = kitMaps(g).find((x) => x.key === m);
  if (!map) return;
  const ok = await (api.confirm ?? confirmDialog)('Reset to the rhythm set', `Put ${map.set ? `the ${map.set.name}'s` : 'the rhythm set\'s'} own values back into MAP${m + 1}? Every change made to this kit on the MC-303 is replaced (a kit you saved stays saved): the editor writes ${map.part}'s tone again, which makes the MC-303 reload its rhythm set.`, 'Reset');
  if (!ok) return;
  busy(api, 1, `MAP${m + 1}: loading the rhythm set's own values`);
  try {
    const at = [0, 0x40, 0x10 | map.block];
    const tone = await readBlock(g.client, MODEL, dev, [...at, 0x00], 2, { timeout: 1500, quiet: 300 });
    const use = await readBlock(g.client, MODEL, dev, [...at, 0x15], 1, { timeout: 1500, quiet: 300 });
    if (use[0] !== m + 1) throw new Error(`${map.part} does not use MAP${m + 1} on the MC-303 now: read the Parts again (Parts page, Get from device).`);
    api.send(dt1(MODEL, dev, [...at, 0x00], [tone[0], tone[1]]));
    const d = await readDrums(api, [m]);
    // the parts copy follows the tone the MC-303 holds (it names the kit)
    const parts = g.objectData.parts;
    if (parts && (parts[map.block * 256] !== tone[0] || parts[map.block * 256 + 1] !== tone[1])) {
      const p = Uint8Array.from(parts);
      p.set([tone[0], tone[1]], map.block * 256);
      g.setObjectData('parts', p);
    }
    if (seqState(g).mapKits) delete seqState(g).mapKits[m];
    g.setObjectData('drums', d);
    api.toast?.(`MAP${m + 1}: ${rhythmSetOf(tone[1])?.name ?? 'the rhythm set'}'s own values loaded`, 'good', 2000);
  } finally { busy(api, 0); }
}

// ------------------------------------------------------------------ named kits (row 56e: roland-mc303-kits.js)
// A kit sent before Start holds while the MC-303 plays: on the unit (Sync Mode REMOTE, A-01, 2026-12-14,
// tools/roland/mc303/start_probe.py kit) a kit sent as here, then Start: its 8 values read back as sent every 0.6 s for
// 45 s (three and a half passes), MAP1 read whole while it played and after Stop held the kit and the set's own values
// elsewhere; a part setting changed before Start stayed too. Start and each pass load neither the rhythm set nor the
// pattern's setup, so the kit goes once, before Start (row 56e sent its values again 0.5 s after Start: not needed).
const kitOfBytes = (bytes) => KIT.kitFromMessages(splitSysex(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)));
/**
 * Send a kit to the MC-303 (def.groove.drumKits.apply): the tone of the part playing the map (its rhythm set: the
 * MC-303 loads the set's own values, which also clears what the map held), then the values that differ, back to back
 * (on the unit 48 values after the tone all landed, also 0.3 s after MODE SET 7F; kit_apply.py). map: the map to send
 * to (null: MAP1, the map part R plays). The editor's copies follow (the part's tone, the map). The same when the MC-303
 * is started from here (the groove pages pass why: 'start'): sent once before Start, it holds while it plays (above). A
 * put-back still running is waited for (it would reload the map after).
 */
async function applyKit(api, bytes, { map = null } = {}) {
  const g = api.g, dev = api.ctx.deviceId;
  const k0 = kitOfBytes(bytes);
  if (!k0) throw new Error('This is not an MC-303 drum kit.');
  if (!g.connected) throw new Error('Connect the MC-303 first.');
  const m = map ?? 0;
  const parts = g.objectData.parts ?? SM.partsDefaults();
  const block = m === 0 ? mapUser(parts, 0) : mapUser(parts, 1);
  if (block == null) throw new Error('No part uses MAP2 now: send the kit to MAP1 (part R).');
  const kit = { ...k0, map: m, block };
  await kitIdle(g);
  await sendTimed(api, KIT.kitMessages(kit, { dev, name: false }), 1);
  // the editor's copies follow: the part's tone (the rhythm set) when it read the parts, the map's values
  if (g.loadedKeys?.has('parts') && g.objectData.parts) {
    const p = Uint8Array.from(g.objectData.parts);
    p.set([0x40, RHYTHM_SETS[kit.set - 1].pc - 1], block * 256);
    g.setObjectData('parts', p);
  }
  g.setObjectData('drums', KIT.withMap(g.objectData.drums ?? drumsInit(), m, kit.values));
  (seqState(g).mapKits ??= {})[m] = { name: kit.name, values: Uint8Array.from(kit.values) };
  const n = KIT.kitChanges(kit).length;
  return `Kit "${kit.name || 'kit'}" sent to MAP${m + 1}: ${RHYTHM_SETS[kit.set - 1].name}${n ? `, ${n} value${n === 1 ? '' : 's'} of its own` : ''}`;
}
// ------------------------------------------------------------------ "MC-303 plays" (row 56g)
/**
 * What the MC-303 needs before Start goes (def.groove.transport.ready). On the unit (Sync Mode REMOTE, 2026-12-14,
 * re/roland/mc303/s11): Start (FAh) and Continue (FBh) start its own sequencer and Stop (FCh) stops it, also right after
 * one of its replies; in Sound Module mode they do nothing (its sequencer is off). Row 56h (re/roland/mc303/s12): after a
 * switch to Sound Module mode and back it takes no Start until Sync Mode is set again in its menu (row 56g's Start and
 * Stop in Sound Module mode were not the cause; nothing over MIDI brings it back). Row 56i: entering Sound Module mode
 * stores Sync Mode INT and Sync Out OFF (roland-mc303-preview.js), and the restart of MODE SET 7F applies them. So: the
 * editor's put-back first (Start sent in the restart is lost anyway), the queued reads, then its mode read: Normal mode,
 * go; Sound Module mode (the editor's playback not put back, or left so): put it back, then say what to set at the unit
 * instead of a Start it would ignore; no answer, an error saying what to check.
 */
async function unitReady(api, { within = 3000, back = 5000 } = {}) {
  const g = api.g, c = g.client, dev = api.ctx.deviceId;
  await kitIdle(g);
  if (!c?.request || c.canHear === false) return true; // no input port: nothing to read, Start goes as before
  busy(api, 1, 'Starting the MC-303: checking its mode');
  try {
    for (let t = 0; (c.pending ?? 0) > 0 && t < 30000; t += 50) await sleep2(50);
    let mode = await readMode(c, dev);
    if (mode == null) mode = (await waitMode(c, dev, 'MC', { within })) != null ? 'MC' : await readMode(c, dev);
    if (mode === 'GS') {
      // Sound Module mode: back to its Normal mode with the editor's sound settings (as after Editor plays); the restart
      // leaves it deaf to Start until Sync Mode is set again at the unit: no Start, say so
      const pv = api.def?.groove?.preview;
      if (pv?.putBack) await grooveJob(g, api.def, pv.putBack(api, {}));
      else api.send(dt1(MODEL, dev, [0x00, 0x40, 0x00, 0x7f], [0x7f]));
      if ((await waitMode(c, dev, 'MC', { within: back })) != null) throw new Error(BACK_FROM_SM);
      mode = null;
    }
    if (mode !== 'MC') throw new Error('The MC-303 does not answer, so Start was not sent. Check that its MIDI OUT reaches the input chosen on the Connect page, and that it is not in the middle of a bulk dump (EXIT).');
    checkFor = api; // the Start or Continue that follows is checked (below)
    return true;
  } finally { busy(api, 0); }
}

// ------------------------------------------------------------------ did the MC-303 start? (row 56h)
/**
 * While the MC-303 plays it answers no sequencer read: on the unit (Sync Mode REMOTE, A-01, 2026-12-14,
 * tools/roland/mc303/start_probe.py seqread) a read of RPS set 1 gave its 16 messages stopped, none while it played, all
 * at once again after Stop. So STARTED_MS after the Start (or Continue) that unitReady made ready, the editor reads RPS set
 * 1's first pad (a read that changes nothing on the unit): an answer means the MC-303 did not start, and the editor says
 * what to set at the unit. It takes Start only with Sync Mode REMOTE (or SLAVE with the clock), a stored system setting
 * with no MIDI address (OS 1.03: written by its menu, by the start-up check when out of range, by the factory reset and,
 * set to INT, by the Sound Module mode screen: row 56i). A Stop or another Start meanwhile: nothing is said.
 */
const STARTED_MS = 700;
const STARTED_READ = { addr: [SQ.RPS.aa, 0, 0, 0], size: [0, 0, 0, 5] };
/** What to set at the unit so that it takes Start again (Sound Module mode stores INT: 5y1 then shows int). */
const SET_SYNC = `At the MC-303: ${SYNC_KEYS}. Then press Play again.`;
const NOT_STARTED = `The MC-303 did not start: it takes Start from the editor only with Sync Mode REMOTE, and Sound Module mode (Editor plays uses it) sets its Sync Mode to INT and Sync Out to OFF. ${SET_SYNC}`;
const BACK_FROM_SM = `The MC-303 was in Sound Module mode, which set its Sync Mode to INT and Sync Out to OFF: the editor switched it back, but it takes no Start until its Sync Mode is set again. ${SET_SYNC}`;
let transportRuns = 0; // each Start, Continue or Stop sent: a check for an older one says nothing
let checkFor = null; // the api of the Start or Continue unitReady made ready
/** def.groove.transport.start / cont / stop: the message, and the check after a Start or Continue made ready. */
function transportSent(kind, bytes) {
  const run = ++transportRuns;
  const api = checkFor;
  checkFor = null;
  if (kind !== 'stop' && api) setTimeout(() => { checkStarted(api, run).catch(() => {}); }, STARTED_MS);
  return bytes;
}
/** true: the MC-303 answered (it did not start; said), false: no answer (it plays), null: not checked (stopped meanwhile). */
async function checkStarted(api, run = transportRuns) {
  const g = api.g, c = g.client;
  if (run !== transportRuns || !g.connected || g.destroyed || !c?.request || c.canHear === false) return null;
  const got = await SQ.readAll(c, api.ctx.deviceId, SQ.RPS.aa, { ...STARTED_READ, quiet: 150, timeout: 600 });
  if (run !== transportRuns) return null;
  if (!got.length) return false;
  g.error?.(new Error(NOT_STARTED), 'MC-303 plays');
  return true;
}

/** The pattern the Pattern page shows, as an item key (Apply kit's first choice is its kit). */
const shownPattern = (g) => { const ps = g.grooveState?.pattern; return ps && ps.bank === 'U' ? `pat:${ps.index}` : null; };
// def.groove.drumKits (generic groove/kits.js): the MC-303's named kits
const KITS = {
  // row 56g: the list says what it does ("Kit sent with this pattern"), the toolbar what Apply does ("Send a saved kit")
  label: (what) => `Kit sent with this ${what === 'song' ? 'song' : 'pattern'}`,
  nameLength: KIT.KIT_NAME_LENGTH,
  nameHelp: 'Up to 12 characters, the length of the MC-303\'s drum map name. The MC-303 keeps no kit: the editor does (Branch Library) and its .syx file carries the name.',
  note: (what) => `A saved kit (Drum setup page, Save kit) whose per-drum settings the editor sends into the MC-303's drum map with this ${what === 'song' ? 'song' : 'pattern'}: when you choose it here, when the editor plays it, and when the MC-303 is started from here. The MC-303 reloads its rhythm set's own map whenever a pattern is chosen, so the kit holds until then; nothing is stored on the MC-303. After choosing a pattern on the MC-303 itself, use "Send a saved kit" on the Drum setup page.`,
  words: {
    apply: 'Send a saved kit…',
    applyTitle: 'Send a saved kit\'s per-drum settings (pitch, level, pan, sends, choke group, note on / off) into the MC-303\'s drum map now, so part R plays with them. Temporary: the MC-303 loads its rhythm set\'s own map again when a pattern or rhythm set is chosen. Nothing is stored on the MC-303 and its rhythm set is not changed.',
    applyDialog: 'Send a saved kit',
    applyButton: 'Send',
    applyNote: 'The kit\'s per-drum settings go into the MC-303\'s drum map now. Temporary: it loads its rhythm set\'s own map again when a pattern or rhythm set is chosen. Nothing is stored on the MC-303.',
    saveTitle: 'Keep this kit by name (Branch Library, and the Head Library if you like), or save it as a .syx file: the MC-303 forgets it when it loads its rhythm set again',
  },
  /** The map shown as a kit (the editor's values: read the map first). */
  capture(api, m) {
    const g = api.g;
    const map = kitMaps(g).find((x) => x.key === m);
    if (!map?.set || !g.loadedKeys?.has('parts')) throw new Error(`The editor does not know MAP${m + 1}'s rhythm set: read the Parts first (Parts page, Get from device).`);
    if (!g.loadedKeys?.has('drums')) throw new Error('Read the drum kit first (Get from device): a kit keeps the values the editor holds.');
    const name = seqState(g).mapKits?.[m]?.name || KIT.setOsName(map.set.n);
    const kit = KIT.makeKit({ name, set: map.set.n, map: m, block: map.block, values: KIT.mapValues(g.objectData.drums, m) });
    return { bytes: KIT.kitBytes(kit, api.ctx.deviceId), name: kit.name };
  },
  describe(bytes) {
    const k = kitOfBytes(bytes);
    if (!k) return null;
    const i = KIT.kitInfo(k);
    return { name: k.name, label: i.set, title: i.title };
  },
  rename: (bytes, name) => { const k = kitOfBytes(bytes); return k ? KIT.kitBytes(KIT.renamed(k, name), bytes[2] ?? 0x10) : Uint8Array.from(bytes); },
  settings: (bytes) => { const k = kitOfBytes(bytes); return k ? KIT.kitSettings(k) : {}; },
  keyLabel: (key) => MEM.itemOf(key)?.label ?? key,
  maps: (api) => kitMaps(api.g).map((x) => [x.key, x.label]),
  current: (api) => shownPattern(api.g),
  saved: (api, m, { name, bytes }) => { const k = kitOfBytes(bytes); if (k) (seqState(api.g).mapKits ??= {})[m] = { name, values: Uint8Array.from(k.values) }; },
  apply: applyKit,
};
/** The Drum kit view's head: the named kit the map holds (sent or saved here), and whether it was changed since. */
function kitStatus(m, g) {
  const k = seqState(g).mapKits?.[m];
  if (!k) return null;
  const now = g.objectData.drums ? KIT.mapValues(g.objectData.drums, m) : null;
  const same = !!now && now.every((x, i) => x === k.values[i]);
  return { text: `Kit: ${k.name || 'kit'}${same ? '' : ' (changed)'}`, title: same ? 'This map holds the named kit as it was sent or saved' : 'Changed since the kit was sent or saved: Save kit keeps the changes' };
}
// The Drum kit view's columns: [label, parameter k (41 m(k+1) rr)]; the tooltips give the manual's names
const KIT_COLUMNS = [['Pitch', 0], ['Level', 1], ['Pan', 3], ['Reverb send', 4], ['Chorus send', 5], ['Assign group', 2], ['Rx note on', 7], ['Rx note off', 6]]
  .map(([label, k]) => ({ key: k, label, help: SM.DRUM_PARAMS[k][1].help, dims: k === 7 }));
const DRUM_KIT = {
  label: 'Drum kit',
  maps: (_d, _ctx, g) => kitMaps(g),
  columns: KIT_COLUMNS,
  param: (m, k, note) => drumParamByKey.get(`m${m}_${k}_${note}`),
  channel: (m, g) => { const b = kitMaps(g).find((x) => x.key === m)?.block; return b == null ? null : smChannel(b); },
  playTitle: 'Play an instrument when its name is clicked. In Normal mode the MC-303 plays what comes in at MIDI IN on the part PART SELECT shows: press PART SELECT, then PART R, to hear the kit.',
  actions: [{ label: 'Reset to the rhythm set', title: 'Put the rhythm set\'s own per-drum settings back into this drum map on the MC-303 (it reloads the set): every change made here is replaced. A kit you saved stays saved.', run: kitDefaults }, ...kitActions(KITS)],
  status: kitStatus,
  note: 'Temporary: the MC-303 loads this kit again from its rhythm set whenever a rhythm set or a pattern is chosen, and when its mode changes. Save kit keeps it by name; choose it as "Kit sent with this pattern" (or song) on the Pattern and Song pages and the editor sends it with them. "Send a saved kit" sends one now, e.g. after a pattern was chosen on the MC-303.',
};

// ------------------------------------------------------------------ the sequencer (roland-mc303-seq.js)
// The editor keeps the unit's sequencer memory (roland-mc303-memory.js: the base as read, the edits in the table
// objects and overrides, the changes not sent); the table objects (Variations, RPS sets, Pattern sets, Song setup,
// Pattern setup) are its tables, the Pattern and Song pages edit its user patterns and songs. Writing goes through
// sendSequencer: the changed records (or the whole memory), guided.
const { TABLES, seqState } = MEM;
const ITEM = (key) => MEM.itemOf(key);
/** After one item or table was read again: the library's copy follows (in place) when the editor holds it whole. */
const keepCopy = (g) => (seqState(g).whole ? MEM.saveCache(g, { inPlace: true }).catch(() => {}) : null);

/** Read one table from the unit into its object (variations and pattern setups load part settings: put them back). */
async function readTable(api, aa, init) {
  const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, aa, { quiet: 700, timeout: 4000, expect: SQ.EXPECT[aa] });
  if (!msgs.length) throw new Error('No reply from the MC-303.');
  if (aa === SQ.VAR.aa || aa === SQ.PSU.aa || aa === SQ.SSET.aa) await sendSoundModule(api, { effects: aa === SQ.SSET.aa });
  const d = SQ.tableFromMsgs(aa, msgs, init());
  MEM.takeTable(api.g, aa, d);
  keepCopy(api.g);
  api.g.emit?.('groove-batch', { reload: true });
  return d;
}
/** Thrown when a read got no reply: the editor's copy is kept (an empty song or pattern also sends nothing, so a read
 *  without a reply must not empty it: row 56f, the user's "Get, and all the steps in the song disappear"). */
const noReply = (what) => new Error(`No reply from the MC-303 for ${what}: the editor's copy is kept. Try Get again (right after a mode switch the MC-303 answers nothing for about 2 s).`);
/** One song's steps and its song setup (tempo, effects) from the unit (an empty song sends no steps): the editor's copy
 *  takes them. The song setup is read first: it always answers, so a song without a reply after it is empty. */
async function readSong(api, n) {
  seqState(api.g).unitRead = true;
  seqState(api.g).effectsRead = true; // the song setup read loads its effects (afterRead puts the editor's back)
  const setup = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.SSET.aa, { addr: [SQ.SSET.aa, n, 0, 0], size: [0, 0, 0, SQ.SSET.size], expect: 1 });
  if (!setup.length) throw noReply(`Song ${n + 1}`);
  const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.SONG.aa, { addr: [SQ.SONG.aa, n, 0, 0], size: [0, 0, 0x3e, 7] });
  const steps = SQ.songFromMsgs(msgs, n);
  const unit = MEM.emptyMemory();
  unit.songs[n] = steps;
  unit.tables[SQ.SSET.aa] = SQ.tableFromMsgs(SQ.SSET.aa, setup, Uint8Array.from(MEM.currentMemory(api.g).tables[SQ.SSET.aa]));
  MEM.takeItem(api.g, ITEM(`song:${n}`), unit);
  keepCopy(api.g);
  return steps;
}
/** One user pattern from the unit (its setup and its data): the editor's copy takes it. */
async function readUserPattern(api, n) {
  const g = api.g, dev = api.ctx.deviceId;
  seqState(g).unitRead = true;
  const setup = await SQ.readAll(g.client, dev, SQ.PSU.aa, { addr: [SQ.PSU.aa, n, 0, 0], size: [0, 0, 0x47, 0x14] });
  // the pattern setup always answers (9 messages): without it, an empty data read would empty the editor's pattern
  if (!setup.length) throw noReply(`U-${String(n + 1).padStart(2, '0')}`);
  const data = await SQ.readAll(g.client, dev, SQ.USER.aa, { addr: [SQ.USER.aa + n, 0, 0, 0], size: [0, 0x7f, 0x7f, 0x7f], quiet: 900 });
  const unit = MEM.emptyMemory();
  unit.tables[SQ.PSU.aa] = SQ.tableFromMsgs(SQ.PSU.aa, setup, setupTable(g));
  unit.patterns[n] = SQ.userPatternBytes(data, n);
  MEM.takeItem(g, ITEM(`pat:${n}`), unit);
  keepCopy(g);
  return unit.patterns[n];
}
/**
 * One item (memory.js ITEMS) as the unit holds it, read and returned as a memory holding it (the rest the editor's
 * copy); the copy is not changed. A user pattern: its setup and data; a song: its setup and steps; a set: its 16 pads;
 * a variation. Its first request always answers (an empty song or pattern sends no data): no reply throws.
 */
async function readItem(api, it) {
  const g = api.g, dev = api.ctx.deviceId, n = it.n;
  const unit = MEM.copyMemory(MEM.currentMemory(g));
  const first = {
    [SQ.PSU.aa]: [[SQ.PSU.aa, n, 0, 0], [0, 0, 0x47, 0x14]],
    [SQ.SSET.aa]: [[SQ.SSET.aa, n, 0, 0], [0, 0, 0, SQ.SSET.size]],
    [SQ.RPS.aa]: [[SQ.RPS.aa, n, 0, 0], [0, 0, 0x0f, 5]],
    [SQ.PSET.aa]: [[SQ.PSET.aa, n, 0, 0], [0, 0, 0x0f, 0x0a]],
    [SQ.VAR.aa]: [[SQ.VAR.aa, n >> 7, n & 127, 0], [0, 0, 0, SQ.VAR.size]],
  }[it.aa];
  const expect = { [SQ.PSU.aa]: 9, [SQ.SSET.aa]: 1, [SQ.RPS.aa]: SQ.RPS.pads, [SQ.PSET.aa]: SQ.PSET.pads, [SQ.VAR.aa]: 1 }[it.aa];
  // the unit loads a pattern's parts (a song's effects) into its sound module while it sends them
  if (it.aa === SQ.PSU.aa || it.aa === SQ.VAR.aa || it.aa === SQ.SSET.aa) seqState(g).unitRead = true;
  if (it.aa === SQ.SSET.aa) seqState(g).effectsRead = true;
  const recs = await SQ.readAll(g.client, dev, it.aa, { addr: first[0], size: first[1], expect });
  if (!recs.length) throw noReply(it.label);
  unit.tables[it.aa] = SQ.tableFromMsgs(it.aa, recs, unit.tables[it.aa]);
  if (it.kind === 'pattern') unit.patterns[n] = SQ.userPatternBytes(await SQ.readAll(g.client, dev, SQ.USER.aa, { addr: [SQ.USER.aa + n, 0, 0, 0], size: [0, 0x7f, 0x7f, 0x7f], quiet: 900 }), n);
  if (it.kind === 'song') unit.songs[n] = SQ.songFromMsgs(await SQ.readAll(g.client, dev, SQ.SONG.aa, { addr: [SQ.SONG.aa, n, 0, 0], size: [0, 0, 0x3e, 7] }), n);
  return unit;
}
/** The pattern setups as the editor holds them now. */
const setupTable = (g) => Uint8Array.from(MEM.currentMemory(g).tables[SQ.PSU.aa]);

/** A pattern's parts with their tones from its setup: parts 1-7 then R, 20 bytes each from `base` (tone at 18-19). */
function setupParts(setups, base) {
  return PATTERN_PARTS.map((p) => {
    const so = base + SQ.SETUP_PARTS.indexOf(p.key) * SQ.PSU.part;
    const cc0 = setups[so + 18], pc = setups[so + 19];
    if (p.key === 'R') { const set = rhythmSetOf(pc); return { ...p, kit: set?.n ?? null, sound: { label: set ? `${set.name} (${set.text})` : `CC#0 ${cc0} / PC ${pc + 1}`, value: cc0 * 256 + pc } }; }
    const t = TONES.find((x) => x.cc0 === cc0 && x.pc === pc + 1);
    return { ...p, sound: { label: t ? toneLabel(t) : `CC#0 ${cc0} / PC ${pc + 1}`, value: cc0 * 256 + pc } };
  });
}

// The part mute (pattern setup header bytes 05-08, word A): one bit a part by its pattern-data code, set = muted.
const MUTE_BIT = { R: 9, 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6 };
const word = (d, o) => (d[o] << 12) | (d[o + 1] << 8) | (d[o + 2] << 4) | d[o + 3];
const setWord = (d, o, v) => d.set([12, 8, 4, 0].map((sh) => (v >> sh) & 15), o);

/** The groove model of user pattern n from its setup and event bytes (setup: its 8 parts' 20 bytes, for playing). */
export function userPattern(setups, bytes, n) {
  const o = n * SQ.PSU.size;
  const tempo = word(setups, o + 1) / 100 || 120;
  const mutes = word(setups, o + 5);
  const parts = setupParts(setups, o + SQ.PSU.header).map((p) => ({ ...p, mute: !!((mutes >> MUTE_BIT[p.key]) & 1) }));
  const { events, length, ended } = decodeEvents(bytes ?? new Uint8Array(0));
  const bar = PPQ * 4;
  return {
    name: `U-${String(n + 1).padStart(2, '0')}`, ppq: PPQ, timeSig: [4, 4], tempo, swing: 0.5, parts,
    length: ended && length > 0 ? length : Math.max(bar, Math.ceil(length / bar) * bar), events,
    setup: Uint8Array.from(setups.subarray(o + SQ.PSU.header, o + SQ.PSU.size)),
  };
}
/** Pattern n as the editor holds it now (its copy with the edits), or null when the editor holds no copy. */
function openUserPattern(g, n) {
  if (!MEM.hasCopy(g)) return null;
  const mem = MEM.currentMemory(g);
  return userPattern(mem.tables[SQ.PSU.aa], mem.patterns[n], n);
}
/** An edit of user pattern n kept in the editor's copy: its events (re-encoded only when they changed), tempo, mutes. */
function keepUserPattern(g, n, p) {
  const st = seqState(g);
  if (!st.base) { st.base = MEM.emptyMemory(); st.whole = false; }
  const mem = MEM.currentMemory(g);
  const old = mem.patterns[n] ?? new Uint8Array(0);
  const d = decodeEvents(old);
  const oldLen = userPattern(mem.tables[SQ.PSU.aa], old, n).length;
  const sameEvents = d.events.length === p.events.length && JSON.stringify(SQ_sortKey(d.events)) === JSON.stringify(SQ_sortKey(p.events));
  if (!(sameEvents && oldLen === p.length)) st.patterns[n] = encodeEvents(p.events, p.length);
  const t = Uint8Array.from(mem.tables[SQ.PSU.aa]);
  const o = n * SQ.PSU.size;
  setWord(t, o + 1, Math.round(p.tempo * 100));
  let mutes = word(t, o + 5);
  for (const part of p.parts) if (MUTE_BIT[part.key] != null) mutes = part.mute ? mutes | (1 << MUTE_BIT[part.key]) : mutes & ~(1 << MUTE_BIT[part.key]);
  setWord(t, o + 5, mutes);
  storeTable({ g }, 'patternSetups', t);
}
// events compared without their order at one tick
const SQ_sortKey = (ev) => ev.map((e) => JSON.stringify(e)).sort();

// ------------------------------------------------------------------ preset patterns (roland-mc303-rom.js)
const PRESET_PATTERNS = PRESETS.filter((p) => p.kind === 'pattern');
const PHRASES = PRESETS.filter((p) => p.kind === 'rps');
// the Pattern page's banks from the data ROM: the preset patterns A-C, the RPS phrases E-i
const ROM_BANKS = [
  ...['A', 'B', 'C'].map((b) => ({ bank: b, list: PRESET_PATTERNS, label: `Preset ${b}` })),
  ...['E', 'F', 'G', 'H', 'i'].map((b) => ({ bank: b, list: PHRASES, phrase: true, label: `Phrase ${b.toUpperCase()}` })),
].map((x) => ({ ...x, first: x.list.findIndex((p) => p.bank === x.bank), n: x.list.filter((p) => p.bank === x.bank).length }));
const romBank = (b) => ROM_BANKS.find((x) => x.bank === b);
const romLabel = (b, i) => { const x = romBank(b); return presetLabel(x.list[x.first + i]); };

/** The groove model of preset pattern n (A-01 = 0) from an opened data ROM: its tones, tempo, length and events. */
export function presetPattern(rom, n) {
  const rec = presetRecord(rom, n);
  const { events, length, ended } = decodeEvents(rec.events);
  const bar = PPQ * 4;
  return {
    name: PRESET_PATTERNS[n] ? presetLabel(PRESET_PATTERNS[n]) : `Preset ${n + 1}`, ppq: PPQ, timeSig: [rec.beats || 4, 4],
    tempo: rec.tempo || 120, swing: 0.5, parts: setupParts(rec.setup, 24),
    length: ended && length > 0 ? length : Math.max(bar, (rec.measures || 1) * bar), events,
    setup: Uint8Array.from(rec.setup.subarray(24, 24 + 8 * SQ.PSU.part)),
  };
}
/** The groove model of RPS phrase n (E-01 = 0) from an opened data ROM: its one part with its tone, its events. */
export function presetPhrase(rom, n) {
  const rec = phraseData(rom, n);
  const { events, length, ended } = decodeEvents(rec.events);
  // the phrase's part with an initial setup (level 100, pan centre...) and the phrase's tone
  const setup = new Uint8Array(8 * SQ.PSU.part);
  for (let i = 0; i < 8; i++) setup.set(SQ._test.DEFAULT_PART, i * SQ.PSU.part);
  setup.set([rec.setup[3], rec.setup[4]], SQ.SETUP_PARTS.indexOf(rec.part) * SQ.PSU.part + 18);
  const bar = PPQ * 4;
  return {
    name: PHRASES[n] ? presetLabel(PHRASES[n]) : `Phrase ${n + 1}`, ppq: PPQ, timeSig: [4, 4], tempo: 120, swing: 0.5,
    parts: setupParts(setup, 0).filter((p) => p.key === rec.part),
    length: ended && length > 0 ? length : bar, events, setup,
  };
}
// The copy of the data ROM the user opens is kept in the Branch Library as an entry of its own kind (def.files: the
// library can also import one), opened again with the editor (def.restore): the presets open at once, the file is asked
// for only once. The ROM is not shipped with the editor.
const ROM_KIND = 'mc303-data-rom';
const ROM_NOTE = 'A copy of the MC-303\'s data ROM (IC 8): the editor reads the preset patterns A-01..C-33 and the RPS phrases E-01..I-11 from it (the MC-303 does not send them). Kept here so it is opened only once.';
/** The newest readable data ROM in the Branch Library, or null. */
async function romFromLibrary(g) {
  const lib = g.host?.library;
  if (!lib || !g.entry?.id) return null;
  const list = (await lib.list(g.entry.id)).filter((e) => e.kind === ROM_KIND).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  for (const e of list) { try { return openDataRom(Uint8Array.from(e.bytes)); } catch { /* not an MC-303 data ROM: the next */ } }
  return null;
}
/** Keep the opened data ROM in the Branch Library (once; never in the demo). */
async function keepRom(g, rom) {
  const lib = g.host?.library;
  if (g.demo || !lib || !g.entry?.id) return;
  if ((await lib.list(g.entry.id)).some((e) => e.kind === ROM_KIND)) return;
  await lib.put({ device: g.entry.id, name: `MC-303 data ROM (IC 8) ${rom.version}`.trim(), bytes: rom.bytes, kind: ROM_KIND, notes: ROM_NOTE });
  g.emit?.('library');
}
// Without the data ROM copy: what cannot play (row 56f: a song of variations said only "no steps to play")
const NO_ROM = 'No data ROM opened: the notes of the preset patterns A-01..C-33 (also played by variations L-Q and the demo songs 1-6) and of the phrases E-I are in the MC-303\'s data ROM. Open a copy of it to play them.';
// a "no" to the data ROM is kept a moment: a song's steps ask once, not once a step
const ROM_DECLINED_MS = 20000;
/**
 * The data ROM: the one opened in this session, else the Branch Library's, else (ask) a file the user opens now. auto:
 * a preset slot chosen on the Pattern page opens by itself (row 56g): it asks once a session; after a "no" it says
 * nothing (an error marked quiet) until Get asks again.
 */
async function dataRom(api, { ask = true, auto = false } = {}) {
  const st = seqState(api.g);
  if (st.dataRom) return st.dataRom;
  const kept = await romFromLibrary(api.g).catch(() => null);
  if (kept) { st.dataRom = kept; st.presets = new Map(); return kept; }
  if (!ask) return null;
  if (auto && st.romDeclined) throw Object.assign(new Error(NO_ROM), { quiet: true });
  if (st.romDeclined && Date.now() - st.romDeclined < ROM_DECLINED_MS) throw new Error(NO_ROM);
  const ok = await (api.confirm ?? confirmDialog)('Preset patterns', 'The preset patterns are in the MC-303\'s data ROM (IC 8). Open a copy of it (512 KB, it begins with "RolandMC-303N"): the editor reads the presets from it and keeps it in the Branch Library, so it is asked for only once.', 'Open the data ROM');
  // a "no" while a preset slot opens by itself (auto) is not an error to show
  if (!ok) { st.romDeclined = Date.now(); throw Object.assign(new Error(NO_ROM), { quiet: auto }); }
  const [f] = await (api.pickFiles ?? pickFiles)('.bin,.rom,.ic8', false);
  if (!f) { st.romDeclined = Date.now(); throw Object.assign(new Error(NO_ROM), { quiet: auto }); }
  st.dataRom = openDataRom(new Uint8Array(await f.arrayBuffer()));
  st.presets = new Map();
  await keepRom(api.g, st.dataRom).catch((err) => api.g.error?.(err, 'Keeping the data ROM in the Branch Library'));
  api.g.emit?.('groove-batch', { reload: true }); // the preset slots open from it now
  return st.dataRom;
}
/** Preset pattern or phrase i of bank b, from the data ROM the editor holds (decoded once), or null without one. */
function presetSlot(g, b, i) {
  const st = seqState(g), x = romBank(b);
  if (!st.dataRom || !x) return null;
  st.presets ??= new Map();
  const key = `${b}:${i}`;
  if (!st.presets.has(key)) st.presets.set(key, x.phrase ? presetPhrase(st.dataRom, x.first + i) : presetPattern(st.dataRom, x.first + i));
  return structuredClone(st.presets.get(key));
}

// the busy line: a groove page's api has setBusy, an object page's (objectApi) has the device state g
const busy = (api, n, text) => (api.setBusy ? api.setBusy(n, text) : api.g?.setBusy?.(n, text));
/** A table as the editor holds it now (the table object, else the copy's). */
const tableNow = (g, aa) => Uint8Array.from(MEM.currentMemory(g).tables[aa]);
const storeTable = (api, key, d) => { api.g.setObjectData?.(key, d); if (!api.g.setObjectData) { api.g.objectData[key] = d; api.g.loadedKeys?.add?.(key); } };

/**
 * Read the whole sequencer memory (every table, song and user pattern: about 6 minutes, the MC-303 sends about 3 messages a second) as the editor's new copy, kept in
 * the Branch Library; keep: the changes not sent stay on top. Returns the memory read.
 */
async function readMemory(api, { keep = true } = {}) {
  const g = api.g, dev = api.ctx.deviceId;
  const msgs = [];
  for (const aa of SQ.SEND_ORDER) {
    // what is read (the MC-303's own memory only: preset patterns come from the data ROM file), about 3 messages a second
    const k = SQ.SEND_ORDER.indexOf(aa), n = SQ.EXPECT[aa];
    busy(api, 1, `Reading the MC-303's memory (${k + 1}/7): ${['variations L-01..Q-50', 'RPS sets', 'pattern sets', 'song setups', 'pattern setups U-01..U-50', 'songs', 'user patterns'][k]}${n ? `, ${n} messages (about ${Math.round(n / 3)} s)` : ''}`);
    msgs.push(...(await SQ.readAll(g.client, dev, aa, { quiet: aa === SQ.USER.aa ? 1500 : 700, timeout: 4000, expect: SQ.EXPECT[aa] })));
  }
  await sendSoundModule(api, { effects: true }); // the song setups' read loaded a song's effects
  if (!msgs.length) throw new Error('No reply from the MC-303.');
  const mem = SQ.memoryFromMsgs(msgs);
  MEM.setBase(g, mem, { at: Date.now(), keep });
  await MEM.saveCache(g).catch((err) => g.error?.(err, 'Keeping the sequencer memory in the Branch Library'));
  g.emit?.('groove-batch', { reload: true });
  return mem;
}

const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
// The steps on the unit (owner's manual p.79), each as the MC-303 shows them. A preset pattern selected first: the
// whole send that ended in rEC Err left exactly the pattern selected then (U-49) as it was (row 56j).
const RECEIVE_STEPS = [
  'Stop the pattern or song if one plays.',
  'Select a preset pattern such as A-01 (not one you are sending).',
  'Hold SHIFT and FUNC and press keyboard pad 16: the Bulk Dump display.',
  'Press SELECT ▶: the display shows rEC ▶ iuE (waiting for a bulk dump).',
];
const listText = (items, max = 8) => `${items.slice(0, max).map((it) => (it.detail ? `${it.label} (${it.detail})` : it.label)).join(', ')}${items.length > max ? ` and ${items.length - max} more` : ''}`;
const secText = (s) => (s < 90 ? `about ${Math.max(1, s)} s` : `about ${Math.round(s / 60)} min`);

/**
 * The guided Send. The MC-303 takes sequencer data only while it waits for a bulk dump, stores each record as it
 * arrives and keeps everything it is not sent (row 56j; not what its manual says), so the editor sends only the
 * records of the changes (MEM.sendMessages: a variation, the pads of a set, a song setup, a pattern setup's header and
 * parts that changed; a song's or user pattern's data whole), or with whole: true every record of its copy. Steps: say
 * what changes; check that the unit still holds the user patterns and songs of the copy (the panel may have changed
 * them; a few seconds) when the editor holds the whole memory; tell the user what to press; send the messages paced
 * (SQ.sendGap: 45 ms and 4 ms a data byte); after EXIT on the unit read back what was sent (a whole send: the whole
 * memory, about 6 minutes) and compare: a change that did not land stays in the list. ui: { ask(title, lines,
 * buttons) -> value, progress(text) } (the browser's dialogs by default; the tests script it); gap: ms after each
 * message (a number or a function of the message; default SQ.sendGap). Returns { sent, differ, cancelled, refreshed,
 * notSent }.
 */
export async function sendSequencer(api, { ui = browserUi(), gap = SQ.sendGap, whole = false } = {}) {
  const g = api.g, st = seqState(g), dev = api.ctx.deviceId;
  const gapOf = typeof gap === 'function' ? gap : () => gap;
  const progress = (t) => (ui.progress ? ui.progress(t) : busy(api, 1, t));
  const pending = MEM.pendingItems(g);
  const checkable = !!(st.base && st.whole);
  const base = st.base ?? MEM.emptyMemory();
  if (whole && !checkable) {
    // without a whole copy the editor would send its defaults for everything it never read
    await ui.ask('Send to the MC-303', ['The editor holds no whole copy of the MC-303\'s memory to send: Get all reads it first (about 6 minutes).'], [['ok', 'OK']]);
    return { sent: 0, cancelled: true };
  }
  const plan = (from, items) => MEM.sendMessages(from, MEM.copyMemory(MEM.currentMemory(g)), items, { dev, whole });
  const items = pending.map((it) => ({ ...MEM.itemOf(it.key), detail: it.detail }));
  let p = plan(base, items);
  if (!whole && !p.msgs.length && !p.cannot.length) {
    await ui.ask('Send to the MC-303', ['No changes to send.'], [['ok', 'OK']]);
    return { sent: 0, cancelled: true, nothing: true };
  }
  const secs = checkable ? MEM.checkSeconds(st.base) : null;
  const go = await ui.ask('Send to the MC-303', [
    whole ? `The whole copy: ${p.msgs.length} messages (${secText(SQ.sendSeconds(p.msgs))}).` : `${pending.length} change${pending.length === 1 ? '' : 's'}: ${listText(pending)} (${p.msgs.length} messages, ${secText(SQ.sendSeconds(p.msgs))}).`,
    whole ? 'The MC-303 stores what it is sent and keeps nothing else of what differs: everything becomes as in the editor. Reading it back takes about 6 minutes.' : 'The MC-303 stores what it is sent and keeps everything else.',
    ...(p.cannot.length ? [`Not sent: ${listText(p.cannot.map((it) => ({ label: it.label })))} (empty in the editor: erase it at the MC-303).`] : []),
    ...(checkable ? [`The editor's copy was read ${MEM.stamp(st.at)}. Check first that the MC-303 still holds its user patterns and songs (about ${secs} s)?`] : []),
  ], checkable ? [['cancel', 'Cancel'], ['skip', 'Send without checking'], ['check', 'Check, then send']] : [['cancel', 'Cancel'], ['send', 'Send']]);
  if (!go || go === 'cancel') return { sent: 0, cancelled: true };
  if (go === 'check') {
    progress(`Checking the MC-303's user patterns and songs (about ${secs} s)`);
    const c = await MEM.quickCheck(api);
    if (c.differ.length) {
      const mine = new Set(pending.map((it) => it.key));
      const both = c.differ.filter((it) => mine.has(it.key));
      const r = await ui.ask('The MC-303 has changed', [
        `Since ${MEM.stamp(st.at)} the MC-303 holds other ${listText(c.differ.map((it) => ({ label: it.label })))} (made at the unit).`,
        both.length ? `You also changed ${listText(both.map((it) => ({ label: it.label })))} in the editor: reading them drops those changes.` : 'Your changes are elsewhere: reading these keeps them.',
        'Read them: the editor takes them, and you send again when ready. Keep the editor\'s: the Send puts the editor\'s back (what the MC-303 holds now is kept in the Branch Library first).',
      ], [['cancel', 'Cancel'], ['keep', 'Keep the editor\'s and send'], ['read', 'Read them']]);
      if (r === 'read') {
        for (const it of c.differ) MEM.takeItem(g, MEM.itemOf(it.key), c.unit);
        await MEM.saveCache(g, { inPlace: true }).catch(() => {});
        g.emit?.('groove-batch', { reload: true });
        busy(api, 0);
        return { sent: 0, cancelled: true, refreshed: c.differ.map((it) => it.label) };
      }
      if (r !== 'keep') { busy(api, 0); return { sent: 0, cancelled: true }; }
      // what the unit holds now (the copy's tables, the unit's patterns and songs) as a backup entry of its own; the
      // items it changed go back as the editor holds them
      const now = { ...MEM.copyMemory(st.base), songs: c.unit.songs, patterns: c.unit.patterns };
      await MEM.saveBackup(g, now, `MC-303 before Send ${MEM.stamp(Date.now())}`).catch(() => {});
      for (const it of c.differ) if (!mine.has(it.key)) items.push(MEM.itemOf(it.key));
      p = plan(now, items);
    }
  }
  const msgs = p.msgs;
  busy(api, 0);
  if (!msgs.length) {
    await ui.ask('Send to the MC-303', ['Nothing the MC-303 can take: erase the emptied songs or patterns at the MC-303.'], [['ok', 'OK']]);
    return { sent: 0, cancelled: true, notSent: p.cannot.map((it) => it.label) };
  }
  const ready = await ui.ask('Put the MC-303 in receive', RECEIVE_STEPS.map((t, i) => `${i + 1}. ${t}`).concat(['Then press Send here.']), [['cancel', 'Cancel'], ['send', 'Send']]);
  if (ready !== 'send') return { sent: 0, cancelled: true };
  // only these messages while the unit receives: no request (a request would show rEC inG and hide an rEC Err)
  let left = msgs.reduce((a, m) => a + gapOf(m), 0);
  for (let i = 0; i < msgs.length; i++) {
    if (i % 16 === 0) progress(`Sending to the MC-303: ${i + 1}/${msgs.length} (${secText(Math.round(left / 1000))} left)`);
    api.send(msgs[i]);
    const ms = gapOf(msgs[i]);
    left -= ms;
    if (ms > 0) await sleep2(ms);
  }
  busy(api, 0);
  const later = await ui.ask('Sent', [
    'The MC-303 stores each record as it arrives (pads 1-16 light up to show it). Wait until its display shows rEC ▶ iuE again (about a minute), then press EXIT on it and Read back here.',
    'rEC Err instead: something did not arrive whole. Press EXIT and Read back: what did not land stays in the list, to send again.',
  ], whole ? [['later', 'Later'], ['read', 'Read back (about 6 min)']] : [['read', 'Read back']]);
  if (later === 'later') return { sent: msgs.length, differ: null };
  const want = msgs.map((m) => hex(Array.from(m)));
  let gotMsgs;
  if (whole) {
    // the read back is the new copy; a change that did not land stays in the list (keep)
    const back = await readMemory(api, { keep: true });
    gotMsgs = SQ.memoryMsgs(back, dev);
  } else {
    const sent = MEM.copyMemory(MEM.currentMemory(g));
    gotMsgs = [];
    let k = 0;
    for (const it of items) {
      progress(`Reading back from the MC-303: ${it.label} (${++k}/${items.length})`);
      const unit = await readItem(api, it);
      MEM.takeBack(g, it, unit, sent);
      gotMsgs.push(...MEM.itemAll(unit, it, dev));
    }
    // the reads loaded pattern parts (a song's effects) into the sound module: put the editor's back
    const effects = items.some((it) => it.kind === 'song');
    seqState(g).unitRead = false; seqState(g).effectsRead = false;
    if (items.some((it) => it.kind !== 'table' || it.aa === SQ.VAR.aa)) await sendSoundModule(api, { effects });
    if (st.whole) await MEM.saveCache(g, { inPlace: true }).catch(() => {});
    g.emit?.('groove-batch', { reload: true });
  }
  const got = new Set(gotMsgs.map((m) => hex(Array.from(m))));
  const differ = want.filter((m) => !got.has(m)).length;
  busy(api, 0);
  return { sent: msgs.length, differ, notSent: p.cannot.map((it) => it.label) };
}
function browserUi() {
  return {
    ask: (title, lines, buttons) => dialog(title, h('div', lines.map((l) => h('p', l))), buttons.map(([value, label], i) => ({ label, value, primary: i === buttons.length - 1, danger: value === 'skip' || value === 'keep' }))),
  };
}
/** The changes not sent, in a dialog with Undo for each (the sequencer table pages' action). */
async function pendingDialog(api) {
  const g = api.g;
  const list = h('ul');
  const fill = () => {
    list.replaceChildren(...MEM.pendingItems(g).map((it) => h('li', `${it.label} (${it.detail}) `, h('button.btn.small.ghost', { onclick: () => { it.undo(); g.emit?.('groove-batch', { reload: true }); fill(); } }, 'Undo'))));
    if (!list.children.length) list.append(h('li.muted', 'No changes to send.'));
  };
  fill();
  await dialog('Changes not sent', h('div', h('p.small.muted', copyText(g)), list), [{ label: 'Close', value: 'close', primary: true }]);
}
/** "Copy of the MC-303 read 2026-12-10 18:40 (2 h ago)" or what to do when there is none. */
function copyText(g) {
  const st = seqState(g);
  if (!st.base) return 'The editor holds no copy of the MC-303\'s sequencer memory yet: Get all reads it (about 6 minutes).';
  if (!st.whole) return 'The editor holds the patterns, songs and sets read one at a time; Get all reads the whole memory (about 6 minutes).';
  return `Copy of the MC-303 read ${MEM.stamp(st.at)} (${MEM.ageText(st.at)}), kept in the Branch Library.`;
}

// The sequencer tables as editor objects: read from the unit, edited here, sent with everything else (guided).
const pad2 = (n) => String(n).padStart(2, '0');
// a Send's result in words (the toast of a table page, the groove bar's lines)
const sentText = (r) => (r.refreshed ? `Read from the MC-303: ${r.refreshed.join(', ')}. Send again when ready.`
  : r.cancelled ? (r.notSent?.length ? `Not sent: ${r.notSent.join(', ')} (empty in the editor: erase at the MC-303).` : null)
  : r.differ == null ? 'Sent; not read back yet (Get all reads it).'
  : r.differ ? `${r.differ} messages read back differ from what was sent; the changes that did not land are still in the list.` : 'Sent, and read back equal.');
const sendAction = (whole) => async (api) => {
  const r = await sendSequencer(api, { whole });
  api.g.emit?.('groove-batch', { reload: true });
  const t = sentText(r);
  if (t) api.toast(t, r.differ ? 'warn' : 'good');
};
const SEQ_SEND = { label: 'Send all changes (guided)', title: 'Send your changes to the MC-303 in its bulk receive: it stores what it is sent and keeps the rest. The editor guides you through it.', run: sendAction(false) };
const SEQ_SEND_WHOLE = { label: 'Send whole memory (guided)', title: 'Send every record of the editor\'s copy with your changes (about 3 minutes, then about 6 minutes to read it back): to put a whole memory back on the MC-303.', run: sendAction(true) };
const SEQ_PENDING = { label: 'Changes not sent…', title: 'The changes kept in the editor and not sent yet, each with Undo', run: (api) => pendingDialog(api) };
const SEQ_GETALL = { label: 'Get all', title: 'Read the MC-303\'s whole sequencer memory again (about 6 minutes): the editor\'s copy, kept in the Branch Library', run: async (api) => { await readMemory(api, { keep: true }); busy(api, 0); api.toast('Sequencer memory read', 'good', 1500); } };
// What each page is (its note's first sentence shows; the rest under More), as the MC-303's manual explains them.
const SEQ_INFO = {
  variations: ['Variations', '⧉', 'Variations L-01..Q-50: 300 slots, each a saved twist on a pattern: the pattern it plays plus which parts and rhythm groups are muted. Variation Write at the MC-303 (SHIFT + FUNC + pad 13) stores the pattern playing now, with its mutes, into one; choosing a variation plays its pattern with those mutes. A song step can be a variation.', SQ.variationParams, Array.from({ length: SQ.VAR.count }, (_, v) => ({ key: `v${v}`, label: `${'LMNOPQ'[Math.floor(v / 50)]}-${pad2((v % 50) + 1)}` })), 'Variation'],
  rpsSets: ['RPS sets', '▣', 'RPS (Realtime Phrase Sequencing) sets: each of the 30 sets gives the 16 keyboard pads a phrase each. A phrase is a preset RPS phrase (E-01..I-11) or one part of a pattern; while a pattern plays, pressing a pad (RPS SET on) plays its phrase in time with it. The Pads page shows the sets as pads.', SQ.rpsParams, Array.from({ length: SQ.RPS.sets }, (_, s) => ({ key: `s${s}`, label: `RPS set ${s + 1}` })), 'Set'],
  patternSets: ['Pattern sets', '▣', 'Pattern sets: 30 sets of 16 pads, each pad selecting a pattern, to switch patterns live by pad (PTN SET on). Each set also holds the arpeggiator settings used with it: style, motif, beat pattern, shuffle, accent and octave range. The Pads page shows the pads.', SQ.patternSetParams, Array.from({ length: SQ.PSET.sets }, (_, s) => ({ key: `s${s}`, label: `Pattern set ${s + 1}` })), 'Set'],
  songSetups: ['Song setup', '≣', 'Each song\'s tempo and effects (Song Setup Write on the unit). The Song page edits its patterns.', SQ.songSetupParams, Array.from({ length: SQ.SSET.count }, (_, n) => ({ key: `s${n}`, label: `Song ${n + 1}` })), 'Song'],
  patternSetups: ['Pattern setup', '▤', 'Each user pattern\'s tempo, mutes and part settings (Pattern Setup Write on the unit): tone, level, pan, effect levels and the realtime modify knobs.', SQ.patternSetupParams, Array.from({ length: SQ.PSU.count }, (_, n) => ({ key: `u${n}`, label: `U-${pad2(n + 1)}` })), 'Pattern'],
};
const SEQ_OBJECTS = TABLES.map(([key, aa, init]) => {
  const [page, icon, note, params, sections, sectionLabel] = SEQ_INFO[key];
  return {
    key, page, icon, label: page, size: init().length, init, notLive: true, cols: 4,
    fetch: (api) => readTable(api, aa, init), params: params(), sections, sectionLabel,
    note: (_ctx, g) => `${note} ${g ? `${copyText(g)} ` : ''}Reading is free; the MC-303 takes changes only in its bulk receive (Send all changes, guided).`,
    actions: [SEQ_GETALL, SEQ_PENDING, SEQ_SEND, SEQ_SEND_WHOLE],
    toSyx: (d, ctx) => SQ.tableToMsgs(aa, d, ctx.deviceId).flat(),
    fromSyx: (msgs) => (SQ.dt1s(msgs, aa).length ? SQ.tableFromMsgs(aa, msgs, init()) : null),
    ...seqTableTranslators(key, page, init),
  };
});

/** After a complete dump: the sound module as the dump read it first (the sequencer requests changed it). */
async function afterFullDump(api) {
  // the drum maps as read (the OS's order from 49 m2 00) are stored in the order the OS takes, so the dump can be sent
  // back: the same values, the arrays at the addresses the receiver reads them from (roland-mc303-sm.js, the 49 bulk)
  for (const r of api.results) {
    const m = r.step?.drumMap ?? REQUESTS.find((q) => q.label === r.label)?.drumMap;
    if (m == null || !r.messages?.length) continue;
    const nib = new Map();
    for (const msg of r.messages) {
      const p = parseDt1(msg, MODEL);
      if (!p?.ok || p.addr[1] !== 0x49) continue;
      const a = addrToInt(p.addr) - addrToInt([0, 0x49, (m << 4) | (2 * SM.BULK49_READ.k), 0]);
      p.data.forEach((x, i) => nib.set(a + i, x));
    }
    const raw = Uint8Array.from({ length: SM.BULK49_READ.size }, (_, i) => nib.get(i) ?? 0);
    const d = SM.drumsFromBulk49(raw, m, drumsInit());
    const dev = parseDt1(r.messages[0], MODEL)?.dev ?? r.messages[0][2];
    r.messages = drumMessages(d, dev, [m]).map((x) => Uint8Array.from(x));
    r.count = r.messages.length;
  }
  // the sound module as the dump read it first (the sequencer requests changed it)
  const first = api.results.find((r) => r.label === REQUESTS[0].label);
  const msgs = (first?.messages ?? []).filter((m) => parseDt1(m, MODEL)?.ok);
  for (const m of msgs) { api.send(m); await sleep(45); }
  // the sequencer as the dump read it: the editor's new copy (the changes not sent stay on top), kept in the library
  const seq = api.results.filter((r) => SEQ_REQUESTS.some((q) => q.label === r.label));
  if (api.g && seq.length === SEQ_REQUESTS.length && seq.every((r) => r.count || r.step?.silentOk || SEQ_REQUESTS.find((q) => q.label === r.label)?.silentOk)) {
    MEM.setBase(api.g, SQ.memoryFromMsgs(seq.flatMap((r) => r.messages)), { at: Date.now(), keep: true });
    await MEM.saveCache(api.g).catch(() => {});
    api.g.emit?.('groove-batch', { reload: true });
  }
}

/** def.restore: the newest copy of the sequencer memory in the Branch Library, as the editor's copy. */
async function restoreCopy(g) {
  const st = seqState(g);
  if (!st.dataRom) { st.dataRom = await romFromLibrary(g).catch(() => null); st.presets = new Map(); }
  const c = await MEM.loadCache(g);
  if (c) MEM.setBase(g, c.mem, { at: c.at, keep: false, entryId: c.id });
  if (c || st.dataRom) g.emit?.('groove-batch', { reload: true });
}

// The changes kept in the editor (def.groove.batch, groove-common.js)
const BATCH = {
  pending: (api) => MEM.pendingItems(api.g),
  send: async (api) => {
    const t = sentText(await sendSequencer(api));
    return t ? [t] : null;
  },
  refresh: (api) => readMemory(api, { keep: true }),
  age: (api) => { const st = seqState(api.g); return st.base && st.whole ? { text: `Copy read ${MEM.stamp(st.at)} (${MEM.ageText(st.at)})`, title: `The MC-303's sequencer memory as the editor read it, kept in the Branch Library (${MEM.CACHE_NAME} ${MEM.stamp(st.at)}). The MC-303 sends nothing when its panel is used: Send checks its user patterns and songs first.` } : null; },
  empty: (api) => { const st = seqState(api.g); return !st.base ? 'No copy of the MC-303\'s sequencer memory yet: Get all reads it (about 6 minutes).' : !st.whole ? 'Parts read one at a time; Get all reads the whole memory.' : null; },
  refreshLabel: 'Get all', refreshTitle: 'Read the MC-303\'s own sequencer memory again (about 6 minutes): user patterns, songs, variations L-Q, RPS and pattern sets, song and pattern setups; kept in the Branch Library. Preset patterns are never read from the MC-303 (they come from the data ROM file); while it sends its variations it loads each one\'s pattern, which its display may show.',
  sendLabel: 'Send all…', note: 'Send every change: the MC-303 takes them in its bulk receive (guided; only the changed records are sent, the rest stays).',
};
/** A pad set from a table (RPS sets: the part too). */
const padsOf = (d, set, rps) => ({ pads: Array.from({ length: 16 }, (_, p) => { const sz = rps ? SQ.RPS.size : SQ.PSET.size; const o = (set * 16 + p) * sz; return { target: SQ.refValue(d[o], (d[o + 1] << 12) | (d[o + 2] << 8) | (d[o + 3] << 4) | d[o + 4]), ...(rps ? { part: d[o + 5] } : {}) }; }) });
/** A pad set into a table. */
function padsInto(d, set, data, rps) {
  const sz = rps ? SQ.RPS.size : SQ.PSET.size;
  data.pads.forEach((p, k) => { const o = (set * 16 + k) * sz; const r = SQ.refOf(p.target); d[o] = r.kind; d.set([12, 8, 4, 0].map((x) => (r.n >> x) & 15), o + 1); if (rps) d[o + 5] = p.part; });
  return d;
}
/**
 * A pattern with a variation's mutes (word A: part mute, set = muted; word B's low byte: the rhythm groups, set =
 * plays): muted parts marked, the rhythm part's notes of a muted group (the Rhythm Set List's PART button) left out.
 */
export function withMutes(p, a, b, name) {
  const parts = p.parts.map((x) => ({ ...x, mute: MUTE_BIT[x.key] != null ? !!((a >> MUTE_BIT[x.key]) & 1) : x.mute }));
  const r = parts.find((x) => x.key === 'R');
  const map = new Map((RHYTHM_MAPS[(r?.kit ?? 1) - 1] ?? []).map((m) => [m.note, SQ.RHYTHM_GROUPS.indexOf(m.mute)]));
  const events = p.events.filter((e) => { if (e.part !== 'R' || e.note === undefined || e.ctl !== undefined) return true; const grp = map.get(e.note); return grp == null || grp < 0 || !!((b >> grp) & 1); });
  return { ...p, name: name ?? p.name, parts, events };
}
/**
 * The pattern a reference plays (a song step, a pad): a user pattern from the editor's copy (else read from the unit),
 * a preset pattern or phrase from the data ROM (asked for once), a variation as its pattern with its mutes.
 */
async function refPattern(api, v, depth = 0) {
  const g = api.g;
  const { kind, n } = SQ.refOf(v);
  if (kind === SQ.KIND.USER && n < SQ.USER.count) {
    const bytes = MEM.hasCopy(g) ? MEM.currentMemory(g).patterns[n] : await readUserPattern(api, n);
    const p = userPattern(setupTable(g), bytes, n);
    // its named kit (row 56e): the song plays the step with it
    const k = await kitFor(g, `pat:${n}`).catch(() => null);
    return k ? { ...p, drumKit: { id: k.id, name: k.name, bytes: k.bytes } } : p;
  }
  if (kind === SQ.KIND.PRESET && n < PRESET_PATTERNS.length) return presetPattern(await dataRom(api), n);
  if (kind === SQ.KIND.PHRASE && n < PHRASES.length) return presetPhrase(await dataRom(api), n);
  if (kind === SQ.KIND.VARIATION && n < SQ.VAR.count && depth === 0) {
    const t = await variationRecord(api, n);
    const base = await refPattern(api, SQ.refValue(t[0], word(t, 1)), 1);
    return base ? withMutes(base, word(t, 5), word(t, 9), SQ.refLabel(kind, n)) : null;
  }
  return null;
}
/** Variation n's 13 bytes: from the editor's copy when it holds the whole table, else read from the unit. */
async function variationRecord(api, n) {
  const g = api.g, st = seqState(g);
  const at = (d) => d.subarray(n * SQ.VAR.size, (n + 1) * SQ.VAR.size);
  if ((st.base && st.whole) || g.loadedKeys?.has('variations')) return at(tableNow(g, SQ.VAR.aa));
  st.unitRead = true; // the unit loads the variation's pattern into its sound module while it sends it
  const msgs = await SQ.readAll(g.client, api.ctx.deviceId, SQ.VAR.aa, { addr: [SQ.VAR.aa, n >> 7, n & 127, 0], size: [0, 0, 0, SQ.VAR.size], expect: 1 });
  if (!msgs.length) throw new Error(`No reply from the MC-303 for variation ${SQ.refLabel(SQ.KIND.VARIATION, n)}.`);
  return at(SQ.tableFromMsgs(SQ.VAR.aa, msgs, tableNow(g, SQ.VAR.aa)));
}
/** Song i's setup (tempo x 100 in four nibbles at 6; the effects at 0-5) as the editor holds it. */
const songSetupAt = (g, i) => tableNow(g, SQ.SSET.aa).subarray(i * SQ.SSET.size, (i + 1) * SQ.SSET.size);
/**
 * The song setup's effects as the sound module takes them (the song plays with them on the unit): the delay / reverb
 * and the flanger / chorus type (the macros 40 01 30 / 38, which set the rest), then their levels, the reverb time and
 * the chorus rate. The editor's own effect settings go back when it stops (afterwards the editor's copy is sent).
 */
export function songEffects(setup, dev = 0x10) {
  const at = (a, v) => dt1(MODEL, dev, [0x00, 0x40, 0x01, a], [v & 127]);
  return [at(0x30, setup[0]), at(0x33, setup[1]), at(0x34, setup[2]), at(0x38, setup[3]), at(0x3a, setup[4]), at(0x3d, setup[5])];
}
/** A song's steps (pattern values) equal to a list of references. */
const sameRefs = (steps, refs) => (steps ?? []).length === refs.length && refs.every((r, k) => steps[k].pattern === SQ.refValue(r.kind, r.n));
const songOf = (steps, i) => ({ name: `Song ${i + 1}`, loop: 0, steps: (steps ?? []).map((s) => ({ pattern: SQ.refValue(s.kind, s.n), repeats: 1, rest: s.rest })) });
function keepSong(g, i, song) {
  const st = seqState(g);
  if (!st.base) { st.base = MEM.emptyMemory(); st.whole = false; }
  st.songs[i] = song.steps.map((x) => ({ ...SQ.refOf(x.pattern), rest: x.rest ?? [0, 0, 0] }));
}

export default {
  unitSetup: [
    { name: 'Sync Mode', value: 'rEt (REMOTE)', where: 'Hold SHIFT, press pad 16, SELECT ▶ until 5y1 shows, turn VALUE to rEt, press EXIT', need: 'MC-303 plays: Play and Stop from here.', more: 'Sound Module mode sets it back to int.' },
    { name: 'Bulk Dump display', value: 'rEC ▶ iuE', where: 'Hold SHIFT and FUNC, press pad 16, then SELECT ▶', need: 'sending patterns and songs.', more: 'The editor shows these steps when it sends.' },
  ],
  coverage: 'Edits the MC-303\'s sound module (system and effects, the 16 parts with a MIDI channels page and a mixer, the two drum maps) and its sequencer: user patterns (drum grid, piano roll, event list, knob motion, MIDI files), songs, RPS and pattern sets, variations, song and pattern setups; the preset patterns and phrases from a copy of its data ROM (read only). The sequencer changes are sent in a guided bulk receive.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 45,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isMine,
  isRequest: (raw) => isMine(raw) && raw[5] === 0x11,
  simulate: () => mc303Simulator(),
  libraryItems,
  requests: REQUESTS,
  fullDump: [...REQUESTS, ...SEQ_REQUESTS],
  afterFullDump,
  restore: restoreCopy,
  // the data ROM copy the editor reads the presets from (kept in the Branch Library; never sent to the unit); the named
  // drum kits (row 56e, groove/kits.js: entries of kind 'drum-kit', each the kit's SysEx, i.e. a .syx file)
  files: [{
    kind: ROM_KIND, label: 'MC-303 data ROM', accept: '.bin,.rom,.ic8', ext: '.bin',
    identify: (bytes) => { const r = openDataRom(bytes); return { name: `MC-303 data ROM (IC 8) ${r.version}`.trim(), notes: ROM_NOTE }; },
    actions: [],
  }, {
    kind: KIT_KIND, label: 'Drum kit', accept: '.syx', ext: '.syx',
    identify: (bytes, fileName) => { const k = KIT.kitFromMessages(sysexMessages(bytes)); return k ? { name: k.name || String(fileName ?? 'Kit').replace(/\.[^.]+$/, ''), notes: KIT.kitInfo(k).title } : null; },
    rename: (bytes, name) => ({ bytes: KITS.rename(bytes, name), name: KIT.cleanName(name) || name }),
    actions: [
      { label: 'Send to MC-303', title: 'Send this kit\'s per-drum settings into the MC-303\'s drum map now (MAP1, the map part R plays; MAP2 when it was made there and a part uses MAP2). Temporary: the MC-303 loads its rhythm set\'s own map again when a pattern or rhythm set is chosen; nothing is stored on it.', run: async (api, e) => { const k = kitOfBytes(e.bytes); const m = k?.map === 1 && mapUser(api.g.objectData.parts ?? SM.partsDefaults(), 1) != null ? 1 : 0; api.toast(await applyKit(api, e.bytes, { map: m, why: 'apply' }), 'good', 2500); } },
      { label: 'To Head Library', title: 'Keep this kit in the Head Library too (sub-library "MC-303 drum kits")', run: async (api, e) => { const sub = await addKitToHead(api.g, { name: e.name, bytes: e.bytes }); api.toast(sub ? `Kept in the Head Library (${sub})` : 'The Head Library is not open.', sub ? 'good' : 'warn', 3000); } },
    ],
  }],
  // patch kinds the Head Library keeps as stored SysEx this editor sends (asked of main: sendto.js fitFor)
  dataKinds: [KIT_KIND],
  groove: {
    pages: ['pattern', 'song', 'pads', 'mixer'],
    ppq: PPQ,
    parts: PATTERN_PARTS,
    mixer: 'parts', // obj.multi's parts are in pattern order: R, 1-7, then the RPS parts
    // a read from the unit changes its sound module: put it back (not after a preset from the data ROM file or a
    // pattern from the editor's copy): its pattern parts, as a background job of the device (groove-common.js)
    afterRead: (api) => {
      const st = seqState(api.g);
      if (!st.unitRead) return null;
      const effects = !!st.effectsRead;
      st.unitRead = false; st.effectsRead = false;
      const back = soundModuleBack(api.g, api.ctx.deviceId, { after: 'read', effects });
      return back.parts.length || back.system.length ? (io) => sendBack(io, back, { from: performance.now() + 10, label: 'MC-303 pattern parts' }) : null;
    },
    // the put-back after the editor played (preview.putBack) or after a read (afterRead): a background job's words
    putBack: {
      title: 'Putting the MC-303 back',
      hold: 'The MC-303 is being put back after the editor played or read it (about 2 s): try again when it is done.',
      leave: 'The MC-303 is being put back after the editor played or read it (about 2 s). Leaving now stops that: its parts may keep the sounds the editor set until you open it again and play and stop a pattern, or switch it off and on.',
      done: (_t, ms) => `MC-303 put back (${(ms / 1000).toFixed(1)} s).`,
      stopped: 'The MC-303 was not fully put back: its parts may keep the sounds the editor set. Open it again and play and stop a pattern, or switch it off and on.',
    },
    // the drum grid's rows: the rhythm set the pattern's part R plays (its setup), else the one part R plays now
    kits: (kit, api) => kitMap(kit, api?.g?.objectData?.parts ?? null),
    patterns: {
      label: 'Pattern', banks: [['U', 'User'], ...ROM_BANKS.map((x) => [x.bank, x.label])],
      count: (b) => (b === 'U' ? SQ.USER.count : romBank(b).n),
      slotLabel: (b, i) => (b === 'U' ? `U-${String(i + 1).padStart(2, '0')}` : romLabel(b, i)),
      empty: (b, i) => (b === 'U' ? { ...userPattern(SQ.patternSetupsInit(), null, i) } : { ...userPattern(SQ.patternSetupsInit(), null, 0), name: romLabel(b, i) }),
      read: async (api, b, i, { auto = false } = {}) => {
        if (b !== 'U') {
          // a preset pattern or phrase: from the data ROM file (the unit sends none); auto: the slot was just chosen
          await dataRom(api, { auto });
          return presetSlot(api.g, b, i);
        }
        const bytes = await readUserPattern(api, i);
        return userPattern(setupTable(api.g), bytes, i);
      },
      writable: (b) => b === 'U',
      // the editor's copy (roland-mc303-memory.js): a user pattern opens from it at once, edits are kept in it; a preset
      // opens at once from the data ROM the editor holds (never from the unit)
      open: (api, b, i) => (b === 'U' ? openUserPattern(api.g, i) : presetSlot(api.g, b, i)),
      offline: (b) => b !== 'U',
      getTitle: (b) => (b === 'U' ? 'Read this pattern from the MC-303' : 'Open this preset again from the copy of the MC-303\'s data ROM. A preset opens by itself when chosen; the copy is asked for once, then kept in the Branch Library (the MC-303 does not send presets).'),
      keep: (api, b, i, p) => { if (b === 'U') keepUserPattern(api.g, i, p); },
      itemKey: (b, i) => (b === 'U' ? `pat:${i}` : null),
      // Send: the pattern kept in the editor's copy, then the guided Send of every change
      write: async (api, _b, i, p) => {
        keepUserPattern(api.g, i, p);
        const r = await sendSequencer(api);
        return r.cancelled ? ['Not sent.'] : r.differ ? [`${r.differ} messages read back differ from what was sent.`] : [];
      },
      limits: { grid: 1, length: PPQ * 4 * 32, velocity: [1, 127], maxGate: 0xffff },
      // a note's other byte (roland-mc303-pattern.js, byte 5): for an event list column of note fields
      noteFields: [{ key: 'offVel', label: 'Off vel.', min: 0, max: 127, default: NOTE_OFF_VEL, help: 'Note-off velocity: the MC-303 records it with each note from MIDI IN and keeps it; its own sounds ignore it.' }],
      note: (b) => (b === 'U' ? 'User patterns U-01..U-50. Send writes your changes in the MC-303\'s bulk receive (it keeps everything else): the editor guides you through it.' : romBank(b)?.phrase ? 'RPS phrases E-01..I-11 (one part each; they play at the current tempo), read from a copy of the MC-303\'s data ROM (IC 8) that you open once. Read only: save one as a MIDI file.' : 'Preset patterns A-01..C-33, read from a copy of the MC-303\'s data ROM (IC 8) that you open once: the MC-303 does not send them. Read only: save one as a MIDI file.'),
    },
    songs: {
      label: 'Song', count: SQ.SONG.count, slotLabel: (i) => `Song ${i + 1}`, maxSteps: SQ.SONG.maxSteps,
      read: async (api, i) => songOf(await readSong(api, i), i),
      open: (api, i) => (MEM.hasCopy(api.g) ? songOf(MEM.currentMemory(api.g).songs[i], i) : null),
      keep: (api, i, song) => keepSong(api.g, i, song),
      itemKey: (i) => `song:${i}`,
      write: async (api, i, song) => {
        keepSong(api.g, i, song);
        const r = await sendSequencer(api);
        if (r.cancelled) throw new Error('Not sent.');
      },
      patternChoices: () => SQ.refChoices(),
      // a song step's pattern (its length, its MIDI file, the editor playing it): user patterns as the editor holds
      // them, presets and phrases from the data ROM (asked for once), a variation as its pattern with its mutes
      pattern: (api, v) => refPattern(api, v),
      // the song plays at its song setup's tempo, with its effects (the patterns' own tempos are not used)
      tempo: (api, i) => word(songSetupAt(api.g, i), 6) / 100 || null,
      setTempo: (api, i, bpm) => { const t = tableNow(api.g, SQ.SSET.aa); setWord(t, i * SQ.SSET.size + 6, Math.round(Math.max(20, Math.min(240, bpm)) * 100)); storeTable(api, 'songSetups', t); },
      before: async (api, i) => { for (const m of songEffects(songSetupAt(api.g, i), api.ctx.deviceId)) { api.send(m); await sleep(45); } },
      note: 'A song plays its patterns in order, one each step (up to 999). All ten songs are the MC-303\'s own and can be written (Send, guided: the MC-303 takes it in its bulk receive). Songs 1-6 come with its factory demo songs: their steps are variations P-32..Q-50, which play preset patterns, whose notes the editor reads from the data ROM copy. Editor plays: the editor plays the song through the MC-303 at the song\'s tempo, with its effects (Song setup page).',
      // songs 1-6 as they come from the factory: said beside the steps (they can be replaced like any song)
      slotNote: (_api, i, song) => (SQ.FACTORY_SONGS[i] && sameRefs(song?.steps, SQ.FACTORY_SONGS[i]) ? { text: 'Factory demo song (writable)', title: 'The MC-303 wrote this demo song into its memory at the factory. It is a song like your own: Send can replace it. Its variations play preset patterns, whose notes come from the data ROM copy.' } : null),
    },
    pads: [
      {
        key: 'rps', label: 'RPS set', count: SQ.RPS.sets, padCount: SQ.RPS.pads, columns: 16,
        setLabel: (i) => `RPS set ${i + 1}`,
        read: async (api, set) => {
          seqState(api.g).unitRead = true;
          const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.RPS.aa, { addr: [SQ.RPS.aa, set, 0, 0], size: [0, 0, 0x0f, 5] });
          if (!msgs.length) throw noReply(`RPS set ${set + 1}`);
          const unit = MEM.emptyMemory();
          unit.tables[SQ.RPS.aa] = SQ.tableFromMsgs(SQ.RPS.aa, msgs, tableNow(api.g, SQ.RPS.aa));
          MEM.takeItem(api.g, ITEM(`rps:${set}`), unit);
          keepCopy(api.g);
          return padsOf(unit.tables[SQ.RPS.aa], set, true);
        },
        open: (api, set) => (MEM.hasCopy(api.g) ? padsOf(tableNow(api.g, SQ.RPS.aa), set, true) : null),
        keep: (api, set, data) => storeTable(api, 'rpsSets', padsInto(tableNow(api.g, SQ.RPS.aa), set, data, true)),
        itemKey: (set) => `rps:${set}`,
        write: async (api, set, data) => {
          storeTable(api, 'rpsSets', padsInto(tableNow(api.g, SQ.RPS.aa), set, data, true));
          const r = await sendSequencer(api);
          if (r.cancelled) throw new Error('Not sent.');
        },
        targets: () => SQ.refChoices(),
        targetLabel: 'Phrase of',
        options: [{ key: 'part', label: 'Part', options: [[1, 'P-R'], [2, 'P-1'], [3, 'P-2'], [4, 'P-3'], [5, 'P-4'], [6, 'P-5'], [7, 'P-6'], [8, 'P-7']] }],
        note: 'RPS (Realtime Phrase Sequencing): each of the 30 sets gives the 16 keyboard pads a phrase each: a preset RPS phrase (E-01..I-11) or one part of a pattern. While a pattern plays, pressing a pad (RPS SET on) plays its phrase in time. Send writes the set in the MC-303\'s bulk receive, guided.',
      },
      {
        key: 'pset', label: 'Pattern set', count: SQ.PSET.sets, padCount: SQ.PSET.pads, columns: 16,
        setLabel: (i) => `Pattern set ${i + 1}`,
        read: async (api, set) => {
          seqState(api.g).unitRead = true;
          const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.PSET.aa, { addr: [SQ.PSET.aa, set, 0, 0], size: [0, 0, 0x0f, 0x0a] });
          if (!msgs.length) throw noReply(`Pattern set ${set + 1}`);
          const unit = MEM.emptyMemory();
          unit.tables[SQ.PSET.aa] = SQ.tableFromMsgs(SQ.PSET.aa, msgs, tableNow(api.g, SQ.PSET.aa));
          MEM.takeItem(api.g, ITEM(`pset:${set}`), unit);
          keepCopy(api.g);
          return padsOf(unit.tables[SQ.PSET.aa], set, false);
        },
        open: (api, set) => (MEM.hasCopy(api.g) ? padsOf(tableNow(api.g, SQ.PSET.aa), set, false) : null),
        keep: (api, set, data) => storeTable(api, 'patternSets', padsInto(tableNow(api.g, SQ.PSET.aa), set, data, false)),
        itemKey: (set) => `pset:${set}`,
        write: async (api, set, data) => {
          storeTable(api, 'patternSets', padsInto(tableNow(api.g, SQ.PSET.aa), set, data, false));
          const r = await sendSequencer(api);
          if (r.cancelled) throw new Error('Not sent.');
        },
        targets: () => SQ.refChoices(),
        targetLabel: 'Pattern',
        note: 'Each pad selects a pattern (PTN SET on, then a keyboard pad): patterns switched live by pad. Each set also holds the arpeggiator settings used with it (style, motif, beat pattern, shuffle, accent, octave: Pattern sets page). Send writes the set in the MC-303\'s bulk receive, guided.',
      },
    ],
    transport: {
      tempo: { min: 20, max: 240, step: 0.01 },
      // Start / Continue checked 0.7 s later: a sequencer read answered means the MC-303 did not start (row 56h)
      start: () => transportSent('start', [0xfa]), stop: () => transportSent('stop', [0xfc]), cont: () => transportSent('cont', [0xfb]),
      // before Start goes: the editor's put-back done, the MC-303 in its Normal mode (row 56g)
      ready: (api) => unitReady(api),
      clock: 'send',
      clockLabel: 'Send MIDI clock (the MC-303 follows the editor\'s tempo; needs Sync Mode SLAVE)',
      clockNote: 'MIDI clock at the editor\'s tempo while the MC-303 plays. With Sync Mode SLAVE (5y1 5Lu) the MC-303 follows it and plays only while the clock comes. It still plays its own stored pattern or song, not the editor\'s. With REMOTE it ignores the clock and keeps its own tempo.',
      note: 'Editor plays: your pattern or song as edited (not sent yet too), played by the editor through the MC-303\'s sounds (Sound Module mode, which sets the MC-303\'s Sync Mode to INT and Sync Out to OFF). MC-303 plays: Start and Stop go to the MC-303\'s own sequencer, which plays the pattern or song selected on its panel, as stored in it. It takes them with Sync Mode REMOTE or SLAVE (a system setting with no MIDI address: set it at the unit).',
      // shown while "MC-303 plays" is chosen (row 56g: what it plays, that the editor cannot choose it, what it needs;
      // row 56i: Editor plays leaves Sync Mode INT)
      unitNote: 'The MC-303 plays the pattern or song selected on its own panel, as stored in it: the editor cannot select it over MIDI, and edits not sent are not heard. It needs Sync Mode REMOTE: hold SHIFT, press pad 16, SELECT ▶ to 5y1, turn VALUE to rEt, press EXIT. With INT (as it comes) it ignores Start and Stop; with SLAVE (5Lu) it plays only while "Send MIDI clock" is on. Editor plays uses Sound Module mode, which sets Sync Mode to INT and Sync Out to OFF: set 5y1 again after it. The editor checks after Play and says so when the MC-303 did not start.',
    },
    // the editor plays a pattern itself through the sound module (roland-mc303-preview.js)
    // Stop puts the unit back (a background job): what differs from the editor's copy after MODE SET 7F; a read's
    // put-back is then no longer due
    preview: mc303Preview({ back: (g, dev) => soundModuleBack(g, dev, { after: 'mode' }), done: (g) => { seqState(g).unitRead = false; seqState(g).effectsRead = false; } }),
    // the editor keeps the sequencer memory; one guided Send of the changed records (roland-mc303-memory.js)
    batch: BATCH,
    // named drum kits (row 56e): kept by name, attached to user patterns and songs, sent with them
    drumKits: KITS,
    // the realtime modify knobs a pattern records (FAh events: the knob number as the OS numbers the pattern
    // setup's bytes, F966A7)
    motion: {
      controls: [[3, 'Cutoff'], [4, 'Resonance'], [5, 'Envelope attack'], [6, 'Envelope decay'], [7, 'Envelope release'], [0, 'LFO rate'],
        [13, 'LFO pitch'], [14, 'LFO filter'], [15, 'LFO amp'], [16, 'LFO wave']].map(([k, label]) => ({ key: `knob${k}`, label, min: 0, max: 127 })),
    },
    // row 66 (groove-record.js): live recording (control changes as the MC-303 records them: 9Bh events), TR-REC for
    // the rhythm part, the tracker with step entry
    record: {
      live: { ctl: (part, b) => ((b[0] & 0xf0) === 0xb0 ? { ctl: b[1], value: b[2] } : null), note: 'Notes (velocity, length) and control changes go into the pattern, as the MC-303\'s own realtime recording keeps them. Pitch bend and aftertouch are left out.' },
      trRec: true,
      tracker: true,
    },
  },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System and effects', size: SM.SYS_SIZE, autoLoad: true,
      init: SM.systemDefaults, fetch: readSystem, params: sysParams, sendParam, cols: 3,
      nameField: { ...byteName({ at: SM.SYS_NAME.offset, length: 16 }), chars: charRange(32, 126), help: 'The sound module name the MC-303 keeps (40 01 00, not shown on its display).', send: (d, ctx) => dt1(MODEL, ctx.deviceId, SM.SYS_NAME.addr, Array.from(d.subarray(8, 24))) },
      // row 56i: Sound Module mode resets two of the MC-303's own settings (roland-mc303-preview.js)
      groupInfo: { 'Voice reserve': { note: 'Voices kept for each part; the sum is at most 28.' }, System: { note: `Mode: ${SM_RESETS}. For MC-303 plays afterwards, at the unit: ${SYNC_BOTH_KEYS}.` } },
      note: 'Read when the MC-303 connects, one parameter at a time. The Mode switches the MC-303 between the groovebox and a 16-part sound module.',
      sendAll: { label: 'Send to MC-303', build: (d, ctx) => systemMessages(d, ctx.deviceId) },
      toSyx: (d, ctx) => systemMessages(d, ctx.deviceId).flat(),
      fromSyx: fromSyxSystem,
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: SM.PARTS_SIZE, autoLoad: true,
      init: SM.partsDefaults, fetch: readParts, params: partParams, sendParam, cols: 3,
      sections: SM.BLOCK_ORDER.map((b) => ({ key: `b${b.toString(16)}`, label: SM.blockLabel(b) })), sectionLabel: 'Part',
      toCommon: (d) => TR.partsToCommon(d),
      fromCommon: (c, base) => TR.partsFromCommon(c, base),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `b${SM.BLOCK_ORDER[i].toString(16)}`,
        partLabel: (i) => SM.blockLabel(SM.BLOCK_ORDER[i]),
        columns: [
          { label: 'Channel', params: ['Rx. channel'], role: 'channel' },
          { label: 'Tone', params: ['Tone'], role: 'patch' },
          { label: 'Level', params: ['Part level'], role: 'level' },
          { label: 'Pan', params: ['Part panpot'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb send level'], role: 'send' },
          { label: 'Chorus', params: ['Chorus send level'], role: 'send' },
          { label: 'Key shift', params: ['Pitch key shift'], role: 'keyShift' },
          { label: 'Rhythm', params: ['Use for rhythm part'] },
        ],
        drumPart: (i, d) => readParam(d, partParams.find((p) => p.block === SM.BLOCK_ORDER[i] && p.a === 0x15)) > 0,
        note: 'Normal mode: parts R and 1-7 play the patterns, the RPS parts the phrase pads. Each change goes to the MC-303 at once; selecting a pattern on the unit loads that pattern\'s part settings.',
      },
      note: 'The sound module\'s 16 parts as the MC-303 plays them now. Selecting a pattern on the unit (or reading its sequencer) loads that pattern\'s part settings.',
      sendAll: { label: 'Send to MC-303', build: (d, ctx) => partsMessages(d, ctx.deviceId) },
      toSyx: (d, ctx) => partsMessages(d, ctx.deviceId).flat(),
      fromSyx: fromSyxParts,
    },
    {
      key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setup', size: SM.DRUMS_SIZE,
      init: drumsInit, fetch: (api) => readDrums(api), params: DRUM_PARAM_LIST, sendParam, cols: 4,
      // the drum map as one table (views/kit.js): a row per instrument of the rhythm set loaded now
      kit: DRUM_KIT,
      toCommon: (d) => drumsToCommon(d, 0),
      fromCommon: (c, base) => drumsFromCommon(c, base, 0),
      note: 'The drum kit the MC-303 plays now, a row per instrument of the rhythm set: pitch, level, pan, reverb and chorus sends, assign (choke) group, and whether it takes note on / off. MAP1 is the kit of part R; MAP2 the kit of a part set to Use for rhythm part MAP2 (in practice in Sound Module mode). Reset to the rhythm set loads the set\'s own values again.',
      sendAll: { label: 'Send to MC-303', build: (d, ctx) => drumMessages(d, ctx.deviceId) },
      toSyx: (d, ctx) => drumMessages(d, ctx.deviceId).flat(),
      fromSyx: fromSyxDrums,
    },
    ...SEQ_OBJECTS,
  ],
};

export const _test = { unitReady, checkStarted, transportSent, NOT_STARTED, BACK_FROM_SM, STARTED_READ, KITS, applyKit, drumMapsBack, kitStatus, kitMaps, kitDefaults, mapUser, smChannel, DRUM_KIT, soundModuleBack, SYSTEM_AFTER_MODE, sendSoundModule, refPattern, withMutes, songEffects, romFromLibrary, presetSlot, ROM_KIND, restoreCopy, keepUserPattern, openUserPattern, BATCH, sendSequencer, userPattern, presetPattern, presetPhrase, dataRom, seqState, readUserPattern, readSong, readMemory, SEQ_OBJECTS, kitMap, SEQ_REQUESTS, afterFullDump, sysParams, partParams, partsMessages, systemMessages, drumMessages, libraryItems, readParts, readSystem, readDrums, fromSyxParts, fromSyxSystem, fromSyxDrums, checksum };
