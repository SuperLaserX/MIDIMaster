// TC-Helicon Perform-V (OS 1.0.07): the parameters of a preset and of the setup. Numbers and ranges are those of the unit's own program. The unit has no
// display and no texts: names and texts come from the Play Acoustic, matched by order, range and what a value does, and from the manual
// (docs/devices/tchelicon-perform-v.md). Made by re/fx/tc-bundle/gent.mjs; checked by tools/tchelicon/voicelive2/check_touch.mjs. No preset of the unit is here.
//
// A row: number for SysEx, lowest, highest, new value, texts (a number of TEXTS, or #format), then the name the
// editor knows it by, the same as in the Play family. A row without a name has no page.
export const PRESET = [
  [55,-61,0,-40,0,"gate"], [70,0,27,0,1,"harm.style"], [80,0,12,0,2,"key"], [83,0,5,1,3,"scale"], [120,0,9,1,4,"dbl.style"], [121,0,9,1,4,"dbl.own"],
  [145,-36,0,0,5,"harm.level"], [146,-36,0,0,5,"dbl.level"], [166,-51,0,0,6,"mod.level"], [167,-51,0,0,6,"delay.level"], [168,-51,0,0,6,"rev.level"],
  [169,0,100,100,7,"mod.width"], [170,0,100,100,7,"delay.width"], [171,0,100,100,7,"rev.width"], [189,0,23,0,8,"mod.style"], [208,0,17,0,9,"delay.style"],
  [209,0,17,0,9,"delay.own"], [212,0,2500,0,"#ms","delay.time"], [213,0,2500,0,"#ms","delay.time2"], [216,0,100,50,"#raw","delay.feedback"], [217,0,100,0,"#raw","delay.own.feedback"],
  [222,0,12,0,10,"delay.filter"], [223,0,12,0,10,"delay.own.filter"], [231,0,27,0,11,"rev.style"], [232,0,27,0,11,"rev.own"], [234,1,290,100,12,"rev.decay"],
  [391,0,7,1,13,"tr.style"], [392,0,1,1,14,"tr.route"], [393,0,100,0,"#raw","tr.drive"], [397,-20,20,0,15,"tr.gain"], [417,0,100,50,"#raw","tr.filter"],
  [420,0,6,1,16,"ht.style"], [425,-36,36,0,"#raw","ht.shift"], [431,-50,50,0,"#raw","ht.gender"], [476,0,1,1,"#raw","hit.on"], [477,0,1,1,"#raw","hit.has"],
  [508,0,3,0,17,"on.mod"], [509,0,3,0,17,"on.delay"], [510,0,3,0,17,"on.rev"], [511,0,3,0,17,"on.harm"], [512,0,3,0,17,"on.dbl"], [513,0,3,0,17,"on.tr"],
  [514,0,3,0,17,"on.ht"], [519,0,3,3,"#raw","delay.pick"], [520,0,3,3,"#raw","rev.pick"], [521,0,3,3,"#raw","dbl.pick"], [610,5,1000,150,18,"mod.speed"], [611,0,1,0,"#raw"],
  [612,0,1,0,"#raw"], [613,0,1,0,"#raw"], [614,0,1,0,"#raw"], [615,0,1,0,"#raw"], [616,0,1,0,"#raw"], [617,0,1,0,"#raw"], [618,0,1,0,"#raw"],
  [619,0,1,0,"#raw"],
];
export const SETUP = [
  [67,0,1,1,"#raw","afb"], [68,0,1,0,"#raw","afb.hold"], [148,-36,0,0,"#raw"], [149,-36,6,0,26,"mix.dr"], [150,-36,6,0,26,"mix.harm"], [432,0,1,0,"#raw","phantom"], [435,-61,0,-5,"#raw"],
  [436,-36,0,-36,"#raw"], [446,840,920,880,19,"tune"], [449,0,1,0,"#raw"], [452,0,12,0,"#raw"], [453,0,1,0,"#raw"],
  [454,0,1,0,"#raw"], [455,0,32767,1,"#raw","tap.mask"], [456,0,2,0,21,"lead.delay"], [457,0,1,0,20,"lead.mute"], [468,0,3,0,22,"mic.mode"], [469,0,5,2,"#raw"],
  [470,0,1,0,"#raw"], [472,0,65535,1,"#raw","now"], [473,0,18,0,"#raw"], [474,0,1,1,"#raw"], [475,0,2,0,"#raw"], [479,0,2,1,23,"mic.boost"],
  [481,0,1,1,"#raw","clip"], [482,0,1,0,"#raw","guide"], [483,0,14,14,"#raw","btn.mp75"], [484,0,14,11,"#raw","btn.right"], [485,0,14,12,"#raw","btn.bottom"], [486,0,14,10,"#raw","btn.left"], [487,0,14,1,"#raw","btn.top"],
  [488,0,14,10,"#raw","btn3.1"], [489,0,14,11,"#raw","btn3.2"], [490,0,14,12,"#raw","btn3.3"], [491,0,14,10,"#raw","btn6.1"], [492,0,14,11,"#raw","btn6.2"], [493,0,14,12,"#raw","btn6.3"], [494,0,14,1,"#raw","btn6.4"],
  [495,0,14,2,"#raw","btn6.5"], [496,0,14,3,"#raw","btn6.6"], [498,0,1,1,"#raw","tone.on"], [499,0,1,0,"#raw","pitch.on"], [515,1,13,4,"#raw","mic.gain"], [516,1,4,1,24,"tone.style"], [518,1,13,10,25,"phones.level"],
  [585,-61,0,0,0], [589,0,10,2,"#raw","room.mic"], [590,0,1,0,"#raw"], [591,0,1,0,"#raw"], [592,0,1,0,"#raw"], [593,0,12,0,"#raw"], [594,0,12,1,"#raw"],
  [595,0,12,2,"#raw"], [602,1,13,7,"#raw","bright"], [603,0,1,0,"#raw"], [604,0,1,0,"#raw"], [605,0,1,0,"#raw"], [606,0,1,0,"#raw"], [607,0,1,0,"#raw"],
  [608,0,1,0,"#raw"], [609,0,1,0,"#raw"],
];
/** Lists of texts: "a|b|c"; "~before~first~step~count~after" stands for a run of numbers. */
export const TEXTS = [
  "OFF|~~-60~1~61~ dB",
  "HIGH|HIGHER|LOW|LOWER|OCTAVE UP|OCTAVE DOWN|HIGH & LOW|HIGH & HIGHER|HIGH & LOWER|HIGHER & LOWER|HIGHER & LOW|LOWER & LOW|OCT DOWN & UP|OCT DOWN & HIGHER|OCT DOWN & HIGH|OCT DOWN & LOW|OCT DOWN & LOWER|OCT UP & HIGHER|OCT UP & HIGH|OCT UP & LOW|OCT UP & LOWER|+7 SEMITONES|-5 SEMITONES|+7 &-5 SEMITONES|+12 &+7 SEMITONES|+12 &-5 SEMITONES|-12 &+7 SEMITONES|-12 &-5 SEMITONES",
  "AUTO|C|C#|D|D#|E|F|F#|G|G#|A|A#|B",
  "MAJ1|MAJ2|MAJ3|MIN1|MIN2|MIN3",
  "1 VOICE TIGHT|1 VOICE LOOSE|2 VOICES TIGHT|2 VOICES LOOSE|SHOUT|1 VOICE OCT UP|1 VOICE OCT DOWN|2 VOICES OCT UP|2 VOICES OCT DN|OCT UP & OCT DN",
  "OFF|~~-35~1~36~ dB",
  "OFF|~~-50~1~51~ dB",
  "~~0~1~101~ %",
  "MICROMOD CLONE|MICROMOD WIDER|THICKEN|LIGHT CHORUS|MEDIUM CHORUS|WIDE CHORUS|MONO CHORUS|FAST ROTOR|PANNER|FLANGER|FLANGE FEEDBACK|FLANGE NEGATIVE|MONO FLANGE|SOFT FLANGE|TUBE|UP TUBE|DOWN TUBE|DOWN & UP TUBE|RISE AND FALL|AUTO WAH|UNDERWATER|CYLON MONO|CYLON STEREO|ALIEN VOICEOVER",
  "QUARTER|EIGHTH|TRIPLET|DOTTED 1/8|DOTTED 1/4|1/4 TRIPLET|SIXTEENTH|PING PONG 1|PING PONG 2|PING PONG 3|~MULTITAP ~1~1~6~|CLASSIC SLAP|SET TIME",
  "DIGITAL|TAPE|ANALOG|RADIO|MEGAPHONE|CELL PHONE|LO-FI|HI CUT 1|HI CUT 2|HI CUT 3|LOW CUT 1|LOW CUT 2|LOW CUT 3",
  "SMOOTH PLATE|REFLECTION PLATE|THIN PLATE|BRIGHT PLATE|REAL PLATE|REAL PLATE LONG|JAZZ PLATE|QUICK PLATE|SOFT HALL|AMSTERDAM HALL|BROADWAY HALL|SNAPPY ROOM|LIBRARY|DARK ROOM|MUSIC CLUB|STUDIO ROOM|BOUNCY ROOM|COZY CORNER|BRIGHT CHAMBER|WOODEN CHAMBER|ST. JOSEPH CHURCH|DOME CHAPEL|HOCKEY ARENA|MUSEUM|INDOOR ARENA|WAREHOUSE|THIN SPRING|FULL SPRING",
  "~~10~10~99~ ms|~~1.0~0.1~191~ s",
  "MEGAPHONE|RADIO|ON THE PHONE|OVERDRIVE|BUZZ CUT|STACK|TWEED|COMBO",
  "OUTPUT|FX",
  "~~-20~1~41~ dB",
  "POP|COUNTRY GLISS|ROBOT|CORRECT NATURAL|CORRECT CHROMATIC|DRONE|GENDER BENDER",
  "OFF|HIT-|HIT+|ON",
  "~~0.05~0.01~996~ Hz",
  "~~420.0~0.5~81~ Hz",
  "OFF|ON",
  "NONE|VOICE SYNC|AUTO",
  "OFF|MP-75|MP-76|3 (NOT ON THE PANEL)",
  "OFF|LOW|HIGH",
  "NORMAL|LESS BRIGHT|NORM + WARMTH|MORE COMP",
  "OFF|-42 dB|-30 dB|-24 dB|-18 dB|-12 dB|-6 dB|-3 dB|0 dB|+3 dB|+6 dB|+9 dB|+12 dB",
  "OFF|~~-35~1~42~ dB",
];
