// TC-Helicon VoiceLive Touch 2: the controls of a preset and of the setup, arranged like the pages of the unit, and the translator, for a unit of
// tchelicon-vl2-common.js. Numbers of parameters are those of the unit's messages. The nine effects and the nine harmony voices each have a row of values.
import { programList } from '../generic/program-list.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, CHARS, clampTo, nameOf, range, setTags, tagsOf } from './tchelicon-vl2-common.js';
import { numberIn, shape } from './tchelicon-vl2-preset.js';

export const FAMILY = 'tchelicon-touch', VOICES = 9;
/** The characters of a name: also $ and the full stop, which the VoiceLive 2 does not keep. */
export const TOUCH_CHARS = ` $.${CHARS.trimStart()}`;
/** The effects in the order of their values, and where a translator finds them. */
export const EFFECTS = ['Mod', 'Delay', 'Reverb', 'Harmony', 'Double', 'Transducer', 'HardTune', 'Choir', 'Rhythm'], ON = { mod: 801, delay: 802, reverb: 803, harmony: 804, double: 805, transducer: 806, hardtune: 807, choir: 808, rhythm: 809 };
/** The unit then sets more values by itself, and the editor reads the edit buffer again. */
export const LOADS = [75, 82, 138, 267, 305, 308, 311, 325, 644, 670, 673, 689, ...range(VOICES).flatMap((v) => [927 + v, 963 + v])];
/** Settings that change the preset in use. */
const TOUCHES = [751, 754];
/** Harmony styles by their number: 10 to 15 shift by a fixed number of semitones, from 16 on the notes come from MIDI. */
const SHIFT_FROM = 10, NOTES_FROM = 16, STUTTER_FROM = 11, SLAP = 17;
export const kindOf = (style, key) => (style >= NOTES_FROM ? 'notes' : style >= SHIFT_FROM ? 'shift' : key ? 'scale' : 'chord');

/** The controls of a unit u = makeUnit(...). */
export function makeTouchControls(u) {
  const { PRESET, SETUP, at, atSetup, get, put: putIn, val, setVal, setupVal, setSetup, textsOf, textFor, clean, initPreset, setName } = u;
  const P = [], byRole = new Map(); let section = '';
  const add = (role, label, group, more = {}) => { const i = at(role); if (i === undefined) return; const { both, ...rest } = more, p = { key: `p${role}`, label, section, group, index: i, id: PRESET[i][0], ...shape(u, PRESET[i], rest), get: (d) => val(d, i), set: (d, v) => { setVal(d, i, v); if (both) putIn(d, both, v); }, ...(LOADS.includes(role) || role === 82 || role === 1019 ? { relayout: true } : {}) }; P.push(p); byRole.set(role, p); };
  const put = (group, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(s), role = Number(m[1]); add(role, m[2], group, more[role] || {}); });
  const STYLE = 'A style also sets the values below it', LIST = { control: 'list' }, when = (f, more = {}) => ({ ...more, dynamic: (d) => (f(d) ? {} : { hidden: true }) }), kind = (d) => kindOf(get(d, 75), get(d, 82)), stutter = (d) => get(d, 689) >= STUTTER_FROM, slap = (d) => get(d, 305) >= SLAP;

  section = 'preset';
  EFFECTS.forEach((t, k) => add(801 + k, t, 'Effects', { options: [[0, 'Off'], [1, 'On'], [2, 'With Hit on'], [3, 'With Hit off']] }));
  put('Preset', '1019 Slider FX', { 1019: { help: 'What the slider does on the page Effects' } });
  /** Where the slider goes when you let go: three bits for each of its functions, in two numbers. The unit keeps them in the preset; only that of the function in use matters. */
  textsOf(PRESET[at(1019)]).map((t) => t.replace('HMNY', 'HARMONY').replace(/ DIV$/, ' DIVISION')).forEach((t, k) => { const i = at(k < 8 ? 1017 : 1018), bit = 3 * (k % 8); P.push({ key: `p1017.${k}`, label: `${t[0]}${t.slice(1).toLowerCase()}: goes back to`, section, group: 'Preset', index: i, id: PRESET[i][0], options: [[0, 'Middle'], [1, 'Bottom'], [2, 'Top'], [3, 'Stays']], help: 'When you let go of the slider. Each slider function has its own choice', get: (d) => val(d, i) >> bit & 7, set: (d, v) => setVal(d, i, (val(d, i) & ~(7 << bit) | v << bit) << 8 >> 8), dynamic: (d) => (get(d, 1019) === k ? {} : { hidden: true }) }); });
  const GENRES = textsOf(SETUP[atSetup(779)]).slice(1);
  GENRES.forEach((t, i) => P.push({ key: `tag${i}`, label: t.replace(/(\w)([\w.']*)/g, (_m, a, b) => a + b.toLowerCase()).replace('Hip Hop/rap', 'Hip hop/rap'), section, group: 'Genres', index: null, id: null, options: [[0, 'Off'], [1, 'On']], get: (d) => tagsOf(d) >> i + 1 & 1, set: (d, v) => setTags(d, v ? tagsOf(d) | 2 << i : tagsOf(d) & ~(2 << i)) }));
  section = 'harmony';
  put('Harmony', '75 Style; 176 Level; 82 Key; 85 Scale; 761 Dry level; 76 Human style; 78 Human amount; 77 Vibrato style; 79 Vibrato amount', { 75: { help: STYLE }, 82: { help: 'AUTO: the harmony follows chords from guitar, Aux, MIDI or Roomsense. With Global key on, all presets use this key' }, 85: { help: 'For a key other than AUTO' } });
  put('All voices', '134 Pan; 135 Smooth; 136 Gender; 137 Portamento', Object.fromEntries([134, 135, 136, 137].map((r) => [r, when((d) => kind(d) === 'notes')])));
  section = 'voices';
  range(VOICES).forEach((v) => {
    const g = `Harmony voice ${v + 1}`, not = when((d) => kind(d) !== 'notes'), only = (k, more) => when((d) => kind(d) === k, more);
    put(g, `${927 + v} Voice; ${963 + v} Voicing; ${972 + v} Scale step; ${981 + v} Shift; ${945 + v} Level; ${954 + v} Pan; ${1008 + v} Portamento; ${999 + v} Gender; ${990 + v} Smooth`, { [927 + v]: not, [963 + v]: only('chord', { help: 'Also sets the scale step' }), [972 + v]: only('scale', LIST), [981 + v]: only('shift', { ...LIST, help: 'Semitones' }), ...Object.fromEntries([945, 954, 1008, 999, 990].map((r) => [r + v, not])) });
  });
  section = 'choir'; put('Choir', '712 Style; 713 Level; 714 Lead and harmony', { 714: { help: 'How much of the effect is on the lead and on the harmony' } }); put('Double', '138 Style; 177 Level; 762 Dry level; 139 Human style; 140 Human amount', { 138: { help: STYLE } });
  section = 'mod'; put('Mod', '267 Style; 211 Level; 277 Speed; 273 Depth; 217 Width; 758 Dry level', { 267: { help: STYLE }, 273: { both: 275 } });
  section = 'delay';
  put('Delay', '305 Style; 212 Level; 313 Feedback; 308 Tempo; 311 Division; 312 Division right; 309 Time; 310 Time right; 318 Filter style; 218 Width; 759 Dry level; 166 Mod to delay', { 305: { help: STYLE }, 308: when((d) => !slap(d), { help: 'With Global tempo on (Setup), all presets use the tapped tempo' }), 311: when((d) => !slap(d), LIST), 312: when((d) => !slap(d), LIST), 309: when(slap), 310: when(slap), 218: { help: 'For the PING PONG and MULTITAP styles' } });
  section = 'reverb'; put('Reverb', '325 Style; 213 Level; 330 Decay; 332 Predelay; 219 Width; 760 Dry level; 743 Delay to reverb', { 325: { help: STYLE } });
  section = 'fx';
  put('Transducer', '644 Style; 646 Drive; 670 Filter; 645 Goes to; 650 Gain; 647 Low cut; 648 High cut; 63 Gate threshold', { 644: { help: STYLE }, 650: { help: 'More than 0 dB can give feedback' }, 670: { help: 'Sets the high cut' } });
  put('HardTune', '673 Style; 678 Shift; 684 Gender', { 673: { help: 'The key and scale are those of the page Harmony' }, 678: { help: 'Semitones' } });
  section = 'rhythm';
  put('Rhythm', '689 Style; 690 Depth; 700 Target; 685 Division; 701 Type', { 689: { help: STYLE }, ...Object.fromEntries([690, 700, 685, 701].map((r) => [r, when((d) => !stutter(d), r === 685 ? { ...LIST, help: 'Not for the types with an own pattern' } : r === 701 ? LIST : {})])) });
  put('Stutter and sample', '707 Division; 710 Direction; 708 Capture; 702 Path', { 707: when(stutter, LIST), 710: when(stutter), 708: when(stutter, { help: 'START: the unit samples after the effect goes on. END: it takes the sound before' }), 702: when(stutter, { help: 'PRE: other effects work on the sample' }) });

  const SECTIONS = Object.entries({ preset: 'Preset', harmony: 'Harmony', voices: 'Harmony voices', choir: 'Choir, double', mod: 'Mod', delay: 'Delay', reverb: 'Reverb', fx: 'Transducer, HardTune', rhythm: 'Rhythm' }).map(([key, label]) => ({ key, label }));
  const wide = ['Effects', 'Preset', 'Genres', 'Harmony', 'All voices', 'Mod', 'Delay', 'Reverb', 'Transducer', 'Rhythm'], LAYOUT = [...new Set(P.map((p) => p.group))].map((group) => (wide.includes(group) ? { group, wide: true } : { group }));
  const GROUPS = { Effects: { note: 'Hit is the button that switches some effects at the same time.' }, 'Harmony voice 1': { note: 'The unit plays up to four of the nine voices. A fifth one switches the first off.' } };

  // ---------------------------------------------------------------- the setup
  const setupParams = [], S = (group, sec, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(s), role = Number(m[1]), i = atSetup(role); if (i === undefined) return; setupParams.push({ key: `s${role}`, label: m[2], section: sec, group, index: i, id: SETUP[i][0], ...shape(u, SETUP[i], more[role] || {}), get: (d) => setupVal(d, i), set: (d, v) => setSetup(d, i, v) }); });
  const one = (f, more = {}) => ({ ...more, dynamic: (d) => (f(d) ? {} : { hidden: true }) }), own = (role) => (d) => setupVal(d, atSetup(role)) === SETUP[atSetup(role)][2];
  S('Mix', 'mix', '178 Lead; 183 Harmony; 733 Aux; 182 Delay and reverb; 734 Roomsense; 257 Loops', {}); S('Output mix', 'mix', '181 USB in; 179 USB out; 180 Headphone; 185 Analog out'); S('Play', 'mix', '782 Hit');
  S('Favorites', 'mix', range(9).map((i) => `${918 + i} Favorite ${i + 1}`).join(';'), Object.fromEntries(range(9).map((i) => [918 + i, programList({ object: 'preset', values: range(u.PRESETS).map((n) => n + 1), label: String, slot: (v) => [0, v - 1] })])));
  S('Input', 'inout', '731 Input; 781 Roomsense; 780 Roomsense gain; 1064 Headphone microphone; 783 Tone style; 748 Guitar; 890 Guitar gate; 683 Pitch correction; 787 Microphone boost; 784 Aux in type', { 784: { help: 'TRACKS: the unit delays the music a little, so that the harmony follows its chords in time' } });
  S('Output', 'inout', '223 Output; 872 Vocal cancel; 757 Lead mute; 756 Lead delay; 867 Headphone limiter; 1079 Aux to main out', { 872: { help: 'Makes the voice in the music of the Aux input softer' }, 757: { help: 'Takes your dry voice out of the mix' } });
  S('Guitar', 'guitar', '327 Reverb style; 216 Reverb level; 222 Reverb width; 268 Mod style; 214 Mod level; 220 Mod width; 215 Delay level; 221 Delay width; 891 Compressor ratio; 892 Compressor threshold', { 215: { help: 'No page of the unit shows a guitar delay, but its program uses the level' }, 221: { help: 'No page of the unit shows a guitar delay, but its program uses the width' } }); S('Guitar equalizer', 'guitar', '59 High; 56 High gain; 50 Mid; 47 Mid gain; 44 Low; 41 Low gain');
  S('Loop', 'loop', '258 Input; 1060 Filter resonance; 1053 Undo; 1051 Loop feedback; 1050 MIDI control; 1052 Queued mode', { 1053: { help: 'Off gives twice the time for loops' } }); S('Metronome', 'loop', '688 Goes to; 736 MIDI tempo; 695 Sound; 697 Level', { 736: { help: 'SLAVE: the tempo comes from MIDI clock' } });
  S('MIDI', 'midi', '737 Channel; 738 Controller channel; 739 Filter; 742 Transpose, octaves; 744 Split direction; 745 Split note; 741 Pitch bend range; 735 MIDI control', { 737: { ...LIST, help: 'After a change, set the same channel for this editor' }, 738: LIST, 739: { help: 'What the unit ignores. Keep NONE for this editor' }, 745: LIST, 735: { help: 'Where MIDI comes in' } });
  S('System', 'system', '751 Global key; 754 Key; 755 Global tempo; 746 Tuning; 775 Display contrast; 776 Up and down together; 786 Hit operation; 1080 Hit goes off by itself', { 751: { help: 'One harmony key for all presets' }, 754: one((d) => setupVal(d, atSetup(751)) === 1), 755: { help: 'The tapped tempo stays when you change the preset' } });
  S('Pedals', 'switches', '1065 Pedal; 1020 Switch-3 mode; 1026 Switch-3: switch 1; 1027 Switch-3: switch 2; 1028 Switch-3: switch 3; 1066 Switch-6 mode' + range(6).map((i) => `; ${1067 + i} Switch-6: switch ${i + 1}`).join(''), Object.fromEntries([1026, 1027, 1028].map((r) => [r, one(own(1020), LIST)]).concat(range(6).map((i) => [1067 + i, one(own(1066), LIST)]))));
  S('Microphone buttons', 'switches', '774 MP-75 button; 1085 MP-76 buttons; 1084 MP-76 top; 1082 MP-76 bottom; 1083 MP-76 left; 1081 MP-76 right', Object.fromEntries(range(4).map((i) => [1081 + i, one(own(1085), LIST)])));
  [1020, 1066, 1085, 751].forEach((r) => { const p = setupParams.find((q) => q.key === `s${r}`); if (p) p.relayout = true; });
  const SETUP_SECTIONS = Object.entries({ mix: 'Mix', inout: 'Input and output', guitar: 'Guitar', loop: 'Loop', midi: 'MIDI', system: 'System', switches: 'Switches' }).map(([key, label]) => ({ key, label })), SETUP_LAYOUT = [...new Set(setupParams.map((p) => p.group))].map((group) => ({ group, ...(['Mix', 'Favorites', 'Input', 'Output', 'Guitar', 'Guitar equalizer', 'Loop', 'MIDI', 'System', 'Pedals', 'Microphone buttons'].includes(group) ? { wide: true } : {}) }));

  // ---------------------------------------------------------------- translator
  const rowOf = (role) => PRESET[at(role)], linear = (role, v) => (v <= rowOf(role)[1] ? 0 : 10 ** (Math.min(0, v) / 20)), dB = (role, x) => (x > 0.001 ? clampTo(20 * Math.log10(Math.min(1, x)), rowOf(role)[1] + 1, 0) : rowOf(role)[1]), text = (role) => (d) => textFor(rowOf(role), get(d, role));
  const msOf = (t) => (/\d s$/.test(t) ? 1000 * numberIn(t) : numberIn(t) ?? Infinity), near = (role, x) => { const l = textsOf(rowOf(role)); return rowOf(role)[1] + l.reduce((b, t, k) => (Math.abs(msOf(t) - x) < Math.abs(msOf(l[b]) - x) ? k : b), 0); };
  const NATURAL = [-24, -12, -12, -7, -4, 0, 4, 7, 12], isOn = (d, role) => get(d, role) === 1 || get(d, role) === 3;
  function toCommon(d0) {
    const d = clean(d0), e = {}, k = kind(d);
    if (isOn(d, ON.harmony)) e.harmonizer = { type: { shift: 'Shift', scale: 'Scale', chord: 'Chord', notes: 'Notes' }[k], level: linear(176, get(d, 176)), voices: k === 'notes' ? [] : range(VOICES).filter((v) => get(d, 927 + v) === 1).map((v) => ({ ...(k === 'shift' ? { semitones: get(d, 981 + v) } : k === 'chord' ? { semitones: NATURAL[get(d, 963 + v)] } : {}), level: linear(945, get(d, 945 + v)), pan: get(d, 954 + v) / 100, formant: get(d, 999 + v) / 50 })) };
    if (isOn(d, ON.mod)) e.chorus = { type: text(267)(d), rate: get(d, 277) / 100, depth: get(d, 273) / 100, level: linear(211, get(d, 211)) }; if (isOn(d, ON.delay)) e.delay = { type: 'DELAY', time: get(d, 309) / 1000, feedback: get(d, 313) / 100, level: linear(212, get(d, 212)) }; if (isOn(d, ON.reverb)) e.reverb = { type: text(325)(d), time: msOf(text(330)(d)) / 1000, level: linear(213, get(d, 213)) }; if (isOn(d, ON.transducer) && get(d, 646) > 0) e.distortion = { type: text(644)(d), drive: get(d, 646) / 100, level: 1 };
    return { model: 1, kind: 'effect', name: nameOf(d), tempo: get(d, 308), effects: e, extra: { family: FAMILY, model: u.MODEL, data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.model === u.MODEL && Array.isArray(x.data) && x.data.length === u.SIZE) { r.mapped.push('Preset (exact)'); return { data: clean(Uint8Array.from(x.data)), report: tidy(r) }; }
    const d = clean(base || initPreset()), fx = c?.effects || {}, used = new Set(), level = (role, q) => { if (Number.isFinite(q)) putIn(d, role, dB(role, q)); }, on = (role, q) => putIn(d, role, +((q.level ?? 1) > 0)), h = fx.harmonizer, voices = Array.isArray(h?.voices) ? h.voices.filter((v) => Number.isFinite(v?.semitones)).slice(0, 4) : [];
    if (voices.length) { putIn(d, 75, 14); range(VOICES).forEach((v) => { const q = voices[v]; putIn(d, 927 + v, q ? 1 : 0); if (!q) return; level(945 + v, q.level ?? 1); putIn(d, 981 + v, clampTo(q.semitones, -24, 24)); if (Number.isFinite(q.pan)) putIn(d, 954 + v, clampTo(100 * q.pan, -100, 100)); if (Number.isFinite(q.formant)) putIn(d, 999 + v, clampTo(50 * q.formant, -50, 50)); }); on(ON.harmony, h); level(176, h.level); used.add('harmonizer'); (/shift/i.test(h.type || '') ? r.mapped : r.approximated).push('Harmony: the voices as fixed shifts'); } else if (h) { on(ON.harmony, h); level(176, h.level); used.add('harmonizer'); r.approximated.push('Harmony: only on and its level'); }
    if (fx.reverb) { const q = fx.reverb, l = textsOf(rowOf(325)), t = String(q.type || ''), k = l.findIndex((n) => n.toLowerCase() === t.toLowerCase()), like = /plate/i.test(t) ? 'SMOOTH PLATE' : /spring/i.test(t) ? 'FULL SPRING' : /room|studio/i.test(t) ? 'STUDIO ROOM' : 'SOFT HALL'; on(ON.reverb, q); putIn(d, 325, k >= 0 ? k : Math.max(0, l.indexOf(like))); if (Number.isFinite(q.time)) putIn(d, 330, near(330, 1000 * q.time)); level(213, q.level); used.add('reverb'); r.approximated.push('Reverb: type, time and level'); }
    if (fx.delay) { const q = fx.delay; on(ON.delay, q); putIn(d, 305, textsOf(rowOf(305)).indexOf('SET TIME')); if (Number.isFinite(q.time)) [309, 310].forEach((i) => putIn(d, i, clampTo(1000 * q.time, 0, 2500))); if (Number.isFinite(q.feedback)) putIn(d, 313, clampTo(100 * q.feedback, 0, 100)); level(212, q.level); used.add('delay'); r.approximated.push('Delay: time, feedback and level'); }
    if (fx.chorus) { const q = fx.chorus, l = textsOf(rowOf(267)); on(ON.mod, q); putIn(d, 267, Math.max(3, l.findIndex((n) => n.toLowerCase() === String(q.type || '').toLowerCase()))); if (Number.isFinite(q.rate)) putIn(d, 277, clampTo(100 * q.rate, 5, 1000)); if (Number.isFinite(q.depth)) [273, 275].forEach((i) => putIn(d, i, clampTo(100 * q.depth, 0, 100))); level(211, q.level); used.add('chorus'); r.approximated.push('Chorus: speed, depth and level'); }
    if (Number.isFinite(c?.tempo)) putIn(d, 308, clampTo(c.tempo, rowOf(308)[1], 300)); for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that a vocal effects unit has: the preset keeps its values');
    return { data: clean(d), report: tidy(r) };
  }
  const have = (list, f) => list.map(f).filter((i) => i !== undefined), shown = new Set(P.map((p) => p.index)), shownSetup = new Set(setupParams.map((p) => p.index));
  /** Not shown: values no page of the unit has. They stay as they are. */
  return { presetParams: P, byRole, SECTIONS, LAYOUT, GROUPS, setupParams, SETUP_SECTIONS, SETUP_LAYOUT, KEPT: range(PRESET.length).filter((i) => !shown.has(i) && PRESET[i][0] !== 275), SETUP_KEPT: range(SETUP.length).filter((i) => !shownSetup.has(i)), LOADS: new Set(have(LOADS, at)), SETUP_LOADS: new Set(), SETUP_TOUCHES: new Set(have(TOUCHES, atSetup)), toCommon, fromCommon };
}
