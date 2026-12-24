// Effects of the Akai S5000 / S6000 (the optional EB20 board), as OS 2.14 shows them: two multi effects of six stages and two
// reverbs. Ranges and texts were read from its screen while each value was set over MIDI (docs/devices/akai-s5000.md).
const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const CHANNELS = ['MULTIFX 1', 'MULTIFX 2', 'REVERB 3', 'REVERB 4'];
/** The stages of a multi effect, and of a reverb; the types each can have. */
export const SLOT_NAMES = [['R/MOD DIST', 'EQ', 'MOD FX', 'DELAY/ECHO', 'REVERB', 'OUTPUT'], ['Input', 'REVERB']];
export const SLOT_TYPES = [[[1], [9], [2, 3, 4, 5, 6, 7, 8], [10, 11, 12, 13], [14], [15]], [[16], [14]]];
/** Its frequencies: steps of a list from 10 Hz to 20 kHz. */
export const FREQS = ['10', '11', '13', '14', '16', '18', '20', '22', '25', '28', '32', '36', '40', '45', '50', '56', '63', '70', '80', '90', '100', '110', '130', '140', '160', '180', '200', '220', '250', '280', '320', '360', '400', '450', '500', '560', '630', '700', '800', '900',
  '1k0', '1k1', '1k3', '1k4', '1k6', '1k8', '2k0', '2k2', '2k5', '2k8', '3k2', '3k6', '4k0', '4k5', '5k0', '5k6', '6k3', '7k0', '8k0', '9k0', '10k', '11k', '13k', '14k', '16k', '18k', '20k'].map((t) => `${t} Hz`);
const PAN = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'MID');
const PRE = ['PRE', 'POST'], CH32 = Array.from({ length: 32 }, (_, i) => `${(i % 16) + 1}${i < 16 ? 'A' : 'B'}`);
/** Per parameter: name, lowest, highest, value a new multi has, how it is shown: '+' signed, '1' tenths, 'f' frequency, 'p' pan, a list, or a unit. */
const LFO3 = [['Rate', 0, 99, 15, '1'], ['Depth', 0, 100, 25], ['Feedback', -50, 50, 0, '+']];
const delay = (top) => [['Delay Time', 0, top, 0, ' mS'], ['Feedback', 0, 100, 0, ' %'], ['HF Damping', 20, 66, 66, 'f'], ['Ping Pong', -50, 50, 0, '+'], ['Fdback Monitor', 0, 1, 0, PRE]];
export const TYPES = {
  1: { name: 'R/MOD DIST', params: [['Distortion', 0, 100, 0], ['Output Level', 0, 100, 100], ['RMod Frequency', 1, 5000, 2000, ' Hz'], ['RMod Depth', 0, 100, 0]] },
  2: { name: 'CHORUS', params: LFO3 }, 3: { name: 'FLANGE', params: LFO3 }, 4: { name: 'PHASE', params: LFO3 },
  5: { name: 'ROTARY SPKRS', params: [['Speed 1', 0, 99, 5, '1'], ['Speed 2', 0, 99, 65, '1'], ['Acceleration', 0, 99, 20, '1'], ['Depth/Width', 0, 100, 50], ['Init Speed', 0, 1, 0, ['SPEED1', 'SPEED2']], ['Midi Control', 0, 127, 1], ['Control Mode', 0, 1, 0, ['LEVEL', 'TOGGLE']], ['Midi Channel', 0, 31, 0, CH32]] },
  6: { name: 'FMOD/AUTOPAN', params: [['FMod Rate', 0, 99, 5, '1'], ['FMod Depth', 0, 100, 0], ['FMod Fdback', 0, 100, 0], ['AMod Rate', 0, 99, 5, '1'], ['AMod Depth', 0, 100, 100], ['AMod Mode', 0, 3, 0, ['PAN', 'L~R', 'R~L', 'TREMOLO']]] },
  7: { name: 'PITCH SHIFT', params: [['Left Semitone', -50, 50, -12, '+'], ['Left Fine', -50, 50, 0, '+'], ['Right Semitone', -50, 50, 12, '+'], ['Right Fine', -50, 50, 0, '+']] },
  8: { name: 'PITCH + FBACK', params: [['Left Semitone', -50, 50, -12, '+'], ['Left Fine', -50, 50, 0, '+'], ['Left Delay', 0, 275, 0], ['Left Feedback', 0, 100, 0], ['Right Semitone', -50, 50, 12, '+'], ['Right Fine', -50, 50, 0, '+'], ['Right Delay', 0, 275, 0], ['Right Feedback', 0, 100, 0]] },
  9: { name: 'EQ', params: [['Low Freq', 4, 34, 25, 'f'], ['LF Gain', -37, 12, 0, ' dB'], ['LMid Freq', 12, 56, 26, 'f'], ['LMid Gain', -37, 12, -37, ' dB'], ['LMid Width', 0, 100, 50], ['HMid Freq', 12, 56, 40, 'f'], ['HMid Gain', -37, 12, -37, ' dB'], ['HMid Width', 0, 100, 50], ['High Freq', 34, 64, 46, 'f'], ['HF Gain', -37, 12, 0, ' dB'],
    ['LMid LFO Rate', 0, 99, 5, '1'], ['LMid Mod Dep', 0, 100, 0], ['HMid LFO Rate', 0, 99, 5, '1'], ['HMid Mod Dep', 0, 100, 0]] },
  10: { name: 'MONO LEFT', params: delay(670) }, 11: { name: 'MONO L+R', params: delay(670) }, 12: { name: 'XOVER L&R', params: delay(335) },
  13: { name: 'STEREO', params: [['L Delay Time', 0, 335, 0, ' mS'], ['L Feedback', 0, 100, 0, ' %'], ['L HF Damping', 20, 66, 66, 'f'], ['R Delay Time', 0, 335, 0, ' mS'], ['R Feedback', 0, 100, 0, ' %'], ['R HF Damping', 20, 66, 66, 'f'], ['Fdback Monitor', 0, 1, 0, PRE]] },
  14: { name: 'REVERB', params: [['Reverb Type', 0, 6, 3, ['LARGE HALL', 'SMALL HALL', 'LARGE ROOM', 'SMALL ROOM', 'GATED 1', 'GATED 2', 'REVERSE']], ['Pre-Delay', 0, 90, 15], ['Reverb Decay', 0, 100, 30], ['Diffusion', 0, 100, 80], ['Near', 0, 100, 75], ['Reverb Level', 0, 100, 50], ['Reverb Pan', -50, 50, 0, 'p'], ['LF Damping', 0, 40, 18, 'f'], ['HF Damping', 40, 66, 66, 'f']] },
  15: { name: 'OUTPUT', params: [['Mod/Del Level', 0, 100, 100], ['Mod/Del Pan', -50, 50, 0, 'p'], ['Mod/Del Width', 0, 100, 100], ['Direct Signal', 0, 1, 1, ['OFF', 'ON']], ['Path Control', -50, 50, 25, '+'], ['Dist/EQ Level', 0, 100, 0], ['Dist/EQ Pan', -50, 50, 0, 'p']] },
  16: { name: 'Input', params: [['Input', 0, 4, 0, null]] },
};
export const paramCount = (type) => TYPES[type]?.params.length ?? 0;
const typed = (by) => (t) => Math.round(parseFloat(String(t).replace(',', '.')) * by);
/** Parameter i of an effect type on channel c: {label, min, max, options | format, parse}; null when it has none. */
export function fxParam(type, i, c = 0) {
  const p = TYPES[type]?.params[i]; if (!p) return null; const [label, min, max, , x] = p, all = { label: type === 16 ? `RV${c + 1} Input` : label, min, max, hidden: false };
  const texts = x === 'f' ? FREQS.slice(min, max + 1) : type === 16 ? [`RV${c + 1} SEND`, `FX${c - 1} SEND`, `FX${c - 1} DIST/EQ`, `FX${c - 1} MOD/ECH`, `FX${c - 1} REVERB`] : Array.isArray(x) ? x : null;
  if (texts) return { ...all, options: texts.map((t, k) => [min + k, t]), format: undefined, parse: undefined };
  return { ...all, options: undefined, ...(x === '1' ? { format: (v) => (v / 10).toFixed(1), parse: typed(10) } : { format: x === '+' ? plus : x === 'p' ? PAN : x === ' dB' ? (v) => `${plus(v)} dB` : x ? (v) => `${v}${x}` : (v) => String(v), parse: x === 'p' ? (t) => (/^\s*l/i.test(t) ? -1 : 1) * (parseInt(String(t).replace(/^\s*[lr]\s*/i, ''), 10) || 0) : typed(1) }) };
}
export const defaults = (type) => (TYPES[type]?.params ?? []).map((p) => p[3]);
