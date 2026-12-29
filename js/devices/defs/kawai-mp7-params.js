// Kawai MP7, MP7SE, MP11 and MP11SE: the settings of a setup as the unit keeps it (docs/devices/kawai-mp7.md). The four keep the same
// settings in blocks of the same order; the models differ in where a block starts, in the number of sections and in what a few bytes may hold.
import * as D from './kawai-mp7-data.js';

export const KINDS = {
  mp7: { name: 'MP7', id: 0x11, size: 0x3c0, int: 0x5e, step: 0xa4, ext: 0x2e0, extStep: 0x38, parts: ['MAIN', 'SUB1', 'SUB2', 'SUB3'], tag: [0x7f, 0x7f, 0x4d, 0x50, 0x37] },
  mp7se: { name: 'MP7SE', id: 0x13, se: true, size: 0x3d0, int: 0x50, step: 0xa0, ext: 0x2d0, extStep: 0x40, parts: ['MAIN', 'SUB1', 'SUB2', 'SUB3'], tag: [0x7f, 0x4d, 0x50, 0x37, 0x42] },
  mp11: { name: 'MP11', id: 0x12, size: 0x31c, int: 0x5e, step: 0xa4, ext: 0x23c, extStep: 0x38, parts: ['PIANO', 'E.PIANO', 'SUB'], tag: [0x7f, 0x4d, 0x50, 0x31, 0x31] },
  mp11se: { name: 'MP11SE', id: 0x14, se: true, size: 0x330, int: 0x50, step: 0xa0, ext: 0x230, extStep: 0x40, parts: ['PIANO', 'E.PIANO', 'SUB'], tag: [0x4d, 0x50, 0x31, 0x31, 0x42] },
};
for (const k of Object.values(KINDS)) k.seven = k.parts.length === 4;
export const ZONES = 4, NAME = 14; // MIDI OUT zones; letters of a setup's name
export const INT = (kind, p) => KINDS[kind].int + KINDS[kind].step * p, EXT = (kind, z) => KINDS[kind].ext + KINDS[kind].extStep * z;

const upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (...l) => l.map((n, i) => [i, n]), signed = (v) => (v > 0 ? `+${v}` : String(v));
const SW = { options: list('Off', 'On'), control: 'switch' }, LEVEL = { min: 0, max: 127 }, ZERO = { min: 0, max: 127, format: (v) => signed(v - 64) }, TEN = { min: 0, max: 10, format: (v) => (v ? String(v) : 'Off') }, GAIN = { min: 0, max: 20, format: (v) => `${signed(v - 10)} dB` };
const OFF = { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') }, PAN = { min: 0, max: 127, format: (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`) };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Key names as the display has them: the lowest A is A-1 on the MP7 and MP11, A0 on the SE models. */
export const keyName = (kind) => (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - (KINDS[kind].se ? 1 : 2)}`;
const USER = (n) => upTo(n).map((i) => `User ${i + 1}`);
export const TOUCH = ['Heavy +', 'Heavy', 'Normal', 'Light', 'Light +', 'Off', ...USER(5)], STRETCH = ['Off', 'Narrow 2', 'Narrow 1', 'Normal', 'Wide 1', 'Wide 2', 'Wide 3', 'Wide 4', 'Wide 5', ...USER(5)];
export const TEMPERAMENTS = ['Equal', 'Pure major', 'Pure minor', 'Pythagorean', 'Meantone', 'Werckmeister', 'Kirnberger', ...USER(2)], VOICINGS = ['Normal', 'Mellow 1', 'Mellow 2', 'Dynamic', 'Bright 1', 'Bright 2'];
export const REVERBS = ['Room', 'Lounge', 'Small hall', 'Concert hall', 'Live hall', 'Cathedral'], AMPS = ['Suitcase', 'M. stack', 'J. combo', 'F. bass', 'L. cabinet'];
const VEL = list('Off', 'Soft: below the value', 'Loud: above the value'), SOLO = list('Last note', 'Highest note', 'Lowest note'), HALF = ['Normal', 'High', 'Low', 'Middle to high', 'Middle to low'];

// ------------------------------------------------------------------ what a pedal, a wheel, a switch or a knob does
/** Targets of the internal sections. The second effect is the MAIN's (MP7) or the E.PIANO's (MP11). */
const targets = (kind) => list('Modulation', 'Pan', 'Expression', 'Damper', 'Sostenuto', 'Soft', 'Resonance', 'Cutoff', ...upTo(10).map((i) => `Effect setting ${i + 1}`), ...(KINDS[kind].seven ? upTo(10).map((i) => `Effect 2 setting ${i + 1}`) : []));
const SW_TARGETS = ['Octave layer', 'Rotary', 'Solo', 'Portamento', 'Bend lock', 'Modulation lock', 'Center pedal lock', 'Left pedal lock', 'Expression lock', 'Organ drawbars'];
const CC_NAMES = { 1: 'Modulation', 7: 'Volume', 10: 'Pan', 11: 'Expression', 64: 'Hold', 66: 'Sostenuto', 67: 'Soft', 71: 'Resonance', 72: 'Release', 73: 'Attack', 74: 'Cutoff' };
export const CCS = [...upTo(120).map((i) => [i, `CC ${i}${CC_NAMES[i] ? ` ${CC_NAMES[i]}` : ''}`]), [120, 'Aftertouch']];
const FX_KNOBS = (at, n) => [[at, `${n} category`], [at + 1, `${n} type`], ...upTo(10).map((i) => [at + 2 + i, `${n} setting ${i + 1}`])];
const AMP_KNOBS = [[0x1d, 'Amp type'], [0x1e, 'Amp level'], [0x1f, 'Amp drive'], [0x20, 'Amp EQ low'], [0x21, 'Amp EQ mid'], [0x22, 'Amp EQ high'], [0x9a, 'Amp mid frequency'], [0x95, 'Amp mic type'], [0x94, 'Amp mic position'], [0x96, 'Amp ambience']];
/** What a knob can turn, by the unit's own numbers (manuals, "Assignable Knob Parameters"). big: the section with the second effect and the amp. */
function knobTargets(kind, big) {
  const { seven, se } = KINDS[kind];
  return [[1, 'Reverb type'], [2, 'Reverb pre-delay'], [3, 'Reverb time'], [4, 'Reverb depth'], ...FX_KNOBS(5, 'Effect'), ...(big ? [...FX_KNOBS(0x11, 'Effect 2'), ...AMP_KNOBS] : []),
    [0x23, seven ? 'Master volume' : 'Volume'], [0x24, 'Pan'], [0x25, 'Cutoff'], [0x26, 'Resonance'], [0x27, 'DCA attack'], [0x28, 'DCA decay'], [0x29, 'DCA sustain'], [0x2a, 'DCA release'], [0x2b, 'DCF attack time'], [0x2c, 'DCF attack level'], [0x2d, 'DCF decay'], [0x2f, 'DCF sustain'], [0x2e, 'DCF release'], [0x30, 'DCF touch depth'], [0x31, 'DCA touch depth'],
    [0x32, 'Vibrato depth'], [0x33, 'Vibrato rate'], [0x34, 'Vibrato delay'], [0x35, 'Octave layer'], [0x36, 'Octave level'], [0x37, 'Octave range'], [0x38, 'Octave detune'], ...(seven ? [[0x39, 'Portamento'], [0x3a, 'Portamento time'], [0x3b, 'Portamento mode']] : [[0x87, 'Vocal'], [0x88, 'Bell'], [0x99, 'Air']]),
    [0x4b, 'Fine tune'], [0x4c, 'Stretch'], [0x4d, 'Temperament'], [0x4e, 'Temperament key'], ...(seven ? [] : [[0x4f, 'Key range'], [0x50, 'Split point']]), [0x52, 'Lowest key'], [0x51, 'Highest key'], ...(seven ? [[0x53, 'Velocity switch'], [0x54, 'Velocity switch value'], [0x56, se ? 'Trigger' : 'Touch mode']] : []),
    [0x55, 'Touch curve'], ...(se ? [[0x9c, 'Minimum touch'], [0x9b, 'Key volume']] : []), [0x57, 'Octave shift'], [0x58, 'Transpose'], [0x59, 'Key scaling'], [0x5a, 'Key scaling key'], [0x5b, 'Dynamics'], ...(seven ? [[0x5c, 'Solo'], [0x5d, 'Solo note']] : []),
    [0x5e, seven ? 'Damper pedal' : 'Right pedal'], [0x5f, seven ? 'Damper pedal does' : 'Right pedal does'], [0x60, 'Damper mode'], ...(seven ? [[0x61, 'Right pedal'], [0x62, 'Right pedal does']] : []), [0x63, 'Center pedal'], [0x64, 'Center pedal does'], [0x65, 'Left pedal'], [0x66, 'Left pedal does'], [0x67, 'Expression pedal'], [0x68, 'Expression pedal does'], ...(se ? [[0x9e, 'Foot switch'], [0x9f, 'Foot switch does']] : []),
    [0x83, 'Soft pedal depth'], [0x69, 'Pitch bend'], [0x6a, 'Bend range'], [0x6b, 'Modulation wheel'], [0x6c, 'Modulation wheel does'], ...(se ? [[0x98, 'Modulation range']] : []), ...(seven ? [[0x6d, 'SW1'], [0x6e, 'SW1 does'], [0x6f, 'SW2'], [0x70, 'SW2 does']] : []),
    [0x79, 'Voicing'], [0x7a, 'Stereo width'], [0x7b, 'String resonance'], [0x7c, 'Damper resonance'], ...(se ? [[0x9d, 'Undamped resonance']] : []), [0x7d, 'Key-off effect'], [0x7e, 'Damper noise'], [0x7f, 'Hammer delay'], [0x80, 'Fall-back noise'], [0x81, 'Topboard'], ...(seven ? [] : [[0x84, 'Brilliance']]), [0x85, 'Key-off noise'], [0x86, 'Key-off delay'], ...(seven ? [[0x49, 'Key click'], [0x4a, 'Wheel noise']] : [])];
}
const within = (v, ...l) => l.some(([a, b]) => v >= a && v <= b);
/** Which of them a section takes depends on its sound (found by trying every number on every sort of sound). */
export function knobFits(kind, big, i, v) {
  const family = D.familyOf(kind, i), { seven } = KINDS[kind];
  if (seven && big && family === 'organ') return within(v, [1, 35], [73, 75], [81, 82], [86, 88], [94, 104], [107, 112], [148, 150], [154, 154], [158, 159]);
  if (v === 73 || v === 74) return seven && i > 63 && i < 96; if (v === 133 || v === 134) return family === 'epiano'; return within(v, [121, 129], [132, 132], [157, 157]) ? family === 'piano' || (seven && (i === 27 || i > 251)) : true;
}
const other = (options, v) => (options.some(([o]) => o === v) ? {} : { options: [...options, [v, `Other (${v})`]] });

// ------------------------------------------------------------------ sounds and effects
export const toneOf = (kind, d, p) => { const a = INT(kind, p); return D.placeOf(kind, d[a + 2] * 128 + d[a + 3]); };
/** The panel's name of a place: 1-1 is the first sound of the first button. */
export function toneLabel(kind, i) { const n = D.TONES[kind][i]; return n ? `${i + 1} ${n}` : 'Another sound'; }
/** The sounds a section can play: all on the MP7, twelve, twelve and sixteen on the MP11. */
/** The sounds a section can play. The tone wheel organs are for the MAIN section only. */
export const tonesOf = (kind, p) => (KINDS[kind].seven ? upTo(256).filter((i) => !p || D.familyOf(kind, i) !== 'organ') : [upTo(12), upTo(12).map((i) => i + 12), upTo(16).map((i) => i + 24)][p]);
/** piano, epiano (these have a key-off noise), organ (drawbars) or other. */
export const familyOf = (kind, d, p) => D.familyOf(kind, toneOf(kind, d, p));
const isSub = (kind, p) => KINDS[kind].seven && p > 0;
export const bigSection = (kind) => (KINDS[kind].seven ? 0 : 1);
const typeAt = (d, at) => D.EFFECTS[d[at]]?.types[d[at + 1]];
const has = (sub, c, t) => !sub || D.SUB_EFFECTS.has(`${c}.${t}`);
const firstType = (sub, c) => Math.max(0, D.EFFECTS[c].types.findIndex((_x, t) => has(sub, c, t)));
/** Another category or type starts with its own values, as on the unit. */
export function chooseEffect(d, at, c, t) { d[at] = c; d[at + 1] = t; const e = typeAt(d, at); if (e) d.set(e.start, at + 2); }
const words = (s) => s.replace('Freq.', ' frequency').replace(/^(\w{2,3}) ?:/, (_m, a) => `${{ Cho: 'Chorus', Flg: 'Flanger', Pha: 'Phaser', Trm: 'Tremolo', Dly: 'Delay', Cmp: 'Compressor', Enh: 'Enhancer', Psh: 'Pitch', Ovd: 'Overdrive' }[a] ?? a} `).replace('DryWet', 'dry/wet').replace(/F\.Back/, 'feedback').replace(/PreDe?ly|PreDelay/, 'pre-delay').replace(/^Lwr|^Lower/, 'Lower ').replace(/^Upr|^Upper/, 'Upper ').replace(/Spd$/, ' speed').replace('Acc.', 'acceleration').replace('acceleration speed', 'acceleration')
  .replace(/Thresh$/, 'threshold').replace(/Rls$/, 'release').replace(/MidFrq/, 'mid frequency').replace(/Sens\.$/, 'sensitivity').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ +/g, ' ').replace(/^V\/C/, 'Vibrato/chorus').trim();
const SPELT = { 'Lpf/Hpf': 'Low-pass / high-pass', TouchSens: 'Touch sensitivity', 'TouchSens.': 'Touch sensitivity', 'Acc.Speed': 'Acceleration', 'Slow/Fast': 'Speed' };
const tidy = (s) => { if (SPELT[s]) return SPELT[s]; const band = /^(Mid)(\d)(Gain|Q)$/.exec(s), hz = /^([\d.]+)(k?Hz)$/.exec(s); if (band) return `Mid ${band[2]} ${band[3] === 'Q' ? 'Q' : 'gain'}`; if (hz) return `${hz[1]} ${hz[2]}`; const t = words(s).replace(/^Mid(\d)/, 'Mid $1'); return /^\d|^Lpf/.test(t) ? t : t[0].toUpperCase() + t.slice(1).replace(/ ([A-Z])(?=[a-z])/g, (_m, c) => ` ${c.toLowerCase()}`); };
function effect(kind, p, second) {
  const at = INT(kind, p) + (second ? 0x3d : 0x30), sub = isSub(kind, p) && !second, n = second ? 'Effect 2' : 'Effect', group = n, key = second ? 'fx2' : 'fx';
  const cats = D.EFFECTS.map((e, c) => [c, e.name]).filter(([c]) => !sub || D.EFFECTS[c].types.some((_x, t) => has(sub, c, t)));
  return [
    { key: `${key}.on`, label: n, offset: at - 1, group, ...SW },
    { key: `${key}.cat`, label: 'Category', offset: at, group, options: cats, relayout: true, set: (d, v) => { if (d[at] !== v) chooseEffect(d, at, v, firstType(sub, v)); }, dynamic: (d) => other(cats, d[at]), ...(sub ? { help: 'The effects this section has. Others play in a simpler form' } : {}) },
    { key: `${key}.type`, label: 'Type', offset: at + 1, group, relayout: true, options: list(...upTo(8).map((i) => `Type ${i + 1}`)), set: (d, v) => { if (d[at + 1] !== v) chooseEffect(d, at, d[at], v); }, dynamic: (d) => { const l = (D.EFFECTS[d[at]]?.types ?? []).map((e, t) => [t, e.name]).filter(([t]) => has(sub, d[at], t)); return { options: l, ...other(l, d[at + 1]) }; } },
    ...upTo(sub ? 6 : 10).map((i) => ({ key: `${key}.p${i + 1}`, label: `Setting ${i + 1}`, offset: at + 2 + i, group, min: 0, max: 127, dynamic: (d) => { const x = typeAt(d, at)?.params[i]; if (!x) return { hidden: true }; const s = D.SCALES[x.scale], few = s.max - s.min < 7; return { label: tidy(x.label), min: s.min, max: s.max, format: s.format, ...(few ? { options: upTo(s.max - s.min + 1).map((v) => [v, s.format(v)]) } : {}) }; } })),
  ];
}

// ------------------------------------------------------------------ an internal section
/** MP7: a zone plays the internal sound, a MIDI OUT zone or both; the unit keeps beside it which of the two is on. */
export function follow(kind, d, z) { const on = d[0x15 + z], mode = d[0x11 + z]; d[INT(kind, z)] = on && mode !== 2 ? 1 : 0; d[EXT(kind, z)] = on && mode !== 1 ? 1 : 0; }
const DRAWBARS = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
function internal(kind, p) {
  const { seven, se } = KINDS[kind], a = INT(kind, p), sub = isSub(kind, p), big = p === bigSection(kind), key = keyName(kind), fam = (d) => familyOf(kind, d, p), out = [], sorts = new Set(tonesOf(kind, p).map((i) => D.familyOf(kind, i)));
  const add = (group, rows) => { for (const [k, label, rel, o] of rows) { const { only, when, ...x } = o ?? {}, dyn = x.dynamic; if (only && !only.some((f) => sorts.has(f))) continue; out.push({ key: k, label, offset: a + rel, group, ...x, ...(only || when || dyn ? { dynamic: (d, c) => ({ ...(dyn?.(d, c) ?? {}), ...((only && !only.includes(fam(d))) || (when && !when(d)) ? { hidden: true } : {}) }) } : {}) }); } };
  const tones = tonesOf(kind, p).map((i) => [D.numberOf(kind, i), toneLabel(kind, i)]), number = (d) => d[a + 2] * 128 + d[a + 3], piano = { only: ['piano'] }, notOrgan = { only: ['piano', 'epiano', 'other'] }, organ = { only: ['organ'] };
  out.push({ key: 'on', label: 'Section', offset: a, group: 'Sound', ...SW, ...(seven ? { label: 'Zone', get: (d) => d[0x15 + p] & 1, set: (d, v) => { d[0x15 + p] = v; follow(kind, d, p); } } : {}) });
  if (seven) out.push({ key: 'mode', label: 'Plays', offset: 0x11 + p, group: 'Sound', options: [[1, 'Internal sound'], [2, 'MIDI OUT'], [0, 'Both']], relayout: true, ...(se ? {} : { fileOnly: true }), set: (d, v) => { d[0x11 + p] = v; follow(kind, d, p); }, help: `MIDI OUT: the settings are on the tab MIDI OUT ${p + 1}` });
  out.push({ key: 'tone', label: 'Sound', offset: a + 3, group: 'Sound', options: tones, relayout: true, get: number, set: (d, v) => { d[a + 2] = v >> 7; d[a + 3] = v & 127; if (fam(d) !== 'epiano') d[a + 0xe] = Math.min(10, d[a + 0xe]); }, dynamic: (d) => other(tones, number(d)) });
  add('Sound', [['volume', 'Volume', 0x92, { ...LEVEL, control: 'fader' }], ['pan', 'Pan', 0x5a, { ...PAN, ...notOrgan }], ['reverbOn', 'Reverb', 0x49, SW], ['reverb', 'Reverb depth', 0x4a, LEVEL], ['cutoff', 'Cutoff', 0x5b, { ...ZERO, ...notOrgan }], ['resonance', 'Resonance', 0x5c, { ...ZERO, ...notOrgan }],
    ...(seven ? [] : [['vocal', 'Vocal', 4, OFF], ['bell', 'Bell', 5, OFF], ['air', 'Air', 6, OFF]])]);
  add('Piano', [['voicing', 'Voicing', 7, { options: list(...VOICINGS, ...(se ? USER(5) : [])), ...piano }], ['width', 'Stereo width', 8, { ...LEVEL, ...piano }], ['stringReso', 'String resonance', 9, { ...TEN, ...piano }], ...(se ? [['undamped', 'Undamped string resonance', 0x96, { ...TEN, ...piano }]] : []), ['damperReso', 'Damper resonance', 0xa, { ...TEN, ...piano }],
    ['keyOff', 'Key-off effect', 0xb, { ...TEN, ...piano }], ['damperNoise', 'Damper noise', 0xc, { ...TEN, ...piano }], ['hammerDelay', 'Hammer delay', 0xd, { ...TEN, ...piano }], ['fallback', 'Fall-back noise', 0xe, { ...TEN, ...piano }], ['topboard', 'Topboard', 0x10, { options: list('Closed', 'Open 1', 'Open 2', 'Open 3'), ...piano }], ...(seven ? [] : [['brilliance', 'Brilliance', 0x13, { min: 54, max: 74, format: (v) => `${signed(v - 64)} dB`, ...piano }]])]);
  add('Key-off noise', [['keyOffNoise', 'Key-off noise', 0xe, { ...(kind === 'mp7' ? TEN : OFF), only: ['epiano'] }], ['keyOffDelay', 'Key-off delay', 0xf, { ...LEVEL, only: ['epiano'] }]]);
  if (seven) {
    add('Drawbars', DRAWBARS.map((n, i) => [`bar${i + 1}`, n, 0x72 + i, { min: 0, max: 8, control: 'drawbar', get: (d) => D.barOf(d[a + 0x72 + i]), set: (d, v) => { d[a + 0x72 + i] = D.barValue(v); }, ...organ, ...(kind === 'mp7' && i < 8 ? { fileOnly: true } : {}) }]));
    add('Percussion and noise', [['perc', 'Percussion', 0x7b, { ...SW, ...organ }], ['percLevel', 'Percussion level', 0x7c, { options: list('Normal', 'Soft'), ...organ }], ['percDecay', 'Percussion decay', 0x7d, { options: list('Slow', 'Fast'), ...organ }], ['percHarm', 'Percussion harmonic', 0x7e, { options: list('2nd', '3rd'), ...organ }], ['click', 'Key click', 0x7f, { ...OFF, ...organ }], ['wheelNoise', 'Wheel noise', 0x80, { ...LEVEL, ...organ }]]);
  }
  add('Amplitude envelope', [['dcaAttack', 'Attack', 0x5d, 0], ['dcaDecay', 'Decay', 0x5e, 0], ['dcaSustain', 'Sustain', 0x5f, 0], ['dcaRelease', 'Release', 0x60, 0], ['dcaTouch', 'Touch depth', 0x67, 0]].map(([k, l, r]) => [k, l, r, { ...ZERO, ...notOrgan }]));
  add('Filter envelope', [['dcfAttack', 'Attack time', 0x61], ['dcfAttackLevel', 'Attack level', 0x62], ['dcfDecay', 'Decay', 0x63], ['dcfSustain', 'Sustain', 0x65], ['dcfRelease', 'Release', 0x64], ['dcfTouch', 'Touch depth', 0x66]].map(([k, l, r]) => [k, l, r, { ...ZERO, ...notOrgan }]));
  add('Vibrato', [['vibDepth', 'Depth', 0x68], ['vibRate', 'Rate', 0x69], ['vibDelay', 'Delay', 0x6a]].map(([k, l, r]) => [k, l, r, { ...ZERO, ...notOrgan }]));
  add('Octave layer', [['octave', 'Octave layer', 0x6b, { ...SW, ...notOrgan }], ['octLevel', 'Level', 0x6c, { ...LEVEL, ...notOrgan }], ['octRange', 'Range', 0x6d, { min: 61, max: 67, format: (v) => `${signed(v - 64)} oct`, ...notOrgan }], ['octDetune', 'Detune', 0x6e, { ...ZERO, ...notOrgan }]]);
  if (seven) add('Portamento', [['porta', 'Portamento', 0x6f, { ...SW, ...notOrgan }], ['portaTime', 'Time', 0x70, { ...LEVEL, ...notOrgan }], ['portaMode', 'Mode', 0x71, { options: list('Constant rate', 'Equal time'), ...notOrgan }]]);
  out.push(...effect(kind, p, false)); if (big) out.push(...effect(kind, p, true));
  if (big) add('Amp simulator', [['ampOn', 'Amp simulator', 0x14, SW], ['ampType', 'Type', 0x15, { options: list(...AMPS) }], ['ampDrive', 'Drive', 0x17, LEVEL], ['ampLevel', 'Level', 0x16, LEVEL], ['ampLow', 'EQ low', 0x19, GAIN], ['ampMid', 'EQ mid', 0x93, GAIN], ['ampFreq', 'Mid frequency', 0x94, D.EQ_FREQ], ['ampHigh', 'EQ high', 0x1a, GAIN], ['ampMic', 'Microphone', 0x1b, { options: list('Condenser', 'Dynamic') }], ['ampMicPos', 'Microphone position', 0x1c, { options: list('On axis', 'Off axis') }], ['ampAmbience', 'Ambience', 0x18, LEVEL]]);
  add('Tuning', [['fine', 'Fine tune', 0x1d, ZERO], ['stretch', 'Stretch', 0x1e, { options: list(...STRETCH), ...notOrgan }], ['temperament', 'Temperament', 0x1f, { options: list(...TEMPERAMENTS), ...notOrgan }], ['temperKey', 'Temperament key', 0x20, { options: list(...NOTES), ...notOrgan }]]);
  add('Keys', [...(seven ? [] : [['range', 'Key range', 0x21, { options: list('Whole keyboard', 'Below the split point', 'Above the split point', 'Zone') }]]), ['low', 'Lowest key', 0x22, { min: 21, max: 108, format: key }], ['high', 'Highest key', 0x23, { min: 21, max: 108, format: key }],
    ['octaveShift', 'Octave shift', 0x2b, { min: 61, max: 67, format: (v) => signed(v - 64) }], ['transpose', 'Transpose', 0x2c, { min: 52, max: 76, format: (v) => signed(v - 64), help: 'Semitones' }], ['touch', 'Touch curve', 0x26, { options: list(...TOUCH), ...notOrgan }], ...(se && (seven || p < 2) ? [['minTouch', 'Minimum touch', 0x95, { min: 1, max: 20, when: (d) => D.hasMinimumTouch(kind, toneOf(kind, d, p)) }]] : []), ['dynamics', 'Dynamics', 0x27, { ...TEN, ...notOrgan, help: '10: the whole range of the touch. Off: every key with the same force' }],
    ...(se && seven ? [['trigger', 'Trigger', 0x97, { options: list('Normal', 'Fast') }]] : []), ...(se ? [['keyVolume', 'Key volume', 1, { options: list('Off', 'High damping', 'Low damping', 'High and low damping', 'Center damping', ...USER(5)), ...notOrgan }]] : []),
    ...(seven ? [['velSwitch', 'Velocity switch', 0x24, { options: VEL, ...notOrgan }], ['velValue', 'Velocity switch value', 0x25, { ...LEVEL, ...notOrgan, when: (d) => d[a + 0x24] > 0 }], ['solo', 'Solo', 0x29, { ...SW, ...notOrgan, help: 'One note at a time' }], ['soloMode', 'Solo note', 0x2a, { options: SOLO, ...notOrgan, when: (d) => d[a + 0x29] > 0 }]] : []),
    ['scaling', 'Key scaling', 0x2e, { ...SW, ...notOrgan, help: 'The sound fades out above or below the key beside it' }], ['scalingKey', 'Key scaling from', 0x2d, { min: 21, max: 108, format: key, ...notOrgan, when: (d) => d[a + 0x2e] > 0 }]]);
  const REV = se ? { options: list('Off', 'On', 'Reverse') } : SW; // bend: only on or off
  add('Pedals and wheels', [...(seven ? [['damper', 'Damper pedal', 0x4e, SW]] : []), ['damperMode', 'Damper mode', 0x4d, { options: list('Normal', 'Hold') }], ['right', 'Right pedal', 0x4f, SW], ['center', 'Center pedal', 0x50, SW], ['left', 'Left pedal', 0x51, SW], ['soft', 'Soft pedal depth', 0x12, { min: 1, max: 10, ...notOrgan }], ['expression', 'Expression pedal', 0x52, REV], ...(se ? [['foot', 'Foot switch', 0x98, SW]] : []),
    ['bend', 'Pitch bend', 0x55, { ...SW, ...notOrgan }], ['bendRange', 'Bend range', 0x56, { min: 0, max: 7, ...notOrgan, help: 'Semitones' }], ['mod', 'Modulation wheel', 0x53, REV], ['modDoes', 'Modulation wheel does', 0x54, { options: seven && p ? targets(kind).slice(0, 18) : targets(kind) }], ...(se ? [['modRange', 'Modulation range', 0x11, { ...LEVEL, ...notOrgan }]] : []), ...(seven ? [['sw1', 'SW1', 0x57, SW], ['sw2', 'SW2', 0x58, SW]] : [])]);
  const knobs = knobTargets(kind, big), kept = {}, fits = (i) => (kept[i] ??= knobs.filter(([v]) => knobFits(kind, big, i, v))); add('Knobs', upTo(8).map((i) => [`knob${i + 1}`, `Knob ${'ABCD'[i & 3]}, page ${1 + (i >> 2)}`, 0x82 + i, { options: knobs, dynamic: (d) => { const l = fits(toneOf(kind, d, p)); return other(l, d[a + 0x82 + i]).options ? other(l, d[a + 0x82 + i]) : { options: l }; } }]));
  return out.map((x) => ({ ...x, key: `p${p + 1}.${x.key}`, section: `p${p + 1}` }));
}

// ------------------------------------------------------------------ a MIDI OUT zone
/** The MP7 takes only a zone's volume and knobs over MIDI (its system 1.16); the MP11 all, with pedals and wheel up to CC 17. */
function zone(kind, z) {
  const { seven, se } = KINDS[kind], a = EXT(kind, z), key = keyName(kind), byFile = !se && seven ? { fileOnly: true } : {}, p = (group, k, label, rel, o) => ({ key: `z${z + 1}.${k}`, section: `z${z + 1}`, group, label, offset: a + rel, ...o, ...(k === 'volume' || /^knob/.test(k) ? {} : byFile) });
  const send = ['Program', 'Bank', 'Volume', 'Knobs'].map((n, i) => { const bit = 8 >> i, at = a + 0x30; return p('Channel and program', `send${n}`, `Send ${n.toLowerCase()}`, 0x30, { ...SW, get: (d) => (d[at] & bit ? 1 : 0), set: (d, v) => { d[at] = v ? d[at] | bit : d[at] & ~bit; }, help: 'When the setup is chosen' }); });
  return [
    ...(seven ? [] : [p('Channel and program', 'on', 'Zone', 0, SW)]), p('Channel and program', 'channel', 'Channel', 1, { options: upTo(16).map((i) => [i, String(i + 1)]) }), p('Channel and program', 'volume', 'Volume', 0x1d, { ...LEVEL, control: 'fader' }),
    p('Channel and program', 'program', 'Program', 2, { min: 0, max: 127, format: (v) => String(v + 1), control: 'list' }), p('Channel and program', 'msb', 'Bank MSB', 4, { ...LEVEL, control: 'number' }), p('Channel and program', 'lsb', 'Bank LSB', 3, { ...LEVEL, control: 'number' }), ...(se ? send : []), ...(se ? [p('Channel and program', 'keyboard', 'Send the keyboard', 0x13, SW)] : []),
    ...(seven ? [] : [p('Keys', 'range', 'Key range', 5, { options: list('Whole keyboard', 'Below the split point', 'Above the split point', 'Zone') })]), p('Keys', 'low', 'Lowest key', 6, { min: 21, max: 108, format: key }), p('Keys', 'high', 'Highest key', 7, { min: 21, max: 108, format: key }),
    p('Keys', 'octaveShift', 'Octave shift', 0xf, { min: 61, max: 67, format: (v) => signed(v - 64) }), p('Keys', 'transpose', 'Transpose', 0x10, { min: 52, max: 76, format: (v) => signed(v - 64), help: 'Semitones' }), p('Keys', 'touch', 'Touch curve', 0xa, { options: list(...TOUCH) }), p('Keys', 'dynamics', 'Dynamics', 0xb, TEN),
    ...(se && seven ? [p('Keys', 'trigger', 'Trigger', 0x36, { options: list('Normal', 'Fast') })] : []),
    ...(seven ? [p('Keys', 'velSwitch', 'Velocity switch', 8, { options: VEL }), p('Keys', 'velValue', 'Velocity switch value', 9, { ...LEVEL, dynamic: (d) => ({ hidden: !d[a + 8] }) }), p('Keys', 'solo', 'Solo', 0xd, SW), p('Keys', 'soloMode', 'Solo note', 0xe, { options: SOLO, dynamic: (d) => ({ hidden: !d[a + 0xd] }) })] : []),
    p('Keys', 'scaling', 'Key scaling', 0x12, SW), p('Keys', 'scalingKey', 'Key scaling from', 0x11, { min: 21, max: 108, format: key, dynamic: (d) => ({ hidden: !d[a + 0x12] }) }),
    ...(seven ? [p('Pedals and wheels', 'damper', 'Damper pedal', 0x14, SW)] : []), p('Pedals and wheels', 'half', 'Half pedal', 0x2f, { options: list(...HALF) }), p('Pedals and wheels', 'right', 'Right pedal', 0x15, SW), p('Pedals and wheels', 'center', 'Center pedal', 0x16, SW), p('Pedals and wheels', 'left', 'Left pedal', 0x17, SW), p('Pedals and wheels', 'expression', 'Expression pedal', 0x18, se ? { options: list('Off', 'On', 'Reverse') } : SW), ...(se ? [p('Pedals and wheels', 'foot', 'Foot switch', 0x37, SW)] : []),
    p('Pedals and wheels', 'bend', 'Pitch bend', 0x1b, SW), p('Pedals and wheels', 'bendRange', 'Bend range', 0x1c, { min: 0, max: 12, help: 'Semitones' }), p('Pedals and wheels', 'mod', 'Modulation wheel', 0x19, se ? { options: list('Off', 'On', 'Reverse') } : SW), p('Pedals and wheels', 'modDoes', 'Modulation wheel sends', 0x1a, { options: CCS }), ...(se ? [p('Pedals and wheels', 'modRange', 'Modulation range', 0x35, LEVEL)] : []),
    ...upTo(8).map((i) => p('Knobs', `knob${i + 1}`, `Knob ${'ABCD'[i & 3]}, page ${1 + (i >> 2)}`, 0x1f + i, { options: CCS })),
  ];
}

// ------------------------------------------------------------------ what all sections share
const RHYTHM_GROUPS = [['Funk Shuffle 1|Funk Shuffle 2|Hip Hop 1|Hip Hop 2|Hip Hop 3|Hip Hop 4|16 Shuffle 1|16 Shuffle 2|16 Shuffle 3', '16 Swing'], ['Funky Beat 1|Funky Beat 2|Funky Beat 3|Funk 1|Funk 2|Funk 3', '16 Funk'], ['Jazz Funk|16 Beat 1|16 Beat 2|16 Beat 3|16 Beat 4|Ride Beat 4|Rim Beat|Roll Beat|Light Ride 1|Dixie Rock', '16 Straight'], ['Surdo Samba|Latin Groove|Light Samba|Songo|Samba|Merenge', '16 Latin'], ['Funky Beat 4|16 Beat 5|Disco 1|Disco 2|Techno 1|Techno 2|Techno 3|Heavy Techno', '16 Dance'],
  ['Ballad 1|Ballad 2|Ballad 3|Ballad 4|Ballad 5|Light Ride 2|Electro Pop 1|Electro Pop 2|16 Shuffle 4', '16 Ballad'], ["Slow Jam|50's Triplet|R&B Triplet", '8 Ballad'], ['8 Beat 1|8 Beat 2|Smooth Beat|Pop 1|Pop 2|Ride Beat 1|Ride Beat 2|Ride Beat 3|Slip Beat', '8 Straight'], ['Jazz Rock|8 Beat 3|Rock Beat 1|Rock Beat 2|Rock Beat 3|Rock Beat 4|Blues/Rock|Heavy Beat|Hard Rock|Surf Rock|R&B', '8 Rock'], ['Motown 1|Fast Shuffle|Motown 2|Country 2 Beat', '8 Swing'],
  ['Triplet Rock 1|Triplet Rock 2|Bembe|Rock Shuffle 1|Rock Shuffle 2|Boogie|Triplet 1|Triplet 2|Reggae|Gospel Ballad|Waltz', 'Triplet'], ['H.H. Swing|Ride Swing|Fast 4 Beat|Afro Cuban|Jazz Waltz 1|Jazz Waltz 2|5/4 Swing', 'Jazz'], ['H.H. Bossa|Ride Bossa|Beguine|Mambo|Cha Cha|Tango|Habanera', '8 Latin']].map(([l, n]) => [n, l.split('|')]);
/** The rhythms: number, [category, variation], name. A setup keeps the category and the variation. */
export const RHYTHMS = RHYTHM_GROUPS.flatMap(([n, l], c) => l.map((x, v) => ({ at: [c, v], name: `${n}: ${x}` })));
const rhythmOf = (d) => RHYTHMS.findIndex((r) => r.at[0] === d[0x3f] && r.at[1] === d[0x40]);
const FREQ = { ...D.EQ_FREQ, format: (v) => D.EQ_FREQ.format(v).replace(/\.0(?= Hz)/, '') };
export const EQ_Q = ['0.5', '0.7', '1.0', '1.5', '2.0', '3.0', '4.0'];
function shared(kind) {
  const { seven, se } = KINDS[kind], m = (key, label, offset, o) => c('Metronome', key, label, offset, { ...o, ...(se ? {} : { fileOnly: true }) }), c = (group, key, label, offset, o) => ({ key, label, offset, section: 'all', group, ...o }), gain = { min: 54, max: 74, format: (v) => `${signed(v - 64)} dB` }, sws = SW_TARGETS, cc = !se && seven ? { fileOnly: true } : {};
  const pedals = (group, name, at, o) => [...(seven ? [[`${name}Damper`, 'Damper pedal', at]] : []), [`${name}Right`, 'Right pedal', at + 1], [`${name}Center`, 'Center pedal', at + 2], [`${name}Left`, 'Left pedal', at + 3], [`${name}Exp`, 'Expression pedal', at + 4], ...(se ? [[`${name}Foot`, 'Foot switch', at + 5]] : [])].map(([k, l, off]) => c(group, k, l, off, o));
  return [
    c('Reverb', 'reverbType', 'Type', 0x24, { options: list(...REVERBS) }), c('Reverb', 'reverbTime', 'Time', 0x25, D.REVERB_TIME), c('Reverb', 'reverbDelay', 'Pre-delay', 0x26, D.PRE_DELAY),
    c('Equalizer', 'eqOn', 'Equalizer', 0x1b, SW), c('Equalizer', 'eqLow', 'Low', 0x1c, gain), c('Equalizer', 'eqMid1', 'Mid 1', 0x1e, gain), c('Equalizer', 'eqFreq1', 'Mid 1 frequency', 0x21, FREQ), c('Equalizer', 'eqQ1', 'Mid 1 Q', 0x20, { options: list(...EQ_Q) }), c('Equalizer', 'eqMid2', 'Mid 2', 0x1f, gain), c('Equalizer', 'eqFreq2', 'Mid 2 frequency', 0x23, FREQ), c('Equalizer', 'eqQ2', 'Mid 2 Q', 0x22, { options: list(...EQ_Q) }), c('Equalizer', 'eqHigh', 'High', 0x1d, gain),
    c('Transpose', 'transposeOn', 'Transpose', 0x3d, { ...SW, set: (d, v) => { d[0x3d] = v && d[0x3e] !== 64 ? 1 : 0; }, help: 'Stays off at 0 semitones' }), c('Transpose', 'transpose', 'Transpose by', 0x3e, { min: 40, max: 88, format: (v) => signed(v - 64), set: (d, v) => { d[0x3e] = v; d[0x3d] = v === 64 ? 0 : 1; }, help: 'Semitones' }), ...(seven ? [] : [c('Split', 'split', 'Split point', 0x46, { min: 21, max: 108, format: keyName(kind) })]),
    ...(se ? [c('Volume', 'master', 'Master volume', 0x3c, { ...LEVEL, control: 'fader' })] : [c('Touch', 'touchMode', 'Touch mode', 0x47, { ...(seven ? {} : { fileOnly: true }), options: seven ? list('Normal', 'Off: fast', 'Off: fast 2') : list('Normal', 'Fast') })]),
    ...pedals('Pedals: internal sections', 'int', 0x2e, { options: targets(kind) }), ...pedals('Pedals: MIDI OUT', 'ext', 0x34, { options: CCS, ...cc }), ...(seven ? [...[1, 2].map((n) => c('SW buttons', `sw${n}`, `SW${n} does`, 0x39 + n, { options: list(...sws), get: (d) => d[0x39 + n] & 63, set: (d, v) => { d[0x39 + n] = v; } }))] : []),
    m( 'tempo', 'Tempo', 0x45, { min: 30, max: 300, control: 'number', get: (d) => d[0x44] * 128 + d[0x45], set: (d, v) => { d[0x44] = v >> 7; d[0x45] = v & 127; } }), m( 'clickVolume', 'Volume', 0x43, LEVEL),
    m( 'meter', 'Time signature', 0x41, { options: list('1/4', '2/4', '3/4', '4/4', '5/4', '3/8', '6/8', '7/8', '9/8', '12/8') }),
    m( 'rhythm', 'Rhythm', 0x40, { options: RHYTHMS.map((r, i) => [i, `${i + 1} ${r.name}`]), get: (d) => Math.max(0, rhythmOf(d)), set: (d, v) => d.set(RHYTHMS[v].at, 0x3f) }),
  ];
}
const cache = {};
export const setupParams = (kind) => (cache[kind] ??= [...upTo(KINDS[kind].parts.length).flatMap((p) => internal(kind, p)), ...upTo(ZONES).flatMap((z) => zone(kind, z)), ...shared(kind)]);
export const sectionsOf = (kind) => [...KINDS[kind].parts.map((n, i) => ({ key: `p${i + 1}`, label: n })), { key: 'all', label: 'All sections' }, ...upTo(ZONES).map((i) => ({ key: `z${i + 1}`, label: `MIDI OUT ${i + 1}` }))];

// ------------------------------------------------------------------ names, a plain setup
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME).filter((c) => c >= 32 && c < 127)).trimEnd();
export function putName(d, s) { const t = String(s ?? '').replace(/[^ -~]/g, ' ').slice(0, NAME).trimEnd().padEnd(NAME, ' '); for (let i = 0; i < NAME; i++) d[i] = t.charCodeAt(i); return d; }
/** One section with its first sound, everything else in the middle or off. */
export function initSetup(kind) {
  const k = KINDS[kind], d = new Uint8Array(k.size), values = {}; putName(d, 'New setup');
  const mid = ['fine', 'dcaAttack', 'dcaDecay', 'dcaSustain', 'dcaRelease', 'dcaTouch', 'dcfAttack', 'dcfAttackLevel', 'dcfDecay', 'dcfSustain', 'dcfRelease', 'dcfTouch', 'vibDepth', 'vibRate', 'vibDelay', 'cutoff', 'resonance', 'octRange', 'octDetune', 'octaveShift', 'transpose', 'pan', 'width', 'brilliance'];
  for (const n of mid) values[n] = 64;
  Object.assign(values, { volume: 100, reverbOn: 1, reverb: 30, stringReso: 5, undamped: 5, damperReso: 5, keyOff: 5, damperNoise: 5, fallback: 5, topboard: 3, stretch: 3, high: 108, low: 21, touch: 2, minTouch: 1, dynamics: 10, scalingKey: 60, velValue: 64, damper: 1, right: 1, center: 1, left: 1, soft: 5, expression: 1, foot: 0, bend: 1, bendRange: 2, mod: 1, modRange: 127, ampLow: 10, ampMid: 10, ampHigh: 10, ampLevel: 100, ampDrive: 40, ampFreq: 64, ampAmbience: 20, octLevel: 100, percLevel: 0, bar1: 8, bar2: 8, bar3: 8, portaTime: 40 });
  for (const p of setupParams(kind)) { const n = p.key.replace(/^[pz]\d\./, ''); if (p.section !== 'all' && n in values && !p.set) d[p.offset] = values[n]; }
  for (const p of upTo(k.parts.length)) { const a = INT(kind, p), n = D.numberOf(kind, k.seven ? 0 : tonesOf(kind, p)[0]); d.set([p ? 0 : 1, 0, n >> 7, n & 127], a); chooseEffect(d, a + 0x30, 0, isSub(kind, p) ? 6 : 0); if (p === bigSection(kind)) chooseEffect(d, a + 0x3d, 1, 0); d.set([0x25, 0x26, 4, 0x24, 0x27, 0x2a, 0x28, 0x29], a + 0x82); if (!k.seven && p === 1) d.set([0], a + 0xe); }
  for (const z of upTo(ZONES)) { const a = EXT(kind, z); d[a + 1] = z; d[a + 0x13] = 1; d[a + 0x1a] = 1; d.set([74, 71, 91, 10, 73, 72, 1, 11], a + 0x1f); if (k.se) d[a + 0x30] = 127; }
  if (k.seven) { d.set([1, 1, 2, 2, 1, 0, 0, 0], 0x11); }
  d.set([64, 64, 64, 64, 2, 64, 2, 96], 0x1c); d.set([3, 50, 10], 0x24); d.set([3, 3, 4, 5, 2, 0], 0x2e); d.set([64, 64, 66, 67, 11, 0], 0x34); d.set([0, 1], 0x3a); d[0x3e] = 64; d.set([0, 0, 3, 0, 80, 0, 120], 0x3f); d[0x46] = 60; if (k.se) d[0x3c] = 127; if (!k.seven) { d[0x2e] = 0; d[0x34] = 0; }
  return d;
}

// ------------------------------------------------------------------ the copies beside the knobs
/** Where the setting is that a knob turns, by its number: a byte of the section, or (over 255) of the setup less 256. */
const KNOB_AT = (() => {
  const m = {}, run = (from, at, n) => { for (const i of upTo(n)) m[from + i] = at + i; }; run(5, 0x30, 12); run(0x11, 0x3d, 12); run(0x1d, 0x15, 3); run(0x24, 0x5a, 21); run(0x39, 0x6f, 3); run(0x3c, 0x72, 15); run(0x4b, 0x1d, 5); run(0x53, 0x24, 3); run(0x5c, 0x29, 2); run(0x79, 7, 8); run(0x81, 0x10, 1);
  Object.assign(m, { 1: 0x124, 2: 0x126, 3: 0x125, 4: 0x4a, 0x20: 0x19, 0x21: 0x93, 0x22: 0x1a, 0x9a: 0x94, 0x95: 0x1b, 0x94: 0x1c, 0x96: 0x18, 0x50: 0x146, 0x51: 0x23, 0x52: 0x22, 0x57: 0x2b, 0x58: 0x2c, 0x59: 0x2e, 0x5a: 0x2d, 0x5b: 0x27, 0x5e: 0x4e, 0x5f: 0x12e, 0x60: 0x4d, 0x61: 0x4f, 0x62: 0x12f, 0x63: 0x50, 0x64: 0x130, 0x65: 0x51, 0x66: 0x131, 0x67: 0x52, 0x68: 0x132, 0x69: 0x55, 0x6a: 0x56, 0x6b: 0x53, 0x6c: 0x54, 0x6d: 0x57, 0x6e: 0x13a, 0x6f: 0x58, 0x70: 0x13b, 0x83: 0x12, 0x84: 0x13, 0x85: 0xe, 0x86: 0xf, 0x87: 4, 0x88: 5, 0x99: 6, 0x98: 0x11, 0x9b: 1, 0x9c: 0x95, 0x9d: 0x96, 0x9e: 0x98, 0x9f: 0x133 });
  return m;
})();
/** The unit keeps the value of the setting beside each knob: brought up to date before a file is written. */
export function refresh(kind, d) {
  const { parts, se, seven } = KINDS[kind]; for (const p of upTo(parts.length)) { const a = INT(kind, p); for (const i of upTo(8)) { const id = d[a + 0x82 + i], at = id === 0x56 ? (se ? 0x97 : 0x147) : id === 0x5e && !seven ? 0x4f : id === 0x5f && !seven ? 0x12f : KNOB_AT[id]; if (at !== undefined) d[a + 0x8a + i] = at > 255 ? d[at - 256] : d[a + at]; } } return d;
}
