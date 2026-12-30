// TC-Helicon Perform-VK (OS 1.2.02): the parameters of a preset and of the setup. Numbers and ranges are those of the unit's own program. The unit has no
// display and no texts: names and texts come from the Perform-V and the Play Acoustic, matched by order, range and what a value does, and from the manual
// (docs/devices/tchelicon-perform-vk.md). Checked by tools/tchelicon/voicelive2/check_touch.mjs. No preset of the unit is here.
//
// A row: number for SysEx, lowest, highest, new value, texts (a number of TEXTS, or #format), then the name the editor knows it by, the same as
// in the Play family. A row without a name has no control. From 10000 on the unit has no number for the value: it goes only with a whole preset or setup.
export const PRESET = [
  [35,-61,0,-40,0,"gate"], [49,0,31,0,1,"harm.style"], [56,0,12,0,2,"key"], [59,0,6,1,3,"scale"], [89,0,9,1,4,"dbl.style"], [90,0,31,0,"#raw"],
  [505,-128,32,0,5,"harm.level"], [358,-36,0,0,6,"dbl.level"], [352,-51,0,0,7,"mod.level"], [354,-51,0,0,7,"delay.level"], [356,-51,0,0,7,"rev.level"],
  [353,0,100,100,8,"mod.width"], [355,0,100,100,8,"delay.width"], [357,0,100,100,8,"rev.width"], [101,0,23,1,9,"mod.style"],
  [116,0,17,0,10,"delay.style"], [117,0,17,0,10,"delay.own"], [122,0,2500,0,"#ms","delay.time"], [123,0,2500,0,"#ms","delay.time2"],
  [128,0,100,0,"#raw","delay.feedback"], [129,0,100,0,"#raw","delay.own.feedback"], [130,0,12,0,11,"delay.filter"], [131,0,12,0,11,"delay.own.filter"],
  [132,0,27,0,12,"rev.style"], [133,0,27,0,12,"rev.own"], [135,1,290,100,13,"rev.decay"], [146,0,9,1,14,"tr.style"], [147,0,4,0,15,"tr.route"],
  [148,0,100,0,"#raw","tr.drive"], [152,-20,20,0,16,"tr.gain"], [159,0,100,50,"#raw","tr.filter"], [176,0,6,1,17,"ht.style"],
  [181,-36,36,0,"#raw","ht.shift"], [184,-50,50,0,"#raw","ht.gender"], [472,0,1,1,"#raw","hit.on"], [435,0,1,1,"#raw","hit.has"],
  [465,0,3,0,18,"on.mod"], [466,0,3,0,18,"on.delay"], [467,0,3,0,18,"on.rev"], [468,0,3,0,18,"on.harm"], [469,0,3,0,18,"on.dbl"],
  [470,0,3,0,18,"on.tr"], [471,0,3,0,18,"on.ht"], [486,0,3,3,"#raw","delay.pick"], [487,0,3,3,"#raw","rev.pick"], [488,0,11,9,"#raw","harm.pick"],
  [115,5,1000,150,19,"mod.speed"], [10520,-8388608,8388607,0,"#raw"], [10521,-8388608,8388607,0,"#raw"], [10522,-8388608,8388607,0,"#raw"],
  [10523,-8388608,8388607,0,"#raw"], [10524,-8388608,8388607,0,"#raw"], [10525,-8388608,8388607,0,"#raw"], [10526,-8388608,8388607,0,"#raw"],
  [10527,-8388608,8388607,0,"#raw"], [10528,-8388608,8388607,0,"#raw"],
];
export const SETUP = [
  [46,0,1,0,"#raw","afb"], [47,0,1,0,"#raw","afb.hold"], [370,-36,0,0,"#raw"], [373,-36,6,0,20,"mix.dr"], [374,-36,6,0,20,"mix.harm"],
  [402,0,1,0,"#raw","phantom"], [405,-61,0,-5,"#raw"], [406,-61,0,-36,"#raw"], [409,800,960,880,21,"tune"], [411,0,1,0,"#raw"], [414,0,12,0,"#raw"],
  [415,0,1,0,"#raw"], [416,0,1,0,"#raw"], [417,0,32767,1,"#raw","tap.mask"], [418,0,2,0,22,"lead.delay"], [511,0,1,1,"#raw","clip"],
  [430,0,3,0,23,"mic.mode"], [407,0,10,5,"#raw"], [408,0,1,1,"#raw"], [431,0,65535,1,"#raw","now"], [432,0,21,0,"#raw"], [433,0,1,1,"#raw"],
  [434,0,2,0,"#raw"], [506,20,255,190,"#raw","bright"], [439,0,1,0,"#raw","guide"], [442,0,14,14,"#raw","btn.mp75"], [443,0,14,11,"#raw","btn.right"],
  [444,0,14,12,"#raw","btn.bottom"], [445,0,14,10,"#raw","btn.left"], [446,0,14,1,"#raw","btn.top"], [447,0,14,10,"#raw","btn3.1"],
  [448,0,14,11,"#raw","btn3.2"], [449,0,14,12,"#raw","btn3.3"], [450,0,14,10,"#raw","btn6.1"], [451,0,14,11,"#raw","btn6.2"],
  [452,0,14,12,"#raw","btn6.3"], [453,0,14,1,"#raw","btn6.4"], [454,0,14,2,"#raw","btn6.5"], [455,0,14,3,"#raw","btn6.6"],
  [456,0,1,1,"#raw","tone.on"], [457,0,1,0,"#raw","pitch.on"], [482,1,13,4,"#raw","mic.gain"], [483,1,4,1,24,"tone.style"],
  [485,1,13,8,25,"phones.level"], [479,-61,0,0,"#raw"], [440,0,5,2,"#raw","room.mic"], [394,0,15,0,26,"midi.channel"],
  [399,0,127,0,27,"midi.splitnote"], [398,0,1,0,28,"midi.split"], [401,-127,127,0,"#raw","midi.semis"], [400,0,127,2,"#raw","midi.bend"],
  [10529,-8388608,8388607,0,"#raw"], [10530,-8388608,8388607,0,"#raw"], [10531,-8388608,8388607,0,"#raw"], [10532,-8388608,8388607,0,"#raw"],
  [10533,-8388608,8388607,0,"#raw"], [10534,-8388608,8388607,0,"#raw"], [10535,-8388608,8388607,0,"#raw"], [10536,-8388608,8388607,0,"#raw"],
  [10537,-8388608,8388607,0,"#raw"],
];
const run = (from, n, f) => Array.from({ length: n }, (_, i) => f(from + i)).join('|');
/** Harmony against the dry voice, as the program counts it: up to 0 the harmony gets softer, above 0 the voice. */
const BALANCE = run(-128, 161, (v) => (v < -126 ? 'OFF' : v < -96 ? `${Math.floor(0.75 * v + 60)} dB` : v <= 0 ? `${Math.floor(v / 8)} dB` : v > 31 ? 'voice OFF' : `voice ${Math.floor(-9 * v * v / 256)} dB`));
/** Middle C, note 60, is C4 in the manual. */
const NOTES = run(0, 128, (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`);
/** Lists of texts: "a|b|c"; "~before~first~step~count~after" stands for a run of numbers. */
export const TEXTS = [
  "OFF|~~-60~1~61~ dB",
  "HIGH|HIGHER|LOW|LOWER|OCTAVE UP|OCTAVE DOWN|HIGH & LOW|HIGH & HIGHER|HIGH & LOWER|HIGHER & LOWER|HIGHER & LOW|LOWER & LOW|OCT DOWN & UP|OCT DOWN & HIGHER|OCT DOWN & HIGH|OCT DOWN & LOW|OCT DOWN & LOWER|OCT UP & HIGHER|OCT UP & HIGH|OCT UP & LOW|OCT UP & LOWER|+7 SEMITONES|-5 SEMITONES|+7 &-5 SEMITONES|+12 &+7 SEMITONES|+12 &-5 SEMITONES|-12 &+7 SEMITONES|-12 &-5 SEMITONES|NOTES NATURAL|NOTES TIGHT|8 CHANNEL NATURAL|8 CHANNEL TIGHT",
  "AUTO|C|C#|D|D#|E|F|F#|G|G#|A|A#|B",
  "MAJ1|MAJ2|MAJ3|MIN1|MIN2|MIN3|CUST",
  "1 VOICE TIGHT|1 VOICE LOOSE|2 VOICES TIGHT|2 VOICES LOOSE|SHOUT|1 VOICE OCT UP|1 VOICE OCT DOWN|2 VOICES OCT UP|2 VOICES OCT DN|OCT UP & OCT DN",
  BALANCE,
  "OFF|~~-35~1~36~ dB",
  "OFF|~~-50~1~51~ dB",
  "~~0~1~101~ %",
  "MICROMOD CLONE|MICROMOD WIDER|THICKEN|LIGHT CHORUS|MEDIUM CHORUS|WIDE CHORUS|MONO CHORUS|FAST ROTOR|PANNER|FLANGER|FLANGE FEEDBACK|FLANGE NEGATIVE|MONO FLANGE|SOFT FLANGE|TUBE|UP TUBE|DOWN TUBE|DOWN & UP TUBE|RISE AND FALL|AUTO WAH|UNDERWATER|CYLON MONO|CYLON STEREO|ALIEN VOICEOVER",
  "QUARTER|EIGHTH|TRIPLET|DOTTED 1/8|DOTTED 1/4|1/4 TRIPLET|SIXTEENTH|PING PONG 1|PING PONG 2|PING PONG 3|~MULTITAP ~1~1~6~|CLASSIC SLAP|SET TIME",
  "DIGITAL|TAPE|ANALOG|RADIO|MEGAPHONE|CELL PHONE|LO-FI|HI CUT 1|HI CUT 2|HI CUT 3|LOW CUT 1|LOW CUT 2|LOW CUT 3",
  "SMOOTH PLATE|REFLECTION PLATE|THIN PLATE|BRIGHT PLATE|REAL PLATE|REAL PLATE LONG|JAZZ PLATE|QUICK PLATE|SOFT HALL|AMSTERDAM HALL|BROADWAY HALL|SNAPPY ROOM|LIBRARY|DARK ROOM|MUSIC CLUB|STUDIO ROOM|BOUNCY ROOM|COZY CORNER|BRIGHT CHAMBER|WOODEN CHAMBER|ST. JOSEPH CHURCH|DOME CHAPEL|HOCKEY ARENA|MUSEUM|INDOOR ARENA|WAREHOUSE|THIN SPRING|FULL SPRING",
  "~~10~10~99~ ms|~~1.0~0.1~191~ s",
  "MEGAPHONE|RADIO|ON THE PHONE|OVERDRIVE|BUZZ CUT|STACK|TWEED|COMBO|HIGH PASS|BEATBOX",
  "OUTPUT|FX-LEAD|FX-HARM|LEAD|HARM",
  "~~-20~1~41~ dB",
  "POP|COUNTRY GLISS|ROBOT|CORRECT NATURAL|CORRECT CHROMATIC|DRONE|GENDER BENDER",
  "OFF|HIT-|HIT+|ON",
  "~~0.05~0.01~996~ Hz",
  "OFF|~~-35~1~42~ dB",
  "~~400.0~0.5~161~ Hz",
  "NONE|VOICE SYNC|AUTO",
  "OFF|MP-75|MP-76|3 (NOT ON THE PANEL)",
  "NORMAL|LESS BRIGHT|NORM + WARMTH|MORE COMP",
  "OFF|-42 dB|-30 dB|-24 dB|-18 dB|-12 dB|-6 dB|-3 dB|0 dB|+3 dB|+6 dB|+9 dB|+12 dB",
  "~~1~1~16~",
  NOTES,
  "ABOVE THE SPLIT NOTE|BELOW THE SPLIT NOTE",
];
