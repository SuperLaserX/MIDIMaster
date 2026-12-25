// Hammond XK-3c: every value of its setup memory, named and shown as on its display (OS 1.024, docs/devices/hammond-xk3c.md).
// Parameters are numbered as the OS does: group.index ("07.3" is group 7, value 3).
import { upTo, PRESET, CONTROL, KEYS, BANKS, WHEELS, TYPES } from './hammond-xk3c-memory.js';

// ------------------------------------------------------------------ where a value lies
/** Offsets of the groups in the editor's preset (preset, then lower and pedal part), cabinet and settings. */
const BASE = {
  '00': 0, '01': 0x1b, '02': 0x29, '03': 0x2f, '04': 0x41, '05': 0x53, '06': 0x65, '07': 0x6d, '08': 0x87, '09': 0x93, '0A': 0x9f,
  '0B': PRESET, '0C': PRESET + 0x0e, '0D': PRESET + 0x1a, '0E': PRESET + 0x2c, '0F': PRESET + 0x3e,
  11: 0x0a, 12: 0, 13: 4, 20: 0x72, 21: 0x76, 22: 0x84, 23: 0x86, '2A': CONTROL + 0x0c, '2B': CONTROL + 0x16,
};
const LOAD = 6; // the load switches of the twelve banks, nine each
const offsetOf = (id) => {
  const [g, i] = id.split('.'), n = Number(i);
  if (g === '21') return BASE[21] + (n < 7 ? n : n === 7 ? 8 : n + 2);
  if (g === '29') return CONTROL + (n < 2 ? 2 * n : n + 2);
  return BASE[g] + n;
};

// ------------------------------------------------------------------ the live message of a value: [area, group, index, form]
// form 1: the value; 0: value + 40h; 3: 14 bits
export const LIVE = new Map();
const live = (area, group, ids, first = 0) => ids.forEach((x, i) => { if (x) LIVE.set(x.replace('*', ''), [area, group, first + i, x.endsWith('*') ? 0 : 1]); });
const run = (g, list) => list.map((n) => `${g}.${n}`);
const range = (a, b) => upTo(b - a + 1).map((i) => a + i);
live(1, 1, run('00', range(18, 26)));
live(1, 2, run('0B', range(0, 8)));
live(1, 3, run('0C', [0, 1]));
live(1, 7, [...run('06', range(0, 6)), '0B.10', '0B.11', '0B.12*']);
live(1, 8, run('01', range(0, 12)));
live(1, 9, [...run('07', [0, 1, ...range(3, 22)]), '0B.9', '07.23', '07.24']);
live(1, 0x0a, run('08', range(0, 11)));
live(1, 0x10, run('09', range(0, 11)));
live(1, 0x20, run('00', range(0, 17)));
live(1, 0x22, run('0C', [2, 3, 4, 5, 6, 7, 10, 8, 9]));
live(1, 0x30, ['02.0', '02.1', '02.2*', '02.3', '02.4', '02.5']);
export const ZONES = ['03', '04', '05', '0D', '0E', '0F'];
ZONES.forEach((g, k) => live(1, 0x40 + k, [0, 4, 5, 6, 8, 9, 10, 13, 11, 12, '7*', 14, 15, 16, 2, 3].map((n) => `${g}.${n}`)));
live(3, 6, run('11', range(0, 16)));
live(0, 2, ['20.0', '21.0', '21.1', '21.2', '21.3', '21.4', '21.5', '21.6', '20.1', '20.2', '20.3', '21.10']);
LIVE.set('23.0', [0, 1, 2, 3]);
const LOAD_ORDER = [0, 1, 2, 4, 5, 6, 7, 3, 8];
for (let k = 0; k < BANKS; k++) LOAD_ORDER.forEach((n, i) => LIVE.set(`${0x14 + k}L.${n}`, [0, 0x60 + k, i, 1]));
/** The two data bytes of a value in its form. */
export const bytesFor = (form, v) => (form === 0 ? [v + 0x40, 0] : form === 3 ? [v >> 7, v & 127] : [v, 0]);

/** NRPN "group:index" (LSB, MSB) -> id: the same numbers as the live messages, but for two kinds of switches. */
export const NRPN = new Map([['9:2', '07.2'], ...ZONES.map((g, k) => [`${0x40 + k}:16`, `${g}.1`])]);
for (const [id, [area, group, index]] of LIVE) if (area !== 1 || group > 3) NRPN.set(`${group}:${group === 9 && index > 1 ? index + 1 : index}`, id);
NRPN.set('80:0', '13.0');

// ------------------------------------------------------------------ texts
const num = (a, b, f = String) => range(a, b).map((v) => [v, f(v)]);
const sign = (v) => (v > 0 ? `+${v}` : String(v));
const names = (list, from = 0) => list.map((t, i) => [i + from, t]);
const SW = [[0, 'Off'], [1, 'On']];
const NOTES = KEYS;
const noteText = (v) => { const o = Math.floor(v / 12) - 2; return `${o < 0 ? '-' : ''}${Math.abs(o)}${NOTES[v % 12]}`; }; // 36 is 1C, 21 is -1A
const notes = (a, b, extra = []) => [...num(a, b, noteText), ...extra];
const OCT = num(-2, 2, sign);
const CHANNEL = [...num(0, 15, (v) => String(v + 1)), [16, 'Off']];
const VELO = [[0, 'Off'], ...num(1, 4)];
const DECAY = (n) => [...num(0, n - 1, (v) => String(v + 1)), [n, 'C']];
const PANS = num(0, 127, (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : 'C'));
export const DRAWBAR_TYPES = ['BType1', 'BType2', 'Mellow', 'Brite', 'Saw'];
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
const KNOBS = names(['OFF', 'VOLUME', 'PAN', 'L&U ATK CLICK', 'L&U RLS CLICK', 'PED.ATTACK', 'PED.DECAY', 'PED.SUS LEN', 'BASS SLOW SPD', 'BASS FAST SPD', 'HORN SLOW SPD', 'HORN FAST SPD', 'VIB.TREMOLO', 'VIB.RATE', 'TONE CONTROL', 'BASS GAIN', 'MID GAIN', 'TREBLE GAIN', 'REV.DEPTH', 'REV.TIME', 'TEMPO',
  ...range(2, 95).filter((n) => ![6, 7, 10, 11, 38, 64].includes(n)).map((n) => `CC#${String(n).padStart(2, '0')}`)]);
const BUTTONS = names(['OFF', 'EXT.SWITCH', 'LESLIE BRAKE', 'LESLIE ON', 'LESLIE FAST', 'VIB.LOWER', 'VIB.UPPER', 'STOP', 'CONTINUE', 'START']);
const FOOT = names(['OFF', 'LESLIE S/F ALT', 'LESLIE S/F MOM', 'LESLIE S/F TRI', 'DAMPER UPPER', 'DAMPER LOWER', 'DAMPER PEDAL', 'PRESET FWD', 'PRESET REV', 'SPRING', 'DELAY TIME']);
const TONE = num(0, 18, (v) => sign(v - 9));
const DELAYS = [4.7, 5.1, 5.6, 6.2, 6.7, 7.4, 8.1, 8.8, 9.4, 10.3, 11.2, 12.3, 13.5, 14.7, 16, 17.5, 18.7, 20.5, 22.5, 24.5, 27, 29.5, 31, 32, 35.5, 37.5, 41, 45, 49, 53.5, 59, 62.5, 68.5, 75, 82, 90, 98.5, 105, 120, 125, 140, 150, 165, 180, 195, 215, 235, 250, 275, 300, 330, 360, 395, 430, 470, 500, 550, 600, 655, 720, 790, 860, 940, 1000, 1100, 1200, 1300, 1400, 1500, 1700, 1800, 1900, 2000]
  .map((ms, i) => [i, `${ms < 100 ? ms.toFixed(1) : ms} ms`]);
const DB = (list) => names(['OFF', ...list]);

// ------------------------------------------------------------------ building
const signed = (o) => o.some(([v]) => v < 0);
/** [id, label, choices | [min, max], help, more fields] in a section and group. */
function row(section, group, [id, label, c, help, more = {}]) {
  const list = Array.isArray(c[0]), isSwitch = c === SW;
  return {
    key: id, id, label, section, group, offset: offsetOf(id), ...(help ? { help } : {}),
    ...(list ? { options: c, control: isSwitch ? 'switch' : 'list', ...(signed(c) ? { signed: true } : {}) } : { min: c[0], max: c[1] }), ...more,
  };
}
const rows = (section, group, list) => list.map((x) => row(section, group, x));
// (a drawbar as on the unit: devices/generic/drawbar.js; colour: where the footage does not give it)
const bar = (id, label, help, colour) => [id, label, [0, 8], help, { control: 'drawbar', ...(colour ? { bar: colour } : {}) }];

/** A key range: the OS refuses a low key above the high one. */
const lowHigh = (low, high, a, b, extra = []) => {
  const all = notes(a, b), top = [...all, ...extra], lo = offsetOf(low[0]), hi = offsetOf(high[0]);
  return [[...low, all, '', { dynamic: (d) => ({ options: all.filter(([v]) => v <= d[hi]) }) }], [...high, top, '', { dynamic: (d) => ({ options: top.filter(([v]) => v >= d[lo]) }) }]];
};
/** Wheel sets and cabinets are shown with the names read from the unit; namesOf(ctx) -> {wheels: [[...]], cabinets: [...]} | null. */
export let namesOf = () => null;
export const useNames = (f) => { namesOf = f; };
const named = (n, get) => ({ options: num(0, n - 1, (v) => String(v + 1)), dynamic: (_d, ctx) => { const list = get(namesOf(ctx) || {}); return { options: num(0, n - 1, (v) => `${v + 1}${list?.[v] ? ` ${list[v]}` : ''}`) }; } });
const REVERB = BASE['08'] + 5, reverbType = (d) => d[REVERB], isDelay = (d) => reverbType(d) >= 7;
/** The OS puts its own times in when the reverb type changes, and none where the type has no use for them. The editor's are kept. */
export function reverbTimes(d) {
  const t = reverbType(d), [time, feedback, delay] = [REVERB + 2, REVERB + 3, REVERB + 4];
  d[time] = t === 7 || t === 8 ? 0 : d[time] || 20;
  if (t < 7) { d[feedback] = 0; d[delay] = 0; } else if (!d[delay]) { d[delay] = 49; d[feedback] = 12; } else if (t > 7 && d[delay] > 71) d[delay] = 71;
  return d;
}

const zone = (g, k) => {
  const pedalOrLower = k > 2, lo = pedalOrLower ? 21 : 36, hi = pedalOrLower ? 108 : 96;
  return rows('zones', ZONE_NAMES[k], [
    [`${g}.1`, 'Zone', SW, 'Plays an instrument on MIDI OUT'],
    [`${g}.0`, 'Channel', CHANNEL],
    [`${g}.4`, 'Bank MSB', num(0, 127)], [`${g}.5`, 'Bank LSB', num(0, 127)],
    [`${g}.6`, 'Program change', num(0, 127, (v) => String(v + 1)), 'Sent to the instrument'],
    ...lowHigh([`${g}.2`, 'Low key'], [`${g}.3`, 'High key'], lo, hi, [[hi + 1, 'Off']]),
    [`${g}.7`, 'Octave', OCT], [`${g}.8`, 'Volume', [0, 127]], [`${g}.9`, 'Pan', PANS, '', { control: 'knob' }],
    [`${g}.10`, 'Velocity', VELO, 'Off, or curve 1 to 4'],
    [`${g}.13`, 'Expression to', [[0, 'CC 7 Volume'], [1, 'CC 11 Expression']]], [`${g}.11`, 'Expression min.', [0, 63]], [`${g}.12`, 'Expression max.', [64, 127]],
    [`${g}.14`, 'Pitch bend', SW], [`${g}.15`, 'Modulation', SW],
    [`${g}.16`, 'Damper', names(['Off', 'Foot 1 tip', 'Foot 1 ring', 'Foot 2']), 'Which foot switch holds this zone (OF, 1T, 1R, 2)'],
  ]);
};
export const ZONE_NAMES = ['Upper zone 1', 'Upper zone 2', 'Upper zone 3', 'Lower zone 1', 'Lower zone 2', 'Pedal zone'];

export const SOUND_SECTIONS = [
  { key: 'drawbars', label: 'Drawbars' }, { key: 'perc', label: 'Percussion' }, { key: 'vibrato', label: 'Vibrato & Leslie' }, { key: 'drive', label: 'Overdrive' }, { key: 'eq', label: 'Equalizer & reverb' },
  { key: 'pedal', label: 'Pedal' }, { key: 'keys', label: 'Keyboard & bend' }, { key: 'extra', label: 'Extra voice' }, { key: 'zones', label: 'External zones' }, { key: 'panel', label: 'Knobs & buttons' },
];
export const SOUND_PARAMS = [
  ...rows('drawbars', 'Upper', FEET.map((f, i) => bar(`00.${18 + i}`, f))),
  ...rows('drawbars', 'Lower', FEET.map((f, i) => bar(`0B.${i}`, f))),
  ...rows('drawbars', 'Pedal', [bar('0C.0', "16'"), bar('0C.1', "8'", undefined, 'brown')]), // the two pedal drawbars are brown
  ...rows('drawbars', 'Tone wheels', [
    ['00.0', 'Type', names(DRAWBAR_TYPES), 'The kind of tone wheels, for the upper and lower drawbars', { relayout: true }],
    ...DRAWBAR_TYPES.map((t, k) => { const n = named(5, (x) => x.wheels?.[k]); return [`00.${13 + k}`, 'Wheel set', n.options, `The custom set for ${t}: Tone wheels page`, { dynamic: (d, ctx) => ({ ...n.dynamic(d, ctx), hidden: d[0] !== k }) }]; }),
    ['00.5', 'Fold back low', num(0, 12, (v) => noteText(v + 36)), 'Below this key the lowest wheels repeat'],
    ['00.6', 'Fold back high', num(43, 48, (v) => noteText(v + 36)), 'Above this key the highest wheels repeat'],
  ]),
  ...rows('drawbars', 'Key click', [['00.1', 'Attack', [0, 15]], ['00.2', 'Release', [0, 15]], ['00.9', 'Low pass', [0, 127], 'CLICK LPF: takes the edge off the click']]),

  ...rows('perc', 'Percussion', [['01.0', 'Second', SW, "4'"], ['01.1', 'Third', SW, "2 2/3'"], ['01.2', 'Fast decay', SW], ['01.3', 'Soft', SW]]),
  ...rows('perc', 'Level and decay', [
    ['01.5', 'Normal level', num(0, 15, (v) => String(v + 1)), '', { control: 'knob' }], ['01.4', 'Soft level', num(0, 15, (v) => String(v + 1)), '', { control: 'knob' }],
    ['01.7', 'Slow decay', DECAY(9), 'C: continuous'], ['01.6', 'Fast decay time', DECAY(9), 'C: continuous'],
  ]),
  ...rows('perc', 'Behaviour', [
    ['01.8', 'Touch', SW, 'On: only the first key after all are released has percussion'], ['01.9', 'Velocity', SW], ['01.10', 'Key track', SW, 'Softer towards high keys'],
    ['01.11', "Cancel 1' drawbar", SW, "The 1' drawbar is silent while percussion is on"], ['01.12', 'Drawbar level', names(['0 dB', '-3 dB', '-5 dB']), 'How far the drawbars drop while percussion is on'],
  ]),

  ...rows('vibrato', 'Vibrato & chorus', [
    ['07.2', 'Upper', SW], ['0B.9', 'Lower', SW], ['07.3', 'Mode', names(['V1', 'V2', 'V3', 'C1', 'C2', 'C3'])], ['07.4', 'Rate', names(['6.10 Hz', '6.50 Hz', '6.83 Hz', '7.00 Hz', '7.25 Hz'])],
    ['07.21', 'Tremolo', [0, 15], 'VIB.TREMOLO: how much the level moves too'], ['07.22', 'Chorus emphasis', [0, 9]],
  ]),
  ...rows('vibrato', 'Depths', [15, 16, 17, 18, 19, 20].map((n, i) => [`07.${n}`, ['V1', 'V2', 'V3', 'C1', 'C2', 'C3'][i], [0, 15]])),
  ...rows('vibrato', 'Leslie', [
    ['07.0', 'On', SW], ['07.1', 'Fast', SW], ['07.6', 'Brake', SW],
    (() => { const n = named(8, (x) => x.cabinets); return ['07.7', 'Cabinet', n.options, 'One of the eight on the Cabinet page', { dynamic: n.dynamic }]; })(),
    ['07.8', 'Mod. wheel', names(['Off', 'Speed', 'Fast']), 'What the modulation wheel does to the Leslie'],
  ]),

  ...rows('drive', 'Overdrive', [
    ['07.9', 'On', SW], ['07.5', 'Drive', [0, 63]], ['07.10', 'Tubes', names(['S-U7', 'S-X7', 'D-UX', 'D-XU']), 'S: one kind of tube, U7 or X7. D: both kinds'],
    ['07.12', 'Expression', names(['OD~EX', 'EX~OD']), 'Expression after the overdrive, or before it: then the pedal changes the drive'],
    ['07.11', 'Blend', [0, 63]], ['07.13', 'Crossover', names(['125 Hz', '200 Hz', '300 Hz', '400 Hz', '500 Hz', '800 Hz'])],
    ['07.23', 'U7 bias', num(0, 63, (v) => sign(v - 32)), '', { control: 'knob' }], ['07.24', 'X7 bias', num(0, 63, (v) => sign(v - 32)), '', { control: 'knob' }],
  ]),

  ...rows('eq', 'Equalizer', [
    ['08.0', 'Bass', TONE, '', { control: 'knob' }], ['08.1', 'Mid', TONE, '', { control: 'knob' }], ['08.3', 'Mid frequency', names(['480 Hz', '580 Hz', '700 Hz', '830 Hz', '1.0 kHz', '1.2 kHz', '1.4 kHz', '1.7 kHz', '2.0 kHz', '2.4 kHz', '2.9 kHz'])],
    ['08.2', 'Treble', TONE, '', { control: 'knob' }], ['08.11', 'Tone', TONE, 'The tone control of an old organ: one knob for dark to bright', { control: 'knob' }],
  ]),
  ...rows('eq', 'Reverb', [
    ['08.4', 'On', SW], ['08.5', 'Type', names(['Room 1', 'Room 2', 'Live', 'Hall 1', 'Hall 2', 'Church', 'Plate', 'Delay', 'Pan delay', 'Reverb + delay']), '', { relayout: true }], ['08.6', 'Depth', [0, 15]],
    ['08.7', 'Time', [0, 31], '', { dynamic: (d) => ({ hidden: [7, 8].includes(reverbType(d)) }) }],
    ['08.9', 'Delay time', DELAYS, '', { dynamic: (d) => ({ hidden: !isDelay(d), options: reverbType(d) > 7 ? DELAYS.slice(0, 72) : DELAYS }) }], ['08.8', 'Delay feedback', num(0, 31, (v) => `${Math.floor(v * 100 / 32)}%`), '', { control: 'knob', dynamic: (d) => ({ hidden: !isDelay(d) }) }],
    ['08.10', 'Leslie on reverb', SW, 'LESONREV: the reverb goes through the Leslie too'],
  ]),

  ...rows('pedal', 'Pedal sound', [
    ['0C.2', 'Drawbars', names(['Normal', 'Muted', 'Synth1', 'Synth2'])], ['0C.3', 'Attack', names(['Slow', 'No click', 'Soft click', 'Normal click', 'Max click'])],
    ['0C.8', 'Decay', DECAY(5), 'C: continuous'], ['0C.6', 'Sustain', SW], ['0C.7', 'Sustain length', num(0, 4, (v) => String(v + 1))], ['0C.9', 'Velocity', VELO], ['0C.10', 'Keys', names(['Mono', 'Poly'])],
  ]),

  ...rows('keys', 'Split and coupler', [
    ['06.0', 'Split', SW, 'The lower part plays left of the split point'], ['06.5', 'Split point', notes(36, 96), 'The highest key of the lower part'], ['06.6', 'Lower octave (split)', names(['+0', '+1'])],
    ['06.1', 'Pedal to lower', SW, 'The pedal part plays on the lower keys too'], ['06.4', 'Pedal to lower up to', notes(36, 96)],
  ]),
  ...rows('keys', 'Key ranges', [...lowHigh(['06.2', 'Upper low key'], ['06.3', 'Upper high key'], 36, 96), ...lowHigh(['0B.10', 'Lower low key'], ['0B.11', 'Lower high key'], 36, 96), ['0B.12', 'Lower octave', OCT]]),
  ...rows('keys', 'Pitch bend', [
    ['00.10', 'Wheel down', names(['Bend', 'Motor']), 'Motor: the tone wheel motor slows down, as when it is switched off'], ['00.11', 'Motor time', num(0, 49, (v) => `${((v + 1) / 10).toFixed(1)} s`), '', { control: 'knob' }], ['00.12', 'Motor stops the amplifier', SW],
    ['00.7', 'Manuals down', num(0, 24), 'Half tones'], ['00.8', 'Manuals up', num(0, 12), 'Half tones'], ['0C.4', 'Pedal down', num(0, 24), 'Half tones'], ['0C.5', 'Pedal up', num(0, 12), 'Half tones'],
  ]),

  ...rows('extra', 'Extra voice', [
    ['02.0', 'On', SW], ['02.1', 'Voice', names(['E.Pf 60s', 'E.Pf 70s', 'E.Pf 80s', 'Clavi.1', 'Clavi.2', 'Vibes', 'Saw Lead', 'Funny Ld'])], ['02.2', 'Octave', OCT],
    ['02.3', 'Volume', [0, 127]], ['02.4', 'Velocity', VELO], ['02.5', 'Modulation', SW],
  ]),
  ...ZONES.flatMap(zone),
  ...rows('panel', 'Assignable knobs', ['Upper 1', 'Upper 2', 'Upper 3', 'Lower 1', 'Lower 2', 'Pedal'].map((t, i) => [`09.${i}`, t, KNOBS])),
  ...rows('panel', 'Assignable buttons', ['Upper 1', 'Upper 2', 'Upper 3', 'Lower 1', 'Lower 2', 'Pedal'].map((t, i) => [`09.${6 + i}`, `${t} button`, BUTTONS])),
];
/** Values of a preset the unit never shows: kept as read. 07.14 goes with the tube type, the others have no reader in the OS. */
export const SOUND_HIDDEN = ['00.3', '00.4', '01.13', '06.7', '07.14', '07.25', '0B.13', '0C.11', ...ZONES.map((g) => `${g}.17`)];

export const CABINET_PARAMS = [
  ...rows(undefined, 'Cabinet', [['11.16', 'Speaker', names(['Rotary, small', 'Rotary, large', 'Stationary'])], ['11.15', 'Amplifier', names(['Solid state', 'Tube'])], ['11.14', 'Character', names(['Flat', 'Mid', 'Deep'])]]),
  ...rows(undefined, 'Microphones', [['11.12', 'Angle', num(0, 6, (v) => `${v * 30}\u00b0`)], ['11.13', 'Distance', num(0, 8, (v) => `${(0.3 * (v + 1)).toFixed(1)} m`)]]),
  ...[['Horn', [0, 2, 10, 4, 6, 8], 0.2], ['Bass', [1, 3, 11, 5, 7, 9], 0.5]].flatMap(([t, n, step]) => { const secs = num(0, 24, (v) => `${((v + 1) * step).toFixed(1)} s`), k = { control: 'knob' };
    return rows(undefined, t, [
      [`11.${n[0]}`, `${t} slow speed`, num(0, 99, (v) => (v ? `${21 + 3 * v} rpm` : 'stopped')), '', k], [`11.${n[1]}`, `${t} fast speed`, num(0, 27, (v) => (v ? `${372 + 3 * v} rpm` : 'stopped')), '', k],
      [`11.${n[2]}`, `${t} level`, num(0, 12, (v) => `${v - 12} dB`), '', k], [`11.${n[3]}`, `${t} rise time`, secs, 'Slow to fast', k], [`11.${n[4]}`, `${t} fall time`, secs, 'Fast to slow', k], [`11.${n[5]}`, `${t} brake time`, secs, 'Until it stands still', k],
    ]); }),
];

const CH = (id, label, help) => [id, label, CHANNEL, help];
const RO = { readOnly: true };
export const LOAD_LABELS = ['Drawbar registration', 'Internal zones', 'External zones', 'Extra voice', 'Equalizer & reverb', 'Vibrato & overdrive', 'Drawbar parameters', 'Percussion', 'Knobs & buttons'];
export const SETTINGS_SECTIONS = [
  { key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' }, { key: 'pedal', label: 'Pedal' },
  { key: 'midi', label: 'MIDI' }, { key: 'control', label: 'Pedals & controls' }, { key: 'load', label: 'Preset loading' }, { key: 'system', label: 'System' },
];
export const SETTINGS_PARAMS = [
  ...[['upper', 0, 'Upper'], ['lower', 1, 'Lower'], ['pedal', 2, 'Pedal']].map(([s, n, t]) => row(s, `${t} part`, CH(`2B.${n}`, 'Channel', n ? 'Off: this part is not played over MIDI' : 'Also takes program changes and NRPN. Off: neither'))),
  ...rows('midi', 'What it sends and takes', [
    ['2A.2', 'Local control', SW], ['2A.3', 'NRPN', SW, 'Panel changes as NRPN, both ways'], ['2A.5', 'Program change', SW, 'Presets, both ways'], ['2A.6', 'Registration', SW, 'Drawbars, both ways'], ['2A.7', 'Wheels', SW, 'Pitch bend and modulation'],
    ['2A.8', 'Leslie messages', names(['XK', '21']), 'The form an external Leslie takes'],
  ]),
  ...rows('midi', 'Set on the unit', [
    ['2A.1', 'MIDI IN', names(['Lower / Pedal', 'IN 1 / IN 2']), 'What the second MIDI IN is for', RO], ['2A.4', 'Receive dump', SW, 'Must be on for storing', RO], ['2B.3', 'Device ID', num(0, 31, (v) => String(v + 1)), '', RO],
  ]),
  ...rows('control', 'Expression', [
    ['20.0', 'Source', names(['Pedal 1, normal', 'Pedal 1, reversed', 'EXP-100', 'MIDI IN'])], ['20.1', 'Minimum level', DB(['-40 dB', '-35 dB', '-30 dB', '-25 dB', '-20 dB', '-15 dB', '-10 dB', '-5 dB', '0 dB'])],
    ['20.2', 'Low limit', DB(['-40 dB', '-35 dB', '-30 dB', '-25 dB', '-20 dB', '-15 dB', '-10 dB', '-5 dB']), 'How far the bass drops at the minimum'], ['20.3', 'High limit', DB(['-40 dB', '-35 dB', '-30 dB', '-25 dB', '-20 dB', '-15 dB', '-10 dB', '-5 dB']), 'How far the treble drops at the minimum'],
    ['29.4', 'Pedal gain', num(0, 6, (v) => `${70 + 10 * v}%`)], ['29.7', 'Pedal curve', num(0, 2, (v) => String(v + 1))],
  ]),
  ...rows('control', 'Foot switches', [['21.0', 'Foot switch 1', names(['Pedal', 'CU-1']), 'CU-1: the half-moon switch'], ['21.1', 'Foot 1, tip', FOOT], ['21.2', 'Foot 1, ring', FOOT], ['21.3', 'Foot 2', FOOT]]),
  ...rows('control', 'Panel', [
    ['21.4', 'Tone knob', names(['Bass', 'Mid', 'Treble', 'Tone'])], ['21.5', 'Drawbars', names(['Upper / Lower', 'Upper A# / B']), 'What the two groups of drawbars set'],
    ['21.6', 'User button', names(['Pedal sustain', 'Lower octave', 'Leslie brake', 'Leslie on', 'Leslie fast', 'Vibrato upper', 'Vibrato lower', 'Leslie on reverb']), '', { dynamic: (d) => (d[offsetOf('21.6')] === 8 ? { options: [[8, 'Leslie on reverb']], readOnly: false } : {}) }],
    ['21.10', 'Extra voice plays on', names(['Upper', 'Lower'])], ['22.0', 'Shortcut time', names(['0 s', '1 s', '2 s', 'Off']), 'How long to hold a button for its menu page'], ['22.1', 'Menu closes after', names(['4 s', '8 s', '16 s', 'Never'])],
  ]),
  ...rows('load', 'Lower and pedal', [['13.0', 'Follow the upper preset', SW, 'UP LINK-L/P: the lower and pedal parts change with the preset']]),
  ...upTo(BANKS).flatMap((k) => LOAD_LABELS.map((label, n) => ({ key: `${0x14 + k}L.${n}`, id: `${0x14 + k}L.${n}`, label, section: 'load', group: `Bank ${KEYS[k]}`, offset: LOAD + 9 * k + n, options: SW, control: 'switch' }))),
  { key: '23.0', id: '23.0', label: 'Master tune', section: 'system', group: 'Sound', offset: BASE[23], size: 2, min: 430, max: 450, format: (v) => `A = ${v} Hz` },
  ...rows('system', 'Sound', [['29.3', 'Noise gate', names(['Threshold 1', 'Threshold 2', 'Open'])], ['29.2', 'External Leslie channels', names(['1', '2 or 3'])], ['29.6', 'Key manual', names(['Single', 'Double'])]]),
];
/** Settings kept as read: numbers of the current preset, last page shown, the pedal calibration, the panel lock, and values without a reader. */
export const SETTINGS_HIDDEN = ['12.0', '12.1', '12.2', '12.3', '13.1', '21.7', '21.8', '21.9', '29.0', '29.1', '29.5', '29.8', '2A.0', '2A.9'];

// ------------------------------------------------------------------ custom tone wheels: [type, name x10, level x96, high pass x96, low pass x96, resonance x96]
export const WHEEL_VALUES = [
  { key: 'level', label: 'Level', group: 1, form: 19, at: 11, min: -20, max: 2, signed: true, format: (v) => `${sign(v)} dB` },
  { key: 'hpf', label: 'High pass', group: 2, form: 1, at: 11 + WHEELS, min: 0, max: 127 },
  { key: 'lpf', label: 'Low pass', group: 3, form: 1, at: 11 + 2 * WHEELS, min: 0, max: 127 },
  { key: 'res', label: 'Resonance', group: 4, form: 26, at: 11 + 3 * WHEELS, min: -100, max: 100, signed: true, format: sign },
];
const wheelName = (i) => noteText(i + 36);
const octaveOf = (i) => `Wheels ${12 * i + 1}-${12 * i + 12}`;
export const WHEEL_PARAMS = WHEEL_VALUES.flatMap((w) => upTo(WHEELS).map((i) => ({
  key: `${w.key}${i}`, label: `${i + 1} ${wheelName(i)}`, section: w.key, group: octaveOf(Math.floor(i / 12)), offset: w.at + i, min: w.min, max: w.max, control: 'fader', wheel: [w, i],
  ...(w.signed ? { signed: true } : {}), ...(w.format ? { format: w.format } : {}),
})));
export const WHEEL_SECTIONS = WHEEL_VALUES.map(({ key, label }) => ({ key, label }));
export const wheelBytes = ({ form }, v) => (form === 19 ? [v + 20, 0] : form === 26 ? [(v + 100) >> 4, (v + 100) & 15] : [v, 0]);
export const WHEEL_TYPES = names(DRAWBAR_TYPES).slice(0, TYPES);

export const groupsOf = (params) => [...new Set(params.map((p) => p.group))];
export { offsetOf };
