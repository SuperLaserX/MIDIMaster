// Kiwi Technics KiwiSix (Polysix), Kiwi-3P (JX-3P), Kiwi-8P (JX-8P) and Kiwi-1000 (Matrix-1000): the byte tables of their
// user manuals (KiwiSix v5.0 p. 48-56, 3P v400 p. 46-57, 8P v151 p. 59-73, Kiwi-1000 v140 p. 52-66). Engine: kiwi-common.js.
// A row: [offset, key, label, how]. how: nothing = 0-127; 'split' = 0-126 around 63 (127: +64); 'cents' = around 64; 'half' = 0-48 in
// half semitones; 'wide' = 12 bits in two bytes; 'wideSplit' = the same around 2048; 'tempo' = 8 bits in two nibbles;
// { at, bits, of } = a field of the byte with its words; { ...how, help } adds a tooltip.
const f = (at, bits, of, help) => ({ at, bits, of, help }), on = (at, help) => f(at, 1, ['off', 'on'], help), pick = (of, help) => f(0, 7, of, help);
const upTo = (n, from = 0) => Array.from({ length: n }, (_, i) => String(i + from));
const SWING = ['1/2 note', '1/4 note', '1/8 note', '1/8 half swing', '1/8 full swing', '1/8 triplet', '1/16 note', '1/16 half swing', '1/16 full swing', '1/16 triplet', '1/32 note', '1/32 triplet', '1/64 triplet'];
const SYNC = ['free running', '2 notes', 'dotted whole', 'whole note', 'dotted 1/2', '1/2 note', 'dotted 1/4', '1/4 note', 'dotted 1/8', '1/4 triplet', '1/8 note', '1/8 triplet', '1/16 note', '1/16 triplet', '1/32 note', '1/32 triplet', '1/64 triplet'];
const WAVES = ['sine', 'triangle', 'square', 'saw', 'reverse saw', 'random'];
const NONE12 = ['off', 'DCO 1', 'DCO 2', 'both'], LFO12 = ['off', 'LFO 1', 'LFO 2', 'both'], ENV3 = ['Env 1', 'Env 2', 'Env 3'], LFO3 = ['LFO 1', 'LFO 2', 'LFO 3'], POL = ['normal', 'inverted'];
const CHANNEL = { channel: true }, OUT = pick(upTo(16, 1)), IO = ['off', 'receive', 'send', 'send and receive'];
const env = (n, at, key = '', label = `Envelope ${n}`) => [label, ['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => [at + i, `e${n}${l[0].toLowerCase()}`, l]).concat(key ? [[at + 4, `e${n}key`, 'Key', { help: 'The manual says: currently disabled.' }]] : [])];
const LINK = 'Shown only: a change here would cut this editor off. Set it on the unit.';
const midiControl = (at) => [[at, 'arpOn', 'Arpeggiator', on(0)], [at, 'seqOn', 'Sequencer', on(1)], [at, 'hold', 'Hold', on(3)]];

// ------------------------------------------------------------------ KiwiSix
const wideEnv = ['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => [40 + 2 * i, `e1${l[0].toLowerCase()}`, l, 'wide']);
export const SIX = {
  id: 'kiwi-technics-kiwisix', name: 'KiwiSix', code: 2, nibbles: true, wideParam: true, nameLength: 20, tones: 1024, seqLead: [0], nameRequest: true,
  bank: { size: 64, count: 16, label: (b) => `Bank ${String.fromCharCode(65 + b)}`, slot: (b, i) => `${String.fromCharCode(65 + b)}${(i >> 3) + 1}${(i & 7) + 1}` },
  sections: [['sound', 'Sound'], ['play', 'Play & arpeggiator']],
  tone: {
    sound: [
      ['VCO', [[20, 'range', 'Range', pick(["16'", "8'", "4'"])], [21, 'wave', 'Wave', pick(['saw', 'pulse', 'pulse, PWM'])], [22, 'pw', 'PW / PWM', 'wide'], [24, 'pwmRate', 'PWM rate', 'wide'], [63, 'pwmWave', 'PWM wave', pick(['triangle', 'square', 'saw', 'reverse saw', 'random'])], [26, 'sub', 'Sub oscillator', pick(['off', '1 octave down', '2 octaves down'])]]],
      ['VCF', [[28, 'cutoff', 'Cutoff', 'wide'], [30, 'reso', 'Resonance', 'wide'], [32, 'fenv', 'EG intensity', 'wideSplit'], [34, 'fkey', 'Keyboard track', 'wide']]],
      ['VCA', [[37, 'level', 'Level', 'wide'], [39, 'gate', 'Controlled by', pick(['envelope', 'gate'])]]],
      ['Envelope 1', wideEnv],
      ['MG', [[48, 'l1rate', 'Rate', 'wide'], [50, 'l1delay', 'Delay', 'wide'], [52, 'l1level', 'Level', 'wide'], [54, 'mgVco', 'To VCO', on(2)], [54, 'mgVcf', 'To VCF', on(1)], [54, 'mgVca', 'To VCA', on(0)]]],
      ['Effects', [[55, 'fxRate', 'Rate', 'wide'], [57, 'chorus', 'Chorus', on(2)], [57, 'ensemble', 'Ensemble', on(1)], [57, 'phase', 'Phase', on(0)]]],
    ],
    play: [
      ['Voices', [[58, 'assign', 'Assign', { at: 0, bits: 3, of: [[0, 'poly 1'], [1, 'poly 2'], [3, 'unison']] }]]],
      ['Arpeggiator', [[59, 'arpDir', 'Direction', { at: 3, bits: 2, of: [[0, 'up'], [1, 'down'], [3, 'up and down']], help: 'Value 2 has no name in the manual.' }], [59, 'arpRange', 'Range', f(0, 3, ['off', '1 octave', '2 octaves', '3 octaves'])], [64, 'arpDiv', 'Clock divide', pick(SWING)]]],
      ['Start with the tone', midiControl(60)],
    ],
  },
  global: [
    ['MIDI', [[0, 'chIn', 'Channel in', CHANNEL], [1, 'chOut', 'Channel out', OUT], [2, 'dev', 'Device ID', { ...pick(upTo(16)), ro: LINK }], [4, 'local', 'Local keyboard', on(0)], [5, 'cc', 'Controllers', pick(['off', 'CC receive', 'CC send', 'CC send and receive', 'NRPN receive', 'CC send and receive, NRPN receive'])], [6, 'sysex', 'SysEx', { ...pick(IO), ro: LINK }], [7, 'pc', 'Program change', on(0)], [8, 'thru', 'Soft through', pick(['stop all', 'pass all', 'pass all but CC', 'pass CC the KiwiSix does not use'])]]],
    ['Clock', [[3, 'clkSrc', 'Master clock', pick(['internal', 'MIDI'])], [9, 'clkGen', 'Send MIDI clock', on(0)]]],
  ],
  globalSize: 24, seq: { count: 8, size: 1659, steps: 124, width: 13, first: 47, name: 0, length: 20 },
  cc: { 7: 'level', 16: 'pw', 19: 'l1rate', 20: 'l1delay', 33: 'pwmRate', 41: 'cutoff', 42: 'reso', 43: 'fkey', 47: 'fenv', 49: 'l1level', 51: 'e1a', 52: 'e1d', 53: 'e1s', 54: 'e1r', 63: 'fxRate' },
  bands: { 8: ['range', 32, [0, 1, 2]], 9: ['wave', 32, [0, 1, 2]], 34: ['sub', 32, [0, 1, 2]], 61: ['gate', 64, [1, 0]], 66: ['pwmWave', 16, [0, 1, 2, 3, 4]], 104: ['assign', 32, [0, 1, 3]], 110: ['arpDiv', 10, upTo(13).map(Number)] },
  syn: {
    osc: [{ range: { 0: -12, 1: 0, 2: 12 }, rangeKey: 'range', waveKey: 'wave', waves: { 0: 'saw', 1: 'square', 2: 'square' }, pw: 'pw', pwmWhen: 2, sub: 'sub' }],
    reso: 'reso', cutoff: 'cutoff', fkey: 'fkey', fenv: 'fenv', level: 'level', gate: 'gate', gateValue: 1, filterEnv: 1, ampEnv: 1, envs: 1,
    lfos: [{ rate: 'l1rate', fade: 'l1delay' }], mg: true, voice: { poly: 0, unison: 3 }, voiceKey: 'assign', chorusKey: 'chorus', chorusRate: 'fxRate',
  },
  unitSetup: [
    { name: 'Enable Midi Sysex', value: 'Tone 4 (send and receive)', where: 'Shift On, Bank D, 5, then the FX Rate knob', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: 'same as Device ID here', where: 'Shift On, Manual, then the FX Rate knob', need: 'everything this editor reads and sends.', required: true, more: 'The unit counts from 1 and this page from 0: 1 on the unit is 0 here.' },
    { name: 'Tape Enable switch', value: 'off, except to set the points above', where: 'on the unit', need: 'playing the tones.', more: 'With the switch on, the buttons work as Shift. The manual opens the settings with it.' },
  ],
};

// ------------------------------------------------------------------ Kiwi-3P
const CLOCK3 = ['3', '4', '6', '9', '12', '18', '24', '36', '48', '72', '96', '128', '144', '168', '192'].map((n) => `MIDI clock / ${n}`);
const mod3 = (at, name, title) => [title, [
  [at + 5, `${name}Level`, 'Amount', 'split'],
  [at, `${name}Freq`, 'DCO pitch', f(0, 2, NONE12)], [at, `${name}Lfo`, 'DCO LFO amount', f(2, 2, NONE12)], [at, `${name}Env`, 'DCO env amount', f(4, 2, NONE12)], [at, `${name}Mix`, 'DCO mix', on(6)],
  [at + 1, `${name}FLfo`, 'VCF LFO', on(0)], [at + 1, `${name}FEnv`, 'VCF env', on(1)], [at + 1, `${name}Cut`, 'VCF cutoff', on(2)], [at + 1, `${name}Res`, 'VCF resonance', on(3)], [at + 1, `${name}Hpf`, 'High-pass', on(4)],
  [at + 2, `${name}Vca`, 'VCA level', on(0)], [at + 2, `${name}VcaLfo`, 'VCA LFO', on(1)], [at + 3, `${name}LfoRate`, 'LFO rate', f(0, 2, LFO12)], [at + 4, `${name}Chorus`, 'Chorus rate', on(0)],
]];
export const THREE = {
  id: 'kiwi-technics-kiwi-3p', name: 'Kiwi-3P', code: 1, nameLength: 20, tones: 256, seqLead: [0], nameRequest: true, patterns: 16,
  bank: { size: 64, count: 4, label: (b) => `Bank set ${b + 1}`, slot: (_b, i) => `${'ABCD'[i >> 4]}${(i & 15) + 1}` },
  sections: [['osc', 'Oscillators'], ['sound', 'Filter, amp & modulation'], ['wheels', 'Bend, wheel & aftertouch'], ['play', 'Voices']],
  tone: {
    osc: [
      ['DCO 1', [[20, 'o1range', 'Range', f(0, 2, ["16'", "8'", "4'"])], [20, 'o1wave', 'Wave', f(2, 2, ['saw', 'pulse', 'square'])], [21, 'o1tune', 'Tune', { how: 'split', help: 'The whole range is 1 octave up or down.' }], [22, 'o1env', 'Env amount', 'split'], [33, 'o1envBy', 'Env source', f(0, 1, ['Env 1', 'Env 2'])], [23, 'o1lfo', 'LFO amount'], [33, 'o1lfoBy', 'LFO source', f(1, 1, ['LFO 1', 'LFO 2'])]]],
      ['DCO 2', [[25, 'o2range', 'Range', f(0, 2, ["16'", "8'", "4'"])], [25, 'o2wave', 'Wave', f(2, 2, ['saw', 'pulse', 'square', 'noise'])], [26, 'o2tune', 'Tune', { how: 'split', help: 'The whole range is 1 octave up or down.' }], [27, 'o2fine', 'Fine tune', { how: 'split', help: 'The whole range is about 50 cents up or down.' }], [28, 'o2env', 'Env amount', 'split'], [33, 'o2envBy', 'Env source', f(2, 1, ['Env 1', 'Env 2'])], [29, 'o2lfo', 'LFO amount'], [33, 'o2lfoBy', 'LFO source', f(3, 1, ['LFO 1', 'LFO 2'])]]],
      ['Mixer', [[32, 'mix', 'DCO 1 / 2', { how: 'split', help: 'All the way down: only DCO 1. 0: both equal. All the way up: only DCO 2.' }], [31, 'xmod', 'Cross mod', pick(['off', 'sync', 'metal'])], [33, 'envVel', 'Velocity to env amount', f(4, 2, NONE12)]]],
    ],
    sound: [
      ['VCF', [[34, 'hpf', 'High-pass'], [35, 'cutoff', 'Cutoff'], [36, 'reso', 'Resonance'], [38, 'fenv', 'Env amount', 'split'], [42, 'fenvBy', 'Env source', f(0, 1, ['Env 1', 'Env 2'])], [37, 'flfo', 'LFO amount'], [42, 'flfoBy', 'LFO source', f(1, 1, ['LFO 1', 'LFO 2'])], [39, 'fkey', 'Key follow']]],
      ['VCA', [[60, 'level', 'Level'], [62, 'gate', 'Mode', f(0, 1, ['envelope', 'gate'])], [62, 'ampBy', 'Env source', f(1, 1, ['Env 1', 'Env 2'])], [61, 'alfo', 'LFO amount'], [62, 'alfoBy', 'LFO source', f(2, 1, ['LFO 1', 'LFO 2'])]]],
      env(1, 43), env(2, 47),
      ['Envelope speed', [[84, 'half', 'Speed', pick(['normal', 'half'])]]],
      ['LFO 1', [[51, 'l1wave', 'Wave', pick(WAVES)], [52, 'l1rate', 'Rate'], [53, 'l1delay', 'Delay']]],
      ['LFO 2', [[54, 'l2wave', 'Wave', pick([...WAVES, 'random 2 (seq clock)'])], [55, 'l2rate', 'Rate'], [56, 'l2delay', 'Delay']]],
      ['Both LFOs', [[57, 'lfoMode', 'Mode', pick(['normal', 'plus'])], [81, 'lfoButton', 'LFO button level']]],
      ['Chorus', [[59, 'chorus', 'Chorus', on(0)], [59, 'chorusAuto', 'Rate set by', f(1, 1, ['manual', 'auto'])], [58, 'chorusRate', 'Rate']]],
    ],
    wheels: [
      ['Pitch bend', [[68, 'bendDco', 'DCO pitch', f(0, 2, NONE12)], [68, 'bendMix', 'DCO mix', on(2)], [68, 'bendCut', 'VCF cutoff', on(3)], [68, 'bendLfo', 'LFO rate', f(4, 2, LFO12)], [68, 'bendVca', 'VCA level', on(6)]]],
      mod3(69, 'mw', 'Modulation wheel'), mod3(75, 'at', 'Aftertouch'),
    ],
    play: [
      ['Voices', [[82, 'assign', 'Assign', pick(['poly 1', 'poly 2', 'unison 1', 'unison 2', 'mono 1', 'mono 2'])], [83, 'detune', 'Detune'], [64, 'porta', 'Portamento']]],
      ['Load with the tone', [[66, 'loadSeq', 'Sequence', pick(['none', ...upTo(8, 1)])], [67, 'loadPat', 'Pattern', pick(['none', ...upTo(16, 1)])]]],
    ],
  },
  global: [
    ['MIDI', [[10, 'chIn', 'Channel in', CHANNEL], [11, 'chOut', 'Channel out', OUT], [12, 'seqOut', 'Sequencer channel out', OUT], [13, 'dev', 'Device ID', { ...pick(upTo(16)), ro: LINK }], [14, 'local', 'Local keyboard', on(0)], [15, 'cc', 'Controllers', on(0)], [16, 'sysex', 'SysEx', { ...on(0), ro: LINK }], [17, 'pc', 'Send program change', on(0)], [18, 'thru', 'Soft through', on(0)], [19, 'thruFilter', 'Soft through filter', pick(['none', 'not the channel of the 3P', 'not CC on the channel of the 3P'])], [22, 'link', 'Master / slave', on(0)], [22, 'master', 'Role', f(1, 1, ['slave', 'master'])]]],
    ['Clock', [[20, 'clkGen', 'Send MIDI clock', on(0)], [21, 'clkShow', 'Clock display', on(0)]]],
    ['Tuning & keys', [[23, 'tune', 'Fine tune', 'split'], [0, 'detMode', 'Voice detune', pick(['mono only', 'mono and poly'])], [1, 'velocity', 'Velocity of the own keys']]],
    ['Arpeggiator', [[2, 'arpOn', 'Arpeggiator', on(0)], [2, 'arpDir', 'Direction', f(1, 2, ['up', 'down', 'both', 'random'])], [3, 'arpRange', 'Range', pick(['1 octave', '2 octaves', '3 octaves'])], [4, 'arpClk', 'Clock', pick(['internal', 'LFO 2', 'pattern source', ...CLOCK3])]]],
    ['Sequencer', [[5, 'seqLocal', 'Plays', f(0, 2, ['own voices and MIDI', 'own voices', 'MIDI'])], [5, 'seqStart', 'MIDI start / stop', f(2, 1, ['ignored', 'obeyed'])], [6, 'seqClk', 'Clock', pick(['internal', 'LFO 2', 'pattern source', ...CLOCK3])]]],
    ['Pattern', [[8, 'patOn', 'Pattern', on(2)], [7, 'patLevel', 'Level'], [8, 'patVcf', 'To VCF', on(1)], [8, 'patVca', 'To VCA', on(0)], [9, 'patClk', 'Clock', pick(['internal', 'LFO 2', ...CLOCK3])]]],
  ],
  globalSize: 48, seq: { count: 8, size: 917, steps: 128, width: 7, first: 21, name: 1, length: 0 },
  cc: {}, bands: {},
  syn: {
    osc: [1, 2].map((n) => ({ rangeKey: `o${n}range`, range: { 0: -12, 1: 0, 2: 12 }, waveKey: `o${n}wave`, waves: { 0: 'saw', 1: 'pulse', 2: 'square', ...(n === 2 ? { 3: 'noise' } : {}) }, tune: `o${n}tune`, tuneOf: 12 / 63, fine: n === 2 ? 'o2fine' : null, fineOf: 50 / 63, env: `o${n}env`, lfo: `o${n}lfo`, lfoBy: `o${n}lfoBy`, envBy: `o${n}envBy` })),
    balance: 'mix', xmod: 'xmod', sync: 1, cross: 2, reso: 'reso', cutoff: 'cutoff', fkey: 'fkey', fenv: 'fenv', fenvBy: 'fenvBy', flfo: 'flfo', flfoBy: 'flfoBy', level: 'level', alfo: 'alfo', alfoBy: 'alfoBy', ampBy: 'ampBy', gate: 'gate', gateValue: 1, filterEnv: 1, ampEnv: 2, envs: 2,
    lfos: [1, 2].map((n) => ({ wave: `l${n}wave`, rate: `l${n}rate`, fade: `l${n}delay` })), voice: { poly: 0, unison: 2, mono: 4 }, voiceKey: 'assign', porta: 'porta', detune: 'detune', chorusKey: 'chorus', chorusRate: 'chorusRate',
  },
  unitSetup: [
    { name: 'Enable Midi Sysex Receive', value: '1', where: 'Global B-7', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: 'same as Device ID here', where: 'Global B-4', need: 'everything this editor reads and sends.', required: true, more: 'The messages count from 0: ID 1 is 0 here. The manual also names an Omni setting on the unit.' },
    { name: 'Memory protection switch', value: 'not in the middle position', where: 'on the rear of the unit', need: 'storing.', more: 'The unit also loads dumps only with write protect off.' },
  ],
};

// ------------------------------------------------------------------ Kiwi-8P and Kiwi-1000
const lfo = (n, at, extra = []) => [`LFO ${n}`, [[at, `l${n}wave`, 'Wave', pick([...WAVES, ...extra])], [at + 1, `l${n}rate`, 'Rate'], [at + 2, `l${n}delay`, 'Delay'], [at + 3, `l${n}mode`, 'Mode', f(0, 1, ['normal', 'plus'])], [at + 3, `l${n}sync`, 'Clock', f(1, 5, SYNC, 'Free running, or one step of the master clock.')]]];
const STEAL = pick(['oldest voice', 'newest voice', 'highest voice', 'lowest voice', 'quietest voice', 'off (7th note ignored)']);
const arp = (at, div) => ['Arpeggiator', [[at, 'arpDir', 'Direction', f(3, 3, ['up', 'down', 'up and down', 'random', 'as played'])], [at, 'arpRange', 'Range', f(0, 2, ['1 octave', '2 octaves', '3 octaves', '4 octaves'])], [div, 'arpDiv', 'Clock divide', pick(SWING)]]];
const voiceMode = { at: 0, bits: 3, of: [[0, 'poly single'], [1, 'poly dual'], [2, 'poly triple'], [4, 'unison'], [5, 'solo']], help: 'Dual: 2 voices a note. Triple: 3 voices a note.' };
const LOADSEQ = pick(['none', ...upTo(8, 1)]);
const dest = (name, at, list) => [name, list.map(([k, l], i) => [at, `${name === 'Aftertouch' ? 'at' : 'mw'}${k}`, l, on(i)])];
const TEMPO_HELP = 'Sent with the whole tone.';
const SRC8 = ['off', 'bend up', 'bend down', 'bend full', 'mod wheel', 'edit slider', 'key velocity', 'key note', 'LFO 1 bipolar', 'LFO 1 unipolar', 'LFO 2 bipolar', 'LFO 2 unipolar', 'LFO 3 bipolar', 'LFO 3 unipolar', 'Env 1', 'Env 2', 'Env 3', ...upTo(8, 1).map((n) => `matrix CC ${n}`), 'aftertouch', ...upTo(6, 1).map((n) => `seq track ${n}`), 'bend LFO switch'];
const BY8 = [...['fixed amount', 'bend up', 'bend down', 'bend full', 'mod wheel', 'edit slider', 'aftertouch', ...upTo(8, 1).map((n) => `matrix CC ${n}`)].flatMap((t) => [t, `${t} inverted`]), ...upTo(6, 1).map((n) => `seq track ${n}`)];
const DEST8 = ['off', 'DCO 1 pitch', 'DCO 2 pitch', 'both DCO pitch', 'DCO 1 wave', 'DCO 1 range', 'DCO 2 wave', 'DCO 2 range', 'detune', 'DCO 1 mix', 'DCO 2 mix', 'VCF cutoff', 'VCF resonance', 'high-pass', 'VCA level', 'portamento', 'LFO 1 rate', 'LFO 2 rate', 'LFO 3 rate', 'Env 1 rate', 'Env 2 rate', 'Env 3 rate'];
const dco8 = (n, at) => [
  ...(n === 1 ? [[20, 'o1range', 'Range', f(0, 2, ["16'", "8'", "4'", "2'"])], [20, 'o1wave', 'Wave', f(2, 2, ['saw', 'pulse', 'square', 'noise'])]] : [[26, 'o2range', 'Range', f(0, 2, ["16'", "8'", "4'", "2'"])], [26, 'o2wave', 'Wave', f(2, 2, ['saw', 'pulse', 'square', 'noise'])]]),
  [at, `o${n}tune`, 'Coarse tune', 'half'], ...(n === 2 ? [[28, 'o2fine', 'Fine tune', { how: 'cents', help: 'The whole range is 50 cents up or down.' }]] : []),
  ...(n === 1 ? [22, 23, 24, 25] : [29, 30, 31, 32]).flatMap((o, i) => (i < 3 ? [[o, `o${n}${['lfo', 'env', 'dyn'][i]}`, ['LFO amount', 'Env amount', 'Velocity'][i]]] : [[o, `o${n}lfoBy`, 'LFO source', f(2, 2, LFO3)], [o, `o${n}lfoPol`, 'LFO polarity', f(5, 1, POL)], [o, `o${n}envBy`, 'Env source', f(0, 2, ENV3)], [o, `o${n}envPol`, 'Env polarity', f(4, 1, POL)]])),
];
const TUNE64 = { how: 'cents', help: 'The whole range is 100 cents up or down.' };
export const EIGHT = {
  id: 'kiwi-technics-kiwi-8p', name: 'Kiwi-8P', code: 4, lead: [1], wideParam: true, nameLength: 20, tones: 512, seqLead: [0], askNulls: true, longTone: true, protectAt: 14, identity: true,
  bank: { size: 64, count: 8, label: (b) => `Group ${b + 1}`, slot: (b, i) => `G${b + 1} B${(i >> 3) + 1} T${(i & 7) + 1}` },
  sections: [['osc', 'Oscillators'], ['sound', 'Filter & amp'], ['mod', 'Envelopes & LFOs'], ['matrix', 'Matrix'], ['play', 'Voices & arpeggiator']],
  tone: {
    osc: [['DCO 1', dco8(1, 21)], ['DCO 2', dco8(2, 27)], ['Cross mod', [[26, 'xmod', 'Cross mod', f(4, 2, ['off', 'sync 1', 'sync 2', 'cross mod'])]]],
      ['Mixer', [[34, 'o1mix', 'DCO 1'], [35, 'o2mix', 'DCO 2'], [36, 'mixDyn', 'DCO 2 velocity'], [37, 'mixEnv', 'DCO 2 env'], [38, 'mixEnvBy', 'Env source', f(0, 2, ENV3)], [38, 'mixEnvPol', 'Env polarity', f(4, 1, POL)]]]],
    sound: [
      ['VCF', [[39, 'hpf', 'High-pass', pick(upTo(4))], [40, 'cutoff', 'Cutoff', 'wide'], [42, 'reso', 'Resonance', 'wide'], [44, 'flfo', 'LFO amount'], [48, 'flfoBy', 'LFO source', f(2, 2, LFO3)], [48, 'flfoPol', 'LFO polarity', f(5, 1, POL)], [45, 'fenv', 'Env amount'], [48, 'fenvBy', 'Env source', f(0, 2, ENV3)], [48, 'fenvPol', 'Env polarity', f(4, 1, POL)], [46, 'fkey', 'Key follow'], [47, 'fdyn', 'Velocity']]],
      ['VCA', [[49, 'level', 'Level'], [51, 'ampBy', 'Mode', f(0, 3, ['gate', ...ENV3])], [50, 'alfo', 'LFO amount'], [51, 'alfoBy', 'LFO source', f(3, 2, LFO3)], [51, 'alfoPol', 'LFO polarity', f(5, 1, POL)], [52, 'adyn', 'Velocity']]],
      ['Chorus', [[104, 'chorus', 'Chorus', pick(['off', 'type 1', 'type 2'])]]],
    ],
    mod: [env(1, 77, 'k'), env(2, 82, 'k'), env(3, 87, 'k'), lfo(1, 92), lfo(2, 96), lfo(3, 100)],
    matrix: upTo(6, 1).map(Number).map((n) => [`Matrix ${n}`, [[49 + 4 * n, `m${n}src`, 'Source', pick(SRC8)], [50 + 4 * n, `m${n}by`, 'Amount set by', pick(BY8)], [51 + 4 * n, `m${n}level`, 'Level'], [52 + 4 * n, `m${n}dest`, 'Destination', pick(DEST8)]]]),
    play: [
      ['Voices', [[107, 'assign', 'Mode', voiceMode], [107, 'reassign', 'Voices', f(3, 1, ['rotate', 'use the same again'])], [107, 'legato', 'Envelopes', f(4, 1, ['staccato', 'legato'])], [108, 'steal', 'Steals', STEAL], [33, 'detune', 'Detune'], [105, 'porta', 'Portamento'], [121, 'feel', 'Analog feel'], [118, 'bend', 'Bend range', pick(['2 semitones', '5 semitones', '7 semitones', '12 semitones'])]]],
      arp(109, 116), ['Start with the tone', midiControl(113)],
      ['Sequencer & tempo', [[106, 'loadSeq', 'Load sequence', LOADSEQ], [117, 'seqDiv', 'Clock divide', pick(SWING)], [114, 'tempo', 'Tempo of the tone', { how: 'tempo', none: 'as the master clock', help: TEMPO_HELP }]]],
      dest('Aftertouch', 110, [['Lfo', 'DCO LFO'], ['Cut', 'VCF cutoff'], ['Vca', 'VCA level']]), dest('Modulation wheel', 111, [['Lfo', 'DCO LFO'], ['Cut', 'VCF cutoff'], ['Vca', 'VCA level']]),
      ['Panel', [[112, 'mwLevel', 'Mod wheel level'], [122, 'quick', 'Quick edit', { help: 'The number of the setting that QUICK EDIT opens, as in the SysEx table of the manual. 41 and 43 are not valid.', max: 123 }]]],
    ],
  },
  global: [
    ['MIDI', [[0, 'chIn', 'Channel in', CHANNEL], [1, 'chOut', 'Channel out', OUT], [2, 'seqOut', 'Sequencer channel out', OUT], [3, 'dev', 'Device ID', { ...pick(upTo(16)), ro: LINK }], [4, 'cc', 'Controllers', pick(IO)], [5, 'sysex', 'SysEx', { ...on(0), ro: LINK }], [6, 'pc', 'Program change', pick(IO)], [7, 'thru', 'Soft through', pick(['stop all', 'pass all', 'pass all but CC', 'stop only the CC it uses'])], [12, 'mwOut', 'Mod wheel level to MIDI']]],
    ['Clock', [[9, 'clkSrc', 'Master clock', pick(['internal', 'MIDI'])], [10, 'clock', 'Internal clock', { how: 'tempo' }], [8, 'clkGen', 'Send MIDI clock', on(0)]]],
    ['Tuning & controls', [[15, 'tune', 'Master fine tune', TUNE64], [16, 'atTimes', 'Aftertouch', pick(['x 1', 'x 2', 'x 4', 'x 8'], 'How much the aftertouch is multiplied.')], [18, 'pedal', 'Hold pedal', pick(['normally open', 'normally closed'])], [14, 'unprotected', 'Memory protect', { ...pick(['on', 'off']), ro: 'The switch on the rear of the unit.' }]]],
  ],
  globalSize: 48, seq: { count: 8, size: 1659, steps: 124, width: 13, first: 47, name: 0, length: 20 },
  cc: { 5: 'porta', 7: null, 8: 'o1tune', 9: 'o1lfo', 10: 'o1env', 11: 'o1dyn', 12: 'o2tune', 14: 'o2lfo', 15: 'o2env', 16: 'o2dyn', 17: 'detune', 18: 'o1mix', 19: 'o2mix', 20: 'mixDyn', 21: 'level', 22: 'adyn', 23: 'cutoff', 24: 'reso', 25: 'flfo', 26: 'fenv', 27: 'fkey', 28: 'fdyn', 29: 'e1a', 30: 'e1d', 31: 'e1s', 33: 'e1r', 34: 'e2a', 35: 'e2d', 36: 'e2s', 37: 'e2r', 39: 'l1rate', 40: 'l1delay', 41: 'l2rate', 42: 'l2delay', 43: 'l3rate', 44: 'l3delay', 55: 'mwLevel', 56: 'e3a', 57: 'e3d', 58: 'e3s', 59: 'e3r', 60: 'feel', 61: 'mixEnv' },
  bands: {
    65: ['o1range', 32, [0, 1, 2, 3]], 66: ['o1wave', 32, [3, 0, 1, 2]], 69: ['o2range', 32, [0, 1, 2, 3]], 70: ['o2wave', 32, [3, 0, 1, 2]], 73: ['hpf', 32, [0, 1, 2, 3]], 76: ['ampBy', 32, [0, 1, 2, 3]],
    78: ['l1wave', 16, [0, 1, 3, 4, 2, 5]], 79: ['l2wave', 16, [0, 1, 3, 4, 2, 5]], 80: ['l3wave', 16, [0, 1, 3, 4, 2, 5]], 81: ['chorus', 32, [0, 1, 2]], 84: ['xmod', 32, [0, 1, 2, 3]], 85: ['assign', 16, [0, 1, 2, 4, 5]], 86: ['arpDir', 16, [0, 1, 2, 3, 4]],
    88: ['arpDiv', 10, upTo(13).map(Number)], 89: ['seqDiv', 10, upTo(13).map(Number)], 102: ['reassign', 64, [0, 1]], 103: ['steal', 16, [0, 1, 2, 3, 4, 5]], 104: ['legato', 64, [0, 1]],
  },
  syn: {
    osc: [1, 2].map((n) => ({ rangeKey: `o${n}range`, range: { 0: -12, 1: 0, 2: 12, 3: 24 }, waveKey: `o${n}wave`, waves: { 0: 'saw', 1: 'pulse', 2: 'square', 3: 'noise' }, tune: `o${n}tune`, half: true, fine: n === 2 ? 'o2fine' : null, fineOf: 50 / 63, env: `o${n}env`, envPol: `o${n}envPol`, lfo: `o${n}lfo`, lfoBy: `o${n}lfoBy`, envBy: `o${n}envBy`, level: `o${n}mix` })),
    xmod: 'xmod', sync: 1, cross: 3, reso: 'reso', cutoff: 'cutoff', fkey: 'fkey', fenv: 'fenv', fenvPol: 'fenvPol', fenvBy: 'fenvBy', flfo: 'flfo', flfoBy: 'flfoBy', level: 'level', alfo: 'alfo', alfoBy: 'alfoBy', ampBy: 'ampBy', gateValue: 0, gate: 'ampBy', filterEnv: 1, ampEnv: 2, envs: 3, fdyn: 'fdyn', adyn: 'adyn',
    lfos: [1, 2, 3].map((n) => ({ wave: `l${n}wave`, rate: `l${n}rate`, fade: `l${n}delay` })), voice: { poly: 0, unison: 4, mono: 5 }, voiceKey: 'assign', porta: 'porta', detune: 'detune', chorusKey: 'chorus',
  },
  unitSetup: [
    { name: 'Sysex Enable', value: 'On', where: 'MIDI button, pressed until it shows', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: 'same as Device ID here', where: 'Parameter Edit 611', need: 'everything this editor reads and sends.', required: true, more: 'The unit and this page both count from 0.' },
    { name: 'Memory Protect switch', value: 'off', where: 'on the rear of the unit', need: 'storing.' },
  ],
};

const RANGE1000 = ["64'", "32'", "16'", "8'", "4'", "2'"], PWM = ['Env 1', 'Env 3', 'LFO 2', 'LFO 3'];
const SRC1 = ['off', 'bend up', 'bend down', 'bend full', 'MIDI modulation', 'key velocity', 'key note', 'LFO 1 bipolar', 'LFO 1 unipolar', 'LFO 2 bipolar', 'LFO 2 unipolar', 'LFO 3 bipolar', 'LFO 3 unipolar', 'Env 1', 'Env 2', 'Env 3', ...upTo(6, 1).map((n) => `matrix CC ${n}`), 'channel aftertouch', 'note aftertouch', 'keyboard gate', 'hold pedal'];
const DEST1 = ['off', 'DCO 1 pitch', 'DCO 2 pitch', 'both DCO pitch', 'DCO 1 wave (all voices)', 'DCO 1 wave shape', 'DCO 1 range (all voices)', 'DCO 1 pulse width', 'DCO 1 PWM (all voices)', 'DCO 2 wave (all voices)', 'DCO 2 wave shape', 'DCO 2 range (all voices)', 'DCO 2 pulse width', 'DCO 2 PWM (all voices)', 'DCO mix', 'detune (all voices)', 'VCF cutoff', 'VCF resonance', 'VCF FM', 'VCF FM modulation (all voices)', 'VCA level', 'portamento (all voices)', ...upTo(3, 1).map((n) => `LFO ${n} rate (all voices)`), ...upTo(3, 1).flatMap((n) => ['attack', 'decay', 'release'].map((t) => `Env ${n} ${t} (all voices)`))];
const dco1000 = (n, [w, shape, tune, l, e, pw, pwm, dyn, ctl]) => [`DCO ${n}`, [
  [w, `o${n}range`, 'Range', f(0, 3, RANGE1000)], [w, `o${n}saw`, 'Saw / triangle', on(4)], [w, `o${n}pulse`, 'Pulse', on(3)], ...(n === 2 ? [[w, 'o2noise', 'Noise', on(6)]] : []), [shape, `o${n}shape`, 'Wave shape', { help: 'The shape of the saw / triangle wave.' }],
  [tune, `o${n}tune`, 'Coarse tune', 'half'], ...(n === 2 ? [[28, 'o2fine', 'Fine tune', { how: 'cents', help: 'The whole range is 50 cents up or down.' }]] : []), [pw, `o${n}pw`, 'Pulse width'], [pwm, `o${n}pwm`, 'PWM amount'], [ctl, `o${n}pwmBy`, 'PWM source', f(5, 2, PWM, 'The SysEx table names LFO 2 and LFO 3. The panel list of the same manual names LFO 1 and LFO 2.')],
  [l, `o${n}lfo`, 'LFO amount', 'split'], [ctl, `o${n}lfoBy`, 'LFO source', f(2, 2, LFO3)], [e, `o${n}env`, 'Env amount', 'split'], [ctl, `o${n}envBy`, 'Env source', f(0, 2, ENV3)], [dyn, `o${n}dyn`, 'Velocity'],
]];
const env1000 = (n) => { const [t, rows] = env(n, 84 + 4 * n); return [t, [[84 + n, `e${n}delay`, 'Delay'], ...rows]]; };
const FOUR = [['Lfo1', 'DCO 1 LFO'], ['Lfo2', 'DCO 2 LFO'], ['Cut', 'VCF cutoff'], ['Vca', 'VCA level']];
export const THOUSAND = {
  id: 'kiwi-technics-kiwi-1000', name: 'Kiwi-1000', code: 6, noDevice: true, wideParam: true, nameLength: 16, tones: 1000, askNulls: true, longTone: true, identity: true,
  bank: { size: 100, count: 10, label: (b) => `${b}00-${b}99`, slot: (b, i) => String(b * 100 + i).padStart(3, '0') },
  sections: [['osc', 'Oscillators'], ['sound', 'Filter & amp'], ['mod', 'Envelopes & LFOs'], ['matrix', 'Matrix'], ['play', 'Voices & arpeggiator']],
  tone: {
    osc: [dco1000(1, [16, 17, 18, 19, 20, 21, 22, 23, 24]), dco1000(2, [25, 26, 27, 29, 30, 31, 32, 33, 35]), ['Cross mod', [[34, 'xmod', 'Cross mod', f(0, 2, ['off', 'sync 1', 'sync 2', 'cross mod'])]]],
      ['Mixer', [[37, 'mix', 'DCO 1 / 2'], [38, 'mixDyn', 'Velocity'], [39, 'mixEnv', 'Env amount', 'split'], [40, 'mixEnvBy', 'Env source', pick(ENV3)]]]],
    sound: [
      ['VCF', [[41, 'cutoff', 'Cutoff', 'wide'], [43, 'reso', 'Resonance', 'wide'], [45, 'flfo', 'LFO amount', 'split'], [52, 'flfoBy', 'LFO source', f(2, 2, LFO3)], [46, 'fenv', 'Env amount', 'split'], [52, 'fenvBy', 'Env source', f(0, 2, ENV3)], [47, 'fkey', 'Key follow'], [51, 'fdyn', 'Velocity'], [48, 'fm', 'FM amount'], [49, 'fmm', 'FM modulation'], [52, 'fmmBy', 'FM mod source', f(5, 2, ['Env 2', 'Env 3', 'LFO 2', 'LFO 3'], 'As in the SysEx table. Other pages of the manual name other sources.')], [50, 'fmDyn', 'FM velocity']]],
      ['VCA', [[53, 'level', 'Level (exponential)'], [54, 'linear', 'Level (linear)'], [56, 'ampBy', 'Mode', f(0, 3, ['gate', ...ENV3])], [55, 'alfo', 'LFO amount', 'split'], [56, 'alfoBy', 'LFO source', f(3, 2, LFO3)], [57, 'adyn', 'Velocity']]],
    ],
    mod: [env1000(1), env1000(2), env1000(3), lfo(1, 100, ['fast random']), lfo(2, 104, ['fast random']), lfo(3, 108, ['fast random'])],
    matrix: upTo(9).map(Number).map((n) => [`Matrix ${n}`, [[58 + 3 * n, `m${n}src`, 'Source', pick(SRC1)], [59 + 3 * n, `m${n}level`, 'Level', 'split'], [60 + 3 * n, `m${n}dest`, 'Destination', pick(DEST1)]]]),
    play: [
      ['Voices', [[114, 'assign', 'Mode', voiceMode], [114, 'legato', 'Envelopes', f(4, 1, ['staccato', 'legato'])], [115, 'steal', 'Steals', STEAL], [36, 'detune', 'Detune'], [112, 'porta', 'Portamento'], [126, 'feel', 'Analog feel'], [127, 'bend', 'Bend range', { help: '127: 1 octave up or down.' }]]],
      arp(116, 122), ['Start with the tone', midiControl(119)],
      ['Sequencer & tempo', [[113, 'loadSeq', 'Load sequence', LOADSEQ], [123, 'seqDiv', 'Clock divide', pick(SWING)], [120, 'tempo', 'Tempo of the tone', { how: 'tempo', none: 'as the master clock', help: TEMPO_HELP }]]],
      dest('Aftertouch', 117, FOUR), dest('Modulation wheel', 118, FOUR),
    ],
  },
  global: [
    ['MIDI', [[0, 'chIn', 'Channel in', CHANNEL], [1, 'chOut', 'Channel out', OUT], [2, 'seqOut', 'Sequencer channel out', OUT], [3, 'cc', 'Controllers', pick(IO)], [4, 'sysex', 'SysEx', { ...on(0), ro: LINK }], [5, 'pc', 'Program change', pick(IO)], [6, 'thru', 'Soft through', pick(['stop all', 'pass all', 'pass all but CC', 'stop only the CC it uses'])], [13, 'guitar', 'Guitar mode', { ...on(0), help: 'Voices 1-6 listen to MIDI channels 1-6.' }]]],
    ['Clock & tuning', [[8, 'clkSrc', 'Master clock', pick(['internal', 'MIDI'])], [9, 'clock', 'Internal clock', { how: 'tempo' }], [7, 'clkGen', 'Send MIDI clock', on(0)], [12, 'clkShow', 'Clock display', on(0)], [11, 'tune', 'Master fine tune', TUNE64]]],
  ],
  globalSize: 32, seq: { count: 8, size: 1659, steps: 124, width: 13, first: 47, name: 0, length: 20, noEdit: true },
  cc: { 4: 'alfo', 5: 'porta', 7: 'linear', 8: 'o1tune', 9: 'o1lfo', 10: 'o1env', 11: 'o1pw', 12: 'o1pwm', 13: 'o1dyn', 14: 'o2tune', 16: 'o2lfo', 17: 'o2env', 18: 'o2pw', 19: 'o2pwm', 20: 'o2dyn', 21: 'detune', 22: 'mix', 23: 'mixEnv', 24: 'mixDyn', 25: 'level', 26: 'adyn', 27: 'cutoff', 28: 'reso', 29: 'flfo', 30: 'fenv', 31: 'fkey', 33: 'fm', 34: 'fdyn', 35: 'e1a', 36: 'e1d', 37: 'e1s', 39: 'e1r', 40: 'e2a', 41: 'e2d', 42: 'e2s', 43: 'e2r', 44: 'l1rate', 45: 'l1delay', 46: 'l2rate', 47: 'l2delay', 48: 'l3rate', 49: 'l3delay', 58: 'fmm', 59: 'e3a', 60: 'e3d', 61: 'e3s', 62: 'e3r', 63: 'feel', 91: 'bend', 106: 'o1shape', 107: 'o2shape', ...Object.fromEntries(upTo(9).map((n) => [108 + Number(n), `m${n}level`])) },
  bands: {
    65: ['o1range', 16, [0, 1, 2, 3, 4, 5]], 67: ['o1lfoBy', 32, [0, 1, 2]], 68: ['o1envBy', 32, [0, 1, 2]], 70: ['o2range', 16, [0, 1, 2, 3, 4, 5]], 72: ['o2lfoBy', 32, [0, 1, 2]], 73: ['o2envBy', 32, [0, 1, 2]], 75: ['flfoBy', 32, [0, 1, 2]], 76: ['fenvBy', 32, [0, 1, 2]], 77: ['ampBy', 32, [0, 1, 2, 3]], 78: ['alfoBy', 32, [0, 1, 2]],
    79: ['l1wave', 16, [0, 1, 3, 4, 2, 5, 6]], 80: ['l2wave', 16, [0, 1, 3, 4, 2, 5, 6]], 81: ['l3wave', 16, [0, 1, 3, 4, 2, 5, 6]], 84: ['xmod', 32, [0, 1, 2, 3]], 85: ['assign', 16, [0, 1, 2, 4, 5]], 86: ['arpDir', 16, [0, 1, 2, 3, 4]],
    88: ['arpDiv', 10, upTo(13).map(Number)], 89: ['seqDiv', 10, upTo(13).map(Number)], 95: ['steal', 16, [0, 1, 2, 3, 4, 5]], 102: ['legato', 64, [0, 1]], 105: ['mixEnvBy', 32, [0, 1, 2]],
  },
  syn: {
    osc: [1, 2].map((n) => ({ rangeKey: `o${n}range`, range: { 0: -36, 1: -24, 2: -12, 3: 0, 4: 12, 5: 24 }, saw: `o${n}saw`, pulse: `o${n}pulse`, noise: n === 2 ? 'o2noise' : null, shape: `o${n}shape`, pw: `o${n}pw`, pwm: `o${n}pwm`, tune: `o${n}tune`, half: true, fine: n === 2 ? 'o2fine' : null, fineOf: 50 / 63, env: `o${n}env`, lfo: `o${n}lfo`, lfoBy: `o${n}lfoBy`, envBy: `o${n}envBy` })),
    balance: 'mix', xmod: 'xmod', sync: 1, cross: 3, reso: 'reso', cutoff: 'cutoff', fkey: 'fkey', fenv: 'fenv', fenvBy: 'fenvBy', flfo: 'flfo', flfoBy: 'flfoBy', level: 'level', alfo: 'alfo', alfoBy: 'alfoBy', ampBy: 'ampBy', gateValue: 0, gate: 'ampBy', filterEnv: 1, ampEnv: 2, envs: 3, fdyn: 'fdyn', adyn: 'adyn',
    lfos: [1, 2, 3].map((n) => ({ wave: `l${n}wave`, rate: `l${n}rate`, fade: `l${n}delay` })), voice: { poly: 0, unison: 4, mono: 5 }, voiceKey: 'assign', porta: 'porta', detune: 'detune',
  },
  fixed: { linear: 127 }, layoutByte: [34, 0x20],
  unitSetup: [
    { name: 'Enable Midi Sysex', value: 'On', where: 'parameter 420', need: 'everything this editor reads and sends.', required: true },
    { name: 'Tone Set', value: 'the set you want to work on', where: 'OPTION button, long press', need: 'the right 1000 tones.', more: 'The unit has two sets of 1000 tones. Reading and storing always use the set it is on (SE0 or SE1).' },
  ],
};
export const MODELS = [SIX, THREE, EIGHT, THOUSAND];
