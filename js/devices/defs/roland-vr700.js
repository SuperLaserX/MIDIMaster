// Roland VR-700 "V-Combo" (2009): the favorite that plays (tone wheel organ with drawbars, percussion, vibrato and rotary speaker, two
// ensemble parts with multi-effects, reverb), the 64 favorites, the system settings and the controls outside the favorites over SysEx.
// Ranges, first values and effects from the tables of its own OS 1.08 (roland-vr700-fw.js). docs/devices/roland-vr700.md
//
// The favorites have no addresses: a program change on the control channel loads one into the temporary area, and only the unit's own
// [WRITE] button stores. A multi-effects number the OS does not know stops it, so none leaves this editor (safe()).

import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-vr700-fw.js';
import { vr700Translator } from './roland-vr700-translate.js';

const N = 'VR-700', MODEL = [0x00, 0x00, 0x42], ZERO = 32768;
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const split = (s) => s.split('|');
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const signed = (v, dec = 0) => (v > 0 ? '+' : '') + v.toFixed(dec);
const listed = (s, from = 0) => ({ options: split(s).map((x, i) => [from + i, x]) });
const OFF_ON = listed('Off|On'), CHANNEL = { options: range(16, (i) => [i, String(i + 1)]) };
const around = (zero, unit = '') => ({ format: (v) => signed(v - zero) + unit });

/** Each loads a program of its own (OS). */
const REVERBS = 'Off|Reverb|Room|Hall|Plate|GM2 reverb|Cathedral|Warm hall|KR reverb|Spring', REVERB = split(REVERBS);
// ------------------------------------------------------------------ tones
/** The ten sound buttons: bank select LSB (MSB 87) and the tones of each. */
const GROUPS = [
  ['Piano', 64, 'Superior Grd|Ultimate Pno|Grand VR|Pure Grand|Mellow Piano|Pure Mellow|Rock Piano|Honky-tonk|SuperiorMono|GrandVR Mono'],
  ['E.Piano', 65, "VR E.Piano|Stage Phazer|70's E.Piano|60's E.Piano|FM E.Piano|S.A.E.P.|E.Grand|Clav|WahWah Clav|Natural Hps"],
  ['Strings', 66, 'VR Strings|Warm Strings|Studio Sect.|ChmbrStrings|JP Strings'],
  ['Choir/Scat', 67, 'Real Choir|Jazz Scat|Aerial Choir|Female Vox|Female Aahs'],
  ['Brass', 72, 'Ac.Brass|R&R Brass|Bigband Sax|VoyagerBrass|Jump For KY'],
  ['Synth lead', 68, 'Vintage Lead|Dual Lead|Saw Lead|SuperSawSlow|Jupiter Lead|Square Lead|BrightSquare|Sine Lead|Syn.Calliope|Doctor Solo'],
  ['Synth pad', 69, 'Soft Pad|Silky Way|Nu Epic Pad|Strings Pad|Glass Organ'],
  ['Guitar', 70, 'Dyna Nylon|Steel Gtr|Jz Gtr Hall|JC Strat|Blusey OD'],
  ['Bass', 71, 'AcousticBass|FingerMaster|Pick Bass|101 Bass|Punch MG'],
  ['Others', 73, 'Piano+Str.|Piano+Pad|E.Piano+Str.|E.Piano+Pad|Bass+RideCym'],
];
/** How many variations each GM2 program has (a: 10). */
const GM2_COUNT = '32224542111221314313221144234232121111542111112131212224231222431111111111111111351121121212111111211131211211111112223132646a64';
const at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc;
/** [value of the three bytes, number on the display, name, group] of every tone, as the unit counts them. */
const TONES = GROUPS.flatMap(([, lsb, names], g) => split(names).map((s, i) => [at3(87, lsb, i), i + 1, s, g]));
{
  const last = GROUPS.length - 1, add = (v, name) => TONES.push([v, TONES.filter((t) => t[3] === last).length + 1, name, last]);
  split('VR Pop Kit|VR Rock Kit|VR Jazz Kit|VR R&B Kit|VR House Kit').forEach((s, i) => add(at3(86, 64, i), s));
  split('STANDARD Set|ROOM Set|POWER Set|ELEC.Set|ANALOG Set|JAZZ Set|BRUSH Set|ORCH.Set|SFX Set').forEach((s, i) => add(at3(120, 0, [0, 8, 16, 24, 25, 32, 40, 48, 56][i]), s));
  const gm2 = split(fw.GM2);
  let k = 0;
  [...GM2_COUNT].forEach((c, pc) => { for (let i = 0; i < parseInt(c, 16); i++) add(at3(121, i, pc), gm2[k++]); });
}
const TONE_AT = new Map(TONES.map((t) => [t[0], t]));
const toneLabel = (t) => `${t[1]} ${t[2]}`;
const otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`;
const GROUP_TONES = GROUPS.map((_, g) => TONES.filter((t) => t[3] === g).map((t) => [t[0], toneLabel(t)]));

// ------------------------------------------------------------------ parameters of the address map
/** The OS shifts the upper digit of a three-digit value by the wrong amount: a value of 256 or more arrives as another one. */
const SHORT = 255;
const FEET = split("16'|5-1/3'|8'|4'|2-2/3'|2'|1-3/5'|1-1/3'|1'");
const FREQ = split('16|20|25|31|40|50|63|80|100|125|160|200|250|315|400|500|630|800|1k|1.25k|1.6k|2k|2.5k|3.15k|4k|5k|6.3k|8k|10k|12.5k|16k').map((s, i) => [i, `${s.replace('k', ' k')}${s.includes('k') ? '' : ' '}Hz`]);
const DB = { format: (v) => `${signed((v - 64) / 5, 1)} dB` }, Q = listed('0.5|1.0|2.0|4.0|8.0'), SHAPE = listed('Shelving|Peaking'), FIVE = around(64);
/** Three peaks behind the amp, reserved in the map: the OS writes filters for 65 to 69 and none below. */
const BOOST = { min: 64, options: [[64, 'Off'], [65, '+2 dB'], [66, '+3 dB'], [67, '+4 dB'], [68, '+5 dB'], [69, '+6 dB']], help: 'Not in the manual.' };
const RHYTHMS = split("8-Beat Pop|16-Beat Pop|Shuffle Pop 1|Shuffle Pop 2|8-Beat Funk|16-Beat Funk|8-Beat Rock 1|8-Beat Rock 2|8-Beat Rock 3|16-Beat Rock|Rock 1|Rock 2|Rock 3|Powerful Rock|Progressive Rock|R&B Pop|R&B|Ballad 1|Ballad 2|Fusion|West Coast|Motown|Bluegrass|Swing 1|Swing 2|Fast Swing 1|Fast Swing 2|Jazz Brush 1|Jazz Brush 2|Jazz Waltz|5/4 Swing|7/4 Swing|Afro-Cuban|Blues 1|Blues 2|Gospel 1|Gospel 2|Latin Pop 1|Latin Pop 2|Latin Fusion|Bossa Nova 1|Bossa Nova 2|Bossa Nova 3|Salsa|Samba|Slow Beat|Back Beat|Hip'n'Hop|Elec Dance|Acid Jazz|Hi-Hat Count");
const PARTS = split('Upper organ|Lower organ|Pedal organ|Ensemble 1|Ensemble 2|Spring shock|Rhythm|Control');
const bar = (label) => ({ control: 'drawbar', help: `Harmonic bar ${label}: 0 is pushed in, 8 is pulled out.` }); // (drawn as the unit's bars: devices/generic/drawbar.js)
/** By block: first byte -> [card, label, more]. A byte that is not here is "reserved" in the maker's map: kept as it is, not shown. */
const LOOKS = {
  common: {
    0: ['Tuning and level', 'Master tune', { format: (v) => signed((v - 1024) / 10, 1), help: 'In cents. 0 is A4 = 440 Hz.' }], 4: ['Tuning and level', 'Master level'], 22: ['Tuning and level', 'Audio level', { help: 'The level of songs played from USB memory.' }],
    ...Object.fromEntries(PARTS.map((s, i) => [5 + i, ['MIDI channel', 'Channel', { ...CHANNEL, section: `ch${i}`, name: s }]])),
    13: ['MIDI', 'Drawbars by MIDI', { ...OFF_ON, help: 'Controllers 70-78 move the drawbars.' }], 14: ['MIDI', 'Rotary and wheel by MIDI', { ...OFF_ON, help: 'Controllers for the rotary speed, the rotary brake and the wheel brake, in and out.' }],
    15: ['MIDI', 'Clock', listed('Internal|MIDI')], 16: ['MIDI', 'Clock out', OFF_ON],
    17: ['Pedals and D Beam', 'Damper polarity', listed('Standard|Reverse')], 18: ['Pedals and D Beam', 'Control pedal polarity', listed('Standard|Reverse')],
    23: ['Pedals and D Beam', 'Control pedal', listed('Off|Rotary slow / fast|Rotary speed|Rotary brake|Rotary gain|Wheel brake|Crescendo|Soft|Sostenuto|Ensemble effect on / off|Ensemble effect control|Bend up|Bend down|Start / stop|Tap tempo|Next favorite|Previous favorite')],
    24: ['Pedals and D Beam', 'D Beam sensitivity'],
    26: ['Keyboard', 'Fixed velocity', { help: 'Used when the touch is Off.' }], 27: ['Keyboard', 'Touch', { ...listed('Off|Light|Medium|Heavy'), help: 'For the ensemble parts.' }], 28: ['Keyboard', 'Organ trigger', { ...listed('Normal|Quick'), help: 'Quick: notes start before the key is all the way down.' }],
  },
  eq: {
    0: ['Equalizer', 'Equalizer', OFF_ON], 1: ['Equalizer', 'Input gain', { format: (v) => `${signed(v - 15)} dB` }],
    2: ['Low', 'Low type', SHAPE], 3: ['Low', 'Low frequency', { options: FREQ }], 4: ['Low', 'Low gain', DB], 5: ['Low', 'Low Q', Q],
    6: ['Mid 1', 'Mid 1 frequency', { options: FREQ }], 7: ['Mid 1', 'Mid 1 gain', DB], 8: ['Mid 1', 'Mid 1 Q', Q], 9: ['Mid 2', 'Mid 2 frequency', { options: FREQ }], 10: ['Mid 2', 'Mid 2 gain', DB], 11: ['Mid 2', 'Mid 2 Q', Q],
    12: ['High', 'High type', SHAPE], 13: ['High', 'High frequency', { options: FREQ }], 14: ['High', 'High gain', DB], 15: ['High', 'High Q', Q],
  },
  vlink: { 0: ['V-LINK', 'V-LINK', { ...OFF_ON, help: 'Controls Roland video units from the VR-700.' }], 3: ['V-LINK', 'V-LINK channel', CHANNEL] },
  modify: {
    0: ['Organ', 'Wheel brake', { ...listed('Spin|Stop'), help: 'Stop: the tone wheels run down.' }], 1: ['Organ', 'Crescendo', { help: 'As the crescendo pedal: it adds to all drawbars.' }], 2: ['Organ', 'Wheel speed up', OFF_ON],
    3: ['Rhythm', 'Tempo', { max: SHORT, help: 'The unit takes up to 255 over MIDI. Set a higher tempo on its panel.' }], 6: ['Rhythm', 'Pattern', { options: RHYTHMS.map((s, i) => [i, `${String(i + 1).padStart(2, '0')} ${s}`]), program: true }], 8: ['Rhythm', 'Volume'],
  },
  favorite: {
    2: ['Keyboard', 'Split', OFF_ON], 3: ['Keyboard', 'Split point', { format: (v) => noteName(28 + v) }], 4: ['Keyboard', 'Transpose', around(64)], 5: ['Keyboard', 'Layer', OFF_ON],
    9: ['Ensemble', 'Ensemble level', { help: 'The volume of both ensemble parts.' }], 10: ['Ensemble', 'Ensemble balance', { format: (v) => (v < 64 ? `U${64 - v}` : v > 64 ? `L${v - 64}` : '0'), help: 'Between the upper (U) and the lower (L) ensemble part.' }],
    42: ['D Beam', 'Function', listed('Off|Pitch|Filter|Volume|Wheel brake|Ring modulation|Spring shock')], 44: ['Rhythm', 'Reverb'],
  },
  organ: {
    0: ['Organ', 'Upper part', OFF_ON], 1: ['Organ', 'Lower part', OFF_ON], 2: ['Organ', 'Pedal part', OFF_ON], 3: ['Organ', 'Level'], 4: ['Organ', 'Reverb'], 5: ['Organ', 'Fine tune', { ...around(64), help: 'In cents.' }], 60: ['Organ', 'Split plays', { ...listed('Upper and lower|Upper and pedal'), help: 'With the split on.' }],
    6: ['Tone wheels', 'Wheel type', listed('Vintage 1|Vintage 2|Solid|Clean')], 8: ['Tone wheels', 'Key on click'], 9: ['Tone wheels', 'Key off click'], 10: ['Tone wheels', 'Leakage', { help: 'The noise of the other wheels.' }],
    11: ['Percussion levels', 'Soft level'], 12: ['Percussion levels', 'Normal level'], 13: ['Percussion levels', 'Slow time'], 14: ['Percussion levels', 'Fast time'], 15: ['Percussion levels', 'Recharge time', { help: 'How long the percussion needs before it sounds in full again.' }], 16: ['Percussion levels', 'Drawbar level', { help: 'The level of the drawbars while the percussion is on.' }],
    17: ['Vibrato and chorus', 'Switch', listed('Off|Vibrato|Chorus')], 18: ['Vibrato and chorus', 'Vibrato', listed('V-1|V-2|V-3')], 19: ['Vibrato and chorus', 'Chorus', listed('C-1|C-2|C-3')],
    20: ['Amp', 'Amp type', listed('Type 1|Type 2|Type 3|Type 4|Type 5')], 21: ['Amp', 'Gain', { format: (v) => (v ? String(v) : 'Off'), help: 'The overdrive.' }], 64: ['Amp', 'Active amp enhancer', OFF_ON],
    42: ['Amp tone', 'Bass', FIVE], 43: ['Amp tone', 'Middle', FIVE], 44: ['Amp tone', 'Treble', FIVE],
    45: ['Amp tone', 'Boost 1.6 kHz', BOOST], 46: ['Amp tone', 'Boost 2.1 kHz', BOOST], 47: ['Amp tone', 'Boost 2.6 kHz', BOOST], 48: ['Amp tone', 'Output level', { ...FIVE, help: 'The level after the amp: -2.6 to +1.5 dB. Not in the manual.' }],
    22: ['Rotary', 'Rotary', OFF_ON],
    ...Object.fromEntries([['spread', 23], ['level', 25], ['rise time', 27], ['fall time', 29], ['slow speed', 31], ['fast speed', 33]].flatMap(([s, k]) => [[k, ['Rotary woofer', `Woofer ${s}`]], [k + 1, ['Rotary tweeter', `Tweeter ${s}`]]])),
    37: ['Rotary cabinet', 'Brake position', { ...listed('Free|Fixed'), help: 'Where the horn stops.' }], 38: ['Rotary cabinet', 'Crossover', { ...FIVE, help: 'Between woofer and tweeter.' }], 39: ['Rotary cabinet', 'Tone', FIVE], 40: ['Rotary cabinet', 'Mic distance'], 41: ['Rotary cabinet', 'Speed variation'],
    49: ['Ring modulator', 'Ring modulator', OFF_ON],
  },
  bars: {
    ...Object.fromEntries(['Upper', 'Lower'].flatMap((m, i) => FEET.map((s, k) => [9 * i + k, ['Drawbars', `${m} ${s}`, { ...bar(s) }]]))), 18: ['Drawbars', "Pedal 16'", { ...bar("16'") }], 19: ['Drawbars', "Pedal 8'", { ...bar("8'") }],
    20: ['Percussion', 'Percussion', { ...OFF_ON, help: 'For the upper part.' }], 21: ['Percussion', 'Harmonic', listed('Second|Third')], 22: ['Percussion', 'Decay', listed('Fast|Slow')], 23: ['Percussion', 'Volume', listed('Normal|Soft')],
    24: ['Rotary', 'Speed', { help: '0 is slow, 127 is fast.' }], 25: ['Rotary', 'Brake', OFF_ON], 26: ['Ring modulator', 'Frequency'],
  },
  ensemble: {
    0: ['Part', 'Part', OFF_ON], 1: ['Part', 'Plays on', { ...listed('Upper|Lower|Pedal'), help: 'With the split on.' }], 2: ['Part', 'Octave', around(64)],
    9: ['Playing', 'Fine tune', { ...around(64), help: 'In cents.' }], 10: ['Playing', 'Voice', listed('Mono|Poly|Mono legato')], 11: ['Playing', 'Bend range', { help: 'In semitones.' }], 12: ['Playing', 'Portamento', OFF_ON], 13: ['Playing', 'Portamento time'], 164: ['Playing', 'Expression pedal', OFF_ON],
    21: ['Part', 'Reverb'], 24: ['Effect', 'Effect', OFF_ON],
  },
  rhythm: {
    0: ['Rhythm', 'Rhythm level'], 3: ['Rhythm', 'Accent'], 4: ['Rhythm', 'Grid', listed('1/4|1/8|1/8 light swing|1/8 heavy swing|1/12|1/16|1/16 light swing|1/16 heavy swing|1/24')], 5: ['Rhythm', 'Duration', { ...listed('30|40|50|60|70|80|90|100|120|Full'), help: 'In percent.' }],
  },
  reverb: { 0: ['Reverb', 'Type', { options: split(REVERBS).map((x, i) => [i, x]), help: 'The manual names Room, Hall, Cathedral and Spring only.' }], 1: ['Reverb', 'Level'] },
};
/** What the unit sets by itself in an ensemble part, whatever it is sent. */
const FIXED = { 6: 'Part level: the unit sets it from the ensemble level.', 7: 'Part pan: always in the middle.', 8: 'Coarse tune: always 0.' };

// ------------------------------------------------------------------ multi-effects
const FX = { type: 0x19, sens: 0x1b, assign: 0x1f, at: 0x23, params: 32, end: 0xa3 };
const FX_NAMES = split('Thru|Equalizer|Spectrum|Isolator|Low boost|Super filter|Step filter|Enhancer|Auto wah|Humanizer|Speaker simulator|Phaser|Step phaser|Multi stage phaser|Infinite phaser|Ring modulator|Step ring modulator|Tremolo|Auto pan|Step pan|Slicer|Rotary|VK rotary|Chorus|Flanger|Step flanger|Hexa-chorus|Tremolo chorus|Space-D|3D chorus|3D flanger|3D step flanger|2 band chorus|2 band flanger|2 band step flanger|Overdrive|Distortion|VS overdrive|VS distortion|Guitar amp simulator|Compressor|Limiter|Gate|Delay|Long delay|Serial delay|Modulation delay|3 tap pan delay|4 tap pan delay|Multi tap delay|Reverse delay|Shuffle delay|3D delay|Time control delay|Long time control delay|Tape echo|LoFi noise|LoFi compress|LoFi radio|Telephone|Phonograph|Pitch shifter|2 voice pitch shifter|Step pitch shifter|Reverb|Gated reverb|Overdrive > chorus|Overdrive > flanger|Overdrive > delay|Distortion > chorus|Distortion > flanger|Distortion > delay|Enhancer > chorus|Enhancer > flanger|Enhancer > delay|Chorus > delay|Flanger > delay|Chorus > flanger|Sympathetic resonance|VR chorus|VR tremolo|VR auto wah|VR phaser|Organ multi|Line drive');
const KEEP_CASE = /^(LPF|BPF|HPF|HF|LF|EQ|EP|LP|SP|Q|OD|OD-\d|JC-\d+|MS\S*|BG|SLDN|TRI|SQR|SIN|SAW\d|RND|[A-Z]|[SML](\+[SML])+|Hz|V-\d|C-\d|\d\S*)$/;
const nice = (s) => { const t = s.split(' ').map((w) => (KEEP_CASE.test(w) ? w : w.toLowerCase())).join(' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const WORDS = {
  Freq: 'Frequency', FREQ: 'frequency', 'W/F': 'wow/flutter', LoFi: 'LoFi', 'Vib/Cho': 'Vibrato/chorus', 'VIB/CHO': 'Vibrato/chorus', Sw: 'switch', Lev: 'level', LVL: 'Level', Thres: 'threshold', Wf: 'Woofer', Tw: 'Tweeter', Trans: 'transition', Deviat: 'deviation', Cho: 'Chorus', Treml: 'Tremolo', Trm: 'Tremolo', LoStp: 'Low step', HiStp: 'High step', Rt: 'rate', Hi: 'High',
  Dly: 'delay', DLY: 'delay', Dly1: 'Delay 1', Dly2: 'Delay 2', Rev: 'Reverse', Fbk: 'feedback', HFDmp: 'HF damp', Fltr: 'filter', 'F-Cutoff': 'filter cutoff', DiscNoise: 'Disc noise', Dist: 'distortion', ScratchNoise: 'Scratch noise', PreDly: 'pre delay', Bal: 'balance', Flngr: 'Flanger', Fln: 'Flanger',
  'R-Wf': 'Woofer', 'R-Tw': 'Tweeter', Sp: 'speed', Separat: 'separation', APhase: 'Anti-phase', StepRate: 'Step rate', HighRate: 'High rate', STEPRATE: 'Step rate', HIGHRATE: 'High rate', LOSTP: 'Low step', HISTP: 'High step', RT: 'rate', HI: 'High', CHO: 'Chorus', TRM: 'Tremolo', FLN: 'Flanger', FLNGR: 'Flanger', FBK: 'feedback', LEV: 'level', BAL: 'balance', DIST: 'Distortion',
};
const fxLabel = (s) => nice(s.replace(/^Band(\d) \( ?(\d+)Hz\)$/, (_, n, f) => `Band ${n}, ${f} Hz`).replace(/^Step 0?(\d+)$/, 'Step $1').replace(/^REV DLY/, 'REVERSE DLY').replace(/^(Delay|Pch|Mid|Vowel|DELAY|PCH)(\d)/, (_, w, n) => `${{ Pch: 'Pitch', PCH: 'Pitch' }[w] ?? w} ${n}`).split(' ').map((w) => WORDS[w] ?? w).join(' ')).replace(/\bhf\b/, 'HF').replace(/^Lofi/, 'LoFi').replace(/ hz$/, ' Hz');
const valueText = (s) => (WAVES[s] ?? nice(s.replace(/^(ROOM|STAGE|HALL|SWEEP)(\d)$/, '$1 $2').replace(/^(\d+)-(STAGE|STACK)$/, (x) => x.toLowerCase())));
const WAVES = { TRI: 'Triangle', SQR: 'Square', SIN: 'Sine', SAW1: 'Saw 1', SAW2: 'Saw 2', RND: 'Random', ms: 'ms' };
/** What an effect value shows. */
function look(texts, min) {
  if (typeof texts === 'number') {
    const s = fw.LISTS[texts];
    if (s === 'pan') return { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
    if (s.startsWith('mix')) return { format: (v) => `${s[3]}${100 - v}:${v}${s[4]}` };
    const l = split(s);
    return l.length > 40 ? { format: (v) => l[v - min] ?? String(v) } : { options: l.map((x, i) => [min + i, valueText(x)]) };
  }
  const [first, step, dec, sign, unit] = texts;
  if (first === min && step === 1 && !unit) return {};
  return { format: (v) => { const x = first + (v - min) * step; return (sign ? signed(x, dec) : x.toFixed(dec)) + (unit ? ` ${unit}` : ''); } };
}
const nib = (v) => [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15], typeAt = (d, at) => d[at + FX.type] * 16 + d[at + FX.type + 1];
/** The first values of a type: the four sensitivities, what they change, and the 32 parameters. */
const fxFirst = (t) => [64, 64, 64, 64, ...fw.MFX[t][1], ...range(FX.params, (k) => ZERO + (fw.MFX[t][3][k]?.[1] ?? 0)).flatMap(nib)];

// ------------------------------------------------------------------ building the objects
/** blocks: {row, key, address, section(card), fx}. Every byte of a block belongs to one parameter. */
function build(blocks) {
  const params = [], parts = [];
  let size = 0;
  for (const b of blocks) {
    const base = size, rows = fw.ROWS[b.row], length = rows.at(-1)[0] + rows.at(-1)[1], where = b.section;
    const add = (p) => {
      const q = { section: where(p.group), ...p, key: `${b.key}_${p.at}`, offset: base + p.at, address: b.address + p.at, block: b.row }, n = q.nibbles || 1;
      q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(q.address), Array.from(d.slice(q.offset, q.offset + n)));
      params.push(q);
    };
    for (const [at, n, min, top, def] of rows) {
      const max = n > 1 ? top : Math.min(top, 127), p = { at, min, max, default: def, ...(n > 1 ? { nibbles: n } : {}) }, own = LOOKS[b.row][at];
      if (b.fx && at >= FX.type && at < FX.end) { if (at === FX.type) effect(b, base, add); continue; }
      if (b.row === 'ensemble' && at >= 3 && at <= 5) { if (at === 3) tone(b, base, add); continue; }
      if (!own) { add({ ...p, group: 'Not shown', label: b.row === 'ensemble' && FIXED[at] ? FIXED[at].split(':')[0] : `Reserved ${at}`, hidden: true, help: b.row === 'ensemble' && FIXED[at] ? FIXED[at] : 'Reserved in the maker\'s map. Kept as it is.' }); continue; }
      const [group, label, extra = {}] = own, { dynamic, ...rest } = extra;
      add({ ...p, group, label, ...rest, ...(dynamic ? { dynamic: (d) => dynamic(d, base + at) } : {}) });
    }
    parts.push({ row: b.row, key: b.key, address: b.address, offset: base, size: length });
    size += length;
  }
  return { size, params, parts };
}
/** The three bank and program bytes of an ensemble part as the sound button and the tone. */
function tone(b, base, add) {
  const at = base + 3, now = (d) => at3(d[at], d[at + 1], d[at + 2]), put = (d, v) => { d[at] = v >> 14; d[at + 1] = (v >> 7) & 127; d[at + 2] = v & 127; };
  const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(b.address + 3), Array.from(d.slice(at, at + 3)));
  const groupOf = (d) => TONE_AT.get(now(d))?.[3] ?? GROUPS.length, groups = GROUPS.map(([s], i) => [i, s]);
  add({ at: 3, size: 2, group: 'Tone', label: 'Sound button', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) put(d, GROUP_TONES[v][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Other bank']] }) });
  add({ at: 5, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: GROUP_TONES[0][0][0], program: true, control: 'list', options: TONES.map((t) => [t[0], toneLabel(t)]), get: now, set: put, send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUP_TONES[g] : [[v, otherTone(v)]] }; } });
}
function effect(b, base, add) {
  const type = (d) => fw.MFX[Math.min(typeAt(d, base), fw.MFX.length - 1)];
  add({
    at: FX.type, nibbles: 2, min: 0, max: fw.MFX.length - 1, default: 0, group: 'Effect', label: 'Type', options: FX_NAMES.map((s, i) => [i, `${String(i).padStart(2, '0')} ${s}`]), relayout: true,
    help: 'A new type starts with its own first values. The unit does not choose one when the tone changes by MIDI.',
    after: (d, v) => { d.set(fxFirst(Math.min(v, fw.MFX.length - 1)), base + FX.sens); return null; },
    send: (v, ctx, d, from) => { const t = Math.min(v, fw.MFX.length - 1); return dt1(MODEL, ctx.deviceId, intToAddr(b.address + FX.type), [t >> 4, t & 15, ...(from ? d.slice(base + FX.sens, base + FX.end) : fxFirst(t))]); },
  });
  const controls = (d) => split(type(d)[2]);
  for (let i = 0; i < 4; i++) add({ at: FX.sens + i, min: 1, max: 127, default: 64, group: 'Effect controls', label: `Control ${i + 1} depth`, ...around(64), dynamic: (d) => ({ hidden: controls(d).length < 2 }), help: 'How far the control changes its setting, and which way.' });
  for (let i = 0; i < 4; i++) add({ at: FX.assign + i, fxAssign: true, min: 0, max: 16, default: 0, group: 'Effect controls', label: `Control ${i + 1} changes`, options: range(17, (k) => [k, String(k)]), dynamic: (d) => { const l = controls(d); return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, k) => [k, fxLabel(s)]) }; } });
  for (let k = 0; k < FX.params; k++) {
    add({
      at: FX.at + 4 * k, nibbles: 4, bias: ZERO, min: 0, max: Math.max(1, ...fw.MFX.map((t) => t[3][k]?.[3] ?? 0)), default: 0, group: 'Effect', label: `Parameter ${k + 1}`, fxParam: k,
      dynamic: (d) => {
        const p = type(d)[3][k];
        if (!p) return { hidden: true };
        const [name, , min, max, texts, sync] = p, v = sync ? d[base + FX.at + 4 * sync[0] + 3] : 0;
        return { label: fxLabel(name), min, max, ...look(texts, min), relayout: /^(Hz|ms)\|Note$/.test(fw.LISTS[texts] ?? ''), hidden: !!sync && v !== sync[1] };
      },
    });
  }
}
const FAV = A('10 00 00 00'), ENS = [A('10 00 20 00'), A('10 00 21 32')];
const PAGE = { Drawbars: 'organ', Percussion: 'organ', 'Vibrato and chorus': 'organ', Rotary: 'organ', Amp: 'organ', 'Ring modulator': 'organ', Organ: 'organ' };
const favBuilt = build([
  { row: 'favorite', key: 'c', address: FAV, section: () => 'common' }, { row: 'organ', key: 'o', address: A('10 00 10 00'), section: (g) => PAGE[g] ?? 'detail' }, { row: 'bars', key: 'b', address: A('10 00 12 00'), section: () => 'organ' },
  ...ENS.map((address, i) => ({ row: 'ensemble', key: `e${i + 1}`, address, fx: true, section: () => `e${i + 1}` })),
  { row: 'rhythm', key: 'r', address: A('10 00 30 00'), section: () => 'common' }, { row: 'reverb', key: 'v', address: A('10 00 42 00'), section: () => 'common' },
]);
const sysBuilt = build([{ row: 'common', key: 's', address: 0, section: () => 'system' }, { row: 'eq', key: 'q', address: A('00 00 02 00'), section: () => 'eq' }, { row: 'vlink', key: 'l', address: A('00 00 04 00'), section: () => 'system' }]);
const liveBuilt = build([{ row: 'modify', key: 'm', address: A('00 00 06 00'), section: () => 'live' }]);
/** The sound controllers of the ensemble parts. The unit takes them on the channel of a part and never reports them; they follow the DT1 bytes. */
const SHAPE_CC = [['Cutoff', 74], ['Resonance', 71], ['Attack time', 73], ['Decay time', 75], ['Release time', 72], ['Vibrato rate', 76], ['Vibrato depth', 77], ['Vibrato delay', 78]];
const partChannel = (ctx, i) => (ctx?.loaded?.has('system') ? ctx.data.system[8 + i] & 15 : 3 + i);
const shape = [0, 1].flatMap((i) => SHAPE_CC.map(([label, cc], k) => ({
  key: `t${i + 1}_${cc}`, section: 'live', group: `Ensemble ${i + 1} sound`, label, offset: liveBuilt.size + 8 * i + k, min: 0, max: 127, default: 64, ...around(64), help: `MIDI controller ${cc}, on top of the tone.`,
  send: (v, ctx) => [0xb0 | partChannel(ctx, i), cc, v],
})));
liveBuilt.params.push(...shape); liveBuilt.size += shape.length;
const BUILT = { favorite: favBuilt, system: sysBuilt, live: liveBuilt };
const LABEL = { favorite: 'Favorite', system: 'System', live: 'Controls' };
const [COMMON, ORGAN, BARS, E1, E2, , REV] = favBuilt.parts;
const param = (key) => favBuilt.params.find((p) => p.key === key);
/** Values the OS can work with: a multi-effects number it does not know stops the unit, and others are kept as they come. */
function safe(built, data) {
  const d = Uint8Array.from(data);
  for (const p of built.params) {
    if (p.get) continue;
    const type = fw.MFX[typeAt(d, (p.offset >= E2.offset ? E2 : E1).offset)], q = type?.[3][p.fxParam];
    if (p.fxAssign) hold(d, p, 0, split(type[2]).length - 1, 0); else if (p.fxParam !== undefined) { hold(d, p, ZERO + (q?.[2] ?? 0), ZERO + (q?.[3] ?? 0), ZERO + (q?.[1] ?? 0)); } else hold(d, p, p.min, p.max, p.default);
  }
  return d;
}
function hold(d, p, min, max, first) {
  const n = p.nibbles || 1;
  let v = 0;
  for (let i = 0; i < n; i++) v = n > 1 ? v * 16 + (d[p.offset + i] & 15) : d[p.offset];
  if (v < min || v > max) v = p.max === SHORT ? Math.max(min, Math.min(max, v)) : first;
  for (let i = 0; i < n; i++) d[p.offset + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v;
}
/** A new object: the first values of the OS. A new favorite is a plain organ. */
const defaults = (built) => {
  const d = new Uint8Array(built.size);
  for (const p of built.params) { if (p.fxParam !== undefined) continue; if (p.get) { p.set(d, p.default); continue; } const n = p.nibbles || 1; for (let i = 0; i < n; i++) d[p.offset + i] = n > 1 ? (p.default >> (4 * (n - 1 - i))) & 15 : p.default; }
  if (built === favBuilt) {
    for (const e of [E1, E2]) d.set(fxFirst(0), e.offset + FX.sens);
    d.set([8, 8, 8, 0, 0, 0, 0, 0, 0, 8, 3, 8, 0, 0, 0, 0, 0, 0, 8, 0, 0, 1, 0, 0], BARS.offset); d.set([1, 0, 0], ORGAN.offset); d[ORGAN.offset + 22] = 1; // upper part and rotary on
    d[E2.offset + 4] = 66; // strings
  }
  return d;
};

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size);
async function fetchParts(api, built) {
  const out = defaults(built);
  for (const part of built.parts) out.set(await read(api, part.address, part.size), part.offset);
  return out;
}
const writeParts = (built, data, dev) => { const d = safe(built, data); return built.parts.map((part) => dt1(MODEL, dev, intToAddr(part.address), Array.from(d.slice(part.offset, part.offset + part.size)))); };
function lay(built, d, raw) {
  const p = parseDt1(raw, MODEL);
  if (!p?.ok) return false;
  const a = addrToInt(p.addr);
  let hit = false;
  for (const part of built.parts) for (let i = Math.max(0, part.address - a); i < p.data.length && a + i < part.address + part.size; i++) { d[part.offset + a + i - part.address] = p.data[i]; hit = true; }
  return hit;
}
const kindOf = (a) => Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size)) ?? null;
const isData = (raw) => !!parseDt1(raw, MODEL);
/** The first object of a kind in a file: a dump of all favorites sends the same addresses again for each. */
const fromSyx = (kind) => (msgs) => {
  const d = defaults(BUILT[kind]), seen = new Set();
  let any = false;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1;
    if (kindOf(a) !== kind || (p.data.length > 4 && seen.has(a))) continue;
    if (p.data.length > 4) seen.add(a);
    any = lay(BUILT[kind], d, m) || any;
  }
  return any ? safe(BUILT[kind], d) : null;
};

// ------------------------------------------------------------------ the 64 favorites
const favLabel = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`;
const controlChannel = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system[12] & 15 : 15);
const recall = (ctx, i) => { const ch = controlChannel(ctx); return [[0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, i]]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map(), lie = (built, d) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
  for (const b of Object.values(BUILT)) lie(b, defaults(b));
  const favorites = range(64, (i) => {
    const d = defaults(favBuilt), g = i & 7;
    d.set(range(9, (k) => (k < 3 || k > 8 - g ? 8 : (i * (k + 1)) % 9)), BARS.offset); d[ORGAN.offset + 6] = i >> 4; d[E1.offset] = i & 1; d[E1.offset + 4] = 64 + (i % 10);
    return d;
  });
  lie(favBuilt, favorites[0]);
  let bank = 0;
  return {
    mem, favorites,
    handle(d) {
      if ((d[0] & 0xf0) === 0xb0) { if (d[1] === 0 && (d[0] & 15) === mem.get(12)) bank = d[2]; return []; }
      if ((d[0] & 0xf0) === 0xc0) { if (bank === 85 && (d[0] & 15) === mem.get(12) && d[1] < 64) lie(favBuilt, favorites[d[1]]); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x42, 0x02, 0, 0, 0, 1, 0, 0, 0xf7]];
      if (!isOurs(d)) return null;
      const p = parseDt1(d, MODEL);
      if (p) { if (p.ok) p.data.forEach((v, i) => { const a = addrToInt(p.addr) + i; if (mem.has(a) && !ENS.some((e) => a >= e + 6 && a <= e + 8)) mem.set(a, v); }); return []; }
      if (d[6] !== 0x11) return [];
      const [a, size, out] = [addrToInt(Array.from(d.slice(7, 11))), addrToInt(Array.from(d.slice(11, 15))), []];
      for (let i = 0; i < size;) { const run = []; while (i < size && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
      return out;
    },
  };
}

const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
const hex4 = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) { const k = kindOf(addrToInt(p.addr)); return `${N} DT1 ${hex4(p.addr)} (${p.data.length} bytes)${k ? `: ${LABEL[k]}` : ''}${p.ok ? '' : ' checksum error'}`; }
  if (isOurs(raw) && raw[6] === 0x11) return `${N} RQ1 ${hex4(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}`;
  return null;
}
/** A SysEx file split into the objects it holds. The favorites of a dump come one after another at the same addresses. */
function libraryItems(msgs) {
  const items = [], open = {};
  let favorites = 0;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1, kind = kindOf(a) ?? 'other';
    if (!open[kind] || (kind === 'favorite' && p.data.length > 4 && open[kind].seen.has(a))) {
      if (kind === 'favorite') favorites++;
      open[kind] = { key: kind === 'favorite' ? `favorite ${favorites}` : kind, label: kind === 'favorite' ? `Favorite ${favorites}` : LABEL[kind] ?? 'Other messages', object: kind === 'other' ? null : kind, name: '', msgs: [], seen: new Set() };
      items.push(open[kind]);
    }
    open[kind].msgs.push(m); open[kind].seen.add(a);
  }
  return items.map(({ seen, ...it }) => it);
}

// ------------------------------------------------------------------ the editor
const TR = vr700Translator({ built: favBuilt, defaults, safe: (d) => safe(favBuilt, d), COMMON, ORGAN, BARS, ENSEMBLE: [E1, E2], REV, TONES, TONE_AT, FX_NAMES, FX, fxFirst, REVERB });
const syx = (kind) => {
  const built = BUILT[kind];
  return {
    init: () => defaults(built), params: built.params, size: built.size, cols: 3,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchParts(api, built),
  };
};
const ask = (kind) => (ctx) => BUILT[kind].parts.map((p) => rq1(MODEL, ctx.deviceId, intToAddr(p.address), p.size));
const step = (kind) => ({ accept: isData, expect: BUILT[kind].parts.length });
const barRow = (label, first, n) => ({ label, keys: range(n, (i) => `b_${first + i}`) });
const SHAPE_NOTE = { envelope: false, note: 'The unit does not report these. They stay on when you load another favorite.' };
const EFFECT_NOTE = { note: 'Effects with 16 steps show them as bars: the strength of each step.' };

const def = {
  unitSetup: [
    { name: 'Device ID', value: '17', where: '[FUNCTION/ENTER], [+] to the MIDI group, then [E.PIANO]', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Receive Program Change Switch', value: 'ON', where: '[FUNCTION/ENTER], [+] to the MIDI group, then [SYNTH PAD]', need: 'loading the favorites of the unit.', more: 'It is ON when the unit leaves the factory. Press [WRITE], then [FUNCTION/ENTER], to keep a change.' },
    { name: 'MIDI Thru Switch', value: 'OFF', where: '[FUNCTION/ENTER], [+] to the MIDI group, then [CHOIR/SCAT]', need: 'clean answers from the unit.', more: 'When it is ON, the unit sends back what this editor sends.' },
  ],
  coverage: 'Edits the sound that plays: organ, ensemble parts, effects, reverb and rhythm, with the system settings. Reads all 64 favorites; only the [WRITE] button of the unit stores them. Checked with its own OS 1.08 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 40,
  // the unit loads a whole favorite, or a tone
  gapAfter: (raw) => { if ((raw[0] & 0xf0) === 0xc0) return 500; const p = parseDt1(raw, MODEL); return p && ENS.some((e) => addrToInt(p.addr) <= e + 5 && addrToInt(p.addr) + p.data.length > e + 3) ? 150 : 0; },
  speedTest: { target: { object: 'favorite', label: 'Favorite' } },
  describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x42 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  fullDump: [
    { request: 'Favorite being played', ...step('favorite') }, { request: 'System', ...step('system') }, { request: 'Controls', ...step('live') },
    ...range(64, (i) => ({ label: `Favorite ${favLabel(i)}`, entry: `Favorites, bank ${(i >> 3) + 1}`, group: 'Favorites', bytes: (ctx) => [...recall(ctx, i), ...ask('favorite')(ctx)], ...step('favorite'), seconds: 2 })),
  ],
  // reading the favorites plays them one after another: put back what played before
  afterFullDump: async ({ ctx, results, send }) => {
    if (!results.slice(3).some((r) => r?.messages?.length)) return;
    const d = fromSyx('favorite')([results[0]?.messages ?? []].flat());
    if (d) for (const m of writeParts(favBuilt, d, ctx.deviceId)) await send(m);
  },
  objects: [
    {
      key: 'favorite', page: 'Favorite', icon: '♫', label: 'Favorite', autoLoad: true, ...syx('favorite'), category: () => 'organ', name: () => '',
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'organ', label: 'Organ' }, { key: 'detail', label: 'Organ details' }, { key: 'e1', label: 'Ensemble 1' }, { key: 'e2', label: 'Ensemble 2' }, { key: 'common', label: 'Keyboard and reverb' }],
      layout: [
        { group: 'Drawbars', wide: true, rows: [barRow('Upper', 0, 9), barRow('Lower', 9, 9), barRow('Pedal', 18, 2)] },
        ...['Percussion', 'Vibrato and chorus', 'Rotary', 'Amp', 'Ring modulator', 'Organ', 'Tone wheels', 'Percussion levels', 'Amp tone', 'Rotary woofer', 'Rotary tweeter', 'Rotary cabinet', 'Tone', 'Part', 'Playing', 'Effect', 'Effect controls', 'Keyboard', 'Ensemble', 'Reverb', 'Rhythm', 'D Beam'].map((group) => ({ group })),
      ],
      groupInfo: { Drawbars: { note: '0 is pushed in, 8 is pulled out.' }, Effect: EFFECT_NOTE, Ensemble: { note: 'For both ensemble parts.' } },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(favBuilt, d, ctx.deviceId) },
      note: 'Edits the sound that plays, heard at once. To keep it, hold [WRITE] on the unit and press a FAVORITE button [1]-[8].',
      generator: { exclude: ['Keyboard', 'Rhythm', 'D Beam'], parts: [{ key: 'organ', label: 'Organ', sections: ['organ', 'detail'] }, { key: 'e1', label: 'Ensemble 1', sections: ['e1'] }, { key: 'e2', label: 'Ensemble 2', sections: ['e2'] }, { key: 'common', label: 'Reverb', sections: ['common'] }] },
      slots: {
        label: 'Favorites', banks: () => range(8, (b) => [b, `Bank ${b + 1}`]), count: () => 8, slotLabel: (bank, i) => `${bank + 1}-${i + 1}`, name: () => '',
        recall: (bank, i, ctx) => recall(ctx, 8 * bank + i),
        fetch: async (api, bank, i) => { await api.send(recall(api.ctx, 8 * bank + i)); await sleep(api.g?.demo ? 0 : 700); return fetchParts(api, favBuilt); },
        writable: () => false, scannable: () => false, note: () => 'A favorite has a number, not a name. Edit loads it on the unit and reads it here.',
      },
    },
    {
      key: 'live', page: 'Controls', icon: '▷', label: 'Controls', mainlib: false, autoLoad: true, ...syx('live'), sections: [{ key: 'live', label: 'Controls' }],
      groupInfo: { 'Ensemble 1 sound': SHAPE_NOTE, 'Ensemble 2 sound': SHAPE_NOTE },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => [...writeParts(liveBuilt, d, ctx.deviceId), ...shape.map((p) => p.send(d[p.offset], ctx))] },
      note: 'Heard at once. No favorite holds these.',
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system'), sections: [{ key: 'system', label: 'System' }, { key: 'eq', label: 'Equalizer' }],
      layout: ['Tuning and level', 'Keyboard', 'Pedals and D Beam', 'MIDI', 'V-LINK', 'Equalizer', 'Low', 'Mid 1', 'Mid 2', 'High', 'MIDI channel'].map((group) => ({ group })),
      groupInfo: { Equalizer: { note: 'For the whole unit. The panel edits the low, the first mid and the high band.' } },
      note: 'Heard at once. To keep the settings, press [FUNCTION/ENTER], [WRITE], then [FUNCTION/ENTER] on the unit.',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS.length, section: (i) => `ch${i}`, partLabel: (i) => PARTS[i], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }],
        note: 'Each part needs a channel of its own. Only Control may share one with an organ part. Control selects the favorites.',
      },
    },
  ],
  requests: [{ label: 'Favorite being played', bytes: ask('favorite') }, { label: 'System', bytes: ask('system') }, { label: 'Controls', bytes: ask('live') }],
  _test: { SHAPE: shape, MODEL, BUILT, TONES, GROUPS, FX, FX_NAMES, LOOKS, PARTS, defaults, safe, writeParts, fxFirst, fxLabel, look, recall, param, E1, E2, ORGAN, BARS, REV, COMMON, ENS },
};
export default def;
