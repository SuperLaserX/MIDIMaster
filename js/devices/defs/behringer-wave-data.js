// Behringer Wave: the tables of its manual. A program is 121 bytes: name (16), wavetable, split point, keyboard mode, then
// 51 bytes for group A and 51 for group B. The global settings are 20 bytes, a sequence 578.

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const NAME = 16, PSIZE = 121, GSIZE = 20, SSIZE = 578, STEPS = 64, VOICES = 8, GROUP = [19, 70], GROUP_SIZE = 51;
export const LISTEN_WT = 0, LISTEN_TR = 1, FIRST_TR = 32, FIRST_WT = 64, FRAMES = 64, FRAME = 128;
const list = (...t) => t.map((x, i) => [i, `${i} ${x}`]);
const ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };

const TABLES = ['Harmonic Bliss', 'Harmonic Bliss2', 'Bells', 'WindSweep ResoFlute', 'Churchy', 'Harmonic MixBlend', 'WoodwindSweep ResoVibe', 'SylvanSweep ResoWind', 'PercuStrings', 'VoxEnsemble', 'Reso',
  'Chiaroscuro', 'SweepingHigh', 'HarmonicStrike', 'OrganicRegisters', 'HarmonicSaw Accordionizer', 'SweepFrenzy', 'Spectrum Shift', 'Harmonic Sweep Oscillation', 'ElectricP', 'Robotic', 'StrongHrm',
  'EchoScape Spectrum', 'HighHarmonic Emphasis', 'Organic Ascend Sweep', 'EchoColor Spectrum Shift', 'BrassForm SawVariants', 'VoxForm', 'PhaseString Ensemble', 'PulseShift Modulation', 'Upper Wavetable', 'PianoSaxo'];
const SHIPPED = { 32: ['PanFlute', 'Pizzi', 'Steel Guitar', 'Elec. Cello', 'Xylophon', 'Harp', 'Pizzagogo', 'Soft Bell EP', 'Medium EP', 'Trumpet', 'Mute Trumpet', 'Duuhh'],
  64: ['Pipes Xfade', 'PD_Saw', 'DX_Tubular', 'DX_E.Guitar', 'DX_FullTine', 'Vibe-rant', 'DX_Bass', 'StratoSweep', 'FormantPad', 'FairVox', 'SpaceSweep', 'SoundTrack', 'PWMstringer', 'Hoover', 'PD_Saw', 'PD_SQU', 'PD_TPL', 'PD_DBL', 'PD_SPL', 'PD_RES', 'Wurli', 'Rhodos', 'Vorcode'] };
/** The wavetables and transients; user(n): the name the unit gave for user slot n, if it was read. */
export const waveOptions = (user = () => null) => range(128).map((n) => {
  if (n < 32) return [n, `${n} ${TABLES[n]}${n === 31 ? ' (transient)' : ''}`];
  const kind = n < FIRST_WT ? 'transient' : 'wavetable', first = n < FIRST_WT ? FIRST_TR : FIRST_WT;
  return [n, `${n} ${user(n) ?? SHIPPED[first][n - first] ?? 'User'} (user ${kind})`];
});
export const KEYB = list('Poly', 'Quad', 'Duo', 'Mono (unison)', 'A quad / B quad', 'A mono / B quad', 'A mono / B poly', 'A poly / B mono', 'A mono / B mono', 'A poly / B mono from CV IN');
const LFO10 = (from) => range(10 - from, from).map((i) => [i, `${i} LFO, step ${i - from + 1} of ${10 - from}`]);

// [offset in the group, tab, group, label, { cc | nrpn, ... }]
const analog = [
  [13, 'LFO', 'LFO delay', { cc: 12, help: 'Up to 10 seconds' }], [14, 'LFO', 'Waveshape', { cc: 13, help: 'Triangle, ramp, sawtooth and square, in this order. The manual does not say where each starts' }], [15, 'LFO', 'Rate', { cc: 14, help: '0.2 to 12 Hz' }],
  [16, 'Envelope 1 (filter)', 'Attack 1', { cc: 18 }], [17, 'Envelope 1 (filter)', 'Decay 1', { cc: 19 }], [18, 'Envelope 1 (filter)', 'Sustain 1', { cc: 20 }], [19, 'Envelope 1 (filter)', 'Release 1', { cc: 21 }],
  [27, 'Envelope 2 (loudness)', 'Attack 2', { cc: 22 }], [28, 'Envelope 2 (loudness)', 'Decay 2', { cc: 23 }], [29, 'Envelope 2 (loudness)', 'Sustain 2', { cc: 24 }], [30, 'Envelope 2 (loudness)', 'Release 2', { cc: 25 }],
  [24, 'Envelope 3', 'Attack 3', { cc: 15 }], [25, 'Envelope 3', 'Decay 3', { cc: 16 }], [26, 'Envelope 3', 'Env 3 att', { cc: 17, help: 'On pitch the middle is no modulation, lower goes down and higher goes up. On the waves 0 is none' }],
  [20, 'Modifiers', 'VCF cutoff', { cc: 74 }], [21, 'Modifiers', 'VCF emphasis', { cc: 71 }], [22, 'Modifiers', 'Waves osc', { cc: 26, help: 'The place in the wavetable. With a transient: the start point' }], [23, 'Modifiers', 'Waves sub', { cc: 27, help: 'The place in the wavetable for the sub oscillator. With a transient: its start point' }],
  [32, 'Modifier controls', 'Env 1 > VCF', { cc: 28 }], [33, 'Modifier controls', 'Env 2 > loudness', { cc: 29, help: 'The level of this group' }], [34, 'Modifier controls', 'Env 1 > waves', { cc: 30, help: 'With a transient: the loop point' }], [31, 'Modifier controls', 'Mod wheel', { cc: 1, noReceive: true, help: 'The stored position of the wheel' }],
].map(([at, g, label, x]) => [at, 'analog', g, label, x]);
const touch = (what) => list('Off', what, `LFO ${what.toLowerCase()} modulation`), sense = list('Off', 'Low', 'Medium', 'High');
const digital = [
  [35, 'Waves', 'UW (upper table)', { nrpn: 12, options: list('Selected wavetable', 'Upper wavetable', 'Selected wavetable, no 60-63, no wrapping') }],
  [36, 'Waves', 'SW (sub oscillator)', { nrpn: 13, options: list('As the main oscillator, plus Waves sub', 'Waves sub only', 'Envelope 3 in place of envelope 1', 'Sub oscillator off', 'Hard sync', 'Ring modulation', 'Noise'), help: 'What the sub oscillator plays' }],
  [37, 'Keyboard', 'KW (keys > waves)', { nrpn: 14, options: list('Off', 'Higher waves, 1', 'Higher waves, 2', 'Higher waves, 3', 'One wave for each key', 'Waves skipped, 1', 'Waves skipped, 2', 'Waves skipped, 3') }],
  [38, 'Keyboard', 'KF (keys > filter)', { nrpn: 15, options: list('Off', 'Below 100 %, 1', 'Below 100 %, 2', 'About 100 %', 'Above 100 %, 1', 'Above 100 %, 2', 'Above 100 %, 3', 'About 200 %') }],
  [39, 'Keyboard', 'KL (keys > loudness)', { nrpn: 16, options: [...range(4).map((i) => [i, `${i} Higher keys louder`]), [4, '4 All keys the same'], ...range(3, 5).map((i) => [i, `${i} Lower keys louder`])] }],
  [40, 'LFO and mod wheel', 'MW (mod > waves)', { nrpn: 17, options: [...list('Off', 'LFO, amount by the wheel', 'The wheel itself'), ...LFO10(3)], help: 'Modulation of the waves. The LFO steps go from 10 to 100 %' }],
  [41, 'LFO and mod wheel', 'MF (mod > filter)', { nrpn: 18, options: [...list('Off', 'LFO, amount by the wheel', 'The wheel itself', 'Emphasis by the wheel'), ...LFO10(4)], help: 'Modulation of the filter. The LFO steps go from 10 to 100 %' }],
  [42, 'LFO and mod wheel', 'ML (LFO > loudness)', { nrpn: 19, ...ONOFF, help: 'LFO to loudness. With FIRM on Enhanced the wheel sets the amount' }],
  [43, 'Bender', 'BD (bend target)', { nrpn: 20, options: list('Off', 'Pitch', 'Filter', 'Waves', 'Pitch of the sub oscillator', 'Pitch and filter', 'Pitch and waves', 'Filter and waves') }],
  [44, 'Bender', 'BI (bend range)', { nrpn: 21, options: list('2 semitones', 'Major third', 'Fifth', '1 octave', '2 octaves', '1 octave in semitones') }],
  [45, 'Touch and velocity', 'TW (touch > waves)', { nrpn: 22, options: touch('Wave') }], [46, 'Touch and velocity', 'TF (touch > filter)', { nrpn: 23, options: touch('Filter') }],
  [47, 'Touch and velocity', 'TL (touch > loudness)', { nrpn: 24, options: touch('Loudness') }], [48, 'Touch and velocity', 'TM (touch > mod wheel)', { nrpn: 25, ...ONOFF, help: 'Aftertouch works as the mod wheel' }],
  [49, 'Touch and velocity', 'VF (velocity > filter)', { nrpn: 26, options: sense }], [50, 'Touch and velocity', 'VL (velocity > loudness)', { nrpn: 27, options: sense }],
].map(([at, g, label, x]) => [at, 'digital', g, label, x]);
const tuning = [
  [0, 'Pitch', 'DETU (sub detune)', { nrpn: 28, options: list('None', 'Slight', 'Increased', 'Obvious', 'Strong', '+5 semitones', '+1 octave', '+2 octaves', '-1 octave', '-2 octaves'), help: 'Sub oscillator against the main one' }],
  [1, 'Pitch', 'MO (LFO > main pitch)', { nrpn: 29, ...ONOFF }], [2, 'Pitch', 'MS (LFO > sub pitch)', { nrpn: 30, ...ONOFF }],
  [3, 'Pitch', 'EO (env 3 > main pitch)', { nrpn: 31, options: [[0, '0 Off'], [1, '1 On'], ...range(8, 2).map((i) => [i, `${i} Portamento, time ${i - 1}`])] }], [4, 'Pitch', 'ES (env 3 > sub pitch)', { nrpn: 32, ...ONOFF }],
  ...range(8).map((v) => [5 + v, 'SEMIT', `V${v + 1}`, { nrpn: 33 + v, max: 63, control: 'number' }]),
].map(([at, g, label, x]) => [at, 'tuning', g, label, x]);
/** The settings of one group (51 bytes, each once). */
export const GROUP_ROWS = [...analog, ...digital, ...tuning];

const TXRX = list('Off', 'Send', 'Receive', 'Send and receive'), SOURCES = ['Internal', 'DIN MIDI', 'USB MIDI', 'Analog trigger'], RATES = ['1 pulse a step', '2 ppqn', '24 ppqn', '48 ppqn'];
export const DIV = list('1/4', '1/8', '1/16', '1/32', '1/4 triplet', '1/8 triplet', '1/16 triplet');
const ARP = ['up', 'down', 'up and down', 'random', 'moving'];
const two = (n) => String(n).padStart(2, '0');
/** The global settings: [offset, group, label, {...}]. */
export const GLOBAL_ROWS = [
  [0, 'MIDI', 'MIDI channel', { options: [[0, 'Off'], ...range(16, 1).map((i) => [i, String(i)])], help: 'Off stops all MIDI: then only the panel can switch it on again' }],
  [2, 'MIDI', 'SYSEX', { ...ONOFF, readOnly: true, help: 'Set it on the unit: without it the editor gets no answer' }],
  [3, 'MIDI', 'LOCAL', { ...ONOFF, help: 'Off: the keyboard and the controls only send MIDI' }], [8, 'MIDI', 'PAR-COM', { options: TXRX, help: 'Controllers for the sound settings. The editor needs Send and receive' }],
  [5, 'MIDI', 'TOUCH', { options: TXRX, help: 'Aftertouch over MIDI' }],
  [1, 'Unit', 'TUNE', { max: 99, format: (v) => `${400 + v} Hz`, parse: (t) => { const m = /(\d+)/.exec(t); return m ? Number(m[1]) - (Number(m[1]) >= 400 ? 400 : 0) : null; } }],
  [4, 'Unit', 'EXP-PED', { options: list('Off', 'Loudness', 'VCF cutoff', 'VCF emphasis', 'Wavetable position', 'Mod wheel') }], [6, 'Unit', 'BRT', { max: 99, help: 'Brightness of the display' }], [7, 'Unit', 'CNT', { max: 99, help: 'Contrast of the display' }],
  [9, 'Unit', 'FIRM', { options: list('Original', 'Enhanced') }], [10, 'Unit', 'OSC', { options: list('Original', 'Enhanced') }], [11, 'Unit', 'LFO', { options: list('Original', 'Modern') }],
  [12, 'Arpeggiator and sequencer', 'MOD', { options: [[0, '0 Sequencer'], ...[1, 2].flatMap((a) => ARP.map((x, i) => [10 * a + i + 1, `${a}${i + 1} Arpeggiator ${a}, ${x}`]))] }],
  [13, 'Arpeggiator and sequencer', 'CLK', { options: [...RATES.map((r, i) => [i, `${two(i)} ${SOURCES[0]}, ${r}`]), [12, `12 ${SOURCES[1]}`], [22, `22 ${SOURCES[2]}`], ...RATES.map((r, i) => [30 + i, `3${i} ${SOURCES[3]}, ${r}`])] }],
  [14, 'Arpeggiator and sequencer', 'GAT', { min: 1, max: 99 }], [15, 'Arpeggiator and sequencer', 'DIV', { options: DIV }],
  [16, 'Arpeggiator and sequencer', 'BPM', { min: 40, max: 240, control: 'number', get: (d) => (d[16] << 7) | d[17], set: (d, v) => { d[16] = v >> 7; d[17] = v & 127; } }],
  [18, 'Arpeggiator and sequencer', 'MTN', { ...ONOFF, help: 'Metronome' }],
  [19, 'Arpeggiator and sequencer', 'OVP', { options: [[0, '00 Replace, keys transpose'], [1, '01 Replace, keys play'], [10, '10 Overdub, keys transpose'], [11, '11 Overdub, keys play']] }],
];
