// Nord Piano 4 (OS 2.5x and 2.6x) and Nord Grand (OS 1.6x): every value of a program and where it lies in the program file, from the parameter table and
// the file routine of each unit's own program, and the words of its display (docs/devices/clavia-nordpiano4.md). How a file is made: clavia-nord-cbin.js.
import { layoutOf, kindOf } from './clavia-nord-cbin.js';
import { ATTACK, DECAY_RELEASE, FX1, FX2, FX2_RATE, REVERBS, LEVEL, TEN, MID, delayMs, valueOf, ccOf } from './clavia-nordelectro6-data.js';

export { ATTACK, DECAY_RELEASE, FX1, FX2, FX2_RATE, REVERBS, LEVEL, TEN, MID, delayMs, valueOf, ccOf };
export const PIANO_MODELS = 20, SAMPLES = 400, AMPS = ['Small', 'JC', 'Twin', 'Distortion', 'Comp'];
export const SPLITS = ['Off', 'Piano / Synth', 'Synth / Piano'];
/** Sources of an effect, as the file has them. */
export const PIANO = 1, SYNTH = 2;
/** name:bits,lowest,highest,start[,controller][s] (s: a signed value), and the spare bits of the block. old...: kept, but not used here. */
const blocks = (common, spare, touch) => [
  ['common', common, spare],
  ['piano', `pianoOn:1,0,1,0,33 pianoZone:2,0,3,2 pianoLevel:7,0,127,127,34 pianoOct:4,-6,6,0,35s pianoSust:1,0,1,1,49 pianoPedal:1,0,1,0,50
    type:3,0,5,0 model:5,0,19,0 variation:2,0,3,0 pianoId:32,-2147483647,2147483647,0s acoustics:2,0,3,0,52 touch:2,0,2,${touch},51 pianoEq:3,0,7,0,40
    noise:1,0,1,0,53`, 70],
  ['synth', `synthOn:1,0,1,0,42 synthZone:2,0,3,2 synthLevel:7,0,127,127,43 synthOct:4,-6,6,0,44s synthSust:1,0,1,1,45 synthPedal:1,0,1,0,46
    sample:9,0,399,0 sampleId:32,-2147483647,2147483647,0s filterOn:1,0,1,0,73 filter:3,0,5,0 track:2,0,3,0 freq:7,0,127,127 velFreq:7,0,127,0
    attack:7,0,127,0,68 dynamics:2,0,3,0,72 decRel:7,-60,60,0,69s release:7,0,127,0 dynOn:1,0,1,0,71`, 83],
  ['effects', `fx1On:1,0,1,0,82 fx1Src:2,1,2,1,84 fx1Type:3,0,7,0,83 fx1Rate:7,0,127,64,86 fx1Pedal:1,0,1,0,85 fx2On:1,0,1,0,91 fx2Src:2,1,2,1,88
    fx2Type:3,0,5,0,87 fx2Rate:7,0,127,64,90 deep:1,0,1,0,89 delOn:1,0,1,0,97 delSrc:2,1,2,1,92 delRate:14,0,16383,8192,94 delMix:7,0,127,64,93
    pong:1,0,1,0,98 delFb:2,0,3,0,95 eqOn:1,0,1,0,105 eqSrc:2,1,2,1,106 high:7,-60,60,0,104s mid:7,-60,60,0,103s low:7,-60,60,0,102s
    midFreq:7,0,127,64,107 verbOn:1,0,1,0,116 verb:2,0,2,1,115 bright:1,0,1,0,112 wet:7,0,127,64,113 ampOn:1,0,1,0,118 drive:7,0,127,0,117
    ampSrc:2,1,2,1,119 ampType:3,0,4,3,100`, 138],
];
const ORDER = ['common', 'piano', 'synth', 'effects'].map((n) => [n, '']);
const COMMON = 'oldFocus:1,0,1,0 oldEnable:2,1,3,1 splitMode:3,0,7,0', TAIL = 'split:2,0,2,0,3 splitWidth:2,0,2,0,6 transOn:1,0,1,0,9 trans:4,-6,6,1,12s oldMono:1,0,1,0';
/** Both units have the programs A:11 to P:55, five Live programs, six types of pianos and 400 places for samples. */
export const PIANO4 = {
  P: kindOf({ kind: 'np4p', version: 100, also: [101], layout: layoutOf(blocks(`${COMMON} splitAt:3,0,6,3,5 ${TAIL}`, 69, 0), ORDER) }), live: 'np4l',
  types: ['Grand', 'Upright', 'Electric', 'Clav / Harps', 'Digital', 'Layer'], splitAt: ['C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6'], widths: ['Off', 'Small', 'Large'], touch: ['1', '2', '3'],
};
/** oldSplitAt: the position without the two outer places. The unit keeps it beside the new one. */
export const GRAND = {
  P: kindOf({ kind: 'ngp\0', version: 100, layout: layoutOf(blocks(`${COMMON} oldSplitAt:3,0,6,3 ${TAIL} splitAt:4,0,8,3,5`, 65, 1), ORDER) }), live: 'ngl\0',
  types: ['Grand', 'Upright', 'Electric', 'Clav', 'Digital', 'Misc'], splitAt: ['F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6'], widths: ['1', '6', '12'], touch: ['Heavy', 'Medium', 'Light'],
};
