// Moog Sub Phatty: the words of a preset and of the settings, and the controllers. Read from its firmware 2.0.1 run in an
// emulator; names and value texts from Moog's own firmware 2.0 sheets (controllers, shift mode). The unit has no display.
// Every word and where it comes from: docs/devices/moog-sub-phatty.md.

import { named } from '../../core/model/memmap.js';
import { codebox, word, u16, put16, percent, curve, ms, readMs, hz, readHz, toControl, fromControl, TYPE, FULL } from './moog-codebox.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
export const PRESETS = 128;
const WORDS = 132, GLOBALS = 167, VERSION = 6, FIRST = 17; // parameter n is word 17 + n
const at = (id) => FIRST + id;

/** What the unit does with a preset of an older system when it takes or loads it. */
function migrate(d, version) {
  if (version >= VERSION) return d;
  const o = Uint8Array.from(d);
  const g = (i) => u16(o, i), p = (i, v) => put16(o, i, v);
  if (version < 2) { p(0x2e, 0); p(0x62, 1); p(0x68, 3); p(0x6d, 3); p(0x6e, 0); p(0x6f, 0); }
  if (version < 3) p(0x50, 2);
  if (version < 4) {
    const K = Math.fround(0.44441699981689453), T = 0.0005621888558380306;
    for (const i of [0x6b, 0x66]) p(i, Math.floor(g(i) * K));
    // the delay and hold times moved to another curve: the same time on the new one
    for (const i of [0x52, 0x53, 0x54, 0x55]) p(i, Math.max(0, Math.floor(Math.log((Math.exp(g(i) * 0.0009838305413722992) + 925) / 1000) / T)));
    p(0x2b, 3); p(0x72, g(0x71) ? 1 : 0);
  }
  for (const i of [0x51, 0x1a, 0x1b, 0x1c, 0x1d]) p(i, Math.floor(Math.log((g(i) * 10) / FULL + 1) / 0.00014636485138908029));
  p(WORDS - 2, VERSION);
  return o;
}
export const box = codebox({ model: 0x06, words: WORDS, globals: GLOBALS, version: VERSION, versionAt: WORDS - 2, presets: PRESETS, migrate });
export const { M, kindOf, decodePreset, decodeGlobal, decodeMap, decodeMany } = box;
export const PSIZE = box.bytes, GSIZE = box.gbytes;
export { TYPE };

// ------------------------------------------------------------------ names: 16 characters, seen in dumps only
export const NAME_LEN = 16;
export const presetName = (d) => range(NAME_LEN).map((i) => { const c = u16(d, 1 + i); return c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : c ? ' ' : ''; }).join('').trimEnd();
export function putName(d, text) {
  const o = Uint8Array.from(d), t = String(text ?? '');
  for (let i = 0; i < NAME_LEN; i++) { const c = t.charCodeAt(i); put16(o, 1 + i, c >= 0x20 && c < 0x7f ? c : i < t.length ? 0x20 : 0); }
  return o;
}

// ------------------------------------------------------------------ preset parameters
export const G = {
  osc1: 'Oscillator 1', osc2: 'Oscillator 2', mixer: 'Mixer', pitch: 'Pitch and glide', mod: 'Modulation', lfo: 'LFO', filter: 'Filter', fenv: 'Filter envelope', aenv: 'Amplifier envelope', out: 'Output and keyboard', rest: 'Reserved',
};
const ONOFF = [[0, 'Off'], [1, 'On']];
const FEET = ["16'", "8'", "4'", "2'"];
const list = (options) => ({ options: Array.isArray(options[0]) ? options : named(options), control: 'list' });
const row = (id, cc, group, label, spec) => [`p${id.toString(16).padStart(2, '0')}`, group, label, { ...word(at(id)), id, cc, ...spec }];
const knob = (id, cc, group, label, more = percent) => row(id, cc, group, label, { via: 'knob', wide14: cc < 32, control: 'knob', ...more });
const pick = (id, cc, group, label, options, via, more = {}) => row(id, cc, group, label, { via, max: options.length - 1, ...list(options), ...more });
const flag = (id, cc, group, label, help) => pick(id, cc, group, label, ONOFF, 64, help ? { help } : {});
const time = curve(1, 10000, ms, readMs);
const share = { format: (v) => `${((v * 200) / FULL).toFixed(1)} %`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round((x * FULL) / 200) : null; } };
const around = (span, unit, digits) => ({
  format: (v) => { const x = (v * 2 * span) / 16384 - span; return `${x > 0 ? '+' : ''}${x.toFixed(digits)} ${unit}`; },
  parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(FULL, Math.round(((x + span) * 16384) / (2 * span)))) : null; },
});
const wave = { ...percent, help: 'From triangle over sawtooth and square to a narrow pulse' };
const KEYS = 'Middle C = 100 %';
/** The LFO's clock divisions with MIDI sync, slowest first: MIDI clocks 384 to 1. */
export const DIVISIONS = ['4 whole', '3 whole', '2 whole', 'Whole + 1/2', 'Whole', '1/2 dotted', 'Whole triplet', '1/2', '1/4 dotted', '1/2 triplet', '1/4', '1/8 dotted', '1/4 triplet', '1/8', '1/16 dotted', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet', '1/64 triplet'];
export const divisionOf = (v) => Math.floor(((v >> 7) * 21) / 128);
const LFO_LOW = [0.01, 0.1, 1];
const val = (d, id) => u16(d, at(id));
const rate = (lo) => curve(lo, Math.exp(FULL * 0.00041973430779762566), hz, readHz);
const synced = {
  format: (v) => DIVISIONS[divisionOf(v)],
  parse: (t) => { const i = DIVISIONS.findIndex((n) => n.toLowerCase() === String(t).trim().toLowerCase()); return i < 0 ? null : Math.ceil((i * 128) / 21) << 7; },
};
const SOURCES = ['Triangle', 'Square', 'Saw', 'Ramp', 'S&H', 'Filter envelope'];
const GATES = ['Always on', 'Keys only', 'Gate input only', 'Keys + gate input'];
const semis = (n) => (n > 0 ? `+${n}` : String(n));

const env = (group, ccs, ids, x) => [
  knob(ids[0], ccs[0], group, 'Attack', time), knob(ids[1], ccs[1], group, 'Decay', time), knob(ids[2], ccs[2], group, 'Sustain'), knob(ids[3], ccs[3], group, 'Release', time),
  knob(x.delay[0], x.delay[1], group, 'Delay', time), knob(x.hold[0], x.hold[1], group, 'Hold', time),
  pick(x.speed[0], x.speed[1], group, 'Decay speed', ['Slow', 'Fast'], [0, 1], { get: (d) => (val(d, x.speed[0]) ? 1 : 0) }),
  knob(x.kb[0], x.kb[1], group, 'KB amount', { ...share, help: `Shorter times for higher keys. ${KEYS}` }),
  knob(x.level[0], x.level[1], group, 'Velocity to amount'), knob(x.time[0], x.time[1], group, 'Velocity to time'),
  pick(x.trig[0], x.trig[1], group, 'Trigger mode', ['Single', 'Multi'], 64), flag(x.reset[0], x.reset[1], group, 'Reset', 'Every note starts the envelope from zero'),
  flag(x.repeat[0], x.repeat[1], group, 'Repeat', 'The envelope loops while the key is held'), pick(x.gate[0], x.gate[1], group, 'Gate source', GATES, 32),
];

const ROWS = [
  pick(0x49, 74, G.osc1, 'Octave', FEET, [0, 32, 48, 64]), knob(0x0d, 9, G.osc1, 'Wave', wave), flag(0x12, 81, G.osc1, 'Gate reset', 'Both oscillators start their wave with each note'),
  pick(0x4a, 75, G.osc2, 'Octave', FEET, [0, 32, 48, 64]), knob(0x0e, 14, G.osc2, 'Wave', wave),
  knob(0x0f, 12, G.osc2, 'Frequency', { ...around(7, 'st', 2), dynamic: (d) => around(val(d, 0x11) ? 36 : 7, 'st', 2), help: 'Wider with hard sync' }), knob(0x10, 13, G.osc2, 'Beat frequency', around(3.5, 'Hz', 3)), flag(0x11, 77, G.osc2, 'Hard sync'),
  knob(0x09, 15, G.mixer, 'Oscillator 1'), knob(0x0c, 17, G.mixer, 'Sub oscillator'), knob(0x0a, 16, G.mixer, 'Oscillator 2'), knob(0x0b, 8, G.mixer, 'Noise'), knob(0x40, 116, G.mixer, 'External input'),
  flag(0x2a, 65, G.pitch, 'Glide'), knob(0x2c, 5, G.pitch, 'Glide rate'), pick(0x2d, 85, G.pitch, 'Glide type', [[0, 'LCR'], [1, 'LCT'], [2, 'EXP']], [0, 43, 86], { max: 2, help: 'Constant rate, constant time or exponential' }),
  flag(0x2b, 94, G.pitch, 'Glide legato', 'Only between overlapping notes'), flag(0x51, 73, G.pitch, 'Gated glide', 'Only while a key is held'),
  ...[[0x28, 107, 'Bend up', '+'], [0x29, 108, 'Bend down', '-']].map(([id, cc, label, sign]) => pick(id, cc, G.pitch, label, range(25).map((n) => [n, n ? `${sign}${n}` : '0']), 'raw')),
  pick(0x50, 119, G.pitch, 'Transpose', range(25).map((n) => [n, semis(n - 12)]), 'raw', { help: 'Semitones' }),
  pick(0x1d, 71, G.lfo, 'Source', SOURCES, 16),
  knob(0x1e, 3, G.lfo, 'LFO rate', { ...rate(0.1), dynamic: (d) => (val(d, 0x20) ? synced : rate(LFO_LOW[val(d, 0x4e)] ?? 0.1)) }),
  pick(0x4e, 76, G.lfo, 'LFO range', ['Low', 'Mid', 'High'], [0, 43, 86], { help: '0.01-10, 0.1-100 or 1-1000 Hz' }), flag(0x20, 102, G.lfo, 'MIDI sync', 'The LFO rate knob then picks a clock division'),
  flag(0x21, 93, G.lfo, 'Gate reset', 'The LFO starts again with each note'), knob(0x2f, 78, G.lfo, 'KB amount', { ...share, help: `Faster for higher keys. ${KEYS}` }),
  knob(0x26, 4, G.mod, 'Pitch amount'), knob(0x25, 2, G.mod, 'Filter amount'), knob(0x27, 20, G.mod, 'Wave amount'),
  pick(0x48, 72, G.mod, 'Wave destination', ['Osc 1', 'Osc 2', 'Both'], [0, 43, 86]), flag(0x45, 70, G.mod, 'Pitch osc 2 only'), knob(0x46, 1, G.mod, 'Mod wheel'),
  knob(0x13, 19, G.filter, 'Cutoff', { ...curve(20, 1024, hz, readHz), help: 'By the panel scale, 20 Hz to 20 kHz' }), knob(0x14, 21, G.filter, 'Resonance'), knob(0x17, 18, G.filter, 'Multidrive'),
  knob(0x15, 22, G.filter, 'EG amount', { ...around(5, '', 2), help: 'The panel scale, -5 to +5' }), knob(0x16, 27, G.filter, 'KB amount', { ...share, help: 'The filter follows the keys' }), pick(0x4b, 109, G.filter, 'Filter poles', ['1 (6 dB/oct)', '2 (12 dB/oct)', '3 (18 dB/oct)', '4 (24 dB/oct)'], 32),
  ...env(G.fenv, [23, 24, 25, 26], [0x05, 0x06, 0x07, 0x08], { delay: [0x43, 103], hold: [0x44, 105], speed: [0x60, 117], kb: [0x56, 79], level: [0x18, 110], time: [0x55, 86], trig: [0x5d, 114], reset: [0x31, 82], repeat: [0x54, 112], gate: [0x57, 90] }),
  ...env(G.aenv, [28, 29, 30, 31], [0x01, 0x02, 0x03, 0x04], { delay: [0x41, 104], hold: [0x42, 106], speed: [0x61, 118], kb: [0x5b, 80], level: [0x19, 92], time: [0x5a, 87], trig: [0x5e, 115], reset: [0x30, 83], repeat: [0x59, 113], gate: [0x5c, 91] }),
  knob(0x3e, 7, G.out, 'Output level'), flag(0x1b, 88, G.out, 'Release', 'Off: the sound ends with the key'), pick(0x3f, 89, G.out, 'KB octave', ['-2', '-1', '0', '+1', '+2'], 16),
  pick(0x1a, 111, G.out, 'Note priority', ['Low', 'High', 'Last note', 'Global'], 32),
  // kept by the unit itself, or read by no code of the firmware
  ['slot', G.rest, 'Preset number', { ...word(0, 0xffff), readOnly: true, hidden: true }],
  ['p1f', G.rest, 'Clock division, from the LFO rate', { ...word(at(0x1f), 0xffff), readOnly: true, hidden: true }],
  ...[0, 0x1c, 0x22, 0x23, 0x24, 0x2e, ...range(12).map((i) => 0x32 + i), 0x47, 0x4c, 0x4d, 0x4f, 0x52, 0x53, 0x58, 0x5f, ...range(15).map((i) => 0x62 + i)].map((id) => [`p${id.toString(16).padStart(2, '0')}`, G.rest, `Parameter ${id.toString(16).toUpperCase().padStart(2, '0')}`, { ...word(at(id), 0xffff), readOnly: true, hidden: true }]),
  ['ver', G.rest, 'Preset format', { ...word(WORDS - 2, 0xffff), readOnly: true, hidden: true }], ['sum', G.rest, 'Checksum', { ...word(WORDS - 1, 0xffff), readOnly: true, hidden: true }],
];
const SECTION = { [G.osc1]: 'sound', [G.osc2]: 'sound', [G.mixer]: 'sound', [G.pitch]: 'sound', [G.lfo]: 'mod', [G.mod]: 'mod', [G.filter]: 'filter', [G.fenv]: 'filter', [G.aenv]: 'amp', [G.out]: 'amp', [G.rest]: 'amp' };
const build = (rows, sections) => rows.map(([key, group, label, spec]) => ({ key, group, label, ...(sections ? { section: sections[group] } : {}), ...spec }));
export const presetParams = build(ROWS, SECTION);
const live = presetParams.filter((p) => p.cc !== undefined);

/** The unit's own "Initialize preset". */
export function initPreset() {
  const d = new Uint8Array(PSIZE);
  for (const [i, v] of [[0x2c, 1], [0x26, 0x2000], [0x51, 0x2000], [0x29, 0x800], [0x2a, 0x1000], [0x31, 1], [0x21, 0x2000], [0x30, 9], [0x27, 0x1000], [0x3a, 2], [0x39, 2], [0x57, FULL], [0x4f, FULL], [0x3b, 1], [0x5c, 3], [0x5f, 1], [0x59, 2], [0x50, 2],
    [0x61, 12], [0x62, 1], [0x6d, 3], [0x68, 3], [0x2b, 3], [0x71, 1], [0x72, 1], [WORDS - 2, VERSION]]) put16(d, i, v);
  return putName(d, 'Init');
}

// ------------------------------------------------------------------ the controller map: one byte a parameter, FF = none
export const MSIZE = 0x62;
const NONE = 0xff;
/** Controllers a parameter can have: 6, 32-64 and 95-101 have fixed uses, 120-127 are channel messages. */
const LOW = range(32).filter((n) => n !== 6), HIGH = [...range(30).map((i) => 65 + i), ...range(18).map((i) => 102 + i)];
export const MAPPABLE = [...LOW, ...HIGH];
/** The firmware takes a knob of 14 bits only below 32 and a switch only above 64: with others it stores a wrong value. */
const usable = (p) => (p.via !== 'knob' ? HIGH : p.wide14 ? LOW : MAPPABLE);
const numbers = new Map([LOW, HIGH, MAPPABLE].map((l) => [l, [[NONE, 'None'], ...l.map((n) => [n, String(n)])]]));
// the legato pedal is no preset value (its word is never read): it has a controller only
const mapped = [...live, { id: 0x4f, cc: 68, group: G.out, label: 'Legato pedal', via: 64 }];
export function initMap() { const d = new Uint8Array(MSIZE).fill(NONE); for (const p of mapped) d[p.id] = p.cc; return d; }
export const mapFrom = (pairs) => { const d = new Uint8Array(MSIZE).fill(NONE); for (const [cc, id] of pairs) if (id > 0 && id < MSIZE) d[id] = cc; return d; };
export const mapPairs = (d) => mapped.filter((p) => d[p.id] !== NONE).map((p) => [d[p.id], p.id]);
/** Every controller nobody uses, taken off what it moved before (parameter 0). */
export const mapFree = (d) => MAPPABLE.filter((cc) => !d.includes(cc)).map((cc) => [cc, 0]);
export const mapAll = (d) => M.map([...mapFree(d), ...mapPairs(d)]);
export const mapParams = [
  ...mapped.map((p) => ({
    key: `m${p.id.toString(16)}`, id: p.id, group: p.group, label: p.label, offset: p.id, options: numbers.get(usable(p)), control: 'list',
    // a controller moves one parameter: whoever had it loses it, as on the unit
    get: (d) => d[p.id], set: (d, v) => { if (v !== NONE) for (let i = 0; i < MSIZE; i++) if (d[i] === v) d[i] = NONE; d[p.id] = v; },
  })),
  ...range(MSIZE).filter((id) => !mapped.some((p) => p.id === id)).map((id) => ({ key: `m${id.toString(16)}`, group: G.rest, label: `Parameter ${id.toString(16)}`, offset: id, readOnly: true, hidden: true })),
];

// ------------------------------------------------------------------ live edits
/** The controller messages that bring parameter p to its value in d; null when only the whole panel can. */
export function controlOf(p, d, map, channel) {
  const cc = map ? map[p.id] : p.cc;
  return p.via === undefined || !usable(p).includes(cc) ? null : toControl(p, p.get(d), cc, channel);
}
/** The preset after a controller; null when it moves nothing. */
export function withControl(d, map, cc, v) {
  for (const p of live) {
    const own = map ? map[p.id] : p.cc;
    const x = usable(p).includes(own) ? fromControl(p, p.get(d), own, cc, v) : null;
    if (x !== null) { const o = Uint8Array.from(d); p.set(o, x); return o; }
  }
  return null;
}

// ------------------------------------------------------------------ settings
const PORTS = ['Off', 'DIN', 'USB', 'Both'];
const g16 = (key, i, id, group, label, options, more = {}) => [key, group, label, { ...word(i, options.length - 1), id, ...list(options), ...more }];
const CH = range(16).map((i) => String(i + 1));
const S = { midi: 'MIDI', filter: 'MIDI out', keys: 'Keyboard and panel', load: 'Loading a preset' };
const G_ROWS = [
  g16('chin', 5, 3, S.midi, 'MIDI in channel', CH), g16('chout', 6, 4, S.midi, 'MIDI out channel', CH), g16('insel', 19, 16, S.midi, 'MIDI input', PORTS, { help: 'Without the port the editor is on, its knobs and Play do nothing' }), g16('outsel', 20, 17, S.midi, 'MIDI output', PORTS, { help: 'Where the unit\'s knobs and keys go; dumps are always answered' }),
  ['pc', S.midi, 'Program change', { ...word(17, 3), ...list(['Off', 'Receive', 'Send', 'Receive and send']), readOnly: true, help: 'Not settable over MIDI. The unit\'s Initialize globals brings both back' }], g16('dev', 14, 11, S.midi, 'Device ID', range(16).map(String), { help: 'For MIDI master tuning messages only' }),
  g16('merged', 22, 19, S.filter, 'Merge DIN input', PORTS, { help: 'Where messages from the DIN input go' }), g16('mergeu', 21, 18, S.filter, 'Merge USB input', PORTS, { help: 'Where messages from the USB input go' }),
  g16('bits14', 18, 15, S.filter, '14-bit controllers', ['Off', 'On', 'Filter and frequency only'], { command: 0x1c }), g16('outf', 1, 0, S.filter, 'MIDI out filter', ['Off', 'No volume', 'Keys and wheels only', 'Keys only']),
  g16('local', 166, 26, S.keys, 'Local control', ONOFF), g16('prio', 7, 5, S.keys, 'Note priority', ['Low', 'High', 'Last note'], { help: 'For presets set to Global' }), g16('knob', 3, 2, S.keys, 'Knob mode', ['Snap', 'Pass-thru', 'Relative'], { help: 'What a knob does when it stands elsewhere than the stored value' }),
  ['at', S.keys, 'Aftertouch to cutoff', { ...word(163, 127), id: 24, control: 'knob', format: (v) => (v ? String(v) : 'Off'), help: '127 is the widest' }],
  g16('store', 27, 21, S.keys, 'Store by holding buttons', ONOFF, { help: 'Hold a bank button, then a patch button, to store' }),
  ['tune', S.keys, 'Tuning scale', { ...word(160, 31), id: 22, ...list([[0, '0 Equal temperament'], ...range(31).map((i) => [i + 1, String(i + 1)])]) }],
  g16('uvol', 9, 6, S.load, 'Use preset volume', ONOFF), g16('uwheel', 26, 20, S.load, 'Use preset mod wheel', ONOFF), g16('uoct', 15, 12, S.load, 'Use preset KB octave', ONOFF),
  // trimmed at the factory, or kept by the unit itself
  ...[[0, 'Settings mark'], [2, 'Trim: output level'], [4, 'Current preset'], [8, 'Word 8'], [10, 'Trim: oscillator 1 wave'], [11, 'Trim: oscillator 2 wave'], [12, 'Word 12'], [13, 'Word 13'], [16, 'Word 16'], [23, 'Word 23'], [24, 'Word 24'], [25, 'Word 25'], ...range(132).map((i) => [28 + i, `Panel word ${i}`]),
    [161, 'Word 161'], [162, 'Word 162'], [164, 'Smooth cutoff controller'], [165, 'Fine tune']].map(([i, label]) => [`g${i}`, G.rest, label, { ...word(i, 0xffff), readOnly: true, hidden: true }]),
];
export const globalParams = build(G_ROWS);
/** The settings of a unit after its own "Initialize globals". */
export function initGlobal() {
  const d = new Uint8Array(GSIZE);
  for (const [i, v] of [[0, 0xb420], [2, 6250], [3, 2], [7, 2], [8, 0x2000], [9, 1], [10, 13391], [11, 13391], [12, 3], [14, 1], [15, 1], [17, 3], [19, 3], [20, 3], [26, 1], [27, 1], [161, 1], [163, 32], [164, 1], [165, 0x2000], [166, 1]]) put16(d, i, v);
  const p = initPreset();
  d.set(p, 56);
  return d;
}
const settable = globalParams.filter((p) => p.id !== undefined);
/** A tuning scale chosen as the unit's own shift mode does: kept in the settings, and loaded (RPN 3). */
const loadTuning = (v, channel) => [[0xb0 | channel, 101, 0], [0xb0 | channel, 100, 3], [0xb0 | channel, 6, 0], [0xb0 | channel, 38, v]];
/** One setting as the unit takes it at once and stores it. */
export const settingOf = (p, d, channel) => (p.id === undefined ? null : [p.command ? M.command(p.command, p.get(d)) : M.set(p.id, p.get(d)), ...(p.key === 'tune' ? loadTuning(p.get(d), channel) : [])]);
/** All settings one by one, the channel last: the unit's own trim values stay out of it. */
export const settingsOf = (d, channel) => [...settable].sort((a, b) => (a.key === 'chin') - (b.key === 'chin')).flatMap((p) => settingOf(p, d, channel));
