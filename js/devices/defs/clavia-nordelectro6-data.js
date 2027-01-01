// Nord Electro 6, OS 2.6x: every value of a program and where it lies in the program file, from the parameter table and the file routine of
// its own program, and the words of its display (docs/devices/clavia-nordelectro6.md). How a file is made: clavia-nord-cbin.js.
import { layoutOf, kindOf } from './clavia-nord-cbin.js';
import { LEVEL, TEN, MID, RELEASE, delayMs, valueOf, ccOf } from './clavia-nordstage3-data.js';

export { LEVEL, TEN, MID, delayMs, valueOf, ccOf };
const list = (t) => t.split('|');
/** name:bits,lowest,highest,start[,controller][s] (s: a signed value), and the spare bits of the block. old...: kept, but no longer used by the unit. */
const BLOCKS = [
  ['common', `focus:1,0,1,0,8 manuals:2,1,3,1 split:3,0,7,0,3 splitAt:3,0,5,3,5 splitWidth:2,0,2,0,6 oldDetune:2,0,3,0 rotSpeed:2,0,3,1,108
    rotAngle:7,0,127,0 hornAngle:7,0,127,0 transOn:1,0,1,0 trans:4,-6,6,1s`, 78],
  ['piano', `pianoOn:1,0,1,0,33 pianoZone:2,0,3,2 pianoLevel:7,0,127,127,34 pianoOct:4,-6,6,0,35s pianoSust:1,0,1,1,49 pianoPedal:1,0,1,0,50
    type:3,0,5,0 model:5,0,19,0 variation:2,0,3,0 pianoId:32,-2147483647,2147483647,0s acoustics:2,0,3,0,52 touch:2,0,3,0,51 pianoEq:3,0,7,0,40
    oldMono:1,0,1,0`, 70],
  ['synth', `synthOn:1,0,1,0,42 synthZone:2,0,3,2 synthLevel:7,0,127,127,43 synthOct:4,-6,6,0,44s synthSust:1,0,1,1,45 synthPedal:1,0,1,0,46
    sample:9,0,399,0 sampleId:32,-2147483647,2147483647,0s filterOn:1,0,1,0,73 filter:3,0,5,0 track:2,0,3,0 freq:7,0,127,127 velFreq:7,0,127,0
    attack:7,0,127,0,68 dynamics:2,0,3,0,72 decRel:7,-60,60,0,69s release:7,0,127,0`, 84],
  ['effects', `fx1On:1,0,1,0,82 fx1Src:2,0,2,1,84 fx1Type:3,0,7,0,83 fx1Rate:7,0,127,64,86 fx1Pedal:1,0,1,0,85 fx2On:1,0,1,0,91 fx2Src:2,0,2,1,88
    fx2Type:3,0,5,0,87 fx2Rate:7,0,127,64,90 deep:1,0,1,0,89 delOn:1,0,1,0,97 delSrc:2,0,2,1,92 delRate:14,0,16383,8192,94 delMix:7,0,127,64,93
    pong:1,0,1,0,98 delFb:2,0,3,0,95 eqOn:1,0,1,0,105 eqSrc:2,0,2,1,106 high:7,-60,60,0,104s mid:7,-60,60,0,103s low:7,-60,60,0,102s
    midFreq:7,0,127,64,107 verbOn:1,0,1,0,116 verb:2,0,2,1,115 bright:1,0,1,0,112 wet:7,0,127,64,113 ampOn:1,0,1,0,118 drive:7,0,127,0,117
    ampSrc:2,0,2,1,119 ampType:3,0,5,0,100`, 138],
  ['organ', `organOn:1,0,1,0,9 organSust:1,0,1,0,47 organPedal:1,0,1,1,48 manual:1,0,1,0,31 oldVib:3,0,5,5`, 65],
  ['hands', `organZone:2,0,3,2 organOct:4,-6,6,0,12s`, 66],
  ['sound', `organLevel:7,0,127,127,13 organ:3,0,5,0,14 vibType:3,0,5,5,26`, 59],
  ['preset', `preset:1,0,1,0,15`, 63],
  ['bars', `bar1:4,0,8,8,16 bar2:4,0,8,8,17 bar3:4,0,8,8,18 bar4:4,0,8,8,19 bar5:4,0,8,8,20 bar6:4,0,8,8,21 bar7:4,0,8,8,22 bar8:4,0,8,8,23
    bar9:4,0,8,8,24 vib:1,0,1,0,27 perc:1,0,1,0,25 percThird:1,0,1,1,28 percFast:1,0,1,1,29 percSoft:1,0,1,1,30`, 71],
];
/** U, L: the upper and the lower manual of the organ. I: its drawbars, II: its Preset. */
export const HANDS = ['U', 'L'];
const ORDER = [['common', ''], ['piano', ''], ['synth', ''], ['effects', ''], ['organ', ''], ['hands', 'U'], ['hands', 'L'], ['sound', ''], ...HANDS.flatMap((s) => [['preset', s], ['bars', `I${s}`], ['bars', `II${s}`]])];
export const P = kindOf({ kind: 'ne6p', version: 204, layout: layoutOf(BLOCKS, ORDER) });

// ---- words of the display
export const ATTACK = list('0.0 ms|0.2 ms|0.5 ms|0.8 ms|1.0 ms|1.3 ms|1.5 ms|1.8 ms|2.1 ms|2.5 ms|3.0 ms|3.5 ms|4.0 ms|4.7 ms|5.5 ms|6.3 ms|7.3 ms|8.4 ms|9.7 ms|11 ms|13 ms|14 ms|16 ms|19 ms|21 ms|24 ms|27 ms|31 ms|34 ms|39 ms|43 ms|49 ms|54 ms|61 ms|68 ms|75 ms|84 ms|93 ms|103 ms|114 ms|126 ms|139 ms|153 ms|169 ms|186 ms|204 ms|224 ms|246 ms|269 ms|295 ms|322 ms|352 ms|384 ms|419 ms|456 ms|496 ms|540 ms|586 ms|636 ms|690 ms|748 ms|810 ms|876 ms|947 ms|1.02 s|1.10 s|1.19 s|1.28 s|1.38 s|1.49 s|1.60 s|1.72 s|1.85 s|1.99 s|2.13 s|2.28 s|2.45 s|2.62 s|2.81 s|3.00 s|3.21 s|3.43 s|3.66 s|3.91 s|4.17 s|4.45 s|4.74 s|5.05 s|5.37 s|5.72 s|6.08 s|6.47 s|6.87 s|7.30 s|7.75 s|8.22 s|8.72 s|9.25 s|9.80 s|10 s|11 s|12 s|12 s|13 s|14 s|15 s|15 s|16 s|17 s|18 s|19 s|20 s|21 s|22 s|24 s|25 s|26 s|27 s|29 s|30 s|32 s|34 s|35 s|37 s|39 s|41 s|43 s|45 s');
/** Decay to the left, sustain in the middle, release to the right. */
export const DECAY_RELEASE = [...Array.from({ length: 60 }, (_, i) => RELEASE[Math.ceil((i * 127) / 59)]), 'Sustain', ...Array.from({ length: 60 }, (_, i) => RELEASE[Math.floor((i * 127) / 59)])];
export const FX2_RATE = Array.from({ length: 128 }, (_, v) => `${((v * 10.5) / 127).toFixed(1)} Hz`);
export const MODELS = ['B3', 'Vox', 'Farfisa', 'Pipe 1', 'Pipe 2', 'B3 Bass'], VIBRATO = ['V1', 'C1', 'V2', 'C2', 'V3', 'C3'];
export const PIANOS = ['Grand', 'Upright', 'Electric', 'Clav / Harps', 'Digital', 'Layer'], PIANO_MODELS = 20, SAMPLES = 400;
export const SPLITS = ['Off', 'Keyboard', 'Off (external keyboard)', 'External keyboard to Lo', 'Off (Dual Organ)', 'Dual Organ', 'Off (Dual Organ, external keyboard)', 'Dual Organ, external keyboard to Lo'];
export const SPLIT_AT = ['C3', 'F3', 'C4', 'F4', 'C5', 'F5'], ZONES = ['Lo', 'Up', 'Lo + Up'];
export const FX1 = ['Tremolo 1', 'Tremolo 2', 'Tremolo 3', 'Panning 1', 'Panning 2', 'Panning 3', 'Wah-Wah', 'Ring Mod'], FX2 = ['Phaser 1', 'Phaser 2', 'Flanger', 'Chorus 1', 'Chorus 2', 'Vibe'];
export const AMPS = ['Clean', 'Small', 'JC', 'Twin', 'Rotary', 'Comp'], REVERBS = ['Room', 'Stage', 'Hall'];
