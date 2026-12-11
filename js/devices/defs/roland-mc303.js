// Roland MC-303 Groovebox (OS 1.03): queue row 56. The sound module section (system and effects, the 16 parts with
// their MIDI channels page and mixer, the two drum maps) read and written over SysEx (model 00 03, device 10h); the
// sequencer section (user patterns, songs, RPS and pattern sets, variations, song and pattern setups: roland-mc303-
// seq.js) read freely and written as one guided bulk send (sendSequencer); the groove pages (Pattern, Song, Pads,
// Mixer) over def.groove; the preset patterns A-01..C-33 from a copy of the unit's data ROM the user opens
// (roland-mc303-rom.js). docs/devices/roland-mc303.md.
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
import { h, dialog, downloadBlob, pickFiles, confirmDialog } from '../../core/ui/dom.js';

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
// The editor holds the unit's sequencer memory as it read it ({ tables, songs, patterns }, g.grooveState.mc303); the
// table objects (Variations, RPS sets, Pattern sets, Song setup, Pattern setup) are its tables, the Pattern and Song
// pages edit its user patterns and songs. Writing goes through sendSequencer: the whole memory, guided.
const TABLES = [
  ['variations', SQ.VAR.aa, SQ.variationsInit], ['rpsSets', SQ.RPS.aa, SQ.rpsInit], ['patternSets', SQ.PSET.aa, SQ.patternSetsInit],
  ['songSetups', SQ.SSET.aa, SQ.songSetupsInit], ['patternSetups', SQ.PSU.aa, SQ.patternSetupsInit],
];
const seqState = (g) => ((g.grooveState ??= {}).mc303 ??= { songs: {}, patterns: {}, setups: {} });

/** Read one table from the unit into its object (variations and pattern setups load part settings: put them back). */
async function readTable(api, aa, init) {
  const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, aa, { quiet: 700, timeout: 4000 });
  if (!msgs.length) throw new Error('No reply from the MC-303.');
  if (aa === SQ.VAR.aa || aa === SQ.PSU.aa) await sendSoundModule(api);
  return SQ.tableFromMsgs(aa, msgs, init());
}
/** One song's steps from the unit (an empty song sends nothing). */
async function readSong(api, n) {
  const msgs = await SQ.readAll(api.g.client, api.ctx.deviceId, SQ.SONG.aa, { addr: [SQ.SONG.aa, n, 0, 0], size: [0, 0, 0x3e, 7] });
  const steps = SQ.songFromMsgs(msgs, n);
  seqState(api.g).songs[n] = steps;
  return steps;
}
/** One user pattern from the unit: its setup into the Pattern setup object, its data as event bytes. */
async function readUserPattern(api, n) {
  const g = api.g, dev = api.ctx.deviceId;
  const setup = await SQ.readAll(g.client, dev, SQ.PSU.aa, { addr: [SQ.PSU.aa, n, 0, 0], size: [0, 0, 0x47, 0x14] });
  const data = await SQ.readAll(g.client, dev, SQ.USER.aa, { addr: [SQ.USER.aa + n, 0, 0, 0], size: [0, 0x7f, 0x7f, 0x7f], quiet: 900 });
  const st = seqState(g);
  const table = SQ.tableFromMsgs(SQ.PSU.aa, setup, setupTable(g));
  st.setups[n] = table.slice(n * SQ.PSU.size, (n + 1) * SQ.PSU.size);
  // the Pattern setup object follows only when it was read whole (else its other patterns would be defaults)
  if (g.loadedKeys?.has('patternSetups')) g.setObjectData?.('patternSetups', table);
  const bytes = SQ.userPatternBytes(data, n);
  st.patterns[n] = bytes;
  return bytes;
}
/** The pattern setups as the editor knows them: the object when read, else defaults with the patterns read since. */
function setupTable(g) {
  const st = seqState(g);
  const t = Uint8Array.from(g.loadedKeys?.has('patternSetups') && g.objectData.patternSetups ? g.objectData.patternSetups : st.full?.tables[SQ.PSU.aa] ?? SQ.patternSetupsInit());
  for (const [n, rec] of Object.entries(st.setups)) t.set(rec, Number(n) * SQ.PSU.size);
  return t;
}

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

/** The groove model of user pattern n from its setup and event bytes. */
export function userPattern(setups, bytes, n) {
  const o = n * SQ.PSU.size;
  const tempo = ((setups[o + 1] << 12) | (setups[o + 2] << 8) | (setups[o + 3] << 4) | setups[o + 4]) / 100 || 120;
  const parts = setupParts(setups, o + SQ.PSU.header);
  const { events, length, ended } = decodeEvents(bytes ?? new Uint8Array(0));
  const bar = PPQ * 4;
  return {
    name: `U-${String(n + 1).padStart(2, '0')}`, ppq: PPQ, timeSig: [4, 4], tempo, swing: 0.5, parts,
    length: ended && length > 0 ? length : Math.max(bar, Math.ceil(length / bar) * bar), events,
  };
}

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
  };
}
/** The groove model of RPS phrase n (E-01 = 0) from an opened data ROM: its one part with its tone, its events. */
export function presetPhrase(rom, n) {
  const rec = phraseData(rom, n);
  const { events, length, ended } = decodeEvents(rec.events);
  const setup = new Uint8Array(8 * SQ.PSU.part);
  setup.set([rec.setup[3], rec.setup[4]], SQ.SETUP_PARTS.indexOf(rec.part) * SQ.PSU.part + 18);
  const bar = PPQ * 4;
  return {
    name: PHRASES[n] ? presetLabel(PHRASES[n]) : `Phrase ${n + 1}`, ppq: PPQ, timeSig: [4, 4], tempo: 120, swing: 0.5,
    parts: setupParts(setup, 0).filter((p) => p.key === rec.part),
    length: ended && length > 0 ? length : bar, events,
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

/** A table to edit before a guided send: the editor's object when it was read, else the unit's (read now). */
async function tableBase(api, key, aa) {
  const g = api.g;
  if (g.loadedKeys?.has(key) && g.objectData[key]) return Uint8Array.from(g.objectData[key]);
  const st = seqState(g);
  return Uint8Array.from((st.full ?? await readMemory(api)).tables[aa]);
}
const storeTable = (api, key, d) => { api.g.setObjectData?.(key, d); if (!api.g.setObjectData) api.g.objectData[key] = d; api.g.loadedKeys?.add?.(key); };

/** The sequencer memory to send: the unit's (read first when the editor has not read it all) with the editor's edits. */
async function memoryToSend(api, { onStep } = {}) {
  const g = api.g, st = seqState(g);
  let base = st.full;
  if (!base) {
    onStep?.('Reading the MC-303\'s sequencer memory (it is replaced on Send)');
    base = await readMemory(api);
  }
  const mem = { tables: { ...base.tables }, songs: [...base.songs], patterns: [...base.patterns] };
  for (const [key, aa] of TABLES) if (g.loadedKeys?.has(key) && g.objectData[key]) mem.tables[aa] = g.objectData[key];
  if (Object.keys(st.setups ?? {}).length) {
    const t = Uint8Array.from(mem.tables[SQ.PSU.aa]);
    for (const [n, rec] of Object.entries(st.setups)) t.set(rec, Number(n) * SQ.PSU.size);
    mem.tables[SQ.PSU.aa] = t;
  }
  for (const [n, steps] of Object.entries(st.songs)) mem.songs[n] = steps;
  for (const [n, bytes] of Object.entries(st.patterns)) mem.patterns[n] = bytes;
  return mem;
}
/** Read the whole sequencer memory (every table, song and user pattern) and keep it as the editor's base. */
async function readMemory(api) {
  const g = api.g, dev = api.ctx.deviceId;
  const msgs = [];
  for (const aa of SQ.SEND_ORDER) {
    api.setBusy?.(1, `Reading the sequencer: ${['Variations', 'RPS sets', 'Pattern sets', 'Song setup', 'Pattern setup', 'Songs', 'User patterns'][SQ.SEND_ORDER.indexOf(aa)]}`);
    msgs.push(...(await SQ.readAll(g.client, dev, aa, { quiet: aa === SQ.USER.aa ? 1500 : 700, timeout: 4000 })));
  }
  await sendSoundModule(api);
  const mem = SQ.memoryFromMsgs(msgs);
  const st = seqState(g);
  st.full = mem; st.fullMsgs = msgs;
  return mem;
}

const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
// The steps on the unit (owner's manual p.79), each as the MC-303 shows them.
const RECEIVE_STEPS = [
  'Stop the pattern or song if one plays.',
  'Hold SHIFT and FUNC and press keyboard pad 16: the Bulk Dump display.',
  'Press SELECT ▶: the display shows rEC ▶ iuE (waiting for a bulk dump).',
];

/**
 * The guided Send of the whole sequencer memory (variations, RPS and pattern sets, song setups, pattern setups, songs,
 * user patterns). The MC-303 takes them only while it waits for a bulk dump, and entering that erases all its user
 * patterns and songs, so: warn, offer a backup (.syx of what the unit holds now), tell the user what to press, send
 * every message 45 ms apart, read back and compare. ui: { ask(title, body, buttons) -> value, save(bytes, name),
 * progress(text) } (the browser's dialogs by default; the tests script it).
 */
export async function sendSequencer(api, { ui = browserUi(), replace = null, gap = 45 } = {}) {
  const progress = (t) => (ui.progress ? ui.progress(t) : api.setBusy?.(1, t));
  const go = await ui.ask('Send to the MC-303', [
    'The MC-303 takes patterns, songs and sets only as one bulk dump: it first erases ALL its user patterns and songs, then loads everything the editor sends.',
    'The editor sends the whole sequencer memory: what it read from the unit, with your edits.',
  ], [['cancel', 'Cancel'], ['nobackup', 'Continue without a backup'], ['backup', 'Save a backup first']]);
  if (!go || go === 'cancel') return { sent: 0, cancelled: true };
  const mem = await memoryToSend(api, { onStep: progress });
  replace?.(mem);
  if (go === 'backup') {
    const st = seqState(api.g);
    const msgs = st.fullMsgs ?? SQ.memoryMsgs(st.full ?? mem, api.ctx.deviceId);
    await ui.save(Uint8Array.from(msgs.flatMap((m) => Array.from(m))), 'MC-303 sequencer backup.syx');
  }
  const msgs = SQ.memoryMsgs(mem, api.ctx.deviceId);
  const ready = await ui.ask('Put the MC-303 in receive', RECEIVE_STEPS.map((t, i) => `${i + 1}. ${t}`).concat(['Then press Send here.']), [['cancel', 'Cancel'], ['send', 'Send']]);
  if (ready !== 'send') return { sent: 0, cancelled: true };
  for (let i = 0; i < msgs.length; i++) {
    if (i % 32 === 0) progress(`Sending to the MC-303: ${i + 1}/${msgs.length}`);
    api.send(msgs[i]);
    await sleep2(gap);
  }
  await ui.ask('Sent', ['The display shows rEC ▶ iuE again when the MC-303 has taken everything. Press EXIT on the MC-303, then Read back here to check.'], [['read', 'Read back']]);
  seqState(api.g).full = null;
  const back = await readMemory(api);
  const want = SQ.memoryMsgs(mem, api.ctx.deviceId).map((m) => hex(Array.from(m)));
  const got = new Set(SQ.memoryMsgs(back, api.ctx.deviceId).map((m) => hex(Array.from(m))));
  const differ = want.filter((m) => !got.has(m)).length;
  api.setBusy?.(0);
  return { sent: msgs.length, differ, mem: back };
}
function browserUi() {
  return {
    ask: (title, lines, buttons) => dialog(title, h('div', lines.map((l) => h('p', l))), buttons.map(([value, label], i) => ({ label, value, primary: i === buttons.length - 1, danger: value === 'nobackup' }))),
    save: (bytes, name) => downloadBlob(bytes, name, 'application/octet-stream'),
  };
}

// The sequencer tables as editor objects: read from the unit, edited here, sent with everything else (guided).
const pad2 = (n) => String(n).padStart(2, '0');
const SEQ_SEND = { label: 'Send everything (guided)', title: 'Write the whole sequencer memory to the MC-303: it takes it only as one bulk dump, which first erases its user patterns and songs. The editor guides you through it.', run: async (api) => { const r = await sendSequencer(api); if (!r.cancelled) api.toast(r.differ ? `${r.differ} messages read back differ` : 'Sent and read back', r.differ ? 'warn' : 'good'); } };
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
    note: `${note} Reading is free; the MC-303 takes changes only in one guided bulk send (Send everything).`,
    actions: [SEQ_SEND],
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
      // Send: the pattern's events and tempo into the editor's memory, then the guided Send of the whole memory
      write: async (api, _b, i, p) => {
        const st = seqState(api.g);
        st.patterns[i] = encodeEvents(p.events, p.length);
        const rec = setupTable(api.g).slice(i * SQ.PSU.size, (i + 1) * SQ.PSU.size);
        rec.set([12, 8, 4, 0].map((sh) => (Math.round(p.tempo * 100) >> sh) & 15), 1);
        st.setups[i] = rec;
        if (api.g.loadedKeys?.has('patternSetups')) { const t = Uint8Array.from(api.g.objectData.patternSetups); t.set(rec, i * SQ.PSU.size); storeTable(api, 'patternSetups', t); }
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
      read: async (api, i) => ({ name: `Song ${i + 1}`, loop: 0, steps: (await readSong(api, i)).map((s) => ({ pattern: SQ.refValue(s.kind, s.n), repeats: 1, rest: s.rest })) }),
      write: async (api, i, song) => {
        seqState(api.g).songs[i] = song.steps.map((s) => ({ ...SQ.refOf(s.pattern), rest: s.rest ?? [0, 0, 0] }));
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
        const bytes = seqState(api.g).patterns[n] ?? await readUserPattern(api, n);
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
          const d = SQ.tableFromMsgs(SQ.RPS.aa, msgs, api.g.objectData.rpsSets ?? SQ.rpsInit());
          if (api.g.loadedKeys?.has('rpsSets')) api.g.setObjectData?.('rpsSets', d);
          return { pads: Array.from({ length: 16 }, (_, p) => { const o = (set * 16 + p) * SQ.RPS.size; return { target: SQ.refValue(d[o], (d[o + 1] << 12) | (d[o + 2] << 8) | (d[o + 3] << 4) | d[o + 4]), part: d[o + 5] }; }) };
        },
        write: async (api, set, data) => {
          const d = await tableBase(api, 'rpsSets', SQ.RPS.aa);
          data.pads.forEach((p, k) => { const o = (set * 16 + k) * SQ.RPS.size; const r = SQ.refOf(p.target); d[o] = r.kind; d.set([12, 8, 4, 0].map((s) => (r.n >> s) & 15), o + 1); d[o + 5] = p.part; });
          storeTable(api, 'rpsSets', d);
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
          const d = SQ.tableFromMsgs(SQ.PSET.aa, msgs, api.g.objectData.patternSets ?? SQ.patternSetsInit());
          if (api.g.loadedKeys?.has('patternSets')) api.g.setObjectData?.('patternSets', d);
          return { pads: Array.from({ length: 16 }, (_, p) => { const o = (set * 16 + p) * SQ.PSET.size; return { target: SQ.refValue(d[o], (d[o + 1] << 12) | (d[o + 2] << 8) | (d[o + 3] << 4) | d[o + 4]) }; }) };
        },
        write: async (api, set, data) => {
          const d = await tableBase(api, 'patternSets', SQ.PSET.aa);
          data.pads.forEach((p, k) => { const o = (set * 16 + k) * SQ.PSET.size; const r = SQ.refOf(p.target); d[o] = r.kind; d.set([12, 8, 4, 0].map((s) => (r.n >> s) & 15), o + 1); });
          storeTable(api, 'patternSets', d);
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
      note: 'The MC-303 follows Start / Stop only with Sync Mode SLAVE or REMOTE (system settings), and the editor\'s clock only with SLAVE.',
    },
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

export const _test = { sendSequencer, userPattern, presetPattern, presetPhrase, dataRom, seqState, readUserPattern, readSong, readMemory, SEQ_OBJECTS, kitMap, SEQ_REQUESTS, afterFullDump, sysParams, partParams, partsMessages, systemMessages, drumMessages, libraryItems, readParts, readSystem, readDrums, fromSyxParts, fromSyxSystem, fromSyxDrums, checksum };
