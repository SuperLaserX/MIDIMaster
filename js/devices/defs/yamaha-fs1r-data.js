// Yamaha FS1R (OS 1.20): lists, effect settings, algorithms and names as its OS shows them, and the figures of its DX7 voice conversion.
// Made from the OS in an emulator (docs/devices/yamaha-fs1r.md).

export const CATEGORIES = [
  'none', 'Piano', 'ChrmPerc', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Syn.Lead', 'Syn.Pad', 'Syn.SFX', 'Ethnic',
  'Percuss.', 'SoundEfx', 'Drums', 'Syn.Comp', 'Voice', 'Combi.', 'Wave', 'Sequence',
];
export const DESTINATIONS = [
  'off', 'I:LFO Freq', 'I:LFO Depth', 'I:(InsEF 3)', 'I:EQLowFreq', 'I:EQLowGain', 'I:EQMidFreq', 'I:EQMidGain', 'I:EQ Mid Q', 'I:EQ HiFreq',
  'I:EQ HiGain', 'I:Dry/Wet', 'I:(InsEF12)', 'I:(InsEF13)', 'I:(InsEF14)', 'Ins Rev', 'Ins Var', 'Volume', 'Pan', 'Rev Send', 'Var Send', 'Flt Freq',
  'Flt Reso', 'Flt EGDepth', 'Attack Time', 'Decay Time', 'ReleaseTime', 'PEG InitLvl', 'PEGAtakTime', 'PEG ReleLvl', 'PEGReleTime', 'V/N Balance',
  'Formant', 'FM', 'Pitch Bias', 'Amp EG Bias', 'Freq Bias', 'V BandWidth', 'N BandWidth', 'LFO1 Pitch', 'LFO1 Amp', 'LFO1 Freq', 'LFO1 Filter',
  'LFO1 Speed', 'LFO2 Filter', 'LFO2 Speed', 'Fseq Speed', 'FseqScratch',
];
/** Names of controller numbers. */
export const CONTROLLERS = { 1: 'MW', 2: 'BC', 4: 'FC', 5: 'PortaTm', 6: 'DataEnt', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Express', 16: 'Generl1', 17: 'Generl2', 18: 'Generl3', 19: 'Generl4', 64: 'Sustain', 65: 'PortaSw', 66: 'Sostenu', 67: 'Soft', 69: 'Hold2', 71: 'Harmoni', 72: 'Release', 73: 'Attack', 74: 'Bright', 84: 'PortaCt', 91: 'RevSend', 92: 'Effect2', 93: 'ChoSend', 94: 'VarSend', 95: 'Effect5' };
/** A3 in Hz for each Tune value. */
export const TUNE = '421.3 421.6 422.0 422.2 422.5 422.8 423.0 423.3 423.6 424.0 424.2 424.5 424.8 425.0 425.4 425.6 426.0 426.2 426.5 426.8 427.0 427.4 427.7 428.0 428.2 428.5 428.8 429.0 429.4 429.7 430.0 430.3 430.6 431.0 431.2 431.4 431.7 432.0 432.3 432.6 433.0 433.2 433.5 433.8 434.0 434.4 434.7 435.0 435.3 435.6 435.8 436.0 436.4 436.7 437.0 437.3 437.6 438.0 438.2 438.5 438.8 439.0 439.4 439.7 440.0 440.3 440.6 441.0 441.2 441.5 441.8 442.0 442.4 442.7 443.0 443.3 443.6 444.0 444.2 444.5 444.8 445.0 445.4 445.7 446.0 446.3 446.6 447.0 447.2 447.5 447.8 448.0 448.4 448.7 449.0 449.3 449.6 450.0 450.2 450.5 451.0 451.2 451.5 451.8 452.0 452.4 452.7 453.0 453.3 453.6 454.0 454.2 454.5 454.8 455.0 455.5 455.8 456.0 456.4 456.7 457.0 457.3 457.6 458.0 458.2 458.5 459.0 459.2'.split(' ');
// 'modulators | carriers | feedback'
const ALG_TEXT = [
  '| 1 2 3 4 5 6 7 8 | 1>1',
  '1>2 2>3 3>4 | 4 5 6 7 8 | 1>1',
  '1>3 2>3 3>4 | 4 5 6 7 8 | 1>1',
  '2>3 1>4 3>4 | 4 5 6 7 8 |',
  '1>2 2>4 3>4 | 4 5 6 7 8 |',
  '1>2 3>4 | 2 4 5 6 7 8 | 1>1',
  '1>2 1>3 1>4 | 2 3 4 5 6 7 8 | 1>1',
  '1>2 | 2 3 4 5 6 7 8 | 1>1',
  '3>4 4>5 5>6 7>8 | 1 2 6 8 | 3>3',
  '3>4 4>5 5>6 7>8 | 1 2 6 8 | 7>7',
  '3>4 4>5 6>7 7>8 | 1 2 5 8 | 3>3',
  '3>4 4>5 6>7 7>8 | 1 2 5 8 | 5>3',
  '3>4 5>6 7>8 | 1 2 4 6 8 | 3>3',
  '3>4 5>6 7>8 | 1 2 4 6 8 | 4>3',
  '3>4 4>6 5>6 7>8 | 1 2 6 8 | 3>3',
  '3>4 4>6 5>6 7>8 | 1 2 6 8 | 5>5',
  '3>4 4>6 5>6 7>8 | 1 2 6 8 | 7>7',
  '3>4 4>5 6>8 7>8 | 1 2 5 8 | 3>3',
  '3>4 4>5 6>8 7>8 | 1 2 5 8 | 7>7',
  '3>4 5>8 6>8 7>8 | 1 2 4 8 | 3>3',
  '3>4 5>8 6>8 7>8 | 1 2 4 8 | 5>5',
  '3>5 4>5 5>6 7>8 | 1 2 6 8 | 3>3',
  '3>5 4>5 5>6 7>8 | 1 2 6 8 | 7>7',
  '3>4 5>6 4>8 6>8 7>8 | 1 2 8 | 3>3',
  '3>4 5>6 4>8 6>8 7>8 | 1 2 8 | 7>7',
  '3>4 4>5 5>8 6>8 7>8 | 1 2 8 | 6>6',
  '3>4 3>5 6>7 7>8 | 1 2 4 5 8 | 3>3',
  '3>5 4>5 6>7 6>8 | 1 2 5 7 8 | 6>6',
  '3>4 3>5 6>7 6>8 | 1 2 4 5 7 8 | 6>6',
  '3>4 3>5 3>6 7>8 | 1 2 4 5 6 8 | 3>3',
  '1>2 1>3 4>5 | 2 3 5 6 7 8 | 1>1',
  '1>2 1>3 | 2 3 4 5 6 7 8 | 1>1',
  '1>3 2>3 4>5 | 3 5 6 7 8 | 1>1',
  '1>3 2>3 4>5 | 3 5 6 7 8 | 4>4',
  '1>2 2>3 4>5 | 3 5 6 7 8 | 1>1',
  '1>2 2>3 | 3 4 5 6 7 8 | 1>1',
  '3>4 4>5 5>6 6>7 7>8 | 1 2 8 | 3>3',
  '3>5 4>5 5>6 6>7 7>8 | 1 2 8 | 3>3',
  '4>5 3>6 5>6 6>7 7>8 | 1 2 8 | 3>3',
  '4>5 5>6 3>7 6>7 7>8 | 1 2 8 | 3>3',
  '4>5 5>6 6>7 3>8 7>8 | 1 2 8 | 3>3',
  '3>6 4>6 5>6 6>7 7>8 | 1 2 8 | 3>3',
  '3>4 5>6 4>7 6>7 7>8 | 1 2 8 | 3>3',
  '5>6 3>7 4>7 6>7 7>8 | 1 2 8 | 3>3',
  '3>5 4>5 5>7 6>7 7>8 | 1 2 8 | 6>6',
  '3>4 5>6 6>7 4>8 7>8 | 1 2 8 | 3>3',
  '3>5 4>5 5>6 6>8 7>8 | 1 2 8 | 7>7',
  '4>5 3>6 5>6 6>8 7>8 | 1 2 8 | 7>7',
  '3>7 4>7 5>7 6>7 7>8 | 1 2 8 | 3>3',
  '3>6 4>6 5>6 6>8 7>8 | 1 2 8 | 7>7',
  '3>5 4>5 6>7 5>8 7>8 | 1 2 8 | 6>6',
  '6>7 3>8 4>8 5>8 7>8 | 1 2 8 | 3>3',
  '3>5 4>5 5>8 6>8 7>8 | 1 2 8 | 7>7',
  '3>8 4>8 5>8 6>8 7>8 | 1 2 8 | 3>3',
  '4>5 5>6 6>7 7>8 | 1 2 3 8 | 1>1',
  '4>6 5>6 6>7 7>8 | 1 2 3 8 | 4>4',
  '5>6 4>7 6>7 7>8 | 1 2 3 8 | 4>4',
  '5>6 6>7 4>8 7>8 | 1 2 3 8 | 4>4',
  '4>7 5>7 6>7 7>8 | 1 2 3 8 | 4>4',
  '4>5 6>7 5>8 7>8 | 1 2 3 8 | 4>4',
  '6>7 4>8 5>8 7>8 | 1 2 3 8 | 4>4',
  '4>6 5>6 6>8 7>8 | 1 2 3 8 | 7>7',
  '4>8 5>8 6>8 7>8 | 1 2 3 8 | 4>4',
  '3>5 4>5 6>8 7>8 | 1 2 5 8 | 3>3',
  '3>5 4>5 3>6 4>6 3>7 4>7 3>8 4>8 | 1 2 5 6 7 8 | 3>3',
  '1>2 2>3 3>4 4>5 5>6 6>7 7>8 | 8 |',
  '1>2 3>4 5>6 7>8 | 2 4 6 8 | 1>1',
  '1>8 2>8 3>8 4>8 5>8 6>8 7>8 | 8 | 1>1',
  '1>2 2>3 3>4 5>6 6>7 7>8 | 4 8 | 1>1',
  '1>3 2>3 3>4 5>7 6>7 7>8 | 4 8 | 1>1',
  '2>3 1>4 3>4 6>7 5>8 7>8 | 4 8 | 1>1',
  '1>2 2>4 3>4 5>6 6>8 7>8 | 4 8 | 1>1',
  '2>3 4>5 4>6 4>7 4>8 | 1 3 5 6 7 8 | 2>2',
  '1>2 3>4 5>6 6>8 7>8 | 2 4 8 | 1>1',
  '1>2 1>3 4>5 6>7 5>8 7>8 | 2 3 8 | 1>1',
  '1>2 2>3 4>5 4>6 4>7 4>8 | 3 5 6 7 8 | 1>1',
  '1>4 2>4 3>4 5>8 6>8 7>8 | 4 8 | 1>1',
  '1>3 2>3 4>5 6>7 | 3 5 7 8 | 1>1',
  '1>3 2>3 3>4 5>6 6>7 7>8 | 4 8 | 1>1',
  '1>3 2>3 1>4 2>4 1>5 2>5 1>6 2>6 1>7 2>7 1>8 2>8 | 3 4 5 6 7 8 | 1>1',
  '1>2 3>4 4>5 6>7 7>8 | 2 5 8 | 1>1',
  '1>2 2>3 2>4 5>6 6>7 6>8 | 3 4 7 8 | 1>1',
  '1>2 3>5 4>5 6>8 7>8 | 2 5 8 | 1>1',
  '1>2 1>3 1>4 1>5 6>7 6>8 | 2 3 4 5 7 8 | 6>6',
  '1>2 4>5 6>7 3>8 5>8 7>8 | 2 8 | 1>1',
  '1>2 2>3 3>4 3>5 3>6 3>7 3>8 | 4 5 6 7 8 | 1>1',
  '1>2 2>3 2>4 2>5 2>6 2>7 2>8 | 3 4 5 6 7 8 | 1>1',
  '1>3 2>3 3>4 3>5 3>6 3>7 3>8 | 4 5 6 7 8 | 1>1',
];
export const ALGORITHMS = ALG_TEXT.map((t) => {
  const [m, c, f] = t.split('|').map((x) => x.trim());
  return { ops: 8, mods: m ? m.split(' ').map((x) => x.split('>').map(Number)) : [], carriers: c.split(' ').map(Number), fb: f ? f.split('>').map(Number) : null };
});
const T = (s) => s.split('|');
/** Kinds of effect settings: [lowest, highest, texts]: a list, a number to add, '64' signed, '.1' tenths, 'ms' tenths of a millisecond. */
export const KINDS = [
  [0, 69, T('0.3|0.4|0.5|0.6|0.7|0.8|0.9|1.0|1.1|1.2|1.3|1.4|1.5|1.6|1.7|1.8|1.9|2.0|2.1|2.2|2.3|2.4|2.5|2.6|2.7|2.8|2.9|3.0|3.1|3.2|3.3|3.4|3.5|3.6|3.7|3.8|3.9|4.0|4.1|4.2|4.3|4.4|4.5|4.6|4.7|4.8|4.9|5.0|5.5|6.0|6.5|7.0|7.5|8.0|8.5|9.0|9.5|10.0|11.0|12.0|13.0|14.0|15.0|16.0|17.0|18.0|19.0|20.0|25.0|30.0')],
  [0, 10, 0],
  [0, 127, T('0.1|1.7|3.2|4.8|6.4|8.0|9.5|11.1|12.7|14.3|15.8|17.4|19.0|20.6|22.1|23.7|25.3|26.9|28.4|30.0|31.6|33.2|34.7|36.3|37.9|39.5|41.0|42.6|44.2|45.7|47.3|48.9|50.5|52.0|53.6|55.2|56.8|58.3|59.9|61.5|63.1|64.6|66.2|67.8|69.4|70.9|72.5|74.1|75.7|77.2|78.8|80.4|81.9|83.5|85.1|86.7|88.2|89.8|91.4|93.0|94.5|96.1|97.7|99.3|100.8|102.4|104.0|105.6|107.1|108.7|110.3|111.9|113.4|115.0|116.6|118.2|119.7|121.3|122.9|124.4|126.0|127.6|129.2|130.7|132.3|133.9|135.5|137.0|138.6|140.2|141.8|143.3|144.9|146.5|148.1|149.6|151.2|152.8|154.4|155.9|157.5|159.1|160.6|162.2|163.8|165.4|166.9|168.5|170.1|171.7|173.2|174.8|176.4|178.0|179.5|181.1|182.7|184.3|185.8|187.4|189.0|190.6|192.1|193.7|195.3|196.9|198.4|200.0')],
  [0, 52, T('thru|22|25|28|32|36|40|45|50|56|63|70|80|90|100|110|125|140|160|180|200|225|250|280|315|355|400|450|500|560|630|700|800|900|1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k|2.2k|2.5k|2.8k|3.2k|3.6k|4.0k|4.5k|5.0k|5.6k|6.3k|7.0k|8.0k')],
  [34, 60, T('1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k|2.2k|2.5k|2.8k|3.2k|3.6k|4.0k|4.5k|5.0k|5.6k|6.3k|7.0k|8.0k|9.0k|10.0k|11.0k|12.0k|14.0k|16.0k|18.0k|thru')],
  [0, 63, T('0.1|1.7|3.2|4.8|6.4|8.0|9.5|11.1|12.7|14.3|15.8|17.4|19.0|20.6|22.1|23.7|25.3|26.9|28.4|30.0|31.6|33.2|34.7|36.3|37.9|39.5|41.0|42.6|44.2|45.7|47.3|48.9|50.5|52.0|53.6|55.2|56.8|58.3|59.9|61.5|63.1|64.6|66.2|67.8|69.4|70.9|72.5|74.1|75.7|77.2|78.8|80.4|81.9|83.5|85.1|86.7|88.2|89.8|91.4|93.0|94.5|96.1|97.7|99.3')],
  [0, 4, 0],
  [1, 127, T('E63>R|E62>R|E61>R|E60>R|E59>R|E58>R|E57>R|E56>R|E55>R|E54>R|E53>R|E52>R|E51>R|E50>R|E49>R|E48>R|E47>R|E46>R|E45>R|E44>R|E43>R|E42>R|E41>R|E40>R|E39>R|E38>R|E37>R|E36>R|E35>R|E34>R|E33>R|E32>R|E31>R|E30>R|E29>R|E28>R|E27>R|E26>R|E25>R|E24>R|E23>R|E22>R|E21>R|E20>R|E19>R|E18>R|E17>R|E16>R|E15>R|E14>R|E13>R|E12>R|E11>R|E10>R|E9>R|E8>R|E7>R|E6>R|E5>R|E4>R|E3>R|E2>R|E1>R|E=R|E<R1|E<R2|E<R3|E<R4|E<R5|E<R6|E<R7|E<R8|E<R9|E<R10|E<R11|E<R12|E<R13|E<R14|E<R15|E<R16|E<R17|E<R18|E<R19|E<R20|E<R21|E<R22|E<R23|E<R24|E<R25|E<R26|E<R27|E<R28|E<R29|E<R30|E<R31|E<R32|E<R33|E<R34|E<R35|E<R36|E<R37|E<R38|E<R39|E<R40|E<R41|E<R42|E<R43|E<R44|E<R45|E<R46|E<R47|E<R48|E<R49|E<R50|E<R51|E<R52|E<R53|E<R54|E<R55|E<R56|E<R57|E<R58|E<R59|E<R60|E<R61|E<R62|E<R63')],
  [1, 10, '.1'],
  [1, 127, '64'],
  [0, 37, T('0.5|0.8|1.0|1.3|1.5|1.8|2.0|2.3|2.6|2.8|3.1|3.3|3.6|3.9|4.1|4.4|4.6|4.9|5.2|5.4|5.7|5.9|6.2|6.5|6.7|7.0|7.2|7.5|7.8|8.0|8.3|8.6|8.8|9.1|9.4|9.6|9.9|10.2')],
  [0, 73, T('0.5|0.8|1.0|1.3|1.5|1.8|2.0|2.3|2.6|2.8|3.1|3.3|3.6|3.9|4.1|4.4|4.6|4.9|5.2|5.4|5.7|5.9|6.2|6.5|6.7|7.0|7.2|7.5|7.8|8.0|8.3|8.6|8.8|9.1|9.4|9.6|9.9|10.2|10.4|10.7|11.0|11.2|11.5|11.8|12.1|12.3|12.6|12.9|13.1|13.4|13.7|14.0|14.2|14.5|14.8|15.1|15.4|15.6|15.9|16.2|16.5|16.8|17.1|17.3|17.6|17.9|18.2|18.5|18.8|19.1|19.4|19.7|20.0|20.2')],
  [0, 104, T('0.5|0.8|1.0|1.3|1.5|1.8|2.0|2.3|2.6|2.8|3.1|3.3|3.6|3.9|4.1|4.4|4.6|4.9|5.2|5.4|5.7|5.9|6.2|6.5|6.7|7.0|7.2|7.5|7.8|8.0|8.3|8.6|8.8|9.1|9.4|9.6|9.9|10.2|10.4|10.7|11.0|11.2|11.5|11.8|12.1|12.3|12.6|12.9|13.1|13.4|13.7|14.0|14.2|14.5|14.8|15.1|15.4|15.6|15.9|16.2|16.5|16.8|17.1|17.3|17.6|17.9|18.2|18.5|18.8|19.1|19.4|19.7|20.0|20.2|20.5|20.8|21.1|21.4|21.7|22.0|22.4|22.7|23.0|23.3|23.6|23.9|24.2|24.5|24.9|25.2|25.5|25.8|26.1|26.5|26.8|27.1|27.5|27.8|28.1|28.5|28.8|29.2|29.5|29.9|30.2')],
  [0, 30, 0],
  [1, 13650, 'ms'],
  [0, 127, 0],
  [4, 40, T('32|36|40|45|50|56|63|70|80|90|100|110|125|140|160|180|200|225|250|280|315|355|400|450|500|560|630|700|800|900|1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k')],
  [52, 76, '64'],
  [28, 58, T('500|560|630|700|800|900|1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k|2.2k|2.5k|2.8k|3.2k|3.6k|4.0k|4.5k|5.0k|5.6k|6.3k|7.0k|8.0k|9.0k|10.0k|11.0k|12.0k|14.0k|16.0k')],
  [1, 6820, 'ms'],
  [0, 2, T('L|R|L&R')],
  [0, 127, T('0.000|0.046|0.091|0.137|0.183|0.229|0.275|0.320|0.366|0.412|0.458|0.504|0.549|0.595|0.641|0.687|0.732|0.778|0.824|0.870|0.916|0.961|1.007|1.053|1.099|1.144|1.190|1.236|1.282|1.328|1.373|1.419|1.465|1.511|1.556|1.602|1.648|1.694|1.598|1.785|1.831|1.877|1.923|1.968|2.014|2.060|2.106|2.151|2.197|2.243|2.289|2.335|2.380|2.426|2.472|2.518|2.563|2.609|2.655|2.701|2.747|2.792|2.838|2.884|2.930|3.021|3.113|3.204|3.296|3.387|3.479|3.571|3.662|3.754|3.845|3.937|4.028|4.211|4.395|4.578|4.761|4.944|5.127|5.310|5.493|5.676|5.859|6.042|6.226|6.592|6.958|7.324|7.690|8.057|8.423|8.789|9.155|9.522|9.888|10.25|10.62|10.99|11.72|12.45|13.18|13.92|14.65|15.38|16.11|16.85|17.58|18.31|19.04|19.78|21.24|22.71|24.17|25.63|27.10|28.56|30.03|31.49|32.96|34.42|35.89|37.35|40.28|43.21')],
  [0, 127, T('0.0|0.1|0.2|0.3|0.4|0.5|0.6|0.7|0.8|0.9|1.0|1.1|1.2|1.3|1.4|1.5|1.6|1.7|1.8|1.9|2.0|2.1|2.2|2.3|2.4|2.5|2.6|2.7|2.8|2.9|3.0|3.1|3.2|3.3|3.4|3.5|3.6|3.7|3.8|3.9|4.0|4.1|4.2|4.3|4.4|4.5|4.6|4.7|4.8|4.9|5.0|5.1|5.2|5.3|5.4|5.5|5.6|5.7|5.8|5.9|6.0|6.1|6.2|6.3|6.4|6.5|6.6|6.7|6.8|6.9|7.0|7.1|7.2|7.3|7.4|7.5|7.6|7.7|7.8|7.9|8.0|8.1|8.2|8.3|8.4|8.5|8.6|8.7|8.8|8.9|9.0|9.1|9.2|9.3|9.4|9.5|9.6|9.7|9.8|9.9|10.0|11.1|12.2|13.3|14.4|15.5|17.1|18.6|20.2|21.8|23.3|24.9|26.5|28.0|29.6|31.2|32.8|34.3|35.9|37.5|39.0|40.6|42.2|43.7|45.3|46.9|48.4|50.0')],
  [0, 1, T('mono|stereo')],
  [4, 124, T('-180|-177|-174|-171|-168|-165|-162|-159|-156|-153|-150|-147|-144|-141|-138|-135|-132|-129|-126|-123|-120|-117|-114|-111|-108|-105|-102|-99|-96|-93|-90|-87|-84|-81|-78|-75|-72|-69|-66|-63|-60|-57|-54|-51|-48|-45|-42|-39|-36|-33|-30|-27|-24|-21|-18|-15|-12|-9|-6|-3|+0|+3|+6|+9|+12|+15|+18|+21|+24|+27|+30|+33|+36|+39|+42|+45|+48|+51|+54|+57|+60|+63|+66|+69|+72|+75|+78|+81|+84|+87|+90|+93|+96|+99|+102|+105|+108|+111|+114|+117|+120|+123|+126|+129|+132|+135|+138|+141|+144|+147|+150|+153|+156|+159|+162|+165|+168|+171|+174|+177|+180')],
  [4, 10, 0],
  [3, 5, 0],
  [14, 114, '64'],
  [0, 5, T('L\u2194R|L\u2192R|L\u2190R|Lturn|Rturn|L/R')],
  [10, 120, '.1'],
  [8, 40, T('50|56|63|70|80|90|100|110|125|140|160|180|200|225|250|280|315|355|400|450|500|560|630|700|800|900|1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k')],
  [14, 54, T('100|110|125|140|160|180|200|225|250|280|315|355|400|450|500|560|630|700|800|900|1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k|2.2k|2.5k|2.8k|3.2k|3.6k|4.0k|4.5k|5.0k|5.6k|6.3k|7.0k|8.0k|9.0k|10.0k')],
  [0, 19, T('1|2|3|4|5|6|7|8|9|10|12|14|16|18|20|23|26|30|35|40')],
  [0, 15, T('10|15|25|35|45|55|65|75|85|100|115|140|170|230|340|680')],
  [55, 97, T('-72|-71|-70|-69|-68|-67|-66|-65|-64|-63|-62|-61|-60|-59|-58|-57|-56|-55|-54|-53|-52|-51|-50|-49|-48|-47|-46|-45|-44|-43|-42|-41|-40|-39|-38|-37|-36|-35|-34|-33|-32|-31|-30')],
  [79, 121, T('-48|-47|-46|-45|-44|-43|-42|-41|-40|-39|-38|-37|-36|-35|-34|-33|-32|-31|-30|-29|-28|-27|-26|-25|-24|-23|-22|-21|-20|-19|-18|-17|-16|-15|-14|-13|-12|-11|-10|-9|-8|-7|-6')],
  [0, 7, T('1.0|1.5|2.0|3.0|5.0|7.0|10.0|20.0')],
  [0, 3, T('off|stack|combo|tube')],
  [0, 127, T('0.1|3.2|6.4|9.5|12.7|15.8|19.0|22.1|25.3|28.4|31.6|34.7|37.9|41.0|44.2|47.3|50.5|53.6|56.8|59.9|63.1|66.2|69.4|72.5|75.7|78.8|82.0|85.1|88.3|91.4|94.6|97.7|100.9|104.0|107.2|110.3|113.5|116.6|119.8|122.9|126.1|129.2|132.4|135.5|138.6|141.8|144.9|148.1|151.2|154.4|157.5|160.7|163.8|167.0|170.1|173.3|176.4|179.6|182.7|185.9|189.0|192.2|195.3|198.5|201.6|204.8|207.9|211.1|214.2|217.4|220.5|223.7|226.8|230.0|233.1|236.3|239.4|242.6|245.7|248.9|252.0|255.2|258.3|261.5|264.6|267.7|270.9|274.0|277.2|280.3|283.5|286.6|289.8|292.9|296.1|299.2|302.4|305.5|308.7|311.8|315.0|318.1|321.3|324.4|327.6|330.7|333.9|337.0|340.2|343.3|346.5|349.6|352.8|355.9|359.1|362.2|365.4|368.5|371.7|374.8|378.0|381.1|384.3|387.4|390.6|393.7|396.9|400.0')],
  [1, 127, T('D63>W|D62>W|D61>W|D60>W|D59>W|D58>W|D57>W|D56>W|D55>W|D54>W|D53>W|D52>W|D51>W|D50>W|D49>W|D48>W|D47>W|D46>W|D45>W|D44>W|D43>W|D42>W|D41>W|D40>W|D39>W|D38>W|D37>W|D36>W|D35>W|D34>W|D33>W|D32>W|D31>W|D30>W|D29>W|D28>W|D27>W|D26>W|D25>W|D24>W|D23>W|D22>W|D21>W|D20>W|D19>W|D18>W|D17>W|D16>W|D15>W|D14>W|D13>W|D12>W|D11>W|D10>W|D9>W|D8>W|D7>W|D6>W|D5>W|D4>W|D3>W|D2>W|D1>W|D=W|D<W1|D<W2|D<W3|D<W4|D<W5|D<W6|D<W7|D<W8|D<W9|D<W10|D<W11|D<W12|D<W13|D<W14|D<W15|D<W16|D<W17|D<W18|D<W19|D<W20|D<W21|D<W22|D<W23|D<W24|D<W25|D<W26|D<W27|D<W28|D<W29|D<W30|D<W31|D<W32|D<W33|D<W34|D<W35|D<W36|D<W37|D<W38|D<W39|D<W40|D<W41|D<W42|D<W43|D<W44|D<W45|D<W46|D<W47|D<W48|D<W49|D<W50|D<W51|D<W52|D<W53|D<W54|D<W55|D<W56|D<W57|D<W58|D<W59|D<W60|D<W61|D<W62|D<W63')],
  [4, 12, 0],
  [3, 6, 0],
  [40, 88, '64'],
  [1, 127, T('L63|L62|L61|L60|L59|L58|L57|L56|L55|L54|L53|L52|L51|L50|L49|L48|L47|L46|L45|L44|L43|L42|L41|L40|L39|L38|L37|L36|L35|L34|L33|L32|L31|L30|L29|L28|L27|L26|L25|L24|L23|L22|L21|L20|L19|L18|L17|L16|L15|L14|L13|L12|L11|L10|L9|L8|L7|L6|L5|L4|L3|L2|L1|C|R1|R2|R3|R4|R5|R6|R7|R8|R9|R10|R11|R12|R13|R14|R15|R16|R17|R18|R19|R20|R21|R22|R23|R24|R25|R26|R27|R28|R29|R30|R31|R32|R33|R34|R35|R36|R37|R38|R39|R40|R41|R42|R43|R44|R45|R46|R47|R48|R49|R50|R51|R52|R53|R54|R55|R56|R57|R58|R59|R60|R61|R62|R63')],
  [1, 127, T('L63>H|L62>H|L61>H|L60>H|L59>H|L58>H|L57>H|L56>H|L55>H|L54>H|L53>H|L52>H|L51>H|L50>H|L49>H|L48>H|L47>H|L46>H|L45>H|L44>H|L43>H|L42>H|L41>H|L40>H|L39>H|L38>H|L37>H|L36>H|L35>H|L34>H|L33>H|L32>H|L31>H|L30>H|L29>H|L28>H|L27>H|L26>H|L25>H|L24>H|L23>H|L22>H|L21>H|L20>H|L19>H|L18>H|L17>H|L16>H|L15>H|L14>H|L13>H|L12>H|L11>H|L10>H|L9>H|L8>H|L7>H|L6>H|L5>H|L4>H|L3>H|L2>H|L1>H|L=H|L<H1|L<H2|L<H3|L<H4|L<H5|L<H6|L<H7|L<H8|L<H9|L<H10|L<H11|L<H12|L<H13|L<H14|L<H15|L<H16|L<H17|L<H18|L<H19|L<H20|L<H21|L<H22|L<H23|L<H24|L<H25|L<H26|L<H27|L<H28|L<H29|L<H30|L<H31|L<H32|L<H33|L<H34|L<H35|L<H36|L<H37|L<H38|L<H39|L<H40|L<H41|L<H42|L<H43|L<H44|L<H45|L<H46|L<H47|L<H48|L<H49|L<H50|L<H51|L<H52|L<H53|L<H54|L<H55|L<H56|L<H57|L<H58|L<H59|L<H60|L<H61|L<H62|L<H63')],
  [0, 60, T('0|3|6|9|12|15|18|21|24|27|30|33|36|39|42|45|48|51|54|57|60|63|66|69|72|75|78|81|84|87|90|93|96|99|102|105|108|111|114|117|120|123|126|129|132|135|138|141|144|147|150|153|156|159|162|165|168|171|174|177|180')],
  [0, 1, T('normal|inverse')],
  [52, 67, T('10|15|25|35|45|55|65|75|85|100|115|140|170|230|340|680')],
  [0, 127, T('48.0k|24.0k|16.0k|12.0k|9.60k|8.00k|6.86k|6.00k|5.33k|4.80k|4.36k|4.00k|3.69k|3.43k|3.20k|3.00k|2.82k|2.67k|2.53k|2.40k|2.29k|2.18k|2.09k|2.00k|1.92k|1.85k|1.78k|1.71k|1.66k|1.60k|1.55k|1.50k|1.45k|1.41k|1.37k|1.33k|1.30k|1.26k|1.23k|1.20k|1.17k|1.14k|1.12k|1.09k|1.07k|1.04k|1.02k|1.00k|980|960|941|923|906|889|873|857|842|828|814|800|787|774|762|750|738|727|716|706|696|686|676|667|658|649|640|632|623|615|608|600|593|585|578|571|565|558|552|545|539|533|527|522|516|511|505|500|495|490|485|480|475|471|466|462|457|453|449|444|440|436|432|429|425|421|417|414|410|407|403|400|397|393|390|387|384|381|378|375')],
  [1, 127, 0],
  [0, 42, T('-6|-5|-4|-3|-2|-1|+0|+1|+2|+3|+4|+5|+6|+7|+8|+9|+10|+11|+12|+13|+14|+15|+16|+17|+18|+19|+20|+21|+22|+23|+24|+25|+26|+27|+28|+29|+30|+31|+32|+33|+34|+35|+36')],
  [10, 60, T('63|70|80|90|100|110|125|140|160|180|200|225|250|280|315|355|400|450|500|560|630|700|800|900|1.0k|1.1k|1.2k|1.4k|1.6k|1.8k|2.0k|2.2k|2.5k|2.8k|3.2k|3.6k|4.0k|4.5k|5.0k|5.6k|6.3k|7.0k|8.0k|9.0k|10.0k|11.0k|12.0k|14.0k|16.0k|18.0k|thru')],
  [0, 5, T('thru|pbass|radio|tel|clean|low')],
  [0, 6, 0],
  [0, 1, T('off|on')],
  [0, 5, T('S-H|L-H|rdm|rvs|plt|spr')],
  [0, 127, T('0.1|0.3|0.4|0.6|0.7|0.9|1.0|1.2|1.4|1.5|1.7|1.8|2.0|2.1|2.3|2.5|2.6|2.8|2.9|3.1|3.2|3.4|3.5|3.7|3.9|4.0|4.2|4.3|4.5|4.6|4.8|5.0|5.1|5.3|5.4|5.6|5.7|5.9|6.1|6.2|6.4|6.5|6.7|6.8|7.0|7.2|7.3|7.5|7.6|7.8|7.9|8.1|8.2|8.4|8.6|8.7|8.9|9.0|9.2|9.3|9.5|9.7|9.8|10.0|10.1|10.3|10.4|10.6|10.8|10.9|11.1|11.2|11.4|11.5|11.7|11.9|12.0|12.2|12.3|12.5|12.6|12.8|12.9|13.1|13.3|13.4|13.6|13.7|13.9|14.0|14.2|14.4|14.5|14.7|14.8|15.0|15.1|15.3|15.5|15.6|15.8|15.9|16.1|16.2|16.4|16.6|16.7|16.9|17.0|17.2|17.3|17.5|17.6|17.8|18.0|18.1|18.3|18.4|18.6|18.7|18.9|19.1|19.2|19.4|19.5|19.7|19.8|20.0')],
  [0, 3, 0],
  [0, 1, T('typeA|typeB')],
];
// effect types: [name, [setting, place in the performance, kind]...]
const P = (s) => s.split(';').filter(Boolean).map((x) => { const [n, at, k] = x.split(':'); return [n, parseInt(at, 16), Number(k)]; });
export const REVERBS = [
  ['No Effect', P('')],
  ['Hall1', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Hall2', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Room1', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Room2', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Room3', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Stage1', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Stage2', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Plate', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['White Room', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Width:5a:10;Height:5c:11;Depth:5e:12;Wall Vary:60:13;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Tunnel', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Width:5a:10;Height:5c:11;Depth:5e:12;Wall Vary:60:13;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Basement', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Width:5a:10;Height:5c:11;Depth:5e:12;Wall Vary:60:13;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Canyon', P('ReverbTime:50:0;Diffusion:52:1;InitDelay:54:2;HPF Cutoff:56:3;LPFCutoff:58:4;Width:5a:10;Height:5c:11;Depth:5e:12;Wall Vary:60:13;Rev Delay:62:5;Density:63:6;ER/Rev:64:7;High Damp:65:8;FB Level:66:9')],
  ['Delay LCR', P('LchDelay:50:14;RchDelay:52:14;CchDelay:54:14;FB Delay:56:14;FB Level:58:9;Cch Level:5a:15;High Damp:5c:8;EQ LowFreq:64:16;EQ Low Gain:65:17;EQ HiFreq:66:18;EQ Hi Gain:67:17')],
  ['Delay L,R', P('LchDelay:50:14;RchDelay:52:14;FBDelay1:54:14;FBDelay2:56:14;FB Level:58:9;High Damp:5a:8;EQ LowFreq:64:16;EQ Low Gain:65:17;EQ HiFreq:66:18;EQ Hi Gain:67:17')],
  ['Echo', P('LchDelay1:50:19;Lch FB Lvl:52:9;RchDelay1:54:19;Rch FB Lvl:56:9;High Damp:58:8;LchDelay2:5a:19;RchDelay2:5c:19;Delay2 Lvl:5e:15;EQ LowFreq:64:16;EQ Low Gain:65:17;EQ HiFreq:66:18;EQ Hi Gain:67:17')],
  ['CrossDelay', P('L\u2192R Delay:50:19;R\u2192L Delay:52:19;FB Level:54:9;InputSelect:56:20;High Damp:58:8;EQ LowFreq:64:16;EQ Low Gain:65:17;EQ HiFreq:66:18;EQ Hi Gain:67:17')],
];
export const VARIATIONS = [
  ['No Effect', P('')],
  ['Chorus', P('LFO Freq:68:21;LFO Depth:6a:15;FB Level:6c:9;Delay Ofst:6e:22;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17;Mode:84:23')],
  ['Celeste', P('LFO Freq:68:21;LFO Depth:6a:15;FB Level:6c:9;Delay Ofst:6e:22;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17;Mode:84:23')],
  ['Flanger', P('LFO Freq:68:21;LFO Depth:6a:15;FB Level:6c:9;Delay Ofst:6e:22;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17;LFO Phase:82:24')],
  ['Symphonic', P('LFO Freq:68:21;LFO Depth:6a:15;Delay Ofst:6c:22;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['Phaser1', P('LFO Freq:68:21;LFO Depth:6a:15;Phase Shift:6c:15;FB Level:6e:9;Stage:7c:25;Diffuse:7e:23;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['Phaser2', P('LFO Freq:68:21;LFO Depth:6a:15;Phase Shift:6c:15;FB Level:6e:9;Stage:7c:26;LFO Phase:80:24;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['Ens Detune', P('Detune:68:27;InitDelayL:6a:22;InitDelayR:6c:22;EQ LowFreq:7c:16;EQ Low Gain:7e:17;EQ HiFreq:80:18;EQ Hi Gain:82:17')],
  ['Rotary SP', P('LFO Freq:68:21;LFO Depth:6a:15;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['Tremolo', P('LFO Freq:68:21;AM Depth:6a:15;PM Depth:6c:15;LFO Phase:82:24;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17;Mode:84:23')],
  ['Auto Pan', P('LFO Freq:68:21;L/R Depth:6a:15;F/R Depth:6c:15;PAN Dir:6e:28;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['Auto Wah', P('LFO Freq:68:21;LFO Depth:6a:15;Cutoff Freq:6c:15;Resonance:6e:29;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['Touch Wah', P('Sensitivty:68:15;Cutoff Freq:6a:15;Resonance:6c:29;EQ LowFreq:72:16;EQ Low Gain:74:17;EQ HiFreq:76:18;EQ Hi Gain:78:17')],
  ['3-Band EQ', P('Low Freq:72:30;Low Gain:68:17;Mid Freq:6a:31;Mid Gain:6c:17;Mid Q:6e:29;High Freq:74:18;High Gain:70:17;Mode:84:23')],
  ['HM Enhncer', P('HPFCutoff:68:18;Drive:6a:15;Mix Level:6c:15')],
  ['Noise Gate', P('Attack:68:32;Release:6a:33;Threshold:6c:34;OutputLevel:6e:15')],
  ['Compressor', P('Attack:68:32;Release:6a:33;Threshold:6c:35;Ratio:6e:36;OutputLevel:70:15')],
  ['Distortion', P('Drive:68:15;EQ LowFreq:6a:16;EQ Low Gain:6c:17;EQMidFreq:74:31;EQ Mid Gain:76:17;EQ Mid Q:78:29;LPFCutoff:6e:4;Edge:7c:15;OutputLevel:70:15')],
  ['Overdrive', P('Drive:68:15;EQ LowFreq:6a:16;EQ Low Gain:6c:17;EQMidFreq:74:31;EQ Mid Gain:76:17;EQ Mid Q:78:29;LPFCutoff:6e:4;Edge:7c:15;OutputLevel:70:15')],
  ['Amp Sim', P('Drive:68:15;Amp Type:6a:37;LPFCutoff:6c:4;Edge:7c:15;OutputLevel:6e:15')],
  ['Delay LCR', P('LchDelay:68:14;RchDelay:6a:14;CchDelay:6c:14;FB Delay:6e:14;FB Level:70:9;Cch Level:72:15;High Damp:74:8;EQ LowFreq:80:16;EQ Low Gain:82:17;EQ HiFreq:84:18;EQ Hi Gain:86:17')],
  ['Delay L,R', P('LchDelay:68:14;RchDelay:6a:14;FBDelay1:6c:14;FBDelay2:6e:14;FB Level:70:9;High Damp:72:8;EQ LowFreq:80:16;EQ Low Gain:82:17;EQ HiFreq:84:18;EQ Hi Gain:86:17')],
  ['Echo', P('LchDelay1:68:19;Lch FB Lvl:6a:9;RchDelay1:6c:19;Rch FB Lvl:6e:9;High Damp:70:8;LchDelay2:72:19;RchDelay2:74:19;Delay2 Lvl:76:15;EQ LowFreq:80:16;EQ Low Gain:82:17;EQ HiFreq:84:18;EQ Hi Gain:86:17')],
  ['CrossDelay', P('L\u2192R Delay:68:19;R\u2192L Delay:6a:19;FB Level:6c:9;InputSelect:6e:20;High Damp:70:8;EQ LowFreq:80:16;EQ Low Gain:82:17;EQ HiFreq:84:18;EQ Hi Gain:86:17')],
  ['Karaoke', P('DelayTime:68:38;FB Level:6a:9;HPF Cutoff:6c:3;LPFCutoff:6e:4')],
  ['Hall', P('ReverbTime:68:0;Diffusion:6a:1;InitDelay:6c:2;HPF Cutoff:6e:3;LPFCutoff:70:4;Density:7e:6;ER/Rev:80:7;High Damp:82:8;FB Level:84:9')],
  ['Room', P('ReverbTime:68:0;Diffusion:6a:1;InitDelay:6c:2;HPF Cutoff:6e:3;LPFCutoff:70:4;Density:7e:6;ER/Rev:80:7;High Damp:82:8;FB Level:84:9')],
  ['Stage', P('ReverbTime:68:0;Diffusion:6a:1;InitDelay:6c:2;HPF Cutoff:6e:3;LPFCutoff:70:4;Density:7e:6;ER/Rev:80:7;High Damp:82:8;FB Level:84:9')],
  ['Plate', P('ReverbTime:68:0;Diffusion:6a:1;InitDelay:6c:2;HPF Cutoff:6e:3;LPFCutoff:70:4;Density:7e:6;ER/Rev:80:7;High Damp:82:8;FB Level:84:9')],
];
export const INSERTIONS = [
  ['Thru', P('')],
  ['Chorus', P('LFO Freq:88:21;LFO Depth:8a:15;FB Level:8c:9;Delay Ofst:8e:22;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17;Mode:a4:23;Dry/Wet:9a:39')],
  ['Celeste', P('LFO Freq:88:21;LFO Depth:8a:15;FB Level:8c:9;Delay Ofst:8e:22;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17;Mode:a4:23;Dry/Wet:9a:39')],
  ['Flanger', P('LFO Freq:88:21;LFO Depth:8a:15;FB Level:8c:9;Delay Ofst:8e:22;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17;LFO Phase:a2:24;Dry/Wet:9a:39')],
  ['Symphonic', P('LFO Freq:88:21;LFO Depth:8a:15;Delay Ofst:8c:22;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17;Dry/Wet:9a:39')],
  ['Phaser1', P('LFO Freq:88:21;LFO Depth:8a:15;Phase Shift:8c:15;FB Level:8e:9;Stage:9c:40;Diffuse:9e:23;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Dry/Wet:9a:39')],
  ['Phaser2', P('LFO Freq:88:21;LFO Depth:8a:15;Phase Shift:8c:15;FB Level:8e:9;Stage:9c:41;LFO Phase:a0:24;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Dry/Wet:9a:39')],
  ['Pitch Chng', P('Pitch:88:42;InitDelay:8a:38;Fine1:8c:27;Fine2:8e:27;FB Level:90:9;Pan1:9c:43;Out Level1:9e:15;Pan2:a0:43;Out Level2:a2:15;Dry/Wet:9a:39')],
  ['Ens Detune', P('Detune:88:27;InitDelayL:8a:22;InitDelayR:8c:22;EQ LowFreq:9c:16;EQ Low Gain:9e:17;EQ HiFreq:a0:18;EQ Hi Gain:a2:17;Dry/Wet:9a:39')],
  ['Rotary SP', P('LFO Freq:88:21;LFO Depth:8a:15;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17;Dry/Wet:9a:39')],
  ['2WayRotary', P('Rotor Spd:88:21;Drive Low:8a:15;Drive High:8c:15;Low/High:8e:44;Mic Angle:9e:45;CrossFreq:9c:31;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17')],
  ['Tremolo', P('LFO Freq:88:21;AM Depth:8a:15;PM Depth:8c:15;LFO Phase:a2:24;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17;Mode:a4:23')],
  ['Auto Pan', P('LFO Freq:88:21;L/R Depth:8a:15;F/R Depth:8c:15;PAN Dir:8e:28;EQ LowFreq:92:16;EQ Low Gain:94:17;EQMidFreq:9c:31;EQ Mid Gain:9e:17;EQ Mid Q:a0:29;EQ HiFreq:96:18;EQ Hi Gain:98:17')],
  ['Ambience', P('Delay Time:88:22;Phase:8a:46;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Dry/Wet:9a:39')],
  ['A-Wah+Dist', P('LFO Freq:88:21;LFO Depth:8a:15;Cutoff Freq:8c:15;Resonance:8e:29;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Drive:9c:15;DS Low Gain:9e:17;DS Mid Gain:a0:17;LPFCutoff:a2:4;OutputLevel:a4:15;Dry/Wet:9a:39')],
  ['A-Wah+Odrv', P('LFO Freq:88:21;LFO Depth:8a:15;Cutoff Freq:8c:15;Resonance:8e:29;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Drive:9c:15;DS Low Gain:9e:17;DS Mid Gain:a0:17;LPFCutoff:a2:4;OutputLevel:a4:15;Dry/Wet:9a:39')],
  ['T-Wah+Dist', P('Sensitivty:88:15;Cutoff Freq:8a:15;Resonance:8c:29;Release:a6:47;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Drive:9c:15;DS Low Gain:9e:17;DS Mid Gain:a0:17;LPFCutoff:a2:4;OutputLevel:a4:15;Dry/Wet:9a:39')],
  ['T-Wah+Odrv', P('Sensitivty:88:15;Cutoff Freq:8a:15;Resonance:8c:29;Release:a6:47;EQ LowFreq:92:16;EQ Low Gain:94:17;EQ HiFreq:96:18;EQ Hi Gain:98:17;Drive:9c:15;DS Low Gain:9e:17;DS Mid Gain:a0:17;LPFCutoff:a2:4;OutputLevel:a4:15;Dry/Wet:9a:39')],
  ['Wah+DS+Dly', P('Sensitivty:9c:15;Cutoff Freq:9e:15;Resonance:a0:29;Release:a2:47;Drive:8e:15;OutputLevel:90:15;DS Low Gain:92:17;DS Mid Gain:94:17;Delay:88:14;FB Level:8a:9;Delay Mix:8c:15;Dry/Wet:9a:39')],
  ['Wah+OD+Dly', P('Sensitivty:9c:15;Cutoff Freq:9e:15;Resonance:a0:29;Release:a2:47;Drive:8e:15;OutputLevel:90:15;DS Low Gain:92:17;DS Mid Gain:94:17;Delay:88:14;FB Level:8a:9;Delay Mix:8c:15;Dry/Wet:9a:39')],
  ['Lo-Fi', P('Smpl Freq:88:48;Word Length:8a:49;Output Gain:8c:50;LPFCutoff:8e:51;LPF Reso:92:29;Filter:90:52;Bit Assign:94:53;Emphasis:96:54;Dry/Wet:9a:39')],
  ['3-Band EQ', P('Low Freq:92:30;Low Gain:88:17;Mid Freq:8a:31;Mid Gain:8c:17;Mid Q:8e:29;High Freq:94:18;High Gain:90:17;Mode:a4:23')],
  ['HM Enhncer', P('HPFCutoff:88:18;Drive:8a:15;Mix Level:8c:15')],
  ['Noise Gate', P('Attack:88:32;Release:8a:33;Threshold:8c:34;OutputLevel:8e:15')],
  ['Compressor', P('Attack:88:32;Release:8a:33;Threshold:8c:35;Ratio:8e:36;OutputLevel:90:15')],
  ['Comp+Dist', P('Attack:9e:32;Release:a0:33;Threshold:a2:35;Ratio:a4:36;Drive:88:15;EQ LowFreq:8a:16;EQ Low Gain:8c:17;EQMidFreq:94:31;EQ Mid Gain:96:17;EQ Mid Q:98:29;LPFCutoff:8e:4;Edge:9c:15;OutputLevel:90:15;Dry/Wet:9a:39')],
  ['Cmp+DS+Dly', P('Attack:9c:32;Release:9e:33;Threshold:a0:35;Ratio:a2:36;Drive:8e:15;OutputLevel:90:15;DS Low Gain:92:17;DS Mid Gain:94:17;Delay:88:14;FB Level:8a:9;Delay Mix:8c:15;Dry/Wet:9a:39')],
  ['Cmp+OD+Dly', P('Attack:9c:32;Release:9e:33;Threshold:a0:35;Ratio:a2:36;Drive:8e:15;OutputLevel:90:15;DS Low Gain:92:17;DS Mid Gain:94:17;Delay:88:14;FB Level:8a:9;Delay Mix:8c:15;Dry/Wet:9a:39')],
  ['Distortion', P('Drive:88:15;EQ LowFreq:8a:16;EQ Low Gain:8c:17;EQMidFreq:94:31;EQ Mid Gain:96:17;EQ Mid Q:98:29;LPFCutoff:8e:4;Edge:9c:15;OutputLevel:90:15;Dry/Wet:9a:39')],
  ['Dist+Delay', P('Drive:92:15;DS Low Gain:96:17;DS Mid Gain:98:17;LchDelay:88:14;RchDelay:8a:14;FB Delay:8c:14;FB Level:8e:9;Delay Mix:90:15;OutputLevel:94:15;Dry/Wet:9a:39')],
  ['Overdrive', P('Drive:88:15;EQ LowFreq:8a:16;EQ Low Gain:8c:17;EQMidFreq:94:31;EQ Mid Gain:96:17;EQ Mid Q:98:29;LPFCutoff:8e:4;Edge:9c:15;OutputLevel:90:15;Dry/Wet:9a:39')],
  ['Odrv+Delay', P('Drive:92:15;DS Low Gain:96:17;DS Mid Gain:98:17;LchDelay:88:14;RchDelay:8a:14;FB Delay:8c:14;FB Level:8e:9;Delay Mix:90:15;OutputLevel:94:15;Dry/Wet:9a:39')],
  ['Amp Sim', P('Drive:88:15;Amp Type:8a:37;LPFCutoff:8c:4;Edge:9c:15;OutputLevel:8e:15;Dry/Wet:9a:39')],
  ['Delay LCR', P('LchDelay:88:14;RchDelay:8a:14;CchDelay:8c:14;FB Delay:8e:14;FB Level:90:9;Cch Level:92:15;High Damp:94:8;EQ LowFreq:a0:16;EQ Low Gain:a2:17;EQ HiFreq:a4:18;EQ Hi Gain:a6:17;Dry/Wet:9a:39')],
  ['Delay L,R', P('LchDelay:88:14;RchDelay:8a:14;FBDelay1:8c:14;FBDelay2:8e:14;FB Level:90:9;High Damp:92:8;EQ LowFreq:a0:16;EQ Low Gain:a2:17;EQ HiFreq:a4:18;EQ Hi Gain:a6:17;Dry/Wet:9a:39')],
  ['Echo', P('LchDelay1:88:19;Lch FB Lvl:8a:9;RchDelay1:8c:19;Rch FB Lvl:8e:9;High Damp:90:8;LchDelay2:92:19;RchDelay2:94:19;Delay2 Lvl:96:15;EQ LowFreq:a0:16;EQ Low Gain:a2:17;EQ HiFreq:a4:18;EQ Hi Gain:a6:17;Dry/Wet:9a:39')],
  ['CrossDelay', P('L\u2192R Delay:88:19;R\u2192L Delay:8a:19;FB Level:8c:9;InputSelect:8e:20;High Damp:90:8;EQ LowFreq:a0:16;EQ Low Gain:a2:17;EQ HiFreq:a4:18;EQ Hi Gain:a6:17;Dry/Wet:9a:39')],
  ['ER 1', P('Early Type:88:55;Room Size:8a:56;Diffusion:8c:1;InitDelay:8e:38;FB Level:90:9;HPF Cutoff:92:3;LPFCutoff:94:4;Liveness:9c:1;Density:9e:57;High Damp:a0:8;Dry/Wet:9a:39')],
  ['ER 2', P('Early Type:88:55;Room Size:8a:56;Diffusion:8c:1;InitDelay:8e:38;FB Level:90:9;HPF Cutoff:92:3;LPFCutoff:94:4;Liveness:9c:1;Density:9e:57;High Damp:a0:8;Dry/Wet:9a:39')],
  ['Gate Rev', P('Gate Type:88:58;Room Size:8a:56;Diffusion:8c:1;InitDelay:8e:38;FB Level:90:9;HPF Cutoff:92:3;LPFCutoff:94:4;Liveness:9c:1;Density:9e:57;High Damp:a0:8;Dry/Wet:9a:39')],
  ['Revrs Gate', P('Gate Type:88:58;Room Size:8a:56;Diffusion:8c:1;InitDelay:8e:38;FB Level:90:9;HPF Cutoff:92:3;LPFCutoff:94:4;Liveness:9c:1;Density:9e:57;High Damp:a0:8;Dry/Wet:9a:39')],
];
/** Names of the preset voices, banks A-K. */
export const VOICE_NAMES = [
  T('Ballad EP|Clavmann|Clavmann 2|Digi Clav|DX7Classic|Mtrial Pno|MtrialPno2|MtrialPno3|Real Rose|Rose Att|Rose Sft1|Rose Sft2|Suit Rose|Velvt Rose|'
    + '4 Op Clav|Da Comp|Synth Bell|Tabla|B3JazzComp|B3Perc3rd|DrawOrgn|DrawOrgn2|DrawOrgn3|Fs-Organ|Full Drawb|Ham Organ|OR-Right|Organ Fseq|The Lounge|'
    + 'Jazz Gtr|Stratmann|Acid King|Ana Bass|AttackBass|B-Rave|Bassline 1|Bassline 2|BlegBass|DidgBass|Dry Syn|FM Bass|FundaBass|HyperFuzz|JungleBass|'
    + 'LoFiAcid|Matze|Moon Bass|Phone Bass|PlastBass|PunchBass|Syn Bass|Technical|FairyStrgs|JMichel|OB String|ResoStrgs|Saws|SloDu Saws|SS String|'
    + 'SS String2|HitMatrial|ANSweep|FS Brass|Hook|ObiehornL|ObiehornR|Quackz|Stab|Swell|Kuchibue|Dual Saws2|DualSquare|Earth Lead|Fetish|Glass Harp|Glider|'
    + 'Lead Saw|Mitosis|Retronic|Score Pad|Tech Lead|Trance Csm|Voc Lead|Add Pad|Beauty|Brassetra|CineSweep|Fat Pad|FormantPad|FormSweep1|FormSweep2|'
    + 'FormSweep3|FormSweep4|FS Moby II|Heimdal|LFO Pad|Moving|Nebulous|OBx Pad|OBx Pad2|Octavian|Paddy|Qwerty|Saws&Hold|Saws2|SleepyPad|Spacy Pad|Starship|'
    + 'SuperPad|SweepersVx|Tech Lead2|The Seeker|The Shadow|Thermal|VocPhaseA|Win Pad|Wind|Caravan|DippeDut|Furry Bell|Glacial|Miracle|MizuGuitar|Morph|'
    + 'Nightmare|RythmLoop|Sho|Spiral'),
  T('BagPipe|BagPipe-dl|Gamelan|Gamelan2|Mukkuri|SuikinStr|Thai Boxin|ThumKalimb|Big-Gamlan|Eth-Drum1|Eth-Drum2|Beep VoX|Dark|ForceField|Ghost|Ghost2|'
    + 'Magic|Night|Open Fseq|RadioNoise|Reso SE|Saucer|Scaling SE|Slow Atk|SpaceBomb|WalkinRobo|Warp1|Warp2|09 OpenHat|09ClHatBel|Beat BD|Beat Cym|Beat SD|'
    + 'Beat Zap|Boom|Choos|ClosedHat1|ClosedHat2|DanceKick|FS-Kick1|FS-Kick2|FS-Kick3|Hatty|Hihat|Nu Kick 1|Nu Kick 2|Nu Kick 3|Nu Snare 1|Nu Snare 2|'
    + 'Nu Snare 3|Open Hat 1|Open Hat 2|PowerKick|Snare|Tchak|Tech BD|Tech HH|Tech Rim|Tech SD|TR Kick|TR Snare|DigiSQ1R|DigiSQ3|DogBytes|Fast&Cheap|'
    + 'Fmt-Pluck|FunKey|Funky Tech|Fusion|Metallic|NoiseDecay|Raymond|SawSaw|Snow Decay|Snow Pixy|Spellbound|Syncorgano|Thin Mini|VeloSweep|Vox Tron|Zansyo|'
    + 'Zapper|Celebratn|Eh Human|FairyVoice|FormSweep|FS-Choir|FS-Sweep|Homy|Human|Ih Human|Man_Eh|NoisyVce|Oh Human|Shaman Woo|Spacy Aaah|Spacy FX|'
    + 'SpacySweep|SweepyVce|VocoSweep|VocPhaseB|AN Arp 1|AN Arp 2|Compu Saw|DigiSQ1|DigiSQ2|Drw-EuroDr|Hard Pulse|Harry|New Key|Power Key|RythmLoop2|Saw Pad|'
    + 'TekBass|FseqBase01|FseqBase02|FseqBase03|FseqBase04|FseqBase05|FseqBase06|FseqBase07|FseqBase08|FseqBase09|FseqBase10|FseqBase11|FseqBase12|'
    + 'FseqBase13|FseqBase14'),
  T('FortePno 1|FortePno 2|MM-Piano 1|MM-Piano 2|Pianotone1|Pianotone2|Pianotone3|5thPiano 1|5thPiano 2|PrprdPiano|Claviano|BrightPno1|BrightPno2|'
    + 'BrightPno3|Dark Piano|Digi Piano|PianoDrops|PowerPiano|CP70 1|CP70 2|CP70 3|El.Grand 1|El.Grand 2|El.Grand 3|El.Grand 4|MM-ElGnd 1|MM-ElGnd 2|'
    + 'E.Piano 1|E.Piano 2|E.Piano 3|E.Piano 4|E.Piano 5|E.Piano 6|E.Piano 7|E.Piano 8|E.Piano 9|E.Piano 10|E.Piano 11|E.Piano 12|E.Piano 13|E.Piano 14|'
    + 'E.Piano 15|E.Piano 16|E.Piano 17|Aclectic|DX-Road 1|DX-Road 2|DX-Road 3|DX-Road 4|DX-Road 5|BrightEP 1|BrightEP 2|EP 1967|EP 1970|EP 1980|EP 1985|'
    + 'Soft EP 1|Soft EP 2|Soft EP 3|Hard EP 1|Hard EP 2|Hard EP 3|Hard EP 4|Clicky EP|Digitine|Woody EP|Metaltine|Tinesquawk|FullTine 1|FullTine 2|Wurli EP|'
    + 'Wurli Road|Dark Wurli|Big Wurlt|Andrian|Blustig|Woodmetal|CastePiano|Chorus EP|BigJazzyEP|ClearElPno|NiteclubEP|CosaRosa|DX-Ragtime|Digi Poly|Duke EP|'
    + 'DynoRoad|Clavarpsi|Wack EP|HollowKeys|HonkyTonk1|HonkyTonk2|PotlidKeyz|Knock EP|Knock Wack|Mark III|XtremeTine|Mod ElPno|3D Road|PinchedEP|No Tines|'
    + 'Old Jazz|Politti|Pop Piano|Prc ElPno|Prds Piano|Ratio Dob|ThinnerEP|Rezzo EP|RubbaRoad|SawBellEP|QuikPlayEP|Loud Piano|Urban|Vics EP|DX Classic|'
    + 'ToyPiano 1|ToyPiano 2|ToyPiano 3|ToyPiano 4|Plasticky|Harpsi 1|Harpsi 2|Harpsi 3|Harpsi 4|Harpsi 5|Harpsi 6|Harpsi 7'),
  T('Harpsi 8|Harpsi 9|HarpsiWire|AD 1600s 1|AD 1600s 2|AD 1900s|Caffeine|RazorWire|Cembalim|Cembalo|ElecHarpsi|Syn Harpsi|DX-Clavi 1|DX-Clavi 2|'
    + 'DX-Clavi 3|DX-Clavi 4|DX-Clavi 5|DX-Clavi 6|DX-Clavi 7|MM-Clavi 1|MM-Clavi 2|MM-Clavi 3|BrightClv1|BrightClv2|BasoClavi|ChorusClav|Clavecin|'
    + 'Clavi Comp|ClaviExcel|ClaviPluck|ClaviStaff|Mute Clavi|Revinett|SkeltonClv|Celesta 1|Celesta 2|Celesta 3|Celesta 4|MM-Celesta|Halloween|Glocken 1|'
    + 'Glocken 2|Glocken 3|Glocken 4|Glocken 5|Glocken 6|HamerGlock|Magiglokk|AnvilGlock|MetalGlock|Perc Glock|Glokenring|SynGlock 1|SynGlock 2|MusicBox 1|'
    + 'MusicBox 2|MusicBox 3|MusicBox 4|MusicBox 5|MusicBox 6|MusicBox 7|MusicBox 8|MusicBox 9|MusicBox10|DX-Vibe 1|DX-Vibe 2|DX-Vibe 3|DX-Vibe 4|MM-Vibe 1|'
    + 'MM-Vibe 2|LFO Vibe|Vocal Vibe|Vibetron|VibraPhone|DX-Marimb1|DX-Marimb2|DX-Marimb3|DX-Marimb4|DX-Marimb5|DX-Marimb6|DX-Marimb7|TineMallet|Thumbpick|'
    + 'EchoMalet1|EchoMalet2|EchoMalet3|Congorimba|Bamburimba|BrightMrmb|Guitarimba|MellowMrmb|Metal Mrmb|DX-Xylo 1|DX-Xylo 2|DX-Xylo 3|DX-Xylo 4|DX-Xylo 5|'
    + 'DX-Xylo 6|Dual Xylo|Xylo Log|Syn Xylo|Digi Xylo|DX-Bell 1|DX-Bell 2|DX-Bell 3|DX-Bell 4|DX-Bell 5|DX-Bell 6|DX-Bell 7|DX-Bell 8|DX-Bell 9|DX-Bell 10|'
    + 'DX-Bell 11|DX-Bell 12|SparklBell|Wire Bell|DualSparkl|BellGlassy|MM-Bell|Crystal 1|Crystal 2|SoftBell 1|SoftBell 2|Bell Pluck|Blow Bell|Carillon|'
    + 'BellKeyzis|Digi Log'),
  T('DumBells|MellowBell|Mini Bell|Child Bell|PPP Thing|Stonemetal|Syn Chime|Air Bell|WrapRound|TempleBel1|TempleBel2|TempleBel3|TempleBel4|TempleBel5|'
    + 'DX-Dlcm 1|DX-Dlcm 2|DX-Dlcm 3|Frozentime|MetalDlcmr|Silk Road|Full Organ|DrawOrgan1|DrawOrgan2|DrawOrgan3|DrawOrgan4|DrawOrgan5|DrawOrgan6|DrawOrgan7|'
    + 'DrawOrgan8|DrawOrgan9|DrawOrgn10|DrawOrgn11|DrawOrgn12|DrawOrgn13|DrawOrgn14|DrawOrgn15|DrawOrgn16|Organsynth|ChorusOrgn|RotaryOrgn|CirkusOrgn|'
    + 'JazzDrwbr|Keyclick|VibraOrgan|Farf Out|Grinder|JazzOrgan1|JazzOrgan2|PercOrgan1|PercOrgan2|PercOrgan3|PercOrgan4|PercOrgan5|PercOrgan6|PercOrgan7|'
    + 'PercOrgan8|PercOrgan9|PercOrgn10|PercOrgn11|PercOrgn12|PercOrgn13|PercOrgn14|PercOrgn15|PercOrgn16|PercOrgn17|XtraPerc|Road Organ|Fluteorgan|'
    + 'ClickNoise|Novalis|TouchOrgan|RockOrgan1|RockOrgan2|RockOrgan3|RockOrgan4|RockOrgan5|RockOrgan6|RockOrgan7|RockOrgan8|RockOrgan9|RockOrgn10|'
    + 'RockOrgn11|RockOrgn12|RockOrgn13|RockOrgn14|RockOrgn15|Vox Organ|SynOrgan 1|SynOrgan 2|PlasticOrg|PipeOrgan1|PipeOrgan2|PipeOrgan3|PipeOrgan4|'
    + 'PipeOrgan5|PipeOrgan6|PipeOrgan7|PipeOrgan8|TheatreOrg|SmallPipes|ChorusPipe|Wedding|DX-Chrch 1|DX-Chrch 2|BrightOrgn|TamePipe|PuffOrgan1|PuffOrgan2|'
    + 'Late Down|SoftReedOr|SteamOrgan|StreetOrgn|DX-Acrd 1|DX-Acrd 2|DX-Acrd 3|DX-Acrd 4|DX-Acrd 5|DX-Acrd 6|DX-TngAc|DX-Hmnc 1|DX-Hmnc 2|DX-Hmnc 3|'
    + 'DX-Hmnc 4|Chromonica|FM-Hmnc 1|FM-Hmnc 2|Bluesharp|Buzzharp'),
  T('DX-AcstGt1|DX-AcstGt2|DX-AcstGt3|DX-AcstGt4|DX-AcstGt5|GuitarBell|LuteGuitar|DX-PickGt1|DX-PickGt2|DX-PickGt3|DX-PickGt4|DX-PickGt5|DX-PickGt6|'
    + 'DX-PickGt7|DX-PickGt8|Synhalon|Picksynth|Compitar|Stratish|Banjitar|Touch Mute|Firenze|Folknik|FunkyPluck|Guitar Box|Long Nail|Pianatar|RhythmPluk|'
    + 'SteelyPick|TiteGuitar|DX-JazzGt1|DX-JazzGt2|DX-JazzGt3|DX-JazzGt4|DX-JazzGt5|Guitorgan|DX-ClGt 1|DX-ClGt 2|DX-ClGt 3|DX-ClGt 4|DX-ClGt 5|DX-ClGt 6|'
    + 'DX-ClGt 7|DX-ClGt 8|DX-ClGt 9|DX-ClGt 10|DX-ClGt 11|DX-ClGt 12|Buzzstring|DX-MuteGt1|DX-MuteGt2|DX-MuteGt3|DX-MuteGt4|Heavy Gage|DX-OvDrGt|DX-DistGt1|'
    + 'DX-DistGt2|DX-DistGt3|DX-DistGt4|DX-DistGt5|Stortion1|Pluckoww|Stortion2|FuzzGuitar|DX-WoodBa1|DX-WoodBa2|DX-WoodBa3|DX-WoodBa4|DX-WoodBa5|DX-WoodBa6|'
    + 'DX-WoodBa7|DarkWodBa1|DarkWodBa2|BoogieBass|BassLegend|DX-FngrBa1|DX-FngrBa2|DX-FngrBa3|DX-FngrBa4|Fusit Bass|FingerPick|HardFinger|Harm Bass|'
    + 'Inorganic|Nasty Bass|SkweekBass|DX-PickBa1|DX-PickBa2|DX-PickBa3|DX-PickBa4|Bass Magic|Chiff Bass|Comped EB|Metal Bass|Owl Bass|Pick Pluck|Plektrumbs|'
    + 'Wired Bass|FretlesBa1|FretlesBa2|FretlesBa3|FretlesBa4|FretlesBa5|SlapString|Lite Slap|RoundWound|ImpactBass|Afresh|WireString|Clakwire|SuperBass1|'
    + 'SuperBass2|DigiBass 1|DigiBass 2|Digit Bass|Draft Bass|Brainacus|DX-SynBa 1|DX-SynBa 2|DX-SynBa 3|DX-SynBa 4|DX-SynBa 5|DX-SynBa 6|DX-SynBa 7|'
    + 'DX-SynBa 8|DX-SynBa 9|AnalogBass|Nharmonik'),
  T('BassNovo|BassResWp|Cutmandu|DX-Bass 1|DX-Bass 2|DX-Bass 3|DX-Bass 4|DX-Bass 5|DX-Bass 6|WireBass 1|WireBass 2|HardDXBass|SmakaBass|AnaBass 1|'
    + 'AnaBass 2|AnaBass 3|81Z Bass|DiscBass 1|DiscBass 2|Hop Bass 1|Hop Bass 2|After 88|Cable Bass|Wood Rez|EazyAction|ExciteBass|PrkussBass|Flapstick|'
    + 'Jackson|NipponBass|Bass Knock|Ana Stevie|Munkhen|Perc Bass|Remark|SmoothBass|Ana Knock|Jaco Syn|Werksfunk|ZedRubba|DX-Violin1|DX-Violin2|DX-Violin3|'
    + 'DX-Violin4|Violinz|DX-Viola 1|DX-Viola 2|DX-Viola 3|DX-Cello 1|DX-Cello 2|DX-Cello 3|DX-Cello 4|Rosin|DX-Str 1|DX-Str 2|DX-Str 3|DX-Str 4|DX-Str 5|'
    + 'DX-Str 6|DX-Str 7|DX-Str 8|DX-Str 9|DX-Str 10|DX-Str 11|DX-Str 12|DX-Str 13|Quick Arco|MidString1|MidString2|LowString1|LowString2|MM-String|'
    + 'DX-AnaSt 1|DX-AnaSt 2|DX-AnaSt 3|DX-SynSt 1|DX-SynSt 2|DX-SynSt 3|DX-SynSt 4|DX-SynSt 5|DX-SynSt 6|DX-SynSt 7|WarmStr 1|WarmStr 2|WarmStr 3|WarmStr 4|'
    + 'Afternoon|Agitate|AnnaString|Bright Str|General|GentleMind|Gypsy|MaxiString|Michelle|MoterDrive|ReverbStrg|StrMachine|Silk Hall|Small Sect|Soft Bow|'
    + 'Soline|Violtron|DX-PizzSt|PizzString|DX-Harp 1|DX-Harp 2|DX-Harp 3|Baroquen|Dbl Harp 1|Dbl Harp 2|Apollon|CembaHarp|ElectrHarp|HarpStrum|Lute Harp|'
    + 'Metal Harp|Orch Harp|Syn Harp|DX-Timpani|Timpanic!|Iron Timpa|Ensemble|HallOrch 1|HallOrch 2|Orch Brass|DX-Trpt 1|DX-Trpt 2'),
  T('DX-Trpt 3|DX-Trpt 4|DX-Trpt 5|DX-Trpt 6|SilverTrpt|Solo Trpt|SynTrumpet|Trumponica|DX-Trb 1|DX-Trb 2|DX-Trb 3|Mute Trb|DX-Tuba 1|DX-Tuba 2|DX-Tuba 3|'
    + 'DX-Horn|Hornz|Alps Horn|BlunchHorn|Horn Ens|MelowHorn1|MelowHorn2|SimpleHorn|Syn Horns|Vibra Horn|DX-Brass 1|DX-Brass 2|Attack Brs|Brasstring|'
    + 'DX-BrsSec1|DX-BrsSec2|MM-Brass 1|MM-Brass 2|MM-Brass 3|5th Brass|Blow Brass|Brass Sect|Chorus Brs|Fanfare|Hard Brass|Sample Brs|Single Brs|ThickBrass|'
    + 'TightBrs 1|TightBrs 2|DX-SynBr 1|DX-SynBr 2|DX-SynBr 3|DX-SynBr 4|DX-SynBr 5|DX-SynBr 6|DX-SynBr 7|FilterHorn|SharpBrass|Synthorns|CS80-Brs 1|'
    + 'CS80-Brs 2|Ana Poly|AnaFatBrs|AnalogBrs|Faze Brass|Brassy|Court|DX-FatBrs|RezAttack|FunkyRhytm|Chiffhorns|Juice|Kingdom|PowerDrive|Rahool Brs|'
    + 'SyntiBrs|UltraDrive|Warm Brass|SopranoSax|DX-ASax 1|DX-ASax 2|Alto Sax|DX-Tsax|TenorSax|Tenorsaxes|Oboe 1|Oboe 2|Oboe 3|Eng.Horn|Bassoon|DX-Clari 1|'
    + 'DX-Clari 2|Clari Solo|Slow Clari|VibratoCla|Piccolo 1|Piccolo 2|DX-Flute 1|DX-Flute 2|DX-Flute 3|DX-Flute 4|DX-Flute 5|DX-Flute 6|DX-Flute 7|'
    + 'Air Blower|MetalFlute|Song Flute|Recorder 1|Recorder 2|Recorder 3|DX-PnFlute|Harvest|Fuhppps!|DX-Bottle|Quena|Whistle 1|Whistle 2|Whistle 3|Sukiyaki|'
    + 'SambaWhstl|Cosmowhist|DX-Ocrn 1|DX-Ocrn 2|DX-Ocrn 3|DX-Sitar 1|DX-Sitar 2|Ethre Four|India|Juice Harp|Syntholin|Pilgrim|Tenjiku'),
  T('Ukabanjo|Xango|Xanu|Zimbalon|DX-Banjo|Shamisen 1|Shamisen 2|Shamisen 3|DX-Koto|DX-Klmb 1|DX-Klmb 2|DX-Klmb 3|DX-Klmb 4|DX-Klmb 5|DX-Bagpipe|DX-Fiddle|'
    + 'African|Bali|Tibetan|Charango|Gamelan 1|Gamelan 2|Gamelan 3|Kinzoku 1|Kinzoku 2|ScotchTone|DX-Agogo 1|DX-Agogo 2|DX-Bongo|Bongo|DX-Clave|DX-Perc|'
    + 'Block|Conga Drum|Cowbell|Flexatone|Glaeser|Log Drum|SmlShaker|Metal|Percud|RefrsWhstl|Seq Pluck|BigShaker|Side Stick|Perkabell|Spoon|DX-StelCan|'
    + 'Steel Can|DX-StelDr1|DX-StelDr2|SteelDrum1|SteelDrum2|Steel Band|Jamaica|Tambarin|Triangle 1|Triangle 2|BellGliss1|BellGliss2|Twincle|MetalBottl|'
    + 'NipponDrm1|NipponDrm2|Janpany|Nou|Sumoh Drum|HandBell 1|HandBell 2|JingleBell|Light Year|SlightBell|TracerBell|MM-SynDr 1|MM-SynDr 2|Click Kick|'
    + 'Hexagon|Whapit|Hi-Hat|Deep Snare|DX-MtlSnr|Snapie|Snare|Soft Head|StreetSD|Tom Herz|DX-RevCym1|DX-RevCym2|DX-Chorus1|DX-Chorus2|DX-Chorus3|DX-Chorus4|'
    + 'DX-Chorus5|DX-Chorus6|DX-Chorus7|DX-Chorus8|DX-Chorus9|DX-Voice 1|DX-Voice 2|MM-Voice 1|MM-Voice 2|MM-Voice 3|MM-Voice 4|DbVoxFem|Fem Voice|Lady Vox|'
    + 'Space Vox|Syn Vox|Bell+Pno 1|Bell+Pno 2|Bell+Vibe1|Bell+Str|Bell+Vibe2|Cho+Marimb|Clavi+Bass|DX-Ba+Lead|DX-HpSt|EP+Brass 1|EP+Brass 2|EP+Chime|'
    + 'EP+Clavi|Elec Combi|Glock+Brs|Glock+Pno|Harp+Flute|Koto+Flute|MalletHorn|Mrmb+Gtr'),
  T('Orch Chime|Pno+Flute|StringTine|Xylo+Brass|DX-SynLd 1|DX-SynLd 2|DX-SynLd 3|DX-SynLd 4|DX-SynLd 5|DX-SynLd 6|DX-SynLd 7|DX-SynLd 8|DX-SynLd 9|'
    + 'Pluck Lead|Perka Lead|GuitsynLd|DXSynLd 1|DXSynLd 2|DXSynLd 3|DXSynLd 4|DXSynLd 5|DXSynLd 6|DXSynLd 7|DXSynLd 8|SqueezeLd|Mooganic|BrassLead1|'
    + 'BrassLead2|BrassLead3|BrassLead4|Saw Lead|DX-SawLd 1|DX-SawLd 2|DX-Squar|DX-VoiceLd|DX-WahLead|DXAttackLd|CaliopLd 1|CaliopLd 2|CaliopLd 3|Fifths 1|'
    + 'Fifths 2|LdSubHarm|Buzzer|Au Campo|Bass Lead|Comp Lead|EadgbeLead|Flap Synth|FretlessLd|Giovanni|HarmoSynth|Lead Line|Lead Phone|Lyle Lead|PekingLead|'
    + 'Puff Pipe|Reed Lead|SingleLine|Super DX|Sweep Lead|Vibratoron|DX-Vocoder|Winwood|DrkSweeper|AnaBrsPad|8bitStrPad|DX-ChoPad1|DX-ChoPad2|Bow Pad 1|'
    + 'Bow Pad 2|Bow Pad 3|Glassharp|Wineglass|Ice Galaxy|Ice Heaven|Hit Pad 1|Hit Pad 2|SynBrsPad1|SynBrsPad2|SynBrsPad3|SynBrsPad4|SynBrsPad5|SynBrsPad6|'
    + 'SynBrsPad7|Vector Pad|Pada Perka|DX-MetalPd|DX-SawPad|Anna Pad|Baroque|BrassyWarm|Bright Pad|Clavi Pad|Digi Pad|Dispo Pad|Ethereal|Film Pad|Fl.Cloud|'
    + 'Floating|Forest99|Gior Pad|GreenPeace|Grunge Pad|Hyper Sqr|MM-Pretty|MonsterPad|Orwell|PhaseSweep|Phasers|Glass Pad|Sanctus|StacHeaven|Sweep Pad|'
    + 'Water Log|Spec-trail|Whaser Pad|Whisper|WhistlePad|DX-ScFi 1|DX-ScFi 2|DX-ScFi 3|Image 1|Image 2|Laser 1|Laser 2|Laser 3|Ri-zer'),
  T('MM-Shock 1|MM-Shock 2|Wallop 1|Wallop 2|Angel|BackSuir|Bird View|ChorusElms|DX-Stars|Electric|Evolution|FM-Growth|Paddawire|Fantasynt|Fluv Push|'
    + 'Fmilters|Glassy|Glastine|Glocker|IceRevEcho|InitEnsmbl|MetalSweep|SquareModd|Mpndg Doom|Mystrian|RepertRise|Space Trip|Syn Rise|Glider|Anna DX|'
    + 'Analog-X|DX-Atms 1|DX-Atms 2|DX-Bright1|DX-Bright2|90 K|200 K|Arrow-X|Attacker|Harp Pad|ChiLight|Digi Calio|Digitar|Distracted|FinerThing|Fuji Stabs|'
    + 'TouchyEdgy|Metal Box|MilkyWays|New Elms|Pipebells|Synsitar|OctiLate|NoBoKuto|Syn Bright|Ting Voice|Bottlead|WhapSynth|DX-Flght|Take Off|DX-Helicpt|'
    + 'Helicopter|DX-Ship|DX-Train|Mobile|Motors|MotorCycle|U Boat|Ambulance|Whiz By|Out-Da-Way|Patrol Car|Sirens|DX-TelBusy|DX-TelCall|DX-TelTone|'
    + 'DX-TlRing1|DX-TlRing2|Bugs&Birds|DX-Insect1|DX-Insect2|DX-Piyo|DX-Growl 1|DX-Growl 2|Animals|DX-Wolf|ManEater|Alarm !|Aura|Chi-S&H|Closing|Computer|'
    + 'Crasher|DX-BigBen|DX-Wave|Descent|Doppler|Factory|GhostLine|Heart Beat|Imaging|IronEcho 1|IronEcho 2|MM-Fall|MachineGun|MobbyDick|On the Run|'
    + 'OuterLimit|Perc Shot|Repeater|Jet Cars 1|Scorchers|Sci-Fi Too|Jet Cars 2|Speak-One|Stopper|Super Foot|Talking DX|Transport|Turn Table|UfoTakeOff|'
    + 'Waterfall|Whik Shot|Bubblets|Yes Talk|Help me !|Paranoir|Screamy'),
];
/** Names of the preset performances, banks A-C. */
export const PERFORMANCE_NAMES = [
  T('Zap !|Shaman|Nightmare|Acid King|Snow Decay|Hollywood|Yes No|Fetish|Platipus|Bots|Sho|Technical|Dirt Vocoder|Homy|BeatBox|Magic Laugh|VocoTouch|'
    + 'The Seeker|Can You Give|Vox Morph|Vox Phase|F-Sweep|The Vocoder|Sand Voice|Everybody|HyperFuzz|Dist Mini|Strobe|Digital|Power Key|Moon Bass|LoFi Acid|'
    + 'Funk Bass|Matze|Glass Harp|Sweepers|Nu Skool|Syncorgano|Mitosis|Trance Cosmo|Glider|Night|To Warp|Space Bomb|Open|Dark|Walking Robo|Scaling|Ghost|'
    + 'Saucer|Force Field|Radio MW|4-3-2-1|Slow Attack|Spiral|Morph|Moving|Prophet F|Caravan|FormantSweep|Mysterians|DippeDut|Glacial|Mizu Guitar|Pure|'
    + 'Furry Bell|Replicant|Miracle|Swarm|Venus|Relaxxx|Mouth Pop|R.P.M.|Solstice|Bleep|Starship|SuperPad|Moby II|Spacy Pad|Pompeii|The Shadow|Earth Wind|'
    + 'Nebulous|CineSweep|Qwerty|Warm Galaxy|Octavian|Fat Line|Metallic|Superarp|Noble Metal|Perc Arp|Dog Bytes|Iron Man|Hard Pulse|Zansyo|Da Comp|Snow Pixy|'
    + 'Fusion|Funk|Manhattan|Fifths|Vulcan|Fluffy|Spellbound|VeloSweep|Raymond|Zapper|Harry|Fast&Cheap|Funky Tech|Pluck Glass|Komodo|Suikinkutsu|Gamelan|'
    + 'Thai Boxing|Siam Prayer|EthnicPercs|Mukkuri|Kalimba|Drum Kit 1|Drum Kit 2|Drum Kit 3|Drum Kit 9o9|TechBeat|BoomTchak|TechKicks|TekkSet'),
  T('Sweepy Voice|Breathy 5th|Lightyears|Vox Move|Vox Tron|Spacy Aaah|Celebration|Choir|Human Woo|Human Ih|Human Eh|Human Oh|Shooby Do|Full Tines|'
    + 'DX Original|Dyno Rose|EP 1980|Crystal Rose|DX Phase|DX Classic|EP Reece|Nu Suitcase|EP Wide|Velvet Dyno|Tremolo|EP Soft|Wurli Dirty|Wurli Clean|'
    + 'CP Hard|UprightPiano|Clavmann|BryteClavman|Fat Clavmann|Digi Clav|Thin Clav|Optical|FundaBass|B-Rave|Square Bass|Ethno Bass|Bassline 1|Bassline 2|'
    + 'JungleBass|Plastic Bass|Punch Bass|Compu Saw|Dry Syn|Earth Lead|Hollow|Samplon|Noodles|BigAssSynth|Teck Hook|Sunhead|Moonweed|Tech Lead|Retronic|'
    + 'Formo Whistl|Baroque|Full B3|B3 Jazz Comp|B3 Perc 3rd|J.Road|Disto-Jam|Perc Organ|Dirty Organ|ByonOrgan|Blazin\' Jim|Backin Organ|LS Night|Fat organ|'
    + '70s Organ|Jazz Organ|Full Organ|The Lounge|ChurchOrgan|Hard String|DX Jazz|EtherGuitar|DistFeedback|Strat 7II|Taxi Brass|BrightFilter|Lead Horn|'
    + 'Bright|DX-Soft|Brassetra|Oberhorn|Obi Brass|Obi Hornz|Swell|Stab|Quackz|StabbaBabb|Fanfare|Wind Pad|Dark Pad|Thermal|Spacewind|Elise|OB Pad|'
    + 'Reflection|Emperor II|Fat Pad|Polar|Sky Bells|Heimdal|Ice Score|Solair|Angel Bells|Vesuvius|Space Harp|Ministry|Ensemble|Obie Strings|JMichel|Mild|'
    + 'Spacious|Oktavstrgs|Hit|Accordion|Sitar|Bag Pipe|Alloy|Tubular|Far West|Small Bell|Legend Vibe'),
  T('UprightPiano|FM Piano|EP Wide|CP Hard|Velvet Dyno|Clear EP|DX Harpscd|Digi Clav|5th Piano|Glocken|MusicBox|Legend Vibe|Marimba|Xylophon|TubulBel|'
    + 'Dulcimer|B3 Perc 3rd|B3 Jazz Comp|Old Rotary|Full Organ|Dist Organ|Accordion|Chorus Harp|ChurchOrgan|Nylon Guitar|Steel Guitar|Jazz Guitar|'
    + 'Clean Guitar|Mute Guitar|DistFeedback|Dist Guitar|Punch Bass|Aco Bass|Plastic Bass|FM Slap|Fretless|Pick Bass|FM Slap 2|Bassline 1|Compu Saw|Strobe|'
    + 'Acid King|Power Key|5th Funk|DX Solo Str|Tremolo Str|FM Pizz|FM Harp|Spacious|FM Strings|JMichel|Ensemble|Vox Morph|Vox Move|Vox Phase|Hit|FM Solo Tp|'
    + 'Fanfare|DX-Soft|Lead Horn|Fr.Horn|FM Section|Bright|StabbaBabb|FM Lead Sax|FM Dbl Reed|Dark Clar|Moonweed|Hollow|Tech Lead|Retronic|HyperFuzz|'
    + 'FM Piccolo|FM Flute|RecoBell|FM PanFlute|FM Bottle|Heavy Pipe|Whistle|Ocarina|Earth Layer|Platipus|FM Lead|FM Lead 2|FM Lead 3|FM Lead 4|Sunhead|'
    + 'Teck Hook|Space  Harp|Fat Pad|Thermal|Nebulous|Qwerty|FM Pad|Spacy Pad|Spacewind|Rain|Fifths|Crystal|Atmospher|Bright Ens|Goblins|Harry|Sci-Fi|'
    + 'Sitar 2|Suikinkutsu|Mukkuri|Kalimba|Kalimba 2|Bag Pipe|Fiddle|Shanai|TnklBell|Agogo|SteelDrm|WoodBlok|TaikoDrm|Hollywood|Bleep|4-3-2-1|DippeDut|'
    + 'Glacial|Ice|Angle|Shooby Do|Everybody|Vox Move 2|Drum Kit 2'),
];
/** Names of the 90 preset formant sequences. */
export const FSEQ_NAMES = T('ShoobyDo|2BarBeat|D&B|D&B Fill|4BarBeat|YouCanG|EBSayHey|RtmSynth|VocalRtm|WooWaPa|UooLha|FemRtm|ByonRole|WowYeah|ListenVo|YAMAHAFS|Laugh|Laugh2|'
    + 'AreYouR|Oiyai|Oiaiuo|UuWaUu|Wao|RndArp1|FiltrArp|RndArp2|TechArp|RndArp3|Voco-Seq|PopTech|1BarBeat|1BrBeat2|Undo|RndArp4|VoclRtm2|Reiyowha|RndArp5|'
    + 'VocalArp|CanYouGi|Pu-Yo|Yaof|MyaOh|ChuckRtm|ILoveYou|Jan-On|Welcome|One-Two|Edokko|Everybdy|Uwau|YEEAAH|4-3-2-1|Test123|CheckSnd|ShavaDo|R-M-H-R|'
    + 'HiSchool|M.Blastr|L&G MayI|Hellow|ChowaUu|Everybd2|Dodidowa|Check123|BranNewY|BoomBoom|Hi=Woo|FreeForm|FreqPad|YouKnow|OldTech|B/M|MiniJngl|EveryB-S|'
    + 'IYaan|Yeah|ThankYou|Yes=No|UnWaEDon|MouthPop|Fire|TBLine|China|Aeiou|YaYeYiYo|C7Seq|SoundLib|IYaan2|Relax|PSYAMAHA');

// ---- what the OS makes of a DX7 voice (its own conversion, checked for every rate, level and algorithm)
/** EG times before the output level and rate scaling: [time 1, times 2-4], by rate. */
export const DX_TIMES = [[56, 55, 54, 53, 52, 51, 51, 50, 49, 48, 46, 45, 44, 43, 42, 42, 41, 40, 39, 38, 38, 36, 34, 34, 33, 31, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 16, 14, 13, 12, 11, 9, 9, 7, 3, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11, -12, -13, -14, -15, -16, -17, -18, -19, -20, -21, -22, -23, -24, -25, -26, -27, -28, -29, -30, -31, -32, -33, -34, -35, -36, -37, -38, -39, -39, -39, -39, -39, -39, -39], [79, 78, 77, 76, 75, 74, 73, 72, 71, 70, 69, 68, 67, 66, 65, 64, 63, 62, 61, 60, 59, 58, 57, 56, 55, 54, 53, 51, 50, 49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39, 39, 38, 37, 36, 35, 34, 33, 32, 31, 30, 27, 27, 26, 26, 25, 23, 23, 22, 20, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11, -12, -13, -14, -15, -16, -17, -18, -19]];
export const DX_SCALING = [0, 2, 5, 8, 11, 13, 16, 19];
/** By DX algorithm (from 0): the FS1R's (from 0), which DX operator each of its eight plays (0 is OP6 ... 5 is OP1; 6, 7 none) and their attenuations. */
export const DX_ALGORITHMS = [
  [8, '67012345', '00000303'], [9, '67012345', '00000303'], [10, '67012345', '00003003'], [11, '67012345', '00003003'],
  [12, '67012345', '00050505'], [13, '67012345', '00050505'], [14, '67012345', '00000303'], [15, '67012345', '00000303'],
  [16, '67012345', '00000303'], [17, '67345012', '00003003'], [18, '67345102', '00003003'], [19, '67450123', '00030003'],
  [20, '67450123', '00030003'], [21, '67012345', '00000303'], [22, '67012345', '00000303'], [23, '67012345', '00000000'],
  [24, '67012345', '00000000'], [25, '67012345', '00000000'], [26, '67012345', '00055005'], [27, '67012345', '00005055'],
  [28, '67012345', '00077077'], [29, '67012345', '00077707'], [30, '01234567', '07707700'], [6, '01234567', '08888800'],
  [31, '01234567', '08888800'], [32, '01234567', '00505500'], [33, '01234567', '00505500'], [34, '12345067', '00505500'],
  [5, '01234567', '07077700'], [35, '12304567', '00777700'], [7, '01234567', '08888800'], [0, '01234567', '99999900'],
];
/** What the conversion writes into the common part of a voice beside the DX settings. */
export const DX_COMMON = [
  32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 0, 0, 0, 0, 0, 0, 0, 35, 0, 0, 0, 0, 0, 0, 0, 35, 0, 0, 0, 0, 24, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 8, 0, 0, 0, 0, 0, 3, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 5, 50, 0, 0, 0, 0, 0, 0, 64, 64, 64, 64, 64, 0, 0, 0, 0, 0, 64, 64, 64, 64, 64, 0, 36, 7, 85,
  7, 0, 0, 69, 60, 12, 0, 0, 0, 0, 0, 0, 64, 50, 100, 75, 75, 30, 30, 30, 99, 0, 0, 0,
];
/** An operator that plays none of the DX operators: its voiced part. */
export const DX_SILENT = [
  24, 1, 0, 0, 56, 6, 20, 15, 50, 50, 20, 20, 99, 99, 99, 0, 0, 20, 20, 0, 0, 0, 0, 39, 0, 0, 3, 0, 0, 0, 0, 56, 7, 7, 7,
];
/** The unvoiced parts (silent) of the eight operators, 27 bytes each. */
export const DX_UNVOICED = [
  24, 14, 0, 0, 20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20, 20, 0, 0, 0, 7, 7, 7, 7, 24, 15, 0, 0, 20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99,
  99, 0, 0, 20, 20, 0, 0, 0, 7, 7, 7, 7, 24, 15, 75, 0, 20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20, 20, 0, 0, 0, 7, 7, 7, 7, 24, 16, 0, 0,
  20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20, 20, 0, 0, 0, 7, 7, 7, 7, 24, 16, 42, 0, 20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20,
  20, 0, 0, 0, 7, 7, 7, 7, 24, 16, 75, 0, 20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20, 20, 0, 0, 0, 7, 7, 7, 7, 24, 16, 104, 0, 20, 7, 0,
  50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20, 20, 0, 0, 0, 7, 7, 7, 7, 24, 17, 0, 0, 20, 7, 0, 50, 50, 20, 20, 0, 7, 99, 99, 99, 0, 0, 20, 20, 0, 0,
  0, 7, 7, 7, 7,
];
