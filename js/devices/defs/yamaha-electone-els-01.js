// Yamaha Electone ELS-01 / ELS-01C (Stagea), from its manual (docs/devices/yamaha-electone.md). The factory: yamaha-electone.js.
import { ON, list, range, signed } from './live-rows.js';
import { EL_ON, NUMBER, RHYTHM_COMMANDS, TEMPO, button, effectType, electone, event, setting, voiceNumber } from './yamaha-electone.js';
import { REGISTRATIONS } from './yamaha-electone-names.js';

const SECTIONS = ['Upper 1', 'Upper 2', 'Lower 1', 'Lower 2', 'Lead 1', 'Lead 2', 'Pedal 1', 'Pedal 2'], EVENT_AT = [0x12, 0x14, 0x13, 0x15, 0x16, 0x19, 0x17, 0x18], BRIL_AT = [0x42, 0x44, 0x43, 0x45, 0x46, 0x49, 0x47, 0x48], LOWER = { 4: 0x36, 5: 0x39, 6: 0x37, 7: 0x38 };
const PAN = { def: 64, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const x = /^\s*([lr])\s*(\d+)/i.exec(t); return x ? 64 + (/l/i.test(x[1]) ? -x[2] : Number(x[2])) : /^\s*c/i.test(t) ? 64 : null; } };
const SEMI = { min: 0x3a, max: 0x46, def: 64, ...signed(64, ' semitones') }, LEVEL = { def: 100 }, SUSTAIN = { format: (v) => (v === 127 ? 'Hold' : String(v)), parse: (t) => (/hold/i.test(t) ? 127 : Number.isFinite(Number.parseInt(t, 10)) ? Number.parseInt(t, 10) : null) };
const effect = (key, group, at, first, name) => [
  setting(`${key}type`, group, 'Type', at(first), { ...effectType, help: 'The two bytes of the type; the manual lists the names without their numbers' }),
  ...range(16).map((i) => setting(`${key}p${i}`, group, `Parameter ${i + 1}`, at(first + 1 + i), { kind: 'pair', ...NUMBER })),
];
const voiceRows = SECTIONS.flatMap((name, mm) => {
  const at = (ll) => [0x10, mm, ll], row = (key, group, label, ll, o) => setting(key, group, label, at(ll), o), low = [0, 1, 4, 5, 6, 7].includes(mm);
  return [
    row('selector', 'Voice', 'Voice Button', 0x10, { ...button(14) }), row('volume', 'Voice', 'Volume', 0x11, { ...LEVEL, ev: [EVENT_AT[mm], 'turned'] }), row('reverb', 'Voice', 'Reverb', 0x12, { def: 40 }), row('brilliance', 'Voice', 'Brilliance', 0x13, { def: 64, ev: [BRIL_AT[mm], 'brilliance'], help: '0 is brilliant, 127 is mellow' }),
    row('feet', 'Voice', 'Feet', 0x14, list('Preset', "16'", "8'", "4'", "2'")), row('pan', 'Voice', 'Pan', 0x15, PAN), row('mute', 'Voice', 'Mute', 0x2a, ON),
    ...(LOWER[mm] ? [row('lower', 'Voice', mm === 5 ? 'Solo (Knee)' : 'To Lower', 0x1f, { ...ON, ev: [LOWER[mm], 'same'] })] : []), ...(mm > 5 ? [row('poly', 'Voice', 'Mode', 0x28, { options: [[0, 'Mono'], [1, 'Poly']], on: 1 })] : []), ...(mm === 5 ? [row('priority', 'Voice', 'Priority', 0x29, { options: [[0, 'Top'], [1, 'Last']], on: 1 })] : []),
    row('initial', 'Touch', 'Initial Touch', 0x16), row('after', 'Touch', 'After Touch', 0x17), row('afterPitch', 'Touch', 'Pitch by After Touch', 0x18), ...(mm < 6 ? [row('horizontal', 'Touch', 'Pitch by Horizontal Touch', 0x1d)] : []),
    row('userVibrato', 'Vibrato', 'Vibrato', 0x19, { options: [[0, 'Preset'], [1, 'User']], on: 1 }), row('vibratoDelay', 'Vibrato', 'Delay', 0x1a), row('vibratoDepth', 'Vibrato', 'Depth', 0x1b), row('vibratoSpeed', 'Vibrato', 'Speed', 0x1c), row('touchVibrato', 'Vibrato', 'Touch Vibrato', 0x1e, { options: [[0, 'Off'], [127, 'On']], control: 'switch', on: 127 }),
    row('transpose', 'Pitch', 'Transpose', 0x25, SEMI), row('tune', 'Pitch', 'Tune', 0x22, { def: 64, ...signed(64) }), ...(mm === 4 || mm === 5 ? [row('slide', 'Pitch', 'Slide', 0x20, list('Off', 'On', 'Knee lever')), row('slideTime', 'Pitch', 'Slide Time', 0x21)] : []),
    ...(low ? [row('exp2', 'Pitch', '2nd Expression Bends', 0x23, ON)] : []), ...(mm < 6 ? [row('glide', 'Pitch', 'Footswitch Glide', 0x24, ON)] : []), row('sustain', 'Pitch', 'Sustain Length', 0x63, SUSTAIN),
    ...effect('e1', 'Effect 1', at, 0x40), ...effect('e2', 'Effect 2', at, 0x51),
    ...range(14).map((i) => row(`button${i}`, 'Voices on the buttons', `Button ${i + 1}`, i, voiceNumber)),
  ].map((r) => ({ ...r, key: `v${mm}_${r.key}`, section: `v${mm}`, name: `${name} ${r.label}` }));
});
const fluteRows = ['Upper', 'Lower'].flatMap((name, mm) => {
  const at = (ll) => [0x11, mm, ll], row = (key, group, label, ll, o) => setting(key, group, label, at(ll), o), fader = { control: 'fader' };
  return [
    ...["16'", "8'", "5 1/3'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"].map((f, i) => row(`f${i}`, 'Footages', f, i, fader)),
    row('a4', 'Attack', "Attack 4'", 0x0a, fader), row('a2f', 'Attack', "Attack 2 2/3'", 0x0b, fader), row('a2', 'Attack', "Attack 2'", 0x0c, fader), row('length', 'Attack', 'Length', 0x0d, fader), row('response', 'Attack', 'Response', 9, { ...fader, help: '0 is fast, 127 is slow' }),
    row('on', 'Output', 'Organ Flutes', 0x10, { ...ON, ev: [0x30 + mm, 'same'] }), row('volume', 'Output', 'Volume', 0x11, LEVEL), row('reverb', 'Output', 'Reverb', 0x12, { def: 40 }), row('type', 'Output', 'Type', 0x13, { options: [[0, 'Sine'], [1, 'Vintage']], on: 1 }), row('sustain', 'Output', 'Sustain Length', 0x63, SUSTAIN),
    ...effect('e', 'Effect', at, 0x40),
  ].map((r) => ({ ...r, key: `f${mm}_${r.key}`, section: `f${mm}`, name: `${name} organ flutes ${r.label}` }));
});
const PERC = list('Preset', ...range(8, 1).map((i) => `User ${i}`)), R = (ll, mm = 0) => [0x13, mm, ll], S = (ll, mm = 0) => [0x14, mm, ll];
const FOOT = { options: [[0, 'Intro 1'], [1, 'Intro 2'], [2, 'Intro 3'], [8, 'Main A'], [9, 'Main B'], [10, 'Main C'], [11, 'Main D'], [24, 'Break'], [32, 'Ending 1'], [33, 'Ending 2'], [34, 'Ending 3'], [126, 'Stop'], [127, 'Off']], def: 127 };
const rhythmRows = [
  TEMPO('Rhythm'), setting('selector', 'Rhythm', 'Rhythm Button', R(0x10), button(12)), setting('volume', 'Rhythm', 'Percussion Volume', R(0x11), { ...LEVEL, ev: [0x1a, 'turned'] }), setting('reverb', 'Rhythm', 'Percussion Reverb', R(0x12), { def: 40 }), setting('autofill', 'Rhythm', 'Auto Fill', R(0x1c), ON), setting('foot', 'Rhythm', 'Left Footswitch', R(0x14), FOOT), setting('expTempo', 'Rhythm', '2nd Expression Sets the Tempo', R(0x13), ON),
  ...[['Intro 1', 0], ['Intro 2', 1], ['Intro 3', 2], ['Main A', 8], ['Main B', 9], ['Main C', 10], ['Main D', 11], ['Break', 0x18], ['Ending 1', 0x20], ['Ending 2', 0x21], ['Ending 3', 0x22]].map(([l, n]) => setting(`s${n}`, 'Sections', l, R(n, 5), ON)),
  ...['Add Drum', 'Main Drum', 'Chord 1', 'Chord 2', 'Pad', 'Phrase 1', 'Phrase 2'].map((l, i) => setting(`part${i}`, 'Parts', l, R(0x15 + i), ON)),
  setting('accVolume', 'Accompaniment', 'Volume', R(0x11, 2), LEVEL), setting('accReverb', 'Accompaniment', 'Reverb', R(0x12, 2), { def: 40 }),
  setting('abc', 'Accompaniment', 'Auto Bass Chord', R(0, 3), list('Off', 'Single Finger', 'Fingered', 'Custom')), setting('abcLower', 'Accompaniment', 'Lower Memory', R(1, 3), ON), setting('abcPedal', 'Accompaniment', 'Pedal Memory', R(2, 3), ON), setting('moc', 'Accompaniment', 'Melody On Chord', R(0, 4), list('Off', '1', '2', '3')), setting('mocKnee', 'Accompaniment', 'Melody On Chord by Knee', R(1, 4), ON),
  ...range(4).map((i) => setting(`seq${i}`, 'Rhythm sequences', `Sequence ${i + 1}`, R(i, 1), { ...ON, ev: [0x61 + i, 'same'] })),
  ...[1, 2].flatMap((i) => [setting(`kbp${i}`, 'Keyboard percussion', `Percussion ${i}`, [0x12, i, 0x10], { ...ON, ev: [0x5a + i, 'same'] }), setting(`kbpMenu${i}`, 'Keyboard percussion', `Percussion ${i} Set`, [0x12, i, 0x11], PERC)]), setting('kbpVolume', 'Keyboard percussion', 'Volume', R(0x11, 0x10), LEVEL), setting('kbpReverb', 'Keyboard percussion', 'Reverb', R(0x12, 0x10), { def: 40 }),
  ...range(12).map((i) => setting(`button${i}`, 'Rhythms on the buttons', `Button ${i + 1}`, R(i), { kind: 'pair', ...NUMBER, help: 'The number of the rhythm; the manual does not print which rhythm has which number' })),
];
const systemRows = [
  setting('menu', 'Registration', 'Registration Menu', S(0x0a), { kind: 'menu', options: REGISTRATIONS, help: 'Page 5 is on the ELS-01C only' }), event('memory', 'Registration', 'Registration Memory', 0x0f, { options: range(16).map((i) => [i, String(i + 1)]) }), setting('disable', 'Registration', 'Disable', S(0), { ...ON, ev: [0x5f, 'same'], help: 'On: a new registration leaves the rhythm as it is' }), setting('disableMode', 'Registration', 'Disable Mode', S(0x0b), list('Normal', 'Tempo')),
  setting('transpose', 'Pitch', 'Transpose', S(2), SEMI), setting('pitch', 'Pitch', 'Pitch', S(5), { def: 64, ...signed(64) }), setting('glideTime', 'Pitch', 'Footswitch Glide Time', S(6)), setting('exp2Range', 'Pitch', '2nd Expression Range', S(3), { min: 1, max: 12, def: 2, format: (v) => `${v * 100} cents` }),
  setting('foot', 'Pedals', 'Left Footswitch', S(4), list('Off', 'Rhythm', 'Glide', 'Rotary Speaker')), setting('expression', 'Pedals', 'Expression From', S(8), { options: [[0, 'This unit'], [1, 'MIDI']], on: 1 }), setting('lead1', 'Pedals', 'Lead 1 Played From', S(9), { options: [[0, 'This unit'], [1, 'MIDI']], on: 1, help: 'MIDI: Lead 1 plays from channel 4' }), event('solobar', 'Pedals', 'Solo Bar', 0x59, ON),
  ...['Upper', 'Lower', 'Pedal'].flatMap((l, i) => [setting(`sus${i}`, 'Sustain', l, [0x12, i, 0], { ...ON, ev: [0x50 + i, 'same'] }), setting(`susLength${i}`, 'Sustain', `${l} Length`, [0x12, i, 1])]),
  setting('revDepth', 'Reverb', 'Depth', S(0, 1), { ...LEVEL, ev: [0x1b, 'turned'] }), setting('revTime', 'Reverb', 'Time', S(1, 1)), setting('revType', 'Reverb', 'Type', S(2, 1), effectType), setting('rhyTime', 'Reverb', 'Rhythm Time', S(1, 2)), setting('rhyType', 'Reverb', 'Rhythm Type', S(2, 2), effectType),
  setting('rotary', 'Organ flutes and rotary speaker', 'Rotary Speaker', S(0, 3), { ...ON, ev: [0x60, 'same'] }), setting('rotaryMode', 'Organ flutes and rotary speaker', 'When Off', S(1, 3), list('Stop', 'Slow')), setting('rotarySpeed', 'Organ flutes and rotary speaker', 'Fast Speed', S(2, 3), { kind: 'pair', max: 127, def: 64 }), setting('attackMode', 'Organ flutes and rotary speaker', 'Attack Mode', S(1), { options: [[0, 'Each'], [1, 'First']], on: 1 }),
];
export default electone({
  id: 'yamaha-electone-els-01', name: 'Electone ELS-01', modelId: 0x4e,
  objects: [
    { key: 'voices', page: 'Voices', icon: '◆', label: 'Voices', rows: voiceRows, sections: SECTIONS.map((label, i) => ({ key: `v${i}`, label })), sectionLabel: 'Section', groupInfo: { 'Voices on the buttons': { note: 'What each voice button plays, as the number the unit sends. Choose a voice on the unit to see its number here.' } } },
    { key: 'flutes', page: 'Organ Flutes', icon: '≋', label: 'Organ flutes', rows: fluteRows, sections: [{ key: 'f0', label: 'Upper' }, { key: 'f1', label: 'Lower' }], sectionLabel: 'Keyboard', note: 'Only the ELS-01C has organ flutes.' },
    { key: 'rhythm', page: 'Rhythm', icon: '♫', label: 'Rhythm', rows: rhythmRows }, { key: 'system', page: 'System', icon: '⚙', label: 'System and effects', rows: systemRows },
  ],
  commands: [...RHYTHM_COMMANDS, EL_ON],
  coverage: 'Sets every MIDI parameter of the ELS-01 and ELS-01C live: the eight voice sections with their effects, the organ flutes, rhythm, accompaniment, pedals, reverb and registration menus, and follows the changes made on the unit. Voices, rhythms and effect types only by number. MIDI cannot ask for the settings.',
  unitSetup: [{ name: 'SYNC.', value: 'INT.', where: 'Utility, MIDI page', need: 'the tempo of this editor.' }, { name: 'EXPRESSION', value: 'AUTO', where: 'Utility, MIDI page', need: 'the expression pedal of the unit.' }],
  midiNotes: ['Channels 5 to 14 play XG and GM2 sounds of another part of the unit: this editor does not set them.', 'A registration that you choose on the unit makes the values unknown again.'],
});
