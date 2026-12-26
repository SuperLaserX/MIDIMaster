// Alesis DM Pro (1998 rack drum module: 64 drums in a kit, 16 trigger inputs, OS 2.00). alesis-dmpro-params.js holds every
// parameter's place and texts, alesis-dmpro-data.js the preset drums' names, alesis-dmpro-translate.js the Head Library
// translators. Everything is taken from the unit's OS and the maker's SysEx document and checked by running the OS
// (tools/alesis/emu/check_dmpro.mjs, docs/devices/alesis-dmpro.md).
//
// SysEx F0 00 00 0E 19 <op> ... F7, no device ID, no checksum, data packed 7 bytes into 8 as on the QS line:
//   01 n / 00 n  user drum n (166 bytes)          03 p / 02 p  the drum of pad p in the edit buffer
//   0F n / 0E n  kit n (560); 64 the edit buffer  07 n / 06 n  the effect of kit n (24); 64 the edit buffer
//   0B / 0A      global settings (14)             09 / 08      the four trigger setups (328)
//   0C           request of everything            10           one parameter: 0mmmffff 0ksspppp 0ppppppv 0vvvvvvv
//   11-15        a flash card's sectors: never sent by the editor
// The unit answers nothing to a dump it takes, and does not send what is changed on its panel.
import { charRange } from '../generic/namefield.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { pack, unpack } from './alesis-qs-common.js';
import * as P from './alesis-dmpro-params.js';
import * as DATA from './alesis-dmpro-data.js';
import { dmproTranslator } from './alesis-dmpro-translate.js';
import { demoKit, DEMO_KIT_NAMES } from './demo-sounds.js';

const { getBits, setBits, KIT_SIZE, EFFECT_SIZE, DRUM_SIZE, GLOBAL_SIZE, TRIGGERS_SIZE, SETUP_BYTES, KIT_DATA, PADS, USER, pp2, pp3 } = P;
const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x19];
const EDIT = 64, KITS = 64, DRUMS = 128, SETUP_SIZE = GLOBAL_SIZE + TRIGGERS_SIZE;
const GLOBAL = 0, KIT = 1, DRUM = 2, FX = 3, TRIG = 4; // what an edit message is for

// ---------------------------------------------------------------- messages
const isUnit = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0 && raw[3] === 0x0e && raw[4] === 0x19 && raw.length >= 7 && raw[raw.length - 1] === 0xf7;
const LENGTH = { 0x00: 198, 0x02: 198, 0x06: 36, 0x0e: 648, 0x0a: 23, 0x08: 382 };
const NUMBERED = (op) => op !== 0x0a && op !== 0x08; // these two carry no number
const body = (raw) => unpack(raw.slice(NUMBERED(raw[5]) ? 7 : 6, -1));
export const msg = {
  request: (op, n = null) => [...HDR, op, ...(n === null ? [] : [n]), 0xf7],
  dump: (op, n, d) => [...HDR, op, ...(n === null ? [] : [n]), ...pack(d), 0xf7],
  /** One parameter; pad 0-63, sound 0-3; the value as eight bits. */
  edit: (mode, [f, p], v, pad = 0, sound = 0) => [...HDR, 0x10, (mode << 4) | (f & 15), ((f >> 4) << 6) | (sound << 4) | p, (pad << 1) | ((v >> 7) & 1), v & 0x7f, 0xf7],
};
/** Not in the manual: the unit's panel goes to this note where its page has one; no value changes. The number is the MIDI note, 33-96; the OS ignores others. */
const show = (pad) => [...HDR, 0x18, P.FIRST_NOTE + pad, 0xf7];
const isDump = (raw, op, n = null) => isUnit(raw) && raw[5] === op && raw.length === LENGTH[op] && (n === null || raw[6] === n);
const isAnyDump = (raw) => isUnit(raw) && LENGTH[raw[5]] === raw.length;
const kitOf = (d) => d.subarray(0, KIT_SIZE), effectOf = (d) => d.subarray(KIT_SIZE, KIT_DATA);
const joinKit = (k, e) => { const d = new Uint8Array(KIT_DATA); d.set(k.subarray(0, KIT_SIZE)); d.set(e.subarray(0, EFFECT_SIZE), KIT_SIZE); return d; };
const joinSetup = (g, t) => { const d = new Uint8Array(SETUP_SIZE); d.set(g.subarray(0, GLOBAL_SIZE)); d.set(t.subarray(0, TRIGGERS_SIZE), GLOBAL_SIZE); return d; };

// ---------------------------------------------------------------- names: seven bits a character, counted from the space
const NAME_CHARS = charRange(32, 126);
const getName = (d, at, n) => { let t = ''; for (let i = 0; i < n; i++) t += String.fromCharCode(32 + getBits(d, at + 7 * i, 7)); return t; };
const setName = (d, at, n, text) => { const t = String(text).padEnd(n); for (let i = 0; i < n; i++) { const c = t.charCodeAt(i) - 32; setBits(d, at + 7 * i, 7, c >= 0 && c < 95 ? c : 0); } return d; };
export const kitName = (d) => getName(d, P.KIT_NAME_AT, P.KIT_NAME).trimEnd();
export const drumName = (d) => getName(d, 0, P.DRUM_NAME).trimEnd();
const setKitName = (d, t) => setName(d, P.KIT_NAME_AT, P.KIT_NAME, t), setDrumName = (d, t) => setName(d, 0, P.DRUM_NAME, t);

// ---------------------------------------------------------------- parameters from rows
/** The value a row shows, and what the unit's edit message carries for it. */
const range = (s) => (s.options ? { options: s.options } : { min: s.min, max: s.max });
const extras = (s) => Object.fromEntries(['format', 'parse', 'help', 'control', 'step'].filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
const wire = (s, v) => (s.unit25 ? Math.round(v / 25) : s.raw ? v + (s.zero || 0) : v) & 0xff;
function rowParam(row, base) { // bit-packed values
  const { spec, bits } = row, at = base + row.at, zero = spec.zero || 0;
  return {
    ...range(spec), ...extras(spec), label: row.label, group: row.group, offset: at >> 3,
    get: (d) => (getBits(d, at, bits) - zero) * (spec.unit25 ? 25 : 1),
    set: (d, v) => { setBits(d, at, bits, ((spec.unit25 ? Math.round(v / 25) : v) + zero) & (2 ** bits - 1)); },
  };
}
function byteParam(row, base) { // a byte per value
  const { spec } = row, at = base + row.at, zero = spec.zero || 0;
  return { ...range(spec), ...extras(spec), label: row.label, group: row.group, offset: at, get: (d) => (spec.signed ? (d[at] << 24) >> 24 : d[at]) - zero, set: (d, v) => { d[at] = (v + zero) & 0xff; } };
}
/** A stored value the list does not have (a card's sound group) is shown by its number. */
const listed = (options, v) => (options.some(([x]) => x === v) ? options : [...options, [v, `${v}`]]);

// ---------------------------------------------------------------- drums by name
const PRESETS = DATA.PRESET_NAMES.map((t) => Array.from({ length: DRUMS }, (_, i) => t.slice(8 * i, 8 * i + 8).trimEnd()));
const GROUP_TEXT = P.DRUM_GROUPS.map(([t]) => t), groupText = (g) => GROUP_TEXT[g] ?? `Group ${g}`;
const presetList = PRESETS.map((l) => l.map((t, n) => [n, `${pp3(n)} ${t}`])), numberList = Array.from({ length: DRUMS }, (_, n) => [n, pp3(n)]);
const userName = (ctx, n) => ctx?.names?.drum?.get?.(`${USER}:${n}`) ?? '';
/** The 128 drums of a group: presets by name, User drums by the names read from the unit. */
const drumList = (g, ctx) => presetList[g] ?? (g === USER ? numberList.map(([n, t]) => [n, `${t} ${userName(ctx, n)}`.trimEnd()]) : numberList);
const drumText = (g, n, ctx) => PRESETS[g]?.[n] ?? ((g === USER ? userName(ctx, n) : '') || `${groupText(g)} ${pp3(n)}`);

/** A group's sounds: their names are in the unit's sound memory, so a number and a preset drum that uses the sound. */
const soundLists = DATA.SOUND_COUNTS.map((count, g) => {
  const used = DATA.SOUND_USED[g].split(',');
  return [[0, 'Off'], ...Array.from({ length: count }, (_, i) => {
    const u = used[i] ? parseInt(used[i], 36) : -1, own = DATA.SOUND_OWN[g * 128 + i + 1];
    return [i + 1, `${pp3(i + 1)}${own ? ` ${own}` : u >= 0 ? ` (in ${GROUP_TEXT[u >> 7]} ${PRESETS[u >> 7][u & 127]})` : ''}`];
  })];
});
const soundNumbers = Array.from({ length: 128 }, (_, n) => [n, n ? pp3(n) : 'Off']);
const soundList = (g) => soundLists[g] ?? soundNumbers;

// ---------------------------------------------------------------- the kit
const padAt = (i) => P.PAD_AT + P.PAD_BITS * i;
const PAD = Object.fromEntries(P.PAD_ROWS.map((r) => [r.key, r]));
const padGet = (d, i, key) => getBits(d, padAt(i) + PAD[key].at, PAD[key].bits) - (PAD[key].spec.zero || 0);
const padSet = (d, i, key, v) => setBits(d, padAt(i) + PAD[key].at, PAD[key].bits, v + (PAD[key].spec.zero || 0));
const padParams = (i) => P.PAD_ROWS.map((row) => {
  const p = { ...rowParam(row, padAt(i)), key: `p${i + 1}.${row.key}`, section: `pad${i + 1}`, send: (v) => msg.edit(KIT, row.op, wire(row.spec, v), i) };
  if (row.key === 'group') return { ...p, relayout: true, dynamic: (d) => ({ options: listed(row.spec.options, padGet(d, i, 'group')) }) };
  if (row.key === 'drum') return { ...p, min: undefined, max: undefined, options: numberList, relayout: true, dynamic: (d, ctx) => ({ options: drumList(padGet(d, i, 'group'), ctx) }) };
  return p;
});
const kitTrigParams = P.KIT_ROWS.map((row) => ({ ...rowParam(row, 0), key: row.key, section: 'triggers', send: (v) => msg.edit(TRIG, row.op, wire(row.spec, v)),
  ...(row.spec.options === P.PAD_NOTES ? { dynamic: (d, ctx) => ({ options: P.PAD_NOTES.map(([v, t]) => [v, v ? `${t}  ${drumText(padGet(d, v - 1, 'group'), padGet(d, v - 1, 'drum'), ctx)}` : t]) }) } : {}) }));
const fxParams = P.FX_ROWS.map((row) => {
  const base = { key: row.key, label: row.label, group: row.group, section: 'fx', ...range(row.spec), ...extras(row.spec), ...(row.when ? { dynamic: (d) => ({ hidden: !row.when(d) }) } : {}), ...(row.type ? { relayout: true } : {}) };
  if (row.pair) {
    const [ten, one] = row.pair.map((k) => P.fxBits.get(k));
    return { ...base, offset: ten.at >> 3, get: (d) => getBits(d, ten.at, ten.bits) * 10 + getBits(d, one.at, one.bits), set: (d, v) => { setBits(d, ten.at, ten.bits, Math.floor(v / 10)); setBits(d, one.at, one.bits, v % 10); },
      send: (v, _c, d) => [msg.edit(FX, row.op(d), Math.floor(v / 10)), msg.edit(FX, [row.op(d)[0], row.op(d)[1] + 1], v % 10)] };
  }
  const p = { ...base, ...rowParam(row, 0), label: row.label, group: row.group, send: (v, _c, d) => msg.edit(FX, row.op(d), wire(row.spec, v)) };
  // the resonator's tuning ends at 60: the unit brings the value there when the type is chosen
  return row.key === 'pitch.type' ? { ...p, set: (d, v) => { const s = P.fxBits.get('pitch.speed'); setBits(d, row.at, row.bits, v); if (v === 4 && getBits(d, s.at, s.bits) > 60) setBits(d, s.at, s.bits, 60); } } : p;
});
const KIT_PARAMS = [...Array.from({ length: PADS }, (_, i) => padParams(i)).flat(), ...kitTrigParams, ...fxParams];
const paramByKey = new Map(KIT_PARAMS.map((p) => [p.key, p]));

/** What of the kit plays a pad: its triggers, the AUX pedal, drums linked to it. */
const TRIG_NOTES = P.KIT_ROWS.filter((r) => /note$|up$|^aux$/.test(r.key));
function usedBy(d, i) {
  const u = TRIG_NOTES.filter((r) => getBits(d, r.at, r.bits) === i + 1).map((r) => (r.key === 'aux' ? 'the AUX pedal' : `trigger ${/\d+/.exec(r.key)[0]}${/up$/.test(r.key) ? ' (pedal up)' : ''}`));
  for (let k = 0; k < PADS; k++) if (padGet(d, k, 'link') === i + 1) u.push(`link from ${P.noteText(P.FIRST_NOTE + k)}`);
  return u;
}
const COLUMN_HELP = Object.fromEntries(P.PAD_ROWS.map((r) => [r.key, r.spec.help]));
const column = (key, extra = {}) => ({ key, label: PAD[key].label, help: COLUMN_HELP[key], ...extra });
const kitGrid = {
  label: 'Drums', section: 'pads', octave: -2, // the unit calls note 33 A0
  maps: (d, ctx) => [{
    key: 'kit', label: `${P.noteText(P.FIRST_NOTE)} to ${P.noteText(P.FIRST_NOTE + PADS - 1)}`, title: 'The 64 notes of a kit: always the same',
    kit: { label: kitName(d), title: 'The kit in the edit buffer', notes: Array.from({ length: PADS }, (_, i) => { const u = usedBy(d, i); return { note: P.FIRST_NOTE + i, label: drumText(padGet(d, i, 'group'), padGet(d, i, 'drum'), ctx), title: u.length ? `Played by ${u.join(', ')}` : '' }; }) },
  }],
  columns: [column('group'), column('drum', { help: 'The drum\'s number and name. A drum changed on the Drum page and not stored is lost when another is selected here' }), column('on', { dims: true }), column('vol', { help: '00-99' }), column('pan'), column('tune'), column('out'), column('fxlevel', { help: '00-99' }), column('fxbus'), column('mute'), column('link')],
  param: (_key, col, note) => paramByKey.get(`p${note - P.FIRST_NOTE + 1}.${col}`),
  channel: (_m, g) => (g?.loadedKeys?.has?.('setup') ? g.objectData.setup[0] & 15 : g?.channel ?? 0),
  playTitle: 'Play a drum on the DM Pro when its name is clicked (on the basic channel)',
  note: 'The MIDI channel and the MIDI in and out switches of each drum are on the MIDI channels page.',
};
const trigRows = Array.from({ length: P.TRIGGERS }, (_, t) => ({ label: P.TRIG_NAMES[t], keys: ['note', 'up', 'seq', 'no'].map((k) => `t${t + 1}.${k}`).filter((k) => paramByKey.has(k)) }));

/** A kit of our own (n: which preset drums), with a plain room as its effect. Used for a new kit and by the demo unit. */
const KIT_START = [
  [/^p\d+\.(on|in|out2)$/, 1], [/^p\d+\.vol$/, 90], [/^p\d+\.pan$/, 3], [/^p\d+\.fxlevel$/, 15],
  [/^rev\.level$/, 80], [/^rev\.type$/, 2], [/^rev\.(input|decay|high|density)$/, 50], [/^pitch\.(speed|depth)$/, 30], [/^eq\.hifreq$/, 5], [/^eq\.lofreq$/, 4],
];
const TRIG_KEYS = [36, 38, 37, 50, 47, 43, 49, 39, 57, 56, 51, 53, 42, 42, 44, 44], TRIG_UP = { 13: 46, 14: 46 };
let kitStart = null;
function madeKit(n, name) {
  if (!kitStart) {
    const d = joinKit(new Uint8Array(KIT_SIZE), new Uint8Array(EFFECT_SIZE)), sounds = P.DRUM_GROUPS.flatMap(([, g], i) => (PRESETS[i] ?? []).map((t, k) => ({ g: i, n: k, text: `${g} ${t}` })));
    for (const p of KIT_PARAMS) if (p.min < 0) p.set(d, 0);
    for (const [re, v] of KIT_START) for (const p of KIT_PARAMS) if (re.test(p.key)) p.set(d, v);
    TRIG_KEYS.forEach((k, t) => { paramByKey.get(`t${t + 1}.note`).set(d, k - P.FIRST_NOTE + 1); if (TRIG_UP[t + 1]) paramByKey.get(`t${t + 1}.up`).set(d, TRIG_UP[t + 1] - P.FIRST_NOTE + 1); });
    kitStart = { d, sounds, names: sounds.map((s) => s.text) };
  }
  const d = Uint8Array.from(kitStart.d), list = demoKit(n, kitStart.names), at = new Map(list.map((x) => [x.note, x]));
  for (let i = 0; i < PADS; i++) {
    const x = at.get(P.FIRST_NOTE + i) ?? list[(i * 3) % list.length], s = kitStart.sounds[x.sound];
    for (const [k, v] of Object.entries({ group: s.g, drum: s.n, vol: Math.round(x.level * 99), pan: Math.round(3 + 3 * x.pan), mute: x.muteGroup })) padSet(d, i, k, v);
  }
  return setKitName(d, name);
}
const initKit = () => madeKit(0, 'Init');
const initEffect = () => effectOf(initKit());

// ---------------------------------------------------------------- a drum: the program of a pad
const unit = { pad: 0 }; // which pad's drum is edited
const soundAt = (s) => P.SOUND_AT + P.SOUND_BITS * s;
const SND = Object.fromEntries(P.SOUND_ROWS.map((r) => [r.key, r]));
const sndGet = (d, s, key) => getBits(d, soundAt(s) + SND[key].at, SND[key].bits) - (SND[key].spec.zero || 0);
const sndSet = (d, s, key, v) => setBits(d, soundAt(s) + SND[key].at, SND[key].bits, (v + (SND[key].spec.zero || 0)) & (2 ** SND[key].bits - 1));
const drumEdit = (row, v, s) => msg.edit(DRUM, row.op, wire(row.spec, v), unit.pad, s);
const soundParams = (s) => P.SOUND_ROWS.map((row) => {
  const p = { ...rowParam(row, soundAt(s)), key: `s${s + 1}.${row.key}`, section: `s${s + 1}`, send: (v) => drumEdit(row, v, s) };
  if (row.key === 'group') return { ...p, relayout: true, dynamic: (d) => ({ options: listed(row.spec.options, sndGet(d, s, 'group')) }),
    set: (d, v) => { sndSet(d, s, 'group', v); sndSet(d, s, 'sound', Math.min(sndGet(d, s, 'sound'), soundList(v).length - 1)); },
    send: (v, _c, d) => [drumEdit(row, v, s), drumEdit(SND.sound, sndGet(d, s, 'sound'), s)], sendKey: `s${s + 1}.sound` };
  if (row.key === 'sound') return { ...p, min: undefined, max: undefined, options: soundNumbers, dynamic: (d) => ({ options: listed(soundList(sndGet(d, s, 'group')), sndGet(d, s, 'sound')) }) };
  return p;
});
const DRUM_PARAMS = [0, 1, 2, 3].flatMap(soundParams);
/** A drum of one sound, with the OS's own starting values. */
const SOUND_INIT = { vol: 99, pan: 3, freq: 99, overlap: 20, gate: 1 };
function initDrum() {
  const d = new Uint8Array(DRUM_SIZE);
  setDrumName(d, 'Init');
  for (let s = 0; s < P.SOUNDS; s++) initSound(d, s, s === 0);
  sndSet(d, 0, 'sound', 1);
  return d;
}
function initSound(d, s, on) {
  for (const r of P.SOUND_ROWS) sndSet(d, s, r.key, 0);
  for (const [k, v] of Object.entries(SOUND_INIT)) sndSet(d, s, k, v);
  for (const e of ['penv', 'fenv', 'aenv']) for (const [k, v] of Object.entries({ decay: 50, sustain: 99, susdecay: 99, release: 50, level: 99 })) sndSet(d, s, `${e}.${k}`, v);
  sndSet(d, s, 'on', on ? 1 : 0);
  return d;
}

// ---------------------------------------------------------------- the setup: global settings and the four trigger setups
const globalParams = P.GLOBAL_ROWS.map((row) => ({ ...byteParam(row, 0), key: row.key, section: 'midi', send: (v) => msg.edit(row.mode ?? GLOBAL, row.op, v) }));
// The unit takes a trigger value for the setup it is on. The setup goes first when it is not known to be right: after two
// seconds without an edit it may have been changed on the panel; and for a short while more, as a queued edit may be
// replaced by a newer one.
const last = { setup: null, at: -Infinity, since: -Infinity };
function inSetup(n, messages) {
  const now = Date.now();
  if (last.setup !== n || now - last.at > 2000) last.since = now;
  last.setup = n; last.at = now;
  return now - last.since < 400 ? [msg.edit(TRIG, [5, 7], n), ...messages] : messages.length === 1 ? messages[0] : messages;
}
const TRIG_GROUPS = (n) => ({ triggers: `Setup ${n + 1} triggers`, pedals: `Setup ${n + 1} pedals and noise` });
const setupByteAt = (n) => GLOBAL_SIZE + SETUP_BYTES * n;
const setupParams = (n) => P.TRIG_ROWS.map((row) => ({
  ...byteParam(row, setupByteAt(n)), key: `s${n + 1}.${row.key}`, section: `set${n + 1}`, group: TRIG_GROUPS(n)[row.group],
  send: (v, _c, d) => {
    d[P.GLOBAL_ROWS.at(-1).at] = n; // the unit is on this setup now
    const m = [msg.edit(TRIG, row.op, wire(row.spec, v))];
    if (row.listens) { const g = P.TRIG_ROWS.find((r) => r.op[0] === row.listens[0] && r.op[1] === row.listens[1]); m.push(msg.edit(TRIG, g.op, d[setupByteAt(n) + g.at])); }
    return inSetup(n, m);
  },
}));
const SETUP_PARAMS = [...globalParams, ...[0, 1, 2, 3].flatMap(setupParams)];
SETUP_PARAMS.find((p) => p.key === 'setup').send = (v) => { last.setup = v; last.at = last.since = Date.now(); return msg.edit(TRIG, [5, 7], v); };
const initSetup = () => { const t = fromBase64(DATA.FACTORY_TRIGGERS); return joinSetup(Uint8Array.of(0, 12, 13, 91, 93, 1, 1, 0, 16, 0, 17, 0, 1, 1), Uint8Array.from([...t, ...t, ...t, ...t])); };
const TRIG_COLUMNS = ['gain', 'curve', 'threshold', 'retrig', 'xtalk'];
const setupLayout = [
  ...['MIDI', 'Trigger setup', 'Controllers', 'Pedals'].map((group) => ({ group })),
  ...[0, 1, 2, 3].flatMap((n) => [
    { group: TRIG_GROUPS(n).triggers, wide: true, rows: P.TRIG_NAMES.map((label, t) => ({ label, keys: TRIG_COLUMNS.filter((c) => t < 14 || (c !== 'threshold' && c !== 'xtalk')).map((c) => `s${n + 1}.t${t + 1}.${c}`) })) },
    { group: TRIG_GROUPS(n).pedals },
  ]),
];

// ---------------------------------------------------------------- reading and choosing
const read = (api, op, n, answer) => api.request(msg.request(op, n), (raw) => isDump(raw, answer, n), body);
const readKit = async (api, n) => joinKit(await read(api, 0x0f, n, 0x0e), await read(api, 0x07, n, 0x06));
const storeKit = (n, d) => [msg.dump(0x0e, n, kitOf(d)), msg.dump(0x06, n, effectOf(d))];
const readSetup = async (api) => joinSetup(await read(api, 0x0b, null, 0x0a), await read(api, 0x09, null, 0x08));
const setupMessages = (d) => [msg.dump(0x0a, null, d.subarray(0, GLOBAL_SIZE)), msg.dump(0x08, null, d.subarray(GLOBAL_SIZE))];
const choose = (pad, g, n) => [msg.edit(KIT, PAD.group.op, g, pad), msg.edit(KIT, PAD.drum.op, n, pad)];
/** A preset drum can only be read on a pad: the pad takes it for a moment and gets its own drum back, unstored changes too. */
async function readPreset(api, g, n) {
  const pad = unit.pad, kit = await read(api, 0x0f, EDIT, 0x0e), was = await read(api, 0x03, pad, 0x02);
  let d;
  api.send(choose(pad, g, n));
  try { d = await read(api, 0x03, pad, 0x02); } finally {
    api.send(choose(pad, padGet(kit, pad, 'group'), padGet(kit, pad, 'drum')));
    const now = await read(api, 0x03, pad, 0x02);
    if (now.some((x, i) => x !== was[i])) api.send(msg.dump(0x02, pad, was));
  }
  if (drumName(d) !== PRESETS[g][n]) throw new Error(`The DM Pro did not give ${groupText(g)} ${pp3(n)}`);
  return d;
}
const readDrum = (api, b, i) => (b === USER ? read(api, 0x01, i, 0x00) : readPreset(api, b, i));

// ---------------------------------------------------------------- demo mode: a unit answering as its OS does
function simulate() {
  const made = DEMO_KIT_NAMES.map((t, n) => madeKit(n, t)), kits = made.map(kitOf), fx = made.map(effectOf);
  const drums = Array.from({ length: 12 }, (_, n) => { // of our own: one or two sounds of a group
    const d = setDrumName(initDrum(), `Demo ${n + 1}`), g = n % 12;
    sndSet(d, 0, 'group', g); sndSet(d, 0, 'sound', 1 + ((n * 5) % (soundList(g).length - 1))); sndSet(d, 0, 'aenv.decay', 30 + 5 * n);
    if (n % 3 === 2) { initSound(d, 1, true); sndSet(d, 1, 'group', g); sndSet(d, 1, 'sound', 2 + n); sndSet(d, 1, 'vol', 60); }
    return d;
  });
  const st = {
    drums: Array.from({ length: DRUMS }, (_, n) => Uint8Array.from(drums[n % drums.length])), kits: Array.from({ length: KITS }, (_, n) => Uint8Array.from(kits[n % kits.length])), effects: Array.from({ length: KITS }, (_, n) => Uint8Array.from(fx[n % fx.length])),
    kit: Uint8Array.from(kits[0]), fx: Uint8Array.from(fx[0]), pads: [], global: initSetup().slice(0, GLOBAL_SIZE), triggers: initSetup().slice(GLOBAL_SIZE),
  };
  const drumOf = (g, n) => (g === USER ? Uint8Array.from(st.drums[n]) : setDrumName(Uint8Array.from(drums[(g * 7 + n) % drums.length]), PRESETS[g]?.[n] ?? ''));
  const loadPad = (i) => { st.pads[i] = drumOf(padGet(st.kit, i, 'group'), padGet(st.kit, i, 'drum')); };
  const loadPads = () => { for (let i = 0; i < PADS; i++) loadPad(i); };
  loadPads();
  /** The unit's own edit of one parameter: rows are found by their address, not through the editor's parameters. */
  function editOne(mode, f, s, p, pad, v) {
    const same = (r) => r.op[0] === f && r.op[1] === p;
    const limit = (r) => { const z = r.spec.unit25 || r.spec.raw ? 0 : r.spec.zero || 0; const { spec } = r; const lo = spec.options ? 0 : spec.unit25 ? -96 : spec.raw ? spec.min + spec.zero : spec.min, hi = spec.options ? spec.options.at(-1)[0] : spec.unit25 ? 96 : spec.raw ? spec.max + spec.zero : spec.max; return Math.max(lo, Math.min(hi, v)) + (spec.unit25 ? 96 : z); };
    const put = (d, base, r) => { if (r) setBits(d, base + r.at, r.bits, limit(r)); };
    if (mode === KIT) {
      if (f === 4) { setBits(st.kit, P.KIT_NAME_AT + 7 * p, 7, Math.max(0, Math.min(95, v))); return; }
      if (f === 0 && p === 0) { padSet(st.kit, pad, 'group', v >= 0 && v <= USER ? v : 0); loadPad(pad); return; } // no card in the slot
      put(st.kit, padAt(pad), P.PAD_ROWS.find(same));
      if (f === 0) loadPad(pad);
    } else if (mode === DRUM) {
      const d = st.pads[pad];
      if (f === 10) { setBits(d, 7 * p, 7, Math.max(0, Math.min(95, v))); return; }
      if (f === 0 && p === 1) { const g = Math.max(0, Math.min(12, v)); sndSet(d, s, 'group', g); sndSet(d, s, 'sound', Math.min(sndGet(d, s, 'sound'), soundList(g).length - 1)); return; }
      if (f === 0 && p === 2) { sndSet(d, s, 'sound', Math.max(0, Math.min(soundList(sndGet(d, s, 'group')).length - 1, v))); return; }
      put(d, soundAt(s), P.SOUND_ROWS.find(same));
    } else if (mode === FX) {
      const full = joinKit(st.kit, st.fx), at = (k) => P.fxBits.get(k), hit = (r) => r.op(full)[0] === f && r.op(full)[1] === p && (!r.when || r.when(full));
      const pair = P.FX_ROWS.find((r) => r.pair && r.op(full)[0] === f && (p === r.op(full)[1] || p === r.op(full)[1] + 1));
      if (pair) { const b = at(pair.pair[p - pair.op(full)[1]]), top = p === pair.op(full)[1] ? Math.floor(pair.spec.max / 10) : 9; setBits(st.fx, b.at - P.FX_AT, b.bits, Math.max(0, Math.min(top, v))); return; }
      const r = P.FX_ROWS.find((x) => !x.pair && hit(x));
      if (!r) return;
      put(st.fx, -P.FX_AT, r);
      if (r.key === 'pitch.type' && v >= 4) { const sp = at('pitch.speed'); setBits(st.fx, sp.at - P.FX_AT, 7, Math.min(60, getBits(st.fx, sp.at - P.FX_AT, 7))); }
    } else if (mode === TRIG && p === (f === 15 + 5 ? 6 : f === 17 || f === 18 ? 8 : 7)) st.global[7] = Math.max(0, Math.min(3, v)); // the setup in use has a page on every trigger
    else if (mode === TRIG) {
      const k = P.KIT_ROWS.find(same), r = P.TRIG_ROWS.find(same);
      if (k) put(st.kit, 0, k);
      else if (r) st.triggers[SETUP_BYTES * st.global[7] + r.at] = limit(r) & 0xff;
    } else { const r = P.GLOBAL_ROWS.find((x) => !x.mode && same(x)); if (r) st.global[r.at] = limit(r); }
  }
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[2] === 0x7f && b[3] === 0x06 && b[4] === 0x01) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, 0, 0, 0x0e, 0x19, 0, 0, 0, 0x30, 0x31, 0x30, 0x30, 0xf7]];
      if ((b[0] & 0xf0) === 0xc0) {
        if (st.global[5] && (b[0] & 15) === st.global[0] && b[1] < KITS) { st.kit = Uint8Array.from(st.kits[b[1]]); st.fx = Uint8Array.from(st.effects[b[1]]); loadPads(); }
        return [];
      }
      if (!isUnit(b)) return null;
      const op = b[5], n = b[6];
      if (isAnyDump(b)) {
        const d = body(b);
        if (op === 0x00 && n < DRUMS) st.drums[n] = d;
        else if (op === 0x02 && n < PADS) st.pads[n] = d;
        else if (op === 0x06 && n <= EDIT) { if (n === EDIT) st.fx = d; else st.effects[n] = d; } else if (op === 0x0e && n < KITS) st.kits[n] = d;
        else if (op === 0x0e && n === EDIT) { st.kit = d; loadPads(); } else if (op === 0x0a) st.global = d;
        else if (op === 0x08) st.triggers = d;
        return [];
      }
      if (op === 0x01 && n < DRUMS) return [msg.dump(0x00, n, st.drums[n])];
      if (op === 0x03 && n < PADS) return [msg.dump(0x02, n, st.pads[n])];
      if (op === 0x07 && n <= EDIT) return [msg.dump(0x06, n, n === EDIT ? st.fx : st.effects[n])];
      if (op === 0x0f && n <= EDIT) return [msg.dump(0x0e, n, n === EDIT ? st.kit : st.kits[n])];
      if (op === 0x0b) return [msg.dump(0x0a, null, st.global)];
      if (op === 0x09) return [msg.dump(0x08, null, st.triggers)];
      if (op === 0x0c) return [...st.drums.map((x, i) => msg.dump(0x00, i, x)), ...st.effects.map((x, i) => msg.dump(0x06, i, x)), ...st.kits.map((x, i) => msg.dump(0x0e, i, x)), msg.dump(0x0a, null, st.global), msg.dump(0x08, null, st.triggers)];
      if (op === 0x10 && b.length === 11) { const v = ((b[8] & 1) << 7) | b[9]; editOne(b[6] >> 4, (b[6] & 15) | ((b[7] >> 6) << 4), (b[7] >> 4) & 3, b[7] & 15, b[8] >> 1, v > 127 ? v - 256 : v); }
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
function describe(raw) {
  if (!isUnit(raw)) return null;
  const op = raw[5], n = raw[6], who = 'DM Pro ';
  if (isAnyDump(raw)) {
    if (op === 0x00) return `${who}user drum ${pp3(n)} "${drumName(body(raw))}"`;
    if (op === 0x02) return `${who}drum "${drumName(body(raw))}" on ${P.noteText(P.FIRST_NOTE + n)} (edit buffer)`;
    if (op === 0x06) return `${who}effect ${n === EDIT ? '(edit buffer)' : `of kit ${pp2(n)}`}`;
    if (op === 0x0e) return `${who}kit ${n === EDIT ? 'in the edit buffer' : pp2(n)} "${kitName(body(raw))}"`;
    return `${who}${op === 0x0a ? 'global settings' : 'trigger setups'}`;
  }
  const REQ = { 0x01: `user drum ${pp3(n)}`, 0x03: `drum on ${P.noteText(P.FIRST_NOTE + (n & 63))}`, 0x07: `effect ${n === EDIT ? 'in the edit buffer' : `of kit ${pp2(n)}`}`, 0x09: 'trigger setups', 0x0b: 'global settings', 0x0c: 'everything', 0x0f: `kit ${n === EDIT ? 'in the edit buffer' : pp2(n)}` };
  if (REQ[op]) return `${who}request: ${REQ[op]}`;
  if (op === 0x10 && raw.length === 11) return `${who}${['global', 'kit', 'drum', 'effect', 'trigger'][n >> 4] ?? '?'} parameter ${(n & 15) | ((raw[7] >> 6) << 4)}.${raw[7] & 15} = ${((((raw[8] & 1) << 7) | raw[9]) << 24) >> 24}`;
  if (op >= 0x11 && op <= 0x15) return `${who}flash card message`;
  if (op === 0x18) return `${who}panel goes to note ${P.noteText(n)}`;
  return `${who}message ${op.toString(16)}`;
}
function libraryItems(msgs) {
  const out = [], fx = new Map(), used = new Set();
  msgs.forEach((raw, i) => { if (isDump(raw, 0x06)) fx.set(raw[6], i); });
  const glob = msgs.findIndex((x) => isDump(x, 0x0a)), trig = msgs.findIndex((x) => isDump(x, 0x08));
  msgs.forEach((raw, i) => {
    const n = raw[6];
    if (isDump(raw, 0x00) || isDump(raw, 0x02)) { const data = body(raw), user = raw[5] === 0; out.push({ key: user ? `d${n}` : `e${i}`, label: user ? `User drum ${pp3(n)}` : `Drum on ${P.noteText(P.FIRST_NOTE + n)} (edit buffer)`, name: drumName(data), object: 'drum', data, msgs: [raw] }); } else if (isDump(raw, 0x0e)) {
      const f = fx.get(n), data = joinKit(body(raw), f === undefined ? initEffect() : body(msgs[f]));
      if (f !== undefined) used.add(f);
      out.push({ key: n === EDIT ? `k${i}` : `k${n}`, label: n === EDIT ? 'Kit (edit buffer)' : `Kit ${pp2(n)}`, name: kitName(data), object: 'kit', data, msgs: f === undefined ? [raw] : [raw, msgs[f]] });
    } else if (i === glob || i === trig) {
      if (glob >= 0 && trig >= 0) { if (i === Math.min(glob, trig)) out.push({ key: `s${i}`, label: 'Setup', name: '', object: 'setup', data: joinSetup(body(msgs[glob]), body(msgs[trig])), msgs: [msgs[glob], msgs[trig]] }); } else out.push({ key: `s${i}`, label: i === glob ? 'Global settings' : 'Trigger setups', name: '', object: null, msgs: [raw] });
    } else if (!isDump(raw, 0x06)) out.push({ key: `o${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
  });
  msgs.forEach((raw, i) => { if (isDump(raw, 0x06) && !used.has(i)) out.push({ key: `f${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }); });
  return out;
}
const T = dmproTranslator({ PRESETS, KIT_DATA, padGet, padSet, sndGet, sndSet, kitName, setKitName, drumName, setDrumName, drumText, initKit, initDrum, initSound, soundLists });

const nameKeys = (mode, f, d, at, n) => Array.from({ length: n }, (_, i) => msg.edit(mode, [f, i], getBits(d, at + 7 * i, 7), mode === DRUM ? unit.pad : 0));
const step = (label, op, n, answer, entry, seconds) => ({ label, bytes: () => msg.request(op, n), accept: (raw) => isDump(raw, answer, n), expect: 1, timeout: 3000, retry: 1, entry, group: entry, seconds });
const NAME_HELP = (n) => `${n} characters: letters, digits, spaces and signs`;

const def = {
  coverage: 'Edits the DM Pro\'s kits, drums, trigger setups and MIDI settings. Sounds show by number: their names are in the unit\'s sound memory. Not covered: drums, sounds and sequences on cards. Checked with its own OS 2.00 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x19 },
  deviceId: false,
  minGap: 20,
  describe,
  recognise: isAnyDump,
  isOwn: isUnit,
  isRequest: (raw) => isUnit(raw) && [0x01, 0x03, 0x07, 0x09, 0x0b, 0x0c, 0x0f].includes(raw[5]) && raw.length <= 8,
  simulate,
  libraryItems,
  objects: [
    {
      key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: KIT_DATA, autoLoad: true, namesFrom: ['drum'],
      init: initKit,
      fetch: (api) => readKit(api, EDIT),
      params: KIT_PARAMS, cols: 3,
      sections: [{ key: 'pads', label: 'Drums' }, { key: 'triggers', label: 'Triggers' }, { key: 'fx', label: 'Effects' }],
      layout: [{ group: 'Drums' }, { group: 'Triggers', wide: true, rows: trigRows }, { group: 'AUX pedal' }, ...['Reverb', 'Overdrive', 'Delay', 'Pitch', 'Equalizer'].map((group) => ({ group }))],
      kit: kitGrid,
      multi: {
        page: 'MIDI channels', label: 'Drums', count: PADS,
        section: (i) => `pad${i + 1}`, partLabel: (i) => P.noteText(P.FIRST_NOTE + i),
        channels: PAD.chan.spec.options,
        note: 'Every drum answers one note. BASIC: on the unit\'s basic channel (Setup page); 01-16: on a channel of its own, where program changes select the drum.',
        columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Drum', params: ['Group', 'Drum'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'MIDI in', params: ['MIDI in'] }, { label: 'MIDI out', params: ['MIDI out'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }],
      },
      name: kitName, setName: (d, n) => { setKitName(d, n); },
      nameField: { length: P.KIT_NAME, chars: NAME_CHARS, help: NAME_HELP('Ten'), get: kitName, set: setKitName, send: (d) => nameKeys(KIT, 4, d, P.KIT_NAME_AT, P.KIT_NAME) },
      category: () => 'drums',
      patchKinds: ['rhythm'],
      toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
      note: 'Changes go to the edit buffer. Store keeps the kit with its effect. A kit holds the numbers of its drums: store a changed drum on the Drum page too. The unit does not send changes made on its panel: read again after them.',
      sendAll: { label: 'Send to edit buffer', title: 'Sends the kit and its effect to the DM Pro; it is not stored. Its 64 drums are loaded anew', build: (d) => storeKit(EDIT, d) },
      toSyx: (d) => storeKit(EDIT, d).flat(),
      fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'kit')?.data ?? null,
      slots: {
        label: 'Kits', banks: [[0, 'User']], count: KITS, slotLabel: (_b, i) => pp2(i),
        note: 'Play loads the kit into the edit buffer: changes there that are not stored are lost.',
        writable: () => true,
        name: kitName,
        namesOnOpen: true,
        fetchName: async (api, _b, i) => kitName(await read(api, 0x0f, i, 0x0e)),
        fetch: (api, _b, i) => readKit(api, i),
        store: (_b, i, _ctx, d) => storeKit(i, d),
        play: async (api, _b, i) => { const d = await readKit(api, i); api.send(storeKit(EDIT, d)); api.g?.setObjectData?.('kit', d); },
      },
    },
    {
      key: 'drum', page: 'Drum', icon: '◆', label: 'Drum', size: DRUM_SIZE, autoLoad: true, namesFrom: ['drum', 'kit'],
      init: initDrum,
      fetch: async (api) => { const pad = unit.pad, d = await read(api, 0x03, pad, 0x02); api.send?.(show(pad)); return d; },
      params: DRUM_PARAMS, cols: 3,
      sections: [1, 2, 3, 4].map((s) => ({ key: `s${s}`, label: `Sound ${s}` })),
      layout: ['Sound', 'Pitch', 'Filter', 'Amp', 'Modulation', 'Pitch envelope', 'Filter envelope', 'Amp envelope'].map((group) => ({ group })),
      target: {
        label: 'Note', title: 'Which drum of the kit on the unit is edited',
        options: (ctx) => { const k = ctx?.loaded?.has?.('kit') ? ctx.data?.kit : null; return Array.from({ length: PADS }, (_, i) => [i, `${P.noteText(P.FIRST_NOTE + i)}${k ? `  ${drumText(padGet(k, i, 'group'), padGet(k, i, 'drum'), ctx)}` : ''}`]); },
        value: () => unit.pad, set: (v) => { unit.pad = Number(v) || 0; },
      },
      name: drumName, setName: (d, n) => { setDrumName(d, n); },
      nameField: { length: P.DRUM_NAME, chars: NAME_CHARS, help: NAME_HELP('Eight'), get: drumName, set: setDrumName, send: (d) => nameKeys(DRUM, 10, d, 0, P.DRUM_NAME) },
      category: T.drumCategory,
      patchKinds: ['program'],
      toCommon: T.drumToCommon, fromCommon: T.drumFromCommon,
      note: 'Changes go to the edit buffer of the selected note, and the unit\'s panel goes to that note too (not in the manual). Store keeps the drum in the User group; to use it, select USR and its number on the Kit page. A User drum plays in every kit that has its number.',
      sendAll: { label: 'Send to edit buffer', title: 'Sends the drum to the selected note; it is not stored', build: (d) => msg.dump(0x02, unit.pad, d) },
      toSyx: (d) => msg.dump(0x02, 0, d),
      fromSyx: (msgs) => { const m = msgs.find((x) => isDump(x, 0x00) || isDump(x, 0x02)); return m ? body(m) : null; },
      slots: {
        label: 'Drums', banks: [[USER, 'User'], ...P.DRUM_GROUPS.slice(0, USER).map(([t, w], g) => [g, `${t} ${w}`])], count: DRUMS, slotLabel: (_b, i) => pp3(i),
        names: (b) => PRESETS[b] ?? null,
        note: 'Play puts the drum on the selected note of the kit. Edit reads it there too and puts the note\'s own drum back.',
        writable: (b) => b === USER,
        name: drumName,
        namesOnOpen: true,
        fetchName: async (api, _b, i) => drumName(await read(api, 0x01, i, 0x00)),
        fetch: readDrum,
        store: (_b, i, _ctx, d) => msg.dump(0x00, i, d),
        play: async (api, b, i) => {
          const pad = unit.pad;
          api.send(choose(pad, b, i));
          const d = await read(api, 0x03, pad, 0x02), g = api.g;
          g?.setObjectData?.('drum', d);
          if (g?.loadedKeys?.has?.('kit') && g.objectData?.kit?.length === KIT_DATA) { const k = Uint8Array.from(g.objectData.kit); padSet(k, pad, 'group', b); padSet(k, pad, 'drum', i); g.setObjectData('kit', k); }
        },
      },
    },
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, autoLoad: true, mainlib: false,
      init: initSetup,
      fetch: readSetup,
      params: SETUP_PARAMS, cols: 3,
      sections: [{ key: 'midi', label: 'MIDI and pedals' }, ...[1, 2, 3, 4].map((n) => ({ key: `set${n}`, label: `Trigger setup ${n}` }))],
      layout: setupLayout,
      note: 'Changing a value of a trigger setup puts the unit on that setup. Crosstalk works only while Noise suppression is OFF. Which note a trigger plays is in the kit (Kit page, Triggers).',
      toSyx: (d) => setupMessages(d).flat(),
      fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'setup')?.data ?? null,
      actions: [{
        label: 'Send all to the unit', title: 'Replaces the MIDI and pedal settings and all four trigger setups on the unit',
        run: async (api) => { await readSetup(api); last.setup = null; api.send(setupMessages(Uint8Array.from(api.data))); }, // nothing is sent when the unit does not answer
      }],
    },
  ],
  requests: [
    { label: 'Kit (edit buffer)', bytes: () => msg.request(0x0f, EDIT) }, { label: 'Effect (edit buffer)', bytes: () => msg.request(0x07, EDIT) },
    { label: 'Drum on 33 A0 (edit buffer)', bytes: () => msg.request(0x03, 0) }, { label: 'Trigger setups', bytes: () => msg.request(0x09) },
    { label: 'Global settings', bytes: () => msg.request(0x0b) }, { label: 'Everything', bytes: () => msg.request(0x0c) },
  ],
  fullDump: [
    ...Array.from({ length: DRUMS }, (_, n) => step(`User drum ${pp3(n)}`, 0x01, n, 0x00, 'User drums', 0.1)),
    ...Array.from({ length: KITS }, (_, n) => [step(`Kit ${pp2(n)}`, 0x0f, n, 0x0e, 'User kits', 0.25), step(`Effect ${pp2(n)}`, 0x07, n, 0x06, 'User kits', 0.05)]).flat(),
    { label: 'Global settings', bytes: () => msg.request(0x0b), accept: (raw) => isDump(raw, 0x0a), expect: 1, timeout: 3000, retry: 1, entry: 'Setup', seconds: 0.05 },
    { label: 'Trigger setups', bytes: () => msg.request(0x09), accept: (raw) => isDump(raw, 0x08), expect: 1, timeout: 3000, retry: 1, entry: 'Setup', seconds: 0.15 },
  ],
  midiNotes: [
    'Notes 33 (A0) to 96 (C6), one for each drum of the kit, on the basic channel or the drum\'s own.',
    'Program change 0-63 on the basic channel loads a kit (Receive program change ON).',
    'A drum with its own channel: bank select CC 0 (0-11 the preset groups AKk to Chr, 12 User), then program change 0-127, selects the drum.',
    'CC 1, 7, 64 and the pitch wheel; controllers A-D and the two pedals by the numbers on the Setup page.',
  ],
};
export default def;
export const _test = { msg, body, isDump, KIT_PARAMS, DRUM_PARAMS, SETUP_PARAMS, PRESETS, soundLists, padGet, padSet, sndGet, sndSet, kitName, drumName, joinKit, joinSetup, initDrum, initKit, initSetup, simulate, libraryItems, unit, last, translator: T };
