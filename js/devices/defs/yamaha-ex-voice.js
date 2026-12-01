// Yamaha EX family voice data: the common block, the elements, the codec between the bulk (only the elements
// that are on) and the editor's fixed 764-byte normal voice (common + four element slots), and the INIT VOICE.
// docs/devices/yamaha-ex5.md ("Voice data", "Parameter map").

import { unpack7, pack7, exBulk, EX_ID } from './yamaha-ex-sysex.js';

export const COMMON = 236;
export const ELEMENT = 132;
export const ELEMENTS = 4; // a normal voice (AWM, VL, FDSP, AN): up to four elements
export const VOICE_SIZE = COMMON + ELEMENTS * ELEMENT; // 764
export const NAME_LEN = 12;
export const LAYER = 14; // element on/off flags (bit n = element n+1); the key count of a drum voice
export const TYPE = 59; // bits 0-2 voice type, bits 3-4 insertion type
export const VOICE_TYPES = ['AWM', 'VL', 'FDSP', 'AN-poly', 'AN-layer', 'AN+FDSP', 'Drum'];
export const DRUM = 6;

// The INIT VOICE of the main ROM v1.11: the common block at 232834h ("Init Voice  ", element 1 on) and the
// element at 2327B0h (both 8-bit, as in the bulk).
const INIT_COMMON = '496e697420566f69636520200064014040140001120a0d310432084000000000007f00017f40000100060036004d006a' +
  '001c402e400000007f400000002701303700000000007f7000000000400000200011001a00020000001c0040002e003c' +
  '006000280040000a000400000000007f400000044350403d5800405540000a0039685868540000009000000000000000' +
  '000000000000000000000000000000000000000040404040404040404040404040404040ffffffffffffffffffffffff' +
  'ffffffff00000000000000000000000000000000423e00000000000000000000000000000000000000007f5a';
const INIT_ELEMENT = '006400014080404080007f00017f0000005b0000008000071e017f008000003c8080808080807f000000000000070777' +
  '07ff000000000000001eff4024303c488080808040407777770480ffffff8080000000001e4007777778ffff24303c48' +
  '808080804077075030ff2024303c48808080804077075008000000000000000000000000';

const hex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
export const initCommon = () => hex(INIT_COMMON);
export const initElement = () => hex(INIT_ELEMENT);

export function initVoice() {
  const d = new Uint8Array(VOICE_SIZE);
  d.set(initCommon(), 0);
  for (let e = 0; e < ELEMENTS; e++) d.set(initElement(), COMMON + e * ELEMENT);
  return d;
}

export const voiceType = (d) => d[TYPE] & 7;
export const isDrum = (d) => voiceType(d) === DRUM;
export const elementOn = (d, e) => !!((d[LAYER] >> e) & 1);
export const voiceName = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME_LEN), (c) => (c & 0x7f) < 32 ? 32 : c & 0x7f)).trimEnd();

export function setVoiceName(d, name) {
  const s = String(name ?? '');
  for (let i = 0; i < NAME_LEN; i++) {
    const c = s.charCodeAt(i);
    d[i] = c >= 32 && c <= 126 ? c : 32;
  }
  return d;
}

/**
 * The 8-bit voice of a bulk's data (unpacked): a normal voice into the 764-byte layout (the elements that are
 * on go to their slots; the others keep `base`'s, or the INIT element); a drum voice: null (its own object).
 * The edit buffer's flags (bit 7 of name character 12 and of the category) are cleared.
 */
export function voiceFromBulk(u, base = null) {
  if ((u[TYPE] & 7) === DRUM) return null;
  const d = base ? Uint8Array.from(base) : initVoice();
  d.set(u.subarray(0, COMMON), 0);
  d[NAME_LEN - 1] &= 0x7f;
  d[12] &= 0x7f;
  let k = 0;
  for (let e = 0; e < ELEMENTS; e++) {
    if (!elementOn(d, e)) continue;
    const at = COMMON + k * ELEMENT;
    if (at + ELEMENT <= u.length) d.set(u.subarray(at, at + ELEMENT), COMMON + e * ELEMENT);
    k++;
  }
  return d;
}

/** The 8-bit bulk data of a normal voice: the common block and the elements that are on. */
export function voiceToBulk(d) {
  const parts = [d.subarray(0, COMMON)];
  for (let e = 0; e < ELEMENTS; e++) if (elementOn(d, e)) parts.push(d.subarray(COMMON + e * ELEMENT, COMMON + (e + 1) * ELEMENT));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** A voice bulk to the edit buffer (40 00 00) or to voice nn of bank b (1-4: 5b 00 nn). */
export const voiceMsg = (dev, d, addr = [0x40, 0, 0]) => exBulk(dev, EX_ID, addr, pack7(voiceToBulk(d)));

/** The 8-bit data of a voice bulk's 7-bit data. */
export const voiceData = (raw7) => unpack7(raw7);
