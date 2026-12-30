// Roland S-1 (AIRA Compact): the sound as controllers and the choice of patterns. Nothing of it can be read from the unit.
// docs/devices/roland-s1.md.
import { soundPage, patternPage, def08, KEEP_NUMBER, KEEP, SWITCH, MIDDLE } from './roland-air-08.js';
import { list, signed, limit } from './roland-air-control.js';
import { s1Translator } from './roland-s1-translate.js';

const UNIT = 'S-1', G = { lfo: 'LFO', osc: 'OSCILLATOR', mix: 'Levels', draw: 'OSC DRAW / CHOP', filter: 'FILTER', amp: 'AMP', env: 'ENV', efx: 'EFX', play: 'POLY / PORTAMENTO', chord: 'Chord', bend: 'Bend and modulation', midi: 'Over MIDI only' };
const HALF = '0 to 255 on the unit.', fader = (cc) => ({ cc, control: 'fader' }), knob = (key, label, group, cc, first, help, more) => [key, label, group, 127, first, help, { ...fader(cc), ...more }];
const amount = (key, label, group, cc, first, help) => knob(key, label, group, cc, first, `${help} ${HALF}`), middle = (key, label, group, cc, help) => [key, label, group, 127, MIDDLE, help, { cc }];
/** Semitones around 64, as in the SH-01A. */
const semitones = { min: -12, format: signed, way: { to: (v) => v + 64, from: (c) => limit(c - 64, -12, 12) } };
const ROWS = [
  ['lfoWave', 'WAVE FORM', G.lfo, list('Sawtooth', 'Inverted sawtooth', 'Triangle', 'Square', 'RND', 'NOISE'), 2, 'What the LFO sends. RND: random steps. NOISE: a fast random signal.', { cc: 12 }], amount('lfoRate', 'RATE', G.lfo, 3, 80, 'The speed of the LFO. With LFO Sync, a note value.'),
  ['lfoMode', 'LFO Mode', G.lfo, list('Normal', 'Fast'), 0, 'Fast: a much higher speed. It has no effect with LFO Sync.', { cc: 79 }], ['lfoSync', 'LFO Sync', G.lfo, SWITCH, 0, 'The LFO follows the tempo.', { cc: 106 }], ['lfoKey', 'LFO Key Trigger', G.lfo, SWITCH, 0, 'Each note starts the LFO again.', { cc: 105 }],
  ['range', 'RANGE', G.osc, list("64'", "32'", "16'", "8'", "4'", "2'"), 3, 'The octave of the oscillator.', { cc: 14 }], middle('fine', 'FINE TUNE', G.osc, 76, 'Up to an octave down or up. 64 is the middle here.'), amount('oscLfo', 'LFO', G.osc, 13, 0, 'How far the LFO moves the pitch.'),
  ['pwmSource', 'PWM SRC', G.osc, list('Envelope', 'Manual', 'LFO'), 1, 'What moves the pulse width.', { cc: 16 }], amount('pwm', 'PWM DEPTH', G.osc, 15, 0, 'The pulse width, or how far it moves.'),
  amount('square', 'Square', G.mix, 19, 0, 'The level of the square wave, or of the wave of OSC DRAW.'), amount('saw', 'Sawtooth', G.mix, 20, 127, 'The level of the sawtooth wave.'), amount('sub', 'SUB', G.mix, 21, 0, 'The level of the sub oscillator.'), amount('noise', 'NOISE', G.mix, 23, 0, 'The level of the noise.'),
  ['subType', 'SUB OCT', G.mix, list('2 octaves down, narrow', '2 octaves down', '1 octave down'), 2, 'The pitch and the pulse of the sub oscillator.', { cc: 22 }], ['noiseMode', 'Noise Mode', G.mix, list('Pink', 'White'), 0, 'The kind of noise.', { cc: 78 }],
  ['draw', 'OSC DRAW', G.draw, list('OFF', 'STEP', 'SLOPE'), 0, 'STEP or SLOPE: the wave you draw on the unit takes the place of the square wave.', { cc: 107 }], knob('multiply', 'Multiply', G.draw, 102, 0, 'How often the drawn wave repeats. 1.0 to 32.0 on the unit.'),
  knob('overtone', 'Overtone', G.draw, 103, 0, 'How far OSC CHOP cuts the waves. 0 to 200 on the unit.'), knob('comb', 'Comb', G.draw, 104, 0, 'How often the chop pattern repeats. 1.0 to 32.0 on the unit.'),
  amount('cutoff', 'FREQ', G.filter, 74, 110, 'The brightness of the sound.'), amount('reso', 'RESO', G.filter, 71, 0, 'High values can make the filter sound by itself.'), amount('filterEnv', 'ENV', G.filter, 24, 0, 'How far the envelope moves the cutoff.'), amount('filterLfo', 'LFO', G.filter, 25, 0, 'How far the LFO moves the cutoff.'), amount('filterKey', 'KYBD', G.filter, 26, 64, 'How far the cutoff follows the keys.'),
  ['amp', 'AMP', G.amp, list('GATE', 'Envelope'), 1, 'GATE: full level while you hold a key.', { cc: 28 }],
  ['trigger', 'ENV TRG', G.env, list('LFO', 'GATE', 'GATE+TRIG'), 2, 'What starts the envelope. GATE: not between tied notes.', { cc: 29 }],
  amount('attack', 'Attack', G.env, 73, 0, 'The time to the full level.'), amount('decay', 'Decay', G.env, 75, 64, 'The time from there to the sustain level.'), amount('sustain', 'Sustain', G.env, 30, 127, 'The level while you hold the key.'), amount('release', 'Release', G.env, 72, 20, 'The time to silence after you let go.'),
  ['chorus', 'Chorus', G.efx, list('OFF', '1 Standard', '2 Faster', '3 Rotary', '4 Slow'), 0, 'The kind of chorus.', { cc: 93 }], amount('delay', 'DELAY', G.efx, 92, 0, 'The level of the delay.'), knob('delayTime', 'Delay time', G.efx, 90, 64, '1 to 740 ms on the unit. With Delay Sync, a note value.'), amount('reverb', 'REVERB', G.efx, 91, 0, 'The level of the reverb.'), amount('reverbTime', 'Reverb time', G.efx, 89, 64, 'How long the reverb lasts.'),
  ['poly', 'POLY', G.play, list('Mono', 'Unison', 'Poly', 'Chord'), 2, 'How the four voices play. Chord: a chord for each note.', { cc: 80 }], ['porta', 'PORTAMENTO', G.play, list('OFF', 'ON', 'AUTO'), 0, 'AUTO: only tied notes glide.', { cc: 31 }], amount('portaTime', 'PORTA TIME', G.play, 5, 20, 'How long a glide takes.'),
  ...[2, 3, 4].flatMap((n) => [[`voice${n}`, `Voice ${n}`, G.chord, SWITCH, 0, 'The voice plays in the chord.', { cc: 79 + n }], [`shift${n}`, `Voice ${n} Key Shift`, G.chord, 12, 0, 'Semitones from the key you play.', { cc: 83 + n, ...semitones }]]),
  amount('modDepth', 'LFO Mod Depth', G.bend, 17, 40, 'How far the modulation control works.'), knob('bendOsc', 'OSC Bend Sens', G.bend, 18, 10, 'How far the bender moves the pitch. 0 to 240 on the unit: 120 is an octave.'), amount('bendFilter', 'Filter Bend Sens', G.bend, 27, 0, 'How far the bender moves the cutoff.'),
  ['pan', 'Pan', G.midi, 127, KEEP, 'The place between left and right. 64 is the middle.', { ...KEEP_NUMBER, cc: 10 }], ['transpose', 'TRANSPOSE', G.midi, 127, KEEP, '-60 to 60 semitones on the unit. No document gives the numbers. The SH-01A has its middle at 64.', { ...KEEP_NUMBER, cc: 77 }],
];
const rows = (group, ...keys) => ({ group, rows: keys.map((k) => ({ label: '', keys: k })) }), CARDS = [G.lfo, G.osc, G.mix, G.draw, G.filter, G.amp, G.env, G.efx, G.play, G.chord, G.bend, G.midi];
const sound = soundPage(UNIT, ROWS, {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', lists: 'numbers',
  layout: [
    rows(G.lfo, ['lfoWave', 'lfoMode'], ['lfoSync', 'lfoKey'], ['lfoRate']), rows(G.osc, ['range', 'pwmSource'], ['fine', 'oscLfo', 'pwm']), rows(G.mix, ['subType'], ['noiseMode'], ['square', 'saw', 'sub', 'noise']), rows(G.filter, ['cutoff', 'reso', 'filterEnv', 'filterLfo', 'filterKey']),
    rows(G.env, ['trigger'], ['attack', 'decay', 'sustain', 'release']), rows(G.amp, ['amp']), rows(G.efx, ['chorus'], ['delay', 'delayTime', 'reverb', 'reverbTime']), rows(G.play, ['poly', 'porta'], ['portaTime']), rows(G.chord, ...[2, 3, 4].map((n) => [`voice${n}`, `shift${n}`])),
    rows(G.draw, ['draw'], ['multiply', 'overtone', 'comb']), rows(G.bend, ['modDepth', 'bendOsc', 'bendFilter']), rows(G.midi, ['pan', 'transpose']),
  ],
  groupInfo: { [G.env]: { envelope: { keys: { attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' } } }, [G.midi]: { note: 'The unit takes these but does not send them.' } },
  generator: { exclude: [G.play, G.chord, G.bend, G.midi], parts: CARDS.slice(0, 8).map((g) => ({ key: g, label: g, groups: [g] })) },
  note: `The knobs of the ${UNIT} move this page too, but it cannot send a stored sound. Values are those of the controllers, 0 to 127. The sound is part of a pattern: save it there on the unit.`,
});
sound.page.params = sound.page.params.map((p) => (p.group === G.chord ? { ...p, dynamic: (d) => ({ hidden: d[sound.T.by.get('poly').offset] !== 3 }) } : p));
Object.assign(sound.page, s1Translator(sound));

/** The patterns: bank 1-4, number 1-16. */
export const patternText = (v) => `${(v >> 4) + 1}-${String((v & 15) + 1).padStart(2, '0')}`;
/** The settings that the S-1 and the P-6 have; menu: how the manual opens the menu. */
export const compactSetup = (menu) => [
  { name: 'Pc.Ch', value: 'the channel of the Pattern page', where: `${menu}, "Pc.Ch"`, need: 'selecting patterns from here.', more: 'The unit starts with 16. "rxPc" (Rx Program Change) must be On too, and "txPc" On for this page to follow the unit.' },
  { name: 'SYnC', value: 'AUtO, MIDI or USB', where: `${menu}, "SYnC"`, need: 'Play and Stop from here.', more: 'A cable in the SYNC IN jack always wins.' },
];
const MENU = 'hold SHIFT, press pad 15 (MENU)';
export default def08({
  unit: UNIT, port: /(^|[^A-Z0-9])S-1(?![0-9])/i, defaultChannel: 2, pages: [sound.page, patternPage(UNIT, { count: 64, label: patternText, channel: ['Program channel', '"Pc.Ch"'], also: ' A pattern has its own sound.' })],
  extra: { 1: 'Modulation', 11: 'Expression', 64: 'Hold', 65: 'Portamento' },
  credits: { text: 'The controllers were compared with the list of the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  coverage: 'Plays every controller of the sound, both ways where the unit sends them. Selects patterns. Keeps sounds in this app. Built from the manual and the MIDI chart, not checked on hardware. The unit has no message that reads or stores a sound.',
  unitSetup: [{ name: 'CH', value: 'the channel chosen here', where: `${MENU}, "CH"`, need: 'everything this editor sends and hears.', required: true, more: 'The unit starts with channel 3.' }, ...compactSetup(MENU)],
  midiNotes: [
    'Program change 0-63 selects a pattern, 1-01 to 4-16, on its own channel.', 'The unit does not send controllers 1, 10, 11, 64, 65 and 77. It takes them.',
    'The drawn wave, the chop patterns, delay and reverb details, riser, arpeggio and D-MOTION have no controller. Set them on the unit.',
  ],
  _test: { sound },
});
