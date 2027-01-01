// Nord Stage 4, OS 1.6x: every value of a program and where it lies in the program file, from the parameter table and the file routine of
// its own program, and the words of its display (docs/devices/clavia-nordstage4.md). How a file is made: clavia-nord-cbin.js.
import { HEAD, layoutOf, kindOf } from './clavia-nord-cbin.js';
import { CUTOFF as STAGE3_CUTOFF, MOD_RELEASE, BENDS } from './clavia-nordstage3-data.js';

export { HEAD as HEAD_END, BENDS };
export { ATTACK, LFO_RATE, CLOCK, division, MID, LEVEL, TEN, ARP, RELEASE, delayMs } from './clavia-nordstage3-data.js';
const list = (t) => t.split('|');
/** name:bits,lowest,highest,start[,controller or NRPN][m][s] (m: three morph amounts follow, s: signed), and the spare bits of the block. */
const BLOCKS = [
  ['common', `split:1,0,1,0 splitLowOn:1,0,1,0 splitMidOn:1,0,1,1 splitHighOn:1,0,1,0 splitLow:4,0,10,1 splitMid:4,0,10,4 splitHigh:4,0,10,7 widthLow:2,0,2,0 widthMid:2,0,2,0 widthHigh:2,0,2,0 transOn:1,0,1,0 trans:4,-6,6,1s
    tempo:8,30,240,120 clockSync:2,0,2,0 fxFocus:2,0,2,1,31 compGlobal:1,0,1,0,28 delGlobal:1,0,1,0,29 verbGlobal:1,0,1,0,30 organPos:10,0,127,0 organHash:32,-2147483647,2147483647,0s pianoPos:10,0,127,0
    pianoHashA:32,-2147483647,2147483647,0s pianoHashB:32,-2147483647,2147483647,0s pianoCntA:2,0,2,0 pianoCntB:2,0,2,0 synthPos:10,0,511,0 synthHashA:32,-2147483647,2147483647,0s synthHashB:32,-2147483647,2147483647,0s
    synthHashC:32,-2147483647,2147483647,0s synthCntA:2,0,3,0 synthCntB:2,0,3,0 synthCntC:2,0,3,0 oldPno:1,0,1,1 oldSyn:1,0,1,1 organOnI:1,0,1,0,9 pianoOnI:1,0,1,1,33 synthOnI:1,0,1,0,42 organOnII:1,0,1,0,2
    pianoOnII:1,0,1,1,3 synthOnII:1,0,1,0,5 scene:1,0,1,0,8 auxCurve:2,0,2,1 aux:1,0,1,0 busOrgan:2,0,3,0 busRotor:3,0,5,5 busPianoA:2,0,3,0 busPianoB:3,0,4,4 busSynthA:2,0,3,0 busSynthB:3,0,4,4 busSynthC:3,0,4,4
    oldFocusPno:1,0,1,0 oldFocusSyn:2,0,2,0 fxOn:1,0,1,1,84 tapPedal:1,0,1,0 scenePedal:1,0,1,0`, 42],
  ['organCom', `organFocusI:1,0,1,0,82 organLayersI:2,0,3,1,80 organFocusII:1,0,1,0,83 organLayersII:2,0,3,1,81 organLevelA:7,0,127,127,13m organLevelB:7,0,127,127,14m organStick:1,0,1,0 oldVib:3,0,5,5 rotOn:1,0,1,1,111
    oldSpeed:2,0,3,1m rotDrive:7,0,127,0,110 rotAngle:7,0,127,0 hornAngle:7,0,127,0 organAux:2,0,3,0 stopAt:4,0,7,0 micClose:1,0,1,0 polyPerc:1,0,1,0 oldClick:1,0,1,0 stopMode:1,0,1,0 rotSpeed:1,0,1,0m vibB3:3,0,5,5,275
    vibVox:2,0,2,2,280 vibFarf:2,0,3,1,281`, 7],
  ['organ', `zone:4,0,11,5 oct:4,-6,6,0,12s sust:1,0,1,0 model:3,0,5,0,272 presetOn:1,0,1,1`, 11],
  ['bars', `bar1:4,0,8,8,16m bar2:4,0,8,8,17m bar3:4,0,8,8,18m bar4:4,0,8,8,19m bar5:4,0,8,0,20m bar6:4,0,8,0,21m bar7:4,0,8,0,22m bar8:4,0,8,0,23m bar9:4,0,8,0,24m`, 13],
  ['perc', `vib:1,0,1,0,276 perc:1,0,1,0,274 percThird:1,0,1,0,277 percFast:1,0,1,0,278 percSoft:1,0,1,0,279`, 11],
  ['effects', `fx1On:1,0,1,0,320 fx1Clk:1,0,1,0 fx1Rate:7,0,127,64,86m fx1Amt:7,0,127,64,85m fx1Type:4,0,11,0,321 fx2On:1,0,1,0,328 fx2Rate:7,0,127,64,90m fx2Amt:7,0,127,64,89m fx2Type:4,0,11,0,329 ampOn:1,0,1,0,336
    high:7,-60,60,0,104s mid:7,-60,60,0,103s low:7,-60,60,0,102s midFreq:7,0,127,64,107m ampDrive:7,0,127,0,106m oldAmp1:4,0,13,0 compOn:1,0,1,0,352 comp:7,0,127,95,117 compFast:1,0,1,0,353 delOn:1,0,1,0,344
    delClk:1,0,1,0 delRate:14,0,16383,11008,94m delMix:7,0,127,64,93m delMode:1,0,1,0,345 pong:1,0,1,0,347 delFilter:2,0,3,0,346 delFb:7,0,127,64,95m delFx:4,0,11,0,348 verbOn:1,0,1,0,360 wet:7,0,127,38,113m
    colour:2,0,2,0,362 verb:4,0,11,6,361 oldAmp2:3,0,6,0 oldAmp3:1,0,1,0 ampType:4,0,9,0,337`, 23],
  ['pianoCom', `pianoFocusI:1,0,1,0,109 pianoLayersI:2,0,3,1,72 pianoFocusII:1,0,1,0,112 pianoLayersII:2,0,3,1,88 pianoLevelA:7,0,127,127,34m pianoLevelB:7,0,127,127,63m oldDetune:1,0,1,0 oldDetuneAmt:2,0,3,0 pianoAux:2,0,3,0
    pianoGroup:1,0,1,1,91 pianoFxFocus:1,0,1,0`, 21],
  ['piano', `zone:4,0,11,5 oct:4,-6,6,0,35s stick:1,0,1,0 sust:1,0,1,1 type:3,0,5,0,288 model:5,0,19,0,289 variation:2,0,3,0,290 pianoId:32,-2147483647,2147483647,0s acoustics:2,0,3,1,300 pedalNoise:1,0,1,1 touch:2,0,2,1,299
    unison:2,0,3,0,296 dynComp:2,0,3,0,298 timbre:4,0,7,0,297`, 23],
  ['synthCom', `synthFocusI:2,0,2,0,115 synthLayersI:3,0,7,1,61 synthFocusII:2,0,2,0,119 synthLayersII:3,0,7,1,75 synthLevelA:7,0,127,127,43m synthLevelB:7,0,127,127,37m synthLevelC:7,0,127,127,39m panA:7,-60,60,0,40s
    oldPanA:24,0,0,0 panB:7,-60,60,0,41s oldPanB:24,0,0,0 panC:7,-60,60,0,36s oldPanC:24,0,0,0 groupFilter:1,0,1,0,25 groupArp:1,0,1,0,26 groupLfo:1,0,1,0,27 holdAll:1,0,1,0,78 synthAux:3,0,7,0 synthGroup:1,0,1,1,105
    synthFxFocus:2,0,2,0`, 34],
  ['voice', `mode:1,0,1,1,384 libName:1,0,1,0 sampleId:16,0,16383,0,388 sampleHash:32,-2147483647,2147483647,0s zone:4,0,11,5 oct:4,-6,6,0,44s stick:1,0,1,1 bend:4,0,9,1 sust:1,0,1,1 vibMode:3,0,5,0,403 oldVibDly:2,0,3,1
    voice:2,0,2,0,400 priority:2,0,2,0,401 glide:7,0,127,0,48 externOn:1,0,1,0 extCurve:2,0,2,1 extWheel:1,0,1,1 extTouch:1,0,1,1 extPedal:1,0,1,1 extSwell:1,0,1,1 extCc1:7,0,120,3 extLoad:1,0,1,0 extLsb:8,0,128,0
    extMsb:8,0,128,0 extProg:7,0,127,0 extVolPedal:1,0,1,1 extCc2:7,0,120,3 hold:1,0,1,1 arpOn:1,0,1,0,77 arpMode:2,0,2,0,456 patOn:1,0,1,0,457 arpSync:1,0,1,0 arpRange:7,0,127,0,76m arpDir:2,0,3,0,458
    zigzag:1,0,1,0,459 arpClk:1,0,1,0 arpRate:7,0,127,54,74m patLen:4,1,15,7 patAcc:32,-2147483648,2147483647,0s patDur:32,-2147483648,2147483647,0s patPan:32,-2147483648,2147483647,0s unison:2,0,3,0,402
    extVal1:7,0,127,0m extVal2:7,0,127,0m vibDelay:7,1,30,7,404`, 31],
  ['osc', `bank:4,0,3,0,385 cat:6,0,7,0,386 wave:7,0,127,2,387 ctrl:7,0,127,0,56m fine:7,-50,50,0,47s coarse:6,-24,24,0,55s oldUnison:2,0,3,0 oscA:7,0,127,0,52 oscD:7,0,127,59,53 oscR:7,0,127,0,57 oscAmt:7,-60,60,0,58ms
    oscDest:1,0,1,0,417 oscVel:1,0,1,0,416 sampleDyn:2,0,3,0 lfoDest:2,0,3,0,465 lfoWave:3,0,4,0,464 lfoClk:1,0,1,0 lfoRate:7,0,127,64,79m lfoAmt:7,0,127,32,54m ampA:7,0,127,10,68 ampD:7,0,127,127,69 ampR:7,0,127,0,71
    ampVel:2,0,3,0,440 filter:3,0,5,1,435 freq:7,0,127,127,59m res:7,0,127,0,60m track:2,0,3,2,434 drive:2,0,3,0,433 freqAmt:7,0,127,0,73m freqA:7,0,127,0,49 freqD:7,0,127,67,50 freqR:7,0,127,0,51 freqVel:1,0,1,0,448
    filterOn:1,0,1,1,432 vibRate:7,0,127,74,45 vibAmt:6,0,50,25,46 bright:1,0,1,0,392`, 29],
];
export const SYN = ['A', 'B', 'C'], TWO = ['A', 'B'];
/** The six chains of effects. */
export const CHAINS = ['O', 'PA', 'PB', 'SA', 'SB', 'SC'];
const ORGAN = [['organCom', ''], ...TWO.flatMap((s) => ['organ', 'bars', 'perc'].map((n) => [n, `O${s}`])), ['effects', 'O']];
const PIANO = [['pianoCom', ''], ...['piano', 'effects'].flatMap((n) => TWO.map((s) => [n, `P${s}`]))], SYNTH = [['synthCom', ''], ...['voice', 'osc', 'effects'].flatMap((n) => SYN.map((s) => [n, `S${s}`]))];
export const P = kindOf({ kind: 'ns4p', version: 313, layout: layoutOf(BLOCKS, [['common', ''], ...ORGAN, ...PIANO, ...SYNTH]) });
/** Presets hold the blocks of one section, each kind with a version of its own. */
export const PRESETS = { ns4o: kindOf({ kind: 'ns4o', version: 205, layout: layoutOf(BLOCKS, ORGAN) }), ns4n: kindOf({ kind: 'ns4n', version: 203, layout: layoutOf(BLOCKS, PIANO) }), ns4y: kindOf({ kind: 'ns4y', version: 208, layout: layoutOf(BLOCKS, SYNTH) }) };

/** Values of an older system, counters and places: they stay as they are in the file and have no control. */
export const KEPT = /^(old|reserved|organPos|organHash|pianoPos|pianoHash|pianoCnt|synthPos|synthHash|synthCnt|libName|pianoFxFocus|synthFxFocus)/;
/** The unit's own way from a control change to a value and back. The sample number goes as it is, in 14 bits. The delay tempo,
 * with 16384 steps, has its own way: a control change is 128 of them. */
const WIDE = 16383;
export const valueOf = (f, n) => (f.hi === WIDE ? n << 7 : f.lo + ((n * (f.hi - f.lo + 1)) >> 7));
export const ccOf = (f, v) => (f.hi === WIDE ? v >> 7 : Math.ceil(((v - f.lo) * 127) / (f.hi - f.lo)));

// ---- words of the display
export const FALL = MOD_RELEASE;
export const CUTOFF = STAGE3_CUTOFF.map((t, i) => (i === 12 ? '27 Hz' : i > 118 ? `${[14, 16, 18, 19, 21, 24, 26, 29, 32][i - 119]} kHz` : t));
export const VIB_RATE = Array.from({ length: 128 }, (_, v) => `${(2 + (v * 6) / 127).toFixed(1)} Hz`);
export const MODELS = ['B3', 'Vox', 'Farfisa', 'Pipe 1', 'Pipe 2', 'B3 Bass'];
export const PIANOS = ['Grand', 'Upright', 'Electric', 'Clavinet', 'Digital', 'Misc'];
export const OSC_BANKS = ['Analog', 'FM-H', 'FM-I', 'Wave'];
const FM = [...'ABCDE'], PARTIAL = ['0.5', ...Array.from({ length: 24 }, (_, i) => String(i + 1))], PITCH = Array.from({ length: 61 }, (_, i) => String(i - 12));
/** Categories and waveforms of each type. */
export const OSC_CATS = [['Pure', 'Sub Osc', 'Sync', 'Shape', 'Shape Sine', 'Multi', 'Super', 'Misc'], FM.map((x) => `Harmonic ${x}`), FM.map((x) => `Inharmonic ${x}`), ['Bells/Tines', 'Acoustic', 'Digital', 'Organ', 'Keys']];
export const WAVES = [
  [list('Sine|Triangle|Saw|Square|Pulse 33|Pulse 10|White Noise'), list('Sub Square Saw|Sub Pulse Saw|Sub Sine Saw'), list('Sine|Triangle|Saw|Square|Pulse 33|Pulse 10|Chop Saw 1|Chop Saw 2|Chop Square'), list('Triangle|Saw|Square|Half Sine|Parabolic'),
    list('Saw|Square|Pulse|Squeeze|Fold|ESaw|ESquare'), list('Saw|Saw 8ve|Saw 5th|Saw 5th+|Saw 8ve 8ve+|Saw 8ve 5th+'), list('Saw|Square|Organ|Saw Bright|Square Bright'), list('Pink Noise|Red Noise|Bell')],
  FM.map(() => PARTIAL), FM.map(() => PITCH),
  [list('Bell|Bar 1|Bar 2|Tines|Marimba|Tubular Bells'), list('Flute 1|Flute 2|Clarinet 1|Clarinet 2|Alto Sax|Tenor Sax'), list('2nd Spectra|3rd Spectra|4th Spectra|5th Spectra|6th Spectra|7th Spectra|8th Spectra|Saw Random|Saw Bright|Saw NoFund|Square Bright|Ice 1|Ice 2|Triplets'),
    list('Second|Third|Jimmy Smith|Blues|Gospel|Church|Squabble|Full Organ|Full Organ+|Principal'), list('EPiano 1|EPiano 2|EPiano 3|DX 1|DX 2|Full Tines|AcPiano|Clavinet 1|Clavinet 2|Clavinet 3')],
];
/** A sample is named by its category, 100 numbers each. */
export const SAMPLE_CATS = list('Accordion/Harm|Bass|Brass Ensemble|Brass Solo|Choir|Drums|Effects|Guitar/Plucked|Mellotron|Misc|Orchestral|Organ|Percussion Tuned|Piano|Rhythmic|Strings Analog|Strings Ensemble|Strings Solo|Synth Bass|Synth Classic|Synth Lead|Synth Pad|Wind Ensemble|Wind Solo|User|Undefined');
export const SPLITS = ['C2', 'F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6', 'C7'];
export const ZONES = ['1', '2', '1-2', '2-3', '1-3', '1-4', '2-4', '2-3 (upper)', '3-4', '3', '4', '4 (upper)'];
export const FX1 = list('Auto-Pan Soft|Auto-Pan Hard|Tremolo Soft|Tremolo Hard|Ring Mod|Ring Mod Stereo|A-Wah Cry|A-Wah Envelope|Wah-Wah (LFO)|Wah-Wah (Pedal)|Pump (LFO)|Pump (Pedal)');
export const FX2 = list('Phaser Type I|Phaser Type II|Flanger Stereo|Flanger Mono|Chorus|Chorus Analog|Vibe Stereo|Vibe Mono|Ensemble Stereo|Ensemble Mono|Spin Treble|Spin Bass');
export const AMPS = list('Clean|Twin Type I|Twin Type II|JC Type I|JC Type II|Small Speaker|Very Small Speaker|To Rotary|LP24|HP24');
export const DELAY_FX = list('None|None (2)|Ensemble|Ensemble Deep|Vibe|Vibe Stereo|Chorus|Chorus Analog|Flam 20 ms|Flam 40 ms|Space 50 Wet|Space 100 Wet');
export const REVERBS = list('Spring|Spring 2|Booth|Booth Predelay|Room|Room Predelay|Stage|Stage Chorale|Hall|Hall Chorale|Cathedral|Cathedral Chorale');
/** The number in the file and its name, in the order of the display. */
export const CATEGORIES = [[9, 'Piano Acoustic'], [23, 'Piano Electric'], [7, 'Organ/Acc'], [2, 'Wind/Brass'], [47, 'Wind/Brass Solo'], [11, 'Strings'], [48, 'Strings Solo'], [42, 'Guitar/Plucked'], [3, 'Tuned Perc'], [13, 'Choir/Vocal'], [1, 'Bass'], [44, 'Synth Bass'], [52, 'Synth Brass'], [45, 'Synth Classic'], [6, 'Synth Lead'], [46, 'Synth Pad'], [51, 'Synth Piano'], [49, 'Synth Strings'], [30, 'Seq/Arp'], [50, 'Mellotron'], [41, 'Combi'], [40, 'Misc'], [14, 'User'], [17, '<None>']];
