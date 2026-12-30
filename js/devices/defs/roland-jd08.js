// Roland JD-08: a layer and the common settings of a patch as controllers, the choice of patches and patterns. Nothing of it
// can be read from the unit. docs/devices/roland-jd08.md.
import { soundPage, patchPicker, patternPage, midiSetup, def08, keepList, KEEP_NUMBER, KEEP, SWITCH, MIDDLE } from './roland-air-08.js';
import { list, wholeTranslator } from './roland-air-control.js';
import { JD800_WAVES } from './roland-jd800-fw.js';
import { jd08Layer } from './roland-jd08-translate.js';

const UNIT = 'JD-08', G = { lfo1: 'LFO 1', lfo2: 'LFO 2', wg: 'WG', pitch: 'PITCH ENV', tvf: 'TVF', filter: 'TVF ENV', tva: 'TVA', amp: 'TVA ENV', patch: 'Patch', layers: 'Layers', play: 'Playing', level: 'Level', reverb: 'Reverb', chorus: 'Chorus', delay: 'Delay', fx: 'Effect B' };
/** The waves as its manual names them: those of the JD-800, two under a shorter name. The unit counts from 1. */
export const WAVES = JD800_WAVES.map((n) => n.replace(/^Strat /, 'ST '));
const WAVE = { options: [[0, '000'], ...WAVES.map((n, i) => [i + 1, `${String(i + 1).padStart(3, '0')} ${n}`])] };
const LFOS = list('LFO1', 'LFO2'), MODES = list('LPF', 'BPF', 'HPF'), BIAS = list('UPPER', 'LOWER', 'UPPER&LOWER'), WAVEFORMS = list('TRI', 'SAW', 'SQR', 'S/H', 'RND'), OFFSET = list('+', '0', '-');
const is = (range) => `${range} on the unit.`, both = (range) => `${range} on the unit. 64 is the middle here.`;

const lfo = (n, [rate, delay, fade, offset, key, wave, sync]) => [
  [`l${n}wave`, 'WAVEFORM', G[`lfo${n}`], WAVEFORMS, 0, 'The waveform of the LFO.', { cc: wave }], [`l${n}offset`, 'OFFSET', G[`lfo${n}`], OFFSET, 1, 'Moves the waveform up or down.', { cc: offset }], [`l${n}key`, 'KEY TRIG', G[`lfo${n}`], SWITCH, 1, 'Each key starts the LFO again.', { cc: key }],
  [`l${n}rate`, 'RATE', G[`lfo${n}`], 127, 95, is('0 to 100'), { cc: rate, control: 'fader' }], [`l${n}delay`, 'DELAY', G[`lfo${n}`], 127, 0, 'The time before the LFO starts. 0 to 100, then REL on the unit: it starts when you let go of the key.', { cc: delay, control: 'fader' }],
  [`l${n}fade`, 'FADE', G[`lfo${n}`], 127, MIDDLE, `Above the middle the LFO fades in, below it fades out. ${both('-50 to 50')}`, { cc: fade, control: 'fader' }],
  [`l${n}sync`, 'RATE (sync)', G[`lfo${n}`], 127, KEEP, `The rate as a note value. It works when ${n}.SYn is On in the LFO menu of the unit.`, { ...KEEP_NUMBER, cc: sync }],
];
const time = (key, label, group, cc, first) => [key, label, group, 127, first, is('0 to 100'), { cc, control: 'fader' }];
const follow = (key, group, cc) => [key, 'TIME KEY FOLLOW', group, 127, MIDDLE, `Above the middle, higher keys have shorter times. ${both('-10 to 10')}`, { cc }];
const pitchLevel = (key, label, cc) => [key, label, G.pitch, 127, MIDDLE, both('-50 to 50'), { cc, control: 'fader' }];
const filterLevel = (key, label, cc, first) => [key, label, G.filter, 127, first, 'The cutoff at this point of the envelope.', { cc, control: 'fader' }];
const ampLevel = (key, label, cc, first) => [key, label, G.amp, 127, first, 'The volume at this point of the envelope.', { cc, control: 'fader' }];
const LAYER_ROWS = [
  ['wave', 'WAVEFORM', G.wg, WAVE, 1, 'The wave of the layer. The knob of the unit sends its turns, not the number: it does not move this list.', { cc: 72, control: 'list', numbers: true }],
  ['coarse', 'PITCH COARSE', G.wg, 127, MIDDLE, `In semitones. ${both('-48 to 48')}`, { cc: 79 }], ['fine', 'PITCH FINE', G.wg, 127, MIDDLE, both('-50 to 50'), { cc: 80 }],
  ['random', 'Pitch random', G.wg, 127, 0, `How far the pitch differs from key to key. ${is('0 to 100')}`, { cc: 81, control: 'fader' }], ['pitchKey', 'KEY FOLLOW', G.wg, 127, 95, 'How far the pitch follows the keys, in 17 steps from -100 to 200 percent on the unit. 100 is normal.', { cc: 82, control: 'fader' }],
  ['pitchLfo1', 'LFO1', G.wg, 127, MIDDLE, both('-50 to 50'), { cc: 83 }], ['pitchLfo2', 'LFO2', G.wg, 127, MIDDLE, both('-50 to 50'), { cc: 85 }],
  pitchLevel('pL0', 'L0', 27), time('pT1', 'T1', G.pitch, 28, 0), pitchLevel('pL1', 'L1', 29), time('pT2', 'T2', G.pitch, 30, 0), time('pT3', 'T3', G.pitch, 31, 0), pitchLevel('pL2', 'L2', 35), follow('pKey', G.pitch, 26),
  ['mode', 'MODE', G.tvf, MODES, 0, 'The kind of filter.', { cc: 86 }], ['cutoff', 'CUTOFF FREQ', G.tvf, 127, 127, is('0 to 100'), { cc: 3, control: 'fader' }], ['reso', 'RESO', G.tvf, 127, 0, `High values can make the filter sound by itself. ${is('0 to 100')}`, { cc: 9, control: 'fader' }],
  ['tvfEnv', 'ENV', G.tvf, 127, MIDDLE, `How far the TVF envelope moves the cutoff. ${both('-50 to 50')}`, { cc: 87, control: 'fader' }], ['tvfKey', 'KEY FOLLOW', G.tvf, 127, 51, `How far the cutoff follows the keys. -100 to 150 percent on the unit.`, { cc: 89, control: 'fader' }],
  ['tvfLfo', 'LFO SELECT', G.tvf, LFOS, 0, 'The LFO that moves the cutoff.', { cc: 90 }], ['tvfDepth', 'LFO', G.tvf, 127, MIDDLE, both('-50 to 50'), { cc: 102, control: 'fader' }],
  time('fT1', 'T1', G.filter, 47, 0), filterLevel('fL1', 'L1', 48, 127), time('fT2', 'T2', G.filter, 50, 64), filterLevel('fL2', 'L2', 51, 127), time('fT3', 'T3', G.filter, 52, 64), filterLevel('fS', 'SUSTAIN LEVEL', 53, 127), time('fT4', 'T4', G.filter, 54, 32), filterLevel('fL4', 'L4', 56, 0), follow('fKey', G.filter, 46),
  ['level', 'LEVEL', G.tva, 127, 110, is('0 to 100'), { cc: 103, control: 'fader' }], ['bias', 'BIAS DIRECTION', G.tva, BIAS, 0, 'The side of the bias point where the volume changes.', { cc: 106 }], ['biasPoint', 'BIAS POINT', G.tva, 127, 64, 'The key from which the volume changes. 64 is C4, the middle C, on the unit.', { cc: 104, control: 'fader' }],
  ['biasLevel', 'BIAS LEVEL', G.tva, 127, MIDDLE, `How much the volume changes. ${both('-10 to 10')}`, { cc: 105, control: 'fader' }], ['tvaLfo', 'LFO SELECT', G.tva, LFOS, 0, 'The LFO that moves the volume.', { cc: 107 }], ['tvaDepth', 'LFO', G.tva, 127, MIDDLE, both('-50 to 50'), { cc: 108, control: 'fader' }],
  time('aT1', 'T1', G.amp, 57, 0), ampLevel('aL1', 'L1', 58, 127), time('aT2', 'T2', G.amp, 59, 64), ampLevel('aL2', 'L2', 60, 127), time('aT3', 'T3', G.amp, 61, 64), ampLevel('aS', 'SUSTAIN LEVEL', 62, 127), time('aT4', 'T4', G.amp, 63, 32), follow('aKey', G.amp, 55),
  ...lfo(1, [14, 15, 16, 17, 18, 19, 96]), ...lfo(2, [20, 21, 22, 24, 25, 23, 97]),
];
const rows = (group, ...keys) => ({ group, rows: keys.map((k) => ({ label: '', keys: k })) });
const lfoCard = (n) => rows(G[`lfo${n}`], [`l${n}wave`, `l${n}offset`, `l${n}key`], [`l${n}rate`, `l${n}delay`, `l${n}fade`], [`l${n}sync`]);
const stages = (k, last) => ({ envelope: { times: [1, 2, 3, 4].map((i) => `${k}T${i}`), levels: [`${k}L1`, `${k}L2`, `${k}S`, last], start: 0, sustain: 2 } });
const LAYER_CARDS = [G.wg, G.tvf, G.tva, G.pitch, G.filter, G.amp, G.lfo1, G.lfo2];
const layer = soundPage(UNIT, LAYER_ROWS, {
  key: 'layer', page: 'Layer', icon: '◆', label: 'Layer', cols: 2, encoder: ['wave'],
  layout: [
    rows(G.wg, ['wave'], ['coarse', 'fine', 'pitchLfo1', 'pitchLfo2'], ['random', 'pitchKey']), rows(G.tvf, ['mode', 'tvfLfo'], ['cutoff', 'reso', 'tvfEnv', 'tvfKey', 'tvfDepth']), rows(G.tva, ['bias', 'tvaLfo'], ['level', 'biasPoint', 'biasLevel', 'tvaDepth']),
    rows(G.pitch, ['pL0', 'pT1', 'pL1', 'pT2', 'pT3', 'pL2'], ['pKey']), rows(G.filter, ['fT1', 'fL1', 'fT2', 'fL2', 'fT3', 'fS'], ['fT4', 'fL4', 'fKey']), rows(G.amp, ['aT1', 'aL1', 'aT2', 'aL2', 'aT3', 'aS'], ['aT4', 'aKey']), lfoCard(1), lfoCard(2),
  ],
  groupInfo: { [G.pitch]: { envelope: { times: ['pT1', 'pT2', 'pT3'], levels: ['pL1', 0, 'pL2'], start: 'pL0', sustain: 1, bipolar: true } }, [G.filter]: stages('f', 'fL4'), [G.amp]: stages('a', 0) },
  generator: { parts: LAYER_CARDS.map((g) => ({ key: g, label: g, groups: [g] })) },
  note: `Changes go to the layers of the ${UNIT} whose TONE A to D buttons blink. Its sliders move this page too, but it cannot send a stored layer. Values are those of the controllers, 0 to 127.`,
});
Object.assign(layer.page, jd08Layer(layer));

// ------------------------------------------------------------------ the patch
const NAMES = [
  'Millennium', 'Massive Pad', 'Crystal EPs', 'Synthadelic Bass', 'Wailing Guitar', "Fantasia 90's", 'Spun Glass', 'Mother Afrika!', 'Swimotion',
  'Classic Sweeper', "LA MIDI'd Piano", 'Meaty Bass', 'ST Master', 'Perc-Vox Stack', 'Killer Pad', 'Waveblower', 'Pulsating Pad', 'Mr.Brass!',
  'Bruiser Tines', 'Wet Bass', 'Throaty Clav', "Rockin' Wire", 'Iceman', 'Ming Dynasty', 'Planetarium', 'Pulse Pad', 'All Stops Out', 'Fusion Solo',
  'MIDI Guitar', 'Pain&Injury Keyz', 'Deep Breath Pad', 'Harlequin', 'Slow Bell Pad', 'Analog Brass', 'Ac.Piano 1', 'Modular Bass', 'MIDI Clav',
  'Voco ST', 'Invocation', 'Ethnic Logs', '2-way Slide', 'Macho Swell', 'Doo Organ', 'Synth Pipe Solo', 'Nylon Choir', 'Scraping Bone',
  'Hybrid Strings', 'JD-bells 1', '1974!', 'Polysynth', 'Metallic EPs', 'Face Bass', 'Velo-Crunch', 'Stack Attack!', 'Girlish Vox', 'Shakuflute',
  'Aurora Borealis', 'Pulsation', 'Waveola Keys', 'Tekno Funk Bass', "Backwards 60's", 'MetalVox/Bass', 'Bottle It', 'Doo Pipes', 'EDM Pluck',
  'My First Synth', "80's Vision", 'Humen Lead', 'Clav Nation', 'Drum Kit Analog', 'Drum Kit OD', 'M.Glasses&Spoons', 'Modern Design', 'Bow to Enter',
  'Rubber Dulcimer', 'Space Bowls', 'Legend Stories', 'Vapor Organ', 'JD!!', 'Glitch Bass', 'That Rubber Band', 'Sacred Dist', 'String Too Long',
  'Hyper Marimba', 'Fake EP',
];
const picker = patchPicker(UNIT, NAMES, G.patch), onOff = keepList('OFF', 'ON');
const keep = (key, label, group, cc, help) => [key, label, group, 127, KEEP, help, { ...KEEP_NUMBER, cc }];
const LAYERS = 'The number the unit sends for its four TONE buttons. No document explains it: press the buttons to see it here.';
const patch = soundPage(UNIT, [
  picker.row, picker.bank,
  keep('layers', 'LAYER', G.layers, 111, `Which layers play. ${LAYERS}`), keep('active', 'ACTIVE', G.layers, 112, `Which layers you edit. ${LAYERS}`),
  ['solo', 'SOLO', G.play, onOff, KEEP, 'ON: one note at a time.', { cc: 115 }], ['legato', 'LEGATO', G.play, onOff, KEEP, 'With SOLO: tied notes have no new attack.', { cc: 116 }], ['unison', 'UNISON', G.play, onOff, KEEP, 'Several voices for each note.', { cc: 119 }],
  ['porta', 'PORTAMENTO', G.play, onOff, KEEP, 'With SOLO: notes glide.', { cc: 117 }], ['portaMode', 'Portamento mode', G.play, keepList('NORMAL', 'LEGATO'), KEEP, 'LEGATO: only tied notes glide.', { cc: 118 }], keep('portaTime', 'Portamento time', G.play, 5, is('0 to 100')),
  keep('bendUp', 'Bender up', G.play, 41, '0 to 12 semitones on the unit.'), keep('bendDown', 'Bender down', G.play, 49, '0 to 48 semitones on the unit.'),
  keep('level', 'Patch level', G.level, 110, is('0 to 127')), keep('part', 'Part level', G.level, 7, 'The unit stores it with a pattern, not with a patch.'),
  keep('fxB', 'Level', G.fx, 12, 'The level of effect B.'), keep('reverb', 'Reverb level', G.fx, 91, is('0 to 100')), keep('reverbTime', 'Reverb time', G.fx, 13, 'How long the reverb lasts.'), keep('chorus', 'Chorus level', G.fx, 93, is('0 to 100')),
  keep('delayC', 'Delay center', G.fx, 94, is('0 to 100')), keep('delayL', 'Delay left', G.fx, 92, is('0 to 100')), keep('delayR', 'Delay right', G.fx, 95, is('0 to 100')),
], {
  picker: picker.make(() => patch.T), key: 'patch', page: 'Patch', icon: '▤', label: 'Patch', layout: [G.patch, G.layers, G.play, G.level, G.fx].map((group) => ({ group })), generator: false,
  groupInfo: { [G.fx]: { note: 'Heard in part A only.' }, [G.patch]: { note: 'A choice here changes the sound of the unit, not the values below.' } },
  note: 'The unit cannot send these values, so each starts as "As it is" and is not sent. Set only what you want to change.',
});
Object.assign(patch.page, wholeTranslator('roland-jd08-patch', 'patch', () => patch.init(), 'JD-08 patch settings'));

const MENU = 'COMMON button, "NiDi"';
export default def08({
  unit: UNIT, port: /JD-?08/i, pages: [layer.page, patch.page, patternPage(UNIT)],
  extra: { 1: 'Modulation', 11: 'Expression', 64: 'Hold', 66: 'Sostenuto', 68: 'PALETTE A', 69: 'PALETTE B', 70: 'PALETTE C', 71: 'PALETTE D' },
  credits: { text: 'The controllers were compared with the list of the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  coverage: 'Plays the controllers of a layer and a patch, both ways where the unit sends them. Selects patches and patterns. Keeps sounds in this app. Built from the manual and the MIDI chart, not checked on hardware. The unit has no message that reads or stores a sound.',
  unitSetup: [
    ...midiSetup(MENU),
    { name: 'CC', value: 'On', where: 'sequencer mode, COMMON button, "CC"', need: 'this page to follow the sliders and buttons of the unit.', more: 'COMMON and EFFECTS together open the sequencer mode.' },
  ],
  midiNotes: [
    'Bank select 0 is the groups A and B, 1 is C and D. Then program change 0-127.', 'The unit sends its PALETTE sliders as controllers 68 to 71. It does not take them.', 'Each part has a channel. A third channel selects the patterns.',
  ],
  _test: { layer, patch, NAMES, WAVES },
});
