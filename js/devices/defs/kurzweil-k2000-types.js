// K2000 object types (SysEx `type` field values) and ID helpers.

export const T = Object.freeze({
  PROGRAM: 132, KEYMAP: 133, SOUNDBLOCK: 134, SETUP: 135, EFFECT: 113, SONG: 112,
  VELMAP: 104, PRESSMAP: 105, QABANK: 111, INTONATION: 103, TABLE: 100,
});

export const TYPES = [
  { type: T.PROGRAM, key: 'programs', name: 'Programs', single: 'Program', editable: true },
  { type: T.SETUP, key: 'setups', name: 'Setups', single: 'Setup' },
  { type: T.KEYMAP, key: 'keymaps', name: 'Keymaps', single: 'Keymap', editable: true },
  { type: T.SOUNDBLOCK, key: 'samples', name: 'Samples', single: 'Sample', editable: true },
  { type: T.EFFECT, key: 'effects', name: 'Effects', single: 'Effect' },
  { type: T.QABANK, key: 'qabanks', name: 'Quick Access', single: 'QA Bank', editable: true },
  { type: T.SONG, key: 'songs', name: 'Songs', single: 'Song' },
  { type: T.VELMAP, key: 'velmaps', name: 'Velocity Maps', single: 'Velocity Map', editable: true },
  { type: T.PRESSMAP, key: 'pressmaps', name: 'Pressure Maps', single: 'Pressure Map', editable: true },
  { type: T.INTONATION, key: 'intonation', name: 'Intonation', single: 'Intonation Table', editable: true },
];

export const TYPE_BY_ID = Object.fromEntries(TYPES.map((t) => [t.type, t]));

export function typeName(type) { return TYPE_BY_ID[type]?.single || (type === T.TABLE ? 'Table' : `Type ${type}`); }

/** The Master parameters live in object type 100, ID 16. Macros are type 100, ID 35. */
export const MASTER = { type: T.TABLE, id: 16 };
export const MACRO_TABLE = { type: T.TABLE, id: 35 };

/** Banks are hundreds: bank 0 = IDs 1-99, bank 1 = 100-199 ... bank 9 = 900-999. */
export function bankOf(id) { return Math.floor(id / 100); }
export function bankRange(bank) { return bank === 0 ? [1, 99] : [bank * 100, bank * 100 + 99]; }

/**
 * Types below 128 (tables, intonation tables, velocity and pressure maps, Quick Access banks, songs, effects) keep an
 * 8-bit ID inside the K2000: an object header is type << 8 | that ID (types from 128 up: (type - 96) << 10 | ID). The
 * OS turns the ID people and SysEx use into it and back (0x16D096 / 0x16D126, OS 3.87J): IDs 1-75 are themselves, then
 * 20 IDs per bank from 100 (100-119 ... 900-919 are 76-255); effects keep 1-37, then 10 per bank (100-109 ... 900-909
 * are 38-127). The Master table and programs store the 8-bit ID (VelTouch 200 is 96: seen on the unit 2026-12-14).
 * For "all banks" (bank 127) the OS starts after the 8-bit ID that -1 turns into (55; effects 27), so it leaves the
 * objects below ID 56 (effects 28) out (0x179E62; on the unit: no ROM velocity map, effects 28-109 only): these types
 * are listed bank by bank.
 */
export const shortIds = (type) => type > 0 && type < 128;
const perBank = (type) => (type === T.EFFECT ? 10 : 20);
const lowIds = (type) => (type === T.EFFECT ? 37 : 75);

/** The ID the K2000 shows for an 8-bit ID (0x16D126); other types: the ID itself. -1: none. */
export function extId(type, id) {
  if (!shortIds(type) || (id >= 0 && id <= lowIds(type))) return id;
  const n = id - lowIds(type) - 1;
  return n >= 0 && id <= 255 && n < 9 * perBank(type) ? (Math.floor(n / perBank(type)) + 1) * 100 + (n % perBank(type)) : -1;
}

/** The 8-bit ID the K2000 keeps for an ID (0x16D096); other types: the ID itself. -1: an ID the type cannot have. */
export function intId(type, id) {
  if (!shortIds(type) || (id >= 0 && id <= lowIds(type))) return id;
  const bank = Math.floor(id / 100);
  const n = id % 100;
  return bank >= 1 && bank <= 9 && n < perBank(type) ? lowIds(type) + 1 + (bank - 1) * perBank(type) + n : -1;
}

/** True when an object of this type can have this ID. */
export const validId = (type, id) => id >= 1 && id <= 999 && intId(type, id) >= 0;
export const maxId = (type) => (shortIds(type) ? 900 + perBank(type) - 1 : 999);
export const banksOf = (type) => (shortIds(type) ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [127]);

/** The first ID from `from` an object of this type can have that `taken(id)` does not hold (RAM from 200). */
export function firstFreeId(type, taken, from = 200) {
  for (let id = from; id <= maxId(type); id++) if (validId(type, id) && !taken(id)) return id;
  return null;
}
