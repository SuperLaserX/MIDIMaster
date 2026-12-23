// The Nord Wave (OS 2.14): the bits of a program, the messages and the controllers. Data: 32 letters, the category, then the
// bits in the OS's order (its tables at 301D48B0, 301CF060 and 301CE914: bits, highest value, start value, controller).
// Evidence: docs/devices/clavia-nordwave.md.
import { getBits, setBits } from './clavia-nord-dump.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const MODEL = 0x0e, FORMAT = 8, HEAD = 33, SIZE = HEAD + 324;
export const SLOTS = ['A', 'B'], BANKS = 8, PLACES = 128, COUNT = BANKS * PLACES;

// id:bits,max,default,controller; "m" before the bits: three morph amounts (signed, one bit longer) go with the value;
// "-" is never used by the OS
const COMMON = '-:8 focus:1,1,0,119 layer:1,1,0,115 chordOn:1,1,0,112 chord1:12,4095,0 chord2:12,4095,0 chord3:12,4095,0 chord4:12,4095,0 split:7,100,40 -:98';
const SLOT = `octave:3,4,2,17 mono:2,2,0,15 glide:7,127,0,5 vibrato:3,5,0,56
  lfo1Wave:3,4,0,20 lfo1Dest:4,13,0,21 lfo1Poly:1,1,0,83 lfo1Rate:m7,127,46,19 lfo1Amt:m7,127,0,22 lfo2Wave:3,4,0,85 lfo2Dest:4,13,1,24 lfo2Single:1,1,0,87 lfo2Rate:m7,127,46,23 lfo2Amt:m7,127,0,25
  modA:m7,127,0,26 modD:m7,127,69,27 modAmt:m7,127,64,29 modDest:4,13,0,28 modRel:1,1,0,109
  wave1:3,5,5,30 fm1:7,36,0,47 misc1:7,31,0,48 table1:7,98,0,49 shape1:m7,127,0,79
  wave2:7,5,5,31 fm2:7,36,0,93 misc2:7,98,0,118 sample2:7,98,0,50 skip:1,1,0,51 sampleDecay:m7,127,127,52 semi:m7,48,24,78 fine:m7,127,64,33 shape2:m7,127,0,102
  sync:1,1,0,35 oscMod:2,2,0,105 oscModAmt:m7,127,0,70 mix:m7,127,127,8
  ampA:m7,127,0,73 ampD:m7,127,0,36 ampS:m7,127,127,37 ampR:m7,127,0,72 filA:m7,127,0,38 filD:m7,127,32,39 filS:m7,127,0,40 filR:m7,127,16,41
  filter:3,5,0,44 track:2,3,3,46 slope:1,1,0,58 filVel:1,1,0,45 freq:m7,127,127,74 res:m7,127,0,42 filEnv:m7,127,0,43
  level:m7,127,127,71 treble:7,127,64,113 bass:7,127,64,114 chorus:4,3,0,53 -:197`;
const EFFECTS = 'ampOn:1,1,0,92 drive:7,127,64,89 tempo:16,65535,32768,77 feedback:2,3,1,116 stereo:1,1,0,117 delAmt:m7,127,64,76 delOn:1,1,0,80 verb:3,4,2,96 wet:7,127,64,95 verbOn:1,1,0,97 -:118';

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
/** The fields of a program, by id; a slot's end with its letter. */
export const FIELDS = build([['', COMMON], ['A', SLOT], ['B', SLOT], ['', EFFECTS]], SIZE);
export const read = (d, id) => getBits(d, FIELDS[id]);
export const write = (d, id, v) => setBits(d, FIELDS[id], Math.max(0, Math.min(FIELDS[id].max, Math.round(v))));
export { getBits, setBits };

// ---- names and start values
export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
export const nameOf = (d) => { let s = ''; for (let i = 0; i < 32 && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export function withName(d, text) { const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, 16); for (let i = 0; i < 32; i++) o[i] = i < t.length ? t.charCodeAt(i) : 0; return o; }
/** The OS's own start values. */
export function initProgram() { const d = new Uint8Array(SIZE); for (const f of Object.values(FIELDS)) setBits(d, f, f.def); d[HEAD] = FORMAT; d[32] = 0; return withName(d, 'Init'); }

// ---- messages
const ANY = 0x7f; // the OS takes every id
const LENGTH = 415;
export const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[3] === MODEL;
const is = (m, n) => isOurs(m) && m[4] === S.SERVICE && m[6] === n && m[10] === FORMAT && m.length === LENGTH && S.crcOk(m);
export const isEdit = (m) => is(m, S.EDIT), isStored = (m) => is(m, S.STORED), isProgram = (m) => isEdit(m) || isStored(m);
export const decode = (m) => { const a = Array.from(m); return Uint8Array.from([...a.slice(11, 43), a[9], ...S.fromSeven(a.slice(43, -2), SIZE - HEAD)]); };
const msg = (n, a, b, d) => S.message(ANY, MODEL, S.SERVICE, n, [a, b, d[32] & 127, FORMAT, ...d.slice(0, 32).map((x) => x & 127), ...S.toSeven([...d.slice(HEAD)])]);
/** n: place of a stored program (0-1023) as the message has it. */
const place = (n) => [Math.floor(n / PLACES), n % PLACES];
export const numberOf = (m) => m[7] * PLACES + m[8];
export const encodeEdit = (d) => msg(S.EDIT, 0, 0, d), encodeStored = (n, d) => msg(S.STORED, ...place(n), d);
const ask = (n, a, b) => S.message(ANY, MODEL, S.SERVICE, n, [a, b]);
export const askEdit = () => ask(S.ASK_EDIT, 0, 0), askStored = (n) => ask(S.ASK_STORED, ...place(n));
export const askControllers = () => S.message(ANY, MODEL, S.SERVICE, S.CONTROLLERS);
export const isAsk = (m) => isOurs(m) && m[4] === S.SERVICE && [S.CONTROLLERS, S.ASK_EDIT, S.ASK_STORED].includes(m[6]);
/** "1:2": bank and number, as the display has it. */
export const placeOf = (n) => `${Math.floor(n / PLACES) + 1}:${(n % PLACES) + 1}`;

// ---- controllers: slot A and the shared values on the unit's channel, slot B on the next one
const BY_CC = new Map();
for (const f of Object.values(FIELDS)) if (f.cc != null) BY_CC.set(`${f.slot === 'B' ? 1 : 0}:${f.cc}`, f);
const STEP = 512; // the delay's knob moves its time in these steps
/** The controller value for a field as it is in the program, or null when no controller hits it exactly. */
export const toCc = (f, v) => (f.id === 'tempo' ? (v % STEP ? null : v / STEP) : Math.ceil((v * 128) / (f.max + 1)));
export const fromCc = (f, x) => (f.id === 'tempo' ? x * STEP : Math.floor((x * (f.max + 1)) / 128));
/** Puts a controller into the program as the OS does; part: 0 the unit's channel, 1 the next. False when it means nothing. */
export function applyController(d, part, cc, x) {
  const f = BY_CC.get(`${part}:${cc}`);
  if (f) setBits(d, f, fromCc(f, x));
  return !!f;
}

// ---- the chord memory: a bit for each of 48 semitones above the played note; the unit plays the lowest two
const word = (n) => [`chord${Math.floor((n - 1) / 12) + 1}`, 1 << ((n - 1) % 12)];
export const chordOf = (d) => range(48).map((i) => i + 1).filter((n) => { const [w, b] = word(n); return read(d, w) & b; });
export function setChord(d, notes) {
  for (const n of range(4)) write(d, `chord${n + 1}`, 0);
  for (const n of new Set(notes)) if (n > 0 && n <= 48) { const [w, b] = word(n); write(d, w, read(d, w) | b); }
}
