// Roland JX-08: a tone and the settings of a part as controllers, the choice of patches and patterns. Nothing of it can be read
// from the unit. docs/devices/roland-jx08.md.
import { soundPage, patchPicker, patternPage, midiSetup, def08, KEEP_NUMBER, KEEP, SWITCH, MIDDLE } from './roland-air-08.js';
import { list, wholeTranslator } from './roland-air-control.js';
import { jx08Tone } from './roland-jx08-translate.js';

const UNIT = 'JX-08', G = { lfo: 'LFO', dco1: 'DCO-1', dco2: 'DCO-2', dco: 'DCO', mix: 'MIXER', vcf: 'VCF', vca: 'VCA', env1: 'ENVELOPE 1', env2: 'ENVELOPE 2', porta: 'PORTAMENTO', mode: 'Voices', patch: 'Patch', part: 'Part' };
const TEN = '0 to 10 on the unit.', fader = (cc) => ({ cc, control: 'fader' });
const RANGE = list("16'", "8'", "4'", "2'"), WAVE = list('Sawtooth', 'Pulse', 'Square', 'Noise'), SOURCE = list('1 NORMAL', '1 INVERSE', '2 NORMAL', '2 INVERSE'), STEPS = list('0', '1', '2', '3');
const amount = (key, label, group, cc, help, first = 0) => [key, label, group, 127, first, `${help} ${TEN}`, fader(cc)];
const env = (n, [a, d, s, r, key]) => [
  amount(`env${n}a`, 'Attack', G[`env${n}`], a, 'The time to the full level.'), amount(`env${n}d`, 'Decay', G[`env${n}`], d, 'The time from there to the sustain level.', 64), amount(`env${n}s`, 'Sustain', G[`env${n}`], s, 'The level while you hold the key.', 127), amount(`env${n}r`, 'Release', G[`env${n}`], r, 'The time to silence after you let go.', 20),
  [`env${n}Key`, 'KEY FOLLOW', G[`env${n}`], STEPS, 0, 'Higher keys have shorter times.', { cc: key }],
];
const TONE_ROWS = [
  ['lfoWave', 'WAVEFORM', G.lfo, list('Sine', 'Square', 'RND'), 0, 'The waveform of the LFO. RND: random.', { cc: 35 }], amount('lfoRate', 'RATE', G.lfo, 29, 'The speed of the LFO.', 64), amount('lfoDelay', 'DELAY TIME', G.lfo, 27, 'The time before the LFO starts.'),
  ['range1', 'RANGE', G.dco1, RANGE, 1, 'The octave of DCO-1.', { cc: 47 }], ['wave1', 'WAVEFORM', G.dco1, WAVE, 0, 'The wave of DCO-1.', { cc: 46 }], amount('lfo1', 'LFO', G.dco1, 26, 'How far the LFO moves the pitch.'), amount('envTo1', 'ENV', G.dco1, 21, 'How far the envelope moves the pitch.'),
  ['tune1', 'TUNE', G.dco1, 127, MIDDLE, 'In semitones, an octave down to an octave up on the unit. 64 is the middle here.', { cc: 20 }], // the chart: "DCO-1 RANGE" a second time
  ['range2', 'RANGE', G.dco2, RANGE, 1, 'The octave of DCO-2.', { cc: 62 }], ['wave2', 'WAVEFORM', G.dco2, WAVE, 0, 'The wave of DCO-2.', { cc: 61 }], ['tune2', 'TUNE', G.dco2, 127, MIDDLE, 'In semitones, an octave down to an octave up on the unit. 64 is the middle here.', { cc: 87 }], ['fine2', 'FINE TUNE', G.dco2, 127, 70, '64 is the middle here.', { cc: 56 }],
  amount('lfo2', 'LFO', G.dco2, 25, 'How far the LFO moves the pitch.'), amount('envTo2', 'ENV', G.dco2, 63, 'How far the envelope moves the pitch.'),
  ['xmod', 'CROSS MOD', G.dco, list('OFF', 'SYNC', 'X-MOD'), 0, 'SYNC: DCO-2 starts its wave again with each one of DCO-1. X-MOD: the two modulate each other.', { cc: 59 }], ['dcoMode', 'MODE', G.dco, SOURCE, 0, 'The envelope that moves the pitch. INVERSE: upside down.', { cc: 60 }],
  amount('mix1', 'DCO-1', G.mix, 16, 'The level of DCO-1.', 127), amount('mix2', 'DCO-2', G.mix, 17, 'The level of DCO-2.', 110), amount('mixEnv', 'ENV', G.mix, 18, 'How far the envelope moves the level of DCO-2.'), ['mixMode', 'MODE', G.mix, list('1', '2'), 0, 'The envelope for DCO-2.', { cc: 19 }],
  ['hpf', 'HPF', G.vcf, STEPS, 0, 'Takes away the lows, in four steps.', { cc: 79 }], amount('cutoff', 'CUTOFF FREQ', G.vcf, 3, 'The brightness of the sound.', 100), amount('reso', 'RES', G.vcf, 9, 'High values can make the filter sound by itself.'), amount('vcfLfo', 'LFO', G.vcf, 28, 'How far the LFO moves the cutoff.'),
  amount('vcfEnv', 'ENV', G.vcf, 81, 'How far the envelope moves the cutoff.'), amount('vcfKey', 'KEY FOLLOW', G.vcf, 82, 'How far the cutoff follows the keys.', 50), ['vcfMode', 'MODE', G.vcf, SOURCE, 0, 'The envelope that moves the cutoff. INVERSE: upside down.', { cc: 84 }],
  ['level', 'LEVEL', G.vca, 127, 110, '0 to 100 on the unit.', fader(110)], ['vcaMode', 'MODE', G.vca, list('ENV 2', 'GATE'), 0, 'GATE: full level while you hold a key.', { cc: 109 }],
  ...env(1, [83, 80, 85, 86, 104]), ...env(2, [89, 90, 102, 103, 105]),
  ['voices', 'SOLO / POLY / UNISON', G.mode, list('SOLO', 'POLY', 'UNISON'), 1, 'How the voices play. The unit also has UNISON SOLO, which the chart does not name.', { cc: 119 }],
  ['porta', 'PORTAMENTO', G.porta, SWITCH, 0, 'Notes glide.', { cc: 118 }], amount('portaTime', 'TIME', G.porta, 117, 'How long a glide takes.', 20),
];
const rows = (group, ...keys) => ({ group, rows: keys.map((k) => ({ label: '', keys: k })) }), ENV = (n) => rows(G[`env${n}`], ['a', 'd', 's', 'r'].map((k) => `env${n}${k}`), [`env${n}Key`]);
const graph = (n) => ({ envelope: { keys: { attack: `env${n}a`, decay: `env${n}d`, sustain: `env${n}s`, release: `env${n}r` } } });
const CARDS = [G.dco1, G.dco2, G.dco, G.mix, G.vcf, G.vca, G.env1, G.env2, G.lfo, G.porta, G.mode];
const tone = soundPage(UNIT, TONE_ROWS, {
  key: 'tone', page: 'Tone', icon: '◆', label: 'Tone',
  layout: [
    rows(G.dco1, ['range1', 'wave1'], ['lfo1', 'envTo1', 'tune1']), rows(G.dco2, ['range2', 'wave2'], ['tune2', 'fine2', 'lfo2', 'envTo2']), rows(G.dco, ['xmod', 'dcoMode']), rows(G.mix, ['mixMode'], ['mix1', 'mix2', 'mixEnv']),
    rows(G.vcf, ['hpf', 'vcfMode'], ['cutoff', 'reso', 'vcfLfo', 'vcfEnv', 'vcfKey']), rows(G.vca, ['vcaMode'], ['level']), ENV(1), ENV(2), rows(G.lfo, ['lfoWave'], ['lfoRate', 'lfoDelay']), rows(G.porta, ['porta', 'portaTime']), rows(G.mode, ['voices']),
  ],
  groupInfo: { [G.env1]: graph(1), [G.env2]: { note: 'Also the envelope of the volume.', ...graph(2) } },
  generator: { exclude: [G.mode, G.porta], parts: CARDS.map((g) => ({ key: g, label: g, groups: [g] })) },
  note: `The controls of the ${UNIT} move this page too, but it cannot send a stored tone. Values are those of the controllers, 0 to 127.`,
});
Object.assign(tone.page, jx08Tone(tone));

// ------------------------------------------------------------------ the part
const NAMES = [
  'JX 5th Synth', 'Sqr Lead', 'Velo Reso Bass', 'Gamelon Cans', 'Tremolo Synth', 'JX Brass Pad', 'Marimba Echo', 'Bit Crash Bass', 'Mammoth Strings',
  'We All Love It!', 'Warm in Here 2', 'Click Reverse', 'Poly JX', 'Velocity 5ths', 'Echo Chord Pad', 'Mass-5', 'Square Dimes', 'SaiYuSenJiKou',
  '5th Synth 1', 'Scorched Pad', 'Dynamic Lush Pad', 'Slow Atk Strings', 'Hollow Daddy', 'Hinode', 'Bowed Synth', 'Choir Pad', 'Ancient One',
  'Soft Pad 1', 'Res-Plasto', 'Dyna Reso', 'Descender Pad', '5th Synth 2', 'Reso Sweep 1', 'Reso Sweep 2', 'Reso Sweep 3', 'Severed Strings',
  'Gross dude...', 'Soft Pad 2', 'Porto Strings', 'Dulci-Synth', 'Bend Pad', 'Square Bell', 'Bell Chorus', 'Two Chimes', 'So Dramatic', 'Random-Pulse',
  'Quiver', 'BC Pluck', 'Rnd Filter Synth', "90's RAVE", 'JX Poly Brass', 'JX Powerbrass', 'Polyheimer', 'Bend Brass', 'Velo Brass', 'Beef Brass',
  'Classic Poly JX', 'Velo Brassman', 'Sizzle Brass', 'Reso Quack Brass', 'Soft Brass Fader', 'Galaxy Funk', 'Amazement Ld', 'Hollow Creep Ld',
  'Square Bottom', 'Miss Maiden Lead', 'JX Leader', '8bit Lead', 'Square Mod Bass', 'V Drone Wobble', 'Bit Basher', 'Dark Chorus Bass',
  'Velo Filter Bass', 'Low Blow', 'Delay Bass', 'JX Synth Bass', 'Dark Square Bass', 'DoubleFilter Bs', '5th Stac Bass', 'Dub Bass', 'Pipe Buzz Bass',
  'Body Bass', 'On Backwards', 'Break Dancing', 'Storyteller', 'Microchips', 'Light Pluck', 'Velo Pluck', 'Sqr Pluck 1', 'Sqr Pluck 2', 'Toy Darts',
  'Vel Seq Tone', 'Puny Pluck', 'Fat Fifth 2', 'Crop Chop Short', 'XMod Compu', 'Tech Chord', 'Dub Kick 1', 'Synth Tom', 'Noise Tom', 'Telephone',
  'Noise Sweep', 'C5 FX Sweep', 'Forget About It', 'Provement', 'Space Station', 'Transending', 'Dub Chord2', 'Transe Pluck', 'Warm in Here',
  'Chrystal Mirrors', 'PIANO 1', 'PIANO 2', 'PIANO 3', 'LOW STRINGS', 'VOICES', 'ORGAN I', 'ORGAN II', 'SYNTH BASS', 'SOUNDTRACK', 'FAT FIFTH',
  'T O M S', 'CLAV', 'SQUARELEAD', 'POLY BRASS', 'SOFT BRASS', 'STAB BRASS', 'AGOGO BELL', 'PIANO 4', 'PIANO 5', 'STRINGBRASS', 'STRINGS 1',
  'STRINGS 2', 'CHOIR', 'MAY.S WIND', 'MARIMBA', 'HARPSICHORD', 'XMAS BELL', 'VIBES', 'UPRIGHT BASS', 'LOG DRUM', 'MALLET', 'POLY SYNTH',
];
const picker = patchPicker(UNIT, NAMES, G.patch), keep = (key, label, group, cc, help) => [key, label, group, 127, KEEP, help, { ...KEEP_NUMBER, cc }];
const part = soundPage(UNIT, [
  picker.row, picker.bank,
  keep('part', 'Part level', G.part, 7, 'The unit stores it with a pattern, not with a patch.'), keep('reverb', 'Reverb send', G.part, 91, 'The amount of reverb. 0 to 127 on the unit.'), keep('bend', 'BEND PITCH', G.part, 41, 'The bend range. The unit has 2, 3, 4 and 7 semitones. No document gives their numbers.'),
], {
  picker: picker.make(() => part.T), key: 'part', page: 'Part', icon: '▤', label: 'Part', layout: [G.patch, G.part].map((group) => ({ group })), generator: false,
  groupInfo: { [G.patch]: { note: 'A choice here changes the sound of the unit, not the Tone page.' } },
  note: 'The unit cannot send these values, so each starts as "As it is" and is not sent. Set only what you want to change.',
});
Object.assign(part.page, wholeTranslator('roland-jx08-part', 'patch', () => part.init(), 'JX-08 part settings'));

export default def08({
  unit: UNIT, port: /JX-?08/i, pages: [tone.page, part.page, patternPage(UNIT)],
  extra: { 1: 'Modulation', 5: 'Portamento time', 11: 'Expression', 64: 'Hold' },
  credits: { text: 'The controllers were compared with the list of the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  coverage: 'Plays every controller of a tone and a part, both ways where the unit sends them. Selects patches and patterns. Keeps sounds in this app. Built from the manual and the MIDI chart, not checked on hardware. The unit has no message that reads or stores a sound.',
  unitSetup: midiSetup('MENU button, "NiDi"'),
  midiNotes: [
    'Bank select 0 is the groups A and B, 1 is C and D. Then program change 0-127.', 'Controller 117 is the portamento time both ways. The unit also takes 5.', 'Each part has a channel. A third channel selects the patterns.',
    'Chorus, the other effects, velocity, aftertouch, CONDITION and the filter type have no controller. Set them on the unit.',
  ],
  _test: { tone, part, NAMES },
});
