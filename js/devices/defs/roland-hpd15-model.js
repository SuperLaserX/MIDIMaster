// Roland HandSonic HPD-15 (2000): addresses, settings and first values, from its owner's manual alone (MIDI implementation p. 97-109, settings p. 35-75;
// docs/devices/roland-hpd-15.md); nothing ran in an emulator or on hardware. No DOM. Messages: tdModel in roland-td-early-model.js, model 00 2E.
//   00 xx yy zz  system and patch chains     01 00 bb zz  the patch that plays, block bb     12 pp bb zz  user patch pp
//   10 and 11    the same as 00 and 01, sent as a whole     20 ..  the user patterns, whose bytes the manual does not describe
import * as D from './roland-hpd15-data.js';
import { tdModel, instruments, wideRuns, nameText, upTo, options, ONOFF, centre, from1, one, NOTES, CHANNELS, MASTER_TUNE, wide, putWide } from './roland-td-early-model.js';

export const USERS = 80, CHAINS = 10, STEPS = 33, NAME = 10, OFF = 600, SET = 12, SOUND = 0x2b;
const two = (n) => String(n).padStart(2, '0'), LISTS = D.INSTRUMENTS.map(([c, label, t]) => [c, label, t.split('|')]);
export const NAMES = LISTS.flatMap(([, , l]) => l);
const CODES = LISTS.flatMap(([c, , l]) => l.map((_, i) => `${i < 99 ? c : c.toLowerCase()}${two((i % 99) + 1)}`)); // after L99 comes l01
let first = 0; const GROUPS = LISTS.map(([, label, l]) => { const g = [label, first]; first += l.length; return g; });
export const PADS = ['A', 'B', 'C'].flatMap((s) => upTo(5).map((i) => `${s}${i + 1}`));
export const I = instruments(NAMES, GROUPS, OFF);
/** The pedal can also play what a pad has: numbers after Off. */
const PEDAL = instruments([...NAMES, 'Off', ...PADS.map((p) => `PEDAL(${p})`)], [...GROUPS, ['Off', OFF], ['As a pad', OFF + 1]]);
export const instText = (n) => (n < OFF ? `${CODES[n]} ${NAMES[n]}` : n === OFF ? 'Off' : `PEDAL(${PADS[n - OFF - 1]})`);

// ---------------------------------------------------------------- the 21 sounds of a patch
const EFFECT = 0x18, LFO = 8, COMMON = 0x15, AT_SOUNDS = 3 * SET;
/** In the order of their addresses 10h-24h. */
export const SOUNDS = [
  ...PADS.map((label, i) => ({ label, kind: 'pad', pattern: i > 4 })), { label: 'Pedal', kind: 'pedal' }, { label: 'D Beam', kind: 'beam' }, { label: 'Ribbon L', kind: 'ribbon' }, { label: 'Ribbon R', kind: 'ribbon' }, { label: 'Trig 1', kind: 'pad' }, { label: 'Trig 2', kind: 'pad' },
].map((s, i) => ({ ...s, at: AT_SOUNDS + i * SOUND, section: `s${i}` }));
export const FX = AT_SOUNDS + SOUNDS.length * SOUND, LFO_AT = FX + EFFECT, COM = LFO_AT + LFO, SIZE = COM + COMMON;
const BLOCKS = [[0, SET], [1, SET], [2, SET], ...SOUNDS.map((_, i) => [0x10 + i, SOUND]), [0x30, EFFECT], [0x38, LFO], [0x40, COMMON]];

const plus = (v) => (v > 0 ? `+${v}` : String(v)), V = { min: 0, max: 127 }, DECAY = centre(0, 62, 31), list = (names, more) => ({ options: names.map((t, i) => [i, t]), ...more });
/** A value of 0-127 for which the manual gives only what the display shows, not the steps between. */
const raw = (range) => ({ ...V, help: `The unit shows ${range}` });
const panText = (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`), panRead = (t) => { const m = /^\s*([LR])\s*(\d+)/i.exec(t); return m ? 64 + (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]) : 64; };
const PAN = { nibbles: 2, min: 1, max: 129, format: (v) => (v > 127 ? ['Random', 'Alternate'][v - 128] : panText(v)), parse: (t) => (/^\s*ra/i.test(t) ? 128 : /^\s*a/i.test(t) ? 129 : panRead(t)), help: 'After R63: Random and Alternate, another place at each hit' };
const cents = (step) => ({ min: 0, max: 4800 / step, format: (v) => `${plus(v * step - 2400)} cent`, parse: (t) => Math.round((parseFloat(t) + 2400) / step) });
const CURVES = options('Linear|Exp1|Exp2|Log1|Log2|Spline|Loud1|Loud2'), VELOCITY = [...CURVES, ...upTo(16).map((i) => [8 + i, `Fix${i + 1}`])];
const MODES = { pad: 'Shot|Gate|Trig', pedal: 'Shot|Gate|Scrape|Scrp1Wy', beam: 'Move|MovGate|Touch|TchGate|Scrape|Scrp1Wy', ribbon: 'Move|MovGate|Touch|TchGate|Scrape' };
const TX = 'OFF|Level -|Level +|Decay -|Decay +|Cutoff|Resonance|Color 1|Color 2|RevSend -|RevSend +|LFO Rate|LFO Pitch|LFO Fltr|LFO Amp|LFO Pc&Rt|LFO Ft&Rt|LFO Am&Rt|MFX Ctrl1|MFX Ctrl2|MFX Ctrl3|RollSpeed|Tempo -|Tempo +|Turntable';
const SENDS = { pad: 'OFF|LFO Pitch|LFO Fltr|LFO Amp|MFX Ctrl1|MFX Ctrl2|MFX Ctrl3', ribbon: TX, pedal: `${TX}|Play/Stop`, beam: `${TX}|Play/Stop` };
const PATTERN_LIST = [[0, 'OFF'], ...D.PATTERNS.map((n, i) => [i + 1, `P${two(i + 1)} ${n}`]), ...upTo(99).map((i) => [100 + i, `U${two(i + 1)}`])];

function sound(s, i) {
  const o = s.at, g = `${s.label} sound`, c = `${s.label} control`, m = `${s.label} MIDI`, x = `${s.label} pattern`, sec = s.section, k = (n) => `s${i}.${n}`, pedal = s.kind === 'pedal', onoff = { options: ONOFF };
  const inst = (pedal ? PEDAL : I).voice(`s${i}`, o, g, sec, pedal ? { max: OFF + 15 } : {});
  return [
    ...inst.map((p) => (p.key.endsWith('.0') ? { ...p, format: instText, dynamic: (d) => ({ options: p.dynamic(d).options.map(([n]) => [n, instText(n)]) }) } : p)),
    one(k(8), 'Level', o + 8, g, sec, V), one(k(9), 'Pan', o + 9, g, sec, PAN), one(k(4), 'Pitch', o + 4, g, sec, { nibbles: 4, ...cents(1), help: '100 cent is a semitone' }), one(k(11), 'Decay', o + 11, g, sec, DECAY),
    one(k(13), 'Color', o + 13, g, sec, DECAY), one(k(12), 'Sweep', o + 12, g, sec, { ...DECAY, help: '+: the pitch falls. -: it rises' }), one(k(14), 'Reverb send', o + 14, g, sec, V), one(k(15), 'Multi-effects and LFO', o + 15, g, sec, onoff),
    one(k(16), 'Trigger mode', o + 16, g, sec, { options: options(MODES[s.kind]) }), one(k(17), 'Velocity curve', o + 17, g, sec, { options: VELOCITY, help: 'Fix: the same volume at every hit' }),
    ...(i < 15 ? [one(k(18), 'Roll', o + 18, g, sec, { ...onoff, help: 'Repeats the sound while ROLL/HOLD is lit' })] : []),
    one(k(32), 'Receive mute', o + 32, c, sec, onoff), one(k(31), 'Receive pitch', o + 31, c, sec, list([...upTo(24).map((v) => String(v - 24)), 'OFF', ...upTo(24).map((v) => `+${v + 1}`), 'Random'], { help: 'How far pitch control from another pad moves the pitch' })),
    one(k(30), 'Receive control', o + 30, c, sec, onoff), one(k(33), 'Receive its own', o + 33, c, sec, onoff), one(k(29), 'Send mute', o + 29, c, sec, onoff), one(k(28), 'Send pitch', o + 28, c, sec, onoff),
    one(k(27), 'Send control', o + 27, c, sec, { options: options(SENDS[s.kind]) }), ...(s.kind === 'pad' ? [] : [one(k(34), 'Controller type', o + 34, c, sec, { options: options('Posit|Speed'), help: 'What is sent: the position of the hand or its speed' })]),
    one(k(35), 'Note', o + 35, m, sec, { nibbles: 2, options: [[0, 'OFF'], ...NOTES.map(([v, t]) => [v + 1, t])], help: 'The note it sends, and the note that plays it' }), one(k(37), 'Gate time', o + 37, m, sec, { min: 0, max: 79, format: (v) => `${((v + 1) / 10).toFixed(1)} s`, parse: (t) => Math.round(parseFloat(t) * 10) - 1 }),
    ...(s.pattern ? [
      one(k(38), 'Pattern', o + 38, x, sec, { nibbles: 2, options: PATTERN_LIST, help: 'A hit starts it' }), one(k(40), 'Tempo', o + 40, x, sec, { nibbles: 2, min: 0, max: 220, format: (v) => String(v + 20), parse: (t) => Math.round(parseFloat(t)) - 20 }), one(k(42), 'Level', o + 42, x, sec, V),
    ] : []),
  ];
}
const padSet = (s, i) => {
  const o = i * SET, g = `Pads ${s}1-${s}5`, k = (n) => `set${i}.${n}`;
  return [
    one(k(0), 'Instruments', o, g, 'sets', { nibbles: 2, ...list(D.PAD_SETS, { help: 'Five sounds at once. Read the patch again to see what the pads have then' }) }), one(k(6), 'Level', o + 6, g, 'sets', V), one(k(7), 'Pan', o + 7, g, 'sets', PAN), one(k(2), 'Pitch', o + 2, g, 'sets', { nibbles: 4, ...cents(5) }),
    one(k(9), 'Decay', o + 9, g, 'sets', DECAY), one(k(10), 'Reverb send', o + 10, g, 'sets', V), one(k(11), 'Multi-effects and LFO', o + 11, g, 'sets', { options: options('OFF|ON|PadData'), help: 'PadData: as each pad says' }),
  ];
};

// ---------------------------------------------------------------- effects
const pick = (t) => ({ options: options(t) }), DAMP = pick('200 Hz|250 Hz|315 Hz|400 Hz|500 Hz|630 Hz|800 Hz|1 kHz|1.25 kHz|1.6 kHz|2 kHz|2.5 kHz|3.15 kHz|4 kHz|5 kHz|6.3 kHz|8 kHz|THRU');
const RATE = raw('0.05 to 10.0 Hz'), PRE = raw('0.0 to 100 ms'), PHASE = raw('0 to 180 degrees'), LONG = raw('0.0 to 500 ms'), CUT = raw('200 Hz to 8 kHz'), MIDF = raw('100 Hz to 12.5 kHz'), tap = (range) => raw(`${range} ms, then note values`);
// lists and small ranges are counted from 0, as everywhere else in the address map: assumed, the manual gives only 0-127 for these bytes
const GAIN = { ...centre(0, 30, 15), unit: 'dB' }, TONE = centre(0, 30, 15), FPAN = { min: 1, max: 127, format: panText, parse: panRead }, BACK = { min: 0, max: 98, format: (v) => `${plus(2 * v - 98)}%`, parse: (t) => Math.round((parseFloat(t) + 98) / 2) };
const Q = pick('0.5|1.0|2.0|4.0|8.0'), FILTER = pick('OFF|LPF|HPF'), TURN = pick('NORMAL|INVERSE'), MODE = pick('NORMAL|CROSS'), LEVELS = [['Effect level', V], ['Direct level', V]], DRIVE = [['Drive', V], ['Character', from1(4)], ['Pan', FPAN]];
const three = (r) => [['Delay center', tap(r)], ['Delay left', tap(r)], ['Delay right', tap(r)], ['Feedback', BACK], ['Center level', V], ['Left level', V], ['Right level', V], ['HF damp', DAMP], ['Tone', TONE], ...LEVELS];
const four = (r) => [...upTo(4).map((i) => [`Delay ${i + 1}`, tap(r)]), ...upTo(4).map((i) => [`Level ${i + 1}`, V]), ['Feedback', BACK], ['HF damp', DAMP], ...LEVELS];
/** The multi-effects in the order of their numbers, each with its settings in the order of the manual's text (p. 41-51). */
export const ALGORITHMS = [
  ['Stereo EQ', [['Low frequency', pick('100 Hz|200 Hz|400 Hz')], ['Low gain', GAIN], ['Mid 1 frequency', MIDF], ['Mid 1 Q', Q], ['Mid 1 gain', GAIN], ['Mid 2 frequency', MIDF], ['Mid 2 Q', Q], ['Mid 2 gain', GAIN], ['High frequency', pick('4 kHz|8 kHz|12.5 kHz')], ['High gain', GAIN], ['Total level', GAIN]]],
  ['CompLimiter', [['Threshold', V], ['Ratio', raw('1:1 to 100:1 and infinite:1')], ['Attack', V], ['Release', V], ['Pan', FPAN], ['Total level', GAIN]]],
  ['Enhancer', [['Sensitivity', V], ['Mix', V], ['Low gain', GAIN], ['High gain', GAIN]]],
  ['Spectrum', [...['500 Hz', '1 kHz', '1.25 kHz', '3.15 kHz', '4 kHz'].map((t, i) => [`Band ${i + 1}`, { ...GAIN, help: `The level at ${t}` }]), ['Width', from1(5)], ['Pan', FPAN], ['Total level', GAIN]]],
  ['Isolator', [['Low level', V], ['Mid level', V], ['High level', V], ['Pan', FPAN], ['Total level', GAIN]]],
  ['DynamicFltr', [['Filter type', pick('LPF|BPF')], ['Sensitivity', V], ['Manual', V], ['Peak', V], ['Pan', FPAN]]],
  ['Sustainer', [['Attack', V], ['Sustain', V], ['Pan', FPAN], ['Total level', GAIN]]],
  ['Overdrive', DRIVE], ['Distortion', DRIVE],
  ['Lo-Fi', [['Bit down', pick('0|1|2|3|4|5|6|7')], ['Sample rate down', pick('32|16|8|4')], ['Low gain', GAIN], ['High gain', GAIN], ['Output', pick('Mono|Stereo')]]],
  ['RingModltr', [['Frequency', V], ['Character', V], ...LEVELS]],
  ['Stereo Cho', [['Pre delay', PRE], ['Rate', RATE], ['Depth', V], ['Phase', PHASE], ['Filter type', FILTER], ['Cutoff', CUT], ...LEVELS]],
  ['TetraChorus', [['Pre delay', PRE], ['Rate', RATE], ['Depth', V], ['Pre delay deviation', { min: 0, max: 20 }], ['Depth deviation', centre(0, 40, 20)], ['Pan deviation', { min: 0, max: 20 }], ...LEVELS]],
  ['TremoloCho', [['Pre delay', PRE], ['Chorus rate', RATE], ['Chorus depth', V], ['Tremolo phase', PHASE], ['Tremolo rate', RATE], ['Tremolo depth', V], ...LEVELS]],
  ['Space D', [['Pre delay', PRE], ['Rate', RATE], ['Depth', V], ['Phase', PHASE], ['Tone', TONE], ...LEVELS]],
  ['Stereo Fln', [['Pre delay', PRE], ['Rate', RATE], ['Depth', V], ['Feedback', BACK], ['Phase', PHASE], ['Filter type', FILTER], ['Cutoff', CUT], ...LEVELS]],
  ['StepFlanger', [['Pre delay', PRE], ['Rate', RATE], ['Depth', V], ['Feedback', BACK], ['Phase', PHASE], ['Step rate', raw('0.05 to 10.0 Hz, then note values')], ...LEVELS]],
  ['Phaser', [['Manual', raw('100 Hz to 8 kHz')], ['Rate', RATE], ['Depth', V], ['Resonance', V], ['Mix', V], ['Pan', FPAN]]],
  ['FbackPitch', [['Coarse', { ...centre(0, 36, 24), help: 'In semitones' }], ['Fine', raw('-100 to +100 cent')], ['Pan', FPAN], ['Pre delay', LONG], ['Mode', from1(5)], ['Feedback', BACK], ['Tone', TONE], ...LEVELS]],
  ['StereoDelay', [['Delay left', LONG], ['Delay right', LONG], ['Feedback', BACK], ['Feedback mode', MODE], ['Phase left', TURN], ['Phase right', TURN], ['HF damp', DAMP], ['Tone', TONE], ...LEVELS]],
  ['Mod Delay', [['Delay left', LONG], ['Delay right', LONG], ['Feedback', BACK], ['Feedback mode', MODE], ['Rate', RATE], ['Depth', V], ['Phase', PHASE], ['HF damp', DAMP], ['Tone', TONE], ...LEVELS]],
  ['TimeCtrlDly', [['Delay', raw('200 to 1000 ms')], ['Acceleration', { min: 0, max: 15 }], ['Feedback', BACK], ['HF damp', DAMP], ['Pan', FPAN], ['Tone', TONE], ...LEVELS]],
  ['3TapDlySht', three('20 to 600')], ['3TapDlyLng', three('200 to 1000')], ['4TapDlySht', four('20 to 600')], ['4TapDlyLng', four('200 to 1000')],
  ['AdvanceRev', [['Type', pick('ROOM1|ROOM2|STAGE|PLATE|HALL1|HALL2')], ['Pre delay', PRE], ['Time', V], ['HF damp', DAMP], ...LEVELS]],
  ['GateReverb', [['Type', pick('NORMAL|REVERSE|SWEEP1|SWEEP2')], ['Pre delay', PRE], ['Gate time', raw('5 to 500 ms')], ...LEVELS]],
];
const FX_TYPES = 'Low Boost|Low Cut|Mid Boost|Mid Cut|High Boost|High Cut|Limiter|Compressor|ComPRESSED!|Enhancer|Radio|OnAir|TiledRoom|Outside|NoHighs|Only Lows|Only Mids|Only Highs|DynamicFltr|Ctrl Wah|Sustainer|RadioOD|SmallOD|BigOD|LoudOD|RadioDST|SmallDST|BigDST|LoudDST|Lo-Fi|Lo-Fi(mono)|RingModltr|Bell|Buzz|MetalBar|Stereo Cho|Glossy Cho|Phasy Cho|TetraChorus|Bamboo Cho|TremoloCho|Giddy Cho|Sigh Cho|Space D|Stereo Fln|Wind Fln|Grumble Fln|Jet Fln|StepFlanger|AnalogCyber|Phaser|Rubbing|Arpeggio|Warp|Bandit|PitchShift|StereoDelay|Doubling|Booming|RhythmDly1|RhythmDly2|Mod Delay|CrossModDly|TimeCtrlDly|3TapDlySht|3RhythmSht|3TapDlyLng|3RhythmLng|3TempoDly|4TapDlySht|4RhythmSht|4TapDlyLng|4RhythmLng|4TempoDly|SoftRoom|HardRoom|RoomCorner|Stage|Plate|Hall"A"|Hall"B"|Tunnel|Stadium|GateReverb|ReverseGate';
const REVERBS = 'OFF|WarmRoom|DarkRoom|BrightRoom|Club|GymStage|Underground|ThinPlate|ThickPlate|EmptyHall|BigTube|RichAmb|ShortDelay|MedDelay|LongDelay|PanDelaySht|PanDelayMed|PanDelayLng';
const FROM_TYPE = 'On the unit, a type brings settings of its own. Read the patch again to see them', r = 'Reverb', mfx = 'Multi-effects';
const effects = [
  one('rtype', 'Type', FX, r, 'fx', { ...pick(REVERBS), help: FROM_TYPE }), one('ralgo', 'Algorithm', FX + 2, r, 'fx', { ...pick('OFF|Room1|Room2|Stage|Plate|Hall1|Hall2|Delay|PanDly'), relayout: true }), one('rlevel', 'Level', FX + 3, r, 'fx', V),
  one('rtime', 'Time', FX + 4, r, 'fx', V), one('rdamp', 'HF damp', FX + 5, r, 'fx', DAMP), one('rback', 'Delay feedback', FX + 6, r, 'fx', { ...V, dynamic: (d) => (d[FX + 2] > 6 ? {} : { hidden: true }) }),
  one('mtype', 'Type', FX + 7, mfx, 'fx', { ...pick(FX_TYPES), help: FROM_TYPE }), one('malgo', 'Algorithm', FX + 9, mfx, 'fx', { options: ALGORITHMS.map(([t], i) => [i, t]), relayout: true, help: 'It decides what the settings below are' }),
  one('mdepth', 'Depth', FX + 8, mfx, 'fx', { ...V, help: 'The depth of the simple edit mode (EZ Edit)' }), one('mout', 'Output volume', FX + 10, mfx, 'fx', V), one('msend', 'Reverb send', FX + 11, mfx, 'fx', V),
  ...upTo(12).map((i) => one(`m${i}`, `Setting ${i + 1}`, FX + 12 + i, 'Multi-effects settings', 'fx', { ...V, dynamic: (d) => { const p = ALGORITHMS[d[FX + 9]]?.[1][i]; return p ? { label: p[0], ...p[1] } : { hidden: true }; } })),
  one('lwave', 'Waveform', LFO_AT, 'LFO', 'lfo', pick('OFF|Triangl|Sine|SawRise|SawFall|Square|Trape|Smp&Hld|Random|Chaos')), ...['Rate', 'Pitch depth', 'Filter depth', 'Volume depth', 'Effect depth'].map((t, i) => one(`l${i + 1}`, t, LFO_AT + 1 + i, 'LFO', 'lfo', V)),
  one('l6', 'Middle knob', LFO_AT + 6, 'Realtime modify knobs', 'lfo', pick('PITCH|EFFECT')), one('l7', 'Right knob', LFO_AT + 7, 'Realtime modify knobs', 'lfo', pick('FILTER|AMP')),
];
export const SPEEDS = [...[...upTo(21).map((i) => 1 + i / 10), ...upTo(65).map((i) => 3.2 + i / 5), ...upTo(8).map((i) => 16.5 + i / 2)].map((v) => v.toFixed(1)), ...upTo(18).map((i) => String(21 + i)), ...upTo(6).map((i) => String(40 + 2 * i)), ...'1/2|1/3|1/4|1/6|1/8|1/12|1/16|1/24|1/32|1/48'.split('|')];
const common = [
  one('volume', 'Volume', COM, 'Patch', 'patch', V), one('reso', 'Resonance limit', COM + 1, 'Patch', 'patch', { min: 50, max: 127, format: (v) => (v === 127 ? 'OFF' : String(v)), parse: (t) => (/off/i.test(t) ? 127 : Math.round(Number(t))), help: 'OFF can be loud' }),
  one('sens', 'Played with', COM + 9, 'Patch', 'patch', { ...pick('Hand1|Hand2|Fing1|Fing2'), help: '2 is more sensitive than 1. For sticks: Fing1 or Fing2' }), one('roll', 'Roll speed', COM + 10, 'Patch', 'patch', list(SPEEDS, { control: 'list', help: 'Hits in a second, or a part of a note at the tempo of the sequencer' })),
  ...[['D Beam sound', 2], ['D Beam control', 3], ['Ribbon L sound', 4], ['Ribbon L hold', 5], ['Ribbon R sound', 6], ['Ribbon R hold', 7], ['Multi-effects', 8]].map(([t, o]) => one(`c${o}`, t, COM + o, 'Switches', 'patch', { options: ONOFF })),
];
export const PATCH_PARAMS = [...SOUNDS.flatMap(sound), ...['A', 'B', 'C'].flatMap(padSet), ...effects, ...common];
const byKey = new Map(PATCH_PARAMS.map((p) => [p.key, p]));
export const soundParam = (i, key) => byKey.get(`s${i}.${key}`);
export const name = nameText(COM + 11, NAME);

// ---------------------------------------------------------------- system and chains
const FOOT_AT = 13, MIDI_AT = 15, CTRL_AT = 22, PAD_AT = 29, TRIG_AT = PAD_AT + 60, SYSTEM = TRIG_AT + 18; // after the 13 bytes of UTILITY
export const PAD_CH = MIDI_AT + 4;
const TWO_MS = { min: 0, max: 32, format: (v) => `${2 * v} ms`, parse: (t) => Math.round(parseFloat(t) / 2) }, THRESHOLD = { options: upTo(16).map((i) => [i + 1, String(i + 1)]), help: 'Softer hits are ignored' }, FOOT = pick('OFF|PATCH DOWN|PATCH UP|REV OFF/ON|M-FX OFF/ON|ROLL/HOLD|PLAY/STOP|Mdfy SEL DN|Mdfy SEL UP');
export const SYSTEM_PARAMS = [
  one('contrast', 'LCD contrast', 0, 'Utility', 'main', from1(16)), one('beep', 'Beep level', 1, 'Utility', 'main', { min: 0, max: 15 }), one('lock', 'Dial lock', 2, 'Utility', 'main', { options: ONOFF, help: 'ON: the dial does not change the patch' }), one('power', 'Power on', 3, 'Utility', 'main', { ...pick('RESET|LAST'), help: 'RESET: starts with P0101. LAST: with the last patch' }),
  one('chase', 'Pad chase', 4, 'Utility', 'main', { options: ONOFF, help: 'ON: the pad you hit is the one to edit' }), one('rollsync', 'Roll sync', 5, 'Utility', 'main', { options: ONOFF }), one('sync', 'Sequencer sync', 6, 'Utility', 'main', { ...pick('Int|Ext|Remote'), help: 'Ext: the tempo comes over MIDI. Remote: only start and stop' }), one('tune', 'Master tune', 9, 'Utility', 'main', MASTER_TUNE),
  one('pedal', 'Pedal', 8, 'Pedals', 'main', pick('EXP PEDAL|HI-HAT|SW +|SW -')), one('foot1', 'Foot switch 1', FOOT_AT, 'Pedals', 'main', FOOT), one('foot2', 'Foot switch 2', FOOT_AT + 1, 'Pedals', 'main', FOOT),
  ...['Melody 1', 'Melody 2', 'Percussion 1', 'Percussion 2', 'Pads'].map((t, i) => one(`ch${i}`, `${t} channel`, MIDI_AT + i, 'MIDI', 'main', { options: CHANNELS })), one('local', 'Local control', MIDI_AT + 5, 'MIDI', 'main', { options: ONOFF }), one('thru', 'Soft thru', MIDI_AT + 6, 'MIDI', 'main', { options: ONOFF }),
  one('thin', 'Data thin', CTRL_AT, 'Controllers', 'main', { ...pick('OFF|1|2'), help: 'Sends less data from the controllers' }), one('edgel', 'Edge level', CTRL_AT + 1, 'Controllers', 'main', from1(16)), one('edgea', 'Edge area', CTRL_AT + 2, 'Controllers', 'main', from1(16)), one('beamc', 'D Beam curve', CTRL_AT + 4, 'Controllers', 'main', from1(5)), one('beams', 'D Beam sensitivity', CTRL_AT + 6, 'Controllers', 'main', V),
  ...PADS.flatMap((p, i) => [['Sensitivity', from1(16)], ['Threshold', THRESHOLD], ['Mask time', { ...TWO_MS, help: 'No second hit in this time' }], ['Pressure sensitivity', from1(16)]].map(([t, v], k) => one(`p${i}.${k}`, t, PAD_AT + 4 * i + k, `Pad ${p}`, 'pads', v))),
  one('trigm', 'Input mode', TRIG_AT, 'Trigger input', 'trig', { ...pick('HD/RM|TRIGx2'), help: 'HD/RM: one pad with a rim. TRIGx2: two pads' }), one('rim', 'Rim sensitivity', TRIG_AT + 1, 'Trigger input', 'trig', list(['OFF', ...upTo(15).map((i) => String(i + 1))])),
  ...[0, 1].flatMap((t) => [
    ['Type', pick('PD-5|PD-7|PD-9|PD-80|PD-80R|PD-100|PD-120|P-1|P-2|KD-7|KD-80|KD-120|K-1|K-2|KICK|SNARE|TOM|FLOOR|SW +|SW -')], ['Sensitivity', from1(16)], ['Curve', { options: CURVES }], ['Threshold', THRESHOLD], ['Scan time', pick('1 ms|2 ms|3 ms')], ['Retrigger cancel', from1(16)], ['Mask time', TWO_MS],
    ['Crosstalk cancel', pick('OFF|20%|25%|30%|35%|40%|45%|50%|55%|60%|65%|70%|75%|80%')],
  ].map(([x, v], k) => one(`t${t}.${k}`, x, TRIG_AT + 2 + 8 * t + k, `Trigger ${t + 1}`, 'trig', v))),
];
const LOOP = 250, END = 251, ENDS = [...upTo(CHAINS).map((i) => [240 + i, `JUMP TO CH${two(i + 1)}`]), [LOOP, 'LOOP'], [END, 'END']];
export const userNo = (i) => `U${two((i >> 3) + 1)}${two((i & 7) + 1)}`;
/** What a step can be; the last one takes only an ending. names: Map of the user patches read, or null. */
export const stepList = (last, names) => (last ? ENDS : [...D.PRESETS.map((t, i) => [i, t]), ...upTo(USERS).map((i) => [160 + i, `${userNo(i)} ${names?.get(i) ?? ''}`.trim()]), ...ENDS]);
export const CHAIN_PARAMS = upTo(STEPS).map((i) => one(`c${i}`, `Step ${i + 1}`, 2 * i, 'Steps', 'steps', { nibbles: 2, options: stepList(i === STEPS - 1) }));

// ---------------------------------------------------------------- messages
const patchRuns = [...wideRuns(PATCH_PARAMS), [COM + 11, NAME]];
export const M = tdModel({
  name: 'HPD-15', model: [0x00, 0x2e], alias: { 0x10: 0x00, 0x11: 0x01 },
  objects: {
    temp: { word: 'patch that plays', runs: patchRuns, count: 1, blocks: () => BLOCKS.map(([b, n]) => [[1, 0, b], n]) },
    patch: { word: 'patch', runs: patchRuns, count: USERS, blocks: (p) => BLOCKS.map(([b, n]) => [[0x12, p, b], n]) },
    system: { count: 1, word: 'system', runs: wideRuns(SYSTEM_PARAMS), blocks: () => [[[0, 0, 0], 13], [[0, 1, 0], 2], [[0, 2, 0], 7], [[0, 3, 0], 7], ...PADS.map((_, i) => [[0, 4, i], 4]), [[0, 5, 0], 2], [[0, 5, 1], 8], [[0, 5, 2], 8]] },
    chain: { count: CHAINS, word: 'patch chain', runs: wideRuns(CHAIN_PARAMS), blocks: (g) => [[[0, 6, g], 2 * STEPS]] },
  },
  bulk: (key, n) => (key === 'temp' ? [[0x11, 0, 0, 0], [1, 0, 0, 0]] : key === 'patch' ? [[0x12, n, 0, 0], [0, 1, 0, 0]] : null),
});
/** The same data to the address for whole objects. */
export const whole = (msgs) => msgs.map((m) => { const b = m.slice(M.HEAD + 1, -2); b[0] += 0x10; return M.message(m[2], m[M.HEAD], b); });

// ---------------------------------------------------------------- first values: our own, not the unit's
const FIRST = [['Dry Hard Kik', 36], ['Beech Snare', 38], ['Pure CHH', 42], ['Pure OHH', 46], ['Crash Cymbal', 49], ['Vintage Tom2', 41], ['Vintage Tom1', 45], ['Room Tom 1', 48], ['Ride Cymbal', 51], ['Amb CrossStk', 37], ['Hand Clap 1', 39], ['Cowbell 1', 56], ['Bongo Hi', 60], ['Conga Hi', 63], ['Conga Lo', 64], ['Pure Hi-Hat', 44], ['Tree Chimes', 84], ['Guiro Long', 74], ['Guiro Short', 73], ['Jazz Kick', 35], ['Concert Snr', 40]].map(([t, note]) => [NAMES.indexOf(t), note]);
export const FIRST_NOTES = FIRST.map(([, n]) => n);
const pair = (d, at, v) => { d[at] = v >> 4; d[at + 1] = v & 15; };
export const noteOf = (d, at) => ((d[at + 35] << 4) | d[at + 36]) - 1, putNote = (d, at, n) => pair(d, at + 35, n + 1), panAt = (d, at) => (d[at + 9] << 4) | d[at + 10], putPan = (d, at, v) => pair(d, at + 9, v);
export function firstPatch() {
  const d = new Uint8Array(SIZE);
  for (const i of [0, 1, 2]) { putWide(d, i * SET + 2, 480); d.set([100, 4, 0, 31, 40, 2], i * SET + 6); }
  SOUNDS.forEach((s, i) => {
    putWide(d, s.at, FIRST[i][0]); putWide(d, s.at + 4, 2400); d.set([100, 4, 0, 31, 31, 31, 40], s.at + 8); d[s.at + 18] = i < 15 ? 1 : 0; d[s.at + 31] = 24; putNote(d, s.at, FIRST[i][1]);
    if (s.pattern) { pair(d, s.at + 40, 100); d[s.at + 42] = 100; }
  });
  d.set([4, 0, 1, 80, 64, 17, 0], FX); d.set([35, 64, 11, 100, 30, 10, 40, 64, 100, 0, 64, 100, 100], FX + 7); // Club; Stereo Cho
  d[LFO_AT + 1] = 64; d.set([100, 100, 1, 1, 1, 0, 1, 0, 1, 0, 59], COM); return name.put(d, 'New patch');
}
export function firstSystem() {
  const d = new Uint8Array(SYSTEM); d.set([7, 8, 0, 0, 1], 0); pair(d, 11, 247); d.set([2, 1], FOOT_AT); d.set([0, 1, 10, 11, 9, 1, 0], MIDI_AT); d.set([1, 7, 7, 0, 2, 0, 64], CTRL_AT); // 440.0 Hz
  PADS.forEach((_, i) => d.set([7, 2, 4, 7], PAD_AT + 4 * i)); d.set([1, 8], TRIG_AT); [0, 1].forEach((t) => d.set([1, 7, 0, 2, 0, 0, 4, 0], TRIG_AT + 2 + 8 * t)); return d;
}
export const firstChain = () => { const d = new Uint8Array(2 * STEPS); for (let i = 0; i < STEPS; i++) pair(d, 2 * i, END); return d; };
/** The instrument for a note of a drum kit from elsewhere. */
export const forNote = (note) => FIRST.reduce((a, b) => (Math.abs(b[1] - note) < Math.abs(a[1] - note) ? b : a))[0];
export { wide, putWide, pair, D };
