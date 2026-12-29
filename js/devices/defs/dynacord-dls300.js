// Dynacord DLS 300 (software 2.00), a rotary speaker processor: the editor from the unit's own program. The unit shows only two digits and no names for
// its options; the names here follow the panel and the option list of the older DLS 223. See docs/devices/dynacord-dls300.md.
//
// Three objects: the program that plays (live edits, 3 user programs, 13 presets), the MIDI assignments and the settings.
import { ccName, noteName } from '../../core/music.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clampTo = (v, a, b) => Math.max(a, Math.min(b, v));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, u8 = (a) => Uint8Array.from(a), equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
export const UNIT = 'DLS 300', SIZE = 28, MAP = 24, SETTINGS = 6, USERS = 3, PRESETS = 13;

// ------------------------------------------------------------------ messages: F0 30 <channel or 7F> 1E <function> <data> F7
/** 7 bytes in 8, the high bits first; then a byte that makes the sum 0. */
export const pack = (d) => { const o = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); o.push(g.reduce((m, x, k) => m | ((x >> 7) << k), 0), ...g.map((x) => x & 127)); } return [...o, -o.reduce((a, x) => a + x, 0) & 127]; };
function unpack(b, size) {
  if (b.length !== size + Math.ceil(size / 7) + 1 || b.reduce((a, x) => a + x, 0) & 127) return null; const o = [];
  for (let i = 0; i < b.length - 1; i += 8) for (let k = 1; k < 8 && i + k < b.length - 1; k++) o.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return u8(o);
}
export const FN = { set: 0x30, edit: 0x31, programs: 0x32, settings: 0x33, stored: 0x34, keep: 0x35, map: 0x36, askSet: 0x10, askEdit: 0x11, askPrograms: 0x12, askSettings: 0x13, askStored: 0x14, keepAs: 0x15, askMap: 0x16, load: 0x17, eeprom: 0x79, askEeprom: 0x7a };
export const msg = (ch, fn, data = []) => u8([0xf0, 0x30, ch, 0x1e, fn, ...data, 0xf7]);
export const setMessage = (ch, at, ...v) => msg(ch, FN.set, [at, ...v.map((x) => x & 127)]), editMessage = (ch, d) => msg(ch, FN.edit, pack(d)), storeMessage = (ch, n, d) => msg(ch, FN.stored, [n, ...pack(d)]), loadMessage = (ch, n) => msg(ch, FN.load, [n]);
export const programsMessage = (ch, d) => msg(ch, FN.programs, pack(d)), mapMessage = (ch, d) => msg(ch, FN.map, pack(d)), settingsMessage = (ch, d) => msg(ch, FN.settings, pack(d));
export const askSet = (ch, at, count = 1) => msg(ch, FN.askSet, [at, count]);
export const askEdit = (ch) => msg(ch, FN.askEdit), askPrograms = (ch) => msg(ch, FN.askPrograms), askMap = (ch) => msg(ch, FN.askMap), askSettings = (ch) => msg(ch, FN.askSettings), askStored = (ch, n) => msg(ch, FN.askStored, [n, n]);
/** Functions that never go out: raw writes into the memories, and the panel by remote (some of its key codes erase or store). */
const BLOCKED = new Set([0x50, 0x52, 0x54, 0x56, 0x77, 0x78]), KIND = { [FN.edit]: ['edit', SIZE], [FN.programs]: ['programs', USERS * SIZE], [FN.settings]: ['settings', SETTINGS], [FN.map]: ['map', MAP], [FN.eeprom]: ['eeprom', 128] };
/** {what, ch, fn, data, n, at, values} or null when it is not for this unit. */
export function parse(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x30 || raw[3] !== 0x1e || raw.length < 6 || raw.at(-1) !== 0xf7) return null; const fn = raw[4], x = Array.from(raw.slice(5, -1)), m = { ch: raw[2], fn }, bad = { ...m, what: 'broken' };
  if (BLOCKED.has(fn)) return { ...m, what: 'blocked' }; if (x.some((v) => v > 127)) return bad;
  if (KIND[fn]) { const data = unpack(x, KIND[fn][1]); return data ? { ...m, what: KIND[fn][0], data } : bad; }
  if (fn === FN.stored) { const data = unpack(x.slice(1), SIZE); return data && x[0] >= 1 && x[0] <= USERS ? { ...m, what: 'stored', n: x[0], data } : bad; }
  if (fn === FN.set) return x.length >= 2 && x[0] + x.length - 1 <= 39 ? { ...m, what: 'set', at: x[0], values: x.slice(1) } : bad;
  if (fn === FN.load || fn === FN.keepAs) return x.length === 1 && x[0] >= 1 && x[0] <= (fn === FN.load ? USERS + PRESETS : USERS) ? { ...m, what: fn === FN.load ? 'load' : 'keepAs', n: x[0] } : bad;
  return { ...m, what: (fn >= 0x10 && fn <= 0x16) || fn === FN.askEeprom || [0x51, 0x53, 0x55, 0x57].includes(fn) ? 'ask' : 'other' };
}
/** The EEPROM of the unit as one dump: what the editor knows of it, a part each. */
export const partsOf = (e) => ({ map: e.slice(0, 24), settings: e.slice(26, 32), programs: u8([34, 64, 94].flatMap((a) => Array.from(e.slice(a, a + SIZE)))) });

// ------------------------------------------------------------------ the program: 28 bytes, 88h-A3h of the unit's memory
const at = (address) => address - 0x88, sign4 = (v) => (v & 8 ? v - 16 : v), RUN = 0x08, FAST = 0x10, ON = 0x20, FRONT = 0x80, STATE = at(0x8f);
/** Bytes 0-3 hold values that the unit works out from Distortion. */
const OWN = [0, 0xf0, 0xf0, 0xf0];
/** Without what the unit works out itself. state: without stop, slow, fast and bypass too, which a load leaves as they are. */
export const clean = (d, state = false) => u8(d.slice(0, SIZE)).map((v, i) => (i < 4 ? v & OWN[i] : i === STATE && state ? v & ~(RUN | FAST | ON) : v));
export const same28 = (a, b, state) => !!a && !!b && equal(clean(a, state), clean(b, state));

const G = { run: 'Rotors', bass: 'Bass rotor', treble: 'Treble rotor', mix: 'Distortion and output', room: 'Room', tone: 'Active tone control', passive: 'Passive tone control' };
const num = (t) => { const v = parseFloat(String(t).replace(',', '.').replace('−', '-')); return Number.isFinite(v) ? v : null; }, signed = (v) => (v > 0 ? `+${v}` : String(v));
const wide = (b, top) => Math.floor((b * top + 128) / 255);
/** Typed as the display shows it: the middle one of the values that show it. */
const typed = (show, min, max) => (t) => { const v = num(t); if (v === null) return null; const all = range(max - min + 1, min), off = Math.min(...all.map((x) => Math.abs(show(x) - v))), hit = all.filter((x) => Math.abs(show(x) - v) === off); return hit[hit.length >> 1]; };
const fine = (idx, key, label, group, address, top, help, more = {}) => { const show = (v) => wide(v * 2, top); return { idx, key, label, group, offset: at(address), min: 0, max: 127, get: (d) => d[at(address)] >> 1, set: (d, v) => { d[at(address)] = v << 1; }, format: (v) => String(show(v)), parse: typed(show, 0, 127), help, ...more }; };
const nibble = (idx, key, label, group, address, high, min, max, help, more = {}) => ({
  idx, key, label, group, offset: at(address), min, max, help, get: (d) => { const v = (d[at(address)] >> (high ? 4 : 0)) & 15; return min < 0 ? clampTo(sign4(v), min, max) : v; },
  set: (d, v) => { const o = at(address); d[o] = high ? (d[o] & 15) | ((v & 15) << 4) : (d[o] & 0xf0) | (v & 15); }, ...(min < 0 ? { format: signed } : {}), ...more,
});
const bits = (idx, key, label, group, address, shift, mask, options, help, more = {}) => ({ idx, key, label, group, offset: at(address), help, ...(options ? { options } : { min: 0, max: mask }), get: (d) => (d[at(address)] >> shift) & mask, set: (d, v) => { const o = at(address); d[o] = (d[o] & ~(mask << shift)) | (v << shift); }, ...more });
const CW = [[0, 'Clockwise (C)'], [1, 'Anticlockwise (AC)']];
const balance = (v) => wide(((v * 2) & 255) ^ 0x80, 18) - 9;
const rotor = (k, name, [ratio, up, down, dir, vib, edge, pan, front, back, speed], a) => [
  fine(speed, `${k}Speed`, 'Speed fast', G[k], a.speed, 99, `Speed of the ${name} rotor in the fast position`),
  fine(ratio, `${k}Ratio`, 'Slow / fast ratio', G[k], a.ratio, 99, 'The slow speed as a part of the fast speed'),
  fine(up, `${k}Up`, 'Speed-up time', G[k], a.up, 99, 'Time from stop or slow to fast: the higher, the longer'),
  fine(down, `${k}Down`, 'Slow-down time', G[k], a.down, 99, 'Time from fast to slow or stop: the higher, the longer'),
  bits(dir, `${k}Dir`, 'Direction', G[k], 0xa1, a.dir, 1, CW, 'The way the rotor turns'),
  nibble(vib, `${k}Vibrato`, 'Vibrato depth', G[k], a.vib, false, 0, 15, 'How much the pitch moves as the rotor turns'),
  nibble(edge, `${k}Edge`, 'Vibrato edge', G[k], a.vib, true, 0, 15, 'The shape of the pitch movement'),
  nibble(pan, `${k}Pan`, 'Panorama width', G[k], 0xa0, a.pan, -7, 7, 'How far the sound goes left and right. Negative: the other way round'),
  { idx: front, key: `${k}Front`, label: 'Front / back', group: G[k], offset: at(a.front), min: 0, max: 99, help: 'How much quieter the sound is when the rotor points away' },
  bits(back, `${k}Room`, 'Room sound at the back', G[k], 0xa1, a.back, 7, null, 'How much of the room is heard when the rotor points away'),
];
const active = (idx, key, label, address, help) => nibble(idx, key, label, G.tone, address, true, -5, 5, `${help}. The name comes from the older DLS 223`, { control: 'fader' }), passive = (idx, key, label, address) => nibble(idx, key, label, G.passive, address, false, -5, 0, `${label} of the passive tone control: it only lowers`, { control: 'fader' });
const SPEED = [[0, 'Stop'], [1, 'Slow'], [2, 'Fast']];
export const params = [
  { idx: 36, key: 'rotors', label: 'Rotor speed', group: G.run, offset: STATE, options: SPEED, help: 'STOP, SLOW and FAST on the panel. Loading a program does not change it', get: (d) => (d[STATE] & RUN ? (d[STATE] & FAST ? 2 : 1) : 0), set: (d, v) => { d[STATE] = (d[STATE] & ~(RUN | (v ? FAST : 0))) | (v ? RUN : 0) | (v === 2 ? FAST : 0); } },
  { idx: 38, key: 'effect', label: 'Effect', group: G.run, offset: STATE, options: [[0, 'Bypass'], [1, 'On']], control: 'switch', help: 'BYPASS on the panel. Loading a program does not change it', get: (d) => (d[STATE] & ON ? 1 : 0), set: (d, v) => { d[STATE] = (d[STATE] & ~ON) | (v ? ON : 0); } },
  { idx: 35, key: 'front', label: 'Stop at the front', group: G.run, offset: STATE, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'On: the rotors stop where they point to the listener', get: (d) => d[STATE] >> 7, set: (d, v) => { d[STATE] = (d[STATE] & ~FRONT) | (v ? FRONT : 0); } },
  { ...fine(2, 'balance', 'Rotor balance', G.run, 0x98, 0, 'Bass rotor against treble rotor'), min: -64, max: 63, get: (d) => (d[at(0x98)] > 127 ? d[at(0x98)] - 256 : d[at(0x98)]) >> 1, set: (d, v) => { d[at(0x98)] = (v * 2) & 255; }, format: (v) => signed(balance(v)), parse: typed(balance, -64, 63) },
  bits(24, 'crossover', 'Crossover', G.run, 0x99, 4, 3, range(4).map((i) => [i, `${i}${[' (lowest)', '', '', ' (highest)'][i]}`]), 'The frequency where the sound is divided between the bass and the treble rotor. The name comes from the older DLS 223'),
  ...rotor('bass', 'bass', [5, 7, 9, 11, 13, 15, 17, 19, 21, 3], { speed: 0x91, ratio: 0x93, up: 0x95, down: 0x97, dir: 3, vib: 0x9d, pan: false, front: 0x9f, back: 0 }),
  ...rotor('treble', 'treble', [6, 8, 10, 12, 14, 16, 18, 20, 22, 4], { speed: 0x90, ratio: 0x92, up: 0x94, down: 0x96, dir: 7, vib: 0x9c, pan: true, front: 0x9e, back: 4 }),
  nibble(0, 'distortion', 'Distortion', G.mix, 0x9a, true, 0, 15, 'The overdrive of the valve amplifier'),
  nibble(34, 'output', 'Output level', G.mix, 0x99, false, -8, 7, 'Level of the program in dB. --: no sound', { format: (v) => (v === -8 ? '--' : `${signed(v)} dB`), parse: (t) => (/^\s*(--|off)/i.test(t) ? -8 : ((v) => (v === null ? null : clampTo(Math.round(v), -7, 7)))(num(t))) }),
  fine(1, 'room', 'Room', G.room, 0x9b, 15, 'How much room sound'),
  nibble(23, 'roomSize', 'Room size', G.room, 0x9a, false, 0, 15, 'The size of the room. The display of the unit shows half of this number'),
  active(25, 'toneBass', 'Bass', 0x89, 'Active tone control: bass'), active(27, 'tone48', '48 Hz', 0x8c, 'Active tone control: about 48 Hz'), active(28, 'tone87', '87 Hz', 0x8a, 'Active tone control: about 87 Hz'), active(29, 'tone125', '125 Hz', 0x8b, 'Active tone control: about 125 Hz'), active(30, 'tone1500', '1500 Hz', 0x8d, 'Active tone control: about 1500 Hz'), active(26, 'toneTreble', 'Treble', 0x8e, 'Active tone control: treble'),
  passive(31, 'passBass', 'Bass', 0x8c), passive(32, 'passMid', 'Middle', 0x8d), passive(33, 'passTreble', 'Treble', 0x8e),
];
const by = (key) => params.find((p) => p.key === key), get = (d, key) => by(key).get(d), put = (d, key, v) => (by(key).set ? by(key).set(d, v) : (d[by(key).offset] = v)), showing = (d, key) => { const p = by(key), v = p.get(d); return p.format ? p.format(v) : String(v); };
/** The number that the unit takes for a parameter, and back. */
function wire(d, i) { if (i === 36) return d[STATE] & RUN ? 1 : 0; if (i === 37) return d[STATE] & FAST ? 1 : 0; if (i === 38) return d[STATE] & ON ? 0 : 1; const p = params.find((q) => q.idx === i); return (p.get ? p.get(d) : d[p.offset]) & 127; }
function unwire(d, i, v) {
  if (i >= 36) { const [bit, on] = [[RUN, v], [FAST, v], [ON, !v]][i - 36] ?? [0, 0]; d[STATE] = (d[STATE] & ~bit) | (on ? bit : 0); return; }
  const p = params.find((q) => q.idx === i); if (!p) return; if (p.options) p.set(d, clampTo(v, 0, p.options.length - 1)); else if (!p.set) d[p.offset] = clampTo(v, p.min, p.max); else p.set(d, clampTo(p.min < 0 && v > 63 ? v - 128 : v, p.min, p.max));
}
const sendParam = (p, _v, d, ctx) => (p.key === 'rotors' ? [setMessage(chOf(ctx), 36, wire(d, 36), wire(d, 37))] : [setMessage(chOf(ctx), p.idx, wire(d, p.idx))]);
const VALUES = { rotors: 1, effect: 1, front: 1, balance: 0, crossover: 1, bassSpeed: 80, trebleSpeed: 84, bassRatio: 18, trebleRatio: 16, bassUp: 95, trebleUp: 50, bassDown: 95, trebleDown: 60, bassDir: 0, trebleDir: 1, bassVibrato: 5, trebleVibrato: 9, bassEdge: 4, trebleEdge: 6, bassPan: 4, treblePan: 6, bassFront: 9, trebleFront: 7, bassRoom: 3, trebleRoom: 4, distortion: 3, output: 0, room: 40, roomSize: 6 };
export function initProgram(values = {}) { const d = new Uint8Array(SIZE); for (const [k, v] of Object.entries({ ...VALUES, ...values })) put(d, k, v); return d; }
/** The unit has no names: the list shows the two fast speeds, the distortion and the room. */
export const summary = (d) => `Speed ${showing(d, 'bassSpeed')} / ${showing(d, 'trebleSpeed')}, dist. ${showing(d, 'distortion')}, room ${showing(d, 'room')}`;

// ------------------------------------------------------------------ the MIDI assignments: 12 words [event, value x 2 + exact]
export const FUNCTIONS = ['Bypass', 'Program 1', 'Program 2', 'Program 3', 'Stop', 'Slow', 'Fast', 'Distortion', 'Room', 'Rotor balance', 'Speed bass', 'Speed treble'];
const SWITCHES = 7, NOTHING = 255, CC = 6, isNote = (t) => [0, 2, 4].includes(t);
const EVENTS = [[NOTHING, 'Nothing'], [2, 'Note on: the note'], [3, 'Note on: the velocity'], [0, 'Note off: the note'], [1, 'Note off: the velocity'], [4, 'Key pressure: the note'], [5, 'Key pressure: the amount'], [0x7f, 'Program change'], [0x80, 'Channel pressure'], [0x81, 'Pitch bend'], ...range(121).map((n) => [CC + n, `CC ${n}${ccName(n) === `CC ${n}` ? '' : ` ${ccName(n)}`}`])];
const NOTES = range(128).map((n) => [n, `${n} ${noteName(n)}`]), PROGRAMS = range(128).map((n) => [n, String(n + 1)]), PLAIN = range(128).map((n) => [n, String(n)]);
const eventParam = (i) => ({ key: `f${i}`, label: FUNCTIONS[i], group: i < SWITCHES ? 'Switches' : 'Controls', offset: 2 * i, options: EVENTS, control: 'list', relayout: true, help: i < SWITCHES ? `The MIDI event that does "${FUNCTIONS[i]}"` : `The MIDI event whose value sets ${FUNCTIONS[i]}`, set: (d, v) => { const was = d[2 * i]; d[2 * i] = v; if (v === NOTHING) d[2 * i + 1] = 255; else if (was === NOTHING || i >= SWITCHES) d[2 * i + 1] = i < SWITCHES ? (isNote(v) || v === 0x7f ? 121 : 255) : 0; } });
const mapParams = FUNCTIONS.flatMap((name, i) => [eventParam(i), ...(i < SWITCHES ? [
  { key: `v${i}`, label: 'Value', group: 'Switches', offset: 2 * i + 1, options: PLAIN, control: 'list', help: `The value of the event for "${name}"`, get: (d) => d[2 * i + 1] >> 1, set: (d, v) => { d[2 * i + 1] = (v << 1) | (d[2 * i + 1] & 1); },
    dynamic: (d) => { const t = d[2 * i]; return { hidden: t === NOTHING || (!i && !(d[1] & 1)), ...(isNote(t) ? { label: 'Note', options: NOTES } : t === 0x7f ? { label: 'Program change', options: PROGRAMS } : {}) }; } },
  { key: `x${i}`, label: 'Match', group: 'Switches', offset: 2 * i + 1, options: [[1, 'This value only'], [0, i ? 'The nearest' : 'Any value']], relayout: !i, help: !i ? 'This value only, or every message of this event' : 'This value only, or: the event does what has the nearest value (for example a pedal for STOP, SLOW and FAST)', get: (d) => d[2 * i + 1] & 1, set: (d, v) => { d[2 * i + 1] = (d[2 * i + 1] & 0xfe) | v; }, dynamic: (d) => ({ hidden: d[2 * i] === NOTHING }) },
] : [])]);
export const initMap = () => new Uint8Array(MAP).fill(255);

// ------------------------------------------------------------------ the settings: 6 bytes of the EEPROM, used when the unit is switched on
const S = { program: 0, midi: 1, page: 2, peak: 3, board: 4, flags: 5 }, OMNI = 16, MIDI_OFF = 0x20, REMOTE = 0x40;
/** The unit starts with program 1-3 or preset 4-13 (13 and more are the test programs of its service). */
const START = [...range(USERS).map((i) => [i, `Program ${i + 1}`]), ...range(PRESETS - USERS, USERS).map((i) => [i, `Preset ${i + 1}`])];
const settingParams = [
  { key: 'channel', label: 'MIDI channel', group: 'MIDI', offset: S.midi, options: [[OMNI, 'All (ON)'], ...range(16).map((i) => [i, String(i + 1)])], control: 'list', help: 'For notes, controllers and SysEx. The panel can also switch MIDI off (--): the editor does not, because the unit then takes nothing', get: (d) => (d[S.midi] & OMNI ? OMNI : d[S.midi] & 15), set: (d, v) => { d[S.midi] = (d[S.midi] & ~(MIDI_OFF | (v === OMNI ? 0 : 31))) | v; } },
  { key: 'remote', label: 'Panel by SysEx', group: 'MIDI', offset: S.midi, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'On: SysEx messages can press the keys of the panel. This editor does not use it. Leave it off: some keys erase', get: (d) => (d[S.midi] & REMOTE ? 1 : 0), set: (d, v) => { d[S.midi] = (d[S.midi] & ~REMOTE) | (v ? REMOTE : 0); } },
  { key: 'start', label: 'Program at the start', group: 'Unit', offset: S.program, options: START, control: 'list', help: 'The program that plays when the unit is switched on. Presets 1-3 are not possible', dynamic: (d) => ((d[0] & 31) < PRESETS ? {} : { options: [...START, [d[0] & 31, 'A test program']] }), get: (d) => d[0] & 31, set: (d, v) => { d[0] = (d[0] & 0xe0) | v; } },
  { key: 'peak', label: 'Peak hold', group: 'Unit', offset: S.peak, min: 0, max: 255, format: (v) => String(wide(v, 42)), parse: typed((v) => wide(v, 42), 0, 255), help: 'How long the peak lamp stays on, 0-42 on the display' },
];
export const initSettings = () => u8([0x40, 0x10, 0, 0x10, 0xe5, 0x90]);

// ------------------------------------------------------------------ reading, storing, the backup, Put back
export const unit = { target: 1, undo: [], saved: false }; let session;
const fresh = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; Object.assign(unit, { undo: [], saved: false }); } return unit; };
const NO_ANSWER = `No answer. On the ${UNIT}, check the MIDI channel: ON, or the channel selected here.`;
async function ask(api, bytes, ok, timeout = 1500) { fresh(api.ctx); try { const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout }); return u8(parse(r.raw ?? r).data); } catch { throw new Error(NO_ANSWER); } }
export const readEdit = (api) => ask(api, askEdit(chOf(api.ctx)), (m) => m.what === 'edit'), readStored = (api, n) => ask(api, askStored(chOf(api.ctx), n), (m) => m.what === 'stored' && m.n === n);
export const readPrograms = (api) => ask(api, askPrograms(chOf(api.ctx)), (m) => m.what === 'programs'), readMap = (api) => ask(api, askMap(chOf(api.ctx)), (m) => m.what === 'map'), readSettings = (api) => ask(api, askSettings(chOf(api.ctx)), (m) => m.what === 'settings');
const oneOf = (all, n) => all.slice(SIZE * (n - 1), SIZE * n), numberOf = (bank, i) => (bank ? USERS : 0) + i + 1, nameSlot = (api, bank, i, d) => api.g.setSlotName?.('program', bank, i, summary(d));
async function load(api, bank, i) { await api.g.client.send(loadMessage(chOf(api.ctx), numberOf(bank, i))); const d = await readEdit(api); if (!bank) unit.target = i + 1; nameSlot(api, bank, i, d); return d; }
/** What the messages leave in the unit: {programs: Map of number to bytes, map, settings}. */
function writes(msgs) { const w = { programs: new Map() }; for (const raw of msgs) { const m = parse(raw); if (m?.what === 'stored') w.programs.set(m.n, m.data); if (m?.what === 'programs') range(USERS, 1).forEach((n) => w.programs.set(n, oneOf(m.data, n))); if (m?.what === 'map' || m?.what === 'settings') w[m.what] = m.data; if (m?.what === 'keepAs') w.programs.set(m.n, null); } return w; }
async function beforeWrite(api, msgs) {
  fresh(api.ctx); const ch = chOf(api.ctx), w = writes(msgs), undo = []; if (!w.programs.size && !w.map && !w.settings) return true;
  const all = { programs: null, map: null, settings: null }; if (w.programs.size || !unit.saved) all.programs = programsMessage(ch, await readPrograms(api)); if (w.map || !unit.saved) all.map = mapMessage(ch, await readMap(api)); if (w.settings || !unit.saved) all.settings = settingsMessage(ch, await readSettings(api));
  if (!unit.saved && api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: 'Backup before the first store', bytes: u8([all.programs, all.map, all.settings].flatMap((m) => Array.from(m))), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: programs 1-3, MIDI assignments and settings. Send it to put them back.` }); api.g.emit?.('library'); }
  unit.saved = true; if (w.programs.size) undo.push(all.programs); if (w.map) undo.push(all.map); if (w.settings) undo.push(all.settings); unit.undo.push(undo); if (unit.undo.length > 10) unit.undo.shift(); return true;
}
async function afterSend(api, msgs) {
  const lost = [], unread = [], w = writes(msgs), look = async (label, want, read) => { try { if (!equal(await read(api), want)) lost.push(label); } catch { unread.push(label); } };
  for (const [n, d] of w.programs) if (d) await look(`program ${n}`, d, () => readStored(api, n)); if (w.map) await look('the MIDI assignments', w.map, readMap); if (w.settings) await look('the settings', w.settings, readSettings);
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write the unit\'s memory as it was before the last store?', 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); const back = await afterSend(api, last); if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join('; ')}.`, 'warn', 10000); return true; }
    unit.undo.splice(unit.undo.indexOf(last), 1); api.toast('The last store is undone. Load the program again to hear it.', 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ translator: effects.rotary with both rotors, and a speaker as effects.modulation
const FAMILY = 'dynacord-dls300', TONES = [['toneBass', 60], ['tone48', 48], ['tone87', 87], ['tone125', 125], ['tone1500', 1500], ['toneTreble', 6000]];
export function toCommon(d) {
  const u = (key, top) => Math.round((get(d, key) / top) * 1000) / 1000, fast = get(d, 'rotors') === 2, on = get(d, 'effect') ? 1 : 0, rate = u('trebleSpeed', 127) * (fast ? 1 : Math.max(0.05, u('trebleRatio', 127)));
  const side = (k) => ({ fast: u(`${k}Speed`, 127), slowRatio: u(`${k}Ratio`, 127), up: u(`${k}Up`, 127), down: u(`${k}Down`, 127), depth: u(`${k}Vibrato`, 15) });
  const effects = { modulation: { type: 'Rotary', rate, depth: u('trebleVibrato', 15), level: on }, rotary: { type: 'Rotary', level: on, speed: SPEED[get(d, 'rotors')][1], rate, balance: Math.max(-1, get(d, 'balance') / 63), bass: side('bass'), treble: side('treble') } };
  if (get(d, 'distortion')) effects.distortion = { type: 'Tube', drive: u('distortion', 15), level: on }; if (get(d, 'room')) effects.reverb = { type: 'Room', level: on * u('room', 127), time: u('roomSize', 15) };
  const bands = TONES.filter(([k]) => get(d, k)).map(([k, hz]) => ({ hz, gain: 2 * get(d, k), name: by(k).label })); if (bands.length) effects.eq = { type: 'Tone', level: 1, bands };
  return { model: 1, kind: 'effect', name: '', effects, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(clean(d)) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: u8(x.data), report: tidy(r) }; }
  const d = u8(base?.length === SIZE ? base : initProgram()), fx = c?.effects || {}, live = (e) => e && (e.level ?? 1) > 0, used = new Set(), set = (key, v, top) => { if (Number.isFinite(v)) put(d, key, clampTo(Math.round(v * top), 0, top)); }, rot = fx.rotary, mod = fx.modulation;
  if (live(rot)) {
    for (const k of ['bass', 'treble']) { const s = rot[k]; if (!s) continue; set(`${k}Speed`, s.fast, 127); set(`${k}Ratio`, s.slowRatio, 127); set(`${k}Up`, s.up, 127); set(`${k}Down`, s.down, 127); set(`${k}Vibrato`, s.depth, 15); }
    if (!rot.treble && Number.isFinite(rot.rate)) { set('trebleSpeed', rot.rate, 127); set('bassSpeed', rot.rate * 0.95, 127); } if (Number.isFinite(rot.balance)) put(d, 'balance', clampTo(Math.round(rot.balance * 63), -64, 63)); const s = SPEED.find(([, t]) => t === rot.speed); if (s) put(d, 'rotors', s[0]);
    r.approximated.push('Rotary speaker: speeds, their changes and depths'); used.add('rotary'); if (/rotar|lesl|lezl/i.test(mod?.type || '')) used.add('modulation');
  } else if (live(mod) && /rotar|lesl|lezl/i.test(mod.type || '')) { set('trebleSpeed', mod.rate, 127); set('bassSpeed', mod.rate * 0.95, 127); set('trebleVibrato', mod.depth, 15); r.approximated.push('Rotary speaker: its speed and depth'); used.add('modulation'); }
  if (live(fx.distortion)) { set('distortion', fx.distortion.drive ?? 0.4, 15); r.approximated.push('Distortion: its amount'); used.add('distortion'); }
  if (live(fx.reverb)) { set('room', fx.reverb.level ?? 0.4, 127); set('roomSize', fx.reverb.time ?? 0.5, 15); r.approximated.push('Reverb: as the room sound'); used.add('reverb'); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (live(fx.eq) && bands.length) { for (const [k] of TONES) put(d, k, 0); for (const b of bands) { const [k] = TONES.reduce((a, t) => (Math.abs(Math.log(t[1] / b.hz)) < Math.abs(Math.log(a[1] / b.hz)) ? t : a)); put(d, k, clampTo(Math.round(b.gain / 2), -5, 5)); } r.approximated.push('Equalizer: the nearest tone controls'); used.add('eq'); }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (!used.size) r.dropped.push('Nothing in the source sound that a rotary speaker has: the program keeps its values'); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
const pick = (what) => (msgs) => { const l = msgs.map(parse).filter((m) => m?.data), e = l.find((m) => m.what === 'eeprom'); return l.find((m) => m.what === what)?.data ?? (e ? partsOf(e.data)[what] : null); };
const pair = ['Speed', 'Ratio', 'Up', 'Down', 'Dir', 'Vibrato', 'Edge', 'Pan', 'Front', 'Room'], storeText = (n) => `Store these settings as program ${n}? They replace that program. What plays does not change.`;
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: () => initProgram(), params, cols: 5, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, name: () => '',
  layout: [{ group: G.run, wide: true }, { group: G.bass, wide: true, keys: pair.map((k) => `bass${k}`) }, { group: G.treble, wide: true, keys: pair.map((k) => `treble${k}`) }, { group: G.mix }, { group: G.room }, { group: G.tone, wide: true }, { group: G.passive }],
  note: 'Changes play at once and are not stored. The page follows the panel of the unit. The names of Crossover and of the active tone control come from the older DLS 223 and are not confirmed.', fetch: readEdit,
  receive: (raw, data) => { const m = parse(raw); if (m?.what === 'edit') return m.data; if (m?.what !== 'set') return null; const d = u8(data); m.values.forEach((v, i) => unwire(d, m.at + i, v)); return d; },
  sendParam, sendAll: { label: 'Send', title: 'Send all settings: heard at once, not stored', memory: false, build: (d, ctx) => [editMessage(chOf(ctx), d)] }, actions: [putBack],
  toSyx: (d, ctx) => editMessage(chOf(ctx), d), fromSyx: (msgs) => { const l = msgs.map(parse).filter((m) => m?.data), one = l.find((m) => m.what === 'edit') ?? l.find((m) => m.what === 'stored'); if (one) return one.data; const all = pick('programs')(msgs); return all ? oneOf(all, unit.target) : null; },
  slots: {
    label: 'Programs', banks: [[0, 'Programs 1-3'], [1, 'Presets 1-13']], count: (bank) => (bank ? PRESETS : USERS), slotLabel: (bank, i) => String(i + 1), name: summary, writable: (bank) => bank === 0,
    note: (bank) => (bank ? 'In the unit for good. The list shows the settings of a preset after you load it.' : 'The unit has no names: the list shows the fast speeds (bass / treble), the distortion and the room.'),
    fetch: load, play: async (api, bank, i) => { await load(api, bank, i); }, recall: (bank, i, ctx) => [loadMessage(chOf(ctx), numberOf(bank, i))],
    scanBank: async (api, bank, onName) => { if (bank) { range(PRESETS).forEach((i) => onName(i, `Preset ${i + 1}`)); return; } const all = await readPrograms(api); range(USERS).forEach((i) => onName(i, summary(oneOf(all, i + 1)))); },
    store: (bank, i, ctx, d) => { if (bank) throw new Error('The presets cannot be replaced.'); unit.target = i + 1; return [storeMessage(chOf(ctx), i + 1, d)]; }, storeQuestion: (_bank, i) => storeText(i + 1), stored: async (api, _bank, i, d) => equal(await readStored(api, i + 1), u8(d)),
  },
};
const assign = {
  key: 'assign', mainlib: false, page: 'MIDI assignments', icon: '⇄', label: 'MIDI assignments', size: MAP, init: initMap, params: mapParams, cols: 3, fetch: readMap, receive: (raw) => { const m = parse(raw); return m?.what === 'map' ? m.data : null; },
  layout: [{ group: 'Switches', wide: true, rows: FUNCTIONS.slice(0, SWITCHES).map((label, i) => ({ label, keys: [`f${i}`, `v${i}`, `x${i}`] })) }, { group: 'Controls', wide: true }],
  note: 'Notes, controllers and program changes do only what is set here. Changes go to the unit with Send, which stores them.',
  sendAll: { label: 'Send', title: 'Store these assignments in the unit', memory: true, question: 'Replace the MIDI assignments of the unit?', build: (d, ctx) => [mapMessage(chOf(ctx), d)] }, actions: [putBack], toSyx: (d, ctx) => mapMessage(chOf(ctx), d), fromSyx: pick('map'),
};
const settings = {
  key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: SETTINGS, init: initSettings, params: settingParams, cols: 3, fetch: readSettings, receive: (raw) => { const m = parse(raw); return m?.what === 'settings' ? m.data : null; }, layout: [{ group: 'MIDI' }, { group: 'Unit' }],
  note: 'Send stores the settings. They work after you switch the unit off and on. Do not store on the panel before that: it writes the old settings again.',
  sendAll: { label: 'Send', title: 'Store these settings in the unit', memory: true, question: (d) => `Replace the settings of the unit? After the next start it uses MIDI channel ${d[S.midi] & OMNI ? 'ALL' : (d[S.midi] & 15) + 1}.`, build: (d, ctx) => [settingsMessage(chOf(ctx), d)] }, actions: [putBack], toSyx: (d, ctx) => settingsMessage(chOf(ctx), d), fromSyx: pick('settings'),
};
const objects = [program, assign, settings];

// ------------------------------------------------------------------ simulator, files, the definition
const demo = (n) => initProgram({ bassSpeed: 60 + ((n * 7) % 50), trebleSpeed: 70 + ((n * 11) % 50), distortion: (n * 3) % 16, room: (n * 19) % 128, roomSize: n % 16, toneBass: (n % 7) - 3, bassPan: (n % 9) - 4, balance: (n * 5) % 40 - 20, crossover: n % 4 });
/** A unit for demo mode and the tests, by the rules of its program. */
export function simulate() {
  const st = { edit: demo(1), users: range(USERS, 1).map(demo), presets: range(PRESETS, 4).map(demo), map: initMap(), settings: initSettings() }; st.map.set([2, 121], 0);
  const hears = (ch) => ch === 127 || !!(st.settings[S.midi] & OMNI) || ch === (st.settings[S.midi] & 15), from = () => (st.settings[S.midi] & OMNI ? 127 : st.settings[S.midi] & 15);
  const load1 = (n) => { const d = u8(n > USERS ? st.presets[n - USERS - 1] : st.users[n - 1]), keep = RUN | FAST | ON; d[STATE] = (d[STATE] & ~keep) | (st.edit[STATE] & keep); st.edit = d; };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [u8([0xf0, 0x7e, from(), 6, 2, 0x30, 0x1e, 0, 0, 0, 0x32, 0x2e, 0x30, 0x20, 0xf7])]; const m = parse(b); if (!m || !hears(m.ch) || ['broken', 'blocked', 'other'].includes(m.what)) return []; const f = from();
      switch (m.what) {
        case 'set': m.values.forEach((v, i) => unwire(st.edit, m.at + i, v)); break; case 'edit': st.edit = u8(m.data); break; case 'stored': st.users[m.n - 1] = u8(m.data); break; case 'programs': st.users = range(USERS, 1).map((n) => oneOf(m.data, n)); break;
        case 'map': st.map = u8(m.data); break; case 'settings': st.settings = u8(m.data); break; case 'load': load1(m.n); break; case 'keepAs': st.users[m.n - 1] = u8(st.edit); break; default:
      }
      if (m.what !== 'ask') return []; const n = b[5], all = u8(st.users.flatMap((x) => Array.from(x)));
      return { [FN.askSet]: () => (b.length === 8 && n + b[6] <= 39 ? [setMessage(f, n, ...range(b[6], n).map((i) => wire(st.edit, i)))] : []), [FN.askEdit]: () => [editMessage(f, st.edit)], [FN.askPrograms]: () => [programsMessage(f, all)], [FN.askSettings]: () => [settingsMessage(f, st.settings)], [FN.askMap]: () => [mapMessage(f, st.map)], [FN.askStored]: () => (n >= 1 && n <= USERS ? [msg(f, FN.stored, [b[6], ...pack(st.users[n - 1])])] : []) }[m.fn]?.() ?? [];
    },
  };
}
const LABEL = { edit: 'the program that plays', programs: 'programs 1-3', settings: 'the settings', map: 'the MIDI assignments', eeprom: 'the whole memory' };
function describe(raw) {
  const m = parse(raw); if (!m) return null; if (LABEL[m.what]) return `${UNIT}: ${LABEL[m.what]}`;
  return `${UNIT}: ${{ stored: `program ${m.n}`, set: `parameter ${m.at + 1}`, load: m.n > USERS ? `load preset ${m.n - USERS}` : `load program ${m.n}`, keepAs: `store what plays as program ${m.n}`, ask: 'a request', broken: 'a damaged message', blocked: `function ${m.fn.toString(16).toUpperCase()}h, not sent` }[m.what] ?? `function ${m.fn.toString(16).toUpperCase().padStart(2, '0')}h`}`;
}
function libraryItems(msgs) {
  const items = []; msgs.forEach((raw, i) => {
    const m = parse(raw), one = (n, d) => items.push({ key: `p${i}-${n}`, label: `Program ${n}`, name: summary(d), object: 'program', data: d, msgs: [storeMessage(m.ch, n, d)] }), other = (what, data) => items.push({ key: `${what}${i}`, label: what === 'map' ? 'MIDI assignments' : 'Settings', name: '', object: what === 'map' ? 'assign' : 'settings', data, msgs: [(what === 'map' ? mapMessage : settingsMessage)(m.ch, data)] });
    if (!m || m.what === 'ask') { if (!m) items.push({ key: `x${i}`, label: 'Other message', name: '', object: null, msgs: [u8(raw)] }); return; }
    if (m.what === 'edit') items.push({ key: `e${i}`, label: 'What plays', name: summary(m.data), object: 'program', data: m.data, msgs: [u8(raw)] }); else if (m.what === 'stored') one(m.n, m.data); else if (m.what === 'programs') range(USERS, 1).forEach((n) => one(n, oneOf(m.data, n))); else if (m.what === 'map' || m.what === 'settings') other(m.what, m.data);
    else if (m.what === 'eeprom') { const p = partsOf(m.data); range(USERS, 1).forEach((n) => one(n, oneOf(p.programs, n))); other('map', p.map); other('settings', p.settings); } else items.push({ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [u8(raw)] });
  }); return items;
}
/** A file goes out on this unit's channel; a dump of the whole memory as its parts, which the unit checks. */
function rewriteOnSend(raw, ctx) {
  const m = parse(raw), ch = chOf(ctx); if (!m || ['broken', 'blocked', 'other'].includes(m.what)) return null; if (m.what === 'eeprom') { const p = partsOf(m.data); return [programsMessage(ch, p.programs), mapMessage(ch, p.map), settingsMessage(ch, safe(p.settings))]; }
  if (m.what === 'settings') return equal(settingsMessage(ch, safe(m.data)), u8(raw)) ? null : [settingsMessage(ch, safe(m.data))]; if (m.ch === ch) return null; const o = u8(raw); o[2] = ch; return [o];
}
/** Never settings with MIDI off: the unit would then answer nothing. */
const safe = (d) => { const o = u8(d); if (o[S.midi] & MIDI_OFF) o[S.midi] = (o[S.midi] & ~MIDI_OFF) | OMNI; return o; };
function sendQuestion(msgs) {
  const w = writes(msgs.flatMap((m) => rewriteOnSend(m, {}) ?? [m])), n = [...w.programs.keys()].sort(), what = [n.length ? `program${n.length > 1 ? 's' : ''} ${n.join(', ')}` : '', w.map ? 'the MIDI assignments' : '', w.settings ? 'the settings' : ''].filter(Boolean); if (!what.length) return null;
  return { title: 'Store', ok: 'Send', text: `This replaces ${what.join(what.length > 2 ? ', ' : ' and ')} of the unit.`, more: 'The editor reads them first, for Put back, and keeps them once in the Branch Library.' };
}
const skipOnSend = (raw) => { if (raw?.[0] === 0xff) return 'reset message(s)'; const w = parse(raw)?.what; return w === 'blocked' ? 'message(s) that write into the unit\'s program memory or press its keys' : w === 'broken' ? 'message(s) that are damaged' : null; };
/** The time the unit works on a message, measured with its own program and a slow EEPROM (10 ms for a word). */
export const gapAfter = (b) => ({ stored: 220, keepAs: 220, programs: 640, map: 190, settings: 80, load: 160, edit: 30 })[parse(b)?.what] ?? 0;
const step = (what, label, entry, bytes, seconds) => ({ label, group: 'everything', entry, bytes: (ctx) => bytes(chOf(ctx)), expect: 1, timeout: 1500, seconds, accept: (raw) => parse(raw)?.what === what });
export const def = {
  unitSetup: [{ name: 'MIDI channel', value: 'ON (all), or the channel selected here', where: 'MIDI CHANNEL key, then the dial', need: 'everything.', required: true, more: 'A new unit is on ON. With -- MIDI is off. A long press on MIDI CHANNEL clears all MIDI assignments.' }],
  coverage: 'Edits every setting of a program live: both rotors, distortion, room, tone controls and output. Loads and stores programs 1-3, plays presets 1-13, edits the MIDI assignments and the settings, and follows the panel. Software 2.00. Some names come from the older DLS 223. Checked with the unit\'s own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x30] }, deviceId: false, identity: { family: [0x1e, 0], model: [0, 0] }, keyboard: false, minGap: 2, gapAfter, describe, recognise: (raw) => ['edit', 'stored', 'programs', 'map', 'settings', 'eeprom'].includes(parse(raw)?.what), isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.what === 'ask',
  requests: [{ label: 'The program that plays', bytes: (ctx) => askEdit(chOf(ctx)) }, { label: 'Programs 1-3', bytes: (ctx) => askPrograms(chOf(ctx)) }, { label: 'MIDI assignments', bytes: (ctx) => askMap(chOf(ctx)) }, { label: 'Settings', bytes: (ctx) => askSettings(chOf(ctx)) }],
  fullDump: [step('programs', 'Programs 1-3', 'Programs 1-3', askPrograms, 0.1), step('map', 'MIDI assignments', 'MIDI assignments', askMap, 0.05), step('settings', 'Settings', 'Settings', askSettings, 0.05), step('edit', 'The program that plays', 'What plays', askEdit, 0.05)],
  skipOnSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend, simulate, libraryItems, objects,
  midiNotes: [
    'SysEx F0 30 <channel - 1, or 7F> 1E <function> <data> F7. Blocks go 7 bytes in 8 (the high bits first), then a byte that makes the sum of the block 0.',
    '30 <number - 1> <values> sets parameters; the unit sends the same for a change on its panel. 10 <number - 1> <count> asks for them.',
    '31 is the program that plays, 34 <n> one of the programs 1-3, 32 all three, 36 the MIDI assignments, 33 the settings. 11, 14 <n> <n>, 12, 16 and 13 ask for them.',
    '17 <n> loads program 1-3, or preset n - 3. 15 <n> stores what plays as program n.',
    'Not sent by the editor: 50, 52, 54, 56 (raw writes into the memories), 79 (the whole EEPROM), 77 and 78 (the panel; some keys erase).',
    'Notes, controllers and program changes do only what the MIDI assignments say.',
  ],
};
export default def;
export const _test = { objects, by, wire, unwire, writes, beforeWrite, afterSend, putBack, rewriteOnSend, sendQuestion, libraryItems, describe, load, FUNCTIONS, mapParams, settingParams, demo, oneOf, S };
