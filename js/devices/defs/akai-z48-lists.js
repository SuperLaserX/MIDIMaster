// Texts and value lists of the Akai Z4, Z8 and MPC4000, as their screens show them (Z8 1.45, MPC4000 1.71).
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`; // their C 3 is note 60
export const KEYS = Array.from({ length: 128 }, (_, i) => [i, `${noteName(i)} (${i})`]);
export const list = (l, from = 0) => l.map((t, i) => [i + from, t]);
export const OFFON = list(['OFF', 'ON']);
export const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const dB = (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`;
export const cents = (v) => `${v < 0 ? '-' : '+'}${(Math.abs(v) / 100).toFixed(2)}`;
/** "+1.50", "1.5" (semitones) as cents; "-6 dB" as tenths. */
export const typed = (by) => (t) => Math.round(parseFloat(String(t).replace(',', '.')) * by);
export const PAN = (v) => (v === 50 ? 'MID' : v < 50 ? `L${50 - v}` : `R${v - 50}`);

const OUTS = ['L/R', '1/2', '3/4', '5/6', '7/8', 'L', 'R', '1', '2', '3', '4', '5', '6', '7', '8'];
export const ZONE_OUT = list(['MULTI', ...OUTS]), PART_OUT = list(OUTS), FX_OUT = list(['OFF', ...OUTS]);
export const FX_IN = list(['SEND A', 'SEND B', 'SEND C', 'SEND D', 'FX 1', 'FX 2', 'FX 3', 'FX 4']);
export const ZONE_PLAY = list(['AS SAMPLE', 'ONE SHOT', 'NO LOOP', 'LOOP']);
export const FX_SEND = list(['MULTI', 'OFF', 'A', 'B', 'C', 'D', 'AB', 'CD']), PART_FX = list(['OFF', 'A', 'B', 'C', 'D', 'AB', 'CD']);
export const CURVE = list(['LINEAR', 'EXPONENTIAL', 'LOGARITHMIC']);
export const FILTERS = list(['OFF', '2-POLE LP', '2-POLE LP+', '4-POLE LP', '4-POLE LP+', '6-POLE LP', '2-POLE BP', '2-POLE BP+', '4-POLE BP', '4-POLE BP+', '6-POLE BP', '1-POLE HP', '1-POLE HP+', '2-POLE HP', '2-POLE HP+',
  '4-POLE HP', '4-POLE HP+', '6-POLE HP', 'LO<>HI', 'LO<>BAND', 'BAND<>HI', 'NOTCH 1', 'NOTCH 2', 'NOTCH 3', 'WIDE NOTCH', 'BI-NOTCH', 'PEAK 1', 'PEAK 2', 'PEAK 3', 'WIDE PEAK', 'BI-PEAK', 'PHASER 1', 'PHASER 2', 'BI-PHASE', 'VOWELISER', 'TRIPLE']);
export const TRIPLE = 35;
export const ATTEN = list(['0 dB', '6 dB', '12 dB', '18 dB', '24 dB', '30 dB']);
export const LFO_WAVE = list(['TRIANGLE', 'SINE', 'SQUARE', 'SAW UP', 'SAW DOWN', 'RANDOM']);
export const LFO_BEAT = Array.from({ length: 101 }, (_, i) => [i, i < 5 ? ['1/8', '1/6', '1/4', '1/3', '1/2'][i] : String(i - 4)]);
export const TRIG_VEL = Array.from({ length: 130 }, (_, i) => [i, i ? (i === 1 ? 'OFF VELOCITY' : String(i - 2)) : 'AS NOTE ON']);
export const SCALES = list(['USER', 'EVEN-TEMPERED', 'ORCHESTRAL', 'WERKMEISTER', '1/5 MEANTONE', '1/4 MEANTONE', 'JUST', 'ARABIAN']);
export const CH32 = Array.from({ length: 32 }, (_, i) => [i, `${(i % 16) + 1}${i < 16 ? 'A' : 'B'}`]);
export const NUMBER = Array.from({ length: 129 }, (_, i) => [i, i ? String(i) : 'OFF']);
export const CTRL = [[0, 'OFF'], ...Array.from({ length: 128 }, (_, i) => [i + 1, String(i)])];
export const PADS = Array.from({ length: 96 }, (_, i) => `${'ABCDEF'[i >> 4]}${String((i & 15) + 1).padStart(2, '0')}`);

// a > in front: the source as it was when the note began (the units draw an arrow)
export const SOURCES = ['OFF', 'MODWHEEL', 'BEND UP', 'BEND DOWN', 'AFTERTOUCH', 'VELOCITY', 'TILT VELO', 'OFF VELO', 'KEYBOARD', 'LFO 1', 'LFO 2', 'AMP ENV', 'FILT ENV', 'AUX ENV', 'CONTROLLER',
  ...Array.from({ length: 8 }, (_, i) => `EXT ${i + 1}`), '> MODWHEEL', '> BEND UP', '> BEND DOWN', ...Array.from({ length: 8 }, (_, i) => `> EXT ${i + 1}`), '> LFO 1', '> LFO 2', '> CTRL'];
export const S = { wheel: 1, bendUp: 2, bendDown: 3, touch: 4, velocity: 5, key: 8, lfo1: 9, lfo2: 10, filtEnv: 12, auxEnv: 13, ctrl: 14, startCtrl: 36 };
const LFOS = [1, 2].flatMap((n) => ['RATE', 'DEPTH', 'DELAY', 'PHASE', 'OFFSET'].map((t) => `LFO ${n} ${t}`));
export const DESTS = ['OFF', 'AMPLITUDE', 'PAN', 'PITCH', ...LFOS, 'CUTOFF', 'RESONANCE', ...[1, 2, 3].flatMap((n) => [`TF CUTOFF ${n}`, `TF RES ${n}`]),
  'AMP ENV ATT', 'AMP ENV DEC', 'AMP ENV REL', 'FILT ENV R1', 'FILT ENV R2', 'FILT ENV R4', 'AUX ENV R1', 'AUX ENV R2', 'AUX ENV R4', 'ZONE SELECT', ...[1, 2, 3, 4].flatMap((n) => ['LEVEL', 'PAN', 'PITCH', 'START', 'FILTER'].map((t) => `ZONE ${n} ${t}`))];
export const D = { amp: 1, pan: 2, pitch: 3, lfo1Depth: 5, cutoff: 14, res: 15 };
export const QLINK_DESTS = [...DESTS, ...Array.from({ length: 8 }, (_, i) => `EXT ${i + 1}`)];

/** The messages a MIDI channel can be told to ignore, in their own order. */
const CC = { 0: 'Bank Select', 1: 'ModWheel', 2: 'Breath', 4: 'Foot', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Main Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 12: 'Fx Ctrl 1', 13: 'Fx Ctrl 2', 16: 'GP Ctrl 1', 17: 'GP Ctrl 2', 18: 'GP Ctrl 3', 19: 'GP Ctrl 4',
  64: 'Sustain Pedal', 65: 'Portamento Enable', 66: 'Sostenuto Pedal', 67: 'Soft Pedal', 68: 'Legato Footswitch', 69: 'Hold2', 70: 'Sound Ctrl 1', 71: 'Sound Ctrl 2', 72: 'Sound Ctrl 3', 73: 'Sound Ctrl 4', 74: 'Sound Ctrl 5', 75: 'Sound Ctrl 6', 76: 'Sound Ctrl 7', 77: 'Sound Ctrl 8', 78: 'Sound Ctrl 9', 79: 'Sound Ctrl 10',
  80: 'GP Ctrl 5', 81: 'GP Ctrl 6', 82: 'GP Ctrl 7', 83: 'GP Ctrl 8', 84: 'Portamento', 91: 'Fx Depth 1', 92: 'Fx Depth 2', 93: 'Fx Depth 3', 94: 'Fx Depth 4', 95: 'Fx Depth 5', 96: 'Data Increment', 97: 'Data Decrement', 98: 'NRPC (LSB)', 99: 'NRPC (MSB)', 100: 'RPC (LSB)', 101: 'RPC (MSB)',
  120: 'All Sounds Off', 121: 'Reset All Cntrls', 122: 'Local On-Off', 123: 'All Notes Off', 124: 'Omni Receive Off', 125: 'Omni Receive On', 126: 'Mono Receive Mode', 127: 'Poly Receive Mode' };
export const FILTER_TYPES = ['Note On', 'Poly Aftertouch', 'Chan Aftertouch', 'Pitch Bend', 'Sysex', ...Array.from({ length: 128 }, (_, i) => i).filter((i) => i < 32 || i > 63).map((i) => `(Ctl ${i}) ${CC[i] ?? '----'}`)];
