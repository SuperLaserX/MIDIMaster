// Soundart Chameleon: what its two programs take over MIDI, from the manuals of Australis 1.21 and Amp-O-Matic 1.0.
// A row: { at (place in the data = number of the message), key, label, group, kind, options?, help? }.
// Australis: 0-127 = the control change, 128 + n = polyphonic pressure n. Amp-O-Matic: 0-127 = the control change on the
// amp channel, 128 + n = the control change n on the effects channel. docs/devices/soundart-chameleon.md
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const list = (texts) => texts.map((t, i) => [i, String(t)]), OFF_ON = list(['Off', 'On']);
export const POLY = 128, EFX = 128, SIZE = 256;

// ------------------------------------------------------------------ Australis
const WAVES = list(['Sine', 'Triangle', 'Sawtooth', 'Square', ...range(36, 1).map((n) => `Wave${String(n).padStart(2, '0')}`)]);
export const LFO_WAVES = list(['Sine', 'Triangle', 'Sawtooth', 'Square', 'S&H']);
const LFO_MODES = list(['Poly', 'Mono', 'Poly1Shot', 'Mono1Shot']), TYPES = list(['LowPass', 'HighPass', 'BandPass', 'BandStop']);
const CLOCK = 'Used with Sync on. The manual lists 32T to 8 Bars, without the numbers: read the step on the unit', SPEED = 'Used with Sync off. The manual lists 101 Hz to 281 seconds and Static, without the numbers';
const PHASE = '0: Free. Else the start point, up to 360 degrees';

/** at, key, label, kind ('level' 0-127, 'signed' -64 to +63), help; or a list in place of the kind. */
const AUSTRALIS_GROUPS = [
  ['osc', 'Osc1', [[128 + 1, 'wave1', 'Wave', WAVES], [3, 'pitch1', 'Pitch', 'signed', 'Semitones'], [12, 'pw1', 'PulseWidth', 'level', 'For the Square wave'], [13, 'track1', 'KeyTrack', OFF_ON, 'On: the pitch follows the keys'], [128 + 40, 'phase1', 'Phase', 'free', PHASE]]],
  ['osc', 'Osc2', [[128 + 2, 'wave2', 'Wave', WAVES], [9, 'pitch2', 'Pitch', 'signed', 'Semitones'], [16, 'detune2', 'Detune', 'level', 'Against Osc1'], [14, 'pw2', 'PulseWidth', 'level', 'For the Square wave'], [15, 'track2', 'KeyTrack', OFF_ON, 'On: the pitch follows the keys'], [128 + 41, 'phase2', 'Phase', 'free', PHASE], [128 + 3, 'sync2', 'Sync', OFF_ON, 'Osc1 restarts the wave of Osc2'], [17, 'fm', 'FmAmount', 'level', 'How much Osc1 moves the frequency of Osc2']]],
  ['osc', 'Mixer', [[19, 'mix1', 'Osc1Level', 'level'], [20, 'mix2', 'Osc2Level', 'level'], [21, 'sub', 'SubOscLevel', 'level', 'At the pitch of Osc1, an octave lower'], [22, 'noise', 'NoiseLevel', 'level'], [23, 'ring', 'RingModLev', 'level'], [18, 'color', 'Noise Color', 'signed', '0: white noise. Above: less low sound. Below: less high sound']]],
  ['osc', 'Keyboard', [[128 + 4, 'mode', 'KeyMode', list(['Poly', 'Mono'])], [128 + 38, 'trigger', 'Trigger', list(['Always', 'Staccato']), 'When a key restarts the envelopes'], [5, 'porta', 'Portamento', 'level'], [128 + 39, 'glide', 'Glide', list(['Always', 'Legato']), 'When the pitch glides'], [128 + 5, 'transpose', 'Transpose', 'signed', 'Semitones'], [128 + 6, 'bend', 'BendRange', 'signed', 'Semitones']]],
  ['osc', 'Unison', [[128 + 68, 'unison', 'Active', OFF_ON], [128 + 69, 'unidet', 'Detune', 'level'], [128 + 70, 'unipan', 'PanSpread', 'level']]],
  ...[1, 2].map((n) => { const c = n === 1 ? 24 : 28, p = n === 1 ? 7 : 9; return ['filter', `Filter${n}`, [[128 + p, `ftype${n}`, 'Type', TYPES], [c, `cutoff${n}`, 'Frequency', 'level'], [c + 1, `reso${n}`, 'Resonance', 'level'], [c + 2, `fenv${n}`, 'EnvAmount', 'level'], [128 + p + 1, `finv${n}`, 'EnvInvert', OFF_ON, 'On: the envelope closes the filter'], [c + 3, `ftrack${n}`, 'KeyTrack', 'signed']]]; }),
  ['filter', 'Filter common', [[128 + 11, 'routing', 'Routing', list(['Serial', 'Parallel'])], [63, 'balance', 'Balance', 'signed', 'With Parallel: below 0 more Filter1, above 0 more Filter2']]],
  ['filter', 'Filter envelope', [[33, 'a1', 'Attack', 'level'], [34, 'd1', 'Decay', 'level'], [35, 's1', 'Sustain', 'level'], [36, 'r1', 'Release', 'level']]],
  ['filter', 'Amplifier', [[67, 'volume', 'Volume', 'level'], [68, 'pan', 'Panorama', 'signed']]],
  ['filter', 'Amp envelope', [[37, 'a2', 'Attack', 'level'], [38, 'd2', 'Decay', 'level'], [39, 's2', 'Sustain', 'level'], [40, 'r2', 'Release', 'level']]],
  ...[1, 2].map((n) => { const p = n === 1 ? 42 : 47, c = n === 1 ? 41 : 43; return ['lfo', `Lfo${n}`, [[128 + (n === 1 ? 12 : 14), `lwave${n}`, 'Wave', LFO_WAVES], [128 + p, `lsync${n}`, 'Sync', OFF_ON, 'On: follows the tempo'], [128 + p + 1, `lclock${n}`, 'Clock', 'step', CLOCK], [c, `lspeed${n}`, 'Speed', 'level', SPEED], [128 + p + 2, `lfade${n}`, 'FadeIn', 'level'], [128 + (n === 1 ? 13 : 15), `lmode${n}`, 'Mode', LFO_MODES, '1Shot: one cycle for each note'], [c + 1, `ltrack${n}`, 'KeyTrack', 'level', 'Faster for higher keys'], [128 + p + 3, `lphase${n}`, 'Phase', 'free', PHASE], [128 + p + 4, `lpw${n}`, 'PulseWidth', 'level', 'For the Square wave']]]; }),
  ['mod', 'By velocity', [[45, 'v.vol', 'Volume'], [46, 'v.pan', 'Panorama'], [78, 'v.pw1', 'PulseWidth1'], [79, 'v.pw2', 'PulseWidth2'], [80, 'v.det', 'Osc2Detune'], [48, 'v.fm', 'OscFm'], [49, 'v.env1', 'Filter1Env'], [50, 'v.env2', 'Filter2Env'], [81, 'v.freq1', 'Filter1Freq'], [82, 'v.freq2', 'Filter2Freq'], [51, 'v.reso1', 'Filter1Reso'], [52, 'v.reso2', 'Filter2Reso']]],
  ['mod', 'By Lfo1', [[53, 'l1.vol', 'Volume'], [54, 'l1.pan', 'Panorama'], [83, 'l1.pitch1', 'Osc1Pitch'], [84, 'l1.pitch2', 'Osc2Pitch'], [85, 'l1.pw1', 'PulseWidth1'], [86, 'l1.pw2', 'PulseWidth2', 'The MIDI table names it Lfo2 by mistake, it stands between two of Lfo1'], [55, 'l1.fm', 'OscFm'], [56, 'l1.freq1', 'Filter1Freq'], [57, 'l1.freq2', 'Filter2Freq'], [87, 'l1.reso1', 'Filter1Reso'], [88, 'l1.reso2', 'Filter2Reso'], [118, 'l1.lfo2', 'Lfo2 Speed']]],
  ['mod', 'By Lfo2', [[89, 'l2.vol', 'Volume'], [90, 'l2.pan', 'Panorama'], [58, 'l2.pitch1', 'Osc1Pitch'], [59, 'l2.pitch2', 'Osc2Pitch'], [91, 'l2.pw1', 'PulseWidth1'], [92, 'l2.pw2', 'PulseWidth2'], [93, 'l2.fm', 'OscFm'], [94, 'l2.freq1', 'Filter1Freq'], [95, 'l2.freq2', 'Filter2Freq'], [61, 'l2.reso1', 'Filter1Reso'], [62, 'l2.reso2', 'Filter2Reso']]],
  ['mod', 'By the filter envelope', [[70, 'fe.pitch1', 'Osc1Pitch'], [71, 'fe.pitch2', 'Osc2Pitch'], [96, 'fe.det', 'Osc2Detune'], [72, 'fe.fm', 'OscFm']]],
  ['mod', 'By the amp envelope', [[97, 'ae.pitch1', 'Osc1Pitch'], [100, 'ae.pitch2', 'Osc2Pitch'], [73, 'ae.det', 'Osc2Detune'], [74, 'ae.fm', 'OscFm']]],
  ['mod', 'By random', [[75, 'r.pan', 'Panorama'], [101, 'r.pw1', 'PulseWidth1'], [112, 'r.pw2', 'PulseWidth2'], [113, 'r.det', 'Osc2Detune'], [69, 'r.fm', 'OscFm'], [114, 'r.env1', 'Filter1Env'], [115, 'r.env2', 'Filter2Env'], [76, 'r.freq1', 'Filter1Freq'], [77, 'r.freq2', 'Filter2Freq'], [116, 'r.reso1', 'Filter1Reso'], [117, 'r.reso2', 'Filter2Reso']]],
  ['fx', 'Distortion', [[128 + 52, 'dcurve', 'Curve', list(['Off', ...range(10, 1)])], [128 + 53, 'dgain', 'Gain', 'level'], [128 + 54, 'dvol', 'Volume', 'level']]],
  ['fx', 'Chorus / Phaser', [[128 + 55, 'ctype', 'Type', list(['Chorus', 'Phaser']), 'One of the two plays']]],
  ['fx', 'Chorus', [[128 + 16, 'cmix', 'Mix', 'off'], [128 + 17, 'cdelay', 'Delay', 'level'], [128 + 18, 'cfeed', 'Feedback', 'level'], [128 + 19, 'cdepth', 'Depth', 'level'], [128 + 56, 'csync', 'Sync', OFF_ON, 'On: follows the tempo'], [128 + 57, 'cclock', 'Clock', 'step', CLOCK], [128 + 20, 'cspeed', 'Speed', 'level', SPEED]]],
  ['fx', 'Phaser', [[128 + 58, 'pmix', 'Mix', 'off'], [128 + 59, 'peaks', 'Peaks', list([3, 4, 5, 6])], [128 + 60, 'pfreq', 'Frequency', 'level'], [128 + 61, 'pfeed', 'Feedback', 'level'], [128 + 62, 'pdepth', 'Depth', 'level'], [128 + 63, 'psync', 'Sync', OFF_ON, 'On: follows the tempo'], [128 + 64, 'pclock', 'Clock', 'step', CLOCK], [128 + 65, 'pspeed', 'Speed', 'level', SPEED]]],
  ['fx', 'Delay', [[128 + 21, 'send', 'Send', 'send'], [128 + 66, 'esync', 'Sync', OFF_ON, 'On: follows the tempo'], [128 + 67, 'eclock', 'Clock', 'step', 'Used with Sync on. The manual lists 32T to 1 Bar, without the numbers: read the step on the unit'], [128 + 22, 'etime', 'Time', 'level', 'Used with Sync off: 0 to 1354 ms'], [128 + 23, 'efeed', 'Feedback', 'level'], [128 + 24, 'efilter', 'Filter', 'signed', 'Below 0 darker, above 0 lighter'], [128 + 25, 'eping', 'PingPong', 'signed']]],
  ['fx', 'Input', [[128 + 81, 'isel', 'Select', list(['Off', 'L+R', 'L', 'R']), 'A signal from outside, through the effects'], [128 + 82, 'ilevel', 'Level', 'level'], [128 + 83, 'ibal', 'Balance', 'signed']]],
  ['arp', 'Arpeggiator', [[128 + 26, 'arp', 'Mode', list(['Off', 'On', 'OneShot', 'Hold'])], [128 + 27, 'aclock', 'Clock', 'step', CLOCK.replace('Used with Sync on. ', '')], [128 + 28, 'apat', 'Pattern', range(128).map((i) => [i, String(i + 1).padStart(3, '0')]), 'The rhythm'], [128 + 29, 'adir', 'Dir', list(['Up', 'Down', 'Up&Down', 'Down&Up', 'Chord'])], [128 + 30, 'asort', 'Sort', list(['AsPlayed', 'ByNote', 'ByVel', 'Random']), 'The order that Dir uses'], [128 + 31, 'aoct', 'Octaves', list(range(6, 1))], [128 + 32, 'avelo', 'Velo', list(['Played', 'Pattern', 'First', 'Last', 'Full', 'Half'])], [128 + 80, 'aoff', 'Note', list(['Off', 'Pattern']), 'Pattern: adds the note offsets of the pattern'], [128 + 33, 'agate', 'GateTime', 'signed'], [128 + 34, 'alen', 'PatternLen', list(range(16, 1))], [128 + 35, 'aquant', 'Quantize', OFF_ON, 'On: starts at the next quarter note'], [128 + 36, 'akey', 'KeyRestart', OFF_ON, 'On: a new key restarts the pattern'], [128 + 37, 'areset', 'PatReset', OFF_ON, 'On: the note list restarts with the pattern']]],
  ['arp', 'Tempo', [[128 + 0, 'tempo', 'BPM', range(128).map((i) => [i, String(i + 65)]), 'Used without a MIDI clock']]],
];
/** Control changes that set two settings at once ("Common" in the menus). The editor takes them and sends the two. */
export const PAIRS = { 47: [78, 79], 60: [91, 92], 102: [24, 28], 103: [25, 29], 104: [26, 30], 105: [49, 50], 106: [51, 52], 107: [56, 57], 108: [58, 59], 109: [61, 62], 110: [70, 71], 111: [76, 77], 199: [81, 82], 200: [85, 86], 201: [83, 84], 202: [87, 88], 203: [94, 95], 204: [97, 100], 205: [101, 112], 206: [114, 115], 207: [116, 117] };
const rows = (groups, signed) => groups.flatMap(([section, group, items]) => items.map(([at, key, label, kind = signed, help = '']) => (Array.isArray(kind) ? { at, key, label, group, section, kind: 'list', options: kind, help } : section === 'mod' && kind !== 'signed' ? { at, key, label, group, section, kind: 'signed', help: kind } : { at, key, label, group, section, kind, help })));
export const AUSTRALIS = rows(AUSTRALIS_GROUPS, 'signed');
/** What is not a setting of the sound: kept on the Play page. */
export const AUSTRALIS_PLAY = [{ at: 7, key: 'mvol', label: 'Volume', help: 'CC 7' }, { at: 10, key: 'mpan', label: 'Pan', kind: 'signed', help: 'CC 10' }, { at: 1, key: 'wheel', label: 'Modulation wheel', help: 'CC 1. What it does is set in the preset' }, { at: 11, key: 'express', label: 'Expression', help: 'CC 11. What it does is set in the preset' }, { at: 64, key: 'sustain', label: 'Sustain pedal', kind: 'list', options: [[0, 'Off'], [127, 'On']], help: 'CC 64' }];
export const BANKS = [[0, 'Single A'], [1, 'Single B'], [2, 'Single C'], [3, 'Single D'], [16, 'Multi']];

// ------------------------------------------------------------------ Amp-O-Matic
export const PREAMPS = ['JazzClean', 'SS Clean', 'VintClean', 'BritClean', 'Mod Clean', 'Blue Tube', 'DynDrive 1', 'DynDrive 2', 'DynDrive 3', 'SoftDrive', 'SS Crunch', 'TubCrunch', 'BritDrive', 'SuperLead', 'USA Drive', 'High Gain'];
export const TONES = ['Vintage', 'Modern', 'Parametric'], POWER = ['Tube Brit', 'Tube USA', 'SState 50W', 'Mosfet100'];
export const SPEAKERS = ['4x12 Mod', '4x12 Brit', '4x12Green', '4x12 Open', '4x10 Clos', '4x10 Open', '2x12 Mod', '2x12 Vint', '1x12 Clos', '1x12Clos2', '1x12 Open', '1x12Open2', '1x15 Open', '2x10 Open', '2x8 Open'];
export const PEDALS = ['Off', 'Compressor', 'Delay', 'Chorus', 'Flanger', 'Phaser', 'WahWah', 'Tremolo', 'Pitch shifter'];
export const POST = ['Off', 'Reverb', 'Delay', 'Tremolo', 'Chorus', 'Flanger', 'Phaser', 'AutoPan', 'Pitch shifter'];
const ROUTE = ['Amp', 'In L+R', 'In L', 'In R'], efx = (n) => [`Efx${n} L+R`, `Efx${n} L`, `Efx${n} R`];
const TONE_SETS = [['Bass'], ['Mid'], ['Treble'], ['Presence'], ['BasFrq', '20 to 250 Hz'], ['MidFrq', '250 Hz to 3 kHz'], ['TreFrq', '2 to 8 kHz'], ['PrFrq', '2 to 14 kHz'], ['BasSlp', '0.1 to 1 octave'], ['MidBW', '0.1 to 4 octaves'], ['TreSlp', '0.1 to 1 octave'], ['PreBW', '0.1 to 4 octaves']];
const SYNCED = [['Sync', 'on'], ['Speed', '0.05 to 15 Hz, with Sync off'], ['Clock', '1/32 to 2 bars, with Sync on']], DEPTH = ['Depth', '0 to 100 %'], FEED = ['Feedback', '0 to 100 %'], SHAPE = ['Shape', ['Triangle', 'Square', 'Sine']];
/** The settings of an effect in the order of the manual's tables. null: the manual does not make the order clear, so they stay numbered. */
export const EFFECTS = {
  Compressor: [['Threshold', '-60 to 0 dB'], ['Ratio', 'Off to inf:1'], ['Attack', '1 to 100 ms'], ['Release', '20 ms to 2 s'], ['Gain', '-60 to +18 dB']],
  Reverb: [['Reverb Time', '0.01 to 10 s'], ['Hi Cut', '0 to 100 %'], ['Lo Cut', '0 to 100 %']],
  Tremolo: [...SYNCED, DEPTH, SHAPE], Chorus: [['Speed', '0.05 to 15 Hz'], DEPTH, ['Delay', '2 to 60 ms']], Flanger: [...SYNCED, DEPTH, FEED],
  Phaser: [...SYNCED, DEPTH, FEED, ['Feel', ['Warm', 'Bright']]], AutoPan: [...SYNCED, SHAPE, DEPTH],
  WahWah: [['Mode', ['Normal', 'Auto', 'LFO']], ['Value', '0 to 10'], ['ValueMin', '0 to 4.9'], ['ValueMax', '5.1 to 10'], ['Sensitivity', '0 to 6, with Mode Auto'], ...SYNCED, SHAPE, DEPTH],
  Delay: null, 'Pitch shifter': null,
};
export const LOOSE = { Delay: 'Delay has these settings for each delay line: Sync, Delay Time, Clock, Feedback, Level, Pan, Lo Cut, Hi Cut. The manual does not say which number each has. Turn one and read the display.', 'Pitch shifter': 'Pitch shifter has these settings: Voices, Mode, and Pitch, Pan and Level for each voice. The manual does not say which number each has. Turn one and read the display.' };
/** The preamp's settings: two for most models, Tone for one. */
export const preampSets = (model) => (['JazzClean', 'VintClean', 'BritClean'].includes(PREAMPS[model]) ? ['Volume'] : PREAMPS[model] === 'SoftDrive' ? ['Volume', 'Gain', 'Tone'] : ['Volume', 'Gain']);
export const TONE_AT = [30, 31, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42];
const lv = (at, key, label, help = '0 to 10 on the display') => ({ at, key, label, kind: 'level', help }), li = (at, key, label, texts, help = '', more = {}) => ({ at, key, label, kind: 'list', options: list(texts), help, ...more }), on = (at, key, label, help = '') => ({ at, key, label, kind: 'list', options: OFF_ON, help });
const amp = [
  ['Input', [li(84, 'insel', 'In Sel', ['L', 'R', 'L+R'], 'What the pedals and the amp get'), lv(6, 'inlevel', 'Input Level', ''), on(72, 'gate', 'Anti-Noise'), lv(73, 'thresh', 'Threshold', '-60 to -12 dB')]],
  ['PreAmp', [on(16, 'pre', 'Active'), li(17, 'premodel', 'Model', PREAMPS, '', { relayout: true }), ...range(5).map((i) => ({ ...lv(18 + i, `pre${i}`, `Param ${i}`), preamp: i }))]],
  ['Tone', [on(23, 'eq', 'Active'), li(29, 'eqtype', 'Type', TONES, '', { relayout: true }), ...TONE_SETS.map(([label, help], i) => ({ ...lv(TONE_AT[i], `eq${i}`, label, help), tone: i }))]],
  ['PowerAmp', [on(48, 'power', 'Active'), li(49, 'powermodel', 'Model', POWER)]],
  ['Speaker', [on(60, 'speaker', 'Active'), li(61, 'spmodel', 'Model', SPEAKERS)]],
  ['Output', [lv(7, 'master', 'Master Volume', ''), lv(81, 'mixl', 'Fx/Amp L', '0 to 100 %: the amp, or the effects after it'), lv(82, 'mixr', 'Fx/Amp R', '0 to 100 %: the amp, or the effects after it'), on(83, 'mixlink', 'Lnk L/R', 'On: one of the two moves both')]],
].flatMap(([group, items]) => items.map((r) => ({ ...r, group, section: 'amp' })));
/** One effect slot: its 15 numbered settings, the choice, and its routing. */
const slot = (key, name, p0, active, wet, sel, types, post) => {
  const x = (r) => ({ ...r, at: EFX + r.at, group: name, section: key[0] === 'p' ? 'pedals' : 'fx' });
  return [x({ ...on(active, `${key}.on`, 'Active') }), x(li(sel, `${key}.type`, 'FX Sel', types, 'Choose the effect first, then its settings. The unit may start a new effect with other values than this page shows', { relayout: true })), x(lv(wet, `${key}.wet`, 'Wet/Dry', '0 to 100 %')),
    ...(post ? [x(li(active + 2, `${key}.in`, 'InSel', post, 'Where the signal comes from')), x(lv(active + 3, `${key}.inlevel`, 'InLevel', '')), x(lv(active + 4, `${key}.l`, 'OutLevelL', '')), x(lv(active + 5, `${key}.r`, 'OutLevelR', ''))] : []),
    ...range(15).map((i) => x({ at: p0 + i, key: `${key}.p${i}`, label: `Param ${i}`, kind: 'level', help: '', effect: { sel: EFX + sel, types, i } }))];
};
export const SLOTS = [['pa', 'Pedal A', PEDALS, 16, 34], ['pb', 'Pedal B', PEDALS, 35, 52], ['f1', 'FX 1', POST, 53, 74], ['f2', 'FX 2', POST, 75, 96], ['f3', 'FX 3', POST, 97, 118]];
export const AMP = [...amp, ...slot('pa', 'Pedal A', 16, 31, 33, 34, PEDALS), ...slot('pb', 'Pedal B', 35, 50, 51, 52, PEDALS), ...slot('f1', 'FX 1', 53, 68, 69, 74, POST, ROUTE), ...slot('f2', 'FX 2', 75, 90, 91, 96, POST, [...ROUTE, ...efx(1)]), ...slot('f3', 'FX 3', 97, 112, 113, 118, POST, [...ROUTE, ...efx(1), ...efx(2)])];
export const AMP_PLAY = [{ at: 11, key: 'express', label: 'Expression', help: 'CC 11. What it does is set in the preset' }, { at: 85, key: 'bypass', label: 'Bypass', kind: 'list', options: OFF_ON, help: 'On: the unit gives its input without a change' }];
