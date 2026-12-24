// Boss GT-8 guitar effects processor: its parameters as OS 1.03 shows and takes them (docs/devices/boss-gt8.md). What it shares with
// the GT-3 and GT-6 is in boss-gt-kit-params.js; how a row is written, too.

import * as K from './boss-gt-kit-params.js';

const { list, ONOFF, num, level, level120, tone, gain, RATE, HALF_MS, range } = K;
/** Settings one after the other, of one byte each, with the same values: rows from place x on. */
const run = (x, labels, values, more) => labels.map((t, i) => [x + i, t, values, more]);
const is = (key, ...v) => (g) => v.includes(g(key)), numbered = (t, n) => range(n, 1).map((i) => `${t}${i}`);
const DOUBLE = num(0, 100, { step: 2 }), LOW_CUT = list('Flat', '55Hz', ...K.LOW_CUT.map(([, t]) => t).slice(1)), MID = list('20.0Hz', '25.0Hz', '31.5Hz', '40.0Hz', '50.0Hz', '63.0Hz', '80.0Hz', ...K.FREQ.map(([, t]) => t));
/** Off, then the rates: the phaser's steps. */
const STEP_RATE = { min: 0, max: RATE.max + 1, note: (v) => (v ? RATE.note(v - 1) : null), plainMax: RATE.plainMax + 1, format: (v) => (v ? RATE.format(v - 1) : 'Off'), parse: (t) => { if (/off/i.test(t)) return 0; const v = RATE.parse(t); return v === undefined ? undefined : v + 1; } };
const equalizer = (x, more = {}) => [[x, 'Low Cut', LOW_CUT, more], [x + 1, 'Low EQ', gain, more], ...['Lo-Mid', 'Hi-Mid'].flatMap((t, i) => [[x + 2 + 3 * i, `${t} f`, MID, more], [x + 3 + 3 * i, `${t} Q`, K.Q, more], [x + 4 + 3 * i, `${t} EQ`, gain, more]]), [x + 8, 'High EQ', gain, more], [x + 9, 'High Cut', K.HIGH_CUT, more], [x + 10, 'Level', gain, more]];

// ------------------------------------------------------------------ the two FX: the same 22 kinds in both, 11 more in FX-2
const FX_KINDS = [['ACS', 'Advanced Compressor'], ['LM', 'Limiter'], ['TW', 'T.Wah'], ['AW', 'Auto Wah'], ['TM', 'Tone Modify'], ['GS', 'Guitar Simulator'], ['TR', 'Tremolo'], ['PH', 'Phaser'], ['FL', 'Flanger'], ['PAN', 'Pan'], ['VB', 'Vibrato'], ['UV', 'Uni-V'], ['RM', 'Ring Modulator'], ['SG', 'Slow Gear'], ['DF', 'Defretter'], ['STR', 'Sitar Simulator'], ['FB', 'Feedbacker'], ['AFB', 'Anti-Feedback'], ['HU', 'Humanizer'], ['SL', 'Slicer'], ['WSY', 'Wave Synth'], ['SEQ', 'Sub Equalizer'],
  ['HR', 'Harmonist'], ['PS', 'Pitch Shifter'], ['PB', 'Pedal Bend'], ['OC', 'Octave'], ['RT', 'Rotary'], ['2CE', '2x2 Chorus'], ['AR', 'Auto Riff'], ['SYN', 'Guitar Synth'], ['AC', 'Acoustic Processor'], ['SH', 'Sound Hold'], ['SDD', 'Short Delay']];
const SHARED = 22, POLARITY = list('Down', 'Up'), FILTER = list('LPF', 'BPF');
/** The settings of the 22 shared kinds, from place x (the switch) of effect e on. */
const shared = (x, e) => [
  ...[['Type', list('BOSS Comp', 'Hi-BAND', 'Light', 'D-Comp', 'ORANGE', 'Fat', 'Mild', 'Stereo Comp')], ['Sustain', level], ['Attack', level], ['Tone', tone], ['Level', level]].map(([t, v], i) => [x + 3 + i, t, v, { tag: 'ACS' }]),
  ...[['Type', list('BOSS Limitr', 'Rack 160D', 'Vtg Rack U')], ['Attack', level], ['Threshold', level], ['Ratio', list(...['1', '1.2', '1.4', '1.6', '1.8', '2', '2.3', '2.6', '3', '3.5', '4', '5', '6', '8', '10', '12', '20', '∞'].map((t) => `${t}:1`))], ['Release', level], ['Level', level]].map(([t, v], i) => [x + 8 + i, t, v, { tag: 'LM' }]),
  [x + 14, 'Mode', FILTER, { tag: 'TW' }], [x + 15, 'Polarity', POLARITY, { tag: 'TW', help: 'The way the filter moves when a string is picked' }], ...run(x + 16, ['Sens', 'Frequency', 'Peak', 'Direct Level', 'Level'], level, { tag: 'TW' }),
  [x + 21, 'Mode', FILTER, { tag: 'AW' }], ...run(x + 22, ['Frequency', 'Peak'], level, { tag: 'AW' }), [x + 24, 'Rate', RATE, { tag: 'AW' }], ...run(x + 25, ['Depth', 'Direct Level', 'Level'], level, { tag: 'AW' }),
  [x + 28, 'Type', list('Fat', 'Presence', 'Mild', 'Tight', 'Enhance', 'Resonator1', 'Resonator2', 'Resonator3'), { tag: 'TM', relayout: true }], ...run(x + 29, ['Low', 'High'], tone, { tag: 'TM' }), [x + 31, 'Resonance', level, { tag: 'TM', when: is(`${e}_tm_type`, 5, 6, 7) }], [x + 32, 'Level', level, { tag: 'TM' }],
  [x + 33, 'Type', list("'S'→'H'", "'H'→'S'", "'H'→'HF'", "'S'→ Hollow", "'H'→ Hollow", "'S'→ AC", "'H'→ AC", "'P'→ AC"), { tag: 'GS', relayout: true, help: 'S: single coil, H: humbucker, HF: both halves of a humbucker in phase, AC: acoustic, P: piezo' }], ...run(x + 34, ['Low', 'High'], tone, { tag: 'GS' }), [x + 36, 'Body', level, { tag: 'GS', when: is(`${e}_gs_type`, 3, 4, 5, 6, 7) }], [x + 37, 'Level', level, { tag: 'GS' }],
  [x + 38, 'Wave Shape', level, { tag: 'TR' }], [x + 39, 'Rate', RATE, { tag: 'TR' }], [x + 40, 'Depth', level, { tag: 'TR' }],
  [x + 41, 'Type', list('4 Stage', '8 Stage', '12 Stage', 'Bi-Phase'), { tag: 'PH' }], [x + 42, 'Rate', RATE, { tag: 'PH' }], ...run(x + 43, ['Depth', 'Manual', 'Resonance'], level, { tag: 'PH' }), [x + 46, 'Step Rate', STEP_RATE, { tag: 'PH' }], ...run(x + 47, ['Effect Level', 'Direct Level'], level, { tag: 'PH' }),
  [x + 49, 'Rate', RATE, { tag: 'FL' }], ...run(x + 50, ['Depth', 'Manual', 'Resonance', 'Separation'], level, { tag: 'FL' }), [x + 54, 'Low Cut', LOW_CUT, { tag: 'FL' }], ...run(x + 55, ['Effect Level', 'Direct Level'], level, { tag: 'FL' }),
  [x + 57, 'Wave Shape', level, { tag: 'PAN' }], [x + 58, 'Rate', RATE, { tag: 'PAN' }], [x + 59, 'Depth', level, { tag: 'PAN' }],
  [x + 60, 'Rate', RATE, { tag: 'VB' }], [x + 61, 'Depth', level, { tag: 'VB' }], [x + 62, 'Trigger', ONOFF, { tag: 'VB', help: 'On: the vibrato starts' }], [x + 63, 'Rise Time', level, { tag: 'VB' }], [x + 64, 'Rate', RATE, { tag: 'UV' }], ...run(x + 65, ['Depth', 'Level'], level, { tag: 'UV' }),
  [x + 67, 'Mode', list('Normal', 'Intelligent'), { tag: 'RM', help: 'Intelligent: follows the note played' }], ...run(x + 68, ['Frequency', 'Effect Level', 'Direct Level'], level, { tag: 'RM' }), ...run(x + 71, ['Sens', 'Rise Time'], level, { tag: 'SG' }),
  [x + 73, 'Tone', tone, { tag: 'DF' }], ...run(x + 74, ['Sens', 'Attack', 'Depth', 'Resonance', 'Effect Level', 'Direct Level'], level, { tag: 'DF' }), [x + 80, 'Tone', tone, { tag: 'STR' }], ...run(x + 81, ['Sens', 'Depth', 'Resonance', 'Buzz', 'Effect Level', 'Direct Level'], level, { tag: 'STR' }),
  [x + 87, 'Mode', list('OSC', 'Natural'), { tag: 'FB', relayout: true, help: 'OSC: the unit makes the feedback tone. Natural: it helps the guitar to feed back' }], ...[['Rise Time'], ['Rise Time, octave', 'Of the feedback an octave up'], ['F.B.Level'], ['F.B.Level, octave'], ['Vib Rate', '', RATE], ['Vib Depth']].map(([t, help, v = level], i) => [x + 88 + i, t, v, { tag: 'FB', ...(help ? { help } : {}), ...(i === 2 ? {} : { when: is(`${e}_fb_mode`, 0) }) }]),
  ...run(x + 94, range(3, 1).flatMap((n) => [`Freq ${n}`, `Depth ${n}`]), level, { tag: 'AFB', help: 'Freq: where feedback is held down. Depth: by how much' }),
  [x + 100, 'Mode', list('Picking', 'Auto', 'Random'), { tag: 'HU', relayout: true, help: 'Picking: each note starts the vowels. Auto: they change by themselves' }], ...run(x + 101, ['Vowel 1', 'Vowel 2'], list('a', 'e', 'i', 'o', 'u'), { tag: 'HU', when: is(`${e}_hu_mode`, 0, 1) }), [x + 103, 'Sens', level, { tag: 'HU', when: is(`${e}_hu_mode`, 0) }], [x + 104, 'Rate', RATE, { tag: 'HU' }], [x + 105, 'Depth', level, { tag: 'HU' }], [x + 106, 'Manual', level, { tag: 'HU', when: is(`${e}_hu_mode`, 1), help: 'Where one vowel turns into the other' }], [x + 107, 'Level', level, { tag: 'HU' }],
  [x + 108, 'Pattern', list(...numbered('P', 20)), { tag: 'SL' }], [x + 109, 'Rate', RATE, { tag: 'SL' }], [x + 110, 'Trigger Sens', level, { tag: 'SL' }],
  [x + 111, 'Wave', list('Saw', 'Square'), { tag: 'WSY' }], ...run(x + 112, ['Cutoff Freq', 'Resonance', 'FLT.Sens', 'FLT.Decay', 'FLT.Depth', 'Synth Level', 'Direct Level'], level, { tag: 'WSY' }), ...equalizer(x + 119, { tag: 'SEQ' }),
];
const HARMONY = K.HARMONY.map(([v, t]) => [v, t === 'Tonic' ? 'Unison' : t]), VOICES = list('1-Voice', '2-Mono', '2-Stereo'), PRE_DELAY = K.msOrNote(300, 7), wave = (...v) => is('fx2_syn_wave', ...v);
const PLACE = (tag, n) => ({ tag, group: `${tag === 'HR' ? 'Harmonist' : 'Pitch Shifter'}, voice ${n}`, ...(n > 1 ? { when: (g) => g(`fx2_${tag.toLowerCase()}_voice`) > 0 } : {}) });
const harm = (x, n) => [[x, `HR${n} Harm`, HARMONY, { ...PLACE('HR', n), help: 'In the key below. Scale1 to Scale29 are on the System page' }], [x + 1, `HR${n} PreDly`, PRE_DELAY, PLACE('HR', n)]];
const shift = (x, n) => [[x, `PS${n} Mode`, list('Fast', 'Medium', 'Slow', 'Mono'), { ...PLACE('PS', n), help: 'Fast to Slow: for chords. Mono: for single notes' }], [x + 1, `PS${n} Pitch`, K.PITCH, { ...PLACE('PS', n), help: 'Semitones' }], [x + 2, `PS${n} Fine`, K.FINE, PLACE('PS', n)], [x + 3, `PS${n} PreDly`, PRE_DELAY, PLACE('PS', n)]];
const X = 0x900, FX2 = [
  ...shared(X, 'fx2'),
  [X + 130, 'Voice', VOICES, { tag: 'HR', relayout: true }], ...harm(X + 131, 1), ...run(X + 134, ['HR1 Feedback', 'HR1 Level'], level, PLACE('HR', 1)), ...harm(X + 136, 2), [X + 139, 'HR2 Level', level, PLACE('HR', 2)], [X + 140, 'Key', K.KEYS, { tag: 'HR' }], [X + 141, 'Direct Level', level, { tag: 'HR' }],
  [X + 142, 'Voice', VOICES, { tag: 'PS', relayout: true }], ...shift(X + 143, 1), ...run(X + 148, ['PS1 Feedback', 'PS1 Level'], level, PLACE('PS', 1)), ...shift(X + 150, 2), [X + 155, 'PS2 Level', level, PLACE('PS', 2)], [X + 156, 'Direct Level', level, { tag: 'PS' }],
  [X + 157, 'Pitch Min', K.PITCH, { tag: 'PB', key: 'fx2_pb_low', help: 'Semitones, with the pedal up' }], [X + 158, 'Pitch Max', K.PITCH, { tag: 'PB', key: 'fx2_pb_high', help: 'Semitones, with the pedal down' }], ...run(X + 159, ['Pdl Position', 'Effect Level', 'Direct Level'], level, { tag: 'PB' }),
  [X + 162, 'Range', list(...numbered('Range ', 4)), { tag: 'OC', help: 'The notes that the octave below is added to' }], ...run(X + 163, ['Octave Level', 'Direct Level'], level, { tag: 'OC' }),
  [X + 165, 'Speed Sel', list('Slow', 'Fast'), { tag: 'RT' }], ...run(X + 166, ['Rate(Slow)', 'Rate(Fast)'], RATE, { tag: 'RT' }), ...run(X + 168, ['Rise Time', 'Fall Time', 'Depth'], level, { tag: 'RT' }),
  [X + 171, 'Xover f', K.FREQ.slice(0, 17), { tag: '2CE', help: 'Below it the Lo chorus works, above it the Hi chorus' }], ...['Lo', 'Hi'].flatMap((t, i) => [[X + 172 + 4 * i, `${t} Rate`, RATE, { tag: '2CE' }], [X + 173 + 4 * i, `${t} Depth`, level, { tag: '2CE' }], [X + 174 + 4 * i, `${t} PreDly`, HALF_MS, { tag: '2CE' }], [X + 175 + 4 * i, `${t} Level`, level, { tag: '2CE' }]]),
  [X + 180, 'Phrase', list(...numbered('Preset', 30), ...numbered('User', 10)), { tag: 'AR', relayout: true, help: 'User1 to User10 are on the Phrases page' }], [X + 181, 'Loop', ONOFF, { tag: 'AR' }], [X + 182, 'Tempo', RATE, { tag: 'AR' }], [X + 183, 'Sens', level, { tag: 'AR' }], [X + 184, 'Key', K.KEYS, { tag: 'AR', when: (g) => g('fx2_ar_phrase') < 30 }], [X + 185, 'Attack', level, { tag: 'AR' }], [X + 186, 'Hold', ONOFF, { tag: 'AR' }], ...run(X + 187, ['Effect Level', 'Direct Level'], level, { tag: 'AR' }),
  [X + 189, 'Sens', level, { tag: 'SYN' }], [X + 190, 'Wave', list('Square', 'Saw', 'Brass', 'Bow'), { tag: 'SYN', relayout: true }], [X + 191, 'Chromatic', ONOFF, { tag: 'SYN', when: wave(0, 1), help: 'On: the pitch moves in semitones' }], [X + 192, 'Octave Shift', list('0', '-1', '-2'), { tag: 'SYN', when: wave(0, 1) }], ...run(X + 193, ['PWM Rate', 'PWM Depth'], level, { tag: 'SYN', when: wave(0) }),
  ...run(X + 195, ['Cutoff Freq', 'Resonance', 'FLT.Sens', 'FLT.Decay'], level, { tag: 'SYN' }), [X + 199, 'FLT.Depth', num(0, 100, { step: 2, add: -100, plus: true }), { tag: 'SYN' }], [X + 200, 'Attack', K.ATTACK, { tag: 'SYN', help: 'Decay: the sound fades however long the note is held' }], ...run(X + 201, ['Release', 'Velocity'], level, { tag: 'SYN' }), [X + 203, 'Hold', ONOFF, { tag: 'SYN', when: wave(0, 1) }], ...run(X + 204, ['Synth Level', 'Direct Level'], level, { tag: 'SYN' }),
  [X + 206, 'Type', list('Small', 'Medium', 'Bright', 'Power'), { tag: 'AC' }], ...run(X + 207, ['Bass', 'Middle'], tone, { tag: 'AC' }), [X + 209, 'Middle f', MID, { tag: 'AC' }], ...run(X + 210, ['Treble', 'Presence'], tone, { tag: 'AC' }), [X + 212, 'Level', level, { tag: 'AC' }],
  [X + 213, 'Hold', ONOFF, { tag: 'SH', help: 'On: the note played last goes on' }], [X + 214, 'Rise Time', level, { tag: 'SH' }], [X + 215, 'Effect Level', level120, { tag: 'SH' }], [X + 216, 'DlyTime', K.msOrNote(400, 7), { tag: 'SDD' }], [X + 218, 'Feedback', level, { tag: 'SDD' }], [X + 219, 'Effect Level', level120, { tag: 'SDD' }],
];

// ------------------------------------------------------------------ the preamp: two channels, in the patch and once more for all patches
const AMPS = ['JC-120', 'Warm Clean', 'Jazz Combo', 'Full Range', 'BrightClean', 'Clean TWIN', 'Pro Crunch', 'Tweed', 'Warm Crunch', 'Crunch', 'Blues', 'Wild Crunch', 'StackCrunch', 'VO Drive', 'VO Lead', 'VO Clean', 'MATCH Drive', 'Fat MATCH', 'MATCH Lead', 'BG Lead', 'BG Drive', 'BG Rhythm', 'SmoothDrive', 'Mild Drive', 'MS1959(I)', 'MS1959(Ⅱ)', 'MS1959(I+Ⅱ)', 'MS HiGain', 'Power Stack', 'R-FIER Cln', 'R-FIER Raw', 'R-FIER Vnt1', 'R-FIER Mdn1', 'R-FIER Vnt2', 'R-FIER Mdn2', 'T-Amp Clean', 'T-AmpCrunch', 'T-Amp Lead', 'Edge Lead', 'SLDN', 'Drive Stack', 'Lead Stack', 'Heavy Lead', '5150 Drive', 'Metal Stack', 'Metal Lead', 'Custom1', 'Custom2', 'Custom3'];
const CUSTOM = 'The custom types are set up on the System page', BRIGHT = [0, 1, 2, 5, 6, 7, 8, 9, 10, 12, 19, 20, 21, 46, 47, 48], MODES = list('Single', 'D-Mono', 'D-L/R', 'Dynamic');
/** Settings of both channels; of one channel. */
const COMMON = [['mode', 'Ch.Mode', MODES, { relayout: true, help: 'Single: the channel selected. D-Mono: both mixed. D-L/R: A left, B right. Dynamic: how hard you play selects the channel' }], ['select', 'Ch.Select', list('Ch A', 'Ch B')], ['sens', 'Dynamic Sens', level], ['delay', 'Ch.DlyTime', K.ms(50), { help: 'Channel B is later by this' }]];
const CHANNEL = [['type', 'Type', list(...AMPS), { relayout: true, help: CUSTOM }], ['gain', 'Gain', level120], ...['Bass', 'Middle', 'Treble', 'Presence', 'Level'].map((t) => [t.toLowerCase(), t, level]), ['bright', 'Bright', ONOFF], ['gain_sw', 'Gain SW', list('Low', 'Middle', 'High')], ['solo_sw', 'Solo SW', ONOFF, { relayout: true }], ['solo_level', 'Solo Level', level], ['sp_type', 'SP Type', list('Off', 'Original', '1x8"', '1x10"', '1x12"', '2x12"', '4x10"', '4x12"', '8x12"', 'Custom1', 'Custom2'), { help: CUSTOM }],
  ['mic_type', 'Mic Type', list('DYN57', 'DYN421', 'CND451', 'CND87', 'FLAT')], ['mic_dis', 'Mic Dis.', list('Off Mic', 'On Mic'), { help: 'Off: away from the speaker. On: close to it' }], ['mic_pos', 'Mic Pos.', list('Center', ...range(10, 1).map(String)), { help: 'How far the microphone is from the middle of the speaker, in cm' }], ['mic_level', 'Mic Level', level], ['direct_level', 'Direct Level', level]];
/** The condition for a setting to do something, for the preamp whose keys begin with `k`. */
const works = (k, c, key) => ({ sens: is(`${k}_mode`, 3), delay: is(`${k}_mode`, 1, 2), bright: is(`${k}_${c}_type`, ...BRIGHT) }[key]);
const COMMON_PLACE = [2, 3, 4, 5], CHANNELS_AT = [['a', 6], ['b', 23]];
const PREAMP = [
  ...COMMON.map(([key, t, v, more], i) => [0x700 + COMMON_PLACE[i], t, v, { ...more, key: `pre_${key}`, when: works('pre', '', key) }]),
  ...CHANNELS_AT.flatMap(([c, x]) => CHANNEL.map(([key, t, v, more], i) => [0x700 + x + i, t, v, { ...more, key: `pre_${c}_${key}`, group: `Preamp, channel ${c.toUpperCase()}`, targetLabel: `Ch ${c.toUpperCase()} ${t}`, when: works('pre', c, key) }])),
];

const E = (key, name, label, section, on, rows, more = {}) => ({ key, name, label, section, on, rows, tag: name, ...more });
const ODS = ['Booster', 'Blues OD', 'Crunch', 'Natural OD', 'Turbo OD', 'Fat OD', 'OD-1', 'T-Scream', 'Warm OD', 'Distortion', 'Mild DS', 'Drive DS', 'RAT', 'GUV DS', 'DST+', 'Solid DS', 'Mid DS', 'Stack', 'Modern DS', 'Power DS', 'R-MAN', 'Metal Zone', 'Heavy Metal', 'Lead', 'Loud', 'Sharp', 'Mechanical', "'60s FUZZ", 'Oct FUZZ', 'MUFF FUZZ', 'Custom1', 'Custom2', 'Custom3'];
const dual = is('dd_type', 3, 4, 5), delay = (...v) => ({ when: is('dd_type', ...v) }), one = { when: (g) => !dual(g) && g('dd_type') !== 11 }, not2 = { when: (g) => !dual(g) }, WARP = delay(9), TIME = K.msOrNote(900, 13);
const line = (x, n) => [[x, `D${n}:Time`, TIME, delay(3, 4, 5)], [x + 2, `D${n}:Feedback`, level, delay(3, 4, 5)], [x + 3, `D${n}:HiCut`, K.HIGH_CUT, delay(3, 4, 5)], [x + 4, `D${n}:Level`, level120, delay(3, 4, 5)]];
const EFFECTS = [
  E('fx1', 'FX1', 'FX-1', 'fx1', 0x000, shared(0, 'fx1'), { kindAt: 0x002, kinds: FX_KINDS.slice(0, SHARED), prefixed: true }),
  E('cs', 'CS', 'Compressor / Limiter', 'drive', 0x200, [[0x202, 'Type', list('Compressor', 'Limiter'), { relayout: true }], ...run(0x203, ['Sustain', 'Attack'], level, { when: is('cs_type', 0) }), ...run(0x205, ['Threshold', 'Release'], level, { when: is('cs_type', 1) }), [0x207, 'Tone', tone], [0x208, 'Level', level]]),
  E('wah', 'WAH', 'Wah', 'drive', 0x300, [[0x302, 'Type', list('CRY WAH', 'VO WAH', 'Fat WAH', 'Light WAH', '7String WAH', 'Reso WAH', 'Custom1', 'Custom2', 'Custom3'), { help: CUSTOM }], [0x303, 'Pdl Position', level], [0x304, 'Level', level]]),
  E('lp', 'LP', 'Loop', 'drive', 0x400, [[0x402, 'Mode', list('Normal', 'Direct Mix', 'Branch Out'), { help: 'What the SEND and RETURN jacks do. Branch Out: the signal also goes to SEND' }], [0x403, 'Send Level', DOUBLE], [0x404, 'Return Level', DOUBLE]]),
  E('od', 'OD', 'Overdrive / Distortion', 'drive', 0x600, [[0x602, 'Type', list(...ODS), { help: CUSTOM }], [0x603, 'Drive', level120], [0x604, 'Bottom', tone], [0x605, 'Tone', tone], [0x606, 'Effect Level', level], [0x607, 'Direct Level', level]]),
  E('pre', 'PRE', 'Preamp / Speaker', 'preamp', 0x700, PREAMP),
  E('eq', 'EQ', 'Equalizer', 'drive', 0x800, equalizer(0x802)),
  E('fx2', 'FX2', 'FX-2', 'fx2', 0x900, FX2, { kindAt: 0x902, kinds: FX_KINDS, prefixed: true }),
  E('dd', 'DD', 'Delay', 'space', 0xb00, [[0xb02, 'Type', list('Single', 'Pan', 'Stereo', 'Dual-S', 'Dual-P', 'Dual-L/R', 'Reverse', 'Analog', 'Tape', 'Warp', 'Modulate', 'Hold'), { relayout: true, help: 'Dual-S: two delays in series. Dual-P: side by side. Dual-L/R: one on each side' }], [0xb03, 'DlyTime', K.msOrNote(1800, 13), one], [0xb05, 'Tap Time', num(0, 100, { unit: '%' }), delay(1)], [0xb06, 'Feedback', level, one], [0xb07, 'High Cut', K.HIGH_CUT, not2], ...line(0xb08, 1), ...line(0xb0d, 2),
    ...run(0xb12, ['Mod.Rate', 'Mod.Depth'], level, delay(10)), [0xb14, 'Warp SW', ONOFF, WARP], ...run(0xb15, ['Rise Time', 'F.B. Depth', 'Level Depth'], level, WARP), [0xb18, 'Effect Level', level120, not2], [0xb19, 'Direct Level', level]]),
  E('ce', 'CE', 'Chorus', 'space', 0xc00, [[0xc02, 'Mode', list('Mono', 'Stereo1', 'Stereo2')], [0xc03, 'Rate', RATE], [0xc04, 'Depth', level], [0xc05, 'Pre Delay', HALF_MS], [0xc06, 'Low Cut', LOW_CUT], [0xc07, 'High Cut', K.HIGH_CUT], [0xc08, 'Effect Level', level]]),
  E('rv', 'RV', 'Reverb', 'space', 0xd00, [[0xd02, 'Type', list('Ambience', 'Room', 'Hall 1', 'Hall 2', 'Plate', 'Spring', 'Modulate')], [0xd03, 'Rev Time', K.SECONDS], [0xd04, 'Pre Delay', K.ms(100)], [0xd05, 'Low Cut', LOW_CUT], [0xd06, 'High Cut', K.HIGH_CUT], [0xd07, 'Density', num(0, 10)], ...run(0xd08, ['Effect Level', 'Direct Level'], level)]),
  E('ns', 'NS', 'Noise Suppressor', 'drive', 0xe00, [...run(0xe01, ['Threshold', 'Release'], level), [0xe03, 'Detect', list('Input', 'NS Input', 'FV Out'), { help: 'The signal whose level opens it' }]]),
  E('fv', 'FV', 'Foot Volume', 'patch', null, [[0xe07, 'Level', level, { group: 'Levels', label: 'Foot Volume', targetLabel: 'Level', help: 'Level of the foot volume (FV in the chain). The EXP pedal moves it, see Pedals, assigns' }], [0xe08, 'Vol.Curve', list('Slow1', 'Slow2', 'Normal', 'Fast'), { group: 'Levels', label: 'Vol.Curve', help: 'How the foot volume rises with the pedal' }]]),
  E('dgt', 'DGT', 'Digital Out', 'patch', null, []),
];
const both = (o) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => [[`fx1_${k}`, v], [`fx2_${k}`, v]]));
const channels = (o) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => [[`a_${k}`, v], [`b_${k}`, v]])), AMP = channels({ gain: 50, bass: 50, middle: 50, treble: 50, presence: 30, level: 50, gain_sw: 1, solo_level: 60, sp_type: 1, mic_dis: 1, mic_level: 100, direct_level: 0 });
const START = {
  ...both({
    acs_sustain: 50, acs_attack: 50, acs_level: 50, lm_attack: 20, lm_threshold: 50, lm_ratio: 10, lm_release: 30, lm_level: 50, tw_mode: 1, tw_polarity: 1, tw_sens: 50, tw_frequency: 30, tw_peak: 50, tw_direct_level: 0, tw_level: 50, aw_mode: 1, aw_frequency: 30, aw_peak: 50, aw_rate: 50, aw_depth: 50, aw_direct_level: 0, aw_level: 50, tm_resonance: 50, tm_level: 50, gs_body: 50, gs_level: 50,
    tr_wave_shape: 50, tr_rate: 70, tr_depth: 60, ph_rate: 30, ph_depth: 50, ph_manual: 60, ph_resonance: 40, ph_direct_level: 0, fl_rate: 30, fl_depth: 50, fl_manual: 60, fl_resonance: 50, fl_direct_level: 0, pan_wave_shape: 50, pan_rate: 60, pan_depth: 60, vb_rate: 60, vb_depth: 30, vb_rise_time: 30, uv_rate: 60, uv_depth: 60, rm_frequency: 50, rm_direct_level: 0, sg_sens: 50, sg_rise_time: 30,
    df_sens: 50, df_attack: 50, df_depth: 50, df_resonance: 50, df_direct_level: 0, str_sens: 50, str_depth: 50, str_resonance: 40, str_buzz: 40, str_direct_level: 0, fb_rise_time: 50, fb_rise_time_octave: 50, fb_f_b_level: 30, fb_f_b_level_octave: 0, fb_vib_rate: 60, afb_freq_1: 25, afb_freq_2: 50, afb_freq_3: 75, hu_vowel_2: 2, hu_sens: 50, hu_rate: 50, hu_depth: 100, hu_manual: 50, sl_rate: 50, sl_trigger_sens: 50,
    wsy_cutoff_freq: 40, wsy_resonance: 30, wsy_flt_sens: 40, wsy_flt_decay: 50, wsy_flt_depth: 50, wsy_synth_level: 50, wsy_direct_level: 0, seq_lo_mid_f: 14, seq_lo_mid_q: 1, seq_hi_mid_f: 23, seq_hi_mid_q: 1, seq_high_cut: 9,
  }),
  ...Object.fromEntries(Object.entries({
    hr_hr1_harm: 16, hr_hr2_harm: 18, ps_ps1_mode: 1, ps_ps1_pitch: 24, ps_ps2_mode: 1, ps_ps2_pitch: 24, pb_low: 24, pb_high: 36, pb_direct_level: 0, oc_octave_level: 50, oc_direct_level: 50, rt_speed_sel: 1, rt_rate_slow: 25, rt_rate_fast: 80, rt_rise_time: 50, rt_fall_time: 50, rt_depth: 50, '2ce_xover_f': 9, '2ce_lo_rate': 30, '2ce_lo_depth': 50, '2ce_lo_predly': 8, '2ce_hi_rate': 40, '2ce_hi_depth': 50, '2ce_hi_predly': 8,
    ar_loop: 1, ar_tempo: 50, ar_sens: 50, ar_attack: 50, ar_direct_level: 0, syn_sens: 50, syn_wave: 1, syn_pwm_rate: 50, syn_pwm_depth: 50, syn_cutoff_freq: 50, syn_resonance: 20, syn_flt_sens: 30, syn_flt_decay: 50, syn_flt_depth: 50, syn_attack: 1, syn_release: 20, syn_synth_level: 50, syn_direct_level: 0, ac_type: 1, ac_middle_f: 16, ac_level: 50, sh_rise_time: 50, sh_effect_level: 60, sdd_dlytime: 200, sdd_feedback: 20, sdd_effect_level: 60,
  }).map(([k, v]) => [`fx2_${k}`, v])),
  cs_sustain: 50, cs_attack: 50, cs_threshold: 50, cs_release: 30, cs_level: 50, wah_pdl_position: 50, lp_send_level: 50, lp_return_level: 50, od_drive: 50, od_effect_level: 50, od_direct_level: 0, pre_sens: 50, ...Object.fromEntries(Object.entries(AMP).map(([k, v]) => [`pre_${k}`, v])), eq_lo_mid_f: 14, eq_lo_mid_q: 1, eq_hi_mid_f: 23, eq_hi_mid_q: 1, eq_high_cut: 9,
  dd_dlytime: 400, dd_tap_time: 50, dd_feedback: 30, dd_high_cut: 9, dd_d1_time: 200, dd_d1_feedback: 20, dd_d1_hicut: 9, dd_d1_level: 40, dd_d2_time: 400, dd_d2_feedback: 20, dd_d2_hicut: 9, dd_d2_level: 40, dd_mod_rate: 40, dd_mod_depth: 50, dd_rise_time: 40, dd_f_b_depth: 50, dd_level_depth: 50, dd_effect_level: 40, ce_mode: 1, ce_rate: 40, ce_depth: 50, ce_pre_delay: 8, ce_high_cut: 9, rv_type: 4, rv_rev_time: 24, rv_pre_delay: 10, rv_low_cut: 2, rv_high_cut: 6, rv_density: 8, rv_effect_level: 25, ns_threshold: 40, ns_release: 40,
  mst_patch_level: 50, mst_master_bpm: 80, fv_vol_curve: 2, exp_on: 1, exp_high: 100, ctl_on: 1, ctl_does: 1, sw_on: 1, sw_does: 4, input_sens: 50,
};
/** What the CTL pedal and the EXP pedal's switch can do, by number; the unit's own functions among the targets are the last 16. */
const SWITCHES = ['Preamp Ch A/B', 'Solo On/Off', 'FX-1 On/Off', 'Comp On/Off', 'Wah On/Off', 'Loop On/Off', 'OD/DS On/Off', 'Preamp On/Off', 'EQ On/Off', 'FX-2 On/Off', 'Delay On/Off', 'Chorus On/Off', 'Reverb On/Off', 'Amp Ctl On/Off'];
const UNIT = ['MANUAL On/Off', 'TUNER On/Off', 'Master BPM(Tap)', 'Delay Time(Tap)', 'MIDI Start/Stop', 'MMC Play/Stop', 'Patch Level Inc1', 'Patch Level Inc2', 'Patch Level Dec1', 'Patch Level Dec2', 'Hold Delay Stop', 'Solo A&B On/Off', 'Patch Num. Inc', 'Patch Num. Dec', 'Patch Bank Inc', 'Patch Bank Dec'];
const FUNCTIONS = [...SWITCHES, ...UNIT], pedal = (key, label) => ({ key, tag: key.toUpperCase(), label, section: 'control' });
const SIZES = [[0, 130], [2, 9], [3, 5], [4, 5], [6, 8], [7, 40], [8, 13], [9, 220], [11, 26], [12, 9], [13, 10], [14, 9], [15, 1], [17, 14], [18, 16], [19, 2], [20, 2], [21, 3], ...range(8, 22).map((b) => [b, 17]), [30, 1]];
export const P = K.gtPatch({
  model: [0x00, 0x00, 0x06], live: 13, sizes: SIZES, effects: EFFECTS, chain: 17, order: range(14), name: 18, start: START,
  recall: [...[0, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13], ...range(8, 22)].map((b) => b * 256 + 1),
  sections: [{ key: 'patch', label: 'Patch' }, { key: 'preamp', label: 'Preamp' }, { key: 'drive', label: 'Drive and tone' }, { key: 'fx1', label: 'FX-1' }, { key: 'fx2', label: 'FX-2' }, { key: 'space', label: 'Delay, reverb' }, { key: 'control', label: 'Pedals, assigns' }],
  levels: [[0xe04, 'Patch Level', DOUBLE], [0xe05, 'Master BPM', K.BPM, { help: 'The tempo for every rate and time that is set to a note length (BPM 1/4 ...)' }]],
  more: [
    [{ key: 'amp', tag: 'A.C', label: 'Levels', section: 'patch' }, [0xf00, 'Amp Control', ONOFF, { key: 'amp_on', help: 'Switches the channel of a guitar amp at the AMP CONTROL jack' }]],
    ...[['ctl', 'CTL PEDAL', 0x1300], ['sw', 'EXP SW', 0x1400]].flatMap(([k, t, x]) => [[x, 'On', ONOFF, { key: `${k}_on` }], [x + 1, 'Function', list(...FUNCTIONS), { key: `${k}_does`, help: 'What the pedal switches in this patch' }]].map(([o, l, v, m]) => [pedal(k, t), [o, l, v, { ...m, noTarget: true, generator: false }]])),
    ...[[0x1500, 'Foot Volume', ONOFF, { key: 'exp_on', help: 'On: the EXP pedal moves the foot volume' }], [0x1501, 'Foot Vol Min', level, { key: 'exp_low' }], [0x1502, 'Foot Vol Max', level, { key: 'exp_high' }]].map(([x, t, v, m]) => [pedal('exp', 'EXP PEDAL'), [x, t, v, { ...m, noTarget: true, generator: false }]]),
    [pedal('input', 'INPUT LEVEL'), [0x1e00, 'Sens', level, { key: 'input_sens', noTarget: true, generator: false, help: 'How easily the level of the guitar moves an assign whose source is INPUT LEVEL' }]],
  ],
  targetsMore: UNIT.map((t) => (t === 'MIDI Start/Stop' ? [t, list('Stop', 'Start')] : t === 'MMC Play/Stop' ? [t, list('Stop', 'Play')] : t)),
  controls: range(8).map((n) => ({ key: `as${n + 1}`, group: `ASSIGN ${n + 1}`, on: (22 + n) * 256, target: (22 + n) * 256 + 2, type: 'assign' })), internal: 6,
  sources: list('CTL PEDAL', 'EXP SW', 'EXP PEDAL', 'SUB EXP PEDAL', 'SUB CTL 1', 'SUB CTL 2', 'INTERNAL PEDAL', 'WAVE PEDAL', 'INPUT LEVEL', ...K.CC(64)),
  triggers: list('PatchChange', 'EXP PEDAL-L', 'EXP PEDAL-M', 'EXP PEDAL-H', 'CTL PEDAL', 'EXP SW', 'SUB EXP PDL', 'SUB CTL 1', 'SUB CTL 2', ...K.CC(64)),
});

// ------------------------------------------------------------------ quick settings, system settings
/** First place, bytes and presets of the kinds of the FX, by number. */
const FX_QUICK = [[3, 5, 6], [8, 6, 4], [14, 7, 6], [21, 7, 2], [28, 5, 4], [33, 5, 6], [38, 3, 5], [41, 8, 5], [49, 8, 5], [57, 3, 5], [60, 4, 3], [64, 3, 5], [67, 4, 3], [71, 2, 3], [73, 7, 4], [80, 7, 2], [87, 7, 3], [94, 6, 2], [100, 8, 4], [108, 3, 5], [111, 8, 5], [119, 11, 6], [130, 12, 5], [142, 15, 5], [157, 5, 5], [162, 3, 2], [165, 6, 3], [171, 9, 4], [180, 9, 5], [189, 17, 10], [206, 7, 4], [213, 3, 2], [216, 4, 5]];
const own = (page, places) => ({ page, users: 10, ...(places ? { places } : {}) });
export const QK = K.gtQuick(P, { chars: 12, kinds: [
  ...FX_QUICK.map(([x, n, presets], k) => { const at = (e, base) => [e, base + x, [base + 2, k]]; return [`${FX_KINDS[k][0]}: ${FX_KINDS[k][1]}`, (k < SHARED ? 0 : X) + x, n, presets, null, { page: k, users: 5, places: [...(k < SHARED ? [at('FX-1', 0)] : []), at('FX-2', X)] }]; }),
  ['Compressor / Limiter', 0x202, 7, 10, null, own(64)], ['Wah', 0x302, 3, 6, null, own(66)], ['Loop', 0x402, 3, 3, null, own(68)], ['Overdrive / Distortion', 0x602, 6, 10, null, own(70)], ['Preamp / Speaker', 0x706, 17, 10, null, own(72, [['Channel A', 0x706], ['Channel B', 0x717]])], ['Equalizer', 0x802, 11, 10, null, own(74)],
  ['Delay', 0xb02, 24, 10, null, own(76)], ['Chorus', 0xc02, 7, 10, null, own(78)], ['Reverb', 0xd02, 8, 10, null, own(80)], ['ASSIGN', 0x1602, 15, 10, null, own(82, range(8).map((n) => [`ASSIGN ${n + 1}`, (22 + n) * 256 + 2]))],
] });
/** The names of the presets P1, P2 ... of each of them, as the unit shows them. */
export const QUICK_NAMES = [
  `NORMAL COMP|DEEP COMP|LIGHT COMP|D-COMP|ORANGE COMP|FAT COMP`,
  `NATURAL LM|DEEP LIMIT|RACK 160D|VINTAGE RACK`,
  `T.WAH UP 1|T.WAH UP 2|T.WAH UP 3|T.WAH DOWN 1|T.WAH DOWN 2|T.WAH DOWN 3`,
  `AUTO WAH 1|AUTO WAH 2`,
  `FAT TONE|MILD TONE|BRIGHT TONE|RESONATOR`,
  `'S'to'H'|'H'to'HF'|'S'to Hollow|'H'to Hollow|'S'to'AC'|'H'to'AC'`,
  `FAST TREM|MEDIUM TREM|SLOW TREM|DEEP TREM|LIGHT TREM`,
  `VINTAGE PH|LIGHT PHASE|SUPER PHASE|Bi-PHASE|STEP PHASE`,
  `FLANGER|Hi BAND FL|LIGHT FL|FAST FLANGE|STEREO FL`,
  `FAST PAN|SLOW PAN|STEREO GATE|RHODES PAN|LIGHT PAN`,
  `FAST VIBRATO|SLOW VIBRATO|LightVIBRATO`,
  `FAST|MEDIUM|SLOW|DEEP|LIGHT`,
  `RING MOD 1|RING MOD 2|RING -1oct`,
  `SLOW GEAR 1|SLOW GEAR 2|SLOW GEAR 3`,
  `FRETLESS 1|FRETLESS 2|E.SITAR|BOWING`,
  `LIGHT SITAR|DEEP SITAR`,
  `FEEDBACKER 1|FEEDBACKER 2|FEEDBACKER 3`,
  `ANTI FDBK 1|ANTI FDBK 2`,
  `AUTO a-i|AUTO o-i|PICKING a-e|RANDOM HU`,
  `SLICER 1|SLICER 2|SLICER 3|SLICER 4|SLICER 5`,
  `SAW 1|SAW 2|SAW 3|SQUARE 1|SQUARE 2`,
  `FAT LEAD|CUTTING|MID BOOST|MILD TONE|BRIGHT TONE|FLAT`,
  `TWIN LEAD C|-1 OCTAVE|+1 OCTAVE|-3rd + -5th|-1oct+ -5th`,
  `DETUNE MONO|DETUNE ST|+1 OCTAVE|-1 OCTAVE|-1oct+DETUNE`,
  `+1 OCTAVE|-1 OCTAVE|+2 OCTAVE|2nd UP|2nd DOWN`,
  `FULL RANGE|LOWER RNGE`,
  `ROTARY SP|LIGHT ROTARY|DEEP ROTARY`,
  `2x2 CHORUS|TIGHT CE|BRIGHT CE|MILD CHORUS`,
  `PHRASE 1|PHRASE 2|PHRASE 3|PHRASE 4|PHRASE 5`,
  `SQUARE LEAD|PWM LEAD|SAW LEAD|Gt.BRASS|SYNTH BASS1|SYNTH BASS2|RESO LEAD|SYNTH PAD|Gt.BOW|SLOW ATTACK`,
  `MEDIUM BODY|SMALL BODY|BRIGHT|POWER`,
  `FAST HOLD|SLOW HOLD`,
  `400ms DELAY|300ms DELAY|200ms DELAY|DOUBLING|COMB FILTER`,
  `NORMAL COMP|DEEP COMP|LIGHT COMP|MILD COMP|BRIGHT COMP|ATTACK COMP|NATURAL LM|DEEP LIMIT|PEAK CUT LM|BRIGHT LM`,
  `VINTAGE CRY|VINTAGE VO|MODERN FAT|LIGHT|7STRING|RESONANCE`,
  `NORMAL|DIRECT MIX|BRANCH OUT`,
  `FAT BOOSTER|NATURAL|VINTAGE OD-1|BLUES CRUNCH|HI GAIN OD|POWER DIST|SMOOTH LEAD|FAT DIST|CLASSIC DS|VINTAGE FUZZ`,
  `JC-120|WARM CLEAN|FULL RANGE|BLACK PANEL|BLUES TWEED|STACK CRUNCH|BRIT COMBO|MATCH COMBO|BG LEAD|VINTAGE MS`,
  `FAT LEAD|RHYTHM 1|MID BOOST 1|MILD TONE|BRIGHT TONE|POWER METAL|RHYTHM 2|MID BOOST 2|TIGHT LOW|MELLOW`,
  `MEDIUM DLY1|MEDIUM DLY2|MEDIUM DLY3|MILD DELAY|SHORT DELAY|ANALOG DELAY|LONG TAP DLY|DOUBLING|TEMPO DD4/4|TEMPO DD3/4`,
  `MONO CHORUS|STEREO CE|JC CHORUS|ANALOG CE|DIMENSION|LIGHT CE|SLOW CHORUS|PRE DLY CE|FAST CHORUS|DEEP CHORUS`,
  `NORMAL PLATE|AMBIENCE|BRIGHT ROOM|DARK ROOM|BRIGHT HALL|DARK HALL|RICH PLATE|LIVE HOUSE|LARGE HALL|SMALL ROOM`,
  `OD/DS ON/OFF|DELAY ON/OFF|CHO ON/OFF|REV ON/OFF|EQ ON/OFF|COMP ON/OFF|WAH ON/OFF|FX-1 ON/OFF|FX-2 ON/OFF|PREAMP A/B`,
].map((x) => x.split('|'));
/** The bank and number of a patch, as the unit shows them: 1-1 to 35-4 the user's, 36-1 to 85-4 the presets. */
export const patchLabel = (n) => `${Math.floor(n / 4) + 1}-${(n % 4) + 1}`;
export const USERS = 140, COUNT = 340;
export const PATCHES = { object: 'patch', values: range(COUNT), label: patchLabel, slot: (v) => (v < USERS ? [0, v] : [1, v - USERS]) };
const CHANNELS = range(16, 1).map((n) => `Channel ${n}`), OUT = list('Off', ...range(31, 1).map((n) => `CC#${n}`), ...range(63, 33).map((n) => `CC#${n}`)), JACK = list('Assignable', ...FUNCTIONS), LEVEL20 = num(0, 40, { add: -20, plus: true });
const PEDAL = list('Auto', 'Assignable', 'Foot Volume', 'Patch Level', 'Pedal Wah', 'Pedal Bend'), PEDAL_HELP = 'Assignable: as each patch says', TENS = num(0, 10, { step: 10, add: -50, plus: true }), COLOR = num(0, 20, { add: -10, plus: true });
/** The types a player makes himself. */
const customs = (part, n, key, title, rows) => range(n).flatMap((i) => rows.map(([t, v], j) => [`${key}${i + 1}_${K.slug(t)}`, t, `${title}, Custom${i + 1}`, part * 256 + i * rows.length + j, v, { section: 'custom' }])), tens = (...labels) => labels.map((t) => [t, TENS]);
/** Preamps, speakers, overdrives and wahs: four parts of the system settings from `part` on. */
const customRows = (part) => [
  ...customs(part, 3, 'pre', 'Preamp', [['Type', list('JC Clean', 'TW Clean', 'Crunch', 'VO Drive', 'BG Lead', 'MS HiGain', 'Modern Stk')], ...tens('Bottom', 'Edge', 'Bass Freq', 'Treble Freq', 'Preamp Low', 'Preamp High')]), ...customs(part + 1, 2, 'sp', 'Speaker', [['Speaker Size', list(...range(11, 5).map((n) => `${n}"`))], ['Color Low', COLOR], ['Color High', COLOR], ['Speaker Num', list('x1', 'x2', 'x4', 'x8')], ['Cabinet', list('Open', 'Close')]]),
  ...customs(part + 2, 3, 'od', 'Overdrive', [['Type', list('OD-1', 'OD-2', 'CRUNCH', 'DS-1', 'DS-2', 'METAL-1', 'METAL-2', 'FUZZ')], ...tens('Bottom', 'Top', 'Low', 'High')]), ...customs(part + 3, 3, 'wah', 'Wah', [['Type', list('CRY WAH', 'VO WAH', 'Fat WAH', 'Light WAH', '7String WAH')], ...tens('Q', 'Range Low', 'Range High', 'Presence')]),
];
const CUSTOM_START = { ...Object.fromEntries([['pre', 3, ['bottom', 'edge', 'bass_freq', 'treble_freq', 'preamp_low', 'preamp_high']], ['od', 3, ['bottom', 'top', 'low', 'high']], ['wah', 3, ['q', 'range_low', 'range_high', 'presence']]].flatMap(([k, n, names]) => range(n, 1).flatMap((i) => names.map((t) => [`${k}${i}_${t}`, 5])))), ...Object.fromEntries(range(2, 1).flatMap((i) => [[`sp${i}_speaker_size`, 7], [`sp${i}_color_low`, 10], [`sp${i}_color_high`, 10], [`sp${i}_speaker_num`, i]])) };
/** The preamp for all patches; `when` as in the patch, read from the system settings. */
const ampRows = (part, SY) => {
  const places = new Map(), row = (key, t, group, x, v, more, when) => { places.set(key, x); return [key, t, group, part * 256 + x, v, { ...more, section: 'amp', ...(when ? { dynamic: (d) => (when((k) => d[SY().at(part * 256 + places.get(k))]) ? {} : { hidden: true }) } : {}) }]; };
  return [...COMMON.map(([key, t, v, more], i) => row(`amp_${key}`, t, 'Preamp / Speaker', COMMON_PLACE[i], v, more, works('amp', '', key))), ...CHANNELS_AT.flatMap(([c, x]) => CHANNEL.map(([key, t, v, more], i) => row(`amp_${c}_${key}`, t, `Preamp, channel ${c.toUpperCase()}`, x + i, v, more, works('amp', c, key))))];
};
export const SY = K.gtSystem(P, {
  parts: [[[0, 0, 0, 0], 2, 'set'], [[1, 0, 0, 0], 1, 'set'], [[1, 0, 0, 1], 6, 'set'], [[1, 3, 0, 0], 19, 'set'], [[1, 4, 0, 0], 12, 'set'], [[1, 4, 16, 0], 1024, 'map', { follows: true }], [[1, 5, 0, 0], 1, 'set'], [[1, 16, 0, 0], 40, 'set'], [[2, 0, 0, 0], 6, 'manual'], [[3, 0, 0, 0], 348, 'scales'], [[3, 2, 0, 0], 21, 'set', { unit: 7 }], [[3, 3, 0, 0], 10, 'set', { unit: 5 }], [[3, 4, 0, 0], 15, 'set', { unit: 5 }], [[3, 5, 0, 0], 15, 'set', { unit: 5 }]],
  patches: PATCHES, manual: [0, 6, 10, 11, 2, 9], sections: [{ key: 'amp', label: 'System preamp' }, { key: 'custom', label: 'Custom types' }], keep: [0x306, 0x403, 0x700, 0x701],
  functions: ['Amp Ch A/B', 'Solo On/Off', 'FX1: FX-1', 'CS: Compressor / Limiter', 'WAH: Wah', 'LP: Loop', 'OD: Overdrive / Distortion', 'PRE: Preamp / Speaker', 'EQ: Equalizer', 'FX2: FX-2', 'DD: Delay', 'CE: Chorus', 'RV: Reverb', 'NS: Noise Suppressor', 'Amp Control', 'Tuner', 'Patch Number Inc', 'Patch Number Dec'],
  start: {
    pitch: 5, tuner: 1, output: 7, low: 20, mid: 20, freq: 14, high: 20, ns: 20, reverb: 50, contrast: 15, input: 20, presence: 20, extent: 84, hold: 1, digital: 50, subexp: 1, omni: 1, tx: 16, pc: 1, cc0: 7, cc1: 80, cc2: 79, amp_sens: 50, ...Object.fromEntries(Object.entries(AMP).map(([k, v]) => [`amp_${k}`, v])),
    ...CUSTOM_START,
  },
  rows: [
    ['output', 'Output Select', 'Output', 0x100, list('JC-120', 'SMALL AMP', 'COMBO AMP', 'STACK AMP', 'JC-120 Return', 'COMBO Return', 'STACK Return', 'LINE/PHONES'), { help: 'What the output goes to' }], ['low', 'Low EQ', 'Global', 0x200, gain, { help: 'Added to every patch' }], ['mid', 'Mid EQ', 'Global', 0x201, gain, { help: 'Added to every patch' }], ['freq', 'Mid Freq', 'Global', 0x202, MID], ['high', 'High EQ', 'Global', 0x203, gain, { help: 'Added to every patch' }], ['ns', 'NS Thres', 'Global', 0x204, gain, { help: 'Added to the noise suppressor of every patch' }], ['reverb', 'Rev Level', 'Global', 0x205, num(0, 100, { step: 2, unit: '%' }), { help: 'Scales the reverb of every patch' }],
    ['contrast', 'LCD Contrast', 'System', 0x300, num(0, 15, { add: 1 })], ['input', 'Input Level', 'System', 0x301, { ...LEVEL20, ...gain }, { help: 'For guitars that are louder or quieter than usual' }], ['presence', 'Input Pres.', 'System', 0x302, { ...LEVEL20, ...gain }, { help: 'Presence of the guitar, for every patch' }], ['smooth', 'P.Chnge Mode', 'System', 0x303, list('Fast', 'Smooth'), { help: 'Smooth: delay and reverb sound on when the patch changes' }], ['ampmode', 'Preamp Mode', 'System', 0x304, list('Patch', 'System'), { help: 'System: every patch uses the preamp of the System preamp page' }], ['extent', 'BANK Extent', 'System', 0x305, num(0, 84, { add: 1 }), { help: 'The highest bank the pedals reach' }],
    ['change', 'Bnk Chg Mode', 'System', 0x307, list('Immediate', 'Wait for a NUM.'), { help: 'Whether a bank pedal changes the patch at once or waits for a number pedal' }], ['dial', 'Dial Func', 'System', 0x309, list('PATCH No.& VALUE', 'VALUE Only')], ['knobs', 'Knob Mode', 'System', 0x30a, list('Immediate', 'Current Setting'), { help: 'Current Setting: a knob does nothing until it passes the stored value' }], ['digital', 'Dgtl Out Lev', 'System', 0x30c, num(0, 100, { step: 2, unit: '%' })],
    ['hold', 'EXP Pdl Hold', 'Pedals', 0x308, ONOFF, { help: 'On: pedals keep their value when the patch changes' }], ['number', 'Numbr Pdl SW', 'Pedals', 0x30b, list('Off', 'Tuner', 'Solo', 'Amp Ch. Select'), { help: 'What the number pedal of the patch being played does when it is pressed again' }], ['ctl', 'CTL Pdl Func', 'Pedals', 0x30d, JACK, { help: PEDAL_HELP }], ['expsw', 'EXP SW Func', 'Pedals', 0x30e, JACK, { help: PEDAL_HELP }], ['exp', 'EXP Pdl Func', 'Pedals', 0x30f, PEDAL, { help: 'Auto: the wah, pedal bend or foot volume, whichever the patch has on' }], ['subexp', 'Sub EXP Func', 'Pedals', 0x310, PEDAL.slice(1), { help: PEDAL_HELP }], ['jack1', 'SubCTL1 Func', 'Pedals', 0x311, JACK, { help: PEDAL_HELP }], ['jack2', 'SubCTL2 Func', 'Pedals', 0x312, JACK, { help: PEDAL_HELP }],
    ['pitch', 'TUNER Pitch', 'Tuner', 0x000, list(...range(11).map((i) => `A = ${435 + i}Hz`))], ['tuner', 'TUNER Out', 'Tuner', 0x001, list('Mute', 'Bypass')], ['meter', 'METER', 'System', 0x600, list('Input', ...range(14, 1).map((n) => `Place ${n} in the chain`), 'Output'), { help: 'Where the level meter listens' }],
    ['rx', 'MIDI RX Channel', 'MIDI', 0x400, list(...CHANNELS)], ['omni', 'MIDI Omni Mode', 'MIDI', 0x401, list('Omni Off', 'Omni On')], ['tx', 'MIDI TX Channel', 'MIDI', 0x402, list(...CHANNELS, 'Channel Rx'), { help: 'Channel Rx: the same as MIDI RX Channel' }], ['sync', 'MIDI Sync Clock', 'MIDI', 0x404, list('Auto', 'Internal'), { help: 'Auto: follows MIDI clock while it comes in' }], ['pc', 'MIDI PC OUT', 'MIDI', 0x405, ONOFF, { help: 'Send a program change when you select a patch on the unit' }],
    ...[['EXP OUT', 'the EXP pedal'], ['EXP SW OUT', 'the EXP pedal switch'], ['CTL OUT', 'the CTL pedal'], ['SubCTL1 OUT', 'SUB CTL 1'], ['SubCTL2 OUT', 'SUB CTL 2']].map(([t, x], i) => [`cc${i}`, `MIDI ${t}`, 'MIDI', 0x406 + i, OUT, { help: `The controller number that ${x} sends` }]), ['select', 'MIDI Map Select', 'MIDI', 0x40b, list('Fix', 'Prog'), { help: 'Prog: program changes go through the program map' }],
    ...ampRows(7, () => SY),
    ...customRows(10),
  ],
});

/** The names of the 200 presets, as the unit shows them. */
export const PRESETS = `HiGAIN STACK|HEAVY METAL DRV|OD-1 + MS1959|HiGAIN COMBO|WARM OVERDRIVE|METAL STACK|OD-1 + TWEED|POWER STACK|SMOOTH DRIVE|DRIVE STACK|BOTTOM COMBO DRV|HiGAIN TWEED|PLEX/T-AMP|PLEX + EDGE LEAD|NATURAL SPEED|POWER STACK DRV|VINTAGE 1959|TREAD AMP|FAT MS HiGAIN|WHOLE STACK|WEST COAST DRIVE|BLUES DRIVE|60s SUNSHINE|FOXY DRIVE|BLACK ROOM WAH|CAN'T GET DRIVE|SCHOOL DRIVE|MS1959 ch MIX|POWER MS|MechaDS+CRUNCH|STEREO MODERN|MID DISTORTION|HOT BRIT COMBO|AMERICAN DS|HEAVY STACK|BLUES+MS1959 MIX|R-FIER Vint1→2|D.STACK CTL→WARP|5150 CTL→SOLO|SMOOTH DETUNE|WAH FUZZ|L:HvyLEAD R:5150|MASSIVE|WIDE STACK|DOUBLE TRACK|HiGAIN VO DRIVE|MUFF STACK|DROPPED D|R-FIER SCREAM|STEREO MS HiGAIN|GOT IT|GUITARS&STRIPES|MILD 1959|DOUBLE AMP|5150/1959 DUAL|DUAL DRY 1959|HEAVY 5150|HEAVY BTM METAL|WALL OF 8x12 !|METAL ZONE CHO|60s OCT FUZZ|70s 1959 STACK|ROCK WOMAN|MILD DRIVE|MS1959 LEAD|5150 LEAD|R-FIER LEAD|FAT OD LEAD|TWEED LEAD|T-AMP LEAD|SLDN LEAD SOLO|BG LEAD SOLO|MATCH LEAD|EDGE LEAD|FAT COMP LEAD|HiGAIN MILD LEAD|COMP + OD-1|FAT STEREO LEAD|MID RANGE STEREO|T-SCREAM+MS1959|80s SPANDEX LEAD|FAT BOY|PINK ECHO|DIST + MS HiGAIN|MILD LEAD|MID DS+BG LEAD|HiGAIN WAH LEAD|DRIVE STK STEREO|DEEP STACK LEAD|BIG LEAD|LONG SUSTAIN DRV|MILKY WAY|COMP + TURBO OD|DAYDREAM|DYNA LEAD/CLEAN|DYNA LEAD/DRIVE|STACK CRUNCH|TWEED CRUNCH|WARM CRUNCH|MATCH CRUNCH|TAX GUY|DRIVE YOUR CAR|VOODOO WAH|50s ROCK'N'ROLL|MILD CRUNCH|COMP TWEED|BLUES LEAD|BRIGHT CRUNCH|TREMOLO CRUNCH|DRY MATCH|TWIN CRUNCH|BLUES OD CRUNCH|60's TWEED|PRO CRUNCH WAH|CRUNCH←→DRV  EXP|TWEED ANALOG DLY|VO DRIVE+LIMITER|COMP CRUNCH|BIG CRUNCH|ANOTHER BRICK|CHORUS CRUNCH|DEEP COMP JC|PHASE CRUNCH|CRUNCH WAH|MS HiGAIN/JC-120|COUNTRY CRUNCH|LIQUID CRUNCH|DUAL COMBO CRNCH|CLEAN+DD+CH|TWO CLEAN STEREO|WARM JAZZ|CLEAN←→LEAD  CTL|SUPER CLEAN|BRIGHT CLEAN|MILD CLEAN|MELLOW HOLLOW|BIG HALL CLEAN|MODULATED CLEAN|LOW TONE JAZZ|SMALL WING|CLEAN STACK|HEARTACHE HOTEL|DEEP REV TWIN|JAZZ COMBO|FAT CLEAN|COUNTRY TWIN|A.Gt SIMULATOR|CLEAN MOD|JUMBO ACOUSTIC|SHIMMER|FUNKYTOWN|FUNKY FREAK|CLEAN UNI-V|ROCKABILLY|CLEAN SCREAM|ACOUSTIC GUITAR|CLEAN DLY CHORUS|CLEAN / CRUNCH|WET JAZZ|PIEZO → ACOUSTIC|CRUNCH ROTARY|MELLOW FRETLESS|COOL SITAR|WAVE SYNTH|PANNING PHASER|WARP DELAY   CTL|PANNING WAH|PHASE FLANGER|E.PIANO GUITAR|PANNING RHYTHM|BLACK SWIRL|SYNTH CTL→HOLD|SLOW GEAR PS|DEFRETTER CTL→SH|OCTAVE FLANGE|SYNTH SEQUENCE|PAD|GUITAR + PAD|REVERSE|AUTO PAD|LOVELY|EDGE DELAY|SANCTUARY|SPEAKER KILLER|OCTIVIOUS|RISING WAH|STEREO SITAR|FRETLESS OCT|FUNK FOOD|NOT FORWARD|BASS & GUITAR|FAR FROM HUMAN|JAZZ ORGAN|STEP PHASE|SYNTH BRASS|SYNCHRO PAN|DOUBLE TALK|RING MOD|GATED DRIVE|HEAVY OCT`.split('|');
/** What the GT-Pro has alike (boss-gtpro-params.js). */
export const ALIKE = { run, is, DOUBLE, MID, EFFECTS, FX_KINDS, FX_QUICK, SHARED, X, START, AMP, UNIT, PEDAL, PEDAL_HELP, LEVEL20, OUT, CHANNELS, ampRows, customRows, CUSTOM_START };
