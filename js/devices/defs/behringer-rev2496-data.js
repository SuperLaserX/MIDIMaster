// Behringer REV2496 V-Verb Pro: the 14 algorithms and their settings (docs/devices/behringer-rev2496.md).
// NRPN numbers, ranges and scales: Behringer's "REV2496 MIDI Implementation" (Rev. A); names: Behringer's manual; the order of
// the settings is the one of the preset records in the unit's flash, whose 200 presets all fit these counts and ranges.
const L = (text) => text.split(', ').map((t, v) => [v, t]);
const pct = (v) => `${v}%`, plus = (n) => (v) => String(v + n);
/** The scales of Behringer's MIDI document. A value between the ends of a logarithmic scale is worked out: the display can round it another way. */
const three = (x) => (x >= 100 ? String(Math.round(x)) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
const log = (lo, hi, top, unit) => (v) => { const x = lo * (hi / lo) ** (v / top); return unit === 'Hz' ? (x >= 999.5 ? `${three(x / 1000)} kHz` : `${three(x)} Hz`) : `${three(x)}${unit}`; };
const ms = (v) => `${v} ms`, one = plus(1), db = (x) => `${x > 0 ? '+' : ''}${x.toFixed(1)} dB`, percent2 = (v) => `${v > 100 ? '+' : ''}${v - 100}%`;
const lowCut = log(10, 500, 200, 'Hz'), high = log(1000, 20000, 130, 'Hz'), low = log(20, 1000, 200, 'Hz'), wide = log(20, 20000, 400, 'Hz');
/** 1 dB steps, then 0.5 dB steps for the last 10 dB. */
const cut = (v) => db(v < 20 ? v - 30 : (v - 40) / 2), level = (v) => (v ? db(v <= 51 ? v - 61 : (v - 71) / 2) : '-∞ dB'), half = (lo) => (v) => db(lo + v / 2);
const balance = (v) => (v === 50 ? 'Center' : `${Math.abs(v - 50) * 2} ${v < 50 ? 'L' : 'R'}`);
const phase = (v) => (v <= 36 ? `Phase ${180 - 5 * v}°` : `Spread ${(v - 36) * 2}%`);
const MULT = (lo, hi) => `0 to 100: x${lo} to x${hi}. The steps between are not published.`;
const ER = 'Early reflections', IN = 'Input filter', RV = 'Reverb', BAND = 'Decay by band', MOD = 'Modulation', FB = 'Feedback', ENV = 'Envelope', COMP = 'Compressor', SIDE = 'Side chain';
const s = (key, group, label, max, start, more = {}) => ({ key, group, label, max, start, ...more });

/** NRPN -> setting. The same number means the same in each algorithm. start: our own start value. */
export const SETTINGS = {
  0: s('dry', 'Level', 'Dry', 71, 0, { format: level, help: 'Only with Mix = Internal on the Combination and setup page.' }), 1: s('fx', 'Level', 'Effect', 71, 65, { format: level }), 84: s('mix', 'Level', 'Mix', 100, 60, { format: pct }), 85: s('gain', 'Level', 'Gain', 24, 12, { format: half(-6) }), 86: s('stereo', 'Level', 'Stereo spread', 100, 80, { format: pct }),
  2: s('erRev', 'Level', 'Early / reverb balance', 100, 60, { format: pct }),
  3: s('erPre', ER, 'Predelay', 200, 10, { format: ms }), 5: s('erWidth', ER, 'Width', 100, 100, { format: pct }), 7: s('erType', ER, 'Type', 7, 0), 8: s('erSize', ER, 'Size', 99, 40, { format: one }), 9: s('erDiff', ER, 'Diffusion', 29, 15, { format: plus(1) }),
  13: s('mic', ER, 'Microphone distance', 4, 2, { format: plus(1) }), 14: s('material', ER, 'Wall material', 11, 6, { options: L('Total, Glass, Fiber, Marble, Concrete, Gypsum, Wooden, Plywood, Cotton, Carpet, Velour, Acoustic') }),
  10: s('loCut', IN, 'Low cut', 200, 20, { format: lowCut }), 11: s('hiFreq', IN, 'High frequency', 130, 90, { format: high }), 12: s('hiGain', IN, 'High gain', 40, 20, { format: cut }),
  4: s('revPre', RV, 'Predelay', 200, 20, { format: ms }), 6: s('revWidth', RV, 'Width', 100, 100, { format: pct }), 15: s('size', RV, 'Size', 99, 50, { format: one }), 16: s('decay', RV, 'Decay', 100, 45), 17: s('damp', RV, 'Damping', 130, 80, { format: high }),
  18: s('diff', RV, 'Diffusion', 29, 20, { format: plus(1) }), 19: s('spread', RV, 'Spread', 49, 25, { format: one }), 20: s('attack', RV, 'Attack', 50, 10), 21: s('density', RV, 'Density', 50, 30), 22: s('rise', RV, 'Rise', 50, 30),
  25: s('bassMult', BAND, 'Bass multiplier', 100, 50, { help: MULT('0.25', '2.0') }), 26: s('bassFreq', BAND, 'Bass frequency', 200, 80, { format: lowCut }),
  33: s('loDecay', BAND, 'Low decay', 100, 50, { help: MULT('0.05', '10') }), 34: s('midDecay', BAND, 'Mid decay', 100, 50, { help: MULT('0.05', '10') }), 35: s('hiDecay', BAND, 'High decay', 100, 40, { help: MULT('0.05', '10') }), 36: s('loX', BAND, 'Low crossover', 400, 100, { format: wide }), 37: s('midX', BAND, 'Mid crossover', 400, 200, { format: wide }), 38: s('hiX', BAND, 'High crossover', 400, 300, { format: wide }),
  30: s('revLoCut', 'Reverb filter', 'Low cut', 200, 20, { format: lowCut }), 31: s('revHiFreq', 'Reverb filter', 'High frequency', 130, 90, { format: high }), 32: s('revHiGain', 'Reverb filter', 'High gain', 40, 20, { format: cut }),
  27: s('modType', MOD, 'Type', 1, 0, { options: L('Linear, Random') }), 28: s('modDepth', MOD, 'Depth', 49, 15, { format: one }), 29: s('modSpeed', MOD, 'Speed', 99, 30, { format: one }),
  ...Object.fromEntries([1, 2, 3, 4].flatMap((n) => [[39 + n, s(`echoGain${n}`, 'Echoes', `Gain ${n}`, 100, 0, { format: pct })], [43 + n, s(`echoBal${n}`, 'Echoes', `Balance ${n}`, 100, 50, { format: balance })], [47 + n, s(`echoTime${n}`, 'Echoes', `Delay ${n}`, 500, 60 * n, { format: ms })]])),
  52: s('eqLoFreq', 'EQ', 'Low frequency', 200, 60, { format: low }), 53: s('eqLoGain', 'EQ', 'Low gain', 40, 20, { format: cut }), 54: s('eqHiFreq', 'EQ', 'High frequency', 130, 90, { format: high }), 55: s('eqHiGain', 'EQ', 'High gain', 40, 20, { format: cut }),
  91: s('phLoCut', 'EQ', 'Low cut', 200, 20, { format: lowCut }), 92: s('phHiCut', 'EQ', 'High cut', 130, 110, { format: high }),
  56: s('xLoFreq', 'Crossover', 'Low frequency', 200, 70, { format: low }), 57: s('xLoType', 'Crossover', 'Low slope', 2, 1, { options: L('6 dB, 12 dB, 18 dB') }), 58: s('xHiFreq', 'Crossover', 'High frequency', 130, 70, { format: high }), 59: s('xHiType', 'Crossover', 'High slope', 2, 1, { options: L('6 dB, 12 dB, 18 dB') }),
  ...Object.fromEntries([1, 2, 3].flatMap((n) => [['Pre', 'Predelay', 350, 0], ['Time', 'Time', 500, 120 * n], ['Fb', 'Feedback', 200, 130], ['Gain', 'Gain', 100, 80], ['Lo', 'Low gain', 100, 80], ['Mid', 'Mid gain', 100, 80], ['Hi', 'High gain', 100, 80], ['Bal', 'Balance', 100, [50, 20, 80][n - 1]]]
    .map(([k, label, max, start], i) => [52 + 8 * n + i, s(`dl${k}${n}`, `Delay ${n}`, label, max, start, k === 'Fb' ? { format: percent2, help: '0%: no feedback. Below 0: inverted.' } : k === 'Bal' ? { format: balance } : { format: k === 'Pre' ? ms : k === 'Time' ? (v) => ms(v * 2) : pct })]))),
  87: s('chMode', MOD, 'Mode', 3, 0, { options: L('Stereo, Quad, Hexa, Octa') }), 95: s('speed', MOD, 'Speed', 99, 30, { format: one }), 96: s('modDelay', MOD, 'Modulation delay', 160, 40, { format: log(0.5, 20, 160, ' ms') }), 97: s('chPre', MOD, 'Predelay', 50, 5, { format: ms }), 98: s('delSpread', MOD, 'Delay spread', 100, 30, { format: pct }),
  99: s('panMode', MOD, 'Pan mode', 2, 0, { options: L('Off, Sync, Random') }), 100: s('panSpeed', MOD, 'Pan speed', 99, 30, { format: one }), 88: s('stages', MOD, 'Stages', 8, 2, { format: plus(4) }), 90: s('color', MOD, 'Color', 99, 50, { format: one }),
  101: s('depth', MOD, 'Depth', 100, 60, { format: pct }), 102: s('range', MOD, 'Range', 99, 50, { format: one }), 103: s('phase', MOD, 'Phase / spread', 86, 43, { format: phase }), 104: s('lfoRes', MOD, 'LFO to resonance', 200, 100, { format: percent2 }), 105: s('wave', MOD, 'Wave', 50, 0), 107: s('lfoMod', MOD, 'LFO modulation', 100, 0, { format: pct }),
  106: s('feedback', FB, 'Amount', 200, 100, { format: percent2, help: '0%: no feedback. Below 0: inverted.' }), 108: s('cross', FB, 'Cross feed', 100, 0, { format: pct }), 89: s('reso', FB, 'Resonance', 100, 30, { format: pct }), 93: s('resLoCut', FB, 'Low cut', 200, 20, { format: lowCut }), 94: s('resHiCut', FB, 'High cut', 130, 110, { format: high }),
  109: s('fbLoFreq', FB, 'Low frequency', 200, 60, { format: low }), 110: s('fbLoGain', FB, 'Low gain', 40, 20, { format: cut }), 111: s('fbHiFreq', FB, 'High frequency', 130, 90, { format: high }), 112: s('fbHiGain', FB, 'High gain', 40, 20, { format: cut }),
  113: s('envMod', ENV, 'Amount', 100, 0, { format: pct }), 114: s('envAttack', ENV, 'Attack', 200, 40, { format: log(10, 1000, 200, ' ms') }), 115: s('envHold', ENV, 'Hold', 330, 40, { format: log(1, 2000, 330, ' ms') }), 116: s('envRelease', ENV, 'Release', 200, 80, { format: log(10, 1000, 200, ' ms') }),
  117: s('threshold', COMP, 'Threshold', 120, 80, { format: half(-60), help: 'The document also names Off for this setting, without its place.' }), 118: s('ratio', COMP, 'Ratio', 15, 5, { help: '0 is 1:1.1, 15 is 1:100. The steps between are not published.' }), 119: s('knee', COMP, 'Knee', 10, 3), 120: s('makeUp', COMP, 'Make-up gain', 60, 6, { format: half(0) }), 121: s('cAttack', COMP, 'Attack', 200, 60, { format: log(0.5, 50, 200, ' ms') }), 122: s('cHold', COMP, 'Hold', 200, 30, { format: log(20, 2000, 200, ' ms') }), 123: s('cRelease', COMP, 'Release', 230, 100, { format: log(10, 2000, 230, ' ms') }), 124: s('lookAhead', COMP, 'Look ahead', 10, 0, { format: ms }),
  129: s('transient', COMP, 'Transient', 200, 0, { format: (v) => (v ? log(0.5, 50, 200, ' ms')(v) : 'Off') }), 130: s('detection', COMP, 'Level detection', 20, 0, { format: (v) => (v ? `RMS ${v} ms` : 'Peak') }),
  125: s('scMode', SIDE, 'Filter', 5, 0, { options: L('Off, Low-pass 12 dB, High-pass 12 dB, Low shelf, High shelf, Band-pass') }), 126: s('scFreq', SIDE, 'Frequency', 400, 150, { format: wide }), 127: s('scGain', SIDE, 'Filter gain', 40, 20, { format: cut }), 128: s('scQ', SIDE, 'Q', 50, 10, { format: log(0.1, 1, 50, '') }),
  131: s('xMode', SIDE, 'Crossover', 6, 0, { options: L('Wide (all frequencies), Low 6 dB, Low 12 dB, Low 18 dB, High 6 dB, High 12 dB, High 18 dB') }), 132: s('xFreq', SIDE, 'Crossover frequency', 400, 150, { format: wide }),
};

const mods = [27, 28, 29];
/** kind: R reverb, D delay, M modulation, C compressor. order: the NRPN of each setting, in the order of the preset records.
 * max: where the range is smaller or larger than in SETTINGS; decay: the range of the decay time; er: the texts of the type of early reflections; label: another name. */
export const ALGS = [
  { name: 'V-Verb', kind: 'R', decay: '0.2 to 10 s', order: [1, 2, 3, 4, 5, 6, 7, 8, 13, 14, 10, 11, 12, 9, 15, 16, 28, 29, 27, 30, 31, 32, 33, 34, 35, 36, 37, 38, 18, 0], max: { 3: 150, 4: 150 }, er: L('Auditorium, Cathedral, Concert, Hallway, Hangar, Chamber, Stadium, Stage'), label: { 10: 'Early low cut', 11: 'Early high frequency', 12: 'Early high gain' } },
  { name: 'Concert Hall', kind: 'R', decay: '0.2 to 5 s', order: [1, 2, 10, 11, 12, 3, 8, 9, 7, 4, 16, 15, 17, 18, 19, 25, 26, ...mods, 0], er: L('Back, Middle, Front, Balcony') },
  { name: 'Cathedral', kind: 'R', decay: '2 to 20 s', order: [1, 2, 10, 11, 12, 3, 8, 9, 7, 4, 16, 15, 17, 18, 25, 26, ...mods, 0], er: L('Church, Chapel, Cathedral, Castle') },
  { name: 'Theater', kind: 'R', decay: '0.1 to 4 s', order: [1, 2, 10, 11, 12, 3, 8, 9, 7, 4, 16, 15, 17, 18, 19, 20, 25, ...mods, 0], er: L('Theater, Arena, Club, Stadium, Stage, Studio, Opera, Amphitheater') },
  { name: 'Gold Plate', kind: 'R', decay: '0.5 to 10 s', order: [1, 4, 16, 15, 2, 18, 17, 25, 10, 11, 12, ...mods, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 9, 0] },
  { name: 'Ambience', kind: 'R', decay: '0.1 to 1 s', order: [1, 4, 16, 15, 18, 19, 10, 11, 12, 0] },
  { name: 'Gated Reverb', kind: 'R', decay: '148 to 967 ms', order: [1, 4, 21, 16, 18, 20, 15, 10, 11, 12, 25, 26, 0], max: { 20: 29 }, format: { 20: one } },
  { name: 'Reverse Reverb', kind: 'R', decay: '159 to 969 ms', order: [1, 4, 22, 16, 18, 15, 10, 11, 12, 25, 26, 0] },
  { name: 'Delay', kind: 'D', order: [1, 52, 53, 54, 55, 60, 61, 62, 63, 67, 68, 69, 70, 71, 75, 109, 110, 111, 112, 0] },
  { name: 'Crossover Delay', kind: 'D', order: [1, 56, 57, 58, 59, ...Array.from({ length: 24 }, (_, i) => 60 + i), 0], max: { 60: 300, 61: 600, 68: 300, 69: 600, 76: 300, 77: 600 }, format: { 61: ms, 69: ms, 77: ms } },
  { name: 'Chorus / Flanger', kind: 'M', order: [84, 85, 86, 87, 52, 53, 54, 55, 95, 96, 97, 98, 99, 100, 103, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116], max: { 95: 199 } },
  { name: 'Phaser', kind: 'M', order: [84, 88, 89, 90, 91, 92, 93, 94, 95, 101, 102, 103, 104, 105, 113, 114, 115, 116, 85], max: { 105: 100 }, format: { 105: (v) => `${v > 50 ? '+' : ''}${v - 50}` } },
  { name: 'Tremolo', kind: 'M', order: [84, 95, 103, 105, 113, 114, 115, 116, 85], max: { 103: 72, 105: 99 }, format: { 103: (v) => `${v * 5 - 180}°`, 105: one } },
  { name: 'Compressor', kind: 'C', order: [117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132] },
];
export const GROUPS = ['Algorithm', 'Level', RV, BAND, ER, IN, 'Reverb filter', 'Echoes', 'Delay 1', 'Delay 2', 'Delay 3', 'Crossover', 'EQ', MOD, FB, ENV, COMP, SIDE];

/** Settings of the unit, on the channel of the combinations: [NRPN, key, group, label, max or options, start, help]. */
const DB = (v) => `${v > 12 ? '+' : ''}${(v - 12) / 2} dB`;
export const SETUP = [
  [200, 'routing', 'Combination', 'Routing', L('Parallel 1, Parallel 2, Parallel 3, Parallel 4, Parallel 5, Parallel 6, Serial 1, Serial 2, Serial 3, Serial 4'), 0, 'How the engines A and B are connected. The manual shows a picture of each.'],
  [227, 'bypass', 'Combination', 'Bypass', L('Off, On'), 0, ''], [226, 'compare', 'Combination', 'Compare', L('Off, On'), 0, 'On: the stored preset plays, without your changes.'],
  [201, 'input', 'Inputs', 'Master input', L('Analog, Digital'), 0, ''], [202, 'inMode', 'Inputs', 'Input mode', L('Mono, Stereo'), 1, ''], [206, 'digIn', 'Inputs', 'Digital input', L('XLR, Optical'), 0, ''],
  [203, 'wetDry', 'Outputs', 'Mix', L('Internal, External'), 0, 'Internal: the Dry settings work. External: for the effect loop of a mixer.'], [208, 'outFormat', 'Outputs', 'Digital format', L('S/PDIF, AES3'), 0, ''], [207, 'dither', 'Outputs', 'Dither', L('Off, 24 bit, 20 bit, 16 bit, 24 bit and noise shaping, 20 bit and noise shaping, 16 bit and noise shaping'), 0, ''],
  [204, 'contrast', 'Display', 'Contrast', 15, 8, 'A value at one end can make the display hard to read.'],
  [205, 'clock', 'Clock', 'Clock source', L('44.1 kHz, 48 kHz, 96 kHz, Word clock, Digital input'), 0, 'Word clock and Digital input need a signal there.'],
  [209, 'anaIn', 'Levels', 'Analog input', 24, 12, '', DB], [210, 'anaOut', 'Levels', 'Analog output', 24, 12, '', DB], [211, 'digInLevel', 'Levels', 'Digital input', 24, 12, '', DB], [212, 'digOutLevel', 'Levels', 'Digital output', 24, 12, '', DB],
];

const T = (text) => text.split('|');
/** Names of the ROM presets 001-100 (Behringer's preset sheet). */
export const ROM_ENGINE = T("V-VERB|CONCERT HALL|CATHEDRAL|THEATER|GOLD PLATE|AMBIENCE|GATED REVERB|REVERSE REV.|DELAY|XOVER DELAY|CHORUS/FLAN.|PHASER|TREMOLO|COMPRESSOR|SPEAK. CABIN|SMALL 4000|S. WOOD ROOM|S.DENSE HALL|MEDIUM 4000|AUDITORIUM|DARK ROOM|AMBIENT HALL|SMOKY SAX|WAREHOUSE|MEGA REVERB|NICE HALL|BRIGHT PLATE|SPRING REV|L. WARM HALL|CANYON|AMBI 960|SMALL CHAMB|PIANO LOUNGE|LARGE HALL|PERCUSSION|THE BRIDGE|OLD CASTLE|CHAPEL|CHURCH 960|STUDIO|CLUB HOUSE|DIRTY ROOM|STAGE|AMPHITHEATER|VOCAL HALL|CHOIR HALL|OPERA|ARENA|GOTHIC HALL|VINTAGE 250|ECHO PLATE|VOCAL PLATE|STUD. SPRING|VOCAL AMBIEN|DRUMBIENCE|OPEN ROOM|THE VOICE|DEEP VERB|VOCAL GATE|SHORT GATE|ECHO ROOM|MR. LIVE|VOC REVERSE|CRAZY DRUMS|REVERSE ECHO|PING PONG|L.STEREO DEL|CRAZY DELAY|CHAOS DELAY|DELAY AMBI.|EARLY REFL.|LO TEC REV.|STEP DANCE|VINTAGE FLAN|JET STREAM|OCTOPUS|HEXAN|ROOM CHORUS|DIMENSION B|VIBRATO|ANALOGCHORUS|DYN. CHORUS|TREM. CHORUS|BI PHASE|UFO-SER|DEEP PHASE|RETRO PHASER|PHASER 12 ST|ALIVE!|ARPEGGIO|E-PIANO|PAN SWITCH|DE-ESSER|RMS COMPRESS|ANALOG COMPR|ULTRAMIZER|MAXPRESSOR|ULTRA BASS|ENHANCER|EXCITING");
export const ROM_COMBI = T("HI-HAT MIC|BASS HALL|DRUM SETUP|NEWS READER|DENSE AMBI.|VOICE CHAMB.|STUDIO SET|POP VOCAL|MAXI VOICE|IT'S LIVE|NEXT DOOR|REVERSE GATE|BACKWARDS|REVERSE COMP|DRUMBOX|GATED REFL.|MAXI GATE|ECHO GATE|AMBIENT DEL.|BRASS BAND|SHAKESBEER|MR.SAXOPHONE|GRAND PIANO|BRIGHT HALL|DOUBLE ROOM|VOCAL ROOM|VOCAL TREAT|TWO PLATES|STUDIO PLATE|BRASS PLATE|STUDIO PIANO|THE CONCERT|CONCERT HALL|TWO REVERBS|COMPR. HALL|THE MOVIE|DENSE PLATE|AMBIENT HALL|LARGE & LOUD|TWO HALLS|MEGA SPRING|SPRING TIME|PLUG-IN|SOLO SAX|BIG & DENSE|BIG SPACES|BIG & SMALL|THE CAVE|TWO WORLDS|FAR AWAY|DARK HOUSE|HUGE & SMALL|THE MOUNTAIN|TAPE DELAY|TAPE & HALL|DARK DELAY|WILD DELAY|RAIN DROPS|REVERSE DEL.|VINTAGE REV.|BRIDGE DELAY|ECHO HILL|CHORUS PONG|PING PLATE|TWO STOMPS|GUITAR ROOM|SYNTH BASS|SYNTH HEAVEN|SYNTH FX SET|GUITAR ZONE|SYNTH STRING|CHORUS HALL|REVERSE CHO.|FLANGE ROOM|CHO. & ROOM|DOUBLE CHOR.|ORGAN ROOM|AMBIENT CHO.|FLANGE AMBI.|VIBR. CHORUS|FEEL DIZZY|FLOATING MOD|FLANGE PLATE|JET CHORUS|PHASER ROOM|GUITAR CLUB|FINAL PHASE|PHASE GATE|PHASER ECHO|TREMO PHASER|OUT OF PHASE|STRANGE GUIT|E-PIANO VIBE|TREM PAN|TREMOLO COMP|SQUARE PLATE|STEP PHASER|CHANNELSTRIP|THE VOICE|THE MIX");
