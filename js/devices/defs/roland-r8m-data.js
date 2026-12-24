// Roland R-8M (OS 1.04): the data the editor works with. From the unit's own operating system, run in an emulator
// (tools/roland/r8/machine.mjs, tests/roland-r8m-emu.test.js); docs/devices/roland-r8.md.
//
// The unit has two forms of every value:
// - individual: one address a value, a byte or two a value (F0 41 dev 36 12 a b c data sum F7). The editor's data is
//   in this form: Patch 1191 bytes, Feel patch 336, Setup 265.
// - bulk: the same values packed into nibbles, for the temporary areas (the patch and the Feel patch that play) and
//   the memory (Patches I-01 to I-32, Feel patches I-01 to I-16, Setup).
// The names here are the texts the display shows.

export const MODEL = 0x36;
export const NAME = 'R-8M';
export const OS = 'OS 1.04';
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const two = (v) => String(v).padStart(2, '0');
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const opts = (list, from = 0) => list.map((l, i) => [i + from, l]);

/** The 68 internal instruments. */
export const INSTS = ['DRY_K1', 'DRY_K2', 'WOOD_K1', 'DBLH_K1', 'DBLH_K2', 'SOLID_K', 'ROOM_K1', 'ROOM_K2', 'MONDO_K', 'WOOD_S1', 'OPEN_S1', 'TIGHT_S', 'NICE_S1', 'FAT_S1', 'IMPCT_S', 'SNAP_S1', 'OUCH_S', 'RVB_S1', 'PICL_S1', 'RIMSHT1', 'RIMSHT2', 'SIDSTK1', 'SIDSTK2', 'DRY_T1', 'DRY_T2', 'DRY_T3', 'DRY_T4', 'ROOM_T1', 'ROOM_T2', 'ROOM_T3', 'ROOM_T4', 'POWR_T1', 'POWR_T2', 'POWR_T3', 'POWR_T4', 'DOOM_T1', 'CLSD_H1', 'OPEN_H1', 'PDAL_H1', 'CRSH_C1', 'MLLT_C1', 'RIDE_C1', 'RDBL_C1', 'BELL_C1', '808CLAP', 'OPEN_D1', 'TAIKO1', 'CLAVE1', 'CABASA1', 'COWBEL1', 'TAMBRN1', 'SHAKER1', 'MUTE_CG', 'SLAP_CG', 'LOW_CG', 'SLID_CG', 'AGOGO1', 'OCT_AGG', 'WHISTL1', 'WHISTL2', 'CAN1', 'BACK_S1', 'BACK_T1', 'BACK_C1', 'SPARK1', 'SURF', 'WHEEL1', 'REST'];
/** The internal instruments with a second decay and NUANCE (the unit hides both items for the others). */
export const NUANCE = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 36, 37, 40, 41, 42, 45, 46, 55, 57, 60, 61, 64, 65, 66]);

export const NAME_LEN = 8;
// the characters the VALUE buttons give on the NAME page, and the space
export const NAME_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&#!?.,:;\'"*+-/<=>()[]_';
export const NAME_HELP = 'Up to 8 characters. Letters, digits, spaces and & # ! ? . , : ; \' " * + - / < = > ( ) [ ] _';

// ------------------------------------------------------------------ the layouts (individual form)
export const FIRST_NOTE = 21, NOTES = 88, NOTE_W = 12, PFM_W = 24, CTRLS = 9, SETS = 8, SET_W = 42, PROGRAMS = 128;
export const PATCHES = 32, FEELS = 16;
export const P = { name: 0, basic: 8, ctrl: 12, notes: 39, pfm: 39 + NOTES * NOTE_W, size: 39 + NOTES * NOTE_W + 4 * PFM_W };
// the Setup: 265 values with addresses, then three the unit only reports (in its bulk area): Control Ch, SysEx, Mem Protect
export const SU = { patch: 0, feel: PROGRAMS, sw: 2 * PROGRAMS, info: 2 * PROGRAMS + 9, size: 2 * PROGRAMS + 9 };
export const SIZE = { patch: P.size, feel: SETS * SET_W, setup: SU.size + 3 };
export const noteAt = (note) => P.notes + NOTE_W * (note - FIRST_NOTE);
export const pfmAt = (s) => P.pfm + PFM_W * s;
/** Where the individual addresses are: { at, size, a: [first, second address byte] }. */
const BLOCKS = {
  patch: [
    { at: P.name, size: 8, a: [0, 0] }, { at: P.basic, size: 4, a: [1, 0] },
    ...upTo(CTRLS).map((k) => ({ at: P.ctrl + 3 * k, size: 3, a: [1, 1 + k] })),
    ...upTo(NOTES).map((i) => ({ at: P.notes + NOTE_W * i, size: NOTE_W, a: [1, FIRST_NOTE + i] })),
    ...upTo(4).map((s) => ({ at: pfmAt(s), size: PFM_W, a: [2, s] })),
  ],
  feel: upTo(SETS).map((s) => ({ at: SET_W * s, size: SET_W, a: [3, s] })),
  setup: [{ at: SU.patch, size: PROGRAMS, a: [4, 0] }, { at: SU.feel, size: PROGRAMS, a: [4, 1] }, { at: SU.sw, size: 9, a: [4, 2] }],
};
export const KEYS = Object.keys(BLOCKS);
export const blocksOf = (k) => BLOCKS[k];
/** The individual address of a place in an object's data. */
export function addressOf(k, off) { const b = BLOCKS[k].find((x) => off >= x.at && off < x.at + x.size); return [b.a[0], b.a[1], off - b.at]; }
/** The object and place of an individual address, or null. */
export function placeOf(addr) {
  for (const k of KEYS) { const b = BLOCKS[k].find((x) => x.a[0] === addr[0] && x.a[1] === addr[1] && addr[2] < x.size); if (b) return { key: k, at: b.at + addr[2], left: b.size - addr[2] }; }
  return null;
}

// ------------------------------------------------------------------ messages
export const checksum = (b) => (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127;
export const message = (dev, cmd, body) => Uint8Array.from([0xf0, 0x41, dev & 31, MODEL, cmd, ...body, checksum(body), 0xf7]);
export const dt1 = (dev, addr, data) => message(dev, 0x12, [...addr, ...data]);
export const rq1 = (dev, addr, size) => message(dev, 0x11, [...addr, ...size3(size)]);
export const isOwn = (raw) => !!raw && raw.length >= 10 && raw[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL && (raw[4] === 0x11 || raw[4] === 0x12) && raw[raw.length - 1] === 0xf7;
export const size3 = (n) => [(n >> 14) & 127, (n >> 7) & 127, n & 127];
export const linear = (a) => (a[0] << 14) | (a[1] << 7) | a[2];
/** A data message: { dev, addr, lin, data }, or null (a request, another unit, a wrong sum). */
export function parse(raw) {
  if (!isOwn(raw) || raw[4] !== 0x12 || raw.length < 11) return null;
  const body = Array.from(raw.slice(5, -2));
  if (checksum(body) !== raw[raw.length - 2] || body.some((v) => v > 127)) return null;
  const addr = body.slice(0, 3);
  return { dev: raw[2], addr, lin: linear(addr), data: body.slice(3) };
}

// ------------------------------------------------------------------ bulk areas
export const NIB = { patch: 1410, feel: 352, setup: 522 };
const BASE = { patchTemp: 0x10 << 14, feelTemp: 0x11 << 14, patch: 0x12 << 14, feel: 0x16 << 14, setup: 0x17 << 14 };
const STEP = { patch: 0x10 << 7, feel: 3 << 7 };
/** The address of a bulk area: 'patchTemp', 'feelTemp', 'patch' / 'feel' with the number in the memory (from 0), 'setup'. */
export const areaAddr = (kind, n = 0) => size3(BASE[kind] + (STEP[kind] ?? 0) * n);
export const areaKey = (kind) => (kind === 'patchTemp' ? 'patch' : kind === 'feelTemp' ? 'feel' : kind);
/** The bulk area of a linear address: { kind, n, off }, or null. */
export function areaOf(lin) {
  for (const [kind, count] of [['patchTemp', 1], ['feelTemp', 1], ['patch', PATCHES], ['feel', FEELS], ['setup', 1]]) {
    const rel = lin - BASE[kind], step = STEP[kind] ?? 0, size = NIB[areaKey(kind)];
    if (rel < 0) continue;
    const n = step ? Math.floor(rel / step) : 0, off = rel - n * step;
    if (n < count && off < size) return { kind, n, off };
  }
  return null;
}
/** The messages that write nibbles to a bulk area, 256 a message, from nibble `from`. */
export function bulkMessages(dev, kind, n, nib, from = 0) {
  const base = BASE[kind] + (STEP[kind] ?? 0) * n + from, out = [];
  for (let o = 0; o < nib.length; o += 256) out.push(dt1(dev, size3(base + o), Array.from(nib.slice(o, o + 256))));
  return out;
}
export const bulkRequest = (dev, kind, n = 0, count = 1, nibbles = null) => rq1(dev, areaAddr(kind, n), nibbles ?? (count > 1 ? STEP[kind] * count : NIB[areaKey(kind)]));

// ------------------------------------------------------------------ packing (Roland's bulk tables, checked against the OS)
const s14 = (d, o) => { const v = (d[o] & 127) | ((d[o + 1] & 127) << 7); return v > 8191 ? v - 16384 : v; };
const put14 = (d, o, v) => { d[o] = v & 127; d[o + 1] = (v >> 7) & 127; };
const s7 = (v) => ((v & 127) ^ 64) - 64;
const sBits = (v, bits) => { const m = 1 << (bits - 1); return ((v & (2 * m - 1)) ^ m) - m; };
/** A sound (a note or a PFM section) of 12 individual values at o -> 14 nibbles. */
function packSound(d, o, level) {
  const [media, inst, , , d1, d2, nuance, out] = d.subarray(o, o + 8), p = s14(d, o + 2) & 0x3ff;
  const asgn = d[o + 9], curve = d[o + 10], off = d[o + 11];
  return [media & 15, ((media >> 4) & 1) | ((curve & 7) << 1), inst & 15, ((inst >> 4) & 7) | ((off & 1) << 3), p & 15, (p >> 4) & 15, d1 & 15, ((d1 >> 4) & 7) | (((p >> 8) & 1) << 3), d2 & 15, ((d2 >> 4) & 7) | (((p >> 9) & 1) << 3), level & 15, nuance & 15, out & 15, asgn & 15];
}
function unpackSound(n, d, o) {
  const p = sBits(n[4] | (n[5] << 4) | ((n[7] >> 3) << 8) | ((n[9] >> 3) << 9), 10);
  d[o] = n[0] | ((n[1] & 1) << 4); d[o + 1] = n[2] | ((n[3] & 7) << 4);
  put14(d, o + 2, p);
  d[o + 4] = n[6] | ((n[7] & 7) << 4); d[o + 5] = n[8] | ((n[9] & 7) << 4);
  d[o + 6] = n[11]; d[o + 7] = n[12]; d[o + 8] = n[10]; d[o + 9] = n[13]; d[o + 10] = (n[1] >> 1) & 7; d[o + 11] = (n[3] >> 3) & 1;
}
const NOTE_NIB = 0x3a, PFM_NIB = NOTE_NIB + 14 * NOTES;
/** A patch (individual form) -> 1410 nibbles. */
export function packPatch(d) {
  const n = new Uint8Array(NIB.patch);
  for (const i of upTo(8)) { n[2 * i] = d[i] & 15; n[2 * i + 1] = (d[i] >> 4) & 7; }
  n[0x10] = d[P.basic + 3] & 1; n[0x12] = d[P.basic] & 15; n[0x13] = d[P.basic + 2] & 15; n[0x14] = d[P.basic + 1] & 15; n[0x15] = (d[P.basic + 1] >> 4) & 7;
  for (const k of upTo(CTRLS)) { const o = P.ctrl + 3 * k; n.set([d[o] & 15, ((d[o] >> 4) & 1) | ((d[o + 2] & 3) << 1), d[o + 1] & 15, (d[o + 1] >> 4) & 7], 0x16 + 4 * k); }
  for (const i of upTo(NOTES)) { const o = P.notes + NOTE_W * i; n.set(packSound(d, o, d[o + 8]), NOTE_NIB + 14 * i); }
  for (const s of upTo(4)) {
    const o = pfmAt(s), b = PFM_NIB + 30 * s, kd = s7(d[o + 9]) & 31, kp = s14(d, o + 7) & 255;
    n.set([d[o] & 15, d[o + 4] & 15, d[o + 1] & 15, (d[o + 1] >> 4) & 7, d[o + 2] & 15, (d[o + 2] >> 4) & 7, d[o + 3] & 15, (d[o + 3] >> 4) & 7, (d[o + 5] & 7) | ((kd & 1) << 3), kd >> 1, d[o + 6] & 15, (d[o + 6] >> 4) & 7, kp & 15, kp >> 4, d[o + 10] & 15, d[o + 11] & 15], b);
    // the 12 values of a PFM sound are those of a note without LEVEL: the nibble of the level holds what address 14 gives
    const snd = Uint8Array.from([...d.subarray(o + 12, o + 20), 0, ...d.subarray(o + 21, o + 24)]);
    n.set(packSound(snd, 0, d[o + 20]), b + 16);
  }
  return n;
}
/** 1410 nibbles -> a patch (individual form). */
export function unpackPatch(nib) {
  const n = Array.from(nib, (v) => v & 15), d = new Uint8Array(P.size);
  for (const i of upTo(8)) d[i] = n[2 * i] | ((n[2 * i + 1] & 7) << 4);
  d[P.basic + 3] = n[0x10] & 1; d[P.basic] = n[0x12]; d[P.basic + 2] = n[0x13]; d[P.basic + 1] = n[0x14] | ((n[0x15] & 7) << 4);
  for (const k of upTo(CTRLS)) { const o = P.ctrl + 3 * k, b = 0x16 + 4 * k; d[o] = n[b] | ((n[b + 1] & 1) << 4); d[o + 2] = (n[b + 1] >> 1) & 3; d[o + 1] = n[b + 2] | ((n[b + 3] & 7) << 4); }
  for (const i of upTo(NOTES)) unpackSound(n.slice(NOTE_NIB + 14 * i, NOTE_NIB + 14 * i + 14), d, P.notes + NOTE_W * i);
  for (const s of upTo(4)) {
    const o = pfmAt(s), b = PFM_NIB + 30 * s, x = n.slice(b, b + 16);
    d[o] = x[0]; d[o + 4] = x[1]; d[o + 1] = x[2] | ((x[3] & 7) << 4); d[o + 2] = x[4] | ((x[5] & 7) << 4); d[o + 3] = x[6] | ((x[7] & 7) << 4);
    d[o + 5] = x[8] & 7; d[o + 9] = sBits((x[8] >> 3) | (x[9] << 1), 5) & 127; d[o + 6] = x[10] | ((x[11] & 7) << 4);
    put14(d, o + 7, sBits(x[12] | (x[13] << 4), 8)); d[o + 10] = x[14]; d[o + 11] = x[15];
    const snd = new Uint8Array(12);
    unpackSound(n.slice(b + 16, b + 30), snd, 0);
    d.set(snd.subarray(0, 8), o + 12); d[o + 20] = snd[8]; d.set(snd.subarray(9, 12), o + 21);
  }
  return d;
}
/** A Feel patch (individual form) -> 352 nibbles. */
export function packFeel(d) {
  const n = new Uint8Array(NIB.feel);
  for (const s of upTo(SETS)) {
    const o = SET_W * s, b = 44 * s;
    n.set([d[o] & 15, ((d[o] >> 4) & 1) | ((d[o + 6] & 7) << 1), d[o + 1] & 15, (d[o + 1] >> 4) & 7, (d[o + 2] & 3) | ((d[o + 3] & 3) << 2), s7(d[o + 0x28]) & 15, d[o + 4] & 15, d[o + 5] & 7], b);
    for (const k of upTo(16)) { const v = s14(d, o + 7 + 2 * k) & 255; n[b + 8 + 2 * k] = v & 15; n[b + 9 + 2 * k] = v >> 4; }
    n[b + 0x28] = d[o + 0x27] & 15; n[b + 0x29] = (d[o + 0x27] >> 4) & 7; n[b + 0x2a] = d[o + 0x29] & 15;
  }
  return n;
}
export function unpackFeel(nib) {
  const n = Array.from(nib, (v) => v & 15), d = new Uint8Array(SIZE.feel);
  for (const s of upTo(SETS)) {
    const o = SET_W * s, b = 44 * s;
    d[o] = n[b] | ((n[b + 1] & 1) << 4); d[o + 6] = (n[b + 1] >> 1) & 7; d[o + 1] = n[b + 2] | ((n[b + 3] & 7) << 4);
    d[o + 2] = n[b + 4] & 3; d[o + 3] = (n[b + 4] >> 2) & 3; d[o + 0x28] = sBits(n[b + 5], 4) & 127; d[o + 4] = n[b + 6]; d[o + 5] = n[b + 7] & 7;
    for (const k of upTo(16)) put14(d, o + 7 + 2 * k, sBits(n[b + 8 + 2 * k] | (n[b + 9 + 2 * k] << 4), 8));
    d[o + 0x27] = n[b + 0x28] | ((n[b + 0x29] & 7) << 4); d[o + 0x29] = n[b + 0x2a];
  }
  return d;
}
/** The nibbles of one offset of a Feel set in the temporary area: [first nibble, [low, high]]. */
export const feelOffsetNibbles = (d, set, k) => { const v = s14(d, SET_W * set + 7 + 2 * k) & 255; return [44 * set + 8 + 2 * k, [v & 15, v >> 4]]; };
/** The Setup (individual form) -> 522 nibbles. */
export function packSetup(d) {
  const n = new Uint8Array(NIB.setup), sw = (i) => d[SU.sw + i] & 1;
  for (const i of upTo(2 * PROGRAMS)) { n[2 * i] = d[i] & 15; n[2 * i + 1] = (d[i] >> 4) & 7; }
  n[0x200] = d[SU.info] & 15; n[0x202] = d[SU.sw + 7] & 7; n[0x204] = d[SU.sw + 8] & 7;
  n[0x206] = sw(0) | ((d[SU.info + 1] & 1) << 1) | (sw(1) << 2) | (sw(2) << 3); n[0x207] = sw(3) | ((d[SU.info + 2] & 1) << 1) | (sw(4) << 2) | (sw(6) << 3); n[0x208] = sw(5);
  return n;
}
export function unpackSetup(nib) {
  const n = Array.from(nib, (v) => v & 15), d = new Uint8Array(SIZE.setup);
  for (const i of upTo(2 * PROGRAMS)) d[i] = n[2 * i] | ((n[2 * i + 1] & 7) << 4);
  d.set([n[0x206] & 1, (n[0x206] >> 2) & 1, (n[0x206] >> 3) & 1, n[0x207] & 1, (n[0x207] >> 2) & 1, n[0x208] & 1, (n[0x207] >> 3) & 1, n[0x202] & 7, n[0x204] & 7], SU.sw);
  d.set([n[0x200], (n[0x206] >> 1) & 1, (n[0x207] >> 1) & 1], SU.info);
  return d;
}
export const pack = { patch: packPatch, feel: packFeel, setup: packSetup };
export const unpack = { patch: unpackPatch, feel: unpackFeel, setup: unpackSetup };

// ------------------------------------------------------------------ the texts of the display
const NOTE_LETTERS = ['C ', 'C#', 'D ', 'D#', 'E ', 'F ', 'F#', 'G ', 'G#', 'A ', 'A#', 'B '];
/** A key as the display names it: "C -" (note 0), "C 0" (12) ... "G 9" (127). */
export const keyName = (n) => `${NOTE_LETTERS[n % 12]}${n < 12 ? '-' : Math.floor(n / 12) - 1}`;
export const patchCode = (v) => (v < 32 ? `I-${two(v + 1)}` : v < 64 ? `C-${two(v - 31)}` : '----');
export const feelCode = (v) => (v < 16 ? `I-${two(v + 1)}` : v < 32 ? `C-${two(v - 15)}` : v === 32 ? 'OFF' : '----');
export const MEDIA = ['**', 'I', ...upTo(30).map((i) => two(i + 1))];
export const OUTS = ['LEFT3', 'LEFT2', 'LEFT1', 'CENTER', 'RIGHT1', 'RIGHT2', 'RIGHT3', 'MULTI1', 'MULTI2', 'MULTI3', 'MULTI4', 'MULTI5', 'MULTI6'];
export const ASGN = ['EXC1', 'EXC2', 'EXC3', 'EXC4', 'EXC5', 'EXC6', 'EXC7', 'EXC8', 'MONO', 'POLY'];
export const CTRL_PRM = ['PITCH', 'DECAY', 'NUANCE', 'PANPOT'];
export const FEEL_PRM = ['VELO', 'PITCH', 'DECAY', 'NUANCE'];
export const REGULAR = ['OFF', 'GROOVE', 'VELOCITY'];
export const MODS = ['OFF', 'DECAY', 'NUANCE'];
export const STEPS = ['1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32'];
const KF = ['-2', '-1', '-1/2', '-1/4', '-1/8', '0', '1/8', '1/4', '1/2', '1', '2'];
export const CTRL_NAMES = ['MOD', ...upTo(8).map((i) => `CTRL${i + 1}`)];
/** An instrument as the display shows it after the media: "50:COWBEL1" (internal), "26" (a ROM card), "**". */
export const instText = (media, inst) => (media === 0 ? '**' : media === 1 ? `${two(inst + 1)}:${INSTS[inst] ?? '???????'}` : two(inst + 1));
export const instLabel = (media, inst) => (media === 0 ? '' : media === 1 ? `I-${two(inst + 1)} ${INSTS[inst] ?? ''}`.trim() : `${MEDIA[media]}-${two(inst + 1)}`);
/** Has the instrument a second decay and NUANCE? (A ROM card's instruments are not known: yes.) */
/** A note's page on the unit: "NOTE 21(A 0)"; with Layer at ON "LAYER29(F 1)-1" for notes 29 to 60 and "LAYER29(F 1)-2" for 77 to 108. */
export const notePage = (layer, n) => (layer && n >= 29 && n <= 60 ? `LAYER${n}(${keyName(n)})-1` : layer && n >= 77 ? `LAYER${n - 48}(${keyName(n - 48)})-2` : `NOTE ${n}(${keyName(n)})`);
export const hasNuance = (media, inst) => media > 1 || (media === 1 && NUANCE.has(inst));

// ------------------------------------------------------------------ parameters
const onOff = [[0, 'OFF'], [1, 'ON']];
const num = (o, min, max, more = {}) => ({ offset: o, len: 1, size: 1, min, max, control: 'number', ...more });
/** A number the unit shows one higher than it stores: the page takes the number of the display. */
const from1 = (o, count, more = {}) => ({ offset: o, len: 1, get: (d) => lim(d[o], 0, count - 1) + 1, set: (d, v) => { d[o] = lim(Math.round(v), 1, count) - 1; }, min: 1, max: count, control: 'number', ...more });
const list = (o, texts, more = {}) => ({ offset: o, len: 1, size: 1, options: opts(texts), control: 'list', ...more });
const sw = (o, more = {}) => ({ offset: o, len: 1, size: 1, options: onOff, control: 'switch', ...more });
const word = (o, min, max, more = {}) => ({ offset: o, len: 2, get: (d) => lim(s14(d, o), min, max), set: (d, v) => put14(d, o, lim(Math.round(v), min, max)), min, max, control: 'number', ...more });
const signed = (o, min, max, more = {}) => ({ offset: o, len: 1, get: (d) => lim(s7(d[o]), min, max), set: (d, v) => { d[o] = lim(Math.round(v), min, max) & 127; }, min, max, control: 'number', ...more });
const times10 = { format: (v) => String(v * 10), parse: (t) => Math.round(Number(String(t).replace(/[^0-9.+-]/g, '')) / 10) };
const MEDIA_HELP = '**: no instrument. I: an internal instrument. 01 to 30: an instrument of a ROM card.';
const instOptions = (media) => upTo(INSTS.length).map((i) => [i, instText(media || 1, i)]);
const media = (o) => list(o, MEDIA, { help: MEDIA_HELP });
const inst = (o) => ({ offset: o + 1, len: 1, size: 1, options: instOptions(1), control: 'list', dynamic: (d) => ({ options: instOptions(d[o]), hidden: d[o] === 0 }), help: 'A ROM card shows the names of its instruments on the unit only.' });
/** The values of a sound from `o` (Media): a note (LEVEL at 8) or a PFM section (nothing there). As the unit, the pages
 * hide Inst with Media at ** (the display shows one item, "**-**:*******"), and the second decay and Nuance without NUANCE. */
function sound(o, level) {
  const nu = (d) => ({ hidden: d[o] === 0 || (d[o] === 1 && !NUANCE.has(d[o + 1])) });
  return [
    ['media', 'Media', media(o)], ['inst', 'Inst', inst(o)],
    ['pitch', 'Pitch', word(o + 2, -480, 480, { ...times10, help: 'Cents, in steps of 10: -4800 to 4800.' })],
    ['decay1', 'Decay', num(o + 4, 0, 127, { help: 'The first number of Decay on the display.' })],
    ['decay2', 'Decay 2', num(o + 5, 0, 127, { dynamic: nu, help: 'The second number of Decay on the display. Only for an instrument that has NUANCE.' })],
    ['nuance', 'Nuance', num(o + 6, 0, 15, { dynamic: nu, help: 'Where the drum is hit. Only some instruments have it.' })],
    ['out', 'Out Asgn', list(o + 7, OUTS, { help: 'LEFT3 to RIGHT3: the place in the stereo output. MULTI1 to MULTI6: an output of its own.' })],
    ...(level ? [['level', 'Level', num(o + 8, 0, 15)]] : []),
    ['asgn', 'Asgn Type', list(o + 9, ASGN, { help: 'POLY: hits sound over each other. MONO: a hit stops the last. EXC1 to EXC8: a hit stops the others of its group.' })],
    ['curve', 'Velo Curve', list(o + 10, upTo(8).map((i) => String(i + 1)))],
    ['noteOff', 'Note Off Rx', sw(o + 11, { help: 'ON: a note off stops the sound.' })],
  ];
}
export const SOUND_KEYS = ['media', 'inst', 'pitch', 'decay1', 'decay2', 'nuance', 'out', 'level', 'asgn', 'curve', 'noteOff'];
export const G = { inst: 'INST BASIC', ctrl: (k) => `INST ${CTRL_NAMES[k]}`, note: (n) => `NOTE ${n}(${keyName(n)})`, basic: 'BASIC', kflw: 'K.FLW', sound: 'SOUND' };
export const SECTIONS = {
  patch: [{ key: 'common', label: 'INST' }, { key: 'notes', label: 'Notes' }, ...upTo(4).map((s) => ({ key: `pfm${s + 1}`, label: `PFM${s + 1}` }))],
  feel: upTo(SETS).map((s) => ({ key: `set${s + 1}`, label: String(s + 1) })),
  setup: [{ key: 'midi', label: 'MIDI' }, ...upTo(8).map((b) => ({ key: `pgm${b}`, label: `PGM ${16 * b + 1}-${16 * b + 16}` }))],
};
export const FG = { assign: 'ASSIGN', regular: 'REGULAR', groove: 'GROOVE', velocity: 'VELOCITY', random: 'RANDOM' };

function patchParams() {
  const out = [], add = (key, label, group, section, p) => out.push({ key, label, group, section, ...p });
  const ch = opts(upTo(16).map((c) => String(c + 1)));
  add('rx', 'Receive Ch', G.inst, 'common', { offset: P.basic, len: 1, size: 1, options: ch, control: 'list', help: 'The channel that plays each note with its own instrument.' });
  add('volume', 'Volume', G.inst, 'common', num(P.basic + 1, 0, 127));
  add('bend', 'Bend Range', G.inst, 'common', num(P.basic + 2, 0, 12, { help: 'Semitones.' }));
  add('layer', 'Layer', G.inst, 'common', sw(P.basic + 3, { help: 'ON: notes 29 to 60 each play a second instrument: that of the note 48 higher (77 to 108).' }));
  for (const k of upTo(CTRLS)) {
    const o = P.ctrl + 3 * k;
    add(`c${k}.media`, 'Media', G.ctrl(k), 'common', media(o));
    add(`c${k}.inst`, 'Inst', G.ctrl(k), 'common', inst(o));
    // CTRL5 to CTRL8 do not change the pitch
    add(`c${k}.prm`, 'Ctrl Prm', G.ctrl(k), 'common', { offset: o + 2, len: 1, size: 1, options: opts(CTRL_PRM).filter(([v]) => k < 5 || v > 0), control: 'list', help: 'What the controller changes in the instrument.' });
  }
  for (const i of upTo(NOTES)) { const n = FIRST_NOTE + i; for (const [k, label, p] of sound(P.notes + NOTE_W * i, true)) add(`n${n}.${k}`, label, G.note(n), 'notes', { ...p, note: n }); }
  for (const s of upTo(4)) {
    const o = pfmAt(s), sec = `pfm${s + 1}`, kf = (at, texts) => list(at, texts);
    add(`p${s}.rx`, 'Receive Ch', G.basic, sec, { offset: o, len: 1, size: 1, options: ch, control: 'list' });
    add(`p${s}.volume`, 'Volume', G.basic, sec, num(o + 1, 0, 127));
    add(`p${s}.low`, 'Key Range L', G.basic, sec, { offset: o + 2, len: 1, size: 1, options: upTo(128).map((v) => [v, keyName(v)]), control: 'list', help: 'The lowest key that plays the section.' });
    add(`p${s}.high`, 'Key Range H', G.basic, sec, { offset: o + 3, len: 1, size: 1, options: upTo(128).map((v) => [v, keyName(v)]), control: 'list', help: 'The highest key that plays the section.' });
    add(`p${s}.bend`, 'Bend Range', G.basic, sec, num(o + 4, 0, 12, { help: 'Semitones.' }));
    add(`p${s}.mod`, 'Mod', G.basic, sec, list(o + 5, MODS, { help: 'What the modulation controller changes.' }));
    add(`p${s}.refer`, 'Refer Note', G.kflw, sec, num(o + 6, 0, 127, { format: (v) => `${v} (${keyName(v)})`, help: 'The key that plays the instrument as it is.' }));
    add(`p${s}.kfPitch`, 'KF Pitch', G.kflw, sec, word(o + 7, -99, 99, { ...times10, help: 'Cents a key: 100 plays semitones.' }));
    add(`p${s}.kfDecay`, 'KF Decay', G.kflw, sec, signed(o + 9, -9, 9));
    add(`p${s}.kfNuance`, 'KF Nuance', G.kflw, sec, kf(o + 10, KF));
    add(`p${s}.kfPan`, 'KF Panpot', G.kflw, sec, kf(o + 11, KF.map((t, i) => (i === 5 ? 'OFF' : t))));
    for (const [k, label, p] of sound(o + 12, false)) add(`p${s}.${k}`, label, G.sound, sec, p);
  }
  return out;
}
function feelParams() {
  const out = [];
  for (const s of upTo(SETS)) {
    const o = SET_W * s, sec = `set${s + 1}`, add = (key, label, group, p) => out.push({ key: `f${s}.${key}`, label, group, section: sec, ...p });
    add('media', 'Media', FG.assign, media(o)); add('inst', 'Inst', FG.assign, inst(o));
    add('prm', 'Ctrl Prm', FG.assign, list(o + 2, FEEL_PRM, { help: 'What the Feel patch changes in the instrument.' }));
    add('regular', 'Regular', FG.regular, list(o + 3, REGULAR, { help: 'GROOVE: the offsets of a groove. VELOCITY: by how hard the note is played.' }));
    add('type', 'Type', FG.groove, from1(o + 4, 16, { help: 'The number of steps in the groove.' }));
    add('step', 'Step', FG.groove, list(o + 5, STEPS, { help: 'The length of a step.' }));
    add('gDepth', 'Depth', FG.groove, from1(o + 6, 8));
    // an offset from -1 to -28 is refused at its individual address (OS 1.04): the offsets go by the bulk area
    for (const k of upTo(16)) add(`ofs${k}`, `Ofs step ${k + 1}`, FG.groove, word(o + 7 + 2 * k, -99, 99, { bulk: [s, k] }));
    add('refer', 'Refer Velo', FG.velocity, num(o + 0x27, 1, 127, { help: 'The velocity that changes nothing.' }));
    add('sens', 'Velo Sens', FG.velocity, signed(o + 0x28, -7, 7));
    add('rDepth', 'Depth', FG.random, num(o + 0x29, 0, 8, { help: '0: no change at random.' }));
  }
  return out;
}
function setupParams() {
  const out = [], add = (key, label, group, section, p) => out.push({ key, label, group, section, ...p });
  ['Pgm Change', 'Volume', 'Pitch Bender', 'Panpot', 'Hold', 'Off Velocity'].forEach((l, i) => add(`sw${i}`, l, 'MIDI', 'midi', sw(SU.sw + i, { help: `ON: the unit takes ${['program changes', 'volume (controller 7)', 'pitch bend', 'pan (controller 10)', 'hold (controller 64)', 'the velocity of note off'][i]}.` })));
  add('stack', 'Stack', 'STACK', 'midi', sw(SU.sw + 6, { help: 'ON: several units share the notes.' }));
  add('units', 'Number of units', 'STACK', 'midi', from1(SU.sw + 7, 8, { help: 'The first number after Stack on the display.' }));
  add('unit', 'Unit number', 'STACK', 'midi', from1(SU.sw + 8, 8, { help: 'The second number after Stack on the display.' }));
  // not in the individual data: the unit reports them in its Setup bulk area and takes no change of them over MIDI
  add('controlCh', 'Control Ch', 'On the unit', 'midi', { offset: SU.info, len: 1, size: 1, options: opts(upTo(16).map((c) => String(c + 1))), control: 'list', readOnly: true, help: 'The channel of program changes. The device ID is this channel less 1.' });
  add('sysex', 'SysEx', 'On the unit', 'midi', sw(SU.info + 1, { readOnly: true }));
  add('protect', 'Mem Protect', 'On the unit', 'midi', sw(SU.info + 2, { readOnly: true, help: 'ON: the unit stores no patch and no Feel patch.' }));
  for (const n of upTo(PROGRAMS)) {
    const group = `PGM #${String(n + 1).padStart(3, '0')}`, section = `pgm${n >> 4}`;
    add(`pgm${n}.patch`, 'Patch', group, section, { offset: SU.patch + n, len: 1, size: 1, program: n, control: 'list', pick: 'patch' });
    add(`pgm${n}.feel`, 'Feel patch', group, section, { offset: SU.feel + n, len: 1, size: 1, program: n, control: 'list', pick: 'feel' });
  }
  return out;
}
const PARAMS = { patch: patchParams(), feel: feelParams(), setup: setupParams() };
export const paramsOf = (k) => PARAMS[k];
/** The message of a parameter: its values at their individual address. */
export const paramMessage = (k, dev, p, d) => dt1(dev, addressOf(k, p.offset), Array.from(d.subarray(p.offset, p.offset + p.len)));

// ------------------------------------------------------------------ data in range, our own start values
const RANGE = {
  sound: [[0, 31], [0, 67], null, null, [0, 127], [0, 127], [0, 15], [0, 12], [0, 15], [0, 9], [0, 7], [0, 1]],
};
const fit = (d, o, r) => { d[o] = lim(d[o] & 127, r[0], r[1]); };
const fit14 = (d, o, min, max) => put14(d, o, lim(s14(d, o), min, max));
function cleanSound(d, o) { RANGE.sound.forEach((r, i) => { if (r) fit(d, o + i, r); }); fit14(d, o + 2, -480, 480); }
/** A copy with every value in the range the unit takes. */
export function clean(k, data) {
  const d = new Uint8Array(SIZE[k]);
  d.set(Array.from(data ?? []).slice(0, SIZE[k]).map((v) => v & 127));
  if (k === 'patch') {
    for (const i of upTo(8)) if (d[i] < 32 || d[i] > 122) d[i] = 32;
    fit(d, P.basic, [0, 15]); fit(d, P.basic + 2, [0, 12]); fit(d, P.basic + 3, [0, 1]);
    for (const c of upTo(CTRLS)) { const o = P.ctrl + 3 * c; fit(d, o, [0, 31]); fit(d, o + 1, [0, 67]); fit(d, o + 2, [c < 5 ? 0 : 1, 3]); }
    for (const i of upTo(NOTES)) cleanSound(d, P.notes + NOTE_W * i);
    for (const s of upTo(4)) {
      const o = pfmAt(s), level = d[o + 20];
      fit(d, o, [0, 15]); fit(d, o + 4, [0, 12]); fit(d, o + 5, [0, 2]); fit14(d, o + 7, -99, 99); d[o + 9] = lim(s7(d[o + 9]), -9, 9) & 127; fit(d, o + 10, [0, 10]); fit(d, o + 11, [0, 10]);
      cleanSound(d, o + 12); d[o + 20] = level & 15;
    }
  } else if (k === 'feel') {
    for (const s of upTo(SETS)) {
      const o = SET_W * s;
      fit(d, o, [0, 31]); fit(d, o + 1, [0, 67]); fit(d, o + 2, [0, 3]); fit(d, o + 3, [0, 2]); fit(d, o + 4, [0, 15]); fit(d, o + 5, [0, 6]); fit(d, o + 6, [0, 7]);
      for (const i of upTo(16)) fit14(d, o + 7 + 2 * i, -99, 99);
      fit(d, o + 0x27, [1, 127]); d[o + 0x28] = lim(s7(d[o + 0x28]), -7, 7) & 127; fit(d, o + 0x29, [0, 8]);
    }
  } else {
    for (const n of upTo(PROGRAMS)) { fit(d, SU.patch + n, [0, 64]); fit(d, SU.feel + n, [0, 33]); }
    for (const i of upTo(7)) fit(d, SU.sw + i, [0, 1]);
    fit(d, SU.sw + 7, [0, 7]); fit(d, SU.sw + 8, [0, 7]);
    fit(d, SU.info, [0, 15]); fit(d, SU.info + 1, [0, 1]); fit(d, SU.info + 2, [0, 1]);
  }
  return d;
}
const text8 = (t) => Array.from(String(t).padEnd(8).slice(0, 8), (c) => c.charCodeAt(0));
const SOUND_START = [0, 0, 0, 0, 32, 32, 8, 3, 15, 9, 0, 0];
/** Our own start values: no instrument on any note. */
export function init(k) {
  const d = new Uint8Array(SIZE[k]);
  if (k === 'patch') {
    d.set(text8('INIT'), 0); d.set([9, 127, 12, 0], P.basic);
    for (const c of upTo(CTRLS)) d[P.ctrl + 3 * c + 2] = c < 5 ? 0 : 1;
    for (const i of upTo(NOTES)) d.set(SOUND_START, P.notes + NOTE_W * i);
    for (const s of upTo(4)) d.set([s, 127, 0, 127, 2, 0, 60, 10, 0, 0, 5, 5, ...SOUND_START.slice(0, 8), 15, ...SOUND_START.slice(9)], pfmAt(s));
  } else if (k === 'feel') {
    for (const s of upTo(SETS)) { const o = SET_W * s; d[o + 4] = 15; d[o + 5] = 4; d[o + 6] = 7; d[o + 0x27] = 64; }
  } else {
    for (const n of upTo(PROGRAMS)) { d[SU.patch + n] = n < 32 ? n : 64; d[SU.feel + n] = 33; }
    d.set([1, 1, 1, 0, 1, 1, 0, 0, 0, 15, 1, 0], SU.sw);
  }
  return d;
}
export const getName = (d) => String.fromCharCode(...Array.from(d.subarray(0, 8), (c) => (c >= 32 && c < 127 ? c : 32))).replace(/\s+$/, '');
export const setName = (d, t) => { const o = Uint8Array.from(d); o.set(text8([...String(t ?? '')].filter((c) => NAME_CHARS.includes(c)).join('')), 0); return o; };
/** The 16 nibbles of a name. */
export const nameNibbles = (d) => upTo(8).flatMap((i) => [d[i] & 15, (d[i] >> 4) & 7]);
export const nameFromNibbles = (n) => getName(Uint8Array.from(upTo(8), (i) => (n[2 * i] & 15) | ((n[2 * i + 1] & 7) << 4)));

/** Puts a data message into an object's data (individual address or the object's temporary bulk area). Returns the new data or null. */
export function apply(k, x, data) {
  if (!x) return null;
  const pl = placeOf(x.addr);
  if (pl) {
    if (pl.key !== k) return null;
    // a long message runs on into the next addresses of its block only
    const d = Uint8Array.from(data);
    d.set(x.data.slice(0, pl.left), pl.at);
    return d;
  }
  const a = areaOf(x.lin);
  if (!a || a.kind !== `${k}Temp`) return null;
  const nib = pack[k](data);
  nib.set(x.data.slice(0, NIB[k] - a.off), a.off);
  return unpack[k](nib);
}
