// Arturia MicroFreak OS 5.0.0: the tables of its main program (docs/devices/arturia-microfreak.md).

// The parameters of a preset in the order the unit stores them: [group, id high byte, [[name, id low byte, type byte, value of the
// unit's own starting preset]]]. A type of 1-127 is the number of steps above the first (see stepOf).
export const LAYOUT = [
  ['VCO', 0, [['Type', 0, 22, 1489], ['Param1', 1, 238, 8388], ['Param2', 3, 238, 0], ['Param3', 5, 238, 0], ['BendRng', 7, 24, 16384], ['SmpIdx', 9, 230, 0]]],
  ['VCF', 1, [['Type', 0, 2, 0], ['Cutoff', 1, 0, 32767], ['Reso', 2, 0, 0]]],
  ['EG1', 2, [['Mode', 0, 2, 16384], ['RiseLvl', 1, 0, 5338], ['RiseSlp', 2, 0, 16383], ['FallLvl', 3, 0, 5338], ['Hold', 4, 0, 0], ['FallSlp', 5, 0, 16383], ['Amount', 6, 0, 32767]]],
  ['Kbd', 3, [['Glide', 0, 0, 0], ['Octave', 1, 6, 16384], ['Veloc', 2, 1, 0], ['Hold', 3, 1, 0], ['GlMode', 4, 2, 0], ['PresAmp', 5, 10, 0], ['Scale', 6, 8, 0], ['Root', 7, 11, 0]]],
  ['Arp', 4, [['Enable', 0, 1, 0], ['Range', 1, 3, 0], ['Div', 2, 10, 22937], ['Rate', 3, 0, 13500], ['Swing', 4, 25, 0], ['Sync', 5, 1, 0], ['Spice', 6, 238, 0], ['Dice', 7, 238, 0], ['Dir', 8, 3, 0], ['SeqOn', 9, 1, 0]]],
  ['LFO', 5, [['Shape', 0, 5, 0], ['Div', 1, 12, 27306], ['Rate', 2, 0, 4864], ['Sync', 3, 1, 32767], ['Retrig', 4, 2, 0]]],
  ['EG2', 6, [['Mode', 0, 1, 32767], ['Attack', 1, 0, 0], ['DecRel', 2, 0, 8477], ['Sustain', 3, 0, 32767], ['Legato', 4, 1, 0], ['Snap', 6, 1, 1]]],
  ['Gen', 7, [['Parafon', 0, 1, 0], ['PolyCnt', 2, 1, 32765], ['PrstVol', 3, 24, 16384], ['Volume', 4, 230, 32766], ['UniSprd', 5, 233, 1985], ['UniCnt', 6, 2, 32767], ['Chord', 7, 3, 0], ['ChOffs1', 8, 247, 16384], ['ChOffs2', 9, 247, 16384], ['ChOffs3', 10, 247, 16384], ['SmpHash', 11, 0, 0]]],
  ['Sys', 8, [['PrsetID', 0, 0, 0], ['PrsetBt', 1, 0, 0], ['Save', 2, 0, 0], ['Utility', 3, 0, 0]]],
  ['Mat', 9, [['MatEnc', 0, 0, 0], ['MatBtn', 1, 0, 0], ['Assign1', 2, 0, 5], ['Assign2', 3, 0, 518], ['Assign3', 4, 0, 3329], ['KyMdSrc', 5, 1, 0]]],
  ['Co1', 10, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['Co2', 11, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['Co3', 12, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['Co4', 13, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['Co5', 14, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['Co6', 15, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['Co7', 16, [['EG1', 0, 0, 0], ['EG2', 1, 0, 0], ['LFO', 2, 0, 0], ['Xpr', 3, 0, 0], ['Key', 4, 0, 0]]],
  ['SyA', 17, []],
  ['Seq', 18, [['Length', 0, 60, 6553], ['XiceRst', 1, 1, 0], ['GateLen', 2, 80, 16384], ['Smooth1', 3, 1, 0], ['Smooth2', 4, 1, 0], ['Smooth3', 5, 1, 0], ['Smooth4', 6, 1, 0]]],
  ['Voc', 19, [['HissMod', 0, 2, 0], ['HissVol', 1, 20, 32767]]],
];

// The oscillator types with the names of the three knobs (Wave, Timbre, Shape).
export const OSC = [
  ['Idle', 'Wave', 'Timbre', 'Shape'], ['BasicWaves', 'Morph', 'Sym', 'Sub'], ['SuperWave', 'Wave', 'Detune', 'Volume'], ['Wavetable', 'Table', 'Position', 'Chorus'], ['Harmo', 'Content', 'Sculpting', 'Chorus'],
  ['KarplusStr', 'Bow', 'Position', 'Decay'], ['V.Analog', 'Detune', 'Shape', 'Wave'], ['Waveshaper', 'Wave', 'Amount', 'Asym'], ['Two Op. FM', 'Ratio', 'Amount', 'Feedback'], ['Formant', 'Interval', 'Formant', 'Shape'],
  ['Chords', 'Type', 'Inv/Trsp', 'Waveform'], ['Speech', 'Type', 'Timbre', 'Word'], ['Modal', 'Inharm', 'Timbre', 'Decay'], ['Noise', 'Type', 'Rate', 'Balance'], ['Vocoder', 'Wave', 'Shift', 'Bandwidth'],
  ['Bass', 'Saturate', 'Fold', 'Noise'], ['SawX', 'SawMod', 'Shape', 'Noise'], ['Harm', 'Spread', 'Rectify', 'Noise'], ['WaveUser', 'Table', 'Position', 'Bitdepth'],
  ['Sample', 'Start', 'Length', 'Loop'], ['Scan Grains', 'Scan', 'Density', 'Chaos'], ['Cloud Grains', 'Start', 'Density', 'Chaos'], ['Hit Grains', 'Start', 'Density', 'Shape'],
];
export const ONOFF = ['OFF', 'ON'];
export const TABLES = Array.from({ length: 16 }, (_, i) => String(i + 1));
export const SUPERWAVE = ['Saw', 'Square', 'Triangle', 'Sinus'];
export const CHORDS = ['Oct', '5', 'sus4', 'm', 'm7', 'm9', 'm11', '69', 'M9', 'M7', 'M'];
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SCALES = ['OFF', 'Major', 'Minor', 'HarmoMinor', 'Dorian', 'Mixolydian', 'Blues', 'Penta'];
export const ARP_DIV = ['1/1', '1/2', '1/2T', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32', '1/32T'];
export const LFO_DIV = ['8/1', '4/1', '2/1', '1/1', '1/2', '1/2T', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32'];
export const GLIDE_DIV = ['1/32T', '1/32', '1/16T', '1/16', '1/8T', '1/8', '1/4T', '1/4', '1/2T', '1/2', '1/1'];
export const CATEGORIES = ['Bass', 'Brass', 'Keys', 'Lead', 'Organ', 'Pad', 'Percussion', 'Sequence', 'SFX', 'Strings', 'Template', 'Vocoder'];
export const SOURCES = ['CycEnv', 'Env', 'LFO', 'Press', 'Key/Arp'];
export const DESTINATIONS = ['Pitch', 'Wave', 'Timbre', 'Cutoff', 'Assign1', 'Assign2', 'Assign3'];

// Times in ms at every tenth of the knob, and the LFO's rate table (0800E458).
export const HOLD_MS = [0, 100, 500, 1200, 2000, 3000, 4300, 5900, 7800, 10000];
export const ATTACK_MS = [0, 25, 75, 200, 470, 940, 1830, 3100, 5700, 10000];
export const DECAY_MS = [0, 900, 1400, 2200, 3200, 4900, 6800, 10200, 15400, 25000];
export const LFO_RATES = [89478, 93857, 98504, 103435, 108668, 114221, 120113, 126367, 133002, 140044, 147517, 155447, 163861, 172791, 182267, 192323, 202994, 214318, 226335, 239087, 252619, 266979, 282217, 298388, 315548, 333758, 353083, 373589, 395350, 418442, 442947, 468952, 496547, 525831, 556906, 589883, 624877, 662012, 701418, 743236, 787612, 834704, 884676, 937706, 993980, 1053696, 1117067, 1184314, 1255676, 1331403, 1411764, 1497041, 1587536, 1683567, 1785473, 1893614, 2008371, 2130149, 2259377, 2396512, 2542036, 2696464, 2860340, 3034242, 3218783, 3414615, 3622428, 3842955, 4076974, 4325310, 4588839, 4868492, 5165254, 5480172, 5814356, 6168987, 6545314, 6944664, 7368448, 7818158, 8295382, 8801803, 9339207, 9909490, 10514663, 11156861, 11838349, 12561531, 13328957, 14143335, 15007537, 15924612, 16897794, 17930515, 19026419, 20189372, 21423474, 22733079, 24122807, 25597559, 27162537, 28823262, 30585591, 32455740, 34440306, 36546288, 38781116, 41152672, 43669322, 46339941, 49173951, 52181346, 55372736, 58759378, 62353216, 66166927, 70213963, 74508599, 79065983, 83902191, 89034281, 94480355, 100259624, 106392471, 112900530, 119806755, 127135507, 134912637, 143165576];

/** The names of the 16 wavetables the unit comes with. */
export const FACTORY_TABLES = ['Convergence', 'Funky Bell', 'Pluck Additive', 'Pluck Odd', 'Pluck Resonant', 'Iris', 'FM Triangle', 'Mellovox', 'Shrrom', 'Nache', 'My DM', 'SawQ', 'Potion', 'Subt', 'Little Monster', 'Sine Bells'];
