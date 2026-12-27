// Roland TD-50: the blocks of roland-td50-data.js as objects (kit, set list, trigger bank, setup) and their settings, named after the unit's screens. A kit has 28 sounds (heads and rims) on
// 14 pads: the pad tabs show one sound at a time, chosen by `view.head` (kept here, not in the kit).
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { display } from './zencore-layout.js';
import { TEXTS, BLOCKS, MFX as MFX_DATA, VEDIT, DIGITAL, GROUPS, INSTS } from './roland-td50-data.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The multi-effect types: [name, rows]; every value of them has 4 bytes. */
export const MFX = MFX_DATA.map(([n, rows]) => [n, rows.map(([o, ...r]) => [o, 4, ...r])]);
/** The card and section of what no tab shows now: a section that no page has, so never drawn. */
export const OTHERS = 'Others';
export const at = (hi, lo = 0) => hi * 128 + lo;
/** What the pad tabs and the trigger inputs show now. digital: the digital pad whose own settings are shown, null: by the input. */
export const view = { head: 0, input: 0, digital: null };

// ------------------------------------------------------------------ names of the unit
export const PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'TOM4', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE', 'AUX1', 'AUX2', 'AUX3', 'AUX4'];
export const HEADS = ['KICK', ...['SNARE', 'TOM1', 'TOM2', 'TOM3', 'TOM4'].flatMap((p) => [`${p} HEAD`, `${p} RIM`]), 'HI-HAT BOW', 'HI-HAT EDGE', 'CRASH1 BOW', 'CRASH1 EDGE', 'CRASH2 BOW', 'CRASH2 EDGE', 'RIDE BOW', 'RIDE EDGE', 'RIDE BELL', ...['AUX1', 'AUX2', 'AUX3', 'AUX4'].flatMap((p) => [`${p} HEAD`, `${p} RIM`])];
export const SOUNDS = HEADS.length;
export const PAD_OF = HEADS.map((h) => PADS.findIndex((p) => h === p || h.startsWith(`${p} `)));
/** The places of the 33 notes in the block KitMidi: of each sound (the hi-hat: open), then the ones with a use of their own. */
export const NOTE_AT = [0, 4, 8, ...upTo(8).map((i) => 20 + 4 * i), 52, 56, ...upTo(15).map((i) => 72 + 4 * i)];
const MORE_NOTES = [[12, 'Brush', 'SNARE'], [16, 'Cross stick', 'SNARE'], [60, 'Bow, closed', 'HI-HAT'], [64, 'Edge, closed', 'HI-HAT'], [68, 'Pedal', 'HI-HAT']];
export const NAME = 12, SUB_NAME = 16, OFF = 0, USER = 10000, KNOWN = INSTS.length;
const COLORS = ['WHITE', 'RED', 'GREEN', 'BLUE', 'PINK', 'PURPLE', 'ORANGE', 'YELLOW', 'EMERALD', 'RAINBOW'];
const FX_NAMES = MFX.map(([n]) => n);
const PRE_DELAY = [...upTo(50).map((i) => (i / 10).toFixed(1)), ...upTo(10).map((i) => (5 + i / 2).toFixed(1)), ...upTo(40).map((i) => String(10 + i)), ...upTo(26).map((i) => String(50 + 2 * i))];

// ------------------------------------------------------------------ layouts
/** Blocks one after the other. list: [[struct, address, key, part]]; rows() gives every documented field of them. */
function layout(kind, list) {
  let off = 0;
  const blocks = list.map(([struct, addr, key, part = null]) => { const b = { struct, key, part, addr, off, size: struct === 'KitPadVEdit' ? 33 : BLOCKS[struct][0] }; off += b.size; return b; });
  const index = new Map(blocks.map((b) => [`${b.key}/${b.part}`, b.off])), last = blocks.at(-1);
  return { kind, size: off, blocks, params: [], span: last.addr + last.size, request: last.addr + last.size, requests: blocks.map((b) => [b.addr, b.size]), at: (key, part = null) => index.get(`${key}/${part}`) };
}
export const KIT = layout('kit', [
  ['KitCommon', 0, 'common'], ['KitMidi', at(1), 'midi'], ['KitRoom', at(3), 'room'], ['KitReverb', at(4), 'reverb'], ['KitStereoEnhancer', at(5), 'enhancer'], ['KitMasterComp', at(6), 'comp'], ['KitMasterEQ', at(7), 'eq'],
  ...upTo(3).map((i) => ['KitMfx', at(0x10 + 2 * i), 'mfx', i]),
  ...upTo(SOUNDS).map((i) => ['KitPadCommon', at(0x20 + i), 'sound', i]), ...upTo(SOUNDS).map((i) => ['KitPadInst', at(0x40 + i), 'main', i]), ...upTo(SOUNDS).map((i) => ['KitPadInst', at(0x60 + i), 'sub', i]),
  ...upTo(SOUNDS).map((i) => ['KitPadVEdit', at(128 + i), 'vmain', i]), ...upTo(SOUNDS).map((i) => ['KitPadVEdit', at(128 + 0x20 + i), 'vsub', i]), ...upTo(14).map((i) => ['KitPad', at(128 + 0x40 + i), 'pad', i]),
]);
export const SET_LIST = layout('setlist', [['SetListParams', 0, 'list']]);
export const TRIGGER = layout('trigger', [['TrigMisc', 0, 'misc'], ...upTo(14).map((i) => ['TrigAnalog', at(1 + i), 'analog', i]), ...upTo(14).map((i) => ['TrigDigital', at(0x0f + i), 'digital', i])]);
export const SETUP = layout('setup', [['SetupOutput', 0, 'out'], ['SetupControl', at(1), 'control'], ['Click', at(2), 'click'], ['SetupMisc', at(3), 'misc']]);
export const CURRENT = layout('current', [['Current', 0, 'current']]);

// ------------------------------------------------------------------ values as the unit shows them
const list = (names, first = 0) => names.map((n, i) => [i + first, n]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const NOTES = [...upTo(128).map((n) => [n, `${n} ${noteName(n)}`]), [128, 'OFF']], CHANNELS = [...list(upTo(16).map((i) => String(i + 1))), [16, 'GLOBAL']], PRE = list(PRE_DELAY.map((t) => `${t} ms`));
const KNOWN_TEXTS = {
  VOL: { format: (v) => (v < -600 ? '-INF' : `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`) }, PAN: { format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'CTR') }, NOTE: { options: NOTES, control: 'list' }, CH: { options: CHANNELS, control: 'list' },
  ATTACK: { format: (v) => (v ? `${v}.0 ms` : '0.1 ms') }, SPLIT: { format: (v) => (v ? `${v * 10} Hz` : 'SINGLE') }, FADE: { format: (v) => (v > 127 ? `127+${v - 127}` : String(v)) }, PRE: { options: PRE, control: 'list' }, '+': { format: plus }, '': {},
};
const textOf = (t) => (typeof t === 'number' ? TEXTS[t] : t);
function shape(text, lo, hi) {
  const t = textOf(text), x = KNOWN_TEXTS[t] ?? display(t, lo, hi);
  return { min: lo, max: hi, ...x, ...(t === 'OFF|ON' ? { control: 'switch' } : x.options ? { control: 'list' } : {}) };
}
/** A first value of the editor's own for a setting: 0 or the middle where the text has one. No value of the unit. */
function first([, , name, lo, hi, text]) {
  const t = textOf(text), m = /^(-[\d.]+)~\+?([\d.]+)/.exec(t);
  if (t === 'VOL') return /Send|^Mic|Overhead/i.test(name) ? -601 : 0;
  if (t === 'CH') return 16;
  if (m) return Math.round(lo + (0 - m[1]) / (m[2] - m[1]) * (hi - lo));
  if (/BYPASS(?: \[Hz\])?$/.test(t)) return hi;
  if (/STANDARD|DEFAULT|NORMAL\|\+/.test(t)) return lo + t.split('|').findIndex((x) => /STANDARD|DEFAULT|NORMAL/.test(x));
  if (t === 'L64~63R') return 64;
  if (t === 'MUSICAL-NOTES') return 12;
  if (t.startsWith('D100')) return 50;
  if (/\(msec\)$/.test(name)) return 300;
  if (/\(Hz\)$/.test(name)) return 20;
  if (name === 'Level' || name === 'MFX DRY+WET') return hi;
  if (/^(Decay|Transient Time|Time|Tempo|Sensitivity)$/.test(name)) return name === 'Tempo' ? 120 : Math.round((lo + hi) / 2);
  if (/Freq$/.test(name) && / Hz\|/.test(t)) return t.split('|').indexOf(/Low/.test(name) ? '100 Hz' : '1 kHz');
  if (/High Freq$/.test(name) && / kHz\|/.test(t)) return t.split('|').indexOf('8 kHz');
  if (/ Q$/.test(name) || name === 'MFX Assign') return 1;
  if (t === '' && lo === 0 && hi === 127) return 64;
  return lo <= 0 && hi >= 0 ? 0 : lo;
}

/** One field as a parameter. base: where its block starts in the object, a number or (data) -> number. where(d): [flat offset, bytes] for the message. */
function field(row, base, more) {
  const [o, n, , lo, hi, text] = row;
  const p = { ...shape(text, lo, hi), ...(n > 1 ? { nibbles: n } : { size: 1 }), ...(lo < 0 ? { signed: true } : {}), offset: typeof base === 'number' ? base + o : 0, ...more };
  if (typeof base === 'number') return { ...p, where: () => [base + o, n] };
  const bytes = { offset: 0, ...(n > 1 ? { nibbles: n } : { size: 1 }), signed: lo < 0, min: lo, max: hi };
  return { ...p, get: (d) => readParam(d, { ...bytes, offset: base(d) + o }), set: (d, v) => { writeParam(d, { ...bytes, offset: base(d) + o }, v); }, where: (d) => [base(d) + o, n] };
}
const rowOf = (rows, name) => { const r = rows.find((x) => x[2] === name); if (!r) throw new Error(`TD-50: no field ${name}`); return r; };
const put = (d, o, n, v) => { writeParam(d, { offset: o, ...(n > 1 ? { nibbles: n } : { size: 1 }), signed: v < 0, min: -65536, max: 65535 }, v); };
const start = (d, base, rows) => { for (const r of rows) put(d, base + r[0], r[1], first(r)); };
const key = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// ------------------------------------------------------------------ instruments
const GROUP_AT = new Int8Array(KNOWN).fill(-1);
GROUPS.forEach(([, a, n], g) => GROUP_AT.fill(g, a, a + n));
export { GROUPS, INSTS };
export const instAt = (layer, s) => KIT.at(layer, s);
/** The instrument of a sound: its number, a user sample from USER on. */
export const instOf = (d, layer, s) => { const o = instAt(layer, s); return readParam(d, { offset: o, nibbles: 4 }) + (d[o + 8] ? USER : 0); };
export const groupOf = (v) => (v > 0 && v < KNOWN ? GROUPS[GROUP_AT[v]][0] : null);
/** The settings V-Edit has for an instrument: a key of VEDIT, or null. */
export const pageOf = (v) => { const g = groupOf(v); return g ? Object.keys(VEDIT).find((k) => k.split(', ').includes(g)) ?? null : null; };
/** Own first values for V-Edit (a common size of such a drum or cymbal), until the unit's are read. */
const SIZE = { 'KICK A': 34, 'SNARE A': 9, 'TOM A': 14, 'HI-HAT': 26, 'CRASH, CHINA, SPLASH, STACKED CYMBAL': 30, RIDE: 38, 'SNARE BRUSH': 9, 'TOM BRUSH': 14 };
export function startVEdit(d, layer, s) {
  const o = KIT.at(layer === 'main' ? 'vmain' : 'vsub', s), page = pageOf(instOf(d, layer, s));
  d.fill(0, o, o + 33);
  if (!page) return;
  start(d, o, VEDIT[page]);
  if (SIZE[page]) put(d, o + 1, 2, SIZE[page]);
}
export function setInst(d, layer, s, v) {
  const was = pageOf(instOf(d, layer, s)), o = instAt(layer, s);
  put(d, o, 4, v % USER); d[o + 8] = v >= USER ? 1 : 0;
  if (pageOf(v) !== was) startVEdit(d, layer, s);
}
const instText = (v) => (v >= USER ? `User sample ${v - USER}` : INSTS[v] ?? `Instrument ${v}`);
const PRESETS = list(INSTS).map(([v, n]) => [v, `${v} ${n}`]), SAMPLES = upTo(501).map((i) => [USER + i, instText(USER + i)]);
const instOptions = (v) => (v >= USER ? SAMPLES : v < KNOWN ? PRESETS : [...PRESETS, [v, `${v} (newer than this list)`]]);
const GROUP_OFF = GROUPS.length, GROUP_USER = GROUP_OFF + 1, GROUP_NEW = GROUP_OFF + 2;
const groupNo = (v) => (v >= USER ? GROUP_USER : v === OFF ? GROUP_OFF : v < KNOWN ? GROUP_AT[v] : GROUP_NEW);
const GROUP_LIST = [[GROUP_OFF, 'OFF'], ...GROUPS.map(([n], i) => [i, n]), [GROUP_USER, 'USER SAMPLE']];

/** Group and instrument of a sound. The unit may set other values with a new instrument: they are asked for after it (ask). */
function instParams(prefix, layer, s, group, section) {
  const v = layer === 'main' ? 'vmain' : 'vsub', where = (d) => [instAt(layer, s(d)), 9], ask = (d) => [KIT.at(layer, s(d)), KIT.at(v, s(d))], same = { section, group, offset: 0, control: 'list', relayout: true, where, ask };
  const now = (d) => instOf(d, layer, s(d));
  return [
    { ...same, key: `${prefix}group`, label: 'Group', options: GROUP_LIST, help: 'Another group takes its first instrument', get: (d) => groupNo(now(d)), dynamic: (d) => (now(d) >= KNOWN && now(d) < USER ? { options: [...GROUP_LIST, [GROUP_NEW, 'Not known here']] } : {}),
      set: (d, g) => { if (g !== groupNo(now(d)) && g !== GROUP_NEW) setInst(d, layer, s(d), g === GROUP_OFF ? OFF : g === GROUP_USER ? USER + 1 : GROUPS[g][1]); } },
    { ...same, key: `${prefix}inst`, label: 'Instrument', options: [...PRESETS, ...SAMPLES], help: 'A user sample is shown by its stored number; whether the TD-50 counts them from 0 or 1 is not documented', get: now, dynamic: (d) => ({ options: instOptions(now(d)) }), set: (d, x) => { if (x !== now(d)) setInst(d, layer, s(d), x); } },
  ];
}

// ------------------------------------------------------------------ the kit
const COMMON = BLOCKS.KitCommon[1], INST = BLOCKS.KitPadInst[1], SOUND = BLOCKS.KitPadCommon[1], PAD = BLOCKS.KitPad[1];
export const COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['room', 'Room'], ['reverb', 'Reverb'], ['fx', 'MFX send'], ['assign', 'MFX']];
const head = () => view.head;
const mics = (g) => (/^(KICK A|SNARE A|CROSS STICK|TOM A)$/.test(g) ? 'pos oh room width' : /^(HI-HAT|RIDE|CRASH|CHINA|SPLASH|STACKED CYMBAL)$/.test(g) ? 'pos oh width' : /BRUSH$/.test(g) ? 'pos' : '');
const INST_ROWS = { // name -> [key, label, card, needs, help]
  Volume: ['level', 'Volume', 'Instrument'], Pitch: ['pitch', 'Pitch', 'Instrument'], 'Pitch Sweep': ['sweep', 'Pitch sweep', 'Instrument'], Decay: ['decay', 'Decay', 'Instrument'],
  'Mic Position': ['micpos', 'Position', 'Microphones', 'pos'], 'Mic Width': ['micwidth', 'Width', 'Microphones', 'width'], 'Mic Element Overhead Volume': ['oh', 'Overhead', 'Microphones', 'oh'], 'Mic Element Room Volume': ['microom', 'Room', 'Microphones', 'room'],
  'Transient Switch': ['trans', 'Switch', 'Transient', 'transient'], 'Transient Time': ['trans.time', 'Time', 'Transient', 'transient'], 'Transient Attack': ['trans.attack', 'Attack', 'Transient', 'transient'], 'Transient Release': ['trans.release', 'Release', 'Transient', 'transient'], 'Transient Gain': ['trans.gain', 'Gain', 'Transient', 'transient'],
  'Dynamic Enhancer Switch': ['dyn', 'Dynamic enhancer', 'Instrument', 'dyn'], 'Ambience Stereo Enhancer Send Level': ['enhancer', 'Stereo enhancer send', 'Instrument'],
};
/** Has the instrument this setting? Instruments that this list does not know show all of them. */
function has(v, need) {
  const g = groupOf(v);
  if (!need || (!g && v !== OFF && v < USER)) return true;
  if (!g) return false;
  return need === 'transient' ? !!pageOf(v) : need === 'dyn' ? g === 'SNARE A' : mics(g).split(' ').includes(need);
}
function layerParams(layer, prefix, section, cards) {
  const v = layer === 'main' ? 'vmain' : 'vsub', now = (d) => instOf(d, layer, head());
  const out = instParams(prefix, layer, head, cards('Instrument'), section);
  for (const [name, [k, label, card, need, help]] of Object.entries(INST_ROWS)) out.push(field(rowOf(INST, name), () => KIT.at(layer, head()), { key: prefix + k, label, group: cards(card), section, ...(help ? { help } : {}), ...(need ? { dynamic: (d) => ({ hidden: !has(now(d), need) }) } : {}) }));
  for (const [page, rows] of Object.entries(VEDIT)) for (const r of rows) {
    const ping = r[2].startsWith('Ping');
    out.push(field(r, () => KIT.at(v, head()), { key: `${prefix}v.${key(page)}.${key(r[2])}`, label: r[2] === 'Shell Depth' ? 'Shell depth (inch)' : r[2] === 'Size' ? 'Size (inch)' : sentence(r[2]), group: cards('V-Edit'), section, dynamic: (d) => ({ hidden: pageOf(now(d)) !== page || (ping && / RdE$/.test(INSTS[now(d)])) }) }));
  }
  return out;
}
function sentence(s) { return s.split(' ').map((w, i) => (i && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(' '); }
const SOUND_ROWS = { // name -> [key, label, card, section, help]
  Pan: ['pan', 'Pan', 'Mix', 'pad'], 'Minimum Volume': ['min', 'Minimum volume', 'Mix', 'pad', 'The softest hits are louder with more of it'], 'Maximum Volume': ['max', 'Maximum volume', 'Mix', 'pad', 'The strongest hits are softer with less of it'],
  'Ambience Room Send Level': ['room', 'Room send', 'Mix', 'pad'], 'Ambience Reverb Send Level': ['reverb', 'Reverb send', 'Mix', 'pad'], 'MFX Send Level': ['fx', 'MFX send', 'Mix', 'pad'], 'MFX Assign': ['assign', 'MFX', 'Mix', 'pad', 'The multi-effect it is sent to'],
  'Eq Switch': ['eq', 'Switch', 'Equalizer', 'pad'], 'Eq Low Freq': ['eq.lf', 'Low freq', 'Equalizer', 'pad'], 'Eq Low Gain': ['eq.lg', 'Low gain', 'Equalizer', 'pad'], 'Eq Mid Freq': ['eq.mf', 'Mid freq', 'Equalizer', 'pad'], 'Eq Mid Q': ['eq.mq', 'Mid Q', 'Equalizer', 'pad'], 'Eq Mid Gain': ['eq.mg', 'Mid gain', 'Equalizer', 'pad'], 'Eq High Freq': ['eq.hf', 'High freq', 'Equalizer', 'pad'], 'Eq High Gain': ['eq.hg', 'High gain', 'Equalizer', 'pad'],
  'Mute Group SEND': ['mute.tx', 'Mute group send', 'Control', 'pad', 'A hit stops the pads that receive this group'], 'Mute Group RECEIVE': ['mute.rx', 'Mute group receive', 'Control', 'pad'], 'Pedal Bend Range': ['bend', 'Pedal bend range', 'Control', 'pad', 'Pitch change in semitones with the hi-hat pedal'],
  'Position Control': ['pos', 'Position control', 'Control', 'pad', 'The sound follows the place of the hit'], 'Position Area': ['area', 'Position area', 'Control', 'pad'],
  'Sub Inst Switch': ['sub.on', 'Sub instrument', 'Layer', 'sub'], 'Layer Type': ['layer', 'Layer type', 'Layer', 'sub', 'MIX: both. FADE1-3 and SWITCH: from the fade point on'], 'Fade Point': ['fade', 'Fade point', 'Layer', 'sub', 'How hard a hit must be for the sub instrument'],
};
const PAD_ROWS = { 'MFX DRY+WET': ['dry', 'Effect or both', 'Mix', 'MFX ONLY: the pad is heard through the multi-effect only'], 'Comp Switch': ['comp', 'Switch', 'Compressor'], CompType: ['comp.type', 'Type', 'Compressor'], Threshold: ['comp.thre', 'Threshold', 'Compressor'], Ratio: ['comp.ratio', 'Ratio', 'Compressor'], Knee: ['comp.knee', 'Knee', 'Compressor'], Attack: ['comp.attack', 'Attack', 'Compressor'], Release: ['comp.release', 'Release', 'Compressor'], Gain: ['comp.gain', 'Gain', 'Compressor'] };

const headParam = (k, section) => ({ key: k, label: 'Pad', group: 'Pad', section, offset: 0, size: 1, options: list(HEADS), control: 'list', relayout: true, local: true, help: 'The sound that the Pad and Sub instrument tabs show', get: () => view.head, set: (_d, v) => { view.head = v; } });

function fxParams(i) {
  const base = KIT.at('mfx', i), group = `MFX ${i + 1}`, section = 'fx', rows = BLOCKS.KitMfx[1], pre = `fx${i + 1}.`, typeNow = (d) => d[base];
  const out = [
    { ...field(rowOf(rows, 'Type'), base, { key: `${pre}type`, label: 'Type', group, section }), options: list(FX_NAMES), relayout: true, ask: () => [base], help: 'The TD-50 may set other values with it: they are read again', set: (d, v) => { if (d[base] !== v) { d[base] = v; startFx(d, i); } }, get: typeNow },
    field(rowOf(rows, 'Switch'), base, { key: `${pre}sw`, label: 'Switch', group, section }), field(rowOf(rows, 'Level'), base, { key: `${pre}level`, label: 'MFX level', group, section }),
  ];
  MFX.forEach(([, params], t) => {
    let sync = null;
    for (const r of params) {
      const unit = /^(.*) \((msec|Hz|note)\)$/.exec(r[2]);
      if (/^Tempo Sync/.test(r[2])) sync = r[0];
      const s = unit ? sync : null, label = sentence(unit ? `${unit[1]}${unit[2] === 'msec' ? ' (ms)' : unit[2] === 'note' ? ' note' : ''}` : r[2]).replace(/^Tempo sync ?\(?(.*?)\)?$/i, (_, w) => (w ? `Tempo sync ${w.toLowerCase()}` : 'Tempo sync'));
      out.push(field(r, base, { key: `${pre}${t}.${r[0]}`, label, group, section, ...(/^Tempo Sync/.test(r[2]) ? { relayout: true } : {}), dynamic: (d) => ({ hidden: typeNow(d) !== t || (s !== null && !!(d[base + s + 3] & 15) !== (unit[2] === 'note')) }) }));
    }
  });
  return out;
}
export function startFx(d, i) { const base = KIT.at('mfx', i); d.fill(0, base + 6, base + 134); start(d, base, MFX[d[base]][1]); }

/** The settings of every row of a block under other names. names: { document name: label }. */
const block = (L, b, section, group, prefix, names = {}, more = {}) => BLOCKS[L.blocks.find((x) => x.key === b).struct][1].map((r) => field(r, L.at(b), { key: prefix + key(r[2]), label: names[r[2]] ?? sentence(r[2]), group: typeof group === 'function' ? group(r[2]) : group, section, ...more[r[2]] }));

const SECOND_BAND = (d) => ({ hidden: d[KIT.at('comp') + 1] < 3 });
function kitParams() {
  const out = [];
  const cells = (s) => {
    const pre = `p${s}.`, same = { section: 'pads', group: HEADS[s] };
    return [...instParams(pre, 'main', () => s, HEADS[s], 'pads'), field(rowOf(INST, 'Volume'), KIT.at('main', s), { key: `${pre}level`, label: 'Volume', ...same }),
      ...['Pan', 'Ambience Room Send Level', 'Ambience Reverb Send Level', 'MFX Send Level', 'MFX Assign'].map((n) => field(rowOf(SOUND, n), KIT.at('sound', s), { key: pre + SOUND_ROWS[n][0], label: SOUND_ROWS[n][1], ...same }))];
  };
  upTo(SOUNDS).forEach((s) => out.push(...cells(s)));
  out.push(headParam('pad', 'pad'), ...layerParams('main', 'pad.', 'pad', (c) => c));
  out.push(headParam('subpad', 'sub'), ...layerParams('sub', 'sub.', 'sub', (c) => ({ Instrument: 'Sub instrument', 'V-Edit': 'Sub V-Edit', Microphones: 'Sub microphones', Transient: 'Sub transient' })[c]));
  for (const [n, [k, label, group, section, help]] of Object.entries(SOUND_ROWS)) out.push(field(rowOf(SOUND, n), () => KIT.at('sound', head()), { key: `pad.${k}`, label, group, section, ...(help ? { help } : {}) }));
  for (const [n, [k, label, group, help]] of Object.entries(PAD_ROWS)) out.push(field(rowOf(PAD, n), () => KIT.at('pad', PAD_OF[head()]), { key: `pad.${k}`, label, group, section: 'pad', ...(help ? { help } : {}), ...(k === 'comp.type' ? { ask: () => [KIT.at('pad', PAD_OF[head()])] } : {}) }));
  out.push(rest(KIT, 'pads', () => KIT.blocks.filter((b) => (b.part !== null && b.key !== 'mfx') && b.part !== (b.key === 'pad' ? PAD_OF[head()] : head())), { main: [0, 9], sound: [[0, 2], [25, 38]].flat() }));
  // the kit
  const K = (n, k, label, group, more = {}) => out.push(field(rowOf(COMMON, n), KIT.at('common'), { key: k, label, group, section: 'kit', ...more }));
  K('Volume', 'volume', 'Volume', 'Kit'); K('Color', 'color', 'Color', 'Kit', { options: list(COLORS), format: undefined, control: 'list', help: 'Of the KIT button' }); K('Favorite', 'favorite', 'Favorite', 'Kit');
  K('Kit Tempo', 'tempo.on', 'Use kit tempo', 'Kit', { relayout: true, help: 'On: the kit brings its own tempo' }); K('Tempo', 'tempo', 'Tempo', 'Kit', { dynamic: (d) => ({ hidden: !d[KIT.at('common') + 45] }) });
  K('Brush Switch', 'brush', 'Brushes', 'Snare', { help: 'On: the snare is played with brushes' }); K('Xstick Switch', 'xstick', 'Cross stick', 'Snare'); K('Xstick Inst', 'xstick.inst', 'Cross stick instrument', 'Snare'); K('Xstick Inst Volume', 'xstick.level', 'Cross stick volume', 'Snare');
  K('Pedal HH Volume', 'pedalhh', 'Pedal hi-hat volume', 'Hi-hat');
  out.push(...block(KIT, 'room', 'room', 'Room', 'room.', { 'Room Type': 'Type', 'Room Size': 'Size', 'Room Shape': 'Shape' }), ...block(KIT, 'reverb', 'room', 'Reverb', 'reverb.'), ...block(KIT, 'enhancer', 'room', 'Stereo enhancer', 'enhancer.'));
  upTo(3).forEach((i) => out.push(...fxParams(i)));
  out.push(...block(KIT, 'comp', 'master', 'Master compressor', 'mcomp.', {}, { Type: { relayout: true, ask: () => [KIT.at('comp')] }, ...Object.fromEntries(['Split Freq', ...['Gain', 'Threshold', 'Ratio', 'Knee', 'Attack', 'Release'].map((n) => `Hi ${n}`)].map((n) => [n, { dynamic: SECOND_BAND }])) }));
  out.push(...block(KIT, 'eq', 'master', 'Master equalizer', 'meq.', { 'Low Eq Type': 'Low type', 'High Eq Type': 'High type' }));
  // MIDI: note, gate time and channel of each sound
  const M = KIT.at('midi'), NOTE = [0, 4, '', 0, 128, 'NOTE'], side = (s) => { const w = HEADS[s].slice(PADS[PAD_OF[s]].length + 1).toLowerCase(); return w ? w[0].toUpperCase() + w.slice(1) : ''; };
  const named = (w, t) => (w ? `${w} ${t}` : t[0].toUpperCase() + t.slice(1));
  PADS.forEach((pad, p) => {
    const mine = upTo(SOUNDS).filter((s) => PAD_OF[s] === p), group = `MIDI ${pad}`, section = 'midi';
    for (const s of mine) out.push(field(NOTE, M + NOTE_AT[s], { key: `midi.note${s}`, label: named(pad === 'HI-HAT' ? `${side(s)}, open` : side(s), 'note'), group, section, lineStart: true }));
    for (const [o, t, of] of MORE_NOTES) if (of === pad) out.push(field(NOTE, M + o, { key: `midi.note_${key(t)}`, label: `${t} note`, group, section }));
    for (const s of mine) out.push(field([0, 1, '', 1, 80, '0.1~8.0 [s]'], M + 132 + s, { key: `midi.gate${s}`, label: named(side(s), 'gate time'), group, section }), field([0, 1, '', 0, 16, 'CH'], M + 160 + s, { key: `midi.ch${s}`, label: named(side(s), 'channel'), group, section }));
  });
  return out;
}

/** The fields of the blocks that no tab shows now, for undo and redo only (never drawn: its section is none of the page's; no label, so the search leaves it out). skip: { block key: [from, to, ...] } offsets that other parameters carry. */
function rest(L, name, blocks, skip = {}) {
  let to = null;
  const fields = (b) => (b.struct === 'KitPadVEdit' ? upTo(16).map((i) => [1 + 2 * i, 2]) : BLOCKS[b.struct][1].map((r) => [r[0], r[1]]).concat(b.struct === 'TrigDigital' ? upTo(8).map((i) => [12 + 2 * i, 2]) : []))
    .filter(([o]) => { const x = skip[b.key] ?? []; for (let i = 0; i < x.length; i += 2) if (o >= x[i] && o < x[i + 1]) return false; return true; });
  const all = () => blocks().flatMap((b) => fields(b).map(([o, n]) => [b.off + o, n]));
  const differs = (a, d, o, n) => { for (let i = 0; i < n; i++) if (a[o + i] !== d[o + i]) return true; return false; };
  return {
    key: `other.${name}`, label: '', group: OTHERS, section: OTHERS, offset: 0, min: 0, max: 0x7fffffff, local: true, others: true,
    get: (d) => { let h = 7; for (const [o, n] of all()) for (let i = 0; i < n; i++) h = (h * 31 + d[o + i]) % 0x7fffffff; return h; },
    set: (d) => { if (to?.length === d.length) for (const [o, n] of all()) for (let i = 0; i < n; i++) d[o + i] = to[o + i]; },
    changed(d, from) { to = d; return from ? all().filter(([o, n]) => differs(d, from, o, n)) : []; },
  };
}
KIT.params = kitParams();
KIT.init = () => {
  const d = new Uint8Array(KIT.size);
  for (const b of KIT.blocks) if (b.struct !== 'KitPadVEdit') start(d, b.off, BLOCKS[b.struct][1]);
  d.fill(32, 0, NAME + SUB_NAME);
  upTo(3).forEach((i) => startFx(d, i));
  HEADS.forEach((h, s) => { const g = FIRST[PADS[PAD_OF[s]]] ?? 'PERCUSSION'; setInst(d, 'main', s, GROUPS.find(([n]) => n === g)[1]); setInst(d, 'sub', s, OFF); put(d, KIT.at('midi') + NOTE_AT[s], 4, GM_NOTES[s]); });
  for (const [o, , n] of [[12, 0, 38], [16, 0, 37], [60, 0, 42], [64, 0, 42], [68, 0, 44]]) put(d, KIT.at('midi') + o, 4, n);
  return d;
};
const FIRST = { KICK: 'KICK A', SNARE: 'SNARE A', TOM1: 'TOM A', TOM2: 'TOM A', TOM3: 'TOM A', TOM4: 'TOM A', 'HI-HAT': 'HI-HAT', CRASH1: 'CRASH', CRASH2: 'CRASH', RIDE: 'RIDE' };
/** Notes for a new kit: the General MIDI ones, then the free ones around them. */
export const GM_NOTES = [36, 38, 40, 48, 50, 45, 47, 43, 58, 41, 39, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28, 29, 30, 31, 32, 33, 34];

// ------------------------------------------------------------------ names
export const ascii = (c) => c >= 32 && c < 127;
const plainName = (o, n) => [(d) => String.fromCharCode(...d.subarray(o, o + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), (d, s) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[o + i] = ascii(c) ? c : 32; } return d; }];
const splitName = (n) => [(d) => String.fromCharCode(...upTo(n).map((i) => (d[2 * i] & 15) * 16 + (d[2 * i + 1] & 15))).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), (d, s) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i), v = ascii(c) ? c : 32; d[2 * i] = v >> 4; d[2 * i + 1] = v & 15; } return d; }];
export const [kitName, setKitName] = plainName(0, NAME), [subName, setSubName] = plainName(NAME, SUB_NAME), [listName, setListName] = splitName(12), [bankName, setBankName] = splitName(16);

// ------------------------------------------------------------------ set lists
export const num = (n, w = 3) => String(n).padStart(w, '0');
const kitList = (ctx) => [[-1, 'END'], ...upTo(100).map((k) => { const n = String(ctx?.names?.kit?.get?.(`0:${k}`) ?? '').trim(); return [k, `${num(k + 1)}${n ? ` ${n}` : ''}`]; })];
SET_LIST.params = upTo(32).map((i) => ({ key: `step${i + 1}`, label: `Step ${i + 1}`, group: 'Steps', offset: 24 + 2 * i, nibbles: 2, signed: true, min: -1, max: 99, options: kitList(), control: 'list', dynamic: (_d, ctx) => ({ options: kitList(ctx) }), where: () => [24 + 2 * i, 2] }));
SET_LIST.init = () => { const d = new Uint8Array(SET_LIST.size); setListName(d, ''); for (let i = 24; i < 88; i++) d[i] = 15; return d; };

// ------------------------------------------------------------------ trigger banks
const TRIG_NAMES = { 'Trig Type': ['Pad type', 'Basic', 'The pad connected to this input'], Sensitivity: ['Sensitivity', 'Basic'], Threshold: ['Threshold', 'Basic', 'Softer hits than this do not sound'], Curve: ['Curve', 'Basic', 'How the volume follows the force'], 'Rim Gain': ['Rim gain', 'Basic'], 'Head/Rim Adjust': ['Head / rim adjust', 'Basic'],
  'Scan Time': ['Scan time', 'Advanced'], 'Mask Time': ['Mask time (ms)', 'Advanced', 'A second hit within it is left out'], 'Retrigger Cancel': ['Retrigger cancel', 'Advanced'], ExtNoiseCancel: ['External noise cancel', 'Advanced'], 'Position Detect Head': ['Position on the head', 'Advanced'], 'Position Detect Rim': ['Position on the rim', 'Advanced'] };
const DIGITAL_PADS = Object.keys(DIGITAL), usualPad = { 1: 'PD-140DS', 6: 'VH-14D', 9: 'CY-18DR' };
export const digitalNow = () => view.digital ?? usualPad[view.input] ?? DIGITAL_PADS[0];
function triggerParams() {
  const out = [], input = (k, section, group) => ({ key: k, label: 'Input', group, section, offset: 0, size: 1, options: list(PADS), control: 'list', relayout: true, local: true, help: 'The trigger input that the Analog and Digital tabs show', get: () => view.input, set: (_d, v) => { view.input = v; view.digital = null; } });
  for (const [kind, section, word] of [['analog', 'inputs', ''], ['digital', 'digital', 'Digital ']]) {
    out.push(input(section === 'inputs' ? 'input' : 'dinput', section, `${word}${word ? 'input' : 'Input'}`));
    const struct = kind === 'analog' ? 'TrigAnalog' : 'TrigDigital';
    for (const r of BLOCKS[struct][1]) { const [label, group, help] = TRIG_NAMES[r[2]]; out.push(field(r, () => TRIGGER.at(kind, view.input), { key: `${kind[0]}.${key(r[2])}`, label, group: word ? word + group.toLowerCase() : group, section, ...(help ? { help } : {}), ...(r[2] === 'Trig Type' ? { ask: () => [TRIGGER.at(kind, view.input)] } : {}) })); }
  }
  out.push({ key: 'd.pad', label: 'Digital pad', group: 'Digital pad', section: 'digital', offset: 0, size: 1, options: list(DIGITAL_PADS), control: 'list', relayout: true, local: true, help: 'The settings below mean something else on each pad. The TD-50 does not say over MIDI which one is connected', get: () => DIGITAL_PADS.indexOf(digitalNow()), set: (_d, v) => { view.digital = DIGITAL_PADS[v]; } });
  for (const [pad, rows] of Object.entries(DIGITAL)) for (const r of rows) out.push(field(r, () => TRIGGER.at('digital', view.input), { key: `d.${key(pad)}.${key(r[2])}`, label: sentence(r[2]).replace('XStick detect sens', 'Cross stick sensitivity').replace(/ sens$/, ' sensitivity'), group: 'Digital pad', section: 'digital', dynamic: () => ({ hidden: digitalNow() !== pad }) }));
  out.push(rest(TRIGGER, 'inputs', () => TRIGGER.blocks.filter((b) => b.part !== null && b.part !== view.input)));
  for (const r of BLOCKS.TrigMisc[1]) {
    const x = /^XTalk Cancel Rate \d+ \((.*)\)$/.exec(r[2]), h = /^HI-HAT (.*)$/.exec(r[2]);
    out.push(field(r, TRIGGER.at('misc'), { key: `b.${key(r[2])}`, label: x ? x[1] : h ? h[1].replace('Foot Splash Sens', 'foot splash sensitivity').replace('Pressure Sens', 'pressure sensitivity').replace('Noise Cancel', 'noise cancel').replace('Offset', 'offset').replace('CC MAX', 'Largest pedal CC') : { 'Analog XStick Threshold': 'Cross stick threshold', 'Global Sens': 'Global sensitivity' }[r[2]],
      group: x ? 'Crosstalk cancel' : h ? 'Hi-hat' : 'Bank', section: 'bank', ...(x ? { help: `How much a hit elsewhere is kept out of ${x[1]}` } : {}) }));
  }
  return out;
}
TRIGGER.params = triggerParams();
TRIGGER.init = () => { const d = new Uint8Array(TRIGGER.size); for (const b of TRIGGER.blocks) start(d, b.off, BLOCKS[b.struct][1]); return setBankName(d, ''); };

// ------------------------------------------------------------------ setup
const assign = /^(Master|Direct) Assign \((.*)\)$/;
SETUP.params = [
  ...BLOCKS.SetupOutput[1].map((r) => { const m = assign.exec(r[2]); return field(r, SETUP.at('out'), { key: key(r[2]), label: m ? m[2] : { 'PadEq/Comp to Direct': 'Pad EQ / comp to direct', 'PadComp to Phones': 'Pad comp to phones', 'Direct Out Att': 'Direct attenuation' }[r[2]] ?? sentence(r[2]).replace('LoCut', 'low cut').replace(/^low/, 'Low'), group: m ? `${m[1]} outputs` : 'Outputs', section: m ? 'assign' : 'out' }); }),
  ...block(SETUP, 'control', 'out', 'Trigger bank in use', '', { 'Trig Bank Number': 'Trigger bank' }), ...block(SETUP, 'click', 'out', 'Click', 'click.', { 'Click Pan': 'Pan', 'Amb(Reverb) Send': 'Reverb send' }),
  ...block(SETUP, 'misc', 'out', (n) => (n.startsWith('Mix In') ? 'Mix in' : 'USB audio'), '', { 'Mix In Input': 'Input', 'Mix In Mode': 'Mode', 'Mix In Gain': 'Gain', 'USB Audio Volume Select Input MAIN': 'MAIN volume knob', 'USB Audio Volume Select Input SUB': 'SUB volume knob', 'USB Audio Input Gain': 'Input gain', 'USB Audio Output Gain': 'Output gain' }),
];
SETUP.init = () => { const d = new Uint8Array(SETUP.size); for (const b of SETUP.blocks) start(d, b.off, BLOCKS[b.struct][1]); return d; };
CURRENT.init = () => new Uint8Array(1);
for (const L of [KIT, SET_LIST, TRIGGER, SETUP]) L.byKey = new Map(L.params.map((p) => [p.key, p]));
