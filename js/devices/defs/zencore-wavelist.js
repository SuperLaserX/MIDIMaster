// The engine's sampled waves as a list to search: a category for each by its name (rules of ours), stereo waves with
// their other half. Used by the wave browser of the ZEN-Core tone page (zencore-panel.js).

import { WAVES } from './zencore-waves.js';
import { WAVES as ALL_WAVES } from './zencore-waves-more.js';

const RULES = [ // [category, names]; the first that fits
  ['Drums', /kick|kck|\bBD\b|concertbd|snr|snare|\bSD\b|ambientsn|\bCHH|\bPHH|\bOHH|ClHH|OpHH|PdHH|Cl&Op|tom\b|clop|cym|splash|china|rd edge|626 cup|hihat|classichse|lo-bit stk|rvb s\d|rock roll|s13|metalbt|\bride|crash|rimshot|\brim\b|stick|clap|syn drum|flm\b|cstk|brush|\bRVB K|hihat|909 sn|808 nz/i],
  ['Percussion', /cowbell|wood ?block|claves|bongo|conga|cnga|\bcga\b|timbal|cabasa|maracas|guiro|quijada|tamb|tabla|udu|cuica|timpani|triangle [12]|vibraslap|agogo|castanet|shaker|whistle|taiko|chime|anklung|gamelan|finger bell|surdo|caxixi|finsnap|finger snap|cngp|log drum|wood crak|pizzagogo|opentriangle/i],
  ['Hits and noises', /noise|\bnz\b|\bnz ?\d|thunder|stream|\bphone|\.phone|door|monsoon|^sea$|river|dog|gallop|^car |engine|laser|siren|helicopter|airplane|voyage|scream|footstep|ahh m|hah f|c'mon|swish|hi q|rattle|metal attack|strike pole|scrape|rad hose|car pass|gun|train|laugh|\bhit\b|phillhit|scratch|zap|\byeah|wind$|sea waves|particles|beep|click|metro|vinyl|synthfx|\batk\b|\brev |loop|spectrum|wind chime|dentist|harm\b.*nz|applause|bird|heart|punch|bubble|fireflies|chatter|pipechatter|^(one|two|three|four|pi|japanese \d)$/i],
  ['E.Piano', /\bEP\b|\bEP\d|E\.?P(ia)?no|E\.Piano|Wurly|\bEP |SA EP|MK-80/i],
  ['Clav, harpsi', /clav|harpsi/i],
  ['Organ', /org|B3 |accord|musette|harmonica|g-harp/i],
  ['Piano', /piano|\bP1|stgrand|grand|pno|MKS-20/i],
  ['Bass', /bass(?!oon)|\bbs\b|bs\d|\.EB|jzbass|upright|fretless|slap/i],
  ['Guitar', /gtr|guitar|sitar|santur|koto|harp|banjo|shami|mandolin|bouzouki|dulcimer|yangqin|soft nylon|powerchord|overdrive|distortion|mute dist|fstpick|muters|\bgt\b|pluck/i],
  ['Mallet, bell', /bell|marimba|vib(raphone|wave)|xylo|glock|steel drum|celesta|kalimba|mallet|music box|crystal|icy/i],
  ['Voice', /vox|voice|choir|chr |ahs|oohs?|doo|gospel|hum |formant|dipth|jz ?voice/i],
  ['Brass', /brass|brs|flugel|trumpet|\btp\b|tpt|trombone|\btb\b|horn|french|tuba|harmonmute/i],
  ['Wind', /flute|sax|clarinet|oboe|bassoon|recorder|piccolo|bagpipe|shaku|pan ?pipe|reed|ocarina|shannai|blow|tenorbreathy/i],
  ['Strings', /str(ings?|\.| )|violin|viola|cello|pizz|orch|orcunis|dolce|c\.bs/i],
  ['Pad', /pad|heaven|fanta|atmos|sweep|jupiter|stack|chrd|air /i],
  ['Synth', /./],
];
export const WAVE_CATEGORIES = [...RULES.map(([c]) => c)].sort((a, b) => ORDER(a) - ORDER(b));
function ORDER(c) { return ['Piano', 'E.Piano', 'Clav, harpsi', 'Organ', 'Mallet, bell', 'Guitar', 'Bass', 'Strings', 'Brass', 'Wind', 'Voice', 'Synth', 'Pad', 'Hits and noises', 'Drums', 'Percussion'].indexOf(c); }

/** The name of a stereo wave's other half, or null: "StGrand pA L" and "StGrand pA R", "R8 K2 BL" and "BR". */
const other = (name, side) => (new RegExp(`${side}$`).test(name) ? name.slice(0, -1) + (side === 'L' ? 'R' : 'L') : null);
const lists = new Map();
/** [{ id (wave group), n (number), name, category, right: n | null (its right half), left: n | null }] in the engine's order. ids: the wave groups. */
export function waveList(ids = Object.keys(WAVES).map(Number)) {
  if (lists.has(String(ids))) return lists.get(String(ids));
  const all = [];
  lists.set(String(ids), all);
  for (const id of ids) {
    const names = ALL_WAVES[id];
    const at = new Map(names.map((x, i) => [x, i + 1]));
    names.forEach((name, i) => {
      if (!name || /^Dummy/i.test(name)) return;
      const half = (side) => { const o = other(name, side); return o && at.has(o) ? at.get(o) : null; };
      all.push({ id, n: i + 1, name, category: RULES.find(([, re]) => re.test(name))[0], right: half('L'), left: half('R') });
    });
  }
  return all;
}
/** The waves that fit: every word of the search in the name (or its number); pairs: a stereo wave's right half is left out. */
export function findWaves({ q = '', category = '', pairs = false } = {}, ids = undefined) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return waveList(ids).filter((w) => (!category || w.category === category) && !(pairs && w.left) && words.every((x) => w.name.toLowerCase().includes(x) || String(w.n) === x));
}
