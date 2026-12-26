// ART SGE Mach II (guitar multi-effect, 1990): editor from its firmware 1.24 (docs/devices/art-sge-mach2.md; the presets,
// messages and settings are in art-sge-mach2-format.js, the unit's own texts in art-sge-mach2-fw.js).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { needsUnit, unitPresets, withUnitPresets } from './unit-presets.js';
import { varied } from './neutral-values.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';
import { TYPES, CONFIGS, UTIL, CTRL, FACTORY_TITLES } from './art-sge-mach2-fw.js';
import * as F from './art-sge-mach2-format.js';

const { E, S, SYS, SIZE, N_PRESETS, N_FACTORY, ANALOG, msg, isMach, idOf, inUse, cfgOf, paramList, offsetOf, prepare } = F;
const ID = 'art-sge-mach2', WHO = 'SGE Mach II', MARK = 'art-sge';
const opt = (texts, from = 0) => texts.map((s, v) => [v + from, s]);
const YES = [[0, 'No'], [1, 'Yes']];
const bit = (d, o, k) => (d[o] >> k) & 1;
const setBit = (d, o, k, v) => { d[o] = v ? d[o] | (1 << k) : d[o] & ~(1 << k); };
export const CONFIG_NAMES = CONFIGS.map((c) => c.map((t) => TYPES[t].name).join(' > '));

// ---------------------------------------------------------------- effects in and out of a preset
/** ADD EFFECT: the effect comes in at the unit's defaults. */
function addEffect(d, t) { TYPES[t].params.forEach((p, i) => { d[offsetOf(cfgOf(d), t, i)] = p.def; }); }
function setInUse(d, t, on) {
  if (inUse(d, t) === !!on) return;
  if (t >= 22) setBit(d, E.analog, t - 22, on); else setBit(d, E.present, CONFIGS[cfgOf(d)].indexOf(t), on);
  if (on) { addEffect(d, t); return; }
  const list = paramList(cfgOf(d)); // DELETE EFFECT: the assignments on its parameters go too
  for (let k = 0; k < 8; k++) if (bit(d, E.pmUsed, k) && list[d[E.pm + 6 * k + 2] - 1]?.t === t) { setBit(d, E.pmUsed, k, 0); d.set(F.PM_EMPTY, E.pm + 6 * k); }
}
/** Another configuration: the effects both have keep their values and stay in or out, new ones come in; an assignment
 *  follows its parameter or goes with it. */
export function setConfig(d, cfg) {
  const old = cfgOf(d), was = Uint8Array.from(d), before = paramList(old), after = paramList(cfg);
  if (cfg === old) return;
  d[E.config] = cfg; d[E.present] = 0;
  CONFIGS[cfg].forEach((t, k) => {
    const j = CONFIGS[old].indexOf(t);
    if (j < 0) { setBit(d, E.present, k, 1); addEffect(d, t); return; }
    setBit(d, E.present, k, (was[E.present] >> j) & 1);
    TYPES[t].params.forEach((_, i) => { d[offsetOf(cfg, t, i)] = was[offsetOf(old, t, i)]; });
  });
  for (let k = 0; k < 8; k++) {
    if (!bit(d, E.pmUsed, k)) continue;
    const o = E.pm + 6 * k, p = before[was[o + 2] - 1], q = p && after.find((x) => x.t === p.t && x.i === p.i);
    if (q) d[o + 2] = q.n; else if (p) { setBit(d, E.pmUsed, k, 0); d.set(F.PM_EMPTY, o); }
  }
}

// ---------------------------------------------------------------- parameters: preset
const sendEdit = (_v, ctx, data) => msg.edit(prepare(data), ctx);
const live = { send: sendEdit, sendKey: 'edit' };
const hiddenUnless = (f) => (d) => (f(d) ? {} : { hidden: true });
const UNIT_NAMES = { 'POSN': 'POSN (before or after)' };
const HELP = {
  '22.0': 'PRE: before the compressor and the distortion. POST: after them.', '23.0': 'PRE: before the compressor and the distortion. POST: after them.',
  ...Object.fromEntries([19, 20, 21].map((t) => [`${t}.0`, 'What the sampler does now, on the display of the unit: REC-RDY, RECRDNG, IDLE or PLAY. A preset always starts at REC-RDY.'])),
};
const effectParams = (t) => TYPES[t].params.map((P, i) => ({
  key: `t${t}p${i}`, group: TYPES[t].name, label: UNIT_NAMES[P.name] ?? P.name, options: opt(F.textsOf(t, i), P.min), ...live,
  help: `${TYPES[t].abbr}:${P.name}, ${F.valueText(t, i, P.min)} to ${F.valueText(t, i, P.max)}, at first ${F.valueText(t, i, P.def)}.${HELP[`${t}.${i}`] ? ` ${HELP[`${t}.${i}`]}` : ''}`,
  dynamic: hiddenUnless((d) => inUse(d, t)),
  ...(F.isState(t, i) ? { readOnly: true } : {}),
  ...(t >= 22 ? { offset: offsetOf(0, t, i) } : {
    offset: E.fx, size: E.title - E.fx, min: P.min, max: P.max,
    get: (d) => { const o = offsetOf(cfgOf(d), t, i); return o < 0 ? P.def : d[o]; },
    set: (d, v) => { const o = offsetOf(cfgOf(d), t, i); if (o >= 0) d[o] = Math.max(P.min, Math.min(P.max, v)); },
  }),
}));
const paramName = (p) => `${TYPES[p.t].abbr}:${TYPES[p.t].params[p.i].name}`;
function pmParams(k) {
  const o = E.pm + 6 * k, group = `PERFORMANCE MIDI #${k + 1}`, on = (d) => bit(d, E.pmUsed, k);
  return [
    { key: `pm${k}`, group, label: 'In use', offset: E.pmUsed, bits: 1, shift: k, options: YES, relayout: true, ...live,
      help: 'The unit\'s MIDI CONTRL effect: a controller moves one parameter of this preset. A new one takes the first parameter in use.',
      set: (d, v) => {
        if (!!v === !!on(d)) return;
        setBit(d, E.pmUsed, k, v); d.set(F.PM_EMPTY, o);
        if (v) d[o + 2] = paramList(cfgOf(d)).find((p) => inUse(d, p.t))?.n ?? 0;
      } },
    { key: `pm${k}p`, group, label: 'Is controlling', offset: o + 2, min: 0, max: 31, relayout: true, ...live, help: 'The parameter that the controller moves. Only parameters of effects in the preset can be chosen.',
      dynamic: (d) => (on(d) ? { options: [[0, 'None (MIDI data monitor)'], ...paramList(cfgOf(d)).filter((p) => inUse(d, p.t) || p.n === d[o + 2]).map((p) => [p.n, `${p.n}: ${paramName(p)}`])] } : { hidden: true }) },
    { key: `pm${k}c`, group, label: 'Controller', offset: o, options: opt(CTRL), ...live, help: 'MC 0-120: the number of a MIDI controller. The others: note, pressure and pitch bend.', dynamic: hiddenUnless(on) },
    { key: `pm${k}s`, group, label: 'Scale', offset: o + 1, bias: 128, min: -127, max: 127, input: 'number', ...live,
      help: 'How far the controller moves the parameter from its value in the preset, up and down. A negative number turns the direction round. 0: it does not move.', dynamic: hiddenUnless((d) => on(d) && d[o + 2]) },
  ];
}
const presetParams = [
  { key: 'config', group: 'Chain', label: 'Digital effects', offset: E.config, options: opt(CONFIG_NAMES).map(([v, s]) => [v, `${v}: ${s}`]), relayout: true, ...live,
    help: 'The chain of digital effects this preset can hold. Effects that both chains have keep their values.', set: (d, v) => setConfig(d, v) },
  ...ANALOG.map((t, k) => ({ key: `an${k}`, group: 'Chain', label: `${TYPES[t].name} in the preset`, offset: E.analog, bits: 1, shift: k, options: YES, relayout: true, ...live,
    help: `ADD / DELETE EFFECT ${TYPES[t].name} (analog). Deleting it removes the MIDI assignments on its parameters.`, set: (d, v) => setInUse(d, t, v) })),
  ...[0, 1, 2, 3].map((k) => ({ key: `use${k}`, group: 'Chain', label: `Digital effect ${k + 1} in the preset`, offset: E.present, bits: 1, shift: k, options: YES, relayout: true, ...live,
    help: 'ADD / DELETE EFFECT. Deleting it removes the MIDI assignments on its parameters.',
    dynamic: (d) => { const t = CONFIGS[cfgOf(d)][k]; return t === undefined ? { hidden: true } : { label: `${TYPES[t].name} in the preset` }; },
    set: (d, v) => { const t = CONFIGS[cfgOf(d)][k]; if (t !== undefined) setInUse(d, t, v); } })),
  { key: 'dry', group: 'Chain', label: 'DRY/MIX ASSIGN', offset: E.dry, options: opt(UTIL.dryMix), ...live, help: 'Where the dry signal of the mix comes from: the input, or after the analog effects.' },
  { key: 'order', group: 'Chain', label: 'Signal order', offset: 0, size: SIZE, readOnly: true, noSend: true, get: () => 0, set: () => {}, format: () => '', dynamic: (d) => { const s = F.orderText(d); return { format: () => s }; },
    help: 'The effects in the preset in the order the signal runs through them.' },
  ...[...ANALOG, ...TYPES.keys()].filter((t, i, a) => a.indexOf(t) === i).flatMap(effectParams),
  ...Array.from({ length: 8 }, (_, k) => pmParams(k)).flat(),
  ...Array.from({ length: F.TITLE_LEN }, (_, i) => ({ key: `title${i}`, group: 'Chain', label: `Title ${i + 1}`, offset: E.title + i, min: 0x20, max: 0x7e, kind: 'char', hidden: true })),
];
const CARDS = [...ANALOG, 0, 5, 6, 13, 14, 15, 16, 17, 18, 19, 20, 21, 3, 1, 2, 7, 8, 9, 10, 11, 12, 4].map((t) => ({ group: TYPES[t].name }));
const LAYOUT = [{ group: 'Chain' }, ...CARDS, ...Array.from({ length: 8 }, (_, k) => ({ group: `PERFORMANCE MIDI #${k + 1}` }))];

// ---------------------------------------------------------------- parameters: settings
const setting = (key, group, label, s, options, help, more = {}) => ({ key, section: 'settings', group, label, offset: s, options, help, send: (v, ctx) => msg.setting(s, v, ctx), sendKey: `set${s}`, ...more });
const mapParams = Array.from({ length: 128 }, (_, c) => ({
  key: `map${c}`, section: 'map', group: 'MIDI PROGRAM TABLE', label: `MIDI PROG ${c}`, offset: SYS.map + c, options: Array.from({ length: N_PRESETS }, (_, n) => [n, `PRESET ${n + 1}`]),
  help: `The preset that program change ${c} recalls.`, send: (v, ctx) => msg.mapEntry(c, v, ctx), sendKey: `map${c}`,
}));
const systemParams = [
  setting('bypass', 'BYPASS', 'BYPASS', S.bypass, [[0, 'Active'], [1, 'Bypass']], 'The BYPASS key.'),
  setting('extSwitch', 'UTILITY', 'EXT SW MODE', S.extSwitch, opt(UTIL.extSwitch), 'What the external switch does. INCR PROGS n: each press goes to the next preset, n presets round.'),
  setting('lcdAngle', 'UTILITY', 'LCD VIEW ANGLE', S.lcdAngle, opt(UTIL.lcdAngle), 'The contrast of the display.'),
  setting('lock', 'UTILITY', `PRESET 1..${N_FACTORY}`, S.lock, opt(UTIL.lock), `LOCKED: the panel cannot store over presets 1-${N_FACTORY}. A store over MIDI does it all the same.`),
  setting('channel', 'MIDI', 'MIDI CHANNEL', S.channel, opt(UTIL.channel), 'The channel for everything, this editor\'s messages too. After a change, set the editor to the same channel.'),
  setting('omni', 'MIDI', 'OMNI MODE', S.omni, opt(UTIL.omni), 'ON: program changes and controllers of every channel. The editor\'s messages still need the right channel.'),
  setting('pm', 'MIDI', 'MIDI ENABLE PM', S.pm, opt(UTIL.pm), 'PERFORMANCE MIDI: controllers move the parameters that a preset assigns to them.'),
  setting('prog', 'MIDI', 'MIDI ENABLE PROG', S.prog, opt(UTIL.prog), 'ON: a program change recalls the preset that the program table gives.'),
  setting('merge', 'MIDI', 'MERGER', S.merge, opt(UTIL.merge), 'ON: the unit sends everything it receives on to MIDI OUT, the editor\'s messages too.'),
  setting('mptPage', 'MIDI', 'MIDI PROG (table page)', S.mptPage, null, 'The program number that the program table page shows.', { min: 0, max: 127, input: 'number' }),
  { key: 'same', section: 'settings', group: 'Status', label: 'Preset as stored', offset: S.same, options: [[0, 'No, edited'], [1, 'Yes']], readOnly: true, help: 'No: the preset that plays was changed and not stored. The display shows a "not equal" sign.' },
  { key: 'current', section: 'settings', group: 'Status', label: 'Preset shown', offset: SYS.current, min: 0, max: 199, readOnly: true, format: (v) => String(v + 1), help: 'The preset number on the display.' },
  { key: 'stored', section: 'settings', group: 'Status', label: 'Last store fitted', offset: SYS.status, bits: 1, options: [[0, 'No, memory full'], [1, 'Yes']], readOnly: true, help: 'No: the last preset did not fit in the memory (5666 bytes; a preset takes 19 to 74).' },
  { key: 'version', section: 'settings', group: 'Status', label: 'Software', offset: SYS.version, size: 2, readOnly: true, get: (d) => (d[SYS.version + 1] << 8) | d[SYS.version], format: (v) => `${v >> 8}.${String(v & 255).padStart(2, '0')}`, help: 'The software version that the unit reports.' },
  ...mapParams,
];

// ---------------------------------------------------------------- reading
const ask = (api, bytes, id, decode, more = () => true) => api.request(bytes, (r) => isMach(r) && idOf(r) === id && more(r), decode);
const readEdit = (api) => api.request(msg.getEdit(api.ctx), F.isEdit, F.editFrom);
const factory = unitPresets({
  id: ID, unit: WHO, what: 'factory presets', count: N_FACTORY, size: SIZE,
  // 09 n 40h recalls it into the edit buffer; the edit buffer is put back (once, when all are read)
  read: async (api, n, state) => {
    const was = state?.edit ?? await readEdit(api); if (state) state.edit = was;
    try {
      await api.send(msg.recallFactory(n, api.ctx));
      const d = prepare(await readEdit(api));
      if (F.titleOf(d) !== FACTORY_TITLES[n]) throw new Error(`The ${WHO} did not recall this preset. Try again.`);
      return d;
    } finally { if (!state) await api.send(msg.edit(prepare(was), api.ctx)); }
  },
});
export { factory };
async function readAllFactory(api, onProgress) {
  needsUnit(api, WHO, 'its factory presets');
  const state = {};
  try { return await factory.all(api, onProgress, state); } finally { if (state.edit) await api.send(msg.edit(prepare(state.edit), api.ctx)); }
}
const readRom = (api, n) => (n < N_FACTORY ? factory.fetch(api, n) : Promise.resolve(F.emptyEdit()));
const keptRom = (n) => (n < N_FACTORY ? factory.get(n) : F.emptyEdit());
const romTitle = (n) => (n < N_FACTORY ? FACTORY_TITLES[n].trim() : '');
async function readPreset(api, n) {
  const e = await ask(api, msg.getPreset(n, api.ctx), 6, F.presetFrom, (r) => F.num(r, 5) === n);
  return e.rom ? readRom(api, n) : F.unpack(e.packed);
}
const readAll = (api) => ask(api, msg.getAll(api.ctx), 0x0b, F.presetsFrom);
async function readSystem(api) {
  const s = F.initSystem();
  for (const k of [...F.SETTINGS, 0x40, 0x41]) F.applySystem(s, await ask(api, msg.getSetting(k, api.ctx), 3, (r) => r, (r) => r[5] === k));
  F.applySystem(s, await ask(api, msg.getStatus(api.ctx), 0x0d, (r) => r));
  F.applySystem(s, await ask(api, msg.getMap(api.ctx), 0x0c, (r) => r));
  return s;
}
/** The messages that write preset n: into the edit buffer, then STORE. A preset as 06 would damage others when the memory is
 *  full. An empty preset gives its memory back; in 1-110 the factory preset is there again. */
export const storeMessage = (n, data, ctx) => [msg.edit(prepare(data), ctx), msg.store(n, ctx)];
export const factoryState = (n, ctx) => storeMessage(n, F.emptyEdit(), ctx);

// ---------------------------------------------------------------- stores: read what they replace, look afterwards, Put back
const undo = [];
/** {n: packed or null (as from the factory)} for every preset that these messages store, or all: true. */
function storesOf(msgs) {
  const out = new Map();
  let edit = null;
  for (const m of msgs) {
    if (F.isEdit(m)) edit = F.editFrom(m);
    else if (isMach(m) && idOf(m) === 0x0a) out.set(F.num(m, 5), edit && !F.isEmpty(edit) ? F.pack(prepare(edit)) : null);
    else if (isMach(m) && idOf(m) === 0x0b) F.presetsFrom(m).forEach((e, n) => out.set(n, e.packed ?? null));
  }
  return out;
}
/** The presets ns as the unit holds them: one by one, or all in one message. */
async function readStored(api, ns) {
  if (ns.length > 12) { const all = await readAll(api); return new Map(ns.map((n) => [n, all[n].packed ?? null])); }
  const out = new Map();
  for (const n of ns) { const e = await ask(api, msg.getPreset(n, api.ctx), 6, F.presetFrom, (x) => F.num(x, 5) === n); out.set(n, e.packed ?? null); }
  return out;
}
async function beforeWrite(api, msgs) {
  const ns = [...storesOf(msgs).keys()];
  if (ns.length) { undo.push(await readStored(api, ns)); undo.splice(0, undo.length - 20); }
  return true;
}
async function missing(api, want) { const now = await readStored(api, [...want.keys()]); return [...want].filter(([n, p]) => String(now.get(n)) !== String(p)).map(([n]) => `Preset ${n + 1}`); }
async function afterSend(api, msgs) {
  const want = storesOf(msgs);
  if (!want.size) return { lost: [], unread: [] };
  try { return { lost: await missing(api, want), unread: [] }; } catch { return { lost: [], unread: [...want.keys()].map((n) => `Preset ${n + 1}`) }; }
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => undo.length > 0,
  run: async (api) => {
    const last = undo.at(-1);
    if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    const out = last.size === N_PRESETS ? [msg.all([...last].sort((a, b) => a[0] - b[0]).map(([, p]) => p), api.ctx)] : [...last].flatMap(([n, p]) => (p ? storeMessage(n, F.unpack(p), api.ctx) : factoryState(n, api.ctx)));
    await api.send([...out, msg.edit(prepare(api.data), api.ctx)]);
    const bad = await missing(api, last);
    if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. The memory of the unit is full.`, 'warn', 10000); return false; }
    undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.(); return true;
  },
};
/** A preset from a file (06) goes as an edit buffer and a store. */
function rewriteOnSend(raw, ctx) {
  if (!isMach(raw) || idOf(raw) !== 6) return null;
  const e = F.presetFrom(raw);
  return e.n < N_PRESETS ? (e.rom ? factoryState(e.n, ctx) : storeMessage(e.n, F.unpack(e.packed), ctx)) : null;
}
function sendQuestion(msgs) {
  const n = storesOf(msgs).size;
  return n ? { title: 'Replace presets', text: `Replace ${n === N_PRESETS ? 'all 200 presets' : `${n} preset${n > 1 ? 's' : ''}`} on the ${WHO}? The editor reads the old ones first: Put back writes them again.`, ok: 'Replace' } : null;
}

// ---------------------------------------------------------------- presets of our own, simulator
const KINDS = { reverb: [7, 8, 9], gate: [10, 11, 12], delay: [5, 6, 13, 14, 15, 16, 17, 18], chorus: [2], flanger: [1], panner: [4], pitch: [3], sampler: [19, 20, 21] };
const kindOf = (t) => Object.keys(KINDS).find((k) => KINDS[k].includes(t));
/** The first configuration with effects of the kinds wanted, the shortest one that has most of them. */
function pickConfig(want) {
  let best = 0, score = -1;
  CONFIGS.forEach((c, k) => { const kinds = c.map(kindOf), s = want.filter((w) => kinds.includes(w)).length * 10 - c.length; if (s > score) { score = s; best = k; } });
  return best;
}
export function startPreset(kinds, name, analog = []) {
  const cfg = pickConfig(kinds), d = F.initEdit(cfg);
  CONFIGS[cfg].forEach((t) => { if (kinds.includes(kindOf(t))) setInUse(d, t, 1); });
  analog.forEach((t) => setInUse(d, t, 1));
  F.setName(d, name);
  return prepare(d);
}
const WORDS = [[/GATE|REVERS/i, 'gate'], [/DELAY|ECHO|TAP|SLAP/i, 'delay'], [/CHOR|LESLIE|12 STR/i, 'chorus'], [/FLANG|JET/i, 'flanger'], [/PAN/i, 'panner'], [/PITCH|HARMON|SHIFT|OCTAV/i, 'pitch'], [/SAMPL/i, 'sampler'], [/REV|HALL|ROOM|PLATE|CHAMB|CONCERT/i, 'reverb']];
/** The demo unit's factory presets: the unit's titles, values of our own. */
export function demoRom(n) {
  if (n >= N_FACTORY) return F.emptyEdit();
  const title = FACTORY_TITLES[n], kinds = WORDS.filter(([re]) => re.test(title)).map(([, k]) => k).slice(0, 2);
  const d = startPreset(kinds.length ? kinds : [['reverb', 'delay', 'chorus'][n % 3]], title, /METAL|FUZZ|DRIVE|TURBO|DIST|MONSTER/i.test(title) ? [24, 25, 26] : [23, 24]);
  for (const { t, i, offset } of paramList(cfgOf(d))) { const P = TYPES[t].params[i]; if (inUse(d, t) && P.max - P.min > 10) d[offset] = P.min + varied(d[offset] - P.min, P.max - P.min, n + i); }
  return prepare(d);
}
function simulate() {
  const st = { channel: 0, edit: demoRom(0), presets: Array(N_PRESETS).fill(null), sys: F.initSystem(), recalled: [] };
  const presetOf = (n) => (st.presets[n] ? F.unpack(st.presets[n]) : demoRom(n));
  function answer(d) {
    const ctx = { channel: st.sys[S.channel] - 1 }, k = idOf(d), n = F.num(d, 5);
    switch (k) {
      case 0x41: return [[0xf0, 0x1a, ctx.channel, 0x0c, 1, 0xf7]];
      case 0x43: return d[5] === 0x40 ? [msg.setting(0x40, st.sys[SYS.current], ctx)] : d[5] === 0x41 ? [[0xf0, 0x1a, ctx.channel, 0x0c, 3, 0x41, st.sys[SYS.version], st.sys[SYS.version + 1], 0xf7]] : F.SETTINGS.includes(d[5]) ? [msg.setting(d[5], st.sys[d[5]], ctx)] : [];
      case 0x45: return [msg.edit(st.edit, ctx)];
      case 0x46: return n < N_PRESETS ? [st.presets[n] ? msg.preset(n, st.presets[n], ctx) : msg.presetRom(n, ctx)] : [];
      case 0x48: return [msg.mapEntry(d[5], st.sys[SYS.map + d[5]], ctx)];
      case 0x4b: return [msg.all(st.presets, ctx)];
      case 0x4c: return [msg.map(st.sys.slice(SYS.map), ctx)];
      case 0x4d: return [[0xf0, 0x1a, ctx.channel, 0x0c, 0x0d, ...F.pair(st.sys[SYS.status]), 0xf7]];
      case 3: case 0x0c: F.applySystem(st.sys, d); return [];
      case 5: if (F.isEdit(d)) st.edit = prepare(F.editFrom(d)); return [];
      case 6: { const e = F.presetFrom(d); if (e.n < N_PRESETS) st.presets[e.n] = e.rom ? null : e.packed; return []; }
      case 8: if (F.num(d, 6) < N_PRESETS) F.applySystem(st.sys, d); return [];
      case 9:
        if (d[6] & 0x40) { if (d[5] < N_FACTORY) st.edit = demoRom(d[5]); } else if (n < N_PRESETS) { st.sys[SYS.current] = n; st.edit = presetOf(n); st.recalled.push(n); }
        return [];
      case 0x0a: if (n < N_PRESETS) { st.sys[SYS.current] = n; st.presets[n] = F.isEmpty(st.edit) ? null : F.pack(st.edit); } return [];
      case 0x0b: F.presetsFrom(d).forEach((e, i) => { st.presets[i] = e.rom ? null : e.packed; }); return [];
      default: return [];
    }
  }
  return {
    state: st,
    handle(d) {
      if (!isMach(d)) return null;
      const back = st.sys[S.merge] ? [Array.from(d)] : [];
      return st.sys[S.channel] && d[2] === st.sys[S.channel] - 1 ? [...back, ...answer(d)] : back;
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const NAMES = { 1: 'acknowledge', 3: 'setting', 5: 'edit buffer', 6: 'preset', 8: 'program table entry', 9: 'recall preset', 0x0a: 'store edit buffer', 0x0b: 'all presets', 0x0c: 'MIDI program table', 0x0d: 'store status' };
const SETTING_NAMES = { 0: 'BYPASS', 1: 'EXT SW MODE', 2: 'LCD VIEW ANGLE', 3: `PRESET 1..${N_FACTORY} lock`, 4: 'preset as stored', 0x20: 'MIDI CHANNEL', 0x21: 'OMNI MODE', 0x22: 'MIDI PROG page', 0x23: 'MERGER', 0x24: 'MIDI ENABLE PM', 0x25: 'MIDI ENABLE PROG', 0x40: 'preset shown', 0x41: 'software version' };
function describe(raw) {
  if (!isMach(raw)) return null;
  const k = idOf(raw), who = `${WHO} (ch ${raw[2] + 1})`, set = SETTING_NAMES[raw[5]] ?? `setting ${raw[5]}`;
  if (k >= 0x40) return `${who} request ${k === 0x43 ? set : k === 0x46 ? `preset ${F.num(raw, 5) + 1}` : k === 0x48 ? `program table entry ${raw[5]}` : NAMES[k & 0x3f] ?? `message ${(k & 0x3f).toString(16)}`}`;
  if (k === 3) return `${who} ${set} = ${raw[5] >= 0x40 ? `${raw[6]} ${raw[7]}` : raw[6]}`;
  if (F.isEdit(raw)) return `${who} edit buffer "${F.nameOf(F.editFrom(raw))}"`;
  if (k === 6) { const e = F.presetFrom(raw); return `${who} preset ${e.n + 1}${e.rom ? (e.n < N_FACTORY ? ' = factory preset' : ' = empty') : ` "${F.nameOf(F.unpack(e.packed))}"`}`; }
  if (k === 8) return `${who} MIDI program ${raw[5]} -> preset ${F.num(raw, 6) + 1}`;
  if (k === 9) return `${who} recall ${raw[6] & 0x40 ? 'factory preset' : 'preset'} ${(raw[6] & 0x40 ? raw[5] : F.num(raw, 5)) + 1}`;
  if (k === 0x0a) return `${who} store the edit buffer as preset ${F.num(raw, 5) + 1}`;
  return `${who} ${NAMES[k] ?? `message ${k.toString(16)}`}`;
}
function libraryItems(msgs) {
  const items = [], sysMsgs = [];
  let sys = null;
  const add = (n, e, ctx) => {
    const d = e.rom ? keptRom(n) : F.unpack(e.packed); // no values: a factory preset not read from the unit yet
    items.push({ key: `p${n}`, label: `Preset ${n + 1}`, name: e.rom ? romTitle(n) : F.nameOf(d), object: d ? 'effect' : null, ...(d ? { data: d } : {}),
      msgs: e.rom ? factoryState(n, ctx) : storeMessage(n, d, ctx) });
  };
  for (const m of msgs) {
    if (!isMach(m)) { items.push({ key: `x${items.length}`, label: 'Other message', name: '', object: null, msgs: [m] }); continue; }
    const k = idOf(m), ctx = { channel: m[2] };
    if (k === 0x0b) F.presetsFrom(m).forEach((e, n) => add(n, e, ctx));
    else if (k === 6) { const e = F.presetFrom(m); add(e.n, e, ctx); } else if (F.isEdit(m)) { const d = F.editFrom(m); items.push({ key: `e${items.length}`, label: 'Edit buffer', name: F.nameOf(d), object: 'effect', data: d, msgs: [m] }); } else if ([3, 8, 0x0c, 0x0d].includes(k)) {
      sys ??= F.initSystem();
      if (F.applySystem(sys, m) && (k === 8 || k === 0x0c || (k === 3 && m[5] < 0x40 && m[5] !== S.same))) sysMsgs.push(m);
    } else items.push({ key: `o${items.length}`, label: k >= 0x40 ? `${WHO} request` : `${WHO} message`, name: '', object: null, msgs: F.harmful(m) ? [] : [m] });
  }
  if (sys) items.push({ key: 'system', label: 'Settings and MIDI program table', name: '', object: 'system', data: sys, msgs: sysMsgs });
  return items;
}
function editFromSyx(msgs) {
  const m = msgs.find((r) => F.isEdit(r) || (isMach(r) && [6, 0x0b].includes(idOf(r))));
  if (!m) return null;
  if (F.isEdit(m)) return prepare(F.editFrom(m));
  const e = idOf(m) === 6 ? F.presetFrom(m) : { n: 0, ...F.presetsFrom(m)[0] };
  return e.packed ? F.unpack(e.packed) : keptRom(e.n);
}

// ---------------------------------------------------------------- Head Library
const DELAY_MAX_MS = 1500; // the delay scale the effect translators share
const u = (v, lo, hi) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
const msOf = (s) => { const m = /([\d.]+)\s*(ms|s)/.exec(s || ''); return m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : 0; };
const secOf = (s) => msOf(s) / 1000;
const iOf = (t, name) => TYPES[t].params.findIndex((p) => p.name === name);
const get = (d, t, name) => { const i = iOf(t, name); return i < 0 ? null : d[offsetOf(cfgOf(d), t, i)]; };
const textOf = (d, t, name) => F.valueText(t, iOf(t, name), get(d, t, name));
const delayParam = (t) => (iOf(t, 'DELAY') >= 0 ? 'DELAY' : 'DLY-L');
const MOD = { chorus: 'STEREO CHORUS', flanger: 'FLANGER', panner: 'AUTO PAN', pitch: 'PITCH SHIFT' };
const EQ = [['100Hz', 100, 'lowshelf'], ['1KHz', 1000, 'peak'], ['10KHz', 10000, 'highshelf']];
function toCommon(d) {
  const effects = {};
  if (inUse(d, 25) && get(d, 25, 'TYPE')) effects.distortion = { type: textOf(d, 25, 'TYPE'), drive: u(get(d, 25, 'DRIVE'), 0, 7), level: u(get(d, 25, 'OUTPUT'), 0, 7) };
  if (inUse(d, 24) && get(d, 24, 'SLOPE')) effects.compressor = { type: 'Compressor', threshold: 1 - u(get(d, 24, 'DRIVE'), 0, 7), ratio: [1, 2, 4, 20][get(d, 24, 'SLOPE')], level: 1 };
  if (inUse(d, 23)) effects.eq = { type: 'EQ', bands: EQ.map(([p, hz, kind]) => ({ kind, hz, gain: Number.parseInt(textOf(d, 23, p), 10) })) };
  for (const t of CONFIGS[cfgOf(d)]) {
    if (!inUse(d, t)) continue;
    const kind = kindOf(t), lvl = get(d, t, 'LEVEL'), level = lvl === null ? 1 : u(lvl, 0, 15);
    if (kind === 'reverb' || kind === 'gate') effects.reverb = { type: `${kind === 'gate' ? 'GATE ' : ''}${textOf(d, t, 'TYPE').replace(/-\d/, '')}`, time: kind === 'gate' ? u(get(d, t, 'DECAY'), 0, 7) : u(secOf(textOf(d, t, 'DECAY')), 0, 25), level };
    else if (kind === 'delay') effects.delay = { type: t >= 17 ? 'STEREO DELAY' : t === 13 || t === 14 ? 'MULTI TAP' : 'MONO DELAY', time: u(msOf(textOf(d, t, delayParam(t))), 0, DELAY_MAX_MS), feedback: u(get(d, t, 'REGEN') ?? 0, 0, 15), level };
    else if (MOD[kind]) {
      const rate = get(d, t, 'SPEED'), depth = get(d, t, 'WIDTH') ?? get(d, t, 'MOD %');
      effects.modulation = { type: MOD[kind], level, ...(rate === null ? {} : { rate: u(rate, 0, 15) }), ...(depth === null ? {} : { depth: u(depth, 0, 15) }) };
      if (kind === 'chorus') effects.chorus = { ...effects.modulation };
    }
  }
  const data = prepare(d);
  return { model: 1, kind: 'effect', effects, extra: { family: MARK, model: ID, configuration: CONFIG_NAMES[cfgOf(d)], inUse: F.summary(d), data: Array.from(data), match: hashBytes(data) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === MARK && Array.isArray(x.data) && x.data.length === SIZE) {
    const d = Uint8Array.from(x.data);
    if (F.fit(d)) r.approximated.push('Values outside their ranges limited');
    r.mapped.push(`Preset (exact: ${CONFIG_NAMES[cfgOf(d)]}, ${F.summary(d)})`);
    return { data: d, report: tidy(r) };
  }
  const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0;
  const m = [fx.modulation, fx.chorus].find(on), mt = String(m?.type || '').toUpperCase();
  const mod = !m ? null : /PITCH|SHIFT|OCTAV|HARMON/.test(mt) ? 'pitch' : /FLANG|PHAS/.test(mt) ? 'flanger' : /PAN|TREM/.test(mt) ? 'panner' : 'chorus';
  const rev = on(fx.reverb) && (/GATE|SLOPE|RVRS|REVERSE/i.test(fx.reverb.type || '') ? 'gate' : 'reverb');
  const want = [rev, on(fx.delay) && 'delay', mod].filter(Boolean), analog = [on(fx.eq) && fx.eq.bands && 23, on(fx.compressor) && 24, on(fx.distortion) && 25].filter(Boolean);
  if (!want.length && !analog.length) {
    r.dropped.push('No effect in the source sound: the preset keeps its settings');
    return { data: Uint8Array.from(base || startPreset(['reverb'], 'Init')), report: tidy(r) };
  }
  const cfg = pickConfig(want), d = F.initEdit(cfg);
  r.approximated.push(`Digital effects ${cfg}: ${CONFIG_NAMES[cfg]}`);
  const put = (t, name, v, what) => {
    const i = iOf(t, name); if (i < 0 || v === undefined || v === null || Number.isNaN(v)) return;
    const P = TYPES[t].params[i]; d[offsetOf(cfg, t, i)] = Math.max(P.min, Math.min(P.max, Math.round(v))); r.approximated.push(what);
  };
  const nearest = (t, name, target, of) => { const i = iOf(t, name), errs = F.textsOf(t, i).map((s) => Math.abs(of(s) - target)); return TYPES[t].params[i].min + errs.indexOf(Math.min(...errs)); };
  const word = (t, name, text) => { const k = F.textsOf(t, iOf(t, name)).findIndex((s) => s !== 'OFF' && text.toUpperCase().includes(s.replace(/[- ]?\d.*/, ''))); return k < 0 ? null : TYPES[t].params[iOf(t, name)].min + k; };
  for (const t of analog) setInUse(d, t, 1);
  if (analog.includes(25)) { put(25, 'TYPE', word(25, 'TYPE', String(fx.distortion.type ?? '')) ?? (/OVER|OD|DRIVE|TUBE|CRUNCH/i.test(fx.distortion.type ?? '') ? 1 : 4), 'Distortion type'); put(25, 'DRIVE', fx.distortion.drive === undefined ? undefined : fx.distortion.drive * 7, 'Distortion drive'); }
  if (analog.includes(24) && fx.compressor.ratio) put(24, 'SLOPE', fx.compressor.ratio < 3 ? 1 : fx.compressor.ratio < 9 ? 2 : 3, 'Compressor ratio → SLOPE');
  if (analog.includes(23)) for (const [name, hz] of EQ) { // the nearest band of the source, at most two octaves away
    const b = fx.eq.bands.filter((q) => q.hz && Math.abs(Math.log2(q.hz / hz)) <= 2).sort((a, q) => Math.abs(Math.log2(a.hz / hz)) - Math.abs(Math.log2(q.hz / hz)))[0];
    if (b) put(23, name, nearest(23, name, b.gain ?? 0, (s) => Number.parseInt(s, 10)), `EQ → ${name}`);
  }
  for (const t of CONFIGS[cfg]) {
    const kind = kindOf(t), src = kind === rev ? fx.reverb : kind === 'delay' && want.includes('delay') ? fx.delay : kind && kind === mod ? m : null;
    if (!src) continue;
    setInUse(d, t, 1);
    if (src.level !== undefined) put(t, 'LEVEL', src.level * 15, `${kind} level → LEVEL`);
    if (kind === 'reverb' || kind === 'gate') {
      put(t, 'TYPE', word(t, 'TYPE', String(src.type || 'HALL')), 'Reverb type');
      if (src.time !== undefined) put(t, 'DECAY', kind === 'gate' ? src.time * TYPES[t].params[iOf(t, 'DECAY')].max : nearest(t, 'DECAY', src.time * 25, secOf), 'Reverb time → DECAY');
    } else if (kind === 'delay') {
      if (src.time !== undefined) put(t, delayParam(t), nearest(t, delayParam(t), src.time * DELAY_MAX_MS, msOf), 'Delay time');
      if (src.feedback !== undefined) { if (iOf(t, 'REGEN') < 0) r.dropped.push('Delay feedback (this delay repeats once)'); else put(t, 'REGEN', src.feedback * 15, 'Delay feedback → REGEN'); }
    } else {
      if (src.rate !== undefined) put(t, 'SPEED', src.rate * 15, 'Modulation rate → SPEED');
      if (src.depth !== undefined) put(t, iOf(t, 'WIDTH') >= 0 ? 'WIDTH' : 'MOD %', src.depth * 15, 'Modulation depth → WIDTH');
      if (kind === 'pitch') r.dropped.push('Pitch intervals (PITCH 0, FINE 0.00)');
    }
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus', 'distortion', 'compressor', 'eq'].includes(k)) r.dropped.push(`Effect ${k}`);
  F.setName(d, base ? F.nameOf(base) : '');
  return { data: prepare(d), report: tidy(r) };
}

// ---------------------------------------------------------------- definition
const askNumber = async (api, title, label, max, first) => { const f = await api.form(title, [{ key: 'n', label, value: String(first), type: 'number', min: 1, max }]); return f && Math.max(1, Math.min(max, Math.round(Number(f.n) || first))) - 1; };
const def = {
  coverage: `Edits the presets live (all ${CONFIGS.length} chains of digital effects, the six analog effects), the MIDI and UTILITY settings and the MIDI program table. Reads the ${N_FACTORY} factory presets. Reads and writes presets one by one or all at once. Checked with its own software 1.24, 1.22 and 1.20 in an emulator, not on hardware.`,
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'A channel, not OFF', where: 'MIDI key, page CHANNEL', need: 'everything this editor reads and sends.', required: true, more: 'OMNI MODE does not help: the editor\'s messages need the right channel. Set the editor to the same one.' },
  ],
  sysex: { manufacturer: [0x1a], model: 0x0c },
  minGap: 120, // the unit takes an edit buffer (156 bytes) from its main loop
  describe, recognise: isMach, isOwn: isMach, isRequest: (raw) => isMach(raw) && idOf(raw) >= 0x40,
  simulate, libraryItems,
  neverSend: F.harmful, rewriteOnSend, sendQuestion, beforeWrite, afterSend,
  skipOnSend: (raw) => (F.harmful(raw) ? `message(s) that can stop the ${WHO}` : isMach(raw) && idOf(raw) >= 0x40 ? 'request(s)' : null),
  objects: [
    {
      key: 'effect', page: 'Preset', icon: '◆', label: 'Edit buffer', size: SIZE, autoLoad: true,
      init: () => startPreset(['reverb', 'delay'], 'Init', [24, 25]),
      request: (ctx) => msg.getEdit(ctx), match: F.isEdit, decode: F.editFrom,
      receive: (raw) => (F.isEdit(raw) && !F.isEcho(raw) ? F.editFrom(raw) : null),
      params: presetParams, name: F.nameOf, setName: F.setName,
      nameField: {
        ...byteName({ at: E.title, length: F.TITLE_LEN, map: LCD_A00 }), chars: charRange(32, 126, LCD_A00), keys: Array.from({ length: F.TITLE_LEN }, (_, i) => `title${i}`),
        help: 'As the display shows it (¥ for \\, → for ~). It goes to the unit with the whole preset.', send: (d, ctx) => msg.edit(prepare(d), ctx),
      },
      category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, cols: 4, layout: LAYOUT,
      note: (ctx) => `Every change sends the whole preset to the unit, on MIDI channel ${(ctx?.channel ?? 0) + 1}. Only the effects in the preset are shown.`,
      sendAll: { label: 'Send to edit buffer', title: 'Send the whole preset to the unit to play; nothing is stored', memory: false, build: (data, ctx) => msg.edit(prepare(data), ctx) },
      generator: fxGenerator({ params: presetParams, layout: LAYOUT, alg: ['config', 'an0', 'an1', 'an2', 'an3', 'an4', 'an5', 'use0', 'use1', 'use2', 'use3'], label: 'Chain' }),
      toSyx: (data, ctx) => msg.edit(prepare(data), ctx), fromSyx: editFromSyx,
      actions: [
        putBack,
        { label: 'Recall factory preset', title: 'The unit loads a factory preset to play. No stored preset changes.', run: async (api) => {
          const n = await askNumber(api, 'Recall factory preset', `Factory preset (1-${N_FACTORY})`, N_FACTORY, 1);
          if (n === null || n === undefined) return;
          await api.send(msg.recallFactory(n, api.ctx));
          api.setData(await readEdit(api));
        } },
        { label: 'Factory preset back', title: `Clears preset 1-${N_FACTORY}: the factory preset is there again and the memory is free. The edit buffer goes to the unit again after it.`, run: async (api) => {
          const n = await askNumber(api, 'Factory preset back', `Preset (1-${N_FACTORY}).`, N_FACTORY, 1);
          if (n === null || n === undefined) return;
          const out = factoryState(n, api.ctx);
          await beforeWrite(api, out);
          await api.send([...out, msg.edit(prepare(api.data), api.ctx)]);
        } },
        { label: 'Read factory presets', title: `Reads all ${N_FACTORY} factory presets from the unit, about a minute. They are kept in the Branch Library. A complete dump then holds their values too.`, run: async (api) => {
          try { await readAllFactory(api, (n, total) => api.g?.setBusy?.(1, `Reading factory preset ${n} of ${total}`)); } finally { api.g?.setBusy?.(0); }
        } },
      ],
      galleries: [{
        key: 'configs', page: 'Chains', icon: '▦', param: 'config',
        note: 'The digital effects each chain can hold, in the order of the signal. A new chain keeps the values of the effects it shares with the current one. The analog effects come before these and are in every chain.',
        label: (v) => `${v}: ${CONFIGS[v].map((t) => TYPES[t].abbr).join(' ')}`, draw: ({ value }) => blockChain(CONFIGS[value].map((t) => TYPES[t].name)),
      }],
      slots: {
        label: 'Presets', banks: [[0, `Presets 1-${N_PRESETS}`]], count: N_PRESETS, slotLabel: (_b, i) => String(i + 1).padStart(3, ' '),
        note: () => `Store sends the preset to the edit buffer and stores it: the unit then plays it. The lock of presets 1-${N_FACTORY} does not stop a store over MIDI. An empty preset empties the place; in 1-${N_FACTORY} the factory preset comes back. Presets 1-${N_FACTORY} are the factory presets until you store over them; the editor reads each one once and keeps it in the Branch Library.`,
        writable: () => true, name: F.nameOf, recall: (_b, i, ctx) => [msg.recall(i, ctx)], fetch: (api, _b, i) => readPreset(api, i),
        scanBank: async (api, _b, onName) => { (await readAll(api)).forEach((e, n) => onName(n, e.rom ? romTitle(n) : F.nameOf(F.unpack(e.packed)))); },
        store: (_b, i, ctx, data) => storeMessage(i, data, ctx),
      },
    },
    {
      key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SYS.size, autoLoad: true, init: F.initSystem, fetch: readSystem,
      receive: (raw, data) => { const s = Uint8Array.from(data); return F.applySystem(s, raw) ? s : null; },
      sections: [{ key: 'settings', label: 'MIDI and UTILITY' }, { key: 'map', label: 'MIDI program table' }], params: systemParams, cols: 3,
      layout: [{ group: 'BYPASS' }, { group: 'UTILITY' }, { group: 'MIDI' }, { group: 'Status' }, { group: 'MIDI PROGRAM TABLE', wide: true }],
      note: 'The unit keeps each setting as soon as you change it.',
      sendAll: { label: 'Send all settings', title: 'Send every setting and the whole program table. The unit keeps them.', memory: true, build: (data, ctx) => F.systemMessages(data, ctx) },
      actions: [{ label: 'Factory values', title: 'What a factory reset leaves. Nothing goes to the unit until you send all settings.', run: (api) => api.setData(F.initSystem()) }],
      toSyx: (data, ctx) => F.systemMessages(data, ctx).flat(),
      fromSyx: (msgs) => { const s = F.initSystem(); let any = false; for (const m of msgs) any = F.applySystem(s, m) || any; return any ? s : null; },
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => msg.getEdit(ctx), timeout: 3000 },
    { label: 'All presets', bytes: (ctx) => msg.getAll(ctx), timeout: 4000 },
    { label: 'MIDI program table', bytes: (ctx) => msg.getMap(ctx), timeout: 3000 },
    { label: 'Settings', bytes: (ctx) => [...F.SETTINGS, 0x40, 0x41].map((k) => msg.getSetting(k, ctx)), timeout: 3000 },
  ],
  fullDump: [
    { request: 'All presets', timeout: 4000, expect: 1, seconds: 5 }, { request: 'MIDI program table', expect: 1, seconds: 1 },
    { request: 'Settings', expect: F.SETTINGS.length + 2, seconds: 2 }, { request: 'Edit buffer', expect: 1, seconds: 1 },
  ],
  midiNotes: [
    'SysEx F0 1A <channel - 1> 0C <message> ... F7. The unit takes it only on its MIDI CHANNEL; OMNI MODE does not count.',
    'A program change recalls the preset that the MIDI program table gives (MIDI ENABLE PROG).',
    'PERFORMANCE MIDI: each preset has up to eight assignments. A controller moves one parameter up and down from its value in the preset.',
    'MERGER sends everything the unit receives on to its MIDI OUT. The editor knows its own messages when they come back.',
    'Never send messages with the product number 08 of the older SGE: the unit then reads every edit buffer in the older form until it is switched off.',
    'Never send a single preset as 06: when the memory is full, the unit writes it over the first presets. Store with 05 and then 0A.',
    'Never send 0D with DE AD and 0E: they write into the memory of the unit and can stop it.',
  ],
};
withUnitPresets(def, factory);
export const _test = { undo, storesOf, beforeWrite, afterSend, putBack, rewriteOnSend, presetParams, systemParams, simulate, toCommon, fromCommon, pickConfig, readSystem, readPreset, readAllFactory, setInUse };
export default def;
