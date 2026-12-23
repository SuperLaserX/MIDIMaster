// Nord Stage Classic and Stage EX: the bytes of a program (412) and of a synth sound (39), the messages and the
// controllers, as OS 5.08 and 6.08 define them. Both hold the same tables. Evidence: docs/devices/clavia-nordstage.md.
import { frame, sumOk, payload, messageLength, readTable, getBits, setBits, withName } from './clavia-nord-dump.js';
import { PROGRAM_TABLE, PANEL_TABLE } from './clavia-nordstage-texts.js';

export { nameOf, withName, CHARS, getBits, setBits } from './clavia-nord-dump.js';
export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const MODEL = 0x0b;
export const SIZE = 412, SOUND_SIZE = 39;
const VERSION = 10, SOUND_VERSION = 3; // the first byte: the format this OS writes

const FIRST = 104;
const prog = readTable(PROGRAM_TABLE, FIRST), panelA = readTable(PANEL_TABLE, prog.end), panelB = readTable(PANEL_TABLE, panelA.end);
const SOUND_TABLE = PANEL_TABLE.trim().split(/ +/).filter((t) => t.startsWith('5:')).join(' ');
const sound = readTable(SOUND_TABLE, FIRST);
/** Fields by the OS's group:number: P the program's own, A and B the panels', S a synth sound's. */
export const FIELDS = { P: prog, A: panelA, B: panelB, S: sound };
export const field = (scope, id) => FIELDS[scope].byId[id];
export const read = (d, scope, id) => getBits(d, field(scope, id));
export const write = (d, scope, id, v) => { const f = field(scope, id); setBits(d, f, Math.max(0, Math.min(f.max, Math.round(v)))); };

const defaults = (d, scopes) => { for (const s of scopes) for (const f of FIELDS[s].list) if (f.def) setBits(d, f, f.def); return d; };
/** The OS's own start values, with the organ alone switched on. */
export function initProgram() {
  const d = defaults(new Uint8Array(SIZE), ['P', 'A', 'B']);
  d[0] = VERSION;
  for (const s of ['A', 'B']) for (const id of ['9:10', '9:16', '9:22']) write(d, s, id, 0);
  for (const s of ['A', 'B']) write(d, s, '4:3', 0); // the type of the piano chosen (E.Piano)
  return withName(d, 'Init');
}
export function initSound() { const d = defaults(new Uint8Array(SOUND_SIZE), ['S']); d[0] = SOUND_VERSION; return withName(d, 'Init'); }

/** A synth sound is group 5 of a panel, field by field, and a name of its own. */
const synthFields = (s) => FIELDS[s].list.filter((f) => f.id.startsWith('5:')).flatMap((f) => [...(f.morph || []), f]);
export function soundOf(d, panel) {
  const o = initSound(), to = synthFields('S');
  synthFields(panel).forEach((f, i) => setBits(o, to[i], getBits(d, f)));
  return o;
}
export function withSound(d, panel, snd) {
  const o = Uint8Array.from(d), from = synthFields('S');
  synthFields(panel).forEach((f, i) => setBits(o, f, getBits(snd, from[i])));
  return o;
}

// ---- messages: type 28 edit buffer, 29 stored, 20 a panel's synth, 21 a stored synth sound
export const EDIT = 0x28, STORED = 0x29, SYNTH = 0x20, SOUND = 0x21;
export const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[3] === MODEL;
const is = (m, size) => isOurs(m) && m.length === messageLength(size) && sumOk(m);
export const isProgram = (m) => (m?.[4] === EDIT || m?.[4] === STORED) && is(m, SIZE);
export const isSound = (m) => (m?.[4] === SYNTH || m?.[4] === SOUND) && is(m, SOUND_SIZE);
export const decode = (m) => payload(Array.from(m));
/** Written in this OS's format. */
export const known = (m) => decode(m)[0] === (isProgram(m) ? VERSION : SOUND_VERSION);
const head = (id, type, a, b) => [0xf0, 0x33, id & 127, MODEL, type, 0, a, b];
export const encodeProgram = (id, d) => frame(head(id, EDIT, 0, 0), d);
export const encodeStored = (id, n, d) => frame(head(id, STORED, n, 0), d);
export const encodeSynth = (id, panel, d) => frame(head(id, SYNTH, panel, 0), d);
export const encodeSound = (id, bank, n, d) => frame(head(id, SOUND, bank, n), d);
export const ask = (id, type, a, b) => [0xf0, 0x33, id & 127, MODEL, type, a, b, 0xf7];
export const askProgram = (id) => ask(id, 0x38, 0, 0);
export const askStored = (id, n) => ask(id, 0x39, Math.floor(n / 6), n % 6);
export const askSynth = (id, panel) => ask(id, 0x30, panel, 0);
export const askSound = (id, bank, n) => ask(id, 0x31, bank, n);
export const isAsk = (m) => isOurs(m) && m.length === 8 && [0x30, 0x31, 0x38, 0x39].includes(m[4]);

// ---- places: 21 pages of six programs, then the two Live programs
export const PAGES = 21, COUNT = 126, LIVE = 2;
export const placeOf = (n) => (n < COUNT ? `${Math.floor(n / 6) + 1}:${(n % 6) + 1}` : `Live ${n - COUNT + 1}`);

// ---- controllers: number -> the value it sets. Organ ones reach the model and preset in use
const CC = {
  3: '2:0', 23: 'P3:0', 26: 'P3:5', 27: 'P3:6', 28: 'P3:7', 29: 'P3:9', 30: '4:1', 31: '4:2', 33: '4:6',
  ...Object.fromEntries([...range(12).map((i) => [34 + i, i]), [46, 13], [47, 14], ...range(12).map((i) => [48 + i, 15 + i])].map(([c, i]) => [c, `5:${i}`])),
  ...Object.fromEntries([[60, 1], [61, 2], [62, 3], [63, 4], [69, 5], ...range(11).map((i) => [70 + i, 6 + i]), ...range(7).map((i) => [81 + i, 17 + i])].map(([c, i]) => [c, `7:${i}`])),
  ...Object.fromEntries([[88, 0], [89, 1], [90, 2], [91, 3], [92, 4], [93, 5], [94, 6], [95, 7], [96, 10], [97, 9]].map(([c, i]) => [c, `P8:${i}`])),
  ...Object.fromEntries(range(17).map((i) => [98 + i, `9:${i + 1}`])),
};
const EX_CC = { 115: '4:0', 116: '4:7', 117: '4:9' };
const BARS = [9, 14, 15, 16, 17, 18, 19, 20, 21];
/** First drawbar of model B3, V-Type, F-Type, for preset I. */
export const FIRST_BAR = [37, 19, 1];
function organ(d, panel, cc) {
  const model = read(d, 'P', '3:0'), two = read(d, panel, '2:0');
  const n = BARS.indexOf(cc);
  if (n >= 0) return `2:${FIRST_BAR[model] + 9 * two + n}`;
  if (cc === 22) return `2:${57 + two}`;
  if (cc === 24) return model ? 'P3:2' : 'P3:1';
  if (cc === 25) return model === 2 ? 'P3:3' : model ? 'P3:4' : `2:${55 + two}`;
  return null;
}
/** Which value controller cc sets on a panel of program d: {scope, id}, or null. */
export function targetOf(d, panel, cc, ex) {
  const id = organ(d, panel, cc) || CC[cc] || (ex ? EX_CC[cc] : null);
  return id ? (id[0] === 'P' ? { scope: 'P', id: id.slice(1) } : { scope: panel, id }) : null;
}
const NUMBERS = [...new Set([...BARS, 22, 24, 25, ...Object.keys(CC).map(Number)])], EX_NUMBERS = [...NUMBERS, 115, 116, 117];
/** The controller that sets this value now, or null: then the whole program goes. */
export const ccFor = (d, panel, scope, id, ex) => (ex ? EX_NUMBERS : NUMBERS).find((cc) => { const t = targetOf(d, panel, cc, ex); return t && t.scope === scope && t.id === id; }) ?? null;
/** Zones: the controllers reach 0 to 5 of the 7 choices. */
const top = (f) => f.max + 1;
export const toCc = (f, v) => Math.min(127, Math.ceil(v * 128 / top(f)));
export const fromCc = (f, x) => Math.floor(x * top(f) / 128);
const ZONE = /^9:(5|11|17)$/;
export const reachable = (id, v) => !(ZONE.test(id) && v > 5);
/** Applies a controller of the unit's panel. */
export function applyController(d, panel, cc, x, ex) {
  const t = targetOf(d, panel, cc, ex);
  if (!t) return false;
  const v = fromCc(field(t.scope, t.id), x);
  write(d, t.scope, t.id, ZONE.test(t.id) ? Math.min(5, v) : v);
  return true;
}
