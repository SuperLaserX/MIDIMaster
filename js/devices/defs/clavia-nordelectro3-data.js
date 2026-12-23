// The bytes of a Nord Electro 3 / 3 HP / 4 program. Data: 32 name bytes, the category byte that the OS sends before the format,
// then 108 bytes of bit fields; a stored program has the format's number before them once more. Tables: OS 3.14 at 300BF9D4,
// OS 3.16 (HP) at 300C6EFC, Electro 4 OS 1.22 from 300E748C on. `hp` below is false (Electro 3), true (HP) or 'e4'. Controllers and their contexts: found by sending each one to the OS in every program state.
import { getBits, setBits } from './clavia-nord-dump.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const FORMAT = 0x65, FORMAT4 = 0x67, BITS = 108, HEAD = 33, SIZE = HEAD + BITS, COUNT = 128;
export const MODEL = { e3: 0x11, hp: 0x14, e4: 0x17 };

const bar = (p, n, on, max = 8, bits = 4) => range(n).map((i) => `${p}${i + 1}:${bits},${max},${on.includes(i) ? max : 0}`).join(' ');
const PRESET = `${bar('b', 9, [0, 1, 2])} ${bar('v', 9, [0, 1, 7, 8])} ${bar('f', 9, [0, 1, 2], 1, 1)}
  vibB:3,5,0,84 vibBOn:1,1,0 vibVOn:1,1,0,85 vibF:2,3,0,84 vibFOn:1,1,0,85 percFast:1,1,0,88 percSoft:1,1,0,89 percThird:1,1,0,95 perc:1,1,0,87 octave:3,4,2 -:48`;
// id:bits,max,default,controller; "-" is never used by the OS
const layout = (hp) => [['', `inst:1,1,0,13 -:71 organ:2,2,0,9 split:1,1,0 point:7,127,59 selB:1,1,1,3 selV:1,1,1,3 selF:1,1,1,3 -:67`], ['1', PRESET], ['2', PRESET],
  ['', `type:3,5,0,12 ${range(6).map((i) => `m${i}:7,49,0,44`).join(' ')} mono:1,1,0,83 pickup:2,3,0 brill:1,1,0,103 treble:1,1,0,104 medium:1,1,0,105 soft:1,1,0,106 clav:1,1,0
    attack:2,3,0,33 release:2,3,0,34 octPiano:3,4,2,29 octSamp:3,4,2,29 ${hp ? 'acoustics:2,3,0,98 dynamics:2,3,0,99 -:45' : '-:49'}
    bass:7,127,64,114 freq:7,127,64,117 mid:7,127,100,116 high:7,127,64,113 rate1:7,127,64,63 fx1:4,8,0,60 rate2:7,127,64,62 fx2:4,8,0,61 drive:7,127,0,111 amp:3,4,0,81 wet:7,127,64,102 verb:3,4,0,96 gain:7,127,127,7
    stop:1,1,0,79 fast:1,1,0,82 ${hp ? 'delay:1,1,0,94 pong:1,1,0,93 time:7,127,0,92 -:48' : '-:57'}`],
  ...['O', 'P'].map((k) => [k, 'eqOn:1,1,0,115 fx1On:1,1,0,69 fx2On:1,1,0,80 ampOn:1,1,0,86 verbOn:1,1,0,97 -:83'])];

// the Electro 4 keeps the organ models apart, with an octave shift each
const PRESET4 = `${bar('b', 9, [0, 1, 2])} vibB:3,5,0,84 vibBOn:1,1,0 percFast:1,1,0,88 percSoft:1,1,0,89 percThird:1,1,0,95 perc:1,1,0,87 octB:3,4,2 -:25
  ${bar('v', 9, [0, 1, 7, 8])} vibVOn:1,1,0,85 octV:3,4,2 -:16 ${bar('f', 9, [0, 1, 2], 1, 1)} vibF:2,3,0,84 vibFOn:1,1,0,85 octF:3,4,2 -:25`;
const layout4 = () => [['', 'inst:1,1,0,13 organ:2,2,0,9 split:1,1,0 point:7,127,59 -:45 selB:2,1,1,3 -:14 selV:2,1,1,3 -:14 selF:2,1,1,3 -:14'], ['1', PRESET4], ['2', PRESET4],
  ['', `type:3,5,0,12 m:7,49,0,44 clavSel:3,7,0,45 x1:15,32767,0 x2:15,32767,0 x3:2,3,0 mono:1,1,0,83 pickup:2,3,0 brill:1,1,0,103 treble:1,1,0,104 medium:1,1,0,105 soft:1,1,0,106 clav:1,1,0
    attack:2,3,0,33 release:2,3,0,34 octPiano:3,4,2,29 octSamp:3,4,2,29 acoustics:2,3,0,98 dynamics:2,3,0,99 -:45
    bass:7,127,64,114 freq:7,127,64,117 mid:7,127,100,116 high:7,127,64,113 rate1:7,127,64,63 fx1:4,8,0,60 rate2:7,127,64,62 fx2:4,8,0,61 drive:7,127,0,111 amp:3,4,0,81 wet:7,127,64,102 verb:3,4,0,96 gain:7,127,127,7
    stop:1,1,0,79 fast:1,1,0,82 delay:1,1,0,94 pong:1,1,0,93 time:7,127,0,92 y1:7,127,0 y2:7,127,0 -:34`], ...layout(true).slice(-2)];

/** The fields of a model by name: {id, at, bits, max, def, cc}. */
export function fieldsOf(hp) {
  const o = {}; let at = HEAD * 8;
  for (const [k, text] of hp === 'e4' ? layout4() : layout(hp)) for (const t of text.trim().split(/\s+/)) { const [id, rest] = t.split(':'), [bits, max, def, cc] = rest.split(',').map(Number); if (id !== '-') o[id + k] = { id: id + k, at, bits, max, def, cc: cc ?? null }; at += bits; }
  if (at !== SIZE * 8) throw new Error(`layout ${at}`);
  return o;
}
export const get = (d, f) => getBits(d, f);
export const set = (d, f, v) => setBits(d, f, Math.max(0, Math.min(f.max, v)));
export function init(F, name = 'Init') { const d = new Uint8Array(SIZE); for (const f of Object.values(F)) setBits(d, f, f.def); d[32] = kindOf(d, F.x1 && 'e4'); return withName(d, name); }

export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
export const nameOf = (d) => { let s = ''; for (let i = 0; i < 32 && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export function withName(d, text) { const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[^ -~]/g, '').slice(0, 31); for (let i = 0; i < 32; i++) o[i] = i < t.length ? t.charCodeAt(i) : 0; return o; }

export const decode = (p) => Uint8Array.from([...p.name, p.kind, ...(p.stored ? S.fromSeven(p.bits, BITS + 2).slice(2) : S.fromSeven(p.bits, BITS))]);
/** The category the OS gives a program: organs B3, Farf, VX, then the piano types, then samples. */
const PLACE = { 3: [72, 440], 4: [1, 440] }; // where organ and type are
export const kindOf = (d, hp) => { const [o, t] = PLACE[hp === 'e4' ? 4 : 3], at = HEAD * 8; return getBits(d, { at, bits: 1 }) ? [0x15, 0x16, 0x17, 0x18, 0x19, 0x0e][getBits(d, { at: at + t, bits: 3 })] ?? 0x0e : 0x12 + getBits(d, { at: at + o, bits: 2 }); };
const gen = (model) => (model === MODEL.e4 ? 'e4' : model === MODEL.hp);
export const formatOf = (model) => (model === MODEL.e4 ? FORMAT4 : FORMAT);
const body = (d, model, pre = []) => [kindOf(d, gen(model)), formatOf(model), ...d.slice(0, 32), ...S.toSeven([...pre, ...d.slice(HEAD)])];
export const encodeEdit = (id, model, d) => S.message(id, model, S.SERVICE, S.EDIT, [0, 0, ...body(d, model)]);
export const encodeStored = (id, model, n, d) => S.message(id, model, S.SERVICE, S.STORED, [0, n, ...body(d, model, [0, formatOf(model)])]);

/** Electro 4: the number that names the piano or sample, whatever its place in the list; 0: go by type and model. */
export const soundId = (F, d) => get(d, F.x1) * 2 ** 17 + get(d, F.x2) * 4 + get(d, F.x3);
export function setSoundId(F, d, v) { const n = Math.max(0, Math.min(0xffffffff, Math.floor(v) || 0)); setBits(d, F.x1, Math.floor(n / 2 ** 17)); setBits(d, F.x2, Math.floor(n / 4) % 32768); setBits(d, F.x3, n % 4); }

// ---- controllers
const PLAIN = new Set('inst organ type mono brill treble medium soft attack release acoustics dynamics bass freq mid high rate1 fx1 rate2 fx2 drive amp wet verb gain stop fast delay pong time m clavSel'.split(' '));
/** Electro 4: sent as a whole program: the ID goes with the model, the pick-up has two fields, and 27 / 28 set the B3's octave whatever the organ. */
export const wholeProgram = (id) => /^(type|m|clavSel|oct[VF]\d)$/.test(id);
/** The controller that moves a field in the state the program is in, or null. */
export function ccOf(F, d, id) {
  const f = F[id], v = (k) => getBits(d, F[k]), organ = v('organ'), letter = 'BFV'[organ], sel = letter ? v(`sel${letter}`) : 1;
  if (PLAIN.has(id)) return f.cc;
  // while a piano plays the OS goes on using the organ model and preset it played last for these: not to be told from a program
  if (v('inst') && /^([bfv]\d|octave|oct[BFV]\d|vib|perc|sel)/.test(id)) return null;
  const e4 = !!F.octB1;
  let m = /^([bfv])(\d)([12])$/.exec(id);
  if (m) return m[1].toUpperCase() === letter ? (m[3] === '1' ? 69 : 15) + Number(m[2]) : null;
  m = /^oct(ave|[BFV])([12])$/.exec(id);
  if (m) return m[1] === 'ave' || m[1] === letter ? 29 - Number(m[2]) : null;
  if (id === 'vibBOn1') return 107;
  if (id === 'vibBOn2') return organ === 0 ? 85 : null;
  m = /^vib([BFV])(?:On)?([12])$/.exec(id);
  if (m) return m[1] === letter && Number(m[2]) === ((v('split') && !e4) || sel ? 2 : 1) ? f.cc : null;
  m = /^perc[A-Z]?[a-z]*([12])$/.exec(id);
  // an Electro 4 playing another organ moves the preset the B3 had, which it doesn't tell
  if (m) return !(e4 && letter !== 'B') && Number(m[1]) === sel + 1 ? f.cc : null;
  if (id.startsWith('sel')) return id[3] === letter ? 3 : null;
  if (/^m\d$/.test(id)) return Number(id[1]) === v('type') ? 44 : null;
  if (id === 'octPiano' || id === 'octSamp') return (v('type') === 5) === (id === 'octSamp') ? 29 : null;
  m = /On([OP])$/.exec(id);
  return m && (m[1] === 'P') === (v('inst') === 1) ? f.cc : null;
}
export const toCc = (f, v) => Math.ceil((v * 127) / f.max);
export const fromCc = (f, v) => Math.floor((v * (f.max + 1)) / 128);
/** Puts a controller into the program as the OS does; false when it means nothing. */
export function applyController(F, d, cc, v) {
  const f = Object.values(F).find((x) => ccOf(F, d, x.id) === cc);
  if (!f) return false;
  setBits(d, f, fromCc(f, v));
  if (f.id === 'clavSel') set(d, F.pickup, get(d, f)); // the OS does it when the model is there
  if (F.x1 && (f.id === 'type' || f.id === 'm')) setSoundId(F, d, 0); // the unit finds the new model's
  return true;
}
