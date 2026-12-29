// Yamaha Electone EL-900m, from its manual (docs/devices/yamaha-electone.md). The factory: yamaha-electone.js.
import { ON, list, range, signed } from './live-rows.js';
import { BRILLIANCE, EL_ON, NUMBER, TEMPO, button, electone, event, setting } from './yamaha-electone.js';

const SECTIONS = ['Upper 1', 'Upper 2', 'Lower 1', 'Lower 2', 'Lead 1', 'Lead 2', 'Pedal 1', 'Pedal 2'], AT = [2, 4, 3, 5, 6, 9, 7, 8], LOWER = { 4: 0x36, 5: 0x39, 6: 0x37, 7: 0x38 };
const LEVEL = { def: 100 }, FADER = { control: 'fader' }, steps = (values, names) => ({ options: values.map((v, i) => [v, names[i]]) }), PAN = { ...steps([0x75, 0x63, 0x55, 0x40, 0x2b, 0x1d, 0x0b], ['L3', 'L2', 'L1', 'Center', 'R1', 'R2', 'R3']), def: 64 }, BRIL = { ...steps(BRILLIANCE, ['Brilliant 3', 'Brilliant 2', 'Brilliant 1', 'Center', 'Mellow 1', 'Mellow 2', 'Mellow 3']), def: 64 };
const EFFECTS = [['Reverb', 0x40, 3], ['Tremolo', 0x48, 3], ['Symphonic', 0x50, 1], ['Flanger', 0x60, 3], ['Distortion', 0x68, 2]];
const effects = (at) => EFFECTS.flatMap(([name, first, n]) => range(n).map((i) => setting(`${name}${i}`, 'Effect values', n > 1 ? `${name} ${i + 1}` : name, at(first + i), { ...NUMBER, help: 'The manual gives the numbers of these values, not what each one does' })));
const effectSelect = (at) => setting('effect', 'Voice', 'Effect', at(0x3f), list('Preset', 'Off', 'Tremolo', 'Symphonic', 'Delay', 'Flanger', 'Distortion'));
const voiceRows = SECTIONS.flatMap((name, mm) => {
  const at = (ll) => [0, mm, ll], row = (key, group, label, ll, o) => setting(key, group, label, at(ll), o), lead = mm === 4 || mm === 5, single = mm > 3;
  return [
    row('selector', 'Voice', 'Voice Button', 0x10, { ...button(single ? 9 : 14), ev: [AT[mm], 'same'] }), row('volume', 'Voice', 'Volume', 0x11, { ...LEVEL, ev: [0x10 + AT[mm], 'turned'] }), row('reverb', 'Voice', 'Reverb', 0x12, { def: 40 }), row('brilliance', 'Voice', 'Brilliance', 0x13, { ...BRIL, ev: [0x40 + AT[mm], 'brilliance'] }), row('feet', 'Voice', 'Feet', 0x14, list('Preset', "16'", "8'", "4'", "2'")), row('pan', 'Voice', 'Pan', 0x15, PAN), effectSelect(at),
    ...(LOWER[mm] ? [row('lower', 'Voice', mm === 5 ? 'Solo' : 'To Lower', 0x1f, { ...ON, ev: [LOWER[mm], 'same'] })] : []), ...(mm > 5 ? [row('poly', 'Voice', 'Mode', 0x28, { options: [[0, 'Mono'], [1, 'Poly']], on: 1 })] : []),
    row('initial', 'Touch', 'Initial Touch', 0x16), row('after', 'Touch', 'After Touch', 0x17), ...(mm < 6 ? [row('horizontal', 'Touch', 'Pitch by Horizontal Touch', 0x1d)] : []),
    row('userVibrato', 'Vibrato', 'Vibrato', 0x19, { options: [[0, 'Preset'], [1, 'User']], on: 1 }), row('vibratoDelay', 'Vibrato', 'Delay', 0x1a, { min: 2, max: 0x1a }), row('vibratoDepth', 'Vibrato', 'Depth', 0x1b, { max: 0x54 }), row('vibratoSpeed', 'Vibrato', 'Speed', 0x1c, { min: 0x3c, max: 0x6c }), row('touchVibrato', 'Vibrato', 'Touch Vibrato', 0x1e, { options: [[0, 'Off'], [127, 'On']], control: 'switch', on: 127 }),
    ...(lead ? [row('tune', 'Pitch', 'Detune', 0x22, { max: 0x2b }), row('slide', 'Pitch', 'Slide', 0x20, list('Off', 'On', 'Knee lever')), row('slideTime', 'Pitch', 'Slide Speed', 0x21, { min: 2, help: '2 is fast, 127 is slow' })] : []), ...(mm < 2 || mm > 3 ? [row('exp2', 'Pitch', '2nd Expression Bends', 0x23, ON)] : []), ...(mm < 6 ? [row('glide', 'Pitch', 'Footswitch Glide', 0x24, ON)] : []),
    ...effects(at), ...range(14).map((i) => row(`button${i}`, 'Voices on the buttons', `Button ${i + 1}`, i, { kind: 'pair', ...NUMBER })),
  ].map((r) => ({ ...r, key: `v${mm}_${r.key}`, section: `v${mm}`, name: `${name} ${r.label}` }));
});
const PRESETS = { options: [...range(8).map((i) => [i, `Preset ${i + 1}`]), ...range(8).map((i) => [0x40 + i, `User ${i + 1}`])] };
const fluteRows = ['Upper', 'Lower'].flatMap((name, mm) => {
  const at = (ll) => [1, mm, ll], row = (key, group, label, ll, o) => setting(key, group, label, at(ll), o);
  return [
    ...[["16'", 0], ["8'", 1], ["5 1/3'", 2], ["4'", 3], ["2 2/3'", 4], ["2'", 5], ["1 3/5'", 6], ["1'", 8]].map(([f, ll]) => row(`f${ll}`, 'Footages', f, ll, FADER)),
    row('a4', 'Attack', "Attack 4'", 0x0a, FADER), row('a2f', 'Attack', "Attack 2 2/3'", 0x0b, FADER), row('a2', 'Attack', "Attack 2'", 0x0c, FADER), row('length', 'Attack', 'Length', 0x0d, { ...FADER, min: 0x30, max: 0x48 }), row('click', 'Attack', 'Click', 0x0e, FADER), row('response', 'Attack', 'Response', 9, { ...FADER, min: 0x43, help: '67 is slow, 127 is fast' }),
    row('on', 'Output', 'Flute Voice', 0x11, { ...ON, ev: [0x30 + mm, 'same'] }), row('volume', 'Output', 'Volume', 0x12, LEVEL), row('reverb', 'Output', 'Reverb', 0x13, { def: 40 }), row('load', 'Output', 'Load a Set', 0x20, PRESETS), { ...effectSelect(at), group: 'Output' }, ...effects(at),
  ].map((r) => ({ ...r, key: `f${mm}_${r.key}`, section: `f${mm}`, name: `${name} flute voice ${r.label}` }));
});
const PERC = list('Preset', ...range(8, 1).map((i) => `User ${i}`)), R = (ll, mm = 0) => [3, mm, ll], S = (ll) => [4, 0, ll];
const rhythmRows = [
  TEMPO('Rhythm'), setting('selector', 'Rhythm', 'Rhythm Button', R(0x10), { ...button(12), ev: [0x0b, 'same'] }), setting('volume', 'Rhythm', 'Volume', R(0x11), { ...LEVEL, ev: [0x1a, 'turned'] }), setting('reverb', 'Rhythm', 'Reverb', R(0x12), { def: 40 }), setting('balance', 'Rhythm', 'Balance', R(0x15), { def: 64, help: '0 is cymbals, 127 is drums' }), setting('auto', 'Rhythm', 'Auto Variation', R(0x14), ON), setting('foot', 'Rhythm', 'Left Footswitch', R(0x17), list('Off', 'Rhythm Stop', 'Ending', 'Fill In')), setting('expTempo', 'Rhythm', '2nd Expression Sets the Tempo', R(0x16), ON),
  setting('acc', 'Accompaniment', 'Pattern', R(0x10, 2), list('Type 1', 'Type 2', 'Type 3', 'Type 4')), setting('accMute', 'Accompaniment', 'Mute', R(0x11, 2), ON), setting('accVolume', 'Accompaniment', 'Volume', R(0x12, 2), LEVEL), setting('accReverb', 'Accompaniment', 'Reverb', R(0x13, 2), { def: 40 }),
  setting('abc', 'Accompaniment', 'Auto Bass Chord', R(0, 3), list('Off', 'Single Finger', 'Fingered', 'Custom')), setting('abcLower', 'Accompaniment', 'Lower Memory', R(1, 3), ON), setting('abcPedal', 'Accompaniment', 'Pedal Memory', R(2, 3), ON), setting('moc', 'Accompaniment', 'Melody On Chord', R(0, 4), list('Off', 'Close, 2 notes', 'Close, 3 notes', 'Open')), setting('mocKnee', 'Accompaniment', 'Melody On Chord by Knee', R(1, 4), ON),
  ...range(4).map((i) => setting(`seq${i}`, 'Rhythm sequences', `Sequence ${i + 1}`, R(i, 1), { ...ON, ev: [0x61 + i, 'same'] })),
  ...[['Lower', 1], ['Pedal', 2]].flatMap(([l, i]) => [setting(`kbp${i}`, 'Keyboard percussion', l, [2, i, 0x10], { ...ON, ev: [0x5a + i, 'same'] }), setting(`kbpMenu${i}`, 'Keyboard percussion', `${l} Set`, [2, i, 0x11], PERC)]),
  ...range(12).map((i) => setting(`button${i}`, 'Rhythms on the buttons', `Button ${i + 1}`, R(i), { ...NUMBER, help: 'The number of the rhythm; the manual does not print which rhythm has which number' })),
];
const systemRows = [
  event('memory', 'Registration', 'Registration Memory', 0x0f, { options: range(16).map((i) => [i, String(i + 1)]) }), setting('disable', 'Registration', 'Disable', S(0), { ...ON, ev: [0x5f, 'same'], help: 'On: a new registration leaves the rhythm as it is' }),
  setting('transpose', 'Pitch', 'Transpose', S(2), { min: 0x3a, max: 0x46, def: 64, ...signed(64, ' semitones') }), setting('pitch', 'Pitch', 'Pitch', S(5), { min: 0x3c, max: 0x4f, def: 64, ...signed(64) }), setting('glide', 'Pitch', 'Glide Speed', S(6), { min: 4, max: 0x1c, help: '4 is fast, 28 is slow' }), setting('exp2Range', 'Pitch', '2nd Expression Range', S(3), { min: 1, max: 12, def: 2, format: (v) => `${v * 100} cents` }),
  setting('foot', 'Pedals', 'Left Footswitch', S(4), list('Off', 'Rhythm', 'Glide', 'Tremolo')), setting('expression', 'Pedals', 'Expression From', S(0x0a), { options: [[0, 'This unit'], [1, 'MIDI']], on: 1 }), event('solobar', 'Pedals', 'Solo Bar', 0x59, ON),
  setting('balance', 'Keyboards', 'Upper / Lower Balance', S(7), { min: 0x34, max: 0x4c, def: 64, ...signed(64), help: 'Down: more of the upper keyboard' }), setting('attackMode', 'Keyboards', 'Flute Attack Mode', S(1), { options: [[0, 'Each key'], [1, 'First key']], on: 1 }), setting('lit', 'Keyboards', 'L.I.T.', S(9), list('Mode 1', 'Mode 2')),
  ...['Upper', 'Lower', 'Pedal'].flatMap((l, i) => [setting(`sus${i}`, 'Sustain', l, [2, i, 0], { ...ON, ev: [0x50 + i, 'same'] }), setting(`susLength${i}`, 'Sustain', `${l} Length`, [2, i, 1], { min: 0x15, max: 0x3d })]),
  event('reverbDepth', 'Effects', 'Reverb Depth', 0x1b, LEVEL, 'turned'), event('tremolo', 'Effects', 'Tremolo', 0x60, { options: [[0, 'Slow'], [1, 'Fast']], on: 1 }), ...effects(S),
];
export default electone({
  id: 'yamaha-electone-el-900m', name: 'Electone EL-900m', modelId: 0x49,
  objects: [
    { key: 'voices', page: 'Voices', icon: '◆', label: 'Voices', rows: voiceRows, sections: SECTIONS.map((label, i) => ({ key: `v${i}`, label })), sectionLabel: 'Section', groupInfo: { 'Voices on the buttons': { note: 'What each voice button plays, as the number the unit sends. Choose a voice on the unit to see its number here.' } } },
    { key: 'flutes', page: 'Flute Voices', icon: '≋', label: 'Flute voices', rows: fluteRows, sections: [{ key: 'f0', label: 'Upper' }, { key: 'f1', label: 'Lower' }], sectionLabel: 'Keyboard' },
    { key: 'rhythm', page: 'Rhythm', icon: '♫', label: 'Rhythm', rows: rhythmRows }, { key: 'system', page: 'System', icon: '⚙', label: 'System and effects', rows: systemRows },
  ],
  commands: [EL_ON], dumps: [[0x11, 'Registrations'], [0x12, 'Rhythm sequences'], [0x14, 'User patterns 1'], [0x15, 'User patterns 2'], [0x16, 'User voices'], [0x17, 'Keyboard percussion']],
  coverage: 'Sets the parameters of the EL-900m live: the eight voice sections, the flute voices, rhythm, accompaniment, pedals and pitch, and follows the changes made on the unit. Voices and rhythms only by number. Backs up its memories as whole dumps. MIDI cannot ask for the settings.',
  unitSetup: [{ name: 'Synch. mode', value: 'Internal', where: 'EXP. PITCH/MIDI, MIDI Control page', need: 'the tempo of this editor.' }],
  midiNotes: ['The four values of the Delay are not here: the manual does not print which of them has two bytes.', 'Sending a dump back is not checked on a unit: it can replace all memories of its kind.', 'Channels 5 to 14 play XG sounds of another part of the unit: this editor does not set them.', 'A registration that you choose on the unit makes the values unknown again.'],
});
