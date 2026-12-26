// Waldorf Wave: its SysEx messages, system software 1.700 (68000, the file W2SYS). docs/devices/waldorf-wave.md.
//
// F0 3E 03 <device number, 7F = all> <message> <data> <checksum: the data added, 7 bits> F7. A request is the message
// + 40h; no acknowledge. WORD = four nibbles, the high one first. Only MIDI In A receives.

export const SOUND = 256;
export const PERF = 512;
export const GLOBAL = 384;
export const VALID = 0x55; // sound byte EF, performance byte 30, global byte 1A
export const INSTRUMENTS = 8;
export const EXTERNALS = 8;
export const instAt = (i) => 0x40 + 0x20 * i;
export const extAt = (i) => 0x140 + 0x18 * i;
export const PERF_MARK = 0x3f; // used here to tell a performance for the edit buffer from a dump; no page shows it
export const EDIT_MARK = 0xe7; // a sound sent to an edit buffer is taken only with 55h here (the OS looks 8 bytes too early)

const HDR = [0xf0, 0x3e, 0x03];
export const sum7 = (b) => { let s = 0; for (const x of b) s += x; return s & 0x7f; };
export const frame = (dev, id, data = [0]) => [...HDR, dev, id, ...data, sum7(data), 0xf7];
export const word = (v) => [(v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15];
const wordAt = (d, i) => (d[i] << 12) | (d[i + 1] << 8) | (d[i + 2] << 4) | d[i + 3];

const LEN = { 0x00: 259, 0x01: 514, 0x02: 132, 0x03: 267, 0x04: 129, 0x05: 257, 0x06: 384, 0x07: 512, 0x08: 512, 0x09: 4, 0x0a: 2, 0x0b: 3, 0x0f: 1 };
export const KIND = {
  0x00: 'sound', 0x01: 'performance', 0x02: 'wave', 0x03: 'wavetable', 0x04: 'velocity', 0x05: 'tuning', 0x06: 'global', 0x07: 'soundMap', 0x08: 'perfMap',
  0x09: 'soundParam', 0x0a: 'perfParam', 0x0b: 'partParam', 0x0f: 'bulk',
};
export const isWave = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x03 && raw.length >= 8 && raw[raw.length - 1] === 0xf7;

/** A whole message with a good checksum: {id, dev, data}, else null. */
export function parse(raw) {
  if (!isWave(raw)) return null;
  const id = raw[4];
  const data = raw.slice(5, -2);
  const n = data.length;
  if (id >= 0x40 && id <= 0x48 ? n < 1 || n > 4 : n !== LEN[id]) return null;
  return sum7(data) === raw[raw.length - 2] ? { id, dev: raw[3], data } : null;
}

// ------------------------------------------------------------------ what each byte may hold
// The OS stores a received byte as it is; its pages keep these ranges (sound: table 1EB1E, instruments 1EFEA, externals
// 1F08A), and bytes outside them are never sent from here. smallest-largest/step, "*n": the same for n bytes; 0-0: not used.
const parseTable = (s) => s.split(' ').flatMap((t) => {
  const [, a, b, st, n] = /^(\d+)-(\d+)\/(\d+)(?:\*(\d+))?$/.exec(t).map(Number);
  return Array.from({ length: n || 1 }, () => [a, b, st]);
});
const SOUND_TABLE = parseTable('0-64/16 16-112/4 14-114/1 12-112/4 0-5/1 0-38/1*2 0-127/1 0-38/1 0-127/1 0-7/1 0-0/1 0-64/16 16-112/4 14-114/1 12-112/4 0-5/1 '
  +   '0-38/1*2 0-127/1 0-38/1 0-127/1 0-7/1 0-1/1 0-0/1 0-127/1 0-63/1 0-127/1 0-38/1 0-127/1*5 0-38/1*2 0-127/1 0-38/1 0-127/1 0-7/1 '
  +   '0-1/1 0-0/1 0-63/1 0-127/1 0-38/1 0-127/1*5 0-38/1*2 0-127/1 0-38/1 0-127/1 0-7/1 0-1/1*2 0-0/1 0-112/16*3 0-38/1 8-120/8 0-38/1 '
  +   '8-120/8 0-38/1 8-120/8 0-127/1*4 0-38/1*2 0-127/1 0-38/1 0-127/1 0-0/1 0-3/1 0-127/1*6 0-38/1*2 0-127/1 0-38/1 0-127/1 0-38/1*2 '
  +   '0-127/1*2 0-3/1 0-127/1*4 0-38/1*2 0-127/1 0-38/1 0-127/1*2 0-0/1 0-127/1*4 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 '
  +   '0-127/1 0-0/1 0-127/1*5 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-0/1 0-127/1*16 0-38/1 0-127/1 '
  +   '0-38/1 0-127/1 0-7/1*2 0-1/1 0-0/1 0-127/1*8 0-38/1 0-127/1 0-38/1 0-127/1*3 0-5/1 0-127/1 0-7/1 0-38/1 0-127/1 0-38/1*2 0-127/1 '
  +   '0-2/1 0-127/1 0-5/1 0-127/1 0-7/1 0-38/1 0-127/1 0-38/1*2 0-127/1 0-2/1 0-38/1 1-127/1 0-38/1*2 0-127/1 0-38/1 0-127/1 0-38/1 '
  +   '0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1 0-38/1 0-127/1*9 0-38/1 0-127/1 0-38/1 0-127/1 '
  +   '0-0/1 0-38/1*2 0-127/1*2 0-0/1*2 0-90/1 1-6/1 0-127/1 0-1/1 0-38/1 0-127/1 0-1/1 85-85/1 32-122/1*16');
const INST_TABLE = parseTable('0-127/1 0-1/1 0-16/1 0-3/1 0-127/1*2 0-2/1 0-127/1*2 4-124/1 14-114/1 0-3/1 0-4/1 0-1/1*2 0-22/1 0-4/1 0-127/1*2 1-127/1*2 0-11/1 0-12/1 0-0/1 0-127/1 0-0/1*7');
const EXT_TABLE = parseTable('0-127/1*2 0-16/1 0-127/1*2 0-114/1*2 4-124/1 14-114/1 0-3/1 0-1/1 0-0/1 0-127/1*3 1-127/1 0-11/1 0-0/1 0-127/1 0-1/1 0-0/1*4');
const PERF_TABLE = parseTable(`0-127/1*6 0-1/1*2 ${Array(8).fill('0-15/1 0-126/1').join(' ')} 0-7/1 0-0/1 0-127/1*5 0-0/1 32-122/1*16 85-85/1 0-0/1*15`);
const G = { 1: [14, 114, 1], 2: [16, 112, 4], 3: [1, 12, 1], 4: [1, 11, 1], 0x0d: [0, 16, 1], 0x0f: [0, 126, 1], 0x1a: [VALID, VALID, 1], 0x1d: [0, 10, 1], 0x1e: [0, 15, 1], 0x1f: [1, 10, 1], 0x23: [0, 2, 1], 0x24: [0, 2, 1], 0x26: [52, 76, 1] };
const GLOBAL_ON_OFF = [5, 6, 7, 8, 9, 0x0b, 0x13, 0x14, 0x15, 0x16, 0x1b, 0x1c, 0x25];
/** [smallest, largest, step] of a byte. */
export const soundCheck = (i) => SOUND_TABLE[i];
export const perfCheck = (i) => (i < 0x40 ? PERF_TABLE[i] : i < 0x140 ? INST_TABLE[(i - 0x40) % 0x20] : EXT_TABLE[(i - 0x140) % 0x18]);
export const globalCheck = (i) => G[i] ?? (GLOBAL_ON_OFF.includes(i) ? [0, 1, 1] : [0, 127, 1]);
const kept = (v, [min, max, step], def) => (v > max || v < min || (v - min) % step ? def : v);

// the OS's own starting data (B42E, B22E, the settings after its memory was initialised)
const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const INIT_SOUND = '204040480000124005400000204040480000124005400000000000000d404040403c0022400d4000000000000d404040403c0022400d4000000000404000004000400040547f'
  +   '403c0022400f4000007f004040403c0022400f4000224000014040403c0022400f40000000007f000d400c400f400e40000000007f0000000d400c400f400e40000000000000'
  +   '7f000000000000000000000d400f400200000000400040004000400d400f4040320040000d400f224000320040000d400f22400000400022400e400040004000400040002000'
  +   '400000102030405060707f0020004000004000000000000120000d400055494e495420534f554e44202020202020';
const INIT_PERF = '7f7f0101400100000000010002000300040005000600070000000101010100004d554c544920494e495420202020202055000000000000000000000000000000'
  + '000000037f400100004040000100010000007f017f0000007f00000000000000'
  + '000000007f400100004040000000010000007f017f0000007f00000000000000'.repeat(7)
  + '0000007f4032324040000000007f007f00007f0100000000'.repeat(8);
const INIT_GLOBAL = '7f40400101000000010000000002000041427f0000010000004055000002000a00000000000040'.padEnd(128, '0');
export const initSound = () => unhex(INIT_SOUND);
export const initPerf = () => unhex(INIT_PERF);
export function initGlobal() {
  const d = new Uint8Array(GLOBAL);
  d.set(unhex(INIT_GLOBAL));
  for (let c = 0; c < 32; c++) [...`CHANNEL${String((c & 15) + 1).padStart(2)}`].forEach((ch, i) => { d[0x40 + 10 * c + i] = ch.charCodeAt(0); });
  return d;
}

/** A byte that is not in its range gets the INIT value; bytes no page shows keep what they hold. */
const clean = (d, size, check, init) => Uint8Array.from({ length: size }, (_, i) => { const c = check(i); return c[1] > 0 ? kept(d[i] ?? 0, c, init[i]) : (d[i] ?? 0) & 0x7f; });
export function cleanSound(d) {
  const o = clean(d, SOUND, soundCheck, initSound());
  o[EDIT_MARK] = 0; // no page shows it; 55h only carries the sound to an edit buffer
  return o;
}
/** Key and velocity windows, a fader on an external: its last assignment is the aftertouch. */
export function cleanPerf(d) {
  const o = clean(d, PERF, perfCheck, initPerf());
  o[PERF_MARK] = 0;
  for (let i = 0; i < 8; i++) if (o[8 + 2 * i] > 7 && o[9 + 2 * i] > 125) o[9 + 2 * i] = 125;
  return o;
}
export const cleanGlobal = (d) => clean(d, GLOBAL, (i) => (i < 0x40 ? globalCheck(i) : [0, 127, 1]), initGlobal());
export const isSound = (d) => d[0xef] === VALID;
export const isPerf = (d) => d[0x30] === VALID;

// ------------------------------------------------------------------ messages
/** Sound and performance numbers: 0-127 bank A, 128-255 bank B. */
export const M = {
  request: (dev, id, n = 0) => frame(dev, id, [n]),
  bulk: (dev, on) => frame(dev, 0x0f, [on ? 1 : 0]),
  /** To the edit buffer of the sound that instrument plays; then byte E7 goes back to 0. */
  editSound: (dev, inst, d) => { const x = cleanSound(d); x[EDIT_MARK] = VALID; return [frame(dev, 0x00, [inst, 0, 0, ...x]), M.soundParam(dev, inst, EDIT_MARK, 0)]; },
  sound: (dev, n, d, inst = 0) => frame(dev, 0x00, [inst, n >> 7, n & 127, ...cleanSound(d)]),
  /** Into bank A, slot n. The OS stores a sound of bank B in bank A: refused here. */
  storeSound: (dev, n, d) => {
    if (n > 127) throw new Error('The Wave cannot store into sound bank B over MIDI: its software puts such sounds in bank A. Store it on the unit.');
    return [M.bulk(dev, true), M.sound(dev, n, d), M.bulk(dev, false)];
  },
  perf: (dev, n, d) => frame(dev, 0x01, [n >> 7, n & 127, ...cleanPerf(d)]),
  /** Bank select and program change that open performance n; g: the global settings. */
  openPerf: (g, n) => { const ch = g[0x0d] ? g[0x0d] - 1 : 0; return [[0xb0 | ch, 0, n >> 7], [0xc0 | ch, n & 127]]; },
  /** Performances into their slots, list: [[number, data]]. In bulk mode the OS stores into the current performance, whatever
   *  the number says, and plays what that slot holds first. If an external part of it then sends a program change, the OS
   *  loses the place of the new data (3F20A, A2B0, A11C) and fills the slot with leftovers, which no later message can
   *  repair. It sends none when the slot, without edits, is already playing: so each one is opened by program change first
   *  (54B81 keeps that quiet). The first four messages move the one edit buffer away from the first slot. */
  storePerfs: (dev, g, list) => {
    const [first] = list[0];
    const last = list[list.length - 1][0];
    const shut = g[0x24] === 1 || g[0x06]; // program changes for sounds only, or through the map
    const open = Uint8Array.from(g); open[0x24] = 0; open[0x06] = 0;
    return [
      ...(shut ? [M.global(dev, open)] : []),
      M.perf(dev, ...list[0]), ...M.openPerf(g, first ^ 1), M.perfParam(dev, PERF_MARK, 0),
      ...list.flatMap(([n, d], i) => [...M.openPerf(g, n), ...(i ? [] : [M.bulk(dev, true)]), M.perf(dev, n, d)]),
      M.bulk(dev, false), ...M.openPerf(g, last), [...M.openPerf(g, 0)[0].slice(0, 2), g[0x20]], // 20: the bank selected before
      ...(shut ? [M.global(dev, g)] : []),
    ];
  },
  soundParam: (dev, i, p, v) => frame(dev, 0x09, [i, p >> 4, p & 15, v]),
  perfParam: (dev, p, v) => frame(dev, 0x0a, [p, v]),
  partParam: (dev, part, p, v) => frame(dev, 0x0b, [part, p, v]),
  /** Sound n on an instrument: the number is looked up in the bank set before it. */
  pickSound: (dev, i, n) => [M.partParam(dev, i, 1, n >> 7), M.partParam(dev, i, 0, n & 127)],
  global: (dev, d) => frame(dev, 0x06, Array.from(d.slice(0, GLOBAL))),
  tuning: (dev, t, d) => frame(dev, 0x05, [t, ...d]),
  /** The table "MIDI Tune", which only the standard tuning dump reaches (4115E). dev: the unit's own number, 7F is not "all" here.
   *  Its 100 steps a key are cents: the rest above 50 becomes the next key's. */
  midiTune: (dev, d) => {
    const b = [0xf0, 0x7e, dev, 0x08, 0x01, 0x00, ...Array.from('Editor'.padEnd(16), (c) => c.charCodeAt(0))];
    for (let k = 0; k < 128; k++) {
      const cents = Math.max(0, 100 * d[2 * k] + d[2 * k + 1] - 64), key = Math.min(127, Math.floor(cents / 100)), f = Math.min(16383, Math.ceil(((cents - 100 * key) * 16384) / 100));
      b.push(key, f >> 7, f & 127);
    }
    return [...b, b.slice(1).reduce((s, x) => s ^ x, 0) & 127, 0xf7];
  },
  velocity: (dev, t, d) => frame(dev, 0x04, [t, ...d]),
  /** The maps always go to device 7F: that tells them from the broken ones the Wave sends (wholeMap). */
  soundMap: (words) => frame(0x7f, 0x07, Array.from(words).flatMap(word)),
  perfMap: (words) => frame(0x7f, 0x08, Array.from(words).flatMap(word)),
  wave: (dev, n, bytes) => frame(dev, 0x02, [...word(n), ...Array.from(bytes).flatMap((b) => [b >> 4, b & 15])]),
  table: (dev, t, name, list) => frame(dev, 0x03, [t, ...tableName(name), ...tableWords(list)]),
};

// ------------------------------------------------------------------ waves and wavetables
export const POSITIONS = 61; // 61-63 are the triangle, square and sawtooth of every table
export const NO_WAVE = -1; // the unit works this position out between its neighbours
export const ROM_WAVES = 300;
export const LAST_WAVE = 1299;
export const FIRST_USER_TABLE = 64;
export const NAME_LENGTH = 9;
const tableName = (s) => [...Array.from({ length: NAME_LENGTH }, (_, i) => { const c = s.charCodeAt(i); return c >= 32 && c < 127 ? c : 32; }), VALID];
const tableWords = (list) => Array.from({ length: 64 }, (_, i) => word((i < POSITIONS ? list[i] ?? NO_WAVE : NO_WAVE) & 0xffff)).flat();
/** {table, name, list: 61 wave numbers} of an 03 message's data. */
export const tableOf = (d) => ({
  table: d[0], name: String.fromCharCode(...d.slice(1, 1 + NAME_LENGTH)).replace(/[^ -~]/g, ' ').trimEnd(),
  list: Array.from({ length: POSITIONS }, (_, i) => { const n = wordAt(d, 11 + 4 * i); return n > LAST_WAVE ? NO_WAVE : n; }),
});
/** The 64 sample bytes (80h = 0) of an 02 message's data. */
export const waveBytes = (d) => Uint8Array.from({ length: 64 }, (_, i) => (d[4 + 2 * i] << 4) | d[5 + 2 * i]);
export const waveNumber = (d) => wordAt(d, 0);
/** The 128 numbers (0-255) of a program change map, or null. */
export function mapOf(d) {
  const m = Array.from({ length: 128 }, (_, i) => wordAt(d, 4 * i));
  return d.every((x) => x < 16) && m.every((v) => v < 512 && (v & 0xff) < 128) ? Uint8Array.from(m, (v) => (v >> 8) * 128 + (v & 127)) : null;
}
/** A map made here. The Wave answers and dumps its own with only the first eight or nine numbers right and leftovers after
 *  them, which can look like numbers; it writes its device number (0-126) into them, never 7F. */
export const wholeMap = (m) => ((m?.id === 0x07 || m?.id === 0x08) && m.dev === 0x7f ? mapOf(m.data) : null);
export const mapWords = (d) => Array.from(d, (n) => ((n >> 7) << 8) | (n & 127));

/** A sound number as the display shows it (a001-b128), a performance number (A001-B128). */
export const soundSlot = (n) => `${n > 127 ? 'b' : 'a'}${String((n & 127) + 1).padStart(3, '0')}`;
export const perfSlot = (n) => soundSlot(n).toUpperCase();
