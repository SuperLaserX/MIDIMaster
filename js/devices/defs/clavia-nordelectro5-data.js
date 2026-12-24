// The Nord Electro 5 (OS 2.04): the bits of a program, the messages and the controllers. Data: 32 letters, then the bits in
// the OS's order (its tables from 301B6BD0 on: bits, highest value, start value, controller). Evidence:
// docs/devices/clavia-nordelectro5.md.
import { getBits, setBits } from './clavia-nord-dump.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const MODEL = 0x27, FORMAT = 4, VERSION = 1;
export const HEAD = 32, SIZE = HEAD + 119;
export const BANKS = 8, PLACES = 50, COUNT = BANKS * PLACES;
/** The places the unit's messages reach (1:01 to 3:28); the others are read by selecting them. */
export const REACH = 128;
/** The organ data: B3 and B3+Bass are one. */
export const ORGANS = ['b', 'b', 'p', 'v', 'f'];

// id:bits,max,default,controller; "-" is never used by the OS; "x..." has neither a name nor a controller in the OS
const bars = (p, two, on, last = '') => `${range(9).map((i) => `${p}${i + 1}${two}:4,8,${on[i]},${16 + i}`).join(' ')} ${p}Vib${two}:1,1,${p === 'v' || p === 'p' ? 1 : 0},85 ${last}`;
const organ = (p, on, first, last) => `${first} sel${p}:2,1,0,3 -:6 sel${p}U:2,1,0,3 -:6 ${bars(p, 1, on, last(1))} ${bars(p, 2, on, last(2))}`;
const TEXT = `lower:3,2,1,39 upper:3,2,2,40 octL:4,13,7,54 octU:4,13,7,55 sustL:1,1,1,56 sustU:1,1,1,57 ctrlL:1,1,0,58 ctrlU:1,1,0,59 xCommon:1,1,0 split:1,1,0,50 point:3,6,3,51 transOn:1,1,0,52 trans:4,12,7,53
  mix:7,127,64,13 gain:7,127,127,7 organ:3,4,0,9 onL:1,1,1,41 onU:1,1,1,42 live:1,1,0,25 -:48
  type:3,5,0,12 m:7,49,0,44 var:7,49,0,45 acoustics:2,3,0,98 touch:2,3,0,46 mono:1,1,0,83 p1:15,32767,0 p2:15,32767,0 p3:2,3,0 -:42
  attack:7,127,0,33 release:7,127,64,34 sample:8,158,0,35 s1:15,32767,0 s2:15,32767,0 s3:2,3,0 dynamics:2,3,0,36 filVel:1,1,0,37 -:31
  ${organ('b', [8, 8, 8, 0, 0, 0, 0, 0, 0], 'vibB:3,5,5,84 third:1,1,1,95 level:2,3,0,88 xB3:1,1,0 -:9', (n) => `perc${n}:1,1,0,87 bass1${n}:4,8,8,16 bass2${n}:4,8,8,17 -:10`)}
  ${organ('v', [8, 8, 8, 8, 0, 0, 0, 0, 0], 'vibV:3,2,2,84 -:13', () => '-:11')}
  ${organ('f', [8, 0, 0, 0, 0, 0, 0, 0, 0], 'vibF:3,3,0,84 -:13', () => '-:11')}
  ${organ('p', [8, 0, 0, 0, 0, 0, 0, 0, 0], '-:16', (n) => `pPerc${n}:1,1,0,87 -:10`)}
  fx1On:1,1,0,69 fx1Part:1,1,0,71 fx1:4,7,0,60 rate1:7,127,64,63 fx2On:1,1,0,80 fx2Part:1,1,0,72 fx2:4,5,0,61 rate2:7,127,64,62 delOn:1,1,0,94 delPart:1,1,0,105 feedback:2,3,1,104 tempo:7,127,64,92 delWet:7,127,64,103 pong:1,1,0,93
  eqOn:1,1,0,115 -:1 midFreq:7,127,64,117 treble:7,127,64,113 mid:7,127,64,116 bass:7,127,64,118 ampOn:1,1,0,86 ampPart:1,1,0,112 amp:3,5,0,81 drive:7,127,0,111 verbOn:1,1,0,97 verb:3,4,0,96 wet:7,127,64,102
  stop:1,1,0,79 fast:1,1,0,82 -:1 y1:7,127,0 y2:7,127,0 fx1Ped:1,1,0,73 deep:1,1,0,74 eqPart:2,2,0,119 -:25`;

/** The fields of a program by id. */
export const FIELDS = (() => {
  const o = {}; let at = HEAD * 8;
  for (const t of TEXT.trim().split(/\s+/)) {
    const [id, rest] = t.split(':'), [bits, max, def, cc] = rest.split(',').map(Number);
    if (id !== '-') o[id] = { id, at, bits, max, def, cc: cc ?? null };
    at += bits;
  }
  if (at !== SIZE * 8) throw new Error(`layout ${at - HEAD * 8}`);
  return o;
})();
export const read = (d, id) => getBits(d, FIELDS[id]);
export const write = (d, id, v) => setBits(d, FIELDS[id], Math.max(0, Math.min(FIELDS[id].max, Math.round(v))));
export { getBits, setBits };

// ---- names and start values
export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
export const nameOf = (d) => { let s = ''; for (let i = 0; i < HEAD && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
/** The unit keeps 16 of the 32 letters. */
export function withName(d, text) { const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, 16); for (let i = 0; i < HEAD; i++) o[i] = i < t.length ? t.charCodeAt(i) : 0; return o; }
/** The OS's own start values: also what an empty place loads. */
export const initProgram = () => { const d = new Uint8Array(SIZE); for (const f of Object.values(FIELDS)) setBits(d, f, f.def); return withName(d, 'Init'); };
const EMPTY = initProgram().slice(HEAD);
export const isEmpty = (d) => EMPTY.every((x, i) => d[HEAD + i] === x);

/** The number that names a piano (p) or a sample (s), whatever its place in the list; 0: go by type and number. */
export const idOf = (d, k) => read(d, `${k}1`) * 2 ** 17 + read(d, `${k}2`) * 4 + read(d, `${k}3`);
export function setId(d, k, v) { const n = Math.max(0, Math.min(0xffffffff, Math.floor(v) || 0)); write(d, `${k}1`, Math.floor(n / 2 ** 17)); write(d, `${k}2`, Math.floor(n / 4) % 32768); write(d, `${k}3`, n % 4); }

// ---- messages
const LENGTH = { [S.EDIT]: 179, [S.STORED]: 181 }, ANY = 0x7f; // the OS takes every id
export const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[3] === MODEL;
const is = (m, n) => isOurs(m) && m[4] === S.SERVICE && m[6] === n && m[8] === FORMAT && m.length === LENGTH[n] && S.crcOk(m);
export const isEdit = (m) => is(m, S.EDIT), isStored = (m) => is(m, S.STORED), isProgram = (m) => isEdit(m) || isStored(m);
/** What is stored has its format before the bits once more, in two bytes. */
export function decode(m) { const a = Array.from(m), pre = a[6] === S.STORED ? 2 : 0; return Uint8Array.from([...a.slice(9, 41), ...S.fromSeven(a.slice(41, -2), SIZE - HEAD + pre).slice(pre)]); }
const letters = (d) => Array.from(d.slice(0, HEAD), (x) => x & 127);
export const encodeEdit = (d) => S.message(ANY, MODEL, S.SERVICE, S.EDIT, [0, FORMAT, ...letters(d), ...S.toSeven(d.slice(HEAD))], VERSION);
/** n: 0-127, the place counted from 1:01 on. */
export const encodeStored = (n, d) => S.message(ANY, MODEL, S.SERVICE, S.STORED, [n & 127, FORMAT, ...letters(d), ...S.toSeven([0, FORMAT, ...d.slice(HEAD)])], VERSION);
export const numberOf = (m) => m[7];
export const askEdit = () => S.message(ANY, MODEL, S.SERVICE, S.ASK_EDIT, [0], VERSION);
/** The first byte is a bank the OS does not look at. */
export const askStored = (n) => S.message(ANY, MODEL, S.SERVICE, S.ASK_STORED, [0, n & 127], VERSION);
export const isAsk = (m) => isOurs(m) && m[4] === S.SERVICE && (m[6] === S.ASK_EDIT || m[6] === S.ASK_STORED);
/** "1:08": bank and program, as on the display. */
export const placeOf = (n) => `${Math.floor(n / PLACES) + 1}:${String((n % PLACES) + 1).padStart(2, '0')}`;
/** Program mode (not Live, not Set List): the only one the messages work on. */
export const programMode = (ch) => [0xb0 | ch, 48, 0];
/** Selects a program; the one already selected is loaded again. */
export const select = (ch, n) => [programMode(ch), [0xb0 | ch, 0, 0], [0xb0 | ch, 32, Math.floor(n / PLACES)], [0xc0 | ch, n % PLACES]];

// ---- controllers
export const organOf = (d) => ORGANS[read(d, 'organ')];
/** The preset the panel and the controllers work on: 1 or 2. */
export const presetOf = (d) => read(d, `sel${organOf(d)}`) + 1;
/** The controller that sets a field in the state the program is in, or null: then the whole program goes. */
export function ccOf(d, id) {
  const f = FIELDS[id], p = organOf(d), mine = (x, two) => x === p && Number(two) === presetOf(d); let m;
  // the panel's drawbars come with Live; the number of a piano or sample goes with its place in the list
  if (f.cc == null || /^(live|type|m|var|sample)$/.test(id)) return null;
  if ((m = /^([bvfp])(\d)([12])$/.exec(id))) return mine(m[1], m[3]) && !(p === 'b' && m[2] < 3) ? f.cc : null; // 16 and 17 set the B3's bass drawbars too
  if (/^bass/.test(id)) return null;
  if ((m = /^([bvfp])Vib([12])$/.exec(id))) return mine(m[1], m[2]) ? f.cc : null;
  if ((m = /^(perc|pPerc)([12])$/.exec(id))) return mine(m[1] === 'perc' ? 'b' : 'p', m[2]) ? f.cc : null;
  if ((m = /^sel([bvfp])(U?)$/.exec(id))) return m[1] === p && read(d, `sel${p}`) === read(d, `sel${p}U`) ? f.cc : null;
  if ((m = /^vib([BVF])$/.exec(id))) return m[1].toLowerCase() === p ? f.cc : null;
  return f.cc;
}
export const toCc = (f, v) => Math.ceil((v * 128) / (f.max + 1));
export const fromCc = (f, x) => (f.id === 'sample' ? x : Math.floor((x * (f.max + 1)) / 128));
const BY_CC = new Map();
for (const f of Object.values(FIELDS)) if (f.cc != null) BY_CC.set(f.cc, [...(BY_CC.get(f.cc) || []), f.id]);
/** Puts a controller into the program as the OS does; false when it means nothing. */
export function applyController(d, cc, x) {
  const p = organOf(d), two = presetOf(d), set = (id) => { setBits(d, FIELDS[id], fromCc(FIELDS[id], x)); return true; };
  if (!BY_CC.has(cc)) return false;
  if (cc === 3) return set(`sel${p}`) && set(`sel${p}U`);
  if (cc >= 16 && cc <= 24) { set(`${p}${cc - 15}${two}`); if (p === 'b' && cc < 18) set(`bass${cc - 15}${two}`); return true; }
  if (cc === 85) return set(`${p}Vib${two}`);
  if (cc === 87) return p === 'b' ? set(`perc${two}`) : p === 'p' ? set(`pPerc${two}`) : false;
  if (cc === 84) return p === 'p' ? false : set(`vib${p.toUpperCase()}`);
  const id = BY_CC.get(cc)[0];
  set(id);
  // the unit finds the new piano or sample itself; what names it, it does not tell
  if (id === 'type' || id === 'm' || id === 'var') setId(d, 'p', 0);
  if (id === 'sample') setId(d, 's', 0);
  return true;
}
