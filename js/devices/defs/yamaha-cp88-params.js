// Yamaha CP88 / CP73: every setting of the MIDI data table in the manual (docs/devices/yamaha-cp88.md).
import { noteText, noteValue } from './yamaha-motif-show.js';
import { layoutOf, paramList, choices, SWITCH, about64, frequency, CHANNELS, TUNE, zones, zoneStart } from './yamaha-stage.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
export const SECTIONS = ['Piano', 'E.Piano', 'Sub'];
/** The 57 voices: four categories in each section, in the order of the controller values 1 to 57. */
export const CATEGORIES = [
  ['Grand Piano', 'CFX|Imperial|S700|Digi Piano'], ['Upright Piano', 'U1|SU7'], ['CP', 'CP80 1|CP80 2'], ['Special Piano', 'Piano Strings|Piano Synth'],
  ['Rd', '78Rd|75Rd Funky|73Rd'], ['Wr', 'Wr Warm|Wr Bright'], ['Clv', 'Clavi B|Clavi S|Harpsichord'], ['DX', 'DX Legend|DX Woody|DX FTine|DX 7 II|DX Mellow|DX Crisp'],
  ['Pad / Strings', 'Mellow Pad|Spectrum|Back Pad|Air Choir|Natural Str|Warm Strings|OB Strings|Section Str'], ['Organ', 'Bright Bars|Click Organ|Draw Organ 1|All Bars Out|Draw Organ 2|60s Combo|Compact|Panther|Pipe Organ 1|Pipe Organ 2'],
  ['Chromatic Perc.', 'Glocken|Vibraphone|Xylophone|Marimba|Brightness|Nice Bell|Stack Bell'], ['Others', 'Syn Lead 1|Syn Lead 2|Syn Bass|E.Bass|A.Bass|Steel Gt|Clean Gt|Syn Brass'],
].map(([name, l]) => [name, l.split('|')]);
export const VOICES = CATEGORIES.flatMap(([, l]) => l);
const BASE = CATEGORIES.map((_, c) => CATEGORIES.slice(0, c).reduce((a, [, l]) => a + l.length, 0)), catOfVoice = (v) => CATEGORIES.findIndex(([, l], c) => v >= BASE[c] && v < BASE[c] + l.length);

export const SOUND = layoutOf([['common', [0x46, 0, 0], 48], ...range(4).map((z) => [`zone${z}`, [0x4a, z, 0], 16]), ...range(3).map((s) => [`sec${s}`, [0x50, s, 0], 24]), ...range(3).map((s) => [`fx${s}`, [0x50, 0x10 + s, 0], 28])]);
export const SYSTEM = layoutOf([['system', [0x20, 0, 0], 48], ['eq', [0x20, 0x40, 0], 20]]);

// ------------------------------------------------------------------ voice numbers
// The table gives a category (0-11) and a voice number (0-127) for each of the four categories, and does not say if both count within the section
// or through all of them. The two never overlap (the first voice of a category is a higher number than how many it has), so the bytes themselves tell.
const secAt = (s) => SOUND.at(`sec${s}`), state = { cat: true, voice: true };
/** How a sound counts: { cat, voice }, true: through all sections. */
export function countingOf(d) {
  const cats = [1, 2].map((s) => d[secAt(s)]), nums = SECTIONS.flatMap((_, s) => range(4).map((k) => [4 * s + k, d[secAt(s) + 1 + k]])).slice(1);
  return { cat: cats.some((c) => c >= 4), voice: nums.some(([c, v]) => v >= BASE[c]) };
}
export const learn = (d) => Object.assign(state, countingOf(d));
export const forget = () => Object.assign(state, { cat: true, voice: true });
export const categoryAt = (d, s) => { const c = d[secAt(s)]; return c >= 4 * s && c < 4 * s + 4 ? c - 4 * s : c < 4 ? c : 0; };
const numberAt = (d, s, k) => { const c = 4 * s + k, v = d[secAt(s) + 1 + k], n = CATEGORIES[c][1].length; return v >= BASE[c] && v < BASE[c] + n ? v - BASE[c] : v < n ? v : 0; };
const putCategory = (d, s, k, how = countingOf(d)) => { d[secAt(s)] = how.cat ? 4 * s + k : k; }, putNumber = (d, s, k, n, how = countingOf(d)) => { d[secAt(s) + 1 + k] = how.voice ? BASE[4 * s + k] + n : n; };
export const advanced = (d, s) => !!d[secAt(s) + 6];
/** The voice a section plays: 0-56, its place in VOICES. */
export const voiceAt = (d, s) => { if (advanced(d, s)) return Math.min(56, d[secAt(s) + 5]); const k = categoryAt(d, s); return BASE[4 * s + k] + numberAt(d, s, k); };
/** Any voice into a section: one of another section needs the advanced mode. */
export function putVoice(d, s, v) {
  const c = catOfVoice(v), o = secAt(s);
  if (Math.floor(c / 4) !== s) { d[o + 5] = v; d[o + 6] = 1; return; }
  const how = countingOf(d); d[o + 6] = 0; putCategory(d, s, c % 4, how); putNumber(d, s, c % 4, v - BASE[c], how);
}

// ------------------------------------------------------------------ the sound
const note = { format: noteText, parse: (t) => noteValue(t) ?? undefined }, keys = (min = 0) => ({ min, max: 127, ...note });
/** What a pedal can move: controller numbers, with the names of the unit. */
const PEDAL = { 1: 'Modulation', 4: 'Pedal wah', 7: 'All volume', 11: 'Expression', 64: 'Sustain (switch)', 66: 'Sostenuto (switch)', 67: 'Soft', 80: 'Delay time', 85: 'Reverb time', 86: 'Master EQ switch', 87: 'Master EQ high', 88: 'Master EQ mid', 89: 'Master EQ frequency', 90: 'Master EQ low', 91: 'All reverb depth', 92: 'Delay feedback', 93: 'All delay depth', 115: 'Delay switch', 116: 'Delay type', 117: 'Reverb switch', 118: 'Depth knob section' };
const S3 = [[12, 'voice', 'volume', 'tone', 'damper resonance', 'effect switch', 'effect depth'], [18, 'voice', 'volume', 'tone', 'drive switch', 'drive depth', 'effect 1 switch', 'effect 1 depth', 'effect 1 rate', 'effect 2 switch', 'effect 2 depth', 'effect 2 speed'], [29, 'voice', 'volume', 'tone']];
S3.forEach(([from, ...l], s) => l.forEach((t, i) => { PEDAL[from + i] = `${SECTIONS[s]} ${t}`; }));
Object.assign(PEDAL, { 68: 'Sub effect switch', 72: 'Sub release', 73: 'Sub attack', 75: 'Sub effect depth', 76: 'Sub effect speed', 77: 'Piano delay depth', 78: 'E.Piano delay depth', 79: 'Sub delay depth', 81: 'Piano reverb depth', 82: 'E.Piano reverb depth', 83: 'Sub reverb depth' });
[[102, 'Piano', 'effect type'], [106, 'E.Piano', 'effect 1 type', 'effect 2 type'], [111, 'Sub', 'effect type']].forEach(([from, s, ...t]) => ['on / off', 'split', 'octave', ...t].forEach((x, i) => { PEDAL[from + i] = `${s} ${x}`; }));
const assign = (last) => [[0, 'off'], ...range(last).map((i) => [i + 1, `${i + 1}${PEDAL[i + 1] ? ` ${PEDAL[i + 1]}` : ''}`])];

const made = paramList(SOUND), { add } = made, com = { section: 'common' };
add('common', 0x15, 'Transpose', { ...com, group: 'Keyboard', ...about64(-12, 12), help: 'Semitones; the MIDI output stays as it is.' }); add('common', 0x16, 'Split point', { ...com, group: 'Keyboard', ...keys(1), help: 'The lowest key of the right hand.' });
add('common', 0x24, 'Delay', { ...com, group: 'Delay', ...SWITCH }); add('common', 0x25, 'Type', { ...com, group: 'Delay', max: 1, options: choices(['Analog', 'Digital']) }); add('common', 0x26, 'Feedback', { ...com, group: 'Delay' }); add('common', 0x27, 'Time', { ...com, group: 'Delay' });
add('common', 0x28, 'Reverb', { ...com, group: 'Reverb', ...SWITCH }); add('common', 0x2b, 'Time', { ...com, group: 'Reverb' });
add('common', 0x19, 'Foot controller 1', { ...com, group: 'Pedals', max: 118, options: assign(118) }); add('common', 0x1a, 'Foot controller 2', { ...com, group: 'Pedals', max: 118, options: assign(118) });
add('common', 0x20, 'Depth knobs act on', { ...com, group: 'Delay and reverb knobs', max: 3, options: choices(['all sections', ...SECTIONS]), help: 'Which section the DEPTH knobs of delay and reverb set.' });
const PIANO_FX = ['Compressor', 'Distortion / overdrive', 'Drive', 'Chorus'], EP1 = ['Auto pan', 'Tremolo', 'Ring modulator', 'Touch wah', 'Pedal wah', 'Compressor'], EP2 = ['Chorus 1', 'Chorus 2', 'Flanger', 'Phaser 1', 'Phaser 2', 'Phaser 3'], SUB_FX = ['Chorus / flanger', 'Rotary speaker', 'Tremolo', 'Distortion / overdrive'];
for (const s of range(3)) {
  const b = `sec${s}`, o = secAt(s), f = `fx${s}`, sec = { section: b }, voice = { ...sec, group: 'Voice' }, fx = (g) => ({ ...sec, group: g });
  const allVoices = VOICES.map((t, v) => { const c = catOfVoice(v); return [v, `${CATEGORIES[c][0]} ${String(v - BASE[c] + 1).padStart(2, '0')} ${t}`]; }), listOf = (k) => CATEGORIES[4 * s + k][1].map((t, i) => [BASE[4 * s + k] + i, `${String(i + 1).padStart(2, '0')} ${t}`]), other = allVoices.filter(([v]) => Math.floor(catOfVoice(v) / 4) === s);
  add(b, 7, 'Section', { ...voice, ...SWITCH });
  add(b, 0, 'Category', { ...voice, max: 3, options: range(4).map((k) => [k, CATEGORIES[4 * s + k][0]]), get: (d) => categoryAt(d, s), set: (d, k) => putCategory(d, s, k), dynamic: (d) => ({ hidden: advanced(d, s) }) });
  // the two ways a section holds its voice are one list here: the voices of the category, or any voice in the advanced mode
  add(b, 5, 'Voice', { ...voice, id: 'v', max: 56, options: allVoices, get: (d) => voiceAt(d, s), set: (d, v) => { if (advanced(d, s)) d[o + 5] = v; else { const c = catOfVoice(v); if (Math.floor(c / 4) === s) { const how = countingOf(d); putCategory(d, s, c % 4, how); putNumber(d, s, c % 4, v - BASE[c], how); } } }, bytes: (d) => (advanced(d, s) ? [[o + 5, 1]] : [[o, 1], [o + 1 + categoryAt(d, s), 1]]), dynamic: (d) => ({ options: advanced(d, s) ? allVoices : listOf(categoryAt(d, s)) }) });
  add(b, 6, 'Advanced mode', { ...voice, ...SWITCH, help: 'On: the section plays a voice of any section.' });
  add(b, 0x0a, 'Volume', voice); add(b, 0x0b, 'Tone', { ...voice, help: '64: flat. Up: more bass and treble; down: less.' });
  add(b, 8, 'Split', { ...sec, group: 'Keyboard', max: 2, options: choices(['both hands', 'left hand', 'right hand']) }); add(b, 9, 'Octave', { ...sec, group: 'Keyboard', ...about64(-2, 2) });
  add(b, 0x16, 'Delay send', fx('Sends')); add(b, 0x17, 'Reverb send', fx('Sends'));
  add(b, 0x0d, 'Pitch bend range', { ...fx('Controllers'), ...about64(-24, 24), help: 'Semitones' }); add(b, 0x0f, 'Vibrato depth', { ...fx('Controllers'), help: s === 2 ? 'By the modulation lever; none with the rotary speaker.' : 'By the modulation lever.' });
  ['Expression', 'Sustain', 'Sostenuto', 'Soft'].forEach((t, i) => add(b, 0x11 + i, `Takes ${t.toLowerCase()}`, { ...fx('Controllers'), ...SWITCH }));
  if (s === 0) { add(f, 0, 'Damper resonance', { ...fx('Effect'), ...SWITCH }); add(f, 4, 'Effect', { ...fx('Effect'), ...SWITCH }); add(f, 5, 'Type', { ...fx('Effect'), max: 3, options: choices(PIANO_FX) }); add(f, 6, 'Depth', fx('Effect')); }
  if (s === 1) {
    add(f, 0x10, 'Drive', { ...fx('Drive'), ...SWITCH }); add(f, 0x11, 'Amount', fx('Drive'));
    add(f, 8, 'Effect 1', { ...fx('Effect 1'), ...SWITCH }); add(f, 9, 'Type', { ...fx('Effect 1'), max: 5, options: choices(EP1) }); add(f, 0x0a, 'Depth', fx('Effect 1')); add(f, 0x0b, 'Rate', fx('Effect 1'));
    add(f, 0x0c, 'Effect 2', { ...fx('Effect 2'), ...SWITCH }); add(f, 0x0d, 'Type', { ...fx('Effect 2'), max: 5, options: choices(EP2) }); add(f, 0x0e, 'Depth', fx('Effect 2')); add(f, 0x0f, 'Speed', fx('Effect 2'));
  }
  if (s === 2) { add(f, 0x18, 'Attack', fx('Envelope')); add(f, 0x19, 'Release', fx('Envelope')); add(f, 0x14, 'Effect', { ...fx('Effect'), ...SWITCH }); add(f, 0x15, 'Type', { ...fx('Effect'), max: 3, options: choices(SUB_FX) }); add(f, 0x16, 'Depth', fx('Effect')); add(f, 0x17, 'Speed', fx('Effect')); }
  for (const k of range(4)) add(b, 1 + k, CATEGORIES[4 * s + k][0], { ...fx('Voice kept in each category'), max: CATEGORIES[4 * s + k][1].length - 1, options: CATEGORIES[4 * s + k][1].map((t, i) => [i, `${String(i + 1).padStart(2, '0')} ${t}`]), get: (d) => numberAt(d, s, k), set: (d, n) => putNumber(d, s, k, n) });
}
add('common', 0x11, 'Master keyboard', { section: 'zones', group: 'Master keyboard', ...SWITCH }); add('common', 0x12, 'Detailed settings', { section: 'zones', group: 'Master keyboard', ...SWITCH, help: 'Off: the unit does not show the settings of the MIDI sound and the transmit switches.' });
zones(add, SOUND, keys(), [[0x0c, ['Bank select', 'Program change', 'Volume', 'Pan', 'Notes']], [0x0d, ['Pitch bend', 'Modulation', 'Foot controller 1', 'Foot controller 2', 'Foot switch', 'Sustain']]]);
export const SOUND_PARAMS = made.params;

export function soundInit() {
  const d = new Uint8Array(SOUND.size), c = SOUND.at('common');
  'Init Sound     '.split('').forEach((t, i) => { d[c + i] = t.charCodeAt(0); });
  d.set([64, 55, 0, 0, 11, 4], c + 0x15); d.set([1, 0, 64, 64, 1], c + 0x24); d[c + 0x2b] = 64; zoneStart(d, SOUND);
  for (const s of range(3)) {
    const o = secAt(s), f = SOUND.at(`fx${s}`);
    d.set(range(5).map((i) => (i ? (state.voice ? BASE[4 * s + i - 1] : 0) : state.cat ? 4 * s : 0)), o);
    d.set([0, 0, s ? 0 : 1, 0, 64, s ? 64 : 127, 64, 0, 66, 0, s === 2 ? 10 : 0, 0, 1, 1, 1, 1], o + 5);
    for (const i of [6, 0x0a, 0x0b, 0x0e, 0x0f, 0x11, 0x16, 0x17, 0x18, 0x19]) d[f + i] = 64;
  }
  return d;
}

// ------------------------------------------------------------------ the system
const sys = paramList(SYSTEM), a = sys.add, own = (group, more = {}) => ({ section: 'settings', group, ...more }), on = (group, more = {}) => own(group, { ...SWITCH, ...more }), Y = 'system';
a(Y, 2, 'Master tune', own('Tuning', TUNE(SYSTEM.at(Y, 2)))); a(Y, 6, 'Octave', own('Tuning', about64(-3, 3))); a(Y, 7, 'Transpose', own('Tuning', about64(-12, 12)));
a(Y, 0x0a, 'Transmit channel', own('MIDI', { options: [...CHANNELS, [127, 'off']] })); a(Y, 0x0b, 'Receive channel', own('MIDI', { max: 16, options: [...CHANNELS, [16, 'all']] }));
a(Y, 9, 'Local control', on('MIDI', { help: 'Off: the keys do not play the unit itself.' })); a(Y, 0x12, 'Bank select', on('MIDI')); a(Y, 0x13, 'Program change', on('MIDI'));
a(Y, 0x0c, 'Knobs over MIDI', own('MIDI', { max: 3, options: choices(['off', 'mode 1', 'mode 2', 'mode 3']), help: 'MIDI Control on the unit: the panel sends controllers and follows them. The menu of the unit calls the modes On and Invert; the table only numbers them.' })); a(Y, 8, 'Controllers at a new sound', own('MIDI', { max: 1, options: choices(['hold', 'reset']) }));
a(Y, 0x15, 'MIDI sockets', own('MIDI ports', { max: 1, options: choices(['USB port 2', 'this unit']), control: 'list', help: 'USB port 2: the sockets work as a MIDI interface of the computer.' })); a(Y, 0x16, 'USB', on('MIDI ports'));
a(Y, 0x10, 'Touch curve', own('Keyboard', { max: 4, options: choices(['normal', 'soft', 'hard', 'wide', 'fixed']) })); a(Y, 0x11, 'Fixed velocity', own('Keyboard', { min: 1, dynamic: (d) => ({ hidden: d[SYSTEM.at(Y, 0x10)] !== 4 }) }));
a(Y, 0x2c, 'Foot switch', own('Pedals', { max: 120, options: [...assign(118), [119, 'next Live Set Sound'], [120, 'previous Live Set Sound']] })); a(Y, 0x2f, 'Sustain pedal', own('Pedals', { max: 2, options: choices(['FC3, half pedal', 'FC3, no half pedal', 'FC4 / FC5']) }));
a(Y, 0x2a, 'Page', own('At power on', { max: 19, options: range(20).map((i) => [i, String(i + 1)]) })); a(Y, 0x2b, 'Sound', own('At power on', { max: 7, options: range(8).map((i) => [i, String(i + 1)]) })); a(Y, 0x2e, 'USB audio volume', own('Audio'));
const panel = (more) => ({ section: 'panel', ...more }), pon = (group, more) => panel({ group, ...SWITCH, ...more });
a(Y, 0x19, 'Section lamps', pon('Always lit')); a(Y, 0x1a, 'Effect lamps', pon('Always lit')); a(Y, 0x1b, 'Display', pon('Display', { help: 'Off: the top screen is dark.' })); a(Y, 0x22, 'Contrast', panel({ group: 'Display', max: 63, format: (v) => String(v + 1), parse: (t) => { const v = parseInt(t, 10); return v ? v - 1 : undefined; } })); a(Y, 0x1e, 'Shows knob values', pon('Display')); a(Y, 0x29, 'Live Set view', panel({ group: 'Display', max: 1, options: choices(['closes', 'stays']), help: 'What the list of eight sounds does when you choose one.' }));
['Live Set', 'Sections', 'Delay and reverb', 'Master EQ'].forEach((t, i) => a(Y, 0x23 + i, t, pon('Panel lock', { help: 'On: [PANEL LOCK] locks it.' }))); a(Y, 0x20, 'Voice switches', panel({ group: 'Panel', max: 1, options: choices(['normal', 'reversed']) })); a(Y, 0x28, 'Section hold', pon('Panel', { help: 'Hold a section switch to keep its settings when the sound changes.' }));
const eq = (o, label, more) => a('eq', o, label, { section: 'eq', group: 'Master EQ', ...more }), dB = { ...about64(-12, 12, ' dB') };
eq(0, 'Low', dB); eq(8, 'Mid', dB); eq(9, 'Mid frequency', frequency(0x0e, 0x36)); eq(16, 'High', dB);
export const SYSTEM_PARAMS = sys.params;
export function systemInit() {
  const d = new Uint8Array(SYSTEM.size), e = SYSTEM.at('eq');
  d.set([0, 4, 0, 0, 64, 64, 1, 1, 0, 0, 0], 2); d.set([0, 64, 1, 1, 0, 1, 1], 0x10); d.set([1, 1, 1], 0x19); d[0x1e] = 1; d[0x22] = 32; d.set([1, 1, 1, 1], 0x23); d[0x2c] = 119; d[0x2e] = 64;
  d[e] = 64; d[e + 8] = 64; d[e + 9] = 0x1c; d[e + 16] = 64; return d;
}

/** The controllers of the panel (MIDI control on): [key of the setting, how many steps]. */
export const PANEL = { 80: ['common_27', 0], 85: ['common_2b', 0], 92: ['common_26', 0], 115: ['common_24', 2], 116: ['common_25', 2], 117: ['common_28', 2], 118: ['common_20', 4] };
[['sec0', { 13: 0x0a, 14: 0x0b, 77: 0x16, 81: 0x17 }, 102], ['sec1', { 19: 0x0a, 20: 0x0b, 78: 0x16, 82: 0x17 }, 106], ['sec2', { 30: 0x0a, 31: 0x0b, 79: 0x16, 83: 0x17 }, 111]].forEach(([b, l, sw]) => { for (const [cc, o] of Object.entries(l)) PANEL[cc] = [`${b}_${o.toString(16).padStart(2, '0')}`, 0]; PANEL[sw] = [`${b}_07`, 2]; PANEL[sw + 1] = [`${b}_08`, 3]; PANEL[sw + 2] = [`${b}_09`, 5]; });
Object.assign(PANEL, { 15: ['fx0_00', 2], 16: ['fx0_04', 2], 17: ['fx0_06', 0], 105: ['fx0_05', 4], 21: ['fx1_10', 2], 22: ['fx1_11', 0], 23: ['fx1_08', 2], 24: ['fx1_0a', 0], 25: ['fx1_0b', 0], 26: ['fx1_0c', 2], 27: ['fx1_0e', 0], 28: ['fx1_0f', 0], 109: ['fx1_09', 6], 110: ['fx1_0d', 6], 68: ['fx2_14', 2], 72: ['fx2_19', 0], 73: ['fx2_18', 0], 75: ['fx2_16', 0], 76: ['fx2_17', 0], 114: ['fx2_15', 4] });
export const EQ_PANEL = { 87: ['eq_10', 25], 88: ['eq_08', 25], 89: ['eq_09', 41], 90: ['eq_00', 25] };
/** The voice controllers 12, 18 and 29: value 1 to 57. */
export const takeVoice = (raw, d) => { const s = [12, 18, 29].indexOf(raw[1]), v = raw[2] - 1; if (s < 0 || v < 0 || v > 56 || voiceAt(d, s) === v) return false; putVoice(d, s, v); return true; };
