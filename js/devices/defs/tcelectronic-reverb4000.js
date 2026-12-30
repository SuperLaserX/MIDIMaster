// TC Electronic Reverb 4000: presets with their eight algorithms, setup and program map. Everything here is read from TC's companion program
// Icon 3.50 (read, not run); no unit has taken a message of this editor. The numbers and names: tcelectronic-reverb4000-data.js.
// See docs/devices/tcelectronic-reverb4000.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { h, clear } from '../../core/ui/dom.js';
import { partsDump } from '../generic/partsdump.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { KIND, clampTo, equal, flat, num, opts, range } from './tcelectronic-rack-common.js';
import { ALGORITHMS, DECADE, LOCATIONS, SOURCES, WIZARD } from './tcelectronic-reverb4000-data.js';

export { ALGORITHMS, LOCATIONS };
const UNIT = 'Reverb 4000', HEAD = [0xf0, 0x00, 0x20, 0x1f], MODEL = 0x51, SYS = 0, ENG = 1;
/** A preset: 32 letters, 64 letters of info, the algorithm and other words, 184 values of 16 bits. The setup: the same head, 17 I/O words, 13 MIDI words, 128 map words. */
export const SIZE = 512, S_SIZE = 496;
const NAME = 32, INFO = 32, INFO_SIZE = 64, ALGO = 0x70, WIZ = 0x7e, VALUES = 0x90, IO = 0x70, MIDI = 0xb0, MAP = 0xf0;
const FACTORY = 0, USER = 0x20, CARD = 0x40, PLACES = 99, EMPTY = '(empty)';

// ------------------------------------------------------------------ data
const letter = (c) => (c < 32 || c > 126 ? 32 : c);
const textAt = (d, at, n) => { const l = Array.from(d.slice(at, at + n)), end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end)).map(letter)).trimEnd(); };
const putText = (d, at, n, t) => { d.fill(0, at, at + n); Array.from(String(t ?? '').slice(0, n), (c) => letter(c.charCodeAt(0))).forEach((c, i) => { d[at + i] = c; }); return d; };
export const nameOf = (d) => textAt(d, 0, NAME).trim(), setName = (d, t) => putText(d, 0, NAME, t), infoOf = (d) => textAt(d, INFO, INFO_SIZE), setInfo = (d, t) => putText(d, INFO, INFO_SIZE, t);
const word = (d, at) => { const v = d[at] << 8 | d[at + 1]; return v > 32767 ? v - 65536 : v; }, setWord = (d, at, v) => { d[at] = v >> 8 & 255; d[at + 1] = v & 255; return d; };
export const algoOf = (d) => word(d, ALGO);
const valueAt = (i) => VALUES + 2 * i, rowsOf = (d) => ALGORITHMS[algoOf(d)]?.rows ?? [];

// ------------------------------------------------------------------ messages
const idOf = (ctx) => (ctx?.deviceId ?? 0) & 127, two = (v) => [v >> 7 & 127, v & 127], from2 = (a, b) => { const v = a << 7 | b; return v > 8191 ? v - 16384 : v; };
const msg = (id, ...a) => Uint8Array.from([...HEAD, id & 127, MODEL, ...a, 0xf7]);
const nibbles = (d) => { const out = []; let sum = 0; for (const b of d) { out.push(b >> 4, b & 15); sum -= b; } return [...out, sum & 127]; };
function bytesOf(a) { if (a.length % 2 === 0) return null; const d = new Uint8Array((a.length - 1) / 2); let sum = 0; for (let i = 0; i < d.length; i++) { d[i] = a[2 * i] << 4 | a[2 * i + 1]; sum -= d[i]; } return (sum & 127) === a[a.length - 1] ? d : null; }
/** Place i (from 0) of a bank as the unit counts: 0 is what plays, factory banks 0-9, user 32, card 64. */
export const place = (bank, i) => (bank << 7) + i + 1, bankOf = (n) => (n - 1) >> 7;
export const askPreset = (id, n, type = ENG) => msg(id, 0x45, type, ...two(n), 0, 1), askHead = (id, n) => msg(id, 0x46, ENG, ...two(n), 0, 1, 0, 0, ...two(96)), askBank = (id, bank) => msg(id, 0x49, ENG, ...two((bank << 7) + 1));
export const dataMessage = (id, type, n, d) => msg(id, 0x20, type, ...two(n), ...nibbles(d)), presetMessage = (id, n, d) => dataMessage(id, ENG, n, d);
export const setValue = (id, type, object, i, ...v) => msg(id, 0x22, type, object, ...two(i), ...v.flatMap(two));
export const recall = (id, n) => msg(id, 0x4c, ENG, ...two(n), 0, 1);
const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: data, head, bank, empty, value, ask, askHead, askBank, askValue, command, done, other, broken; id, type, n, data, ...}. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[6], id = raw[4], a = Array.from(raw.slice(7, -1)), broken = { what: 'broken', id }, type = a[0], n = a[1] << 7 | a[2], size = type === SYS ? S_SIZE : type === ENG ? SIZE : 0;
  if (op === 0x20) { if (!size) return { what: 'other', id, op }; const data = bytesOf(a.slice(3)); return data?.length === size ? { what: 'data', id, type, n, data } : broken; }
  if (op === 0x21) { const data = a.length > 8 ? bytesOf(a.slice(7)) : null; return data ? { what: 'head', id, type, n, from: a[3] << 7 | a[4], data } : broken; }
  if (op === 0x22) return a.length >= 6 && a.length % 2 === 0 ? { what: 'value', id, type, object: a[1], at: a[2] << 7 | a[3], values: range((a.length - 4) / 2).map((i) => from2(a[4 + 2 * i], a[5 + 2 * i])) } : broken;
  if (op === 0x28) return a.length >= 3 ? { what: 'empty', id, type, n } : broken;
  if (op === 0x29) { if (a.length < 4) return { what: 'empty', id, type, n }; const d = bytesOf(a.slice(3)); return d?.length === 34 ? { what: 'bank', id, type, n, name: textAt(d, 0, 32).trim(), count: d[32] << 8 | d[33] } : broken; }
  if (op === 0x2c) return a.length >= 5 ? { what: 'done', id, type, n, command: a[3], result: a[4] } : broken;
  if (op === 0x45) return a.length === 5 ? { what: 'ask', id, type, n } : broken; if (op === 0x46) return a.length === 9 ? { what: 'askHead', id, type, n } : broken; if (op === 0x49) return a.length === 3 ? { what: 'askBank', id, type, n } : broken;
  if (op === 0x47) return a.length === 6 ? { what: 'askValue', id, type, object: a[1], at: a[2] << 7 | a[3], to: a[4] << 7 | a[5] } : broken; if (op === 0x4c) return a.length === 5 ? { what: 'command', id, type, n, command: a[3] } : broken;
  return { what: 'other', id, op };
}

// ------------------------------------------------------------------ how values read
const number = (t) => Number.parseFloat(String(t).replace(',', '.').replace('−', '-')), signed = (v) => (v > 0 ? `+${v}` : String(v)), typed = (from) => (t) => { const v = number(t); return Number.isFinite(v) ? from(v) : NaN; };
const sideOf = (t) => (/l/i.test(t) ? -1 : 1), few = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const secTo = (v) => (v < 100 ? v / 100 : 1 + (v - 100) / 10), secFrom = (s) => Math.round(s < 1 ? s * 100 : 100 + (s - 1) * 10);
const lvlTo = (v) => (v < -80 ? 3 * (v + 80) - 40 : v / 2), lvlFrom = (x) => (x < -40 ? Math.round((x + 40) / 3) - 80 : Math.round(2 * x));
export const hertz = (v) => { const x = DECADE[(v + 24) % 80]; return v < 56 ? x / 10 : v < 136 ? x : v < 216 ? x * 10 : v < 296 ? x * 100 : x * 1000; }, hertzFrom = (f) => { let best = 0; for (let v = 0; v <= 240; v++) if (Math.abs(Math.log(hertz(v) / f)) < Math.abs(Math.log(hertz(best) / f))) best = v; return best; };
const FORMAT = {
  num: { format: signed }, ms: KIND.ms, pct: KIND.pct, def: { format: (v) => (v ? signed(v) : 'Default'), parse: (t) => (/^d/i.test(t) ? 0 : number(t)) },
  sec: { format: (v) => `${secTo(v).toFixed(v < 100 ? 2 : 1)} s`, parse: typed(secFrom) }, sec10: { format: (v) => `${(v / 10).toFixed(1)} s`, parse: typed((x) => Math.round(10 * x)) },
  lvl: { format: (v) => (v <= -100 ? 'Off' : `${lvlTo(v).toFixed(1)} dB`), parse: (t) => (/^o/i.test(t) ? -100 : typed(lvlFrom)(t)) },
  hz: { format: (v) => { const f = hertz(v); return f >= 1000 ? `${few(f / 1000)} kHz` : `${few(f)} Hz`; }, parse: (t) => { const v = number(t) * (/k/i.test(t) ? 1000 : 1); return v > 0 ? hertzFrom(v) : NaN; } },
  x: { format: (v) => `x${(v / 100).toFixed(2)}`, parse: (t) => typed((x) => Math.round(100 * x))(String(t).replace(/^x/i, '')) }, x10: { format: (v) => `x${(v / 10).toFixed(1)}`, parse: (t) => typed((x) => Math.round(10 * x))(String(t).replace(/^x/i, '')) },
  xhi: { format: (v) => (v >= 67 ? 'Max.' : `x${(v / 100).toFixed(2)}`), parse: (t) => (/^m/i.test(t) ? 67 : typed((x) => Math.round(100 * x))(String(t).replace(/^x/i, ''))) }, khz: { format: (v) => `${(v / 2).toFixed(1)} kHz`, parse: typed((x) => Math.round(2 * x)) },
  side: { format: (v) => { const n = Math.abs(v); return v ? `-${n < 30 ? (n / 10).toFixed(1) : n - 27} dB ${v < 0 ? 'R' : 'L'}` : 'Center'; }, parse: (t) => { if (/^c/i.test(t)) return 0; const x = Math.abs(number(t)); return Number.isFinite(x) ? (x < 3 ? Math.round(10 * x) : Math.round(x + 27)) * (/r/i.test(t) ? -1 : 1) : NaN; } },
  side1: { format: (v) => (v ? `${v < 0 ? 'L' : 'R'} ${(Math.abs(v) / 63).toFixed(2)}` : 'Center'), parse: (t) => { if (/^c/i.test(t)) return 0; const x = number(String(t).replace(/[lr]/gi, '')); return Number.isFinite(x) ? Math.round(Math.abs(x) * 63) * sideOf(t) : NaN; } },
  shade: { format: (v) => (Math.round(v * 10 / 3) ? signed(Math.round(v * 10 / 3)) : '0'), parse: typed((x) => Math.round(x * 0.3)) },
};
const HELP = {
  'Master Decay': 'How long the reverb sounds', Decay: 'How long the reverb sounds', 'Pre Delay': 'Time before the reverb starts', 'Early Start': 'The part of the early reflections that comes first is left out up to here', 'Early Stop': 'The early reflections end here', Decrease: 'How much the early reflections get softer with time',
  'Lo Decay': 'Decay of the lows, times the main decay', 'LoMid Decay': 'Decay of the low mids, times the main decay', 'HiMid Decay': 'Decay of the high mids, times the main decay', 'Hi Decay': 'Decay of the highs, times the main decay', 'Lo Xover': 'Where the lows end', 'Mid Xover': 'Where the low mids end', 'Hi Xover': 'Where the highs start',
  'Location Type': 'The room of the early reflections. The longest decay and the places of the sources follow it', 'Listening Pos.': 'The place of the listener. Some rooms have two', 'Dry Pan': 'On: the dry sound comes from the places of the sources', 'Hi Soften': 'Makes the highs of the reverb softer', 'Lo Damp': 'How much the lows under Lo Cut go down',
  'Early Size': 'Size of the early reflections. Some early types have one size only', 'Early Pos': 'Distance of the source. Some early types have one distance only', 'Link reverbs 1 and 2': 'On: the unit keeps the two reverbs the same. Copy your settings to both first', xLo: 'Decay of the lows, times the decay', xHi: 'Decay of the highs, times the decay',
  'Size Multiplier': 'Size of the room', Hold: 'Attack, Hold and Release together are 500 ms at most', 'Rev. Width': 'Width of the reverb. The Wide reverb types have a width of their own',
};

// ------------------------------------------------------------------ the preset
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ''), algoNames = Object.entries(ALGORITHMS).map(([n, a]) => [Number(n), a.name]);
const GROUPS = [...new Set(Object.values(ALGORITHMS).flatMap((a) => a.rows.map((r) => r[2])))], START = { sec: 150, sec10: 15, lvl: 0, x: 100, x10: 10, xhi: 50, ms: 0, khz: 20 };
const startOf = ([i, label, , kind, min, max]) => clampTo(label === 'Dry Level' || label === 'Fr Dry Level' ? -100 : /Lo Damp/.test(label) ? 0 : kind === 'hz' ? (/^Lo Cut/.test(label) ? 0 : /^Hi Cut/.test(label) ? 240 : /^Lo/.test(label) ? 80 : /^Mid/.test(label) ? 136 : 200) : /Early Start/.test(label) ? 0 : /Early Stop/.test(label) ? 100 : label === 'Source 1' ? 33 : label === 'Source 2' ? 18 : label === 'Reverb Size' ? 2 : kind === 'pct' ? 50 : label === 'Hold' ? 200 : kind === 'ms' && label === 'Pre Delay' ? 20 : START[kind] ?? (Array.isArray(kind) ? (kind[0] === 'location' ? 1 : kind[0][0]) : 0), min, max);
/** A preset of the editor's own with this algorithm. set: {value number: value}. */
export function initPreset(name = 'Init', algo = 2, set = {}) { const d = setName(new Uint8Array(SIZE), name); setWord(d, ALGO, algo); d[WIZ] = 0x80; for (const r of ALGORITHMS[algo]?.rows ?? []) setWord(d, valueAt(r[0]), startOf(r)); for (const [i, v] of Object.entries(set)) setWord(d, valueAt(Number(i)), v); return d; }
const room = (d) => LOCATIONS[word(d, valueAt(9))], spot = (d) => room(d)?.[2][Math.min(word(d, valueAt(10)), room(d)[2].length - 1)];
/** Limits that follow other values, as the program sets them. */
function follows(algo, i) {
  if (algo === 2 && i === 0) return (d) => ({ max: room(d)?.[1] ?? 290 }); if (algo === 2 && i === 1) return (d) => ({ max: room(d)?.[0] ?? 15 });
  if (algo === 2 && i === 10) return (d) => ({ options: range(room(d)?.[2].length ?? 4).map((n) => [n, String(n + 1)]) }); if (algo === 2 && (i === 11 || i === 12)) return (d) => ({ options: (spot(d) ?? range(33, 8)).map((n) => [n, SOURCES[n]]) });
  if (algo === 8 && i >= 5 && i <= 7) return (d) => ({ max: Math.max(i === 6 ? 10 : 0, 500 - [5, 6, 7].filter((k) => k !== i).reduce((a, k) => a + word(d, valueAt(k)), 0)) }); return null;
}
export const presetParams = [
  { key: 'algo', label: 'Algorithm', group: 'Preset', offset: ALGO + 1, control: 'list', options: algoNames, readOnly: true, generator: false, get: algoOf, set: (d, v) => { setWord(d, ALGO, v); }, help: 'The program of TC does not change it. Open or store a preset that has the algorithm', dynamic: (d) => (ALGORITHMS[algoOf(d)] ? {} : { options: [...algoNames, [algoOf(d), `Algorithm ${algoOf(d)}`]] }) },
];
for (const [n, a] of Object.entries(ALGORITHMS)) for (const r of a.rows) {
  const [i, label, group, kind, min, max] = r, algo = Number(n), list = kind[0] === 'location' ? kind[1] : kind === 'position' ? opts(['1', '2']) : kind === 'source' ? range(max - min + 1, min).map((v) => [v, SOURCES[v]]) : Array.isArray(kind) ? kind : null, more = follows(algo, i), at = valueAt(i);
  presetParams.push({ key: `a${algo}.${i}.${slug(label)}`, label, group, algo, slot: i, offset: at + 1, ...(list ? { control: 'list', options: list } : { min, max, ...(min < 0 ? { signed: true } : {}), ...FORMAT[kind], ...(min >= 0 && kind === 'num' ? { format: String } : {}) }), get: (d) => word(d, at), set: (d, v) => { setWord(d, at, v); }, help: HELP[label],
    dynamic: (d) => (algoOf(d) !== algo ? { hidden: true } : more ? more(d) : list && !list.some(([v]) => v === word(d, at)) ? { options: [...list, [word(d, at), `Value ${word(d, at)}`]] } : {}) });
}
const bits = (d) => (d[WIZ] << 24 | d[WIZ + 1] << 16 | d[WIZ + 2] << 8 | d[WIZ + 3]) >>> 0;
for (const [group, bit, label] of [...WIZARD.flatMap(([g, l]) => l.map(([b, t]) => [g, b, t])), ['Automatic', 31, 'By the unit']]) {
  const at = WIZ + 3 - (bit >> 3), m = 1 << (bit & 7); presetParams.push({ key: `w${bit}`, label: group === 'Automatic' ? 'Sorted by the unit' : `${group}: ${label}`, group: 'Sorting', wizard: at - WIZ, offset: at, options: opts(['Off', 'On']), generator: false, get: (d) => +!!(d[at] & m), set: (d, v) => { d[at] = v ? d[at] | m : d[at] & ~m; }, help: 'The wizard of the unit finds presets by these marks' });
}
const byKey = new Map(presetParams.map((p) => [p.key, p]));

// ------------------------------------------------------------------ the setup: [object, number, label, group, lowest, highest, choices or format, help]
const onOff = ['Off', 'On'], dB = { format: (v) => `${signed(v)} dB` }, fine = { format: (v) => `${(v / 5).toFixed(1)} dB`, parse: typed((x) => Math.round(5 * x)) }, OPTICAL = ['TOSLINK', 'ADAT 1/2', 'ADAT 3/4', 'ADAT 5/6', 'ADAT 7/8'], CLOCKS = [['Internal 44.1 kHz', 'Internal 48 kHz', 'Digital in', 'Word clock'], ['Internal 88.2 kHz', 'Internal 96 kHz', 'Digital in', 'Word clock']];
const analogMax = (d) => word(d, IO + 26);
const SETUP = [
  [2, 0, 'Input source', 'Input and output', 0, 1, ['Analog', 'Digital']], [2, 1, 'Digital source', 'Input and output', 0, 2, ['AES/EBU', 'S/PDIF', 'Optical']], [2, 2, 'Input channels', 'Input and output', 0, 2, ['Stereo', 'Left', 'Right']], [2, 5, 'Dither', 'Input and output', 0, 4, ['Off', '24 bits', '20 bits', '16 bits', '8 bits'], 'For a digital recorder with fewer bits'],
  [2, 6, 'Status bits', 'Input and output', 0, 1, ['AES/EBU', 'S/PDIF']], [2, 7, 'Optical in', 'Input and output', 0, 4, OPTICAL], [2, 8, 'Optical out', 'Input and output', 0, 4, OPTICAL],
  [2, 3, 'Double rate', 'Clock', 0, 1, onOff, 'On: 88.2 or 96 kHz'], [2, 4, 'Clock', 'Clock', 0, 3, CLOCKS[0], 'Digital in and Word clock: without that signal there is no sound', (d) => ({ options: opts(CLOCKS[word(d, IO + 6) ? 1 : 0]) })],
  [2, 9, 'Bypass', 'Levels', 0, 1, ['Cut input', 'Cut output'], 'Cut input: the reverb rings out'], [2, 10, 'Kill dry', 'Levels', 0, 1, onOff, 'On: no dry sound'], [2, 16, 'Digital input trim', 'Levels', -120, 0, fine], [2, 13, 'Analog maximum', 'Levels', -11, 21, { format: (v) => `${signed(v)} dBu` }, 'The analog level that is the digital maximum'],
  [2, 14, 'Analog input offset', 'Levels', -20, 20, dB, 'Its range follows Analog maximum', (d) => ({ min: Math.max(-20, analogMax(d) - 21), max: Math.min(20, analogMax(d) + 11) })], [2, 15, 'Analog output offset', 'Levels', -20, 20, dB, 'Its range follows Analog maximum', (d) => ({ min: Math.max(-20, -11 - analogMax(d)), max: Math.min(20, 21 - analogMax(d)) })],
  [3, 0, 'MIDI channel', 'MIDI', 0, 17, ['Off', ...range(16, 1).map(String), 'Omni'], 'For program changes and controllers'], [3, 1, 'SysEx device ID', 'MIDI', 0, 126, range(127).map(String), 'The device ID here follows'], [3, 2, 'Read program changes', 'MIDI', 0, 1, onOff], [3, 3, 'Read controllers', 'MIDI', 0, 1, onOff], [3, 4, 'Read SysEx', 'MIDI', 0, 1, onOff, 'Off: this editor cannot reach the unit any more. Switch it on at the unit'],
  [3, 5, 'Send program changes', 'MIDI', 0, 1, onOff], [3, 6, 'Send controllers', 'MIDI', 0, 2, ['Off', 'Single', 'Double'], 'Double: two controllers for a value, finer'], [3, 7, 'Send SysEx', 'MIDI', 0, 1, onOff], [3, 9, 'Program changes load', 'MIDI', 0, 4, ['Normal', 'Factory bank', 'User bank', 'Card bank', 'Program map'], 'Program map: the list on the page Program map'], [3, 12, 'Wizard', 'MIDI', 0, 1, onOff, 'The preset search of the unit'],
].map(([object, i, label, group, min, max, how, help, dynamic]) => ({ object, i, at: (object === 2 ? IO : MIDI) + 2 * i, label, group, min, max, how, help, dynamic }));
SETUP.find((s) => s.label === 'Wizard').group = 'Wizard';
const ID_AT = MIDI + 2;
export const settingParams = SETUP.map((s) => ({ key: `s${s.object}.${s.i}`, label: s.label, group: s.group, setup: s, offset: s.at + 1, ...(Array.isArray(s.how) ? { options: opts(s.how) } : { min: s.min, max: s.max, signed: true, ...s.how }), get: (d) => clampTo(word(d, s.at), s.min, s.max), set: (d, v) => { setWord(d, s.at, clampTo(v, s.min, s.max)); }, help: s.help, ...(s.dynamic ? { dynamic: s.dynamic } : {}) }));
export function initSettings() { const d = new Uint8Array(S_SIZE); setWord(d, IO + 26, 18); for (const i of [0, 2, 3, 4, 5, 7]) setWord(d, MIDI + 2 * i, 1); setWord(d, MIDI + 24, 1); return d; }
const mapAt = (i) => MAP + 2 * i;
/** The place of a number as the unit writes it: 003, 105, U12, C01. */
export function placeName(n) { if (n <= 0) return n ? '?' : 'None'; const b = bankOf(n), i = (n - 1 & 127) + 1, t = String(i).padStart(2, '0'); return b >= CARD ? `C${t}` : b >= USER ? `U${t}` : `${b}${t}`; }

// ------------------------------------------------------------------ sending values
const session = { algo: null, banks: new Map(), undo: [], target: 0, loaded: undefined, g: null }, liveId = (api) => idOf(api.g?.ctx ?? api.ctx), userPlace = (n) => bankOf(n) === USER && (n - 1 & 127) < PLACES;
const headMessages = (id, d) => [setValue(id, ENG, 0, 0, ...d.slice(0, NAME)), setValue(id, ENG, 1, 0, ...d.slice(INFO, INFO + INFO_SIZE)), ...range(4).map((i) => setValue(id, ENG, 0, 0x28 + i, d[WIZ + i]))];
/** What plays gets all values of d, one by one. The unit must have the same algorithm: a value goes to an algorithm by its number. */
export const playMessages = (id, d) => [...headMessages(id, d), ...rowsOf(d).map((r) => setValue(id, ENG, algoOf(d), r[0], word(d, valueAt(r[0]))))];
export const settingMessages = (id, d) => [...SETUP.filter((s) => s.at !== ID_AT).map((s) => setValue(id, SYS, s.object, s.i, word(d, s.at))), ...range(128).map((i) => setValue(id, SYS, 4, i, word(d, mapAt(i)))), ...SETUP.filter((s) => s.at === ID_AT).map((s) => setValue(id, SYS, s.object, s.i, word(d, s.at)))];
const same = (d) => { if (session.algo !== null && session.algo !== algoOf(d)) throw new Error(`The unit plays ${ALGORITHMS[session.algo]?.name ?? 'another algorithm'}, and this preset has ${ALGORITHMS[algoOf(d)]?.name ?? 'another one'}. Store the preset in a user place and open it there.`); if (session.algo === null) throw new Error('Read the unit first: the editor must know which algorithm plays.'); };

// ------------------------------------------------------------------ reading
const NO_ANSWER = 'No answer. Connect both MIDI cables. On the unit, set Read SysEx and Send SysEx to On, and compare the SysEx device ID with the device ID here.';
const seen = (api) => { if (api.g) session.g = api.g; const l = (api.g?.ctx ?? api.ctx)?.loaded; if (l !== session.loaded) { session.loaded = l; session.undo = []; session.banks.clear(); session.algo = null; } };
async function ask(api, message, good, tries = 2, timeout = 2000) { seen(api); for (let k = 0; k < tries; k++) { try { const r = await api.g.client.request(message, { match: (_m, raw) => !!good(parse(raw)), timeout }); return good(parse(r.raw ?? r)); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
/** Preset n (0: what plays), or null when the place is empty. type 0 and n 0: the setup. */
export async function readData(api, n, type = ENG, tries = 2) { const m = await ask(api, askPreset(liveId(api), n, type), (r) => ((r?.what === 'data' || r?.what === 'empty') && r.type === type && r.n === n ? r : null), tries); if (m.what === 'empty') return null; if (type === ENG && !n) session.algo = algoOf(m.data); return m.data; }
const readSettings = async (api) => { const d = await readData(api, 0, SYS); if (!d) throw new Error(NO_ANSWER); return d; };
async function readBank(api, bank) { const n = (bank << 7) + 1, m = await ask(api, askBank(liveId(api), bank), (r) => ((r?.what === 'bank' || r?.what === 'empty') && r.type === ENG && r.n === n ? r : null)); const b = m.what === 'bank' ? { name: m.name, count: Math.min(m.count, PLACES) } : { name: '', count: 0 }; session.banks.set(bank, b); return b; }
async function readName(api, n, tries = 2) { const m = await ask(api, askHead(liveId(api), n), (r) => ((r?.what === 'head' || r?.what === 'empty') && r.type === ENG && r.n === n ? r : null), tries); return m.what === 'head' ? nameOf(m.data) : EMPTY; }
async function open(api, n) { const d = await readData(api, n); if (!d) throw new Error(`${placeName(n)} is empty.`); await api.g.client.request(recall(liveId(api), n), { match: (_m, raw) => { const r = parse(raw); return r?.what === 'done' && r.n === n && r.command === 0; }, timeout: 3000 }).catch((err) => { if (err?.cancelled) throw err; }); const now = await readData(api, 0); return now ?? d; }

// ------------------------------------------------------------------ storing, the copy, Put back
/** What messages change: {presets: [{n, data}], settings: bool, plays: bool}. One value alone is a turn of a control, not a write. */
export function writes(msgs) { const presets = new Map(); let sys = 0, plays = 0; for (const raw of msgs) { const m = parse(raw); if (m?.what === 'data' && m.type === ENG && m.n) presets.set(m.n, m.data); if (m?.what === 'value') m.type === SYS ? sys++ : plays++; } return { presets: [...presets].map(([n, data]) => ({ n, data })), settings: sys > 1, plays: plays > 1 }; }
const textFor = (w) => [w.presets.length === 1 ? `preset ${placeName(w.presets[0].n)}` : w.presets.length ? `${w.presets.length} user presets` : '', w.settings ? 'the setup and the program map' : '', w.plays ? 'what plays now' : ''].filter(Boolean).join(' and ');
async function beforeWrite(api, msgs) {
  seen(api); const w = writes(msgs), undo = [], id = liveId(api); let empty = 0; if (!w.presets.length && !w.settings && !w.plays) return true;
  for (const { n } of w.presets) { const d = await readData(api, n); if (d) undo.push(presetMessage(id, n, d)); else empty++; }
  if (w.settings) undo.push(...settingMessages(id, await readSettings(api))); if (w.plays) { const d = await readData(api, 0); if (d) undo.push(...playMessages(id, d)); }
  if (undo.length) {
    await api.g.host?.library?.put?.({ device: api.g.entry.id, name: `Before a send: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a send replaced. Send it to put it back.` }); api.g.emit?.('library'); session.undo.push({ msgs: undo, empty }); if (session.undo.length > 20) session.undo.shift();
  }
  return true;
}
async function afterSend(api, msgs) {
  const w = writes(msgs), lost = [], unread = []; const id = msgs.map(parse).filter((m) => m?.what === 'value' && m.type === SYS && m.object === 3 && m.at === 1).at(-1)?.values[0]; if (id !== undefined) { api.g.deviceId = id; }
  const look = async (name, read, good) => { try { if (!good(await read())) lost.push(name); } catch (err) { if (err?.cancelled) throw err; unread.push(name); } };
  for (const q of w.presets) { await look(placeName(q.n), () => readData(api, q.n), (d) => equal(d, q.data)); if (unread.length) break; }
  const values = msgs.map(parse).filter((m) => m?.what === 'value'), held = (type) => (d) => d && values.filter((m) => m.type === type && (type === SYS || m.object > 1)).every((m) => m.values.every((v, i) => word(d, (type === ENG ? VALUES : m.object === 2 ? IO : m.object === 3 ? MIDI : MAP) + 2 * (m.at + i)) === v));
  if (w.settings && !unread.length) await look('Setup', () => readSettings(api), held(SYS)); if (w.plays && !unread.length) await look('What plays', () => readData(api, 0), held(ENG)); return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store or whole send: write what it replaced', available: () => session.undo.length > 0,
  run: async (api) => {
    const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last send replaced: ${textFor(writes(last.msgs))}?`, 'Put back'))) return false;
    const played = last.msgs.map(parse).find((m) => m?.what === 'value' && m.type === ENG && m.object > 1); if (played && (await readData(api, 0)) && session.algo !== played.object) throw new Error(`The unit plays another algorithm now. Open a preset with ${ALGORITHMS[played.object].name} first.`);
    for (const m of last.msgs) { const c = Uint8Array.from(m); c[4] = liveId(api); await api.g.client.send(c); } session.undo.splice(session.undo.indexOf(last), 1); const r = await afterSend(api, last.msgs), bad = [...r.lost, ...r.unread];
    if (bad.length) api.toast?.(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast?.(`The last send is undone.${last.empty ? ' Places that were empty stay full.' : ''}`, 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ translator
const FAMILY = 'tcreverb4000', DECAY = { 2: 0, 3: 2, 4: 4, 5: 45, 6: 0, 7: 11, 8: 7 }, PRE = { 2: 3, 3: 3, 4: 5, 5: 47, 6: 1, 7: 14, 8: 4 }, WET = { 2: 5, 3: 18, 4: 28, 5: 28, 6: 11, 7: 5, 8: 3, 9: 3 }, secondsOf = (algo, v) => (algo === 7 ? v / 10 : algo === 8 ? v / 1000 : secTo(v));
export function toCommon(d) {
  const algo = algoOf(d), at = (t) => (t[algo] === undefined ? undefined : word(d, valueAt(t[algo]))), dec = at(DECAY), pre = at(PRE), wet = at(WET), seconds = dec === undefined ? undefined : secondsOf(algo, dec), level = wet === undefined ? 1 : wet <= -100 ? 0 : 10 ** (lvlTo(wet) / 20), data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: { reverb: { type: ALGORITHMS[algo]?.name ?? 'Reverb', ...(seconds === undefined ? {} : { seconds, time: Math.min(1, seconds / 10) }), ...(pre === undefined ? {} : { preDelayMs: pre, preDelay: Math.min(1, pre / 500) }), level } }, extra: { family: FAMILY, model: UNIT, data, match: hashBytes(data) } };
}
export function fromCommon(c) {
  const r = emptyReport(), own = c?.extra; if (own?.family === FAMILY && own.data?.length === SIZE && hashBytes(own.data) === own.match) { r.mapped.push('Everything: a preset of this unit'); return { data: setName(Uint8Array.from(own.data), c.name || 'Init'), report: tidy(r) }; }
  const fx = c?.effects ?? {}, e = fx.reverb ?? null, algo = /gate|reverse|non-?lin/i.test(e?.type ?? '') ? 8 : /plate|hall|room|spring/i.test(e?.type ?? '') ? 6 : 2, d = initPreset(c?.name || 'Init', algo), put = (t, v) => { const row = rowsOf(d).find((q) => q[0] === t[algo]); if (row) setWord(d, valueAt(row[0]), clampTo(v, row[4], row[5])); };
  if (e) {
    r.mapped.push(`Reverb: ${ALGORITHMS[algo].name}`); if (algo === 6) setWord(d, valueAt(13), /plate/i.test(e.type) ? 9 : /spring/i.test(e.type) ? 13 : /room/i.test(e.type) ? 5 : 0);
    const seconds = num(e.seconds) ? e.seconds : num(e.time) ? 10 * e.time : null; if (seconds !== null) { put(DECAY, algo === 8 ? 1000 * Math.min(seconds, 0.3) : secFrom(seconds)); r.mapped.push('Decay'); }
    const pre = num(e.preDelayMs) ? e.preDelayMs : num(e.preDelay) ? 500 * e.preDelay : null; if (pre !== null) { put(PRE, pre); r.mapped.push('Pre delay'); } if (num(e.level)) put(WET, e.level <= 0 ? -100 : lvlFrom(20 * Math.log10(Math.min(1, e.level))));
  } else r.dropped.push('Nothing the unit has: it is a reverb only');
  for (const k of Object.keys(fx)) if (fx[k] && k !== 'reverb') r.dropped.push(`Effect ${k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
const BANKS = [[USER, 'User'], ...range(10).map((b) => [b, `Factory ${b}01-${b}99`]), [CARD, 'Memory card']], TYPED = 'Changes play at once and are not stored. Store keeps them.';
const NOT_TRIED = 'Read from the companion program of TC for computers. No unit has taken a message of this editor yet.';
const presetObject = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => initPreset(), params: presetParams, cols: 4, name: nameOf, setName, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
  nameField: { length: NAME, get: nameOf, set: setName, help: 'Up to 32 characters. It goes to the unit when you store' }, layout: [{ group: 'Preset' }, ...GROUPS.map((group) => ({ group, wide: !/^(Link|Gate|Twist|Filter|Location)$/.test(group) })), { group: 'Sorting', wide: true }], note: `${TYPED} ${NOT_TRIED}`,
  target: { label: 'Preset', title: 'The user place for Send as a file', options: (ctx) => range(PLACES).map((i) => { const t = String(ctx?.names?.preset?.get?.(`${USER}:${i}`) || '').trim(); return [i, `${i + 1}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => session.target, set: (v) => { session.target = Number(v); } },
  fetch: async (api) => { const d = await readData(api, 0); if (!d) throw new Error(NO_ANSWER); return d; }, toSyx: (d, ctx) => presetMessage(idOf(ctx), place(USER, session.target), d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'data' && m.type === ENG)?.data ?? null,
  sendParam: (p, _v, d, ctx) => { const id = idOf(ctx); return p.wizard !== undefined ? Object.assign([setValue(id, ENG, 0, 0x28 + p.wizard, d[WIZ + p.wizard])], { sendKey: `wizard:${p.wizard}` }) : p.slot === undefined ? [] : Object.assign([setValue(id, ENG, p.algo, p.slot, word(d, valueAt(p.slot)))], { sendKey: `value:${p.slot}` }); },
  receive: (raw, d) => {
    const m = parse(raw); if (m?.what === 'data' && m.type === ENG && !m.n) { session.algo = algoOf(m.data); return m.data; } if (m?.what !== 'value' || m.type !== ENG) return null; const out = Uint8Array.from(d);
    m.values.forEach((v, k) => { const i = m.at + k; if (m.object === 0) { if (i < NAME) out[i] = v & 255; else if (i === 0x20) { setWord(out, ALGO, v); session.algo = v; } else if (i > 0x21 && i < 0x28) setWord(out, ALGO + 2 * (i - 0x21), v); else if (i >= 0x28 && i < 0x2c) out[WIZ + i - 0x28] = v & 255; } else if (m.object === 1) { if (i < INFO_SIZE) out[INFO + i] = v & 255; } else if (m.object === algoOf(d) && i < 184) setWord(out, valueAt(i), v); });
    return equal(out, d) ? null : out;
  },
  sendAll: { label: 'Send', title: 'Send all values of the preset: heard, not stored', question: () => 'Replace what the unit plays now? The editor keeps a copy of it first.', build: (d, ctx) => { same(d); return playMessages(idOf(ctx), d); } }, actions: [putBack],
  slots: {
    label: 'Presets', banks: BANKS, count: (b) => session.banks.get(b)?.count || PLACES, slotLabel: (b, i) => placeName(place(b, i)), name: nameOf, writable: (b) => b === USER, scanNote: () => 'The sound does not change.', note: (b) => (b === USER ? 'Edit opens a preset here and plays it.' : b === CARD ? 'Edit opens a preset here and plays it. The editor does not write on the card.' : 'Edit opens a preset here and plays it. The unit cannot store factory presets.'),
    fetch: (api, b, i) => { if (b === USER) session.target = i; return open(api, place(b, i)); }, play: async (api, b, i) => { await open(api, place(b, i)); }, fetchName: (api, b, i) => readName(api, place(b, i)),
    scanBank: async (api, b, onName, stop) => { const { count } = await readBank(api, b); if (!count && b !== USER) throw new Error('The unit has no such bank.'); let silent = 0; for (const i of range(count || PLACES)) { if (stop?.()) return; let t = EMPTY; try { t = await readName(api, place(b, i), 1); silent = 0; } catch (err) { if (err?.cancelled || ++silent > 2) throw err; } onName(i, t); } },
    store: (b, i, ctx, d) => { if (b !== USER) throw new Error('Only the user presets can be replaced.'); return [presetMessage(idOf(ctx), place(b, i), d)]; }, stored: async (api, b, i, d) => { const r = await afterSend(api, [presetMessage(liveId(api), place(b, i), d)]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (b, i, ctx, d) => { const was = String(ctx?.names?.preset?.get?.(`${b}:${i}`) || '').trim(); return `Store "${nameOf(d)}" as ${placeName(place(b, i))}?${was === EMPTY ? ' The place is empty.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`} The editor keeps a copy first. No unit has taken this message yet.`; },
  },
};
const settingsObject = {
  key: 'settings', mainlib: false, page: 'Setup', icon: '⚙', label: 'Setup', size: S_SIZE, init: initSettings, params: settingParams, cols: 4, fetch: readSettings, layout: [{ group: 'Input and output', wide: true }, { group: 'Clock' }, { group: 'Levels', wide: true }, { group: 'MIDI', wide: true }, { group: 'Wizard' }], note: 'Changes work at once.',
  sendParam: (p, _v, d, ctx) => { if (p.setup.at === ID_AT && session.g) { const g = session.g, next = word(d, ID_AT); setTimeout(() => { g.deviceId = next; }, 0); } return Object.assign([setValue(idOf(ctx), SYS, p.setup.object, p.setup.i, word(d, p.setup.at))], { sendKey: `set:${p.key}` }); },
  receive: (raw, d) => { const m = parse(raw); if (m?.what === 'data' && m.type === SYS && !m.n) return m.data; if (m?.what !== 'value' || m.type !== SYS || m.object < 2 || m.object > 4) return null; const out = Uint8Array.from(d), [base, n] = { 2: [IO, 17], 3: [MIDI, 13], 4: [MAP, 128] }[m.object]; m.values.forEach((v, k) => { if (m.at + k < n) setWord(out, base + 2 * (m.at + k), v); }); return equal(out, d) ? null : out; },
  sendAll: { label: 'Send', title: 'Send the setup and the program map', memory: true, question: (d) => `Replace the setup and the program map of the unit? The editor keeps a copy first.${word(d, IO + 8) > 1 ? ' The clock is external: without that signal there is no sound.' : ''}${word(d, MIDI + 8) ? '' : ' Read SysEx is Off: the editor cannot reach the unit after it.'}`, build: (d, ctx) => settingMessages(idOf(ctx), d) }, actions: [putBack],
  toSyx: (d, ctx) => dataMessage(idOf(ctx), SYS, 0, d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'data' && m.type === SYS)?.data ?? null,
};

/** The page for the info text of the preset and the program map of the setup. */
function mapView(root, g) {
  const state = { from: 0 }, data = (k) => g.ctx.data[k] ?? (k === 'preset' ? initPreset() : initSettings()), send = (m) => { if (g.connected !== false) Promise.resolve(g.client?.send(m)).catch(() => {}); };
  const nameAt = (n) => String(g.ctx.names?.preset?.get?.(`${bankOf(n)}:${n - 1 & 127}`) || '').trim(), label = (n) => (n > 0 ? `${placeName(n)}${nameAt(n) && nameAt(n) !== EMPTY ? ` ${nameAt(n)}` : ''}` : 'None');
  const banks = () => [USER, ...range(10).filter((b) => b < 2 || session.banks.get(b)?.count), CARD], choices = (n) => { const l = [0, ...banks().flatMap((b) => range(session.banks.get(b)?.count || PLACES).map((i) => place(b, i)))]; return l.includes(n) ? l : [...l, n]; };
  function setMap(i, n) { const d = Uint8Array.from(data('settings')); setWord(d, mapAt(i), n); g.setObjectData('settings', d, { edit: true, key: `map${i}`, sent: true }); send(setValue(idOf(g.ctx), SYS, 4, i, n)); }
  function render() {
    clear(root); const d = data('settings'), p = data('preset');
    root.append(h('div.card', h('div.col', h('h2', 'Info text of the preset'), h('p.small.muted', 'Up to 64 characters. The unit stores it with the preset.'), h('input', { type: 'text', value: infoOf(p), maxlength: INFO_SIZE, 'aria-label': 'Info text', onchange: (e) => { const x = setInfo(Uint8Array.from(data('preset')), e.target.value); g.setObjectData('preset', x, { edit: true, key: 'info', sent: true }); send(setValue(idOf(g.ctx), ENG, 1, 0, ...x.slice(INFO, INFO + INFO_SIZE))); } }))),
      h('div.card', h('div.col', h('h2', 'Program map'), h('p.small.muted', 'The preset that a program change loads, when Setup, Program changes load, is Program map. Changes work at once.'),
        h('div.tabs', ...range(8).map((k) => h(`button${k === state.from ? '.active' : ''}`, { 'aria-pressed': k === state.from ? 'true' : 'false', onclick: () => { state.from = k; render(); } }, `${16 * k + 1}-${16 * k + 16}`))),
        h('div.row', ...range(16, 16 * state.from).map((i) => { const now = word(d, mapAt(i)); return h('label.field', `Program ${i + 1}`, h('select', { 'aria-label': `Program ${i + 1}`, onchange: (e) => setMap(i, Number(e.target.value)) }, ...choices(now).map((n) => h('option', { value: String(n), selected: n === now }, label(n))))); })))));
  }
  render(); return { refresh: render, destroy() {} };
}

// ------------------------------------------------------------------ files, the whole unit
function describe(raw) {
  const m = parse(raw); if (!m) return null; const what = m.type === SYS ? 'setup' : m.n ? `preset ${placeName(m.n)}` : 'what plays', valueName = () => (m.type === SYS ? SETUP.find((s) => s.object === m.object && s.i === m.at)?.label ?? (m.object === 4 ? `program ${m.at + 1}` : `setup value ${m.object}.${m.at}`) : m.object < 2 ? 'texts' : `${ALGORITHMS[m.object]?.name ?? `algorithm ${m.object}`}: ${ALGORITHMS[m.object]?.rows.find((r) => r[0] === m.at)?.[1] ?? `value ${m.at}`}`);
  return { data: () => `${UNIT} ${what}${m.type === ENG ? ` "${nameOf(m.data)}"` : ''}`, head: () => `${UNIT} name of ${what}`, bank: () => `${UNIT} bank "${m.name}", ${m.count} presets`, empty: () => `${UNIT}: nothing at ${what}`, value: () => `${UNIT} ${valueName()}${m.values.length === 1 ? ` = ${m.values[0]}` : ''}`, ask: () => `${UNIT} request: ${what}`, askHead: () => `${UNIT} request: name of ${what}`, askBank: () => `${UNIT} request: bank`, askValue: () => `${UNIT} request: ${valueName()}`, command: () => `${UNIT} ${['load', 'store', 'delete', 'dump'][m.command] ?? 'command'} ${what}`, done: () => `${UNIT}: ${['load', 'store', 'delete'][m.command] ?? 'command'} ${m.result === 1 ? 'done' : 'not done'}`, other: () => `${UNIT} message ${m.op.toString(16)}h`, broken: () => `${UNIT}: damaged message` }[m.what]();
}
/** The program's own dangerous commands (delete, card format, bank clear, licence code) and what it was never seen to send stay out. */
const skipOnSend = (raw) => {
  if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m) return isOurs(raw) ? 'message(s) that are damaged' : null; if (m.what === 'broken') return 'message(s) that are damaged';
  if (m.what === 'data') return m.type === SYS ? (m.n ? 'stored setup(s): only the setup in use is sent' : null) : m.n && !userPlace(m.n) ? 'preset(s) for factory places or a card' : null;
  if (m.what === 'value') return (m.type === ENG && (m.object < 2 || ALGORITHMS[m.object])) || (m.type === SYS && m.object >= 2 && m.object <= 4) ? null : 'value(s) of an unknown kind'; return m.what === 'command' ? 'command(s) to the unit (load, store, delete)' : ['other'].includes(m.what) ? 'message(s) of an unknown kind' : null;
};
/** What a file holds for the edit places goes out as values, which the companion program does; stored presets get the ID of this unit. */
function rewriteOnSend(raw, ctx) { const m = parse(raw); if (!m || !ctx || !['data', 'value', 'ask', 'askHead', 'askBank', 'askValue'].includes(m.what)) return null; const id = idOf(ctx); if (m.what === 'data' && !m.n) return m.type === SYS ? settingMessages(id, m.data) : (same(m.data), playMessages(id, m.data)); if (m.id === id) return null; const c = Uint8Array.from(raw); c[4] = id; return [c]; }
function libraryItems(msgs) { return msgs.map((raw, i) => { const m = parse(raw), bytes = [Uint8Array.from(raw)]; return m?.what === 'data' ? m.type === SYS ? { key: `s${i}`, label: 'Setup', name: '', object: 'settings', data: m.data, msgs: bytes } : { key: `p${m.n}-${i}`, label: m.n ? placeName(m.n) : 'What plays', name: nameOf(m.data), object: 'preset', data: m.data, msgs: bytes } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }; }); }
const sendQuestion = (msgs) => { const w = writes(msgs), all = msgs.map(parse), t = textFor({ presets: w.presets, settings: w.settings || all.some((m) => m?.what === 'data' && m.type === SYS), plays: w.plays || all.some((m) => m?.what === 'data' && m.type === ENG && !m.n) }); return t ? { title: 'Send', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library. No unit has taken these messages yet.' } : null; };
const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; return {
  text: 'The setup with the program map, and the user presets. The sound does not change.', name: 'Everything', what: 'the setup and all user presets', notes: `${UNIT}: setup and user presets. Send it to put them back.`,
  plan: () => [{ label: 'Setup', read: async () => { const d = await readSettings(api); g.setObjectData?.('settings', d); return dataMessage(liveId(api), SYS, 0, d); } }, ...range(PLACES).map((i) => ({ label: `User ${i + 1}`, read: async () => { const d = await readData(api, place(USER, i)); g.setSlotName?.('preset', USER, i, d ? nameOf(d) : EMPTY); return d && presetMessage(liveId(api), place(USER, i), d); } }))],
}; };
/** Pauses in ms after a message. The companion program waits for the answer to a stored preset; a file goes out with a pause that is longer than any answer it allows for a value. */
const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'data' ? 500 : m?.what === 'value' ? (m.type === SYS ? 20 : 4) : 0; };

// ------------------------------------------------------------------ simulator: made from the same reading, it proves nothing about a real unit
const DEMO = [['Demo Concert', 2, {}], ['Demo Two Rooms', 3, { 2: 180, 22: 90 }], ['Demo Wide Hall', 4, { 4: 160 }], ['Demo Gate', 5, {}], ['Demo Plate', 6, { 13: 9 }], ['Demo Dark Chamber', 7, {}], ['Demo Burst', 8, { 10: 7 }], ['Demo Corridor', 9, { 5: 4 }]];
export const demoPreset = (n) => { const [t, a, set] = DEMO[n % 8]; return initPreset(`${t}${n > 7 ? ` ${1 + (n >> 3)}` : ''}`, a, set); };
export function simulate() {
  const st = { settings: initSettings(), edit: demoPreset(0), banks: new Map([[0, range(16).map(demoPreset)], [USER, range(PLACES).map((i) => (i < 6 ? setName(demoPreset(7 - i), `My Preset ${i + 1}`) : null))]]) }, held = (n) => (n ? st.banks.get(bankOf(n))?.[n - 1 & 127] ?? null : st.edit);
  return { state: st, handle(b) {
    const id = word(st.settings, ID_AT), m = b[0] === 0xf0 ? parse(b) : null; if (!m || m.id !== id) return []; const none = msg(id, 0x28, m.type, ...two(m.n ?? 0), 0, 1), done = (r) => [msg(id, 0x2c, m.type, ...two(m.n), m.what === 'command' ? m.command : 1, r ? 1 : 2, 1)];
    if (m.what === 'ask') { const d = m.type === SYS ? (m.n ? null : st.settings) : held(m.n); return [d ? dataMessage(id, m.type, m.n, d) : none]; } if (m.what === 'askHead') { const d = held(m.n); return [d ? msg(id, 0x21, ENG, ...two(m.n), 0, 0, ...two(96), ...nibbles(d.slice(0, 96))) : none]; }
    if (m.what === 'askBank') { const l = st.banks.get(bankOf(m.n)); return [l ? msg(id, 0x29, ENG, ...two(m.n), ...nibbles([...putText(new Uint8Array(32), 0, 32, m.n > 128 ? 'User' : 'Factory'), 0, l.length])) : msg(id, 0x29, ENG, ...two(m.n))]; }
    if (m.what === 'command') { const d = held(m.n); if (m.command !== 0 || !d) return done(false); st.edit = Uint8Array.from(d); return done(true); }
    if (m.what === 'data') { if (m.type !== ENG || bankOf(m.n) !== USER) return done(false); st.banks.get(USER)[m.n - 1 & 127] = m.data; return done(true); }
    if (m.what === 'value') { if (m.type === SYS) { const base = { 2: IO, 3: MIDI, 4: MAP }[m.object]; if (base) m.values.forEach((v, k) => setWord(st.settings, base + 2 * (m.at + k), v)); } else m.values.forEach((v, k) => { const i = m.at + k; if (m.object === 0) { if (i < NAME) st.edit[i] = v & 255; else if (i >= 0x28) st.edit[WIZ + i - 0x28] = v & 255; } else if (m.object === 1) st.edit[INFO + i] = v & 255; else if (m.object === algoOf(st.edit)) setWord(st.edit, valueAt(i), v); }); } return [];
  } };
}

export const def = {
  fromDocs: true, sysex: { manufacturer: [0x00, 0x20, 0x1f], model: MODEL, deviceIdDefault: 0 }, identity: false, keyboard: false, minGap: 2, gapAfter, describe, recognise: (raw) => ['data', 'value'].includes(parse(raw)?.what), isOwn: isOurs, isRequest: (raw) => ['ask', 'askHead', 'askBank', 'askValue'].includes(parse(raw)?.what),
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the setup and the user presets and save them in the Branch Library', skipOnSend, rewriteOnSend, libraryItems, sendQuestion, beforeWrite, afterSend,
  simulate: () => simulate(), objects: [presetObject, settingsObject], pages: [{ key: 'map', label: 'Info and program map', icon: '▤', view: mapView }],
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
    { name: 'Read SysEx, Send SysEx', value: 'On', where: 'Setup, MIDI', need: 'everything.', required: true },
    { name: 'SysEx Device ID', value: 'The device ID of this page', where: 'Setup, MIDI', need: 'everything.', required: true },
  ],
  coverage: 'Made from TC\'s companion program for computers, not checked on a unit: no unit has taken a message of this editor. Edits the eight algorithms, the sorting marks, the setup and the program map, and stores user presets with a copy of what they replace. It does not change the algorithm of what plays: open or store a preset that has it.',
  midiNotes: [
    'SysEx F0 00 20 1F <device ID> 51 <command> <data> F7. Numbers have 14 bits, the high seven first.',
    '45 <type> <number> 00 01 asks for a preset (type 1) or the setup (type 0). Number 0 is what plays, a stored one is bank x 128 + place; bank 0-9 factory, 32 user, 64 card.',
    'The answer is 20 <type> <number> <data in half bytes> <check>. The same message stores a user preset.',
    '22 <type> <object> <number> <value> sets one value. For a preset, the object is the algorithm: 2 VSS4 Reverb to 9 Ambiator.',
    '46 asks for a name, 49 for a bank, 4C 01 <number> 00 01 loads a preset; the unit answers 21, 29 and 2C.',
    'Never sent: delete, card format, bank clear and copy, card dump, licence codes, setups for stored places.',
  ],
};
export default def;
export const _test = { session, parse, params: presetParams, byKey, settingParams, SETUP, FORMAT, word, setWord, valueAt, presetObject, settingsObject, mapView, bits, WIZ, MAP, IO, MIDI, putBack, readData, rowsOf, nibbles, msg, ENG, SYS, USER, CARD, FACTORY };
