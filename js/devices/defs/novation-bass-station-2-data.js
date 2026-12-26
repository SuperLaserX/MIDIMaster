// Novation Bass Station II: what each byte of a patch and of the settings is, from its own system r554 (Cortex-M3), run in an
// emulator (tools/novation/m3/bs2_emu.py). Notes: docs/devices/novation-bass-station-2.md.
//
// A row: [byte, number, section, card, label, type, help]. number: a controller (n < 128), two controllers n and n + 32 (hi(n)),
// or an NRPN (nrpn(n)). Every value is kept as the byte the unit holds; type.format gives the text of its display.

export const PSIZE = 128;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const nrpn = (n) => 0x100 + n;
export const hi = (n) => 0x200 + n;
export const TABLE_RPN = 0x300; // RPN 3: the tuning table
export const WHOLE = nrpn(79); // the system has this number, but takes no value for it: only a whole patch sets it

const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** A byte 0-255 whose step is 1, but 0 behind the bytes of `same` and 2 behind those of `jump`. */
const steps = (from, n, same, jump) => { const o = [from]; for (let i = 0; i < n - 1; i++) o.push(o[i] + (same.includes(i) ? 0 : jump.includes(i) ? 2 : 1)); return o; };
export const COARSE = steps(-120, 256, [19, 30, 41, 52, 62, 73, 84, 94, 105, 116, 127, 138, 149, 160, 170, 181, 192, 202, 213, 224, 235], [18, 53, 88, 169, 201, 238]);
export const WIDTH_BY = steps(-90, 128, [63], [0, 1, 4, 5, 6, 7, 11, 13, 14, 18, 21, 24, 25, 28, 32, 33, 36, 39, 40, 41, 42, 47, 49, 53, 54, 56, 57, 69, 70, 72, 73, 77, 79, 84, 85, 86, 87, 90, 93, 94, 98, 101, 102, 105, 108, 112, 113, 115, 119, 120, 121, 122, 125, 126]);
const half = (v) => (v < 64 ? v - 63 : v - 64);

const num = (min, max, format = null, more = {}) => ({ min, max, ...(format ? { format } : {}), ...more });
const seven = num(0, 127), byte = num(0, 255), offZero = num(0, 127, (v) => (v ? String(v) : 'Off'));
const depth = num(0, 127, (v) => plus(half(v))), fine = num(27, 228, (v) => plus(v < 128 ? v - 127 : v - 128)), wide = num(0, 255, (v) => plus(v < 128 ? v - 127 : v - 128));
const coarse = num(0, 255, (v) => (COARSE[v] / 10).toFixed(1).replace(/^(?=[1-9]|0\.[1-9])/, '+')), signed = num(1, 127, (v) => plus(v - 64));
const width = num(0, 127, (v) => `${5 + ((v * 182) >> 8)}%`), widthBy = num(0, 127, (v) => plus(WIDTH_BY[v]));
const list = (names, first = 0) => ({ options: names.map((x, i) => [i + first, x]) });
const bit = (shift, off = 'Off', on = 'On') => ({ shift, bits: 1, options: [[0, off], [1, on]], ...(off === 'Off' ? { control: 'switch' } : {}) });
const field = (names) => ({ shift: 0, bits: 2, ...list(names) });

export const WAVES = ['Sine', 'Triangle', 'Sawtooth', 'Pulse'];
export const LFO_WAVES = ['Triangle', 'Sawtooth', 'Square', 'Sample and hold'];
const TRIGGER = ['Multi', 'Single', 'Autoglide'];
export const SYNC = ['64 beats', '48 beats', '42 beats', '36 beats', '32 beats', '30 beats', '28 beats', '24 beats', '21 1/3 beats', '20 beats', '18 2/3 beats', '18 beats', '16 beats', '13 1/3 beats', '12 beats', '10 2/3 beats', '8 beats', '6 beats', '5 1/3 beats', '4 beats', '3 beats', '2 2/3 beats', '1/2', '1/4 dotted', '1 1/3 beats', '1/4', '1/8 dotted', '1/4 triplet', '1/8', '1/16 dotted', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet', '36 (blank on the unit)'];
const RANGES = [[63, "16'"], [64, "8'"], [65, "4'"], [66, "2'"]];
export const ARP_MODES = ['Up', 'Down', 'Up-down 1', 'Up-down 2', 'Played', 'Random', 'Play sequence', 'Record sequence'];

export const THIRD = 'Oscillator 3', THIRD_BIT = 4;
const OSC = 'osc', MIX = 'mix', ENV = 'env', LFO = 'lfo', MOD = 'mod', ARP = 'arp', VOICE = 'voice';
const TRIG_HELP = 'Multi: every note starts it. Single: not while another key is held. Autoglide: as Single, and only tied notes glide';
const oscRows = (n, b, wave, pw, oct, co, fi) => [
  [b, nrpn(wave), OSC, `Oscillator ${n}`, 'Wave', field(WAVES)],
  [b + 2, oct, OSC, `Oscillator ${n}`, 'Range', { options: RANGES }],
  [b + 3, hi(co), OSC, `Oscillator ${n}`, 'Coarse', coarse, 'Semitones'],
  [b + 4, hi(fi), OSC, `Oscillator ${n}`, 'Fine', fine, 'Cents'],
  [b + 1, pw, OSC, `Oscillator ${n}`, 'Pulse width', width, 'For the pulse wave'],
];
const envRows = (b, card, first, trig, again) => [
  ...['Attack', 'Decay', 'Sustain', 'Release'].map((x, i) => [b + i, first + i, ENV, card, x, seven]),
  [b + 4, nrpn(trig), ENV, card, 'Triggering', field(TRIGGER), TRIG_HELP],
  [again, nrpn(again === 0x5b ? 109 : 110), ENV, card, 'Retrigger', { ...list(['Off', 'On']), control: 'switch' }, 'Starts again at the end of the decay'],
];
const lfoRows = (n, b, wave, delay, slew, speed, sync, by, key) => [
  [b, wave, LFO, `LFO ${n}`, 'Wave', list(LFO_WAVES)],
  [b + 5, nrpn(by), LFO, `LFO ${n}`, 'Runs by', bit(0, 'Speed', 'Tempo')],
  [b + 3, hi(speed), LFO, `LFO ${n}`, 'Speed', byte],
  [b + 4, nrpn(sync), LFO, `LFO ${n}`, 'Sync', list(SYNC), 'The length of one cycle, by the tempo'],
  [b + 1, delay, LFO, `LFO ${n}`, 'Delay', offZero],
  [b + 2, nrpn(slew), LFO, `LFO ${n}`, 'Slew', offZero, 'Rounds the steps of the wave'],
  [b + 5, nrpn(key), LFO, `LFO ${n}`, 'Key sync', bit(1), 'Each note starts the wave again'],
];
export const ROWS = [
  ...oscRows(1, 0x08, 72, 74, 70, 27, 26),
  ...oscRows(2, 0x0d, 82, 79, 75, 30, 29),
  [0x07, 110, OSC, 'Oscillator 2', 'Sync to oscillator 1', bit(0)],
  [0x17, 80, OSC, 'Sub oscillator', 'Wave', field(['Sine', 'Pulse', 'Square'])],
  [0x18, 81, OSC, 'Sub oscillator', 'Octave', { options: [[62, '-2'], [63, '-1']] }, 'Below oscillator 1'],
  [0x15, nrpn(84), OSC, 'Sub oscillator', 'Coarse', coarse, 'Semitones. Heard with OS 4.14, or with Own oscillator on'],
  [0x16, nrpn(77), OSC, 'Sub oscillator', 'Fine', fine, 'Cents. Heard with OS 4.14, or with Own oscillator on'],
  [0x12, WHOLE, OSC, THIRD, 'Own oscillator', bit(2), 'On: the sub oscillator no longer follows oscillator 1. It is a full third oscillator'],
  [0x12, nrpn(85), OSC, THIRD, 'Wave', field(WAVES)],
  [0x14, nrpn(81), OSC, THIRD, 'Range', { options: [[62, "32'"], ...RANGES, [67, "1'"]] }],
  [0x13, nrpn(83), OSC, THIRD, 'Pulse width', width],
  ...[['Oscillator 1', 20], ['Oscillator 2', 21], ['Sub oscillator', 22], ['Noise', 23], ['Ring modulator', 24], ['External input', 25]].map(([x, c], i) => [0x19 + i, hi(c), MIX, 'Mixer', x, byte]),
  [0x58, 7, MIX, 'Mixer', 'Patch volume', seven],
  [0x22, 83, MIX, 'Filter', 'Type', bit(2, 'Classic', 'Acid')],
  [0x22, 84, MIX, 'Filter', 'Shape', field(['Low pass', 'Band pass', 'High pass']), 'For the Classic type'],
  [0x22, 106, MIX, 'Filter', 'Slope', bit(3, '12 dB', '24 dB'), 'For the Classic type'],
  [0x1f, hi(16), MIX, 'Filter', 'Frequency', byte],
  [0x20, 82, MIX, 'Filter', 'Resonance', seven],
  [0x21, 114, MIX, 'Filter', 'Overdrive', seven],
  [0x54, 85, MIX, 'Filter', 'Modulation envelope', depth],
  [0x4d, hi(17), MIX, 'Filter', 'LFO 2', wide],
  [0x5a, nrpn(108), MIX, 'Filter', 'Tracking', { options: range(8).map((i) => [i, i === 0 ? '0 (full)' : i === 7 ? '7 (none)' : String(i)]) }, 'How far the frequency follows the keys'],
  [0x56, 94, MIX, 'Effects', 'Distortion', offZero],
  [0x55, 115, MIX, 'Effects', 'Osc filter mod', offZero, 'Oscillator 2 moves the filter frequency'],
  [0x57, 95, MIX, 'Effects', 'Limiter', offZero],
  ...envRows(0x24, 'Amp envelope', 90, 73, 0x5b),
  [0x23, 112, ENV, 'Amp envelope', 'Velocity', signed],
  ...envRows(0x2a, 'Modulation envelope', 102, 105, 0x5c),
  [0x29, 113, ENV, 'Modulation envelope', 'Velocity', signed],
  ...lfoRows(1, 0x2f, 88, 86, 86, 18, 87, 88, 89),
  ...lfoRows(2, 0x35, 89, 87, 90, 19, 91, 92, 93),
  [0x47, hi(28), MOD, 'LFO 1 to pitch', 'Oscillator 1', wide],
  [0x48, hi(31), MOD, 'LFO 1 to pitch', 'Oscillator 2', wide],
  [0x49, nrpn(95), MOD, 'LFO 1 to pitch', THIRD, wide],
  [0x4a, 73, MOD, 'LFO 2 to pulse width', 'Oscillator 1', widthBy],
  [0x4b, 78, MOD, 'LFO 2 to pulse width', 'Oscillator 2', widthBy],
  [0x4c, nrpn(102), MOD, 'LFO 2 to pulse width', THIRD, widthBy],
  [0x4e, 71, MOD, 'Modulation envelope to pitch', 'Oscillator 1', depth],
  [0x4f, 76, MOD, 'Modulation envelope to pitch', 'Oscillator 2', depth],
  [0x50, nrpn(103), MOD, 'Modulation envelope to pitch', THIRD, depth],
  [0x51, 72, MOD, 'Modulation envelope to pulse width', 'Oscillator 1', widthBy],
  [0x52, 77, MOD, 'Modulation envelope to pulse width', 'Oscillator 2', widthBy],
  [0x53, nrpn(104), MOD, 'Modulation envelope to pulse width', THIRD, widthBy],
  [0x40, nrpn(94), MOD, 'Modulation wheel', 'Filter frequency', depth],
  [0x41, nrpn(70), MOD, 'Modulation wheel', 'LFO 1 to pitch', depth],
  [0x42, nrpn(71), MOD, 'Modulation wheel', 'LFO 2 to filter', depth],
  [0x43, nrpn(78), MOD, 'Modulation wheel', 'Oscillator 2 pitch', depth],
  [0x44, nrpn(74), MOD, 'Aftertouch', 'Filter frequency', depth],
  [0x45, nrpn(75), MOD, 'Aftertouch', 'LFO 1 to pitch', depth],
  [0x46, nrpn(76), MOD, 'Aftertouch', 'LFO 2 speed', depth],
  [0x3b, 108, ARP, 'Arpeggiator', 'Arpeggiator', bit(0)],
  [0x3b, 109, ARP, 'Arpeggiator', 'Latch', bit(1)],
  [0x3d, 118, ARP, 'Arpeggiator', 'Mode', list(ARP_MODES), 'Record: the notes you play go into the sequence chosen here'],
  [0x3c, 111, ARP, 'Arpeggiator', 'Octaves', list(['1', '2', '3', '4'], 1), 'In the modes Play and Record: which of the four sequences'],
  [0x3e, 119, ARP, 'Arpeggiator', 'Rhythm', { options: range(32).map((i) => [i, `Rhythm ${i + 1}`]) }],
  [0x3f, 116, ARP, 'Arpeggiator', 'Swing', num(3, 97)],
  [0x3b, nrpn(106), ARP, 'Arpeggiator', 'Sequence retrigger', bit(2), 'The sequence starts again with each new key'],
  [0x04, 5, VOICE, 'Voice', 'Glide time', offZero],
  [0x05, 117, VOICE, 'Voice', 'Keyboard octave', num(60, 69, (v) => plus(v - 64))],
  [0x06, 107, VOICE, 'Voice', 'Pitch bend range', num(40, 88, (v) => plus(v - 64)), 'Semitones'],
  [0x59, nrpn(107), VOICE, 'Voice', 'Paraphonic', { ...list(['Off', 'On']), control: 'switch' }, 'Oscillators 1 and 2 play two keys'],
  [0x5e, nrpn(111), VOICE, 'Voice', 'Oscillator error', num(0, 7), 'A random detune of each note'],
  [0x5d, TABLE_RPN, VOICE, 'Voice', 'Tuning table', { options: range(9).map((i) => [i, i ? `Table ${i}` : 'Normal tuning']) }, 'The tables are on the Tuning page'],
];
/** Hidden while the sub oscillator follows oscillator 1: then the unit does not use them. */
export const isThird = ([b, , , card, label]) => (card === THIRD && !(b === 0x12 && label === 'Own oscillator')) || label === THIRD;

/** What the unit loads from an empty memory, and plays after its first start. */
const DEFAULT = '00000000 00404c00 02404080 80024040 80800040 43808000 3fff0000 000000ff 00000840 00007f00 00400000 7f000000 00004b19 00000000 34190204 01001f32 404a4040 4a404080 80804040 40804040 40404040 40000000 64';
export const defaultPatch = () => { const d = new Uint8Array(PSIZE), h = DEFAULT.replace(/ /g, ''); for (let i = 0; i < h.length / 2; i++) d[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16); return d; };
