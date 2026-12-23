// Waldorf Q and Q+: their data, taken from their own systems 3.02 and 3.54, which hold the same but for a few settings and the analog filters; the messages:
// waldorf-q-protocol.js. docs/devices/waldorf-q.md.

import * as common from './waldorf-q-protocol.js';
import { protocol, MULTI, DRUM, instAt, hex, ranges, cleaner, soundCleaner, drumCheckOf } from './waldorf-q-protocol.js';

export const SOUND = 384;
export const PATTERN = 536; // 24 bytes with the name, then 16 for each step
export const STEPS = 32;
export const stepAt = (i) => 24 + 16 * i;
/** Places as in waldorf-microq-codec.js. */
export const AT = { arp: 312, name: 364, category: 380, rxProgram: 21, channel: 36, id: 37, link: -1, inst: -1, mode: 33 };
export const patternSlot = (_b, n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ values a byte can hold, from the OS's parameter tables
const SOUND_CHECK = '9-9 16-112 52-76 0-127 40-88 0-127 0-14 0-127 0-5 0-127 0-13 0-127 0-31 0-127*4 16-112 52-76 0-127 40-88 0-127 0-14 0-127 0-5 0-127 0-13 0-127 0-31 0-127*4 16-112 52-76 0-127 40-88 0-127 '
  + '0-14 0-127 0-3 0-127 0-13 0-127*6 0-1 0-13 0-127 0-1*2 0-5 0-127 0-3 0-127*16 0-5*2 0-3*2 0-13 0-127*11 0-13 0-127 0-14 0-127*2 0-13 0-127*2 0-13 0-127*11 0-13 0-127 0-14 0-127*2 0-13 '
  + '0-127*3 1-3 0-127*4 0-13 0-127 0-2 0-3 0-99 0-33 0-127*15 0-33 0-127*15 0-5 0-127*2 0-1*2 0-127*7 0-5 0-127*2 0-1*2 0-127*7 0-5 0-127*2 0-1*2 0-127*7 0-4 0-127*11 0-4 0-127*11 0-4 0-127*11 '
  + '0-4 0-127*11 1-2 0-127 0-48*2 0-7 0-127 0-48*2 0-7 0-127 0-48*2 0-7 0-127 0-48*2 0-7 0-127 0-13 0-31 0-127 0-13 0-31 0-127 0-13 0-31 0-127 0-13 0-31 0-127 0-13 0-31 0-127 0-13 0-31 0-127 '
  + '0-13 0-31 0-127 0-13 0-31 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-58 0-127 0-48 0-127 0-3 0-16 0-15 '
  + '0-127*2 0-9 0-3 0-5 0-2 0-127 0-1*2 0-15 0-127*39 32-127*20';
const MULTI_CHECK = '0-127 0-121*4 0-127*11 32-127*16 0-5 0-99 0-17 0-127 16-112 0-127 0-7 0-47 0-127 0-2 0-127 0-100 1-127*2 0-127*2 0-63 0-127*5';
const GLOBAL_CHECK = '0-127*7 0-7 0-127*3 0-7 54-74 52-76 0-3 0-1 0-127*4 0-3 0-2 0-127 0-120*4 0-1 0-127*3 0-3 0-127*4 0-16 0-126 0-1 1-127 0-127 0-8 0-9 0-4 0-3 0-127 0-2 0-127*17 0-4 0-6 0-4 0-6 0-5 0-100 0-1 '
  + '0-8 0-127';

// ------------------------------------------------------------------ starting data, as the units make it; the pattern: "Free Pattern 1.0"
const INIT_SOUND = '09404040426003000064014000000000004040404260030000640340000000000034404042600400006405400000000000000250000000000014000a0064406440004000404000004000010000017f40000033004040404040014003000001'
  + '4000017f40000040404040404040014003007f0140007f03000064720140000000010014407f007f7f7f7f7f7f7f7f7f7f04007f7f006964647f0100000f407f7f002d40000000004000004000002840000000004000004000001e40000000'
  + '004000004001004000007f327f007f000000004000007f3460007f0f0000004000007f4040007f400000004000007f4040007f4000000100000000400000004000000040000000400101400304400507400000400000400000400000400000'
  + '40000040000040000040000040000040000040000040000040000000010f0907010000010c00010f000039040404040404040404040404040404044444444444444444444444444444444400000000496e697420536f756e642056312e3320'
  + '496e6974';
const INIT_MULTI = '7f02040b0c370000000000000000000046726565204d756c74692056312e3120000002644040000740000000017f007f200000000000000103644040000240000000017f007f200000000000000204644040000240000000017f007f200000'
  + '000000000305644040000240000000017f007f200000000000000406644040000240000000017f007f200000000000000507644040000240000000017f007f200000000000000608644040000240000000017f007f20000000000000070964'
  + '4040000240000000017f007f20000000000000080a644040000240000000017f007f20000000000000090b644040000240000000017f007f200000000000000a0c644040000240000000017f007f200000000000000b0d6440400002400000'
  + '00017f007f200000000000000c0e644040000240000000017f007f200000000000000d0f644040000240000000017f007f200000000000000e10644040000240000000017f007f200000000000000f11644040000240000000017f007f2000'
  + '00000000';
const INIT_DRUM = '0219004024407f0000021a004025407f0000021b004026407f0000021c004027407f0000021d004028407f0000021e004029407f0000021f00402a407f0000022000402b407f0000022100402c407f0000022200402d407f0000022300402e'
  + '407f0000022400402f407f00000225004030407f00000226004031407f00000227004032407f00000228004033407f00000229004034407f0000022a004035407f0000022b004036407f0000022c004037407f0000022d004038407f000002'
  + '2e004039407f0000022f00403a407f0000023000403b407f0000023100403c407f0000023200403d407f0000023300403e407f0000023400403f407f00000235004040407f00000236004041407f00000237004042407f0000023800404340'
  + '7f0000010014407f007f7f7f7f7f7f7f7f7f7f04007f7f006964647f0100000f407f7f00010f0907010000010c00010f0000390404040404040404040404040404040444444444444444444444444444444444496e6974204472756d6d6170'
  + '20312e30';
const INIT_GLOBAL = '000000004040000040400000404000000000000000000002040b0c0000000000000100000000010d400000000000000000000000000000000000000000000000000000000000000000';
const PLUS_CONTRAST = 127;
const INIT_PATTERN = '001f003c0010000046726565205061747465726e20312e30';
const INIT_STEP = '40644040080800000000000000000000';

const [S0, M0, D0] = [INIT_SOUND, INIT_MULTI, INIT_DRUM].map(hex);
const P0 = hex(INIT_PATTERN + INIT_STEP.repeat(STEPS));
const [SC, MC, GC] = [SOUND_CHECK, MULTI_CHECK, GLOBAL_CHECK].map(ranges);
export const soundCheck = (i) => SC[i];
export const multiCheck = (i) => MC[i < instAt(0) ? i : instAt(0) + ((i - instAt(0)) % 22)];
export const drumCheck = drumCheckOf(soundCheck, AT.arp);
const STEP_CHECK = [[0, 127], [0, 127], [0, 127], [0, 127], [0, 26], [0, 26], [0, 1], [0, 127]];
export const patternCheck = (i) => {
  if (i < stepAt(0)) return { 1: [0, 31], 2: [0, 2], 4: [0, 2] }[i] ?? (i > 7 ? [32, 127] : [0, 127]);
  return STEP_CHECK[(i - stepAt(0)) % 16] ?? [0, 127];
};
/** The effect types: 0 to 9, and the 5.1 delays of effect 2; the OS plays Bypass for the others. */
const EFFECTS = [[128, (v) => v < 10], [144, (v) => v < 10 || v > 31]];
/** The filter types 12 and 13 are the Q+'s analog filters, 24 and 12 dB; the Q takes them but has none: its own 24dB and 12dB LP. */
export const FILTER_TYPES = [77, 97];
const DIGITAL = { 12: 1, 13: 2 };
const plainSound = soundCleaner(SOUND, soundCheck, S0);
export const cleanSound = (d) => { const out = plainSound(d); for (const [i, there] of EFFECTS) if (!there(out[i])) out[i] = 0; return out; };
export const cleanMulti = cleaner(MULTI, multiCheck, M0);
export const cleanDrum = cleaner(DRUM, drumCheck, D0);
export const cleanPattern = cleaner(PATTERN, patternCheck, P0);
export const initSound = () => Uint8Array.from(S0);
export const initMulti = () => Uint8Array.from(M0);
export const initDrum = () => Uint8Array.from(D0);
export const initPattern = () => Uint8Array.from(P0);

const shared = { ...common, SOUND, PATTERN, STEPS, stepAt, AT, patternSlot, soundCheck, multiCheck, drumCheck, patternCheck, cleanSound, cleanMulti, cleanDrum, cleanPattern, initSound, initMulti, initDrum, initPattern };

/** The codec of the Q or, plus: true, the Q+: its settings are a message of another length. */
export function codec(plus) {
  const GLOBAL = plus ? 74 : 200; // the Q uses the first 73
  const G0 = new Uint8Array(GLOBAL);
  G0.set(hex(INIT_GLOBAL));
  if (plus) G0[40] = PLUS_CONTRAST;
  const globalCheck = (i) => (plus && i === 73 ? [0, 1] : GC[i] ?? [0, 127]);
  const cleanGlobal = cleaner(GLOBAL, globalCheck, G0);
  const ofUnit = plus ? cleanSound : (d) => { const out = cleanSound(d); for (const i of FILTER_TYPES) out[i] = DIGITAL[out[i]] ?? out[i]; return out; };
  const check = plus ? soundCheck : (i) => (FILTER_TYPES.includes(i) ? [0, 11] : soundCheck(i));
  const clean = { sound: ofUnit, multi: cleanMulti, drum: cleanDrum, pattern: cleanPattern, global: cleanGlobal };
  const messages = protocol({ model: 0x0f, sizes: { sound: SOUND, multi: MULTI, drum: DRUM, pattern: PATTERN, global: GLOBAL }, clean, sumAll: true, longMode: true });
  return { ...shared, ...messages, soundCheck: check, cleanSound: ofUnit, GLOBAL, globalCheck, cleanGlobal, initGlobal: () => Uint8Array.from(G0) };
}
