// Yamaha CP88 / CP73: every setting its program takes over MIDI, version 2.00 (docs/devices/yamaha-cp88.md).
import { noteText, noteValue } from './yamaha-motif-show.js';
import { layoutOf, paramList, choices, SWITCH, about64, PAN, CHANNELS, TUNE, NOTES, TEMPO, GAIN, eq3, takeMasterEq, zones, zoneStart } from './yamaha-stage.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
export const SECTIONS = ['Piano', 'E.Piano', 'Sub'];
/** The voices: four categories in each section, in the order of the voice list of the unit. */
export const CATEGORIES = [
  ['Grand Piano', 'CFX|Imperial|S700|Digi Piano'], ['Upright Piano', 'U1|SU7'], ['CP', 'CP80 1|CP80 2'], ['Layered Piano', 'Piano Strings|Piano Synth'],
  ['Rd', '78Rd|75Rd Funky|73Rd'], ['Wr', 'Wr Warm|Wr Bright'], ['Clv', 'Clavi B|Clavi S|Harpsichord'], ['DX', 'DX Legend|DX Woody|DX FTine|DX 7 II|DX Mellow|DX Crisp'],
  ['Pad / Strings', 'Mellow Pad|Spectrum|Back Pad|Air Choir|Natural Str|Warm Strings|OB Strings|Section Str'], ['Organ', 'Bright Bars|Click Organ|Draw Organ 1|All Bars Out|Draw Organ 2|60s Combo|Compact|Panther|Pipe Organ 1|Pipe Organ 2'],
  ['Chromatic Perc.', 'Glocken|Vibraphone|Xylophone|Marimba|Brightness|Nice Bell|Stack Bell'], ['Others', 'Syn Lead 1|Syn Lead 2|Syn Bass|E.Bass|A.Bass|Steel Gt|Clean Gt|Syn Brass'],
].map(([name, l]) => [name, l.split('|')]);
/** Added since version 1.0: category and name, in the order of their numbers in the unit (57 to 128). */
const ADDED = '0 C7|4 67Rd Dark|4 67Rd Bright|5 Wr Wide|8 Fat Saw Pad|8 Noble Pad|8 Pop Pad|8 Analog Pad|8 Itopia|8 Marcato Str|8 Slow Str|8 Tape Str|8 Oct Syn Str|10 Jazz Vibes|10 Marimba 2|10 Kalimba|10 Heaven Bell|11 Sine Lead|11 Sync Saw|11 Dirty Hook|11 Classic Mini|11 Funky Mini|11 Nu Mini|11 80s Pop Bass|11 Sub Bass|11 Unison Bass|11 Finger Bass|11 Brass|11 Syn Brass 2|11 OB Brass 1|11 OB Brass 2|11 Jazz Flute|11 Tape Flute|11 Harmonica|0 CF3|4 73Rd Studio|4 74Rd Stage|0 Nashville C3|0 Live CF3|8 Angel Pad|8 Mystic Pad|8 JP Strings|8 Pop Syn Str|8 Fast Strings|8 Pizzicato|9 Accordion|11 Classic Gt|11 Steel Gt 2|11 Sf. Brass|0 Hamburg Grand|1 Felt Piano|8 Dark Light|8 Digi Pad|8 Lite Strings|8 Unison Str|8 Violin|8 Cello|9 Musette|11 12Strings Gt|11 Clean Gt 2|11 Syn Brass 3|11 Horn|11 Sax Section|11 Soprano Sax|11 Alto Sax|11 Tenor Sax|11 Baritone Sax|11 Soft Square|11 Calliope Lead|11 1o1 Bass|0 CFX2|0 Imperial+'.split('|').map((t) => [parseInt(t, 10), t.replace(/^\d+ /, '')]);
/** Every voice by its number through the whole unit (0-128): [category, number in it, name]. */
const TABLE = CATEGORIES.flatMap(([, l], c) => l.map((t, i) => [c, i, t]));
for (const [c, t] of ADDED) { TABLE.push([c, CATEGORIES[c][1].length, t]); CATEGORIES[c][1].push(t); }
export const VOICES = TABLE.map(([, , t]) => t);
const idOf = CATEGORIES.map(() => []); TABLE.forEach(([c, n], v) => { idOf[c][n] = v; });
const LAST = VOICES.length - 1;
export const groupOf = (v) => CATEGORIES[TABLE[v][0]][0], sectionOf = (v) => TABLE[v][0] >> 2;

const more = (n, d) => ({ optional: true, start0: Object.assign(Array(n).fill(0), d) });
// The blocks in the order of the unit; 46 01 and 50 2p came with later firmware.
export const SOUND = layoutOf([['eq', [0x20, 0x40, 0], 20, more(20, { 0: 64, 8: 64, 9: 0x1c, 16: 64 })], ['common', [0x46, 0, 0], 48], ['extra', [0x46, 1, 0], 16, more(16, { 1: 11, 2: 7, 3: 4 })], ...range(4).map((z) => [`zone${z}`, [0x4a, z, 0], 16]), ...range(3).map((s) => [`sec${s}`, [0x50, s, 0], 24]), ...range(3).map((s) => [`fx${s}`, [0x50, 0x10 + s, 0], 28]), ...range(3).map((s) => [`play${s}`, [0x50, 0x20 + s, 0], 16, more(16, { 1: 1, 3: 64, 4: 1, 8: 64 })])]);
export const SYSTEM = layoutOf([['system', [0x20, 0, 0], 48], ['eq', [0x20, 0x40, 0], 20]]);

// ------------------------------------------------------------------ voice numbers
// A section holds its category (counted through all sections, 0-11) and one voice number for each of its four categories (counted from 0 in each).
// The advanced mode has one voice number through the whole unit instead: 0-126, and 127 with a second byte for the voices from 127 on.
const secAt = (s) => SOUND.at(`sec${s}`);
export const categoryAt = (d, s) => { const c = d[secAt(s)] - 4 * s; return c >= 0 && c < 4 ? c : 0; };
const numberAt = (d, s, k) => Math.min(CATEGORIES[4 * s + k][1].length - 1, d[secAt(s) + 1 + k]);
const putAdvanced = (d, s, v) => { d[secAt(s) + 5] = Math.min(127, v); d[secAt(s) + 0x0c] = Math.max(0, v - 127); };
export const advanced = (d, s) => !!d[secAt(s) + 6];
/** The voice a section plays: 0-128, its place in VOICES. */
export const voiceAt = (d, s) => { const o = secAt(s); if (advanced(d, s)) return Math.min(LAST, d[o + 5] === 127 ? 127 + d[o + 0x0c] : d[o + 5]); const k = categoryAt(d, s); return idOf[4 * s + k][numberAt(d, s, k)]; };
/** Any voice into a section: one of another section needs the advanced mode. */
export function putVoice(d, s, v) { const o = secAt(s), [c, n] = TABLE[v]; if (sectionOf(v) !== s) { putAdvanced(d, s, v); d[o + 6] = 1; } else { d[o + 6] = 0; d[o] = c; d[o + 1 + (c & 3)] = n; } }

// ------------------------------------------------------------------ the sound
const note = { format: noteText, parse: (t) => noteValue(t) ?? undefined }, keys = (min = 0) => ({ min, max: 127, ...note });
/** What a pedal can move: controller numbers, with the names of the unit. */
const PEDAL = { 1: 'Modulation', 4: 'Pedal wah', 44: 'Piano voice (from 127 on)', 7: 'All volume', 11: 'Expression', 64: 'Sustain (switch)', 66: 'Sostenuto (switch)', 67: 'Soft', 80: 'Delay time', 85: 'Reverb time', 86: 'Master EQ switch', 87: 'Master EQ high', 88: 'Master EQ mid', 89: 'Master EQ frequency', 90: 'Master EQ low', 91: 'All reverb depth', 92: 'Delay feedback', 93: 'All delay depth', 115: 'Delay switch', 116: 'Delay type', 117: 'Reverb switch', 118: 'Depth knob section', 119: 'USB audio volume' };
const S3 = [[12, 'voice', 'volume', 'tone', 'damper resonance', 'effect switch', 'effect depth'], [18, 'voice', 'volume', 'tone', 'drive switch', 'drive depth', 'effect 1 switch', 'effect 1 depth', 'effect 1 rate', 'effect 2 switch', 'effect 2 depth', 'effect 2 speed'], [29, 'voice', 'volume', 'tone']];
S3.forEach(([from, ...l], s) => l.forEach((t, i) => { PEDAL[from + i] = `${SECTIONS[s]} ${t}`; }));
Object.assign(PEDAL, { 68: 'Sub effect switch', 72: 'Sub release', 73: 'Sub attack', 75: 'Sub effect depth', 76: 'Sub effect speed', 77: 'Piano delay depth', 78: 'E.Piano delay depth', 79: 'Sub delay depth', 81: 'Piano reverb depth', 82: 'E.Piano reverb depth', 83: 'Sub reverb depth' });
[[102, 'Piano', 'effect type'], [106, 'E.Piano', 'effect 1 type', 'effect 2 type'], [111, 'Sub', 'effect type']].forEach(([from, s, ...t]) => ['on / off', 'split', 'octave', ...t].forEach((x, i) => { PEDAL[from + i] = `${s} ${x}`; }));
const assign = (last, no = []) => [[0, 'off'], ...range(last).filter((i) => !no.includes(i + 1)).map((i) => [i + 1, `${i + 1}${PEDAL[i + 1] ? ` ${PEDAL[i + 1]}` : ''}`])], MOVES = { max: 119, options: assign(119, [64, 66]) }; // (a lever or pedal cannot be a sustain or sostenuto switch)

const made = paramList(SOUND), { add } = made, com = { section: 'common' };
add('common', 0x15, 'Transpose', { ...com, group: 'Keyboard', ...about64(-12, 12), help: 'Semitones; the MIDI output stays as it is.' }); add('common', 0x16, 'Split point', { ...com, group: 'Keyboard', ...keys(1), help: 'The lowest key of the right hand.' });
const cAt = (o) => SOUND.at('common', o), tempoDelay = (d) => d[cAt(0x25)] === 2;
add('common', 0x24, 'Delay', { ...com, group: 'Delay', ...SWITCH }); add('common', 0x25, 'Type', { ...com, group: 'Delay', max: 2, options: choices(['Analog', 'Digital', 'Tempo']) }); add('common', 0x26, 'Feedback', { ...com, group: 'Delay' }); add('common', 0x27, 'Time', { ...com, group: 'Delay', dynamic: (d) => ({ hidden: tempoDelay(d) }) });
add('extra', 1, 'Tempo time', { ...com, group: 'Delay', max: 14, options: choices(NOTES), dynamic: (d) => ({ hidden: !tempoDelay(d) }) }); add('extra', 2, 'Tempo', { ...com, group: 'Delay', ...TEMPO(SOUND.at('extra', 2)), dynamic: (d) => ({ hidden: !tempoDelay(d) }) });
add('common', 0x28, 'Reverb', { ...com, group: 'Reverb', ...SWITCH }); add('common', 0x2b, 'Time', { ...com, group: 'Reverb' });
const EQG = { ...com, group: 'Live Set EQ' }; add('common', 0x13, 'Live Set EQ', { ...EQG, ...SWITCH, after: takeMasterEq(SYSTEM.at('eq'), SOUND.at('eq')), help: 'On: this sound has its own equalizer; the EQ knobs of the unit then set it.' });
{ const eqAdd = (b, o, label, more) => add(b, o, label, { ...more, dynamic: (d) => ({ hidden: !d[cAt(0x13)] }) }); eqAdd('eq', 0x13, 'Equalizer', { ...EQG, ...SWITCH }); eq3(eqAdd, 'eq', EQG); }
[[0x14, 'Modulation lever', 0x17], [0x19, 'Foot controller 1', 0x1b], [0x1a, 'Foot controller 2', 0x1d]].forEach(([o, group, l]) => { const g = { ...com, group }; add('common', o, 'Moves', { ...g, ...MOVES }); add('common', l, 'Lowest value', g); add('common', l + 1, 'Highest value', g); });
add('common', 0x20, 'Depth knobs act on', { ...com, group: 'Delay and reverb knobs', max: 3, options: choices(['all sections', ...SECTIONS]), help: 'Which section the DEPTH knobs of delay and reverb set.' });
const PIANO_FX = ['Compressor', 'Distortion / overdrive', 'Drive', 'Chorus'], EP1 = ['Auto pan', 'Tremolo', 'Ring modulator', 'Touch wah', 'Pedal wah', 'Compressor'], EP2 = ['Chorus 1', 'Chorus 2', 'Flanger', 'Phaser 1', 'Phaser 2', 'Phaser 3'], SUB_FX = ['Chorus / flanger', 'Rotary speaker', 'Tremolo', 'Distortion / overdrive'];
const ALL = CATEGORIES.flatMap(([t, l], c) => l.map((x, i) => [idOf[c][i], `${t} ${String(i + 1).padStart(2, '0')} ${x}`]));
for (const s of range(3)) {
  const b = `sec${s}`, o = secAt(s), f = `fx${s}`, sec = { section: b }, voice = { ...sec, group: 'Voice' }, fx = (g) => ({ ...sec, group: g });
  const listOf = (c) => CATEGORIES[c][1].map((t, i) => [idOf[c][i], `${String(i + 1).padStart(2, '0')} ${t}`]);
  add(b, 7, 'Section', { ...voice, ...SWITCH });
  add(b, 0, 'Category', { ...voice, min: 4 * s, max: 4 * s + 3, options: range(4).map((k) => [4 * s + k, CATEGORIES[4 * s + k][0]]), dynamic: (d) => ({ hidden: advanced(d, s) }) });
  // the two ways a section holds its voice are one list here: the voices of the category, or any voice in the advanced mode
  add(b, 5, 'Voice', { ...voice, id: 'v', max: LAST, options: ALL, get: (d) => voiceAt(d, s), set: (d, v) => { if (advanced(d, s)) putAdvanced(d, s, v); else if (sectionOf(v) === s) putVoice(d, s, v); }, bytes: (d) => (advanced(d, s) ? [[o + 5, 1], [o + 0x0c, 1]] : [[o, 1], [o + 1 + categoryAt(d, s), 1]]), dynamic: (d) => ({ options: advanced(d, s) ? ALL : listOf(4 * s + categoryAt(d, s)) }) });
  add(b, 6, 'Advanced mode', { ...voice, ...SWITCH, set: (d, v) => { if (v && !d[o + 6]) putAdvanced(d, s, voiceAt(d, s)); d[o + 6] = v; }, help: 'On: the section plays a voice of any section.' }); // (it starts with the voice that plays, as in the unit)
  add(b, 0x0a, 'Volume', voice); add(b, 0x0b, 'Tone', { ...voice, help: '64: flat. Up: more bass and treble; down: less.' }); add(`play${s}`, 8, 'Pan', { ...voice, ...PAN, min: 1 });
  add(b, 8, 'Split', { ...sec, group: 'Keyboard', max: 2, options: choices(['both hands', 'left hand', 'right hand']) }); add(b, 9, 'Octave', { ...sec, group: 'Keyboard', ...about64(-2, 2) });
  add(b, 0x16, 'Delay send', fx('Sends')); add(b, 0x17, 'Reverb send', fx('Sends'));
  add(b, 0x0d, 'Pitch bend range', { ...fx('Controllers'), ...about64(-24, 24), help: 'Semitones' }); add(b, 0x0f, 'Vibrato depth', { ...fx('Controllers'), help: s === 2 ? 'By the modulation lever; none with the rotary speaker.' : 'By the modulation lever.' });
  ['Expression', 'Sustain', 'Sostenuto', 'Soft'].forEach((t, i) => add(b, 0x11 + i, `Takes ${t.toLowerCase()}`, { ...fx('Controllers'), ...SWITCH }));
  add('common', 0x2d + s, 'Vibrato speed', fx('Controllers')); add('common', 0x21 + s, 'Depth', { ...fx('Touch'), help: '0: every key as loud as the others.' }); add('common', [0x29, 0x2a, 0x2c][s], 'Offset', { ...fx('Touch'), help: '64: velocities as you play them.' });
  const y = `play${s}`, mono = (more = {}) => ({ ...fx('Mono and portamento'), ...more, dynamic: (d) => ({ hidden: !!d[SOUND.at(y, 1)] }) });
  add(y, 1, 'Mono / poly', { ...fx('Mono and portamento'), max: 1, options: choices(['mono', 'poly']) }); add(y, 2, 'Portamento', mono(SWITCH)); add(y, 3, 'Time', mono()); add(y, 4, 'Mode', mono({ max: 1, options: choices(['fingered', 'full-time']) })); add(y, 5, 'Time as', mono({ max: 1, options: choices(['rate', 'time']), help: 'Rate: always the same speed. Time: always the same time.' }));
  if (s === 0) { add(f, 0, 'Damper resonance', { ...fx('Damper resonance'), ...SWITCH }); add(f, 2, 'Damper control', { ...fx('Damper resonance'), help: 'How open the strings are.' }); add(f, 3, 'Dry / wet', { ...fx('Damper resonance'), min: 1, format: (v) => (v === 64 ? 'D=W' : v < 64 ? `D${64 - v}>W` : `D<W${v - 64}`), parse: (t) => { const n = parseInt((/\d+/.exec(t) ?? ['0'])[0], 10), v = />/.test(t) ? 64 - n : /</.test(t) ? 64 + n : /=/.test(t) ? 64 : n; return v >= 1 && v <= 127 ? v : undefined; } }); add(f, 4, 'Effect', { ...fx('Effect'), ...SWITCH }); add(f, 5, 'Type', { ...fx('Effect'), max: 3, options: choices(PIANO_FX) }); add(f, 6, 'Depth', fx('Effect')); }
  if (s === 1) {
    add(f, 0x10, 'Drive', { ...fx('Drive'), ...SWITCH }); add(f, 0x11, 'Amount', fx('Drive'));
    add(f, 8, 'Effect 1', { ...fx('Effect 1'), ...SWITCH }); add(f, 9, 'Type', { ...fx('Effect 1'), max: 5, options: choices(EP1) }); add(f, 0x0a, 'Depth', fx('Effect 1')); add(f, 0x0b, 'Rate', fx('Effect 1'));
    add(f, 0x0c, 'Effect 2', { ...fx('Effect 2'), ...SWITCH }); add(f, 0x0d, 'Type', { ...fx('Effect 2'), max: 5, options: choices(EP2) }); add(f, 0x0e, 'Depth', fx('Effect 2')); add(f, 0x0f, 'Speed', fx('Effect 2'));
  }
  if (s === 2) { add(f, 0x18, 'Attack', fx('Envelope')); add(f, 0x19, 'Release', fx('Envelope')); add(f, 0x14, 'Effect', { ...fx('Effect'), ...SWITCH }); add(f, 0x15, 'Type', { ...fx('Effect'), max: 3, options: choices(SUB_FX) }); add(f, 0x16, 'Depth', fx('Effect')); add(f, 0x17, 'Speed', fx('Effect')); }
  for (const k of range(4)) add(b, 1 + k, CATEGORIES[4 * s + k][0], { ...fx('Voice kept in each category'), max: CATEGORIES[4 * s + k][1].length - 1, options: CATEGORIES[4 * s + k][1].map((t, i) => [i, `${String(i + 1).padStart(2, '0')} ${t}`]) });
}
add('common', 0x11, 'Master keyboard', { section: 'zones', group: 'Master keyboard', ...SWITCH }); add('common', 0x12, 'Detailed settings', { section: 'zones', group: 'Master keyboard', ...SWITCH, help: 'Off: the unit does not show the settings of the MIDI sound and the transmit switches.' });
zones(add, SOUND, keys(), [[0x0c, ['Bank select', 'Program change', 'Volume', 'Pan', 'Notes']], [0x0d, ['Pitch bend', 'Modulation', 'Foot controller 1', 'Foot controller 2', 'Foot switch', 'Sustain']]]);
export const SOUND_PARAMS = made.params;

export function soundInit() {
  const d = new Uint8Array(SOUND.size), c = SOUND.at('common');
  'Init Sound     '.split('').forEach((t, i) => { d[c + i] = t.charCodeAt(0); });
  for (const b of SOUND.blocks) if (b.start0) d.set(b.start0, b.start);
  d[c + 0x0f] = 2; d.set([1, 64, 55, 0, 127, 11, 4, 0, 127, 0, 127], c + 0x14); d.set([64, 64, 64, 1, 0, 64, 64, 1, 64, 64, 64, 64, 64, 64, 64], c + 0x21); zoneStart(d, SOUND);
  for (const s of range(3)) {
    const o = secAt(s), f = SOUND.at(`fx${s}`);
    d[o] = 4 * s; d[f + 1] = 1;
    d.set([0, 0, s ? 0 : 1, 0, 64, s ? 64 : 127, 64, 0, 66, 0, s === 2 ? 10 : 0, 0, 1, 1, 1, 1], o + 5);
    if (!s) d[f + 3] = 25;
    for (const i of [[6], [0x0a, 0x0b, 0x0e, 0x0f, 0x11], [0x16, 0x17, 0x18, 0x19]][s]) d[f + i] = 64;
  }
  return d;
}

// ------------------------------------------------------------------ the system
const sys = paramList(SYSTEM), a = sys.add, own = (group, more = {}) => ({ section: 'settings', group, ...more }), on = (group, more = {}) => own(group, { ...SWITCH, ...more }), Y = 'system';
a(Y, 2, 'Master tune', own('Tuning', TUNE(SYSTEM.at(Y, 2)))); a(Y, 6, 'Octave', own('Tuning', about64(-3, 3))); a(Y, 7, 'Transpose', own('Tuning', about64(-12, 12)));
a(Y, 0x0a, 'Transmit channel', own('MIDI', { options: [...CHANNELS, [127, 'off']] })); a(Y, 0x0b, 'Receive channel', own('MIDI', { max: 16, options: [...CHANNELS, [16, 'all']] }));
a(Y, 9, 'Local control', on('MIDI', { help: 'Off: the keys do not play the unit itself.' })); a(Y, 0x12, 'Bank select', on('MIDI')); a(Y, 0x13, 'Program change', on('MIDI'));
a(Y, 0x0c, 'Knobs over MIDI', own('MIDI', { max: 2, options: choices(['off', 'on', 'invert']), help: 'MIDI Control on the unit. On: the panel sends controllers and follows them, so this page follows the panel.' })); a(Y, 8, 'Controllers at a new sound', own('MIDI', { max: 1, options: choices(['hold', 'reset']) }));
a(Y, 0x15, 'MIDI sockets', own('MIDI ports', { max: 1, options: choices(['USB port 2', 'this unit']), control: 'list', help: 'USB port 2: the sockets work as a MIDI interface of the computer.' })); a(Y, 0x16, 'USB', on('MIDI ports'));
a(Y, 0x10, 'Touch curve', own('Keyboard', { max: 4, options: choices(['normal', 'soft', 'hard', 'wide', 'fixed']) })); a(Y, 0x11, 'Fixed velocity', own('Keyboard', { min: 1, dynamic: (d) => ({ hidden: d[SYSTEM.at(Y, 0x10)] !== 4 }) }));
a(Y, 0x2c, 'Foot switch', own('Pedals', { max: 121, options: [...assign(118), [119, 'next Live Set Sound'], [120, 'previous Live Set Sound'], [121, 'delay tempo (tap)']] })); a(Y, 0x2f, 'Sustain pedal', own('Pedals', { max: 2, options: choices(['FC3, half pedal', 'FC3, no half pedal', 'FC4 / FC5']) }));
a(Y, 0x2a, 'Page', own('At power on', { max: 39, options: range(40).map((i) => [i, String(i + 1)]) })); a(Y, 0x2b, 'Sound', own('At power on', { max: 7, options: range(8).map((i) => [i, String(i + 1)]) })); a(Y, 0x2e, 'USB audio volume', own('Audio')); a(Y, 0x0e, 'Output gain', own('Audio', GAIN)); a(Y, 0x0d, 'A section switched off', own('Keyboard', { max: 1, options: choices(['stops at once', 'stops with the next key']), help: 'Section SW Mode on the unit.' }));
const panel = (more) => ({ section: 'panel', ...more }), pon = (group, more) => panel({ group, ...SWITCH, ...more });
a(Y, 0x1a, 'Section lamps', pon('Always lit')); a(Y, 0x19, 'Effect lamps', pon('Always lit')); a(Y, 0x1b, 'Display', pon('Display', { help: 'Off: the top screen is dark.' })); a(Y, 0x22, 'Contrast', panel({ group: 'Display', min: 1, max: 63 })); a(Y, 0x1e, 'Shows knob values', pon('Display')); a(Y, 0x29, 'Live Set view', panel({ group: 'Display', max: 1, options: choices(['closes', 'stays']), help: 'What the list of eight sounds does when you choose one.' }));
['Live Set', 'Sections', 'Delay and reverb', 'Master EQ'].forEach((t, i) => a(Y, 0x23 + i, t, pon('Panel lock', { help: 'On: [PANEL LOCK] locks it.' }))); a(Y, 0x20, 'Voice switches', panel({ group: 'Panel', max: 1, options: choices(['normal', 'reversed']) })); a(Y, 0x28, 'Section hold', pon('Panel', { help: 'Hold a section switch to keep its settings when the sound changes.' }));
{ const g = { section: 'eq', group: 'Master EQ' }; a('eq', 0x13, 'Equalizer', { ...g, ...SWITCH }); eq3(a, 'eq', g); }
export const SYSTEM_PARAMS = sys.params;
export function systemInit() {
  const d = new Uint8Array(SYSTEM.size), e = SYSTEM.at('eq');
  d.set([0, 4, 0, 0, 64, 64, 1, 1, 0, 0, 0, 0, 64], 2); d.set([0, 64, 1, 1, 0, 1, 1], 0x10); d.set([1, 1, 1], 0x19); d[0x1e] = 1; d[0x22] = 32; d.set([1, 1, 1, 1], 0x23); d[0x2c] = 119; d[0x2e] = 64;
  d[e] = 64; d[e + 8] = 64; d[e + 9] = 0x1c; d[e + 16] = 64; return d;
}

/** The controllers of the panel (MIDI control on): [key of the setting, how many steps]. */
export const PANEL = { 80: ['common_27', 0], 85: ['common_2b', 0], 92: ['common_26', 0], 115: ['common_24', 2], 116: ['common_25', [0, 2, 1]], 117: ['common_28', 2], 118: ['common_20', 4] };
[['sec0', { 13: 0x0a, 14: 0x0b, 77: 0x16, 81: 0x17 }, 102], ['sec1', { 19: 0x0a, 20: 0x0b, 78: 0x16, 82: 0x17 }, 106], ['sec2', { 30: 0x0a, 31: 0x0b, 79: 0x16, 83: 0x17 }, 111]].forEach(([b, l, sw]) => { for (const [cc, o] of Object.entries(l)) PANEL[cc] = [`${b}_${o.toString(16).padStart(2, '0')}`, 0]; PANEL[sw] = [`${b}_07`, 2]; PANEL[sw + 1] = [`${b}_08`, 3]; PANEL[sw + 2] = [`${b}_09`, 5]; });
Object.assign(PANEL, { 15: ['fx0_00', 2], 16: ['fx0_04', 2], 17: ['fx0_06', 0], 105: ['fx0_05', 4], 21: ['fx1_10', 2], 22: ['fx1_11', 0], 23: ['fx1_08', 2], 24: ['fx1_0a', 0], 25: ['fx1_0b', 0], 26: ['fx1_0c', 2], 27: ['fx1_0e', 0], 28: ['fx1_0f', 0], 109: ['fx1_09', 6], 110: ['fx1_0d', 6], 68: ['fx2_14', 2], 72: ['fx2_19', 0], 73: ['fx2_18', 0], 75: ['fx2_16', 0], 76: ['fx2_17', 0], 114: ['fx2_15', 4] });
export const EQ_PANEL = { 86: ['eq_13', 2], 87: ['eq_10', 25], 88: ['eq_08', 25], 89: ['eq_09', 41], 90: ['eq_00', 25] };
/** The voice controllers 12, 18 and 29: value 1 to 127; 44: 1 and 2 are the voices after them. Without the
 * advanced mode the unit takes only the voices of the section. */
export const takeVoice = (raw, d) => { const s = [12, 18, 29, 44].indexOf(raw[1]) % 3, v = raw[2] - 1 + (raw[1] === 44 ? 127 : 0); if (s < 0 || !raw[2] || v > LAST || voiceAt(d, s) === v || (!advanced(d, s) && sectionOf(v) !== s)) return false; putVoice(d, s, v); return true; };
