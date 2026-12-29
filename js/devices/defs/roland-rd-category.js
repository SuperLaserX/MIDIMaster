// The Head Library category (core/mainlib/categories.js) of a tone of the Roland RD stage pianos.
// The RD-800 and RD-2000 sort their tones into fine groups: one category each. The RD-300NX and RD-700NX have the same tones in the same order
// behind fewer buttons: NX_RUNS holds the tones where the group of the RD-800 changes. The units before them have nine buttons with other tones: there the
// name of the tone decides inside its button. GM2 tones go by their program number.

const FINE = Object.entries({
  'ac-piano': 'Concert piano|Studio piano|Honky-tonk|SA piano|Synth piano|Piano|Concert|Studio|Brilliant', 'el-piano': 'Tine E.Piano|Reed E.Piano|Electric grand|SA E.Piano|FM E.Piano|Modern E.Piano|E.Piano|E.Piano 1|E.Piano 2|E.Piano 3',
  keyboards: 'Clav|Harpsichord|Celesta', bell: 'Bell', mallet: 'Mallet', organ: 'Electric organ|Pipe organ|Organ', accordion: 'Accordion', harmonica: 'Harmonica', strings: 'Strings|Ensemble strings|Solo strings', orchestra: 'Orchestral',
  'soft-pad': 'Synth pad / strings|Pad', 'bright-pad': 'Synth bell pad', vox: 'Vox choir|Scat|Choir / scat', bass: 'Acoustic bass|Electric bass', 'synth-bass': 'Synth bass', 'ac-guitar': 'Acoustic guitar', 'el-guitar': 'Electric guitar', 'dist-guitar': 'Distorted guitar',
  plucked: 'Stroke|Plucked stroke', 'ac-brass': 'Brass|Ensemble brass|Solo brass', wind: 'Woodwinds', flute: 'Flute|Recorder', sax: 'Sax', 'hard-lead': 'Synth lead', 'synth-brass': 'Synth brass', 'other-synth': 'Synth poly key|Synth', 'synth-fx': 'Synth FX', 'techno-synth': 'Synth seq pad',
  pulsating: 'Pulsating', 'beat-groove': 'Beat groove', 'hit-stab': 'Hit', 'sound-fx': 'Sound FX', percussion: 'Percussion', drums: 'Drums|Rhythm sets',
}).flatMap(([id, l]) => l.split('|').map((label) => [label, id]));
const BY_GROUP = new Map(FINE);

/** GM2 programs 1-128: [first program - 1, category]. */
const GM = [[0, 'ac-piano'], [2, 'el-piano'], [3, 'ac-piano'], [4, 'el-piano'], [6, 'keyboards'], [9, 'bell'], [11, 'mallet'], [14, 'bell'], [15, 'plucked'], [16, 'organ'], [21, 'accordion'], [22, 'harmonica'], [23, 'accordion'], [24, 'ac-guitar'], [26, 'el-guitar'], [29, 'dist-guitar'], [31, 'el-guitar'],
  [32, 'bass'], [38, 'synth-bass'], [40, 'strings'], [46, 'plucked'], [47, 'percussion'], [48, 'strings'], [52, 'vox'], [55, 'hit-stab'], [56, 'ac-brass'], [62, 'synth-brass'], [64, 'sax'], [68, 'wind'], [72, 'flute'], [80, 'hard-lead'], [88, 'soft-pad'], [96, 'synth-fx'], [104, 'plucked'], [108, 'ethnic'], [112, 'bell'], [113, 'percussion'], [120, 'sound-fx']];
const gm = (program) => GM.filter(([from]) => from <= program).at(-1)[1];

/** RD-300NX and RD-700NX: from this tone on. */
const NX_RUNS = {
  'Clav 2': 'keyboards', 'Vibraphone 2': 'mallet', 'Music Box 2': 'bell', 'Steel Drums2': 'mallet', 'FM Sparkles': 'bell', 'Toy Box': 'mallet', 'Dreambell': 'bell', 'Sine Mallet': 'mallet',
  'TubularBell2': 'bell', 'GX Strings': 'strings', 'Orc.Unison 1': 'orchestra', 'TapeStrings1': 'strings', 'Cheezy Movie': 'hit-stab', 'CalmChoirPad': 'soft-pad', 'Air Key 1': 'bright-pad', 'Oct Heaven': 'soft-pad',
  'Stacc Heaven': 'bright-pad', 'Sitar Pad': 'plucked', 'VintageStr 1': 'soft-pad', 'Heaven Key': 'other-synth', 'Heaven Pad 1': 'soft-pad', 'PanninFormnt': 'pulsating', 'Strobe Pad': 'soft-pad', 'StrobeBell 1': 'pulsating',
  'Shimmer Pad': 'synth-fx', 'BUBBLE 2': 'soft-pad', 'PWM Pad 1': 'other-synth', 'PWM Pad 2': 'soft-pad', 'Sine Magic': 'pulsating', 'AccordionIt2': 'accordion', 'Harmonica 2': 'harmonica', 'Ana Organ 1': 'organ',
  'Nylon Gtr 3': 'ac-guitar', 'Clean Gtr 1': 'el-guitar', 'OverdriveGt2': 'dist-guitar', 'Ukulele 2': 'ac-guitar', 'Pedal Steel2': 'el-guitar', 'Sitar 3': 'plucked', 'Acoustic Bs2': 'bass', 'MG Bass 1': 'synth-bass',
  'Dreaming Box': 'bright-pad', 'Brass 3': 'ac-brass', '80s Brass 1': 'synth-brass', 'Trumpet 2': 'ac-brass', 'Soprano Sax2': 'sax', 'Bassoon 2': 'wind', 'Flute 2': 'flute', 'Dream Trance': 'other-synth',
  'Juno SQR': 'hard-lead', 'Vintage Key': 'other-synth', 'Saw Lead 1': 'hard-lead', 'CosmicDrops2': 'synth-fx', 'Spooky Lead': 'hard-lead', 'Analog Seq': 'techno-synth', 'Pipe Key': 'other-synth', 'Enigmatic': 'synth-fx',
  'Ramp Lead 1': 'hard-lead', 'Mod Chord': 'hit-stab', 'Juno-D Maj7': 'techno-synth', 'Electrostar': 'synth-fx', 'Dance Saws1': 'hard-lead', 'Melodic Drum': 'techno-synth', 'Alpha Said': 'synth-fx', 'Shroomy': 'other-synth',
  'Detune Seq': 'techno-synth', 'LoFi Piano': 'ac-piano', 'FX Ramp': 'synth-fx', 'Scratch 2': 'sound-fx', 'AnalogDays 1': 'other-synth', 'Dance Saws 2': 'hard-lead', 'Sync Key': 'other-synth', 'Pulsatron': 'pulsating',
  'Compusonic 1': 'beat-groove', 'Ride Cymbal': 'percussion',
};

/** The buttons of the RD-700, RD-700SX, RD-700GX, RD-300SX and RD-300GX: the first rule that fits the name, else the last entry. */
const KEYS = [[/clav|d6 |funky d|hps|harpsi|celesta/i, 'keyboards'], [/bell(?!e)|chime|music ?box|dreaming box|morning/i, 'bell'], [/vib(es|e$|ra(tion|phone))|marimba|mlt|ambiencevibe/i, 'mallet']];
const PADS = [/pad\b|jppad|velcropad/i, 'soft-pad'];
const RULES = {
  'E.Piano': [...KEYS, 'el-piano'],
  'Clav / mallet': [...KEYS, 'mallet'],
  Strings: [[/orch/i, 'orchestra'], 'strings'],
  'Strings / pad': [PADS, [/orch/i, 'orchestra'], [/str|sect|staccato|pizz/i, 'strings'], 'soft-pad'],
  'Guitar / bass': [[/harp$|sitar/i, 'plucked'], [/dist|blusey|drive|punker|feed me|searing/i, 'dist-guitar'], [/12str|nylon|steel gtr|solo steel/i, 'ac-guitar'], [/ac\.?bass|acoustic ?bass|upright|finger|fretless|fretnot|pick bass|slap bass|chorus bass|all round|ridecym/i, 'bass'], [/bass|base!|\bbs\b|rnbs|punch mg|mono/i, 'synth-bass'], 'el-guitar'],
  'Brass / winds': [[/sax|honker/i, 'sax'], [/flute|pan pipes/i, 'flute'], [/oboe|winds|wood/i, 'wind'], [/syn|saw|poly|ob brass|jp|jump|triumph/i, 'synth-brass'], 'ac-brass'],
  'Voice / synth': [[/lead|sync$|sh-2000/i, 'hard-lead'], [/vox bass/i, 'synth-bass'], [/scat|choir|vox|chr$|doo|ooh|aah|angel|morning star/i, 'vox'], [/bell/i, 'bell'], 'other-synth'],
};
const RULE_AT = new Map(Object.entries(RULES).map(([label, l]) => [label.toLowerCase(), l]));
const byRule = (rules, name) => { for (const r of rules) { if (typeof r === 'string') return r; if (r[0].test(name)) return r[1]; } return 'none'; };

/** groups: [[label, [[tone, "number name"], ...]], ...]; a tone is bank and program (MSB * 16384 + LSB * 128 + program; with gm2 false without an MSB).
 *  Returns tone -> category; a tone outside the lists, or of a board whose names are not known, is 'none': the name of the setup decides. */
export function rdCategories(groups, { gm2 = true, runs = false } = {}) {
  const at = new Map();
  for (const [label, list] of groups) {
    const rules = RULE_AT.get(label.toLowerCase());
    let now = BY_GROUP.get(label) ?? (/rhythm sets/i.test(label) ? 'drums' : /V-Piano|German Concert|Upright/.test(label) ? 'ac-piano' : 'none');
    for (const [tone, text] of list) {
      const name = text.replace(/^\S+ /, '');
      if (gm2 && tone >> 14 === 121) at.set(tone, gm(tone & 127));
      else if (/^GM2 |GM2$/.test(label)) at.set(tone, 'drums'); // the rhythm sets of a button with both
      else { if (runs) now = NX_RUNS[name] ?? now; at.set(tone, !runs && rules ? byRule(rules, name) : now); }
    }
  }
  return (tone) => at.get(tone) ?? 'none';
}
