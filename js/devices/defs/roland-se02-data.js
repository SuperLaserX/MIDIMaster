// The patches, patterns, songs and settings of the Roland SE-02: every value, its place, range and texts, from its operating
// system (1.11). docs/devices/roland-se02.md says where each comes from. The words on the cards are the panel's.

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const names = (...list) => ({ options: list.map((t, v) => [v, t]) });
const ONOFF = names('OFF', 'ON'), centre = (v) => (v > 128 ? `+${v - 128}` : String(v - 128)), plus = (v) => (v > 0 ? `+${v}` : String(v));
const KNOB = { control: 'knob' }, BI = { control: 'knob', format: centre }, from1 = { ...KNOB, format: (v) => String(v + 1) };
export const three = (v) => String(v + 1).padStart(3, '0');

// ------------------------------------------------------------------ the patch: 240 bytes from 05 00 00 00
export const G = {
  control: 'CONTROL', osc1: 'OSC 1', osc2: 'OSC 2', osc3: 'OSC 3', osc: 'OSCILLATORS', xmod: 'XMOD', mixer: 'MIXER', filter: 'FILTER', fenv: 'FILTER ENVELOPE', aenv: 'AMP ENVELOPE', trig: 'ENVELOPES',
  lfo: 'LFO', delay: 'DELAY', play: 'Patch settings', keys: 'Keyboard',
};
const RANGE = names('LO', "32'", "16'", "8'", "4'", "2'"), PULSES = ['square', 'wide pulse', 'narrow pulse'], SQUARES = ['square 1', 'square 2', 'square 3'];
const WAVE = names('triangle', 'triangle + saw', 'saw', ...PULSES), WAVE3 = names('triangle', 'reverse saw', 'saw', ...PULSES);
export const LFO_WAVES = ['sample & hold', 'sine', 'triangle', 'saw', 'reverse saw', ...SQUARES, 'random'];
/** Values of two places each. [address in the patch, name in the backup files, key, label, group, highest value or texts, first value, help, more]. `ctl`: its number as the PRM of a
 *  step and on the analog board; `cc`: the controller the unit sends and takes for it. */
export const PATCH = [
  [0x28, 'CTRL_GLIDE', 'glide', 'GLIDE', G.control, 255, 37, 'Time of the glide from note to note. TYPE switches it on.', { ...KNOB, ctl: 1, cc: 5 }],
  [0x2a, 'CTRL_GLIDE_TYPE', 'glideType', 'TYPE', G.control, names('OFF', 'EXP', 'LIN'), 0, 'EXP: the glide starts fast and ends slowly. LIN: always the same speed.', { ctl: 2, cc: 9 }],
  [0x2c, 'CTRL_WHL', 'whlMix', 'WHL MIX', G.control, 255, 0, 'What the modulation wheel brings in: the LFO at 0, half of each at 128, XMOD at 255.', { ...KNOB, ctl: 3, cc: 13 }],
  ...[1, 2, 3].map((n) => [0x30 + 2 * n, `OSC_RANGE${n}`, `range${n}`, 'RANGE', G[`osc${n}`], RANGE, 3, 'The octave of the oscillator. LO: very low, for modulation.', { ctl: 3 + n, cc: [22, 19, 25][n - 1] }]),
  ...[2, 3].map((n) => [0x36 + 2 * n, `OSC_FINE${n - 1}`, `fine${n}`, 'FINE', G[`osc${n}`], 255, 128, `Tuning of OSC ${n} against OSC 1. The knob goes from -7 to 7 semitones.`, { ...BI, ctl: 6 + n, cc: 25 + n }]),
  ...[1, 2, 3].map((n) => [0x3c + 2 * n, `OSC_WAVEFORM${n}`, `wave${n}`, 'WAVEFORM', G[`osc${n}`], n === 3 ? WAVE3 : WAVE, 2, 'The wave of the oscillator. LFO PWM changes the width of the square and of the two pulses.', { ctl: 9 + n, cc: [24, 20, 26][n - 1] }]),
  [0x44, 'OSC_SYNC', 'sync', 'SYNC', G.osc, ONOFF, 1, 'OSC 2 starts its wave again with each one of OSC 1.', { ctl: 13, cc: 21 }],
  [0x46, 'OSC_ENV1', 'oscEnv', 'ENV1', G.osc, 255, 128, 'How far, and which way, the filter envelope moves the pitch of OSC 2.', { ...BI, ctl: 14, cc: 29 }],
  [0x48, 'OSC_KYBD', 'kybd', 'KYBD', G.osc, ONOFF, 1, 'OFF: OSC 3 does not follow the notes. Use it as a second LFO.', { ctl: 15, cc: 30 }],
  [0x4a, 'OSC_XMOD', 'xmodWheel', 'XMOD TO MW', G.osc, names('C', 'B', 'A'), 2, 'Which knob of XMOD the modulation wheel brings in. A: O2-FILTER. B: O3-O2. C: O3-PW1,2.', { ctl: 16, cc: 31 }],
  [0x50, 'XMOD_O2FLT', 'xmFilter', 'O2-FILTER', G.xmod, 255, 0, 'A. OSC 2 modulates the cutoff of the filter.', { ...KNOB, ctl: 17, cc: 16 }],
  [0x52, 'XMOD_O3TO', 'xmPitch', 'O3-O2', G.xmod, 255, 0, 'B. OSC 3 modulates the pitch of OSC 2.', { ...KNOB, ctl: 18, cc: 17 }],
  [0x54, 'XMOD_O3PW', 'xmWidth', 'O3-PW1,2', G.xmod, 255, 0, 'C. OSC 3 modulates the pulse width of OSC 1 and OSC 2.', { ...KNOB, ctl: 19, cc: 18 }],
  ...[1, 2, 3].map((n) => [0x58 + 2 * n, `MIX_OSC${n}`, `mix${n}`, `OSC ${n}`, G.mixer, 255, n === 1 ? 255 : 0, `Volume of OSC ${n}.`, { ...KNOB, ctl: 19 + n, cc: 47 + n }]),
  [0x60, 'MIX_FEEDBACK', 'feedback', 'FEEDBACK', G.mixer, 255, 0, 'Sends the output back into the filter. High values distort.', { ...KNOB, ctl: 23, cc: 51 }],
  [0x62, 'MIX_NOISE', 'noise', 'NOISE', G.mixer, 255, 0, 'Volume of the noise.', { ...KNOB, ctl: 24, cc: 41 }],
  [0x6e, 'FLT_CUTOFF', 'cutoff', 'CUTOFF', G.filter, 255, 255, 'Cutoff frequency of the low-pass filter.', { ...KNOB, ctl: 25, cc: 74 }],
  [0x74, 'FLT_EMPHASIS', 'reso', 'EMPHASIS', G.filter, 255, 0, 'Resonance.', { ...KNOB, ctl: 28, cc: 71 }],
  [0x7a, 'FLT_KEY13', 'key13', 'KEY TRACK 1/3', G.filter, ONOFF, 1, 'Higher notes open the filter by one third. With 2/3 on too, it follows the notes in full.', { ctl: 31, cc: 57 }],
  [0x7c, 'FLT_KEY23', 'key23', 'KEY TRACK 2/3', G.filter, ONOFF, 0, 'Higher notes open the filter by two thirds.', { ctl: 32, cc: 58 }],
  [0x82, 'FLT_CONTOUR', 'contour', 'CONTOUR', G.filter, 255, 128, 'How far the filter envelope moves the cutoff.', { ...KNOB, ctl: 35, cc: 59 }],
  [0x86, 'FLT_NORM', 'norm', 'NORM / INVERT', G.filter, names('INVERT', 'NORM'), 1, 'INVERT: the filter envelope closes the filter.', { ctl: 37, cc: 61 }],
  [0x70, 'FLT_ATTACK1', 'fa', 'ATTACK', G.fenv, 255, 0, 'Attack time of the filter envelope.', { ...KNOB, ctl: 26, cc: 47 }],
  [0x76, 'FLT_DECAY1', 'fd', 'DECAY', G.fenv, 255, 255, 'Decay time of the filter envelope.', { ...KNOB, ctl: 29, cc: 52 }],
  [0x7e, 'FLT_SUSTAIN1', 'fs', 'SUSTAIN', G.fenv, 255, 255, 'Sustain level of the filter envelope.', { ...KNOB, ctl: 33, cc: 53 }],
  [0x72, 'FLT_ATTACK2', 'aa', 'ATTACK', G.aenv, 255, 0, 'Attack time of the volume.', { ...KNOB, ctl: 27, cc: 73 }],
  [0x78, 'FLT_DECAY2', 'ad', 'DECAY', G.aenv, 255, 255, 'Decay time of the volume.', { ...KNOB, ctl: 30, cc: 75 }],
  [0x80, 'FLT_SUSTAIN2', 'as', 'SUSTAIN', G.aenv, 255, 255, 'Sustain level of the volume.', { ...KNOB, ctl: 34, cc: 56 }],
  [0x84, 'FLT_MTRIG', 'mtrig', 'MTRIG', G.trig, ONOFF, 1, 'ON: each new note starts the envelopes again, also while you hold another key.', { ctl: 36, cc: 60 }],
  [0x88, 'FLT_REL', 'rel', 'REL', G.trig, names('OFF', '1,2', '2'), 0, 'Which envelopes use DECAY as their release time. 1: filter. 2: volume.', { ctl: 38, cc: 62 }],
  [0x8a, 'FLT_GATE', 'gate', 'LFO / GATE', G.trig, names('GATE', 'LFO'), 0, 'What starts the envelopes: the notes (GATE) or the LFO.', { ctl: 39, cc: 63 }],
  [0x96, 'LFO_RATE', 'lfoRate', 'RATE', G.lfo, 255, 128, 'Speed of the LFO. With SYNC on L or LD, a part of the tempo.', { ...KNOB, ctl: 40, cc: 102 }],
  [0x9a, 'LFO_WAVE', 'lfoWave', 'WAVE', G.lfo, names(...LFO_WAVES), 1, 'The wave of the LFO. Sample & hold is the first position of the knob, random the last.', { ctl: 42, cc: 104 }],
  [0x98, 'LFO_OSC', 'lfoOsc', 'OSC', G.lfo, 255, 0, 'How far the LFO moves the pitch.', { ...KNOB, ctl: 41, cc: 103 }],
  [0x9c, 'LFO_FILTER', 'lfoFilter', 'FILTER', G.lfo, 255, 0, 'How far the LFO moves the cutoff.', { ...KNOB, ctl: 43, cc: 105 }],
  [0x9e, 'LFO_OSC_SEL', 'wheelOsc', 'MWHL OSC', G.lfo, names('OFF', 'H', 'F'), 0, 'How much of the LFO the modulation wheel sends to the pitch. H: half. F: full.', { ctl: 44, cc: 106 }],
  [0xa0, 'LFO_FLT', 'wheelFilter', 'MWHL FIL', G.lfo, names('OFF', 'H', 'F'), 0, 'How much of the LFO the modulation wheel sends to the cutoff. H: half. F: full.', { ctl: 45, cc: 107 }],
  [0xa2, 'LFO_MODE', 'lfoMode', 'MODE', G.lfo, names('FREE', 'KEY', '1X'), 0, 'KEY: a note starts the wave again. 1X: the wave plays once for each note.', { ctl: 46, cc: 108 }],
  [0xa4, 'LFO_SYNC', 'tempoSync', 'SYNC', G.lfo, names('Ø', 'L', 'D', 'LD'), 0, 'What follows the tempo. L: the LFO. D: the delay. LD: both.', { ctl: 47, cc: 109 }],
  [0xaa, 'DLY_TIME', 'delayTime', 'TIME', G.delay, 255, 40, 'Time of the delay. With SYNC on D or LD, a part of the tempo.', { ...KNOB, ctl: 48, cc: 82 }],
  [0xac, 'DLY_REGEN', 'delayRegen', 'REGEN', G.delay, 255, 0, 'How often the delay repeats.', { ...KNOB, ctl: 49, cc: 83 }],
  [0xae, 'DLY_AMOUNT', 'delay', 'AMOUNT', G.delay, 255, 0, 'Loudness of the delay. 0: dry.', { ...KNOB, ctl: 50, cc: 91 }],
  // not on the panel: the menu of the patch; the words are the texts on the display
  [0x00, 'COM_BENDRANGE', 'bend', 'bend range', G.play, 24, 2, 'Pitch bend in semitones.', { ...KNOB, cc: 87 }],
  [0x0a, 'COM_VOLUME', 'volume', 'Volume', G.play, 127, 127, 'Loudness of this patch against the others.', { ...KNOB, cc: 115 }],
  [0x02, 'COM_MOD_SENS', 'modVcf', 'mod to VCF', G.play, 127, 0, 'How far the modulation wheel opens the filter.', { ...KNOB, cc: 80 }],
  [0x04, 'COM_AFT_SENS1', 'afterWheel', 'After to WHL mix', G.play, 127, 0, 'How far channel pressure works as the modulation wheel (WHL MIX).', { ...KNOB, cc: 84 }],
  [0x06, 'COM_AFT_SENS2', 'afterVcf', 'After to VCF', G.play, 127, 0, 'How far channel pressure opens the filter.', { ...KNOB, cc: 85 }],
  [0x08, 'COM_DYNAMICS', 'dynamics', 'Contour dynamics', G.play, 127, 0, 'How far the velocity changes the effect of CONTOUR.', { ...KNOB, cc: 81 }],
  [0x0c, 'COM_PWM_RATE', 'pwmRate', 'LFO PWM rate', G.play, 127, 0, 'Speed of a second LFO, a triangle, that moves the pulse width of OSC 1 to 3.', { ...KNOB, cc: 116 }],
  [0x0e, 'COM_PWM_DEPTH', 'pwmDepth', 'LFO PWM depth', G.play, 127, 0, 'How far that LFO moves the pulse width. It has no effect on the other waves.', { ...KNOB, cc: 117 }],
  [0x22, 'COM_OCT', 'octave', 'OCT', G.keys, 3, 0, 'Moves the notes by octaves.', { ...KNOB, min: -3, format: plus, cc: 112 }],
  [0x24, 'COM_TRNS', 'transpose', 'TRANSPOSE', G.keys, 12, 0, 'Moves the notes by semitones while TRANSPOSE is on.', { ...KNOB, min: -12, format: plus, cc: 113 }],
  [0x26, 'COM_TRNS_SW', 'transposeOn', 'TRANSPOSE on', G.keys, ONOFF, 0, 'Switches TRANSPOSE on.', { cc: 114 }],
];
export const PATCH_SIZE = 240, NAME = 0xd0, NAME_LENGTH = 16; // two names of 16 characters, one MIDI byte each
/** The order of the unit's own backup files. */
export const FILE_ORDER = [...PATCH].sort((a, b) => a[0] - b[0]);
export const INIT = { wave1: 2, wave2: 2, mix1: 200, mix2: 150, fine2: 131, sync: 0, cutoff: 110, reso: 40, contour: 140, fd: 130, fs: 110, ad: 140, as: 210, rel: 1, norm: 1, mtrig: 1, lfoRate: 130 };

export const rows = (group, ...lists) => ({ group, rows: lists.map((x) => (Array.isArray(x) ? { label: '', keys: x } : x)) });
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'play', label: 'Playing' }];
export const sectionOf = (group) => ([G.play, G.keys].includes(group) ? 'play' : 'sound');
export const PATCH_LAYOUT = [
  rows(G.osc1, ['range1', 'wave1']), rows(G.osc2, ['range2', 'wave2', 'fine2']), rows(G.osc3, ['range3', 'wave3', 'fine3']), rows(G.osc, ['sync', 'kybd', 'xmodWheel', 'oscEnv']),
  rows(G.control, ['glide', 'glideType', 'whlMix']), rows(G.xmod, ['xmFilter', 'xmPitch', 'xmWidth']), rows(G.mixer, ['mix1', 'mix2', 'mix3'], ['feedback', 'noise']),
  rows(G.filter, ['cutoff', 'reso', 'contour'], ['key13', 'key23', 'norm']), rows(G.fenv, ['fa', 'fd', 'fs']), rows(G.aenv, ['aa', 'ad', 'as']), rows(G.trig, ['mtrig', 'rel', 'gate']),
  rows(G.lfo, ['lfoRate', 'lfoOsc', 'lfoFilter', 'lfoWave'], ['wheelOsc', 'wheelFilter', 'lfoMode', 'tempoSync']), rows(G.delay, ['delayTime', 'delayRegen', 'delay']),
  rows(G.play, ['volume', 'bend', 'dynamics', 'modVcf'], ['afterWheel', 'afterVcf', 'pwmRate', 'pwmDepth']), rows(G.keys, ['octave', 'transpose', 'transposeOn']),
];
export const PATCH_INFO = { [G.fenv]: { envelope: { keys: { attack: 'fa', decay: 'fd', sustain: 'fs' } } }, [G.aenv]: { envelope: { keys: { attack: 'aa', decay: 'ad', sustain: 'as' } } } };

// ------------------------------------------------------------------ the pattern: 144 bytes from 10 00 00 00
export const P = { play: 'Playing', steps: 'STEPS', prm: 'PRM of each step', patch: 'PATCH', clock: 'Clock and output' };
export const BANK_NAMES = ['A', 'B', 'C', 'USER', 'D']; // as bank select numbers them
/** What a step can move: the panel controls by number. */
export const CONTROLS = PATCH.filter((x) => x[8].ctl).sort((a, b) => a[8].ctl - b[8].ctl);
const WHERE = { [G.osc1]: 'OSC 1', [G.osc2]: 'OSC 2', [G.osc3]: 'OSC 3', [G.osc]: 'OSC', [G.fenv]: 'FILTER ENV', [G.aenv]: 'AMP ENV', [G.trig]: 'ENV' };
export const TARGETS = [[0, 'OFF'], ...CONTROLS.map((x) => [x[8].ctl, `${WHERE[x[4]] ?? x[4]} ${x[3]}`])];
const DEST = names('Internal', 'External', 'Both'), CLOCK = names('Internal', 'MIDI', 'USB', 'TrigIn'), TRIGGER = names('OFF', 'ON', 'TRANSPOSE');
const TEMPO = { ...KNOB, min: 400, format: (v) => (v / 10).toFixed(1) };
export const STEPS = 16;
/** [address, bytes, name in the backup files, key, label, group, highest value or texts, first value, help, more] */
export const PATTERN = [
  [0x00, 3, 'TEMPO', 'tempo', 'TEMPO', P.play, 3000, 1280, 'Beats per minute.', TEMPO],
  [0x05, 1, 'SCALE', 'scale', 'SCALE', P.play, names('1/16', '1/8', '1/4', '1/16T', '1/8T', '1/4T'), 0, 'The length of one step. T: triplet.'],
  [0x06, 1, 'LENGTH', 'length', 'STEP LENGTH', P.play, 15, 15, 'How many steps the pattern has.', from1],
  [0x07, 1, 'FIRST', 'first', 'FIRST', P.play, 15, 0, 'The first step that plays.', from1], [0x08, 1, 'LAST', 'last', 'LAST', P.play, 15, 15, 'The last step that plays.', from1],
  [0x09, 1, 'DIRECTION', 'direction', 'DIRECTION', P.play, names('Up', 'Down', 'UpDown', 'Random'), 0, 'The way through the steps.'],
  [0x0a, 1, 'SHUFFLE', 'shuffle', 'SHUFFLE', P.play, 50, 0, 'Moves every second step later (above 0) or earlier.', { ...KNOB, min: -50, format: plus }],
  [0x03, 1, 'BANK', 'bank', 'BANK', P.patch, { options: [[-1, 'MANUAL'], ...[0, 1, 2, 4, 3].map((v) => [v, BANK_NAMES[v]])] }, 0, 'The bank of the patch the pattern plays. MANUAL: the sound of the knobs as they stand.', { min: -1 }],
  [0x04, 1, 'PATCH', 'patch', 'Patch', P.patch, 127, 0, 'The patch the pattern plays. The unit selects it with the pattern.', { programs: true }],
  [0x0b, 1, 'DESTINATION', 'destination', 'Destination', P.clock, DEST, 0, 'Which sound the notes play: the SE-02 (Internal), the unit at its MIDI output (External) or both.'],
  [0x0c, 1, 'SYNC', 'clock', 'Sync', P.clock, CLOCK, 0, 'The clock of the pattern, while Sync on the System page is Ptn/Song.'],
  [0x0d, 1, 'KEY_TRIG', 'keyTrigger', 'Key trigger', P.clock, TRIGGER, 0, 'ON: a key starts the pattern. TRANSPOSE: it also moves the notes by the distance from the key C4.'],
];
/** A step, 8 bytes from 10h + 8 x step: [place, bytes, key, label, highest value or texts, first value, the lane's title, min, places from the value's number in backup files]. */
export const STEP = [
  [0, 1, 'on', 'NOTE on', ONOFF, 0, 'A step with a note.'], [1, 1, 'note', 'NOTE', 127, 60, 'The note. 60 is C4.'], [2, 1, 'gate', 'GATE', 101, 50, 'How long the note sounds, in percent of the step. TIE: into the next step.', 1], [3, 1, 'glide', 'GLIDE', ONOFF, 0, 'The pitch glides into this step.'],
  [4, 1, 'prmOn', 'PRM on', ONOFF, 0, 'The step moves the control named under "PRM of each step".'], [5, 1, 'prm', 'PRM', { options: TARGETS }, 0, 'The control the step moves.'], [6, 2, 'value', 'PRM value', 255, 0, 'The value the control gets.'],
];
export const PATTERN_SIZE = 144, STEP_AT = 0x10;
export const gateText = (v) => (v > 100 ? 'TIE' : `${v} %`);

// ------------------------------------------------------------------ the song: 144 bytes from 20 00 00 00
export const S = { song: 'Song', parts: 'Parts' };
export const SONG = [
  [0x00, 3, 'COM_TEMPO', 'tempo', 'Tempo', S.song, 3000, 1280, 'Beats per minute.', TEMPO], [0x06, 1, 'COM_LOOP', 'loop', 'Loop', S.song, ONOFF, 0, 'ON: the song starts again at its end.'],
  [0x03, 1, 'COM_DESTINATION', 'destination', 'Destination', S.song, DEST, 0, 'Which sound the notes play: the SE-02 (Internal), the unit at its MIDI output (External) or both.'],
  [0x04, 1, 'COM_SYNC', 'clock', 'Sync', S.song, CLOCK, 0, 'The clock of the song, while Sync on the System page is Ptn/Song.'], [0x05, 1, 'COM_KEY_TRIG', 'keyTrigger', 'Key trigger', S.song, TRIGGER, 0, 'ON: a key starts the song. TRANSPOSE: it also moves the notes by the distance from the key C4.'],
];
export const SONG_SIZE = 144, PARTS = 16, PART_AT = 0x10;
/** The bank of a part's patch: 0 MANUAL, 1-3 A-C, 4 USER, 5 D or no change (the unit answers 5 and 0 for both), 6 no change. */
export const PART_BANKS = [[6, 'no change'], [0, 'MANUAL'], [1, 'A'], [2, 'B'], [3, 'C'], [5, 'D'], [4, 'USER']];

// ------------------------------------------------------------------ the settings: 16 bytes from 00 00 00 00
const M = 'MIDI', U = 'Unit', CV = 'CV input', SENT = names('OFF', 'USB', 'MIDI', 'USB+MIDI');
/** [address, bytes, key, label, group, highest value or texts, first value, help, more]: the words are the texts on the display. */
export const SYSTEM = [
  [0x00, 1, 'midiCh', 'MIDI Ch', M, names('OFF', ...upTo(16).map((i) => String(i + 1)), 'OMNI'), 1, 'The channel for notes, controllers and program changes. OMNI: takes all channels.'],
  [0x01, 1, 'sendCc', 'Send CC', M, SENT, 0, 'Where the unit sends its knobs and switches. With USB or MIDI on, the Patch page follows the panel.'],
  [0x02, 1, 'sendPc', 'Send PC', M, SENT, 0, 'Where the unit sends the number of a patch you select.'], [0x03, 1, 'thru', 'MIDI thru', M, ONOFF, 1, 'ON: the unit sends on what its MIDI input receives.'],
  [0x05, 1, 'sync', 'Sync', M, names('Ptn/Song', 'Internal', 'MIDI', 'USB', 'TrigIn'), 0, 'The clock for all patterns and songs. Ptn/Song: each pattern and song has its own.'], [0x06, 1, 'keyTrigger', 'MIDI Key trigger', M, ONOFF, 0, 'ON: Key trigger of the patterns and songs also works from MIDI.'],
  [0x04, 1, 'chain', 'Chain', U, ONOFF, 0, 'For two or more SE-02 in a chain: the unit sends its patch and its changes to the next one.'],
  [0x07, 1, 'autoOff', 'Auto off', U, names('OFF', '30min', '240min'), 2, 'The unit switches itself off after this time without use, but not while its USB is connected.'], [0x08, 1, 'saver', 'Saver time', U, names('OFF', '1min', '3min', '10min'), 0, 'The time without use until the lights play a demo.'],
  [0x0a, 2, 'cvTune', 'CV fine tune', CV, 127, 0, 'Tuning of the notes from the CV input.', { ...KNOB, min: -128, format: plus }], [0x0c, 2, 'cvFollow', 'CV Keyfollow', CV, 127, -38, 'How far the CV input moves the pitch: set it so that one volt is one octave.', { ...KNOB, min: -128, format: plus }],
];
export const SYSTEM_SIZE = 16;
