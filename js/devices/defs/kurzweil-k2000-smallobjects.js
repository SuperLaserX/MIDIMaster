// The K2000's small objects: velocity maps (type 104), pressure maps (105), intonation tables (103) and Quick Access
// banks (111). Their layouts and every value text come from the OS 3.87J: tools/k2000/object_editors.py ran the
// OS's own edit page routine (0x15EDFA) on each in a 68000 emulator (docs/devices/kurzweil-k2000.md, "Object
// editors"). The pages are the OS's (kurzweil-k2000-fwparams.js): EditVelocityMap (title 0x18, group 0x03), EditPressureMap
// (0x19, 0x06), EditIntonationTable (0x17, 0x02) and EditQuickAccess (0x16, 0x09).
//
//   velocity / pressure map  8 bytes: the values of ppp, pp, p, mp, mf, f, ff, fff (0-127), shown "<n>vel" / "<n>prs"
//   intonation table         12 signed 16-bit words, one per note (C, C# ... B as the Master page's IntonaKey names
//                            them), -9999..9999, shown as the number
//   Quick Access bank        {first entry 0, last entry 10, offset 2 from here to the entries} and 10 entry words,
//                            each an object header (type - 96) << 10 | ID: Entry 0-9, Type Program or Setup, the
//                            object as "<id> <name>" ("0 None", "<id> Not Found", "<id>*<name>" in RAM,
//                            "<id> (<name>)" for a drum program of more than 3 layers)

import { T } from './kurzweil-k2000-types.js';
import { MODES, LISTS, pageEntries, readAt, writeAt, formatParam, paramRange } from './kurzweil-k2000-fwmodel.js';
import { ROM_OBJECTS, OS_TEXT, ROM_PROGRAMS, ROM_SETUPS, ROM_DRUM_PROGRAMS } from './kurzweil-k2000-romobjects.js';

const hexBytes = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));

/** The four types: the Head Library kind, the OS edit page (title object) and the OS's own type name. */
export const SMALL = {
  [T.VELMAP]: { type: T.VELMAP, key: 'velmaps', kind: 'velocity-map', name: 'Velocity Maps', single: 'Velocity Map', title: 0x18 },
  [T.PRESSMAP]: { type: T.PRESSMAP, key: 'pressmaps', kind: 'pressure-map', name: 'Pressure Maps', single: 'Pressure Map', title: 0x19 },
  [T.INTONATION]: { type: T.INTONATION, key: 'intonation', kind: 'intonation-table', name: 'Intonation Tables', single: 'Intonation Table', title: 0x17 },
  [T.QABANK]: { type: T.QABANK, key: 'qabanks', kind: 'qa-bank', name: 'Quick Access Banks', single: 'Quick Access Bank', title: 0x16 },
};
for (const s of Object.values(SMALL)) s.osName = OS_TEXT.typeNames[s.type];

/** The Head Library kinds of these objects, by type. */
export const SMALL_KINDS = Object.fromEntries(Object.values(SMALL).map((s) => [s.type, s.kind]));
export const isSmall = (type) => !!SMALL[type];

// ------------------------------------------------------------------ curves and intonation tables
const entryCache = new Map();

/**
 * The values of a velocity map, pressure map or intonation table, as the OS edit page lists them:
 * [{p, name, offset, black?}]. Names: ppp..fff from the page; for intonation the Master page's IntonaKey note
 * names (LISTS[3]), with `black` for the keys the page draws on the upper row.
 */
export function valueEntries(type) {
  if (entryCache.has(type)) return entryCache.get(type);
  const s = SMALL[type];
  if (!s || type === T.QABANK) return [];
  const m = MODES[s.title];
  const list = pageEntries(m.page, m.group).map((e, i) => ({
    p: e.p,
    offset: e.p.off,
    width: e.item[8],
    name: type === T.INTONATION ? LISTS[3][i] : e.name,
    ...(type === T.INTONATION ? { black: e.item[7] < 5 } : {}),
  }));
  entryCache.set(type, list);
  return list;
}

/** The size of an object of the type: the end of its last value (Quick Access: the header and 10 entries). */
export function objectSize(type) {
  if (type === T.QABANK) return QA_HEADER + QA_ENTRIES * 2;
  const last = valueEntries(type).at(-1);
  return last ? last.offset + ((last.p.t & 7) === 2 ? 2 : 1) : 0;
}

/** Every value of a curve or intonation table. */
export function readValues(type, data) { return valueEntries(type).map((e) => readAt(data, e.offset, e.p)); }

/** Set value `index` (clamped to the OS's range); returns the LOAD patch {offset, bytes, before} or null. */
export function writeValue(type, data, index, v) {
  const e = valueEntries(type)[index];
  const { min, max } = paramRange(e.p);
  return writeAt(data, e.offset, e.p, Math.max(min, Math.min(max, Math.round(Number(v) || 0))));
}

/** The text the K2000 prints for value `index`: "17vel", "17prs", "-29". */
export function valueText(type, index, v) { return formatParam(valueEntries(type)[index].p, v); }

/** What the K2000's page shows of it: the text cut to the field's width ("17ve", "101v"; read from the unit's screen
 *  2026-12-14). */
export function shownText(type, index, v) { return valueText(type, index, v).slice(0, valueEntries(type)[index].width); }

/** The fixed part of a value's text ("vel" / "prs"), for a typed input's unit. */
export function valueUnit(type) {
  const s = valueEntries(type)[0]?.p.s;
  return typeof s === 'string' ? s.replace('%d', '') : '';
}

// ------------------------------------------------------------------ Quick Access banks
export const QA_HEADER = 6;
export const QA_ENTRIES = 10;
/** The entry types the OS's Type field takes (0x14F84A: Program <-> Setup), with the OS's names. */
export const QA_TYPES = [T.PROGRAM, T.SETUP];
export const qaTypeName = (type) => OS_TEXT.typeNames[type] || `Type ${type}`;
/** The Entry field's range (0x14FB0A: 0-9, wrapping). */
export const QA_ENTRY_RANGE = [0, QA_ENTRIES - 1];
/** The Quick Access state in the Master table (group 0x0F, QuickAccessMode): the bank (16-bit, its 8-bit ID: types.js intId) and the entry. */
export const MASTER_QA = { bank: 0x16, entry: 0x18 };

const u16 = (d, a) => (d[a] << 8) | d[a + 1];
const s16 = (d, a) => (u16(d, a) << 16) >> 16;

/** An object header word: 8-bit IDs below type 128, 10-bit IDs from 128 (bit 15 set). */
export function headerWord(type, id) { return type >= 128 ? ((type - 96) << 10) | id : (type << 8) | id; }
export function fromHeaderWord(w) { return w & 0x8000 ? { type: (w >> 10) + 96, id: w & 0x3ff } : { type: w >> 8, id: w & 0xff }; }

/** Where entry `i` is: after the offset word at byte 4, as the OS reads it (0x1436C6). */
const entryAt = (d, i) => 4 + s16(d, 4) + 2 * (i - u16(d, 0));

/** {first, last, offset, entries: [{type, id}]} */
export function qaDecode(data) {
  const first = u16(data, 0);
  const entries = [];
  for (let i = 0; i < QA_ENTRIES; i++) {
    const a = entryAt(data, first + i);
    entries.push(a + 2 <= data.length ? fromHeaderWord(u16(data, a)) : { type: T.PROGRAM, id: 0 });
  }
  return { first, last: u16(data, 2), offset: s16(data, 4), entries };
}

/** Set entry `i` (0-9) to object (type, id); returns the LOAD patch or null. */
export function qaSetEntry(data, i, type, id) {
  const a = entryAt(data, u16(data, 0) + i);
  if (a < QA_HEADER || a + 2 > data.length) return null;
  const before = data.slice(a, a + 2);
  const w = headerWord(type, id);
  data[a] = w >> 8;
  data[a + 1] = w & 0xff;
  return before[0] === data[a] && before[1] === data[a + 1] ? null : { offset: a, bytes: data.slice(a, a + 2), before };
}

/**
 * The text the K2000's object display (0x141E38) shows for an entry: "0 None", "<id> Not Found" (name null),
 * "<id> <name>", "<id>*<name>" for an object in RAM, parentheses around a drum program's name (more than 3 layers;
 * the OS leaves them out while its current channel is the drum channel), "Unnamed" for an empty name.
 */
export function objectText(id, { name = null, inRam = false, drum = false } = {}) {
  if (!id) return `0 ${OS_TEXT.none}`;
  if (name === null || name === undefined) return `${id} ${OS_TEXT.notFound}`;
  const n = name === '' ? 'Unnamed' : name;
  return `${id}${inRam ? '*' : ' '}${drum ? `(${n})` : n}`;
}

/** ROM program and setup names (setup ROM V1.30), for banks read without a K2000. */
export const romEntryName = (type, id) => (type === T.PROGRAM ? ROM_PROGRAMS[id] : type === T.SETUP ? ROM_SETUPS[id] : undefined) ?? null;
export const romDrumProgram = (id) => ROM_DRUM_PROGRAMS.includes(id);

// ------------------------------------------------------------------ ROM objects, new objects
/** The ROM objects of a type, as the K2000 lists them: [{id, name, data, inRam: false}]. */
export function romObjects(type) {
  return (ROM_OBJECTS[type] || []).map(([id, name, hex]) => ({ id, name, data: hexBytes(hex), inRam: false }));
}

/**
 * The data of a new object: velocity and pressure maps start as the ROM's "Linear" (ID 1), intonation tables as
 * "Equal" (ID 1), a Quick Access bank with every entry "0 None" (Program 0; the K2vx's factory "Basic QA Bank").
 */
export function newObjectData(type) {
  if (type === T.QABANK) {
    const d = new Uint8Array(objectSize(type));
    d.set([0, 0, 0, QA_ENTRIES, 0, 2]);
    for (let i = 0; i < QA_ENTRIES; i++) qaSetEntry(d, i, T.PROGRAM, 0);
    return d;
  }
  return romObjects(type).find((o) => o.id === 1)?.data ?? new Uint8Array(objectSize(type));
}

/** Why data cannot be this type's object, or null. */
export function objectIssue(type, data) {
  if (!SMALL[type]) return 'not a velocity map, pressure map, intonation table or Quick Access bank';
  const size = objectSize(type);
  if (type === T.QABANK) {
    if (data.length < QA_HEADER) return `too short for a Quick Access bank (${data.length} bytes)`;
    const q = qaDecode(data);
    if (q.first !== 0 || entryAt(data, QA_ENTRIES - 1) + 2 > data.length) return 'not the K2000\'s Quick Access bank layout (10 entries)';
    if (q.entries.some((e) => !QA_TYPES.includes(e.type))) return 'an entry that is not a program or a setup';
    return null;
  }
  return data.length === size ? null : `${data.length} bytes, a ${SMALL[type].single.toLowerCase()} has ${size}`;
}

// ------------------------------------------------------------------ settings by name (Head Library)
/**
 * The object's values as the K2000's edit page shows them, for the Head Library:
 * {"Velocity Map": {ppp: "15vel", ...}}, {"Intonation Table": {C: "0", "C#": "-29", ...}},
 * {"Quick Access Bank": {"Entry 0": "Program 1 3rd World Order", ...}}.
 * names(type, id) -> {name, inRam, drum} | null resolves Quick Access entries (default: the ROM's).
 */
export function objectSettings(type, data, names = null) {
  const s = SMALL[type];
  if (!s) return {};
  if (type === T.QABANK) {
    const q = qaDecode(data);
    const look = names || ((t, id) => {
      const name = romEntryName(t, id);
      return name === null ? null : { name, drum: t === T.PROGRAM && romDrumProgram(id) };
    });
    return {
      [s.single]: Object.fromEntries(q.entries.map((e, i) => [`Entry ${i}`, `${qaTypeName(e.type)} ${objectText(e.id, look(e.type, e.id) || {})}`])),
    };
  }
  const vals = readValues(type, data);
  return { [s.single]: Object.fromEntries(valueEntries(type).map((e, i) => [e.name, valueText(type, i, vals[i])])) };
}
