// Nord Grand 2 (OS 1.2x): every value of a program and where it lies in the program file, from the parameter table and the file routines of the unit's own
// program, and the words of its display (docs/devices/clavia-nordgrand2.md). How a file is made: clavia-nord-cbin.js.
import { layoutOf, kindOf } from './clavia-nord-cbin.js';
import { ATTACK, DECAY } from './clavia-nordwave2-data.js';
import { LEVEL, MID, delayMs, valueOf, ccOf } from './clavia-nordpiano-data.js';
import { TEN, REVERBS, COLOURS } from './clavia-nordorgan3-data.js';

export { ATTACK, LEVEL, TEN, MID, REVERBS, COLOURS, delayMs, valueOf, ccOf };
/** 60 steps through the times of the unit, for the decay and for the release; the last one never ends. */
export const TIMES = Array.from({ length: 60 }, (_, i) => (i === 59 ? 'Sustain' : DECAY[Math.floor((i * 127) / 59)]));
export const VIB_RATE = Array.from({ length: 128 }, (_, v) => `${(Math.floor((2 + (v * 6) / 127) * 10) / 10).toFixed(1)} Hz`);
export const TYPES = ['Grand', 'Upright', 'Electric', 'Clav', 'Digital', 'Misc'], MODELS = 20, SAMPLES = 16384, ELECTRIC = 2, CLAV = 3;
export const FX1 = ['Tremolo', 'Pan 1 Soft', 'Pan 2 Hard', 'Spin', 'Wah', 'Ring Mod'], FX2 = ['Phaser 1', 'Phaser 2', 'Flanger', 'Chorus 1', 'Chorus 2', 'Vibe'], AMPS = ['Clean', 'Twin', 'JC', 'Small Speaker'], FILTERS = ['Bypass', 'LP', 'HP', 'BP'];
export const SPLITS = ['F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6', 'C7'], WIDTHS = ['Off', '6', '12'], ZONES = ['Lower', 'Lower + Upper', 'Upper'], VIBRATOS = ['Off', 'On', 'Delay', 'Pedal'];
/** The layers, and what must be in focus before a control change reaches one of them. fx: the half of FX Focus. */
export const LAYERS = [
  { suffix: 'PA', of: 'piano', label: 'Piano A', focus: 'pianoFocus', n: 0, on: 'pianoLayers', fx: 0 }, { suffix: 'PB', of: 'piano', label: 'Piano B', focus: 'pianoFocus', n: 1, on: 'pianoLayers', fx: 0 },
  { suffix: 'SA', of: 'synth', label: 'Synth A', focus: 'synthFocus', n: 0, on: 'synthLayers', fx: 1 }, { suffix: 'SB', of: 'synth', label: 'Synth B', focus: 'synthFocus', n: 1, on: 'synthLayers', fx: 1 },
];
/** name:bits,lowest,highest,start[,controller][s] (s: a signed value; a controller from 256 on is an NRPN), and the spare bits of the block. oldDly: kept, but not used. */
const BLOCKS = [
  ['common', `splitOn:1,0,1,0 splitAt:4,0,9,3 splitWidth:2,0,2,0 transOn:1,0,1,0 trans:4,-6,6,1s fxFocus:1,0,1,0,31 eqGlobal:1,0,1,0,33 delGlobal:1,0,1,0,29
    compGlobal:1,0,1,0,28 verbSend:1,0,1,0,30 verbOn:1,0,1,0,17 colour:2,0,2,0,18 verb:3,0,5,3,19 preDelay:1,0,1,0,20 chorale:1,0,1,0,21`, 55],
  ['pianos', 'pianoFocus:1,0,1,0,109 pianoLayers:2,0,3,1,72', 37],
  ['piano', `level:7,0,127,127,34 zone:2,0,2,1 oct:4,-6,6,0,35s sust:1,0,1,1,36 pedal:1,0,1,0,37 type:3,0,5,0,288 model:5,0,19,0,289 variation:2,0,3,0,290
    soundId:32,-2147483647,2147483647,0s acoustics:2,0,3,1,22 noise:1,0,1,1,23 touch:2,0,2,1,24 unison:2,0,3,0,25 dyn:2,0,3,0,26 timbre:4,0,15,0,27`, 34],
  ['synths', 'synthFocus:1,0,1,0,115 synthLayers:2,0,3,0,61', 37],
  ['synth', `level:7,0,127,127,43 sample:16,0,16383,0,388 soundId:32,-2147483647,2147483647,0s zone:2,0,2,1 oct:4,-6,6,0,44s sust:1,0,1,1,42 pedal:1,0,1,0,47
    vibButton:1,0,1,1,49 vib:2,0,3,0,50 oldDly:2,0,3,1 voice:2,0,2,0,52 glide:2,0,3,0,48 unison:2,0,3,0,53 attack:7,0,127,10,68 decRel:7,-60,60,0,69s
    dynamics:2,0,3,0,54 vibRate:7,0,127,74,45 vibAmt:6,0,50,25,46 timbre:2,0,2,0,55 vibDly:7,1,30,7,51`, 48],
  ['effects', `fx1On:1,0,1,0,79 fx1Rate:7,0,127,64,86 fx1Amt:7,0,127,64,85 fx1Type:3,0,5,0,80 fx1Pedal:1,0,1,0,81 fx2On:1,0,1,0,118 fx2Rate:7,0,127,64,90
    fx2Amt:7,0,127,64,89 fx2Type:3,0,5,0,83 mono:1,0,1,0,84 eqOn:1,0,1,0,105 eqHigh:7,-60,60,0,104s eqMid:7,-60,60,0,103s eqLow:7,-60,60,0,102s
    eqFreq:7,0,127,64,107 delOn:1,0,1,0,92 delRate:14,0,16383,11008,94 delMix:7,0,127,64,93 delPong:2,0,3,0,91 delFilter:2,0,3,0,88 delFb:7,0,127,0,95
    delFlam:1,0,1,0,87 ampOn:1,0,1,0,108 drive:7,0,127,0,106 ampType:3,0,3,0,110 alt:1,0,1,0,111 compOn:1,0,1,0,116 comp:7,0,127,38,117 wet:7,0,127,38,113`, 40],
];
export const P = kindOf({
  kind: 'ng2p', version: 102, layout: layoutOf(BLOCKS, [['common', ''], ['pianos', ''], ['piano', 'PA'], ['piano', 'PB'], ['effects', 'PA'], ['effects', 'PB'], ['synths', ''], ['synth', 'SA'], ['synth', 'SB'], ['effects', 'SA'], ['effects', 'SB']]),
});
/** The levels: each layer has a control change of its own, whatever has the focus. */
P.F.levelPB.cc = 56; P.F.levelSB.cc = 57;
