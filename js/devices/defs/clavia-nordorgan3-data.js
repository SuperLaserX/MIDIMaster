// Nord Organ 3 (OS 1.0x): every value of a program and where it lies in the program file, from the parameter table and the file routines of the unit's own
// program, and the words of its display (docs/devices/clavia-nordorgan3.md). How a file is made: clavia-nord-cbin.js.
import { layoutOf, kindOf } from './clavia-nord-cbin.js';
import { MID, delayMs, valueOf, ccOf } from './clavia-nordpiano-data.js';

export { MID, delayMs, valueOf, ccOf };
/** Amounts from 0 to 10: the display of this unit cuts the second place off. */
export const TEN = Array.from({ length: 128 }, (_, v) => (Math.floor((v * 100) / 127) / 10).toFixed(1));
export const MODELS = ['B3', 'Vx', 'Farf', 'Soft B3', 'Pipe'], [B3, VOX, FARF, SOFT, PIPE] = [0, 1, 2, 3, 4], BASSES = ['B3 1', 'B3 2', 'Trk 1', 'Trk 2', 'Vx', 'Farf', 'Pipe', 'Soft B3', 'Preset'], BASS_PRESET = 8;
export const PRESETS = ['Upright', 'Torus', 'Strings', 'Tuba', 'Reso'], SPEAKERS = ['Clean', 'JC', 'Brit', 'Twin', 'Rotary'], ROTARY = 4, MICS = ['Close', 'Wide', '90°', '180°', 'XY'];
export const MODS = ['Phaser', 'Tremolo', 'Ring Modulator', 'Flanger', 'Chorus'], REVERBS = ['Spring', 'Booth', 'Room', 'Stage', 'Hall', 'Cathedral'], COLOURS = ['Normal', 'Dark', 'Bright'], FILTERS = ['Bypass', 'Lowpass', 'Highpass', 'Bandpass'];
export const VIB = { vibB3: ['V1', 'C1', 'V2', 'C2', 'V3', 'C3'], vibVox: ['Light', 'Medium', 'Heavy'], vibFarf: ['Light/Slow', 'Light/Fast', 'Heavy/Slow', 'Heavy/Fast'], vibSoft: ['V1', 'C1', 'V2', 'C2', 'V3', 'C3'] };
/** The control changes of the lit drawbars of the upper manual. The manual names 16 to 24, but on the upper channel those are the real drawbars, which a program does not keep. */
export const UPPER_BARS = 70, BARS = 16;
/** Which MIDI channel a block of settings has: the channel of the upper manual, and the two after it. */
export const CHANNEL = { '': 0, U: 0, L: 1 };
/** name:bits,lowest,highest,start[,controller][s] (s: a signed value), and the spare bits of the block. old...: kept, but not used. */
const BLOCKS = [
  ['common', `mode:1,0,1,0,14 transOn:1,0,1,0,55 trans:4,-6,6,1,56s organ:3,0,4,0,9 bass:4,0,8,0,36 speakerOn:1,0,1,1,43 speaker:3,0,4,4,42 drive:7,0,127,0,110
    driveType:3,0,2,1,111 mic:3,0,4,0,94 bassWide:1,0,1,0,117 delOn:1,0,1,0,80 delTime:14,0,16383,11008,39 delFilter:2,0,3,0,79 delUpper:1,0,1,0,86
    analog:1,0,1,0,81 delFb:7,0,127,64,83 delMix:7,0,127,64,93 eqOn:1,0,1,0,115 low:7,-60,60,0,50s mid:7,-60,60,0,116s midFreq:7,0,127,64,107
    high:7,-60,60,0,113s verbOn:1,0,1,0,51 wet:7,0,127,64,102 verb:3,0,5,0,52 colour:2,0,2,0,103 chorale:1,0,1,0,104 preRotary:1,0,1,0,105
    modOn:1,0,1,0,106 modType:4,0,4,0,53 modUpper:1,0,1,0,57 modAmt:7,0,127,0,112 modRate:7,0,127,64,109 oldRotor:7,0,0,0 oldHorn:7,0,0,0
    stopAngle:1,0,1,0 oldStop:3,0,0,0 speed:2,0,2,1,108 hornAt:16,-32768,32767,0s rotorAt:16,-32768,32767,0s ampDrive:2,0,1,0,111`, 850],
  ['bassBars', 'barB1:4,0,8,8,16 barB2:4,0,8,8,17', 32],
  ['bassSustain', 'bassSustain:2,0,3,0,41', 30],
  ['organ', `perc:1,0,1,0,87 percThird:1,0,1,1,95 percFast:1,0,1,1,33 percSoft:1,0,1,1,34 nine:1,0,1,1,35 percPoly:1,0,1,0,54 vibB3:3,0,5,5,84 vibVox:3,0,2,2,84
    vibFarf:3,0,3,1,84 vibSoft:3,0,5,5,84 oldPipe:3,0,0,0 deep:1,0,1,0,85 click:2,0,2,1,31 bassLower:1,0,1,0,37 bassDry:1,0,1,0,40 preset:6,0,4,0,12`, 80],
  ['bars', Array.from({ length: 9 }, (_, i) => `bar${i + 1}:4,0,8,${i < 4 ? 8 : 0},${BARS + i}`).join(' '), 52],
  ['hand', 'focus:3,0,4,0,13 vib:1,0,1,0,44', 68],
];
export const P = kindOf({ kind: 'no3p', version: 200, layout: layoutOf(BLOCKS, [['common', ''], ['bassBars', ''], ['bassSustain', ''], ['organ', ''], ['bars', 'U'], ['hand', 'U'], ['bars', 'L'], ['hand', 'L']]) });
export const isBar = (f) => f.plain.startsWith('bar');
/** [the channel after the upper one, the controller] of a setting that has one, or null. */
export const wayOf = (f) => (f.cc === null ? null : f.key.startsWith('barB') ? [2, f.cc] : isBar(f) && f.suffix === 'U' ? [0, f.cc - BARS + UPPER_BARS] : [CHANNEL[f.suffix], f.cc]);
/** Settings that share a control change: the unit gives it to all of them, each with its own steps. */
export const VIB_OF = { [B3]: 'vibB3', [VOX]: 'vibVox', [FARF]: 'vibFarf', [SOFT]: 'vibSoft' }, driveOf = (speaker) => (speaker === ROTARY ? 'driveType' : 'ampDrive');
