// Moog One: the settings of a synth, with their names in a preset file and their NRPN numbers. From Moog's public documents (MIDI
// Learn Addendum, manual) and its preset files; the program of the unit is encrypted and was not read. Notes: docs/devices/moog-one.md.

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const SYNTHS = 3, NRPN_STEP = 3840, MAX = 16383;

// ------------------------------------------------------------------ knobs: [lowest, highest, steps, place 0..1 of a value, value of a place]
const line = (lo, hi, steps = 1000) => [lo, hi, steps, (v) => (v - lo) / (hi - lo), (x) => lo + (hi - lo) * x];
const PITCH = [15.486900329589844, 135.0760040283203]; // note numbers of 20 Hz and 20 kHz
export const KNOBS = {
  part: line(0, 1), both: line(-1, 1), semi: line(-7, 7, 1400), beat: line(-7, 7, 1400), cutoff: line(PITCH[0], PITCH[1]), width: line(0.005, 0.995, 990), reset: line(0.006, 0.4), pan: line(0, 1, 200),
  track: line(0, 2, 200), keys: line(-2, 2, 400), bend: line(-24, 24, 192), wheel: line(-24, 24, 192), tempo: line(20, 280, 2600), glide: [0.001, 10, 1000, (v) => (Math.log10(v) + 3) / 4, (x) => 10 ** (4 * x - 3)], noise: [0.001, 10, 1000, (v) => (Math.log10(v) + 3) / 4, (x) => 10 ** (4 * x - 3)],
  scale: line(-1, 1, 200), cents: line(0, 0.5, 100), detune: line(0, 2), smooth: line(0, 4), wait: [0, 10, 1000, (v) => Math.sqrt(v / 10), (x) => 10 * x * x], place: line(0, 1), amount: line(-1, 1),
};
export const placeOf = (kind, v) => clamp(KNOBS[kind][3](Math.max(v, kind === 'glide' || kind === 'noise' ? 0.001 : -1e9)), 0, 1), valueOf = (kind, x) => KNOBS[kind][4](clamp(x, 0, 1));

// ------------------------------------------------------------------ note divisions and times
export const DIVISIONS = ['64', '32', '16', '8', '4', '2', '1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64'];
const LENGTH = [64, 32, 16, 8, 4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 1 / 32, 1 / 64], LAST = 12;
/** The division of a place 0..1: the bounds of the NRPN table (0-1365 is the first, 16383 alone the last). */
export const divisionAt = (x) => Math.floor(LAST * clamp(x, 0, 1) + 1e-4);
/** Seconds of a length in whole notes (index as the LFOs have it, the longest first). */
export const noteSeconds = (i, tempo) => (LENGTH[clamp(i, 0, LAST)] * 240) / tempo;
/** Seconds of an envelope knob that is not synced: 0.2 ms at the left end, 10 s at the right end (every pair in Moog's files). */
export const envSeconds = (x) => (x < 0.01 ? Math.max(0.0002, 0.11 * x) : 10 ** (4 * x - 3));
export const envPlace = (s) => (s < 0.0011 ? clamp(s / 0.11, 0.00182406, 1) : clamp((Math.log10(s) + 3) / 4, 0, 1));
export const envDivision = (x) => LAST - divisionAt(x); // an envelope counts from the shortest
export const lfoHz = (x) => 0.01 + 9.99 * x;
export const RATES = { slow: 0.1, low: 1, mid: 10, high: 100 }, TIMING = { s: 1, d: 2 / 3, t: 3 / 2 };

// ------------------------------------------------------------------ lists: [value in the file, text]; in the order of the NRPN table
export const LISTS = {
  octave: [[-2, "32'"], [-1, "16'"], [0, "8'"], [1, "4'"], [2, "2'"]], wave: [['v', 'Triangle'], ['F', 'Sawtooth']], ring: [[false, '1 and 2'], [true, '2 and 3']], fm: [['1,2', '1 to 2'], ['1,3', '1 to 3'], ['3,1', '3 to 1']],
  colour: [['wr', 'Red and white'], ['rp', 'Red and purple'], ['wp', 'White and purple']], svf: [['lp', 'Low pass'], ['hp', 'High pass'], ['bp', 'Band pass'], ['notch', 'Notch']], ladder: [[false, 'Low pass'], [true, 'High pass']],
  slope: [[1, '6 dB'], [2, '12 dB'], [3, '18 dB'], [4, '24 dB']], route: [[true, 'Series'], [false, 'Parallel']], order: [[false, 'Series'], [true, 'Parallel']], source: [[1, 'Oscillator 1'], [2, 'Oscillator 2'], [3, 'Oscillator 3']], lfo: [['tri', 'Triangle to sine'], ['pulse', 'Pulse'], ['saw', 'Sawtooth to ramp'], ['s-h', 'Sample & hold to noise']],
  rate: [['slow', 'Slow, to 1 Hz'], ['low', 'Low, to 10 Hz'], ['mid', 'Medium, to 100 Hz'], ['high', 'High, to 1000 Hz']], timing: [['s', 'Straight'], ['d', 'Dotted'], ['t', 'Triplet']], glide: [['lcr', 'Linear, constant rate'], ['lct', 'Linear, constant time'], ['exp', 'Exponential']],
  repeats: [[0, 'No end'], ...range(32, 1).map((n) => [n, String(n)])], voices: [[-1, 'All that are free'], ...range(15, 2).map((n) => [n, String(n)])], count: range(16, 1).map((n) => [n, String(n)]), steal: [['off', 'No stealing'], ['lru', 'Oldest note'], ['quiet', 'Quietest note']], priority: [['last', 'Last'], ['low', 'Low'], ['loud', 'Loudest'], ['soft', 'Softest']],
  category: ['', 'ARPEGGIO', 'ATMOSPHERIC', 'BASS', 'BRASS', 'CHORD', 'CINEMATIC', 'CLASSIC', 'EVOLVING', 'KEYS', 'LEADS', 'LUSH', 'MODERN', 'MONO', 'ORGAN', 'PAD', 'PERCUSSION', 'PLUCKED', 'SEQUENCE', 'STRINGS', 'WINDS'].map((s) => [s, s || 'None']),
  mood: ['', 'AGGRESSIVE', 'ATMOSPHERIC', 'BLISSFUL', 'BRIGHT', 'CALM', 'CHILL', 'COLD', 'COMPLEX', 'COSMIC', 'DARK', 'DREAMY', 'EERIE', 'ENERGETIC', 'FUNKY', 'HAPPY', 'HARSH', 'HEAVY', 'HOPEFUL', 'INTENSE', 'LIGHT', 'MELANCHOLY', 'MELLOW', 'MYSTERIOUS', 'NOSTALGIC', 'PLAYFUL', 'SAD', 'SMOOTH', 'SOMBER', 'STOKED', 'SUSPENSEFUL'].map((s) => [s, s || 'None']),
};

// ------------------------------------------------------------------ the rows: [key, kind, name in the file, NRPN number of synth 1, group, label, start, more]
// kind: a knob of KNOBS, 'b' (off or on), 'l:list'. A name without a slash in front belongs to a synth (/p/part/t/N/).
// more: nrpnSync = the number that counts while the synced times are in use
const rows = [];
const add = (key, kind, path, nrpn, group, label, start, more = {}) => rows.push({ key, kind: kind.split(':')[0], list: kind.split(':')[1] ?? null, path, nrpn, group, label, start, common: path[0] === '/', ...more });
for (const n of [1, 2, 3]) {
  const g = `Oscillator ${n}`, o = `osc${n}`, b = 100 + 50 * n, p = `p/o${n}/`;
  add(`${o}Octave`, 'l:octave', `${p}oct`, b + 2, g, 'Octave', 0);
  add(`${o}Pitch`, 'semi', `${p}po`, b + 1, g, 'Frequency', 0);
  add(`${o}Beat`, 'beat', `${p}fo`, b + 6, g, 'Beat frequency', 0);
  add(`${o}Wave`, 'l:wave', `${p}m`, b, g, 'Wave', 'F');
  add(`${o}Angle`, 'part', `${p}d`, b + 7, g, 'Triangle: wave angle', 0.5, { help: 'Left: sawtooth, centre: triangle, right: ramp' });
  add(`${o}Reset`, 'reset', `${p}tr`, b + 8, g, 'Sawtooth: wave angle', 0.006, { help: 'The reset time of the sawtooth: to the right the sound becomes darker' });
  add(`${o}Width`, 'width', `p/p${n}/d`, 250 + 50 * n, g, 'Pulse width', 0.5);
  add(`${o}Mix`, 'part', `p/mix/o${n}/plsbal`, 896 + 4 * n, g, 'Mix', 0, { help: 'Left: triangle or sawtooth only, right: pulse only' });
  if (n > 1) add(`${o}Sync`, 'b', `${p}sync1`, 117 + 50 * n, g, 'Hard sync to oscillator 1', false);
  add(`${o}Track`, 'track', `${p}pt`, null, g, 'Pitch tracking', 1);
  add(`${o}KeyReset`, 'b', `${p}krst`, null, g, 'Note-on reset', false);
  add(`${o}BendUp`, 'bend', `${p}pbup`, null, g, 'Bend up offset', 0);
  add(`${o}BendDown`, 'bend', `${p}pbdn`, null, g, 'Bend down offset', 0);
}
add('pitchLfo', 'part', 'p/m/l1_p', 850, 'Pitch and FM', 'LFO 1 to pitch', 0);
add('pitchEg', 'both', 'p/m/e3_p', 851, 'Pitch and FM', 'Modulation envelope to pitch', 0);
add('ringSource', 'l:ring', 'p/ringsrc3', 52, 'Pitch and FM', 'Ring modulator sources', false);
add('fmAmount', 'part', 'p/fm/amt', 66, 'Pitch and FM', 'FM amount', 0);
add('fmRoute', 'l:fm', 'p/fm/route', 65, 'Pitch and FM', 'FM route', '3,1');
add('angleLfo', 'part', 'p/m/l3_od', 852, 'Pitch and FM', 'LFO 3 to wave angle', 0);
add('widthLfo', 'part', 'p/m/l3_pd', 853, 'Pitch and FM', 'LFO 3 to pulse width', 0);
add('noiseAttack', 'noise', 'p/noise/a', 802, 'Noise', 'Attack', 0.001);
add('noiseRelease', 'noise', 'p/noise/r', 805, 'Noise', 'Release', 0.001);
add('noiseSustain', 'b', 'p/noise/s', 804, 'Noise', 'Sustain', true);
add('noiseMix', 'part', 'p/noise/mix', 801, 'Noise', 'Colour mix', 1);
add('noiseColour', 'l:colour', 'p/noise/mode', 800, 'Noise', 'Colours', 'wr');
[['o1', 'Oscillator 1', 901], ['o2', 'Oscillator 2', 905], ['o3', 'Oscillator 3', 909], ['rm', 'Ring modulator', 912], ['n', 'Noise', 915]].forEach(([k, name, at], i) => {
  add(`mix_${k}`, 'part', `p/mix/${k}/g`, at, 'Mixer', 'Level', i ? 0 : 0.8, { line: name });
  add(`mix_${k}_svf`, 'b', `p/mix/${k}/fa`, at + 1, 'Mixer', 'To SVF', i < 3, { line: name });
  add(`mix_${k}_ladder`, 'b', `p/mix/${k}/fb`, at + 2, 'Mixer', 'To ladder', i < 3, { line: name });
});
add('svfCutoff', 'cutoff', 'p/fa/p', 950, 'State variable filter', 'Cutoff', PITCH[1]);
add('svfResonance', 'part', 'p/fa/r', 952, 'State variable filter', 'Resonance', 0);
add('svfMode', 'l:svf', 'p/fa/1/lp', 958, 'State variable filter', 'Mode', 'lp');
add('svfEg', 'both', 'p/fa/eg_p', 954, 'State variable filter', 'Filter envelope amount', 0);
add('svfLfo', 'part', 'p/fa/lfo_p', 955, 'State variable filter', 'LFO 2 amount', 0);
add('svfFm', 'part', 'p/fa/fm/idx', 956, 'State variable filter', 'FM amount', 0);
add('svfFmSource', 'l:source', 'p/fa/fm/src', null, 'State variable filter', 'FM source', 3);
add('svfTrack', 'keys', 'p/fa/p_fp', null, 'State variable filter', 'Key track', 0);
add('svfOrder', 'l:order', 'p/fa/par', null, 'State variable filter', 'Its two halves', true);
add('ladderCutoff', 'cutoff', 'p/fb/p', 1150, 'Ladder filter', 'Cutoff', PITCH[1]);
add('ladderResonance', 'part', 'p/fb/r', 1152, 'Ladder filter', 'Resonance', 0);
add('ladderMode', 'l:ladder', 'p/fb/hp', 1158, 'Ladder filter', 'Mode', false);
add('ladderSlope', 'l:slope', 'p/fb/tap', 1159, 'Ladder filter', 'Slope', 4);
add('ladderEg', 'both', 'p/fb/eg_p', 1154, 'Ladder filter', 'Filter envelope amount', 0);
add('ladderLfo', 'part', 'p/fb/lfo_p', 1155, 'Ladder filter', 'LFO 2 amount', 0);
add('ladderFm', 'part', 'p/fb/fm/idx', 1156, 'Ladder filter', 'FM amount', 0);
add('ladderFmSource', 'l:source', 'p/fb/fm/src', null, 'Ladder filter', 'FM source', 3);
add('ladderTrack', 'keys', 'p/fb/p_fp', null, 'Ladder filter', 'Key track', 0);
add('filterRoute', 'l:route', 'p/fafb', 1102, 'Both filters', 'Route', false);
add('filterMix', 'part', 'p/fbal', 1103, 'Both filters', 'Mix', 0.5, { help: 'Left: state variable filter, right: ladder filter' });
export const ENVELOPES = [[1, 'Filter envelope', 'filterEg', 650], [2, 'Amplifier envelope', 'ampEg', 700], [3, 'Modulation envelope', 'modEg', 750]];
for (const [n, g, k, b] of ENVELOPES) {
  const p = `p/e${n}/`;
  add(`${k}Attack`, 'time', `${p}knobs/a`, b + 17, g, 'Attack', 0.00182406, { nrpnSync: b + 22, env: k });
  add(`${k}Decay`, 'time', `${p}knobs/d`, b + 19, g, 'Decay', 0.5, { nrpnSync: b + 24, env: k });
  add(`${k}Sustain`, 'part', `${p}s`, b + 2, g, 'Sustain', n === 3 ? 0 : 1);
  add(`${k}Release`, 'time', `${p}knobs/r`, b + 20, g, 'Release', 0.25, { nrpnSync: b + 25, env: k });
  add(`${k}Delay`, 'gate', `${p}knobs/delay`, null, g, 'Delay', 0, { env: k });
  add(`${k}Hold`, 'gate', `${p}knobs/h`, null, g, 'Hold', 0, { env: k });
  add(`${k}Sync`, 'b', `${p}sync`, b + 10, g, 'Sync', false);
  add(`${k}Loop`, 'b', `${p}loop`, b + 11, g, 'Loop', false);
  add(`${k}Latch`, 'b', `${p}latch`, b + 12, g, 'Latch', false);
  add(`${k}Multi`, 'b', `${p}multi-trig`, b + 9, g, 'Multi trigger', false);
  add(`${k}Restart`, 'b', `${p}rst`, null, g, 'Reset', false);
  add(`${k}Velocity`, 'both', `${p}velmod`, null, g, 'Velocity amount', 0);
  add(`${k}Scale`, 'scale', `${p}tscale`, null, g, 'Time scale', 0);
  for (const [x, label] of [['a', 'Attack curve'], ['d', 'Decay curve'], ['r', 'Release curve']]) add(`${k}Curve_${x}`, 'curve', `${p}${x}k`, null, g, label, 0);
}
add('level', 'part', 'p/g', 50, 'Amplifier', 'Level', 0.7);
add('pan', 'pan', 'p/pan', 51, 'Amplifier', 'Pan', 0.5);
add('spread', 'part', 'p/pan-spread', null, 'Amplifier', 'Spread', 0);
for (const n of [1, 2, 3, 4]) {
  const p = `p/l${n}/`, k = `lfo${n}`, g = `LFO ${n}`, b = 401 + 50 * n;
  add(`${k}Rate`, 'rate', `${p}knobs/f`, b + 12, g, 'Rate', 0.3, { nrpnSync: b + 13, lfo: k });
  add(`${k}Wave`, 'l:lfo', `${p}w`, b, g, 'Wave', 'tri');
  add(`${k}Range`, 'l:rate', `${p}r`, null, g, 'Range', 'low');
  add(`${k}Var`, 'vary', `${p}var`, null, g, 'Variation', 0);
  add(`${k}Sync`, 'b', `${p}sync`, null, g, 'Sync', false);
  add(`${k}Timing`, 'l:timing', `${p}tim`, null, g, 'Sync timing', 's');
  add(`${k}Bipolar`, 'b', `${p}pol`, null, g, 'Bipolar', true);
  add(`${k}Phase`, 'part', `${p}ph`, null, g, 'Start phase', 0);
  add(`${k}Repeats`, 'l:repeats', `${p}one_shot`, null, g, 'Repeats', 0);
  add(`${k}Delay`, 'gate', `${p}knobs/td`, null, g, 'Delay', 0, { env: k });
  add(`${k}FadeIn`, 'gate', `${p}knobs/tfin`, null, g, 'Fade in', 0, { env: k });
  add(`${k}FadeOut`, 'gate', `${p}knobs/tfout`, null, g, 'Fade out', 0, { env: k });
}
add('mono', 'b', 'a/mono', 1203, 'Voices', 'Mono', false);
add('unison', 'b', 'a/unison/en', 1209, 'Voices', 'Unison', false);
add('detune', 'detune', 'a/unison/knobs/detune', 1211, 'Voices', 'Detune', 0);
add('voices', 'l:voices', 'a/max-voices', null, 'Voices', 'Voices', -1);
add('unisonCount', 'l:count', 'a/unison/max-stack', null, 'Voices', 'Unison count', 8);
add('steal', 'l:steal', 'a/note-steal', null, 'Voices', 'Voice stealing', 'lru');
add('priority', 'l:priority', 'a/note-pri', null, 'Voices', 'Mono note priority', 'last');
add('variance', 'cents', 'a/rnd', null, 'Voices', 'Pitch variance', 0);
add('glide', 'b', 'p/pt/en', null, 'Glide and bend', 'Glide', false);
add('glideTime', 'glide', 'p/pt/t', null, 'Glide and bend', 'Glide time', 0.1);
add('glideType', 'l:glide', 'p/pt/mode', null, 'Glide and bend', 'Glide type', 'lcr');
add('glideLegato', 'b', 'p/pt/legato', null, 'Glide and bend', 'Glide on legato only', false);
add('transpose', 'l:transpose', 'p/po', null, 'Glide and bend', 'Transpose', 0);
add('bendUp', 'wheel', 'p/pbup', null, 'Glide and bend', 'Pitch bend up', 2);
add('bendDown', 'wheel', 'p/pbdn', null, 'Glide and bend', 'Pitch bend down', -2);
add('tempo', 'tempo', '/p/clk/rate', null, 'Preset', 'Tempo', 120);
add('category', 'l:category', '/meta/category', null, 'Preset', 'Category', '');
add('mood', 'l:mood', '/meta/mood', null, 'Preset', 'Mood', '');
LISTS.transpose = range(49, -24).map((n) => [n, n > 0 ? `+${n}` : String(n)]);
KNOBS.curve = line(-1, 1, 200); KNOBS.time = line(0, 1); KNOBS.gate = KNOBS.wait; KNOBS.rate = line(0, 1); KNOBS.vary = line(0, 1);

export const VARY = { tri: 'var_tri', pulse: 'var_pulse', saw: 'var_saw', 's-h': 'var_sh' };
export const NAME = 40;
// the data of a preset: 8 bytes a value, the settings of each synth one after the other, then those of all; the name; whether a synth is on;
// after HEAD bytes the packed file that the preset came from (nothing when it came from none)
const own = rows.filter((r) => !r.common), all = rows.filter((r) => r.common);
own.forEach((r, i) => { r.at = 8 * i; }); export const SYNTH = 8 * (own.length + 1), ON_AT = 8 * own.length; // a synth's last value: on or off
all.forEach((r, i) => { r.at = SYNTHS * SYNTH + 8 * i; });
export const NAME_AT = SYNTHS * SYNTH + 8 * all.length, HEAD = NAME_AT + NAME;
export const ROWS = rows, OWN = own, COMMON = all, ROW = Object.fromEntries(rows.map((r) => [r.key, r]));
