// Blast Beats: the faders of its kits with what their sixteen positions do, and the settings of the kit, pattern and song pages.
// Bytes: -data.js. What a position does was read from the values that the unit writes into its sound chip (YMF262).
import * as D from './twisted-electrons-blast-beats-data.js';

const { upTo, P, PD, PS } = D, list = (names, from = 0) => names.map((n, i) => [i + from, n]);
export const ON_OFF = [[0, 'Off'], [1, 'On']];
export const WAVES = ['Sine', 'Half sine', 'Absolute sine', 'Pulse sine', 'Even sine', 'Even absolute sine', 'Square', 'Derived square'];
export const MULTIPLES = ['1/2', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '10 (11)', '12', '12 (13)', '15', '15 (15)'];
export const FALLS = [-20, -13, -9, -6, -4, -2, -1, 0, 0, 1, 2, 4, 6, 9, 13, 20];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`; // (note 84 is C6 in its manual)
const signed = (v) => (v > 0 ? `+${v}` : String(v)), near = (table, n) => table.reduce((b, v, i) => (Math.abs(v - n) < Math.abs(table[b] - n) ? i : b), 0);
export const ratio = (v) => v / 15 + 0.5;

// ------------------------------------------------------------------ the faders
const LEVEL = {}, TIME = { help: 'More is slower.' }, half = (names) => ({ control: 'list', options: list(names), shift: 1 });
const WAVE = half(WAVES), FEEDBACK = { max: 7, shift: 1 }, MULT = { options: list(MULTIPLES), control: 'list' };
const FALL = { format: (v) => signed(FALLS[v]), parse: (t) => { const n = Number(String(t).replace('+', '')); return Number.isFinite(n) ? near(FALLS, n) : null; }, help: 'The pitch falls below 0 and rises above it.' };
const TUNE = { format: (v) => `x ${ratio(v).toFixed(2)}`, parse: (t) => { const n = Number(String(t).replace(/[x×\s]/gi, '')); return Number.isFinite(n) ? Math.max(0, Math.min(15, Math.round((n - 0.5) * 15))) : null; }, help: 'The pitch of operators 3 and 4 against operators 1 and 2. No position is exactly 1.' };
const f = (at, group, label, more = {}) => ({ at, group, label, ...more }), SHARED = 'Hats, snare and cymbal share a part of the chip';
export const DRUM_FADERS = [
  f(0x01, 'BD', 'Volume', LEVEL), f(0x02, 'BD', 'Waveform', WAVE), f(0x03, 'BD', 'Feedback', FEEDBACK), f(0x04, 'BD', 'Multiplier', MULT), f(0x05, 'BD', 'Tune'), f(0x06, 'BD', 'Fall', FALL), f(0x07, 'BD', 'Attack', TIME), f(0x08, 'BD', 'Decay', TIME),
  f(0x09, 'BD modulator', 'Volume', LEVEL), f(0x0a, 'BD modulator', 'Waveform', WAVE), f(0x0b, 'BD modulator', 'Multiplier'), f(0x0c, 'BD modulator', 'Multiplier fall', FALL), f(0x0d, 'BD modulator', 'Attack', TIME), f(0x0e, 'BD modulator', 'Decay', TIME),
  f(0x0f, 'SD', 'Volume', LEVEL), f(0x10, 'SD', 'Waveform', { ...WAVE, options: WAVE.options.filter(([v]) => v < 4 || v > 6), snare: true }), f(0x13, 'SD', 'Multiplier', { ...MULT, options: MULT.options.slice(1), min: 1 }), f(0x11, 'SD', 'Tune'), f(0x12, 'SD', 'Fall', FALL), f(0x14, 'SD', 'Attack', TIME), f(0x15, 'SD', 'Decay', TIME),
  f(0x17, 'TOM', 'Volume', LEVEL), f(0x19, 'TOM', 'Waveform', WAVE), f(0x1d, 'TOM', 'Multiplier', MULT), f(0x1b, 'TOM', 'Tune'), f(0x1c, 'TOM', 'Fall', FALL), f(0x1f, 'TOM', 'Attack', TIME), f(0x22, 'TOM', 'Decay', TIME),
  f(0x18, 'Hats', 'Volume', LEVEL), f(0x1a, 'Hats', 'Waveform', { ...WAVE, help: 'For the hats and the cymbal.' }), f(0x94, 'Hats', 'Multiplier', { ...MULT, help: `${SHARED}: the multiplier that was moved last counts.` }), f(0x95, 'Hats', 'Tune'), f(0x96, 'Hats', 'Fall', FALL), f(0x20, 'Hats', 'Attack', TIME), f(0x23, 'Hats', 'Decay', { help: 'More is slower. The open hat follows at a slower rate.' }),
  f(0x16, 'CY', 'Volume', LEVEL), f(0x1e, 'CY', 'Attack', TIME), f(0x21, 'CY', 'Decay', TIME),
];
const op = (n, at, rows) => rows.map(([d, label, more]) => f(at + d, `OP${n}`, label, more));
export const SYNTH_FADERS = [
  f(3, 'Algorithm', 'Algorithm', { control: 'list', options: list(['1: 1 > 2 > 3 > 4', '2: 1, 2 > 3 > 4', '3: 1 > 2, 3 > 4', '4: 1, 2 > 3, 4', '5: 1, 2, 3, 4']), steps: D.ALGORITHM_FROM }), f(0x11, 'Algorithm', 'Tune', TUNE),
  ...op(1, 0, [[0, 'Volume', LEVEL], [1, 'Waveform', WAVE], [2, 'Feedback', FEEDBACK], [4, 'Multiplier', MULT], [5, 'Attack', TIME], [6, 'Decay', TIME]]),
  ...op(2, 7, [[0, 'Volume', LEVEL], [1, 'Waveform', WAVE], [2, 'Multiplier', MULT], [5, 'Attack', TIME], [6, 'Decay', TIME], [3, 'Tremolo'], [4, 'Vibrato', { help: 'For operators 1 and 2.' }]]),
  ...op(3, 0x0e, [[0, 'Volume', LEVEL], [1, 'Waveform', WAVE], [2, 'Feedback', { ...FEEDBACK, help: 'Counts where operator 3 has no modulator of its own.' }], [4, 'Multiplier', MULT], [5, 'Attack', TIME], [6, 'Decay', TIME]]),
  ...op(4, 0x15, [[0, 'Volume', LEVEL], [1, 'Waveform', WAVE], [2, 'Multiplier', MULT], [5, 'Attack', TIME], [6, 'Decay', TIME], [3, 'Tremolo'], [4, 'Vibrato', { help: 'For operators 3 and 4.' }]]),
];
const pack = (x, v, was = 0) => (x.steps ? x.steps[v] : x.shift ? (was >> 1 === v ? was : v * 2) : v), open = (x, v) => (x.steps ? x.steps.filter((n) => v >= n).length - 1 : x.snare && v >> 1 > 3 && v >> 1 < 7 ? 3 : x.shift ? v >> 1 : Math.max(x.min ?? 0, v));
/** A fader as a setting: `offset` is its place in the data. */
export const faderParam = (x, offset, key, more = {}) => ({ key, label: x.label, group: x.group, min: x.min ?? 0, max: x.max ?? (x.options ? x.options.at(-1)[0] : 15), control: x.control ?? 'fader', ...(x.options ? { options: x.options } : {}), ...(x.format ? { format: x.format, parse: x.parse } : {}), ...(x.help ? { help: x.help } : {}), offset, get: (d) => open(x, d[offset] & 15), set: (d, v) => { d[offset] = pack(x, v, d[offset]); }, ...more });
/** The text of a fader's position 0-15, for the steps and the scenes. */
const textOf = (x, v) => { const n = open(x, v); return x.options ? (x.options.find((o) => o[0] === n) ?? [0, String(n)])[1] : x.format ? x.format(n) : String(n); };
export const FADERS = new Map([...DRUM_FADERS.map((x) => [x.at, x]), ...upTo(4).flatMap((s) => SYNTH_FADERS.map((x) => [D.SYNTH_AT + D.SYNTH * s + x.at, { ...x, group: `Synth ${s + 1}, ${x.group}` }]))].sort((a, b) => a[0] - b[0]));
export const faderName = (at) => { const x = FADERS.get(at); return x ? `${x.group}: ${x.label}`.replace(/Algorithm: Algorithm/, 'Algorithm') : `Fader ${at}`; };
export const faderText = (at, v) => (FADERS.has(at) ? textOf(FADERS.get(at), v) : String(v));

export const drumParams = [...DRUM_FADERS.map((x) => faderParam(x, D.drumPlace(x.at), `d${x.at.toString(16)}`, { place: x.at })), { key: 'shared', label: 'Shared multiplier', group: 'Hats', offset: 39, options: [[0, 'From the hats'], [1, 'From the snare']], control: 'list', help: `${SHARED}. The unit notes here which multiplier was moved last.` }];
export const synthParams = SYNTH_FADERS.map((x) => faderParam(x, x.at, `s${x.at.toString(16)}`));

// ------------------------------------------------------------------ the steps of a pattern
const step = (i, label) => `Step ${i + 1} ${label}`, past = (t, i) => (d) => ({ hidden: i >= D.lengthOf(d, t) });
const noteOptions = upTo(64).map((v) => [v, noteName(v + 36)]);
/** Steps and notes: the part of a pattern that the unit also sends and takes over MIDI. */
export const stepParams = (section) => [
  ...upTo(D.DRUMS).flatMap((t) => upTo(D.STEPS).map((i) => ({ key: `hit${t}_${i + 1}`, label: step(i, D.TRACKS[t]), group: 'Drums', section, options: ON_OFF, at: { t, i }, get: (d) => D.hit(d, t, i), set: (d, v) => D.setHit(d, t, i, v), dynamic: past(t, i) }))),
  ...upTo(4).flatMap((s) => [
    ...upTo(D.STEPS).map((i) => ({ key: `hit${s + 6}_${i + 1}`, label: step(i, 'On'), group: D.TRACKS[s + 6], section, options: ON_OFF, at: { t: s + 6, i }, get: (d) => D.hit(d, s + 6, i), set: (d, v) => D.setHit(d, s + 6, i, v), dynamic: past(s + 6, i) })),
    ...upTo(D.STEPS).map((i) => ({ key: `note${s}_${i + 1}`, label: step(i, 'Note'), group: D.TRACKS[s + 6], section, options: noteOptions, at: { t: s + 6, i, note: true }, get: (d) => D.note(d, s, i), set: (d, v) => D.setNote(d, s, i, v), dynamic: past(s + 6, i) }))]),
];
const count = (names, none = 'None') => [[0, none], ...names.map((n, i) => [i + 1, n])], ten = upTo(10).map((v) => String(v + 1)), WAVE_LANE = ['1', '2', '3', '4', '5', '6', '7', '8', '9 (random)', '10 (random)'];
const lanes = (at, label, group, section, options, more = {}) => upTo(D.STEPS).map((i) => ({ key: `${group}${label}_${i + 1}`.replace(/\W/g, ''), label: step(i, label), group, section, offset: at + i, options, dynamic: past(0, i), ...more }));
const outputs = (v) => { const on = upTo(4).filter((b) => (v >> b) & 1).map((b) => b + 1); return on.length ? on.join(' ') : 'No output'; };
export const OUTPUTS = upTo(16).map((v) => [v, outputs(v)]);
const one = (at, key, label, group, section, more) => ({ key, label, group, section, offset: at, ...more });
export const SPEEDS = [[1, 'Slow'], [2, 'Normal'], [3, 'Fast']], OCTAVES = [[-1, '-1'], [0, '0'], [1, '+1'], [2, '+2']];
export const SCALES = ['Chromatic', 'Major', 'Minor', 'Dorian', 'Lydian', 'Mixolydian', 'Blues', 'Melodic minor', 'Harmonic minor', 'Gypsy'];
const chosen = (d) => d[P.shown] || 1, sceneByte = (d, i) => P.scenes + 2 + D.SCENE * Math.min(9, d[P.scene]) + i, sceneMask = (d) => d[P.scenes] | d[P.scenes + 1] << 8;
export const cardParams = [
  ...stepParams('steps'),
  ...upTo(D.STEPS).map((i) => ({ key: `second_${i + 1}`, label: step(i, 'Second note on'), group: 'Synth 3, second voice', section: 'steps', options: ON_OFF, get: (d) => D.second(d, i), set: (d, v) => D.setSecond(d, i, v), dynamic: past(8, i) })),
  ...upTo(D.STEPS).map((i) => ({ key: `secondNote_${i + 1}`, label: step(i, 'Second note'), group: 'Synth 3, second voice', section: 'steps', options: noteOptions, get: (d) => d[PS.second + i] & 63, set: (d, v) => { d[PS.second + i] = v; }, dynamic: past(8, i) })),
  ...upTo(10).map((t) => ({ key: `length${t}`, label: D.TRACKS[t], group: 'Length in steps', section: 'pattern', min: 1, max: 64, control: 'number', relayout: true, get: (d) => D.lengthOf(d, t), set: (d, v) => D.setLength(d, t, v) })),
  ...upTo(10).map((t) => ({ key: `octave${t}`, label: D.TRACKS[t], group: 'Octave', section: 'pattern', options: OCTAVES, get: (d) => D.octave(d, t), set: (d, v) => D.setOctave(d, t, v) })),
  one(PD.kit, 'kit', 'Kit', 'Kit', 'pattern', { options: list(D.KIT_NAMES) }), ...upTo(10).map((k) => one(P.variation + k, `variation${k}`, `Variation of kit ${k + 1}`, 'Kit', 'pattern', { options: list(['1', '2', '3', '4']) })),
  one(PD.swing, 'swing', 'Swing', 'Movement', 'pattern', { options: list(ten) }), one(PD.vibrato, 'vibrato', 'Vibrato rate', 'Movement', 'pattern', { options: list(ten) }), one(PS.vibratoSpeed, 'vibratoSpeed', 'Vibrato speed', 'Movement', 'pattern', { options: SPEEDS }), one(PS.vibratoDepth, 'vibratoDepth', 'Vibrato depth', 'Movement', 'pattern', { options: list(ten, 1) }),
  one(P.vibratoWave, 'vibratoWave', 'Vibrato waveform', 'Movement', 'pattern', { options: list(WAVE_LANE), help: 'As the ten buttons of the unit. It does not store the choice of pattern 1.' }), one(PD.tremolo, 'tremolo', 'Tremolo rate', 'Movement', 'pattern', { options: list(ten) }), one(PS.tremoloSpeed, 'tremoloSpeed', 'Tremolo speed', 'Movement', 'pattern', { options: SPEEDS }),
  one(P.tremoloWave, 'tremoloWave', 'Tremolo waveform', 'Movement', 'pattern', { options: list(WAVE_LANE), help: 'As the ten buttons of the unit. It does not store the choice of pattern 1.' }), one(P.depth, 'wiggle', 'Wiggle depth', 'Movement', 'pattern', { options: list(ten), help: 'How far Wiggle moves its faders. The faders: Wiggle tab.' }),
  one(P.scale, 'scale', 'Scale', 'Key', 'pattern', { options: list(SCALES) }), one(P.tonic, 'tonic', 'Transpose', 'Key', 'pattern', { options: upTo(16).map((v) => [v, `+${v}`]), control: 'list', help: 'All synths, in semitones.' }),
  ...upTo(10).flatMap((t) => upTo(D.STEPS).map((i) => ({ key: `nudge${t}_${i + 1}`, label: step(i, D.TRACKS[t]), group: 'Delay of the steps', section: 'delays', min: 0, max: 9, get: (d) => Math.min(9, D.nudge(d, t, i)), set: (d, v) => D.setNudge(d, t, i, v), dynamic: past(t, i) }))),
  ...lanes(P.stutter, 'Stutter', 'Tricks', 'lanes', count(ten)), ...lanes(P.bend, 'Bend', 'Tricks', 'lanes', ON_OFF), ...lanes(P.freeze, 'Freeze', 'Tricks', 'lanes', ON_OFF),
  ...D.LANES.flatMap((n, l) => lanes(P.lanes + 64 * l, n, 'Changes', 'lanes', count(l > 6 ? WAVE_LANE : ten))),
  ...lanes(P.keys, 'Transpose', 'Key changes', 'lanes', [[0, 'None'], ...upTo(15).map((v) => [v + 1, `+${v}`])]),
  ...D.ROUTES.flatMap(([n], r) => lanes(P.routes + 64 * r, n, 'Outputs', 'lanes', [[0, 'None'], ...upTo(16).map((v) => [v + 1, outputs(v)])])),
  one(P.shown, 'fader', 'Fader', 'Fader', 'faders', { options: [...FADERS.keys()].map((at) => [at, faderName(at)]), control: 'list', relayout: true, dynamic: (d) => { const n = new Map(); for (const m of D.movesOf(d)) n.set(m.fader, (n.get(m.fader) ?? 0) + 1); return { options: [...FADERS.keys()].map((at) => [at, `${faderName(at)}${n.has(at) ? ` (${n.get(at)})` : ''}`]) }; } }),
  ...upTo(D.STEPS).map((i) => ({ key: `move_${i + 1}`, label: step(i, 'Position'), group: 'Fader', section: 'faders', min: 0, max: 16, relayout: false, get: (d) => D.move(d, chosen(d), i) + 1, set: (d, v) => { D.setMove(d, chosen(d), i, v - 1); }, format: (v) => (v ? String(v - 1) : 'None'), parse: (t) => { const n = Number(t); return /^none$|^-+$/i.test(String(t).trim()) ? 0 : Number.isFinite(n) ? Math.max(0, Math.min(16, Math.round(n) + 1)) : null; }, dynamic: (d) => ({ format: (v) => (v ? faderText(chosen(d), v - 1) : 'None') }) })),
  ...[...FADERS.keys()].filter((at) => at < 0x60).map((at) => ({ key: `wiggle${at}`, label: faderName(at).split(': ').at(-1), group: `Wiggle ${FADERS.get(at).group}`, section: 'wiggle', options: ON_OFF, control: 'switch', get: (d) => (d[P.marks + (at >> 3)] >> (at & 7)) & 1, set: (d, v) => D.putBit(d, P.marks + (at >> 3), at & 7, v) })),
  one(P.scene, 'scene', 'Scene', 'Scene', 'scenes', { options: list(ten), relayout: true }), { key: 'sceneOn', label: 'Stored', group: 'Scene', section: 'scenes', options: ON_OFF, control: 'switch', get: (d) => (sceneMask(d) >> d[P.scene]) & 1, set: (d, v) => { const m = sceneMask(d), b = 1 << d[P.scene], n = v ? m | b : m & ~b; d[P.scenes] = n & 255; d[P.scenes + 1] = n >> 8; } },
  ...['Mix level', 'Phones level'].map((n, i) => ({ key: `scene${n[0]}`, label: n, group: 'Scene', section: 'scenes', options: list(ten), get: (d) => Math.min(9, d[sceneByte(d, i)]), set: (d, v) => { d[sceneByte(d, i)] = v; } })),
  ...D.SCENE_FADERS.map((at, k) => ({ key: `scene${at}`, label: faderName(at).split(': ').at(-1), group: `Scene, ${FADERS.get(at).group}`, section: 'scenes', min: 0, max: 15, control: 'fader', format: (v) => faderText(at, v), get: (d) => d[sceneByte(d, k + 2)] & 15, set: (d, v) => { d[sceneByte(d, k + 2)] = v; }, parse: (t) => { const s = String(t).trim(), hit = upTo(16).find((v) => faderText(at, v).toLowerCase() === s.toLowerCase()); if (hit !== undefined) return hit; const n = Number(s); return Number.isInteger(n) && n >= 0 && n <= 15 ? n : null; } })),
];
export const SECTIONS = [['steps', 'Steps'], ['pattern', 'Pattern'], ['delays', 'Delays'], ['lanes', 'Changes by step'], ['faders', 'Faders by step'], ['wiggle', 'Wiggle'], ['scenes', 'Scenes']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ the song, and the settings of the unit
/** A track plays where a random number from 1 to 8 is above its position. */
export const CHANCES = upTo(10).map((v) => [v, v < 8 ? `${((8 - v) * 12.5).toFixed(v % 2 ? 1 : 0)}%` : v === 8 ? 'Never' : 'Never (10)']);
export const songParams = [
  { key: 'tempo', label: 'Tempo (BPM)', group: 'Song', get: D.tempo, set: D.setTempo, min: 1, max: 300, control: 'number' },
  { key: 'chainLength', label: 'Patterns in the chain', group: 'Chain', offset: D.SONG.last, min: 1, max: 256, control: 'number', get: (d) => d[D.SONG.last] + 1, set: (d, v) => { d[D.SONG.last] = v - 1; }, relayout: true, help: '1: no chain. A chain has two patterns or more.' },
  ...upTo(256).map((i) => ({ key: `chain${i + 1}`, label: `${i + 1}`, group: 'Chain', offset: D.SONG.chain + i, options: list(D.PATTERN_NAMES), dynamic: (d) => ({ hidden: !d[D.SONG.last] || i > d[D.SONG.last] }) })),
  ...upTo(10).flatMap((k) => upTo(10).map((t) => ({ key: `chance${k}_${t}`, label: D.TRACKS[t], group: `Kit ${k + 1}`, offset: D.SONG.chance + 10 * k + t, options: CHANCES }))),
];
const at = D.settingAt, set = (n, key, label, group, more) => ({ key, label, group, offset: at(n), number: n, ...more }), CHANNELS = upTo(16).map((c) => [c, `Channel ${c + 1}`]);
const MIDI_NOTES = upTo(128).map((n) => [n, `${n} (${noteName(n)})`]);
export const setupParams = [
  set(0x09, 'chDrums', 'Drums', 'MIDI channels', { options: CHANNELS }), ...upTo(4).map((s) => set(0x0a + s, `chSynth${s + 1}`, `Synth ${s + 1}`, 'MIDI channels', { options: CHANNELS, help: 'A synth that is switched off on the unit shows as channel 1.' })),
  set(0x46, 'chMute', 'Mute', 'MIDI channels', { options: CHANNELS }), set(0x47, 'chSolo', 'Solo', 'MIDI channels', { options: CHANNELS }), set(0x48, 'chProgram', 'Program change', 'MIDI channels', { options: CHANNELS }),
  ...upTo(6).map((t) => set(0x1e + t, `note${t}`, D.TRACKS[t], 'Drum notes', { options: MIDI_NOTES, control: 'list' })),
  ...D.ROUTES.map(([n, s], i) => set(s, `route${i}`, n, 'Outputs', { options: OUTPUTS })),
  set(0x08, 'safe', 'Safe envelope ranges', 'Sound', { options: ON_OFF, control: 'switch', help: 'Attack and decay stay in a range that suits drums.' }), set(0x0f, 'fall', 'Faster pitch fall', 'Sound', { options: [[0, 'On'], [1, 'Off']], control: 'list', help: 'Counts after the unit is switched off and on. Until then firmware 7.1 does the opposite.' }), set(0x19, 'wiggleOn', 'Wiggle on steps that play only', 'Sound', { options: ON_OFF, control: 'switch' }),
  set(0x1d, 'quantize', 'Record quantize', 'Recording', { options: ON_OFF, control: 'switch', help: 'Off: the delay of a note is recorded with it.' }), set(0x17, 'metronome', 'Metronome', 'Recording', { options: ON_OFF, control: 'switch' }), set(0x18, 'saveKits', 'Save the kits with the song', 'Recording', { options: ON_OFF, control: 'switch' }),
  set(0x1a, 'deaf', 'Ignore MIDI notes', 'MIDI', { options: ON_OFF, control: 'switch' }), { key: 'version', label: 'Firmware', group: 'MIDI', offset: D.VERSION, readOnly: true, get: (d) => d[D.VERSION] * 10 + d[D.VERSION + 1], format: (v) => (v / 10).toFixed(1), min: 0, max: 255 },
];
