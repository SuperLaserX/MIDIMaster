// Yamaha CK88 / CK61: every setting of the MIDI data table in the manual (docs/devices/yamaha-ck61.md).
import { noteText, noteValue } from './yamaha-motif-show.js';
import { FEET } from './yamaha-reface-yc-tone.js';
import { layoutOf, paramList, choices, SWITCH, about64, frequency, CHANNELS, TUNE, zones, zoneStart } from './yamaha-stage.js';
import { CATEGORIES } from './yamaha-ck-data.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), hex = (n) => n.toString(16).padStart(2, '0');
export const PARTS = ['Part A', 'Part B', 'Part C'], PATH = 255;
export const VOICES = CATEGORIES.flatMap(([, l]) => l);
export const BASE = CATEGORIES.map((_, c) => CATEGORIES.slice(0, c).reduce((a, [, l]) => a + l.length, 0));
export const SOUND = layoutOf([
  ['version', [0, 0x7f, 0], 4, { optional: true, start0: [1, 0, 0, 0] }], ['common', [0x46, 0, 0], 83], ['eq', [0x46, 0x40, 0], 20], ['path', [0x46, 0x10, 0], PATH, { optional: true, text: true }],
  ...range(4).map((z) => [`zone${z}`, [0x4a, z, 0], 16]), ...range(3).map((s) => [`part${s}`, [0x50, s, 0], 105]),
]);
export const SYSTEM = layoutOf([['system', [0x20, 0, 0], 56], ['eq', [0x20, 0x40, 0], 20]]);

// ------------------------------------------------------------------ voices: a category, and a voice number for each of the ten
const partAt = (s) => SOUND.at(`part${s}`), two = (d, o) => d[o] << 7 | d[o + 1], putTwo = (d, o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; };
export const categoryAt = (d, s) => Math.min(9, d[partAt(s)]);
/** The voice of category c: its number through all categories; a number outside of the category (as the table prints for a new sound) is its first. */
const kept = (d, s, c) => { const v = two(d, partAt(s) + 1 + 2 * c); return v >= BASE[c] && v < BASE[c] + CATEGORIES[c][1].length ? v : BASE[c]; };
export const voiceAt = (d, s) => kept(d, s, categoryAt(d, s));
export function putVoice(d, s, v) { const c = CATEGORIES.findIndex(([, l], i) => v >= BASE[i] && v < BASE[i] + l.length); d[partAt(s)] = c; putTwo(d, partAt(s) + 1 + 2 * c, v); }
/** H, V, F, A and Y have drawbars; the percussion and the vibrato belong to them. */
const isFlutes = (d, s) => { const v = voiceAt(d, s); return v >= 27 && v <= 31; };

// ------------------------------------------------------------------ effects: name, what DEPTH and RATE do
const FX = {
  'G Chorus': ['Depth', 'Speed'], 'SPX Chorus': ['Depth', 'Speed'], Symphonic: ['Depth', 'Speed'], '816 Chorus': ['Depth', 'Speed'], 'VCM Flanger': ['Depth and feedback', 'Speed'], 'Cross FB Flanger': ['Depth and feedback', 'Speed'], 'VCM Stereo Phaser': ['Depth and feedback', 'Speed'],
  'Small Phaser': ['Kind (left / right)', 'Speed'], Max90: ['Feedback (left / right)', 'Speed'], 'Dual Phaser': ['Speed of phaser 1', 'Speed of phaser 2'], Tremolo: ['Depth', 'Speed'], 'Auto Pan': ['Width', 'Speed'], 'Simple Rotary': ['Volume and distortion', 'Speed'],
  'British Combo': ['Distortion', 'Brilliance'], 'British Lead': ['Distortion', 'Treble'], 'Small Stereo': ['Distortion', 'Presence'], Compressor: ['Threshold', 'Output volume'], 'Tone Control': ['Low', 'High'], '1 Band EQ Narrow': ['Gain', 'Frequency'], '1 Band EQ Wide': ['Gain', 'Frequency'],
  'Auto Wah': ['Resonance', 'Speed'], 'Touch Wah': ['Sensitivity', 'Resonance'], 'Pedal Wah': ['Distortion', 'Resonance'], 'Cross Delay': ['Depth and feedback', 'Time'], 'Digital Delay': ['Depth and feedback', 'Time'], 'Analog Delay': ['Feedback', 'Time'], 'Room Reverb': ['Depth', 'Time'], 'Hall Reverb': ['Depth', 'Time'], 'Reverse Reverb': ['Depth', 'Time'],
  'Ring Modulator': ['Depth', 'Frequency'], Slicer: ['Gate time', 'Fineness'], 'LP Filter': ['Cutoff', 'Resonance'], 'HP Filter': ['Cutoff', 'Resonance'], 'Lo-Fi': ['Coarseness', 'Sampling frequency'], 'Damper Resonance': ['Depth', 'Damper openness'], 'Harmonic Enhancer': ['Filter cutoff', 'Level'],
};
export const PART_FX = Object.keys(FX);
/** The input has no pedal wah and no damper resonance, and starts with "Thru". */
export const INPUT_FX = ['Thru', ...PART_FX.filter((t) => t !== 'Pedal Wah' && t !== 'Damper Resonance')];

// ------------------------------------------------------------------ what wheel and pedals can move
const CC = { 1: 'Modulation', 4: 'Pedal wah', 7: 'All volume', 9: 'Rotary slow / fast', 11: 'Expression', 64: 'Sustain', 66: 'Sostenuto', 67: 'Soft', 88: 'Equalizer high', 89: 'Equalizer mid', 90: 'Equalizer low', 91: 'Reverb depth', 92: 'Delay time', 93: 'Delay depth' };
/** The controllers of the three parts: [offset in the part, A, B, C, name]. */
export const PART_CC = [[0x17, 12, 27, 87, 'volume'], [0x51, 74, 30, 104, 'cutoff'], [0x52, 71, 31, 105, 'resonance'], [0x54, 73, 28, 102, 'attack'], [0x55, 72, 29, 103, 'release'], [0x58, 13, 68, 106, 'drive depth'], [0x5b, 14, 69, 107, 'effect 1 depth'], [0x5c, 15, 70, 108, 'effect 1 rate'], [0x5f, 16, 75, 109, 'effect 2 depth'], [0x60, 17, 76, 110, 'effect 2 rate'], ...FEET.map((f, i) => [0x40 + i, 18 + i, i < 7 ? 77 + i : 78 + i, 111 + i, `drawbar ${f}`])];
for (const [, a, b, c, t] of PART_CC) [a, b, c].forEach((cc, s) => { CC[cc] = `${PARTS[s]} ${t}`; });
const ASSIGN = [[0, 'off'], ...range(119).map((i) => [i + 1, `${i + 1}${CC[i + 1] ? ` ${CC[i + 1]}` : ''}`]), [120, 'USB audio volume']];

// ------------------------------------------------------------------ the sound
const note = { format: noteText, parse: (t) => noteValue(t) ?? undefined }, keys = (min = 0, max = 127) => ({ min, max, ...note }), dB = about64(-12, 12, ' dB');
const made = paramList(SOUND), { add } = made, C = 'common', com = (group, more = {}) => ({ section: 'common', group, ...more }), cAt = (o) => SOUND.at(C, o);
const eqRows = (put, block, group, hz) => { put(block, 0, 'Low', { ...group, ...dB }); put(block, 1, 'Low frequency', { ...group, ...hz[0] }); put(block, 8, 'Mid', { ...group, ...dB }); put(block, 9, 'Mid frequency', { ...group, ...hz[1] }); put(block, 16, 'High', { ...group, ...dB }); put(block, 17, 'High frequency', { ...group, ...hz[2] }); };
const HZ3 = [frequency(4, 0x28), frequency(0x0e, 0x36), frequency(0x1c, 0x3a)];
add(C, 0x15, 'Transpose', com('Keyboard', { ...about64(-12, 12), help: 'Semitones; the MIDI output stays as it is.' })); add(C, 0x16, 'Layer / split', com('Keyboard', { max: 3, options: choices(['ABC', 'A / BC', 'AB / C', 'A / B / C']) }));
add(C, 0x18, 'Split point', com('Keyboard', { ...keys(1), dynamic: (d) => ({ hidden: d[cAt(0x16)] !== 1 && d[cAt(0x16)] !== 2 }) })); add(C, 0x19, 'Split point A / B', com('Keyboard', { ...keys(1, 126), dynamic: (d) => ({ hidden: d[cAt(0x16)] !== 3 }) })); add(C, 0x1a, 'Split point B / C', com('Keyboard', { ...keys(2), dynamic: (d) => ({ hidden: d[cAt(0x16)] !== 3 }) }));
add(C, 0x13, 'Tempo', com('Delay', { size: 2, min: 420, max: 2400, get: (d) => two(d, cAt(0x13)), set: (d, v) => putTwo(d, cAt(0x13), v), format: (v) => (v / 10).toFixed(1), parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v * 10) : undefined; }, dynamic: (d) => ({ hidden: d[cAt(0x28)] !== 3 }) }));
add(C, 0x27, 'Delay', com('Delay', SWITCH)); add(C, 0x28, 'Type', com('Delay', { max: 3, options: choices(['Digital Delay', 'Analog Delay', 'Cross Delay', 'Tempo Delay']) })); add(C, 0x29, 'Depth', com('Delay')); add(C, 0x2a, 'Time', com('Delay', { dynamic: (d) => ({ hidden: d[cAt(0x28)] === 3 }) }));
add(C, 0x2b, 'Tempo time', com('Delay', { max: 14, options: choices(['1/32 triplet', '1/64 dotted', '1/32', '1/16 triplet', '1/32 dotted', '1/16', '1/8 triplet', '1/16 dotted', '1/8', '1/4 triplet', '1/8 dotted', '1/4', '1/2 triplet', '1/4 dotted', '1/2']), dynamic: (d) => ({ hidden: d[cAt(0x28)] !== 3 }) }));
add(C, 0x2c, 'Reverb', com('Reverb', SWITCH)); add(C, 0x2d, 'Type', com('Reverb', { max: 2, options: choices(['Hall', 'Room', 'Plate']) })); add(C, 0x2e, 'Depth', com('Reverb'));
add(C, 0x30, 'Speed', com('Rotary speaker', { max: 1, options: choices(['slow', 'fast']) })); add(C, 0x31, 'Stop', com('Rotary speaker', SWITCH));
const EQG = { section: 'common', group: 'Live Set EQ' }; add(C, 0x10, 'Live Set EQ', { ...EQG, ...SWITCH, help: 'On: this sound has its own equalizer; the sliders of the unit then set it.' }); eqRows(add, 'eq', EQG, HZ3);
[[0x1c, 'Modulation wheel'], [0x1f, 'Foot pedal 1'], [0x22, 'Foot pedal 2']].forEach(([o, t], i) => { const g = { section: 'control', group: t }; add(C, o, 'Moves', { ...g, max: 120, options: ASSIGN }); if (i) { add(C, o + 1, 'Lowest value', g); add(C, o + 2, 'Highest value', g); } });
const TR = { section: 'control', group: 'Audio trigger' };
add(C, 0x33, 'Audio trigger', { ...TR, ...SWITCH }); add(C, 0x34, 'Volume', TR); add(C, 0x35, 'Key', { ...TR, max: 1, options: choices(['lowest', 'highest']) }); add(C, 0x36, 'Mode', { ...TR, max: 2, options: choices(['one shot', 'play / stop', 'play / pause']) });
const input = (group, more = {}) => ({ section: 'input', group, ...more }), depthOf = (list, o, n) => (d) => { const t = FX[list[d[o]]]; return t ? { hidden: false, label: t[n] } : { hidden: true }; };
add(C, 0x4c, 'Volume', input('Input')); [[0x38, 'Low frequency', HZ3[0]], [0x39, 'Low', dB], [0x3a, 'Mid frequency', HZ3[1]], [0x3b, 'Mid', dB], [0x3c, 'High frequency', HZ3[2]], [0x3d, 'High', dB]].forEach(([o, t, r]) => add(C, o, t, input('Input EQ', r)));
add(C, 0x3e, 'Noise gate', input('Noise gate', SWITCH)); add(C, 0x3f, 'Threshold', input('Noise gate', { min: 0x36, max: 0x61, format: (v) => `${v - 127} dB`, parse: (t) => { const v = parseInt(t, 10); return Number.isFinite(v) ? 127 - Math.abs(v) : undefined; } }));
[0x45, 0x49].forEach((o, i) => { const g = input(`Input effect ${i + 1}`); add(C, o, 'Type', { ...g, max: 34, options: choices(INPUT_FX) }); [1, 2].forEach((n) => add(C, o + n, n > 1 ? 'Rate' : 'Depth', { ...g, dynamic: depthOf(INPUT_FX, cAt(o), n - 1) })); });

const COLORS = ['Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Spring', 'Cyan', 'Azure', 'Blue', 'Violet', 'Magenta', 'Rose'];
for (const s of range(3)) {
  const b = `part${s}`, o = partAt(s), g = (group, more = {}) => ({ section: b, group, ...more }), flutes = (more = {}) => ({ ...more, dynamic: (d) => ({ hidden: !isFlutes(d, s) }) }), listOf = (c) => CATEGORIES[c][1].map((t, i) => [BASE[c] + i, `${String(i + 1).padStart(2, '0')} ${t}`]);
  add(b, 0x19, 'Part', g('Voice', SWITCH)); add(b, 0, 'Category', g('Voice', { max: 9, options: CATEGORIES.map(([t], c) => [c, t]), set: (d, c) => putVoice(d, s, kept(d, s, c)), get: (d) => categoryAt(d, s), bytes: (d) => [[o, 1], [o + 1 + 2 * d[o], 2]] }));
  add(b, 1, 'Voice', g('Voice', { id: 'v', size: 2, max: 362, options: CATEGORIES.flatMap((_, c) => listOf(c)), get: (d) => voiceAt(d, s), set: (d, v) => putVoice(d, s, v), bytes: (d) => [[o, 1], [o + 1 + 2 * d[o], 2]], dynamic: (d) => ({ options: listOf(categoryAt(d, s)) }) }));
  add(b, 0x17, 'Volume', g('Voice')); add(b, 0x16, 'Note shift', g('Voice', about64(-24, 24))); add(b, 0x18, 'Color', g('Voice', { max: 11, options: choices(COLORS), help: 'The light of the part on the unit.' }));
  FEET.forEach((t, i) => add(b, 0x40 + i, t, g('Drawbars', flutes({ control: 'drawbar' }))));
  add(b, 0x4e, 'Vibrato / chorus', g('Vibrato and percussion', flutes(SWITCH))); add(b, 0x4f, 'Type', g('Vibrato and percussion', flutes({ max: 5, options: choices(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']) })));
  add(b, 0x49, 'Percussion', g('Vibrato and percussion', flutes(SWITCH))); add(b, 0x4a, 'Harmonic', g('Vibrato and percussion', flutes({ max: 1, options: choices(['3rd', '2nd']) }))); add(b, 0x4b, 'Decay', g('Vibrato and percussion', flutes({ max: 1, options: choices(['slow', 'fast']) }))); add(b, 0x4c, 'Percussion volume', g('Vibrato and percussion', flutes({ max: 1, options: choices(['normal', 'soft']) })));
  add(b, 0x50, 'Filter', g('Filter', SWITCH)); add(b, 0x51, 'Cutoff', g('Filter')); add(b, 0x52, 'Resonance', g('Filter')); add(b, 0x53, 'Envelope', g('Envelope', SWITCH)); add(b, 0x54, 'Attack', g('Envelope')); add(b, 0x55, 'Release', g('Envelope'));
  add(b, 0x56, 'Drive', g('Drive', SWITCH)); add(b, 0x57, 'Type', g('Drive', { max: 4, options: choices(['Overdrive', 'Distortion', 'Rotary A', 'Rotary B', 'Compressor']) })); add(b, 0x58, 'Depth', g('Drive'));
  [0x59, 0x5d].forEach((e, i) => { const G = `Effect ${i + 1}`; add(b, e, G, g(G, SWITCH)); add(b, e + 1, 'Type', g(G, { max: 35, options: choices(PART_FX) })); [1, 2].forEach((n) => add(b, e + 1 + n, n > 1 ? 'Rate' : 'Depth', g(G, { dynamic: depthOf(PART_FX, o + e + 1, n - 1) }))); });
  add(b, 0x20, 'Mono / poly', g('Play', { max: 1, options: choices(['mono', 'poly']) })); add(b, 0x21, 'Mono type', g('Play', { max: 2, options: choices(['normal', 'fingered portamento', 'full-time portamento']) })); add(b, 0x23, 'Portamento time', g('Play')); add(b, 0x24, 'Time as', g('Play', { max: 1, options: choices(['rate', 'time']), help: 'Rate: always the same speed. Time: always the same time.' }));
  add(b, 0x2c, 'Unison', g('Unison', SWITCH)); add(b, 0x2d, 'Type', g('Unison', { max: 2, options: choices(['Multi layer', 'Harmonics (octave up)', 'Sub harmonics (octave down)']) })); add(b, 0x2e, 'Volume', g('Unison')); add(b, 0x2f, 'Detune', g('Unison'));
  add(b, 0x3a, 'Depth', g('Touch')); add(b, 0x3b, 'Offset', g('Touch', { help: '64: velocities as you play them.' })); add(b, 0x39, 'Outside keyboard', g('Touch', { max: 2, options: choices(['both keyboards', 'only the outside one', 'only its own keys']), help: 'Which keys play this part: those of the unit, or notes over MIDI.' }));
  add(b, 0x30, 'Pitch bend range', g('Modulation', { ...about64(-24, 24), help: 'Semitones' })); add(b, 0x31, 'Pitch depth', g('Modulation')); add(b, 0x33, 'Filter depth', g('Modulation')); add(b, 0x32, 'Volume depth', g('Modulation')); add(b, 0x34, 'Speed', g('Modulation', about64(-64, 63)));
  ['Expression', 'Sustain', 'Sostenuto', 'Soft'].forEach((t, i) => add(b, 0x35 + i, t, g('Takes over MIDI', SWITCH)));
  add(b, 0x1a, 'Selected', g('Panel of the unit', { ...SWITCH, help: 'The knobs of the unit set the selected parts.' })); add(b, 0x1b, 'Effect knobs set', g('Panel of the unit', { max: 1, options: choices(['effect 1', 'effect 2']) }));
  CATEGORIES.forEach(([t, l], c) => add(b, 1 + 2 * c, t, g('Voice kept in each category', { size: 2, id: 'k', min: BASE[c], max: BASE[c] + l.length - 1, options: listOf(c), get: (d) => kept(d, s, c), set: (d, v) => putTwo(d, o + 1 + 2 * c, v) })));
}
add(C, 0x11, 'Master keyboard', { section: 'zones', group: 'Master keyboard', ...SWITCH }); add(C, 0x12, 'Detailed settings', { section: 'zones', group: 'Master keyboard', ...SWITCH, help: 'Off: the unit does not show the settings of the MIDI sound and the transmit switches.' });
zones(add, SOUND, keys(), [[0x0c, ['Bank select', 'Program change', 'Volume', 'Pan', 'Notes']], [0x0d, ['Pitch bend', 'Modulation', 'Foot pedal 1', 'Foot pedal 2']]]);
export const SOUND_PARAMS = made.params;

export function soundInit() {
  const d = new Uint8Array(SOUND.size), c = cAt(0), eq = (e) => { d[e] = 64; d[e + 1] = 0x0c; d[e + 8] = 64; d[e + 9] = 0x22; d[e + 16] = 64; d[e + 17] = 0x30; };
  d.set([1, 0, 0, 0], SOUND.at('version')); 'Init Sound     '.split('').forEach((t, i) => { d[c + i] = t.charCodeAt(0); });
  d.set([0, 0, 0, 9, 0x30, 64, 0, 0, 55, 55, 79, 0, 1, 0, 0, 64, 0, 127, 11, 0, 127], c + 0x10); d.set([0, 0, 64, 64, 11, 1, 0, 20], c + 0x27); d.set([0, 64, 1, 0, 0, 0x12, 64, 0x29, 64, 0x34, 64, 0, 0x52], c + 0x33); d.set([0, 64, 64, 0, 0, 64, 64, 127], c + 0x45);
  eq(SOUND.at('eq')); zoneStart(d, SOUND); for (const z of range(4)) { d[SOUND.at(`zone${z}`, 7)] = 127; d[SOUND.at(`zone${z}`, 13)] = 0x0f; }
  for (const s of range(3)) {
    const o = partAt(s); BASE.forEach((v, i) => putTwo(d, o + 1 + 2 * i, v));
    d.set([64, 127, [2, 8, 4][s], s ? 0 : 1, s ? 0 : 1, 0], o + 0x16); d.set([1, 0, 0, 20], o + 0x20); d.set([0, 0, 127, 64, 66, 10, 0, 0, 64, 1, 1, 1, 1, 0, 64, 64], o + 0x2c);
    d.set([127, 127, 127], o + 0x40); d.set([0, 0, 0, 0, 0, 0, 5, 1, 64, 64, 1, 64, 64, 0, 0, 64, 0, 0, 64, 64, 0, 0, 64, 64], o + 0x49);
  }
  return d;
}

// ------------------------------------------------------------------ the system
const sys = paramList(SYSTEM), a = sys.add, own = (group, more = {}) => ({ section: 'settings', group, ...more }), on = (group, more = {}) => own(group, { ...SWITCH, ...more }), Y = 'system', panel = (group, more = {}) => ({ section: 'panel', group, ...more }), pon = (group, more = {}) => panel(group, { ...SWITCH, ...more });
a(Y, 2, 'Master tune', own('Tuning', TUNE(SYSTEM.at(Y, 2)))); a(Y, 6, 'Octave', own('Tuning', { ...about64(-3, 3), help: 'Not kept at power off.' })); a(Y, 7, 'Transpose', own('Tuning', { ...about64(-12, 12), help: 'Not kept at power off.' }));
a(Y, 0x0a, 'Transmit channel', own('MIDI', { options: [...CHANNELS, [127, 'off']] })); a(Y, 0x0b, 'Receive channel', own('MIDI', { max: 16, options: [...CHANNELS, [16, 'all']] })); a(Y, 9, 'Local control', on('MIDI', { help: 'Off: the keys do not play the unit itself.' })); a(Y, 0x12, 'Bank select', on('MIDI')); a(Y, 0x13, 'Program change', on('MIDI'));
a(Y, 0x0c, 'Knobs over MIDI', on('MIDI', { help: 'MIDI Control on the unit. On: knobs and sliders send controllers, so this page follows them.' })); a(Y, 8, 'Controllers at a new sound', own('MIDI', { max: 1, options: choices(['hold', 'reset']) }));
a(Y, 0x15, 'MIDI sockets', own('MIDI ports', { max: 1, options: choices(['USB port 2', 'this unit']), help: 'USB port 2: the sockets work as a MIDI interface of the computer.' })); a(Y, 0x16, 'USB', on('MIDI ports'));
a(Y, 0x10, 'Touch curve', own('Keyboard', { max: 4, options: choices(['normal', 'soft', 'hard', 'wide', 'fixed']) })); a(Y, 0x11, 'Fixed velocity', own('Keyboard', { min: 1, dynamic: (d) => ({ hidden: d[SYSTEM.at(Y, 0x10)] !== 4 }) }));
[[0x2a, 1], [0x2c, 2]].forEach(([o, n]) => { a(Y, o, `Foot pedal ${n}`, own('Pedals', { max: 3, options: choices(['FC3A, half pedal', 'FC3A, no half pedal', 'FC4A / FC5', 'FC7']) })); a(Y, o + 1, `Foot pedal ${n} selects`, own('Pedals', { max: 2, options: choices(['nothing', 'the next Live Set Sound', 'the previous Live Set Sound']) })); });
a(Y, 0x0e, 'Output gain', own('Audio', { ...about64(-8, 8), format: (v) => `${v > 64 ? '+' : ''}${3 * (v - 64)} dB`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? 64 + Math.round(v / 3) : undefined; } })); a(Y, 0x33, 'Input', own('Audio', { max: 1, options: choices(['microphone', 'line']) }));
a(Y, 0x31, 'USB audio volume', own('Audio')); a(Y, 0x32, 'Bluetooth volume', own('Audio')); a(Y, 0x34, 'USB audio loopback', on('Audio', { help: 'On: the sound of the computer goes back to it with that of the unit.' })); a(Y, 0x36, 'Speaker EQ', own('Speakers', { max: 1, options: choices(['normal (on a stand)', 'table']) })); a(Y, 0x37, 'Speakers with headphones', own('Speakers', { max: 1, options: choices(['off by themselves', 'by the SPEAKERS switch']) }));
a(Y, 0x28, 'Page', own('At power on', { max: 19, options: range(20).map((i) => [i, String(i + 1)]) })); a(Y, 0x29, 'Sound', own('At power on', { max: 7, options: range(8).map((i) => [i, String(i + 1)]) }));
a(Y, 0x1c, 'Knobs and sliders', panel('Panel', { max: 1, options: choices(['jump', 'catch']), help: 'Catch: a knob works from the point where it meets the value.' })); a(Y, 0x2e, 'New voice resets filter and envelope', pon('Panel')); a(Y, 0x2f, 'New voice resets effect switches', pon('Panel'));
a(Y, 0x1e, 'Display', pon('Display', { help: 'Off: the top screen is dark.' })); a(Y, 0x1f, 'Contrast', panel('Display', about64(-10, 10))); a(Y, 0x1b, 'Shows knob values', pon('Display'));
['Live Set', 'Organ', 'Filter and envelope', 'Drive and effect', 'Delay and reverb', 'Equalizer'].forEach((t, i) => a(Y, 0x20 + i, t, pon('Panel lock', { help: 'On: the panel lock locks it.' })));
eqRows(a, 'eq', { section: 'eq', group: 'Master EQ' }, HZ3);
export const SYSTEM_PARAMS = sys.params;
export function systemInit() {
  const d = new Uint8Array(SYSTEM.size), e = SYSTEM.at('eq');
  d.set([0, 4, 0, 0, 64, 64, 1, 1, 0, 0, 0, 0, 64], 2); d.set([0, 64, 1, 1, 0, 1, 1], 0x10); d.set([1, 0, 0, 1, 64, 1, 1, 1, 1, 1, 1], 0x1b); d.set([0, 0, 0, 0, 3, 0, 1, 1, 0, 64, 64, 1], 0x28);
  d.set([64, 0x0c], e); d.set([64, 0x22], e + 8); d.set([64, 0x30], e + 16); return d;
}

/** The controllers of the panel (MIDI control on): [key of the setting, how many steps]. */
export const PANEL = { 91: ['common_2e', 0], 92: ['common_2a', 0], 93: ['common_29', 0] };
for (const [o, ...cc] of PART_CC) cc.forEach((c, s) => { PANEL[c] = [`part${s}_${hex(o)}`, 0]; });
export const EQ_PANEL = { 88: ['eq_10', 25], 89: ['eq_08', 25], 90: ['eq_00', 25] };
/** Controller 9: slow under 64, stop at 64, fast above. */
export const takeRotary = (raw, d) => { if (raw[1] !== 9) return false; const o = cAt(0x30), v = raw[2] === 64 ? [d[o], 1] : [raw[2] > 64 ? 1 : 0, 0]; if (d[o] === v[0] && d[o + 1] === v[1]) return false; d.set(v, o); return true; };
