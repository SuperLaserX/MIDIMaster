// TC-Helicon VoiceTone Create XT (OS 1.1.02): the parameters of a preset and of the setup. Numbers and ranges are those of the unit's own program. The unit has
// no display and no texts: the texts are those of the VoiceLive 2 with the same order and ranges, or say what the program does with a value
// (docs/devices/tchelicon-voicetone-create-xt.md). Made by re/fx/tc-bundle/mkxt.mjs and gent.mjs; checked by tools/tchelicon/voicelive2/check_touch.mjs.
// No preset of the unit is here.
//
// A row: number for SysEx, lowest, highest, new value, texts (a number of TEXTS, or #format), then the name the editor knows it by, the same as in the Play
// family where that has it. The program does not use the rows without a name.
export const PRESET = [
  [31,-61,0,0,0,"send.modlead"], [32,-61,0,0,0,"send.delaylead"], [33,-61,0,0,0,"send.delaymod"], [34,-61,0,0,0,"send.revlead"],
  [35,-61,0,0,0,"send.revdelay"], [37,-61,0,-6,0,"mod.level"], [38,-61,0,-15,0,"delay.level"], [39,-61,0,-18,0,"rev.level"], [40,0,100,100,1,"mod.width"],
  [41,0,100,100,1,"delay.width"], [42,0,100,100,1,"rev.width"], [47,-61,0,-40,0,"gate"], [48,0,24,1,2,"mod.style"], [49,-25,25,0,3,"mod.detune"],
  [50,-25,25,0,3,"mod.detune2"], [51,0,100,0,1,"mod.depth"], [52,0,100,0,1,"mod.depth2"], [53,5,1000,150,4,"mod.speed"], [54,0,180,0,5,"mod.phase"],
  [55,0,2,0,6,"mod.wave"], [56,0,230,0,7,"mod.delay"], [57,0,230,0,7,"mod.delay2"], [58,-100,100,0,8,"mod.feedback"], [59,-100,100,0,8,"mod.feedback2"],
  [60,-100,100,0,8,"mod.cross"], [61,-100,100,0,8,"mod.cross2"], [62,0,240,0,"#freq","mod.lowcut"], [63,0,240,0,"#freq","mod.lowcut2"],
  [64,0,240,240,"#freq","mod.highcut"], [65,0,240,240,"#freq","mod.highcut2"], [66,0,3,0,9,"mod.invert"], [67,0,12,1,10,"delay.style"],
  [68,0,2,0,11,"delay.source"], [69,25,300,120,12,"tempo"], [70,0,2500,0,"#ms","delay.time"], [71,0,2500,0,"#ms","delay.time2"],
  [72,0,19,10,13,"delay.division"], [73,0,19,10,13,"delay.division2"], [74,0,100,0,1,"delay.feedback"], [75,0,100,0,1,"delay.feedback2"],
  [76,0,100,0,1,"delay.cross"], [77,0,100,0,1,"delay.cross2"], [78,0,240,0,"#freq","delay.lowcut"], [79,0,240,0,"#freq","delay.lowcut2"],
  [80,0,240,240,"#freq","delay.highcut"], [81,0,240,240,"#freq","delay.highcut2"], [82,0,30,1,14,"rev.style"], [84,1,290,100,15,"rev.decay"],
  [85,0,100,50,16,"rev.predelay"], [86,-50,50,0,"#raw","rev.diffuse"], [87,-50,50,0,"#raw","rev.lowcolor"], [88,-50,50,0,"#raw","rev.highcolor"],
  [89,-25,25,0,"#raw","rev.highfactor"], [90,-25,25,0,"#raw","rev.speed"], [91,-25,25,0,"#raw","rev.depth"], [92,-25,0,0,17,"rev.early"],
  [93,-25,0,0,17,"rev.tail"], [94,-25,0,0,17,"rev.leadmix"], [95,0,15,1,18,"tr.style"], [96,0,3,0,19,"tr.route"], [97,0,100,0,"#raw","tr.drive"],
  [98,50,240,50,"#freq","tr.lowcut"], [99,75,238,238,"#freq","tr.highcut"], [100,-20,20,0,20,"tr.in"], [101,-20,20,0,20,"tr.gain"],
  [102,0,14,0,21,"tr.type"], [117,-20,20,0,20,"presence.gain"], [118,100,195,140,"#freq","presence"], [119,0,16,4,22,"presence.width"],
  [120,0,1,1,23,"ht.from"], [121,0,100,0,1,"ht.amount"], [122,0,60,0,24,"ht.window"], [123,0,100,0,1,"ht.rate"], [124,-12,12,0,"#raw","ht.shift"],
  [125,0,11,0,25,"key"], [126,0,5,0,26,"scale"], [127,0,100,50,"#raw","chromatic"], [128,-50,50,0,"#raw","ht.gender"], [129,0,3,3,27,"ht.route"],
  [130,0,1,0,28,"delay.duck"], [131,0,1,0,28,"rev.duck"], [132,-61,0,-10,0,"delay.duckamount"], [133,-61,0,-10,0,"rev.duckamount"],
  [134,0,45,22,29,"delay.ducktime"], [135,0,45,22,29,"rev.ducktime"], [136,0,45,0,29,"delay.duckrelease"], [137,0,45,0,29,"rev.duckrelease"],
  [148,0,1,0,"#raw","dry.mod"], [149,0,1,0,"#raw","dry.delay"], [150,0,1,0,"#raw","dry.rev"], [153,0,1,0,"#raw","on.fx"], [154,0,1,0,"#raw","on.ht"],
  [155,0,1,0,"#raw","on.mod"], [156,0,1,0,"#raw","on.delay"], [157,0,1,0,"#raw","on.rev"], [158,0,1,0,"#raw","on.tr"], [162,0,127,1,"#raw","knob"],
  [163,0,99,0,"#raw","factory"], [176,0,65535,0,"#raw"], [177,0,65535,0,"#raw"], [178,0,65535,0,"#raw"], [179,0,65535,0,"#raw"], [180,0,65535,0,"#raw"],
  [181,0,65535,0,"#raw"], [182,0,65535,0,"#raw"],
];
export const SETUP = [
  [138,1,10,1,"#raw","now"], [139,3,10,10,"#raw","last"], [140,0,1,0,"#raw","side"], [141,0,1,0,"#raw"], [142,0,1,0,"#raw","next"],
  [143,0,1,0,"#raw","phantom"], [144,0,1,0,"#raw","output"], [145,0,1,0,"#raw","bypass"], [146,0,127,1,"#raw","tone"], [152,0,1,0,"#raw","correction"],
  [164,0,9,0,"#raw","genre.1"], [165,0,9,0,"#raw","genre.2"], [166,0,9,0,"#raw","genre.3"], [167,0,9,0,"#raw","genre.4"], [168,0,9,0,"#raw","genre.5"],
  [169,0,9,0,"#raw","genre.6"], [170,0,9,0,"#raw","genre.7"], [171,0,9,0,"#raw","genre.8"], [172,0,9,0,"#raw","genre.9"], [173,0,9,0,"#raw","genre.10"],
  [183,0,8,4,"#raw","mic.button"], [184,0,65535,1,"#raw"], [185,0,65535,1,"#raw"], [186,0,65535,1,"#raw"], [187,0,65535,1,"#raw"], [188,0,65535,1,"#raw"],
  [189,0,65535,1,"#raw"],
];
/** Lists of texts: "a|b|c"; "~before~first~step~count~after" stands for a run of numbers. */
export const TEXTS = [
  "OFF|~~-60~1~61~ dB",
  "~~0~1~101~ %",
  "NO STYLE|MICROMOD CLONE|MICROMOD WIDER|THICKEN|LIGHT CHORUS|MEDIUM CHORUS|WIDE CHORUS|MONO CHORUS|FAST ROTOR|FLANGER|FLANGE FEEDBACK|FLANGE NEGATIVE|MONO FLANGE|SOFT FLANGE|PANNER|TUBE|UP TUBE|DOWN TUBE|DOWN & UP TUBE|RISE AND FALL|OTTAWA WIDE|CYLON MONO|CYLON STEREO|ALIEN VOICEOVER|UNDERWATER",
  "~~-25~1~51~ cents",
  "~~0.05~0.01~996~ Hz",
  "~~0~1~181~ deg",
  "SQUARE|TRIANGLE|SINE",
  "~~0.0~0.1~201~ ms|~~21~1~30~ ms",
  "~~-100~1~201~ %",
  "OFF|BOTH|LEFT|RIGHT",
  "NO STYLE|1/4 NOTE TAPE|1/4 NOTE DIGITAL|1/8 NOTE TAPE|1/8 NOTE DIGITAL|D-TWO DELAY|TAPE DELAY|PING PONG DELAY|PING PONG SLAP|1/4 NOTE TRIPLET|1/4 + 1/8 NOTE TRIPLET|SINGLE SLAP|ROCKABILLY SLAP",
  "TIME|TAP|MIDI",
  "~~25~1~276~ BPM",
  "8 x 1/4|7 x 1/4|6 x 1/4|4 x 1/4|1/2 DOT|1/2|1/2 TRIP|1/4 DOT|1/4 2-DOT|1/4|1/4 TRIP|1/8 DOT|1/8|1/8 TRIP|1/16 DOT|1/16|1/16 TRIP|1/32 DOT|1/32|1/32 TRIP",
  "NO STYLE|SMOOTH PLATE|SOFT HALL|AMSTERDAM HALL|BROADWAY HALL|SNAPPY ROOM|LIBRARY|DARK ROOM|MUSIC CLUB|STUDIO LIVE ROOM|STRETCHED ROOM|WAREHOUSE|BOUNCY ROOM|REAL PLATE|REFLECTION PLATE|THIN PLATE|BRIGHT CHAMBER|BRIGHT PLATE|REAL PLATE SHORT|REAL PLATE LONG|WOODEN CHAMBER|JAZZ PLATE|QUICK PLATE|ST. JOSEPH CHURCH|HOCKEY ARENA|DOME CHAPEL|MUSEUM|INDOOR ARENA|COZY CORNER|THIN SPRING|FULL SPRING",
  "~~10~10~34~ ms|349 ms|~~360~10~5~ ms|409 ms|~~420~10~5~ ms|469 ms|~~480~10~9~ ms|569 ms|~~580~10~11~ ms|689 ms|699 ms|~~710~10~11~ ms|819 ms|829 ms|~~840~10~10~ ms|939 ms|949 ms|960 ms|970 ms|980 ms|990 ms|~~1.0~0.1~191~ s",
  "~~0~1~101~ ms",
  "OFF|~~-24~1~25~ dB",
  "NO STYLE|LOWCUT1|LOWCUT2|BANDPASS1|BANDPASS2|HIGHCUT|MIDCUT|SOFT DRIVE|MEDIUM DRIVE|HARD DRIVE|RADIO|RADIO DRIVE|PEAK RADIO|BOXEY RADIO|CLEAR MEGAPHONE|CLIP MEGAPHONE",
  "OFF|VOICE|EFFECTS|OUTPUT",
  "~~-20~1~41~ dB",
  "SATURATION 1|SATURATION 2|SATURATION 3|~OVERDRIVE ~1~1~5~|DISTORTION 1|DISTORTION 2|DISTORTION 3|DISTORTION 4|FUZZ 1|FUZZ 2|FUZZ 3",
  "NARROW|0.13|0.18|0.24|0.32|0.42|0.56|0.75|1.0|1.3|1.8|2.4|3.2|4.2|5.6|7.5|WIDE",
  "FOLLOW|KEY AND SCALE",
  "~\u00b1~0~10~61~ c",
  "C|C#|D|D#|E|F|F#|G|G#|A|A#|B",
  "MAJOR|MINOR-NAT|MINOR-HAR|MINOR-ASC|CHROMATIC|CUSTOM",
  "OFF|VOICE|EFFECTS|VOICE AND EFFECTS",
  "OFF|ON",
  "~~10~10~20~ ms|~~250~50~16~ ms|~~1100~100~10~ ms",
];
