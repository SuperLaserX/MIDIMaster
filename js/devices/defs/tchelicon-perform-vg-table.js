// TC-Helicon Perform-VG (OS 1.0.01): the parameters of a preset and of the setup. Numbers and ranges are those of the unit's own program. The unit has no
// display and no texts: a name comes from the button that reaches the value, from what the program does with it, from the manual or from a sister unit
// (docs/devices/tchelicon-perform-vg.md says which). Made by re/tmp/effects/gen_vgt.mjs; checked by tools/tchelicon/voicelive2/check_touch.mjs.
//
// A row: number for SysEx, lowest, highest, new value, texts (a number of TEXTS, or #format), then the name the editor knows it by. The unit does
// nothing with a row without a name.
export const PRESET = [
  [653,0,1,0,"#raw"], [654,0,1,0,"#raw"], [655,0,1,0,"#raw"], [656,0,1,0,"#raw"], [657,0,1,0,"#raw"], [658,0,1,0,"#raw"], [659,0,1,0,"#raw"],
  [660,0,1,0,"#raw"], [661,0,1,0,"#raw"],
];
export const SETUP = [
  [70,0,14,5,0,"comp.ratio"], [71,-30,0,-15,"#raw","comp.threshold"], [72,0,12,3,"#raw","comp.makeup"], [73,0,19,0,"#raw","comp.attack"],
  [74,0,19,9,"#raw","comp.release"], [76,0,1,1,1,"afb"], [77,0,1,0,1,"afb.hold"], [130,-15,-3,-9,2,"harm.level"], [167,-36,0,0,"#raw","gt.now"],
  [170,-30,0,-15,3,"rev.level"], [171,-30,0,-15,"#raw"], [172,-30,0,-15,3,"delay.level"], [173,-30,0,-15,3,"gmod.level"], [174,-30,0,-15,3,"grev.level"],
  [175,-30,0,-15,3,"gdelay.level"], [176,-30,0,-15,3,"gt.level"], [177,-36,6,0,4,"mix.dr"], [178,-36,6,0,4,"mix.harm"], [283,0,12,12,"#raw","body.amount"],
  [284,0,1,1,1,"body"], [479,0,100,30,5,"pitch"], [481,0,1,0,1,"phantom"], [484,-61,0,-5,"#raw"], [485,-36,0,-36,"#raw"], [495,840,920,880,6,"tune"],
  [498,0,1,0,"#raw"], [501,0,12,0,"#raw"], [502,0,1,0,"#raw"], [503,0,1,0,"#raw"], [504,0,32767,1,"#raw","tap.mask"], [505,0,2,0,7,"lead.delay"],
  [506,0,1,0,1,"lead.mute"], [517,0,3,0,8,"mic.mode"], [519,0,1,0,"#raw"], [521,0,65535,1,"#raw","now"], [522,0,18,0,"#raw"], [523,0,1,1,"#raw"],
  [524,0,2,0,"#raw"], [528,0,2,0,"#raw"], [534,0,1,0,1,"gt.phase"], [535,0,32767,1,"#raw","btn.mp75"], [536,0,32767,1,"#raw","btn.right"],
  [537,0,32767,3073,"#raw","btn.bottom"], [538,0,32767,6,"#raw","btn.left"], [539,0,32767,257,"#raw","btn.top"], [540,0,32767,257,"#raw","btn3.1"],
  [541,0,32767,3073,"#raw","btn3.2"], [542,0,32767,1,"#raw","btn3.3"], [543,0,32767,257,"#raw","btn6.1"], [544,0,32767,3073,"#raw","btn6.2"],
  [545,0,32767,1,"#raw","btn6.3"], [546,0,32767,4,"#raw","btn6.4"], [547,0,32767,3,"#raw","btn6.5"], [548,0,32767,7,"#raw","btn6.6"],
  [550,0,1,1,1,"tone.on"], [551,0,1,1,"#raw","pitch.on"], [552,0,1,0,1,"on.gmod"], [553,0,1,0,1,"on.delay"], [554,0,1,0,1,"on.rev"],
  [555,0,1,0,1,"on.gdelay"], [556,0,1,0,1,"on.grev"], [557,0,1,0,1,"on.harm"], [558,0,1,0,"#raw"], [559,1,13,4,"#raw","mic.gain"],
  [560,1,8,1,9,"tone.style"], [561,1,13,10,10,"phones.level"], [562,0,2,1,11,"delay.style"], [563,0,2,0,12,"rev.style"], [564,0,2,0,"#raw"],
  [565,0,2,1,11,"gdelay.style"], [566,0,2,0,13,"gmod.style"], [567,0,12,0,14,"harm.style"], [568,1,13,10,15,"out.level"], [569,0,1,0,"#raw"],
  [633,-61,0,0,"#raw"], [637,0,10,2,"#raw","room.mic"], [638,0,1,0,"#raw"], [639,0,1,0,"#raw"], [640,0,1,0,"#raw"], [641,0,12,0,"#raw"], [642,0,12,1,"#raw"],
  [643,0,12,2,"#raw"], [650,1,13,7,"#raw","bright"],
];
/** Lists of texts: "a|b|c"; "~before~first~step~count~after" stands for a run of numbers. */
export const TEXTS = [
  "1.0|1.1|~~1.2~0.2~5~|2.5|3.2|4.0|5.6|8.0|16|32|64",
  "OFF|ON",
  "~~-15~1~13~ dB",
  "~~-30~1~31~ dB",
  "OFF|~~-35~1~42~ dB",
  "~~0~1~101~ %",
  "~~420.0~0.5~81~ Hz",
  "NONE|VOICE SYNC|AUTO",
  "OFF|MP-75|MP-76|3 (NOT ON THE PANEL)",
  "NORMAL|LESS BRIGHT|NORMAL + WARMTH|MORE COMPRESSION|NORMAL, NO GATE|LESS BRIGHT, NO GATE|NORMAL + WARMTH, NO GATE|MORE COMPRESSION, NO GATE",
  "OFF|-42 dB|-30 dB|-24 dB|-18 dB|-12 dB|-6 dB|-3 dB|0 dB|+3 dB|+6 dB|+9 dB|+12 dB",
  "SLAP|1/8 NOTE|1/4 NOTE",
  "ROOM|CLUB|HALL",
  "CHORUS|FLANGER|DETUNE",
  "HIGH & LOW|HIGH|HIGH & HIGHER|HIGHER|OCTAVE UP|BASS & HIGH|BASS|OCTAVE UP & DOWN|OCTAVE DOWN|LOWER & HIGHER|LOWER|LOWER & LOW|LOW",
  "-31 dB|-20 dB|-16 dB|-12 dB|-10 dB|-8 dB|-6 dB|-5 dB|-4 dB|-3 dB|-2 dB|-1 dB|0 dB",
];
