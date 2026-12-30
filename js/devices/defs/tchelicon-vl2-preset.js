// TC-Helicon VoiceLive 2 and VoiceLive Rack: the controls of a preset and of the setup, arranged like the pages of the units, and the translator, for a
// unit of tchelicon-vl2-common.js. Numbers of parameters are roles: those of the VoiceLive 2, from 2000 those that only the Rack has.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, STEPS, clampTo, countOf, nameOf, range, setName, setTags, tagsOf } from './tchelicon-vl2-common.js';

export const FAMILY = 'tchelicon-vl2', KEYS = 'C C# D D# E F F# G G# A A# B'.split(' ');
/** The bits of the tags. */
export const TAGS = ['Harmony above', 'Harmony below', 'Harmony above and below', 'Harmony notes', 'Choir', 'Octaves', 'Double', 'Big vocals', 'Ambience long', 'Ambience short', 'Tap delay', 'Modulation', 'Wet', 'Dry', 'Hardtune', 'Megaphone', 'Distortion', 'Extreme', 'Character', 'Correct', 'Simple', 'Covers', 'No harmony', 'User'];
/** The unit then sets more values by itself, and the editor reads the edit buffer again. */
export const LOADS = new Set([77, 78, 79, 80, 106, 107, 160, 236, 274, 276, 279, 280, 289, 801, 975, 3030]);
/** The same in the setup. The last three change the preset in use instead: its NaturalPlay, the lead level, the harmony. */
export const SETUP_LOADS = new Set([237, 290, 2295, 3034]), SETUP_TOUCHES = new Set([865, 873, 974]);
/** Values the editor keeps as they are: the level of the lead that the unit works out, a word without a use, spare ones. */
export const KEPT = [198, 955, ...range(7).map((i) => 1008 + i), ...range(9).map((i) => 3047 + i)];
/** Of the setup: the SysEx ID, the calibration, the preset in use, marks of the program, switches without a page, spare ones. The Rack also has the words for an expression pedal, but shows them nowhere. */
export const SETUP_KEPT = [855, 950, 952, 1000, 2920, ...range(9).map((i) => 3056 + i)];

// ------------------------------------------------------------------ from the table to a control
export const numberIn = (t) => { const m = /-?\d+(?:[.,]\d+)?/.exec(String(t).replace(/\u2212/g, '-')); if (!m) return null; const v = parseFloat(m[0].replace(',', '.')), s = String(t).toLowerCase(); return /\d\s*k/.test(s) ? 1000 * v : v; };
/** What somebody types: a text of the display, or a number near one. */
function parser(row, l) {
  const [, lo, hi] = row;
  if (!l) return (x) => { const v = numberIn(x); return v === null ? null : clampTo(v, lo, hi); };
  const seconds = (x) => /\d\s*s\b/i.test(x), num = l.map((x) => { const v = numberIn(x); return v === null ? null : seconds(x) ? 1000 * v : v; }), inSeconds = l.some(seconds);
  return (x0) => { const x = String(x0).trim(), i = l.findIndex((q) => q.toLowerCase() === x.toLowerCase()); if (i >= 0) return lo + i; const pan = /^([lr])\D*(\d+)$/i.exec(x); if (pan) { const k = l.indexOf(pan[1].toUpperCase() + Number(pan[2])); return k < 0 ? null : lo + k; } let v = numberIn(x); if (v === null) return null; if (inSeconds && seconds(x)) v *= 1000; return lo + num.reduce((b, q, k) => (q !== null && (num[b] === null || Math.abs(q - v) < Math.abs(num[b] - v)) ? k : b), 0); };
}
const numeric = (l) => l.length > 12 && l.filter((t) => /^[±+-]?[\d.]+(\D{0,6})$|^[LR]\d+$/.test(t)).length > l.length / 2;
/** Two choices with the same text (the unit has two "LIVE 2") get a number. */
const unique = (l) => l.map((t, i) => (l.indexOf(t) === i ? t : `${t} (${l.slice(0, i + 1).filter((q) => q === t).length})`));
export function shape(u, row, more) {
  const [, lo, hi, , t] = row, l = u.textsOf(row), out = { min: lo, max: hi, ...(lo < 0 ? { signed: true } : {}) }; if (l && l.length === 2 && l[0] === 'OFF' && l[1] === 'ON') return { options: [[0, 'Off'], [1, 'On']], ...more };
  if (l && (more.control === 'list' || !numeric(l))) return { ...(lo < 0 ? { signed: true } : {}), ...(l.length > 14 ? { control: 'list' } : {}), options: unique(l).map((x, i) => [lo + i, x]), ...more };
  return { ...out, ...(t === '#raw' ? {} : { format: (v) => u.textFor(row, v) }), parse: parser(row, l), ...more };
}

const opts2 = (l) => l.map((t, i) => [i, t === 'ON' ? 'On' : 'Off']);
/** The controls of a unit u = makeUnit(...). rack: the VoiceLive Rack. */
export function makeControls(u, rack) {
  const { PRESET, SETUP, at, atSetup, get, put: putIn, val, setVal, setupVal, setSetup, textsOf, textFor, clean, initPreset, setCount, SIZE } = u;
  const P = [], byRole = new Map(); let section = '';
  const add = (role, label, group, more = {}) => { const i = at(role); if (i === undefined) return; const p = { key: `p${role}`, label, section, group, index: i, id: PRESET[i][0], ...shape(u, PRESET[i], more), get: (d) => val(d, i), set: (d, v) => setVal(d, i, v), ...(LOADS.has(role) ? { relayout: true } : {}) }; P.push(p); byRole.set(role, p); };
  /** "893 Harmony; 77 Style" and so on, into one group. */
  const put = (group, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(s), role = Number(m[1]); add(role, m[2], group, more[role] || {}); });
  const STYLE = 'A style also sets the values below it', LIST = { control: 'list' }, ONOFF = { options: [[0, 'Off'], [1, 'On']] }, on = (l) => Object.fromEntries(l.map((i) => [i, ONOFF])), onlyIf = (role, l, more = {}) => ({ ...more, dynamic: (d) => (l.includes(get(d, role)) ? {} : { hidden: true }) }), harm = (l, more) => onlyIf(105, l, more), many = (l, m) => Object.fromEntries(l.map((i) => [i, m]));

  section = 'preset';
  P.push({ key: 'steps', label: 'Steps', section, group: 'Preset', index: null, id: null, min: 1, max: STEPS, relayout: true, get: countOf, set: setCount, help: 'A new step begins as a copy of the last one' });
  P.push({ key: 'step', label: 'Shown step', section, group: 'Preset', index: null, id: null, min: 1, max: STEPS, relayout: true, get: (d) => d[AT.shown] + 1, set: (d, v) => { d[AT.shown] = clampTo(v, 1, countOf(d)) - 1; }, dynamic: (d) => (countOf(d) > 1 ? { max: countOf(d), options: range(countOf(d)).map((i) => [i + 1, `Step ${i + 1}`]) } : { hidden: true }), help: 'The step that this page edits, and that you hear' });
  put('Preset', '276 Tempo; 212 Lead pan; 885 Lead effect sends; 886 ' + (rack ? 'Mic control' : 'Shortcut; 953 Expression pedal'), { 276: { help: 'The setup can use one tempo for all presets' }, 886: { ...LIST, help: rack ? 'What the button of an MP-75 microphone does' : 'What the button beside the display does' }, 953: LIST });
  put('Effects', '890 uMod; 891 Delay; 892 Reverb; 893 Harmony; 894 Double; 895 FX; 896 Transducer; 898 HardTune; 957 Rhythmic; 897 Choir', { ...on([890, 891, 892, 893, 894, 895]), 895: { ...ONOFF, help: `Transducer, HardTune and Rhythmic work only with this on${rack ? '. The Rack switches it on when it loads a preset' : ''}` }, 897: { help: 'Works with Harmony' } });
  put('Lead level with an effect on', '874 uMod; 875 Delay; 876 Reverb; 877 Harmony; 878 Double; 879 None');
  TAGS.forEach((t, i) => P.push({ key: `tag${i}`, label: t, section, group: 'Tags', index: null, id: null, options: [[0, 'Off'], [1, 'On']], get: (d) => tagsOf(d) >> i & 1, set: (d, v) => setTags(d, v ? tagsOf(d) | 1 << i : tagsOf(d) & ~(1 << i)) }));

  section = 'harmony';
  put('Harmony', '105 NaturalPlay; 77 Style; 80 Shift style; 78 Notes style; 79 Notes style, four channels; 191 Level; 106 Key; 107 Scale; 132 Guitar chords; 110 Tuning; 138 Hold release; 131 Latch; 171 Doubling; 192 Doubling level', { 105: { relayout: true, help: 'Where the harmony gets its notes. The setup can choose one for all presets' }, 77: harm([0, 1, 2, 3, 4], { help: STYLE }), 80: harm([5], { help: STYLE }), 78: harm([6], { help: STYLE }), 79: harm([7], { help: STYLE }), 106: harm([4], { help: 'The setup can use one key and scale for all presets. Then the unit takes no other here' }), 107: harm([4], { help: 'CUST uses the page Custom harmony' }), 132: harm([0, 1]) });
  put('Humanize and vibrato', '81 Humanize style; 83 Humanize; 82 Vibrato style; 84 Vibrato'); put('Choir', '87 Style; 88 Level'); put('Note envelope', '133 Attack, ms; 135 Release, ms; 141 Notes extension', many([133, 135, 141], harm([6, 7]))); put('All notes', '156 Pan; 158 Gender; 159 Portamento; 157 Smooth', many([156, 157, 158, 159], harm([6])));
  put('Harmony tone', '40 Low gain; 43 Low; 46 Mid gain; 49 Mid; 52 Mid width; 55 High gain; 58 High');
  section = 'voices';
  range(4).forEach((v) => { const g = `Harmony voice ${v + 1}`, not = harm([0, 1, 2, 3, 4, 5, 7]); put(g, `${111 + v} Voicing; ${115 + v} Scale step; ${119 + v} Shift; ${199 + v} Level; ${213 + v} Pan; ${142 + v} Gender; ${146 + v} Portamento; ${127 + v} Smooth`, { [111 + v]: harm([0, 1, 2, 3]), [115 + v]: harm([4], LIST), [119 + v]: harm([5], { help: 'Semitones' }), ...many([199 + v, 213 + v, 142 + v, 146 + v, 127 + v], not) }); });
  section = 'custom';
  /** The custom harmony: two words for each sung note, six bits for each voice, semitones with sign; 30 = no change. */
  const cell = (v, n) => [(v < 2 ? 924 : 936) + n, v % 2 ? 0 : 6], mapGet = (d, v, n) => { const [r, s] = cell(v, n), x = get(d, r) >> s & 63; return x > 30 ? x - 64 : x; }, mapSet = (d, v, n, x) => { const [r, s] = cell(v, n); putIn(d, r, (get(d, r) & ~(63 << s)) | (x & 63) << s); };
  const interval = (x) => (x === 30 ? 'No change' : x ? `${x > 0 ? '+' : ''}${x}` : 'Unison');
  range(4).forEach((v) => range(12).forEach((n) => P.push({ key: `map${v + 1}_${n}`, label: KEYS[n], section, group: `Voice ${v + 1} for each sung note`, index: at(cell(v, n)[0]), id: PRESET[at(cell(v, n)[0])][0], part: true, signed: true, control: 'list', options: [...range(49).map((q) => [q - 24, interval(q - 24)]), [30, interval(30)]], get: (d) => mapGet(d, v, n), set: (d, x) => mapSet(d, v, n, x), dynamic: (d) => (get(d, 105) === 4 && get(d, 107) === 6 ? { help: `Semitones when you sing ${KEYS[n]}` } : { hidden: true }) })));
  section = 'double';
  put('Double', '160 Style; 193 Level; 161 Humanize style; 162 Humanize', { 160: { help: STYLE } });
  range(4).forEach((v) => put(`Double voice ${v + 1}`, `${207 + v} Level; ${221 + v} Pan; ${1003 + v} Gender; ${167 + v} Portamento; ${163 + v} Smooth`));
  section = 'umod';
  put('uMod', '236 Style; 226 Level; 231 Width; 246 Speed; 272 Invert phase; 242 Depth left; 244 Depth right; 238 Detune left; 240 Detune right; 252 Delay left; 254 Delay right; 256 Feedback left; 258 Feedback right; 260 Cross feedback left; 262 Cross feedback right; 248 Phase; 250 Wave; 264 Low cut left; 266 Low cut right; 268 High cut left; 270 High cut right', { 236: { help: STYLE } }); put('Sends to uMod', '175 Lead; 176 Harmony');
  section = 'delay';
  put('Delay', '274 Style; 227 Level; 232 Width; 275 Time from; 277 Time left; 278 Time right; 279 Division left; 280 Division right; 281 Feedback left; 282 Feedback right; 283 Left to right; 284 Right to left; 285 Low cut left; 286 Low cut right; 287 High cut left; 288 High cut right; 1007 Trails', { 274: { help: STYLE }, 279: LIST, 280: LIST, 277: { help: 'A division or the tempo changes it' }, 1007: { options: opts2(textsOf(PRESET[at(1007)])) } });
  put('Delay ducking', '836 Ducking; 838 Amount; 840 Time; 842 Release'); put('Sends to delay', '177 Lead; 178 Harmony; 179 uMod');
  section = 'reverb';
  put('Reverb', '289 Style; 228 Level; 233 Width; 295 Decay; 297 Predelay; 299 Diffusion; 301 Low color; 303 High color; 305 High factor; 307 Mod speed; 309 Mod depth; 311 Early reflections; 313 Tail level; 315 Lead mix', { 289: { help: STYLE } }); put('Reverb ducking', '837 Ducking; 839 Amount; 841 Time; 843 Release'); put('Sends to reverb', '181 Lead; 182 Harmony; 183 Delay');
  section = 'fx';
  put('Transducer', '801 Style; 802 Goes to; 808 Distortion; 803 Amount; 806 Input gain; 807 Output gain; 804 Low cut; 805 High cut; 823 Presence gain; 824 Presence; 825 Presence width; 63 Gate threshold; 64 Gate', { 801: { help: STYLE }, 808: LIST });
  const hand = (d) => (get(d, 826) === 1 ? {} : { hidden: true });
  put('HardTune', '826 Key from; 827 Amount; 828 Window; 829 Rate; 830 Shift; 954 Key; 834 Scale', { 826: { relayout: true }, 828: { help: 'How near the sung pitch must be to a note' }, 954: { options: KEYS.map((t, i) => [i, t]), dynamic: hand }, 834: { relayout: true, dynamic: hand } });
  range(12).forEach((n) => P.push({ key: `note${n}`, label: KEYS[n], section, group: 'Notes of the custom scale', index: at(948), id: PRESET[at(948)][0], part: true, options: [[0, 'Off'], [1, 'On']], get: (d) => get(d, 948) >> 11 - n & 1, set: (d, v) => putIn(d, 948, v ? get(d, 948) | 1 << 11 - n : get(d, 948) & ~(1 << 11 - n)), dynamic: (d) => (get(d, 826) === 1 && get(d, 834) === 5 ? {} : { hidden: true }) }));
  section = 'rhythm';
  put('Rhythmic', '3030 Mode; 975 Style; 976 Depth; 985 Changes; 956 Division; 986 Pattern; 987 Path; 989 Play the pattern', { 975: { help: STYLE }, 956: LIST, 986: LIST, 989: { help: 'AUDITION lets you hear the pattern alone' } }); put('Sample', '995 Loop division; 996 Capture; 998 Direction', { 995: LIST }); put('Cowbell', '958 Cowbell; 982 Level');
  if (rack) { section = 'switches'; put('Switch-3 pedal', '3031 Switch 1; 3032 Switch 2; 3033 Switch 3', many([3031, 3032, 3033], { help: 'Works when the setup does not choose the functions for all presets' })); }

  const SECTIONS = Object.entries({ preset: 'Preset', harmony: 'Harmony', voices: 'Harmony voices', custom: 'Custom harmony', double: 'Double', umod: 'uMod', delay: 'Delay', reverb: 'Reverb', fx: 'Transducer, HardTune', rhythm: 'Rhythmic', ...(rack ? { switches: 'Switches' } : {}) }).map(([key, label]) => ({ key, label }));
  const wide = ['Preset', 'Effects', 'Tags', 'Harmony', 'uMod', 'Delay', 'Reverb', 'HardTune', 'Notes of the custom scale', 'Transducer', 'Rhythmic', 'Lead level with an effect on', ...range(4).map((v) => `Voice ${v + 1} for each sung note`)];
  const LAYOUT = [...new Set(P.map((p) => p.group))].map((group) => (wide.includes(group) ? { group, wide: true } : { group }));
  const GROUPS = { 'Voice 1 for each sung note': { wide: true, note: 'For the harmony scale CUST. The unit counts from the sung note, not from the key.' }, 'Lead level with an effect on': { note: 'The unit uses the level of the effects that are on. None: all are off.' } };

  // ---------------------------------------------------------------- the setup
  const setupParams = []; const S = (group, sec, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(s), role = Number(m[1]), i = atSetup(role); if (i === undefined) return; setupParams.push({ key: `s${role}`, label: m[2], section: sec, group, index: i, id: SETUP[i][0], ...shape(u, SETUP[i], more[role] || {}), get: (d) => setupVal(d, i), set: (d, v) => setSetup(d, i, v) }); });
  S('Mix', 'mix', '190 Output level; 197 Harmony level; 196 Delay and reverb level; 862 Guitar level; 188 Aux level');
  S('Input', 'inout', '845 Gain; 848 Microphone gain; 849 Gain with phantom power on; 850 Automatic gain goes to; 846 Phantom power; 973 Phase; 870 Digital input; 873 Lead mute; 869 Lead delay', { 845: { help: 'AUTO: the unit finds the gain by itself while you hold the button' }, 846: { help: 'Puts 48 volts on the microphone input. Some microphones do not take it' } });
  S('Output', 'inout', '851 Output; 872 Output level range; 949 Digital output; 1020 Digital output trim'); S('Tone', 'tone', '887 Tone; 8 Adaptive shape; 6 Shape; 7 Warmth; 23 Adaptive compressor; 22 Compress; 24 Threshold; 25 Ratio; 31 De-ess', on([887])); S('Pitch', 'tone', '888 Pitch correction; 835 Amount', on([888]));
  S('Equalizer', 'tone', '39 Low gain; 42 Low; 45 Mid gain; 48 Mid; 51 Mid width; 54 High gain; 57 High'); S('Gate', 'tone', '60 Gate; 61 Threshold; 68 Lead attenuation; 70 Lead attack; 72 Lead release; 69 Harmony attenuation; 71 Harmony attack; 73 Harmony release');
  S('Guitar', 'guitar', '889 Guitar effects; 863 Guitar mute; 972 Phase', { ...on([889]) }); S('Guitar tone', 'guitar', '41 Low gain; 44 Low; 47 Mid gain; 50 Mid; 53 Mid width; 56 High gain; 59 High; 2 Compressor threshold; 3 Compressor ratio');
  S('Guitar uMod', 'guitar', '237 Style; 229 Level; 234 Width; 247 Speed; 273 Invert phase; 243 Depth left; 245 Depth right; 239 Detune left; 241 Detune right; 253 Delay left; 255 Delay right; 257 Feedback left; 259 Feedback right; 261 Cross feedback left; 263 Cross feedback right; 249 Phase; 251 Wave; 265 Low cut left; 267 Low cut right; 269 High cut left; 271 High cut right', { 237: { help: STYLE } });
  S('Guitar reverb', 'guitar', '290 Style; 230 Level; 235 Width; 296 Decay; 298 Predelay; 300 Diffusion; 302 Low color; 304 High color; 306 High factor; 308 Mod speed; 310 Mod depth; 312 Early reflections; 314 Tail level; 316 Lead mix', { 290: { help: STYLE } });
  if (rack) { S('Global reverb', 'reverb', '3044 Global reverb; 2295 Style; 2231 Level; 2237 Width; 2304 Decay; 2307 Predelay; 2310 Diffusion; 2313 Low color; 2316 High color; 2319 High factor; 2322 Mod speed; 2325 Mod depth; 2328 Early reflections; 2331 Tail level; 2334 Lead mix; 2184 Lead to reverb; 2185 Harmony to reverb; 2186 Delay to reverb; 2897 Lead level', { 3044: { help: 'One reverb for all presets' }, 2295: { help: STYLE } }); S('Global reverb ducking', 'reverb', '2856 Ducking; 2859 Amount; 2862 Time; 2865 Release'); }
  S('MIDI', 'midi', '852 Channel; 853 Controller channel; 854 Filter; 857 Transpose, octaves; 858 Split; 859 Split note; 856 Pitch bend range; 86 Vibrato; 1017 Dump rate; 871 USB control', { 852: { ...LIST, help: 'After a change, set the same channel for this editor' }, 853: LIST, 854: { help: 'What the unit ignores. Keep NONE for this editor' }, 859: LIST, 1017: { help: 'DELAYED leaves pauses between the messages of a dump, for slow receivers' } });
  S('For all presets', 'system', `865 NaturalPlay; 866 Key and scale; 867 Tempo; ${rack ? '844 Mic control' : '844 Shortcut; 951 Expression pedal'}`, { 844: LIST, 865: { help: 'OFF: from the preset' }, 951: LIST }); S('System', 'system', '860 Tuning, Hz; 974 Momentary; 868 Display contrast; 1016 Microphone button', { 974: { help: 'The footswitches of these effects work only while they are held' } });
  S('Loop', 'system', '1001 Undo; 1002 Loop feedback'); if (rack) { S('Microphone control', 'switches', '3034 Control; 3043 Mic control button'); S('Switch-3 pedal', 'switches', '3039 For all presets; 3040 Switch 1; 3041 Switch 2; 3042 Switch 3'); }
  const SETUP_SECTIONS = Object.entries({ mix: 'Mix', inout: 'Input and output', tone: 'Tone, pitch, gate', guitar: 'Guitar', ...(rack ? { reverb: 'Global reverb' } : {}), midi: 'MIDI', system: 'System', ...(rack ? { switches: 'Switches' } : {}) }).map(([key, label]) => ({ key, label })), SETUP_LAYOUT = [...new Set(setupParams.map((p) => p.group))].map((group) => ({ group, ...(['Input', 'Mix', 'MIDI', 'Tone', 'Equalizer', 'Gate', 'Guitar tone', 'Guitar uMod', 'Guitar reverb', 'Global reverb'].includes(group) ? { wide: true } : {}) }));

  // ---------------------------------------------------------------- translator
  const linear = (v) => (v <= -61 ? 0 : 10 ** (Math.min(0, v) / 20)), dB = (x) => (x > 0.001 ? clampTo(20 * Math.log10(Math.min(1, x)), -60, 0) : -61), rowOf = (role) => PRESET[at(role)], text = (role, v) => textFor(rowOf(role), v), isOn = (d, role) => get(d, role) === 1;
  /** The value whose text is nearest to a number. */
  const msOf = (t) => (/\d s$/.test(t) ? 1000 * numberIn(t) : numberIn(t) ?? Infinity), near = (role, x) => { const l = textsOf(rowOf(role)); return rowOf(role)[1] + l.reduce((b, t, k) => (Math.abs(msOf(t) - x) < Math.abs(msOf(l[b]) - x) ? k : b), 0); };
  /** The values of all steps by role, texts where the display has texts: what the other unit of the family can take. */
  const roles = PRESET.map(([id, , , , , role]) => role ?? (id === 831 ? 954 : id)), shared = (d) => range(countOf(d)).map((s) => Object.fromEntries(PRESET.map((row, i) => [roles[i], textsOf(row)?.[u.valAt(d, s, i) - row[1]] ?? u.valAt(d, s, i)])));
  function toCommon(d0) {
    const d = clean(d0), e = {}, mode = get(d, 105);
    if (isOn(d, 893)) e.harmonizer = { type: mode === 5 ? 'Shift' : mode === 4 ? 'Scale' : 'Chord', level: linear(get(d, 191)), voices: range(4).filter((v) => get(d, 199 + v) > -61).map((v) => ({ ...(mode === 5 ? { semitones: get(d, 119 + v) } : mode < 4 ? { semitones: [-12, -12, -7, -4, 4, 7, 12][get(d, 111 + v)] } : {}), level: linear(get(d, 199 + v)), pan: get(d, 213 + v) / 100, formant: get(d, 142 + v) / 50 })) };
    if (isOn(d, 890)) e.chorus = { type: text(236, get(d, 236)), rate: get(d, 246) / 100, depth: get(d, 242) / 100, level: linear(get(d, 226)) }; if (isOn(d, 891)) e.delay = { type: 'DELAY', time: get(d, 277) / 1000, feedback: get(d, 281) / 100, level: linear(get(d, 227)) }; if (isOn(d, 892)) e.reverb = { type: text(289, get(d, 289)), time: msOf(text(295, get(d, 295))) / 1000, level: linear(get(d, 228)) }; if (isOn(d, 895) && isOn(d, 896) && get(d, 803) > 0) e.distortion = { type: text(808, get(d, 808)), drive: get(d, 803) / 100, level: 1 };
    return { model: 1, kind: 'effect', name: nameOf(d), tempo: get(d, 276), effects: e, extra: { family: FAMILY, model: u.MODEL, data: Array.from(d.subarray(0, AT.values + u.STEP * countOf(d))), steps: shared(d), match: hashBytes(d) } };
  }
  /** From the other unit, value by value; a choice this unit does not have becomes the usual one (a delay style: NO STYLE, with its values). */
  function fromFamily(x) {
    const d = initPreset(), r = emptyReport(), lost = new Set(); d.set(Uint8Array.from(x.data.slice(0, AT.values))); setCount(d, clampTo(x.steps.length, 1, STEPS)); d.fill(0, AT.values); const plain = initPreset();
    range(countOf(d)).forEach((s) => PRESET.forEach((row, i) => { const q = x.steps[s]?.[roles[i]], l = textsOf(row), k = typeof q === 'string' && l ? l.indexOf(q) : -1; u.putAt(d, s, i, typeof q === 'number' && !l ? q : k >= 0 ? row[1] + k : l?.[0] === 'NO STYLE' ? row[1] : u.valAt(plain, 0, i)); if (q !== undefined && k < 0 && typeof q === 'string') { const p = byRole.get(roles[i]); if (p) lost.add(`${p.group}: ${p.label}`); } }));
    r.mapped.push('Preset with all steps'); lost.forEach((t) => r.dropped.push(t)); return { data: clean(d), report: tidy(r) };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length > AT.values) { if (x.model === u.MODEL && x.data.length <= SIZE) { r.mapped.push('Preset (exact)'); return { data: clean(Uint8Array.from(x.data)), report: tidy(r) }; } if (Array.isArray(x.steps) && x.steps.length) return fromFamily(x); }
    const d = clean(base || initPreset()), fx = c?.effects || {}, used = new Set(), level = (role, q) => { if (Number.isFinite(q)) putIn(d, role, dB(q)); }, h = fx.harmonizer, voices = Array.isArray(h?.voices) ? h.voices.slice(0, 4) : [];
    if (voices.some((v) => typeof v?.semitones === 'number')) { putIn(d, 105, 5); range(4).forEach((v) => { const q = voices[v]; putIn(d, 199 + v, q ? dB(q.level ?? 1) : -61); if (!q) return; putIn(d, 119 + v, clampTo(q.semitones ?? 0, -24, 24)); if (Number.isFinite(q.pan)) putIn(d, 213 + v, clampTo(100 * q.pan, -100, 100)); if (Number.isFinite(q.formant)) putIn(d, 142 + v, clampTo(50 * q.formant, -50, 50)); }); putIn(d, 893, 1); level(191, h.level); used.add('harmonizer'); (/shift/i.test(h.type || '') ? r.mapped : r.approximated).push('Harmony: the voices as fixed shifts'); }
    if (fx.reverb) { const q = fx.reverb, l = textsOf(rowOf(289)), t = String(q.type || ''), k = l.findIndex((n) => n.toLowerCase() === t.toLowerCase()), like = /plate/i.test(t) ? 'SMOOTH PLATE' : /spring/i.test(t) ? 'FULL SPRING' : /room|studio/i.test(t) ? 'STUDIO LIVE ROOM' : 'SOFT HALL'; putIn(d, 892, +((q.level ?? 1) > 0)); putIn(d, 289, k >= 0 ? k : Math.max(0, l.indexOf(like))); if (Number.isFinite(q.time)) putIn(d, 295, near(295, 1000 * q.time)); level(228, q.level); used.add('reverb'); r.approximated.push('Reverb: type, time and level'); }
    if (fx.delay) { const q = fx.delay; putIn(d, 891, +((q.level ?? 1) > 0)); putIn(d, 275, 0); if (Number.isFinite(q.time)) [277, 278].forEach((i) => putIn(d, i, clampTo(1000 * q.time, 0, 2500))); if (Number.isFinite(q.feedback)) [281, 282].forEach((i) => putIn(d, i, clampTo(100 * q.feedback, 0, 100))); level(227, q.level); used.add('delay'); r.approximated.push('Delay: time, feedback and level'); }
    if (fx.chorus) { const q = fx.chorus; putIn(d, 890, +((q.level ?? 1) > 0)); if (Number.isFinite(q.rate)) putIn(d, 246, clampTo(100 * q.rate, 5, 1000)); if (Number.isFinite(q.depth)) [242, 244].forEach((i) => putIn(d, i, clampTo(100 * q.depth, 0, 100))); level(226, q.level); used.add('chorus'); r.approximated.push('Chorus: speed, depth and level'); }
    if (Number.isFinite(c?.tempo)) putIn(d, 276, clampTo(c.tempo, 25, 300)); for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that a vocal effects unit has: the preset keeps its values');
    return { data: clean(d), report: tidy(r) };
  }
  const has = (l, m) => l.map((r) => m(r)).filter((i) => i !== undefined);
  return { presetParams: P, byRole, SECTIONS, LAYOUT, GROUPS, setupParams, SETUP_SECTIONS, SETUP_LAYOUT, KEPT: has(rack ? [...KEPT, 953] : KEPT, at).sort((a, b) => a - b), SETUP_KEPT: has(rack ? [...SETUP_KEPT, 951] : SETUP_KEPT, atSetup).sort((a, b) => a - b), LOADS: new Set(has([...LOADS], at)), SETUP_LOADS: new Set(has([...SETUP_LOADS], atSetup)), SETUP_TOUCHES: new Set(has([...SETUP_TOUCHES], atSetup)), toCommon, fromCommon };
}
