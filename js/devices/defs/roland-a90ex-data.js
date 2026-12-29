// Roland A-90EX: the patches of its voice board VE-RD1, from the owner's manual (p. 46). docs/devices/roland-a90ex.md
const list = (s) => s.split('|');
/** Patches 1-128. */
export const PATCHES = [
  'St.Concert 1|St.Concert 2|St.Concert 3|St.Concert 4|St.Concert 5|St.Concert 6|St.Concert 7|St.Concert 8|St.Concertff|St.SemiGrd 1|St.SemiGrd 2|St.SemiGrd 3|St.SemiGrd 4|Euro Piano 1|Euro Piano 2|Euro Piano 3',
  'Euro Piano 4|Full Grand 1|Full Grand 2|Full Grand 3|Full Grand 4|Full Grand 5|Full Grand 6|Semi Grand 1|Semi Grand 2|Semi Grand 3|Semi Grand 4|Semi Grand 5|Semi Grand 6|JV80 Piano 1|JV80 Piano 2|JV80 Piano 3',
  'SA E.Grand 1|SA E.Grand 2|CP E.Grand|SA Rhodes 1|SA Rhodes 2|Suitcase|STAGE Rhodes|Mr.Suitcase|Rhodes p|Rhodes m|Rhodes f|DynoRhodes 1|DynoRhodes 2|Wurly|Wurly p|Wurly mf',
  'Wurly f|D-50 EPiano1|D-50 EPiano2|D-50 Stack|Like Dee|FM EPiano 1|FM EPiano 2|FM EP 3_1|FM EP 3_2|FM EP 3_3|FM EP 3_4|B-3 Organ 1|B-3 Organ 2|B-3 Organ 3|B-3 Organ 4|60s Organ 1',
  '60s Organ 2|Sqr Organ|Vibe|Warm Vibes|AmbienceVibe|Dyna Marimba|Clav 1|Clav 2|Clav 3|Juno Clav|Poly Synth|Pulse Key 1|Pulse Key 2|Square Key|St.Strings|Warm Strings',
  'Slow Strings|Strings|OB Thick Pad|OB Soft Pad|Soft Pad|Pulse Pad|SynStrings 1|SynStrings 2|SynStrings 3|After Rave|JP-8Haunting|Synth Brass1|Synth Brass2|Synth Brass3|Synth Brass4|Dawn 2 Dusk',
  'Square Pad|EPno Pad|7th Sand|Sweep Pad|A90 Prologue|A90 Rand Pad|LFO Strings|A-90 Aurora|A-90 Waltz|A-90 Strobe|Fooled Again|Beauty Vox|Syn Vox 1|Syn Vox 2|Angel Ooohz|Heaven',
  'Sawteeth|Pulse Lead|Synth Lead 1|Synth Lead 2|GR Lead|20 Years ago|SquareLead|Finger Bass1|Finger Bass2|Pick Bass|Ac.Bass|Wonder Bass|Super JX Bs|Synth Bass|Rubber Bass|Pedal Bass',
].flatMap(list);
/** The Head Library category of a patch, by the first patch of each run. */
const KINDS = [[0, 'ac-piano'], [32, 'el-piano'], [59, 'organ'], [66, 'mallet'], [70, 'keyboards'], [74, 'other-synth'], [78, 'strings'], [82, 'soft-pad'], [91, 'synth-brass'], [95, 'soft-pad'], [107, 'vox'], [111, 'soft-pad'], [112, 'hard-lead'], [119, 'bass'], [124, 'synth-bass'], [127, 'bass']];
export const kindOf = (n) => KINDS.filter(([from]) => from <= n).at(-1)[1];
export const REVERBS = list('Room 1|Room 2|Stage 1|Stage 2|Hall 1|Hall 2|Delay|Pan delay');
const HZ = list('200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000').map((s) => `${s} Hz`);
export const DAMP = [...HZ, 'Bypass'], MIDS = HZ;
/** The 16 controllers of a zone, in the order of the data: [name, true for a switch]. */
export const CONTROLLERS = [['Breath slider'], ['Aftertouch slider'], ['Expression slider'], ['Portamento time slider'], ['FC 1 pedal'], ['FC 2 pedal'], ['FS 1 pedal', true], ['FS 2 pedal', true], ['Mono switch', true], ['Portamento switch', true], ['Aftertouch'], ['Wheel 1'], ['Wheel 2'], ['Bend lever'], ['Modulation lever'], ['Breath controller']];
