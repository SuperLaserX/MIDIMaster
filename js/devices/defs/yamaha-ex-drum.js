// Yamaha EX family: drum voices (voice type 6). A drum voice is the common block (236 bytes, byte 14 = the key count)
// and up to 128 drum keys of 132 bytes each (the element format of Table 12 with the drum key's own fields). The
// editor keeps a fixed 17132-byte voice (common + 128 key slots); the bulk carries the common block and the keys in
// use. Parameter changes 60 kk al / 70 kk al address key slot kk (measured: ee is the slot, not the note).
//
// Key layout: measured on an EX5 (2026-11-30, tools/yamaha/ex5live.py sweep of a two-key kit made from Pre2 123
// "Pop Kit": re/ex5/live/sweep_drum_element.json and sweep_drum_element2.json); descriptors (ranges, value texts)
// from the main ROM's drum key table 287974 (chosen for area 9 when the voice type is 6: 2B9BA0); labels from the
// drum key pages (217FA4-21849C), else the data list's element names; the key's sample from the TG ROM's sample table
// (3594 76: 1484 samples with their categories, "1411 Pc:CongaL.1" as the formatter 2C1F1C prints it).
// docs/devices/yamaha-ex5.md "Drum voices".

import { COMMON, ELEMENT, TYPE, DRUM, initCommon, voiceName, setVoiceName } from './yamaha-ex-voice.js';
import { commonParams, coverBytes } from './yamaha-ex-common.js';
import { ELEMENT_DRUM, DRUM_LABELS, SAMPLES, CATEGORIES, STATIC_FILTER, SF_TYPES, DCF1_TYPES, WAVE_BANKS, fwFields } from './yamaha-ex-texts.js';
import { groupOf, dataListName, dcf1Type, setDcf1 } from './yamaha-ex-awm.js';
import { AWM_MAP } from './yamaha-ex-awm-map.js';

export const KEYS = 128;
export const DRUM_SIZE = COMMON + KEYS * ELEMENT; // 17132, the data list's NET SIZE MAX for a drum voice
export const KEY_COUNT = 14;

// parameter number (Table 5 address, Table 6 address + 5Fh) -> [key byte, shift, bits], measured. Parameters the
// unit ignores in a drum voice (no change in the sweep: detune 0Dh, LFO2 / delay 1Fh-2Ah, pitch and filter key
// scaling 2Bh-2Dh / 79h-81h / 8Fh-95h, PEG rate scaling 3Ch, pitch random 3Dh, level scaling 4Fh-52h, 57h, 6Eh, A5h,
// AAh) are not listed: their bytes are kept as stored. 17h (slow / fast) is bit 5 of LFO Frequency (18h).
const DRUM_EL = {
  0x00: [0, 5, 2], 0x02: [1, 0, 7], 0x03: [2, 0, 16], 0x04: [4, 7, 1], 0x05: [4, 0, 7], 0x06: [5, 7, 1], 0x07: [5, 6, 1],
  0x08: [5, 5, 1], 0x09: [5, 4, 1], 0x0a: [5, 0, 4], 0x0b: [6, 0, 7], 0x0c: [7, 0, 7], 0x0e: [9, 0, 7], 0x0f: [10, 0, 1],
  0x10: [11, 0, 1], 0x11: [12, 0, 7], 0x12: [13, 0, 7], 0x13: [14, 0, 7], 0x14: [15, 0, 7], 0x15: [16, 0, 7],
  0x16: [17, 6, 2], 0x18: [17, 0, 6], 0x19: [18, 0, 8], 0x1a: [19, 7, 1], 0x1b: [19, 0, 7], 0x1c: [20, 7, 1], 0x1d: [20, 0, 7],
  0x1e: [21, 7, 1], 0x2e: [32, 0, 8], 0x2f: [33, 0, 8], 0x30: [34, 0, 8], 0x31: [35, 0, 8], 0x32: [36, 0, 8], 0x33: [37, 0, 8],
  0x34: [38, 0, 7], 0x35: [39, 0, 7], 0x36: [40, 0, 7], 0x37: [41, 0, 7], 0x38: [42, 0, 7], 0x39: [43, 0, 7], 0x3a: [44, 0, 7],
  0x3b: [45, 4, 2], 0x3e: [46, 0, 4], 0x3f: [47, 4, 4], 0x40: [47, 0, 4], 0x41: [48, 0, 4], 0x42: [49, 0, 8], 0x43: [50, 7, 1],
  0x44: [50, 0, 7], 0x45: [51, 0, 7], 0x46: [52, 0, 8], 0x47: [53, 0, 7], 0x48: [54, 0, 8], 0x49: [55, 0, 7], 0x4a: [56, 0, 8],
  0x4b: [57, 7, 1], 0x4c: [57, 0, 7], 0x4d: [58, 0, 8], 0x4e: [59, 0, 7], 0x56: [67, 0, 7], 0x58: [69, 0, 7],
  0x59: [70, 4, 4], 0x5a: [70, 0, 4], 0x5b: [71, 4, 4], 0x5c: [71, 0, 4], 0x5d: [72, 4, 4], 0x5e: [72, 0, 4],
  0x5f: [73, 6, 1], 0x60: [73, 0, 5], 0x61: [74, 0, 8], 0x62: [75, 0, 8], 0x63: [76, 0, 8], 0x64: [77, 0, 8], 0x65: [78, 0, 8],
  0x66: [79, 0, 8], 0x67: [80, 0, 7], 0x68: [81, 0, 7], 0x69: [82, 0, 7], 0x6a: [83, 0, 7], 0x6b: [84, 0, 7], 0x6c: [85, 0, 7],
  0x6d: [86, 4, 2], 0x6f: [87, 4, 4], 0x70: [87, 0, 4], 0x71: [88, 4, 4], 0x72: [88, 0, 4], 0x73: [89, 6, 1], 0x74: [89, 5, 1],
  0x75: [89, 4, 1], 0x76: [89, 0, 4], 0x77: [90, 0, 8], 0x78: [91, 0, 8], 0x82: [101, 4, 4], 0x83: [101, 0, 4],
  0x84: [102, 4, 3], 0x85: [102, 0, 4], 0x86: [103, 0, 7], 0x87: [104, 6, 1], 0x88: [104, 5, 1], 0x89: [104, 4, 1],
  0x8a: [104, 0, 2], 0x8b: [105, 0, 8], 0x8c: [106, 0, 8], 0x8d: [107, 0, 7], 0x8e: [108, 0, 7], 0x96: [116, 4, 4],
  0x97: [116, 0, 4], 0x98: [117, 4, 3], 0x99: [117, 0, 4], 0x9a: [118, 0, 7], 0x9b: [119, 0, 4], 0x9c: [120, 0, 8],
  0x9d: [121, 0, 7], 0x9e: [122, 0, 5], 0x9f: [123, 4, 4], 0xa0: [123, 0, 4], 0xa1: [124, 4, 3], 0xa2: [124, 0, 3],
  0xa3: [125, 0, 8], 0xa4: [126, 0, 7], 0xa6: [128, 4, 4], 0xa7: [128, 0, 4], 0xa8: [129, 0, 7], 0xa9: [130, 0, 7], 0xab: [131, 0, 2],
};
// labels the data list gets wrong for a drum key (the drum descriptors say what they are)
const LABELS = { 0x0e: 'Note', 0x00: 'Sample Bank', 0x03: 'Sample', 0x04: 'Random Pan', 0x05: 'Pan', 0x76: 'Filter 1 Type (raw)', 0x8a: 'Filter 2 Type' };
// (0x05: the drum page 2181B4 calls it Pan; page 21807C shows it as Random Depth when Random Pan is on)

const pad4 = (n) => String(n).padStart(4, '0');
/** The key's sample as the EX5 shows it: preset samples "1411 Pc:CongaL.1"; RAM / Flash samples by number. */
export function sampleText(bank, n) {
  if (bank === 0) {
    const s = SAMPLES[n - 1];
    return s ? `${pad4(n)} ${CATEGORIES[s[1]]?.[0] ?? '--'}:${s[0]}` : `${pad4(n)} (beyond the range)`;
  }
  return `${pad4(n)} (${WAVE_BANKS[bank] || `bank ${bank}`} sample)`;
}
const LAST_SAMPLE = SAMPLES.length - 1; // 1484: the last record (SinEnd) is not selectable (measured: 4095 is stored 1484)

const keyBase = (k) => COMMON + k * ELEMENT;
const used = (d, k) => !d || k < d[KEY_COUNT];

/** The parameters of drum key k (0-127): section `k${k + 1}`. */
export function drumKeyParams(k) {
  const base = keyBase(k);
  const section = `k${k + 1}`;
  const P = [];
  const hideUnused = (p) => { const dyn = p.dynamic; p.dynamic = (d, ctx) => (used(d, k) ? (dyn ? dyn(d, ctx) : {}) : { hidden: true }); return p; };
  P.push(hideUnused({ key: `${section}_type`, label: 'Element Type', group: 'Oscillator', section, offset: base, size: 1, shift: 0, bits: 3, min: 0, max: 7, readOnly: true,
    options: [[0, 'AWM'], [1, 'VL'], [2, 'AN'], [3, 'DRUM']], help: 'Always DRUM in a drum voice.' }));
  P.push(hideUnused({
    key: `${section}_dcf1`, label: 'DCF1 Type', group: 'Filter 1', section, offset: base + 89, size: 1, virtual: true, whole: true,
    min: 0, max: 8, options: DCF1_TYPES.map((t, i) => [i, t]), get: (d) => dcf1Type(d, base) ?? 3, set: (d, v) => setDcf1(d, base, v),
    help: 'The filter type as the EX5 shows it (filter 1 and 2 type, Q enable, Cnct and gain). The whole voice is sent.',
  }));
  for (const [nk, [off, shift, bits]] of Object.entries(DRUM_EL)) {
    const n = +nk;
    const fw = ELEMENT_DRUM[n];
    const t = n < 0x5f ? 5 : 6;
    const al = t === 5 ? n : n - 0x5f;
    const p = {
      key: `${section}_${n.toString(16).padStart(2, '0')}`, label: LABELS[n] ?? DRUM_LABELS[n] ?? dataListName(n), group: groupOf(t, al), section,
      offset: base + off, size: bits > 8 ? 2 : 1, shift, bits, min: Math.max(0, fw[0]), max: Math.min(fw[1], bits > 8 ? 0xffff : (1 << bits) - 1),
      pc: { addr: [t === 5 ? 0x60 : 0x70, k, al], bytes: 3 },
    };
    const f = fwFields(fw, { storedMin: p.min, storedMax: p.max });
    if (f.options) p.options = f.options;
    if (f.format) p.format = f.format;
    if (n === 0x00) { p.options = WAVE_BANKS.map((x, i) => [i, x || '---']); p.help = 'Changing the bank also moves the sample number into the bank (the EX5 does so).'; p.after = () => 'Read the voice again to see the sample the EX5 chose.'; }
    if (n === 0x03) {
      Object.assign(p, { min: 1, max: LAST_SAMPLE, format: (v) => sampleText(0, v) });
      p.dynamic = (d) => {
        const bank = d ? (d[base] >> 5) & 3 : 0;
        const fmt = (v) => sampleText(bank, v);
        return bank === 0 ? { options: Array.from({ length: LAST_SAMPLE }, (_, i) => [i + 1, fmt(i + 1)]), format: fmt } : { format: fmt, min: 0, max: 0xffff };
      };
    }
    if (n === 0x05) { p.min = 1; p.max = 127; }
    // measured: the unit keeps a drum key's Fc Random Sense at 0-7 (its descriptor says 0-15)
    if (n === 0x84 || n === 0x98) { p.max = 7; p.options = p.options?.filter(([v]) => v <= 7); }
    if (n === 0x9b) {
      Object.assign(p, { options: SF_TYPES.map((x, i) => [i, x]), format: (v) => SF_TYPES[v] ?? `${v} (beyond the range)`, max: 11, whole: true });
      delete p.pc;
      p.help = 'Thru, boost and types above 8 have no parameters. The whole voice is sent (the unit resets the frequencies and gains on this change).';
    }
    if (n >= 0x9c && n <= 0xa9) {
      // the static filter's parameters follow its type (types above 8 use type 8's list)
      p.dynamic = (d) => {
        if (!d) return {};
        const rec = STATIC_FILTER[Math.min(d[base + 119] & 15, 8)];
        const q = rec.params.find(([idx]) => idx === n - 0x9c);
        if (!q) return { hidden: true };
        const v = d[p.offset];
        return { label: q[1], ...fwFields([q[2], q[3], q[4], q[5], q[6]], { storedMin: Math.min(q[2], v), storedMax: Math.max(q[3], v) }) };
      };
    }
    if (!p.options && !p.format && p.max > 127) p.control = 'number';
    P.push(hideUnused(p));
  }
  // the two 16-bit sample offsets (descriptors 52h and 54h, 0-65535; high byte first), measured on the drum OSC Wave
  // page (2026-11-30: remote EDIT, F2, F6, cursor, INC): Start Offset = bytes 62-63, Loop Length Offset = bytes 64-65
  // (the TG reads these two halfwords together: TG ROM 2157D6). Parameter changes: 60 kk 51 sets bytes 62-63, 60 kk
  // 53 (and 54) bytes 64-65 (any 16-bit value). Bytes 60-61 are descriptor 50h (16 bits, no range, no formatter):
  // no page shows them and no parameter change reaches them; factory kits hold values there (kept as stored).
  const off16 = (n, key, off, extra) => hideUnused({ key: `${section}_${key}`, label: DRUM_LABELS[n], group: 'Oscillator', section, offset: base + off, size: 2, min: 0, max: 0xffff,
    control: 'number', ...fwFields(ELEMENT_DRUM[n]), ...extra });
  P.push(off16(0x52, 'start', 62, { pc: { addr: [0x60, k, 0x51], bytes: 3 } }));
  P.push(off16(0x54, 'loop', 64, { pc: { addr: [0x60, k, 0x53], bytes: 3 } }));
  P.push(hideUnused({ key: `${section}_b60`, label: 'Bytes 60-61', group: 'Other bits', section, offset: base + 60, size: 2, min: 0, max: 0xffff, control: 'number', readOnly: true,
    help: 'No EX5 page shows these bytes and no parameter change reaches them (the firmware has a 16-bit descriptor without a range for them); factory kits hold values here. Shown as stored.' }));
  const all = coverBytes(P, base, ELEMENT, section, (o) => `Key byte ${o - base}`);
  for (const p of all) {
    if (p.group !== 'Other bits' || p.dynamic) continue;
    // named by what an AWM element keeps there (the drum key ignores those parameters: their changes do nothing)
    const o = p.offset - base, lo = p.shift || 0, hi = lo + (p.bits || 8);
    const names = [...new Set(AWM_MAP.filter(([, , off, size, sh, b]) => off !== null && (o === off || (size === 2 && o === off + 1)) && (size === 2 || (sh < hi && sh + b > lo))).map((r) => dataListName(r[0] === 5 ? r[1] : r[1] + 0x5f)))];
    if (names.length) p.label = `${p.label}: AWM ${names.join(' / ')}`;
    p.help = 'Not used by a drum key: no drum key page shows it and the EX5 ignores its parameter change in a drum voice (measured). Kept as stored.';
    hideUnused(p);
  }
  return all;
}

/** The common block of a drum voice: the voice common parameters with byte 14 as the key count. */
export function drumCommonParams() {
  const P = commonParams().filter((p) => p.offset !== KEY_COUNT);
  P.push({ key: 'keyCount', label: 'Keys', group: 'Voice', section: 'common', offset: KEY_COUNT, size: 1, min: 1, max: KEYS, whole: true, control: 'number',
    help: 'The number of drum keys (Key 1 up to this one). The whole voice is sent.' });
  return P;
}

/** A drum key as the drum descriptors initialise it (their initial values), element type DRUM. */
export function initDrumKey() {
  const e = new Uint8Array(ELEMENT);
  const put = (off, shift, bits, v) => {
    if (bits > 8) { e[off] = (v >> 8) & 0xff; e[off + 1] = v & 0xff; return; }
    const m = ((1 << bits) - 1) << shift;
    e[off] = (e[off] & ~m) | ((v << shift) & m);
  };
  for (const [nk, [off, shift, bits]] of Object.entries(DRUM_EL)) put(off, shift, bits, Math.max(0, ELEMENT_DRUM[+nk][2]));
  e[0] = (e[0] & ~7) | 3;
  put(2, 0, 16, 1); // the sample: the descriptor holds only its low byte
  return e;
}

/** INIT VOICE as a drum voice: the firmware's INIT common with voice type Drum and one key. */
export function initDrum() {
  const d = new Uint8Array(DRUM_SIZE);
  d.set(initCommon(), 0);
  d[TYPE] = (d[TYPE] & ~7) | DRUM;
  d[KEY_COUNT] = 1;
  const key = initDrumKey();
  for (let k = 0; k < KEYS; k++) d.set(key, keyBase(k));
  return d;
}

export const isDrumData = (u) => (u[TYPE] & 7) === DRUM;

/** The 8-bit data of a drum voice bulk (unpacked) -> the editor's 17132 bytes (unused key slots: INIT keys, or `base`'s). */
export function drumFromBulk(u, base = null) {
  if (!isDrumData(u)) return null;
  const d = base && base.length === DRUM_SIZE ? Uint8Array.from(base) : initDrum();
  d.set(u.subarray(0, COMMON), 0);
  d[11] &= 0x7f; // the edit buffer's selected flags (as in a normal voice)
  d[12] &= 0x7f;
  const n = Math.min(KEYS, u[KEY_COUNT]);
  for (let k = 0; k < n; k++) {
    const at = COMMON + k * ELEMENT;
    if (at + ELEMENT <= u.length) d.set(u.subarray(at, at + ELEMENT), at);
  }
  return d;
}

/** The 8-bit bulk data of a drum voice: the common block and the keys in use. */
export const drumToBulk = (d) => d.slice(0, COMMON + Math.min(KEYS, d[KEY_COUNT]) * ELEMENT);

export { voiceName as drumName, setVoiceName as setDrumName };
