// The Nord Stage 2 and Stage 2 EX (one OS for both, 3.00): the bits of a program and of a synth sound, the messages and the
// controllers. Data: 32 letters, the category, then the bits in the OS's order (its tables from 30225D9E on: bits, highest
// value, start value, controller). Evidence: docs/devices/clavia-nordstage2.md.
import { getBits, setBits } from './clavia-nord-dump.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const MODEL = 0x10, FORMAT = 7, SOUND_FORMAT = 6, VERSION = 3;
export const HEAD = 33, SIZE = HEAD + 519, SOUND_SIZE = HEAD + 32;
export const SLOTS = ['A', 'B'], BANKS = ['A', 'B', 'C', 'D'], COUNT = 400, SOUNDS = 300, LIVE = 5;
export const NONE = 0x11; // the category "No Cat"
/** The categories the unit has a name for, by their number in a dump; every other number up to 34 reads "No Cat". */
export const CATEGORIES = [[NONE, 'No Cat'], [0, 'Acoustic'], [30, 'Arpeggio'], [1, 'Bass'], [27, 'Clavinet'], [23, 'EPiano1'], [24, 'EPiano2'], [4, 'Fantasy'], [5, 'Fx'], [21, 'Grand'], [28, 'Harpsi'], [6, 'Lead'], [7, 'Organ'], [8, 'Pad'], [10, 'Pluck'], [11, 'String'], [12, 'Synth'], [22, 'Upright'], [14, 'User'], [13, 'Vocal'], [2, 'Wind']];

// id:bits,max,default,controller; "m" before the bits: the three morph amounts (Wheel, A.Touch, Ctrl.Pedal; signed, one bit
// longer) stand before the value; "-" is never used by the OS
const COMMON = `dual:1,1,0 focus:1,1,0,68 dualKb:1,1,0 -:1 splitLo:4,9,2 splitHi:4,9,7 zones:2,2,0 -:3 organStick:1,1,0 transOn:1,1,0 trans:4,12,7 tempo:12,210,90 -:13
  organ:2,2,0,23 -:6 vibB:3,5,5,24 third:1,1,1,26 fast:1,1,1,27 hard:1,1,0,28 -:10 vibV:3,2,2,24 vibVOn:1,1,0,25 -:12 vibF:3,3,0,24 vibFOn:1,1,0,25 -:12 detune:3,4,0,5 -:13
  verbOn:1,1,0,97 verb:3,5,2,96 wet:7,127,64,95 compOn:1,1,0,94 comp:7,127,0,93 rotOn:1,1,0,92 rotSrc:2,2,0,88 rotDrive:7,127,0,89 rotStop:1,1,0,91 rotFast:1,1,0,82 rotWheel:1,1,0 rotTouch:1,1,0 rotPedal:1,1,0 y1:7,127,0 y2:7,127,0`;
const BAR_CC = [9, 14, 15, 16, 17, 18, 19, 20, 21];
const bars = (p, two, bits, max, on) => BAR_CC.map((cc, i) => `${p}${i + 1}${two}:m${bits},${max},${on.includes(i) ? max : 0},${cc}`).join(' ');
const preset = (two) => `${bars('b', two, 4, 8, [0, 1, 2])} vibBOn${two}:1,1,0,25 perc${two}:1,1,0,22 -:11 ${bars('v', two, 4, 8, [0, 1, 2, 3, 7])} -:13 ${bars('f', two, 1, 1, range(9))} -:9`;
const part = (k, on, cc, end) => `${k}On:1,1,${on}${cc ? `,${cc + 2}` : ''} ${k}Level:m7,127,127${cc ? `,${cc + 1}` : ''} ${k}Zone:3,6,5 ${k}Oct:4,13,7${cc ? `,${cc}` : ''} ${end}`;
const effect = (k, on, src, type, clk, rate, amt) => `${k}On:1,1,0,${on} ${k}Src:2,2,1,${src} ${k}Type:3,5,0,${type} ${k}Clk:1,1,0,${clk} ${k}Div:m4,14,0,${rate} ${k}Rate:m7,127,64,${rate} ${k}Amt:m7,127,64,${amt}`;
const SYNTH = `modA:7,127,0,39 modD:7,127,127,40 modR:7,127,0,41 modVel:1,1,0,42 kind:3,5,0,43 wave:10,999,0,44 shape:m7,127,0,45 shapeMod:7,127,64,46 pitch:m7,24,12,45 skip:m1,1,0,45
  freq:m7,127,127,48 res:7,127,0,49 freqEnv:7,127,64,2 freqLfo:7,127,0,51 kbt:1,1,0,52 filter:3,4,0,53 ampA:7,127,0,54 ampD:7,127,127,55 ampR:7,127,0,56 ampVel:1,1,0,57 lfoRate:7,127,0,115 lfoWave:2,3,0,116
  s1:15,32767,0 s2:15,32767,0 s3:2,3,0 glide:7,127,0,34 voice:2,2,0,36 unison:3,6,0,37 vibrato:3,5,0,38 -:11`;
const SLOT = `${part('organ', 1, 99, 'organSust:1,1,0')} ${part('piano', 0, 105, 'pianoStick:1,1,0 pianoSust:1,1,1')} ${part('synth', 0, 111, 'synthStick:1,1,1 synthSust:1,1,1')} ${part('extern', 0, 0, 'externStick:1,1,1 externSust:1,1,1')}
  -:10 outOrgan:3,3,0 outPiano:3,3,0 outSynth:3,3,0 organLatch:1,1,0 organGate:1,1,0 pianoLatch:1,1,1 pianoGate:1,1,0 synthLatch:1,1,0 synthGate:1,1,0 -:12
  selB:1,1,0,3 -:7 selV:1,1,0,3 -:7 selF:1,1,0,3 -:7 ${preset('I')} ${preset('II')}
  type:3,5,0,8 m:7,49,0,29 clavSel:7,49,0,65 acoustics:2,3,0,98 pedalNoise:1,1,0,108 dynamics:2,3,0,33 clavHigh:2,3,0,30 clavLow:2,3,0,31 p1:15,32767,0 p2:15,32767,0 p3:2,3,0 -:30
  -:15 arpOn:1,1,0,109 arpClk:1,1,0,12 arpDiv:4,8,0,102 arpRate:8,127,0,102 arpDir:2,3,0,103 arpRange:2,3,0,104 lfoClk:1,1,0,13 lfoDiv:4,14,0,115 arpHold:1,1,0,110 -:17
  ${SYNTH}
  extParam:2,2,0 extCc:7,119,2 extVal:m7,127,0 extValOn:1,1,0 extB32:7,127,0 extB32On:1,1,0 extB0:7,127,0 extB0On:1,1,0 extProg:7,127,0 extProgOn:1,1,0 extCh:4,15,13 extPort:2,1,0 extVol:m7,127,0 extVolOn:1,1,0 extWheel:1,1,1 extTouch:1,1,1 extPedal:1,1,1 extCurve:3,2,1 extSwell:1,1,1 -:18
  fxFocus:2,2,0 ${effect('fx1', 69, 61, 60, 117, 63, 62)} ${effect('fx2', 74, 71, 70, 118, 73, 72)}
  delOn:1,1,0,80 delSrc:2,2,1,75 pong:1,1,0,79 delClk:1,1,0,119 delDiv:m4,14,0,77 delRate:m12,127,64,77 delAmt:m7,127,64,76 delFb:7,127,64,78
  ampOn:1,1,0,87 ampSrc:2,2,1,90 ampType:2,3,0,81 drive:7,127,0,83 high:7,127,64,86 mid:7,127,64,85 low:7,127,64,84 midFreq:7,127,64,6 -:29`;

function build(list, size) {
  const o = {}; let at = HEAD * 8;
  for (const [suffix, text] of list) for (const t of text.trim().split(/\s+/)) {
    const [id, rest] = t.split(':'), [b, max, def, cc] = rest.split(','), bits = Number(b.replace('m', ''));
    const morph = b[0] === 'm' ? range(3).map(() => { const m = { at, bits: bits + 1, signed: true }; at += bits + 1; return m; }) : null;
    if (id !== '-') o[id + suffix] = { id: id + suffix, name: id, slot: suffix, at, bits, max: Number(max), def: Number(def), cc: cc ? Number(cc) : null, morph };
    at += bits;
  }
  if (at !== size * 8) throw new Error(`layout ${at - HEAD * 8}`);
  return o;
}
/** The fields of a program (a slot's end with its letter) and of a synth sound, by id. */
export const FIELDS = build([['', COMMON], ['A', SLOT], ['B', SLOT]], SIZE), SOUND_FIELDS = build([['', SYNTH]], SOUND_SIZE);
export const read = (d, id, F = FIELDS) => getBits(d, F[id]);
export const write = (d, id, v, F = FIELDS) => setBits(d, F[id], Math.max(0, Math.min(F[id].max, Math.round(v))));
export { getBits, setBits };

// ---- names and start values
export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
export const nameOf = (d) => { let s = ''; for (let i = 0; i < 32 && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export function withName(d, text) { const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, 16); for (let i = 0; i < 32; i++) o[i] = i < t.length ? t.charCodeAt(i) : 0; return o; }
const start = (F, size) => { const d = new Uint8Array(size); for (const f of Object.values(F)) setBits(d, f, f.def); d[32] = NONE; return withName(d, 'Init'); };
/** The OS's own start values, with the organ alone on. */
export const initProgram = () => start(FIELDS, SIZE);
export const initSound = () => start(SOUND_FIELDS, SOUND_SIZE);

/** The number that names a piano (p) or a sample (s), whatever its place in the list; 0: go by type and number. */
export const idOf = (d, k, slot, F = FIELDS) => read(d, `${k}1${slot}`, F) * 2 ** 17 + read(d, `${k}2${slot}`, F) * 4 + read(d, `${k}3${slot}`, F);
export function setId(d, k, slot, v, F = FIELDS) { const n = Math.max(0, Math.min(0xffffffff, Math.floor(v) || 0)); write(d, `${k}1${slot}`, Math.floor(n / 2 ** 17), F); write(d, `${k}2${slot}`, Math.floor(n / 4) % 32768, F); write(d, `${k}3${slot}`, n % 4, F); }

// ---- a synth sound is 256 bits of a slot
const copy = (to, toAt, from, fromAt) => { for (let i = 0; i < 256; i++) { const a = toAt + i, b = fromAt + i, m = 128 >> (a & 7); if ((from[b >> 3] >> (7 - (b & 7))) & 1) to[a >> 3] |= m; else to[a >> 3] &= ~m; } return to; };
export const soundOf = (d, slot, was) => copy(Uint8Array.from(was ?? withName(initSound(), '')), HEAD * 8, d, FIELDS[`modA${slot}`].at);
export const withSound = (d, slot, s) => copy(Uint8Array.from(d), FIELDS[`modA${slot}`].at, s, HEAD * 8);

// ---- messages
export const ASK_SOUND = 1, SOUND = 2, ASK_STORED_SOUND = 3, STORED_SOUND = 4, ASK_EDIT = 5, EDIT = 6, ASK_STORED = 7, STORED = 8;
const LENGTH = { [SOUND]: 81, [STORED_SOUND]: 83, [EDIT]: 638, [STORED]: 640 };
const ANY = 0x7f; // the OS takes every id
export const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[3] === MODEL;
const is = (m, n, format) => isOurs(m) && m[4] === S.SERVICE && m[6] === n && m[10] === format && m.length === LENGTH[n] && S.crcOk(m);
export const isEdit = (m) => is(m, EDIT, FORMAT), isStored = (m) => is(m, STORED, FORMAT), isProgram = (m) => isEdit(m) || isStored(m);
export const isSlotSound = (m) => is(m, SOUND, SOUND_FORMAT), isStoredSound = (m) => is(m, STORED_SOUND, SOUND_FORMAT), isSound = (m) => isSlotSound(m) || isStoredSound(m);
const isKept = (n) => n === STORED || n === STORED_SOUND;
/** What is stored has its format before the bits once more, in two bytes. */
export function decode(m) { const a = Array.from(m), size = (isProgram(m) ? SIZE : SOUND_SIZE) - HEAD, pre = isKept(m[6]) ? 2 : 0; return Uint8Array.from([...a.slice(11, 43), a[9], ...S.fromSeven(a.slice(43, -2), size + pre).slice(pre)]); }
const msg = (n, a, b, format, d) => S.message(ANY, MODEL, S.SERVICE, n, [a, b, d[32] & 127, format, ...d.slice(0, 32).map((x) => x & 127), ...S.toSeven([...(isKept(n) ? [0, format] : []), ...d.slice(HEAD)])], VERSION);
/** n: place of a stored program (0-399) or sound (0-299) as the message has it. */
const place = (n) => [Math.floor(n / 100), n % 100];
export const numberOf = (m) => m[7] * 100 + m[8];
export const encodeEdit = (d) => msg(EDIT, 0, 0, FORMAT, d);
export const encodeStored = (n, d) => msg(STORED, ...place(n), FORMAT, d);
export const encodeSlotSound = (slot, d) => msg(SOUND, slot, 0, SOUND_FORMAT, d);
export const encodeStoredSound = (n, d) => msg(STORED_SOUND, ...place(n), SOUND_FORMAT, d);
const ask = (n, a, b) => S.message(ANY, MODEL, S.SERVICE, n, [a, b]);
export const askEdit = () => ask(ASK_EDIT, 0, 0), askStored = (n) => ask(ASK_STORED, ...place(n)), askSound = (slot) => ask(ASK_SOUND, slot, 0), askStoredSound = (n) => ask(ASK_STORED_SOUND, ...place(n));
export const isAsk = (m) => isOurs(m) && m[4] === S.SERVICE && [0, 1, 3, 5, 7].includes(m[6]);
/** "A:01:1": bank, page, button. */
export const placeOf = (n) => `${BANKS[Math.floor(n / 100)]}:${String(Math.floor((n % 100) / 5) + 1).padStart(2, '0')}:${(n % 5) + 1}`;
export const soundPlace = (n) => String(n + 1);

// ---- controllers: they reach the slot in focus
const MODEL_LETTER = ['B', 'V', 'F'];
/** Sent as a whole program: the number of the piano or sample goes with its place in the list. */
export const wholeProgram = (d, id) => /^(type|m)[AB]$/.test(id) || (/^wave[AB]$/.test(id) && read(d, `kind${id.slice(-1)}`) === 3);
/** The controller that sets a field in the state the program is in, or null: then the whole program goes. */
export function ccOf(d, id) {
  const f = FIELDS[id], slot = f.slot || SLOTS[read(d, 'focus')], v = (k) => read(d, k + slot), letter = MODEL_LETTER[read(d, 'organ')];
  if (f.cc == null || (f.slot && f.slot !== SLOTS[read(d, 'focus')])) return null;
  const k = f.name; let m;
  if ((m = /^([bvf])\d(II?)$/.exec(k))) return m[1].toUpperCase() === letter && (m[2] === 'II') === (v(`sel${letter}`) === 1) ? f.cc : null;
  if ((m = /^(vibBOn|perc)(II?)$/.exec(k))) return letter === 'B' && (m[2] === 'II') === (v('selB') === 1) ? f.cc : null;
  if ((m = /^vib([BVF])/.exec(k)) || (m = /^sel([BVF])/.exec(k))) return m[1] === letter ? f.cc : null;
  if (/^(third|fast|hard)$/.test(k)) return f.cc;
  if ((m = /^(arp|lfo|fx1|fx2|del)(Div|Rate)$/.exec(k))) return (v(`${m[1]}Clk`) === 1) === (m[2] === 'Div') ? f.cc : null;
  if (k === 'wave' && f.slot) return v('wave') < 128 ? f.cc : null; // the number itself, not scaled
  if (/^(shape|pitch|skip)$/.test(k)) return k === shapeOf(v('kind'), v('wave')) ? f.cc : null;
  return f.cc;
}
/** What the Shape knob moves for a waveform. */
export const shapeOf = (kind, wave) => (kind === 3 ? 'skip' : kind < 3 && wave === 2 ? 'pitch' : 'shape');
export const WAVE_COUNT = [4, 4, 4, 1000, 37, 62];
const BY_CC = new Map();
for (const f of Object.values(FIELDS)) if (f.cc != null) BY_CC.set(f.cc, [...(BY_CC.get(f.cc) || []), f]);
export const toCc = (f, v) => (f.name === 'wave' ? v : Math.ceil((v * 128) / (f.max + 1)));
export const fromCc = (f, x) => Math.floor((x * (f.max + 1)) / 128);
/** Puts a controller into the program as the OS does; false when it means nothing. */
export function applyController(d, cc, x) {
  const f = (BY_CC.get(cc) || []).find((g) => (g.name === 'wave' ? g.slot === SLOTS[read(d, 'focus')] : ccOf(d, g.id) === cc)); // (44 sets a waveform from any other, above 127 too)
  if (!f) return false;
  const w = (id, v) => write(d, id + f.slot, v);
  if (f.name === 'wave') w('wave', x); else setBits(d, f, fromCc(f, x));
  if (cc === 102) { w('arpDiv', fromCc(FIELDS.arpDivA, x)); w('arpRate', x); } // one knob, both values
  // the unit finds the new piano or sample itself; what it is called it does not tell
  if (f.name === 'type' || f.name === 'm') setId(d, 'p', f.slot, 0);
  if (f.name === 'wave' && read(d, `kind${f.slot}`) === 3) setId(d, 's', f.slot, 0);
  return true;
}
