// Nord Stage 3, OS 2.6x: every value of a program and where it lies in the program file, from the parameter table and the file routine of
// its own program, and the words of its display (docs/devices/clavia-nordstage3.md). How a file is made: clavia-nord-cbin.js.
import { HEAD, layoutOf, kindOf } from './clavia-nord-cbin.js';
import { ATTACK, DECAY as FALL, LFO_RATE, CUTOFF as WAVE2_CUTOFF, ARP_BPM, DELAY_BPM, CLOCK, division } from './clavia-nordwave2-data.js';
import { MIDFREQ } from './clavia-nordstage2-texts.js';

export { HEAD as HEAD_END, ATTACK, LFO_RATE, DELAY_BPM, CLOCK, division };
const list = (t) => t.split('|');
/** name:bits,lowest,highest,start[,controller][m] (m: three morph amounts follow), and the spare bits of the block. */
const BLOCKS = [
  ['common', `focus:1,0,1,0,8 panels:2,1,3,1,6 split:1,0,1,0 splitLowOn:1,0,1,0 splitMidOn:1,0,1,1 splitHighOn:1,0,1,0 splitLow:4,0,9,1 splitMid:4,0,9,4 splitHigh:4,0,9,7 widthLow:2,0,2,0 widthMid:2,0,2,0 widthHigh:2,0,2,0
    detune:2,0,3,0,39 organStick:1,0,1,0 vibType:3,0,5,0,26 rotSpeed:2,0,3,1,108m rotAngle:7,0,127,0 hornAngle:7,0,127,0 transOn:1,0,1,0 trans:4,-6,6,1 tempo:8,30,240,120 rotDrive:7,0,127,0,110 dualKb:1,0,1,0
    dualStyle:3,0,3,0 bend:4,0,9,1`, 52],
  ['piano', `pianoOn:1,0,1,0,33 pianoZone:4,0,10,9 pianoLevel:7,0,127,127,34m pianoOct:4,-6,6,0,35 pianoStick:1,0,1,0 pianoSust:1,0,1,1 type:3,0,5,0,36 model:5,0,19,0,37 variation:2,0,3,0,38 pianoId:32,-2147483647,2147483647,0
    acoustics:2,0,3,0 pedalNoise:1,0,1,0 touch:2,0,3,0 pianoEq:4,0,15,0,40`, 19],
  ['part', `synthOn:1,0,1,0,42 synthZone:4,0,10,9 synthLevel:7,0,127,127,43m synthOct:4,-6,6,0,44 synthStick:1,0,1,1 synthSust:1,0,1,1 preset:10,0,799,0,194 n1:32,-2147483647,2147483647,0 n2:32,-2147483647,2147483647,0
    n3:32,-2147483647,2147483647,0 n4:32,-2147483647,2147483647,0 n5:32,-2147483647,2147483647,0 n6:32,-2147483647,2147483647,0 n7:32,-2147483647,2147483647,0 n8:32,-2147483647,2147483647,0
    presetId:32,-2147483647,2147483647,0`, 20],
  ['synth', `hold:1,0,1,0,78 arpOn:1,0,1,0,77 arpSync:1,0,1,0 arpRange:2,0,3,0,76 arpDir:2,0,3,0,75 arpClk:1,0,1,0 arpRate:7,0,127,54,74m voice:2,0,2,0,49 glide:7,0,127,0,48 unison:2,0,3,0,50 vibrato:3,0,5,0,51
    lfoWave:3,0,4,0,80 lfoClk:1,0,1,0 lfoRate:7,0,127,0,79m modA:7,0,127,0,52 modD:7,0,127,59,53 modR:7,0,127,59,57 modVel:1,0,1,0,54 bank:3,0,4,0,46 wave:9,0,399,0,47 config:5,0,14,0,45 pitch:6,0,60,12,55
    ctrl:7,0,127,0,56m oscMod:7,-60,60,0,58m filter:3,0,5,0,65 freq:7,0,127,127,59m res:7,0,127,0,60m freqLfo:7,0,127,0,62m freqMod:7,-60,60,0,73 track:2,0,3,0,63 drive:2,0,3,0,61 ampA:7,0,127,0,68 ampD:7,0,127,127,69
    ampR:7,0,127,0,71 ampVel:2,0,3,0,72 sampleId:32,-2147483647,2147483647,0 fast:1,0,1,0,81`, 66],
  ['organ', `organOn:1,0,1,0,9 organZone:4,0,10,9 organLevel:7,0,127,127,13m organOct:4,-6,6,0,12 organSust:1,0,1,0 organ:3,0,4,0,14 organPreset:2,0,3,0,15`, 10],
  ['bars', `bar1:4,0,8,8,16m bar2:4,0,8,8,17m bar3:4,0,8,8,18m bar4:4,0,8,8,19m bar5:4,0,8,8,20m bar6:4,0,8,8,21m bar7:4,0,8,8,22m bar8:4,0,8,8,23m bar9:4,0,8,8,24m vib:1,0,1,0,27 perc:1,0,1,0,25 percThird:1,0,1,1,28
    percFast:1,0,1,1,29 percSoft:1,0,1,1,30`, 32],
  ['extern', `externOn:1,0,1,0 externZone:4,0,10,9 externOct:4,-6,6,0 extCurve:2,0,2,1 extCh:5,0,16,0 externStick:1,0,1,0 externSust:1,0,1,1 extWheel:1,0,1,1 extTouch:1,0,1,1 extPedal:1,0,1,1 extSwell:1,0,1,1 extParam:2,0,2,2
    extCc:7,0,119,2 extVal:7,0,127,0m extCcLoad:1,0,1,0 extLsb:8,0,128,0 extMsb:8,0,128,0 extProg:7,0,127,0m extProgLoad:1,0,1,0 extVol:7,0,127,0m extVolLoad:1,0,1,0 extVolPedal:1,0,1,1`, 32],
  ['effects', `rotOn:1,0,1,0,111 rotSrc:2,0,2,0,109 fx1On:1,0,1,0,82 fx1Src:2,0,2,1,84 fx1Type:3,0,5,0,83 fx1Clk:1,0,1,0 fx1Rate:7,0,127,64,86m fx1Amt:7,0,127,64,85m fx2On:1,0,1,0,91 fx2Src:2,0,2,1,88 fx2Type:3,0,5,0,87
    fx2Rate:7,0,127,64,90 fx2Amt:7,0,127,64,89m delOn:1,0,1,0,97 delSrc:2,0,2,1,92 delClk:1,0,1,0 delRate:14,0,16383,8192,94m delMix:7,0,127,64,93m pong:1,0,1,0,98 delFilter:2,0,3,0,99 delFb:7,0,127,64,95m
    delMode:1,0,1,0,96 ampOn:1,0,1,0,105 ampSrc:2,0,2,1,106 ampType:3,0,5,0,100 high:7,-60,60,0,104 mid:7,-60,60,0,103 low:7,-60,60,0,102 midFreq:7,0,127,64,107m ampDrive:7,0,127,0,101m verbOn:1,0,1,0,116
    verb:3,0,5,0,115 bright:1,0,1,0,112 wet:7,0,127,64,113m compOn:1,0,1,0,118 comp:7,0,127,0,117 compFast:1,0,1,0,119`, 69],
  ['mixer', `out:3,0,4,0 sub:2,0,3,0 subDest:2,0,3,1`, 33],
];
export const SLOTS = ['A', 'B'];
const PANEL = [['piano', ''], ['part', ''], ['synth', ''], ['organ', ''], ['bars', 'I'], ['bars', 'II'], ['extern', ''], ['effects', ''], ['mixer', '']];
export const P = kindOf({ kind: 'ns3f', version: 304, layout: layoutOf(BLOCKS, [['common', ''], ...SLOTS.flatMap((s) => PANEL.map(([n, x]) => [n, x + s]))]) });
/** A synth preset file holds the synth block alone, in a form of its own version. */
export const Y = kindOf({ kind: 'ns3y', version: 300, layout: layoutOf(BLOCKS, [['synth', '']]) });
export const SYNTH = Object.keys(Y.F);

/** The unit's own way from a control change to a value and back. The delay tempo, with 16384 steps, has its own: a control change is 128 of them. */
const WIDE = 16383;
export const valueOf = (f, cc) => (f.plain === 'wave' ? cc : f.hi === WIDE ? cc << 7 : f.lo + ((cc * (f.hi - f.lo + 1)) >> 7));
export const ccOf = (f, v) => (f.plain === 'wave' ? (v < 128 ? v : null) : f.hi === WIDE ? v >> 7 : Math.ceil(((v - f.lo) * 127) / (f.hi - f.lo)));

// ---- words of the display
export const DECAY = [...FALL.slice(0, 127), 'Sustain'], MOD_RELEASE = [...FALL.slice(0, 127), 'Inf'], RELEASE = FALL;
export const CUTOFF = WAVE2_CUTOFF.map((t, i) => (i === 12 ? '28 Hz' : i > 118 ? `${i - 106} kHz` : t));
export const MID = MIDFREQ.map((t) => t.replace(/(k?Hz)$/, ' $1'));
export const LEVEL = Array.from({ length: 128 }, (_, v) => (v ? `${(40 * Math.log10(v / 127)).toFixed(1).replace('-0.0', '0.0')} dB` : 'Off'));
export const TEN = Array.from({ length: 128 }, (_, v) => ((v * 10) / 127).toFixed(1));
export const ARP = Array.from({ length: 128 }, (_, v) => (v < ARP_BPM.length ? `${ARP_BPM[v]} bpm` : `Fast ${v - ARP_BPM.length + 1}`));
/** The delay time in ms: 128 tempos, and between two of them a straight line. */
export const delayMs = (v) => { const i = v >> 7, a = 60000 / DELAY_BPM[i], b = 60000 / (DELAY_BPM[i + 1] ?? DELAY_BPM[i]); return a + ((b - a) * (v & 127)) / 128; };
export const MODELS = ['B3', 'Vox', 'Farfisa', 'Pipe 1', 'Pipe 2'];
export const PIANOS = ['Grand', 'Upright', 'Electric', 'Clav / Harpsi', 'Digital', 'Layer'];
export const OSC_BANKS = ['Classic', 'Wave', 'Formant', 'Super', 'Samples'];
export const WAVES = [
  list('Sine|Triangle|Saw|Square|Pulse 33|Pulse 10|ESaw|ESquare'),
  list('2nd Harm|3rd Harm|4th Harm|5th Harm|6th Harm|7th Harm|8th Harm|Organ 1|Organ 2|Principal|Flute 1|Flute 2|Clarinet 1|Clarinet 2|Alto Sax|Tenor Sax|2nd Spectra|3rd Spectra|4th Spectra|5th Spectra|6th Spectra|7th Spectra|8th Spectra|Saw Random|Saw Bright|Sqr Bright|Saw NoFund|EPiano 1|EPiano 2|EPiano 3|DX 1|DX 2|Full Tines|Ac Piano|Ice 1|Ice 2|Clavinet 1|Clavinet 2|Clavinet 3|Triplets|Bell|Bar 1|Bar 2|Tines|Marimba|Tubular Bells'),
  list('Aaa|Eee|Iii|Ooo|Uuu|Yyy|AO|AE|OE'),
];
/** The unit names the super waves and the samples itself: here they are numbers. */
export const WAVE_COUNT = [8, 46, 9, 10, 400];
export const CONFIGS = ['None', 'Pitch', 'Shape', 'Sync', 'Detune', 'Mix Sine', 'Mix Triangle', 'Mix Saw', 'Mix Square', 'Mix Bell', 'Mix Noise 1', 'Mix Noise 2', 'Dual FM', 'Triple FM', 'Ring Mod'];
/** What the Osc Ctrl knob shows for a configuration. */
export const ctrlText = (config, v) => {
  const pc = Math.round((v * 100) / 127);
  if (config === 1) return `${((v * 24) / 127).toFixed(2)} semi`;
  return config === 3 || config === 4 ? TEN[v] : config >= 5 && config <= 11 ? `${100 - pc}/${pc}` : config ? `${pc}%` : TEN[v];
};
export const SPLITS = ['F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6', 'C7'];
export const ZONES = ['1', '2', '3', '4', '1-2', '2-3', '3-4', '1-3', '2-4', '1-4', 'Off'];
export const BENDS = ['±1 semi', '±2 semi', '±3 semi', '±4 semi', '±5 semi', '±7 semi', '±10 semi', '±12 semi', '+2 / -12 semi', '+2 / -24 semi'];
export const FX1 = ['Panning', 'Tremolo', 'Ring Mod', 'Wah-Wah', 'Auto-Wah 1', 'Auto-Wah 2'], FX2 = ['Phaser 1', 'Phaser 2', 'Flanger', 'Vibe', 'Chorus 1', 'Chorus 2'];
export const AMPS = ['Clean', 'Twin', 'JC', 'Small', 'LP24', 'HP24'], REVERBS = ['Room 1', 'Room 2', 'Stage 1', 'Stage 2', 'Hall 1', 'Hall 2'];
