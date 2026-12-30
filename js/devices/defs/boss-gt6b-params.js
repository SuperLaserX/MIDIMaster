// Boss GT-6B bass effects processor: its parameters, from Roland's MIDI implementation (13 Dec 2002) and the owner's manual
// (docs/devices/boss-gt6b.md). What it shares with the GT-3 and GT-6 is in boss-gt-kit-params.js; how a row is written, too.

import * as K from './boss-gt-kit-params.js';

const { list, ONOFF, num, level, level120, tone, gain, RATE, Q, HALF_MS, range } = K;
const is = (key, ...v) => (g) => v.includes(g(key)), wave = (...v) => is('syn_wave', ...v), NOT = { noTarget: true };
/** Settings one after the other, of one byte each, with the same values: rows from place x on. */
const run = (x, labels, values, more) => labels.map((t, i) => [x + i, t, values, more]);

// ------------------------------------------------------------------ effects, by their numbers in the chain
const COMP = [
  [0x002, 'Type', list('BOSS Comp', 'D-Comp', 'Rack 160D', 'Vtg Rack U'), { relayout: true }], [0x003, 'Attack', level, { when: is('cs_type', 0, 1, 3), help: 'Higher: a clearer attack; with Vtg Rack U a faster one' }],
  [0x004, 'Threshold', level, { when: is('cs_type', 2, 3), help: 'With Vtg Rack U this is the input level' }], [0x005, 'Sustain', level, { when: is('cs_type', 0, 1) }],
  [0x006, 'Ratio', list('1:1', '1.2:1', '1.4:1', '1.6:1', '1.8:1', '2:1', '2.3:1', '2.6:1', '3:1', '3.5:1', '4:1', '5:1', '6:1', '8:1', '10:1', '20:1', '∞:1'), { key: 'cs_ratio_160', targetLabel: 'Rack 160D Ratio', when: is('cs_type', 2) }],
  [0x007, 'Ratio', list('4:1', '8:1', '12:1', '20:1'), { key: 'cs_ratio_u', targetLabel: 'Vtg Rack U Ratio', when: is('cs_type', 3) }],
  [0x008, 'Release', level, { when: is('cs_type', 3), help: 'Higher: faster' }], [0x009, 'Tone', tone, { when: is('cs_type', 0) }], [0x00a, 'Level', level],
];
const FX1 = [
  ...run(0x103, ['Effect Level', 'Direct Level'], level, { tag: 'OCT' }),
  [0x107, 'Sensitivity', level, { tag: 'EHR' }], [0x108, 'Frequency', list('800Hz', '1.00kHz', '1.25kHz', '1.60kHz', '2.00kHz', '2.50kHz', '3.15kHz', '4.00kHz'), { tag: 'EHR' }], [0x109, 'Mix Level', level, { tag: 'EHR' }],
  ...run(0x10c, ['Sensitivity', 'Rise Time'], level, { tag: 'SG' }), ...run(0x10e, ['Sensitivity', 'Attack', 'Depth', 'Level'], level, { tag: 'DEF' }),
  [0x112, 'Mode', list('Normal', 'Intelligent'), { tag: 'RM', help: 'Intelligent: follows the note played' }], ...run(0x113, ['Frequency', 'Effect Level', 'Direct Level'], level, { tag: 'RM' }),
];
const WAHS = ['CRY WAH', 'VO WAH', 'Bass WAH'], CUSTOM = 'The custom types are set up on the System page', FILTER = list('LPF', 'BPF', 'HPF'), UPDOWN = list('Down', 'Up');
const WAH = [
  [0x203, 'Type', list(...WAHS, 'Custom1', 'Custom2', 'Custom3'), { tag: 'WH', ...NOT, help: CUSTOM }], [0x204, 'Pedal Position', level, { tag: 'WH', ...NOT }], [0x205, 'Level', level, { tag: 'WH', ...NOT }],
  [0x206, 'Mode', FILTER, { tag: 'TW' }], [0x207, 'Polarity', UPDOWN, { tag: 'TW', help: 'Which way the filter moves when a string is played' }], ...run(0x208, ['Sensitivity', 'Frequency', 'Peak', 'Depth', 'Level'], level, { tag: 'TW' }),
  [0x20d, 'Mode', FILTER, { tag: 'AW' }], [0x20e, 'Rate', RATE, { tag: 'AW' }], ...run(0x20f, ['Depth', 'Frequency', 'Peak'], level, { tag: 'AW' }), [0x212, 'Polarity', UPDOWN, { tag: 'AW' }], ...run(0x213, ['Sensitivity', 'Level'], level, { tag: 'AW' }),
];
const LOW = list('31Hz', '35Hz', '41Hz', '47Hz', '54Hz', '63Hz', '71Hz', '82Hz', '95Hz', '108Hz', '125Hz', '143Hz', '164Hz', '190Hz', '217Hz', '250Hz', '287Hz', '330Hz', '380Hz', '435Hz', '500Hz');
const MID = list('164Hz', '190Hz', '217Hz', '250Hz', '287Hz', '330Hz', '380Hz', '435Hz', '500Hz', '575Hz', '660Hz', '760Hz', '870Hz', '1.0kHz', '1.1kHz', '1.3kHz', '1.5kHz', '1.8kHz', '2.0kHz', '2.3kHz', '2.6kHz');
const HI = list('1.0kHz', '1.1kHz', '1.3kHz', '1.5kHz', '1.8kHz', '2.0kHz', '2.3kHz', '2.6kHz', '3.0kHz', '3.5kHz', '4.0kHz', '4.6kHz', '5.3kHz', '6.1kHz', '7.0kHz', '8.0kHz', '9.2kHz', '11kHz', '12kHz', '14kHz', '16kHz');
const EQ = [['Low', LOW], ['Mid', MID], ['Hi', HI]].flatMap(([t, f], i) => [[0x502 + 3 * i, `${t} Q`, Q], [0x503 + 3 * i, `${t} Freq`, f], [0x504 + 3 * i, `${t} Gain`, gain]]);
const LOW_CUT = list('Flat', ...K.LOW_CUT.map(([, t]) => t));
const HARMONY = K.HARMONY.map(([v, t]) => [v, t === 'Tonic' ? 'Unison' : t]), VOICES = list('1-Voice', '2-Mono', '2-Stereo'), PRE_DELAY = K.msOrNote(300, 7), both = (key) => (g) => g(key) > 0;
const PLACE = (tag, n) => ({ tag, group: `${tag === 'HR' ? 'Harmonist' : 'Pitch Shift'}, voice ${n}`, ...(n > 1 ? { when: both(`${tag.toLowerCase()}_voice`) } : {}) });
const harm = (x, n) => [[x, `HR${n} Harmony`, HARMONY, { ...PLACE('HR', n), key: `hr_hr${n}_harm`, help: 'In the key below. Scale1 to Scale29 are on the System page' }], [x + 1, `HR${n} Pre Delay`, PRE_DELAY, PLACE('HR', n)]];
const shift = (x, n) => [[x, `PS${n} Mode`, list('Fast', 'Medium', 'Slow', 'Mono'), { ...PLACE('PS', n), help: 'Fast to Slow take chords, Mono single notes' }], [x + 1, `PS${n} Pitch`, K.PITCH, { ...PLACE('PS', n), help: 'Semitones' }], [x + 2, `PS${n} Fine`, K.FINE, PLACE('PS', n)], [x + 3, `PS${n} Pre Delay`, PRE_DELAY, PLACE('PS', n)]];
const bend = (g) => g('syn_wave') < 2 && g('syn_bend') === 1;
const FX2 = [
  [0x603, 'Type', list('4 Stage', '8 Stage', '12 Stage', 'Bi-Phase'), { tag: 'PH' }], [0x604, 'Rate', RATE, { tag: 'PH' }], ...run(0x605, ['Depth', 'Manual', 'Resonance'], level, { tag: 'PH' }), [0x608, 'Step', ONOFF, { tag: 'PH', relayout: true }], [0x609, 'Step Rate', RATE, { tag: 'PH', when: is('ph_step', 1) }], [0x60a, 'Level', level, { tag: 'PH' }],
  [0x60b, 'Rate', RATE, { tag: 'FL' }], ...run(0x60c, ['Depth', 'Manual', 'Resonance', 'Separation'], level, { tag: 'FL' }), [0x66e, 'Low Cut', LOW_CUT, { tag: 'FL', after: [0x60f, 1] }], [0x610, 'Level', level, { tag: 'FL' }],
  [0x611, 'Voice', VOICES, { tag: 'HR', relayout: true }], ...harm(0x612, 1), ...run(0x615, ['HR1 Feedback', 'HR1 Level'], level, PLACE('HR', 1)), ...harm(0x617, 2), [0x61a, 'HR2 Level', level, PLACE('HR', 2)], [0x61b, 'Key', K.KEYS, { tag: 'HR' }], [0x61c, 'Direct Level', level, { tag: 'HR' }],
  [0x61d, 'Voice', VOICES, { tag: 'PS', relayout: true }], ...shift(0x61e, 1), ...run(0x623, ['PS1 Feedback', 'PS1 Level'], level, PLACE('PS', 1)), ...shift(0x625, 2), [0x62a, 'PS2 Level', level, PLACE('PS', 2)], [0x62b, 'Direct Level', level, { tag: 'PS' }],
  [0x62c, 'Pitch Min', K.PITCH, { tag: 'PB', key: 'pb_low', ...NOT, help: 'Semitones, with the pedal up' }], [0x62d, 'Pitch Max', K.PITCH, { tag: 'PB', key: 'pb_high', ...NOT, help: 'Semitones, with the pedal down' }], ...run(0x62e, ['Pdl Position', 'Effect Level', 'Direct Level'], level, { tag: 'PB', ...NOT }),
  [0x631, 'Xover Freq', K.FREQ.slice(0, 17), { tag: '2CE', help: 'Below it the Low chorus works, above it the High chorus' }], ...[['Low', 'lo'], ['High', 'hi']].flatMap(([t, k], i) => [['Rate', 'rate', RATE], ['Depth', 'depth', level], ['Pre Delay', 'predly', HALF_MS], ['Level', 'level', level]].map(([l, n, v], j) => [0x632 + 4 * i + j, `${t} ${l}`, v, { tag: '2CE', key: `2ce_${k}_${n}` }])),
  [0x63a, 'Phrase', list(...range(20, 1).map((n) => `Preset${n}`), ...range(10, 1).map((n) => `User${n}`)), { tag: 'ASL', help: 'User1 to User10 are on the Phrases page' }], [0x63b, 'Loop', ONOFF, { tag: 'ASL', help: 'Off: the phrase plays once' }], [0x63c, 'Tempo', RATE, { tag: 'ASL' }], [0x63d, 'Sensitivity', level, { tag: 'ASL', help: 'Low: only a hard stroke starts the phrase again' }],
  [0x63e, 'Attack', level, { tag: 'ASL', help: 'In the list of targets of the MIDI document, not in the owner\'s manual' }], ...run(0x63f, ['Effect Level', 'Direct Level'], level, { tag: 'ASL' }),
  [0x643, 'Delay Time', K.msOrNote(400, 7), { tag: 'SDD', key: 'sdd_dlytime' }], [0x645, 'Feedback', level, { tag: 'SDD' }], [0x646, 'Effect Level', level120, { tag: 'SDD' }],
  [0x647, 'Rate', RATE, { tag: 'VB' }], [0x648, 'Depth', level, { tag: 'VB' }], [0x649, 'Trigger', ONOFF, { tag: 'VB', help: 'On: the vibrato starts' }], [0x64a, 'Rise Time', level, { tag: 'VB' }],
  [0x64b, 'Mode', list('1 Shot', 'Auto', 'Random'), { tag: 'HU', relayout: true, help: '1 Shot: each note goes once from the first vowel to the second. Auto: they alternate' }], ...run(0x64c, ['Vowel 1', 'Vowel 2'], list('a', 'e', 'i', 'o', 'u'), { tag: 'HU', when: is('hu_mode', 0, 1) }), [0x64e, 'Trigger', ONOFF, { tag: 'HU', relayout: true, when: is('hu_mode', 1, 2), help: 'On: a note starts the vowels again' }], [0x64f, 'Sensitivity', level, { tag: 'HU', when: (g) => !g('hu_mode') || g('hu_trigger') === 1 }], [0x650, 'Rate', RATE, { tag: 'HU' }], [0x651, 'Depth', level, { tag: 'HU' }], [0x652, 'Manual', level, { tag: 'HU', when: is('hu_mode', 1), help: 'Where one vowel turns into the other' }], [0x653, 'Level', level, { tag: 'HU' }],
  [0x654, 'Mode', list('Tremolo', 'Pan'), { tag: 'TR' }], [0x655, 'Wave Shape', level, { tag: 'TR' }], [0x656, 'Rate', RATE, { tag: 'TR' }], [0x657, 'Depth', level, { tag: 'TR' }],
  [0x658, 'Wave', list('Square', 'Saw', 'Brass', 'Bow'), { tag: 'SYN', relayout: true, help: 'Square and Saw play the unit\'s own tones, Brass and Bow shape the bass' }], [0x659, 'Octave Shift', list('0', '-1'), { tag: 'SYN', when: wave(0, 1) }], ...run(0x65a, ['PWM Rate', 'PWM Depth'], level, { tag: 'SYN', when: wave(0) }), ...run(0x65c, ['Noise Level', 'Sensitivity'], level, { tag: 'SYN' }), [0x65e, 'Hold', ONOFF, { tag: 'SYN', when: wave(0, 1) }], [0x65f, 'Attack Trigger', ONOFF, { tag: 'SYN', relayout: true, when: wave(2, 3), help: 'On: each stroke moves the filter. Off: the level does' }],
  ...run(0x660, ['Resonance', 'Cutoff Freq'], level, { tag: 'SYN' }), [0x662, 'Depth', num(0, 100, { step: 2, add: -100, plus: true }), { tag: 'SYN' }], [0x663, 'Decay', level, { tag: 'SYN', when: (g) => g('syn_wave') < 2 || g('syn_attack_trigger') === 1 }], ...run(0x664, ['Synth Level', 'Direct Level'], level, { tag: 'SYN' }),
  [0x666, 'Bend', ONOFF, { tag: 'SYN', relayout: true, when: wave(0, 1), help: 'On: a pedal set to Pedal Position bends the pitch' }], [0x667, 'Pitch Min', K.PITCH, { tag: 'SYN', key: 'syn_low', when: bend, help: 'Semitones, with the pedal up' }], [0x668, 'Pitch Max', K.PITCH, { tag: 'SYN', key: 'syn_high', when: bend, help: 'Semitones, with the pedal down' }], [0x669, 'Pedal Position', level, { tag: 'SYN', when: bend }],
];
const REVERB = { tag: 'RV', group: 'Reverb' }, DELAY = { tag: 'DD', group: 'Delay' }, SOS = { tag: 'SOS', group: 'Sound On Sound' };
const SPACE = [
  [0x803, 'Type', list('Room 1', 'Room 2', 'Hall 1', 'Hall 2', 'Plate'), REVERB], [0x804, 'Reverb Time', K.SECONDS, { ...REVERB, key: 'rv_rev_time' }], [0x805, 'Pre Delay', K.ms(100), REVERB], [0x806, 'Low Cut', LOW_CUT, REVERB], [0x807, 'High Cut', K.HIGH_CUT, REVERB], [0x808, 'Density', num(0, 10), REVERB], [0x809, 'Effect Level', level, REVERB],
  [0x80b, 'Type', list('Single', 'Pan'), { ...DELAY, relayout: true }], [0x80c, 'Delay Time', K.stepsOrNote(70), { ...DELAY, key: 'dd_dlytime', relayout: true }], [0x80d, 'Delay Time Fine', num(0, 20, { unit: 'ms' }), { ...DELAY, key: 'dd_dlytime_f', when: (g) => g('dd_dlytime') <= 70, help: 'Added to Delay Time' }], [0x80e, 'Tap Time', num(0, 100, { unit: '%' }), { ...DELAY, when: is('dd_type', 1), help: 'The delay on the left, as a part of the one on the right' }], [0x80f, 'Feedback', level, DELAY], [0x810, 'High Cut', K.HIGH_CUT, DELAY], [0x811, 'Effect Level', level120, DELAY],
  [0x813, 'Mode', list('HiQuality', 'LongTime'), { ...SOS, help: 'HiQuality records 3 seconds, LongTime 6' }], [0x814, 'Quantize', ONOFF, SOS], [0x815, 'Tempo', { min: 0, max: 101, format: (v) => (v > 100 ? 'BPM' : String(v + 60)), parse: (t) => { if (/bpm/i.test(t)) return 101; const n = K.number(t); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n) - 60)) : undefined; } }, { ...SOS, help: 'BPM: the Master BPM of the patch' }], [0x816, 'Playback Level', level, SOS],
];
const E = (key, name, label, section, on, rows, more = {}) => ({ key, name, label, section, on, rows, tag: name, ...more });
const SIZES = [11, 22, 21, 8, 23, 12, 111, 8, 25, 8, 12, 14, 3, 9, 9, 4, ...Array(8).fill(12)];
const PRE = [
  [0x402, 'Type', list('FLIP TOP', 'B MAN', 'BASS 360', 'T.E.', 'SESSION', 'CONCERT 810'), { relayout: true }], [0x403, 'Bright', ONOFF, { when: is('pre_type', 0, 2, 5) }], [0x404, 'Deep', ONOFF, { when: is('pre_type', 1) }], [0x405, 'Response', list('BASS', 'FLAT'), { when: is('pre_type', 0) }], [0x406, 'Enhancer', level, { when: is('pre_type', 4) }], [0x407, 'Pre Shape', list('Off', '1', '2'), { when: is('pre_type', 3) }],
  [0x408, 'Gain', level], [0x409, 'Treble', tone], [0x40a, 'Ultra Hi', ONOFF, { when: is('pre_type', 5) }], [0x40b, 'Mid', tone], [0x40c, 'Mid Freq', list('220Hz', '800Hz', '3.0kHz'), { when: is('pre_type', 0, 1, 3, 4, 5) }], [0x40d, 'Bass', tone], [0x40e, 'Ultra Lo', list('-', '0', '+'), { when: is('pre_type', 5) }], [0x40f, 'Level', level],
];
const SPEAKER = [
  [0x412, 'Type', list('1x15"', '1x18"', '2x15"', '4x10"', '8x10"', 'ORIGINAL'), { help: 'ORIGINAL: the speaker that belongs to the preamp\'s type' }], [0x413, 'Mic Setting', list('Center', ...range(10, 1).map((n) => `${n}cm`)), { help: 'How far the microphone is from the middle of the speaker' }], ...run(0x414, ['Mic Level', 'Direct Level'], level),
  [0x416, 'Link Preamp', ONOFF, { ...NOT, help: 'On: the speaker goes on and off with the preamp' }],
];
const EFFECTS = [
  E('cs', 'CL', 'Compressor / Limiter', 'drive', 0x000, COMP, { tag: 'CS', texts: { CS: 'CL' } }),
  E('fx1', 'FX1', 'FX-1', 'drive', 0x100, FX1, { kindAt: 0x102, kinds: [['OCT', 'Octave'], ['EHR', 'Enhancer'], ['SG', 'Slow Gear'], ['DEF', 'Defretter'], ['RM', 'Ring Mod']], texts: { RM: 'R.M' } }),
  E('wah', 'WAH', 'Wah', 'drive', 0x200, WAH, { kindAt: 0x202, kinds: [['WH', 'Pedal Wah'], ['TW', 'Touch Wah'], ['AW', 'Auto Wah']] }),
  E('od', 'OD/DIST', 'Overdrive / Distortion', 'drive', 0x300, [[0x302, 'Type', list('Blues OD', 'Turbo OD', 'Bass OD', 'Distortion', 'GUV DS', 'Metal Zone', "'60s FUZZ", 'Oct FUZZ', 'MUFF FUZZ', 'Custom1', 'Custom2'), { help: CUSTOM }], [0x303, 'Drive', level], [0x304, 'Bass', tone], [0x305, 'Treble', tone], ...run(0x306, ['Effect Level', 'Direct Level'], level)], { tag: 'OD', texts: { OD: 'OD/DIST' } }),
  E('pre', 'PRE', 'Preamp', 'drive', 0x400, PRE),
  E('spk', 'SPK', 'Speaker', 'drive', 0x410, SPEAKER),
  E('eq', 'EQ', 'Equalizer', 'drive', 0x500, [...EQ, [0x50b, 'Level', gain]]),
  E('fx2', 'FX2', 'FX-2', 'mod', 0x600, FX2, { kindAt: 0x602, kinds: [['PH', 'Phaser'], ['FL', 'Flanger'], ['HR', 'Harmonist'], ['PS', 'Pitch Shift'], ['PB', 'Pedal Bend'], ['2CE', '2x2 Chorus'], ['ASL', 'Auto Slap'], ['SDD', 'Short Delay'], ['VB', 'Vibrato'], ['HU', 'Humanizer'], ['TR', 'Tremolo/Pan'], ['SYN', 'Bass Synth']], texts: { HR: 'HRM', PS: 'P.S', VB: 'VIB', HU: 'HMN', TR: 'T/P' } }),
  E('ce', 'CE', 'Chorus', 'space', 0x700, [[0x702, 'Mode', list('Mono', 'Stereo')], [0x703, 'Rate', RATE], [0x704, 'Depth', level], [0x705, 'Pre Delay', HALF_MS], [0x706, 'Low Cut', LOW_CUT, { help: 'The chorus works on what is above it' }], [0x707, 'Effect Level', level]]),
  E('rds', 'REV/DLY', 'Reverb / Delay / Sound On Sound', 'space', 0x800, SPACE, { kindAt: 0x802, kinds: [['RV', 'Reverb'], ['DD', 'Delay'], ['RD', 'Reverb & Delay'], ['SOS', 'Sound On Sound']], texts: { RV: 'REV', DD: 'DLY', RD: 'R&D' }, share: { RV: [0, 2], DD: [1, 2] } }),
  E('ns', 'NS', 'Noise Suppressor', 'drive', 0x900, run(0x901, ['Threshold', 'Release'], level)),
  E('fv', 'FV', 'Foot Volume', 'patch', null, [[0x907, 'Level', level, { group: 'Levels', label: 'Foot Volume', targetLabel: 'Level', help: 'Level of the foot volume (FV in the chain). The EXP pedal moves it, see Pedals, assigns' }]]),
];
const START = {
  cs_attack: 50, cs_threshold: 50, cs_sustain: 50, cs_ratio_160: 8, cs_release: 50, cs_level: 50, oct_effect_level: 60, ehr_sensitivity: 50, ehr_frequency: 4, ehr_mix_level: 50, sg_sensitivity: 50, sg_rise_time: 30, def_sensitivity: 50, def_attack: 50, def_depth: 50, def_level: 50, rm_frequency: 50, rm_direct_level: 0,
  wh_type: 2, wh_pedal_position: 50, tw_polarity: 1, tw_sensitivity: 50, tw_frequency: 30, tw_peak: 50, tw_depth: 50, aw_mode: 1, aw_rate: 50, aw_depth: 50, aw_frequency: 30, aw_peak: 50, aw_polarity: 1, od_type: 2, od_drive: 40, od_effect_level: 50, od_direct_level: 0, pre_gain: 50, pre_mid_freq: 1, pre_ultra_lo: 1, pre_level: 50, spk_type: 5, spk_direct_level: 0,
  eq_low_q: 1, eq_low_freq: 10, eq_mid_q: 1, eq_mid_freq: 10, eq_hi_q: 1, eq_hi_freq: 10, ph_rate: 30, ph_depth: 50, ph_manual: 60, ph_resonance: 40, ph_step_rate: 50, fl_rate: 30, fl_depth: 50, fl_manual: 60, fl_resonance: 50, hr_hr1_harm: 16, hr_hr2_harm: 18, ps_ps1_mode: 1, ps_ps1_pitch: 24, ps_ps2_mode: 1, ps_ps2_pitch: 24, pb_low: 24, pb_high: 36, pb_direct_level: 0,
  '2ce_xover_freq': 9, '2ce_lo_rate': 30, '2ce_lo_depth': 50, '2ce_lo_predly': 8, '2ce_hi_rate': 40, '2ce_hi_depth': 50, '2ce_hi_predly': 8, asl_loop: 1, asl_tempo: 50, asl_sensitivity: 50, asl_attack: 50, asl_direct_level: 0, sdd_dlytime: 200, sdd_feedback: 20, sdd_effect_level: 60, vb_rate: 60, vb_depth: 30, vb_rise_time: 30, hu_vowel_2: 2, hu_sensitivity: 50, hu_rate: 50, hu_depth: 50, hu_manual: 50, tr_wave_shape: 50, tr_rate: 60, tr_depth: 60,
  syn_wave: 1, syn_pwm_rate: 50, syn_pwm_depth: 50, syn_noise_level: 0, syn_sensitivity: 50, syn_resonance: 20, syn_cutoff_freq: 50, syn_depth: 50, syn_decay: 50, syn_direct_level: 0, syn_low: 24, syn_high: 36, ce_mode: 1, ce_rate: 40, ce_depth: 50, ce_pre_delay: 8,
  rv_type: 3, rv_rev_time: 24, rv_pre_delay: 10, rv_low_cut: 2, rv_high_cut: 6, rv_density: 8, rv_effect_level: 25, dd_dlytime: 20, dd_tap_time: 50, dd_feedback: 30, dd_high_cut: 9, dd_effect_level: 40, sos_tempo: 101, ns_threshold: 40, ns_release: 40, mst_effect_level: 100, mst_master_bpm: 80, exp_on: 1, exp_high: 100, man_pedal_2: 2, man_pedal_3: 4, man_pedal_4: 6,
};
const EXP = { key: 'exp', tag: 'EXP', label: 'EXP PEDAL', section: 'control' }, MAN = { key: 'man', tag: 'MAN', label: 'Number pedals', section: 'control' }, FIXED = { noTarget: true, generator: false };
const STARTS = list('Stop', 'Start'), PLAYS = list('Stop', 'Play');
export const P = K.gtPatch({
  model: [0x00, 0x50], live: 11, sizes: SIZES, effects: EFFECTS, chain: 10, order: [0, 2, 1, 3, 4, 5, 6, 10, 7, 11, 8, 9], name: 11, start: START, single: true, press: /^BYPASS/, limiters: [2, 3],
  recall: [0x001, 0x101, 0x201, 0x301, 0x401, 0x411, 0x501, 0x601, 0x701, 0x801, 0xd01, 0xe01, ...range(8, 16).map((b) => b * 256 + 1)],
  sections: [{ key: 'patch', label: 'Patch' }, { key: 'drive', label: 'Drive and tone' }, { key: 'mod', label: 'FX-2' }, { key: 'space', label: 'Chorus, reverb, delay' }, { key: 'control', label: 'Pedals, assigns' }],
  levels: [[0x903, 'Effect Level', level120, { help: 'The volume of the patch' }], [0x904, 'Master BPM', K.BPM, { help: 'The tempo for every rate and time that is set to a note length (BPM 1/4 ...)' }], [0x906, 'Bypass EXP Mode', ONOFF, { noTarget: true, help: 'On: the EXP pedal works in bypass too, and the sound goes through the digital path' }]],
  more: [
    ...[[0xc00, 'Foot Volume', ONOFF, { key: 'exp_on', help: 'On: the EXP pedal moves the foot volume' }], [0xc01, 'Foot Vol Min', level, { key: 'exp_low' }], [0xc02, 'Foot Vol Max', level, { key: 'exp_high' }]].map(([x, t, v, m]) => [EXP, [x, t, v, { ...m, ...FIXED }]]),
    ...[[[0, 'CL'], [1, 'WAH']], [[2, 'OD/DIST'], [3, 'FX-1']], [[4, 'CHORUS'], [5, 'FX-2']], [[6, 'REV/DLY']]].map((v, i) => [MAN, [0xf00 + i, `Pedal ${i + 1}`, v, { ...FIXED, ...(i === 3 ? { hidden: true } : { help: 'The effect that this number pedal switches on and off' }) }]]),
  ],
  targetsMore: ['BYPASS On/Off', 'Patch Select', 'Master BPM(Tap)', 'Delay Time(Tap)', ['MIDI Start/Stop', STARTS], ['MMC Play/Stop', PLAYS], 'Effect Level Inc1', 'Effect Level Inc2', 'Effect Level Dec1', 'Effect Level Dec2'],
  controls: [{ key: 'sw', group: 'EXP PEDAL SW', on: 0xd00, target: 0xd02, type: 'mode' }, { key: 'ctl', group: 'CTL PEDAL', on: 0xe00, target: 0xe02, type: 'mode' }, ...range(8).map((n) => ({ key: `as${n + 1}`, group: `ASSIGN ${n + 1}`, on: (16 + n) * 256, target: (16 + n) * 256 + 2, type: 'assign' }))],
  sources: list('EXP PEDAL', 'EXP PEDAL SW', 'CTL PEDAL', 'SUB EXP PEDAL', 'SUB CTL 1', 'SUB CTL 2', ...K.CC(64)),
});

// ------------------------------------------------------------------ quick settings
export const QK = K.gtQuick(P, { chars: 12, kinds: [
  ['Compressor / Limiter', 0x002, 9, 6], ['FX-1', 0x102, 5, 18, [[0x103, 2], [0x107, 3], [0x10c, 2], [0x10e, 4], [0x112, 4]]], ['Wah', 0x202, 9, 15, [[0x203, 3], [0x206, 7], [0x20d, 8]]], ['Overdrive / Distortion', 0x302, 6, 10], ['Preamp', 0x402, 14, 3], ['Speaker', 0x412, 5, 6], ['Equalizer', 0x502, 10, 11],
  // the document gives the flanger one byte more than a patch has, and the auto slap one between Attack and Effect Level
  ['FX-2', 0x602, 19, 61, [[0x603, 8], [0x60b, 6], [0x611, 12], [0x61d, 15], [0x62c, 5], [0x631, 9], [0x63a, 8, [0, 1, 2, 3, 4, null, 5, 6]], [0x643, 4], [0x647, 4], [0x64b, 9], [0x654, 4], [0x658, 18]]],
  ['Chorus', 0x702, 6, 10], ['Reverb / Delay', 0x802, 17, 30], ['EXP PEDAL SW', 0xd02, 7, 10], ['CTL PEDAL', 0xe02, 7, 10], ['ASSIGN', 0x1002, 10, 9],
] });
/** The names of the presets P1, P2 ... of each of them, from the document. */
export const QUICK_NAMES = [
  'NORMAL COMP|DEEP COMP|LIGHT COMP|MILD COMP|BRIGHT COMP|ATTACK COMP',
  'OCTAVE 1|OCTAVE 2|OCTAVE 3|ENHANCE 1|ENHANCE 2|ENHANCE 3|ENHANCE 4|ENHANCE 5|SLOW GEAR 1|SLOW GEAR 2|SLOW GEAR 3|FRETLESS Gt|FRETLESS Bs|SITAR|BOWING|RING MOD 1|RING MOD 2|RING -1oct',
  'VINTAGE CRY|VINTAGE VO|MODERN FAT|LIGHT|7STRING|TOUCH 1|TOUCH 2|TOUCH 3|TOUCH 4|TOUCH 5|T.WAH UP|T.WAH DOWN|AUTO WAH|MOD WAH|MID BOOST',
  'FAT BOOSTER|VINTAGE OD-1|BLUES CRUNCH|HI GAIN OD|POWER DIST|FAT DIST|CLASSIC DS|VINTAGE FUZZ|POWER METAL|METAL LEAD', 'BRIGHT JC|JAZZ TONE|BLACK PANEL', 'SPEAKER 1|SPEAKER 2|SPEAKER 3|SPEAKER 4|SPEAKER 5|SPEAKER 6',
  'FAT LEAD|CUTTING 1|MID BOOST 1|MILD TONE|BRIGHT TONE|POWER METAL|CUTTING 2|MID BOOST 2|TIGHT LOW|HOLLOW BODY|FLAT',
  'VINTAGE PH|LIGHT PHASE|SUPER PHASE|Bi-PHASE|STEP PHASE|FLANGER|Hi BAND FL|LIGHT FL|FAST FLANGE|STEREO FL|TWIN LEAD C|-1 OCTAVE|+1 OCTAVE|-3rd + -5th|-1oct+ -5th|DETUNE MONO|DETUNE ST|+1 OCTAVE|-1 OCTAVE|-1oct+DETUNE|+1 OCTAVE|-1 OCTAVE|+2 OCTAVE|2nd UP|2nd DOWN|2x2 CHORUS|TIGHT CE|BRIGHT CE|MILD CHORUS|PHRASE1|PHRASE2|PHRASE3|PHRASE4|PHRASE5|400m DELAY|300m DELAY|200m DELAY|DOUBLING|COMB FILTER|FAST VIBRATO|SLOW VIBRATO|LightVIBRATO|AUTO a-i|AUTO o-i|PICKING a-e|RANDOM HU|FAST PAN|SLOW PAN|STEREO GATE|RHODES PAN|LIGHT PAN|SQUARE LEAD|PWM LEAD|SAW LEAD|Gt.BRASS|SYNTH BASS1|SYNTH BASS2|RESO LEAD|SYNTH PAD|Gt.BOW|SLOW ATTACK',
  'MONO CHORUS|STEREO CE|ANALOG CE|DIMENSION|LIGHT CE|SLOW CHORUS|PRE DLY CE|FAST CHORUS|DEEP CHORUS|DOUBLING CE',
  `NORMAL PLATE|BRIGHT ROOM|DARK ROOM|BRIGHT HALL|DARK HALL|RICH PLATE|LIVE HOUSE|AMBIENCE|LARGE HALL|SMALL ROOM|${range(10, 1).map((n) => `DELAY ${n}`).join('|')}|${range(10, 1).map((n) => `REV&DLY ${n}`).join('|')}`,
  'WAH|FX-2|OD/DIST|DELAY|CHORUS|EQ|FX-1|LEVEL INC|TUNER|BYPASS', 'OD/DIST|DELAY|CHORUS|EQ|FX-1|FX-2|WAH|TUNER|BPM(TAP)|BYPASS', 'PATCH LEVEL|PREAMP GAIN|OD/DIST DRV|DELAY LEVEL|CHORUS LEVEL|REVERB LEVEL|MASTER BPM|SUB EXP FV|SUB EXP PS',
].map((x) => x.split('|'));

// ------------------------------------------------------------------ patches, system settings
const digit = (n) => (n + 1) % 10;
/** Bank and number of a patch, as the unit shows them: U1-1 to U0-4 and u1-1 to u0-4 the user's, P1-1 to P0-4 the presets. */
export const patchLabel = (n) => `${'UuP'[Math.floor(n / 40)]}${digit(Math.floor((n % 40) / 4))}-${(n % 4) + 1}`;
export const USERS = 80, COUNT = 120, PRESETS = Array(40).fill(null); // names of the presets are in no document: they are read
export const PATCHES = { object: 'patch', values: range(COUNT), label: patchLabel, slot: (v) => (v < USERS ? [0, v] : [1, v - USERS]) };
const CHANNELS = range(16, 1).map((n) => `Channel ${n}`), OUT = list('Off', ...range(31, 1).map((n) => `CC#${n}`), ...range(63, 33).map((n) => `CC#${n}`)), JACK = list('Assignable', 'Bypass On/Off', 'Patch Select', 'MIDI Start/Stop', 'MMC Play/Stop'), DOUBLE = num(0, 100, { step: 2, unit: '%' });
/** The types a player makes himself: eleven steps from -50 to +50 beside the type each starts from. */
const TENS = num(0, 10, { step: 10, add: -50, plus: true }), OD_ROWS = ['Bottom', 'Top', 'Low', 'High'], WAH_ROWS = ['Q', 'Range Low', 'Range High', 'Presence'];
const customs = (part, n, key, title, types, labels) => range(n).flatMap((i) => [['type', 'Type', list(...types)], ...labels.map((t) => [K.slug(t), t, TENS])].map(([k, t, v], j) => [`${key}${i + 1}_${k}`, t, `${title}, Custom${i + 1}`, part * 256 + i * (labels.length + 1) + j, v, { section: 'custom' }]));
export const SY = K.gtSystem(P, {
  parts: [[[0, 0, 0, 0], 1, 'set'], [[2, 0, 0, 0], 2, 'set'], [[2, 1, 0, 0], 10, 'set'], [[2, 2, 0, 0], 11, 'set'], [[2, 2, 16, 0], 256, 'map'], [[2, 4, 0, 0], 348, 'scales'], [[2, 7, 0, 0], 10, 'set', { unit: 5 }], [[2, 8, 0, 0], 15, 'set', { unit: 5 }]],
  patches: PATCHES, functions: [], sections: [{ key: 'custom', label: 'Custom types' }],
  start: { pitch: 5, ns: 20, reverb: 50, contrast: 8, extent: 29, select: 1, hold: 1, digital: 50, omni: 1, tx: 16, pc: 1, cc0: 7, cc1: 80, cc2: 79, ...Object.fromEntries([['od', 2, OD_ROWS], ['wah', 3, WAH_ROWS]].flatMap(([k, n, names]) => range(n, 1).flatMap((i) => names.map((t) => [`${k}${i}_${K.slug(t)}`, 5])))) },
  rows: [
    ['ns', 'NS Threshold', 'Global', 0x100, K.gain, { help: 'Added to the noise suppressor of every patch' }], ['reverb', 'Reverb Level', 'Global', 0x101, DOUBLE, { help: 'Scales the reverb of every patch' }],
    ['contrast', 'LCD Contrast', 'System', 0x200, num(0, 15, { add: 1 })], ['extent', 'BANK Extent', 'System', 0x201, list(...['U', 'u', 'P'].flatMap((t) => range(10).map((i) => `${t}${digit(i)}`))), { help: 'The last bank the pedals reach' }], ['select', 'Patch Select', 'System', 0x202, list('BANK/NUMBER', 'UP/DOWN'), { help: 'UP/DOWN: pedals step through the patches. BANK/NUMBER: they call a bank and a number' }], ['change', 'Patch Change', 'System', 0x203, list('Immediate', 'Wait for a NUM.'), { help: 'With BANK/NUMBER: whether a bank pedal changes the patch at once or waits for a number pedal' }],
    ['hold', 'EXP Pdl Hold', 'System', 0x204, ONOFF, { help: 'On: pedals keep their value when the patch changes' }], ['dial', 'Dial Func', 'System', 0x205, list('PATCH No.& VALUE', 'VALUE Only')], ['knobs', 'Knob Mode', 'System', 0x206, list('Immediate', 'Current Setting'), { help: 'Current Setting: a knob does nothing until it passes the stored value' }], ['jack1', 'SubCTL1 Func', 'System', 0x207, JACK], ['jack2', 'SubCTL2 Func', 'System', 0x208, JACK], ['digital', 'Digital Out Level', 'System', 0x209, DOUBLE],
    ['pitch', 'TUNER Pitch', 'Tuner', 0x000, list(...range(11).map((i) => `A = ${435 + i}Hz`))],
    ['rx', 'MIDI RX Channel', 'MIDI', 0x300, list(...CHANNELS)], ['omni', 'MIDI Omni Mode', 'MIDI', 0x301, list('Omni Off', 'Omni On')], ['tx', 'MIDI TX Channel', 'MIDI', 0x302, list(...CHANNELS, 'Channel Rx'), { help: 'Channel Rx: the same as MIDI RX Channel' }], ['sync', 'MIDI Sync Clock', 'MIDI', 0x303, list('Auto', 'Internal'), { help: 'Auto: follows MIDI clock while it comes in' }], ['pc', 'MIDI PC OUT', 'MIDI', 0x304, ONOFF, { help: 'Send a program change when a patch is selected on the unit' }],
    ...[['EXP OUT', 'the EXP pedal'], ['EXP SW OUT', 'the EXP pedal switch'], ['CTL OUT', 'the CTL pedal'], ['SubCTL1 OUT', 'SUB CTL 1'], ['SubCTL2 OUT', 'SUB CTL 2']].map(([t, x], i) => [`cc${i}`, `MIDI ${t}`, 'MIDI', 0x305 + i, OUT, { help: `The controller number that ${x} sends` }]), ['prog', 'MIDI Map Select', 'MIDI', 0x30a, list('Fix', 'Prog'), { help: 'Prog: program changes go through the program map' }],
    ...customs(6, 2, 'od', 'Overdrive', ['OD-2', 'BD-2', 'ODB-3', 'DS-1', 'MT-2', 'FUZZ'], OD_ROWS), ...customs(7, 3, 'wah', 'Wah', WAHS, WAH_ROWS),
  ],
});

// ------------------------------------------------------------------ auto slap phrases
const STEPS = 24, LAST = 7, SIGNED = range(49, -24).map((v) => (v > 0 ? `+${v}` : String(v)));
const LENGTHS = ['1/2', '1/4', '1/2T', '1/8', '1/4T', '1/16', '1/8T', 'End'], LANES = [['Pitch', range(49).map((v) => [v, SIGNED[v]])], ['Length', list(...LENGTHS)], ['Sound', list('Mute', 'Stacc', 'Full')], ['Attack', list('Less', 'Thumb', 'Pluck')]];
const usedSteps = (d) => { for (let s = 1; s < STEPS; s++) if (d[4 * s + 1] === LAST) return s; return STEPS; };
const initPhrase = () => { const d = Uint8Array.from({ length: 4 * STEPS }, (_, i) => [24, 3, 2, 1][i % 4]); d[4 * 8 + 1] = LAST; return d; };
/** A user phrase of the auto slap: steps of pitch, length, sound and attack; the length End, from the second step on, ends it. */
export const SLAP = {
  label: 'Auto slap phrase', size: 4 * STEPS, sections: [{ key: 'all', label: 'Phrase' }], note: 'The phrases User1 to User10 of the auto slap (FX-2, ASL). Open one below, then Store it.', init: initPhrase,
  params: range(STEPS).flatMap((s) => LANES.map(([t, options], i) => ({ key: `s${s + 1}_${t.toLowerCase()}`, label: `Step ${s + 1} ${t}`, group: 'Phrase', section: 'all', offset: 4 * s + i, options, control: 'list', ...(i === 1 ? { relayout: true } : {}) }))),
  fit: (src) => Uint8Array.from({ length: 4 * STEPS }, (_, i) => Math.min(i === 1 ? LAST - 1 : LANES[i % 4][1].length - 1, src[i] ?? initPhrase()[i])),
  demo: (n) => { const d = initPhrase(); [0, 0, 12, 0, 7, 10, 12, 0].forEach((x, s) => { d[4 * s] = 24 + (n % 2 ? x : -x / 2); d[4 * s + 2] = s % 3 ? 2 : 1; d[4 * s + 3] = x === 12 ? 2 : 1; }); return d; },
  groupInfo: { Phrase: { wide: true, note: 'Pitch: semitones from the string you play. Length: as notes, T is a triplet; End ends the phrase before that step.', steps: { lanes: { Pitch: 'Semitones' }, zero: { Pitch: 24, Length: 0, Sound: 0, Attack: 0 }, short: { Pitch: SIGNED, Attack: ['Less', 'Thm', 'Plk'], Sound: ['Mute', 'Stac', 'Full'] }, end: usedSteps } } },
};
