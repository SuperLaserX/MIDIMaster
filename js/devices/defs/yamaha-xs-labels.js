// The Yamaha MOX and the units after it: what each byte of an object is called and where the editor shows it (docs/devices/yamaha-mox6.md).
// Addresses as in the unit's own parameter tables; ranges and start values come from the unit's map (yamaha-mox6-map.js).
// Entry: 'hex offset': [label, group, extra]; extra.f: its value text (yamaha-xs-show.js, yamaha-motif-show.js). What has no entry is a fixed byte.
const each = (list, f) => Object.assign({}, ...list.map((x, i) => f(x, i))), hx = (n) => n.toString(16), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const f = (label, group, id, more) => [label, group, { ...(id ? { f: id } : {}), ...more }];

const EFFECT = (name, group, n, ...rest) => ({ 0: [`${name} type`, group], 2: ['Preset', group, { preset: true }], ...each(upTo(n), (i) => ({ [hx(4 + 2 * i)]: [`Parameter ${i + 1}`, group, { fx: i }] })), ...each(rest, ([label, id], i) => ({ [hx(4 + 2 * n + i)]: f(label, group, id) })) });
const REVERB = EFFECT('Reverb', 'Reverb', 16, ['Return'], ['Pan', 'pan']), CHORUS = EFFECT('Chorus', 'Chorus', 16, ['Return'], ['Pan', 'pan'], ['To reverb']), MASTER = EFFECT('Master effect', 'Master effect', 16, ['Switch', 'on']);
const insertion = (s) => EFFECT(`Insertion ${s}`, `Insertion ${s}`, 16), audio = (s) => EFFECT(`A/D insertion ${s}`, `A/D input insertion ${s}`, 16);
const BANDS = ['Low', 'Low mid', 'Mid', 'High mid', 'High'], EQ = 'Master EQ';
const MASTER_EQ = { 3: f('Low shape', EQ, 'shelf'), 13: f('High shape', EQ, 'shelf'), ...each(BANDS, (b, i) => ({ [hx(4 * i)]: f(`${b} gain`, EQ, 'gain12'), [hx(4 * i + 1)]: f(`${b} frequency`, EQ, 'bandFreq'), [hx(4 * i + 2)]: f(`${b} Q`, EQ, 'tenth') })) };
const AUDIO = { 0: f('Mono / stereo', 'A/D input', 'audio'), 1: ['Volume', 'A/D input'], 2: f('Pan', 'A/D input', 'pan'), 3: ['Reverb send', 'A/D input'], 4: ['Chorus send', 'A/D input'], 6: ['Dry level', 'A/D input'] };
const AEG = 'Amplitude EG offset', FILTER = 'Filter offset';
const KNOBS = { '1e': ['Knobs', 'Knobs', { knobs: true }] };
const EQ3 = (group) => ({ '2c': f('Low frequency', group, 'freq'), '2e': f('Low gain', group, 'gainQ'), 30: f('Mid frequency', group, 'freq'), 32: f('Mid gain', group, 'gainQ'), 33: f('Mid Q', group, 'qList'), 34: f('High frequency', group, 'freq'), 36: f('High gain', group, 'gainQ') });
const COMMON = {
  18: f('Main category', 'Category', 'vcat'), 19: ['Sub category', 'Category', { sub: 'voice' }], ...KNOBS, '1f': f('Pan', 'Level', 'pan'), '3f': ['Volume', 'Level'],
  21: f('Attack', AEG, '64'), 22: f('Decay', AEG, '64'), 23: f('Sustain', AEG, '64'), 24: f('Release', AEG, '64'), 25: f('EG attack', FILTER, '64'), 26: f('EG decay', FILTER, '64'), 28: f('EG release', FILTER, '64'), 29: f('EG depth', FILTER, '64'), '2a': f('Cutoff', FILTER, '64'), '2b': f('Resonance', FILTER, '64'),
  ...EQ3('Equalizer'), 38: f('Assign 1', 'Knobs', '64'), 39: f('Assign 2', 'Knobs', '64'), '3a': f('A.Func 1', 'Assignable function buttons', 'func'), '3b': f('A.Func 2', 'Assignable function buttons', 'func'),
};
/** Six controller sets of 4 bytes. */
const SETS = each(upTo(6), (i) => ({ [hx(4 * i + 1)]: f(`Set ${i + 1} source`, 'Controller sets', 'source'), [hx(4 * i + 2)]: [`Set ${i + 1} destination`, 'Controller sets', { dest: true }], [hx(4 * i)]: f(`Set ${i + 1} depth`, 'Controller sets', '64') }));
const LFO = 'Common LFO', LD = 'LFO destinations', ST = 'LFO user wave';
const A = 'Arpeggio', AL = 'Arpeggio limits', AP = 'Arpeggio play effects', AB = 'Arpeggio buttons', AV = 'Velocity rate of each button', AG = 'Gate time rate of each button';
/** The arpeggio of a voice (403000) and of a part (340000): the same settings at other places. */
const buttons = (type, velocity, gate) => each(upTo(6), (i) => ({ [hx(type + 2 * i)]: [`ARP ${i + 1}`, AB, { arp: true }], [hx(velocity + 2 * i)]: f(`ARP ${i + 1}`, AV, '128'), [hx(gate + 2 * i)]: f(`ARP ${i + 1}`, AG, '128') }));
const ARP_VOICE = {
  e: f('Switch', A, 'on'), 0: f('Selected button', A, 'selected'), 2: ['Tempo', A], 15: f('Hold', A, 'arpHold'), 14: f('Loop', A, 'on'), '2e': f('Trigger mode', A, 'trigger'), '1b': f('Key mode', A, 'arpKey'), '1c': f('Velocity mode', A, 'arpVel'), '1d': f('Change timing', A, 'arpChange'),
  17: f('Note limit low', AL, 'note'), 18: f('Note limit high', AL, 'note'), 19: ['Velocity limit low', AL], '1a': ['Velocity limit high', AL],
  16: f('Unit multiply', AP, 'arpUnit'), '1e': f('Quantize value', AP, 'arpTicks'), '1f': f('Quantize strength', AP, 'percent'), 28: f('Swing', AP, '128'), 20: f('Velocity rate', AP, 'percent'), 22: f('Gate time rate', AP, 'percent'), '2c': f('Octave range', AP, 'octave'), '2d': f('Output octave shift', AP, 'octave'),
  '2a': f('Accent velocity threshold', AP, 'off0'), '2b': f('Accent starts quantized', AP, 'on'), '2f': f('Random sound effects', AP, 'on'), 30: f('Sound effects by key on', AP, 'on'), 31: f('Sound effect velocity', AP, '64'), ...buttons(0x4a, 0x32, 0x3e),
};
const ARP_PART = {
  0: f('Switch', A, 'on'), 1: f('Output switch', A, 'on'), 2: f('Transmit channel', A, 'arpTx'), 3: f('Arpeggio play only', A, 'on'), 7: f('Hold', A, 'arpHold'), 6: f('Loop', A, 'on'), 20: f('Trigger mode', A, 'trigger'), d: f('Key mode', A, 'arpKey'), e: f('Velocity mode', A, 'arpVel'), f: f('Change timing', A, 'arpChange'),
  9: f('Note limit low', AL, 'note'), a: f('Note limit high', AL, 'note'), b: ['Velocity limit low', AL], c: ['Velocity limit high', AL],
  8: f('Unit multiply', AP, 'arpUnit'), 10: f('Quantize value', AP, 'arpTicks'), 11: f('Quantize strength', AP, 'percent'), '1a': f('Swing', AP, '128'), 12: f('Velocity rate', AP, 'percent'), 14: f('Gate time rate', AP, 'percent'), '1e': f('Octave range', AP, 'octave'), '1f': f('Output octave shift', AP, 'octave'),
  '1c': f('Accent velocity threshold', AP, 'off0'), '1d': f('Accent starts quantized', AP, 'on'), 21: f('Random sound effects', AP, 'on'), 22: f('Sound effects by key on', AP, 'on'), 23: f('Sound effect velocity', AP, '64'), ...buttons(0x3c, 0x24, 0x30),
};
/** What the arpeggios of all parts share. */
const ARP_COMMON = { 4: f('Switch', A, 'on'), 0: f('Selected button', A, 'selected'), 2: ['Tempo', A], 5: f('Sync quantize', A, 'arpSync'), 6: f('Quantize strength', AP, '128'), 8: f('Gate time rate', AP, '128'), a: f('Velocity rate', AP, '128'), c: f('Swing', AP, '128') };

const scale = (group, points, offsets) => each(upTo(4), (i) => ({ [hx(points + i)]: f(`Break point ${i + 1}`, group, 'note'), [hx(offsets + 2 * i)]: f(`Offset ${i + 1}`, group, '128') }));
const times = (group, from, list) => each(list, (n, i) => ({ [hx(from + i)]: [n, group] })), levels = (group, from) => each(['Hold level', 'Attack level', 'Decay 1 level', 'Sustain level', 'Release level'], (n, i) => ({ [hx(from + 2 * i)]: f(n, group, '128') }));
const TIMES = ['Hold time', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'];
const OSC = 'Oscillator', AMP = 'Amplitude', AE = 'Amplitude EG', PE = 'Pitch EG', FE = 'Filter EG', F = 'Filter';
const eq = (group, at) => ({ [hx(at)]: f('Type', group, 'eqType'), [hx(at + 1)]: f('Q', group, 'qList'), [hx(at + 2)]: f('Low frequency', group, 'freq'), [hx(at + 4)]: f('Low gain', group, 'gainQ'), [hx(at + 6)]: f('High frequency', group, 'freq'), [hx(at + 8)]: f('High gain', group, 'gainQ') });
const ELEMENT = {
  0: f('Element', OSC, 'on'), 2: ['Wave', OSC, { wave: true }], 11: f('Insertion', OSC, 'insertion'), 9: f('Expanded articulation', OSC, 'xa'), 4: f('Element group', OSC, 'one'), 10: f('Delay tempo sync', OSC, 'on'), f: ['Key on delay', OSC], 16: f('Delay tempo', OSC, 'tempo'), 17: f('Half damper', OSC, 'on'), 12: ['Controller sets', OSC, { bits: 'set' }], 14: ['Common LFO boxes', OSC, { bits: 'box' }],
  a: f('Note limit low', 'Limits', 'note'), b: f('Note limit high', 'Limits', 'note'), c: ['Velocity limit low', 'Limits'], d: ['Velocity limit high', 'Limits'], e: ['Velocity cross fade', 'Limits'],
  '1a': ['Level', AMP], 5: f('Pan', AMP, 'pan'), 7: f('Alternate pan', AMP, 'altPan'), 6: ['Random pan', AMP], 8: f('Scaling pan', AMP, '64'),
  '1b': f('Velocity level', 'Amplitude velocity', '64'), '1c': ['Velocity level offset', 'Amplitude velocity'], '1d': ['Velocity curve', 'Amplitude velocity'], 28: f('EG time segment', 'Amplitude velocity', 'segment'), 29: f('Velocity to EG time', 'Amplitude velocity', '64'),
  ...times(AE, 0x1e, ['Attack time', 'Decay 1 time', 'Decay 2 time', 'Half damper time', 'Release time']), 23: ['Initial level', AE], 24: ['Attack level', AE], 25: ['Decay 1 level', AE], 26: ['Sustain level', AE],
  38: f('Level key follow', 'Amplitude key follow', 'follow'), '2a': f('EG time key follow', 'Amplitude key follow', '64'), '2b': f('EG time center key', 'Amplitude key follow', 'note'), 39: f('Release adjust', 'Amplitude key follow', '64'), ...scale('Amplitude scaling', 0x2c, 0x30),
  '3a': f('Coarse', 'Pitch', '64'), '3b': f('Fine', 'Pitch', '64'), 40: f('Fine scaling', 'Pitch', '64'), '3d': ['Random', 'Pitch'], '3c': f('Velocity pitch', 'Pitch velocity', '64'), 51: f('EG time segment', 'Pitch velocity', 'segment'), 52: f('Velocity to EG time', 'Pitch velocity', '64'), 53: f('Velocity to EG depth', 'Pitch velocity', '64'), 54: ['Velocity curve', 'Pitch velocity'],
  ...times(PE, 0x41, TIMES), ...levels(PE, 0x46), 50: f('EG depth', PE, '64'), '3e': f('Pitch key follow', 'Pitch key follow', 'pitchFollow'), '3f': f('Pitch center key', 'Pitch key follow', 'note'), 55: f('EG time key follow', 'Pitch key follow', '64'), 56: f('EG time center key', 'Pitch key follow', 'note'),
};
const ELEMENT2 = {
  0: f('Type', F, 'filterX'), 2: ['Cutoff', F], 5: ['Resonance', F], a: f('Distance', F, '128'), c: ['Gain', F], 8: ['HPF cutoff', F], 33: f('HPF key follow', F, 'follow'),
  4: f('Velocity cutoff', 'Filter velocity', '64'), 6: f('Velocity resonance', 'Filter velocity', '64'), '1f': f('EG time segment', 'Filter velocity', 'segment'), 20: f('Velocity to EG time', 'Filter velocity', '64'), 21: f('Velocity to EG depth', 'Filter velocity', '64'), 22: ['Velocity curve', 'Filter velocity'],
  ...times(FE, 0xe, TIMES), ...levels(FE, 0x14), '1e': f('EG depth', FE, '64'), 32: f('Cutoff key follow', 'Filter key follow', 'follow'), 23: f('EG time key follow', 'Filter key follow', '64'), 24: f('EG time center key', 'Filter key follow', 'note'), ...scale('Filter scaling', 0x25, 0x2a),
  ...eq('Element EQ', 0x34), '3e': f('Wave', 'Element LFO', 'elfo'), 41: ['Speed', 'Element LFO'], '3f': f('Key on reset', 'Element LFO', 'on'), 40: ['Key on delay', 'Element LFO'], 45: ['Fade in time', 'Element LFO'], 42: ['Amplitude modulation', 'Element LFO'], 43: ['Pitch modulation', 'Element LFO'], 44: ['Filter modulation', 'Element LFO'],
  46: f('Phase offset', 'Common LFO amount', 'phase'), 47: ['Box 1 ratio', 'Common LFO amount'], 48: ['Box 2 ratio', 'Common LFO amount'], 49: ['Box 3 ratio', 'Common LFO amount'],
};
const KEY = {
  0: f('Key', OSC, 'on'), 2: ['Wave', OSC, { wave: true }], c: f('Insertion', 'Output', 'insertion'), a: ['Reverb send', 'Output'], b: ['Chorus send', 'Output'], 5: f('Assign mode', 'Play mode', 'assign'), 4: f('Receive note off', 'Play mode', 'on'), 6: f('Alternate group', 'Play mode', 'off0'),
  e: ['Level', AMP], f: f('Velocity level', AMP, '64'), 7: f('Pan', AMP, 'pan'), 9: f('Alternate pan', AMP, 'altPan'), 8: ['Random pan', AMP], 11: ['Attack time', AE], 12: ['Decay 1 time', AE], 17: ['Decay 1 level', AE], 13: f('Decay 2 time', AE, 'hold127'),
  '1a': f('Coarse', 'Pitch', '64'), '1b': f('Fine', 'Pitch', '64'), '1c': f('Velocity pitch', 'Pitch', '64'), '1e': ['LPF cutoff', F], 20: f('Velocity cutoff', F, '64'), 21: ['LPF resonance', F], 22: ['HPF cutoff', F], ...eq('Key EQ', 0x24),
};
const RX = 'Receive', PM = 'Play mode', OUT = 'Output', PQ = 'Part EQ';
const PART = {
  1: ['Bank', 'Voice', { bank: true }], 3: ['Program', 'Voice', { program: 1 }], 5: f('Mono / poly', 'Voice', 'mono'), 18: f('Settings with the voice', 'Voice', 'on'), 19: f('Voice with its arpeggio', 'Voice', 'on'),
  '1f': ['Switches 1', RX, { bits: [[2, 'Control change'], [3, 'Bank select'], [4, 'Program change'], [5, 'Aftertouch'], [6, 'Pitch bend']] }], 20: ['Switches 2', RX, { bits: [[0, 'Volume / expression'], [1, 'Pan'], [2, 'Sustain'], [3, 'Mod wheel'], [5, 'Foot controller 1'], [6, 'Foot controller 2']] }],
  21: ['Switches 3', RX, { bits: [[0, 'Footswitch'], [1, 'Breath'], [2, 'Ribbon'], [3, 'Assign 1'], [4, 'Assign 2'], [5, 'A.Func 1'], [6, 'A.Func 2']] }],
  6: ['Velocity limit low', 'Limits'], 7: ['Velocity limit high', 'Limits'], 8: f('Note limit low', 'Limits', 'note'), 9: f('Note limit high', 'Limits', 'note'),
  a: f('Pitch bend up', PM, '64'), b: f('Pitch bend down', PM, '64'), c: ['Velocity depth', PM], d: ['Velocity offset', PM], '1a': f('Portamento', PM, 'on'), '1b': ['Portamento time', PM], '1c': f('Portamento mode', PM, 'porta'),
  e: ['Volume', OUT], f: f('Pan', OUT, 'pan'), 22: f('Voice element pan', OUT, 'on'), 12: ['Reverb send', OUT], 13: ['Chorus send', OUT], 15: ['Dry level', OUT], '1e': f('USB output', OUT, 'usb'), 16: f('Note shift', 'Tone', '64'), 10: f('Detune', 'Tone', 'detune'),
  23: f('Attack', AEG, '64'), 24: f('Decay', AEG, '64'), 25: f('Sustain', AEG, '64'), 26: f('Release', AEG, '64'), 27: f('EG attack', FILTER, '64'), 28: f('EG decay', FILTER, '64'), 29: f('EG sustain', FILTER, '64'), '2a': f('EG release', FILTER, '64'), '2b': f('EG depth', FILTER, '64'), '2d': f('Cutoff', FILTER, '64'), '2e': f('Resonance', FILTER, '64'),
  30: f('Low frequency', PQ, 'freq'), 32: f('Low gain', PQ, 'gainQ'), 34: f('Mid frequency', PQ, 'freq'), 36: f('Mid gain', PQ, 'gainQ'), 37: f('Mid Q', PQ, 'qList'), 38: f('High frequency', PQ, 'freq'), '3a': f('High gain', PQ, 'gainQ'), '3c': f('Assign 1', 'Controllers', '64'), '3d': f('Assign 2', 'Controllers', '64'),
};
const PARTS = { ...KNOBS, '3f': f('A.Func 1', 'Assignable function buttons', 'func'), 40: f('A.Func 2', 'Assignable function buttons', 'func'), '4b': f('A/D insertion connection', 'Insertion effects', 'connect3'), '4c': ['Insertion switches', 'Insertion effects', { bits: 'parts' }] };
const MIDI = 'MIDI', IO = 'Inputs and outputs', CT = 'Controllers', VC = 'Voice mode controllers', PC = 'Performance Creator', SQ = 'Sequencer', SY = 'Sequencer sync';
const FILTERS = [[0, 'Notes'], [1, 'Pitch bend'], [2, 'Control change'], [3, 'Program change'], [4, 'Key aftertouch'], [5, 'Aftertouch'], [6, 'System exclusive']];
const SYSTEM = {
  0: ['Volume', 'General'], 1: f('Note shift', 'General', '64'), 2: f('Tune', 'General', 'tune'), 6: f('Controller reset', 'General', 'ctrlReset'), '1e': f('Power on mode', 'General', 'power'), '1d': f('Auto power off', 'General', 'sleep'), 21: f('Display', 'General', 'lcd'), 22: f('Display contrast', 'General', 'contrast'), '1b': f('Show knob functions', 'General', 'on'), '1c': f('Show them for', 'General', 'popup'),
  8: f('Octave', 'Keyboard', 'octave'), 7: f('Transpose', 'Keyboard', '64'), 11: f('Velocity curve', 'Keyboard', 'velocity'), 12: ['Fixed velocity', 'Keyboard'], c: f('Knob curve', 'Keyboard', 'curve'),
  19: ['System effects', 'Effects on', { bits: [[0, 'Reverb'], [1, 'Chorus']] }],
  24: f('A/D input', IO, 'micLine'), d: f('L&R gain', IO, 'gain'), 25: f('USB 1 & 2 gain', IO, 'gain'), 26: f('USB 3 & 4 gain', IO, 'gain'), e: f('USB audio mode', IO, 'usbMode'), f: f('Direct monitor of the A/D input', IO, 'on'), 10: f('Direct monitor of the parts', IO, 'on'),
  a: f('Basic receive channel', MIDI, 'basic'), b: f('Keyboard transmit channel', MIDI, 'keyboard'), 14: f('Bank select', MIDI, 'on'), 15: f('Program change', MIDI, 'on'), 9: f('Local control', MIDI, 'on'), 18: f('MIDI connection', MIDI, 'port'), '1f': f('Bulk dump interval', MIDI, 'interval'),
  28: f('Output switch', 'Voice mode arpeggio', 'on'), 29: f('Transmit channel', 'Voice mode arpeggio', 'channel'), 23: f('Insertion connection', 'Voice mode A/D input', 'connect3'),
  '2b': f('Footswitch', CT, 'footswitch'), 33: f('Sustain pedal', CT, 'pedal'), '2a': f('Ribbon', VC, 'ccOff'), '2c': f('Assign 1', VC, 'ccOff'), '2d': f('Assign 2', VC, 'ccOff'), '2e': f('Breath', VC, 'ccOff'), '2f': f('Foot controller 1', VC, 'ccOff'), 30: f('Foot controller 2', VC, 'ccOff'), 31: f('A.Func 1', VC, 'ccOff'), 32: f('A.Func 2', VC, 'ccOff'),
  35: f('Layer bank', PC, 'creatorBank'), 37: f('Layer program', PC, 'program'), 39: f('Split bank', PC, 'creatorBank'), '3b': f('Split program', PC, 'program'), '3c': f('Split part', PC, 'part'), '3e': f('Drum bank', PC, 'creatorBank'), 40: f('Drum program', PC, 'program'), 41: f('Ask before it overwrites', PC, 'on'),
};
export const LABELS = {
  400000: { ...COMMON, 20: f('Note shift', 'Play mode', '64'), 41: f('Mono / poly', PM, 'mono'), 40: f('Key assign', PM, 'assign'), 42: f('Micro tuning', PM, 'tuning'), 43: f('Tuning root', PM, 'root'), 44: f('Pitch bend up', PM, '64'), 45: f('Pitch bend down', PM, '64'), 47: f('Switch', 'Portamento', 'on'), 48: ['Time', 'Portamento'], 46: f('Mode', 'Portamento', 'porta'), 49: f('Time mode', 'Portamento', 'portaTime'), '4a': ['Legato slope', 'Portamento'], '4b': ['Reverb send', 'Level'], '4c': ['Chorus send', 'Level'], '4d': f('Insertion connection', 'Insertion effects', 'connect4') },
  400100: REVERB, 400200: CHORUS, 400300: insertion('A'), 400400: insertion('B'), 400500: EFFECT('Vocoder', 'Vocoder', 32),
  400600: {
    ...SETS, 19: f('Wave', LFO, 'clfo'), '1a': ['Speed', LFO], '1b': f('Tempo speed', LFO, 'tempo'), '1c': f('Tempo sync', LFO, 'on'), 18: f('Phase', LFO, 'phase'), 22: f('Play mode', LFO, 'play'), 21: f('Key on reset', LFO, 'reset'), '3b': ['Random speed', LFO], '1d': ['Delay', LFO], '1e': ['Fade in', LFO], '1f': ['Hold', LFO], 20: ['Fade out', LFO],
    ...each(upTo(3), (i) => ({ [hx(0x24 + 2 * i)]: [`Box ${i + 1} destination`, LD, { lfoDest: true }], [hx(0x23 + 2 * i)]: [`Box ${i + 1} depth`, LD] })), 29: f('Steps', ST, 'lfoSteps'), '2a': f('Slope', ST, 'slope'), ...each(upTo(16), (i) => ({ [hx(0x2b + i)]: [`Step ${i + 1}`, 'LFO user wave steps'] })),
  },
  403000: ARP_VOICE, 410000: ELEMENT, 420000: ELEMENT2,
  460000: { ...COMMON, 41: f('Pitch bend up', PM, '64'), 42: f('Pitch bend down', PM, '64'), 43: ['Reverb send', 'Level'], 44: ['Chorus send', 'Level'], 45: f('Insertion connection', 'Insertion effects', 'connect4'), 46: ['Insertion reverb send', 'Insertion effects'], 47: ['Insertion chorus send', 'Insertion effects'] },
  460100: REVERB, 460200: CHORUS, 460300: insertion('A'), 460400: insertion('B'), 460500: EFFECT('Vocoder', 'Vocoder', 32), 460800: SETS, 463000: ARP_VOICE, 470000: KEY,
  300000: {
    ...PARTS, 18: f('Main category', 'Category', 'pcat'), 19: ['Sub category', 'Category', { sub: 'performance' }], '1f': COMMON['1f'], 38: ['Volume', 'Level'], '3b': ['Reverb send', 'Level'], '3c': ['Chorus send', 'Level'], ...Object.fromEntries(['21', '22', '23', '24', '25', '26', '28', '29', '2a', '2b'].map((k) => [k, COMMON[k]])),
    '2e': f('Low frequency', 'Equalizer offset', '64'), '2f': f('Low gain', 'Equalizer offset', '64'), 31: f('Mid frequency', 'Equalizer offset', '64'), 32: f('Mid gain', 'Equalizer offset', '64'), 33: f('Mid Q', 'Equalizer offset', '64'), 35: f('High frequency', 'Equalizer offset', '64'), 36: f('High gain', 'Equalizer offset', '64'),
    '3a': f('Switch', 'Portamento', 'on'), 39: f('Time offset', 'Portamento', '64'), 43: f('Split', 'Split', 'on'), 42: f('Split point', 'Split', 'note'),
  },
  300100: REVERB, 300200: CHORUS, 300300: audio('A'), 300400: audio('B'), 301000: MASTER_EQ, 301100: MASTER, 303000: ARP_COMMON, 310000: { 0: f('Part', 'Voice', 'on'), ...PART, '1d': f('Split', 'Voice', 'part') }, 340000: ARP_PART, 354000: AUDIO,
  360000: PARTS, 360100: REVERB, 360200: CHORUS, 360300: audio('A'), 360400: audio('B'), 361000: MASTER_EQ, 361100: MASTER, 363000: ARP_COMMON, 370000: { 4: f('Receive channel', 'Voice', 'partRx'), ...PART }, 380000: ARP_PART, 394000: AUDIO,
  330000: { 19: f('Mode', 'Memory', 'masterMode'), '1a': ['Bank', 'Memory', { bank: true }], '1c': ['Program', 'Memory', { program: 1 }], '1d': f('Zones', 'Memory', 'on'), '1f': f('Knobs send the zone controllers', 'Knobs', 'on'), ...KNOBS },
  320000: {
    0: ['Transmit', 'Zone', { zone: true }], 1: f('Octave', 'Zone', 'octave'), 2: f('Transpose', 'Zone', '64'), 3: f('Note limit low', 'Zone', 'note'), 4: f('Note limit high', 'Zone', 'note'), 6: ['Volume', 'Sound'], 7: f('Pan', 'Sound', 'pan'), 8: ['Bank', 'Sound', { bank: true }], a: ['Program', 'Sound', { program: 1 }], e: f('Upper knob', 'Knobs', 'ccOff'), f: f('Lower knob', 'Knobs', 'ccOff'),
    b: ['Switches 1', 'Transmit', { bits: [[0, 'Bank to the sounds'], [1, 'Program to the sounds'], [3, 'Bank to MIDI'], [4, 'Program to MIDI']] }], c: ['Switches 2', 'Transmit', { bits: [[0, 'Volume / expression'], [1, 'Pan'], [2, 'Sustain'], [3, 'A.Func 1'], [4, 'A.Func 2'], [6, 'Pitch bend']] }],
    d: ['Switches 3', 'Transmit', { bits: [[1, 'Footswitch'], [2, 'Foot controller 1'], [4, 'Mod wheel'], [6, 'Knobs']] }],
  },
  '000000': SYSTEM, '000300': audio('A'), '000400': audio('B'), '002000': MASTER_EQ, '002100': MASTER, '004000': AUDIO,
  '000500': {
    0: f('Click', SQ, 'click'), 1: f('Click beat', SQ, 'beat'), 2: ['Click volume', SQ], 3: f('Click sound', SQ, 'clickSound'), 4: f('Count before recording', SQ, 'count'), 6: f('Pattern change quantize', SQ, 'quantize'), 7: f('Pattern keeps its tempo', SQ, 'on'), 8: f('Song event chase', SQ, 'chase'), a: f('Load the mixing with a song or pattern', SQ, 'on'),
    b: f('MIDI sync', SY, 'clock'), c: f('Clock out', SY, 'on'), d: f('Start / stop over MIDI', SY, 'control'), e: ['MTC start hour', SY], f: ['MTC start minute', SY], 10: ['MTC start second', SY], 11: ['MTC start frame', SY],
    12: ['Input filter', 'Sequencer takes', { bits: FILTERS }], 14: ['Output filter', 'Sequencer sends', { bits: FILTERS }],
  },
  '010000': { 19: f('Knobs send control changes', 'Plug-in', 'on') }, '011000': { 18: f('Control change', 'Knob', 'ccOff'), 19: f('Works from the centre', 'Knob', 'on') },
  '000600': { 0: f('DAW', 'DAW remote', 'daw'), 1: f('Program change buttons', 'DAW remote', 'dawProgram') },
  '005000': { 8: f('Audio settings', 'Setup', 'config'), 9: f('MIDI settings', 'Setup', 'config') }, '006000': { 0: f('USB audio mode', 'Audio', 'usbMode'), 1: f('Direct monitor of the A/D input', 'Audio', 'on'), 2: f('Direct monitor of the parts', 'Audio', 'on') },
  '007000': { 0: f('Local control', 'MIDI and sequencer', 'on'), 1: f('MIDI sync', 'MIDI and sequencer', 'clock'), 2: f('Clock out', 'MIDI and sequencer', 'on'), 3: f('Tracks play the unit', 'MIDI and sequencer', 'tracks'), 4: f('Tracks go to MIDI', 'MIDI and sequencer', 'tracks'), 5: f('Arpeggios go to MIDI', 'MIDI and sequencer', 'tracks'), 6: f('Keyboard transmit channel', 'MIDI and sequencer', 'keyboard') },
};
/** The MX's: performances of 16 parts with a keyboard mode and a rhythm pattern; one insertion effect; a voice's settings for its part. */
const KM = 'Keyboard', only = (from, list) => Object.fromEntries(list.map((k) => [k, from[k]]));
export const MX_LABELS = {
  ...LABELS, 400000: { ...LABELS[400000], 18: f('Main category', 'Category', 'voiceMain') }, 460000: { ...LABELS[460000], 18: f('Main category', 'Category', 'drumMain') }, 400300: insertion('effect'), 460300: insertion('effect'),
  360000: {
    41: f('Keyboard mode', KM, 'keyMode'), 42: f('Split point', KM, 'note'), ...only(COMMON, ['1f', '21', '22', '23', '24', '2a', '2b']), 38: ['Volume', 'Level'], '3b': ['Reverb send', 'Level'], '3c': ['Chorus send', 'Level'],
    '1e': f('Knobs', 'Knobs', 'knobSet'), 44: f('Knobs move', 'Knobs', 'knobParts'), '2c': f('Assign 1', 'Knobs', '64'), '2d': f('Assign 2', 'Knobs', '64'), 47: ['Pattern', 'Rhythm pattern', { pattern: true }], 49: f('Starts with the first key', 'Rhythm pattern', 'on'), '4c': PARTS['4c'],
  },
  '000000': {
    ...SYSTEM, '1e': ['Start-up performance', 'General', { start: true }], '1d': ['Level of WAV files', IO], 27: ['Level of the DAW (USB)', IO], 10: f('Direct monitor', IO, 'on'), a: f('Basic receive channel', MIDI, 'basic'),
    ...Object.fromEntries(['2a', '2c', '2d', '2e', '2f', '30', '31', '32'].map((k) => [k, [SYSTEM[k][0], 'Controller numbers', SYSTEM[k][2]]])),
  },
};
/** The MOXF's: waves of the flash module, and drum arpeggios with the bass drum on C1 and the snare drum on D1. */
export const MOXF_LABELS = {
  ...LABELS, ...Object.fromEntries(['410000', '470000'].map((b) => [b, { ...LABELS[b], 1: f('Wave bank', OSC, 'waveBank') }])),
  ...Object.fromEntries([['463000', 12], ['340000', 4], ['380000', 4]].map(([b, at]) => [b, { ...LABELS[b], [at]: f('Bass drum on C1, snare drum on D1', A, 'on') }])),
};
