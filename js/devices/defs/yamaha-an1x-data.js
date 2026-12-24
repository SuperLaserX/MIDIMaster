// Yamaha AN1x (OS 1.04): the names, ranges and value texts of its settings, as its own display shows them (docs/devices/yamaha-an1x.md).
// Names and units only: no voice, pattern or effect setting of Yamaha's.

export const CATEGORIES = [['--', 'No category'], ['Pf', 'Piano'], ['Cp', 'Chromatic percussion'], ['Or', 'Organ'], ['Gt', 'Guitar'], ['Ba', 'Bass'], ['St', 'Strings / orchestral'], ['En', 'Ensemble'],
  ['Br', 'Brass'], ['Rd', 'Reed'], ['Pi', 'Pipe'], ['Ld', 'Synth lead'], ['Pd', 'Synth pad'], ['Fx', 'Synth effect'], ['Et', 'Ethnic'], ['Pc', 'Percussive'], ['Se', 'Sound effect'], ['Dr', 'Drums'],
  ['Sc', 'Synth comp'], ['Vo', 'Vocal'], ['Co', 'Combination'], ['Wv', 'Material wave'], ['Sq', 'Sequence']];
export const LAYERS = ['single', 'unison', 'dual', 'dual unison', 'split', 'split unison'];
/** The arrows as in the manual (the display draws them): the wave set higher. */
export const LFO_WAVES = ['sine', 'sine ↑', 'sine ↑↑', 'sine180 ↑', 'sine180 ↑↑', 'tri', 'tri ↑', 'tri ↑↑', 'tri180 ↑', 'tri180 ↑↑', 'squ', 'squ ↑↑', 'squ180 ↑↑', 'saw dwn', 'saw dwn ↑↑', 'saw up', 'saw up ↑↑', 's/h', 's/h ↑↑', 's/h2', 's/h2 ↑↑'];
export const FILTERS = ['LPF24', 'LPF18', 'LPF12', 'BPF', 'HPF12', 'BEF'];
export const WAVES = ['saw', 'pulse', 'saw2', 'mix'], SYNC_WAVES = ['saw', 'pulse', 'inner1', 'inner2', 'inner3'];
export const ARPEGGIOS = 'UpOct1 UpOct2 UpOct4 DwnOct1 DwnOct2 DwnOct4 UpDwnAOct1 UpDwnAOct2 UpDwnAOct4 UpDwnBOct1 UpDwnBOct2 UpDwnBOct4 RndmOct1 RndmOct2 RndmOct4 Techno-A Techno-B Techno-C Techno-D DAHouse SyncopaA SyncopaB SyncoEcho TekkEchoA TekkEchoB PulseLine BassLineA BassLineB BassLineC BassLineD'.split(' ');
export const DIVISIONS = ['3/8', '1/4', '3/16', '1/6', '1/8', '3/32', '1/12', '1/16', '1/24', '1/32'];

/** What a set of the control matrix moves (46: Yamaha's list ends at 36, the unit goes on). */
export const MATRIX = ['off', 'Scene Tune', 'Pitch Up', 'Pitch Down', 'PEG Decay', 'PEG Depth', 'Portamento Time', 'LFO1 Speed', 'LFO1 Delay', 'LFO2 Speed', 'Sync Pitch', 'Sync Pitch Depth', 'FM Depth', 'VCO1 Pitch', 'VCO1 Fine', 'VCO1 Edge',
  'VCO1 Pulse Width', 'VCO1 PWM Depth', 'VCO1 Pitch Mod Depth', 'VCO2 Pitch', 'VCO2 Fine', 'VCO2 Edge', 'VCO2 Pulse Width', 'VCO2 PWM Depth', 'VCO2 Pitch Mod Depth', 'VCO1 Level', 'VCO2 Level', 'Ring Mod', 'Noise Level', 'FEG Attack', 'FEG Decay',
  'FEG Sustain', 'FEG Release', 'HPF Cutoff', 'VCF Cutoff', 'Resonance', 'FEG Depth', 'VCF Mod Depth', 'AEG Attack', 'AEG Decay', 'AEG Sustain', 'AEG Release', 'VCA Feedback', 'VCA Volume', 'VCA Mod Depth', 'Vari-EF Dry:Wet'];
export const COMMON_MATRIX = ['off', 'Volume', 'Pan', 'Variation parameter', 'Delay Return', 'Reverb Return'];
/** What a track of the Free EG moves. */
export const TRACKS = ['off', 'PEG Decay', 'PEG Depth', 'PEG Switch', 'Portamento Time', 'LFO1 Wave', 'LFO1 Speed', 'LFO1 Delay', 'LFO2 Speed', 'Algorithm', 'Sync Pitch', 'Sync Pitch Depth', 'Sync Pitch Source', 'Sync Pitch Mod Switch', 'FM Depth',
  'FM Source 1', 'FM Source 2', 'VCO1 Wave', 'VCO1 Pitch', 'VCO1 Fine', 'VCO1 Edge', 'VCO1 Pulse Width', 'VCO1 PWM Depth', 'VCO1 PWM Source', 'VCO1 Pitch Mod Depth', 'VCO2 Wave', 'VCO2 Pitch', 'VCO2 Fine', 'VCO2 Edge', 'VCO2 Pulse Width',
  'VCO2 PWM Depth', 'VCO2 PWM Source', 'VCO2 Pitch Mod Depth', 'VCO1 Level', 'VCO2 Level', 'Ring Mod', 'Noise Level', 'FEG Attack', 'FEG Decay', 'FEG Sustain', 'FEG Release', 'HPF Cutoff', 'VCF Type', 'VCF Cutoff', 'Resonance', 'FEG Depth',
  'FEG Velocity Sens', 'VCF Key Track', 'VCF Mod Depth', 'AEG Attack', 'AEG Decay', 'AEG Sustain', 'AEG Release', 'VCA Feedback', 'VCA Volume', 'AEG Velocity Sens', 'VCA Mod Depth'];
/** The controllers the display names; the others show their number only. */
export const CONTROLLERS = { 1: 'Modulation', 2: 'Breath', 5: 'Portamento Time', 6: 'Data Entry MSB', 7: 'Main Volume', 10: 'Panpot', 11: 'Expression', 38: 'Data Entry LSB', 64: 'Sustain', 65: 'Portamento Switch', 71: 'Resonance', 72: 'AEG Release', 73: 'AEG Attack', 74: 'VCF Cutoff', 75: 'AEG Decay', 91: 'Reverb Send', 93: 'Variation Dry:Wet', 94: 'Delay Send' };

// ------------------------------------------------------------------ effects
const HZ = Array.from({ length: 160 }, (_, i) => Math.round(i < 111 ? i * 8.419 : i > 114 ? 1210.85 + (i - 115) * 67.254 : [968, 1011, 1061, 1144][i - 111]) / 100);
const HERTZ = [20, 22, 25, 28, 32, 36, 40, 45, 50, 56, 63, 70, 80, 90, 100, 110, 125, 140, 160, 180, 200, 225, 250, 280, 315, 355, 400, 450, 500, 560, 630, 700, 800, 900,
  1000, 1100, 1200, 1400, 1600, 1800, 2000, 2200, 2500, 2800, 3200, 3600, 4000, 4500, 5000, 5600, 6300, 7000, 8000, 9000, 10000, 11000, 12000, 14000, 16000, 18000, 20000];
const WAH = [20, 32, 45, 63, 80, 100, 125, 160, 200, 250, 280, 315, 350, 400, 500, 560, 630, 700, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500, 2800, 3200, 3600, 4000, 5000, 5600, 6300, 7000, 8000, 9000, 10000, 12000, 14000];
const SECONDS = (v) => (v < 48 ? 0.3 + v / 10 : v < 58 ? 5 + (v - 47) / 2 : v < 68 ? v - 47 : v < 69 ? 25 : 30);
const khz = (f) => (f < 1000 ? `${f} Hz` : `${(f / 1000).toFixed(f < 10000 ? 1 : 0)} kHz`);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const panText = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
/** Hertz of a value of the EQ and filter table (0-60). */
export const hertz = (v) => HERTZ[Math.max(0, Math.min(60, v))];

/** Kinds of effect settings: [lowest, highest, text(value) or the list of texts]. */
export const KINDS = {
  hz: [0, 159, (v) => `${HZ[v].toFixed(2)} Hz`], pct: [0, 100, (v) => `${v} %`], amt: [0, 100, String], fb: [0, 198, (v) => `${plus(v - 99)} %`],
  ofs500: [0, 500, (v) => `${(v / 10).toFixed(1)} ms`], ofs155: [0, 155, (v) => `${(v / 10).toFixed(1)} ms`], ofs450: [0, 450, (v) => `${(v / 10).toFixed(1)} ms`],
  dly: [0, 6599, (v) => `${((v + 1) / 10).toFixed(1)} ms`], dly3: [0, 3299, (v) => `${((v + 1) / 10).toFixed(1)} ms`], ini: [0, 799, (v) => `${((v + 1) / 10).toFixed(1)} ms`], ini10: [0, 999, (v) => `${((v + 1) / 10).toFixed(1)} ms`],
  hpf: [0, 52, (v) => (v ? khz(HERTZ[v]) : 'Thru')], lpf: [34, 60, (v) => (v < 60 ? khz(HERTZ[v]) : 'Thru')], ex: [28, 58, (v) => khz(HERTZ[v])], mid: [14, 54, (v) => khz(HERTZ[v])], low: [4, 40, (v) => khz(HERTZ[v])],
  db: [52, 76, (v) => `${plus(v - 64)} dB`], semi: [0, 48, (v) => plus(v - 24)], cent: [0, 100, (v) => plus(v - 50)], pan: [1, 127, panText], diff: [44, 84, (v) => `${plus(v - 64)} %`],
  am: [0, 15, ['off', '1xSft', '1xMid', '1xHrd', '2xSft', '2xMid', '2xHrd', '4xSft', '4xMid', '4xHrd', '8xSft', '8xMid', '8xHrd', 'RdSft', 'RdMid', 'RdHrd']],
  stage: [0, 2, ['4', '6', '8']], stereo: [0, 1, ['stereo', 'mono']], dir: [0, 4, ['L->R', 'L<-R', 'L<>R', 'Lturn', 'Rturn']], amp: [0, 3, ['off', 'stack', 'combo', 'tube']], input: [0, 2, ['L', 'R', 'L&R']],
  att: [0, 19, (v) => `${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 23, 26, 30, 35, 40][v]} ms`], rel: [0, 15, (v) => `${[10, 15, 25, 35, 45, 55, 65, 75, 85, 100, 115, 140, 170, 230, 340, 680][v]} ms`],
  thr: [0, 42, (v) => `${v - 48} dB`], ratio: [0, 7, ['1.0', '1.5', '2.0', '3.0', '5.0', '7.0', '10.0', '20.0']], wah: [0, 39, (v) => khz(WAH[v])], q: [0, 90, (v) => ((v + 10) / 10).toFixed(1)],
  ref: [0, 10, ['1/2', '3/8', '1/4', '3/16', '1/6', '1/8', '3/32', '1/12', '1/16', '1/24', '1/32']], time: [0, 69, (v) => `${SECONDS(v).toFixed(1)} s`], damp: [0, 14, (v) => ((v + 1) / 10).toFixed(1)], ten: [0, 10, String],
  er: [1, 127, (v) => (v === 64 ? 'E=R' : v < 64 ? `E${64 - v}>R` : `E<R${v - 64}`)],
};
const CHORUS = [['Mod Freq', 'hz'], ['PM Depth', 'pct'], ['AM Type', 'am'], ['Delay Offset', 'ofs500']];
const DRIVE = [['Drive', 'amt'], ['Mid Freq', 'mid'], ['Mid Gain', 'db'], ['High Freq', 'ex'], ['High Gain', 'db'], ['Out Level', 'amt']];
const CUTS = [['HPF', 'hpf'], ['LPF', 'lpf']];
/** Variation effects: [name, settings, how Dry:Wet reads: none / 2 dry or wet / 3 dry, both, wet]. */
export const VARIATIONS = [
  ['Chorus 1', CHORUS], ['Chorus 2', CHORUS], ['Flanger', [['Mod Freq', 'hz'], ['Mod Depth', 'pct'], ['Delay Offset', 'ofs155'], ['FB Level', 'fb']]],
  ['Symphonic', [['Mod Freq', 'hz'], ['Mod Depth', 'pct'], ['Delay Offset', 'ofs450']]],
  ['Phaser', [['Mod Freq', 'hz'], ['Mod Depth', 'pct'], ['Phase Offset', 'amt'], ['FB Level', 'fb'], ['Stage', 'stage'], ['Diffusion', 'stereo']]],
  ['Auto Pan', [['Speed', 'hz'], ['L/R Depth', 'amt'], ['F/R Depth', 'amt'], ['Direction', 'dir']]], ['Rotary Speaker', [['Speed', 'hz'], ['Depth', 'pct'], ...CUTS]],
  ['Pitch Change', [['Pitch', 'semi'], ['Fine 1', 'cent'], ['Pan 1', 'pan'], ['Fine 2', 'cent'], ['Pan 2', 'pan']]], ['Aural Exciter', [['HPF', 'ex'], ['Drive', 'amt'], ['Mix Level', 'amt']], 2],
  ['Compressor', [['Attack', 'att'], ['Release', 'rel'], ['Threshold', 'thr'], ['Ratio', 'ratio'], ['Out Level', 'amt']], 2], ['Wah', [['Sensitivity', 'amt'], ['Cutoff', 'wah'], ['Resonance', 'q']]],
  ['Distortion', DRIVE, 3], ['Overdrive', DRIVE, 3], ['Amp Simulator', [['Drive', 'amt'], ['Amp Type', 'amp'], ['LPF', 'lpf'], ['Out Level', 'amt']], 3],
];
export const DELAYS = [
  ['Delay L,C,R', [['Lch Delay', 'dly'], ['Rch Delay', 'dly'], ['Cch Delay', 'dly'], ['Cch Level', 'amt'], ['FB Level', 'fb'], ...CUTS]], ['Delay L,R', [['Lch Delay', 'dly'], ['Rch Delay', 'dly'], ['FB Delay 1', 'dly'], ['FB Delay 2', 'dly'], ['FB Level', 'fb'], ...CUTS]],
  ['Echo', [['Lch Delay', 'dly3'], ['L FB Level', 'fb'], ['Rch Delay', 'dly3'], ['R FB Level', 'fb'], ...CUTS]], ['Cross Delay', [['L->R Delay', 'dly3'], ['L->R FB Level', 'fb'], ['R->L Delay', 'dly3'], ['R->L FB Level', 'fb'], ['Input Select', 'input'], ...CUTS]],
  ['Tempo Delay', [['Reference', 'ref'], ['Lch Diffusion', 'diff'], ['Rch Diffusion', 'diff'], ['FB Level', 'fb'], ...CUTS]],
];
const reverb = (ini) => [['Reverb Time', 'time'], ['High Damp', 'damp'], ['Diffusion', 'ten'], ['Initial Delay', ini], ['Er:Rev', 'er'], ...CUTS];
export const REVERBS = ['Hall 1', 'Hall 2', 'Hall 3', 'Room 1', 'Room 2', 'Stage 1', 'Stage 2', 'Plate'].map((n) => [n, reverb(/^Hall/.test(n) ? 'ini' : 'ini10')]);
