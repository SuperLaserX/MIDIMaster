// Moog Matriarch: a semi-modular synth without presets. Its settings, controller numbers and tuning scales are read and stored;
// its live values can be moved and followed, but the unit has no message that tells where they stand.
// Messages: moog-mother-format.js; pages: moog-mother-editor.js; every value and what was checked: docs/devices/moog-matriarch.md.

import { mother, setting, amountOf, live, followed, inert, mirrored, numbered, swing, DIVISIONS } from './moog-mother-format.js';
import { around, percent, ONOFF } from './moog-codebox.js';
import { motherEditor, channelIn } from './moog-mother-editor.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const num = (t) => { const x = parseFloat(t); return Number.isFinite(x) ? x : null; };
const CH = numbered(1, 16), PORTS = ['None', 'DIN', 'USB', 'Both'], ECHO = ['Off', 'DIN', 'USB', 'Both'], OCT = ["16'", "8'", "4'", "2'"];
const CV = ['-5 V to +5 V', '0 V to 10 V'], AMOUNT = ['0 V to 5 V', '0 V to 10 V'], GATE = ['+5 V', '+10 V'], SEMI = { help: 'Semitones' };
const PPQN = [...range(12).map((i) => i + 1), 24, 48].map((n) => `${n} PPQN`);
const echo = (from) => ({ help: `Where notes and controllers from ${from} go out again` });

// ------------------------------------------------------------------ settings, by Moog's names and numbers
const S = { midi: 'MIDI', filters: 'MIDI out filters', local: 'Local control', keys: 'Keyboard', voices: 'Voices', glide: 'Glide', osc: 'Oscillators', noise: 'Modulation and noise', delay: 'Stereo delay', seq: 'Arpeggiator and sequencer', clock: 'Clock', panel: 'Panel and jacks' };
const SETTINGS = [
  setting(10, S.midi, 'MIDI Channel In', [...CH, 'All']), setting(11, S.midi, 'MIDI Channel Out', CH),
  setting(6, S.midi, 'MIDI Input Ports', PORTS, { help: 'SysEx is always taken; without the port, notes and controllers are not' }), setting(7, S.midi, 'MIDI Output Ports', PORTS),
  setting(8, S.midi, 'MIDI Echo USB In', ECHO, echo('USB')), setting(9, S.midi, 'MIDI Echo DIN In', ECHO, echo('MIDI IN')),
  setting(4, S.midi, 'Transmit Program Change', ONOFF, { help: 'Moog says it has no effect in firmware 1.3.0' }), setting(5, S.midi, 'Receive Program Change', ONOFF),
  setting(15, S.midi, 'Output 14-bit MIDI CCs', ONOFF, { help: 'Knobs also send a fine value on the controller 32 higher' }), setting(0, S.midi, 'Unit ID', numbered(0, 16), { help: 'Tells several units apart in SysEx. This editor reaches every ID' }),
  setting(12, S.filters, 'Keys', ONOFF), setting(13, S.filters, 'Wheels', ONOFF), setting(14, S.filters, 'Panel', ONOFF, { help: 'Off: knobs turned on the unit are not seen here' }),
  setting(16, S.local, 'Keys', ONOFF), setting(17, S.local, 'Wheels', ONOFF), setting(18, S.local, 'Panel', ONOFF), setting(19, S.local, 'Arp/Seq', ONOFF),
  setting(3, S.keys, 'Note Priority', ['Low', 'High', 'Last note']), setting(37, S.keys, 'Pitch Bend Range', numbered(0, 13), SEMI), setting(38, S.keys, 'Keyboard Octave Transpose', numbered(-2, 5, true)),
  setting(39, S.keys, 'Delayed Keyboard Octave Transpose', ONOFF, { help: 'On: the octave buttons work from the next note' }), setting(75, S.keys, 'MIDI Velocity Curve', ['Base', 'Linear', 'Stretched', 'Compressed']),
  setting(1, S.keys, 'Tuning Scale', range(32).map((i) => (i ? String(i) : '0: equal temperament')), { help: 'Scales are sent on the Tuning scales page' }),
  amountOf(58, S.keys, 'Pitch Variance', 0, 400, { format: (v) => (v ? `${(v / 10).toFixed(1)} ct` : 'Off'), parse: (t) => { const x = /off/i.test(t) ? 0 : num(t); return x === null ? null : Math.max(0, Math.min(400, Math.round(x * 10))); }, help: 'Each note is out of tune by up to this much, up to 40 cents' }),
  setting(55, S.voices, 'Paraphony Mode', ['Mono', 'Duo', 'Quad'], { help: 'VOICE MODE on the panel' }), setting(56, S.voices, 'Paraphonic Unison', ONOFF, { help: 'Oscillators without a note of their own double one that is held' }),
  setting(57, S.voices, 'Multi Trig', ONOFF, { help: 'Every new note starts the envelopes again' }), setting(67, S.voices, 'Round-Robin Mode', ['Off', 'On, first note resets', 'On'], { help: 'Whether new notes go around the oscillators' }),
  setting(68, S.voices, 'Restore Stolen Voices', ONOFF, { help: 'A note that lost its oscillator comes back when one is free' }), setting(69, S.voices, 'Update Unison on Note-Off', ONOFF),
  setting(40, S.glide, 'Glide Type', ['LCR', 'LCT', 'EXP'], { help: 'Linear constant rate, linear constant time, exponential' }), setting(41, S.glide, 'Gated Glide', ONOFF, { help: 'The glide stops when the key is let go' }), setting(42, S.glide, 'Legato Glide', ONOFF, { help: 'Only between overlapping notes' }),
  setting(43, S.osc, 'Osc 2 Freq Knob Range', numbered(0, 25), SEMI), setting(44, S.osc, 'Osc 3 Freq Knob Range', numbered(0, 25), SEMI), setting(45, S.osc, 'Osc 4 Freq Knob Range', numbered(0, 25), SEMI),
  setting(46, S.osc, 'Hard Sync Enable', ONOFF, { help: 'Without it the three switches do nothing' }), setting(47, S.osc, 'Osc 2 Hard Sync', ONOFF), setting(48, S.osc, 'Osc 3 Hard Sync', ONOFF), setting(49, S.osc, 'Osc 4 Hard Sync', ONOFF),
  setting(70, S.noise, 'Mod Oscillator Square Wave', ['Unipolar', 'Bipolar']), amountOf(71, S.noise, 'Noise Filter Cutoff', 0, 16383, { ...percent, control: 'knob' }),
  setting(51, S.delay, 'Delay Sync', ONOFF), setting(50, S.delay, 'Delay Ping Pong', ONOFF), setting(52, S.delay, 'Delay Filter Brightness', ['Dark', 'Bright']), setting(53, S.delay, 'Delay CV Sync-Bend', ONOFF),
  setting(22, S.seq, 'Arp FW/BW Repeats', ['End notes once', 'End notes twice']), amountOf(23, S.seq, 'Arp/Seq Swing', 819, 15565, { ...swing, control: 'knob', help: '50 %: no swing' }), setting(72, S.seq, 'Arp/Seq Random Repeats', ['No repeats', 'True random'], { help: 'Moog says it has no effect on sequences in firmware 1.3.0' }),
  setting(20, S.seq, 'Sequence Transpose Mode', ['From its first note', 'From middle C']), setting(24, S.seq, 'Sequence Keyboard Control', ONOFF, { help: 'Keys transpose a sequence that plays' }), setting(21, S.seq, 'Arp/Seq Keyed Timing Reset', ONOFF, { help: 'Not while HOLD is on in firmware 1.3.0' }),
  setting(25, S.seq, 'Delay Sequence Change', ONOFF, { help: 'Another sequence starts when the one that plays has ended' }), setting(26, S.seq, 'Sequence Latch Restart', ONOFF, { help: 'Moog says it has no effect in firmware 1.3.0' }), setting(29, S.seq, 'Arp MIDI Output', ONOFF, { help: 'The arpeggiator sends its notes' }),
  setting(32, S.clock, 'Follow MIDI Clock', ONOFF), setting(33, S.clock, 'Follow MIDI Start/Stop', ONOFF), setting(34, S.clock, 'Follow Song Position Pointer', ONOFF), setting(30, S.clock, 'Send MIDI Clock', ['Off', 'Only when playing', 'Always']), setting(31, S.clock, 'Send MIDI Start/Stop', ONOFF),
  setting(27, S.clock, 'Arp/Seq Clock Input Mode', ['Clock', 'Step-advance trigger'], { help: 'What a pulse at CLOCK IN does' }), setting(28, S.clock, 'Arp/Seq Clock Output', ['Always', 'Only when playing']),
  setting(35, S.clock, 'Clock Input PPQN', PPQN, { help: 'Pulses per quarter note at CLOCK IN' }), setting(36, S.clock, 'Clock Output PPQN', PPQN, { help: 'Pulses per quarter note at CLOCK OUT' }),
  setting(54, S.clock, 'Tap-Tempo Clock Division Persistence', ONOFF, { help: 'Off: the clock division goes back when tap tempo ends' }),
  setting(2, S.panel, 'Knob Mode', ['Snap', 'Pass-Thru', 'Relative'], { help: 'What a knob does when it stands elsewhere than the value in use' }),
  setting(59, S.panel, 'KB CV OUT Range', CV), setting(61, S.panel, 'KB VEL OUT Range', AMOUNT), setting(63, S.panel, 'KB AT OUT Range', AMOUNT), setting(65, S.panel, 'KB GATE OUT Level', GATE), setting(64, S.panel, 'MOD WHL OUT Range', AMOUNT),
  setting(60, S.panel, 'Arp/Seq CV OUT Range', CV), setting(62, S.panel, 'Arp/Seq VEL OUT Range', AMOUNT), setting(66, S.panel, 'Arp/Seq GATE OUT Level', GATE),
  setting(73, S.panel, 'Arp/Seq CV OUT Mirrors KB CV', ONOFF, { help: 'While the arpeggiator or sequencer stands still, its jacks give what the keyboard jacks give' }), setting(74, S.panel, 'KB CV OUT Mirrors Arp/Seq CV', ONOFF),
];

// ------------------------------------------------------------------ live values: numbers 1-53
const P = { seq: 'Arpeggiator and sequencer', delay: 'Stereo delay', mod: 'Modulation', osc: 'Oscillators', glide: 'Glide', keys: 'Keyboard' };
/** The unit makes whole beats a minute of it: 20 to 279. */
const tempo = { format: (v) => `${20 + Math.floor((v * 260) / 16384)} BPM`, parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(16383, Math.ceil(((x - 20) * 16384) / 260))); } };
const frequency = (n) => ({ ...around(100, '%', 1), help: `As far as Osc ${n} Freq Knob Range goes (Settings)` });
const own = { help: 'The unit does not tell when its own button is pressed' };
const PANEL = [
  followed(9, P.seq, 'Mode', ['ARP', 'SEQ', 'REC']), live(11, P.seq, 'Play', ONOFF, own), live(12, P.seq, 'Hold', ONOFF, own), live(3, P.seq, 'Rate', null, { ...tempo, help: 'With a clock from outside it picks the clock division instead' }),
  followed(10, P.seq, 'Direction', ['ORDR', 'FWD/BKWD', 'RNDM']), followed(5, P.seq, 'Octaves / sequence', ['1', '2', '3'], { help: 'The octaves of the arpeggiator, or the sequence that plays. Shows the switch on the unit once it is moved: a value sent over MIDI goes back at once' }), live(14, P.seq, 'Clock division', DIVISIONS, { help: 'The length of a step on the unit\'s own clock' }),
  live(13, P.seq, 'Gate length'), live(16, P.seq, 'Swing', null, { ...swing, help: '50 %: no swing. Kept until the unit is switched off; the Settings page stores it' }), live(4, P.seq, 'Sync', ONOFF, { help: 'On: stops a running arpeggio or sequence. MIDI clock is followed without it (Settings, Clock)' }),
  live(6, P.seq, 'Back / forth', ONOFF), live(8, P.seq, 'Invert', ONOFF),
  live(47, P.delay, 'Time'), live(48, P.delay, 'Spacing', null, { ...around(100, '%', 1), help: 'How far the right side is from the left' }),
  live(24, P.mod, 'Rate'), live(25, P.mod, 'Rate, fine', null, { ...around(100, '%', 1), help: 'A small step around the rate' }), live(2, P.mod, 'Mod wheel'),
  live(26, P.osc, 'Osc 1 octave', OCT), live(27, P.osc, 'Osc 2 octave', OCT), live(28, P.osc, 'Osc 3 octave', OCT), live(29, P.osc, 'Osc 4 octave', OCT),
  live(30, P.osc, 'Osc 2 frequency', null, frequency(2)), live(31, P.osc, 'Osc 3 frequency', null, frequency(3)), live(32, P.osc, 'Osc 4 frequency', null, frequency(4)),
  live(23, P.glide, 'Glide', ONOFF), live(18, P.glide, 'Time'),
  live(39, P.keys, 'Bend up', numbered(0, 25), SEMI), live(40, P.keys, 'Bend down', numbered(0, 25), SEMI),
  mirrored(7, 1, 'Arp FW/BW Repeats', 22), mirrored(20, 2, 'Glide Type', 40), mirrored(21, 1, 'Gated Glide', 41), mirrored(22, 1, 'Legato Glide', 42), mirrored(33, 1, 'Hard Sync Enable', 46),
  mirrored(34, 1, 'Osc 2 Hard Sync', 47), mirrored(35, 1, 'Osc 3 Hard Sync', 48), mirrored(36, 1, 'Osc 4 Hard Sync', 49), mirrored(37, 4, 'Keyboard Octave Transpose', 38), mirrored(43, 2, 'Paraphony Mode', 55), mirrored(44, 1, 'Multi Trig', 57),
  mirrored(45, 1, 'Delay Ping Pong', 50), mirrored(46, 1, 'Delay Sync', 51), mirrored(51, 16383, 'Noise Filter Cutoff', 71), mirrored(52, 1, 'Mod Oscillator Square Wave', 70), mirrored(53, 1, 'Arp/Seq Random Repeats', 72),
  inert(1, 16383, 'Pitch wheel'), inert(15, 2, 'Value 15'), inert(17, 1, 'Value 17'), inert(19, 15, 'Glide oscillators'), inert(38, 3, 'Value 38'), inert(41, 15, 'Bend oscillators'), inert(42, 24, 'Value 42'),
  inert(49, 16383, 'Delay time CV 1'), inert(50, 16383, 'Delay time CV 2'),
];
/** Controllers as the unit comes: [controller, number]. The gate length has two; the unit keeps one as soon as a number is written. */
const DELIVERED = {
  1: 2, 3: 24, 5: 18, 8: 3, 9: 51, 12: 47, 13: 48, 14: 16, 15: 13, 16: 30, 17: 31, 18: 32, 65: 23, 69: 12, 73: 11, 74: 26, 75: 27, 76: 28, 77: 29, 80: 33, 81: 34, 82: 35, 83: 36,
  85: 20, 86: 21, 87: 22, 88: 45, 89: 46, 90: 52, 91: 9, 92: 10, 93: 5, 94: 43, 95: 44, 102: 19, 103: 41, 104: 42, 105: 37, 106: 13, 107: 39, 108: 40,
};
const START = {
  settings: [0, 0, 0, 2, 0, 1, 3, 3, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 8192, 1, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 3, 3, 2, 2, 1, 0, 1, 0, 7, 7, 7, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0],
  panel: { 1: 8192, 7: 1, 13: 8192, 14: 16, 16: 8192, 21: 1, 23: 1, 25: 8192, 26: 1, 27: 1, 28: 1, 29: 1, 30: 8192, 31: 8192, 32: 8192, 37: 2, 39: 2, 40: 2, 48: 8192, 52: 1, 53: 1 },
};
export const F = mother({ model: 0x17, settings: SETTINGS, panel: PANEL, delivered: DELIVERED, start: START, first: 100 });

export const channelOf = (ctx) => channelIn(F, ctx);

export default motherEditor({
  F, name: 'Matriarch', USB: /matriarch/i, firmware: [1, 3, 0], answer: 0x18, scaleAt: 1,
  coverage: 'Reads and stores all 76 settings and the controller numbers, sends tuning scales, and moves or follows everything the unit does over MIDI, for firmware 1.3.0. The unit keeps no presets and cannot say where its knobs stand; its sequences do not travel over MIDI. Checked against the unit\'s own firmware in an emulator; not yet with a unit.',
  unitSetup: [
    { name: 'Firmware', value: '1.3.0', where: 'This page names it when the unit answers', need: 'every setting.', more: 'Settings travel over MIDI since 1.2.0; the velocity curves came with 1.3.0.' },
    { name: 'MIDI Out Filter - Panel', value: 'ON', where: 'Settings page, MIDI out filters', need: 'following the unit\'s knobs.', more: 'On the unit: hold HOLD and SYNC ENABLE until SYNC ENABLE blinks; SYNC ENABLE ends it.' },
  ],
  panelNote: 'The filter, mixer and envelope knobs do not use MIDI.',
});
