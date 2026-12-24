// Roland R-8 (OS 2.02) and R-8 MkII (OS 1.0.3): what their SysEx holds, from the units' own operating systems
// (docs/devices/roland-r8.md; tests/roland-r8-emu.test.js runs both and compares).
//
//   F0 41 dev model 11 | 12  a1 a2 a3 a4  size | data  sum F7     model 28h (R-8), 5Eh (MkII); dev = INST SECTION channel - 1
//   00 rr oo oo   setup data, region rr 0-8, one value an address (some values take two addresses: nibbles, low one first)
//   01 00 00 00   the 10 songs as one block of nibbles (roland-r8-seq.js)
//   02 00 00 00   the patterns, 00 02 00 00 (R-8) or 00 04 00 00 (MkII) apart (roland-r8-seq.js)
// The units check no value they take, so everything sent from here is limited first (clean).
import { noteName } from '../../core/music.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const pad2 = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ instruments
const R8_INT = ('DRY_K1 DRY_K2 WOOD_K1 DBLH_K1 DBLH_K2 SOLID_K ROOM_K1 ROOM_K2 MONDO_K WOOD_S1 OPEN_S1 TIGHT_S NICE_S1 FAT_S1 IMPCT_S SNAP_S1 OUCH_S RVB_S1 PICL_S1 RIMSHT1 RIMSHT2 '
  + 'SIDSTK1 SIDSTK2 DRY_T1 DRY_T2 DRY_T3 DRY_T4 ROOM_T1 ROOM_T2 ROOM_T3 ROOM_T4 POWR_T1 POWR_T2 POWR_T3 POWR_T4 DOOM_T1 CLSD_H1 OPEN_H1 PDAL_H1 CRSH_C1 MLLT_C1 RIDE_C1 RDBL_C1 BELL_C1 808CLAP '
  + 'OPEN_D1 TAIKO1 CLAVE1 CABASA1 COWBEL1 TAMBRN1 SHAKER1 MUTE_CG SLAP_CG LOW_CG SLID_CG AGOGO1 OCT_AGG WHISTL1 WHISTL2 CAN1 BACK_S1 BACK_T1 BACK_C1 SPARK1 SURF WHEEL1 REST').split(' ');
// which of them take NUANCE (the SOUND EDIT page shows a second DECAY and a NUANCE for these)
const R8_NUANCE = '11111111111111111111100111111111111011001110011000000001010011001110';
// the R-8 MkII's 200: the name, then * where the instrument takes NUANCE (its wave ROM holds them; Roland's owner's manual lists them)
const MK2_INT = ('AMBO_K* BOING_K* BOTTM_K* DBLH_K3* DEEP_K1* DRY_K1* EZ_K* FACE_K* FLOOR_K* FLOP_K* GATE_K* GATE_K2* HARD_K* HEAVY_K* HOUSE_K* MONDO_K* MUSCL_K* PUNCH_K* ROOM_K1* ROOM_K2* ROOM_K3* '
  + 'ROOM_K4* SNAP_K* SOFT_K* SOLID_K* SQUAS_K* TEKNO_K* VIDEO_K* WOOD_K2* WOOD_K3* 78_K* 808_K* 909_K* '
  + 'BOING_S* BRITE_S* COMBO_S* DANCE_S* ECHO_S* FAT_S1* FUNK_S* GATE_S* HOUSE_S* LA_S* LIGHT_S* NO_SNRS* PICL_S1* PING_S* RADIO_S* REAL_S* RIMSHT1* ROCK_S1* RVB_S1* SHARP_S* SLAM_S* SMALL_S* '
  + 'SOLID_S* TIGHT_S* TRASH_S* VIDEO_S* WOOD_S1* 78_S* 808_S2* 909_S* SWIS_S2 SWIS_S3 SWIS_S4 SLAP_S1* SLAP_S3* SLAP_S4* ROLL_S1 ROLL_S3 SIDSTK1 SIDSTK4 808SIDE 909SIDE '
  + 'ATAK_T1* ATAK_T2* ATAK_T3* ATAK_T4* HOLO_T1* HOLO_T2* HOLO_T3* HOLO_T4* REAL_T1* REAL_T2* REAL_T3* REAL_T4* ROCK_T1* ROCK_T2* ROCK_T3* ROCK_T4* ROOM_T1* ROOM_T2* ROOM_T3* ROOM_T4* '
  + 'SLAP_T1* SLAP_T2* SLAP_T3* SLAP_T4* DOOM_T1 808_T* 909_T* '
  + 'CLSD_H2* OPEN_H2* PDAL_H2 CLSD_H4* OPEN_H4* PDAL_H4 CLSD_H5* OPEN_H5* PDAL_H5 78_CHH* 78_OHH* 808CHH* 808OHH* 909_CHH* 909_OHH* BRCL_H1* BROP_H1* '
  + 'CRSH_C9 CRSHC10 CHINA_C HAND_C1 RIDE_C3* RDBL_C3* BELL_C3 RIVETRD* BRRD_C1* MLLT_C2* '
  + 'COWBEL1 COWBEL2 TAMBRN1 TAMBRN2 BELTREE CASTANE CON_BD2* GONG TIMPAN2* TRIANGL WBLOCK LOW_BG* HIGH_BG* LOW_CG* SLID_CG* SLAP_CG* MUTE_CG LOW_TB* HIGH_TB* CLAVE1 VIBSLAP LNG_GUI SHO_GUI '
  + 'MARACAS SHAKER1 CABASA1 WHISTL1 WHISTL2 AGOGO1 OCT_AGG* OPN_CUI MUT_CUI OPN_PND MUT_PND OPN_SRD MUT_SRD TMBORIM KALIMBA* LOGDRUM STEELDR* TAIKO2* CAN3* 55CLAVE 78_COW 78_TAMB 78_BNG '
  + '78GUIRO 78_MARC 78MBEAT 808COW 808CNG 808CLAV 808MARC 808CLAP '
  + 'FNGSNP2 HIGH_Q RAPNOIS RVB_CLP SCRPUSH SCRPULL SPARK1* WHEEL2* BACK_S1* BACK_T1 BACK_C2 BACK_GO FNGBASS* SLPBASS* AC_BASS* 303BASS* REST').split(' ');

export const COPIES = 26, CARDS = 26, NAME_LEN = 7, SONGS = 10;
/** The characters of a name, as the units' name pages offer them (the backslash shows as a yen sign: left out). */
export const NAME_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!"#$%&()*+,-./:;[]_?';
export const NAME_HELP = 'Letters, digits, spaces and ! " # $ % & ( ) * + , - . / : ; [ ] _ ?';

function model(key, o) {
  const groups = [...o.groups, ['C', COPIES], ['E', CARDS]];
  const codes = groups.flatMap(([g, n]) => upTo(n).map((i) => `${g}${pad2(i + 1)}`));
  const internal = o.names.length, insts = internal + COPIES + CARDS;
  return {
    key, ...o, groups, codes, internal, insts, copyAt: internal, cardAt: internal + COPIES,
    names: [...o.names, ...upTo(COPIES).map((i) => `COPY ${pad2(i + 1)}`), ...upTo(CARDS).map((i) => `CARD${pad2(i + 1)}`)],
    nuance: [...o.nuance, ...Array(COPIES + CARDS).fill(true)],
    // a 14-bit instrument number takes two addresses on the MkII (low nibble first), one on the R-8
    iw: o.wide ? 2 : 1,
  };
}
export const MODELS = {
  r8: model('r8', {
    id: 'roland-r8', name: 'R-8', os: '2.02', model: 0x28, wide: false, groups: [['I', 68]], names: R8_INT, nuance: [...R8_NUANCE].map((c) => c === '1'),
    patterns: 100, patStep: 2, bankLabels: [''], sizes: [0x4b0, 0xd0, 0xa32, 0x300, 0x2e0, 0x54, 0x78, 0x197, 0x22c], feel: 0x5c,
    onePattern: false, // a request for one pattern always answers with pattern 00 (OS 2.02 loses the number): all 100 are read
    excl: 'MIDI, 4 FUNCTION, SELECT until EXCLSV RX shows, +1/ON',
  }),
  mk2: model('mk2', {
    id: 'roland-r8mk2', name: 'R-8 MkII', os: '1.0.3', model: 0x5e, wide: true, groups: [['K', 33], ['S', 42], ['T', 27], ['H', 17], ['Y', 10], ['P', 54], ['X', 12], ['B', 4], ['R', 1]],
    names: MK2_INT.map((n) => n.replace('*', '')), nuance: MK2_INT.map((n) => n.endsWith('*')),
    patterns: 200, patStep: 4, bankLabels: ['A', 'B'], sizes: [0x9d8, 0xea, 0x9ca, 0x300, 0x320, 0xa8, 0xfc, 0x330, 6], feel: 0x64,
    onePattern: true,
    excl: 'MIDI, 4 FUNCTION, SELECT until EXCLSV RX shows, +1/ON',
  }),
};
/** "I01" / "K01": the group letter and number the unit shows in front of an instrument. */
export const instCode = (m, n) => m.codes[n] ?? `#${n}`;
/** The 26 copy instrument names in a "sounds" object's data, or null. */
export const copyNames = (m, d) => (d && d.length >= LAYOUT(m).sounds.size ? upTo(COPIES).map((i) => getCopyName(m, d, i)) : null);
export function instName(m, n, copies = null) { return n >= m.copyAt && n < m.cardAt && copies ? copies[n - m.copyAt] : m.names[n] ?? ''; }
export const instLabel = (m, n, copies = null) => `${instCode(m, n)} ${instName(m, n, copies)}`.trim();

// ------------------------------------------------------------------ messages
export const checksum = (body) => (128 - (body.reduce((a, x) => a + x, 0) & 127)) & 127;
export const message = (m, dev, cmd, body) => [0xf0, 0x41, dev & 15, m.model, cmd, ...body, checksum(body), 0xf7];
export const addr4 = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
export const regionAddr = (r, off = 0) => (r << 14) + off;
export const SONG_ADDR = 1 << 21, PATTERN_ADDR = 2 << 21;
export const request = (m, dev, addr, size) => message(m, dev, 0x11, [...addr4(addr), ...addr4(size)]);
/** DT1 messages for `data` from `addr` on, 256 values a message as the units send them. */
export function write(m, dev, addr, data, chunk = 256) {
  const out = [];
  for (let i = 0; i < data.length; i += chunk) out.push(message(m, dev, 0x12, [...addr4(addr + i), ...Array.from(data.slice(i, i + chunk))]));
  return out;
}
export const isOwn = (m, raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === m.model && raw.length >= 12 && raw[raw.length - 1] === 0xf7 && (raw[4] === 0x11 || raw[4] === 0x12);
/** A DT1 of this model: { dev, addr, data, region, off } (region 9: songs, 10: patterns), or null. */
export function parse(m, raw) {
  if (!isOwn(m, raw) || raw[4] !== 0x12) return null;
  const body = Array.from(raw.slice(5, -2));
  if (checksum(body) !== raw[raw.length - 2]) return null;
  const addr = (body[0] << 21) | (body[1] << 14) | (body[2] << 7) | body[3], data = body.slice(4);
  if (body[0] === 0) return body[1] < 9 ? { dev: raw[2], addr, data, region: body[1], off: addr & 0x3fff } : null;
  return { dev: raw[2], addr, data, region: body[0] === 1 ? 9 : 10, off: addr - (body[0] === 1 ? SONG_ADDR : PATTERN_ADDR) };
}

// ------------------------------------------------------------------ value texts, as the displays write them
export const OUTPUTS = ['LEFT 3', 'LEFT 2', 'LEFT 1', 'CENTER', 'RIGHT1', 'RIGHT2', 'RIGHT3', 'MULTI1', 'MULTI2', 'MULTI3', 'MULTI4', 'MULTI5', 'MULTI6', 'MULTI7', 'MULTI8'];
export const PANS = [...OUTPUTS.slice(0, 7), 'OFF'];
export const ASSIGNS = ['EXC1', 'EXC2', 'EXC3', 'EXC4', 'EXC5', 'EXC6', 'EXC7', 'EXC8', 'MONO', 'POLY'];
export const STEPS = ['1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32'];
export const ROLLS = [...STEPS, '1/48', 'HIGH', 'VELO'];
export const SYNCS = ['INTERNAL', 'MIDI', 'TAPE'];
export const METRO_MODES = ['EVER OFF', 'EMPTY REC', 'EVERY REC']; // the MkII writes OFF for the first
export const CTRL_PARAMS = ['PITCH', 'DECAY', 'NUANCE', 'PAN', 'OFF'];
export const PFM_PARAMS = ['PITCH', 'DECAY', 'NUANCE', 'PAN'];
export const PFM_CTRL_PARAMS = ['OFF', 'DECAY', 'NUANCE', 'PAN'];
export const CONTROLS = ['MODUL', 'CTRL-1', 'CTRL-2', 'CTRL-3', 'CTRL-4', 'CTRL-5', 'CTRL-6', 'CTRL-7', 'CTRL-8', 'OFF'];
export const FEEL_KINDS = ['VELO', 'DECAY', 'PITCH', 'NUANCE']; // the order of the switch bits and of the RANDOM values
export const FEEL_PAGES = { VELO: 'VELOCITY FEEL', DECAY: 'DECAY FEEL', PITCH: 'PITCH FEEL', NUANCE: 'NUANCE FEEL' };
export const BANKS = ['A', 'B', 'C', 'D', 'E', 'M'];
/** The keys of a users function (R-8), by the number MIDI carries; 52 ends the function. */
export const FUNCTION_KEYS = ['SONG', 'PTN', 'MIDI', 'ASGN', 'CARD', 'UTIL', 'SND', 'PFM', 'FEEL', 'PAD', 'MLT', 'SCP', 'CUR<', 'PAGE', 'CUR>', 'TMP', 'LVL', 'N7', 'N8', 'N9', 'N4', 'N5', 'N6', 'N1', 'N2', 'N3', 'EXIT', 'N0', 'ENTR',
  'PAR<', 'SEL', 'PAR>', 'S/S', 'ROLL', 'FLAM', 'SHFT', ...upTo(16).map((i) => `PD${i + 1}`)];
export const NO_KEY = 52;
const opts = (list, from = 0) => list.map((l, i) => [i + from, l]);
const channels = upTo(16).map((c) => [c, String(c + 1)]);
const onOff = [[0, 'OFF'], [1, 'ON']];
const signed = (v, w = 2) => (v > 0 ? '+' : v < 0 ? '-' : ' ') + String(Math.abs(v)).padStart(w, '0');

// ------------------------------------------------------------------ the pages: which addresses each holds
// An object's data is the values of its address ranges, one after the other, as the unit sends them.
const cache = new Map();
/** { sounds, pads, feel, midi, system }: each { segs: [{ region, off, size, at }], size }. */
export function LAYOUT(m) {
  if (cache.has(m.key)) return cache.get(m.key);
  const N = m.insts, w = m.iw, mk = (segs) => { let at = 0; const s = segs.map(([region, off, size, fixed = false]) => { const x = { region, off, size, at, fixed }; at += size; return x; }); return { segs: s, size: at }; };
  const txAt = 0, rxAt = N, noteAt = N + 4, fnAt = noteAt + 2 * N;
  const l = {
    // sound parameters, levels, transmit channels, note numbers, copy instruments
    sounds: mk([[0, 0, 10 * N], [6, 0, N], [7, txAt, N], [7, noteAt, 2 * N], [1, 0, m.sizes[1]]]),
    // pad instruments, DISPLAY ASSIGN, the MULTI instrument; performance parameters
    pads: mk([[5, 0, m.sizes[5]], [3, 0, 0x300]]),
    feel: mk([[4, 0, m.sizes[4]]]),
    // receive channels of the PFM sections; function switch, controllers, PFM sections
    midi: mk([[7, rxAt, 4], [7, fnAt, m.sizes[7] - fnAt]]),
    // sync, roll, metronome (R-8: users functions and macro notes too); the ROM card's number and name (read only)
    system: mk([[8, 0, m.sizes[8]], [2, 0, 10, true]]),
  };
  cache.set(m.key, l);
  return l;
}
/** The address of a place in an object's data, or null (past its end). */
export function addressOf(m, key, at) {
  const s = LAYOUT(m)[key].segs.find((x) => at >= x.at && at < x.at + x.size);
  return s ? regionAddr(s.region, s.off + at - s.at) : null;
}
/** The object data a DT1 message belongs to: [{ key, at, data }] (a message can span two pages' ranges). */
export function placesOf(m, x) {
  const out = [];
  if (!x || x.region > 8) return out;
  for (const [key, l] of Object.entries(LAYOUT(m))) for (const s of l.segs) {
    if (s.region !== x.region) continue;
    const from = Math.max(x.off, s.off), to = Math.min(x.off + x.data.length, s.off + s.size);
    if (from < to) out.push({ key, at: s.at + from - s.off, data: x.data.slice(from - x.off, to - x.off) });
  }
  return out;
}
/** Put a DT1 message's values into an object's data; -> the data (a copy) or null when none belongs to it. */
export function apply(m, key, x, d) {
  const mine = placesOf(m, x).filter((p) => p.key === key);
  if (!mine.length) return null;
  const out = Uint8Array.from(d ?? init(m, key));
  for (const p of mine) out.set(p.data, p.at);
  return out;
}
/** The messages that write an object's whole data (ranges the unit only reports are left out). */
export const messagesOf = (m, key, dev, d) => LAYOUT(m)[key].segs.filter((s) => !s.fixed).flatMap((s) => write(m, dev, regionAddr(s.region, s.off), d.subarray(s.at, s.at + s.size)));
/** The message of one setting: its own addresses only. */
export const paramMessage = (m, key, dev, p, d) => write(m, dev, addressOf(m, key, p.offset), d.subarray(p.offset, p.offset + p.len));

// ------------------------------------------------------------------ value kinds
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
// pitch in 10-cent steps: three nibbles (low first) and a sign
const pitchGet = (o) => (d) => { const v = lim((d[o] & 15) | ((d[o + 1] & 15) << 4) | ((d[o + 2] & 1) << 8), 0, 480); return d[o + 3] & 1 ? -v : v; };
const pitchSet = (o) => (d, v) => { const a = lim(Math.abs(Math.round(v)), 0, 480); d[o] = a & 15; d[o + 1] = (a >> 4) & 15; d[o + 2] = a >> 8; d[o + 3] = v < 0 && a ? 1 : 0; };
const pitchText = (v) => (v > 0 ? '+' : v < 0 ? '-' : ' ') + String(Math.abs(v) * 10).padStart(4, '0');
const pitch = (o) => ({ offset: o, len: 4, get: pitchGet(o), set: pitchSet(o), min: -480, max: 480, format: pitchText, parse: (t) => Math.round(Number(String(t).replace(/[^0-9.+-]/g, '')) / 10), control: 'number', help: 'Cents, in steps of 10: -4800 to +4800.' });
// an instrument number: one address, or two nibbles (low first)
const instGet = (m, o) => (m.wide ? (d) => (d[o] & 15) | ((d[o + 1] & 15) << 4) : (d) => d[o]);
const instSet = (m, o) => (m.wide ? (d, v) => { d[o] = v & 15; d[o + 1] = (v >> 4) & 15; } : (d, v) => { d[o] = v; });
const names = new Map();
/** The instruments as a list; the copy instruments carry the names read from the unit. */
export function instOptions(m, ctx = null) {
  const copies = copyNames(m, ctx?.loaded?.has?.('sounds') ? ctx.data?.sounds : null), key = `${m.key}|${copies ? copies.join('|') : ''}`;
  if (!names.has(key)) { if (names.size > 40) names.clear(); names.set(key, upTo(m.insts).map((n) => [n, instLabel(m, n, copies)])); }
  return names.get(key);
}
const notCopy = (m) => ([n]) => n < m.copyAt || n >= m.cardAt;
const inst = (m, o, sources = false) => ({ offset: o, len: m.iw, get: instGet(m, o), set: instSet(m, o), options: sources ? instOptions(m).filter(notCopy(m)) : instOptions(m), control: 'list', ...(sources ? {} : { dynamic: (_d, ctx) => ({ options: instOptions(m, ctx) }) }) });
const s7 = (o, min = -63, max = 63) => ({ offset: o, len: 1, get: (d) => lim(((d[o] & 127) ^ 64) - 64, min, max), set: (d, v) => { d[o] = v & 127; }, min, max, format: (v) => signed(v), control: 'number' });
const s4 = (o) => ({ offset: o, len: 1, get: (d) => lim(((d[o] & 15) ^ 8) - 8, -7, 7), set: (d, v) => { d[o] = v & 15; }, min: -7, max: 7, format: (v) => signed(v), control: 'number' });
// a value and its sign in two addresses
const pair = (o, max) => ({ offset: o, len: 2, get: (d) => (d[o + 1] & 1 ? -1 : 1) * lim(d[o], 0, max), set: (d, v) => { d[o] = lim(Math.abs(v), 0, max); d[o + 1] = v < 0 ? 1 : 0; }, min: -max, max, format: (v) => signed(v), control: 'number' });
const list = (o, texts, from = 0) => ({ offset: o, len: 1, size: 1, options: opts(texts, from), control: 'list' });
const num = (o, min, max, more = {}) => ({ offset: o, len: 1, size: 1, min, max, control: 'number', ...more });
const bit = (o, n) => ({ offset: o, len: 1, size: 1, shift: n, bits: 1, options: onOff, control: 'switch' });
// a note number and its switch in two addresses; -1 is OFF
const NOTE_OPTIONS = [[-1, 'OFF'], ...upTo(128).map((n) => [n, `${String(n).padStart(3, '0')} (${noteName(n)})`])];
// a note number and its switch; the units keep number 0 with the switch off
const note = (o) => ({ offset: o, len: 2, get: (d) => (d[o + 1] & 1 ? d[o] & 127 : -1), set: (d, v) => { if (v < 0) d[o] = d[o + 1] = 0; else { d[o] = v & 127; d[o + 1] = 1; } }, options: NOTE_OPTIONS, control: 'list' });

// ------------------------------------------------------------------ Instruments
export const soundAt = (m, n) => 10 * n;
export const getCopyName = (m, d, i) => { const o = LAYOUT(m).sounds.segs[4].at + COPIES * m.iw + NAME_LEN * i; return String.fromCharCode(...Array.from(d.subarray(o, o + NAME_LEN), (c) => (c >= 32 && c < 127 ? c : 32))).replace(/\s+$/, ''); };
export function setCopyName(m, d, i, text) {
  const out = Uint8Array.from(d), o = LAYOUT(m).sounds.segs[4].at + COPIES * m.iw + NAME_LEN * i;
  const clean = [...String(text ?? '')].filter((c) => NAME_CHARS.includes(c)).slice(0, NAME_LEN).join('').padEnd(NAME_LEN);
  for (let k = 0; k < NAME_LEN; k++) out[o + k] = clean.charCodeAt(k);
  return out;
}
export const G = { sound: 'SOUND EDIT', level: 'LEVEL ADJUST', midi: 'MIDI', copy: 'COPY' };
function soundParams(m) {
  const [, lv, tx, nt, cp] = LAYOUT(m).sounds.segs, out = [];
  for (const n of upTo(m.insts)) {
    const o = 10 * n, section = `i${n}`, add = (key, label, group, p) => out.push({ key: `${key}_${n}`, label, group, section, inst: n, ...p });
    add('pitch', 'PITCH', G.sound, pitch(o));
    add('decay', 'DECAY', G.sound, num(o + 4, 0, 127, { help: 'The left number of DECAY on the display.' }));
    if (m.nuance[n]) {
      add('decay2', 'DECAY 2', G.sound, num(o + 5, 0, 127, { help: 'The right number of DECAY on the display. Only instruments that take NUANCE have it.' }));
      add('nuance', 'NUANCE', G.sound, num(o + 6, 0, 15));
    }
    add('output', 'OUTPUT', G.sound, list(o + 7, OUTPUTS));
    add('assign', 'ASSIGN', G.sound, list(o + 8, ASSIGNS));
    add('curve', 'CURVE', G.sound, num(o + 9, 0, 7, { bias: -1, min: 1, max: 8 }));
    add('level', 'LEVEL', G.level, num(lv.at + n, 0, 15));
    add('tx', 'TRANSMIT CHANNEL', G.midi, { ...list(tx.at + n, upTo(16).map((c) => String(c + 1))) });
    add('note', 'NOTE NUMBER', G.midi, { ...note(nt.at + 2 * n), help: 'The note this instrument sends and plays from. OFF: none.' });
    if (n >= m.copyAt && n < m.cardAt) add('source', 'Source', G.copy, { ...inst(m, cp.at + m.iw * (n - m.copyAt), true), help: 'The instrument this copy plays. Select an internal or card instrument.' });
  }
  return out;
}
export const soundSections = (m) => upTo(m.insts).map((n) => ({ key: `i${n}`, label: instLabel(m, n) }));

// ------------------------------------------------------------------ Pads
export const padAt = (m, bank, pad) => LAYOUT(m).pads.segs[1].at + 8 * (16 * bank + pad);
export const padInstAt = (m, bank, pad) => m.iw * (16 * bank + pad);
export const padCode = (bank, pad) => `${BANKS[bank]}-${pad2(pad + 1)}`;
export const getPadInst = (m, d, bank, pad) => instGet(m, bank < 5 ? padInstAt(m, bank, pad) : m.iw * 83)(d);
function padParams(m) {
  const out = [], w = m.iw;
  for (const b of upTo(6)) for (const p of upTo(16)) {
    const group = padCode(b, p), section = BANKS[b], o = padAt(m, b, p), add = (key, label, q) => out.push({ key: `${key}${BANKS[b]}${p}`, label, group, section, bank: b, pad: p, ...q });
    if (b < 5) add('inst', 'INST', inst(m, padInstAt(m, b, p)));
    add('pitch', 'PITCH', pitch(o));
    add('decay', 'DECAY', s7(o + 4));
    add('nuance', 'NUANCE', s4(o + 5));
    add('pan', 'PAN', { ...list(o + 6, PANS), help: 'OFF: the instrument\'s own OUTPUT.' });
  }
  out.push({ key: 'multi', label: 'INST', group: 'MULTI ASSIGN', section: 'M', ...inst(m, w * 83), help: 'The instrument that all 16 pads play while MULTI is on.' });
  for (const k of upTo(3)) out.push({ key: `disp${k + 2}`, label: `INST${k + 2}`, group: 'DISPLAY ASSIGN', section: 'disp', ...inst(m, w * (80 + k)) });
  return out;
}
export const padSections = [...BANKS.map((b) => ({ key: b, label: b === 'M' ? 'MULTI' : `PAD BANK ${b}` })), { key: 'disp', label: 'DISPLAY ASSIGN' }];

// ------------------------------------------------------------------ Feel
/** Where the values of a feel patch are, by model (the MkII keeps the instruments as nibble pairs). */
export function feelMap(m) {
  const w = m.iw, sw = 8 * w;
  return { inst: 0, sw, rnd: sw + 8, prob: sw + 9, depth: sw + 13, grv: sw + 17, type: sw + 18, step: sw + 19, offs: sw + 20 };
}
export const FG = { groove: 'GROOVE', inst: (k) => `INST${k + 1}` };
function feelParams(m) {
  const out = [], f = feelMap(m);
  for (const n of upTo(8)) {
    const base = m.feel * n, section = `f${n}`, add = (key, label, group, p) => out.push({ key: `${key}_${n}`, label, group, section, ...p, offset: p.offset });
    for (const [k, kind] of FEEL_KINDS.entries()) {
      const group = FEEL_PAGES[kind];
      add(`grv${kind}`, 'GRV', group, bit(base + f.grv, k));
      add(`rnd${kind}`, 'RND', group, bit(base + f.rnd, k));
      add(`prob${kind}`, 'PROB', group, num(base + f.prob + k, 1, 8));
      add(`depth${kind}`, 'DEPTH', group, num(base + f.depth + k, 1, 4));
    }
    add('type', 'TYPE', FG.groove, num(base + f.type, 1, 8, { help: 'The number of steps in the groove.' }));
    add('step', 'STEP', FG.groove, list(base + f.step, STEPS, 1));
    for (const [k, kind] of FEEL_KINDS.entries()) for (const s of upTo(8)) add(`g${kind}${s}`, `${kind} step ${s + 1}`, FG.groove, pair(base + f.offs + 16 * k + 2 * s, kind === 'NUANCE' ? 7 : 99));
    for (const k of upTo(8)) {
      add(`inst${k}`, 'INST', FG.inst(k), inst(m, base + f.inst + m.iw * k));
      for (const [b, kind] of FEEL_KINDS.entries()) add(`sw${kind}${k}`, kind, FG.inst(k), bit(base + f.sw + k, b));
    }
  }
  return out;
}
export const feelSections = upTo(8).map((n) => ({ key: `f${n}`, label: `FEEL ${n}` }));

// ------------------------------------------------------------------ MIDI
function midiParams(m) {
  const out = [], w = m.iw, fn = 4, ctl = fn + 1, pfm = ctl + 9 * (w + 1), size = w + 5;
  const add = (key, label, group, section, p) => out.push({ key, label, group, section, ...p });
  for (const [k, l] of ['CH MESSAGE', 'NOTE OFF', 'PANPOT', 'PGM CHANGE'].entries()) add(`fn${k}`, l, 'FUNCTION SWITCH', 'common', bit(fn, k));
  for (const [k, l] of CONTROLS.slice(0, 9).entries()) {
    add(`cInst${k}`, 'INST', `CTRL CHANGE ${l}`, 'common', inst(m, ctl + (w + 1) * k));
    // PITCH is not offered for CTRL-5 to CTRL-8
    add(`cParam${k}`, 'PARAM', `CTRL CHANGE ${l}`, 'common', { offset: ctl + (w + 1) * k + w, len: 1, size: 1, options: opts(CTRL_PARAMS).filter(([v]) => k < 5 || v > 0), control: 'list' });
  }
  for (const s of upTo(4)) {
    const o = pfm + size * s, section = `pfm${s}`, group = `PFM SECTION ${s + 1}`;
    add(`rx${s}`, 'RECEIVE CHANNEL', group, section, { offset: s, len: 1, size: 1, options: [...channels, [16, 'OFF']], control: 'list' });
    add(`pInst${s}`, 'INST', group, section, inst(m, o));
    // as on the panel, a new PARAM sets KYBD FL to its start value: 100 for PITCH, 1 for the others
    add(`pParam${s}`, 'PARAM', group, section, { ...list(o + w, PFM_PARAMS), help: 'What the keys change from note to note. A new PARAM sets KYBD FL to its start value.', with: (d) => { d[o + w + 2] = d[o + w] ? 1 : 10; return [`pKybd${s}`]; }, after: () => null });
    add(`pCenter${s}`, 'CENTER', group, section, { ...num(o + w + 1, 0, 127, { format: (v) => `${String(v).padStart(3, '0')} (${noteName(v)})` }), help: 'The key that plays the instrument as it is.' });
    // PITCH: 000 to 990; DECAY, NUANCE and PAN: 0 to 9
    add(`pKybd${s}`, 'KYBD FL', group, section, { ...num(o + w + 2, 0, 99, { format: (v) => String(v * 10).padStart(3, '0'), help: 'Keyboard follow: how much a key changes PARAM.' }), dynamic: (d) => (d[o + w] ? { max: 9, format: (v) => String(v) } : {}) });
    add(`pControl${s}`, 'CONTROL', group, section, list(o + w + 3, CONTROLS));
    add(`pCParam${s}`, 'CONTROL PARAM', group, section, { ...list(o + w + 4, PFM_CTRL_PARAMS), help: 'What the controller of CONTROL changes.' });
  }
  return out;
}
export const midiSections = [{ key: 'common', label: 'MIDI' }, ...upTo(4).map((s) => ({ key: `pfm${s}`, label: `PFM SECTION ${s + 1}` }))];

// ------------------------------------------------------------------ System
export const FUNC_AT = 6, MACRO_AT = 0xa6, MACRO = 39;
function systemParams(m) {
  const out = [], card = LAYOUT(m).system.segs[1].at, add = (key, label, group, section, p) => out.push({ key, label, group, section, ...p });
  add('sync', 'SYNC MODE', 'SYNC MODE SELECT', 'main', list(0, SYNCS));
  add('roll', 'RESOLUTION', 'ROLL SET', 'main', list(1, m.wide ? ROLLS.slice(0, 9) : ROLLS, 1));
  add('mInt', 'INTVL', 'METRONOME SET', 'main', list(2, m.wide ? STEPS : ROLLS.slice(0, 9), 1));
  add('mMode', 'MODE', 'METRONOME SET', 'main', list(3, m.wide ? ['OFF', ...METRO_MODES.slice(1)] : METRO_MODES));
  add('mLevel', 'LEVEL', 'METRONOME SET', 'main', num(4, 0, 15));
  add('mOut', 'OUTPUT', 'METRONOME SET', 'main', list(5, OUTPUTS));
  add('cardName', 'Name', 'ROM card', 'main', { offset: card + 2, len: 8, readOnly: true, control: 'text', get: (d) => (d[card] >= 0x7f ? '' : String.fromCharCode(...Array.from(d.subarray(card + 2, card + 10), (c) => (c >= 32 && c < 127 ? c : 32))).trim()), format: (v) => v || 'No card data', help: 'The Sound ROM card whose instruments the unit read with LOAD ROM.' });
  if (m.sizes[8] <= 6) return out;
  for (const f of upTo(10)) for (const k of upTo(16)) add(`f${f}_${k}`, `LINE ${pad2(k + 1)}`, `FUNCTION ${f}`, 'func', { ...list(FUNC_AT + 16 * f + k, [...FUNCTION_KEYS, '(end)']), help: 'A key the function presses. (end) stops it.' });
  for (const n of upTo(10)) {
    const o = MACRO_AT + MACRO * n, group = `MACRO ${n}`;
    add(`mSteps${n}`, 'Steps', group, 'macro', num(o, 2, 16));
    for (const s of upTo(16)) {
      const at = o + 1 + (s >> 2), mask = 1 << (s & 3);
      // a step: off, a note, or a flam (two bits in two rows of nibbles)
      add(`mNote${n}_${s}`, `NOTE step ${s + 1}`, group, 'macro', { offset: o + 1, len: 8, get: (d) => (d[at] & mask ? (d[at + 4] & mask ? 2 : 1) : 0), set: (d, v) => { d[at] = (d[at] & ~mask & 15) | (v ? mask : 0); d[at + 4] = (d[at + 4] & ~mask & 15) | (v === 2 ? mask : 0); }, options: [[0, 'OFF'], [1, 'ON'], [2, 'FLAM']], control: 'list' });
      // step 1 plays at the velocity of the pad itself; a step that is OFF has no RVL (the unit shows "**")
      add(`mVel${n}_${s}`, `RVL step ${s + 1}`, group, 'macro', s ? { ...pair(o + 9 + 2 * (s - 1), 99), dynamic: (d) => ({ hidden: !(d[at] & mask) }) } : { offset: o, len: 1, get: () => 0, set: () => {}, min: -99, max: 99, control: 'number', dynamic: () => ({ hidden: true }) });
    }
  }
  return out;
}
export const systemSections = (m) => (m.sizes[8] > 6 ? [{ key: 'main', label: 'System' }, { key: 'func', label: 'FUNCTION' }, { key: 'macro', label: 'MACRO' }] : null);

const built = new Map();
/** The settings of a page: [{ key, label, group, section, offset, len, ... }]. */
export function paramsOf(m, key) {
  const id = `${m.key}.${key}`;
  if (!built.has(id)) built.set(id, { sounds: soundParams, pads: padParams, feel: feelParams, midi: midiParams, system: systemParams }[key](m));
  return built.get(id);
}

// ------------------------------------------------------------------ new data and limits
/** A page's data as the unit has it after INITIALIZE, as far as the editor needs it (never sent by itself). */
export function init(m, key) {
  const l = LAYOUT(m), d = new Uint8Array(l[key].size), ps = paramsOf(m, key), by = (k) => ps.find((p) => p.key === k);
  const put = (k, v) => { const p = by(k); if (p?.set) p.set(d, v); else if (p) d[p.offset] = (v + (p.bias ?? 0)) << (p.shift ?? 0) | (p.shift ? d[p.offset] : 0); };
  if (key === 'sounds') {
    for (const n of upTo(m.insts)) { d[10 * n + 6] = 8; d[10 * n + 7] = 3; d[10 * n + 8] = 9; d[10 * n + 9] = 1; d[l.sounds.segs[1].at + n] = 15; d[l.sounds.segs[2].at + n] = 9; }
    for (const i of upTo(COPIES)) d.set(setCopyName(m, d, i, `COPY ${pad2(i + 1)}`));
  } else if (key === 'pads') {
    for (const b of upTo(6)) for (const p of upTo(16)) d[padAt(m, b, p) + 6] = 7;
  } else if (key === 'feel') {
    const f = feelMap(m);
    for (const n of upTo(8)) { const o = m.feel * n; for (const k of upTo(4)) { d[o + f.prob + k] = 1; d[o + f.depth + k] = 1; } d[o + f.type] = 4; d[o + f.step] = 3; }
  } else if (key === 'midi') {
    for (const s of upTo(4)) { put(`rx${s}`, 16); put(`pCenter${s}`, 60); put(`pControl${s}`, 9); }
    d[4] = 0x0d;
    for (const k of upTo(9)) put(`cParam${k}`, 4);
  } else if (key === 'system') {
    d.set([0, 5, 1, 1, 8, 3]);
    if (m.sizes[8] > 6) { d.fill(NO_KEY, FUNC_AT, FUNC_AT + 160); for (const n of upTo(10)) d[MACRO_AT + MACRO * n] = 4; }
    d[l.system.segs[1].at] = 0x7f; d.fill(0x2d, l.system.segs[1].at + 2);
  }
  return d;
}
/** The data with every value inside what the unit's own pages allow (the units take anything). */
export function clean(m, key, data) {
  const l = LAYOUT(m)[key], d = new Uint8Array(l.size);
  d.set(Uint8Array.from(data ?? []).subarray(0, l.size));
  for (const p of paramsOf(m, key)) {
    if (p.readOnly) continue;
    if (p.get) { p.set(d, optionOr(p, p.get(d))); continue; }
    const mask = ((1 << (p.bits ?? 8)) - 1) << (p.shift ?? 0), raw = (d[p.offset] & mask) >> (p.shift ?? 0);
    const v = optionOr(p, raw - (p.bias ?? 0)) + (p.bias ?? 0);
    d[p.offset] = (d[p.offset] & ~mask & 255) | ((v << (p.shift ?? 0)) & mask);
  }
  if (key === 'sounds') {
    for (const n of upTo(m.insts)) { for (const k of [0, 1, 2, 3, 5, 6]) d[10 * n + k] &= k === 5 ? 127 : 15; d[10 * n + 2] &= 1; d[10 * n + 3] &= 1; }
    for (const i of upTo(COPIES)) { const o = LAYOUT(m).sounds.segs[4].at + COPIES * m.iw + NAME_LEN * i; for (let k = 0; k < NAME_LEN; k++) if (!NAME_CHARS.includes(String.fromCharCode(d[o + k]))) d[o + k] = 32; }
    // a copy plays an instrument that is not a copy itself
    for (const p of paramsOf(m, key)) if (p.key.startsWith('source') && p.get(d) >= m.copyAt && p.get(d) < m.cardAt) p.set(d, 0);
  }
  if (key === 'pads') for (const b of upTo(6)) for (const p of upTo(16)) d[padAt(m, b, p) + 7] = 0;
  if (key === 'midi') {
    d[4] &= 15; // EXCLSV RX is not in the message; a value above 15 would switch all four off
    for (const p of paramsOf(m, key)) if (p.dynamic && p.key.startsWith('pKybd')) d[p.offset] = Math.min(d[p.offset], p.dynamic(d).max ?? 99);
  }
  return d;
}
function optionOr(p, v) {
  if (p.options) return p.options.some(([o]) => o === v) ? v : p.options[Math.min(p.options.length - 1, Math.max(0, p.options.findIndex(([o]) => o >= v)))][0];
  return lim(v, p.min ?? 0, p.max ?? 127);
}

// ------------------------------------------------------------------ what kind of drum an instrument is
// For MIDI files with General MIDI drum notes and for sounds from other devices: the unit's short names in plain words.
const KIND_RULES = [
  [/SIDSTK|SIDE$/, 'Side stick'], [/RIMSHT/, 'Rim shot'], [/SWIS_S/, 'Brush snare'], [/_K\d?$|^\d+_K$/, 'Kick'], [/CLAP|CLP$/, 'Clap'],
  [/_S\d?$|SNRS$/, 'Snare'], [/_T1$/, 'High tom'], [/_T2$/, 'Hi-mid tom'], [/_T3$/, 'Low tom'], [/_T4$/, 'Low floor tom'], [/_T$/, 'Low tom'],
  [/OPEN_H|OP_H|OHH$/, 'Open hi-hat'], [/PDAL_H/, 'Pedal hi-hat'], [/CLSD_H|CL_H|CHH$/, 'Closed hi-hat'],
  [/CHINA/, 'China cymbal'], [/BELL_C|RDBL_C/, 'Ride bell'], [/RIDE_C|RIVETRD|BRRD_C/, 'Ride cymbal'], [/CRSH|MLLT_C|HAND_C/, 'Crash cymbal'],
  [/TAMB/, 'Tambourine'], [/COWBEL|COW$/, 'Cowbell'], [/VIBSLAP/, 'Vibraslap'], [/HIGH_BG|_BNG$/, 'High bongo'], [/LOW_BG/, 'Low bongo'],
  [/MUTE_CG/, 'Mute conga'], [/SLAP_CG|SLID_CG/, 'High conga'], [/_CG$|CNG$/, 'Low conga'], [/HIGH_TB/, 'High timbale'], [/LOW_TB/, 'Low timbale'],
  [/OCT_AGG/, 'Low agogo'], [/AGOGO/, 'High agogo'], [/CABASA/, 'Cabasa'], [/SHAKER|MARACAS|MARC$/, 'Maracas'], [/WHISTL1/, 'Short whistle'], [/WHISTL2/, 'Long whistle'],
  [/SHO_GUI/, 'Short guiro'], [/GUI/, 'Long guiro'], [/CLAV/, 'Claves'], [/WBLOCK/, 'Wood block'], [/MUT_CUI/, 'Mute cuica'], [/OPN_CUI/, 'Open cuica'], [/TRIANGL/, 'Triangle'],
];
/** 'Kick', 'Closed hi-hat' ... for an instrument name, or '' when it is none of the usual drums. */
export const kindWord = (name) => KIND_RULES.find(([re]) => re.test(String(name ?? '').trim()))?.[1] ?? '';
