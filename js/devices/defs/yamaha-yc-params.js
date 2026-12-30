// Yamaha YC88 / YC73 / YC61: every setting its program takes over MIDI, version 2.00 (docs/devices/yamaha-yc61.md).
import { noteText, noteValue } from './yamaha-motif-show.js';
import { FEET } from './yamaha-reface-yc-tone.js';
import { layoutOf, paramList, choices, SWITCH, about64, PAN, CHANNELS, TUNE, NOTES, TEMPO, GAIN, eq3, takeMasterEq, zones, zoneStart } from './yamaha-stage.js';
import { SPEED, ACCEL } from './yamaha-stage-rotary.js';
import { knobOf } from './yamaha-stage-fx.js';
import { CATEGORIES, ORGANS, VOICES as TABLE, isFM } from './yamaha-yc-data.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), hex = (n) => n.toString(16).padStart(2, '0');
export const PARTS = ['Organ', 'Keys A', 'Keys B'];
/** Every voice of the unit by its number: the organs and the voices of the two keys sections. */
export const VOICES = Object.assign(TABLE.map((v) => v?.name), Object.fromEntries(ORGANS)), isOrgan = (v) => ORGANS.some(([n]) => n === v), groupOf = (v) => (isOrgan(v) ? 'Organ' : TABLE[v]?.group);
export const SOUND = layoutOf([
  ['version', [0, 0x7f, 0], 4, { optional: true, start0: [1, 0, 0, 0] }], ['eq', [0x20, 0x40, 0], 20, { optional: true, start0: Object.assign(Array(20).fill(0), { 0: 64, 8: 64, 9: 0x1c, 16: 64 }), when: (d) => !!d[0x28] }], ['common', [0x46, 0, 0], 72], // (28: the Live Set EQ switch in this layout)
  ...range(4).map((z) => [`zone${z}`, [0x4a, z, 0], 16]), ['organ', [0x50, 0, 0], 36], ['upper', [0x50, 0x10, 0], 20], ['lower', [0x50, 0x11, 0], 20], ...range(2).map((s) => [`keys${s}`, [0x60, s, 0], 58]),
]);
export const SYSTEM = layoutOf([['system', [0x20, 0, 0], 49], ['eq', [0x20, 0x40, 0], 20]]);

// ------------------------------------------------------------------ voices: the organ has its own; a keys section a category and a voice number for each of the four
const keysAt = (s) => SOUND.at(`keys${s}`), O = SOUND.at('organ'), two = (d, o) => d[o] << 7 | d[o + 1], putTwo = (d, o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, inCat = (v, c) => TABLE[v]?.cat === c;
export const categoryAt = (d, s) => Math.min(3, d[keysAt(s)]);
const kept = (d, s, c) => { const v = two(d, keysAt(s) + 1 + 2 * c); return inCat(v, c) ? v : CATEGORIES[c][1][0][0]; }, putKeys = (d, s, v) => { const c = TABLE[v].cat; d[keysAt(s)] = c; putTwo(d, keysAt(s) + 1 + 2 * c, v); };
/** Sections counted 0 organ, 1 keys A, 2 keys B. */
export const voiceAt = (d, i) => (i ? kept(d, i - 1, categoryAt(d, i - 1)) : two(d, O));
export const putVoice = (d, i, v) => { if (i && TABLE[v]) putKeys(d, i - 1, v); else if (!i && isOrgan(v)) putTwo(d, O, v); };
const isTone = (d) => two(d, O) < 3 || two(d, O) === 190;
/** The F organs have one vibrato / chorus switch for both manuals: choosing one copies the upper one, and each moves the other. */
const VIB = ['upper', 'lower'].map((b) => SOUND.at(b, 0x12)), linkVib = (from) => (d) => { if (!isTone(d)) d[VIB[1 - from]] = d[VIB[from]]; };

// ------------------------------------------------------------------ effects
const COMMON_FX = 'G Chorus|SPX Chorus|Symphonic|816 Chorus|VCM Flanger|Cross FB Flanger|VCM Stereo Phaser|Small Phaser|Max90|Dual Phaser|Tremolo|Auto Pan|Simple Rotary|British Combo|British Lead|Small Stereo|Compressor|Auto Wah|Touch Wah|Pedal Wah|Cross Delay|Tempo Delay|Digital Delay|Analog Delay|Looper Delay|Room Reverb|Hall Reverb|Reverse Reverb|Lo-Fi|Ring Modulator|Slicer|LP Filter|Damper Resonance|Harmonic Enhancer|Tone Control|1 Band EQ Narrow|1 Band EQ Wide|GS1 Ensemble'.split('|');
const pick = (no) => choices(COMMON_FX).filter(([i]) => !no.includes(i));

// ------------------------------------------------------------------ what lever and pedals can move
/** Controllers of the keys sections: [offset, A, B, name]. */
export const KEYS_CC = [[0x0e, 18, 27, 'volume'], [0x0f, 19, 28, 'tone'], [0x11, 20, 29, 'envelope'], [0x13, 21, 30, 'filter'], [0x2f, 22, 31, 'effect 1 depth'], [0x30, 23, 68, 'effect 1 rate'], [0x33, 24, 69, 'effect 2 depth'], [0x34, 25, 70, 'effect 2 rate'], [0x39, 82, 83, 'reverb depth']];
const CC = { 1: 'Modulation', 4: 'Pedal wah', 7: 'All volume', 11: 'Expression', 13: 'Organ volume', 14: 'Organ pre-drive', 64: 'Sustain', 66: 'Sostenuto', 67: 'Soft', 79: 'Effect rate', 80: 'Speaker / amp tone', 81: 'Organ reverb depth', 85: 'Rotary slow / fast', 87: 'Master EQ high', 88: 'Master EQ mid', 89: 'Master EQ frequency', 90: 'Master EQ low', 91: 'All reverb depth', 93: 'Speaker / amp drive', 94: 'Effect depth' };
for (const [, a, b, t] of KEYS_CC) { CC[a] = `Keys A ${t}`; CC[b] = `Keys B ${t}`; }
FEET.forEach((f, i) => { CC[102 + i] = `Upper drawbar ${f}`; CC[111 + i] = `Lower drawbar ${f}`; });
const assign = (last, no = []) => [[0, 'off'], ...range(last).filter((i) => !no.includes(i + 1)).map((i) => [i + 1, `${i + 1}${CC[i + 1] ? ` ${CC[i + 1]}` : ''}`])], MOVES = { max: 120, options: [...assign(119, [64, 66]), [120, 'USB audio volume']] }; // (a lever or pedal cannot be a sustain or sostenuto switch)

// ------------------------------------------------------------------ the sound
const note = { format: noteText, parse: (t) => noteValue(t) ?? undefined }, keys = (min = 0) => ({ min, max: 127, ...note });
const made = paramList(SOUND), { add } = made, C = 'common', com = (group, more = {}) => ({ section: C, group, ...more }), cAt = (o) => SOUND.at(C, o), list = (texts, more = {}) => ({ max: texts.length - 1, options: choices(texts), ...more });
const tempoFx = (d) => d[cAt(0x2b)] === 21;
add(C, 0x15, 'Transpose', com('Keyboard', { ...about64(-12, 12), help: 'Semitones; the MIDI output stays as it is.' })); add(C, 0x16, 'Split point', com('Keyboard', { ...keys(1), help: 'The lowest key of the right hand.' }));
add(C, 0x2a, 'Effect', com('Effect', SWITCH)); add(C, 0x2c, 'Section', com('Effect', list(PARTS, { help: 'The section that goes through this effect.' }))); add(C, 0x2b, 'Type', com('Effect', { max: 37, options: pick([22, 32]) }));
[1, 2].forEach((n) => add(C, 0x2c + n, n > 1 ? 'Rate' : 'Depth', com('Effect', { dynamic: knobOf(COMMON_FX, cAt(0x2b), n - 1) }))); add(C, 0x2f, 'Tempo time', com('Effect', list(NOTES, { dynamic: (d) => ({ hidden: !tempoFx(d) }) }))); add(C, 0x13, 'Tempo', com('Effect', { ...TEMPO(cAt(0x13)), dynamic: (d) => ({ hidden: !tempoFx(d) }) }));
add(C, 0x30, 'Looper records', com('Effect', { ...SWITCH, dynamic: (d) => ({ hidden: d[cAt(0x2b)] !== 24 }) }));
add(C, 0x26, 'Reverb', com('Reverb', { ...SWITCH, help: 'Each section has its own depth.' })); add(C, 0x27, 'Depth knob sets', com('Reverb', list(['all sections', ...PARTS])));
const EQG = com('Live Set EQ'), ownEq = (d) => ({ hidden: !d[cAt(0x10)] }), eqAdd = (b, o, label, more) => add(b, o, label, { ...more, dynamic: ownEq });
add(C, 0x10, 'Live Set EQ', { ...EQG, ...SWITCH, after: takeMasterEq(SYSTEM.at('eq'), SOUND.at('eq')), help: 'On: this sound has its own equalizer; the EQ knobs of the unit then set it.' }); eqAdd('eq', 0x13, 'Equalizer', { ...EQG, ...SWITCH }); eq3(eqAdd, 'eq', EQG);
const amp = (group, more = {}) => ({ section: 'amp', group, ...more }), speeds = (o, t, r) => add(C, o, t, amp('Rotary speaker: speed', r));
add(C, 0x31, 'Speaker / amp', amp('Speaker / amp', SWITCH)); add(C, 0x33, 'Section', amp('Speaker / amp', list(PARTS, { help: 'The section that goes through the speaker or amplifier.' }))); add(C, 0x32, 'Type', amp('Speaker / amp', list(['Rotary Speaker A', 'Rotary Speaker B', 'UK Lead', 'UK Crunch', 'US Double', 'US Case']))); add(C, 0x34, 'Drive', amp('Speaker / amp')); add(C, 0x35, 'Tone', amp('Speaker / amp'));
add(C, 0x36, 'Speed', amp('Rotary speaker', list(['slow', 'fast']))); add(C, 0x37, 'Rotation', amp('Rotary speaker', SWITCH)); add(C, 0x38, 'Horn', amp('Rotary speaker')); add(C, 0x39, 'Rotor', amp('Rotary speaker')); add(C, 0x42, 'Sound', amp('Rotary speaker', list(['stereo', 'mono'])));
speeds(0x3c, 'Horn slow', SPEED.hornSlow); speeds(0x3d, 'Rotor slow', SPEED.rotorSlow); speeds(0x3a, 'Horn fast', SPEED.hornFast); speeds(0x3b, 'Rotor fast', SPEED.rotorFast);
['Horn, faster', 'Rotor, faster', 'Horn, slower', 'Rotor, slower'].forEach((t, i) => add(C, 0x3e + i, t, amp('Rotary speaker: how fast it changes', ACCEL)));
add(C, 0x43, 'Background noise', amp('Rotary speaker: extras', SWITCH)); add(C, 0x44, 'Noise level', amp('Rotary speaker: extras')); [1, 2].forEach((n) => add(C, 0x44 + n, `Slot ${n === 1 ? 'A' : 'B'} holds`, amp('Rotary speaker: extras', list(['Studio', 'Classic', 'Overdrive'], { help: 'The kind of rotary speaker behind A and B.' }))));

const o = (group, more = {}) => ({ section: 'part0', group, ...more }), tone = (more = {}) => ({ ...more, dynamic: (d) => ({ hidden: !isTone(d) }) }), fm = (more = {}) => ({ ...more, dynamic: (d) => ({ hidden: isTone(d) }) }), G = 'organ';
add(G, 2, 'Section', o('Voice', SWITCH)); add(G, 0, 'Voice', o('Voice', { size: 2, id: 'v', options: ORGANS, max: 190, get: (d) => two(d, O), set: (d, v) => putTwo(d, O, v), after: linkVib(0), help: 'H1 to H4: organs with tone wheels. F1 to F6: transistor organs, played by the FM engine.' }));
add(G, 5, 'Volume', o('Voice')); add(G, 6, 'Pre-drive', o('Voice')); add(G, 7, 'Pan', o('Voice', { ...PAN, min: 1 })); add(G, 0x23, 'Reverb depth', o('Voice'));
add(G, 4, 'Plays', o('Keyboard', { ...list(['lower and upper', 'upper', 'lower']), min: 1, max: 3, options: choices(['lower and upper', 'upper', 'lower'], 1) })); add(G, 0x10, 'Outside keyboard', o('Keyboard', list(['both keyboards', 'only the outside one', 'two manuals, outside: upper', 'two manuals, outside: lower', 'only the own keys'], { help: 'Which keys play the organ: those of the unit, or a keyboard at MIDI IN.' })));
[['upper', 'Upper'], ['lower', 'Lower']].forEach(([b, t], m) => { FEET.forEach((f, i) => add(b, 4 + i, f, o(`${t} drawbars`, { control: 'drawbar' }))); add(b, 2, 'Octave', o(`${t} manual`, about64(-2, 2))); add(b, 0x12, 'Vibrato / chorus', o(`${t} manual`, { ...SWITCH, after: linkVib(m) })); add(b, 0x0d, 'Light', o(`${t} manual`, list(['White', 'Red', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta'], { help: 'The colour of the drawbar lights.' }))); });
add(G, 0x13, 'Percussion', o('Percussion', tone(SWITCH))); add(G, 0x14, 'Harmonic', o('Percussion', tone(list(['3rd', '2nd'])))); add(G, 0x15, 'Decay', o('Percussion', tone(list(['slow', 'fast'])))); add(G, 0x16, 'Volume', o('Percussion', tone(list(['soft', 'normal'])))); add(G, 0x17, "Takes the 1' drawbar", o('Percussion', tone({ ...SWITCH, help: "On: the 1' drawbar is silent while the percussion plays, as on the old organ." })));
add(G, 0x1a, 'Vibrato / chorus type', o('Sound', list(['V1', 'C1', 'V2', 'C2', 'V3', 'C3'], { help: 'V: vibrato, C: chorus; for both manuals.' }))); add(G, 0x1c, 'Leakage', o('Sound')); add(G, 0x1d, 'Key click', o('Sound')); add(G, 0x1f, 'Expression moves', o('Sound', list(['drive and volume', 'volume']))); add(G, 0x21, 'Colours of the F lights', o('Sound', list(['one', 'two', 'three'])));
add(G, 8, 'Pitch bend range', o('Controllers', { ...about64(-24, 24), help: 'Semitones' })); add(G, 9, 'Vibrato depth', o('Controllers', { help: 'By the modulation lever.' })); add(G, 0x0a, 'Vibrato speed', o('Controllers', about64(-64, 63))); add(G, 0x0b, 'Vibrato at rest', o('Controllers', fm({ help: 'How much vibrato sounds without the lever.' })));
['expression', 'sustain', 'sostenuto'].forEach((t, i) => add(G, 0x0c + i, `Takes ${t}`, o('Controllers', SWITCH))); add(G, 3, 'Drawbars set', o('Panel of the unit', list(['upper', 'lower'])));

for (const s of range(2)) {
  const b = `keys${s}`, k = keysAt(s), g = (group, more = {}) => ({ section: `part${s + 1}`, group, ...more }), only = (more = {}) => ({ ...more, dynamic: (d) => ({ hidden: !isFM(voiceAt(d, s + 1)) }) });
  const listOf = (c) => CATEGORIES[c][1].map(([n, group, t]) => [n, group === t || t.startsWith(group) ? t : `${group}: ${t}`]);
  add(b, 0x0a, 'Section', g('Voice', SWITCH)); add(b, 0, 'Category', g('Voice', { max: 3, options: CATEGORIES.map(([t], c) => [c, t]), get: (d) => categoryAt(d, s), set: (d, c) => putKeys(d, s, kept(d, s, c)), bytes: (d) => [[k, 1], [k + 1 + 2 * d[k], 2]] }));
  add(b, 1, 'Voice', g('Voice', { id: 'v', size: 2, max: 199, options: CATEGORIES.flatMap((_, c) => listOf(c)), get: (d) => voiceAt(d, s + 1), set: (d, v) => putKeys(d, s, v), bytes: (d) => [[k, 1], [k + 1 + 2 * d[k], 2]], dynamic: (d) => ({ options: listOf(categoryAt(d, s)) }) }));
  add(b, 0x0e, 'Volume', g('Voice')); add(b, 0x0f, 'Tone', g('Voice')); add(b, 0x0d, 'Pan', g('Voice', { ...PAN, min: 1 })); add(b, 0x39, 'Reverb depth', g('Voice'));
  add(b, 0x0b, 'Split', g('Keyboard', list(['both hands', 'left hand', 'right hand']))); add(b, 0x0c, 'Octave', g('Keyboard', about64(-2, 2))); add(b, 0x2a, 'Outside keyboard', g('Keyboard', list(['both keyboards', 'only the outside one', 'only the own keys'], { help: 'Which keys play this section: those of the unit, or a keyboard at MIDI IN.' })));
  add(b, 0x11, 'Envelope', g('Envelope and filter')); add(b, 0x12, 'Envelope knob moves', g('Envelope and filter', list(['attack, decay, release A', 'attack, decay, release B', 'attack', 'decay', 'release', 'attack, release A', 'attack, release B', 'attack against release', 'decay, release', 'attack, decay A', 'attack, decay B']))); add(b, 0x13, 'Filter', g('Envelope and filter')); add(b, 0x14, 'Filter knob moves', g('Envelope and filter', list(['cutoff, no resonance', 'cutoff, more resonance', 'cutoff, less resonance A', 'cutoff, less resonance B', 'cutoff, less resonance C', 'cutoff, boost A', 'cutoff, boost B'])));
  [[0x2d, 'Effect 1'], [0x31, 'Effect 2']].forEach(([e, t]) => { add(b, e, t, g(t, SWITCH)); add(b, e + 1, 'Type', g(t, { max: 37, options: pick([21, 24]) })); [1, 2].forEach((n) => add(b, e + 1 + n, n > 1 ? 'Rate' : 'Depth', g(t, { dynamic: knobOf(COMMON_FX, k + e + 1, n - 1) }))); });
  add(b, 0x15, 'Depth', g('Touch', { help: '0: every key as loud as the others.' })); add(b, 0x16, 'Offset', g('Touch', { help: '64: velocities as you play them.' }));
  add(b, 0x17, 'Voices', g('FM unison', only(list(['off', '2', '4'])))); add(b, 0x18, 'Detune', g('FM unison', only({ max: 15 }))); add(b, 0x19, 'Spread', g('FM unison', only({ max: 15 })));
  add(b, 0x1c, 'Mono / poly', g('Mono and portamento', list(['mono', 'poly']))); add(b, 0x1d, 'Portamento', g('Mono and portamento', SWITCH)); add(b, 0x1e, 'Time', g('Mono and portamento')); add(b, 0x1f, 'Mode', g('Mono and portamento', list(['fingered', 'full-time']))); add(b, 0x20, 'Time as', g('Mono and portamento', list(['rate', 'time'], { help: 'Rate: always the same speed. Time: always the same time.' })));
  add(b, 0x21, 'Pitch bend range', g('Controllers', { ...about64(-24, 24), help: 'Semitones' })); add(b, 0x22, 'Vibrato depth', g('Controllers', { help: 'By the modulation lever.' })); add(b, 0x23, 'Vibrato speed', g('Controllers', about64(-64, 63))); add(b, 0x24, 'Vibrato at rest', g('Controllers', { help: 'How much vibrato sounds without the lever.' }));
  ['expression', 'sustain', 'sostenuto', 'soft'].forEach((t, i) => add(b, 0x26 + i, `Takes ${t}`, g('Controllers', SWITCH))); add(b, 0x10, 'Knob sets', g('Panel of the unit', list(['envelope', 'filter'])));
  CATEGORIES.forEach(([t, l], c) => { const n = l.map(([v]) => v); add(b, 1 + 2 * c, t, g('Voice kept in each category', { size: 2, id: 'k', min: Math.min(...n), max: Math.max(...n), options: listOf(c), get: (d) => kept(d, s, c), set: (d, v) => putTwo(d, k + 1 + 2 * c, v) })); });
}
const ctl = (group, more = {}) => ({ section: 'control', group, ...more });
[[0x19, 'Modulation lever'], [0x1c, 'Foot controller 1'], [0x1f, 'Foot controller 2']].forEach(([x, t], i) => { const g = ctl(t); if (!i) add(C, 0x18, 'Pitch bend lever', ctl(t, { ...list(['bends the pitch', 'rotary slow / fast']), group: 'Pitch bend lever' })); add(C, x, 'Moves', { ...g, ...MOVES }); add(C, x + 1, 'Lowest value', g); add(C, x + 2, 'Highest value', g); });
add(C, 0x22, 'Sustain pedal', ctl('Sustain pedal', list(['sustain', 'rotary slow / fast']))); add(C, 0x25, 'Shown keys section', ctl('Panel of the unit', list(['Keys A', 'Keys B'])));
add(C, 0x11, 'Master keyboard', { section: 'zones', group: 'Master keyboard', ...SWITCH }); add(C, 0x12, 'Detailed settings', { section: 'zones', group: 'Master keyboard', ...SWITCH, help: 'Off: the unit does not show the settings of the MIDI sound and the transmit switches.' });
zones(add, SOUND, keys(), [[0x0c, ['Bank select', 'Program change', 'Volume', 'Pan', 'Notes']], [0x0d, ['Pitch bend', 'Modulation', 'Foot controller 1', 'Foot controller 2', 'Foot switch', 'Sustain']]]);
export const SOUND_PARAMS = made.params;

export function soundInit() {
  const d = new Uint8Array(SOUND.size), c = cAt(0);
  for (const b of SOUND.blocks) if (b.start0) d.set(b.start0, b.start);
  'Init Sound     '.split('').forEach((t, i) => { d[c + i] = t.charCodeAt(0); });
  d.set([2, 0, 0, 0, 9, 0x30, 64, 55, 0, 0, 1, 0, 127, 11, 0, 127, 4, 0, 127, 0], c + 0x0f); d.set([0, 1, 0], c + 0x25); d.set([0, 0, 1, 64, 64, 11, 1, 0, 0, 0, 0, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 0, 1, 0], c + 0x2a); zoneStart(d, SOUND);
  d.set([1, 62, 0, 0, 1, 100, 0, 64, 66, 10, 64, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1], O); d.set([5, 0, 64, 64, 0, 0, 0, 2, 0, 20], O + 0x1a);
  ['upper', 'lower'].forEach((b, i) => { const u = SOUND.at(b); d[u + 2] = 64; d.set([127, 127, 127], u + 4); d[u + 0x0d] = i; });
  for (const s of range(2)) { const k = keysAt(s); CATEGORIES.forEach(([, l], i) => putTwo(d, k + 1 + 2 * i, l[0][0])); d.set([2, s ? 0 : 1, 0, 64, 64, 100, 64, 0, 64, 0, 64, 0, 64, 64, 0, 0, 0, 0, 0, 1, 0, 64, 1, 0, 66, 10, 64, 0, 0, 1, 1, 1, 1], k + 9); d.set([64, 64], k + 0x2f); d.set([64, 64], k + 0x33); d[k + 0x39] = 20; }
  return d;
}

// ------------------------------------------------------------------ the system
const sys = paramList(SYSTEM), a = sys.add, own = (group, more = {}) => ({ section: 'settings', group, ...more }), on = (group, more = {}) => own(group, { ...SWITCH, ...more }), Y = 'system', panel = (group, more = {}) => ({ section: 'panel', group, ...more }), pon = (group, more = {}) => panel(group, { ...SWITCH, ...more });
a(Y, 2, 'Master tune', own('Tuning', TUNE(SYSTEM.at(Y, 2)))); a(Y, 6, 'Octave', own('Tuning', about64(-3, 3))); a(Y, 7, 'Transpose', own('Tuning', about64(-12, 12)));
a(Y, 0x0a, 'Transmit channel', own('MIDI', { options: [...CHANNELS, [127, 'off']] })); a(Y, 0x0b, 'Receive channel', own('MIDI', { max: 16, options: [...CHANNELS, [16, 'all']] }));
a(Y, 9, 'Local control', on('MIDI', { help: 'Off: the keys do not play the unit itself.' })); a(Y, 0x12, 'Bank select', on('MIDI')); a(Y, 0x13, 'Program change', on('MIDI'));
a(Y, 0x0c, 'Knobs over MIDI', own('MIDI', list(['off', 'on', 'invert'], { help: 'MIDI Control on the unit. On: the panel sends controllers and follows them, so this page follows the panel.' }))); a(Y, 8, 'Controllers at a new sound', own('MIDI', list(['hold', 'reset'])));
a(Y, 0x15, 'MIDI sockets', own('MIDI ports', list(['USB port 2', 'this unit'], { control: 'list', help: 'USB port 2: the sockets work as a MIDI interface of the computer.' }))); a(Y, 0x16, 'USB', on('MIDI ports'));
a(Y, 0x10, 'Touch curve', own('Keyboard', list(['normal', 'soft', 'hard', 'wide', 'fixed']))); a(Y, 0x11, 'Fixed velocity', own('Keyboard', { min: 1, dynamic: (d) => ({ hidden: d[SYSTEM.at(Y, 0x10)] !== 4 }) })); a(Y, 0x0d, 'A section switched off', own('Keyboard', list(['stops at once', 'stops with the next key'], { help: 'Section SW Mode on the unit.' })));
a(Y, 0x2c, 'Foot switch', own('Pedals', { max: 121, options: [...assign(119), [120, 'next Live Set Sound'], [121, 'previous Live Set Sound']] })); a(Y, 0x30, 'Sustain pedal', own('Pedals', list(['FC3, half pedal', 'FC3, no half pedal', 'FC4 / FC5'])));
a(Y, 0x0e, 'Output gain', own('Audio', GAIN)); a(Y, 0x2f, 'USB audio volume', own('Audio'));
a(Y, 0x2a, 'Page', own('At power on', { max: 39, options: range(40).map((i) => [i, String(i + 1)]) })); a(Y, 0x2b, 'Sound', own('At power on', { max: 7, options: range(8).map((i) => [i, String(i + 1)]) }));
a(Y, 0x27, 'Rotary speed at a new sound', own('At a new sound', list(['as the sound has it', 'stays'], { help: 'Rotary Speaker Speed on the unit: Change or Hold.' }))); a(Y, 0x2d, 'New voice resets envelope and filter', on('At a new sound', { help: 'For a voice you choose on the unit.' })); a(Y, 0x28, 'Section hold', on('At a new sound', { help: 'Hold a section switch to keep its settings when the sound changes.' }));
a(Y, 0x1f, 'Drawbars', panel('Panel', list(['jump', 'catch'], { help: 'Catch: a drawbar works from the point where it meets the value.' }))); a(Y, 0x20, 'Voice switches', panel('Panel', list(['normal', 'reversed'])));
a(Y, 0x19, 'Section lamps', pon('Always lit')); a(Y, 0x1a, 'Effect lamps', pon('Always lit')); a(Y, 0x1b, 'Display', pon('Display', { help: 'Off: the top screen is dark.' })); a(Y, 0x22, 'Contrast', panel('Display', { min: 1, max: 63 })); a(Y, 0x1e, 'Shows knob values', pon('Display')); a(Y, 0x29, 'Live Set view', panel('Display', list(['closes', 'stays'], { help: 'What the list of eight sounds does when you choose one.' })));
['Live Set', 'Organ and keys', 'Effect, speaker, reverb', 'Master EQ'].forEach((t, i) => a(Y, 0x23 + i, t, pon('Panel lock', { help: 'On: [PANEL LOCK] locks it.' })));
{ const g = { section: 'eq', group: 'Master EQ' }; a('eq', 0x13, 'Equalizer', { ...g, ...SWITCH }); eq3(a, 'eq', g); }
export const SYSTEM_PARAMS = sys.params;
export function systemInit() {
  const d = new Uint8Array(SYSTEM.size), e = SYSTEM.at('eq');
  d.set([0, 4, 0, 0, 64, 64, 1, 1, 0, 0, 0, 0, 64], 2); d.set([0, 64, 1, 1, 0, 1, 1], 0x10); d.set([1, 1, 1], 0x19); d[0x1e] = 1; d[0x22] = 32; d.set([1, 1, 1, 1], 0x23); d.set([120, 1, 0, 64], 0x2c);
  d[e] = 64; d[e + 8] = 64; d[e + 9] = 0x1c; d[e + 16] = 64; return d;
}

/** The controllers of the panel (MIDI Control on): [key of the setting, how many steps]. */
export const PANEL = { 13: ['organ_05', 0], 14: ['organ_06', 0], 79: ['common_2e', 0], 80: ['common_35', 0], 81: ['organ_23', 0], 93: ['common_34', 0], 94: ['common_2d', 0] };
for (const [x, ...cc] of KEYS_CC) [cc[0], cc[1]].forEach((c, s) => { PANEL[c] = [`keys${s}_${hex(x)}`, 0]; });
range(9).forEach((i) => { PANEL[102 + i] = [`upper_${hex(4 + i)}`, 0]; PANEL[111 + i] = [`lower_${hex(4 + i)}`, 0]; });
export const EQ_PANEL = { 87: ['eq_10', 25], 88: ['eq_08', 25], 89: ['eq_09', 41], 90: ['eq_00', 25] };
/** Controller 85: slow under 64, stop at 64 (the speed stays), fast above. */
export const takeRotary = (raw, d) => { if (raw[1] !== 85) return false; const x = cAt(0x36), v = raw[2] === 64 ? [d[x], 0] : [raw[2] > 64 ? 1 : 0, 1]; if (d[x] === v[0] && d[x + 1] === v[1]) return false; d.set(v, x); return true; };
