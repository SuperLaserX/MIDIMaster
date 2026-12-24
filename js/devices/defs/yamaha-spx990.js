// Yamaha SPX990 (effects unit, OS V1.4 '94.02.25'): the editor from its EPROM (see docs/devices/yamaha-spx990.md). Every
// parameter, range and value text is what the unit's own display routine gives (yamaha-spx990-fw.js, written by
// tools/yamaha/spx990/spx990_fw.mjs); the messages and layouts are in yamaha-spx990-common.js; all of it is checked
// against the OS in an emulator (tools/yamaha/spx990/check_editor.mjs).
//   effect    a memory: its title, the main effect (36 types), the first and the last effect (equaliser, compressor,
//             aural exciter; the first one also distortion), on / off and balance, and what the two controllers move. The
//             unit takes no parameter changes: Send writes the memory into a user memory and plays it with a program change
//   scales    the user scales of the pitch effects and the tuning
//   system    the program change tables of the banks A-D, the MIDI and foot switch settings
// The unit takes and answers nothing while a MIDI, memory card, system or Naming page is shown.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { FIRMWARE, TYPES, HEAD, PRE, POST, PARAMS, TEXTS, ASSIGN, LISTS, FACTORY, PRESETS, PRESET_BASE, CHARS, TIMES } from './yamaha-spx990-fw.js';
import { findRecords, firmwarePresets, unpackDiffs, withFirmware } from './firmware-presets.js';
import * as M from './yamaha-spx990-common.js';

export { FIRMWARE, TYPES, PRE, POST, PARAMS, ASSIGN, LISTS, FACTORY };
const { O, S, SIZE, SYS_SIZE, SCALE, SCALES_SIZE, MEMORIES, number, shape } = M;
const FAMILY = 'yamaha-spx990', ROM = M.PRESETS;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const BANK_NAMES = ['A', 'B', 'C', 'D'];

/** What the editor knows of the unit: the bank in use (null: not known), the user memory Send writes and whether the
 *  tables and scales shown came from the unit. */
const unit = { bank: null, target: MEMORIES, sysRead: false, scalesRead: false };

// ------------------------------------------------------------------ texts
export const par = (k) => { const [min, max, table] = PARAMS[k]; return { k, min, max, signed: min < 0, table }; };
export const valueText = (k, v) => M.unfold(TEXTS[PARAMS[k][2]], v);
const CODES = [...CHARS, ...range(0x20, 0x7d).filter((c) => !CHARS.includes(c))]; // the Naming page's, then the other ASCII ones
const CODE_OF = new Map(CODES.map((c) => [M.lcdChar(c), c]));
const TITLE_CHARS = [...CODE_OF.keys()].join('');
export const titleOf = (d) => Array.from(d.subarray(0, M.TITLE), M.lcdChar).join('').replace(/\s+$/, '');
export function setTitle(d, text) {
  const t = [...String(text ?? '')].filter((c) => CODE_OF.has(c));
  for (let i = 0; i < M.TITLE; i++) d[i] = i < t.length ? CODE_OF.get(t[i]) : 0x20;
  return d;
}

/** A text or typed value as a plain number: "1.2k" and "1.2 kHz" are 1200, "0.5 s" is 500 where the texts are in ms. */
const plain = (text, unit = '') => { const n = number(text); if (!n) return NaN; return n.n * (/^k/.test(n.unit) || (unit === 'ms' && n.unit === 's') ? 1000 : unit === 's' && n.unit === 'ms' ? 0.001 : 1); };
const flat = (s) => String(s).toLowerCase().replace(/\s+/g, '').replace(/^\+/, '');
/** The value whose text is the typed one, or nearest to it. */
export function nearest(textOf, min, max, typed, unit = '') {
  const want = flat(typed), t = plain(typed, unit);
  let best = null, off = Infinity;
  for (let v = min; v <= max; v++) {
    const s = textOf(v);
    if (flat(s) === want) return v;
    const e = Math.abs(plain(s) - t);
    if (e < off) { best = v; off = e; }
  }
  return best;
}
const shapes = new Map();
const shapeOf = (k, unit = '') => {
  const id = `${k} ${unit}`;
  if (!shapes.has(id)) {
    const p = par(k), s = shape((v) => valueText(k, v), p.min, p.max);
    shapes.set(id, { signed: p.signed, ...s, ...(s.parse ? { parse: (t) => nearest((v) => valueText(k, v), p.min, p.max, t, unit) } : {}) });
  }
  return shapes.get(id);
};

// ------------------------------------------------------------------ memories
// The unit sends its user memories only: its 80 presets are here for their list and as the start of a main effect, from the user's own
// firmware when it was opened.
const shipped = unpackDiffs(PRESETS, ROM, M.unhex(PRESET_BASE)), ROW = SIZE + 1; // in the ROM each has a check byte
const titles = (from) => range(from, from + 9).map((n) => shipped.subarray(SIZE * n, SIZE * n + M.TITLE));
export const firmware = firmwarePresets({
  id: FAMILY, unit: 'SPX990', what: 'presets', file: 'its program EPROM (128 KB)', size: ROW * ROM, shipped: () => shipped,
  find: (b) => { // P1-P50 and P51-P80 lie apart
    const out = new Uint8Array(ROW * ROM);
    for (const [from, count] of [[0, 50], [50, 30]]) {
      const at = findRecords(b, titles(from), ROW);
      if (at < 0 || at + ROW * count > b.length) return null;
      for (let i = 0; i < count; i++) {
        const r = b.subarray(at + ROW * i, at + ROW * (i + 1));
        if (!TYPES[r[O.type] - 1] || M.checkByte(r) !== r[SIZE]) return null;
        out.set(r, ROW * (from + i));
      }
    }
    return out;
  },
  needed: (w) => w.filter((_, i) => i % ROW !== SIZE),
});
const rom = (n) => firmware.tables().subarray(SIZE * n, SIZE * (n + 1));
/** Preset n (0-79). */
export const preset = (n) => Uint8Array.from(rom(n));
export const typeOf = (d) => d[O.type];
export const typeName = (t) => TYPES[t - 1]?.[0] ?? `type ${t}`;
export const nameOf = (d) => titleOf(d).trim() || typeName(typeOf(d));
const PRESET_NAMES = range(0, ROM - 1).map((n) => M.tidy(titleOf(shipped.subarray(SIZE * n, SIZE * (n + 1)))));
/** The first preset with main effect t: where a newly chosen type starts from. */
export const presetWith = (t) => range(0, ROM - 1).findIndex((n) => typeOf(rom(n)) === t);
const intelligent = (d) => (M.word(d, O.data) ? 1 : 0); // the pitch effects' first value: Intelli
/** The main effect's values: [{off, name, k, sets}]; sets: 1 shown with Intelli OFF (and for every other effect), 2 with ON. */
const MAIN = TYPES.map((T) => {
  const out = [];
  T?.slice(2).forEach((pages, s) => pages.flat().forEach(([off, name, k]) => { const x = out.find((y) => y.off === off); if (x) x.sets |= 1 << s; else out.push({ off, name, k, sets: 1 << s }); }));
  return out;
});
const twoSets = (t) => TYPES[t - 1]?.length > 3;
const shownIn = (x, d) => !twoSets(typeOf(d)) || (x.sets >> intelligent(d)) & 1;
/** The main effect's values the unit's pages show for this memory. */
export const mainOf = (d) => (MAIN[typeOf(d) - 1] ?? []).filter((x) => shownIn(x, d));
const ENDS = [['pre', O.pre, PRE], ['post', O.post, POST]];
const pageOfEnd = (list, v) => list[v]?.slice(1).flat() ?? [];
/** Every value the unit's pages show: [{at, size, k, name, part}]. */
export const shownValues = (d) => [
  ...HEAD[TYPES[typeOf(d) - 1]?.[1] ?? 1].map(([off, name, k], i) => ({ at: O.data + off, size: i ? 2 : 1, k, name, part: 'main' })),
  ...mainOf(d).map((x) => ({ at: O.data + x.off, size: 2, k: x.k, name: x.name, part: 'main' })),
  ...ENDS.flatMap(([part, at, list]) => (list[d[at + 1]] ?? list[0]).flat().map(([off, name, k]) => ({ at: O.data + off, size: 1, k, name, part }))),
];
const readAt = (d, { at, size, k }) => (size === 2 ? M.word(d, at, PARAMS[k][0] < 0) : PARAMS[k][0] < 0 ? (d[at] << 24) >> 24 : d[at]);
const writeAt = (d, { at, size }, v) => { if (size === 2) M.setWord(d, at, v); else d[at] = v & 0xff; };

/** Milliseconds a note lasts at a tempo, as the OS works it out (E4E6: whole tenths, a table of 16-bit shares). */
const SHARE = [0x2000, 0x4000, 0x5555, 0x8000, 0xaaaa, 0xc000, 0x8000];
export const noteTenths = (tempo, note) => { const v = Math.floor((Math.floor(600000 / tempo) * SHARE[note]) / 65536); return note === 6 ? 2 * v : v; };
const TIMED = { 33: 2, 88: 2, 89: 4, 92: 2, 93: 4 }; // a time parameter and where its note is

/** What the display's short names stand for, and the unit of their numbers: [names, meaning, unit]. */
const HELP = [
  [/^RevTyp$/, 'Kind of reverb'], [/^(RevTime|PltRvT|HalRvT)$/, 'Reverb time', 's'], [/HiR(atio)?$/, 'Decay of the high frequencies against the reverb time'], [/^(LoGain|HiGain)$/, 'Decay beyond this frequency against the reverb time'], [/^LoFrq$/, 'Below this frequency LoGain counts', 'Hz'], [/^HiFrq$/, 'Above this frequency HiGain counts', 'Hz'],
  [/^IniDly$/, 'Delay before the effect starts', 'ms'], [/^(Diffuse|ErDif|RevDif|PltDif|HalDif)$/, 'Spread of the reflections, from separate to smooth'], [/^Density$/, 'Density of the reflections'], [/^(RevDly|ErDly|PltDly|HalDly)$/, 'Delay before this part starts', 'ms'], [/^Er\/Rev$/, 'Early reflections against reverb'], [/^RevMix$/, 'Share of the reverb'], [/^CrsDly$/, 'Delay of the crossed channels', 'ms'], [/^InpMix$/, 'Mix of the two inputs'],
  [/HPF$/, 'High-pass filter; THRU: none', 'Hz'], [/LPF$/, 'Low-pass filter; THRU: none', 'Hz'], [/^TrgLvl$/, 'Input level that triggers'], [/^TrgDly$/, 'From the trigger to the start; minus: before it', 'ms'], [/^Hold$/, 'Time the gate stays open', 'ms'], [/^Release$/, 'Time to close', 'ms'], [/^MidiTrg$/, 'ON: MIDI notes trigger too'], [/^TrgMsk$/, 'Time in which nothing triggers again', 'ms'], [/^Attack$/, 'Time to open', 'ms'], [/^Panning$/, 'Time from one side to the other', 'ms'],
  [/^Tempo$/, 'Quarter notes in a minute'], [/Note\d?$/, 'Length of the echo as a note at this tempo'], [/Time\d?$/, 'The echo: the note\'s length and up to this range more or less', 'ms'], [/^Trig\.$/, 'TAP: the tempo tapped on the unit; MIDI: from MIDI clock'],
  [/^(Width|Height|Depth)$/, 'Size of the room', 'm'], [/^(Wid|Hei|Dep)Dec$/, 'Decay along this direction'], [/^(Wid|Hei|Dep|Wal)Fin$/, 'Fine adjustment'], [/^Wall$/, 'How uneven the walls are'], [/^Lis\.Pos$/, 'Place of the listener'],
  [/^ErType$/, 'Pattern of the reflections'], [/^Room$/, 'Spacing of the reflections'], [/^Live$/, 'How slowly the reflections fade'], [/^ErNumber$/, 'How many reflections'], [/FbDly$|^Fb\dDly$/, 'Delay of the feedback', 'ms'], [/InDly$/, 'Delay before the echo starts', 'ms'], [/(FbHigh|High)$/, 'High frequencies in the feedback: the lower, the darker'], [/^(L->R|R->L)\.Fb$/, 'Feedback into the other side; minus turns the phase', '%'],
  [/^(FbGain|Fb\dGain|[LR]\.Fb)$/, 'Amount fed back; minus turns the phase', '%'], [/^(ModFrq|Speed\d?)$/, 'Speed of the movement', 'Hz'], [/^DM\.Dep$/, 'Depth of the delay modulation (pitch)'], [/^AM\.Dep$/, 'Depth of the level modulation'], [/^Depth\d$|Dep\d?$/, 'Depth of the movement'], [/^Phase$/, 'Phase between the two sides', 'degrees'], [/^InMode$/, 'Mix: both inputs together; Stereo: each its own side'], [/^Direction$/, 'Order of the effects, or the way the sound moves'], [/^Output$/, 'Stereo: one effect in stereo; Monox2: each effect on its own output'],
  [/^Intelli$/, 'ON: the shift follows a key and a scale; OFF: a fixed shift'], [/^Key$/, 'Key of the scale'], [/^Scale$/, 'The scale the shift follows; User 1 and 2: see Pitch scales'], [/^Source$/, 'Signal: the pitch heard at the input; MIDI: the notes received'], [/^Sense$/, 'Sensitivity of the pitch detection'], [/^Pitch\d?$/, 'Shift: an interval up or down, two arrows an octave more'], [/^Fine\d?$/, 'Fine shift', 'cents'], [/^Base Key$/, 'The MIDI note that plays the original pitch; other notes shift it. OFF: notes do nothing'],
  [/^RecMode$/, 'Recording started by hand or by the input; Ovr: over what is there'], [/^(Start|End|Loop)$/, 'Place in the recording', 'ms'], [/^LopFin$/, 'Fine adjustment of the loop'], [/^(Pan\d|L\/R Bal|Type\d?)$/, 'Place or movement between left and right'],
  [/^([LRC]\.)?(Lvl|Level\d)$/, 'Level'], [/^Level\d$/, 'Level'], [/(Dly|Delay\d?)$/, 'Delay time', 'ms'],
];
const END_HELP = [
  [/(LoF|MiF|HiF)$/, 'Frequency of this band', 'Hz'], [/(LoG|MiG|HiG)$/, 'Gain of this band', 'dB'], [/([oi]Q|LowQ|MidQ|HigQ)$/, 'Width of the band: higher is narrower'], [/HPF$/, 'High-pass filter; THRU: none', 'Hz'], [/LPF$/, 'Low-pass filter; THRU: none', 'Hz'], [/^(Low|Mid|Hig)Lvl$/, 'Level of this band'], [/^(Low|Mid|Hig)Frq$/, 'Frequency of this band', 'Hz'], [/Lvl$/, 'Output level', 'dB'],
  [/Thrs$/, 'Level where the compression starts', 'dB'], [/Ratio$/, 'How strongly it compresses'], [/(Atck|Attack)$/, 'Time until it compresses', 'ms'], [/Rele$/, 'Time until it lets go', 's'], [/Gate$/, 'Noise gate: 0 none'], [/Freq$/, 'Where the added harmonics start', 'Hz'], [/Driv$/, 'How much is added'], [/Mix$/, 'Share of the effect'],
  [/^CmpTyp$/, 'The compressor before the distortion'], [/^Sustain$/, 'How long notes are held up'], [/^DstTyp$/, 'Kind of distortion'], [/^Drive$/, 'Amount of distortion'], [/^Tone$/, 'Dark to bright'],
];
const helpEntry = (name, end) => (end ? END_HELP : HELP).find(([re]) => re.test(name));
const unitOf = (name, end = false) => helpEntry(name, end)?.[2] ?? '';
export function helpOf(name, end = false) {
  const x = helpEntry(name, end);
  return x ? `${name}: ${x[1]}${x[2] ? ` (${x[2]})` : ''}` : name;
}

const SIDE = { L: 'Left', R: 'Right', C: 'Centre' };
/** [card, label] of a main effect's parameter: names that belong together share a card. */
export function place(t, name) {
  const T = typeName(t), has = (n) => MAIN[t - 1].some((x) => x.name === n);
  let m;
  if (/^(HPF|LPF|LoFrq|LoGain|HiFrq|HiGain)$/.test(name) || /^(Rev|Plt|Hal)LPF$/.test(name)) return ['Filters', name];
  if (/^(Trg|MidiTrg|Hold$|Release$|Attack$|Panning$)/.test(name) && T !== 'Freeze') return ['Trigger', name];
  if (T === 'Freeze') return [/^(RecMode|TrgDly)$/.test(name) ? 'Recording' : 'Playback', name];
  if (/^(Intelli|Key|Scale|Source|Sense|Base Key)$/.test(name)) return ['Pitch', name];
  if ((m = /^(?:Fb)?(\d)?(L->R|R->L)\.(.+)$/.exec(name))) return ['Across', name];
  if ((m = /^([LRC])\.(.+)$/.exec(name))) return [SIDE[m[1]], m[2]];
  if ((m = /^Fb(\d)(Dly|Gain)$/.exec(name))) return has(`Pitch${m[1]}`) ? [`Voice ${m[1]}`, `Fb${m[2]}`] : T === 'TmpEch4' ? [`Echo ${m[1]}`, `Fb${m[2]}`] : [`Feedback ${m[1]}`, m[2]];
  if ((m = /^(.+?)(\d)$/.exec(name))) return [T === 'DualFlg' ? 'Modulation' : `${has('Pitch1') ? 'Voice' : T === 'TmpEch4' ? 'Echo' : T === 'Pan/Pan' ? 'Pan' : 'Tap'} ${m[2]}`, T === 'DualFlg' ? name : m[1].trim()];
  if (/^(Tempo|Trig\.|Note|Time)$/.test(name)) return ['Tempo', name];
  if ((m = /^(Plt|Hal)(.+)$/.exec(name))) return [m[1] === 'Plt' ? 'Plate reverb' : 'Hall reverb', m[2]];
  if (/^Er(Type|Number|Dif|Dly)$|^(Room|Live)$/.test(name) || (has('ErType') && /^(Diffuse|Density|IniDly)$/.test(name) && !has('RevTime'))) return ['Early reflections', name];
  if (/^Fb(Dly|Gain|High)$/.test(name) && !has('ModFrq')) return ['Feedback', name];
  if (/^(Width|Height|Depth|Wall|Lis\.Pos)$/.test(name) && has('Width')) return ['Room', name];
  if (/^(Wid|Hei|Dep)Dec$/.test(name)) return ['Room decay', name];
  if (/^(Wid|Hei|Dep|Wal)Fin$/.test(name)) return ['Room fine', name];
  if (/^(Output|Direction|RevMix|L\/R Bal)$/.test(name)) return ['Routing', name];
  if (/^(ModFrq|Depth|DM\.Dep|AM\.Dep|InMode|Phase|FbGain)$/.test(name) || (name === 'Delay' && has('ModFrq'))) return ['Modulation', name];
  if (/^(Rev|HiRatio|Er\/Rev|Density|Diffuse|IniDly|InpMix|CrsDly)/.test(name) && has('RevTime')) return ['Reverb', name];
  if (/^(Type|Speed|F\/R Dep|L\/R Dep)$/.test(name)) return ['Pan', name];
  if (/^(Pitch|Fine|Delay)$/.test(name)) return ['Pitch', name];
  return ['Main', name];
}

// ------------------------------------------------------------------ the memory's parameters
/** The effect type a controller's list belongs to: 'pre0', 'main12', 'post1'. */
const assignId = (d, e) => (e === 0 ? `pre${d[O.pre + 1]}` : e === 1 ? `main${typeOf(d)}` : `post${d[O.post + 1]}`);
/** What controller n (0, 1) can move in this memory: [value, name] for its effect. */
export const assignChoices = (d, n) => (ASSIGN[assignId(d, d[O.control[n]])] ?? []).map(([, name], i) => [i, name]);
const lostControl = (d, e) => { for (const at of O.control) if (d[at] === e) d[at + 1] = 0; }; // as the OS does when that effect changes
const effectParams = [
  {
    key: 'type', label: 'Main effect', group: 'Memory', section: 'main', offset: O.type, options: TYPES.flatMap((T, i) => (T ? [[i + 1, T[0]]] : [])), control: 'list',
    help: 'The kind of main effect. On the unit it comes with the memory; here a new one starts from the first preset that has it',
    after: (d, t) => {
      const from = rom(presetWith(t));
      if (PRESET_NAMES.includes(M.tidy(titleOf(d)))) d.set(from.subarray(0, M.TITLE), 0); // still a preset's title: the new one's
      d.set(from.subarray(O.data, O.pre), O.data);
      d.set(from.subarray(O.on, O.control[0]), O.on);
      lostControl(d, 1);
    },
  },
  { key: 'bypass', label: 'BYPASS', group: 'Memory', section: 'main', offset: O.bypass, get: (d) => d[O.bypass] & 1, set: (d, v) => { d[O.bypass] = (d[O.bypass] & 0xfe) | (v & 1); }, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'The BYPASS key: On plays the direct sound only. Kept with the memory' },
  { key: 'on', label: 'On/Off', group: 'Memory', section: 'main', offset: O.on, k: HEAD[1][0][2], ...shapeOf(HEAD[1][0][2]), help: 'The main effect works' },
];
const balances = (d) => TYPES[typeOf(d) - 1]?.[1] ?? 1;
for (const n of [1, 2]) HEAD[n].slice(1).forEach(([off, name, k], i) => effectParams.push({
  key: `bal${n}_${i}`, label: name, group: 'Memory', section: 'main', offset: O.data + off, size: 2, k, ...shapeOf(k), help: `${name}: direct sound (0) against ${n === 1 ? 'effect' : `effect ${i + 1}`} (100)`, dynamic: (d) => (balances(d) === n ? {} : { hidden: true }),
}));
MAIN.forEach((list, i) => list.forEach((x) => {
  const t = i + 1, [group, label] = place(t, x.name), note = TIMED[x.k], at = O.data + x.off;
  const timed = (d) => { const f = (v) => ((noteTenths(Math.max(1, M.word(d, O.data)), Math.min(6, M.word(d, O.data + note))) + v) / 10).toFixed(1); return { format: f, parse: (s) => nearest(f, PARAMS[x.k][0], PARAMS[x.k][1], s, 'ms') }; };
  effectParams.push({ key: `t${t}_${x.off}_${x.k}`, label, group, section: 'main', offset: at, size: 2, t, k: x.k, name: x.name, ...shapeOf(x.k, unitOf(x.name)), help: helpOf(x.name), dynamic: (d) => (typeOf(d) !== t || !shownIn(x, d) ? { hidden: true } : note !== undefined ? timed(d) : {}) });
}));
const END_NAMES = { pre: 'PreFx', post: 'PostFx' };
const BAND = { Lo: 'low', Mi: 'middle', Hi: 'high' };
const endKey = (part, v, off) => `${part}${v}_${off}`;
const groupInfo = { Playback: { note: 'Recording is done on the unit; the recording is not part of a memory.' } };
for (const [part, base, list] of ENDS) {
  const e = part === 'pre' ? 0 : 2, title = END_NAMES[part], section = part, link = base + 2;
  const [onOff, type, stLink] = list[0][0];
  effectParams.push(
    { key: `${part}on`, label: onOff[1], group: title, section, offset: base, k: onOff[2], ...shapeOf(onOff[2]), help: part === 'pre' ? 'The first effect, before the main one' : 'The last effect, after the main one' },
    {
      key: `${part}type`, label: type[1], group: title, section, offset: base + 1, k: type[2], ...shapeOf(type[2]), help: 'P.EQ: equaliser; Comp.: compressor; AuralX: aural exciter; Dist.: distortion. A new type starts from its factory settings',
      after: (d, v) => { d.set(M.unhex(FACTORY[part][v]), link); lostControl(d, e); },
    },
    { key: `${part}link`, label: stLink[1], group: title, section, offset: link, k: stLink[2], ...shapeOf(stLink[2]), help: 'Stereo link: a change of one side goes to the other too', dynamic: (d) => (d[base + 1] < 3 ? {} : { hidden: true }) },
  );
  list.forEach((pages, v) => {
    const all = pages.slice(1).flat(), other = (name) => all.find((x) => x[1] === name.replace(/^[LR]/, (c) => (c === 'L' ? 'R' : 'L')));
    for (const [off, name, k] of all) {
      const m = /^([LR])\.(.+)$/.exec(name), pair = m ? other(name) : null;
      const kind = valueText(type[2], v).replace(/\.$/, '').replace('P.EQ', 'Equaliser').replace('Comp', 'Compressor').replace('AuralX', 'Exciter');
      const group = m ? `${title}: ${kind} ${SIDE[m[1]].toLowerCase()}` : /^Cmp|^(Sustain|Attack)$/.test(name) ? 'Compressor' : /^(Low|Mid|Hig)/.test(name) ? 'Tone' : 'Distortion';
      effectParams.push({
        key: endKey(part, v, off), label: m ? m[2] : name, group, section, offset: O.data + off, k, end: [part, v], name, ...shapeOf(k, unitOf(name, true)), help: helpOf(name, true), dynamic: (d) => (d[base + 1] === v ? {} : { hidden: true }),
        ...(pair ? { after: (d) => { if (d[link]) d[O.data + pair[0]] = d[O.data + off]; } } : {}),
      });
    }
  });
  const at = (name) => endKey(part, 0, list[0].slice(1).flat().find((x) => x[1] === name)[0]);
  for (const s of ['L', 'R']) {
    // THRU: beyond the picture's ends
    const cut = (type, what, thru) => ({ type, freq: at(`${s}.${what}`), label: what, hz: (_v, _k, text) => plain(text) || thru });
    groupInfo[`${title}: Equaliser ${SIDE[s].toLowerCase()}`] = { eq: { range: 15, bands: [cut('lowcut', 'HPF', 1), ...Object.entries(BAND).map(([b, label]) => ({ type: 'peak', freq: at(`${s}.${b}F`), gain: at(`${s}.${b}G`), q: at(`${s}.${b}Q`), label })), cut('highcut', 'LPF', 1e6)] } };
  }
}
const percent = (v) => `${(v / 10).toFixed(1)}%`;
const parsePercent = (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(1000, Math.round(x * 10))) : null; };
const LONGEST = Math.max(...Object.values(ASSIGN).map((l) => l.length));
O.control.forEach((at, i) => {
  const n = i + 1, group = `Controller ${n}`, end = (key, label, o, help) => ({ key: `c${n}${key}`, label, group, section: 'control', offset: at + o, size: 2, min: 0, max: 1000, format: percent, parse: parsePercent, control: 'knob', knobScale: 'raw', help });
  effectParams.push(
    { key: `c${n}effect`, label: 'Effect', group, section: 'control', offset: at, options: LISTS.effect.map((x, v) => [v, x]), control: 'list', help: `The effect controller ${n} works on. Which MIDI control it is: MIDI Controller ${n} on the System page`, after: (d) => { d[at + 1] = 0; } },
    { key: `c${n}param`, label: 'Parameter', group, section: 'control', offset: at + 1, options: range(0, LONGEST - 1).map((v) => [v, `Parameter ${v + 1}`]), control: 'list', help: 'What it moves', dynamic: (d) => ({ options: assignChoices(d, i) }) },
    end('min', 'Min', 2, 'Where the parameter stands with the controller at 0, in its range'),
    end('max', 'Max', 4, 'Where it stands with the controller at its highest'),
  );
});

// ------------------------------------------------------------------ playing a memory
const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : initSystem());
/** Whether the unit still hears the editor with bank b in use: each bank has its own MIDI channel. */
const hears = (sys, b, ch) => { const c = sys[S.channel + b]; return c === 0 || c === ch + 1; };
/** The messages that make the unit play number n (M.numberOf): a program change of the current bank's table, else another
 *  bank's after its bank select; none when no table holds it. */
export function playMessages(n, ctx) {
  const sys = sysOf(ctx), ch = chOf(ctx), cur = unit.bank ?? sys[S.bank];
  for (const b of [cur, ...[0, 1, 2, 3].filter((x) => x !== cur && hears(sys, x, ch))]) {
    const p = range(0, M.PROGRAMS - 1).find((x) => M.word(sys, 2 * (M.PROGRAMS * b + x)) === n);
    if (p === undefined) continue;
    const out = b === unit.bank ? [] : [M.selectBank(ch, b + 1)];
    unit.bank = b;
    return [...out, [0xc0 | ch, p]];
  }
  return [];
}
const memorySend = (m, d, ctx) => [M.memoryDump(chOf(ctx), m, d), ...playMessages(M.numberOf(1, m), ctx)];
const userName = (m, ctx) => ctx?.names?.effect?.get?.(`1:${m - 1}`);
const storeQuestion = (m, d, ctx) => {
  const now = userName(m, ctx);
  return `Write "${nameOf(d)}" into memory U${m} of the SPX990${now ? `, which holds "${String(now).trim()}"` : ', replacing what it holds'}? ${unit.sysRead && sysOf(ctx)[S.protect] ? 'Memory Protect was ON when the settings were read: it must be OFF.' : 'Memory Protect must be OFF, and no MIDI, card, system or Naming page shown.'}`;
};
const request = async (api, msg, ok, what) => {
  const reply = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = M.parse(raw); return !!y && ok(y); }, timeout: 3000 });
  const y = M.parse(reply.raw ?? reply);
  if (!y.ok) throw new Error(`${what}: the checksum does not match`);
  return y;
};
const readMemory = async (api, m) => (await request(api, M.request(chOf(api.ctx), 'M', m), (y) => y.kind === 'memory' && y.m === m, `Memory U${m}`)).data;

const effect = {
  key: 'effect', page: 'Memory', icon: '◆', label: 'Memory', size: SIZE, cols: 4, notLive: true, namesFrom: ['effect', 'system'],
  init: () => initial(),
  params: effectParams,
  sections: [{ key: 'main', label: 'Main effect' }, { key: 'pre', label: 'First effect (PreFx)' }, { key: 'post', label: 'Last effect (PostFx)' }, { key: 'control', label: 'Controllers' }],
  groupInfo,
  nameField: { length: M.TITLE, get: titleOf, set: setTitle, chars: TITLE_CHARS, label: 'Title', help: 'Letters, digits, ä ö ü, symbols and katakana. Stored with the memory' },
  note: () => `Edited here: the SPX990 takes no single parameter changes. Send writes this into memory U${unit.target} and plays it.`,
  target: {
    label: 'Memory', title: `The user memory Send writes (U1-U${MEMORIES})`,
    options: (ctx) => range(1, MEMORIES).map((m) => { const n = userName(m, ctx); return [m, n ? `U${m} ${String(n).trim()}` : `U${m}`]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: `Write this into the memory chosen above (U1-U${MEMORIES}) and play it`, question: (d, ctx) => storeQuestion(unit.target, d, ctx), build: (d, ctx) => memorySend(unit.target, d, ctx) },
  slots: {
    label: 'Memories', banks: [[0, `Presets P1-P${ROM}`], [1, `User U1-U${MEMORIES}`]],
    count: (bank) => (bank ? MEMORIES : ROM),
    slotLabel: (bank, i) => `${bank ? 'U' : 'P'}${i + 1}`,
    names: (bank) => (bank ? null : PRESET_NAMES),
    note: (bank) => (bank ? 'Edit reads a memory and plays it; Store writes the one edited here.' : 'The unit\'s presets: Edit opens one here. The unit plays it too if a program change table holds it (System page; the factory tables hold only user memories).'),
    writable: (bank) => bank === 1,
    name: nameOf,
    fetch: async (api, bank, i) => {
      const d = bank ? await readMemory(api, i + 1) : preset(i);
      if (bank) unit.target = i + 1;
      const out = playMessages(M.numberOf(bank, i + 1), api.ctx);
      if (out.length) api.send(out);
      return d;
    },
    fetchName: async (api, bank, i) => (bank ? nameOf(await readMemory(api, i + 1)) : PRESET_NAMES[i]),
    recall: (bank, i, ctx) => playMessages(M.numberOf(bank, i + 1), ctx),
    store: (_bank, i, ctx, d) => { unit.target = i + 1; return memorySend(i + 1, d, ctx); },
    storeQuestion: (_bank, i, ctx, d) => storeQuestion(i + 1, d, ctx),
  },
  toSyx: (d, ctx) => M.memoryDump(chOf(ctx), unit.target, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'memory' && x.ok) return x.data; } return null; },
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ user scales and tuning
export const initScales = () => M.unhex(FACTORY.scales);
const SCALE_FX = [['MonoPit', 1], ['DualPit', 2], ['TripPit', 3]]; // the effect, how many of a note's three pitches it uses
const steps = { 1: LISTS.mono.map((t, i) => [LISTS.monoMin + i, t]), 3: LISTS.pitch.map((t, i) => [LISTS.pitchMin + i, t]) };
const scaleParams = [
  { key: 'tune', label: 'Tune', group: 'Tuning', section: 's0', offset: SCALE.tune, min: 0, max: 7, format: (v) => `${LISTS.tune[v]} Hz`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(7, Math.round(x - Number(LISTS.tune[0])))) : null; }, control: 'knob', knobScale: 'raw', help: 'The A the pitch detection goes by, for every pitch effect' },
  ...SCALE_FX.flatMap(([fx, pitches], f) => [0, 1].flatMap((u) => range(0, pitches - 1).flatMap((p) => LISTS.note.map((note, n) => ({
    key: `s${f}u${u}p${p}n${n}`, label: note, group: pitches > 1 ? `User ${u + 1}, pitch ${p + 1}` : `User ${u + 1}`, section: `s${f}`, offset: SCALE.scales + SCALE.size * (2 * f + u) + 3 * n + p, signed: true, options: steps[pitches > 1 ? 3 : 1], control: 'list',
    help: `Where ${fx} sends the ${note === 'Tonic' ? 'key\'s own note' : `${note} above the key`}, as an interval from it; ------: none`,
  }))))),
];
const scales = {
  key: 'scales', mainlib: false, page: 'Pitch scales', icon: '♪', label: 'User scales', size: SCALES_SIZE, cols: 6, autoLoad: true,
  init: initScales,
  params: scaleParams,
  sections: SCALE_FX.map(([fx], f) => ({ key: `s${f}`, label: fx })),
  warning: () => (unit.scalesRead ? null : 'These scales have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'The scales User 1 and User 2 of the intelligent pitch effects. A change is stored on the unit at once; a memory uses it when it is played again.',
  fetch: async (api) => { const d = (await request(api, M.request(chOf(api.ctx), 'I'), (y) => y.kind === 'scales', 'User scales')).data; unit.scalesRead = true; return d; },
  receive: (raw) => { const x = M.parse(raw); return x?.kind === 'scales' && x.ok ? x.data : null; },
  sendParam: (_p, _v, d, ctx) => (unit.scalesRead ? [M.scalesDump(chOf(ctx), d)] : []),
  sendAll: {
    label: 'Send', title: 'Send the six user scales and the tuning',
    question: () => (unit.scalesRead ? 'Replace the user scales and the tuning of the SPX990?' : 'The unit\'s scales have not been read. Replace them by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.scalesRead = true; return [M.scalesDump(chOf(ctx), d)]; },
  },
  actions: [{ label: 'Factory scales', title: 'The scales the factory initialisation writes; Send stores them', run: (api) => { api.setData(initScales()); } }],
  toSyx: (d, ctx) => M.scalesDump(chOf(ctx), d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'scales' && x.ok) return x.data; } return null; },
};

// ------------------------------------------------------------------ program change tables and settings
export function initSystem() {
  const d = new Uint8Array(SYS_SIZE);
  FACTORY.tables.forEach((h, b) => d.set(M.unhex(h), 256 * b));
  d.set(M.unhex(FACTORY.settings), S.channel);
  return d;
}
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`0:${i}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.effect?.forEach?.((n, k) => { if (String(k).startsWith('1:')) m.set(k, n); }); return m; };
export const numberText = (n) => { const x = M.placeOf(n); return x ? `${'PUC'[x.area]}${x.m}` : '--'; };
const slotOf = (n) => { const x = M.placeOf(n); return x && x.area < 2 ? [x.area, x.m - 1] : null; };
const memList = (lo) => { const L = { object: 'effect', values: range(lo, M.NUMBERS), label: numberText, slot: slotOf }; return { control: 'list', options: programChoices(null, { ...L, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...L, names: memNames(ctx) }) }) }; };
const table0 = memList(0), foot1 = memList(1);
const listOf = (texts) => texts.map((t, i) => [i, t]);
const CC_NAMES = { 'MOD WH': 'modulation wheel', BREATH: 'breath control', 'FOOT C': 'foot control', 'PORT T': 'portamento time', 'DATA E': 'data entry', VOLUME: 'volume', 'SUST S': 'sustain switch', 'PORT S': 'portamento switch', 'SUST P': 'sostenuto pedal', 'SOFT P': 'soft pedal' };
const controlText = (t) => { const m = /^(\d+) ?(.*)$/.exec(t); return m ? `Control ${m[1]}${m[2] ? ` ${CC_NAMES[m[2]] ?? m[2]}` : ''}` : t; };
const sysParams = [
  { key: 'bank', label: 'Bank', group: 'MIDI', section: 'set', offset: S.bank, options: listOf(BANK_NAMES), control: 'list', help: 'The bank whose table and MIDI channel count' },
  ...BANK_NAMES.map((n, b) => ({ key: `ch${b}`, label: `Channel, bank ${n}`, group: 'MIDI', section: 'set', offset: S.channel + b, options: listOf(LISTS.channel), control: 'list', help: `The unit's MIDI channel while bank ${n} is in use, for SysEx too. Set the same channel on the Connect page; with OFF this editor loses the unit` })),
  ...[0, 1].map((n) => ({ key: `cc${n + 1}`, label: `MIDI Controller ${n + 1}`, group: 'MIDI', section: 'set', offset: S.control + n, options: listOf(LISTS.control.map(controlText)), control: 'list', help: `The MIDI control that works as controller ${n + 1}: it moves the parameter each memory names for it` })),
  { key: 'foot', label: 'Foot Switch Function', group: 'Foot switch', section: 'set', offset: S.foot, options: listOf(LISTS.foot), control: 'list', help: 'F.Sw Bypass: the foot switch bypasses; Memory Inc/Dec: it steps through the memories below' },
  { key: 'first', label: 'From', group: 'Foot switch', section: 'set', offset: S.range, size: 2, ...foot1, help: 'The first memory the foot switch steps through' },
  { key: 'last', label: 'To', group: 'Foot switch', section: 'set', offset: S.range + 2, size: 2, ...foot1, help: 'The last memory the foot switch steps through' },
  { key: 'input', label: 'Input Mode', group: 'Set on the unit only', section: 'set', offset: S.input, options: listOf(LISTS.input), control: 'list', readOnly: true, help: 'Which inputs feed the effects. The unit tells it but takes no change over MIDI: its page Input, under System' },
  { key: 'protect', label: 'User\'s Memory Protect', group: 'Set on the unit only', section: 'set', offset: S.protect, options: listOf(['OFF', 'ON']), control: 'list', readOnly: true, help: 'With ON the unit refuses memories sent to it. It takes no change over MIDI: its page Protect, under System' },
  ...range(0, 3).flatMap((b) => range(0, M.PROGRAMS - 1).map((p) => ({
    key: `b${b}p${p}`, label: `PGM ${p + 1}`, section: BANK_NAMES[b], group: `Bank ${BANK_NAMES[b]}, PGM ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: 2 * (M.PROGRAMS * b + p), size: 2, bank: b, ...table0,
    help: `Program change ${p + 1} plays this memory while bank ${BANK_NAMES[b]} is in use (P preset, U user, C memory card, -- nothing)`,
  }))),
];
const tableDump = (b, d, ctx) => M.bankDump(chOf(ctx), b + 1, d.subarray(256 * b, 256 * b + 256));
const allDumps = (d, ctx) => [...range(0, 3).map((b) => tableDump(b, d, ctx)), M.settingsDump(chOf(ctx), d)];
const intoSystem = (d, x) => {
  if (x?.kind === 'bank' && x.ok && x.b >= 1 && x.b <= 4) { d.set(x.table, 256 * (x.b - 1)); return true; }
  if (x?.kind === 'settings' && x.ok) { d.set(x.data, S.channel); return true; }
  return false;
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true, namesFrom: ['effect'],
  init: initSystem,
  params: sysParams,
  sections: [{ key: 'set', label: 'Settings' }, ...BANK_NAMES.map((n) => ({ key: n, label: `Program changes ${n}` }))],
  warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'A change is stored on the unit at once.',
  fetch: async (api) => {
    const d = Uint8Array.from(api.data), ch = chOf(api.ctx);
    for (let b = 0; b < 4; b++) intoSystem(d, await request(api, M.request(ch, 'T', b + 1), (y) => y.kind === 'bank' && y.b === b + 1, `Program changes ${BANK_NAMES[b]}`));
    intoSystem(d, await request(api, M.request(ch, 'S'), (y) => y.kind === 'settings', 'Settings'));
    unit.sysRead = true; unit.bank = d[S.bank];
    return d;
  },
  receive: (raw, data) => { const d = Uint8Array.from(data), x = M.parse(raw); if (!intoSystem(d, x)) return null; if (x.kind === 'settings') unit.bank = d[S.bank]; return d; },
  sendParam: (p, _v, d, ctx) => {
    if (!unit.sysRead) return [];
    if (p.bank !== undefined) return [tableDump(p.bank, d, ctx)];
    unit.bank = d[S.bank];
    return [M.settingsDump(chOf(ctx), d)];
  },
  sendAll: {
    label: 'Send', title: 'Send the four program change tables and the settings',
    question: () => (unit.sysRead ? 'Replace the four program change tables and the settings of the SPX990?' : 'The unit\'s settings have not been read. Replace its program change tables and settings by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.sysRead = true; unit.bank = d[S.bank]; return allDumps(d, ctx); },
  },
  actions: [{ label: 'Factory settings', title: 'The tables and settings the factory initialisation writes; Send stores them', run: (api) => { api.setData(initSystem()); } }],
  toSyx: (d, ctx) => allDumps(d, ctx).flat(),
  fromSyx: (msgs) => { const d = initSystem(); let any = false; for (const raw of msgs) any = intoSystem(d, M.parse(raw)) || any; return any ? d : null; },
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** The first value of the main effect whose name matches: {at, size, k, v, text}. */
function find(d, re) {
  const x = mainOf(d).find((y) => re.test(y.name));
  if (!x) return null;
  const y = { at: O.data + x.off, size: 2, k: x.k }, v = readAt(d, y);
  return { ...y, v, text: valueText(x.k, v) };
}
const amount = (x) => (x ? plain(x.text) : NaN);
const NAMED = (...names) => names.map((n) => TYPES.findIndex((T) => T?.[0] === n) + 1);
const REVERB = NAMED('Reverb', 'FiltRev', 'St.Rev', 'EchRoom', 'ThinER', 'FatER', 'GateRev', 'Reverse', 'Cho&Rev', 'Sym&Rev', 'Flg&Rev', 'Rev/Rev', 'ER/Rev', 'Ech/Rev', 'Cho/Rev');
const DELAY = NAMED('St.Echo', 'Dly-LCR', 'Echo', 'Mlt.Tap', 'TmpEch4', 'TmpEch1', 'TmpEch2', 'Ech/Rev');
const MODULATION = NAMED('Flanger', 'DualFlg', 'FM.Cho', 'Phaser', 'AM.Cho', 'Symphon', 'AutoPan', 'Cho&Rev', 'Sym&Rev', 'Flg&Rev', 'Cho/Rev', 'Pan/Pan');
const PITCH = NAMED('DualPit', 'MonoPit', 'TripPit', 'StPitch');
const RE = { seconds: /^(RevTime|PltRvT)$/, pre: /^(IniDly|PltDly)$/, delay: /^(L\.Dly|L\.FbDly|Delay1)$/, feedback: /^(L\.Fb|Fb1Gain|FbGain)$/, rate: /^(ModFrq|Speed1?)$/, depth: /^(Depth1?|DM\.Dep|L\/R Dep1?)$/ };
/** The first time of an echo in ms. */
function echoMs(d) {
  const x = find(d, /^(L\.)?Time1?$/);
  if (x) return (noteTenths(Math.max(1, M.word(d, O.data)), Math.min(6, M.word(d, O.data + TIMED[x.k]))) + x.v) / 10;
  return amount(find(d, RE.delay));
}
const endValue = (part, v, name) => { const [, , list] = ENDS.find(([p]) => p === part), [off, , k] = list[v].flat().find((x) => x[1] === name); return { at: O.data + off, size: 1, k }; };
const endText = (d, part, v, name) => { const x = endValue(part, v, name); return valueText(x.k, readAt(d, x)); };
/** The equalisers' left side as bands [{name, kind, hz, gain, q}]: the first and the last effect while they are P.EQ. */
export function eqBandsOf(d) {
  return ENDS.flatMap(([part, at]) => (d[at] && d[at + 1] === 0 ? Object.keys(BAND).map((b) => ({ name: `${END_NAMES[part]} ${BAND[b]}`, kind: 'peak', hz: plain(endText(d, part, 0, `L.${b}F`)), gain: plain(endText(d, part, 0, `L.${b}G`)), q: plain(endText(d, part, 0, `L.${b}Q`)) })) : []));
}
function toCommon(d) {
  const t = typeOf(d), type = typeName(t), effects = {}, level = d[O.on] ? clamp01(M.word(d, O.balance) / 100) : 0;
  if (REVERB.includes(t)) {
    const sec = amount(find(d, RE.seconds)), pre = amount(find(d, RE.pre));
    effects.reverb = { type, level, ...(Number.isFinite(sec) ? { seconds: sec, time: clamp01(sec / 25) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: clamp01(pre / 500) } : {}) };
  }
  if (DELAY.includes(t)) {
    const ms = echoMs(d), fb = amount(find(d, RE.feedback));
    effects.delay = { type, level, ms, time: clamp01(ms / 3000), feedback: clamp01(Math.abs(fb) / 100) };
  }
  if (MODULATION.includes(t)) {
    const hz = amount(find(d, RE.rate)), dep = amount(find(d, RE.depth));
    effects.modulation = { type, level, hz, rate: clamp01(hz / 20), depth: clamp01(dep / 100) };
    if (/Cho/.test(type)) effects.chorus = { ...effects.modulation };
  }
  if (PITCH.includes(t)) effects.pitch = { type, level };
  if (d[O.pre] && d[O.pre + 1] === 3) effects.distortion = { type: endText(d, 'pre', 3, 'DstTyp'), level: 1, drive: clamp01(plain(endText(d, 'pre', 3, 'Drive')) / 100) };
  if (ENDS.some(([, at]) => d[at] && d[at + 1] === 1)) effects.dynamics = { type: 'Compressor', level: 1 };
  const bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'Equaliser', bands };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'SPX990', type, data, match: hashBytes(data) } };
}
/** A memory of our own: a plain reverb, the first and last effect off. */
export function initial(title = 'Init', type = 'Hall', seconds = 2) {
  const d = new Uint8Array(SIZE); d[O.type] = NAMED('Reverb')[0];
  for (const [part, at] of ENDS) d.set(M.unhex(FACTORY[part][0]), at + 2);
  const out = setTitle(fit(d), title), put = (re, text) => { const x = find(out, re); writeAt(out, x, nearest((v) => valueText(x.k, v), PARAMS[x.k][0], PARAMS[x.k][1], String(text))); };
  out[O.on] = 1; M.setWord(out, O.data + HEAD[1][1][0], 100);
  for (const [re, x] of [[/^RevTyp$/, type], [/^RevTime$/, seconds], [/^HiRatio$/, 0.6], [/^IniDly$/, 20], [/^Diffuse$/, 8], [/^Density$/, 3], [/^RevDly$/, 10], [/^Er\/Rev$/, 60], [/^LPF$/, '10k'], [/^TrgLvl$/, 50]]) put(re, x);
  return out;
}
/** Values inside the ranges the unit's pages have for the memory's effects; an unknown main effect becomes initial()'s. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (!TYPES[typeOf(o) - 1]) o.set(initial().subarray(O.data), O.data);
  for (const [, at, list] of ENDS) if (!list[o[at + 1]]) o[at + 1] = 0;
  for (const x of shownValues(o)) { const [lo, hi] = PARAMS[x.k], v = readAt(o, x), c = Math.max(lo, Math.min(hi, v)); if (c !== v) writeAt(o, x, c); }
  O.control.forEach((at, n) => {
    if (o[at] >= LISTS.effect.length) o[at] = 0;
    if (o[at + 1] >= assignChoices(o, n).length) o[at + 1] = 0;
    for (const k of [2, 4]) if (M.word(o, at + k) > 1000) M.setWord(o, at + k, 1000);
  });
  for (let i = 0; i < M.TITLE; i++) if (!CODES.includes(o[i])) o[i] = 0x20;
  return o;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Memory (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, has = (k) => fx[k] && (fx[k].level ?? 1) > 0, T = (n) => NAMED(n)[0];
  const mod = has('modulation') ? 'modulation' : has('chorus') ? 'chorus' : null, words = (e) => String(e?.type ?? '').toLowerCase();
  let t = 0, used = [];
  if (has('delay') && has('reverb')) { t = T('Ech/Rev'); used = ['delay', 'reverb']; }
  else if (mod && has('reverb')) { t = T(/flang/.test(words(fx[mod])) ? 'Flg&Rev' : /symph/.test(words(fx[mod])) ? 'Sym&Rev' : 'Cho&Rev'); used = [mod, 'reverb']; }
  else if (has('reverb')) { t = T('Reverb'); used = ['reverb']; }
  else if (has('delay')) { t = T((fx.delay.ms ?? 0) > 740 ? 'Dly-LCR' : 'St.Echo'); used = ['delay']; }
  else if (mod) { const w = words(fx[mod]); t = T(/flang/.test(w) ? 'Flanger' : /phas/.test(w) ? 'Phaser' : /pan/.test(w) ? 'AutoPan' : /symph/.test(w) ? 'Symphon' : 'FM.Cho'); used = [mod]; }
  const d = t ? preset(presetWith(t)) : base?.length === SIZE ? Uint8Array.from(base) : initial();
  if (c?.name) setTitle(d, String(c.name));
  if (!t) r.dropped.push('No reverb, delay or modulation in the source: the memory keeps its effect');
  const put = (y, v) => { const n = y && Number.isFinite(v) ? nearest((z) => valueText(y.k, z), PARAMS[y.k][0], PARAMS[y.k][1], String(v)) : null; if (n === null) return false; writeAt(d, y, n); return true; };
  const set = (re, v, name) => { if (put(find(d, re), v)) r.approximated.push(name); };
  if (t) { d[O.on] = 1; d[O.pre] = 0; d[O.post] = 0; }
  for (const k of used) {
    const e = fx[k];
    r.mapped.push(`${k[0].toUpperCase()}${k.slice(1)} as ${typeName(t)}`);
    if (k === 'reverb') {
      set(RE.seconds, e.seconds ?? (Number.isFinite(e.time) ? e.time * 25 : NaN), 'Reverb time');
      set(RE.pre, e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 500 : NaN), 'Reverb pre-delay');
    } else if (k === 'delay') {
      const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 3000 : NaN), fb = Math.round(clamp01(e.feedback ?? NaN) * 99);
      for (const re of [/^L\.(Fb)?Dly$/, /^R\.(Fb)?Dly$/]) set(re, ms, 'Delay time');
      for (const re of [/^(L\.Fb|Fb1Gain)$/, /^R\.Fb$/]) set(re, fb, 'Delay feedback');
    } else {
      set(RE.rate, e.hz ?? (Number.isFinite(e.rate) ? e.rate * 20 : NaN), 'Modulation speed');
      set(RE.depth, Math.round(clamp01(e.depth ?? NaN) * 100), 'Modulation depth');
    }
  }
  const level = Math.round(Math.min(1, Math.max(...used.map((k) => fx[k].level ?? 1))) * 100);
  if (used.length) for (const [off] of HEAD[balances(d)].slice(1)) M.setWord(d, O.data + off, level);
  const done = [...used, 'eq'];
  if (has('distortion')) {
    d[O.pre] = 1; d[O.pre + 1] = 3; d.set(M.unhex(FACTORY.pre[3]), O.pre + 2);
    put(endValue('pre', 3, 'Drive'), Math.round(clamp01(fx.distortion.drive ?? 0.5) * 100));
    r.approximated.push('Distortion (first effect)'); done.push('distortion');
  }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain).sort((a, b) => a.hz - b.hz);
  if (bands.length) {
    d[O.post] = 1; d[O.post + 1] = 0; d.set(M.unhex(FACTORY.post[0]), O.post + 2); d[O.post + 2] = 1;
    const free = [...bands], ranges = { Lo: [0, 500], Mi: [500, 2500], Hi: [2500, 1e9] };
    const take = (b) => { const i = free.findIndex((y) => y.hz >= ranges[b][0] && y.hz < ranges[b][1]); return i < 0 ? null : free.splice(i, 1)[0]; };
    for (const b of Object.keys(BAND)) {
      const e = take(b);
      if (!e) continue;
      for (const s of ['L', 'R']) for (const [what, v] of [['F', e.hz], ['G', Math.max(-15, Math.min(15, Math.round(e.gain)))], ['Q', e.q ?? 0.7]]) put(endValue('post', 0, `${s}.${b}${what}`), v);
    }
    r.approximated.push('Equaliser (last effect, three bell bands)');
    if (free.length) r.dropped.push(`${free.length} more EQ band${free.length > 1 ? 's' : ''}`);
  }
  for (const k of Object.keys(fx)) if (!done.includes(k) && !(k === 'chorus' && mod === 'modulation')) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
/** Memory n of the demo unit: made up. */
const demoMemory = (n) => initial(`Demo ${n}`, ['Hall', 'Room', 'Vocal', 'Plate'][n % 4], 0.5 + (n * 7 % 40) / 10);
export function simulate() {
  const st = { memories: range(1, MEMORIES).map(demoMemory), system: initSystem(), scales: initScales(), playing: 1, buffer: demoMemory(1) };
  const channel = () => st.system[S.channel + st.system[S.bank]];
  const mine = (ch) => channel() === 0 || ch === ((channel() - 1) & 15);
  return {
    state: st,
    handle(b) {
      if (channel() >= 17) return [];
      if ((b[0] & 0xf0) === 0xc0) {
        const n = mine(b[0] & 15) ? M.word(st.system, 256 * st.system[S.bank] + 2 * (b[1] & 0x7f)) : 0, x = M.placeOf(n);
        if (x && x.area < 2) { st.playing = n; st.buffer = x.area ? Uint8Array.from(st.memories[x.m - 1]) : demoMemory(x.m); } // no card in it
        return [];
      }
      const x = M.parse(b);
      if (!x || !mine(x.ch)) return [];
      const ch = channel() ? channel() - 1 : 0;
      if (x.kind === 'request') {
        if (x.what === 'M') return x.n >= 1 && x.n <= MEMORIES ? [M.memoryDump(ch, x.n, st.memories[x.n - 1])] : [];
        if (x.what === 'T') return x.n >= 1 && x.n <= 4 ? [M.bankDump(ch, x.n, st.system.subarray(256 * (x.n - 1), 256 * x.n))] : [];
        return [x.what === 'S' ? M.settingsDump(ch, st.system) : M.scalesDump(ch, st.scales)];
      }
      if (!x.ok) return [];
      if (x.kind === 'memory') { if (x.m >= 1 && x.m <= MEMORIES && x.data[O.type] >= 1 && x.data[O.type] <= M.TYPES && !st.system[S.protect]) st.memories[x.m - 1] = Uint8Array.from(x.data); }
      else if (x.kind === 'scales') st.scales = Uint8Array.from(x.data);
      else if (x.kind === 'select') { if (x.b >= 1 && x.b <= 4) st.system[S.bank] = x.b - 1; }
      else {
        const keep = st.system.slice(S.input, S.control); // the input mode and the protect stay
        intoSystem(st.system, x); st.system.set(keep, S.input);
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages by name, files, pacing
function describe(raw) {
  const x = raw?.length ? M.parse(raw) : null;
  if (!x) return null;
  const bad = x.ok === false ? ', bad checksum' : '', L = (n) => BANK_NAMES[n - 1] ?? n;
  if (x.kind === 'request') return `SPX990 request ${{ M: `memory U${x.n}`, T: `program changes ${L(x.n)}`, S: 'settings', I: 'user scales' }[x.what]}`;
  if (x.kind === 'select') return `SPX990 select bank ${L(x.b)}${bad}`;
  if (x.kind === 'memory') return `SPX990 memory U${x.m}: ${nameOf(x.data)} (${typeName(typeOf(x.data))})${bad}`;
  return `SPX990 ${{ bank: `program changes ${L(x.b)}`, settings: 'settings', scales: 'user scales' }[x.kind]}${bad}`;
}
function libraryItems(msgs) {
  const items = [], sys = initSystem();
  for (const raw of msgs) {
    const x = M.parse(raw), id = String(items.length);
    if (!x?.ok) continue;
    if (x.kind === 'memory') items.push({ key: id, label: `Memory U${x.m}`, name: nameOf(x.data), object: 'effect', data: x.data, msgs: [raw] });
    else if (x.kind === 'scales') items.push({ key: id, label: 'User scales', name: '', object: 'scales', data: x.data, msgs: [raw] });
    else if (intoSystem(sys, x)) items.push({ key: id, label: x.kind === 'bank' ? `Program changes ${BANK_NAMES[x.b - 1]}` : 'Settings', name: '', object: 'system', data: Uint8Array.from(sys), msgs: [raw] });
  }
  return items;
}
/** The pause after a message before the next one (def.gapAfter): its time on the wire and the time the unit is busy with
 *  it (TIMES, measured in the emulator). */
function gapAfter(bytes) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) return wire + TIMES.recall;
  const x = M.parse(bytes);
  return x ? wire + (TIMES[x.kind] ?? 10) + 10 : 0;
}
const requestStep = (kind, n, label, group, entry, is, seconds) => ({ label, group, entry, bytes: (ctx) => M.request(chOf(ctx), kind, n), expect: 1, timeout: 3000, seconds, accept: (raw) => { const x = M.parse(raw); return !!x && is(x); } });

const def = {
  coverage: `Edits the SPX990's memories (all 36 main effects, the first and the last effect with every type, every name and value text its display shows, balance, BYPASS, what the two controllers move, the title), reads and writes the 100 user memories, plays any memory, and edits the user scales of the pitch effects, the program change tables A-D, the MIDI channels, controllers and foot switch. The unit takes no single parameter changes: Send writes a memory and plays it. Input mode, memory protect and the memory card are used on the unit only. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // and it answers no identity request (checked in the emulator)
  unitSetup: [
    { name: 'MIDI, card, system and Naming pages', value: 'closed', where: 'the display shows the title of a memory, or a page of its effects', need: 'everything this editor reads and sends.', required: true },
    { name: 'Channel', value: 'the channel here, or OMNI', where: 'Page3 MIDI Function, PGMtbl: Channel', need: 'everything this editor reads and sends.', required: true, more: 'Each bank A-D has its own channel; the one of the bank in use counts. OMNI on a fresh unit.' },
    { name: 'User\'s Memory Protect', value: 'OFF', where: 'Page5 System, Protect', need: 'Send and Store.', required: true },
  ],
  // no def.sysex: SysEx goes on the unit's MIDI channel (or any with OMNI), there is no device ID
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'Memory (the one chosen on the Memory page)', bytes: (ctx) => M.request(chOf(ctx), 'M', unit.target), timeout: 3000 },
    ...BANK_NAMES.map((n, b) => ({ label: `Program changes ${n}`, bytes: (ctx) => M.request(chOf(ctx), 'T', b + 1), timeout: 3000 })),
    { label: 'Settings', bytes: (ctx) => M.request(chOf(ctx), 'S'), timeout: 3000 },
    { label: 'User scales', bytes: (ctx) => M.request(chOf(ctx), 'I'), timeout: 3000 },
  ],
  fullDump: [
    ...range(1, MEMORIES).map((m) => requestStep('M', m, `Memory U${m}`, 'the 100 user memories', 'User memories U1-U100', (x) => x.kind === 'memory' && x.m === m, 0.2)),
    ...range(1, 4).map((n) => requestStep('T', n, `Program changes ${BANK_NAMES[n - 1]}`, 'the program change tables', 'Program changes and settings', (x) => x.kind === 'bank' && x.b === n, 0.15)),
    requestStep('S', 0x20, 'Settings', 'the settings', 'Program changes and settings', (x) => x.kind === 'settings', 0.1),
    requestStep('I', 0x20, 'User scales', 'the user scales', 'User scales', (x) => x.kind === 'scales', 0.2),
  ],
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => { const x = M.parse(raw); return !!x && !['request', 'select'].includes(x.kind) && x.ok; },
  describe,
  libraryItems,
  simulate,
  objects: [effect, scales, system],
  midiNotes: [
    'SysEx is taken when (byte 2 XOR the channel - 1) leaves 00h (bulk) or 20h (request); any channel with OMNI. Nothing is taken or answered while a MIDI, card, system or Naming page is shown.',
    'Requests F0 43 2n 7E "LM  8A21" k m F7: M (user memory 1-100), T (program changes, bank 1-4), S 20 (settings), I 20 (user scales).',
    'Dumps F0 43 0n 7E, the count (7 bits each), "LM  8A21" k m, the data, F7 after a checksum: -(sum of the counted bytes) & 7Fh. A memory goes as 149 bytes in high / low nybbles; a table as 128 numbers of two 7-bit bytes (0 nothing, 1-80 presets, 81-180 user, 181-280 card).',
    'Bank select: F0 43 0n 7C 00 0D "LM  8A21" "U " 01 00 b, the checksum, F7.',
    'There is no parameter change message. A memory dump is stored and not played, even if that memory is playing: a program change plays it. With Memory Protect ON memories are refused, the other dumps are taken.',
    'The two controllers move the parameter the memory names. Notes trigger the effects with MidiTrg and set the pitch from Base Key; MIDI clock sets the tempo of the tempo echoes with Trig. at MIDI.',
  ],
};

export default withFirmware(def, firmware, ['effect']);

export const _test = { unit, effect, scales, system, effectParams, sysParams, scaleParams, toCommon, fromCommon, describe, libraryItems, gapAfter, playMessages, eqBandsOf, place, MAIN };
