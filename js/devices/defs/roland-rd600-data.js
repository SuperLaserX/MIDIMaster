// Roland RD-600: names of its tones and effects (EFX), from its owner's manual. docs/devices/roland-rd600.md
const list = (s) => s.split('|');
export const CATEGORIES = list('Piano 1|Piano 2|E.Piano|Organ|Strings|Pad|Bass / Lead|Clav / Mallet');
/** Tones 1-128: groups A and B, eight categories each, eight variations each. */
export const TONES = [
  'St.Concert 1|St.Concert 2|St.Concert 3|St.Concert 4|St.Concert 5|St.Concert 6|St.Concert 7|St.Concert 8',
  'Full Grand 1|Full Grand 2|Full Grand 3|Full Grand 4|Semi Grand 1|Semi Grand 2|Semi Grand 3|Semi Grand 4',
  'Suitcase|Mr.Suitcase|STAGE Rhodes|Wide Rhodes|ChorusRhodes|Phase Rhodes|DynoRhodes 1|DynoRhodes 2',
  'E.Organ 1|E.Organ 2|E.Organ 3|E.Organ 4|E.Organ 5|E.Organ 6|E.Organ 7|E.Organ 8',
  'St.Strings|Warm Strings|Slow Strings|Strings|SynStrings 1|SynStrings 2|SynStrings 3|LFO Strings',
  'Thick Pad|Soft Pad|Pulse Pad|After Rave|Dawn 2 Dusk|Square Pad|EPno Pad|7th Sand',
  'Finger Bass1|Finger Bass2|Pick Bass|Ac.Bass|Wonder Bass|Super JX Bs|Synth Bass|Rubber Bass',
  'Clav 1|Clav 2|Clav 3|Juno Clav|Comp Clav|Phase Clav|WahWah Clav1|WahWah Clav2',
  'St.SemiGrd 1|St.SemiGrd 2|St.SemiGrd 3|St.SemiGrd 4|Euro Piano 1|Euro Piano 2|Euro Piano 3|Euro Piano 4',
  'SA E.Grand 1|SA E.Grand 2|CP E.Grand 1|CP E.Grand 2|Comp Piano 1|Comp Piano 2|Comp Piano 3|Comp Piano 4',
  'SA Rhodes 1|SA Rhodes 2|Wurly|Dist Wurly|D-50 EPiano1|D-50 EPiano2|FM EPiano 1|FM EPiano 2',
  "E.Organ 9|E.Organ 10|E.Organ 11|E.Organ 12|Br.BalladBee|Bookin' B|Rock Steady|Wide Theatre",
  'Synth Brass1|Synth Brass2|Synth Brass3|Synth Brass4|Beauty Vox|Syn Vox 1|Syn Vox 2|Angel Ooohz',
  'Sweep Pad|RD Prologue|RD Rand Pad|RD Aurora|RD Waltz|RD Strobe|Heaven|Like Dee',
  'Pulse Lead|Synth Lead 1|Synth Lead 2|GR Lead|20 Years ago|SquareLead|Sawteeth|Pulse Key',
  'Vibe|Warm Vibes|AmbienceVibe|Dyna Marimba|Soft Marimba|Standard Set|Jazz Set|Brush Set',
].flatMap(list);
/** The first of the three rhythm sets. */
export const FIRST_SET = 125;

/** EFX types 0-40: [name, what Rate/Sens changes, what Depth/Level changes]. */
export const EFX = [
  ['Resonance', 'Sens', 'Level'], ['Overdrive', 'Drive', 'Amp type'], ['Distortion', 'Drive', 'Amp type'], ['Phaser', 'Rate', 'Depth'], ['Spectrum', 'Band', 'Level'], ['Enhancer', 'Sens', 'Mix'],
  ['Auto-Wah', 'Rate', 'Depth'], ['Rotary', 'Speed', 'Separation'], ['Compressor', 'Sustain time', 'Attack level'], ['Limiter', 'Release time', 'Threshold'], ['Hexa-Chorus', 'Rate', 'Depth'],
  ['Tremolo-Chorus', 'Tremolo rate', 'Balance'], ['Space-D', 'Rate', 'Depth'], ['Stereo-Chorus', 'Rate', 'Depth'], ['Stereo-Flanger', 'Rate', 'Depth'], ['Step-Flanger', 'Step rate', 'Depth'],
  ['Stereo-Delay', 'Delay time', 'Feedback'], ['Modulation-Delay', 'Rate', 'Depth'], ['Triple-Tap-Delay', 'Delay time', 'Feedback'], ['Quadruple-Tap-Delay', 'Delay time', 'Feedback'], ['Time-Control-Delay', 'Delay time', 'Feedback'],
  ['2Voice-Pitch-Shifter', 'Fine pitch A', 'Fine pitch B'], ['Fbk-Pitch-Shifter', 'Coarse pitch', 'Feedback'], ['Reverb', 'Reverb time', 'Effect balance'], ['Gate-Reverb', 'Reverb time', 'High gain'],
  ['Overdrive→Chorus', 'Chorus rate', 'Chorus depth'], ['Overdrive→Flanger', 'Flanger rate', 'Flanger depth'], ['Overdrive→Delay', 'Drive', 'Delay time'],
  ['Distortion→Chorus', 'Chorus rate', 'Chorus depth'], ['Distortion→Flanger', 'Flanger rate', 'Flanger depth'], ['Distortion→Delay', 'Drive', 'Delay time'],
  ['Enhancer→Chorus', 'Chorus rate', 'Chorus depth'], ['Enhancer→Flanger', 'Flanger rate', 'Flanger depth'], ['Enhancer→Delay', 'Delay time', 'Feedback'],
  ['Chorus→Delay', 'Chorus rate', 'Chorus depth'], ['Flanger→Delay', 'Flanger rate', 'Flanger depth'], ['Chorus→Flanger', 'Chorus rate', 'Chorus depth'],
  ['Chorus/Delay', 'Chorus rate', 'Chorus depth'], ['Flanger/Delay', 'Flanger rate', 'Flanger depth'], ['Chorus/Flanger', 'Chorus rate', 'Chorus depth'], ['Bypass', 'Rate', 'Depth'],
];
export const REVERBS = list('Room 1|Room 2|Stage 1|Stage 2|Hall 1|Hall 2|Delay|Pan delay');
export const DAMP = [...list('200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000').map((s) => `${s} Hz`), 'Bypass'];
/** What a pedal at the FC 1 and FC 2 jacks does. */
export const PEDALS = list('Modulation (CC 1)|Volume (CC 7)|Pan (CC 10)|Expression (CC 11)|Hold 1 (CC 64)|Sostenuto (CC 66)|Soft (CC 67)|Reverb (CC 91)|Chorus (CC 93)|EFX rate / sens|EFX depth / level|EFX level');
/** The Head Library category of a tone (0-127): from this tone on. */
const KINDS = [[0, 'ac-piano'], [16, 'el-piano'], [24, 'organ'], [32, 'strings'], [40, 'soft-pad'], [48, 'bass'], [53, 'synth-bass'], [56, 'keyboards'], [64, 'ac-piano'], [72, 'el-piano'], [76, 'ac-piano'], [80, 'el-piano'], [88, 'organ'], [96, 'synth-brass'], [100, 'vox'], [104, 'soft-pad'], [111, 'el-piano'], [112, 'hard-lead'], [119, 'other-synth'], [120, 'mallet']];
export const kindOf = (n) => KINDS.filter(([from]) => from <= n).at(-1)[1];
