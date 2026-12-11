// Roland MC-303 Groovebox (OS 1.03): queue row 56. The sound module section (system and effects, the 16 parts with
// their MIDI channels page and mixer, the two drum maps) read and written over SysEx (model 00 03, device 10h); the
// sequencer section (user patterns, songs, RPS and pattern sets, variations, song and pattern setups: roland-mc303-
// seq.js) read freely and written as one guided bulk send (sendSequencer); the groove pages (Pattern, Song, Pads,
// Mixer) over def.groove; the preset patterns A-01..C-33 from a copy of the unit's data ROM the user opens
// (roland-mc303-rom.js). docs/devices/roland-mc303.md.
//
// Row 56a: the editor keeps the sequencer memory it read (roland-mc303-memory.js: a dated Branch Library entry, opened
// again when the editor opens), edits batch up in that copy with a list of what changed, one guided Send sends them
// all (after a quick check of the unit's user patterns and songs), and the editor plays a pattern itself through the
// sound module (roland-mc303-preview.js, the generic groove/player.js).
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
import { mc303Preview } from './roland-mc303-preview.js';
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
function partsMessages(d, dev) {
  const out = [];
  for (let b = 0; b < 16; b++) {
    const img = SM.partToBulk(d.subarray(b * 256, b * 256 + 256));
    const nib = [];
    for (const x of img) nib.push(x >> 4, x & 15);
    const addr = SM.bulk48PartAddr(SM.bulkIndexOf(b));
    out.push(dt1(MODEL, dev, addr, nib.slice(0, 128)), dt1(MODEL, dev, intToAddr(addrToInt(addr) + 128), nib.slice(128)));
  }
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

/** Put the sound module back as the editor holds it (after a sequencer read changed it). */
async function sendSoundModule(api) {
  const dev = api.ctx.deviceId;
  const msgs = [];
  if (api.g.loadedKeys?.has('system')) msgs.push(...systemMessages(api.g.objectData.system, dev).filter((m) => m[8] === 0x01));
  if (api.g.loadedKeys?.has('parts')) msgs.push(...partsMessages(api.g.objectData.parts, dev));
  for (const m of msgs) { api.send(m); await sleep(45); }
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

/** Split a dump into its objects (Branch Library). */
function libraryItems(msgs) {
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

// ------------------------------------------------------------------ the sequencer (roland-mc303-seq.js)
// The editor keeps the unit's sequencer memory (roland-mc303-memory.js: the base as read, the edits in the table
// objects and overrides, the changes not sent); the table objects (Variations, RPS sets, Pattern sets, Song setup,
// Pattern setup) are its tables, the Pattern and Song pages edit its user patterns and songs. Writing goes through
// sendSequencer: the whole memory, guided.
const { TABLES, seqState } = MEM;
const ITEM = (key) => MEM.itemOf(key);
/** After one item or table was read again: the library's copy follows (in place) when the editor holds it whole. */
const keepCopy = (g) => (seqState(g).whole ? MEM.saveCache(g, { inPlace: true }).catch(() => {}) : null);

/** Read one table from the unit into its object (variations and pattern setups load part settings: put them back). */
async function readTable(api, aa, init) {
  const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, aa, { quiet: 700, timeout: 4000 });
  if (!msgs.length) throw new Error('No reply from the MC-303.');
  if (aa === SQ.VAR.aa || aa === SQ.PSU.aa) await sendSoundModule(api);
  const d = SQ.tableFromMsgs(aa, msgs, init());
  MEM.takeTable(api.g, aa, d);
  keepCopy(api.g);
  api.g.emit?.('groove-batch', { reload: true });
  return d;
}
/** One song's steps from the unit (an empty song sends nothing): the editor's copy takes them. */
async function readSong(api, n) {
  const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.SONG.aa, { addr: [SQ.SONG.aa, n, 0, 0], size: [0, 0, 0x3e, 7] });
  const steps = SQ.songFromMsgs(msgs, n);
  const unit = MEM.emptyMemory();
  unit.songs[n] = steps;
  unit.tables[SQ.SSET.aa] = MEM.currentMemory(api.g).tables[SQ.SSET.aa];
  MEM.takeItem(api.g, ITEM(`song:${n}`), unit);
  keepCopy(api.g);
  return steps;
}
/** One user pattern from the unit (its setup and its data): the editor's copy takes it. */
async function readUserPattern(api, n) {
  const g = api.g, dev = api.ctx.deviceId;
  const setup = await SQ.readAll(g.client, dev, SQ.PSU.aa, { addr: [SQ.PSU.aa, n, 0, 0], size: [0, 0, 0x47, 0x14] });
  const data = await SQ.readAll(g.client, dev, SQ.USER.aa, { addr: [SQ.USER.aa + n, 0, 0, 0], size: [0, 0x7f, 0x7f, 0x7f], quiet: 900 });
  const unit = MEM.emptyMemory();
  unit.tables[SQ.PSU.aa] = SQ.tableFromMsgs(SQ.PSU.aa, setup, setupTable(g));
  unit.patterns[n] = SQ.userPatternBytes(data, n);
  MEM.takeItem(g, ITEM(`pat:${n}`), unit);
  keepCopy(g);
  return unit.patterns[n];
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
/** The data ROM the user opened in this session (asked for the first time a preset is read). */
async function dataRom(api) {
  const st = seqState(api.g);
  if (st.dataRom) return st.dataRom;
  const ok = await (api.confirm ?? confirmDialog)('Preset patterns', 'The preset patterns are in the MC-303\'s data ROM (IC 8). Open a copy of it (512 KB, it begins with "RolandMC-303N"): the editor reads the presets from it and keeps it for this session.', 'Open the data ROM');
  if (!ok) throw new Error('No data ROM opened.');
  const [f] = await (api.pickFiles ?? pickFiles)('.bin,.rom,.ic8', false);
  if (!f) throw new Error('No data ROM opened.');
  st.dataRom = openDataRom(new Uint8Array(await f.arrayBuffer()));
  return st.dataRom;
}

/** A table as the editor holds it now (the table object, else the copy's). */
const tableNow = (g, aa) => Uint8Array.from(MEM.currentMemory(g).tables[aa]);
const storeTable = (api, key, d) => { api.g.setObjectData?.(key, d); if (!api.g.setObjectData) { api.g.objectData[key] = d; api.g.loadedKeys?.add?.(key); } };

/**
 * Read the whole sequencer memory (every table, song and user pattern: about 20 s) as the editor's new copy, kept in
 * the Branch Library; keep: the changes not sent stay on top. Returns the memory read.
 */
async function readMemory(api, { keep = true } = {}) {
  const g = api.g, dev = api.ctx.deviceId;
  const msgs = [];
  for (const aa of SQ.SEND_ORDER) {
    api.setBusy?.(1, `Reading the sequencer: ${['Variations', 'RPS sets', 'Pattern sets', 'Song setup', 'Pattern setup', 'Songs', 'User patterns'][SQ.SEND_ORDER.indexOf(aa)]}`);
    msgs.push(...(await SQ.readAll(g.client, dev, aa, { quiet: aa === SQ.USER.aa ? 1500 : 700, timeout: 4000 })));
  }
  await sendSoundModule(api);
  if (!msgs.length) throw new Error('No reply from the MC-303.');
  const mem = SQ.memoryFromMsgs(msgs);
  MEM.setBase(g, mem, { at: Date.now(), keep });
  await MEM.saveCache(g).catch((err) => g.error?.(err, 'Keeping the sequencer memory in the Branch Library'));
  g.emit?.('groove-batch', { reload: true });
  return mem;
}

const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
// The steps on the unit (owner's manual p.79), each as the MC-303 shows them.
const RECEIVE_STEPS = [
  'Stop the pattern or song if one plays.',
  'Hold SHIFT and FUNC and press keyboard pad 16: the Bulk Dump display.',
  'Press SELECT ▶: the display shows rEC ▶ iuE (waiting for a bulk dump).',
];
const listText = (items, max = 8) => `${items.slice(0, max).map((it) => (it.detail ? `${it.label} (${it.detail})` : it.label)).join(', ')}${items.length > max ? ` and ${items.length - max} more` : ''}`;

/**
 * The guided Send of every change: the whole sequencer memory (variations, RPS and pattern sets, song setups, pattern
 * setups, songs, user patterns: the editor's copy with the changes). The MC-303 takes them only while it waits for a
 * bulk dump, and entering that erases all its user patterns and songs, so: say what changed, check that the unit
 * still holds the user patterns and songs of the copy (the panel may have changed them; a few seconds) or read the
 * whole memory when the editor holds no copy, tell the user what to press, send every message 45 ms apart, read back
 * (the new copy) and compare. ui: { ask(title, lines, buttons) -> value, progress(text) } (the browser's dialogs by
 * default; the tests script it). Returns { sent, differ, cancelled, refreshed }.
 */
export async function sendSequencer(api, { ui = browserUi(), gap = 45 } = {}) {
  const g = api.g, st = seqState(g);
  const progress = (t) => (ui.progress ? ui.progress(t) : api.setBusy?.(1, t));
  const pending = MEM.pendingItems(g);
  const whole = !!(st.base && st.whole);
  const secs = whole ? MEM.checkSeconds(st.base) : null;
  const go = await ui.ask('Send to the MC-303', [
    pending.length ? `${pending.length} change${pending.length === 1 ? '' : 's'}: ${listText(pending)}.` : 'No changes: the editor sends the memory as it holds it.',
    'The MC-303 takes patterns, songs and sets only as one bulk dump: it first erases ALL its user patterns and songs, then loads everything the editor sends (its whole sequencer memory with your changes). Storing it then takes the MC-303 several minutes.',
    whole
      ? `The editor's copy was read ${MEM.stamp(st.at)} (Branch Library: ${MEM.CACHE_NAME} ${MEM.stamp(st.at)}). Check first that the MC-303 still holds its user patterns and songs (about ${secs} s)?`
      : 'The editor first reads the MC-303\'s whole sequencer memory (about 20 s): it is sent back with your changes, and kept in the Branch Library.',
  ], whole ? [['cancel', 'Cancel'], ['skip', 'Send without checking'], ['check', 'Check, then send']] : [['cancel', 'Cancel'], ['read', 'Read, then send']]);
  if (!go || go === 'cancel') return { sent: 0, cancelled: true };
  if (!whole) {
    progress('Reading the MC-303\'s sequencer memory (it is replaced on Send)');
    await readMemory(api, { keep: true });
  } else if (go === 'check') {
    progress(`Checking the MC-303's user patterns and songs (about ${secs} s)`);
    const c = await MEM.quickCheck(api);
    if (c.differ.length) {
      const mine = new Set(pending.map((it) => it.key));
      const both = c.differ.filter((it) => mine.has(it.key));
      const r = await ui.ask('The MC-303 has changed', [
        `Since ${MEM.stamp(st.at)} the MC-303 holds other ${listText(c.differ.map((it) => ({ label: it.label })))} (made at the unit).`,
        both.length ? `You also changed ${listText(both.map((it) => ({ label: it.label })))} in the editor: reading them drops those changes.` : 'Your changes are elsewhere: reading these keeps them.',
        'Read them: the editor takes them, and you send again when ready. Keep the editor\'s: the Send replaces them (what the MC-303 holds now is kept in the Branch Library first).',
      ], [['cancel', 'Cancel'], ['keep', 'Keep the editor\'s and send'], ['read', 'Read them']]);
      if (r === 'read') {
        for (const it of c.differ) MEM.takeItem(g, MEM.itemOf(it.key), c.unit);
        await MEM.saveCache(g, { inPlace: true }).catch(() => {});
        g.emit?.('groove-batch', { reload: true });
        api.setBusy?.(0);
        return { sent: 0, cancelled: true, refreshed: c.differ.map((it) => it.label) };
      }
      if (r !== 'keep') { api.setBusy?.(0); return { sent: 0, cancelled: true }; }
      // what the unit holds now (the copy's tables, the unit's patterns and songs) as a backup entry of its own
      await MEM.saveBackup(g, { ...MEM.copyMemory(st.base), songs: c.unit.songs, patterns: c.unit.patterns }, `MC-303 before Send ${MEM.stamp(Date.now())}`).catch(() => {});
    }
  }
  const mem = MEM.copyMemory(MEM.currentMemory(g));
  const msgs = SQ.memoryMsgs(mem, api.ctx.deviceId);
  api.setBusy?.(0);
  const ready = await ui.ask('Put the MC-303 in receive', RECEIVE_STEPS.map((t, i) => `${i + 1}. ${t}`).concat(['Then press Send here.']), [['cancel', 'Cancel'], ['send', 'Send']]);
  if (ready !== 'send') return { sent: 0, cancelled: true };
  for (let i = 0; i < msgs.length; i++) {
    if (i % 32 === 0) progress(`Sending to the MC-303: ${i + 1}/${msgs.length}`);
    api.send(msgs[i]);
    await sleep2(gap);
  }
  api.setBusy?.(0);
  await ui.ask('Sent', [
    'The MC-303 now stores what it received. This takes several minutes: pads 1-16 light up one by one to show its progress. Do not touch it meanwhile.',
    'When the display shows rEC ▶ iuE again, press EXIT on the MC-303, then Read back here to check.',
  ], [['read', 'Read back']]);
  // the read back is the new copy; a change that did not land stays in the list (keep)
  const back = await readMemory(api, { keep: true });
  const want = msgs.map((m) => hex(Array.from(m)));
  const got = new Set(SQ.memoryMsgs(back, api.ctx.deviceId).map((m) => hex(Array.from(m))));
  const differ = want.filter((m) => !got.has(m)).length;
  api.setBusy?.(0);
  return { sent: msgs.length, differ, mem: back };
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
  if (!st.base) return 'The editor holds no copy of the MC-303\'s sequencer memory yet: Get all reads it (about 20 s).';
  if (!st.whole) return 'The editor holds the patterns, songs and sets read one at a time; Get all reads the whole memory (about 20 s).';
  return `Copy of the MC-303 read ${MEM.stamp(st.at)} (${MEM.ageText(st.at)}), kept in the Branch Library.`;
}

// The sequencer tables as editor objects: read from the unit, edited here, sent with everything else (guided).
const pad2 = (n) => String(n).padStart(2, '0');
const SEQ_SEND = { label: 'Send all changes (guided)', title: 'Write the whole sequencer memory with your changes to the MC-303: it takes it only as one bulk dump, which first erases its user patterns and songs. The editor guides you through it.', run: async (api) => { const r = await sendSequencer(api); api.g.emit?.('groove-batch', { reload: true }); if (!r.cancelled) api.toast(r.differ ? `${r.differ} messages read back differ` : 'Sent and read back', r.differ ? 'warn' : 'good'); } };
const SEQ_PENDING = { label: 'Changes not sent…', title: 'The changes kept in the editor and not sent yet, each with Undo', run: (api) => pendingDialog(api) };
const SEQ_GETALL = { label: 'Get all', title: 'Read the MC-303\'s whole sequencer memory again (about 20 s): the editor\'s copy, kept in the Branch Library', run: async (api) => { await readMemory(api, { keep: true }); api.setBusy?.(0); api.toast('Sequencer memory read', 'good', 1500); } };
const SEQ_INFO = {
  variations: ['Variations', '⧉', 'Variation patterns L-01..Q-50: a pattern with its own part and rhythm mutes (made on the unit with Variation Write).', SQ.variationParams, Array.from({ length: SQ.VAR.count }, (_, v) => ({ key: `v${v}`, label: `${'LMNOPQ'[Math.floor(v / 50)]}-${pad2((v % 50) + 1)}` })), 'Variation'],
  rpsSets: ['RPS sets', '▣', 'The 30 RPS sets: the phrase each keyboard pad plays (a part of a pattern). The Pads page shows them as pads.', SQ.rpsParams, Array.from({ length: SQ.RPS.sets }, (_, s) => ({ key: `s${s}`, label: `RPS set ${s + 1}` })), 'Set'],
  patternSets: ['Pattern sets', '▣', 'The 30 pattern sets: the pattern each keyboard pad selects, and the set\'s arpeggio settings.', SQ.patternSetParams, Array.from({ length: SQ.PSET.sets }, (_, s) => ({ key: `s${s}`, label: `Pattern set ${s + 1}` })), 'Set'],
  songSetups: ['Song setup', '≣', 'Each song\'s tempo and effects (Song Setup Write on the unit). The Song page edits its patterns.', SQ.songSetupParams, Array.from({ length: SQ.SSET.count }, (_, n) => ({ key: `s${n}`, label: `Song ${n + 1}` })), 'Song'],
  patternSetups: ['Pattern setup', '▤', 'Each user pattern\'s tempo, mutes and part settings (Pattern Setup Write on the unit): tone, level, pan, effect levels and the realtime modify knobs.', SQ.patternSetupParams, Array.from({ length: SQ.PSU.count }, (_, n) => ({ key: `u${n}`, label: `U-${pad2(n + 1)}` })), 'Pattern'],
};
const SEQ_OBJECTS = TABLES.map(([key, aa, init]) => {
  const [page, icon, note, params, sections, sectionLabel] = SEQ_INFO[key];
  return {
    key, page, icon, label: page, size: init().length, init, notLive: true, cols: 4,
    fetch: (api) => readTable(api, aa, init), params: params(), sections, sectionLabel,
    note: (_ctx, g) => `${g ? `${copyText(g)} ` : ''}${note} Reading is free; the MC-303 takes changes only in one guided bulk send (Send all changes).`,
    actions: [SEQ_GETALL, SEQ_PENDING, SEQ_SEND],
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

/** The 48 bulk's messages as the unit sends them (the sound module to put back after the editor played a pattern). */
async function readBulk48Msgs(api) {
  const got = [];
  try {
    await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, SM.BULK48.addr, addrToInt(SM.BULK48.size))), {
      collect: (m, r) => { const raw = r ?? m?.raw; if (isMine(raw) && raw[5] === 0x12) { got.push(Uint8Array.from(raw)); return true; } return false; },
      quiet: 600, resolveOnQuiet: true, timeout: 3000,
    });
  } catch (err) { if (!got.length) throw err; }
  return got;
}

/** def.restore: the newest copy of the sequencer memory in the Branch Library, as the editor's copy. */
async function restoreCopy(g) {
  const c = await MEM.loadCache(g);
  if (!c) return;
  MEM.setBase(g, c.mem, { at: c.at, keep: false, entryId: c.id });
  g.emit?.('groove-batch', { reload: true });
}

// The changes kept in the editor (def.groove.batch, groove-common.js)
const BATCH = {
  pending: (api) => MEM.pendingItems(api.g),
  send: async (api) => {
    const r = await sendSequencer(api);
    if (r.refreshed) return [`Read from the MC-303: ${r.refreshed.join(', ')}. Send again when ready.`];
    if (r.cancelled) return null;
    return r.differ ? [`${r.differ} messages read back differ from what was sent; the changes that did not land are still in the list.`] : ['Sent, and read back equal.'];
  },
  refresh: (api) => readMemory(api, { keep: true }),
  age: (api) => { const st = seqState(api.g); return st.base && st.whole ? { text: `Copy read ${MEM.stamp(st.at)} (${MEM.ageText(st.at)})`, title: `The MC-303's sequencer memory as the editor read it, kept in the Branch Library (${MEM.CACHE_NAME} ${MEM.stamp(st.at)}). The MC-303 sends nothing when its panel is used: Send checks its user patterns and songs first.` } : null; },
  empty: (api) => { const st = seqState(api.g); return !st.base ? 'No copy of the MC-303\'s sequencer memory yet: Get all reads it (about 20 s).' : !st.whole ? 'Parts read one at a time; Get all reads the whole memory.' : null; },
  refreshLabel: 'Get all', refreshTitle: 'Read the MC-303\'s whole sequencer memory again (about 20 s): the editor\'s copy, kept in the Branch Library',
  sendLabel: 'Send all…', note: 'Send every change: the MC-303 takes them as one bulk dump (guided; it erases its user patterns and songs first, then stores for several minutes).',
};
/** A pad set from a table (RPS sets: the part too). */
const padsOf = (d, set, rps) => ({ pads: Array.from({ length: 16 }, (_, p) => { const sz = rps ? SQ.RPS.size : SQ.PSET.size; const o = (set * 16 + p) * sz; return { target: SQ.refValue(d[o], (d[o + 1] << 12) | (d[o + 2] << 8) | (d[o + 3] << 4) | d[o + 4]), ...(rps ? { part: d[o + 5] } : {}) }; }) });
/** A pad set into a table. */
function padsInto(d, set, data, rps) {
  const sz = rps ? SQ.RPS.size : SQ.PSET.size;
  data.pads.forEach((p, k) => { const o = (set * 16 + k) * sz; const r = SQ.refOf(p.target); d[o] = r.kind; d.set([12, 8, 4, 0].map((x) => (r.n >> x) & 15), o + 1); if (rps) d[o + 5] = p.part; });
  return d;
}
const songOf = (steps, i) => ({ name: `Song ${i + 1}`, loop: 0, steps: (steps ?? []).map((s) => ({ pattern: SQ.refValue(s.kind, s.n), repeats: 1, rest: s.rest })) });
function keepSong(g, i, song) {
  const st = seqState(g);
  if (!st.base) { st.base = MEM.emptyMemory(); st.whole = false; }
  st.songs[i] = song.steps.map((x) => ({ ...SQ.refOf(x.pattern), rest: x.rest ?? [0, 0, 0] }));
}

export default {
  coverage: 'Edits the MC-303\'s sound module (system and effects, the 16 parts with a MIDI channels page and a mixer, the two drum maps) and its sequencer: user patterns (drum grid, piano roll, event list, knob motion, MIDI files), songs, RPS and pattern sets, variations, song and pattern setups; the preset patterns and phrases from a copy of its data ROM (read only). The sequencer is sent as one guided bulk dump.',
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
  groove: {
    pages: ['pattern', 'song', 'pads', 'mixer'],
    ppq: PPQ,
    parts: PATTERN_PARTS,
    mixer: 'parts', // obj.multi's parts are in pattern order: R, 1-7, then the RPS parts
    // a read from the unit changes its sound module: put it back (not after a preset read from the data ROM file)
    afterRead: (api) => { const st = seqState(api.g); if (st.presetRead) { st.presetRead = false; return null; } return sendSoundModule(api); },
    // the drum grid's rows: the rhythm set the pattern's part R plays (its setup), else the one part R plays now
    kits: (kit, api) => kitMap(kit, api?.g?.objectData?.parts ?? null),
    patterns: {
      label: 'Pattern', banks: [['U', 'User'], ...ROM_BANKS.map((x) => [x.bank, x.label])],
      count: (b) => (b === 'U' ? SQ.USER.count : romBank(b).n),
      slotLabel: (b, i) => (b === 'U' ? `U-${String(i + 1).padStart(2, '0')}` : romLabel(b, i)),
      empty: (b, i) => (b === 'U' ? { ...userPattern(SQ.patternSetupsInit(), null, i) } : { ...userPattern(SQ.patternSetupsInit(), null, 0), name: romLabel(b, i) }),
      read: async (api, b, i) => {
        if (b !== 'U') {
          // a preset pattern or phrase: from the data ROM file (the unit sends none)
          const rom = await dataRom(api), x = romBank(b);
          const p = x.phrase ? presetPhrase(rom, x.first + i) : presetPattern(rom, x.first + i);
          seqState(api.g).presetRead = true;
          return p;
        }
        const bytes = await readUserPattern(api, i);
        return userPattern(setupTable(api.g), bytes, i);
      },
      writable: (b) => b === 'U',
      // the editor's copy (roland-mc303-memory.js): a user pattern opens from it at once, edits are kept in it
      open: (api, b, i) => (b === 'U' ? openUserPattern(api.g, i) : null),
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
      note: (b) => (b === 'U' ? 'User patterns U-01..U-50. Send writes the whole sequencer memory (the MC-303 takes patterns only as one bulk dump, which erases its user patterns and songs first): the editor guides you through it.' : romBank(b)?.phrase ? 'RPS phrases E-01..I-11 (one part each; they play at the current tempo), read from a copy of the MC-303\'s data ROM (IC 8) that you open once. Read only: save one as a MIDI file.' : 'Preset patterns A-01..C-33, read from a copy of the MC-303\'s data ROM (IC 8) that you open once: the MC-303 does not send them. Read only: save one as a MIDI file.'),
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
      // a song's user patterns as the editor holds them (for its length and its MIDI file), its presets and phrases
      // from the data ROM when one was opened; variations are not read
      pattern: async (api, v) => {
        const { kind, n } = SQ.refOf(v);
        const rom = seqState(api.g).dataRom;
        if (kind === SQ.KIND.PRESET && rom && n < PRESET_PATTERNS.length) return presetPattern(rom, n);
        if (kind === SQ.KIND.PHRASE && rom && n < PHRASES.length) return presetPhrase(rom, n);
        if (kind !== SQ.KIND.USER) return null;
        const bytes = MEM.hasCopy(api.g) ? MEM.currentMemory(api.g).patterns[n] : await readUserPattern(api, n);
        return userPattern(setupTable(api.g), bytes, n);
      },
      note: 'A song plays its patterns in order, one each step (up to 999). Send writes the whole sequencer memory, guided. The song\'s tempo and effects are on the Song setup page.',
    },
    pads: [
      {
        key: 'rps', label: 'RPS set', count: SQ.RPS.sets, padCount: SQ.RPS.pads, columns: 16,
        setLabel: (i) => `RPS set ${i + 1}`,
        read: async (api, set) => {
          const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.RPS.aa, { addr: [SQ.RPS.aa, set, 0, 0], size: [0, 0, 0x0f, 5] });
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
        note: 'Each pad plays one part of a pattern as a phrase (RPS SET on, then a keyboard pad). Send writes the whole sequencer memory, guided.',
      },
      {
        key: 'pset', label: 'Pattern set', count: SQ.PSET.sets, padCount: SQ.PSET.pads, columns: 16,
        setLabel: (i) => `Pattern set ${i + 1}`,
        read: async (api, set) => {
          const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.PSET.aa, { addr: [SQ.PSET.aa, set, 0, 0], size: [0, 0, 0x0f, 0x0a] });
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
        note: 'Each pad selects a pattern (PTN SET on, then a keyboard pad). The set\'s arpeggio settings are on the Pattern sets page. Send writes the whole sequencer memory, guided.',
      },
    ],
    transport: {
      tempo: { min: 20, max: 240, step: 0.01 },
      start: () => [0xfa], stop: () => [0xfc], cont: () => [0xfb],
      clock: 'send',
      note: 'MC-303 plays: it follows Start / Stop only with Sync Mode SLAVE or REMOTE (system settings), and the editor\'s clock only with SLAVE. Editor plays: the pattern as edited, through the MC-303\'s sound module (nothing is stored).',
    },
    // the editor plays a pattern itself through the sound module (roland-mc303-preview.js)
    preview: mc303Preview({ readBulk: (api) => readBulk48Msgs(api) }),
    // the editor keeps the sequencer memory; one guided Send for every change (roland-mc303-memory.js)
    batch: BATCH,
    // the realtime modify knobs a pattern records (FAh events: the knob number as the OS numbers the pattern
    // setup's bytes, F966A7)
    motion: {
      controls: [[3, 'Cutoff'], [4, 'Resonance'], [5, 'Envelope attack'], [6, 'Envelope decay'], [7, 'Envelope release'], [0, 'LFO rate'],
        [13, 'LFO pitch'], [14, 'LFO filter'], [15, 'LFO amp'], [16, 'LFO wave']].map(([k, label]) => ({ key: `knob${k}`, label, min: 0, max: 127 })),
    },
  },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System and effects', size: SM.SYS_SIZE, autoLoad: true,
      init: SM.systemDefaults, fetch: readSystem, params: sysParams, sendParam, cols: 3,
      nameField: { ...byteName({ at: SM.SYS_NAME.offset, length: 16 }), chars: charRange(32, 126), help: 'The sound module name the MC-303 keeps (40 01 00, not shown on its display).', send: (d, ctx) => dt1(MODEL, ctx.deviceId, SM.SYS_NAME.addr, Array.from(d.subarray(8, 24))) },
      groupInfo: { 'Voice reserve': { note: 'Voices kept for each part; the sum is at most 28.' } },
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
      init: drumsInit, fetch: (api) => readDrums(api), params: SM.drumParams(), sendParam, cols: 4,
      sections: SM.drumSections(), sectionLabel: 'Map',
      groupInfo: { 'MAP1 notes': { pattern: SM.drumPattern(0), wide: true }, 'MAP2 notes': { pattern: SM.drumPattern(1), wide: true } },
      toCommon: (d) => drumsToCommon(d, 0),
      fromCommon: (c, base) => drumsFromCommon(c, base, 0),
      note: 'The two drum maps a rhythm part plays (Use for rhythm part on the Parts page): each note\'s pitch, level, group, pan and sends. Selecting a rhythm set on the MC-303 loads its settings again.',
      sendAll: { label: 'Send to MC-303', build: (d, ctx) => drumMessages(d, ctx.deviceId) },
      toSyx: (d, ctx) => drumMessages(d, ctx.deviceId).flat(),
      fromSyx: fromSyxDrums,
    },
    ...SEQ_OBJECTS,
  ],
};

export const _test = { restoreCopy, readBulk48Msgs, keepUserPattern, openUserPattern, BATCH, sendSequencer, userPattern, presetPattern, presetPhrase, dataRom, seqState, readUserPattern, readSong, readMemory, SEQ_OBJECTS, kitMap, SEQ_REQUESTS, afterFullDump, sysParams, partParams, partsMessages, systemMessages, drumMessages, libraryItems, readParts, readSystem, readDrums, fromSyxParts, fromSyxSystem, fromSyxDrums, checksum };
