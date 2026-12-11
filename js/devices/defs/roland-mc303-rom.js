// Roland MC-303: the preset patterns A-01..C-33 from the unit's data ROM (IC 8, "RolandMC-303N 00-100-09"). The editor
// does not hold the patterns: the user opens a copy of their unit's data ROM, and the Pattern page reads a preset from
// it (read only: the MC-303 sends no preset over MIDI and takes none). docs/devices/roland-mc303.md, "Stage 2 session 5".
//
// The data ROM begins with "RolandMC-303N" and the version "00-100-09"; at 20h a word holds the number of directory
// entries, each 16 bytes from 22h: a 4-character tag, 4 bytes 0, the block's offset (32 bits, little-endian), 4 bytes.
// The OS (Program OS 1.03) finds them by tag (FB761F / FB7682: base F00000h): PTBD (the patterns' event lists: one
// 32-bit offset each), PTIF (the patterns' setups: 184 bytes each, the pattern setup format of 14 nn: a 24-byte header
// (byte 1 the beat, 2 the measures, 4-5 the tempo x 100, little-endian), then parts 1-7 and R, 20 bytes each), RPBD and
// RPSU (the RPS phrases E-01..i-11), nPTN (133) and nRPS (213).
//
// The ROM keeps the patterns in another order than their numbers. The OS maps a preset number to its record through a
// table of its own (prog103.bin 022216h, copied to RAM D:4A36 at start-up; read by FB778B and FB77D3) while the ROM's
// version begins "00" (FB75F1 sets D:91AA from those two digits; any other version reads record n for preset n).
// Checked: the nine presets whose part settings a variation read loaded on the unit (session 4), and every preset's
// tempo and measures against the owner's manual's Preset Pattern List (pp. 94-95; tests/roland-mc303-rom.test.js).
// The RPS phrases have a table too (D:4ABB: phrase n -> record n up to 133, then n + 2: RPBD 134 and 135 are skipped,
// nRPS 213 - 2 = 211). Their setups (RPSU, read by F911C2) are 6 bytes: +0 the part (0 R, 1 part 1: every phrase's
// events are on that part), +1 and +2 2 and 4 in every record, +3-4 the tone (CC#0, program: a tone of the Tone List,
// or a rhythm set on part R, in all 213), +5 0.

/** The OS's preset table: preset n (A-01 = index 0) -> its record in PTIF / PTBD (1-based). */
export const PRESET_RECORDS = [
  7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28, 29, 115, 1, 2, 3, 4, 5, 6, 106, 108, 110, 100,
  101, 102, 103, 104, 105, 107, 109, 114, 111, 112, 21, 22, 113, 116, 117, 118, 119, 120, 96, 92, 97, 93, 95, 94, 98, 99, 57, 56,
  46, 38, 39, 40, 41, 42, 43, 44, 45, 47, 48, 49, 50, 51, 52, 53, 54, 55, 36, 37, 33, 31, 32, 30, 34, 35, 59, 60, 58, 63, 61, 62,
  71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 67, 69, 64, 65, 66, 68, 70, 124, 125, 126, 127, 128,
  129, 130, 131, 132, 133, 121, 122, 123, 90, 91,
];
/** The OS's phrase table (D:4ABB): RPS phrase n (E-01 = 1) -> its record in RPBD / RPSU (1-based). */
export const phraseRecord = (n) => (n <= 133 ? n : n + 2);

export const PTIF_SIZE = 184;
export const RPSU_SIZE = 6;
const SIGNATURE = 'RolandMC-303N';
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const text = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));

/**
 * The data ROM from a file's bytes: { bytes, version, dir: { tag: offset }, nPTN, nRPS, mapped }. A dump read as 16-bit
 * words the other way round ("oRalden...") is swapped back. Throws with a plain message when it is not the MC-303's.
 */
export function openDataRom(file) {
  let b = file instanceof Uint8Array ? file : new Uint8Array(file);
  if (b.length >= 16 && text(b, 0, 4) === 'oRal') {
    const s = new Uint8Array(b.length);
    for (let i = 0; i + 1 < b.length; i += 2) { s[i] = b[i + 1]; s[i + 1] = b[i]; }
    b = s;
  }
  if (b.length < 0x100 || text(b, 0, SIGNATURE.length) !== SIGNATURE) throw new Error('This is not an MC-303 data ROM: it should begin with "RolandMC-303N" (IC 8, 512 KB).');
  const dir = {};
  const count = u16(b, 0x20);
  for (let i = 0; i < count && 0x22 + i * 16 + 12 <= b.length; i++) dir[text(b, 0x22 + i * 16, 4)] = u32(b, 0x22 + i * 16 + 8);
  for (const t of ['PTBD', 'PTIF', 'nPTN']) if (dir[t] == null || dir[t] >= b.length) throw new Error(`This MC-303 data ROM has no ${t} block: it may be cut short.`);
  const version = text(b, 0x10, 9);
  return { bytes: b, version, dir, nPTN: u16(b, dir.nPTN), nRPS: dir.nRPS != null ? u16(b, dir.nRPS) : 0, mapped: version.slice(0, 2) === '00' };
}

const eventsAt = (b, at) => {
  let end = at;
  while (end + 8 <= b.length && b[end + 1] !== 0x8f) end += 8;
  return b.slice(at, Math.min(b.length, end + 8));
};

/** RPS phrase n (E-01 = 0) of an opened data ROM: { record (0-based), setup (6 bytes), part ('R' or '1'), events }. */
export function phraseData(rom, n) {
  const count = rom.mapped ? rom.nRPS - 2 : rom.nRPS;
  if (!(n >= 0 && n < count) || rom.dir.RPBD == null || rom.dir.RPSU == null) throw new Error(`No RPS phrase ${n + 1} in this data ROM.`);
  const r = (rom.mapped ? phraseRecord(n + 1) : n + 1) - 1;
  const b = rom.bytes;
  const setup = b.slice(rom.dir.RPSU + r * RPSU_SIZE, rom.dir.RPSU + (r + 1) * RPSU_SIZE);
  return { record: r, setup, part: setup[0] ? String(setup[0]) : 'R', events: eventsAt(b, u32(b, rom.dir.RPBD + r * 4)) };
}

/**
 * Preset pattern n (A-01 = 0) of an opened data ROM: { record (0-based), setup (184 bytes: the 24-byte header, then
 * parts 1-7, R), events (8-byte events to the end marker 8Fh, inclusive), beats, measures, tempo (BPM) }.
 */
export function presetRecord(rom, n) {
  if (!(n >= 0 && n < rom.nPTN && n < PRESET_RECORDS.length)) throw new Error(`No preset pattern ${n + 1} in this data ROM.`);
  const r = rom.mapped ? PRESET_RECORDS[n] - 1 : n;
  const b = rom.bytes;
  const setup = b.slice(rom.dir.PTIF + r * PTIF_SIZE, rom.dir.PTIF + (r + 1) * PTIF_SIZE);
  return { record: r, setup, events: eventsAt(b, u32(b, rom.dir.PTBD + r * 4)), beats: setup[1], measures: setup[2], tempo: u16(setup, 4) / 100 };
}
