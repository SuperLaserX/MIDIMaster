// The SysEx messages the Waldorf Q, Q+ and Micro Q share, taken from their own systems. docs/devices/waldorf-microq.md, waldorf-q.md.
//
// F0 3E <model> <device ID, 7F = all> <message> <location, data> <checksum> F7. The checksum is the data added, 7 bits, on the Q with
// the location; the OS looks at it in dumps only, and always takes 7F. Requests and changes have none.

export const sum7 = (b) => { let s = 0; for (const x of b) s += x; return s & 0x7f; };
export const ID = {
  soundReq: 0x00, multiReq: 0x01, drumReq: 0x02, patternReq: 0x03, globalReq: 0x04, modeReq: 0x07, sound: 0x10, multi: 0x11, drum: 0x12, pattern: 0x13, global: 0x14, mode: 0x17,
  soundParam: 0x20, multiParam: 0x21, drumParam: 0x22, globalParam: 0x24,
};
export const paramAt = (d) => (d[0] << 7) | d[1];
const located = (id) => (id >= 0x10 && id < 0x14 ? 2 : 0); // bytes of location before a dump's data

/** One model's messages. sizes: data bytes of {sound, multi, drum, pattern, global}; clean: {sound, multi, ...} puts data in range;
 *  sumAll: the checksum counts the location; longMode: the mode messages of the Q, one byte more. */
export function protocol({ model, sizes, clean, sumAll = false, longMode = false }) {
  const HDR = [0xf0, 0x3e, model];
  const more = longMode ? 1 : 0;
  const LEN = Object.fromEntries(Object.entries(sizes).map(([k, n]) => [ID[k], n + located(ID[k])])); // between the message number and the checksum
  const BARE = { 0x00: 2, 0x01: 2, 0x02: 2, 0x03: 2, 0x04: 0, 0x07: more, 0x17: 1 + more, 0x20: 4, 0x21: 3, 0x22: 4, 0x24: 3 }; // without a checksum
  const frame = (dev, id, data) => [...HDR, dev, id, ...data, sum7(sumAll ? data : data.slice(located(id))), 0xf7];
  const plain = (dev, id, data = []) => [...HDR, dev, id, ...data, 0xf7];
  const change = (dev, id, p, v, before = []) => plain(dev, id, [...before, p >> 7, p & 127, v]);
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === model && raw.length >= 6 && raw[raw.length - 1] === 0xf7;

  /** A whole message with a good checksum: {id, dev, data}, else null. A request may carry a checksum too; the unit's mode answer does. */
  function parse(raw) {
    if (!isOwn(raw)) return null;
    const id = raw[4];
    const n = raw.length - 6;
    if (id in BARE) return n === BARE[id] || ((id < 8 || id === ID.mode) && n === BARE[id] + 1) ? { id, dev: raw[3], data: raw.slice(5, 5 + BARE[id]) } : null;
    if (n - 1 !== LEN[id]) return null;
    const data = raw.slice(5, -2);
    const sum = raw[raw.length - 2];
    return [0x7f, sum7(data.slice(located(id))), sum7(data), sum7([...data, id])].includes(sum) ? { id, dev: raw[3], data } : null;
  }
  const dump = (key) => (dev, at, d) => frame(dev, ID[key], [...at, ...clean[key](d)]);
  const request = (id) => (dev, at) => plain(dev, id, at);
  const mode = longMode ? [0] : [];
  const M = {
    soundReq: request(ID.soundReq), multiReq: request(ID.multiReq), drumReq: request(ID.drumReq), patternReq: request(ID.patternReq),
    globalReq: (dev) => plain(dev, ID.globalReq), modeReq: (dev) => plain(dev, ID.modeReq, mode),
    sound: dump('sound'), multi: dump('multi'), drum: dump('drum'), pattern: dump('pattern'),
    global: (dev, d) => frame(dev, ID.global, [...clean.global(d)]),
    /** Bit 0: Multi mode, which also loads the stored multi; the other bits: the instrument the panel edits. */
    mode: (dev, v) => plain(dev, ID.mode, [...mode, v]),
    soundParam: (dev, i, p, v) => change(dev, ID.soundParam, p, v, [i]),
    multiParam: (dev, p, v) => change(dev, ID.multiParam, p, v),
    /** The OS takes a drum map's value from the fourth byte; the third is not looked at. */
    drumParam: (dev, p, v) => plain(dev, ID.drumParam, [p >> 7, p & 127, v, v]),
    globalParam: (dev, p, v) => change(dev, ID.globalParam, p, v),
  };
  /** The mode byte of a mode message. */
  const modeOf = (data) => data[more];
  /** The identity reply's {version}, or null. */
  function identity(raw) {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e) return null;
    const k = raw.findIndex((x, i) => i > 1 && i < 4 && x === 6 && raw[i + 1] === 2);
    if (k < 0 || raw[k + 2] !== 0x3e || raw[k + 3] !== model) return null;
    return { version: String.fromCharCode(...raw.slice(k + 7, k + 11)) };
  }
  return { HDR, frame, isOwn, parse, M, modeOf, identity };
}

// ------------------------------------------------------------------ places
export const EDIT = [0x20, 0]; // the edit buffer: of the instrument chosen on the unit, the multi, the drum map
export const partBuffer = (i) => [0x30, i]; // the sound of an instrument of the multi
export const BANKS = 'ABCX'; // X: the memory card
const two = (n) => String(n).padStart(2, '0');
const three = (n) => String(n).padStart(3, '0');
/** Places as the display shows them. */
export const soundSlot = (b, n) => `${BANKS[b]}${three(n + 1)}`;
export const multiSlot = (b, n) => (b ? `X${two(n + 1)}` : three(n + 1));
export const drumSlot = (b, n) => `${b ? 'E' : 'D'}${two(n + 1)}`;

// ------------------------------------------------------------------ data
export const MULTI = 384; // 32 bytes, then 22 for each instrument
export const DRUM = 384; // 32 drums of 9 bytes, two effects, arpeggiator, name
export const INSTRUMENTS = 16;
export const DRUMS = 32;
export const DRUM_FX = 288;
export const DRUM_ARP = 320;
export const instAt = (i) => 32 + 22 * i;
export const drumAt = (i) => 9 * i;
/** The envelope mode bytes of a sound: the mode in the low bits, the trigger in bit 5. */
export const ENV_MODES = [196, 208, 220, 232];

export const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
/** "smallest-largest" for each byte; "*n": the same for n bytes. */
export const ranges = (text) => text.trim().split(/\s+/).flatMap((t) => {
  const [, a, b, n] = /^(\d+)-(\d+)(?:\*(\d+))?$/.exec(t).map(Number);
  return Array.from({ length: n || 1 }, () => [a, b]);
});
const inside = (v, [a, b]) => v >= a && v <= b;
/** Data of a size with each byte in its range; one that is not gets its starting value. */
export const cleaner = (size, check, init) => (d) => Uint8Array.from({ length: size }, (_, i) => { const v = (d[i] ?? 0) & 127; return inside(v, check(i)) ? v : init[i]; });
export const soundCleaner = (size, check, init) => {
  const plain = cleaner(size, check, init);
  return (d) => { const out = plain(d); for (const i of ENV_MODES) out[i] = inside(d[i] & 31, check(i)) ? d[i] & 0x3f : init[i]; return out; };
};
/** A drum map: 32 drums of 9 bytes, then the effects, the arpeggiator (at byte arp of a sound) and the name, each as in a sound. */
export const drumCheckOf = (soundCheck, arp) => (i) => {
  if (i < DRUM_FX) return [[0, 3], [0, 99], [0, 2], [0, 127], [0, 127], [4, 124], [0, 127], [0, 127], [0, 127]][i % 9];
  return soundCheck(i < DRUM_ARP ? i - DRUM_FX + 128 : i - DRUM_ARP + arp);
};
