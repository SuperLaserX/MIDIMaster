// Roland MC-303 Groovebox (OS 1.03): queue row 56. The sound module section (system and effects, the 16 parts with
// their MIDI channels page and mixer, the two drum maps) read and written over SysEx (model 00 03, device 10h). The
// sequencer section (patterns, songs, RPS and pattern sets) is the next stage: docs/devices/roland-mc303.md.
//
// Reads: the unit answers an individual RQ1 with one parameter only, so the parts come from the 48 bulk (34 packets,
// nibbles; layout found on the unit, roland-mc303-sm.js partFromBulk), the system and effects by one RQ1 each, the
// drum maps from the 49 bulk (play note, assign group, pan, reverb, chorus, Rx. note bits: the unit's sender leaves
// the LEVEL array out and sends other memory after them) plus one RQ1 per note for the level. Writes: one DT1 per
// parameter (live edits); a whole part set as the 48 bulk.

import { dt1, rq1, parseDt1, readBlock, addrToInt, intToAddr, checksum } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import { byteName, charRange } from '../generic/namefield.js';
import * as SM from './roland-mc303-sm.js';
import { mc303Translators, drumsToCommon, drumsFromCommon } from './roland-mc303-translate.js';
import { mc303Simulator } from './roland-mc303-sim.js';

const { MODEL } = SM;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (a) => a.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

// ------------------------------------------------------------------ parameters
const sysParams = SM.systemParams();
// The tone list's names are not in this stage yet (the owner's manual's Tone List, pp. 85-89, and the OS's 225 tone
// records at 040000h): a part shows the two numbers it holds.
const partParams = SM.partParams();
const TR = mc303Translators(partParams);

/** The bytes a parameter sends (its address's data). */
function paramBytes(d, p) {
  if (p.nibbles) return Array.from(d.subarray(p.offset, p.offset + p.nibbles));
  if (p.size === 2) return [d[p.offset], d[p.offset + 1]];
  return [d[p.offset]];
}
// the tone's two bytes go together (40 1x 00, size 2: 40 1x 01 is not a starting address)
const sendParam = (p, _v, d, ctx) => (p.toneByte !== undefined
  ? dt1(MODEL, ctx.deviceId, [0, 0x40, 0x10 | p.block, 0], [d[p.offset - p.toneByte], d[p.offset - p.toneByte + 1]])
  : dt1(MODEL, ctx.deviceId, p.addr, paramBytes(d, p)));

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
    const raw = await readBlock(api.g.client, MODEL, api.ctx.deviceId, [0, 0x49, m << 4, 0], 14 * 128 + 24, { timeout: 3000, quiet: 600 });
    SM.drumsFromBulk49(raw, m, d);
    for (let n = 0; n < 128; n++) {
      api.setBusy?.(1, `Reading the drum levels of MAP${m + 1}: ${n + 1}/128`);
      const [v] = await readBlock(api.g.client, MODEL, api.ctx.deviceId, SM.drumAddr(m, 1, n), 1, { timeout: 1200, quiet: 200, retries: 1 });
      d[SM.drumOffset(m, 1, n)] = v;
    }
  }
  return d;
}
const drumsInit = () => SM.drumsDefaults();

// ------------------------------------------------------------------ writes
function systemMessages(d, dev) {
  const out = [];
  for (const p of sysParams) if (p.key !== 'mode') out.push(dt1(MODEL, dev, p.addr, paramBytes(d, p)));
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
function drumMessages(d, dev, maps = [0, 1]) {
  const out = [];
  for (const m of maps) for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) out.push(dt1(MODEL, dev, SM.drumAddr(m, k, n), [d[SM.drumOffset(m, k, n)]]));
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
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok || p.addr[1] !== 0x41) continue;
    const mm = p.addr[2] >> 4, k = (p.addr[2] & 15) - 1;
    if (mm > 1 || k < 0 || k > 7) continue;
    p.data.forEach((x, i) => { if (p.addr[3] + i < 128) d[SM.drumOffset(mm, k, p.addr[3] + i)] = x; });
    any = true;
  }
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
    const [, aa, bb] = p.addr;
    if (aa === 0x40 && (bb === 0x00 || bb === 0x01)) add('sys', 'System and effects', 'system', m);
    else if (aa === 0x40 || aa === 0x48) add('parts', 'Parts (sound module)', aa === 0x48 && bb === 0 && p.addr[3] < 0x10 ? null : 'parts', m);
    else if (aa === 0x41) add('drums', 'Drum setup', 'drums', m);
    else if (aa === 0x49) add(`d49${bb >> 4}`, `Drum setup bulk MAP${(bb >> 4) + 1} (as the unit sends it)`, null, m);
    else if (aa >= 0x10 && aa <= 0x15) add(`seq${aa}`, ['Variation setup', 'RPS sets', 'Pattern sets', 'Song setup', 'Pattern setup', 'Songs'][aa - 0x10], null, m);
    else if (aa >= 0x40 && aa <= 0x71) add(`pat${aa}`, `User pattern U${String(aa - 0x3f).padStart(2, '0')}`, null, m);
    else add(`x${hex(p.addr)}`, `Data at ${hex(p.addr)}`, null, m);
  }
  return items;
}

const RQ = (label, addr, size, extra = {}) => ({ label, bytes: (ctx) => rq1(MODEL, ctx.deviceId, addr, size), ...extra });
const REQUESTS = [
  RQ('Sound module: system and parts (bulk)', [0, 0x48, 0, 0], addrToInt([0, 0, 0x1d, 0x10]), { expect: 34, seconds: 3 }),
  RQ('Drum setup MAP1 (bulk)', [0, 0x49, 0x00, 0], addrToInt([0, 0, 0x0e, 0x18]), { expect: 15, seconds: 2 }),
  RQ('Drum setup MAP2 (bulk)', [0, 0x49, 0x10, 0], addrToInt([0, 0, 0x0e, 0x18]), { expect: 15, seconds: 2 }),
];

export default {
  coverage: 'Edits the MC-303\'s sound module: system and effects, the 16 parts (tone, channel, level, pan, sends, tone modify, controllers, scale tuning) with a MIDI channels page and a mixer, and the two drum maps. The patterns, songs and pads are the next stage.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 45,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isMine,
  isRequest: (raw) => isMine(raw) && raw[5] === 0x11,
  simulate: () => mc303Simulator(),
  libraryItems,
  requests: REQUESTS,
  fullDump: REQUESTS.map((r) => r.label),
  groove: {
    pages: ['mixer'],
    mixer: 'parts', // obj.multi's parts are in pattern order: R, 1-7, then the RPS parts
    afterRead: sendSoundModule,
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
          { label: 'Tone', params: ['Tone bank (CC#0)', 'Tone number (P.C.)'], role: 'patch' },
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
      note: 'The two drum maps a rhythm part plays (Use for rhythm part on the Parts page): each note\'s pitch, level, group, pan and sends. Selecting a rhythm set on the MC-303 loads its settings again. Reading takes about 15 seconds (the level of each note is read on its own).',
      sendAll: { label: 'Send to MC-303', build: (d, ctx) => drumMessages(d, ctx.deviceId) },
      toSyx: (d, ctx) => drumMessages(d, ctx.deviceId).flat(),
      fromSyx: fromSyxDrums,
    },
  ],
};

export const _test = { sysParams, partParams, partsMessages, systemMessages, drumMessages, libraryItems, readParts, readSystem, readDrums, fromSyxParts, fromSyxSystem, fromSyxDrums, checksum };
