// Names on the screens of the Juno-X and Jupiter-X (Parameter Guides) for the settings that the MIDI Implementation names in its own way,
// and the cards they are shown on. Used by zencore-synth.js. A setting without an entry keeps the document's name.

import { noteName } from '../../core/music.js';

const note = (v) => `${noteName(v)} (${v})`;
const bpm = { format: (v) => `${(v / 100).toFixed(2)} BPM`, parse: (t) => { const v = Math.round(parseFloat(t) * 100); return Number.isFinite(v) ? v : null; }, default: 12000, input: 'number' };
const each = (names, from, to) => Object.fromEntries(names.map((n) => [from(n), to(n)]));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const FUNCS = {
  ...each([1, 2, 3], (n) => `Assignable Button(${n}) Function`, (n) => `S${n} Func`), ...each([1, 2, 3], (n) => `Assignable Button(${n}) Mode`, (n) => `S${n} Mode`),
  ...each([1, 2], (n) => `Control Wheel${n} Function`, (n) => `Wheel${n}`), 'Hold Pedal Function': 'Hold', 'Hold Pedal Polarity': 'Hold Pole', 'Ctrl Pedal Function': 'Ctrl', 'Assignable Slider(1) Function': 'SL1', 'Assignable Slider(2) Function': 'SL2',
};

export const SCREEN = {
  note,
  tempo: bpm,
  // stored in 0.1 cent; the screen shows the pitch of middle A
  masterTune: { default: 0, format: (v) => `${(440 * 2 ** (v / 12000)).toFixed(1)} Hz`, parse: (t) => { const hz = parseFloat(t); return hz > 0 ? Math.round(12000 * Math.log2(hz / 440)) : null; } },
  scene: { ...FUNCS, ...each([1, 2, 3, 4], (n) => `Control Source(${n})`, (n) => `CtrlSrc${n}`), ...each([1, 2, 3, 4, 5], (n) => `Voice Reserve Layer(${n})`, (n) => (n === 5 ? 'Part R' : `Part ${n}`)), 'Scene Level': 'Level', 'Scene Tempo': 'Tempo', 'Part Crossfade Position': 'Part XFade Pos' },
  sceneGroup: (l) => (/^Voice/.test(l) ? 'Voice reserve' : /Pedal|Slider/.test(l) ? 'Pedals and sliders' : /Button/.test(l) ? 'Buttons' : /Wheel/.test(l) ? 'Wheels' : /^Control Source/.test(l) ? 'Control sources' : 'Scene'),
  part: {
    'Part Switch': 'Part Sw', 'Mute Switch': 'Mute', 'Part Level (CC#7)': 'Level', 'Part Pan (CC#10)': 'Pan', 'Part Coarse Tune (RPN#2)': 'Coarse Tune', 'Part Fine Tune (RPN#1)': 'Fine Tune', 'Part Mono/Poly': 'Mono/Poly', 'Part Legato Switch': 'Legato Sw',
    'Part Bend Range': 'Bend Range', 'Part Portamento Switch (CC#65)': 'Porta Sw', 'Part Portamento Time (CC#5)': 'Porta Time', 'Part Cutoff Offset (CC#74)': 'Cutoff', 'Part Resonance Offset (CC#71)': 'Resonance', 'Part Attack Time Offset (CC#73)': 'Attack',
    'Part Decay Time Offset (CC#75)': 'Decay', 'Part Release Time Offset (CC#72)': 'Release', 'Part Vibrato Rate (CC#76)': 'Vib Rate', 'Part Vibrato Depth (CC#77)': 'Vib Depth', 'Part Vibrato Delay (CC#78)': 'Vib Delay', 'Unison Switch': 'Unison Sw',
    'Follow Tone MFX': 'FllwToneMFX', 'Part Chorus Send Level (CC#93)': 'Cho Send', 'Part Reverb Send Level (CC#91)': 'Rev Send', 'Part Delay Send Level': 'Dly Send', 'Part Octave Shift': 'Octave Shift', 'Part Velocity Sens Offset': 'Velo Sens',
    'Voice Assign Mode': 'Voice Assign', 'Part Scale Tune Type': 'Type', 'Part Scale Tune Key': 'Key', ...each(NOTES, (n) => `Part Scale Tune for ${n}`, (n) => n),
    'Receive Program Change': 'Rx PC', 'Receive Bank Select': 'Rx Bank', 'Receive Pitch Bend': 'Rx Bend', 'Receive Poly Key Pressure': 'Rx Poly Pres', 'Receive Channel Pressure': 'Rx Ch Pres', 'Receive Modulation': 'Rx Mod', 'Receive Volume': 'Rx Volume', 'Receive Pan': 'Rx Pan',
    'Receive Expression': 'Rx Exp', 'Receive Hold-1': 'Rx Hold-1', 'Receive Channel': 'Rx Ch', 'Keyboard Velocity Mode': 'KBD Velo', 'Keyboard Fixed Velocity': 'KBD Fixed Velo', 'Velocity Curve Type': 'Velo Curve',
    ...each(['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'], (n) => `Part Amp ${n} Offset`, (n) => n), ...each(['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time', 'Envelope Depth'], (n) => `Part Filter ${n} Offset`, (n) => n),
    ...each(['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time', 'Envelope Depth'], (n) => `Part Pitch ${n} Offset`, (n) => n), 'Part Filter Keyfollow Offset': 'Keyfollow',
    'Part Filter LFO Depth': 'Filter LFO Depth', 'Part Amp LFO Depth': 'Amp LFO Depth', 'Part Pitch LFO Depth': 'Pitch LFO Depth',
  },
  partGroup: (l) => (/^Receive/.test(l) ? 'MIDI' : /Scale Tune/.test(l) ? 'Scale tune' : /Tune|Octave/.test(l) ? 'Tuning' : /LFO/.test(l) ? 'LFO depth offsets' : /^Part Amp/.test(l) ? 'Amp envelope offsets' : /^Part Filter/.test(l) ? 'Filter envelope offsets' : /^Part Pitch/.test(l) ? 'Pitch envelope offsets'
    : /Offset \(|Vibrato/.test(l) ? 'Tone offsets' : /Send|Output|Follow/.test(l) ? 'Sends' : /Part Switch|Mute|Level|Pan \(|Panel/.test(l) ? 'Part' : 'Playing'),
  zone: {
    'Keyboard Switch': 'Keyboard Sw', 'Keyboard Range Lower': 'Key Rng Low', 'Keyboard Range Upper': 'Key Rng Upp', 'Keyboard Fade Width Lower': 'Key Fade Low', 'Keyboard Fade Width Upper': 'Key Fade Upp', 'Velocity Range Lower': 'Velo Rng Low', 'Velocity Range Upper': 'Velo Rng Upp',
    'Velocity Fade Width Lower': 'Velo FadeLow', 'Velocity Fade Width Upper': 'Velo FadeUpp', ...each([1, 2, 3], (n) => `Rx Assignable Button(${n})`, (n) => `Rx S${n}`), ...each([1, 2], (n) => `Rx Control Wheel${n}`, (n) => `Rx Wheel${n}`), 'RX Hold Pedal': 'Rx HoldPdl', 'Rx Control Pedal': 'Rx CtrlPdl', 'Rx Assignable Slider(1)': 'Rx SL1', 'Rx Assignable Slider(2)': 'Rx SL2',
    'Master Keyboard Tx CH': 'Mkb Ch', 'Master Keyboard Bank MSB': 'Mkb MSB', 'Master Keyboard Bank LSB': 'Mkb LSB', 'Master Keyboard Program Change': 'Mkb PC', 'Master Keyboard Volume': 'Mkb Volume',
  },
  zoneGroup: (l) => (/^Rx/i.test(l) ? 'Rx on this zone' : /^Master|^Tx/.test(l) ? 'Master keyboard' : 'Zone'),
  eq: { ...each(['Input', 'Low', 'Mid', 'Mid1', 'Mid2', 'Mid3', 'High'], (n) => `EQ ${n} Gain`, (n) => (n === 'Input' ? 'In Gain' : `${n} Gain`)), ...each(['Low', 'Mid', 'Mid1', 'Mid2', 'Mid3', 'High'], (n) => `EQ ${n} Frequency`, (n) => `${n} Freq`), ...each(['Mid', 'Mid1', 'Mid2', 'Mid3'], (n) => `EQ ${n} Q`, (n) => `${n} Q`) },
  drive: { 'Drive Switch': 'Drive Sw', 'Chorus Send Level': 'Cho Send Lev', 'Reverb Send Level': 'Rev Send Lev', 'Delay Send Level': 'Dly Send Lev' },
  arpCommon: { 'Master Switch': 'Arpeggio Sw', 'Master Hold Switch': 'Hold Sw', 'Keys Detect': 'Keys Sw', 'Beat Detect': 'Beat Sw', 'Beat Detect Sens': 'Beat Sens', 'G-Shuffle Rate': 'G-Shuffle', 'Original Type No.': 'Type', 'Original Rhythm No.': 'Rhythm', 'Keyboard Input Range Lower': 'In Range Low', 'Keyboard Input Range Upper': 'In Range Up' },
  arp: {
    'Part Switch': 'Switch', 'Octave Range': 'Oct Range', 'Part Hold Switch': 'Hold Sw', 'Shuffle Resolution': 'Shuffle Reso', 'End of Grid': 'Grid Length', 'Offset Velocity': 'Offset Velo', 'Ducking Rate': 'Duck Rate', 'Ducking Note': 'Duck Note', 'Ducking Part': 'Duck Part', 'Key Range Low': 'K-Range Lo',
    'Key Range Octave': 'K-Range Oct', 'Note Off Mode': 'Note Off', 'Pattern Change Timing': 'Timing', 'Reset Octave Shift': 'Reset Oct', 'Arp Poly Remain Notes': 'Poly Remain', 'Key Switch Sync': 'Key Sw Sync', 'I-Arp Style Part': 'I-ARP Style Part', 'I-Arp Style': 'I-ARP Style', 'Arp Style': 'ARP Style',
    'Arp Variation': 'Variation', 'Arp Step Switch': 'Arp Step Sw', 'Probability Style': 'Style', 'Probability Amount': 'Amount', 'Probability Amount Direction': 'Amount Dir', 'Probability Amount Auto': 'Amount Auto', 'Probability Velocity Amount': 'Velo Amount', 'Probability Grid Offset': 'Grid Offset',
  },
  arpGroup: (l) => (/^Probability/.test(l) ? 'Probability' : /Grid/.test(l) ? 'Grid' : /Part Switch|Style|Variation|Mode$|Step|Motif|Octave Range|^Duration|Initial/.test(l) && l !== 'Note Off Mode' ? 'Arpeggio part' : 'Setting'),
  system: {
    'Master Tune': 'MasterTune', 'Master Key Shift': 'MasKeyShift', 'ScaleTune Sw': 'ScaleTuneSw', 'Scene Control Channel': 'Ctrl Ch', 'Remote Keyboard': 'Remote Kbd', 'Control Source Select': 'Ctrl Src Sel', ...each([1, 2, 3, 4], (n) => `System Control Source(${n})`, (n) => `SysCtrlSrc${n}`),
    'System Tempo': 'Tempo', 'Tempo Source': 'Tempo Src', 'Receive Program Change': 'Rx PC', 'Receive Bank Select': 'Rx Bank', 'Noise Suppressor Switch': 'NS Switch', 'Mic Noise Supressor Threshold': 'NS Threshold', 'Mic Noise Supressor Release': 'NS Release', 'Mic Comp Switch': 'CompSwitch',
    'Mic Comp Attack Time': 'CompAttack', 'Mic Comp Release Time': 'CompRelease', 'Mic Comp Threshold': 'CompThreshold', 'Mic Comp Ratio': 'CompRatio', 'Mic Comp Knee': 'CompKnee', 'Mic Comp Output Gain': 'CompOutGain', 'Mic Thru Switch': 'Mic Thru', 'Mic Reverb Send Level': 'Rev Send Lev',
    'Mic Chorus Send Level': 'Cho Send Lev', 'Mic Delay Send Level': 'Dly Send Lev', 'USB Audio Input Level': 'USB In Lev', 'USB Audio Output Level': 'USB Out Lev', 'Local Switch': 'Local Sw', 'Aging Warm-Up': 'Warm-Up', 'Aging Initial Temperature': 'Init Temp',
    'Arpeggio Set Rhythm Tempo': 'Set Tempo', 'Arpeggio Set Rhythm Sound': 'Set DrumKit', 'Arpeggio Set Type Sound': 'Set Tone', 'Button Color Set': 'Button Color Set',
  },
  systemGroup: (l) => (/^Mic|^Noise/.test(l) ? 'Mic input' : /^Aging/.test(l) ? 'Aging' : /^Arpeggio/.test(l) ? 'Arpeggio' : /Chorus Source|Reverb Source|Delay Source/.test(l) ? 'Effect sources' : /Tempo/.test(l) ? 'Tempo' : /Receive|Control (Source|Channel)|Keyboard|Local/.test(l) ? 'MIDI' : 'General'),
  control: {
    'Transmit Program Change': 'Tx PC', 'Transmit Bank Select': 'Tx Bank', 'Keyboard Velocity': 'Velocity', 'Keyboard Velocity Curve': 'Velo Crv', 'Keyboard Velocity Curve Offset': 'Velo Offset', ...FUNCS, 'Assignable Button Source': 'Source', 'Hold Pedal Source': 'Hold Source', 'Ctrl Pedal Source': 'Ctrl Source',
    'Assignable Slider(1) Source': 'SL1 Source', 'Assignable Slider(2) Source': 'SL2 Source', ...each([1, 2], (n) => `Control Wheel${n} Source`, (n) => `Wheel${n} Source`), ...each(['1-5', '6-10', '11-15'], (n) => `Part Button Assign [${n.replace('-', ']-[')}]`, (n) => n), ...each(['1-5', '6-10', '11-15'], (n) => `Part Button Assign SHIFT+[${n.replace('-', ']-[')}]`, (n) => `${n}+(S)`), 'Part Button Assign [4]-[8]': '4-8', 'Part Button Assign SHIFT+[4]-[8]': '4-8+(S)', 'Part Button Assign [9]-[13]': '9-13', 'Part Button Assign SHIFT+[9]-[13]': '9-13+(S)', 'Aftertouch Sens': 'Aft Sens',
  },
  controlGroup: (l) => (/^Transmit/.test(l) ? 'MIDI Tx' : /Part Button/.test(l) ? 'Part buttons' : /Assignable Button/.test(l) ? 'S1-S3 buttons' : /Pedal/.test(l) ? 'Pedals' : /Slider/.test(l) ? 'Sliders' : /Wheel/.test(l) ? 'Wheels' : 'Keyboard'),
  rd: { 'SymReso Switch': 'Sympathetic resonance', 'SymReso Depth': 'Depth', 'Cabinet Resonance': 'Cabinet resonance' },
};

// ------------------------------------------------------------------ the analog models (one block for all of them)
// rows: [name in the MIDI Implementation, name on the screen, section, card, what differs]. Which field a panel setting is was
// read off the units' own presets: a JUNO's pulse is OSC1, its sawtooth OSC2, its sub oscillator OSC3; switches store 0 / 255.
const ON_OFF = { options: [[0, 'OFF'], [255, 'ON']], control: 'switch', format: undefined };
const FILTER = { options: [[0, 'R'], [2, 'M'], [3, 'S']], format: undefined }; // 1 is the JUPITER-8's, no JUNO preset has it
const JUNO = (feet, pwModes, bend) => [
  ['LFO RATE', 'LFO RATE', 'osc', 'LFO'], ['LFO DELAY TIME', 'LFO DELAY TIME', 'osc', 'LFO'],
  ['OSC1 FEET', feet[0], 'osc', 'Oscillator', { options: feet[1], format: undefined }], ['OSC1 MOD', 'OSC LFO MOD', 'osc', 'Oscillator', { min: 0 }],
  ['OSC1 PULSE WIDTH', 'PULSE WIDTH MOD', 'osc', 'Oscillator'], ['OSC1 PULSE WIDTH MODE', 'PW MODE', 'osc', 'Oscillator', { options: pwModes }],
  ['OSC1 LEVEL', 'PW SWITCH', 'osc', 'Mixer', ON_OFF], ['OSC2 LEVEL', 'SAW SWITCH', 'osc', 'Mixer', ON_OFF], ['OSC3 LEVEL', 'SUB LEVEL', 'osc', 'Mixer'], ['NOISE LEVEL', 'NOISE LEVEL', 'osc', 'Mixer'],
  ['FILTER HPF STEP', 'HPF-STEP', 'filter', 'Filter'], ['FILTER TYPE', 'VINTAGE FLT TYPE', 'filter', 'Filter', FILTER], ['FILTER FREQ', 'CUTOFF', 'filter', 'Filter'], ['FILTER RESO', 'RESONANCE', 'filter', 'Filter'],
  ['FILTER ENV DEPTH', 'FLT ENV DEPTH', 'filter', 'Filter'], ['FILTER MOD', 'FILTER MOD', 'filter', 'Filter', { min: 0 }], ['FILTER KEY FOLLOW', 'FLT KEY FOLLOW', 'filter', 'Filter', { min: 0 }],
  ['AMP LEVEL', 'AMP LEVEL', 'filter', 'Amp'], ['AMP ENV SELECT', 'AMP ENV SEL', 'filter', 'Amp', { options: [[0, 'ENV F&A'], [2, 'G-AMP']] }],
  ['ENV2 ATTACK', 'ENV ATTACK', 'filter', 'Envelope'], ['ENV2 DECAY', 'ENV DECAY', 'filter', 'Envelope'], ['ENV2 SUSTAIN', 'ENV SUSTAIN', 'filter', 'Envelope'], ['ENV2 RELEASE', 'ENV RELEASE', 'filter', 'Envelope'],
  ...COMMON(BEND(bend)),
];
// fields with the same value in every preset of the model
const juno = (model, lfo) => ({
  model, lfo_wave_form: lfo, osc1_mod: 0, osc1_wave_form: 6, osc1_feet: 2, osc1_pwm_depth: 63, osc1_pulse_width: 0, osc1_pulse_width_mode: 1, osc2_wave_form: 7, osc3_wave_form: 8, osc1_level: 0, osc2_level: 255, osc3_level: 0, noise_level: 0,
  filter_slope: 2, filter_hpf_step: 1, filter_freq: 1023, filter_key_follow: 0, amp_level: 100, env1_sustain: 1023, env2_sustain: 1023, bender_pitch_depth: 200, modulation_lfo_depth: 20,
});

/** The settings every analog model ends with. */
const COMMON = (bend, porta = [[0, 'OFF'], [1, 'ON']]) => [
  ['KEY MODE', 'KEY MODE', 'common', 'Character'], ['PITCH DRIFT', 'PITCH DRIFT', 'common', 'Character'], ['CONDITION', 'CONDITION', 'common', 'Character'], ['PARAMETER EXPANSION SWITCH', 'PARAM EXPANSION', 'common', 'Character'],
  ...bend, ['MODULATION LFO DEPTH', 'MODULATION LFO', 'common', 'Bend and modulation'],
  ['PORTAMENTO MODE', 'PORTA MODE', 'common', 'Portamento', { options: porta }], ['PORTAMENTO TIME', 'PORTA TIME', 'common', 'Portamento'], ['PORTAMENTO CURVE TYPE', 'PORTA CRV', 'common', 'Portamento'],
  ['AFTER TOUCH SENS LFO', 'AFT LFO', 'common', 'Aftertouch'], ['AFTER TOUCH SENS FREQ', 'AFT FREQ', 'common', 'Aftertouch'], ['AFTER TOUCH SENS LEVEL', 'AFT LEVEL', 'common', 'Aftertouch'],
];
const BEND = (max) => [['BENDER PITCH DEPTH', 'BEND PITCH', 'common', 'Bend and modulation', { max }], ['BENDER FILTER DEPTH', 'BEND FILTER', 'common', 'Bend and modulation']];
const EG = (n, label, group) => ['ATTACK', 'DECAY', 'SUSTAIN', 'RELEASE'].map((x) => [`ENV${n} ${x}`, `${label} ${x}`, 'filter', group]);
const FEET = { options: [[1, "16'"], [2, "8'"], [3, "4'"], [4, "2'"]], format: undefined };
const list = (...options) => ({ options, format: undefined });
const ENVS = list([0, 'ENV1'], [1, 'ENV2']);
const LFO_WAVE = (...n) => list(...n.map((i) => [i, { 0: 'SINE', 1: 'TRI', 3: 'SAW-DW', 4: 'SQR', 7: 'S&H' }[i]]));
const PW_MODES = { options: [[0, 'LFO'], [1, 'MANUAL'], [2, 'ENV']] };
const filterRows = (type) => [
  ['FILTER TYPE', 'VINTAGE FLT TYPE', 'filter', 'Filter', type], ['FILTER FREQ', 'CUTOFF', 'filter', 'Filter'], ['FILTER RESO', 'RESONANCE', 'filter', 'Filter'], ['FILTER ENV DEPTH', 'FLT ENV DEPTH', 'filter', 'Filter'],
  ['FILTER MOD', 'FILTER MOD', 'filter', 'Filter', { min: 0 }], ['FILTER KEY FOLLOW', 'FLT KEY FOLLOW', 'filter', 'Filter', { min: 0 }],
];
const JUPITER8 = [
  ['LFO RATE', 'LFO RATE', 'osc', 'LFO'], ['LFO DELAY TIME', 'LFO DELAY TIME', 'osc', 'LFO'], ['LFO WAVE FORM', 'LFO WAVEFORM', 'osc', 'LFO', LFO_WAVE(0, 3, 4, 7)],
  ['OSC1 MOD', 'LFO MOD', 'osc', 'Oscillator', { min: 0 }], ['OSC1 PITCH ENV DEPTH', 'PIT ENV DEPTH', 'osc', 'Oscillator'], ['OSC1 DEST SELECT', 'DEST SELECT', 'osc', 'Oscillator'],
  ['OSC1 PULSE WIDTH', 'PULSE WIDTH MOD', 'osc', 'Oscillator'], ['OSC1 PULSE WIDTH MODE', 'PW MODE', 'osc', 'Oscillator', PW_MODES],
  ['OSC1 FEET', 'OSC1 RANGE', 'osc', 'Oscillator', FEET], ['OSC1 WAVE FORM', 'OSC1 WAVEFORM', 'osc', 'Oscillator', list([11, 'TRI'], [12, 'SAW'], [13, 'PW'], [14, 'SQR'])],
  ['MOD DEPTH', 'CROSS MOD', 'osc', 'Oscillator', { input: 'number' }], ['MOD MODE', 'SYNC SWITCH', 'osc', 'Oscillator', { ...list([3, 'OFF'], [1, 'ON']) }],
  ['OSC2 MODE', 'OSC2 MODE', 'osc', 'Oscillator 2', { options: [[0, 'NORMAL'], [1, 'LOW FREQ']] }], ['OSC2 LOW FREQ PITCH', 'LOW FREQ', 'osc', 'Oscillator 2', { help: 'With OSC2 MODE at LOW FREQ' }],
  ['OSC2 COARSE TUNE', 'OSC2 RANGE', 'osc', 'Oscillator 2', { min: -12, max: 24 }], ['OSC2 FINE TUNE', 'OSC2 FINE TUNE', 'osc', 'Oscillator 2'], ['OSC2 WAVE FORM', 'OSC2 WAVEFORM', 'osc', 'Oscillator 2', list([10, 'SINE'], [12, 'SAW'], [13, 'PW'], [15, 'NOISE'])],
  ['OSC1 LEVEL', 'OSC1 LEVEL', 'osc', 'Mixer'], ['OSC2 LEVEL', 'OSC2 LEVEL', 'osc', 'Mixer'],
  ['FILTER HPF', 'HPF', 'filter', 'Filter'], ...filterRows(list([1, 'JP'], [2, 'M'], [3, 'S'])), ['FILTER SLOPE', 'FILTER SLOPE', 'filter', 'Filter', { options: [[0, '-12dB'], [2, '-24dB']] }], ['FILTER ENV SELECT', 'FLT ENV MODE', 'filter', 'Filter', ENVS],
  ['AMP LEVEL', 'AMP LEVEL', 'filter', 'Amp'], ['AMP MOD STEP', 'AMP MOD-STEP', 'filter', 'Amp'],
  ...EG(1, 'ENV1', 'Envelope 1'), ['ENV1 KEY FOLLOW STEP', 'ENV1 KEY FLW SW', 'filter', 'Envelope 1', list([0, 'OFF'], [2, 'ON'], [5, 'INV'])], ...EG(2, 'ENV2', 'Envelope'), ['ENV2 KEY FOLLOW STEP', 'ENV2 KEY FLW SW', 'filter', 'Envelope', list([0, 'OFF'], [2, 'ON'])],
  ...COMMON(BEND(1200)),
];
const JX_WAVE = list([16, 'SAW'], [17, 'PULSE'], [18, 'SQR'], [19, 'NOISE']);
const jxOsc = (n) => [
  [`OSC${n} FEET`, `OSC${n} RANGE`, 'osc', n === 1 ? 'Oscillator' : 'Oscillator 2', FEET], [`OSC${n} WAVE FORM`, `OSC${n} WAVEFORM`, 'osc', n === 1 ? 'Oscillator' : 'Oscillator 2', JX_WAVE], ...(n === 2 ? [['MOD MODE', 'OSC2 MOD MODE', 'osc', 'Oscillator 2', { options: [[0, 'OFF'], [1, 'SYNC'], [3, 'X-MOD']] }]] : []),
  [`OSC${n} COARSE TUNE`, `OSC${n} TUNE`, 'osc', n === 1 ? 'Oscillator' : 'Oscillator 2', { min: -12, max: 12 }], ...(n === 2 ? [['OSC2 FINE TUNE', 'OSC2 FINE TUNE', 'osc', 'Oscillator 2']] : []),
  [`OSC${n} MOD`, `OSC${n} LFO MOD`, 'osc', n === 1 ? 'Oscillator' : 'Oscillator 2', { min: 0 }], [`OSC${n} PITCH ENV DEPTH`, `OSC${n} PIT ENV`, 'osc', n === 1 ? 'Oscillator' : 'Oscillator 2'],
];
const JX8P = [
  ['LFO WAVE FORM', 'LFO WAVEFORM', 'osc', 'LFO', LFO_WAVE(0, 4, 7)], ['LFO RATE', 'LFO RATE', 'osc', 'LFO'], ['LFO DELAY TIME', 'LFO DELAY TIME', 'osc', 'LFO'],
  ...jxOsc(1), ...jxOsc(2), ['DYNAMICS PITCH', 'PITCH DYNAMICS', 'osc', 'Pitch envelope'], ['OSC1 ENVT SELECT', 'OSC ENV MODE', 'osc', 'Pitch envelope', ENVS],
  ['OSC1 LEVEL', 'OSC1 LEVEL', 'osc', 'Mixer'], ['OSC2 LEVEL', 'OSC2 LEVEL', 'osc', 'Mixer'], ['MIXER ENV DEPTH', 'MIXER ENV DEPTH', 'osc', 'Mixer', { min: 0 }], ['MIXER DYNAMICS', 'MIXER DYNAMICS', 'osc', 'Mixer'], ['MIXER ENV SELECT', 'MIXER ENV MODE', 'osc', 'Mixer', ENVS],
  ['FILTER HPF STEP', 'HPF-STEP', 'filter', 'Filter'], ...filterRows(FILTER), ['DYNAMICS FILTER', 'FILTER DYNAMICS', 'filter', 'Filter'], ['FILTER ENV SELECT', 'FLT ENV MODE', 'filter', 'Filter', ENVS],
  ['AMP LEVEL', 'AMP LEVEL', 'filter', 'Amp'], ['AMP ENV SELECT', 'AMP ENV SEL', 'filter', 'Amp', { options: [[1, 'ENV2'], [3, 'G-ENV2']] }], ['DYNAMICS AMP', 'AMP DYNAMICS', 'filter', 'Amp'],
  ...EG(1, 'ENV1', 'Envelope 1'), ['ENV1 KEY FOLLOW STEP', 'ENV1 KEY FOLLOW-S', 'filter', 'Envelope 1', { max: 3 }], ...EG(2, 'ENV2', 'Envelope'), ['ENV2 KEY FOLLOW STEP', 'ENV2 KEY FOLLOW-S', 'filter', 'Envelope'],
  ...COMMON([['BENDER PITCH DEPTH STEP', 'BEND PITCH-STEP', 'common', 'Bend and modulation']]),
];
const SH101 = [
  ['LFO RATE', 'LFO RATE', 'osc', 'LFO'], ['LFO WAVE FORM', 'LFO WAVEFORM', 'osc', 'LFO', LFO_WAVE(1, 4, 7)],
  ['OSC1 MOD', 'OSC LFO MOD', 'osc', 'Oscillator', { min: 0 }], ['OSC1 FEET', 'OSC RANGE', 'osc', 'Oscillator', FEET], ['OSC1 PULSE WIDTH', 'PULSE WIDTH MOD', 'osc', 'Oscillator'], ['OSC1 PULSE WIDTH MODE', 'PW MODE', 'osc', 'Oscillator', PW_MODES],
  ['OSC1 LEVEL', 'PW LEVEL', 'osc', 'Mixer'], ['OSC2 LEVEL', 'SAW LEVEL', 'osc', 'Mixer'], ['OSC3 LEVEL', 'SUB OSC LEVEL', 'osc', 'Mixer'], ['OSC3 WAVE FORM', 'SUB OSC', 'osc', 'Mixer', list([2, '1OCT DN'], [3, '2OCT DN1'], [4, '2OCT DN2'])], ['NOISE LEVEL', 'NOISE LEVEL', 'osc', 'Mixer'],
  ...filterRows(FILTER), ['AMP ENV SELECT', 'AMP ENV SEL', 'filter', 'Amp', { options: [[0, 'ENV F&A'], [2, 'G-AMP']] }], ['AMP LEVEL', 'AMP LEVEL', 'filter', 'Amp'],
  ['ENV2 MODE', 'ENV MODE', 'filter', 'Envelope'], ...EG(2, 'ENV', 'Envelope'),
  ...COMMON(BEND(1500), [[0, 'OFF'], [1, 'ON'], [2, 'AUTO']]),
];
const start = { filter_freq: 1023, amp_level: 100, env1_sustain: 1023, env2_sustain: 1023, bender_pitch_depth: 200, osc3_feet: 2 }; // sounds as soon as it is played

export const SYN0_VIEWS = {
  1: { name: 'JUPITER-8', rows: JUPITER8, init: { ...start, model: 1, osc1_feet: 2, osc1_wave_form: 12, osc1_pwm_depth: 63, osc1_pulse_width_mode: 1, osc1_level: 255, osc2_wave_form: 12, osc2_level: 0, osc2_low_freq_pitch: 44, mod_mode: 3, filter_type: 1, filter_slope: 2, amp_env_select: 0, lfo_rate: 700, modulation_lfo_depth: 14 } },
  2: { name: 'JX-8P', rows: JX8P, init: { ...start, model: 2, osc1_feet: 2, osc1_wave_form: 16, osc1_level: 255, osc2_feet: 2, osc2_wave_form: 16, osc2_level: 0, mod_mode: 0, filter_slope: 2, amp_env_select: 1, bender_pitch_depth: 2400, bender_pitch_depth_step: 0, lfo_rate: 842, modulation_lfo_depth: 45 } },
  3: { name: 'JUNO-106', init: juno(3, 1), rows: JUNO(['OSC RANGE', [[1, "16'"], [2, "8'"], [3, "4'"]]], [[0, 'LFO'], [1, 'MANUAL']], 1200) },
  4: { name: 'SH-101', rows: SH101, init: { ...start, model: 4, lfo_wave_form: 1, lfo_rate: 509, osc1_feet: 2, osc1_wave_form: 0, osc1_pwm_depth: 63, osc1_pulse_width_mode: 1, osc1_level: 0, osc2_wave_form: 1, osc2_level: 255, osc3_wave_form: 2, osc3_level: 0, osc3_feet: 1, osc3_coarse_tune: -12, filter_slope: 2, modulation_lfo_depth: 30 } },
  5: { name: 'JUNO-60', init: juno(5, 0), rows: JUNO(['OCTAVE', [[1, 'DOWN'], [2, 'NORMAL'], [3, 'UP']]], [[0, 'LFO'], [1, 'MANUAL'], [2, 'ENV']], 700) },
};

// ------------------------------------------------------------------ effect types as the Juno-X and Jupiter-X screens list them
// The screens number the multi-effects their own way; the memory holds the engine's number (checked on the units' own tone
// files: every stored value fits the type under the engine's numbering, one in four does not under the screen's).
const MFX_ORDER = '0 Thru;1 Equalizer;77 Mid-Side EQ;2 Spectrum;3 Isolator;4 Low Boost;5 SuperFilter;88 MM Filter;6 Step Filter;7 Enhancer;92 Exciter;8 Auto Wah;9 Humanizer;11 Phaser;12 Small Phaser;13 Script 90;90 Script 100;14 Step Phaser;15 M StagePhsr;16 Inf Phaser;24 Flanger;73 SBF-325;25 StepFlanger;23 Chorus;26 Hexa-Chorus;27 Trem Chorus;28 Space-D;72 CE-1;74 SDD-320;87 JUNO Chorus;17 Ring Mod;18 Tremolo;19 Auto Pan;20 Slicer;21 Rotary;22 VK Rotary;29 Overdrive;30 Distortion;31 T-Scream;86 Fuzz;79 Fattener;89 HMS Distort;84 Saturator;85 W Saturator;32 Gt Amp Sim;81 EP Amp Sim;10 Speaker Sim;33 Compressor;78 M/S Comp;34 Limiter;35 Sustainer;76 Transient;36 Gate;37 Delay;38 Mod Delay;75 2Tap PanDly;39 3Tap PanDly;40 4Tap PanDly;41 MultiTapDly;42 Reverse Dly;43 TimeCtrlDly;44 Tape Echo;80 M/S Delay;82 DJFX Looper;83 BPM Looper;45 LOFI Comp;46 Bit Crusher;91 Phonograph;47 PitchShiftr;48 2V PShifter;49 OD → Chorus;50 OD → Flanger;51 OD → Delay;52 DS → Chorus;53 DS → Flanger;54 DS → Delay;55 OD/DS → T. Wah;56 OD/DS → A. Wah;57 Gt → Chorus;58 Gt → Flanger;59 Gt → Phaser;60 Gt → Delay;61 EP → Tremolo;62 EP → Chorus;63 EP → Flanger;64 EP → Phaser;65 EP → Delay;66 Enhncr → Cho;67 Enhncr → Fl;68 Enhncr → Dly;69 Chorus → Dly;70 Flanger → Dly;71 Chorus → Fl;93 JD Multi';
const numbered = (text) => text.split(';').map((t, i) => { const [n, ...name] = t.split(' '); return [Number(n), `${String(i).padStart(2, '0')} ${name.join(' ')}`]; });
/** zencore() options of these units: the two effects the MV-1 does not have, and the type lists. */
export const SYNTH_EFFECTS = {
  moreChorus: [['JV Chorus', [
    ['Filter Type', 'OFF|LPF|HPF', 0, 2, 0], ['Cutoff Freq', '200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000 [Hz]', 0, 16, 6], ['Pre Delay', 41, 0, 125, 20],
    ['Rate (sync sw)', 2, 0, 1, 0], ['Rate (Hz)', 19, 1, 200, 20], ['Rate (note)', 20, 0, 21, 18], ['Depth', 0, 0, 127, 40], ['Phase', '0~180 [deg]', 0, 90, 90], ['Feedback', 0, 0, 127, 8]]]],
  moreReverb: [['Gated Reverb', [['Type', 'NORMAL|REVERSE|SWEEP1|SWEEP2', 0, 3, 0], ['Pre Delay', 41, 0, 125, 10], ['Gate Time', '5~500 [ms]', 0, 99, 79]]]],
  junoModes: 'I|II|I+II|JX I|JX II|III|I+III|II+III|I+II+III',
  blockLabels: {
    'Delay (sync sw)': 'Dly Sync', 'Delay (msec)': 'Dly Msec', 'Delay (note)': 'Dly Note', 'Delay Time (sync sw)': 'Dly Sync', 'Delay Time (msec)': 'Dly Msec', 'Delay Time (note)': 'Dly Note',
    'Delay 1 Feedback': 'Feedback', ...Object.fromEntries([1, 2, 3].flatMap((n) => ['Pan', 'Level'].map((x) => [`Delay ${n} ${x}`, `Dly${n} ${x}`]))),
    'Input Mode': 'Input', 'Tremolo Switch': 'Trm Switch', 'Tremolo Mod Wave': 'Trm ModWave', 'Tremolo Rate (sync sw)': 'Trm Sync', 'Tremolo Rate (Hz)': 'Trm Hz', 'Tremolo Rate (note)': 'Trm Note', 'Tremolo Depth': 'Trm Depth',
    'Rate (sync sw)': 'Rate Sync', 'Rate (Hz)': 'Rate Hz', 'Rate (note)': 'Rate Note',
  },
  typeLabels: {
    mfx: numbered(MFX_ORDER),
    chorus: numbered('0 OFF;1 Chorus;2 CE-1;3 SDD-320;4 Delay;5 T-Ctrl Dly;6 Delay → Trem;7 2Tap PanDly;8 3Tap PanDly;9 JUNO Chorus;10 JV Chorus'),
    delay: numbered('0 OFF;4 Delay;5 T-Ctrl Dly;6 Delay → Trem;7 2Tap PanDly;8 3Tap PanDly'), // the delay block stores the chorus list's numbers (the units' own scenes)
    reverb: numbered('0 OFF;1 INTEGRA7Rev;2 Warm Hall;3 Hall;4 GS Reverb;5 SRV-2000;6 SRV-2000NL;7 GM2 Reverb;8 GatedReverb'),
  },
};
