// Nord Electro 7, OS 1.4x: every value of a program and where it lies in the program file, from the parameter table of its own program and
// the texts of its display (docs/devices/clavia-nordelectro7.md). How a file is made: clavia-nord-cbin.js.
import { layoutOf, kindOf } from './clavia-nord-cbin.js';
import { CUTOFF } from './clavia-nordwave2-data.js';
import { TEN, MID, BENDS, delayMs, valueOf, ccOf } from './clavia-nordstage3-data.js';

export { TEN, MID, BENDS, CUTOFF, delayMs, valueOf, ccOf };
const list = (t) => t.split('|');
/** name:bits,lowest,highest,start[,controller][s] (s: a signed value; a controller from 256 on is an NRPN), and the spare bits of the block.
 * old...: kept, but no longer used by the unit. ...By: the expression pedal moves the setting. ...Wheel: the same bit for the wheel, kept as it is (the program gives it to
 * the settings only on a board with an extra flag, and no file of the maker has it set). */
const BLOCKS = [
  ['common', `split:1,0,1,0 splitAt:4,0,8,3 splitWidth:2,0,2,0 aux:1,0,1,0 auxTo:3,0,4,0 transOn:1,0,1,0 trans:4,-6,6,1s fxFocus:2,0,2,1,31
    delGlobal:1,0,1,0,29 compGlobal:1,0,1,0,28 verbOn:1,0,1,0,37 verb:3,0,4,2,3 verbColor:2,0,2,0,30 chorale:1,0,1,0,40 verbSend:1,0,1,0,112
    rotorOn:1,0,1,0,111 oldMic:3,0,2,0 rotSpeed:2,0,2,0,55 rotorSrc:2,0,2,0,74 rotorDrive:7,0,127,0,115 oldWide:1,0,1,0 hornAngle:16,-32768,32767,0s
    rotAngle:16,-32768,32767,0s fixAngle:1,0,1,0,280`, 179],
  ['organ', `organOn:1,0,1,0,9 organ:3,0,5,0,14 organLevel:7,0,127,127,13 organLevelBy:1,0,1,0 organLevelWheel:1,0,1,0 organZone:2,0,2,1 organSust:1,0,1,0,47
    swellOn:1,0,1,1,48 organStick:1,0,1,0 oldClick:2,0,1,0 vibB3:3,0,5,5,60 vibVox:3,0,2,2,60 vibFarf:3,0,3,1,60 vibDeep:1,0,1,0,62 set2:1,0,1,0,59
    set1:1,0,1,1,65 lock:1,0,1,0 oldEdit:1,0,1,0 percPoly:1,0,1,0,54`, 93],
  ['hands', `organOct:4,-6,6,0,12s`, 84],
  ['bars', `bar1:4,0,8,8,16 bar2:4,0,8,8,17 bar3:4,0,8,8,18 bar4:4,0,8,8,19 bar5:4,0,8,0,20 bar6:4,0,8,0,21 bar7:4,0,8,0,22 bar8:4,0,8,0,23 bar9:4,0,8,0,24
    vib:1,0,1,0,44 perc:1,0,1,0,87 percThird:1,0,1,1,95 percFast:1,0,1,1,33 percSoft:1,0,1,1,34`, 87],
  ['piano', `pianoOn:1,0,1,1,72 pianoLevel:7,0,127,127,56 pianoLevelBy:1,0,1,0 pianoLevelWheel:1,0,1,0 pianoZone:2,0,2,1 pianoOct:4,-6,6,0,35s
    pianoSust:1,0,1,1,36 pianoStick:1,0,1,0 type:3,0,5,0,288 model:5,0,19,0,289 variation:2,0,3,0,290 pianoId:32,-2147483647,2147483647,0s
    stringRes:1,0,1,1,41 touch:2,0,2,1,49 pianoUni:2,0,3,0,25 dynComp:2,0,3,0,26 timbre:4,0,15,0,27`, 57],
  ['synth', `synthOn:1,0,1,0,61 synthLevel:7,0,127,127,43 synthLevelBy:1,0,1,0 synthLevelWheel:1,0,1,0 synthZone:2,0,2,1 synthOct:4,-6,6,0,57s
    synthSust:1,0,1,1,42 synthStick:1,0,1,1 bend:4,0,9,1 wheelVib:1,0,1,0 preset:12,0,3199,0 edited:1,0,1,1`, 92],
  ['sound', `mode:2,0,2,1,402 voice:2,0,2,0,52 glide:2,0,3,0,108 vibOn:2,0,1,0,50 vibRate:7,0,127,74,401 vibAmt:6,0,50,25,400 vibDelay:7,0,30,0,51
    unison:2,0,3,0,53 sample:16,0,16383,0,388 sampleId:32,-2147483647,2147483647,0s waveA:6,0,5,1,439 detune:7,0,30,0,458 semi:7,-24,24,0,456s
    waveB:6,0,6,0,440 oldAux:7,0,31,0 filterOn:1,0,1,0,75 freq:7,0,127,64,76 freqBy:1,0,1,0 freqWheel:1,0,1,0 res:7,0,127,0,77 track:3,0,3,2,434
    filterDrive:7,0,127,0,433 alg:6,0,9,0,465 balance:5,-15,15,0,464s oldBody:7,0,35,0 envB:7,0,127,0,403 oldSpectra:7,0,35,0 envS:7,0,127,0,404
    fmFb:7,0,28,0,416 oldMod:2,0,3,0 oldEnv:2,0,3,0 attack:7,0,127,10,68 decay:7,0,127,67,71 sustain:7,0,127,0,69 release:7,0,127,0,82 dynamics:2,0,3,0,58
    attack2:7,0,127,0,78 decay2:7,0,127,67,45 sustain2:7,0,127,0,109 release2:7,0,127,0,46 envAmt:7,0,127,64,39 velOn:1,0,1,0 vel:2,0,2,2,119 oldMod2:3,0,3,0
    oldEnv2:3,0,7,0 modB:7,0,42,3,417 modS:7,0,42,3,418 carB:7,0,32,1 carS:7,0,32,1 oldLo:3,0,3,1 oldHi:3,0,3,1 mix:7,-20,20,0,459s info0:7,0,127,0
    info1:7,0,127,0 info2:7,0,127,0 info3:7,0,127,0 info4:7,0,127,0 info5:7,0,127,0 info6:7,0,127,0 info7:7,0,127,0 amtLo:4,0,10,3 amtHi:4,0,10,7
    trkAtk:4,0,10,0 fmAmt:7,0,127,0,76 fmAmtBy:1,0,1,0 fmAmtWheel:1,0,1,0 trkRel:4,0,10,0`, 144],
  ['fx', `fx1On:1,0,1,0,79 fx1Rate:7,0,127,64,86 fx1RateBy:1,0,1,0 fx1RateWheel:1,0,1,0 fx1Amt:7,0,127,64,85 fx1AmtBy:1,0,1,0 fx1AmtWheel:1,0,1,0
    fx1Type:3,0,4,0,80 oldPedal:1,0,1,0 fx2On:1,0,1,0,118 fx2Rate:7,0,127,64,90 fx2RateBy:1,0,1,0 fx2RateWheel:1,0,1,0 fx2Amt:7,0,127,64,89 fx2AmtBy:1,0,1,0
    fx2AmtWheel:1,0,1,0 fx2Type:3,0,4,0,83 fx2Wide:1,0,1,0,84 ampOn:1,0,1,0,105 drive:7,0,127,0,106 driveBy:1,0,1,0 driveWheel:1,0,1,0 ampType:3,0,5,0,110
    high:7,-60,60,0,104s mid:7,-60,60,0,103s low:7,-60,60,0,102s midFreq:7,0,127,64,107 delOn:1,0,1,0,92 delRate:14,0,16383,11008,94 delRateBy:1,0,1,0
    delRateWheel:1,0,1,0 delMix:7,0,127,64,93 delMixBy:1,0,1,0 delMixWheel:1,0,1,0 pong:2,0,3,0,91 delFilter:2,0,3,0,88 delFb:7,0,127,0,63 delFbBy:1,0,1,0
    delFbWheel:1,0,1,0 delAnalog:1,0,1,0,81 compOn:1,0,1,0,116 comp:7,0,127,38,117 wet:7,0,127,38,113 wetBy:1,0,1,0 wetWheel:1,0,1,0`, 176],
];
/** O, P, S: the effects of the organ, piano and synth section. */
export const CHAINS = ['O', 'P', 'S'];
/** U, L: the upper and the lower side of the organ. I, II: its Preset 1 and Preset 2. */
export const P = kindOf({ kind: 'ne7p', version: 110, layout: layoutOf(BLOCKS, [['common', ''], ['organ', ''], ['fx', 'O'], ['hands', 'U'], ['hands', 'L'], ['bars', 'I'], ['bars', 'II'], ['piano', ''], ['fx', 'P'], ['synth', ''], ['sound', ''], ['fx', 'S']]) });

// ---- words of the display and the panel
export const ATTACK = list('0.5 ms|0.6 ms|0.7 ms|0.9 ms|1.1 ms|1.3 ms|1.5 ms|1.8 ms|2.1 ms|2.5 ms|3.0 ms|3.5 ms|4.0 ms|4.7 ms|5.5 ms|6.3 ms|7.3 ms|8.4 ms|9.7 ms|11 ms|13 ms|14 ms|16 ms|19 ms|21 ms|24 ms|27 ms|31 ms|34 ms|39 ms|43 ms|49 ms|54 ms|61 ms|68 ms|75 ms|84 ms|93 ms|0.10 s|0.11 s|0.13 s|0.14 s|0.15 s|0.17 s|0.19 s|0.20 s|0.22 s|0.25 s|0.27 s|0.30 s|0.32 s|0.35 s|0.38 s|0.42 s|0.46 s|0.50 s|0.54 s|0.59 s|0.64 s|0.70 s|0.75 s|0.81 s|0.88 s|0.95 s|1.0 s|1.1 s|1.2 s|1.3 s|1.4 s|1.5 s|1.6 s|1.7 s|1.9 s|2.0 s|2.1 s|2.3 s|2.5 s|2.6 s|2.8 s|3.0 s|3.2 s|3.4 s|3.7 s|3.9 s|4.2 s|4.5 s|4.7 s|5.1 s|5.4 s|5.7 s|6.1 s|6.5 s|6.9 s|7.3 s|7.8 s|8.2 s|8.7 s|9.3 s|9.8 s|10 s|11 s|12 s|12 s|13 s|14 s|15 s|15 s|16 s|17 s|18 s|19 s|20 s|21 s|22 s|24 s|25 s|26 s|27 s|29 s|30 s|32 s|34 s|35 s|37 s|39 s|41 s|43 s|45 s');
export const DECAY = list('3.0 ms|3.5 ms|4.0 ms|4.6 ms|5.3 ms|6.0 ms|6.9 ms|7.9 ms|9.0 ms|10 ms|12 ms|13 ms|15 ms|17 ms|19 ms|21 ms|23 ms|26 ms|29 ms|33 ms|36 ms|41 ms|45 ms|50 ms|55 ms|61 ms|68 ms|75 ms|82 ms|91 ms|0.10 s|0.11 s|0.12 s|0.13 s|0.14 s|0.15 s|0.17 s|0.19 s|0.21 s|0.22 s|0.24 s|0.27 s|0.29 s|0.31 s|0.34 s|0.37 s|0.40 s|0.43 s|0.47 s|0.51 s|0.55 s|0.59 s|0.63 s|0.68 s|0.74 s|0.79 s|0.85 s|0.92 s|0.98 s|1.05 s|1.13 s|1.2 s|1.3 s|1.4 s|1.5 s|1.6 s|1.7 s|1.8 s|1.9 s|2.1 s|2.2 s|2.4 s|2.5 s|2.7 s|2.9 s|3.0 s|3.2 s|3.4 s|3.6 s|3.9 s|4.1 s|4.4 s|4.6 s|4.9 s|5.2 s|5.5 s|5.8 s|6.2 s|6.5 s|6.9 s|7.3 s|7.7 s|8.1 s|8.6 s|9.0 s|9.6 s|10 s|11 s|11 s|12 s|12 s|13 s|14 s|14 s|15 s|16 s|17 s|18 s|19 s|20 s|20 s|22 s|23 s|24 s|25 s|26 s|27 s|29 s|30 s|31 s|33 s|34 s|36 s|38 s|39 s|41 s|43 s|45 s');
export const VIB_RATE = Array.from({ length: 128 }, (_, v) => `${(2 + (v * 6) / 127).toFixed(1)} Hz`);
export const MODELS = ['B3', 'Vox', 'Farfisa', 'Pipe', 'Soft B3', 'B3 Bass'], VIBRATO = [['V1', 'C1', 'V2', 'C2', 'V3', 'C3'], ['V1', 'V2', 'V3'], ['V1', 'V2', 'C2', 'C3']];
export const PIANOS = ['Grand', 'Upright', 'Electric', 'Clav', 'Digital', 'Misc'], PIANO_MODELS = 20;
export const SPLIT_AT = ['F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6'], ZONES = ['Lo', 'Up', 'Lo + Up'], AUX = ['Organ', 'Dual Organ: Lower', 'Dual Organ: Upper', 'Piano', 'Synth'];
export const MODES = ['Samples', 'Analog', 'FM'], VOICES = ['Poly', 'Mono', 'Legato'];
export const WAVES = ['Triangle', 'Saw', 'Square', 'Pulse 33', 'Pulse 10', 'Super Saw'], WAVES_B = ['Off', 'Triangle', 'Saw', 'Square', 'Pulse 33', 'Pulse 10', 'White Noise'];
export const MODULATOR = list('0.25|0.50|0.75|1.00|1.25|1.50|1.75|2.00|2.25|2.50|2.75|3.00|3.50|4.00|4.50|5.00|5.50|6.00|6.50|7.00|7.50|8.00|8.50|9.00|10.00|11.00|12.00|14.00|16.00|20.00|24.00|35 Hz|47 Hz|64 Hz|86 Hz|116 Hz|157 Hz|212 Hz|286 Hz|386 Hz|521 Hz|704 Hz|950 Hz');
export const CARRIER = list('0.50|1.00|2.00|3.00|4.00|5.00|6.00|7.00|8.00|9.00|10.00|11.00|12.00|13.00|14.00|15.00|0.30 Hz|0.36 Hz|0.43 Hz|0.52 Hz|0.62 Hz|0.75 Hz|0.90 Hz|1.07 Hz|1.29 Hz|1.55 Hz|1.86 Hz|2.23 Hz|2.67 Hz|3.21 Hz|3.85 Hz|4.62 Hz|5.55 Hz');
export const FX1 = ['Pan 1', 'Pan 2', 'Tremolo', 'Wah', 'Ring Mod'], FX2 = ['Phaser', 'Flanger', 'Chorus', 'Vibe', 'Ensemble'], AMPS = ['Tube', 'Twin', 'Small', 'Suitcase', 'JC', 'Brit'], REVERBS = ['Spring', 'Room', 'Stage', 'Hall', 'Cathedral'];
