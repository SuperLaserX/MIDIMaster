// The Nord Piano (OS 1.50), Piano 2 (OS 1.22) and Piano 3 (OS 2.04): the bits of a program, the messages, the controllers and
// the program files. Data: 32 letters, then the bits in the order of the unit's own tables (bits, highest value, start value,
// controller). Evidence: docs/devices/clavia-nordpiano123.md.
import { getBits, setBits } from './clavia-nord-dump.js';
import { base } from './clavia-nord-cbin.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export { getBits, setBits };
export const HEAD = 32, REACH = 128, VERSION = 1, ANY = 0x7f; // the unit takes every id
export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');

// id:bits,highest,start,controller; "-" is never used by the unit; "x..." has no name on the panel
const SPEC = {
  p1: {
    NAME: 'Nord Piano', model: 0x0f, format: 0x68, older: [0x67], os: '1.50', banks: 1, places: 120, kind: 'nppg', live: 'npli',
    pianos: ['Grand', 'Upright', 'E.Piano', 'E.Grand', 'Clavinet', 'Harpsi'], category: [21, 22, 23, 29, 27, 28],
    text: `type:3,5,0,12 m:7,8,0,44 var:7,3,0,45 x1:7,49,0 x2:7,49,0 x3:7,49,0 x4:7,49,0 trans:4,12,6 touch:2,3,0,33 noise:1,1,0,78 res:1,1,0,79 transOn:1,1,0 -:26
      bass:7,127,64,114 midFreq:7,127,64,117 mid:7,127,64,116 treble:7,127,64,113 rate1:7,127,64,63 fx1:4,7,0,60 rate2:7,127,64,62 fx2:4,8,0,61 drive:7,127,0,111 amp:3,3,0,81 wet:7,127,64,102 verb:4,5,0,96
      eqOn:1,1,0,115 fx1On:1,1,0,69 fx2On:1,1,0,80 ampOn:1,1,0,86 verbOn:1,1,0,97 -:76`,
    older1: (w, r) => w('transOn', r('trans') === 6 ? 0 : 1),
  },
  p2: {
    NAME: 'Nord Piano 2', model: 0x15, format: 2, older: [0, 1], os: '1.22', banks: 2, places: 120, kind: 'np2p', live: 'np2l',
    pianos: ['Grand', 'Upright', 'EPiano1', 'EPiano2', 'Clavinet', 'Harps'],
    text: `split:2,2,0,14 point:7,87,38 transOn:1,1,0,15 trans:4,12,7 touch:2,3,0,33 sustPed:2,2,0,34 -:14
      pianoOn:1,1,1,46 pianoLvl:7,127,127,106 pianoOct:4,13,7,105 type:3,5,0,12 m:7,49,0,44 var:7,49,0,45 acoustics:2,3,0,79 noise:1,1,0,78 p1:15,32767,0 p2:15,32767,0 p3:2,3,0 -:32
      synOn:1,1,0,55 synLvl:7,127,127,51 synOct:4,13,7,56 attack:7,127,32,53 release:7,127,32,54 sample:7,49,0,52 s1:15,32767,0 s2:15,32767,0 s3:2,3,0 -:15
      fx1On:1,1,0,69 fx1Part:1,1,0,70 fx1:4,7,0,60 rate1:7,127,64,63 fx2On:1,1,0,80 fx2Part:1,1,0,71 fx2:4,8,0,61 rate2:7,127,64,62 delOn:1,1,0,84 delPart:1,1,0,85 feedback:2,3,1,76 tempo:7,127,64 delWet:7,127,64,75
      eqOn:1,1,0,115 eqPart:1,1,0,118 midFreq:7,127,64,117 treble:7,127,64,113 mid:7,127,64,116 bass:7,127,64,112 ampOn:1,1,0,86 ampPart:1,1,0,87 amp:3,4,0,81 drive:7,127,0,111 verbOn:1,1,0,97 verb:3,5,0,96 wet:7,127,64,102 -:31`,
    older1: (w, r) => { if (r('touch') > 1) w('touch', r('touch') - 1); },
  },
  p3: {
    NAME: 'Nord Piano 3', model: 0x28, format: 4, older: [3], os: '2.04', banks: 4, places: 50, kind: 'np3p', live: 'np3l',
    pianos: ['Grand', 'Upright', 'E-Piano1', 'E-Piano2', 'Clavinet', 'Harpsichord'],
    text: `xL:3,1,0 xU:3,1,1 pianoOct:4,13,7,105 synOct:4,13,7,56 xPianoSus:1,1,0 xSynSus:1,1,0 xPianoVol:1,1,0 xSynVol:1,1,0 xCommon:1,1,0 split:2,2,0,14 xPoint:7,87,44 transOn:1,1,0,15 trans:4,12,7,17 mono:1,1,0,83 xMix:7,127,64 xOut:7,127,127 pianoLvl:7,127,127,106 synLvl:7,127,127,51 x18:3,1,0 pianoOn:1,1,1,46 synOn:1,1,1,55 x21:1,1,0 point:3,6,0,16 -:25
      type:3,5,0,12 m:7,49,0,44 var:7,49,0,45 acoustics:2,3,0,79 noise:1,1,0,78 touch:2,2,0,47 p1:15,32767,0 p2:15,32767,0 p3:2,3,0 pianoPed:2,3,0,107 -:40
      attack:7,127,0,53 release:7,127,64,54 sample:8,158,0,52 s1:15,32767,0 s2:15,32767,0 s3:2,3,0 dynamics:2,3,0,57 filVel:1,1,0 synPed:2,3,0,108 -:29
      fx1On:1,1,0,69 fx1Part:1,1,0,70 fx1:4,7,0,60 rate1:7,127,64,63 fx2On:1,1,0,80 fx2Part:1,1,0,71 fx2:4,5,0,61 rate2:7,127,64,62 delOn:1,1,0,84 delPart:1,1,0,85 feedback:2,3,1,76 tempo:7,127,64,92 delWet:7,127,64,75 -:1
      eqOn:1,1,0,115 -:1 midFreq:7,127,64,117 treble:7,127,64,113 mid:7,127,64,116 bass:7,127,64,112 ampOn:1,1,0,86 ampPart:1,1,0,87 amp:3,4,3,81 drive:7,127,0,111 verbOn:1,1,0,97 bright:1,1,0,98 verb:3,2,0,96 wet:7,127,64,102 -:17 fx1Ped:1,1,0,72 deep:1,1,0,73 eqPart:2,2,0,118 -:24`,
    older1: () => {}, // the flags of the pedals, which pedals() sets in every format
  },
};

function crcFile(b) { let c = 0xffff; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } return c; }

function unitOf(X) {
  const FIELDS = {}; let at = HEAD * 8;
  for (const t of X.text.trim().split(/\s+/)) {
    const [id, rest] = t.split(':'), [bits, max, def, cc] = rest.split(',').map(Number);
    if (id !== '-') FIELDS[id] = { id, at, bits, max, def, cc: cc ?? null };
    at += bits;
  }
  const SIZE = at / 8, BITS = SIZE - HEAD, FORMAT = X.format, count = X.banks * X.places, cat = X.category;
  if (!Number.isInteger(SIZE)) throw new Error(`layout ${at}`);
  const has = (id) => id in FIELDS, read = (d, id) => getBits(d, FIELDS[id]);
  /** Piano 3: two flags for each sound, which the unit sets with its choice of pedals. */
  const pedals = (d) => { if (has('pianoPed')) for (const [p, s, v] of [['pianoPed', 'xPianoSus', 'xPianoVol'], ['synPed', 'xSynSus', 'xSynVol']]) { const n = read(d, p); setBits(d, FIELDS[s], n & 1); setBits(d, FIELDS[v], n >> 1); } return d; };
  const write = (d, id, v) => { setBits(d, FIELDS[id], Math.max(0, Math.min(FIELDS[id].max, Math.round(v)))); if (/Ped$/.test(id)) pedals(d); };

  const nameOf = (d) => { let s = ''; for (let i = 0; i < HEAD && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
  const withName = (d, text) => { const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, 16); for (let i = 0; i < HEAD; i++) o[i] = i < t.length ? t.charCodeAt(i) : 0; return o; };
  /** The unit's own start values: also what an empty place loads. */
  const initProgram = () => { const d = new Uint8Array(SIZE); for (const f of Object.values(FIELDS)) setBits(d, f, f.def); return withName(d, 'Init'); };
  const EMPTY = initProgram().slice(HEAD), isEmpty = (d) => EMPTY.every((x, i) => d[HEAD + i] === x);
  /** The number that names a piano (p) or a sample (s), whatever its place in the list; 0: go by type and number. */
  const idOf = (d, k) => read(d, `${k}1`) * 2 ** 17 + read(d, `${k}2`) * 4 + read(d, `${k}3`);
  const setId = (d, k, v) => { if (!has(`${k}1`)) return; const n = Math.max(0, Math.min(0xffffffff, Math.floor(v) || 0)); write(d, `${k}1`, Math.floor(n / 2 ** 17)); write(d, `${k}2`, Math.floor(n / 4) % 32768); write(d, `${k}3`, n % 4); };

  /** Bits of an older format, as the unit changes them when it loads such a program. */
  const current = (d, format) => { if (X.older.includes(format)) X.older1((id, v) => write(d, id, v), (id) => read(d, id)); return pedals(d); };
  const known = (f) => f === FORMAT || X.older.includes(f);

  // messages. Piano: [bank, place, category, format]; Piano 2 and 3: [place, format]; what is stored has its format once more before the bits
  const AT = cat ? 11 : 9, LEN = (n) => AT + HEAD + Math.floor((n * 8) / 7) + 2, LENGTH = { [S.EDIT]: LEN(BITS), [S.STORED]: LEN(BITS + 2) };
  const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[3] === X.model;
  const formatOf = (m) => m[AT - 1];
  const is = (m, n) => isOurs(m) && m[4] === S.SERVICE && m[6] === n && m.length === LENGTH[n] && known(formatOf(m)) && S.crcOk(m);
  const isEdit = (m) => is(m, S.EDIT), isStored = (m) => is(m, S.STORED);
  const decode = (m) => { const a = Array.from(m), pre = a[6] === S.STORED ? 2 : 0; return current(Uint8Array.from([...a.slice(AT, AT + HEAD), ...S.fromSeven(a.slice(AT + HEAD, -2), BITS + pre).slice(pre)]), formatOf(a)); };
  const letters = (d) => Array.from(d.slice(0, HEAD), (x) => x & 127), head = (n, d) => (cat ? [0, n, cat[read(d, 'type')] ?? cat[0], FORMAT] : [n, FORMAT]);
  const encode = (msg, n, d, pre) => S.message(ANY, X.model, S.SERVICE, msg, [...head(n & 127, d), ...letters(d), ...S.toSeven([...pre, ...d.slice(HEAD)])], VERSION);
  const ask = (msg, data) => S.message(ANY, X.model, S.SERVICE, msg, data, VERSION);

  // places
  const placeOf = (n) => { const b = Math.floor(n / X.places), i = n % X.places; return `${X.banks > 1 ? `${'ABCD'[b]} ` : ''}${Math.floor(i / 5) + 1}:${(i % 5) + 1}`; };
  const select = (ch, n) => {
    const pc = [0xc0 | ch, n % X.places], bank = [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, Math.floor(n / X.places)]];
    return X.banks === 1 ? [pc] : X.model === 0x28 ? [[0xb0 | ch, 48, 0], ...bank, pc] : [...bank, pc]; // Piano 3: 48 leaves Live
  };
  /** To read a place by loading it. The Piano 2 does not load the selected place again, so its neighbour goes first. */
  const load = (ch, n) => (X.model === 0x15 ? [...select(ch, n ^ 1), ...select(ch, n)] : select(ch, n));

  // controllers
  /** What picks a sound goes as the whole program, with the number that names the old one taken out. */
  const ccOf = (id) => (/^(type|m|var|sample)$/.test(id) ? null : FIELDS[id].cc);
  const toCc = (f, v) => (f.max > 127 ? Math.min(127, v) : Math.ceil((v * 128) / (f.max + 1))), fromCc = (f, x) => (f.max > 127 ? x : Math.floor((x * (f.max + 1)) / 128));
  const BY_CC = new Map(Object.values(FIELDS).filter((f) => f.cc != null).map((f) => [f.cc, f]));
  const applyController = (d, cc, x) => {
    const f = BY_CC.get(cc); if (!f) return false;
    write(d, f.id, fromCc(f, x));
    if (/^(type|m|var)$/.test(f.id)) setId(d, 'p', 0); else if (f.id === 'sample') setId(d, 's', 0); // the unit does not tell the new one
    return true;
  };

  // files: "CBIN", the kind, bank, place, category, version, format, the bits, and a CRC-16 over all of it, low byte first
  const FILE = 26 + BITS + 2, kinds = [X.kind, X.live], kindOf = (b) => String.fromCharCode(...b.slice(8, 12));
  const refuse = (b) => {
    if (b.length < 26 || String.fromCharCode(...b.slice(0, 4)) !== 'CBIN' || !kinds.includes(kindOf(b))) return `It is not a .${X.kind} file.`;
    if (b.length !== FILE || !known((b[24] << 8) | b[25])) return 'It has the form of another system version. Load it into the unit and read it from there.';
    return crcFile(b.slice(0, -2)) === (b[FILE - 2] | (b[FILE - 1] << 8)) ? null : 'The file is damaged: its check sum is wrong.';
  };
  const fromFile = (b, name) => withName(current(Uint8Array.from([...new Uint8Array(HEAD), ...b.slice(26, 26 + BITS)]), (b[24] << 8) | b[25]), base(name));
  const file = (d) => {
    const b = new Uint8Array(FILE); b.set([...`CBIN\0\0\0\0${X.kind}`].map((c) => c.charCodeAt(0))); b.fill(255, 16, 20);
    if (cat) b.set([cat[read(d, 'type')] ?? cat[0], 0, 0, 0], 16);
    b[20] = FORMAT; b[25] = FORMAT; b.set(d.slice(HEAD), 26); const c = crcFile(b.slice(0, -2)); b[FILE - 2] = c & 255; b[FILE - 1] = c >> 8; return b;
  };

  return {
    ...X, FIELDS, SIZE, FORMAT, count, has, read, write, nameOf, withName, initProgram, isEmpty, idOf, setId, isOurs, isEdit, isStored, isProgram: (m) => isEdit(m) || isStored(m), decode,
    encodeEdit: (d) => encode(S.EDIT, 0, d, []), encodeStored: (n, d) => encode(S.STORED, n, d, [0, FORMAT]), numberOf: (m) => m[cat ? 8 : 7],
    askEdit: () => ask(S.ASK_EDIT, [0]), askStored: (n) => ask(S.ASK_STORED, [0, n & 127]), isAsk: (m) => isOurs(m) && m[4] === S.SERVICE && (m[6] === S.ASK_EDIT || m[6] === S.ASK_STORED),
    placeOf, select, load, ccOf, toCc, fromCc, applyController, files: { ending: X.kind, kind: X.kind, refuse, file, fromFile } /* takes the files of Live programs as they are */,
  };
}
export const UNITS = Object.fromEntries(Object.entries(SPEC).map(([k, x]) => [k, unitOf(x)]));
