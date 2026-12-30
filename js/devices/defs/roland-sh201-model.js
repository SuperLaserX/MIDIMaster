// The memory of the Roland SH-201 from its MIDI Implementation 1.00 (the parameter address map): blocks of settings, what each byte
// means and how it reads. Used by roland-sh201.js; docs/devices/roland-sh201.md

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), split = (s) => s.split('|');
const NOTE = split('C|C#|D|D#|E|F|F#|G|G#|A|A#|B');
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
export const PRESETS = split('Reso Bass|Fat Saw Lead|SilkyStrings|RingModBell|OSC SyncLead|SuperSawBrs|Electro Seq|Logic Noize|Fat Bass|201 Lead|SlowSoft Pad|SuperSawKey|FB OSC Lead|Poly Synth|Sweep Arp|S&H FX 1|Deep Bass|Soft Lead|BriteStrings|SH-201 EP|Sweep Up|Trancy 201|Sliced Pd/Bs|NoiseWhistle|SH Bass 101|JP 5th Lead|JP-8 SoftPAD|JP-8 Clav|JP-8SweepPad|JUNO Brass|S&H FX 2|INIT PATCH');
export const placeName = (i) => `${'ABCD'[i >> 3]}-${(i & 7) + 1}`;

const plus = (v) => (v > 0 ? `+${v}` : String(v)), list = (names) => ({ options: (Array.isArray(names) ? names : split(names)).map((s, i) => [i, s]) });
const num = (def = 0, max = 127, min = 0) => ({ min, max, default: def });
/** An amount around the middle: 64 is 0. */
const about = (lo, hi, def = 0, step = 1, unit = '') => ({ min: 64 + lo, max: 64 + hi, default: 64 + def, format: (v) => plus((v - 64) * step) + unit });
const SIGNED = about(-63, 63), OCTAVE = about(-3, 3), SWITCH = { ...list('OFF|ON'), default: 0 }, ON = { ...SWITCH, default: 1 };
const TONES = { ...list('Upper|Lower|Both'), default: 2 };
const hz = (names) => list(names.split(' ').map((s) => (/^\d/.test(s) ? `${s} Hz` : s)));
/** 0-5 ms in tenths, to 10 in halves, to 50 in ones, to 100 in twos: the 126 values between the two ends the document prints. */
export const preDelay = (v) => (v <= 50 ? v / 10 : v <= 60 ? 5 + (v - 50) / 2 : v <= 100 ? v - 50 : 50 + (v - 100) * 2);
const DAMP = { min: 0, max: 36, default: 36, format: (v) => `${v - 36} dB` };
const TEMPO = { nibbles: 3, min: 5, max: 300, default: 120, format: (v) => `${v} BPM` };
const SYNC = list('16 bars|12 bars|8 bars|4 bars|2 bars|1 bar|3/4|2/3|1/2|3/8|1/3|1/4|3/16|1/6|1/8|3/32|1/12|1/16|1/24|1/32');
SYNC.options = SYNC.options.map(([v, s]) => [v, v < 6 ? s.split(' ')[0] : s]);
const WAVES = 'Saw|Square|PW square|Triangle|Sine|Noise|Feedback|Super saw|External input';
const PW_LABEL = { 2: ['Pulse width', undefined], 6: ['Feedback', 'How much of the output goes back into the oscillator.'], 7: ['Spread', 'The spread between the seven saws.'] };
const PW = (wave) => ({ ...num(), wave, dynamicLabel: PW_LABEL, help: 'PW square: pulse width. Feedback: amount. Super saw: spread of the seven saws. The other waves do not use it.' });
const TARGETS = 'OSC1 pitch|OSC1 detune|OSC1 PW|OSC2 pitch|OSC2 detune|OSC2 PW|MIX/MOD balance|Filter cutoff|Filter resonance|Filter key follow|Amp level|Audio filter cutoff|Audio filter resonance|Pitch env A|Pitch env D|OSC1 pitch env depth|OSC2 pitch env depth|LFO1 rate|LFO1 depth 1|LFO1 depth 2|LFO2 rate|LFO2 depth 1|LFO2 depth 2|Filter env A|Filter env D|Filter env S|Filter env R|Filter env depth|Amp env A|Amp env D|Amp env S|Amp env R|Delay time|Delay depth|Reverb time|Reverb depth|Bender';
const EXT = 'The settings of this oscillator do nothing with External input.';

/** [offset, key, card, label, what it holds] */
const osc = (n, at) => [
  [at, `osc${n}Wave`, `OSC ${n}`, 'Wave', { ...list(WAVES), help: EXT }], [at + 1, `osc${n}Wide`, `OSC ${n}`, 'Pitch wide', { ...SWITCH, help: 'Gives the PITCH knob of the unit three times its range.' }],
  [at + 2, `osc${n}Pitch`, `OSC ${n}`, 'Pitch', about(-36, 36)], [at + 3, `osc${n}Detune`, `OSC ${n}`, 'Detune', about(-50, 50, 0, 1, ' ct')],
  [at + 4, `osc${n}Pw`, `OSC ${n}`, 'PW / feedback', PW(at)], [at + 5, `osc${n}EnvDepth`, `OSC ${n}`, 'Pitch envelope depth', SIGNED],
];
const env = (at, id, card) => ['Attack', 'Decay', 'Sustain', 'Release'].map((s, i) => [at + i, `${id}${s[0]}`, card, s, num([0, 40, 127, 10][i])]);
const lfo = (n, at) => [
  [at, `lfo${n}Shape`, `LFO ${n}`, 'Shape', list('Triangle|Sine|Saw|Square|Trapezoid|Sample and hold|Random')], [at + 1, `lfo${n}Rate`, `LFO ${n}`, 'Rate', num(64)],
  [at + 2, `lfo${n}Sync`, `LFO ${n}`, 'Tempo sync', { ...SWITCH, help: 'Roland\'s MIDI document prints this switch as ON, OFF, unlike every other. If it works the wrong way round on your unit, please report it.' }],
  [at + 3, `lfo${n}Note`, `LFO ${n}`, 'Sync note', { ...SYNC, default: 11, help: 'The length of one cycle, as a part of a whole note, with Tempo sync on.' }],
  [at + 4, `lfo${n}Fade`, `LFO ${n}`, 'Fade time', num()], [at + 5, `lfo${n}Key`, `LFO ${n}`, 'Key trigger', { ...SWITCH, help: 'Each key starts the LFO again.' }],
  [at + 6, `lfo${n}To1`, `LFO ${n}`, 'Destination 1', list('OSC1 pitch|OSC1 pulse width|Filter|Audio filter')], [at + 7, `lfo${n}Depth1`, `LFO ${n}`, 'Depth 1', SIGNED],
  [at + 8, `lfo${n}To2`, `LFO ${n}`, 'Destination 2', list('OSC2 pitch|OSC2 pulse width|Amp')], [at + 9, `lfo${n}Depth2`, `LFO ${n}`, 'Depth 2', SIGNED],
];
export const TONE = [
  ...osc(1, 0), ...osc(2, 6), [12, 'pitchA', 'Pitch envelope', 'Attack', num()], [13, 'pitchD', 'Pitch envelope', 'Decay', num()],
  [14, 'mixType', 'MIX/MOD', 'Type', list('Mix|Sync|Ring')], [15, 'balance', 'MIX/MOD', 'Balance', { ...SIGNED, help: 'Negative: OSC 1. Positive: OSC 2.' }], [16, 'lowFreq', 'MIX/MOD', 'Low frequency', list('Flat|Boost|Cut')],
  [17, 'filterType', 'Filter', 'Type', { ...list('Bypass|Low pass|High pass|Band pass'), default: 1 }], [18, 'slope', 'Filter', 'Slope', { ...list('-12 dB|-24 dB'), default: 1 }],
  [19, 'cutoff', 'Filter', 'Cutoff', num(127)], [20, 'keyFollow', 'Filter', 'Key follow', about(-20, 20, 0, 10)], [21, 'cutoffVelocity', 'Filter', 'Velocity to cutoff', SIGNED], [22, 'resonance', 'Filter', 'Resonance', num()],
  ...env(23, 'filterEnv', 'Filter envelope'), [27, 'filterDepth', 'Filter envelope', 'Depth', SIGNED],
  [28, 'overdrive', 'Amp', 'Overdrive', SWITCH], [29, 'drive', 'Amp', 'Drive', num(64)], [30, 'level', 'Amp', 'Level', num(100)], [31, 'levelVelocity', 'Amp', 'Velocity to level', SIGNED],
  [32, 'pan', 'Amp', 'Pan', { ...num(64), format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') }], ...env(33, 'ampEnv', 'Amp envelope'),
  [37, 'delayDepth', 'Effect sends', 'Delay depth', num()], [38, 'reverbDepth', 'Effect sends', 'Reverb depth', num()], ...lfo(1, 39), ...lfo(2, 49),
  [59, 'bend', 'Playing', 'Bend range', { ...num(2, 24), format: (v) => `${v} semitones` }], [60, 'octave', 'Playing', 'Octave shift', OCTAVE], [61, 'portamento', 'Playing', 'Portamento', SWITCH], [62, 'portamentoTime', 'Playing', 'Portamento time', num(20)],
  [63, 'poly', 'Playing', 'Voices', list('Poly|Solo and legato|Solo')],
];
const PATCH = [
  [12, 'patchLevel', 'Patch', 'Level', num(100)], [13, 'toneBalance', 'Patch', 'Tone balance', { ...SIGNED, help: 'Negative: the lower tone. Positive: the upper tone.' }], [14, 'tempo', 'Patch', 'Tempo', TEMPO],
  [17, 'keyMode', 'Keyboard', 'Mode', { ...list('Single|Dual|Split'), help: 'Dual plays both tones at once, Split one on each side of the split point.' }], [18, 'keyPart', 'Keyboard', 'Tone in Single mode', list('Upper|Lower')],
  [19, 'splitPoint', 'Keyboard', 'Split point', { ...num(60, 108, 21), format: noteName }],
  [21, 'modTo', 'Controllers', 'Modulation tones', TONES], [30, 'modAssign', 'Controllers', 'Modulation sets', list('OSC 1 and 2|OSC 1|OSC 2|PW 1|PW 2|Filter|Amp|Audio filter')], [23, 'bendTo', 'Controllers', 'Pitch bend tones', TONES], [24, 'exprTo', 'Controllers', 'Expression tones', TONES],
  [22, 'beamTo', 'D Beam', 'Tones', TONES], [31, 'beamAssign', 'D Beam', 'Controls', { ...list(TARGETS), default: 7 }], [32, 'beamPolarity', 'D Beam', 'Polarity', list('Normal|Reverse')],
  [25, 'activeExpr', 'D Beam', 'Active expression', { ...SWITCH, help: 'EXPRESS then moves from one tone to the other instead of changing the volume.' }],
];
const DELAY = [
  [0, 'delayTime', 'Delay', 'Time', num(64)], [1, 'feedback', 'Delay', 'Feedback', { ...num(59, 98), format: (v) => `${plus((v - 49) * 2)} %` }],
  [2, 'delayDamp', 'Delay', 'HF damp', { ...hz('200 250 315 400 500 630 800 1000 1250 1600 2000 2500 3150 4000 5000 6300 8000 Bypass'), default: 17 }], [3, 'delayRate', 'Delay', 'Modulation rate', num()], [4, 'delayMod', 'Delay', 'Modulation depth', num()],
];
const REVERB = [
  [0, 'reverbTime', 'Reverb', 'Time', num(64)], [1, 'preDelay', 'Reverb', 'Pre delay', { ...num(0, 125), format: (v) => `${preDelay(v).toFixed(1)} ms` }], [2, 'size', 'Reverb', 'Size', { ...num(4, 7), format: (v) => String(v + 1) }],
  [3, 'highCut', 'Reverb', 'High cut', { ...hz('160 200 250 320 400 500 640 800 1000 1250 1600 2000 2500 3200 4000 5000 6400 8000 10000 12500 Bypass'), default: 20 }], [4, 'density', 'Reverb', 'Density', num(127)], [5, 'diffusion', 'Reverb', 'Diffusion', num(127)],
  [6, 'lfFreq', 'Reverb', 'LF damp frequency', hz('50 64 80 100 125 160 200 250 320 400 500 640 800 1000 1250 1600 2000 2500 3200 4000')], [7, 'lfGain', 'Reverb', 'LF damp gain', DAMP],
  [8, 'hfFreq', 'Reverb', 'HF damp frequency', hz('4000 5000 6400 8000 10000 12500')], [9, 'hfGain', 'Reverb', 'HF damp gain', DAMP],
];
const ARP = [
  [0, 'grid', 'Arpeggio', 'Grid', { ...list('1/4|1/8|1/8 light shuffle|1/8 heavy shuffle|1/12|1/16|1/16 light shuffle|1/16 heavy shuffle|1/24'), default: 1 }], [1, 'duration', 'Arpeggio', 'Duration', { ...list('30 %|40 %|50 %|60 %|70 %|80 %|90 %|100 %|120 %|Full'), default: 5 }],
  [2, 'motif', 'Arpeggio', 'Motif', { ...list('Up, lowest|Up, lowest and highest|Up|Down, lowest|Down, lowest and highest|Down|Up and down, lowest|Up and down, lowest and highest|Up and down|Random, lowest|Random|Phrase'), help: 'The order of the held keys. "Lowest" plays the lowest key each time. Phrase plays from one key.' }],
  [3, 'arpOctave', 'Arpeggio', 'Octave range', OCTAVE], [4, 'accent', 'Arpeggio', 'Accent', { ...num(100, 100), help: '100: the velocities of the steps. 0: all the same.' }], [5, 'arpVelocity', 'Arpeggio', 'Velocity', { ...num(), format: (v) => (v ? String(v) : 'As played') }],
  [6, 'endStep', 'Arpeggio', 'Steps', { nibbles: 2, ...num(16, 32, 1) }],
];
const SWITCHES = [[26, 'arp', 'Arpeggio', 'Arpeggio', SWITCH], [27, 'arpHold', 'Arpeggio', 'Hold', SWITCH], [20, 'splitArp', 'Arpeggio', 'Tones in Split mode', TONES]];
const FX_ON = [[28, 'delayOn', 'Delay', 'Delay', SWITCH], [29, 'reverbOn', 'Reverb', 'Reverb', SWITCH]];
const LINE = (n) => [
  [0, `note${n}`, `Note ${n}`, 'Note', { nibbles: 2, ...num(n === 1 ? 60 : 128, 128), format: (v) => (v > 127 ? 'OFF' : noteName(v)), help: 'Counts from the lowest key of the style.' }],
  ...range(32, (s) => [2 + 2 * s, `note${n}s${s + 1}`, `Note ${n}`, `Step ${s + 1}`, { nibbles: 2, ...num(0, 128), format: (v) => (v > 127 ? 'TIE' : v ? String(v) : '-') }]),
];
export const SYSTEM = [
  [5, 'tune', 'Tuning', 'Master tune', { nibbles: 4, min: 24, max: 2024, default: 1024, format: (v) => `${v > 1024 ? '+' : ''}${((v - 1024) / 10).toFixed(1)} ct`, help: '0 is A4 = 440 Hz.' }], [9, 'keyShift', 'Tuning', 'Key shift', about(-24, 24)], [10, 'masterLevel', 'Tuning', 'Master level', num(127)],
  [11, 'clock', 'Clock', 'Clock source', { ...list('Patch|System|MIDI|USB'), help: 'With MIDI or USB the arpeggio, the recorder and synced LFOs wait for a clock from outside.' }], [12, 'systemTempo', 'Clock', 'System tempo', TEMPO],
  [3, 'channel', 'MIDI', 'Channel', list(range(16, (i) => String(i + 1)))], [15, 'rxProgram', 'MIDI', 'Receive program change', ON], [16, 'rxBank', 'MIDI', 'Receive bank select', ON], [17, 'txEdit', 'MIDI', 'Transmit edit data', { ...ON, help: 'On: the unit sends what you change on its panel, so this editor follows.' }],
  [20, 'txProgram', 'MIDI', 'Transmit program change', ON], [21, 'txBank', 'MIDI', 'Transmit bank select', ON], [22, 'txSensing', 'MIDI', 'Transmit active sensing', ON], [18, 'softThru', 'MIDI', 'Soft through', { ...SWITCH, help: 'MIDI IN goes to MIDI OUT as well.' }], [19, 'usbThru', 'MIDI', 'MIDI to USB thru', SWITCH],
  [23, 'keyOctave', 'Keyboard', 'Octave shift', OCTAVE], [24, 'transpose', 'Keyboard', 'Transpose', about(-5, 6)], [25, 'local', 'Keyboard', 'Local', { ...ON, help: 'Off: the keyboard and the panel no longer play the unit itself.' }], [26, 'remote', 'Keyboard', 'Remote keyboard', { ...SWITCH, help: 'On: notes on every channel play the unit.' }],
  [4, 'remain', 'Keyboard', 'Patch remain', { ...SWITCH, help: 'On: held notes go on when you select another patch.' }],
  [27, 'pedalPolarity', 'Pedal and D Beam', 'Pedal polarity', list('Standard|Reverse')], [28, 'pedalAssign', 'Pedal and D Beam', 'Pedal', list('Hold|Modulation|Volume|Tone balance|Pan|Expression|Start / stop|Arpeggio on / off')], [29, 'beamSens', 'Pedal and D Beam', 'D Beam sensitivity', num(4, 8, 1)],
  [30, 'recSync', 'Recorder', 'Send clock', SWITCH], [31, 'metronome', 'Recorder', 'Metronome', list('Off|Recording|Recording and playback|Always')], [32, 'metroLevel', 'Recorder', 'Metronome level', num(4, 7)],
];
/** The blocks of a patch: [address in the patch, bytes, section, key prefix, rows]. */
export const PATCH_BLOCKS = [
  [0, 33, 'common', '', [...PATCH, ...SWITCHES.map((r) => [...r, 'arp']), ...FX_ON.map((r) => [...r, 'effects'])]], [128, 64, 'upper', 'u', TONE], [256, 64, 'lower', 'l', TONE], [384, 5, 'effects', '', DELAY], [512, 10, 'effects', '', REVERB], [640, 8, 'arp', '', ARP],
  ...range(16, (n) => [768 + 128 * n, 66, 'arp', '', LINE(n + 1)]),
];
/** Controllers the knobs send (owner's manual p. 72): tone settings whose stored value is the controller's own 0-127. */
export const CC = {
  u: { osc1Pw: 3, osc1EnvDepth: 24, osc2Pw: 95, osc2EnvDepth: 25, pitchA: 26, pitchD: 27, balance: 8, cutoff: 74, resonance: 71, filterEnvA: 82, filterEnvS: 28, filterEnvR: 29, filterDepth: 81, level: 14, ampEnvA: 73, ampEnvD: 75, ampEnvS: 31, ampEnvR: 72, delayDepth: 93, reverbDepth: 91, lfo1Rate: 16, lfo1Depth1: 18, lfo1Depth2: 19, lfo2Rate: 17, lfo2Depth1: 22, lfo2Depth2: 23 },
  l: { osc1Pw: 80, osc1EnvDepth: 70, osc2Pw: 87, pitchA: 89, pitchD: 90, balance: 9, cutoff: 102, resonance: 104, filterEnvA: 105, filterEnvD: 106, filterEnvS: 107, filterEnvR: 108, filterDepth: 109, level: 15, ampEnvA: 110, ampEnvD: 111, ampEnvS: 112, ampEnvR: 113, delayDepth: 94, reverbDepth: 92, lfo1Rate: 114, lfo1Depth1: 115, lfo1Depth2: 116, lfo2Rate: 117, lfo2Depth1: 118, lfo2Depth2: 119 },
  '': { delayTime: 12, reverbTime: 13 },
};
