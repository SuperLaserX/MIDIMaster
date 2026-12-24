// Yamaha TG77: voices, drum sets, multis, pan tables, micro tunings and the system settings as editor data, and the messages for them
// (docs/devices/yamaha-tg77.md). Its main EPROM keeps everything in the order of the SY99's "8101" dumps, so the voice data are laid out as
// in yamaha-sy99-format.js; what the SY99 added stays unused. Other than there:
//   voice: the effects are 29 bytes at EFFECT. drum set (528 bytes): common 0-100, 61 keys of 7 bytes at 101 (C1-C6).
//   multi (170, as the unit keeps it): name, 29 bytes of effects at 20, 9 of unknown use, 16 parts of 7 bytes at 58.
// The dump messages are the older units' form of the SY99, whose program takes these voices, drum sets and multis; the TG77's own ROM for
// them is missing.
import * as F from './yamaha-sy99-format.js';
import * as D from './yamaha-tg77-data.js';
import { TUNINGS as TUNINGS99 } from './yamaha-sy99-data.js';
import { programChoices } from '../generic/program-list.js';
export {
  YAMAHA, MODE, MODES, EFFECT, NAME_LEN, VOICE_SIZE, DRUM_MODE, LARGE_FROM, INTERNAL, PRESET1, PRESET2, EDIT, BANKS, PART_ON, PAN_SIZE, PAN_NAME, TUNING_SIZE, TUNING_NAME, SYSTEM_SIZE, DEVICE_AT, PROTECT_AT, COMMON5, FILTER, AWM_FILTER,
  kinds, fits, mixAt, afmAt, opAt, awmAt, noteName, nameOf, setName, changedAt, change, parseChange, parseMsg, voiceNumber, panMsg, tuningMsg, protectOff, panInit, tuningInit, setAlgorithm, ALGORITHMS, VOICE_SECTIONS, TUNING_PARAMS, TUNING_SECTIONS, CONTROL_ROWS,
} from './yamaha-sy99-format.js';

const { p, list, range, upTo, bits, SIGNED, SWITCH, NOTE, panText, EFFECT, MODE } = F;
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const FX_SIZE = 29, FIRST_KEY = 36, KEYS = 61, KEY_AT = 101, KEY_SIZE = 7, DRUM_SIZE = KEY_AT + KEYS * KEY_SIZE;
export const MULTI_NAME = 20, MULTI_FX = 20, PART_AT = 58, PART_SIZE = 7, MULTI_SIZE = PART_AT + 16 * PART_SIZE;
export const PORT = 0x5f; // the individual output of a voice

// ------------------------------------------------------------------ dumps
const common = [...F.run(0, 11), ...F.run(EFFECT, FX_SIZE), ...F.run(0x49, 26)];
const LAYOUT = new Map();
function layout(mode) {
  if (!LAYOUT.has(mode)) {
    const k = [...(F.MODES[mode] ?? '')];
    LAYOUT.set(mode, [...common, ...(mode === F.DRUM_MODE ? each(KEYS, (i) => F.run(KEY_AT + KEY_SIZE * i, KEY_SIZE, [2])).flat() : [...k.flatMap((_x, e) => F.run(F.mixAt(e), 9)), ...k.flatMap((x, e) => (x === 'F' ? F.afmRun(e) : F.awmRun(e)))])]);
  }
  return LAYOUT.get(mode);
}
function openVoice(b) {
  const mode = b[0];
  if (mode > F.DRUM_MODE) return null;
  const kind = mode === F.DRUM_MODE ? 'drum' : 'voice', data = kind === 'drum' ? drumInit() : voiceInit();
  return F.take(layout(mode), b, data) ? { kind, data } : null;
}
const ID = { voice: 'VC', drum: 'VC', multi: 'MU', pan: 'PN', tuning: 'MT', system: 'SY' };
const ascii = (t) => Array.from(t, (c) => c.charCodeAt(0));
export const idOf = (kind) => ID[kind];
export const askDump = (ctx, kind, from = F.INTERNAL, no = 0) => [0xf0, F.YAMAHA, 0x20 | ((ctx?.deviceId ?? 0) & 15), 0x7a, ...ascii(`LM  8101${ID[kind]}`), ...Array(14).fill(0), from, no, 0xf7];
export const dumpMsg = (ctx, kind, from, no, d) => F.dump(ctx, `LM  8101${ID[kind]}`, from, no, kind === 'voice' || kind === 'drum' ? F.give(layout(d[MODE]), d) : [...d].map((x) => x & 127));
/** What a dump message holds: { kind, from, no, data }; kind null: something this editor has no page for. A system dump may hold more behind. */
export function open(raw) {
  const m = F.parseMsg(raw);
  if (!m) return null;
  const x = { from: m.from, no: m.no, id: m.id, add: m.add, kind: null };
  if (m.add) return x; // the part for the SY99 alone
  if (m.id === 'VC') return { ...x, ...(openVoice(m.body) ?? {}) };
  const [kind, size] = { MU: ['multi', MULTI_SIZE], PN: ['pan', F.PAN_SIZE], MT: ['tuning', F.TUNING_SIZE], SY: ['system', F.SYSTEM_SIZE] }[m.id] ?? [null, 0];
  return kind && (m.body.length === size || (kind === 'system' && m.body.length > size)) ? { ...x, kind, data: m.body.slice(0, size) } : x;
}

// ------------------------------------------------------------------ where a byte is in the unit's messages: [group, sub, number]
const inFx = (at, base) => at >= base && at < base + FX_SIZE;
const voiceAddress = (at) => (inFx(at, EFFECT) ? [8, 0, at - EFFECT] : F.voiceAddress(at));
const drumAddress = (at) => (at < KEY_AT ? voiceAddress(at) : [4, FIRST_KEY + Math.floor((at - KEY_AT) / KEY_SIZE), (at - KEY_AT) % KEY_SIZE]);
const multiAddress = (at) => (at < MULTI_NAME ? [0, 0, at] : inFx(at, MULTI_FX) ? [8, 0, at - MULTI_FX] : at < PART_AT ? null : [1, Math.floor((at - PART_AT) / PART_SIZE), (at - PART_AT) % PART_SIZE]);
export const ADDRESS = { voice: voiceAddress, drum: drumAddress, multi: multiAddress };
const SIZE = { voice: F.VOICE_SIZE, drum: DRUM_SIZE, multi: MULTI_SIZE }, REVERSE = {};
/** The byte a message of the unit is about, -1 for another. */
export function byteAt(kind, { group, sub, param }) {
  if (!REVERSE[kind]) {
    const m = REVERSE[kind] = new Map();
    for (let at = SIZE[kind] - 1; at >= 0; at--) if (kind === 'multi' || inFx(at, EFFECT) || at < EFFECT || at >= 0x49) { const a = ADDRESS[kind](at); if (a) m.set(a.join(), at); }
  }
  return REVERSE[kind].get([group, sub, param].join()) ?? -1;
}
export const byteMsg = (ctx, kind, d, at) => F.change(ctx, ...ADDRESS[kind](at), d[at]);

// ------------------------------------------------------------------ effects: `base` is where the block is
const isList = (kind) => typeof kind[1] !== 'number';
const top = (kind) => (isList(kind) ? kind.length - 1 : kind[4]);
const kindText = ([unit, first, step, digits], v) => `${(first + v * step).toFixed(digits)}${unit ? ` ${unit}` : ''}`;
/** The four effects: name, where its type is, its list, its settings. After the type: Effect Balance, Output Level, the settings. */
export const BLOCKS = [['Modulation 1', 1, D.MODS, 4], ['Modulation 2', 8, D.MODS, 4], ['Reverb 1', 15, D.REVERBS, 3], ['Reverb 2', 21, D.REVERBS, 3]];
/** Our own start values of an effect's settings; the unit's own ones are not known, so these go out after a new type. */
export function effectStart(d, base, n) {
  const [, at, types, count] = BLOCKS[n];
  for (let i = 0; i < count; i++) {
    const [label, k] = types[d[base + at]]?.[1][i] ?? [], max = label ? top(D.KINDS[k]) : 0;
    d[base + at + 3 + i] = !label ? 0 : /Low Pass/.test(label) ? max : /High Pass|Direction/.test(label) ? 0 : /Frequency/.test(label) ? 3 : /Reverb Time/.test(label) ? 15 : /Gain$/.test(label) && max > 50 ? 30 : /Initial|Mod Delay/.test(label) ? 10 : Math.round(max / 2);
  }
}
const ROUTES = ['off', '1: Mod 1 > Rev 1, Mod 2 > Rev 2', '2: Mod 1 > Rev 1 > Rev 2, Mod 2 alone', '3: Mod 1 + Mod 2 > Rev 1 > Rev 2'];
export function effectParams(base) {
  const on = (d) => d[base] > 0, q = (k, label, group, o, more = {}) => ({ ...p(k, label, group, base + o, more), section: 'fx', dynamic: (d, ctx) => (k !== 'fxmode' && !on(d) ? { hidden: true } : more.dynamic?.(d, ctx) ?? {}) });
  return [
    q('fxmode', 'Mode', 'Effect mode', 0, { options: list(ROUTES), control: 'list', relayout: true, help: '1 and 2: the upper way takes output group 1, the lower one group 2. 3: group 1 goes through all four, group 2 stays dry.' }),
    q('fxmix1', 'Stereo Mix 1', 'Effect mode', 27, SWITCH), q('fxmix2', 'Stereo Mix 2', 'Effect mode', 28, { ...SWITCH, dynamic: (d) => (d[base] === 3 ? { hidden: true } : {}) }),
    ...BLOCKS.flatMap(([group, at, types, count], n) => {
      const used = (d) => d[base + at] > 0, k = `fx${n + 1}`;
      return [
        q(`${k}type`, 'Type', group, at, { options: types.map(([t], v) => [v, `${v} ${t}`]), control: 'list', relayout: true, set: (d, v) => { if (d[base + at] !== v) { d[base + at] = v; effectStart(d, base, n); } } }),
        q(`${k}bal`, 'Effect Balance', group, at + 1, upTo(100, { format: (v) => `${v} %`, dynamic: (d) => (used(d) ? {} : { hidden: true }) })), q(`${k}lev`, 'Output Level', group, at + 2, upTo(100, { format: (v) => `${v} %`, dynamic: (d) => (used(d) ? {} : { hidden: true }) })),
        ...each(count, (i) => q(`${k}p${i + 1}`, `Setting ${i + 1}`, group, at + 3 + i, { ...upTo(127), dynamic: (d) => {
          const [label, no] = types[d[base + at]]?.[1][i] ?? [];
          if (!label) return { hidden: true };
          const kind = D.KINDS[no];
          return isList(kind) ? { label, options: kind.map((t, v) => [v, t]), min: 0, max: top(kind) } : { label, min: 0, max: top(kind), format: (v) => kindText(kind, v) };
        } })),
      ];
    }),
  ];
}

// ------------------------------------------------------------------ voices
const PORTS = [[0, 'off'], ...range(1, 8)];
const port = (k, group, at, more = {}) => p(k, 'Individual Output', group, at, { options: PORTS, ...bits(at, 2, 4), ...more });
const CONTROLLER = { options: range(0, 121, (v) => (v === 0 ? 'off' : v === 121 ? 'After Touch' : D.CONTROLLERS[v] ? `CC ${v} ${D.CONTROLLERS[v]}` : `CC ${v}`)), control: 'list' };
export const TUNINGS = TUNINGS99.map((n, i) => (i === 63 ? 'EP AWM2' : n));
const named = (ctx, kind, v) => ctx?.names?.[kind]?.get?.(`0:${v}`);
const two = (v) => String(v + 1).padStart(2, '0');
const tuningChoices = (ctx) => [...[0, 1].map((v) => { const n = named(ctx, 'tuning', v); return [v, `User ${v + 1}${n ? ` ${n}` : ''}`]; }), ...TUNINGS.map((n, i) => [2 + i, `${i + 1} ${n}`])];
const panChoices = (ctx) => [...range(0, 31, (v) => { const n = named(ctx, 'pan', v); return `I${two(v)}${n ? ` ${n}` : ''}`; }), ...range(32, 95, (v) => `P${two(v - 32)}`)];
const PANS = panChoices(null), TUNES = tuningChoices(null);

const SOURCES = [[0, 'Preset'], [1, 'Card']], waveTop = (source) => (source === 0 ? D.WAVES.length - 1 : source === 2 ? 1 : 63);
export const waveText = (source, v) => (source === 0 ? (D.WAVES[v] ? `${v + 1} ${D.WAVES[v]}` : `Preset ${v + 1}`) : `${source === 2 ? 'AFM' : 'Card'} ${v + 1}`);
const WAVE_LISTS = [0, 1, 2].map((s) => range(0, waveTop(s), (v) => waveText(s, v)));
const waveSource = (at, more = []) => ({ options: [...SOURCES, ...more], relayout: true, set: (d, v) => { d[at] = v; d[at + 1] = Math.min(waveTop(v), d[at + 1]); } });
/** Waves beyond the stock 112 (a unit with more of them) stay as they are. */
const wave = (at) => ({ options: WAVE_LISTS[0], control: 'list', dynamic: (d) => { const s = d[at], l = WAVE_LISTS[s] ?? WAVE_LISTS[0], v = d[at + 1]; return { options: v < l.length ? l : [...l, [v, waveText(s, v)]], min: 0, max: Math.max(v, l.length - 1) }; } });

const OWN = {
  tuning: (x) => ({ ...x, options: TUNES, dynamic: (_d, ctx) => ({ options: tuningChoices(ctx) }) }),
  pan: (x) => ({ ...x, options: PANS, help: 'A pan table: I are the internal ones of the Pan tables page, P the presets.', dynamic: (d, ctx) => { const v = x.dynamic(d, ctx); return v.hidden ? v : { options: panChoices(ctx) }; } }),
  bank: (x) => ({ ...x, ...waveSource(x.offset, [[2, 'AFM']]), help: 'AFM: the sound of an AFM element.' }),
  wave: (x) => { const w = wave(x.offset - 1); return { ...x, ...w, dynamic: (d, ctx) => { const v = x.dynamic(d, ctx); return v.hidden ? v : w.dynamic(d); } }; },
  control: (x) => ({ ...x, ...CONTROLLER }),
};
const own = (x) => (x.key === 'tuning' ? OWN.tuning(x) : /^e\d_pan$/.test(x.key) ? OWN.pan(x) : /^w\d_bank$/.test(x.key) ? OWN.bank(x) : /^w\d_wave$/.test(x.key) ? OWN.wave(x) : /^c\d+$/.test(x.key) ? OWN.control(x) : x);
const ADDED = /^(fx.*|zone|split|e\d_(s[1-4]|sl|svel|sscl))$/; // what the SY99 added
const OLD = F.VOICE_PARAMS.filter((x) => !ADDED.test(x.key)).map(own);
const VOICE_PORT = { ...port('port', 'Voice', PORT, { help: 'One of the eight single outputs, beside the stereo ones.' }), section: 'voice' };
export const VOICE_PARAMS = [...OLD.filter((x) => x.section === 'voice'), VOICE_PORT, ...effectParams(EFFECT), ...OLD.filter((x) => x.section !== 'voice')];

// ---- drum sets
const drumCommon = OLD.filter((x) => /^(volume|c89r?)$/.test(x.key)).map((x) => ({ ...x, section: 'set', group: x.key === 'volume' ? 'Drum set' : x.group }));
export const DRUM_PARAMS = [
  ...drumCommon, ...effectParams(EFFECT),
  ...each(KEYS, (i) => {
    const at = KEY_AT + KEY_SIZE * i, n = FIRST_KEY + i, g = F.noteName(n);
    return [
      p(`out${n}`, 'Output', g, at, { options: list(F.OUTPUTS), ...bits(at, 0, 2) }), port(`port${n}`, g, at), p(`bank${n}`, 'Wave Source', g, at + 1, waveSource(at + 1)), p(`wave${n}`, 'Wave', g, at + 2, { ...wave(at + 1), relayout: true }),
      p(`vol${n}`, 'Level', g, at + 3, upTo(127)), p(`tune${n}`, 'Fine Tune', g, at + 4, SIGNED), p(`shift${n}`, 'Note Shift', g, at + 5, { ...SIGNED, min: -48, max: 36 }), p(`pan${n}`, 'Pan', g, at + 6, { bias: 31, min: -31, max: 31, format: panText }),
      p(`alt${n}`, 'Alternate', g, at, { ...SWITCH, ...bits(at, 6, 1), help: 'Keys with it on cut each other off (closed and open hi-hat).' }),
    ].map((x) => ({ ...x, section: 'keys' }));
  }).flat(),
];
export const DRUM_SECTIONS = [{ key: 'keys', label: 'Keys' }, { key: 'set', label: 'Set' }, { key: 'fx', label: 'Effects' }];
export const drumKit = () => {
  const by = new Map(DRUM_PARAMS.map((x) => [x.key, x]));
  return {
    section: 'keys', label: 'Keys C1 - C6', octave: -2,
    maps: (d) => [{ key: 'set', label: F.nameOf(d), kit: { label: F.nameOf(d), notes: each(KEYS, (i) => KEY_AT + KEY_SIZE * i).filter((at) => d[at] & 0x3f).map((at) => ({ note: FIRST_KEY + (at - KEY_AT) / KEY_SIZE, label: waveText(d[at + 1], d[at + 2]).replace(/^\d+ /, '') })) } }],
    columns: [['out', 'Output'], ['port', 'Individual'], ['bank', 'Source'], ['wave', 'Wave'], ['vol', 'Level'], ['tune', 'Tune'], ['shift', 'Shift'], ['pan', 'Pan'], ['alt', 'Alternate']].map(([key, label]) => ({ key, label, ...(key === 'out' ? { dims: true } : {}) })),
    param: (_m, c, note) => by.get(`${c}${note}`), channel: (_m, g) => g.ctx.channel,
  };
};

// ---- multis
const voiceChoices = (bank, ctx) => programChoices(ctx, { count: 64, label: (v) => F.voiceNumber(bank, v), names: { get: (k) => { const v = Number(k.split(':')[1]); return bank ? null : ctx?.names?.voice?.get?.(`0:${v}`) ?? ctx?.names?.drum?.get?.(`0:${v - 48}`); } } });
export const MULTI_PARAMS = [
  ...effectParams(MULTI_FX),
  ...each(16, (n) => {
    const at = PART_AT + PART_SIZE * n, g = `Channel ${n + 1}`, on = (d) => !!(d[at] & F.PART_ON);
    return [
      p('on', 'On', g, at, { ...SWITCH, ...bits(at, 6, 1), relayout: true }), p('bank', 'Bank', g, at + 1, { options: F.BANKS, relayout: true }), p('voice', 'Voice', g, at + 2, { options: voiceChoices(0, null), control: 'list', dynamic: (d, ctx) => ({ options: voiceChoices(d[at + 1], ctx) }) }),
      p('vol', 'Volume', g, at + 3, upTo(127)), p('tune', 'Tune', g, at + 4, SIGNED), p('shift', 'Note Shift', g, at + 5, SIGNED), p('pan', 'Pan', g, at + 6, { bias: 32, min: -32, max: 31, format: (v) => (v === -32 ? 'voice' : panText(v)), help: 'voice: as each voice has it.' }),
      p('out', 'Output', g, at, { options: list(F.OUTPUTS), ...bits(at, 0, 2) }), port('port', g, at),
    ].map((x) => ({ ...x, key: `p${n + 1}_${x.key}`, section: `p${n + 1}`, dynamic: x.key === 'on' ? undefined : (d, ctx) => (on(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) }));
  }).flat(),
];
export const MULTI_SECTIONS = [{ key: 'fx', label: 'Effects' }, ...each(16, (n) => ({ key: `p${n + 1}`, label: `Channel ${n + 1}` }))];

// ---- pan tables, system
export const PAN_PARAMS = F.PAN_PARAMS;
const SHOWN = new Set(['tune', 'trans', 'curve', 'confirm', 'rx', 'notes', 'prog', 'protect', 'dev']);
export const SYSTEM_PARAMS = F.systemParams(true).filter((x) => SHOWN.has(x.key)).map((x) => (x.key === 'prog' ? p('prog', 'Program Change', 'MIDI', x.offset, { options: list(['off', 'normal', 'direct', 'table']), help: 'table: the unit\'s own list says what each program chooses. Edit that on the unit.' }) : x));
/** The system settings the unit shows, as single messages: the others, the length of its own dump and the device number stay out. */
export const systemMsgs = (ctx, d) => [F.protectOff(ctx), ...each(40, (i) => i), ...SYSTEM_PARAMS.map((x) => x.offset)].map((at) => (Array.isArray(at) ? at : at === F.DEVICE_AT || at === F.PROTECT_AT ? null : F.change(ctx, 0x0f, 0, at, d[at]))).filter(Boolean);

// ------------------------------------------------------------------ what a changed setting sends
const fxNumber = (key) => { const m = /^fx([1-4])type$/.exec(key); return m ? Number(m[1]) - 1 : -1; };
const fxMsgs = (ctx, kind, d, n) => { const [, at, , count] = BLOCKS[n], b = (kind === 'multi' ? MULTI_FX : EFFECT) + at; return each(3 + count, (i) => i).filter((i) => i < 3 || BLOCKS[n][2][d[b]][1][i - 3]).map((i) => byteMsg(ctx, kind, d, b + i)); };
export function sendParam(kind) {
  return (x, v, d, ctx) => {
    const n = fxNumber(x.key), one = () => byteMsg(ctx, kind, d, x.offset);
    if (n >= 0) return fxMsgs(ctx, kind, d, n);
    if (kind === 'voice') return inFx(x.offset, EFFECT) ? one() : F.sendVoiceParam(x, v, d, ctx);
    if (kind === 'drum') return /^bank/.test(x.key) ? [0, 1].map((i) => byteMsg(ctx, kind, d, x.offset + i)) : one();
    if (x.offset < PART_AT) return one();
    const from = x.offset - ((x.offset - PART_AT) % PART_SIZE), on = /_on$/.test(x.key); // a part that is off takes no settings: all go when it is switched on
    return !(d[from] & F.PART_ON) ? (on ? one() : null) : on ? each(PART_SIZE, (i) => byteMsg(ctx, kind, d, from + i)) : one();
  };
}
export const sendSystemParam = (x, _v, d, ctx) => F.change(ctx, 0x0f, 0, x.offset, d[x.offset]);

// ------------------------------------------------------------------ start contents
function fxStart(d, base) { d.fill(0, base, base + FX_SIZE); d.set([1, 1], base); d[base + 8] = 0; d[base + 15] = 1; d[base + 21] = 1; BLOCKS.forEach(([, at], n) => { d[base + at + 1] = n < 2 ? 50 : 35; d[base + at + 2] = 100; effectStart(d, base, n); }); }
const W = (name) => D.WAVES.indexOf(name);
function start(size, name = 'Init') { const d = F.voiceInit().slice(0, size); d.fill(0, EFFECT, 0x49); fxStart(d, EFFECT); d.set([0, 0, 0, 0, 0, 0], 0x5f); d[0x60] = 127; return F.setName(d, name); }
export function voiceInit() {
  const d = start(F.VOICE_SIZE);
  for (let e = 0; e < 4; e++) d.fill(0, F.mixAt(e) + 9, F.mixAt(e) + 13);
  return d;
}
const DRUM_START = { 35: 'BD 2', 36: 'BD 1', 37: 'Rim', 38: 'SD 1', 39: 'Claps', 40: 'SD 2', 41: ['Tom 1', -8], 42: 'HHclosed', 43: ['Tom 1', -6], 45: ['Tom 1', -4], 46: 'HH open', 47: ['Tom 1', -2], 48: 'Tom 1', 49: 'Crash', 50: ['Tom 1', 2], 51: 'Ride', 54: 'Tambrn', 56: 'Cowbell', 57: 'Crash', 59: 'Ride', 70: 'Shaker' };
export function drumInit() {
  const d = start(DRUM_SIZE);
  d[MODE] = F.DRUM_MODE;
  d.fill(0, 0x49, 0x59);
  for (let i = 0; i < KEYS; i++) { const [w, shift] = [DRUM_START[FIRST_KEY + i]].flat(); d.set([w ? 3 | ([42, 46].includes(FIRST_KEY + i) ? 0x40 : 0) : 0, 0, w ? W(w) : 0, 100, 64, 64 + (shift ?? 0), 31], KEY_AT + KEY_SIZE * i); }
  return d;
}
export function multiInit() {
  const d = new Uint8Array(MULTI_SIZE);
  F.setName(d, 'Init', 0, MULTI_NAME); fxStart(d, MULTI_FX);
  for (let n = 0; n < 16; n++) d.set([n ? 3 : 0x43, 0, 0, 127, 64, 64, 0], PART_AT + PART_SIZE * n);
  return d;
}
export function systemInit() { const d = F.systemInit(); d.fill(0, 0x36); d[0x35] = 1; return d; }

/**
 * ms the unit needs after a message has arrived. Its MIDI program is missing, so these are the SY99's (measured with its OS) with more room:
 * not measured here.
 */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 100;
  if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return 0;
  const kind = b[2] & 0xf0;
  if (kind === 0x20) return 60;
  if (kind === 0x10) return b[4] === 8 ? ([0, 1, 8, 15, 21].includes(b[7]) ? 200 : 60) : 20;
  return b[30] === F.EDIT ? 800 : 300;
}
