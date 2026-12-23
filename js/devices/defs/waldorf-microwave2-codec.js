// Waldorf Microwave II / XT / XTk: SysEx messages, from the maker's document in the owner's manual and OS 2.33.
// docs/devices/waldorf-microwave2.md.
//
// F0 3E 0E <device ID, 7F = all> <message> <location, data> <checksum> F7. The checksum is the data added, 7 bits, without the
// location (the document counts it in; the OS refuses that); 7F is always taken. Requests' checksums are not looked at;
// parameter changes and the mode messages have none.

export const SOUND = 256;
export const MULTI = 256; // 32 bytes, then 28 for each instrument
export const GLOBAL = 32;
export const INSTRUMENTS = 8;
export const instAt = (i) => 32 + 28 * i;

const HDR = [0xf0, 0x3e, 0x0e];
export const sum7 = (b) => { let s = 0; for (const x of b) s += x; return s & 0x7f; };
const located = (id) => (id >= 0x10 && id < 0x14 ? 2 : 0); // bytes of location before a dump's data
export const frame = (dev, id, data = []) => [...HDR, dev, id, ...data, sum7(data.slice(located(id))), 0xf7];
const plain = (dev, id, data = []) => [...HDR, dev, id, ...data, 0xf7];

export const ID = {
  soundReq: 0x00, multiReq: 0x01, waveReq: 0x02, tableReq: 0x03, globalReq: 0x04, displayReq: 0x05, modeReq: 0x07,
  sound: 0x10, multi: 0x11, wave: 0x12, table: 0x13, global: 0x14, display: 0x15, mode: 0x17,
  soundParam: 0x20, multiParam: 0x21, globalParam: 0x24, displayParam: 0x25, remote: 0x26, displayRecall: 0x45,
};
// data between the message number and the checksum (or F7: `bare`); a list: one of these lengths
const LEN = {
  0x00: 2, 0x01: 2, 0x02: 2, 0x03: 2, 0x04: 0, 0x05: 0, 0x10: [2 + SOUND, 2 + 256 * SOUND], 0x11: [2 + MULTI, 2 + 128 * MULTI], 0x12: 130, 0x13: 258, 0x14: GLOBAL, 0x15: 81, 0x25: 2, 0x26: 2, 0x45: 0,
};
const BARE = { 0x07: 0, 0x17: 1, 0x20: 4, 0x21: 3, 0x24: 2 };

export const isMicrowave2 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x0e && raw.length >= 6 && raw[raw.length - 1] === 0xf7;

/** A whole message with a good checksum: {id, dev, data}, else null. */
export function parse(raw) {
  if (!isMicrowave2(raw)) return null;
  const id = raw[4];
  if (id in BARE) return raw.length === 6 + BARE[id] ? { id, dev: raw[3], data: raw.slice(5, -1) } : null;
  const n = raw.length - 7;
  if (n < 0 || ![].concat(LEN[id] ?? []).includes(n)) return null;
  const data = raw.slice(5, -2);
  const sum = raw[raw.length - 2];
  return sum === 0x7f || sum === sum7(data.slice(located(id))) || sum === sum7(data) ? { id, dev: raw[3], data } : null;
}

// ------------------------------------------------------------------ places
export const EDIT = [0x20, 0]; // the sound of Sound mode; the multi
export const partBuffer = (i) => [0x30, i]; // the sound of an instrument
export const ALL = [0x10, 0];
export const soundAt = (n) => [n >> 7, n & 127];
export const waveAt = (n) => [n >> 7, n & 127];
/** A sound's number as the display shows it: A001-B128. */
export const slotName = (n) => `${'AB'[n >> 7]}${String((n & 127) + 1).padStart(3, '0')}`;
export const multiSlot = (n) => String(n + 1).padStart(3, '0');

export const M = {
  soundReq: (dev, at) => frame(dev, ID.soundReq, at),
  multiReq: (dev, at) => frame(dev, ID.multiReq, at),
  waveReq: (dev, n) => frame(dev, ID.waveReq, waveAt(n)),
  tableReq: (dev, t) => frame(dev, ID.tableReq, [0, t]),
  globalReq: (dev) => frame(dev, ID.globalReq),
  displayReq: (dev) => frame(dev, ID.displayReq),
  modeReq: (dev) => plain(dev, ID.modeReq),
  sound: (dev, at, d) => frame(dev, ID.sound, [...at, ...cleanSound(d)]),
  multi: (dev, at, d) => frame(dev, ID.multi, [...at, ...cleanMulti(d)]),
  global: (dev, d) => frame(dev, ID.global, Array.from(cleanGlobal(d))),
  mode: (dev, multi) => plain(dev, ID.mode, [multi ? 1 : 0]),
  soundParam: (dev, i, p, v) => plain(dev, ID.soundParam, [i, p >> 7, p & 127, v]),
  multiParam: (dev, p, v) => plain(dev, ID.multiParam, [0x20, p, v]),
  instParam: (dev, i, p, v) => plain(dev, ID.multiParam, [i, p, v]),
  globalParam: (dev, p, v) => plain(dev, ID.globalParam, [p, v]),
  wave: (dev, n, bytes) => frame(dev, ID.wave, [...waveAt(n), ...Array.from(bytes).flatMap((b) => [b >> 4, b & 15])]),
  table: (dev, t, list) => frame(dev, ID.table, [0, t, ...positionWords(list)]),
};

// ------------------------------------------------------------------ values a byte can hold
// smallest-largest=starting value ("*n": the same for n bytes); a value outside becomes the starting value
const SOUND_CHECK = '1-1 16-112 52-76 0-127*2 0-122 0-76 0-127*5 16-112 52-76 0-127*2 0-1 0-122 0-76 0-1 0-127*6 0-63 0-127*4 0-1 '
  + '0-127*4 0-63 0-127*4 0-1*2 0-127*10 0-5*2 0-1 0-127 0-1 0-82*4 0-127*2 0-12 0-127*9 0-1 0-127 0-35 0-127*5 0-1 '
  + '0-127*4 0-1 0-3 0-1 0-127*2 0-2 1-127 0-15 1-10 0-16 0-3*2 0-1*2 0-15*5 0-127*2 0-1 0-2 0-127*7 0-2 0-127*5 0-2 '
  + '0-127*17 0-2 0-1 0-7*2 0-1 0-7*2 0-127*9 0-2 0-127*2 0-5 0-127 0-3 0-127*4 0-5 0-127 0-3 0-127*4 0-31 0-127 0-31*2 '
  + '0-15 0-127 0-31*2 0-15 0-127 0-31*2 0-15 0-127 0-31*2 0-15 0-127 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 '
  + '0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 '
  + '0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 0-31 0-127 0-35 32-127*16 ';
const MULTI_CHECK = '0-127 0-121*4 1-127 0-1 0-127*9 32-127*16 0-1 0-127 0-17 0-127 16-112 0-127 0-1 0-3 0-127 0-2 0-127*6 0-3 0-15 1-10 '
  + '0-16 0-3*2 0-1*2 0-18 0-127 0-1 0-127 ';
const GLOBAL_CHECK = '0-127*2 0-2 0-127 1-17 0-2 0-126 0-121 0-120*4 0-127*3 52-76 54-74 0-127*2 1-9 0-9 1-5 0-127*2 0-16 0-1 0-3 0-1 0-3 '
  + '0-16 0-127 0-1 ';
const table = (text) => text.trim().split(/\s+/).flatMap((t) => {
  const [, a, b, n] = /^(\d+)-(\d+)(?:\*(\d+))?$/.exec(t).map(Number);
  return Array.from({ length: n || 1 }, () => [a, b]);
});
const [SC, MC, GC] = [SOUND_CHECK, MULTI_CHECK, GLOBAL_CHECK].map(table);
export const soundCheck = (i) => SC[i];
export const multiCheck = (i) => MC[i < 32 ? i : 32 + ((i - 32) % 28)];
export const globalCheck = (i) => GC[i];
const clean = (size, check, init) => (d) => Uint8Array.from({ length: size }, (_, i) => { const [a, b] = check(i); const v = d[i] ?? 0; return v < a || v > b ? init()[i] : v; });

// ------------------------------------------------------------------ the unit's own starting data ("Init Sound", "Init Multi")
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const INIT_SOUND = '014040400002300000400000404040000002300000004000000000004040400000400000000040404000000040000050500000000000000000001c1d20257f00'
  + '0040404000400000007f00400064404040000000404000000000200000240c0100000000000708080808000000002000000a327f0a00000a327f0a0000207f20'
  + '002040200020402000204020000000000000000000207f2000200020000000640000004000006400000040000000000000000000000000000000000000000000'
  + '024000014000044000064000054000004000004000004000004000004000004000004000004000004000004000004000496e697420536f756e642056312e3120';
const INIT_MULTI = '6402040b0c2500010000000000000000496e6974204d756c74692056312e3020000002644040000140010000007f007f00000100000000000000000000000364'
  + '4040000040010000007f007f000001000000000000000000000004644040000040010000007f007f000001000000000000000000000005644040000040010000'
  + '007f007f000001000000000000000000000006644040000040010000007f007f000001000000000000000000000007644040000040010000007f007f00000100'
  + '0000000000000000000008644040000040010000007f007f000001000000000000000000000009644040000040010000007f007f000001000000000000000000';
const [S0, M0] = [hex(INIT_SOUND), hex(INIT_MULTI)];
// no starting data for the settings is known: usual values
const G0 = Uint8Array.from([0, 1, 0, 0, 1, 2, 0, 2, 2, 4, 11, 12, 100, 0, 0, 64, 64, 64, 64, 3, 0, 3, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0]);
export const initSound = () => Uint8Array.from(S0);
export const initMulti = () => Uint8Array.from(M0);
export const initGlobal = () => Uint8Array.from(G0);
export const cleanSound = clean(SOUND, soundCheck, () => S0);
export const cleanMulti = clean(MULTI, multiCheck, () => M0);
export const cleanGlobal = clean(GLOBAL, globalCheck, () => G0);

// ------------------------------------------------------------------ waves and wavetables
export const POSITIONS = 61; // 61-63 are the triangle, square and sawtooth of every table
export const NO_WAVE = -1; // the unit works this position out between its neighbours
export const ROM_WAVES = 300;
export const USER_WAVE = 1000;
export const USER_WAVES = 250;
export const USER_TABLE = 96;
export const USER_TABLES = 32;
export const isWave = (n) => (n >= 0 && n < ROM_WAVES) || (n >= USER_WAVE && n < USER_WAVE + USER_WAVES);
const word = (v) => [(v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15];
export const positionWords = (list) => Array.from({ length: 64 }, (_, i) => word((i < POSITIONS ? list[i] ?? NO_WAVE : NO_WAVE) & 0xffff)).flat();
export const positionsFrom = (d) => Array.from({ length: POSITIONS }, (_, i) => { const n = (d[4 * i] << 12) | (d[4 * i + 1] << 8) | (d[4 * i + 2] << 4) | d[4 * i + 3]; return isWave(n) ? n : NO_WAVE; });
/** The 64 sample bytes (80h = 0) in 128 nibbles. */
export const waveBytes = (d) => Uint8Array.from({ length: 64 }, (_, i) => (d[2 * i] << 4) | d[2 * i + 1]);
export const numberAt = (d) => (d[0] << 7) | d[1];

/** The single sounds / multis in a dump: [[place number, data]]; the place is null for an edit buffer. */
export function partsOf(m) {
  const at = m.data[0] === 0x10 ? 0 : m.data[0] < 2 ? numberAt(m.data) : null;
  const body = m.data.slice(2);
  return Array.from({ length: body.length / 256 }, (_, i) => [at === null ? null : at + i, body.slice(256 * i, 256 * (i + 1))]);
}

/** The identity reply's {version, model}, or null. */
export function identity(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e) return null;
  const k = raw.findIndex((x, i) => i > 1 && i < 4 && x === 6 && raw[i + 1] === 2);
  if (k < 0 || raw[k + 2] !== 0x3e || raw[k + 3] !== 0x0e) return null;
  return { model: raw[k + 5] | (raw[k + 6] << 7), version: String.fromCharCode(...raw.slice(k + 7, k + 11)) };
}
