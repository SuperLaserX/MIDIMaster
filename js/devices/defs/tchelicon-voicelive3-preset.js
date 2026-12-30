// TC-Helicon VoiceLive 3: the controls of a preset and of the setup, arranged like the pages of the unit, and the translator. The ranges and the
// texts of the values are in tchelicon-voicelive3-table.js.
import { emptyReport } from '../../core/mainlib/common.js';
import { programChoices } from '../generic/program-list.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, PRESETS, SIZE, STEPS, clampTo, clean, countOf, initPreset, nameOf, opts, range, setCount, setName, setSetup, setTags, setVal, setupVal, tagsOf, textFor, textsOf, val } from './tchelicon-voicelive3-common.js';
import { PRESET, SETUP, STYLES } from './tchelicon-voicelive3-table.js';

export const FAMILY = 'tchelicon-voicelive3', KEYS = 'C C# D D# E F F# G G# A A# B'.split(' ');
/** The bits of the tags. */
export const TAGS = ['Favorite', 'Showcase', 'Songs and artists', 'Pop', 'Rock', 'Alternative', 'Country', 'Hip hop, rap', 'EDM', 'Echo', 'Doubling', 'Reverb', 'Harmony', 'Hardtune', 'Megaphone', 'Extreme', 'Character', 'Clean guitar', 'Overdrive guitar', 'Acoustic guitar', 'Blues'];

// ------------------------------------------------------------------ from the table to a control
const numberIn = (t) => { const m = /-?\d+(?:[.,]\d+)?/.exec(String(t).replace(/\u2212/g, '-')); if (!m) return null; const v = parseFloat(m[0].replace(',', '.')), s = String(t).toLowerCase(); return /\d\s*k/.test(s) ? 1000 * v : v; };
/** What somebody types: a text of the display, or a number near one. */
function parser(row) {
  const [, lo, hi, , t] = row, l = textsOf(row);
  if (!l) return (x) => { const v = numberIn(x); return v === null ? null : clampTo(t === '#hz100' ? 100 * v : t === '#ms10' ? v / 10 : v, lo, hi); };
  const seconds = (x) => /\d\s*s\b/i.test(x), num = l.map((x) => { const v = numberIn(x); return v === null ? null : seconds(x) ? 1000 * v : v; }), inSeconds = l.some(seconds);
  return (x0) => { const x = String(x0).trim(), i = l.findIndex((q) => q.toLowerCase() === x.toLowerCase()); if (i >= 0) return lo + i; const pan = /^([lr])\D*(\d+)$/i.exec(x); if (pan) { const k = l.indexOf(pan[1].toUpperCase() + Number(pan[2])); return k < 0 ? null : lo + k; } let v = numberIn(x); if (v === null) return null; if (inSeconds && seconds(x)) v *= 1000; return lo + num.reduce((b, q, k) => (q !== null && (num[b] === null || Math.abs(q - v) < Math.abs(num[b] - v)) ? k : b), 0); };
}
const numeric = (l) => l.length > 12 && l.filter((t) => /^[±+-]?[\d.]+(\D{0,6})$|^[LR]\d+$/.test(t)).length > l.length / 2;
/** Two choices with the same text (the unit has two "LIVE 2") get a number. */
const unique = (l) => l.map((t, i) => (l.indexOf(t) === i ? t : `${t} (${l.slice(0, i + 1).filter((q) => q === t).length})`));
function shape(row, more) {
  const [, lo, hi, , t] = row, l = textsOf(row), out = { min: lo, max: hi, ...(lo < 0 ? { signed: true } : {}) }; if (l && l.length === 2 && l[0] === 'OFF' && l[1] === 'ON') return { options: [[0, 'Off'], [1, 'On']], ...more };
  if (l && (more.control === 'list' || !numeric(l))) return { ...(lo < 0 ? { signed: true } : {}), ...(l.length > 14 ? { control: 'list' } : {}), options: unique(l).map((x, i) => [lo + i, x]), ...more };
  return { ...out, ...(t === '#raw' ? {} : { format: (v) => textFor(row, v) }), parse: parser(row), ...more };
}

// ------------------------------------------------------------------ the preset
const P = [], at = new Map(); let section = '';
const add = (i, label, group, more = {}) => { const st = STYLES[i], p = { key: `p${i}`, label, section, group, index: i, id: PRESET[i][0] || null, ...shape(PRESET[i], more), get: (d) => val(d, i), set: (d, v) => { setVal(d, i, v); if (st) st[0].forEach((c, k) => setVal(d, c, st[1][v][k])); }, ...(st || LOADS.has(i) ? { relayout: true } : {}), ...(more.relayout ? { relayout: true } : {}) }; P.push(p); at.set(i, p); return p; };
/** Styles, tempo and what comes from the global preset: the unit then sets more values by itself, and the editor reads the edit buffer again. */
export const LOADS = new Set([0, 29, 40, 43, 52, 61, 70, 80, 83, 88, 93, 98, 103, 118, 133, 134, 135, 136, 137, 146, 150, 151, 152, 153, 164, 177, 190, 211, ...range(25).map((i) => 442 + i)]);
/** "285 On; 29 Style" and so on, into one group. */
const put = (group, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(s), i = Number(m[1]); add(i, m[2], group, more[i] || {}); });
const only = (i, ...l) => ({ dynamic: (d) => (l.includes(val(d, i)) ? {} : { hidden: true }) }), HIT = 'HIT+: only while HIT is on. HIT-: only while HIT is off', on = (i) => ({ [i]: { help: HIT } }), STYLE = 'A style also sets the values below it', LIST = { control: 'list' };

section = 'preset';
P.push({ key: 'steps', label: 'Steps', section, group: 'Preset', index: null, id: null, min: 1, max: STEPS, relayout: true, get: countOf, set: setCount, help: 'A new step begins as a copy of the last one' });
P.push({ key: 'step', label: 'Shown step', section, group: 'Preset', index: null, id: null, min: 1, max: STEPS, relayout: true, get: (d) => d[AT.shown] + 1, set: (d, v) => { d[AT.shown] = clampTo(v, 1, countOf(d)) - 1; }, dynamic: (d) => (countOf(d) > 1 ? { max: countOf(d), options: range(countOf(d)).map((i) => [i + 1, `Step ${i + 1}`]) } : { hidden: true }), help: 'The step that this page edits, and that you hear' });
put('Preset', '133 Tempo; 303 Vocal HIT at load; 304 Guitar HIT at load', { 133: { help: 'The unit can follow a global tempo or MIDI clock instead' } });
put('Vocal effects', '285 Harmony; 286 Double; 283 Delay; 284 Reverb; 282 uMod; 288 HardTune; 292 Synth; 287 Transducer; 289 Choir; 290 Rhythmic; 291 Stutter; 293 Vocal octave', Object.fromEntries([285, 286, 283, 284, 282, 288, 292, 287, 289, 290, 291, 293].map((i) => [i, { help: HIT }])));
put('Guitar effects', '300 Amp; 295 Drive; 299 Comp; 294 Wah; 296 uMod; 301 Octaver; 302 Rhythmic; 297 Delay; 298 Reverb', Object.fromEntries([300, 295, 299, 294, 296, 301, 302, 297, 298].map((i) => [i, { help: HIT }])));
put('Mix', '386 Vocal level; 338 Lead level; 339 Lead pan; 387 Guitar level; 270 Guitar pan; 281 Guitar effect sends', { 338: { help: 'An effect that is on can lower it with its own lead level' } });
TAGS.forEach((t, i) => P.push({ key: `tag${i}`, label: t, section, group: 'Tags', index: null, id: null, options: [[0, 'Off'], [1, 'On']], get: (d) => tagsOf(d) >> i & 1, set: (d, v) => setTags(d, v ? tagsOf(d) | 1 << i : tagsOf(d) & ~(1 << i)) }));

section = 'harmony';
put('Harmony', '29 Style; 357 Level; 336 Lead level; 38 Key from; 39 Key; 40 Scale; 41 Tuning; 34 Pan; 36 Gender; 37 Portamento; 35 Smooth', { 29: { help: STYLE }, 38: { help: 'NaturalPlay finds the chords by itself from what this input hears' }, 39: { help: 'For voices in Scale mode' }, 40: { help: 'For voices in Scale mode. CUST uses the page Custom harmony' }, 34: { help: 'Changes the pans of all four voices' } });
put('Humanize and vibrato', '30 Humanize style; 32 Humanize; 31 Vibrato style; 33 Vibrato'); put('Envelope', '469 Attack; 470 Release; 471 Hold release'); put('Harmony tone', '20 Low gain; 19 Low; 21 Low width; 26 Mid gain; 25 Mid; 27 Mid width; 23 High gain; 22 High; 24 High width');
section = 'voices';
range(4).forEach((v) => { const o = 42 + 9 * v, g = `Harmony voice ${v + 1}`, m = (...l) => only(o, ...l); put(g, `${o} Mode; ${o + 1} Voicing; ${o + 2} Scale step; ${o + 3} Shift; ${o + 4} Pedal; ${o + 5} Fixed note; ${340 + 2 * v} Level; ${341 + 2 * v} Pan; ${o + 7} Gender; ${o + 8} Portamento; ${o + 6} Smooth`, { [o]: { relayout: true, help: 'NATPLAY follows the chords, SCALE a key, SHIFT keeps its distance, PEDAL and FIXED hold one note' }, [o + 1]: m(1), [o + 2]: { ...m(2), control: 'list' }, [o + 3]: m(3), [o + 4]: { ...m(4), help: 'Semitones from the key' }, [o + 5]: { ...m(5), control: 'list' } }); });
section = 'custom';
/** The custom harmony: a word for each sung note, six bits for each voice, semitones with sign; 30 = no change. */
const mapGet = (d, v, n) => { const x = val(d, 305 + n) >> 6 * v & 63; return x > 30 ? x - 64 : x; }, mapSet = (d, v, n, x) => setVal(d, 305 + n, (val(d, 305 + n) & ~(63 << 6 * v)) | (x & 63) << 6 * v);
const interval = (x) => (x === 30 ? 'No change' : x ? `${x > 0 ? '+' : ''}${x}` : 'Unison');
range(4).forEach((v) => range(12).forEach((n) => P.push({ key: `map${v + 1}_${n}`, label: KEYS[n], section, group: `Voice ${v + 1} for each sung note`, index: null, id: null, signed: true, control: 'list', options: [...range(49).map((q) => [q - 24, interval(q - 24)]), [30, interval(30)]], get: (d) => mapGet(d, v, n), set: (d, x) => mapSet(d, v, n, x), dynamic: (d) => (val(d, 40) === 6 ? { help: `Semitones when you sing ${KEYS[n]}` } : { hidden: true }) })));
section = 'double';
put('Double', '80 Style; 356 Level; 337 Lead level; 81 Humanize style; 82 Humanize', { 80: { help: STYLE } });
range(4).forEach((v) => { const o = 83 + 5 * v; put(`Double voice ${v + 1}`, `${o} Voicing; ${o + 4} Shift, cents; ${348 + 2 * v} Level; ${349 + 2 * v} Pan; ${o + 2} Gender; ${o + 1} Portamento; ${o + 3} Smooth`); });
put('Choir', '78 Style; 79 Level; 359 Lead to choir; 360 Harmony to choir');
const mod = (group, o, l) => put(group, `${o} Style; ${l[0]} Level; ${o + 7} Speed; ${o + 10} Detune; ${o + 11} Depth; ${l[1]} Width; ${o + 8} Phase; ${o + 9} Wave; ${o + 14} Invert phase; ${o + 1} Delay left; ${o + 2} Delay right; ${o + 3} Feedback left; ${o + 5} Feedback right; ${o + 4} Left to right; ${o + 6} Right to left; ${o + 12} Low cut; ${o + 13} High cut${l[2]}`, { [o]: { help: STYLE } });
section = 'umod'; mod('uMod', 103, [373, 374, '']); put('Sends to uMod', '333 Lead level; 361 Lead; 362 Harmony; 363 Choir');
section = 'delay';
const echo = (g, o, l) => { const time = { dynamic: (d) => (val(d, o + 1) ? { hidden: true } : {}) }, div = { control: 'list', dynamic: (d) => (val(d, o + 1) ? {} : { hidden: true }) }; put(g, `${o} Style; ${l[0]} Level; ${o + 1} Time from; ${o + 4} Time left; ${o + 5} Time right; ${o + 2} Division left; ${o + 3} Division right; ${o + 10} Feedback; ${o + 6} Feedback left; ${o + 7} Feedback right; ${o + 8} Left to right; ${o + 9} Right to left; ${l[1]} Width`, { [o]: { help: STYLE }, [o + 1]: { relayout: true }, [o + 4]: time, [o + 5]: time, [o + 2]: div, [o + 3]: div, [o + 10]: { help: 'Scales the four feedback values' } }); };
echo('Delay', 134, [375, 376]); put('Delay filter', '146 Filter style; 147 Low cut; 148 High cut; 149 Filter at; 145 Trails'); put('Delay ducking', '169 Ducking; 170 Threshold; 171 Amount; 172 Time'); put('Sends to delay', '334 Lead level; 364 Lead; 365 Lead pan; 366 Harmony; 367 Choir; 368 uMod; 167 Pan');
section = 'reverb';
const room = (g, o, l) => put(g, `${o} Style; ${l[0]} Level; ${o + 1} Type; ${o + 2} Decay; ${o + 3} Predelay; ${o + 4} Diffusion; ${o + 5} Low color; ${o + 6} High color; ${o + 7} High factor; ${o + 8} Mod speed; ${o + 9} Mod depth; ${o + 10} Early reflections; ${o + 11} Tail level; ${o + 12} Lead mix; ${l[1]} Width`, { [o]: { help: STYLE }, [o + 1]: { control: 'list' } });
room('Reverb', 177, [377, 378]); put('Reverb ducking', '203 Ducking; 204 Threshold; 205 Amount; 206 Time'); put('Sends to reverb', '335 Lead level; 369 Lead; 370 Harmony; 371 Choir; 372 Delay');
section = 'tune';
const hand = (d) => (val(d, 272) === 1 ? {} : { hidden: true });
put('HardTune', '271 Style; 272 Key from; 273 Amount; 274 Window; 275 Rate; 276 Shift; 277 Gender; 279 Key; 280 Scale', { 271: { help: STYLE }, 272: { relayout: true }, 274: { help: 'How near the sung pitch must be to a note' }, 279: { dynamic: hand }, 280: { relayout: true, dynamic: hand, options: opts(['MAJOR', 'MINOR-NAT', 'MINOR-HAR', 'MINOR-ASC', 'CHROMATIC', 'CUSTOM']) } });
range(12).forEach((n) => P.push({ key: `note${n}`, label: KEYS[n], section, group: 'Notes of the custom scale', index: null, id: null, options: [[0, 'Off'], [1, 'On']], get: (d) => val(d, 278) >> 11 - n & 1, set: (d, v) => setVal(d, 278, v ? val(d, 278) | 1 << 11 - n : val(d, 278) & ~(1 << 11 - n)), dynamic: (d) => (val(d, 272) === 1 && val(d, 280) === 5 ? {} : { hidden: true }) }));
put('Vocal octave', '231 Style; 232 Gender; 233 Gender follows; 234 Pedal at its lowest; 235 Pedal at its highest', { 231: { help: 'What the expression pedal moves by one or two octaves' } });
section = 'synth';
put('Synth', '211 Style; 358 Level; 216 Gender; 213 Carrier; 212 Lead mix; 217 Notes from; 214 Carrier octave; 215 Carrier mix; 218 Resonance; 392 Portamento; 393 Consonants; 219 Harmonies', { 211: { help: STYLE } });
put('Transducer', '220 Style; 221 Goes to; 227 Distortion; 222 Amount; 225 Input gain; 226 Output gain; 223 Low cut; 224 High cut; 228 Presence gain; 229 Presence; 230 Presence width; 28 Gate threshold', { 220: { help: STYLE }, 227: { control: 'list' } });
section = 'rhythm';
put('Rhythmic', '317 Style; 320 Changes; 319 Depth; 318 Division; 321 Pattern', { 317: { help: STYLE }, 318: LIST }); put('Stutter', '322 Style; 323 Division; 324 Capture; 325 Direction; 326 Path', { 322: { help: STYLE }, 323: LIST });
section = 'amp';
put('Amp', '0 Amp; 263 Gain; 259 Level; 261 Circuit; 258 Sag; 260 DC offset; 262 Low cut', { 0: { help: 'An amp also sets the values below it' } }); const eq = (g, o) => put(g, `${o + 1} Low gain; ${o} Low; ${o + 2} Low width; ${o + 7} Mid gain; ${o + 6} Mid; ${o + 8} Mid width; ${o + 4} High gain; ${o + 3} High; ${o + 5} High width`);
eq('Tone before the amp', 1); eq('Tone after the amp', 10); put('Speaker', '267 Gain; 269 Frequency; 268 Width'); put('Drive', '264 Style; 266 Gain; 265 Level'); put('Compressor', '252 Style; 254 Threshold; 253 Ratio; 255 Attack; 256 Release; 257 Make-up gain', { 252: { help: STYLE } });
section = 'gtrfx'; mod('Guitar uMod', 118, [379, 380, '; 381 Dry gain']);
put('Wah', '239 Style; 249 Level; 240 Type; 246 Resonance; 242 Sensitivity; 243 Response; 244 Highest frequency; 245 High cut; 241 Order; 247 Speed, BPM; 248 Shape; 250 Pedal at its lowest; 251 Pedal at its highest', { 239: { help: STYLE } }); put('Octaver', '236 Style; 237 Mix; 238 Shift', { 236: { help: STYLE } }); put('Guitar rhythmic', '327 Style; 332 Changes; 328 Depth; 329 Division; 330 Wave', { 327: { help: STYLE }, 329: LIST });
section = 'gtrecho'; echo('Guitar delay', 150, [382, 383]); put('Guitar delay filter', '164 Filter style; 165 Low cut; 166 High cut; 161 Mod depth; 162 Mod speed; 163 Trails; 168 Pan'); put('Guitar delay ducking', '173 Ducking; 174 Threshold; 175 Amount; 176 Time');
room('Guitar reverb', 190, [384, 385]); put('Guitar reverb ducking', '207 Ducking; 208 Threshold; 209 Amount; 210 Time');
section = 'control';
const BUTTONS = ['uMOD', 'DELAY', 'REVERB', 'HIT', 'DOUBLE', 'HARMONY'], GTR = ['uMOD', 'DELAY', 'REVERB', 'HIT', 'COMP', 'DRIVE'];
const pads = (g, l, o, m) => l.forEach((t, k) => { add(o + k, `${t} does`, g, LIST); add(m + k, `${t} works`, g); }); pads('Vocal buttons', BUTTONS, 394, 406); pads('Guitar buttons', GTR, 400, 412);
put('Expression pedal', '388 Changes; 389 At its lowest; 390 At its highest', { 388: LIST }); put('Looper', '391 Load slot', { 391: LIST }); 'ABCDEFGH'.split('').forEach((t, k) => { add(418 + k, `Trigger ${t} slot`, 'Loop triggers', LIST); add(430 + k, `Trigger ${t} track`, 'Loop triggers'); });
section = 'global';
const G = '445 Harmony; 446 Double; 443 Delay; 444 Reverb; 442 uMod; 448 HardTune; 453 Synth; 447 Transducer; 451 Choir; 449 Rhythmic; 450 Stutter; 452 Vocal octave; 454 Vocal buttons'; put('From the global preset, vocal', G);
put('From the global preset, guitar', '458 Amp; 459 Drive; 460 Comp; 463 Wah; 455 uMod; 461 Octaver; 462 Rhythmic; 456 Delay; 457 Reverb; 464 Guitar buttons'); put('From the global preset, both', '465 Expression pedal; 466 Loop triggers');
export const presetParams = P, byIndex = at;
/** Values the editor keeps as they are: spare ones, a tremolo tempo that the unit shows as N/A, and the number by which the unit knows the preset. */
export const KEPT = [331, 426, 427, 428, 429, 438, 439, 440, 441, 467, 468];
export const SECTIONS = Object.entries({ preset: 'Preset', harmony: 'Harmony', voices: 'Harmony voices', custom: 'Custom harmony', double: 'Double and choir', umod: 'uMod', delay: 'Delay', reverb: 'Reverb', tune: 'HardTune', synth: 'Synth, transducer', rhythm: 'Rhythmic', amp: 'Amp and drive', gtrfx: 'Guitar effects', gtrecho: 'Guitar delay, reverb', control: 'Buttons and pedals', global: 'Global' }).map(([key, label]) => ({ key, label }));
const wide = ['Tags', 'Harmony', 'uMod', 'Delay', 'Reverb', 'HardTune', 'Notes of the custom scale', 'Synth', 'Transducer', 'Guitar uMod', 'Wah', 'Guitar delay', 'Guitar reverb', 'Vocal buttons', 'Guitar buttons', 'Loop triggers', 'Vocal effects', 'Guitar effects', ...range(4).map((v) => `Voice ${v + 1} for each sung note`)];
export const LAYOUT = [...new Set(P.map((p) => p.group))].map((group) => (wide.includes(group) ? { group, wide: true } : { group }));
export const GROUPS = { 'Voice 1 for each sung note': { wide: true, note: 'For the harmony scale CUST. The unit counts from the sung note, not from the key.' }, 'From the global preset, vocal': { note: 'On: the block comes from the global preset. The setup says which preset that is.' } };

// ------------------------------------------------------------------ the setup
export const setupParams = []; const S = (group, sec, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(s), i = Number(m[1]); setupParams.push({ key: `s${i}`, label: m[2], section: sec, group, index: i, id: SETUP[i][0] || null, get: (d) => setupVal(d, i), set: (d, v) => setSetup(d, i, v), ...shape(SETUP[i], more[i] || {}) }); });
const presetList = (off) => ({ control: 'list', options: [...(off ? [[0, 'Off']] : []), ...range(PRESETS).map((n) => [n + 1, String(n + 1)])], dynamic: (d, ctx) => ({ options: [...(off ? [[0, 'Off']] : []), ...programChoices(ctx, { object: 'preset', count: PRESETS, label: (n) => String(n + 1) }).map(([n, t]) => [n + 1, t])] }) });
S('Main mix', 'mix', '91 Voices; 77 Guitar; 78 Looper; 79 Aux; 80 Metronome; 81 USB; 136 Track; 92 Vocal reverb; 93 Guitar reverb; 123 XLR output', { 77: { dynamic: (d) => (setupVal(d, 94) ? {} : { hidden: true }), help: 'With a guitar output of variable level' } }); S('Headphone mix', 'mix', '90 Headphones; 89 Main trim; 82 Guitar trim; 83 Loop trim; 84 Metronome; 85 USB; 137 Track; 86 Aux; 87 Monitor; 88 RoomSense');
S('Limiters', 'mix', '97 Headphones; 98 Headphones attack; 99 Headphones release; 100 Room; 101 Room attack; 102 Room release; 29 Room low cut');
S('Input', 'inout', '20 Input type; 69 Mic gain; 124 Mic clip protection; 139 USB mode; 68 Lead mute; 74 Aux gain; 28 Aux vocal cancel; 76 Aux input type; 73 Monitor gain; 24 RoomSense detection; 71 RoomSense gain; 72 Digital gain; 27 Lead delay; 61 Global pitch correction'); S('Output', 'inout', '96 XLR output mode; 25 XLR output level; 140 Guitar jacks; 75 Talk trim; 26 USB output; 95 USB output trim'); S('Guitar', 'inout', '70 Input gain; 21 Phase; 60 Speaker simulation; 94 Output mode; 51 Gate threshold', { 94: { relayout: true, set: (d, v) => { setSetup(d, 94, v); if (!v) setSetup(d, 77, 0); }, help: 'VARIABLE LEVEL adds the guitar to the main mix page' } });
S('Tone', 'tone', '62 Tone; 32 Shape; 33 Warmth; 35 Compress; 36 Compressor; 37 Threshold; 38 Ratio; 39 De-ess'); S('Dynamics', 'tone', '30 Compressor threshold; 31 Compressor ratio'); S('Gate', 'tone', '49 Gate; 50 Threshold; 52 Lead attenuation; 53 Lead attack; 54 Lead release; 55 Harmony attenuation; 56 Harmony attack; 57 Harmony release'); S('Equalizer', 'tone', '34 Mode; 41 Low gain; 40 Low; 42 Low width; 47 Mid gain; 46 Mid; 48 Mid width; 44 High gain; 43 High; 45 High width');
S('MIDI', 'midi', '9 Controlled by; 19 Tempo from MIDI; 10 Input channel; 11 Output channel; 12 Input filter; 13 Output filter; 18 Transpose, octaves; 17 Pitch bend range; 16 Split note; 15 Notes that count; 58 Vibrato; 138 Send delay', { 10: { ...LIST, help: 'After a change, set the same channel for this editor' }, 11: LIST, 12: { help: 'What the unit ignores. It never ignores SysEx' }, 19: { options: [[0, 'Off'], [1, 'On']] }, 16: LIST });
S('System', 'system', '7 Key and scale; 8 Tempo; 59 NaturalPlay from; 128 RoomSense for NaturalPlay; 4 Tuning, Hz; 5 HIT; 0 Display contrast; 129 Mix screen closes after, s; 3 Tag filter; 121 All guitar effects global; 122 Global preset', { 7: { options: [[0, 'From the preset'], [1, 'Global']] }, 8: { options: [[0, 'From the preset'], [1, 'Global']] }, 122: { ...presetList(true), help: 'Where presets take the blocks that are set to Global' } });
S('Buttons', 'switches', '2 Buttons of the front', { 2: { options: [[0, 'Vocal'], [1, 'Guitar']], help: 'The layer that the button LAYER changes' } }); S('Footswitches', 'switches', '23 Footswitch jack; 22 Expression jack; 108 Switch 1; 117 Switch 1 works; 109 Switch 2; 118 Switch 2 works; 110 Switch 3; 119 Switch 3 works; 125 Switch 4; 114 Switch 4 works; 126 Switch 5; 115 Switch 5 works; 127 Switch 6; 116 Switch 6 works; 111 STEP button; 113 STEP button works', { 111: LIST }); S('Microphone buttons', 'switches', '112 Top or only button; 120 Top button works; 131 Bottom; 134 Bottom works; 132 Left; 135 Left works; 130 Right; 133 Right works'); S('Expression pedal', 'switches', '105 Changes; 106 At its lowest; 107 At its highest', { 105: LIST });
S('Looper', 'switches', '65 Loop input cycle 1; 66 Loop input cycle 2; 67 Loop input cycle 3; 63 Metronome sound; 64 Metronome level');
export const SETUP_SECTIONS = [{ key: 'mix', label: 'Mix' }, { key: 'inout', label: 'Input and output' }, { key: 'tone', label: 'Tone and gate' }, { key: 'midi', label: 'MIDI' }, { key: 'system', label: 'System' }, { key: 'switches', label: 'Switches and looper' }], SETUP_LAYOUT = [...new Set(setupParams.map((p) => p.group))].map((group) => ({ group, ...(['Input', 'Footswitches', 'Microphone buttons', 'Main mix', 'Headphone mix', 'MIDI', 'Equalizer', 'System'].includes(group) ? { wide: true } : {}) }));
/** Values of the setup the editor keeps: the preset in use, a mode that nothing in the program reads (6), the SysEx ID, the pedal calibration, spare ones. */
export const SETUP_KEPT = [1, 6, 14, 103, 104, ...range(8).map((i) => 141 + i)];

// ------------------------------------------------------------------ translator
const linear = (v) => (v <= -61 ? 0 : 10 ** (Math.min(0, v) / 20)), dB = (x) => (x > 0.001 ? clampTo(20 * Math.log10(Math.min(1, x)), -60, 0) : -61), text = (i, v) => textFor(PRESET[i], v), pan = (v) => v / 100, isOn = (d, i) => [1, 3].includes(val(d, i));
/** The value whose text is nearest to a number. */
const near = (i, x, unit = 1) => { const l = textsOf(PRESET[i]), num = (t) => { const v = numberIn(t); return v === null ? Infinity : /\ds$|\d s$/.test(t) ? 1000 * v : v; }; return PRESET[i][1] + l.reduce((b, t, k) => (Math.abs(num(t) - x * unit) < Math.abs(num(l[b]) - x * unit) ? k : b), 0); };
const ms = (t) => (/\d s$/.test(t) ? 1000 * numberIn(t) : numberIn(t));
export function toCommon(d0) {
  const d = clean(d0), e = {}; const voices = range(4).filter((v) => val(d, 42 + 9 * v)).map((v) => { const o = 42 + 9 * v; return { ...(val(d, o) === 3 ? { semitones: val(d, o + 3) } : val(d, o) === 1 ? { semitones: [-24, -12, -12, -7, -4, 0, 4, 7, 12][val(d, o + 1)] } : {}), level: linear(val(d, 340 + 2 * v)), pan: pan(val(d, 341 + 2 * v)), formant: val(d, o + 7) / 50 }; });
  if (isOn(d, 285)) e.harmonizer = { type: val(d, 42) === 3 ? 'Shift' : val(d, 42) === 2 ? 'Scale' : 'Chord', level: linear(val(d, 357)), voices };
  const mods = (i, o, l) => (isOn(d, i) ? { type: text(o, val(d, o)), rate: val(d, o + 7) / 100, depth: val(d, o + 11) / 100, level: linear(val(d, l)) } : null), echo1 = (i, o, l) => (isOn(d, i) ? { type: 'DELAY', time: val(d, o + 4) / 1000, feedback: val(d, o + 10) / 100, level: linear(val(d, l)) } : null), hall = (i, o, l) => (isOn(d, i) ? { type: text(o + 1, val(d, o + 1)), time: ms(text(o + 2, val(d, o + 2))) / 1000, level: linear(val(d, l)) } : null);
  const c = mods(282, 103, 373) || mods(296, 118, 379), y = echo1(283, 134, 375) || echo1(297, 150, 382), r = hall(284, 177, 377) || hall(298, 190, 384); if (c) e.chorus = c; if (y) e.delay = y; if (r) e.reverb = r; if (isOn(d, 295) || isOn(d, 300)) e.distortion = { type: isOn(d, 300) ? text(0, val(d, 0)) : text(264, val(d, 264)), drive: clampTo(100 * (val(d, isOn(d, 300) ? 263 : 266) + 9) / 69, 0, 100) / 100, level: 1 };
  return { model: 1, kind: 'effect', name: nameOf(d), tempo: val(d, 133), effects: e, extra: { family: FAMILY, model: FAMILY, data: Array.from(d.subarray(0, AT.values + 4 * PRESET.length * countOf(d))), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length > AT.values && x.data.length <= SIZE) { r.mapped.push('Preset (exact)'); return { data: clean(Uint8Array.from(x.data)), report: tidy(r) }; }
  const d = clean(base || initPreset()), fx = c?.effects || {}, used = new Set(), level = (i, q) => { if (Number.isFinite(q)) setVal(d, i, dB(q)); }, h = fx.harmonizer, voices = Array.isArray(h?.voices) ? h.voices.slice(0, 4) : [];
  if (voices.some((v) => typeof v?.semitones === 'number')) { range(4).forEach((v) => { const q = voices[v], o = 42 + 9 * v; setVal(d, o, q && (q.level ?? 1) > 0 ? 3 : 0); if (!q) return; setVal(d, o + 3, clampTo(q.semitones ?? 0, -24, 24)); level(340 + 2 * v, q.level ?? 1); if (Number.isFinite(q.pan)) setVal(d, 341 + 2 * v, clampTo(100 * q.pan, -100, 100)); if (Number.isFinite(q.formant)) setVal(d, o + 7, clampTo(50 * q.formant, -50, 50)); }); setVal(d, 285, 1); level(357, h.level); used.add('harmonizer'); (/shift/i.test(h.type || '') ? r.mapped : r.approximated).push('Harmony: the voices as fixed shifts'); }
  if (fx.reverb) { const q = fx.reverb, l = textsOf(PRESET[178]), k = l.findIndex((t) => t.toLowerCase() === String(q.type || '').toLowerCase()), t = String(q.type || ''); setVal(d, 284, +((q.level ?? 1) > 0)); setVal(d, 178, k >= 0 ? k : /plate/i.test(t) ? 9 : /spring/i.test(t) ? 13 : /room|studio/i.test(t) ? 5 : /cathedral/i.test(t) ? 2 : 0); if (Number.isFinite(q.time)) setVal(d, 179, near(179, 1000 * q.time)); level(377, q.level); used.add('reverb'); r.approximated.push('Reverb: type, time and level'); }
  if (fx.delay) { const q = fx.delay; setVal(d, 283, +((q.level ?? 1) > 0)); setVal(d, 135, 0); if (Number.isFinite(q.time)) [138, 139].forEach((i) => setVal(d, i, clampTo(1000 * q.time, 0, 2500))); if (Number.isFinite(q.feedback)) setVal(d, 144, clampTo(100 * q.feedback, 0, 100)); level(375, q.level); used.add('delay'); r.approximated.push('Delay: time, feedback and level'); }
  if (fx.chorus) { const q = fx.chorus; setVal(d, 282, +((q.level ?? 1) > 0)); if (Number.isFinite(q.rate)) setVal(d, 110, clampTo(100 * q.rate, 5, 1000)); if (Number.isFinite(q.depth)) setVal(d, 114, clampTo(100 * q.depth, PRESET[114][1], PRESET[114][2])); level(373, q.level); used.add('chorus'); r.approximated.push('Chorus: speed, depth and level'); }
  if (Number.isFinite(c?.tempo)) setVal(d, 133, clampTo(c.tempo, 45, 300)); for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that a vocal effects unit has: the preset keeps its values');
  return { data: clean(d), report: tidy(r) };
}
