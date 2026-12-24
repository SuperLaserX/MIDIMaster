// Yamaha SPX1000 (effects unit, OS V1.1 '8908'): the editor from its EPROM (see docs/devices/yamaha-spx1000.md). Every
// parameter, range and value text is what the unit's own display routines give (yamaha-spx1000-fw.js, written by
// tools/yamaha/spx1000/spx1000_fw.mjs); the messages and layouts are in yamaha-spx1000-common.js; all of it is checked
// against the OS in an emulator (tools/yamaha/spx1000/check_editor.mjs).
//   effect    a memory: its title, one of 40 program types with that type's parameters, the equaliser or dynamic filter,
//             balance and output level, the two foot volumes. The unit takes no parameter changes: Send writes the memory
//             into a user memory (41-99) and plays it with a program change
//   er        the four user early reflection patterns (EARLY REF. 3): a change goes to the unit as the whole pattern
//   system    the program change tables A-D and the MIDI, foot switch and input settings
// The unit takes and answers nothing while a UTILITY page is shown, and takes no dump with MEMORY PROTECT on.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { FIRMWARE, TYPES, EQS, LEVELS, PARAMS, TEXTS, PAGES, FACTORY, CHARS, TIMES } from './yamaha-spx1000-fw.js';
import { needsUnit } from './unit-presets.js';
import { neutral } from './yamaha-fx-start.js';
import * as M from './yamaha-spx1000-common.js';
import { FACTOR, number, parseText, shape } from './yamaha-spx1000-common.js';

export { FIRMWARE, TYPES, PARAMS, PAGES, FACTORY };
export { parseText } from './yamaha-spx1000-common.js';
const { O, S, SIZE, SYS_SIZE, ROM, MEMORIES, ER } = M;
const FAMILY = 'yamaha-spx1000';
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const BANK_NAMES = ['A', 'B', 'C', 'D'];

/** What the editor knows of the unit: its program change bank, the user memory Send writes, the early reflection
 *  pattern on the page and whether the pattern and the settings shown came from the unit. */
const unit = { bank: null, target: MEMORIES, er: 0, erRead: false, sysRead: false };

// ------------------------------------------------------------------ texts
/** Firmware parameter k: {k, name, min, max, signed, table}. */
export const par = (k) => { const [name, min, max, signed, table] = PARAMS[k]; return { k, name, min, max, signed: !!signed, table }; };
const shown = (k) => PARAMS[k][4] >= 0;
export const valueText = (k, v) => M.unfold(TEXTS[PARAMS[k][4]], v);
const pageText = (key) => (v) => M.unfold(PAGES[key][2], v);
const CODES = [...CHARS, ...range(0x20, 0x7d).filter((c) => !CHARS.includes(c))]; // TITLE EDIT's, then the other ASCII ones
const CODE_OF = new Map(CODES.map((c) => [M.lcdChar(c), c]));
const TITLE_CHARS = [...CODE_OF.keys()].join('');
export const titleOf = (d) => Array.from(d.subarray(0, M.TITLE), M.lcdChar).join('').replace(/\s+$/, '');
export function setTitle(d, text) {
  const t = [...String(text ?? '')].filter((c) => CODE_OF.has(c));
  for (let i = 0; i < M.TITLE; i++) d[i] = i < t.length ? CODE_OF.get(t[i]) : 0x20;
  return d;
}

// ------------------------------------------------------------------ memories
/** Neutral settings of program type t (1-40) under its ROM memory's title. The ROM memories' own settings are read from the unit. */
export function start(t, seed = 0) {
  const d = setTitle(new Uint8Array(SIZE), typeName(t)), T = TYPES[t - 1];
  const of = (k, i) => { const p = par(k); return shown(k) ? neutral(p.name, p.min, p.max, (v) => valueText(k, v), seed && seed + i) : p.min; };
  d[O.type] = t;
  for (const [i, [off, k]] of [...T[1], ...T[2], ...LEVELS[T[4]]].entries()) M.setWord(d, O.data + off, of(k, i));
  for (const [i, [off, k]] of EQS[T[3]].entries()) d[O.data + off] = of(k, i) & 0xff;
  for (const n of [0, 1]) { M.setWord(d, O.data + 98 + 6 * n, footChoices(t)[0][0]); M.setWord(d, O.data + 102 + 6 * n, 1000); } // the first parameter, 0 to 100%
  return d;
}
/** What the demo unit's ROM memories 1-40 hold: made up, or what a check puts here (the EPROM's). */
export const demoRom = { of: null };
export const demoPreset = (i) => (demoRom.of ? Uint8Array.from(demoRom.of[i]) : start(i + 1, i + 1));
export const typeOf = (d) => d[O.type];
export const typeName = (t) => TYPES[t - 1]?.[0] ?? `type ${t}`;
export const nameOf = (d) => titleOf(d).trim() || typeName(typeOf(d));
const PRESET_NAMES = TYPES.map(([name]) => name); // each type's name is its ROM memory's title

const shapes = new Map();
const shapeOf = (k) => { if (!shapes.has(k)) { const p = par(k); shapes.set(k, { signed: p.signed, ...shape((v) => valueText(k, v), p.min, p.max) }); } return shapes.get(k); };

/** What the display's short names stand for: the start of a tooltip. */
const HELP = [
  [/^(REV TIME|RV\. RT|PLT RT|HAL RT)$/, 'Reverb time'], [/HIGH$/, 'Decay of the high frequencies: the higher, the brighter'], [/^(DIFFUSION|(PLT|HAL|ER|REV) DIFF)$/, 'Density of the reflections, from separate to smooth'],
  [/INI DLY$/, 'Delay before the effect starts'], [/^HPF FRQ/, 'High-pass filter; THRU: none'], [/LPF( FRQ\.)?$/, 'Low-pass filter; THRU: none'], [/^ER\/REV BAL$/, 'Early reflections against reverb'],
  [/^(REV|ER|RV\.|PLT|HAL) DLY$/, 'Delay before it starts'], [/^DENSITY$/, 'Density of the reflections'], [/^(TRG\. LEVEL|A\.TRG LVL)$/, 'Input level that triggers'], [/^TRG\.? DLY$/, 'From the trigger to the start; minus: the sound is delayed so that it starts before the trigger'],
  [/^TRG\. MSK$/, 'No new trigger for this long'], [/^HOLD$/, 'Time the gate stays open'], [/RELEASE$|RELS$/, 'Time to close, or for the gain to come back'], [/^MIDI TRG\.$/, 'ON: MIDI notes trigger too'], [/^BASE KEY$/, 'The MIDI note that plays the original pitch; other notes shift it. OFF: notes do nothing'],
  [/^(WIDTH|HEIGHT|DEPTH)$/, 'Size of the room'], [/^WALL VARY$/, 'Irregularity of the walls'], [/^LIS\. POSI\.$/, 'Where the listener is in the room'], [/ FINE$/, 'Fine adjustment'], [/^[WHD] DECAY$/, 'Decay between the side walls (W), floor and ceiling (H), front and back (D), times the reverb time'],
  [/^ROOM SIZE$/, 'Spacing of the reflections'], [/^LIVENESS$/, 'How slowly the reflections fade'], [/^ER NUMBER$/, 'How many reflections'], [/^(FB|F\.B\.|[LR]ch F\.B\.|[123LR] F\.B\.).*(GAIN|F\.B\.)$|F\.B\.$|GAIN$/, 'Amount fed back; minus turns the phase'],
  [/^MOD\. FRQ$|SPEED$|(CH|SY)\. FRQ$/, 'Speed of the movement'], [/^(DM DEPTH|CH\.DM DEPTH)$/, 'Depth of the delay modulation (pitch)'], [/^(AM DEPTH|CH\.AM DEPTH)$/, 'Depth of the level modulation'], [/DEPTH\d?$|DPT$/, 'Depth of the movement'], [/^MOD\.\s?DLY/, 'Delay that is modulated'], [/^PHASE$/, 'Phase between the two sides'],
  [/PITCH$/, 'Shift in semitones'], [/LEVEL$|LVL$/, 'Level'], [/^MODE$/, 'ST: one stereo effect input; MONOx2: left feeds the first effect, right the second'], [/^REC\. MODE$/, 'AUTO: recording starts at the trigger; MANUAL: with the key'], [/^START$|^END$|^LOOP$/, 'Place in the recording'],
  [/^INPUT TRG$/, 'ON: the input level plays the recording'], [/^ANALOG TRG$/, 'ON: the trigger jack plays the recording'], [/THRSLD$|^THRESHOLD$|THRS$/, 'Level where it starts to work'], [/RATIO$/, 'How strongly it works'], [/^DET\. DLY$/, 'Delay of the detector against the sound; minus: it acts ahead'], [/^DET\. HPF$/, 'High-pass filter of the detector only'],
  [/DIST(ORTION)?$/, 'Amount of distortion'], [/ENHANCE$/, 'Amount of added harmonics'], [/DLY$|DELAY$/, 'Delay time'],
];
const helpOf = (name) => { const x = HELP.find(([re]) => re.test(name)); return x ? `${name}: ${x[1].charAt(0).toLowerCase()}${x[1].slice(1)}`.replace(/: mIDI/, ': MIDI') : name; };

const PART = { CO: 'Compressor', DI: 'Distortion', CH: 'Chorus', SY: 'Symphonic', EX: 'Aural Exciter', RV: 'Reverb' };
/** [card, label] of a parameter of type t (g 0 PARAM, 1 INT PARAM): names that start alike share a card. */
export function place(t, g, name) {
  let m;
  if (PART[name]) return ['Effects', PART[name]];
  if ((m = /^(CO|DI|CH|SY|EX|RV)\.\s?(.+)$/.exec(name))) return [PART[m[1]], m[2]];
  if ((m = /^PLT (.+)$/.exec(name))) return ['Plate', m[1]];
  if ((m = /^HAL (.+)$/.exec(name))) return ['Hall', m[1]];
  if ((m = /^([123]) (.+)$/.exec(name))) return [t === 35 ? `Pan ${m[1]}` : `Voice ${m[1]}`, m[2]];
  if ((m = /^([LR]) (PITCH|FINE|DLY|F\.B\.|INI DLY)$/.exec(name))) return [m[1] === 'L' ? 'Left' : 'Right', m[2]];
  if ((m = /^([LRC])ch (.+)$/.exec(name))) return [{ L: 'Left', R: 'Right', C: 'Centre' }[m[1]], m[2]];
  if ((m = /^([LR])FB DLY$/.exec(name))) return [m[1] === 'L' ? 'Left' : 'Right', 'FB DLY'];
  if ((m = /^FB([12]) (.+)$/.exec(name))) return [`Feedback ${m[1]}`, m[2]];
  if (/^FB /.test(name)) return ['Feedback', name];
  if (/^(TRG|A\.TRG|MIDI TRG|INPUT TRG|ANALOG TRG)/.test(name)) return ['Trigger', name];
  if ([1, 2, 3, 4, 5].includes(t) && /^(HOLD|RELEASE)$/.test(name)) return ['Trigger', name];
  if (t >= 28 && t <= 30 && name === 'RELEASE') return ['Trigger', name];
  if (/^(HPF FRQ\.|LPF FRQ\.)$/.test(name)) return ['Filters', name];
  if (/^(WIDTH|HEIGHT|DEPTH|WALL VARY|LIS|W\.VARY|[WHD] DECAY)/.test(name)) return ['Room', name];
  if (t === 32 && /^(ER |ROOM|LIVE)/.test(name)) return ['Early reflections', name];
  if (t === 33 && name === 'ECHO HIGH') return ['Echo', name];
  if ((t >= 32 && t <= 34) && /^(REV|HIGH$)/.test(name)) return ['Reverb', name];
  if (t === 36 && /^(EXPND)/.test(name)) return ['Expander', name];
  if (t === 36 && /^DET/.test(name)) return ['Detector', name];
  if ([23, 24, 40].includes(t) && /^(START|END|LOOP|LOOP FINE)$/.test(name)) return ['Playback', name];
  if ([23, 24, 40].includes(t) && /^(PITCH|BASE KEY)/.test(name)) return ['Pitch', name];
  return [g ? 'More' : 'Main', name];
}
/** A multi effect's part is shown while its switch is on, as on the unit. */
const partOf = (t, name) => {
  const m = t >= 28 && t <= 30 && /^(CO|DI|CH|SY|EX|RV)\./.exec(name);
  if (!m) return null;
  const i = TYPES[t - 1][1].findIndex(([, k]) => PARAMS[k][0] === m[1]);
  return O.data + TYPES[t - 1][1][i][0];
};

// a foot volume's parameter: PARAM entries from 0, INT PARAM from 20, EQ from 30, levels from 60
const FOOT = [0, 20, 30, 60];
export function footChoices(t) {
  const T = TYPES[t - 1];
  if (!T) return [];
  const eq = EQS[T[3]];
  return [T[1], T[2], eq, LEVELS[T[4]]].flatMap((list, g) => list.flatMap(([, k], i) => {
    if (!shown(k)) return [];
    const name = PARAMS[k][0];
    return [[FOOT[g] + i, PART[name] ? `${PART[name]} on / off` : k === 150 ? 'EQ / OFF / D.FLT' : g === 2 && !/EQ|FLT|LOW|HI/.test(name) ? `D.FLT ${name}` : name]];
  }));
}
const ANY_FOOT = range(0, 63).map((v) => [v, `Parameter ${v}`]);

const effectParams = [
  {
    key: 'type', label: 'Program type', group: 'Memory', section: 'main', offset: O.type, options: TYPES.map((T, i) => [i + 1, T[0]]), control: 'list',
    help: 'The kind of effect (the 40 ROM memories\' types). A new one starts with neutral settings',
    after: (d, v) => {
      const own = PRESET_NAMES.includes(M.tidy(titleOf(d))); // still a ROM memory's title: the new type's then
      d.set(start(v).subarray(own ? 0 : O.data), own ? 0 : O.data);
    },
  },
  { key: 'bypass', label: 'BYPASS', group: 'Memory', section: 'main', offset: O.bypass, get: (d) => d[O.bypass] & 1, set: (d, v) => { d[O.bypass] = (d[O.bypass] & 0xfe) | (v & 1); }, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'Kept with the memory: On plays the direct sound only' },
];
for (const [i, T] of TYPES.entries()) {
  const t = i + 1;
  [T[1], T[2]].forEach((list, g) => list.forEach(([off, k]) => {
    if (!shown(k)) return;
    const name = PARAMS[k][0], [group, label] = place(t, g, name), sw = partOf(t, name);
    effectParams.push({
      key: `t${t}_${off}`, label, group, section: g ? 'internal' : 'main', offset: O.data + off, size: 2, t, k, ...shapeOf(k), help: PART[name] ? `${PART[name]} on or off` : helpOf(name),
      dynamic: (d) => (typeOf(d) === t && (sw === null || M.word(d, sw)) ? {} : { hidden: true }),
    });
  }));
}
// the equaliser and the dynamic filter: types with two effects (31-35) have a left and a right equaliser
const EQ_CARD = [/^LOW/, 'Low band'], HI_CARD = [/^HI /, 'High band'];
EQS.forEach((list, e) => {
  const at = Object.fromEntries(list.map(([off, k]) => [PARAMS[k][0], O.data + off]));
  const mine = (d) => TYPES[typeOf(d) - 1]?.[3] === e;
  for (const [off, k] of list) {
    const name = PARAMS[k][0], o = O.data + off;
    const side = e && /^[LR] /.test(name) ? name.slice(0, 2) : '', base = name.slice(side.length);
    const isBand = EQ_CARD[0].test(base) || HI_CARD[0].test(base);
    const band = EQ_CARD[0].test(base) ? 'LOW' : 'HI';
    const group = k === 150 ? (e ? 'Equaliser left / right' : 'Equaliser') : isBand ? `${side ? (side === 'L ' ? 'Left ' : 'Right ') : ''}${band === 'LOW' ? 'Low band' : 'High band'}`.replace(/^(Left|Right) (.)/, (_, a, b) => `${a} ${b.toLowerCase()}`) : 'Dynamic filter';
    const show = (d) => {
      if (!mine(d)) return false;
      if (k === 150) return true;
      const mode = d[at.EQ];
      if (isBand) return mode === 0 && (!/ Q$/.test(name) || d[at[`${side}${band} EQ`]] === 0);
      if (mode !== 2) return false;
      const lfo = d[at['CTL TYPE']] === 1;
      if (name === 'LFO FRQ.') return lfo;
      if (/^(SHIFT|SENSITIVITY|DECAY)$/.test(name)) return !lfo;
      return name !== 'GAIN' || d[at['FLT TYPE']] === 3;
    };
    const label = isBand ? base.replace(/^(LOW|HI) /, '').replace(/^EQ$/, 'TYPE').replace(/^F$/, 'FRQ.').replace(/^G$/, 'GAIN') : name;
    effectParams.push({
      key: `e${e}_${off}`, label, group, section: 'eq', offset: o, k, ...shapeOf(k),
      ...(k === 150 ? { options: [[0, 'EQ'], [1, 'OFF'], [2, 'D.FLT']], help: 'Equaliser, nothing, or the dynamic filter, before the effect' } : { help: EQ_HELP(name, base) }),
      dynamic: (d) => (show(d) ? {} : { hidden: true }),
    });
    if (isBand && / EQ$/.test(name)) { // for the curve: 1 while this band is a peak (its shelf twin takes the parameter itself)
      effectParams.push({ key: `e${e}_${off}p`, label: `${name} peak`, group, section: 'eq', offset: o, get: (d) => (d[o] ? 0 : 1), set: () => {}, options: [[0, 'Off'], [1, 'On']], readOnly: true, generator: false, dynamic: () => ({ hidden: true }) });
    }
  }
});
function EQ_HELP(name, base) {
  if (/ EQ$/.test(name)) return 'PEAK: a bell; SHLV: everything beyond the frequency';
  if (/ Q$/.test(base) || base === 'Q') return `${name}: width of the band; higher is narrower`;
  return { 'CTL TYPE': 'What moves the filter: the input level or an LFO', 'F CENTER': 'Frequency the filter moves from', 'F DEPTH': 'How far it moves, in octaves', SHIFT: 'Direction of the movement', SENSITIVITY: 'How strongly the input level moves it', DECAY: 'How fast it moves back', 'LFO FRQ.': 'Speed of the LFO' }[name] ?? name;
}
LEVELS.forEach((list, e) => list.forEach(([off, k]) => {
  const name = PARAMS[k][0];
  effectParams.push({
    key: `l${e}_${off}`, label: name, group: 'Level', section: 'level', offset: O.data + off, size: 2, k, ...shapeOf(k), help: /^BAL/.test(name) ? 'Direct sound (0) against effect (100)' : 'Output level of the effect',
    dynamic: (d) => (TYPES[typeOf(d) - 1]?.[4] === e ? {} : { hidden: true }),
  });
}));
const percent = (v) => `${(v / 10).toFixed(1)}%`;
for (const n of [1, 2]) {
  const o = O.data + 98 + 6 * (n - 1), group = `Foot volume ${n}`;
  effectParams.push(
    { key: `fv${n}`, label: 'Parameter', group, section: 'level', offset: o, size: 2, options: ANY_FOOT, control: 'list', help: `What the pedal at FOOT VOL ${n}, or the MIDI control ASS${n} (System page), moves`, dynamic: (d) => { const c = footChoices(typeOf(d)), v = M.word(d, o); return { options: c.some(([x]) => x === v) ? c : [...c, [v, `Parameter ${v} (not in this type)`]] }; } },
    { key: `fv${n}min`, label: 'MIN', group, section: 'level', offset: o + 2, size: 2, min: 0, max: 1000, format: percent, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(1000, Math.round(x * 10))) : null; }, control: 'knob', knobScale: 'raw', help: 'Where the parameter stands with the pedal up, in its range' },
    { key: `fv${n}max`, label: 'MAX', group, section: 'level', offset: o + 4, size: 2, min: 0, max: 1000, format: percent, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(1000, Math.round(x * 10))) : null; }, control: 'knob', knobScale: 'raw', help: 'Where the parameter stands with the pedal down' },
  );
}
const curve = (e, side) => {
  const key = (name) => `e${e}_${EQS[e].find(([, k]) => PARAMS[k][0] === name)[0]}`;
  const names = e ? [`${side} LOW`, `${side} HI`].map((b) => [`${b} EQ`, `${b} F`, `${b} G`, `${b} Q`]) : [['LOW EQ', 'LOW FRQ.', 'LOW GAIN', 'LOW Q'], ['HI EQ', 'HI FRQ.', 'HI GAIN', 'HI Q']];
  return {
    range: 15,
    bands: names.flatMap(([on, f, g, q], i) => [
      { type: i ? 'highshelf' : 'lowshelf', on: key(on), freq: key(f), gain: key(g), label: M.tidy(`${on.replace(/ EQ$/, '')}`) },
      { type: 'peak', on: `${key(on)}p`, freq: key(f), gain: key(g), q: key(q), label: M.tidy(`${on.replace(/ EQ$/, '')}`) },
    ]),
  };
};
const groupInfo = {
  Equaliser: { eq: curve(0) }, 'Equaliser left / right': { eq: [curve(1, 'L'), curve(1, 'R')] },
  Playback: { note: 'RECORD and OVER DUB are done on the unit. The recording itself is not part of a memory.' },
};

// ------------------------------------------------------------------ playing a memory
const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : initSystem());
/** Whether the unit still hears the editor with bank b selected: each bank has its own MIDI channel. */
const hears = (sys, b, ch) => { const c = sys[S.channel + b]; return c === 0 || c === ch + 1; };
/** The messages that make the unit play memory m: a program change the current bank's table gives, else another bank's
 *  after its bank select; none when no table holds m. */
export function playMessages(m, ctx) {
  const sys = sysOf(ctx), ch = chOf(ctx);
  const cur = unit.bank ?? sys[S.bank];
  for (const b of [cur, ...[0, 1, 2, 3].filter((x) => x !== cur && hears(sys, x, ch))]) {
    const p = Array.from(sys.subarray(b * 128, b * 128 + 128)).indexOf(m);
    if (p < 0) continue;
    const out = b === unit.bank ? [] : [M.selectBank(ch, b + 1)];
    unit.bank = b;
    return [...out, [0xc0 | ch, p]];
  }
  return [];
}
const memorySend = (m, d, ctx) => [M.memoryDump(chOf(ctx), m, d), ...playMessages(m, ctx)];
const userName = (m, ctx) => ctx?.names?.effect?.get?.(`1:${m - ROM - 1}`);
const storeQuestion = (m, d, ctx) => { const now = userName(m, ctx); return `Write "${nameOf(d)}" into memory ${m} of the SPX1000${now ? `, which holds "${String(now).trim()}"` : ', replacing what it holds'}? MEMORY PROTECT must be off and no UTILITY page shown.`; };
const request = async (api, msg, ok, what) => {
  const reply = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = M.parse(raw); return !!y && ok(y); }, timeout: 3000 });
  const y = M.parse(reply.raw ?? reply);
  if (!y.ok) throw new Error(`${what}: the checksum does not match`);
  return y;
};
const readMemory = async (api, m) => (await request(api, M.request(chOf(api.ctx), 'M', m), (y) => y.kind === 'memory' && y.m === m, `Memory ${m}`)).data;
const memOf = (bank, i) => (bank ? ROM + 1 : 1) + i;

const effect = {
  key: 'effect', page: 'Memory', icon: '◆', label: 'Memory', size: SIZE, cols: 4, notLive: true, namesFrom: ['effect', 'system'],
  init: () => start(1),
  params: effectParams,
  sections: [{ key: 'main', label: 'Effect' }, { key: 'internal', label: 'Internal parameters' }, { key: 'eq', label: 'Equaliser' }, { key: 'level', label: 'Levels and pedals' }],
  groupInfo,
  nameField: { length: M.TITLE, get: titleOf, set: setTitle, chars: TITLE_CHARS, label: 'Title', help: 'Letters, digits, ä ö ü, symbols and katakana. Stored with the memory' },
  note: () => `Edited here: the SPX1000 takes no single parameter changes. Send writes this into memory ${unit.target} and plays it.`,
  target: {
    label: 'Memory', title: 'The user memory Send writes (41-99)',
    options: (ctx) => range(ROM + 1, MEMORIES).map((m) => { const n = userName(m, ctx); return [m, n ? `${m} ${String(n).trim()}` : String(m)]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Write this into the memory chosen above (41-99) and play it', question: (d, ctx) => storeQuestion(unit.target, d, ctx), build: (d, ctx) => memorySend(unit.target, d, ctx) },
  slots: {
    label: 'Memories', banks: [[0, 'ROM 1-40'], [1, 'User 41-99']],
    count: (bank) => (bank ? MEMORIES - ROM : ROM),
    slotLabel: (bank, i) => String(memOf(bank, i)),
    names: (bank) => (bank ? null : PRESET_NAMES),
    note: (bank) => (bank ? 'Edit reads a memory and plays it; Store writes the one edited here.' : 'Edit reads the memory from the unit, which has to be connected, and plays it. There is one ROM memory for each type.'),
    writable: (bank) => bank === 1,
    name: nameOf,
    fetch: async (api, bank, i) => {
      const m = memOf(bank, i);
      if (!bank) needsUnit(api, 'SPX1000', 'its ROM memories');
      const d = await readMemory(api, m);
      if (bank) unit.target = m;
      const out = playMessages(m, api.ctx);
      if (out.length) api.send(out);
      return d;
    },
    fetchName: async (api, bank, i) => (bank ? nameOf(await readMemory(api, memOf(bank, i))) : PRESET_NAMES[i]),
    recall: (bank, i, ctx) => playMessages(memOf(bank, i), ctx),
    store: (bank, i, ctx, d) => { const m = memOf(bank, i); unit.target = m; return memorySend(m, d, ctx); },
    storeQuestion: (bank, i, ctx, d) => storeQuestion(memOf(bank, i), d, ctx),
  },
  toSyx: (d, ctx) => M.memoryDump(chOf(ctx), unit.target, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'memory' && x.ok) return x.data; } return null; },
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ user early reflections
/** What the factory initialisation writes into pattern n; the unit sends it only until it is overwritten. */
export const factoryEr = (n) => M.unhex(FACTORY.er[n]);
/** A pattern of our own to start from: reflections that get denser and weaker, left and right in turn. */
export function startEr(n = 0) {
  const d = new Uint8Array(ER.size);
  for (let i = 0; i < ER.taps; i++) [100 + (90 + 20 * n) * i - 2 * i * i, Math.round(85 * 0.88 ** i), i % 2 ? 13 : 5].forEach((v, k) => M.setWord(d, 6 * i + 2 * k, v));
  return d;
}
const erParams = range(0, ER.taps - 1).flatMap((n) => [['d', 'DLY', 'erDelay', 'Time of this reflection'], ['l', 'LVL', 'erLevel', 'Its level; minus turns the phase'], ['p', 'PAN', 'erPan', 'Its place between left (-45deg) and right']].map(([key, label, page, help], i) => ({
  key: `${key}${n}`, label, group: `Reflection ${n + 1}`, offset: 6 * n + 2 * i, size: 2, signed: PAGES[page][0] < 0, min: PAGES[page][0], max: PAGES[page][1], format: pageText(page), parse: (t) => parseText(pageText(page), PAGES[page][0], PAGES[page][1], t), control: 'knob', knobScale: 'raw', help,
})));
const SVG = 'http://www.w3.org/2000/svg';
function drawPattern({ data }) {
  const W = 600, H = 120, svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', '100%'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'The reflections in time');
  const add = (tag, a, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); };
  const taps = range(0, ER.taps - 1).map((n) => ({ n, t: M.word(data, 6 * n), v: M.word(data, 6 * n + 2, true) }));
  const end = Math.max(10, ...taps.map((x) => x.t));
  const mid = H / 2 - 6;
  add('line', { x1: 0, y1: mid, x2: W, y2: mid, stroke: 'currentColor', 'stroke-opacity': 0.4 });
  for (const x of taps) { const at = 8 + ((W - 24) * x.t) / end; add('line', { x1: at, y1: mid, x2: at, y2: mid - (x.v / 100) * (mid - 6), stroke: 'currentColor', 'stroke-width': 3 }); }
  add('text', { x: 4, y: H - 3, 'font-size': 11, fill: 'currentColor' }, '0 ms'); add('text', { x: W - 4, y: H - 3, 'font-size': 11, 'text-anchor': 'end', fill: 'currentColor' }, pageText('erDelay')(end));
  return svg;
}
const readEr = async (api, n) => { const y = await request(api, M.request(chOf(api.ctx), 'E', n + 1), (x) => x.kind === 'er' && x.n === n + 1, `User early reflections ${BANK_NAMES[n]}`); unit.er = n; unit.erRead = true; return y.data; };
const erQuestion = (n) => `Replace the user early reflections ${BANK_NAMES[n]} of the SPX1000 with the pattern shown here? MEMORY PROTECT must be off and no UTILITY page shown.`;
const erSend = (n, d, ctx) => { unit.er = n; unit.erRead = true; return [M.erDump(chOf(ctx), n + 1, d)]; };
const er = {
  key: 'er', mainlib: false, page: 'User ER', icon: '⋮', label: 'User early reflections', size: ER.size, cols: 4, autoLoad: true,
  init: () => startEr(0),
  params: erParams,
  groupInfo: { 'Reflection 1': { draw: drawPattern } },
  warning: () => (unit.erRead ? null : 'This pattern has not been read from the unit: changes stay here until Get from device or Send.'),
  note: () => `Pattern ${BANK_NAMES[unit.er]}: the 19 reflections of EARLY REF. 3 with TYPE = USER-${BANK_NAMES[unit.er]}. A change is stored on the unit at once.`,
  target: { label: 'Pattern', title: 'The pattern Get from device reads and Send writes', options: () => BANK_NAMES.map((n, i) => [i, `USER-${n}`]), value: () => unit.er, set: (v) => { if (Number(v) !== unit.er) { unit.er = Number(v); unit.erRead = false; } } },
  fetch: (api) => readEr(api, unit.er),
  receive: (raw) => { const x = M.parse(raw); if (x?.kind !== 'er' || !x.ok || x.n !== unit.er + 1) return null; unit.erRead = true; return x.data; },
  sendParam: (_p, _v, d, ctx) => (unit.erRead ? [M.erDump(chOf(ctx), unit.er + 1, d)] : []),
  sendAll: { label: 'Send', title: 'Write this pattern into the one chosen above', question: () => erQuestion(unit.er), build: (d, ctx) => erSend(unit.er, d, ctx) },
  slots: {
    label: 'Patterns', banks: [[0, 'User patterns']], count: () => ER.patterns, slotLabel: (_b, i) => `USER-${BANK_NAMES[i]}`, writable: () => true, names: () => BANK_NAMES.map((n) => `Pattern ${n}`),
    fetch: (api, _b, i) => readEr(api, i), store: (_b, i, ctx, d) => erSend(i, d, ctx), storeQuestion: (_b, i) => erQuestion(i),
  },
  actions: [{ label: 'Factory pattern', title: 'The pattern the factory initialisation writes here; Send stores it', run: (api) => { api.setData(factoryEr(unit.er)); } }],
  toSyx: (d, ctx) => M.erDump(chOf(ctx), unit.er + 1, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'er' && x.ok) return x.data; } return null; },
};

// ------------------------------------------------------------------ program change tables and settings
export function initSystem() {
  const d = new Uint8Array(SYS_SIZE);
  FACTORY.tables.forEach((h, b) => d.set(M.unhex(h), 128 * b));
  d.set(M.unhex(FACTORY.settings), S.channel);
  return d;
}
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`0:${i}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.effect?.forEach?.((n, k) => { if (!String(k).startsWith('0:')) m.set(k, n); }); return m; };
const slotOf = (v) => (v ? (v <= ROM ? [0, v - 1] : [1, v - ROM - 1]) : null);
const memList = (lo) => { const L = { object: 'effect', values: range(lo, MEMORIES), label: (v) => (v ? String(v) : '--'), slot: slotOf }; return { control: 'list', options: programChoices(null, { ...L, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...L, names: memNames(ctx) }) }) }; };
const listOf = (key, map = (v) => v) => range(PAGES[key][0], PAGES[key][1]).map((v) => [map(v), pageText(key)(v)]).sort((a, b) => a[0] - b[0]);
const SOURCE = { ANA: 'ANA (analog)', PRE: 'PRE', PST: 'PST', DIG: 'DIG (digital)' };
const CC = (t) => (t === 'OFF' ? t : `Control ${t}`);
const sysParams = [
  { key: 'bank', label: 'BANK', group: 'MIDI', section: 'set', offset: S.bank, options: BANK_NAMES.map((n, b) => [b, n]), control: 'list', help: 'The bank whose table and MIDI channel count' },
  ...BANK_NAMES.map((n, b) => ({ key: `ch${b}`, label: `Channel, bank ${n}`, group: 'MIDI', section: 'set', offset: S.channel + b, options: listOf('channel'), control: 'list', help: `The unit's MIDI channel while bank ${n} is selected, for SysEx too. Set the same channel on the Connect page; with OFF this editor loses the unit` })),
  ...[0, 1].map((n) => ({ key: `ass${n + 1}`, label: `ASS${n + 1}`, group: 'MIDI', section: 'set', offset: S.assign + n, options: listOf('assign').map(([v, t]) => [v, CC(t)]), control: 'list', help: `The MIDI control that works as FOOT VOL ${n + 1}: it moves the parameter each memory names for it` })),
  { key: 'first', label: 'From memory', group: 'Foot switch', section: 'set', offset: S.range, ...memList(1), help: 'The foot switch MEMORY RECALL steps through these memories' },
  { key: 'last', label: 'To memory', group: 'Foot switch', section: 'set', offset: S.range + 1, ...memList(1), help: 'The last memory of the foot switch\'s range; before the first one: it steps down' },
  { key: 'input', label: 'INPUT MODE', group: 'Inputs', section: 'set', offset: S.input, options: listOf('input', (v) => 3 - v), control: 'list', help: 'Which inputs feed the effect' },
  { key: 'ad', label: 'A/D I/O MODE', group: 'Inputs', section: 'set', offset: S.ad, options: listOf('ad', (v) => 3 - v).map(([v, t]) => [v, SOURCE[t] ?? t]), control: 'list', help: 'ANA: the analog inputs. PRE, PST: these, with the digital jacks as an insert before or after the effect. DIG: the digital input', after: (d, v) => { if (v === 0) d[S.clock] = 0; } },
  { key: 'clock', label: 'CLK', group: 'Inputs', section: 'set', offset: S.clock, options: listOf('clock'), dynamic: (d) => (d[S.ad] === 0 ? { options: [[0, 'INT']] } : {}), help: 'Internal clock, or the digital input\'s. ANA always runs on the internal one' },
  { key: 'att', label: 'DIGITAL IN ATT.', group: 'Inputs', section: 'set', offset: S.att, size: 2, signed: true, min: PAGES.att[0], max: PAGES.att[1], format: pageText('att'), parse: (t) => parseText(pageText('att'), PAGES.att[0], PAGES.att[1], t), control: 'knob', knobScale: 'raw', help: 'Attenuation of the digital input' },
  ...range(0, 3).flatMap((b) => range(0, 127).map((p) => ({
    key: `b${b}p${p}`, label: `PGM ${p + 1}`, section: BANK_NAMES[b], group: `Bank ${BANK_NAMES[b]}, PGM ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: 128 * b + p, bank: b, ...memList(0),
    help: `Program change ${p + 1} plays this memory while bank ${BANK_NAMES[b]} is selected (-- nothing)`,
  }))),
];
const tableDump = (b, d, ctx) => M.bankDump(chOf(ctx), b + 1, d.subarray(128 * b, 128 * b + 128));
const allDumps = (d, ctx) => [...range(0, 3).map((b) => tableDump(b, d, ctx)), M.settingsDump(chOf(ctx), d)];
const intoSystem = (d, x) => { if (x?.kind === 'bank' && x.ok && x.b >= 1 && x.b <= 4) { d.set(x.table, 128 * (x.b - 1)); return true; } if (x?.kind === 'settings' && x.ok) { d.set(x.data, S.channel); return true; } return false; };
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true, namesFrom: ['effect'],
  init: initSystem,
  params: sysParams,
  sections: [{ key: 'set', label: 'Settings' }, ...BANK_NAMES.map((n) => ({ key: n, label: `Program changes ${n}` }))],
  warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'A change is stored on the unit at once.',
  fetch: async (api) => {
    const d = Uint8Array.from(api.data), ch = chOf(api.ctx);
    for (let b = 0; b < 4; b++) intoSystem(d, await request(api, M.request(ch, 'T', b + 1), (y) => y.kind === 'bank' && y.b === b + 1, `Bank ${BANK_NAMES[b]}`));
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
    question: () => (unit.sysRead ? 'Replace the four program change tables and the settings of the SPX1000?' : 'The unit\'s settings have not been read. Replace its program change tables and settings by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.sysRead = true; unit.bank = d[S.bank]; return allDumps(d, ctx); },
  },
  actions: [{ label: 'Factory settings', title: 'The tables and settings the factory initialisation writes (program n plays memory n); Send stores them', run: (api) => { api.setData(initSystem()); } }],
  toSyx: (d, ctx) => allDumps(d, ctx).flat(),
  fromSyx: (msgs) => { const d = initSystem(); let any = false; for (const raw of msgs) any = intoSystem(d, M.parse(raw)) || any; return any ? d : null; },
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const wordAt = (d, off, k) => (PARAMS[k][3] ? M.word(d, O.data + off, true) : M.word(d, O.data + off));
/** The first PARAM / INT PARAM parameter of the type whose name matches: {off, k, v, text}. */
function find(d, re) {
  const T = TYPES[typeOf(d) - 1];
  const x = T && [...T[1], ...T[2]].find(([, k]) => shown(k) && re.test(PARAMS[k][0]));
  if (!x) return null;
  const v = wordAt(d, ...x);
  return { off: x[0], k: x[1], v, text: valueText(x[1], v) };
}
/** Its value in seconds or Hz (as its text shows), else the plain number. */
const amount = (x) => { const n = x && number(x.text); return n ? n.n * (FACTOR[n.unit] ?? 1) : NaN; };
const on = (d, sw) => { const x = find(d, new RegExp(`^${sw}$`)); return !x || x.v === 1; };
const KINDS = {
  reverb: [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 28, 29, 30, 31, 32, 33, 34], /^(REV TIME|RV\. RT|PLT RT)$/, /^(INI DLY|RV\. DLY|PLT DLY|REV DLY)$/],
  delay: [[11, 12, 33], /^(Lch DLY|LFB DLY)$/, /^(FB1 GAIN|Lch F\.B\.)$/],
  modulation: [[13, 14, 15, 16, 17, 18, 25, 28, 29, 34, 35], /^(MOD\. FRQ|SPEED|1 SPEED|CH\. FRQ|SY\. FRQ)$/, /^(MOD\. DEPTH|MOD\.DEPTH1|DM DEPTH|CH\.DM DEPTH|SY\. DEPTH|L\/R DEPTH|1 L\/R DPT)$/],
};
const hzAt = (d, off, k) => { const n = number(valueText(k, d[O.data + off])); return n.n * (FACTOR[n.unit] ?? 1); };
/** The equaliser as bands [{name, kind, hz, gain, q}] (none while it is off or the dynamic filter). */
export function eqBandsOf(d) {
  const list = EQS[TYPES[typeOf(d) - 1]?.[3] ?? 0], out = [];
  if (d[O.data + 58] !== 0) return out;
  for (let i = 1; i + 3 < list.length && / EQ$/.test(PARAMS[list[i][1]][0]); i += 4) {
    const shelf = d[O.data + list[i][0]] === 1, name = PARAMS[list[i][1]][0].replace(/ EQ$/, ''), low = /LOW/.test(name);
    const gain = (d[O.data + list[i + 2][0]] << 24) >> 24;
    out.push({ name, kind: shelf ? (low ? 'lowshelf' : 'highshelf') : 'peak', hz: hzAt(d, ...list[i + 1]), gain, ...(shelf ? {} : { q: d[O.data + list[i + 3][0]] / 10 }) });
  }
  return out;
}
function toCommon(d) {
  const t = typeOf(d), type = typeName(t), effects = {};
  const level = clamp01(M.word(d, O.data + 90) / 100);
  if (KINDS.reverb[0].includes(t) && on(d, 'RV')) {
    const sec = amount(find(d, KINDS.reverb[1])), pre = amount(find(d, KINDS.reverb[2])) * 1000;
    effects.reverb = { type, level, ...(Number.isFinite(sec) ? { seconds: sec, time: clamp01(sec / 25) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: clamp01(pre / 500) } : {}) };
  }
  if (KINDS.delay[0].includes(t)) {
    const ms = amount(find(d, KINDS.delay[1])) * 1000, fb = amount(find(d, KINDS.delay[2]));
    effects.delay = { type, level, ms, time: clamp01(ms / 3000), feedback: clamp01(Math.abs(fb) / 100) };
  }
  if (KINDS.modulation[0].includes(t) && on(d, 'CH') && on(d, 'SY')) {
    const hz = amount(find(d, KINDS.modulation[1])), dep = amount(find(d, KINDS.modulation[2]));
    effects.modulation = { type, level, hz, rate: clamp01(hz / 20), depth: clamp01(dep / 100) };
    if (/CHO/.test(type)) effects.chorus = { ...effects.modulation };
  }
  if (t === 27 || (t >= 28 && t <= 30 && find(d, /^DI$/).v)) effects.distortion = { type: 'Distortion', level, drive: clamp01(amount(find(d, /^(DISTORTION|DI\. DIST)$/)) / 100) };
  if (t === 36 || t === 37 || t === 19 || (t >= 28 && t <= 30 && find(d, /^CO$/).v)) effects.dynamics = { type, level };
  const bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'Equaliser', bands };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'SPX1000', type, data, match: hashBytes(data) } };
}
/** Values inside the ranges the unit's pages have for the memory's type; an unknown type becomes the first. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (!TYPES[typeOf(o) - 1]) o.set(start(1).subarray(O.data), O.data);
  const T = TYPES[typeOf(o) - 1];
  for (const [off, k] of [...T[1], ...T[2], ...LEVELS[T[4]]]) {
    const p = par(k), v = wordAt(o, off, k), c = Math.max(p.min, Math.min(p.max, v));
    if (c !== v) M.setWord(o, O.data + off, c);
  }
  for (const [off, k] of EQS[T[3]]) {
    const p = par(k), v = p.signed ? (o[O.data + off] << 24) >> 24 : o[O.data + off];
    o[O.data + off] = Math.max(p.min, Math.min(p.max, v)) & 0xff;
  }
  const foot = footChoices(typeOf(o)).map(([v]) => v);
  for (const n of [0, 1]) {
    const at = O.data + 98 + 6 * n;
    if (!foot.includes(M.word(o, at))) M.setWord(o, at, foot[0]);
    for (const k of [2, 4]) if (M.word(o, at + k) > 1000) M.setWord(o, at + k, 1000);
  }
  for (let i = 0; i < M.TITLE; i++) if (!CODES.includes(o[i])) o[i] = 0x20;
  return o;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Memory (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {};
  const has = (k) => fx[k] && (fx[k].level ?? 1) > 0;
  const mod = has('modulation') ? 'modulation' : has('chorus') ? 'chorus' : null;
  const words = (e) => String(e?.type ?? '').toLowerCase();
  const named = (kind, e) => KINDS[kind][0].find((t) => { const w = typeName(t).toLowerCase().split(/[^a-z]+/).filter((y) => y.length > 3 && !['stereo', 'echo'].includes(y)); return t < 28 && w.some((y) => words(e).includes(y)); });
  let t = 0, used = [];
  if (has('delay') && has('reverb')) { t = 33; used = ['delay', 'reverb']; }
  else if (mod && has('reverb')) { t = 34; used = [mod, 'reverb']; }
  else if (has('reverb')) { t = named('reverb', fx.reverb) ?? 1; used = ['reverb']; }
  else if (has('delay')) { t = 12; used = ['delay']; }
  else if (mod) { t = named('modulation', fx[mod]) ?? 15; used = [mod]; }
  else if (has('distortion')) { t = 27; used = ['distortion']; }
  const d = t ? start(t) : base?.length === SIZE ? Uint8Array.from(base) : start(1);
  if (c?.name) setTitle(d, String(c.name));
  if (!t) r.dropped.push('No reverb, delay or modulation in the source: the memory keeps its effect');
  const set = (re, v, what) => { const p = find(d, re); const n = p && Number.isFinite(v) ? parseText((y) => valueText(p.k, y), PARAMS[p.k][1], PARAMS[p.k][2], what.unit ? `${v}${what.unit}` : String(v)) : null; if (n === null) return; M.setWord(d, O.data + p.off, n); r.approximated.push(what.name); };
  for (const k of used) {
    const e = fx[k];
    r.mapped.push(`${k[0].toUpperCase()}${k.slice(1)} as ${typeName(t)}`);
    if (k === 'reverb') {
      set(KINDS.reverb[1], e.seconds ?? (Number.isFinite(e.time) ? e.time * 25 : NaN), { unit: 's', name: 'Reverb time' });
      set(t >= 33 ? /^REV DLY$/ : KINDS.reverb[2], e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 500 : NaN), { unit: 'ms', name: 'Reverb pre-delay' });
    } else if (k === 'delay') {
      const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 3000 : NaN), fb = Math.round(clamp01(e.feedback ?? NaN) * 99);
      for (const s of ['L', 'R']) { set(new RegExp(`^${s}FB DLY$`), ms, { unit: 'ms', name: 'Delay time' }); set(new RegExp(`^${s}ch F\\.B\\.$`), fb, { name: 'Delay feedback' }); }
    } else if (k === mod) {
      set(KINDS.modulation[1], e.hz ?? (Number.isFinite(e.rate) ? e.rate * 20 : NaN), { unit: 'Hz', name: 'Modulation speed' });
      set(KINDS.modulation[2], Math.round(clamp01(e.depth ?? NaN) * 100), { name: 'Modulation depth' });
    } else set(/^DISTORTION$/, Math.round(clamp01(e.drive ?? NaN) * 100), { name: 'Distortion' });
  }
  if (used.length) { const lv = Math.min(1, Math.max(...used.map((k) => fx[k].level ?? 1))); for (const [off, k] of LEVELS[TYPES[t - 1][4]]) if (/^BAL/.test(PARAMS[k][0])) M.setWord(d, O.data + off, Math.round(lv * 100)); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && ['peak', 'lowshelf', 'highshelf'].includes(b.kind ?? 'peak'));
  if (bands.length) {
    const list = EQS[TYPES[typeOf(d) - 1][3]], sorted = [...bands].sort((a, b) => a.hz - b.hz), pickOf = [sorted[0], sorted.length > 1 ? sorted.at(-1) : null];
    d[O.data + 58] = 0;
    for (let i = 1, n = 0; i + 3 < list.length && / EQ$/.test(PARAMS[list[i][1]][0]); i += 4, n++) {
      const b = pickOf[n % 2], at = (j) => O.data + list[i + j][0];
      if (!b) { d[at(2)] = 0; continue; }
      const p = par(list[i + 1][1]);
      d[at(0)] = (n % 2 ? 'highshelf' : 'lowshelf') === b.kind ? 1 : 0;
      d[at(1)] = parseText((v) => valueText(p.k, v), p.min, p.max, `${b.hz}Hz`);
      d[at(2)] = Math.max(-15, Math.min(15, Math.round(b.gain || 0))) & 0xff;
      if (Number.isFinite(b.q)) d[at(3)] = Math.max(1, Math.min(50, Math.round(b.q * 10)));
    }
    r.approximated.push('Equaliser: the lowest and the highest band');
    if (bands.length > 2) r.dropped.push(`${bands.length - 2} more EQ bands`);
  }
  for (const k of Object.keys(fx)) if (!used.includes(k) && k !== 'eq' && !(k === 'chorus' && mod === 'modulation')) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate() {
  const st = { memories: range(1, MEMORIES).map((m) => demoPreset((m <= ROM ? m : FACTORY.user[m - ROM - 1]) - 1)), system: initSystem(), er: range(0, 3).map(startEr), playing: 3, buffer: demoPreset(2), protect: false };
  const channel = () => st.system[S.channel + st.system[S.bank]];
  const mine = (ch) => channel() === 0 || ch === channel() - 1;
  return {
    state: st,
    handle(b) {
      if (channel() === 17) return [];
      if ((b[0] & 0xf0) === 0xc0) {
        if (!mine(b[0] & 15)) return [];
        const m = st.system[128 * st.system[S.bank] + (b[1] & 0x7f)];
        if (m && m <= MEMORIES) { st.playing = m; st.buffer = Uint8Array.from(st.memories[m - 1]); }
        return [];
      }
      const x = M.parse(b);
      if (!x || !mine(x.ch)) return [];
      const ch = channel() ? channel() - 1 : 0;
      if (x.kind === 'request') {
        if (x.what === 'M') return x.n >= 1 && x.n <= MEMORIES ? [M.memoryDump(ch, x.n, st.memories[x.n - 1])] : [];
        if (x.what === 'S') return x.n === 0x20 ? [M.settingsDump(ch, st.system)] : [];
        if (x.n < 1 || x.n > 4) return [];
        if (x.what === 'T') return [M.bankDump(ch, x.n, st.system.subarray(128 * (x.n - 1), 128 * x.n))];
        if (x.what === 'E') return [M.erDump(ch, x.n, st.er[x.n - 1])];
        st.system[S.bank] = x.n - 1;
        return [];
      }
      if (!x.ok || st.protect) return [];
      if (x.kind === 'memory') { if (x.m > ROM && x.m <= MEMORIES && x.data[O.type] >= 1 && x.data[O.type] <= ROM) st.memories[x.m - 1] = Uint8Array.from(x.data); }
      else if (x.kind === 'er') { if (x.n >= 1 && x.n <= 4) st.er[x.n - 1] = Uint8Array.from(x.data); }
      else intoSystem(st.system, x);
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages by name, files, pacing
function describe(raw) {
  const x = raw?.length ? M.parse(raw) : null;
  if (!x) return null;
  const bad = x.ok === false ? ', bad checksum' : '', L = (n) => BANK_NAMES[n - 1] ?? n;
  switch (x.kind) {
    case 'request': return `SPX1000 ${x.what === 'U' ? `select bank ${L(x.n)}` : `request ${x.what === 'M' ? `memory ${x.n}` : x.what === 'T' ? `program changes ${L(x.n)}` : x.what === 'E' ? `user early reflections ${L(x.n)}` : 'settings'}`}`;
    case 'memory': return `SPX1000 memory ${x.m}: ${nameOf(x.data)} (${typeName(typeOf(x.data))})${bad}`;
    case 'bank': return `SPX1000 program changes ${L(x.b)}${bad}`;
    case 'er': return `SPX1000 user early reflections ${L(x.n)}${bad}`;
    default: return `SPX1000 settings${bad}`;
  }
}
function libraryItems(msgs) {
  const items = [], sys = initSystem();
  for (const raw of msgs) {
    const x = M.parse(raw), key = String(items.length);
    if (!x?.ok) continue;
    if (x.kind === 'memory') items.push({ key, label: `Memory ${x.m}`, name: nameOf(x.data), object: 'effect', data: x.data, msgs: [raw] });
    else if (x.kind === 'er') items.push({ key, label: `User early reflections ${BANK_NAMES[x.n - 1]}`, name: '', object: 'er', data: x.data, msgs: [raw] });
    else if (intoSystem(sys, x)) items.push({ key, label: x.kind === 'bank' ? `Program changes ${BANK_NAMES[x.b - 1]}` : 'Settings', name: '', object: 'system', data: Uint8Array.from(sys), msgs: [raw] });
  }
  return items;
}
/** The pause after a message before the next one (def.gapAfter): its time on the wire and the time the unit is busy with
 *  it (TIMES, measured in the emulator). After a dump it holds its main loop for the 0.7 s "MIDI RECEIVE" shows: messages
 *  that come in then wait in its 2 KB buffer. */
const RECEIVE = 720;
function gapAfter(bytes) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) return wire + TIMES.recall;
  const x = M.parse(bytes);
  if (!x) return 0;
  if (x.kind === 'request') return wire + 20;
  return wire + RECEIVE + TIMES[x.kind];
}
const requestStep = (kind, n, label, group, entry, is, seconds) => ({ label, group, entry, bytes: (ctx) => M.request(chOf(ctx), kind, n), expect: 1, timeout: 3000, seconds, accept: (raw) => { const x = M.parse(raw); return !!x && is(x); } });

export default {
  coverage: `Edits the SPX1000's memories (all 40 program types with every parameter, name and value text its display shows, the equaliser and dynamic filter, balance and levels, both foot volumes, BYPASS, the title), reads and writes the user memories 41-99, plays any memory, and edits the four user early reflection patterns, the program change tables A-D and the MIDI, foot switch and input settings. The unit takes no single parameter changes: Send writes a memory and plays it. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // and it answers no identity request (no such code in the OS)
  unitSetup: [
    { name: 'UTILITY pages', value: 'closed', where: 'UTILITY key, until the program title is back', need: 'everything this editor reads and sends.', required: true },
    { name: 'MEMORY PROTECT', value: 'OFF', where: 'UTILITY key, the page MEMORY PROTECT', need: 'storing on the unit (Send, Store).', required: true },
    { name: 'MIDI CONTROL', value: 'the channel here, or OMNI', where: 'UTILITY key, the page MIDI CONTROL', need: 'everything this editor reads and sends.', required: true, more: 'Each bank A-D has its own channel; the one of the bank shown counts. OMNI on a fresh unit.' },
  ],
  // no def.sysex: SysEx goes on the unit's MIDI channel (or any with OMNI), there is no device ID
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'Memory (the one chosen on the Memory page)', bytes: (ctx) => M.request(chOf(ctx), 'M', unit.target), timeout: 3000 },
    ...BANK_NAMES.map((n, b) => ({ label: `Program changes ${n}`, bytes: (ctx) => M.request(chOf(ctx), 'T', b + 1), timeout: 3000 })),
    ...BANK_NAMES.map((n, b) => ({ label: `User early reflections ${n}`, bytes: (ctx) => M.request(chOf(ctx), 'E', b + 1), timeout: 3000 })),
    { label: 'Settings', bytes: (ctx) => M.request(chOf(ctx), 'S'), timeout: 3000 },
  ],
  fullDump: [
    ...range(ROM + 1, MEMORIES).map((m) => requestStep('M', m, `Memory ${m}`, 'the 59 user memories', 'User memories 41-99', (x) => x.kind === 'memory' && x.m === m, 0.15)),
    ...range(1, 4).map((n) => requestStep('E', n, `User early reflections ${BANK_NAMES[n - 1]}`, 'the user early reflections', 'User early reflections A-D', (x) => x.kind === 'er' && x.n === n, 0.15)),
    ...range(1, 4).map((n) => requestStep('T', n, `Program changes ${BANK_NAMES[n - 1]}`, 'the program change tables and settings', 'Program changes A-D and settings', (x) => x.kind === 'bank' && x.b === n, 0.1)),
    requestStep('S', 0x20, 'Settings', 'the program change tables and settings', 'Program changes A-D and settings', (x) => x.kind === 'settings', 0.1),
  ],
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => { const x = M.parse(raw); return !!x && x.kind !== 'request' && x.ok; },
  describe,
  libraryItems,
  simulate,
  objects: [effect, er, system],
  midiNotes: [
    'SysEx is taken when (byte 2 XOR the channel - 1) leaves 00h (bulk) or 20h (request); any channel with OMNI. Nothing is taken or answered while a UTILITY page is shown; no dump is taken with MEMORY PROTECT on.',
    'Requests F0 43 2n 7E "LM  8378" k m F7: M (memory 1-99), T (program changes, bank 1-4), E (user early reflections 1-4), S 20 (settings); U b selects the bank.',
    'Dumps F0 43 0n 7E, the count (7 bits each), "LM  8378" k m, the data, F7 after a checksum: -(sum of the counted bytes) & 7Fh. Memories, early reflections and the attenuation go as high / low nybbles.',
    'There is no parameter change message. A memory dump goes into a user memory (41-99) and is not played, even if that memory is playing: a program change plays it.',
    'Program change n plays the memory that entry n of the current bank\'s table gives. The controls chosen as ASS1 and ASS2 work as the two foot volumes. Notes trigger the types with MIDI TRG. and set the pitch from BASE KEY.',
  ],
};

export const _test = { unit, effect, er, system, effectParams, sysParams, erParams, toCommon, fromCommon, describe, libraryItems, gapAfter, playMessages, eqBandsOf, EQS, LEVELS };
