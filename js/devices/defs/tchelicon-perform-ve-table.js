// TC-Helicon Perform-VE (OS 1.1.01): the parameters of a preset and of the setup. Numbers and ranges are those of the unit's own program. The unit has no
// display and no texts: the texts come from the manual, matched by its MIDI controllers and by what a value does in the program
// (docs/devices/tchelicon-perform-ve.md). Checked by tools/tchelicon/voicelive2/check_touch.mjs. No preset of the unit is here.
//
// A row: number for SysEx, lowest, highest, new value, texts (a number of TEXTS, or #format), then the name the editor knows it by.
// A row without a name has no control. From 10000 on the unit has no number for the value: it goes only with a whole setup.
export const PRESET = [
  [74,0,3,1,0,"dbl.style"], [85,0,10,0,1,"morph.style"], [86,-36,36,0,"#raw","morph.shift"], [87,0,25,0,2,"morph.mode"],
  [88,-50,50,0,3,"morph.gender"], [384,-36,36,5,"#raw"], [89,0,3,0,4,"sample.mode"], [174,0,13,0,5,"key"], [176,0,100,0,"#raw","ht.amount"],
  [249,-36,0,0,6,"dbl.level"], [324,0,1,0,7,"on.echo"], [326,0,1,0,7,"on.dbl"], [328,0,1,0,7,"on.ht"], [329,0,1,0,7,"on.filter"],
  [330,0,1,0,7,"on.morph"], [333,0,1,0,7,"on.xfx"], [365,0,3,0,8,"rev.style"], [366,0,100,0,"#raw","echo.reverb"], [367,0,100,0,"#raw","echo.delay"],
  [368,0,12,0,9,"delay.division"], [369,0,4,0,10,"filter.style"], [370,-240,240,0,"#raw","filter.pass"], [371,0,100,50,"#raw","filter.mod"],
  [372,0,6,0,11,"xfx.style"], [374,0,9,2,12,"stutter.division"], [375,0,8,0,13,"chop.division"], [376,0,240,86,"#hz","ring.freq"],
  [377,5,2000,150,14,"flange.speed"], [378,8,30,8,15,"duck.threshold"], [379,-36,0,-6,6,"stutter.level"], [380,0,100,0,"#raw","chop.depth"],
  [381,-36,0,0,6,"ring.level"], [382,0,100,0,"#raw","flange.depth"], [383,2,14,2,"#raw","duck.release"], [385,0,16383,16383,"#raw","osc1.level"],
  [386,0,16383,0,"#raw","osc2.level"], [387,0,2,0,16,"osc1.wave"], [388,0,2,0,16,"osc2.wave"], [389,0,16383,8192,"#raw","osc1.octave"],
  [390,0,16383,8192,"#raw","osc2.octave"], [391,0,16383,8192,"#raw","osc1.tune"], [392,0,16383,8192,"#raw","osc2.tune"],
  [393,0,16383,8192,"#raw","osc1.vibrato"], [394,0,16383,8192,"#raw","osc2.vibrato"], [395,0,16383,8192,"#raw","osc1.width"],
  [396,0,16383,8192,"#raw","osc2.width"], [397,0,16383,0,"#raw","osc1.pwm"], [398,0,16383,0,"#raw","osc2.pwm"], [399,0,16383,8192,"#raw","lfo1.rate"],
  [400,0,16383,8192,"#raw","lfo2.rate"], [401,0,5,0,17,"lfo1.wave"], [402,0,5,0,17,"lfo2.wave"], [403,0,16383,0,"#raw","lfo1.delay"],
  [404,0,16383,0,"#raw","lfo1.tremolo"], [405,0,16383,0,"#raw"],
];
export const SETUP = [
  [10520,-8388608,8388607,0,"#raw"], [261,-36,0,-27,6,"drum.level"], [262,-36,0,0,"#raw"], [263,-61,12,0,"#raw"], [265,-36,6,0,"#raw"],
  [268,0,15,0,18,"midi.channel"], [270,0,127,0,19,"midi.splitnote"], [271,0,1,0,20,"midi.split"], [272,-127,127,0,"#raw","midi.semis"],
  [273,0,127,2,"#raw","midi.bend"], [275,0,1,0,"#raw","phantom"], [278,-61,0,-5,"#raw"], [279,-61,0,-36,"#raw"], [280,0,10,5,"#raw"],
  [281,0,1,1,"#raw"], [282,800,960,880,21,"tune"], [284,0,1,0,"#raw"], [287,0,12,0,"#raw"], [288,0,1,0,"#raw"], [289,0,1,0,"#raw"],
  [290,1,32767,1,"#raw","tap.mask"], [291,0,2,0,22,"lead.delay"], [297,0,3,0,23,"mic.mode"], [298,0,65535,1,"#raw","now"], [299,0,21,0,"#raw"],
  [300,0,1,1,"#raw"], [301,0,2,0,"#raw"], [304,0,5,2,"#raw","mic.builtin"], [305,0,14,10,"#raw","btn.mp75"], [306,0,14,6,"#raw","btn.right"],
  [307,0,14,4,"#raw","btn.bottom"], [308,0,14,5,"#raw","btn.left"], [309,0,14,10,"#raw","btn.top"], [310,0,14,11,"#raw","btn3.1"],
  [311,0,14,12,"#raw","btn3.2"], [312,0,14,13,"#raw","btn3.3"], [313,0,14,1,"#raw","btn6.1"], [314,0,14,2,"#raw","btn6.2"],
  [315,0,14,3,"#raw","btn6.3"], [316,0,14,4,"#raw","btn6.4"], [317,0,14,5,"#raw","btn6.5"], [318,0,14,6,"#raw","btn6.6"], [319,0,1,1,"#raw","tone.on"],
  [340,-61,0,0,"#raw"], [355,1,37,9,"#raw","mic.gain"], [356,1,4,1,24,"tone.style"], [358,1,13,6,"#raw","phones.level"],
  [10521,-8388608,8388607,0,"#raw"], [10522,-8388608,8388607,0,"#raw"], [10523,-8388608,8388607,0,"#raw"], [10524,-8388608,8388607,0,"#raw"],
  [10525,-8388608,8388607,0,"#raw"], [10526,-8388608,8388607,0,"#raw"], [10527,-8388608,8388607,0,"#raw"], [10528,-8388608,8388607,0,"#raw"],
  [10529,-8388608,8388607,0,"#raw"], [10530,-8388608,8388607,0,"#raw"], [2,0,3,2,25,"kit.kick"], [3,0,3,1,26,"kit.snare"], [4,0,3,1,27,"kit.hat"],
];
const run = (from, n, f) => Array.from({ length: n }, (_, i) => f(from + i)).join('|');
/** Middle C, note 60, is C4 in the manual. */
const NOTES = run(0, 128, (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`);
/** The speed of the flanger, as the program works it out: slow speeds have more steps. */
const FLSP = run(5, 1996, (v) => `${((v <= 300 ? 5 + (v - 5) * 95 / 295 : v <= 1700 ? 100 + (v - 300) * 900 / 1400 : 1000 + (v - 1700) * 10 / 3) / 100).toFixed(2)} Hz`);
/** Lists of texts: "a|b|c"; "~before~first~step~count~after" stands for a run of numbers. */
export const TEXTS = [
  "UNISON|OCTAVE DOWN|OCTAVE UP|OCTAVE UP & DOWN",
  "NATURAL SHIFT|WARP SHIFT|SIMPLE SAW|TWO OSC SAW|TWO SAW DETUNE|NARROW PULSE|PULSE DETUNE I|PULSE DETUNE II|ONE VOICE PWM|SQUARE DETUNE|PULSE FIFTHS",
  "~POLY, RELEASE ~0~1~13~|~MONO, PORTAMENTO ~0~1~13~",
  "~~-100~2~101~ %",
  "RE-TRIGGER|LEGATO|LOOPED RE-TRIGGER|LOOPED LEGATO",
  "NATURALPLAY|C|C#|D|D#|E|F|F#|G|G#|A|A#|B|CHROMATIC",
  "OFF|~~-35~1~36~ dB",
  "OFF|ON",
  "BROADWAY HALL|HOCKEY ARENA|THIN SPRING|JAZZ PLATE",
  "HALF PING PONG|HALF|DOTTED 1/4 PING PONG|DOTTED 1/4|QUARTER PING PONG|QUARTER|DOTTED 1/8 PING PONG|DOTTED 1/8|EIGHTH PING PONG|EIGHTH|SIXTEENTH PING PONG|SIXTEENTH|CLASSIC SLAP",
  "LOW PASS, HIGH PASS|RADIO|MEGAPHONE|GUITAR AMP|DISTORTION",
  "STUTTER|MONO CHOPPER|STEREO CHOPPER|RING MOD|STEREO FLANGER|MONO FLANGER|SIDECHAIN PUMPING",
  "2 MEASURES|1 MEASURE|1/2|1/4|1/8|1/16|1/32|1/64|1/128|1/256",
  "1/4|DOTTED 1/8|1/8|DOTTED 1/16|1/16|DOTTED 1/32|1/32|DOTTED 1/64|1/64",
  FLSP,
  "~~-8~-1~23~ dB",
  "SAW|PULSE|TRIANGLE",
  "LAST WAVE (0)|TRIANGLE|SQUARE|SAW UP|SAW DOWN|LAST WAVE (5)",
  "~~1~1~16~",
  NOTES,
  "ABOVE THE SPLIT NOTE|BELOW THE SPLIT NOTE",
  "~~400.0~0.5~161~ Hz",
  "NONE|VOICE SYNC|AUTO",
  "OFF|MP-75|MP-76|3 (NOT ON THE PANEL)",
  "NORMAL|LESS BRIGHT|NORM + WARMTH|MORE COMP",
  "ACOUSTIC KICK|MUTED KICK|ELECTRONIC KICK|CAR SUB BASS",
  "ACOUSTIC SNARE|MUTED SNARE|GATED SNARE|CLAP",
  "FOR ACOUSTIC SNARE|FOR MUTED SNARE|FOR GATED SNARE|FOR CLAP",
];
