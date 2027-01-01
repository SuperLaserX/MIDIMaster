// Nord Piano 5 (OS 1.3x): every value of a program and where it lies in the program file, from the parameter table and the file routines of the unit's own
// program, and the words of its display (docs/devices/clavia-nordpiano5.md). How a file is made: clavia-nord-cbin.js.
import { layoutOf, kindOf } from './clavia-nord-cbin.js';
import { ATTACK } from './clavia-nordstage3-data.js';
import { DECAY_RELEASE as OLDER, LEVEL, TEN, MID, AMPS, delayMs, valueOf, ccOf } from './clavia-nordpiano-data.js';

export { ATTACK, LEVEL, TEN, MID, AMPS, delayMs, valueOf, ccOf };
/** Decay from 0 to 59, sustain, release from 61 to 120. */
export const DECAY_RELEASE = [...OLDER.slice(0, 61), ...`4.0 ms|6.4 ms|13 ms|25 ms|40 ms|59 ms|82 ms|123 ms|154 ms|187 ms|223 ms|261 ms|302 ms|344 ms|409 ms|454 ms|500 ms|548 ms|600 ms|657 ms
|751 ms|820 ms|895 ms|975 ms|1.1 s|1.2 s|1.3 s|1.4 s|1.5 s|1.7 s|1.8 s|2.0 s|2.1 s|2.4 s|2.5 s|2.7 s|2.9 s|3.1 s|3.4 s|3.6 s|4.0 s|4.2 s|4.5 s|4.8 s|5.1 s|5.4 s
|6.1 s|6.7 s|7.7 s|8.8 s|10 s|12 s|13 s|16 s|19 s|22 s|27 s|31 s|37 s|45 s`.replace(/\n/g, '').split('|')];
export const TYPES = ['Grand', 'Upright', 'Electric', 'Clav', 'Digital', 'Misc'], MODELS = 20, SAMPLES = 2600;
export const FX1 = ['Tremolo 1', 'Tremolo 2', 'Tremolo 3', 'Panning 1', 'Panning 2', 'Panning 3', 'Wah-Wah', 'Ring Mod'], FX2 = ['Phaser 1', 'Phaser 2', 'Flanger', 'Chorus 1', 'Chorus 2', 'Vibe'];
export const REVERBS = ['Booth', 'Room', 'Stage', 'Hall', 'Cathedral'], COLOURS = ['Normal', 'Dark', 'Bright'], SPLITS = ['C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6'], WIDTHS = ['Off', '6', '12'];
export const SOURCES = ['Piano A', 'Piano B', 'Piano A+B', 'Synth A', 'Synth B', 'Synth A+B', 'All'], ZONES = ['Lower', 'Upper', 'Off'];
/** The layers, and what each needs before a control change reaches it: the layer that has the focus. */
export const LAYERS = [
  { suffix: 'PA', of: 'piano', label: 'Piano A', focus: 'pianoFocus', n: 0, on: 'pianoLayers', sources: [0, 2, 6] }, { suffix: 'PB', of: 'piano', label: 'Piano B', focus: 'pianoFocus', n: 1, on: 'pianoLayers', sources: [1, 2, 6] },
  { suffix: 'SA', of: 'synth', label: 'Synth A', focus: 'synthFocus', n: 0, on: 'synthLayers', sources: [3, 5, 6] }, { suffix: 'SB', of: 'synth', label: 'Synth B', focus: 'synthFocus', n: 1, on: 'synthLayers', sources: [4, 5, 6] },
];
/** name:bits,lowest,highest,start[,controller][s] (s: a signed value), and the spare bits of the block. splitMode follows from the zones; oldVib: kept, but not used. */
const BLOCKS = [
  ['common', `pianoFocus:1,0,1,0,37 synthFocus:1,0,1,0,57 pianoLayers:2,0,3,1,33 synthLayers:2,0,3,0,42 splitMode:3,0,7,0 splitAt:3,0,6,3,5 splitWidth:2,0,2,0,6
    transOn:1,0,1,0,9 trans:4,-6,6,1,12s detune:2,0,3,0,54`, 75],
  ['effects', `fx1On:1,0,1,0,82 fx1Src:3,0,5,0,84 fx1Type:3,0,7,0,83 fx1Rate:7,0,127,64,86 fx1Pedal:1,0,1,0,85 fx2On:1,0,1,0,91 fx2Src:3,0,5,0,88
    fx2Type:3,0,5,0,87 fx2Rate:7,0,127,64,90 deep:1,0,1,0,89 delOn:1,0,1,0,97 delSrc:3,0,6,0,92 delRate:14,0,16383,8192,94 delMix:7,0,127,64,93
    delFb:2,0,3,0,95 pong:1,0,1,0,98 eqOn:1,0,1,0,105 eqSrc:3,0,6,0,106 high:7,-60,60,0,104s low:7,-60,60,0,102s mid:7,-60,60,0,103s
    midFreq:7,0,127,64,107 verbOn:1,0,1,0,116 verb:3,0,4,2,115 colour:2,0,2,0,112 wet:7,0,127,64,113 chorale:1,0,1,0,111 ampOn:1,0,1,0,118
    ampSrc:3,0,5,0,119 drive:7,0,127,0,117 ampType:3,0,4,3,100`, 194],
  ['piano', `zone:2,0,3,2,55 level:7,0,127,127,34 oct:4,-6,6,0,35s timbre:3,0,7,0,40 type:3,0,5,0 model:5,0,19,0 variation:2,0,3,0
    soundId:32,-2147483647,2147483647,0s sust:1,0,1,1,49 pedal:1,0,1,0,50 acoustics:2,0,3,0,52 touch:2,0,2,0,51 noise:1,0,1,0,53 dyn:2,0,3,0,56`, 181],
  ['synth', `zone:2,0,3,2,77 level:7,0,127,127,43 oct:4,-6,6,0,44s sust:1,0,1,1,45 pedal:1,0,1,0,46 sample:16,0,2599,0
    soundId:32,-2147483647,2147483647,0s attack:7,0,127,0,68 decRel:7,-60,60,0,69s dynamics:2,0,3,0,72 unison:2,0,3,0,63 timbre:2,0,2,0,65
    oldVib:2,0,3,0 vibRate:7,0,60,35,75 vibAmt:7,0,50,25,76 vibSrc:2,0,3,0,78 vibDly:2,0,1,0,79 voice:2,0,2,0,80 glide:2,0,3,0,81`, 349],
];
export const P = kindOf({ kind: 'np5p', version: 101, layout: layoutOf(BLOCKS, [['common', ''], ['effects', ''], ['piano', 'PA'], ['piano', 'PB'], ['synth', 'SA'], ['synth', 'SB']]) });
