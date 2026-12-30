// Hammond organs of the XK-1c / SK family: every value of their memory, named and shown as on the display. Each unit gives the
// places and the live messages of its values and what it has (F). A value has the same number on every unit: "group.index" as
// the OS of the XK-1c numbers it, and numbers of our own for what that one lacks (docs/devices/hammond-xk1c.md, hammond-sk.md).
import { upTo } from './hammond-packets.js';

export const WHEELS = 96, PIPES = 20;
export const range = (a, b) => upTo(b - a + 1).map((i) => a + i);
export const ZONES = ['04', '05', '06'];
/** The OS takes the master tune from no message but its packet. */
export const TUNE = '12.0';
/** The two data bytes of a value in its form: 1 the value, 0 the value + 40h. */
export const bytesFor = (form, v) => [form === 0 ? v + 0x40 : v];

// ------------------------------------------------------------------ texts
export const num = (a, b, f = String) => range(a, b).map((v) => [v, f(v)]);
export const sign = (v) => (v > 0 ? `+${v}` : String(v));
export const names = (list, from = 0) => list.map((t, i) => [i + from, t]);
export const SW = names(['Off', 'On']);
export const noteText = (v) => `${Math.floor(v / 12) - 2}${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}`; // 36 is 1C
export const notes = (a, b, extra = []) => [...num(a, b, noteText), ...extra];
export const OCT = num(-2, 2, sign), CHANNEL = num(0, 15, (v) => String(v + 1)), PART_CHANNEL = [...CHANNEL, [16, 'Off']];
const VELO = [[0, 'Off'], ...num(1, 4)];
const DECAY = (n) => [...num(0, n - 1, (v) => String(v + 1)), [n, 'C']];
const PANS = num(0, 127, (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : 'C'));
export const ORGANS = ['B-Type1', 'B-Type2', 'Mellow', 'Vx.', 'Farf.', 'Pipe'];
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
const STOPS = { upper: ["Bourdon 16'", "Open Diapason 8'", "Gedeckt 8'", 'Viole Celeste II', "Octave 4'", "Flute Dolce 4'", "Flute 2'", 'Mixture III', "Hautbois 8'"], lower: ["Principal 16'", "Principal 8'", "Melodia 8'", "Rohr Flute 8'", "Prestant 4'", "Flute 4'", "Super Octave 2'", 'Mixture IV', "Trompette 8'"], pedal: ["Sub Bass 16' + Gedeckt 8'", "Principal Chorus 4' + Mixture IV"] };
export const TONE = num(0, 18, (v) => sign(v - 9));
const BASS_HZ = names([20, 24, 31, 40, 50, 63, 80, 100, 125, 160, 200].map((v) => `${v} Hz`)), MID_HZ = names(['250 Hz', '315 Hz', '400 Hz', '500 Hz', '630 Hz', '800 Hz', '1.0 kHz', '1.2 kHz', '1.6 kHz', '2.0 kHz', '2.5 kHz', '3.1 kHz']), TREBLE_HZ = names(['4.0 kHz', '5.0 kHz', '6.3 kHz', '8.0 kHz']);
const DELAYS = [4.7, 5.1, 5.6, 6.2, 6.7, 7.4, 8.1, 8.8, 9.4, 10.3, 11.2, 12.3, 13.5, 14.7, 16, 17.5, 18.7, 20.5, 22.5, 24.5, 27, 29.5, 31, 32, 35.5, 37.5, 41, 45, 49, 53.5, 59, 62.5, 68.5, 75, 82, 90, 98.5, 105, 120, 125, 140, 150, 165, 180, 195, 215, 235, 250, 275, 300, 330, 360, 395, 430, 470, 500, 550, 600, 655, 720, 790, 860, 940, 1000, 1100, 1200, 1300, 1400, 1500, 1700, 1800, 1900, 2000]
  .map((ms, i) => [i, `${ms < 100 ? ms.toFixed(1) : ms} ms`]);
const ECHO = [10, 10.3, 10.5, 10.8, 11.1, 11.4, 11.7, 12, 12.3, 12.7, 13, 13.4, 13.8, 14.2, 14.7, 15.1, 15.6, 16, 16.5, 17.1, 17.6, 18.2, 18.8, 19.3, 20, 20.7, 21.3, 22, 22.8, 23.6, 24.4, 25.2, 26.1, 27, 27.9, 28.9, 29.9, 31, 32.1, 33.3, 34.5, 35.8, 37, 38.4, 39.8, 41.3, 42.8, 44.4, 46.1, 47.8, 49.6, 51.4, 53.4, 55.4, 57.5, 59.7, 62, 64.4, 66.8, 69.4, 72.1, 74.9, 77.8, 80.8, 83.9, 87.2, 90.6, 94.2, 97.8, 102, 106, 110, 114, 119, 123, 128, 133, 139, 144, 150, 156, 162, 168, 175, 182, 189, 197, 205, 213, 222, 231, 240, 249, 259, 270, 281, 292, 304, 316, 329, 342, 356, 370, 385, 401, 417, 434, 451, 470, 489, 508, 529, 551, 573, 596, 620, 645, 672, 699, 727, 757, 787, 819, 853, 887, 923, 961, 1000]
  .map((ms, i) => [i, `${ms < 100 ? ms.toFixed(1) : ms} ms`]);
/** The 128 frequencies of the coloration equalizer. */
export const GEQ_HZ = [...range(0, 20).map((i) => 5 * i), ...range(11, 40).map((i) => 10 * i), ...range(21, 35).map((i) => 20 * i), ...range(15, 20).map((i) => 50 * i), ...range(11, 50).map((i) => 100 * i), ...range(26, 40).map((i) => 200 * i), 8000].slice(0, 128);
const LIMIT = names(['Off', '-40 dB', '-35 dB', '-30 dB', '-25 dB', '-20 dB', '-15 dB', '-10 dB', '-5 dB']);

export const EFFECTS = ['Tremolo', 'Auto pan', 'Wah-wah', 'Ring modulator', 'Phaser', 'Flanger', 'Chorus', 'Delay'];
export const groupsOf = (params) => [...new Set(params.map((p) => p.group))];

// ------------------------------------------------------------------ building
const signed = (o) => o.some(([v]) => v < 0), knob = { control: 'knob' };
/** Everything the pages show of one unit. */
export function organParams(F) {
  const { offsetOf, LIVE, NRPN: NUMBERS = new Map([...LIVE].map(([id, x]) => [id, x])) } = F, glideByte = LIVE.get('07.9')[2] === 0;
  /** [id, label, choices | [min, max], help, more fields] in a section and group. */
  function row(section, group, [id, label, c, help, more = {}]) {
    const list = Array.isArray(c[0]);
    return { key: id, id, label, section, group, offset: offsetOf(id), ...(help ? { help } : {}),
      ...(list ? { options: c, control: c === SW ? 'switch' : 'list', ...(signed(c) ? { signed: true } : {}) } : { min: c[0], max: c[1], ...(c[0] < 0 ? { signed: true } : {}) }), ...more };
  }
  const rows = (section, group, list) => list.map((x) => row(section, group, x));

  const ORGAN = offsetOf('00.3'), isPipe = (d) => d[ORGAN] === 5, isTonewheel = (d) => d[ORGAN] < 3;
  const bars = (id, first, feet, stops, colour) => feet.map((f, i) => [`${id}.${first + i}`, f, [0, 8], '', { control: 'drawbar', cc: { '00': 80, '01': 81, '02': 82 }[id], step: i, ...(colour ? { bar: colour } : {}), dynamic: (d) => (isPipe(d) && stops[i] ? { label: stops[i] } : {}) }]);

  /** A key range: the low key stays at or under the high one. */
  const lowHigh = (low, high, [a, b, extra = []]) => {
    const all = notes(a, b), top = [...all, ...extra], lo = offsetOf(low[0]), hi = offsetOf(high[0]);
    return [[...low, all, '', { dynamic: (d) => ({ options: all.filter(([v]) => v <= d[hi]) }) }], [...high, top, '', { dynamic: (d) => ({ options: top.filter(([v]) => v >= d[lo]) }) }]];
  };
  /** Names read from the unit: namesOf(ctx) -> {wheels: [[...]], cabinets: [...], patches: [...]} | null. */
  let namesOf = () => null;
  const useNames = (f) => { namesOf = f; };
  const named = (choices, get) => ({ options: choices, dynamic: (_d, ctx) => { const list = get(namesOf(ctx) || {}); return { options: choices.map(([v, t]) => [v, list?.[v] ? `${t} ${list[v]}` : t]) }; } });
  const CABINETS = named(names([...range(1, 8).map((i) => `U${i}`), ...range(1, 8).map((i) => `P${i}`)]), (x) => x.cabinets);

  // overdrive, multi effect (its eight values change their meaning with the type) and equalizer: for the organ, and for the extra voices
  const WAVE = names(['Triangle', 'Square', 'Saw', 'Sample & hold', 'Double square']);
  const [WAH, RING] = F.sources, V = [0, 127];
  function effectSet(g, section, eq, title) {
    const T = offsetOf(`${g}.5`), type = (d) => Math.min(7, d[T]), LFO_ONLY = (d) => ({ hidden: d[offsetOf(`${g}.7`)] !== F.lfo }), on = (t) => (title ? `${title} ${t[0].toLowerCase()}${t.slice(1)}` : t);
    const values = [ // [index, label, choices or range, help, more]
      [[6, 'Waveform', WAVE], [8, 'Rate', V], [9, 'Depth', V]],
      [[6, 'Waveform', WAVE], [8, 'Rate', V], [9, 'Depth', V]],
      [[7, 'Source', WAH], [9, 'Sensitivity', V], [10, 'Resonance', V], [11, 'Frequency', V], [6, 'Waveform', WAVE.slice(0, 4), '', LFO_ONLY], [8, 'Rate', V, '', LFO_ONLY]],
      [[7, 'Source', RING], [10, 'Frequency', V], [9, 'Mix', V, '0: only the organ. 127: only the effect'], [11, 'Depth', V], [6, 'Waveform', WAVE.slice(0, 4), '', LFO_ONLY], [8, 'Rate', V, '', LFO_ONLY]],
      [[8, 'Rate', V], [12, 'Depth', V], [11, 'Resonance', V], [10, 'Manual', V, 'The middle frequency'], [9, 'Mix', V], [13, 'High pass', V, 'Higher: only the treble gets the effect']],
      [[8, 'Rate', V], [12, 'Depth', V], [11, 'Resonance', V], [13, 'Delay', V], [9, 'Mix', V], [10, 'High pass', V, 'Higher: only the treble gets the effect']],
      [[8, 'Rate', V], [13, 'Depth', V], [12, 'Resonance', V], [11, 'Delay', V], [9, 'Mix', V], [10, 'High pass', V, 'Higher: only the treble gets the effect']],
      [[6, 'Type', names(['Mono', 'Right to left', 'Left to right'])], [8, 'Time', ECHO], [9, 'Feedback', V], [10, 'Mix', V, '64: as loud as the organ. 127: only the delay']],
    ];
    const own = values.flatMap((list, t) => list.map(([n, label, c, help, also]) => {
      const p = row(section, title ? `${title}: ${EFFECTS[t].toLowerCase()}` : EFFECTS[t], [`${g}.${n}`, label, c, help, Array.isArray(c[0]) ? {} : knob]);
      return { ...p, key: `${g}.${n}@${t}`, dynamic: (d) => (type(d) === t ? also?.(d) ?? {} : { hidden: true }) };
    }));
    return [
      ...rows(section, on('Overdrive'), [
        [`${g}.0`, 'On', SW], [`${g}.2`, 'Drive', V, '', knob], ...(F.odLevel ? [[`${g}.21`, 'Output level', V, '', knob]] : []), [`${g}.1`, 'Type', names(['Tube', 'Solid', 'Clip', 'E. piano amp'])],
        [`${g}.3`, 'Expression', names(['OD~EX', 'EX~OD', 'OD only', 'Input']), 'What the expression pedal changes: the volume after the overdrive, volume and drive, only the drive, or the level into the overdrive'],
      ]),
      ...rows(section, on('Multi effect'), [[`${g}.4`, 'On', SW], [`${g}.5`, 'Type', names(EFFECTS), '', { relayout: true }]]),
      ...own,
      ...rows(eq, on('Equalizer'), [
        ...(title ? [] : [[`${g}.20`, 'Tone', TONE, 'The tone control of an old organ: one knob for dark to bright', knob]]), [`${g}.14`, 'Bass', TONE, '', knob], [`${g}.15`, 'Mid', TONE, '', knob], [`${g}.16`, 'Treble', TONE, '', knob],
        [`${g}.17`, 'Bass frequency', BASS_HZ], [`${g}.18`, 'Mid frequency', MID_HZ], [`${g}.19`, 'Treble frequency', TREBLE_HZ],
      ]),
    ];
  }
  const FX = ['09', ...(F.voices.length ? ['19'] : [])];
  /** The type of a multi effect by its number: 09.5, 19.5. */
  const isType = (id) => FX.some((g) => id === `${g}.5`);
  /** The OS keeps the choices of an effect inside its type; only the organ and only a new type are looked at with an id. */
  function effectLimits(d, id = null) {
    for (const g of FX) {
      if (id && id !== `${g}.5`) continue;
      const t = Math.min(7, d[offsetOf(`${g}.5`)]), wave = offsetOf(`${g}.6`), source = offsetOf(`${g}.7`);
      d[wave] = Math.min(d[wave], [4, 4, 3, 3, 4, 4, 4, 2][t]);
      if (t === 2) d[source] = Math.min(d[source], WAH.length - 1);
    }
    return d;
  }

  const REVERB = offsetOf('0A.1'), isDelay = (d) => d[REVERB] >= 8, hasTail = (d) => d[REVERB] !== 8 && d[REVERB] !== 9;
  const zone = (g, k) => rows('zones', `External zone ${k + 1}`, [
    [`${g}.1`, 'Zone', SW, 'Plays an instrument on MIDI OUT'], [`${g}.0`, 'Channel', CHANNEL], [`${g}.2`, 'Played by', names(['Off', 'Upper', 'Lower', 'Pedal'])],
    [`${g}.5`, 'Bank MSB', num(0, 127)], [`${g}.6`, 'Bank LSB', num(0, 127)], [`${g}.7`, 'Program change', num(0, 127, (v) => String(v + 1)), 'Sent to the instrument'],
    ...lowHigh([`${g}.3`, 'Low key'], [`${g}.4`, 'High key'], F.zoneKeys),
    [`${g}.8`, 'Octave', OCT], [`${g}.9`, 'Volume', V], [`${g}.10`, 'Pan', PANS, '', knob], [`${g}.11`, 'Velocity', VELO, 'Off, or curve 1 to 4'],
    [`${g}.14`, 'Expression to', names(['CC 7 Volume', 'CC 11 Expression'])], [`${g}.12`, 'Expression min.', [0, 63]], [`${g}.13`, 'Expression max.', [64, 127]], [`${g}.15`, 'Damper', SW],
  ]);

  // extra voices: sampled sounds, chosen by group and number. The unit then sets some of the values around them itself
  const known = (g) => F.instruments[g]?.[1], INSTRUMENT = F.voices.map(([g]) => [`${g}.6`, `${g}.7`]);
  /** What the unit sets itself when an instrument is chosen: the type of the effect first, then what depends on it. */
  const broughtBy = ([group]) => { const g = group.split('.')[0], fx = FX[1]; return [`${fx}.5`, ...range(0, 21).map((i) => `${fx}.${i}`).filter((id) => id !== `${fx}.5` && LIVE.has(id)), `${g}.3`, `${g}.9`]; };
  const GROUPS = [...F.instruments.map(([t], i) => [i, t]), ...range(F.instruments.length, F.groups).map((v) => [v, `Library ${v - F.instruments.length + 2}`])];
  const instrumentsOf = (g) => (known(g) ? names(known(g)) : num(0, 99, (v) => `Sound ${v + 1}`));
  const instrumentName = (g, n) => known(g)?.[n] ?? `${GROUPS[g]?.[1] ?? 'Group ' + g} ${n + 1}`;
  function voiceRows([g, title, parts, volume], k) {
    const group = offsetOf(`${g}.6`), number = offsetOf(`${g}.7`);
    return rows('voice', title, [
      ...parts.map(([n, t, help]) => [`${g}.${n}`, t, SW, help]),
      [`${g}.6`, 'Group', GROUPS, 'Libraries: the sounds loaded into the unit', { relayout: true }],
      [`${g}.7`, 'Instrument', num(0, 99), 'The unit also sets octave, velocity, effects and equalizer to suit it', { dynamic: (d) => { const list = instrumentsOf(d[group]); return { options: list.some(([v]) => v === d[number]) ? list : [...list, [d[number], `Sound ${d[number] + 1}`]] }; } }],
      [`${g}.8`, ...volume], [`${g}.9`, 'Velocity', VELO, 'Off, or curve 1 to 4'], [`${g}.3`, 'Octave', OCT], ...lowHigh([`${g}.4`, 'Low key'], [`${g}.5`, 'High key'], F.keys),
      ...(k ? [] : [[`${g}.10`, F.voices.length > 1 ? 'Expression, both voices' : 'Expression', SW, 'Off: the expression pedal changes only the organ']]),
    ]);
  }

  const PATCH_SECTIONS = [
    { key: 'drawbars', label: 'Drawbars' }, { key: 'perc', label: 'Percussion' }, { key: 'vibrato', label: 'Vibrato & Leslie' }, { key: 'effects', label: 'Overdrive & effects' }, { key: 'eq', label: 'Equalizer & reverb' },
    { key: 'pedal', label: 'Pedal' }, ...(F.voices.length ? [{ key: 'voice', label: F.voices.length > 1 ? 'Extra voices' : 'Extra voice' }, { key: 'voicefx', label: 'Extra voice effects' }] : []), { key: 'keys', label: 'Keyboard & glide' }, { key: 'zones', label: 'External zones' },
  ];
  const tonewheel = { dynamic: (d) => ({ hidden: !isTonewheel(d) }) };
  const GLIDE_TIME = num(0, 49, (v) => `${((v + 1) / 10).toFixed(1)} s`);
  const PATCH_PARAMS = [
    ...rows('drawbars', 'Upper', bars('00', 12, FEET, STOPS.upper)), ...rows('drawbars', 'Lower', bars('01', 3, FEET, STOPS.lower)), ...rows('drawbars', 'Pedal', bars('02', 10, ["16'", "8'"], STOPS.pedal, 'brown')),
    ...rows('drawbars', 'Organ', [
      ['00.3', 'Type', names(ORGANS), 'B-Type and Mellow: tone wheels. Vx. and Farf.: transistor organs', { relayout: true }],
      ...[0, 1, 2].map((k) => { const n = named(num(0, 4, (v) => String(v + 1)), (x) => x.wheels?.[k]); return [`00.${9 + k}`, 'Wheel set', n.options, `The custom set for ${ORGANS[k]}: Tone wheels page`, { dynamic: (d, ctx) => ({ ...n.dynamic(d, ctx), hidden: d[ORGAN] !== k }) }]; }),
      ['00.6', 'Fold back low', num(0, 12, (v) => noteText(v + 36)), 'Below this key the lowest wheels repeat', tonewheel], ['00.7', 'Fold back high', num(43, 48, (v) => noteText(v + 48)), 'Above this key the highest wheels repeat', tonewheel],
      ...F.level,
    ]),
    ...rows('drawbars', 'Key click', [['00.4', 'Attack', [0, 15]], ['00.5', 'Release', [0, 15]], ['00.8', 'Low pass', V, 'Takes the edge off the click']]),

    ...rows('perc', 'Percussion', [['03.0', 'On', SW], ['03.1', 'Third', SW, "On: 2 2/3'. Off: 4'"], ['03.2', 'Fast decay', SW], ['03.3', 'Soft', SW]]),
    ...rows('perc', 'Level and decay', [['03.5', 'Normal level', num(0, 15, (v) => String(v + 1)), '', knob], ['03.4', 'Soft level', num(0, 15, (v) => String(v + 1)), '', knob], ['03.7', 'Slow decay', DECAY(9), 'C: continuous'], ['03.6', 'Fast decay time', DECAY(9), 'C: continuous']]),
    ...rows('perc', 'Behaviour', [
      ['03.8', 'Touch', SW, 'On: only the first key after all are released has percussion'], ['03.9', 'Velocity', SW], ['03.10', 'Key track', SW, 'Softer towards high keys'], ['03.11', "Cancel 1' drawbar", SW, "The 1' drawbar is silent while percussion is on"],
      ['03.12', 'Drawbar level', names(['0 dB', '-3 dB', '-5 dB']), 'How far the drawbars drop while percussion is on'],
    ]),

    ...rows('vibrato', 'Vibrato & chorus', [
      ['08.4', 'Upper', SW], ['08.5', 'Lower', SW], ['08.16', 'Pedal', SW, 'The pedal part goes along with the lower switch'], ['08.6', 'Mode', names(['V1', 'V2', 'V3', 'C1', 'C2', 'C3'])], ['08.7', 'Rate', names(['6.10 Hz', '6.50 Hz', '6.83 Hz', '7.00 Hz', '7.25 Hz'])],
      ['08.14', 'Tremolo', [0, 15], 'How much the level moves too'], ['08.15', 'Chorus emphasis', num(0, 9, (v) => `${v} dB`)], ['08.17', 'Chorus mix', num(0, 127, (v) => (v < 64 ? `Direct ${64 - v}` : v > 64 ? `Vibrato ${v - 64}` : 'Even')), '', knob],
    ]),
    ...rows('vibrato', 'Depths', range(8, 13).map((n, i) => [`08.${n}`, ['V1', 'V2', 'V3', 'C1', 'C2', 'C3'][i], [0, 15]])),
    ...rows('vibrato', 'Leslie', [['08.0', 'On', SW], ['08.1', 'Fast', SW], ['08.2', 'Stop', SW], ['08.3', 'Cabinet', CABINETS.options, 'U1-U8 are your own (Cabinet page), P1-P8 are fixed', { dynamic: CABINETS.dynamic }]]),

    ...effectSet('09', 'effects', 'eq'),
    ...rows('eq', 'Reverb', [
      ['0A.0', 'On', SW], ['0A.1', 'Type', names(['Room 1', 'Room 2', 'Live', 'Hall 1', 'Hall 2', 'Church', 'Plate', 'Spring', 'Delay', 'Pan delay', 'Reverb + delay']), '', { relayout: true }], ['0A.2', 'Depth', V, '', knob],
      ['0A.3', 'Time', V, '', { ...knob, dynamic: (d) => ({ hidden: !hasTail(d) }) }], ['0A.5', 'Delay time', DELAYS, '', { dynamic: (d) => ({ hidden: !isDelay(d) }) }], ['0A.4', 'Delay feedback', num(0, 31, (v) => `${Math.floor(v * 100 / 32)}%`), '', { ...knob, dynamic: (d) => ({ hidden: !isDelay(d) }) }],
      ...(F.full ? [['0A.6', 'Leslie on reverb', SW, 'On: the reverb goes through the Leslie']] : []),
    ]),

    ...rows('pedal', 'Pedal sound', [
      ['02.3', 'Drawbars', names(F.pedalSounds)], ['02.4', 'Attack', names(['Slow', 'No click', 'Soft click', 'Normal click', 'Max click'])], ['02.7', 'Decay', DECAY(5), 'C: continuous'], ['02.5', 'Sustain', SW], ['02.6', 'Sustain length', num(0, 4, (v) => String(v + 1))],
      ['02.8', 'Velocity', VELO], ['02.9', 'Keys', names(F.pedalModes)],
    ]),

    ...rows('keys', F.splitKeys === false ? 'Manual bass' : 'Split and manual bass', [
      ...(F.splitKeys === false ? [] : [['07.5', 'Split', SW, 'The lower part plays left of the split point'], ['07.6', 'Split point', notes(36, 96), 'The highest key of the lower part']]),
      ['07.0', 'Manual bass', SW, 'The pedal part plays on the keyboard'], ['07.1', 'Manual bass mode', names(['Lowest key', 'Chord', 'Poly'])], ['07.2', 'Manual bass up to', notes(36, 96)],
      ['07.3', 'Lower to pedal', SW], ['07.4', 'Lower to pedal up to', notes(36, 96)],
    ]),
    ...rows('keys', 'Octaves', F.splitKeys === false ? [['07.7', 'Upper', OCT], ['07.8', 'Lower', OCT], ['07.13', 'Lower 2', OCT, 'Kept in the patch; the sound uses Lower']]
      : [['07.7', 'Upper', OCT], ['07.8', 'Lower with split', OCT], ['07.13', 'Lower on a second keyboard', OCT], ['07.12', 'Upper 2', OCT, F.full ? 'Not on the display of the unit' : '']]),
    ...rows('keys', 'Key ranges', [
      ['00.0', 'Upper octave', OCT], ...lowHigh(['00.1', 'Upper low key'], ['00.2', 'Upper high key'], F.keys), ['01.0', 'Lower octave', OCT], ...lowHigh(['01.1', 'Lower low key'], ['01.2', 'Lower high key'], F.keys),
      ['02.0', 'Pedal octave', OCT], ...lowHigh(['02.1', 'Pedal low key'], ['02.2', 'Pedal high key'], F.pedalKeys),
    ]),
    ...rows('keys', 'Glide', [['07.9', 'Range', num(-24, 12, sign), 'Half tones'], ['07.10', F.glideBack ? 'Time down' : 'Time', GLIDE_TIME, '', knob], ...(F.glideBack ? [['07.14', 'Time back', GLIDE_TIME, '', knob], ['07.15', 'Organ', SW], ['07.16', 'Extra voice 1', SW], ['07.17', 'Extra voice 2', SW]] : []), ['07.11', 'Amplifier too', SW, 'The volume goes down as well, as when the motor is switched off']]),
    ...F.voices.flatMap(voiceRows), ...(F.voices.length ? effectSet('19', 'voicefx', 'voicefx', 'Extra voice') : []),
    ...ZONES.flatMap(zone),
  ];
  /** Values of a patch the unit never shows: kept as read. */
  const PATCH_HIDDEN = F.hidden.map(offsetOf).concat(F.size - 1);

  const RPM = (first) => num(0, first === 24 ? 99 : F.fast, (v) => (v ? `${first + 3 * (v - 1)} rpm` : 'stopped'));
  const geq = !F.full ? [] : range(0, 7).flatMap((k) => rows(undefined, 'Coloration equalizer', [
    [`1E.${29 + 2 * k}`, `Band ${k + 1} frequency`, num(0, 127, (v) => `${GEQ_HZ[v]} Hz`), '', knob], [`1E.${30 + 2 * k}`, `Band ${k + 1} gain`, num(0, 29, (v) => `${sign(v - 15)} dB`), '', knob]]));
  const CABINET_PARAMS = [
    ...rows(undefined, 'Cabinet', [['1E.16', 'Speaker', names(['Rotary, small', 'Rotary, large', 'Stationary'])], ['1E.15', 'Amplifier', names(['Solid state', 'Tube'])], ['1E.14', 'Horn character', names(['Flat', 'Mid', 'Deep'])], ...(F.full ? [['1E.17', 'Coloration', SW, 'The sound of the enclosure']] : [])]),
    ...rows(undefined, 'Microphones', [['1E.12', 'Angle', num(0, 6, (v) => `${v * 30}\u00b0`)], ['1E.13', 'Distance', num(0, 8, (v) => `${(0.3 * (v + 1)).toFixed(1)} m`)]]),
    ...[['Horn', 0, 0.2], ['Bass', 1, 0.5]].flatMap(([t, k, step]) => { const secs = num(0, 24, (v) => `${((v + 1) * step).toFixed(1)} s`);
      return rows(undefined, t, [
        [`1E.${k}`, `${t} slow speed`, RPM(24), '', knob], [`1E.${2 + k}`, `${t} fast speed`, RPM(375), '', knob], [`1E.${10 + k}`, `${t} level`, num(0, 12, (v) => `${v - 12} dB`), '', knob],
        [`1E.${4 + k}`, `${t} rise time`, secs, 'Slow to fast', knob], [`1E.${6 + k}`, `${t} fall time`, secs, 'Fast to slow', knob], [`1E.${8 + k}`, `${t} brake time`, secs, 'Until it stands still', knob],
      ]); }),
    ...(F.full ? [...rows(undefined, 'Tube amplifier', [['1E.18', 'Tube input', V], ['1E.19', 'Tube output', V], ['1E.20', 'Tube bias', V]].map((x) => [...x, '', knob])),
      ...rows(undefined, 'Coloration filters', [['1E.21', 'Comb filters', SW], ['1E.28', 'Equalizer', SW], ...[0, 1, 2].flatMap((k) => [[`1E.${22 + 2 * k}`, `Comb ${k + 1} mix`, [-64, 63], '', knob], [`1E.${23 + 2 * k}`, `Comb ${k + 1} length`, V, '', knob]]), ['1E.45', 'Equalizer level', V, '', knob]]),
      ...geq,] : []),
  ];

  const FAVORITE = named(num(0, F.favorites - 1, F.patchTag), (x) => x.patches);
  const CH = (id, label) => [id, label, PART_CHANNEL], RO = { readOnly: true }, S = F.settings;
  const FOOT = names(['Off', 'Leslie fast, alternate', 'Leslie fast, momentary', 'Leslie fast, three ways', 'Glide', 'Patch forward', 'Patch back', 'Favorite forward', 'Favorite back', 'Spring shock', 'Delay time', ...S.foot[0], ...range(36, 60).map((v) => `Bass ${noteText(v)}`), ...S.foot[1]]);
  const SETTINGS_SECTIONS = [{ key: 'main', label: 'Sound' }, { key: 'control', label: 'Pedals & panel' }, { key: 'load', label: 'Patch loading' }, ...(S.pipesAt ? [{ key: 'pipes', label: 'Pipes' }] : []), { key: 'midi', label: 'MIDI' }];
  const [EB, EM, ET, EBF, EMF, ETF] = S.masterEq;
  const SETTINGS_PARAMS = [
    { key: '12.0', id: '12.0', label: 'Master tune', section: 'main', group: 'Tuning', offset: offsetOf('12.0'), size: 2, min: 430, max: 450, format: (v) => `A = ${v} Hz` },
    ...(S.transpose ? rows('main', 'Tuning', [['12.1', 'Transpose', num(-6, 6, sign), 'Half tones']]) : []),
    ...rows('main', 'Master equalizer', [...(EB ? [[EB, 'Bass', TONE, '', knob], [EM, 'Mid', TONE, '', knob], [ET, 'Treble', TONE, '', knob]] : []), [EBF, 'Bass frequency', BASS_HZ], ...(EMF ? [[EMF, 'Mid frequency', MID_HZ]] : []), [ETF, 'Treble frequency', TREBLE_HZ]]),
    ...rows('main', 'Output', [['1F.5', 'Audio', names(['Stereo', 'Mono'])], ['1F.0', 'External Leslie channels', names(['1', '3'])]]),
    ...rows('control', 'Expression', [
      ['0F.0', 'Source', names(['Pedal', 'Pedal, reversed', 'MIDI', 'Pedal and MIDI', 'Pedal, reversed, and MIDI'])], ['0F.1', 'Minimum level', [...LIMIT, [9, '0 dB']]], ['0F.2', 'Low limit', LIMIT, 'How far the bass drops at the minimum'], ['0F.3', 'High limit', LIMIT, 'How far the treble drops at the minimum'],
      ['1F.1', 'Pedal gain', num(0, 6, (v) => `${70 + 10 * v}%`)], ['1F.4', 'Pedal curve', num(0, 2, (v) => String(v + 1))],
    ]),
    ...rows('control', 'Foot switch', [['10.0', 'Device', names(['Foot switch', 'CU-1']), 'CU-1: the half-moon switch'], ['10.1', 'Tip', FOOT], ['10.2', 'Ring', FOOT.slice(0, S.ring)], ['10.3', 'Damper holds upper', SW], ['10.4', 'Damper holds lower', SW], ['10.5', 'Damper holds pedal', SW], ...S.dampers.map(([id, t]) => [id, t, SW])]),
    ...(S.octaveButtons ? rows('control', 'Octave buttons', [['OB.0', 'Down'], ['OB.1', 'Up'], ['OB.2', 'Lower']].map(([id, t]) => [id, t, names(S.octaveButtons), 'Octave: what the button is made for'])) : []),
    ...rows('control', 'Keyboard', [['1F.2', 'Sounding point', names(['Deep', 'Auto'])], ['21.7', 'Velocity offset', num(-32, 32, sign)], ...S.keyboard]),
    ...rows('control', 'Display', [['11.0', 'Shortcut time', names(['0 s', '1 s', '2 s', 'Off']), 'How long to hold a button for its menu page'], ['11.1', 'Menu closes after', names(['4 s', '8 s', '16 s', 'Never'])], ['11.2', 'Pop-ups stay', names(['Off', '0.5 s', '1 s', '2 s'])], ...S.display]),
    ...rows('load', 'What a patch brings', S.loads.map(([id, t]) => [id, t, SW])),
    ...rows('load', 'Favorites', [['0C.2', S.favorites.label, names(S.favorites.modes), 'What the favorite buttons keep']]), ...S.favorites.list.flatMap(([group, ids]) => rows('load', group, ids.map((id, i) => [id, `Favorite ${i + 1}`, FAVORITE.options, '', { dynamic: FAVORITE.dynamic }]))),
    ...rows('midi', 'Channels: receive', [CH('21.3', 'Upper'), CH('21.4', 'Lower'), CH('21.5', 'Pedal')]), ...rows('midi', 'Channels: send', [CH('21.0', 'Upper'), CH('21.1', 'Lower'), CH('21.2', 'Pedal')]),
    ...rows('midi', 'What it sends and takes', [['20.2', 'Local control', SW], ['20.3', 'NRPN', SW, 'Panel changes as NRPN, both ways'], ['20.6', 'Program change', SW], ['20.7', 'Registration', SW, 'Drawbars'], ['20.8', 'External zones', SW], ['20.4', 'Leslie messages', names([F.family, '21']), 'The form an external Leslie takes']]),
    ...rows('midi', 'Set on the unit', [['20.1', 'MIDI IN', names(S.midiIn), 'Which part the MIDI input plays', RO], ['20.5', 'Receive dump', SW, 'Must be on for storing', RO], ['21.6', 'Device ID', num(0, 31, (v) => String(v + 1)), '', RO]]),
  ];
  /** Settings with no reader or no display: kept as read. */
  const SETTINGS_HIDDEN = S.hidden;

  // ------------------------------------------------------------------ custom tone wheels: [type, name x10, level x96, high pass x96, low pass x96, resonance x96]
  const WHEEL_VALUES = [
    { key: 'level', label: 'Level', at: 11, min: -20, max: 2, signed: true, format: (v) => `${sign(v)} dB` },
    { key: 'hpf', label: 'High pass', at: 11 + WHEELS, min: 0, max: 127 },
    { key: 'lpf', label: 'Low pass', at: 11 + 2 * WHEELS, min: 0, max: 127 },
    { key: 'res', label: 'Resonance', at: 11 + 3 * WHEELS, min: -110, max: 110, signed: true, format: sign },
  ];
  const WHEEL_PARAMS = WHEEL_VALUES.flatMap((w) => upTo(WHEELS).map((i) => ({
    key: `${w.key}${i}`, label: `${i + 1} ${noteText(i + 36)}`, section: w.key, group: `Wheels ${12 * Math.floor(i / 12) + 1}-${12 * Math.floor(i / 12) + 12}`, offset: w.at + i, min: w.min, max: w.max, control: 'fader',
    ...(w.signed ? { signed: true } : {}), ...(w.format ? { format: w.format } : {}),
  })));
  const WHEEL_SECTIONS = WHEEL_VALUES.map(({ key, label }) => ({ key, label }));
  const WHEEL_TYPES = names(ORGANS.slice(0, 3));

  // ------------------------------------------------------------------ the twenty pipes: volume, detune, cut off, chiff, direction, imaging
  const PIPE_NAMES = [...STOPS.upper, ...STOPS.lower, ...STOPS.pedal];
  const pipeGroup = (i) => (i < 9 ? 'Upper' : i < 18 ? 'Lower' : 'Pedal');
  const PIPES_READ_ONLY = F.pipesReadOnly ?? Infinity;
  const PIPE_VALUES = [
    ['volume', 'Volume', { min: 0, max: 127, control: 'fader' }], ['detune', 'Detune', { min: -50, max: 50, signed: true, control: 'fader' }], ['cut', 'Cut off', { min: -64, max: 0, signed: true, control: 'fader' }],
    ['chiff', 'Chiff', { options: names(['Off', 'Soft', 'Mid', 'Loud']), control: 'list' }], ['direction', 'Direction', { options: PANS, control: 'list' }], ['imaging', 'Imaging', { options: names(['Fixed', 'Left to right', 'Right to left', 'Pyramid', 'Inverted']), control: 'list' }],
  ];
  const PIPE_PARAMS = PIPE_VALUES.flatMap(([key, label, more], v) => upTo(PIPES).map((i) => ({
    key: `${key}${i}`, label: PIPE_NAMES[i], section: key, group: pipeGroup(i), offset: v * PIPES + i, ...more, ...(v * PIPES + i >= PIPES_READ_ONLY ? { readOnly: true } : {}),
  })));
  const PIPE_SECTIONS = PIPE_VALUES.map(([key, label]) => ({ key, label }));
  /** NRPN "group:index" (LSB, MSB) -> [value, form]. The master tune comes as 14 bits. */
  const NRPN = new Map([...[...NUMBERS].map(([id, [group, index, form]]) => [`${group}:${index}`, [id, form]]), ['1:2', [TUNE, 1]]]);
  /** What no data set message reaches: value -> its NRPN. */
  const BY_NRPN = new Map([...NUMBERS].filter(([id]) => !LIVE.has(id)));
  if (S.pipesAt) SETTINGS_PARAMS.push(...PIPE_PARAMS.map((p) => ({ ...p, key: `pipe-${p.key}`, section: 'pipes', group: `${PIPE_SECTIONS.find((x) => x.key === p.section).label}: ${p.group.toLowerCase()}`, offset: S.pipesAt + p.offset })));
  return { offsetOf, LIVE, NRPN, BY_NRPN, broughtBy, glideByte, TUNE, FX, voices: F.voices, keys: F.keys, pedalKeys: F.pedalKeys, pipesAt: S.pipesAt, loads: S.loads.map(([id]) => id), full: F.full, nameLive: F.nameLive, pedalDecay: F.pedalDecay, nowTaken: F.nowTaken ?? Infinity, PATCH_PARAMS, PATCH_SECTIONS, PATCH_HIDDEN, CABINET_PARAMS, SETTINGS_PARAMS, SETTINGS_SECTIONS, SETTINGS_HIDDEN, WHEEL_VALUES, WHEEL_PARAMS, WHEEL_SECTIONS, WHEEL_TYPES, PIPES_READ_ONLY, PIPE_PARAMS, PIPE_SECTIONS, effectLimits, isType, useNames, INSTRUMENT, instrumentsOf, instrumentName, GROUPS };
}
