// Marion Systems MSR-2 (1994): analog synthesizer in a rack, one or two voice modules of 8 voices, 16 channels each. How it was found and
// what the unit's own programs do with each message: docs/devices/marion-msr2.md; tests/marion-msr2*.test.js.
//   The mainframe (superpatches, mixer, equalizer) and each module are units of their own with their own messages. The module keeps
//   one preset and one layer to edit; single settings change them at once, and a whole message stores a preset or a layer.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { toast } from '../../core/ui/dom.js';
import { readParam } from '../../core/model/memmap.js';
import * as D from './marion-msr2-data.js';
import { simulate } from './marion-msr2-sim.js';
import { presetToCommon, presetFromCommon, layerToCommon, layerFromCommon } from './marion-msr2-translate.js';

const FAMILY = 'marion-msr2', NAME = 'MSR-2', { KIND, FRAME_KIND, CMD } = D;
const isReply = (kind, n) => (raw) => { const m = D.parse(raw); return m?.part === D.MODULE && m.cmd === CMD.data && m.kind === kind && (kind === KIND.system || m.n === n); };
const isFrame = (kind, n) => (raw) => { const m = D.parse(raw); return m?.part === D.FRAME && m.cmd === CMD.data && m.kind === kind && (n === undefined || m.n === n); };
const read = (api, kind, n = 0) => api.request(D.ask(api.ctx, kind, n), isReply(kind, n), (raw) => { const d = D.dataOf(raw, kind); if (!d) throw new Error('The answer of the unit is not complete. Try again.'); return d; });
const value = (api, n) => api.request(D.ask(api.ctx, KIND.value, n), isReply(KIND.value, n), (raw) => D.parse(raw).value);
const readFrame = (api, kind, n) => api.request(D.frameAsk(kind, n), isFrame(kind, n), (raw) => { const d = D.frameData(raw, kind); if (!d) throw new Error('The answer of the unit is not complete. Try again.'); return d; });
/** A setting of the module: its index first where one number stands for several places. */
const setting = (p, v, ctx) => (p.channel !== undefined ? [D.program(ctx, p.channel, v)] : [...(p.index ? [D.single(ctx, p.index[0], p.index[1])] : []), D.single(ctx, p.num, v)]);
const live = (p, v, _d, ctx) => setting(p, v, ctx);
const syx = (msg) => Uint8Array.from(msg), FILE = { deviceId: D.ALL_UNITS };
/** first: the number of the first letter in the module, whose name goes letter by letter. */
const letters = (first, d, ctx, before) => Array.from({ length: 12 }, (_, i) => i).filter((i) => !before || d[i] !== before[i]).map((i) => D.single(ctx, first + i, d[i]));
const nameField = (length, first) => ({ length, get: (d) => D.nameOf(d, length), set: (d, t) => D.putName(d, t, length), allow: (c) => c >= 32 && c < 127, help: `Up to ${length} characters.`, ...(first === undefined ? {} : { send: (d, ctx, before) => letters(first, d, ctx, before) }) });
const readName = async (api, n) => D.nameOf(await read(api, KIND.name, n));
const found = (kind) => (msgs) => { for (const m of msgs) { const d = D.dataOf(m, kind); if (d) return d; } return null; };
const init = (make, what) => ({ label: 'Init', title: `A plain ${what} to start from. Nothing goes to the unit yet.`, run: (api) => api.setData(make()) });

// ------------------------------------------------------------------ the sounds of a module
/** The channel whose program the unit edits is a setting of the unit: say so when the editor plays another one. */
async function sayChannel(api) {
  const ch = await value(api, 118), mode = await value(api, 153);
  if (mode !== 1 && ch !== api.ctx.channel) toast(`This is the preset of MIDI channel ${ch + 1}, the current channel of the unit. The editor plays channel ${api.ctx.channel + 1}.`, '', 7000);
}
const preset = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: D.PRESET, init: () => D.initPreset(), autoLoad: true, params: D.PRESET_PARAMS, sections: D.PRESET_SECTIONS, cols: 3,
  name: (d) => D.nameOf(d), nameField: nameField(12, 0),
  note: 'The preset of the current channel. Changes are heard at once. Store keeps them.',
  fetch: async (api) => { api.send(D.follow(api.ctx)); const d = await read(api, KIND.preset, D.EDIT); await sayChannel(api); return d; },
  sendParam: live,
  sendAll: { label: 'Send', title: 'The whole preset into the edit memory of the module. Nothing is stored.', memory: false, build: (d, ctx) => [D.follow(ctx), D.write(ctx, KIND.preset, D.EDIT, d)] },
  toSyx: (d) => syx(D.write(FILE, KIND.preset, D.EDIT, d)), fromSyx: found(KIND.preset),
  actions: [init(D.initPreset, 'preset')],
  slots: {
    label: 'Presets', banks: [['ram', 'Presets 0 to 199'], ['rom', 'Presets 200 to 399 (ROM)']], count: 200, slotLabel: (b, i) => `${b === 'rom' ? i + D.PRESETS : i}`, writable: (b) => b === 'ram', namesOnOpen: true,
    name: (d) => D.nameOf(d), fetchName: (api, b, i) => readName(api, b === 'rom' ? i + D.PRESETS : i), fetch: (api, b, i) => read(api, KIND.preset, b === 'rom' ? i + D.PRESETS : i),
    recall: (b, i, ctx) => [D.single(ctx, 117, b === 'rom' ? i + D.PRESETS : i)], store: (_b, i, ctx, d) => [D.write(ctx, KIND.preset, i, d)],
  },
  toCommon: presetToCommon, fromCommon: presetFromCommon,
};
/** Module 1.13 puts the stored layer back when a whole one comes for its edit memory: the settings go one by one. */
function layerMessages(d, ctx) { return [...letters(119, d, ctx), ...Array.from({ length: D.ELEMENTS }, (_, i) => [D.single(ctx, 132, i), ...D.LAYER_PARAMS.filter((p) => p.index[1] === i).map((p) => D.single(ctx, p.num, readParam(d, p)))]).flat()]; }
const layer = {
  key: 'layer', page: 'Layer', icon: '▤', label: 'Layer', size: D.LAYER, init: () => D.initLayer(), params: D.LAYER_PARAMS, cols: 2, namesFrom: ['preset'],
  name: (d) => D.nameOf(d), nameField: nameField(12, 119),
  note: 'Up to four presets on one MIDI channel. Changes are heard when a channel plays this layer. Store keeps them.',
  groupInfo: Object.fromEntries([1, 2, 3, 4].map((i) => [`Preset ${i}`, { note: i === 1 ? 'Volume and Pan: PRST is the value of the preset, MIDI is controller 7 or 10.' : undefined }])),
  fetch: (api) => read(api, KIND.layer, D.EDIT), sendParam: live,
  sendAll: { label: 'Send', title: 'All settings of the layer into the edit memory of the module. Nothing is stored.', memory: false, build: layerMessages },
  toSyx: (d) => syx(D.write(FILE, KIND.layer, D.EDIT, d)), fromSyx: found(KIND.layer),
  actions: [init(D.initLayer, 'layer')],
  slots: {
    label: 'Layers', banks: [['layer', 'Layers 400 to 499']], count: D.LAYERS, slotLabel: (_b, i) => `${D.FIRST_LAYER + i}`, namesOnOpen: true,
    name: (d) => D.nameOf(d), fetchName: (api, _b, i) => readName(api, D.FIRST_LAYER + i),
    fetch: (api, _b, i) => { api.send(D.single(api.ctx, 131, D.FIRST_LAYER + i)); return read(api, KIND.layer, D.EDIT); },
    recall: (_b, i, ctx) => [D.single(ctx, 131, D.FIRST_LAYER + i), D.single(ctx, 117, D.FIRST_LAYER + i)],
    store: (_b, i, ctx, d) => [D.write(ctx, KIND.layer, D.FIRST_LAYER + i, d), D.single(ctx, 131, D.FIRST_LAYER + i)],
  },
  toCommon: layerToCommon, fromCommon: layerFromCommon,
};

// ------------------------------------------------------------------ the settings of a module
const system = {
  key: 'system', page: 'Module', icon: '⚙', label: 'Module settings', size: D.SYSTEM, init: D.initSystem, autoLoad: true, params: D.SYSTEM_PARAMS, sections: D.SYSTEM_SECTIONS, sectionLabel: 'Page', cols: 3, namesFrom: ['preset', 'layer'],
  fetch: (api) => read(api, KIND.system), sendParam: live, toSyx: (d) => syx(D.write(FILE, KIND.system, 0, d)), fromSyx: found(KIND.system),
  sendAll: { label: 'Send all', title: 'All settings of the module. The unit keeps them.', memory: true, build: (d, ctx) => systemMessages(ctx, d) },
  multi: {
    page: 'MIDI channels', label: 'Channels', count: D.CHANNELS, section: (i) => `ch${i}`, partLabel: (i) => `Channel ${i + 1}`,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Transpose', params: ['Transpose'] }],
    note: 'A channel plays a preset (0 to 399) or a layer (400 to 499). On counts in the MIDI mode Multi.',
  },
};
/** The voices take the programs of the channels only from messages of their own. */
function systemMessages(ctx, d) { return [D.write(ctx, KIND.system, 0, d), ...Array.from({ length: D.CHANNELS }, (_, i) => D.program(ctx, i, (d[0x14 + 2 * i] << 8) | d[0x15 + 2 * i]))]; }
let mapAt = 0, tuningAt = 0;
const map = {
  key: 'map', page: 'Patch maps', icon: '⇄', label: 'Patch map', size: D.TABLE, init: D.initMap, params: D.MAP_PARAMS, cols: 2, namesFrom: ['preset', 'layer'], mainlib: false,
  note: 'The program that each program change selects. Choose the map in use on the Module page.',
  fetch: (api) => read(api, KIND.map, mapAt), sendParam: (p, v, _d, ctx) => [D.single(ctx, 163, mapAt), ...setting(p, v, ctx)],
  sendAll: { label: 'Send', title: 'The whole map. The unit keeps it.', memory: true, build: (d, ctx) => [D.write(ctx, KIND.map, mapAt, d)] },
  target: { label: 'Map', options: () => [0, 1, 2, 3].map((i) => [i, `Patch map ${i + 1}`]), value: () => mapAt, set: (v) => { mapAt = Number(v); } },
  actions: [{ label: 'Plain', title: 'Program change 0 selects preset 0, and so on. Send puts it in the unit.', run: (api) => api.setData(D.initMap()) }],
  toSyx: (d) => syx(D.write(FILE, KIND.map, mapAt, d)), fromSyx: found(KIND.map),
};
const tuning = {
  key: 'tuning', page: 'Tunings', icon: '♯', label: 'User tuning', size: D.TABLE, init: D.initTuning, params: D.TUNING_PARAMS, mainlib: false,
  note: 'The pitch of each key: the number of a key, then 512 steps for a semitone (060.256 is a quarter tone above key 60). The unit calls the lowest key C0, here it is C-1.',
  fetch: (api) => read(api, KIND.tuning, tuningAt),
  sendParam: (p, v, _d, ctx) => [D.single(ctx, 166, tuningAt), D.single(ctx, ...p.index), D.single(ctx, 168, v >> 9), D.single(ctx, 169, v & 511)],
  sendAll: { label: 'Send', title: 'The whole tuning. The unit keeps it.', memory: true, build: (d, ctx) => [D.write(ctx, KIND.tuning, tuningAt, d)] },
  target: { label: 'Tuning', options: () => [0, 1, 2, 3].map((i) => [i, `User tuning ${i + 1}`]), value: () => tuningAt, set: (v) => { tuningAt = Number(v); } },
  actions: [{ label: 'Equal', title: 'Equal temperament. Send puts it in the unit.', run: (api) => api.setData(D.initTuning()) }],
  toSyx: (d) => syx(D.write(FILE, KIND.tuning, tuningAt, d)), fromSyx: found(KIND.tuning),
};
const SHAPES = [['Straight', 1, 'Each velocity as it comes.'], ['Softer', 1.8, 'Lower velocities in the middle.'], ['Louder', 0.55, 'Higher velocities in the middle.']];
const curve = {
  key: 'curve', page: 'Velocity curve', icon: '∿', label: 'User velocity curve', size: D.CURVE, init: D.initCurve, params: D.CURVE_PARAMS, cols: 2, mainlib: false,
  note: 'The velocity that the module uses for each velocity it receives (0 to 127).',
  fetch: (api) => read(api, KIND.curve), sendParam: live,
  sendAll: { label: 'Send', title: 'The whole curve. The unit keeps it.', memory: true, build: (d, ctx) => [D.write(ctx, KIND.curve, 0, d)] },
  actions: SHAPES.map(([label, pow, what]) => ({ label, title: `${what} Send puts it in the unit.`, run: (api) => api.setData(Uint8Array.from({ length: D.CURVE }, (_, i) => Math.round(127 * (i / 127) ** pow))) })),
  toSyx: (d) => syx(D.write(FILE, KIND.curve, 0, d)), fromSyx: found(KIND.curve),
};

// ------------------------------------------------------------------ the mainframe
const setup = {
  key: 'setup', page: 'Mainframe', icon: '⊞', label: 'Mainframe settings', size: D.SETUP, init: D.initSetup, autoLoad: true, params: D.SETUP_PARAMS, cols: 3,
  groupInfo: { Mixer: { note: '0 to 24. The outputs of the two modules and the external inputs.' } },
  fetch: (api) => readFrame(api, FRAME_KIND.setup), sendParam: (p, v) => [D.frameSingle(p.num, v)],
  sendAll: { label: 'Send all', title: 'All settings of the mainframe. The unit keeps them.', memory: true, build: (d) => [D.frameWrite(FRAME_KIND.setup, null, d)] },
  toSyx: (d) => syx(D.frameWrite(FRAME_KIND.setup, null, d)), fromSyx: (msgs) => { for (const m of msgs) { const d = D.frameData(m, FRAME_KIND.setup); if (d) return d; } return null; },
};
/** The mainframe has no SysEx message that selects a superpatch: its own control does (Mainframe page). */
export function selectSuper(ctx, i) { const d = ctx?.data?.setup, control = d ? d[0x0f] : 0; return control > 127 ? [[0xf3, i]] : [[0xb0 | (d ? d[1] & 15 : 0), control, i]]; }
const superpatch = {
  key: 'superpatch', page: 'Superpatch', icon: '▦', label: 'Superpatch', size: D.SUPER, init: () => D.initSuper(), params: D.SUPER_PARAMS, sections: D.SUPER_SECTIONS, cols: 2, namesFrom: ['preset', 'layer'], notLive: true, mainlib: false,
  name: (d) => D.nameOf(d, 10), nameField: nameField(10),
  note: 'The programs of both modules, the mixer, the equalizer, and 50 messages for each module. Store writes it and selects it.',
  groupInfo: { 'Module 1': { note: 'Presets 0 to 399, layers 400 to 499.' }, 'Message 1 of module 1': { note: 'The unit sends these when it selects the superpatch. Mainframe 1.09 loses the number of a controller that goes to the module itself: use MIDI OUT for controllers.' } },
  fetch: (api) => readFrame(api, FRAME_KIND.super, D.EDIT),
  actions: [init(D.initSuper, 'superpatch')],
  slots: {
    label: 'Superpatches', banks: [['super', 'Superpatches 0 to 49']], count: D.SUPERS, slotLabel: (_b, i) => `${i}`, name: (d) => D.nameOf(d, 10),
    fetch: (api, _b, i) => readFrame(api, FRAME_KIND.super, i), recall: (_b, i, ctx) => selectSuper(ctx, i), store: (_b, i, ctx, d) => [D.frameWrite(FRAME_KIND.super, i, d), ...selectSuper(ctx, i)],
  },
  toSyx: (d) => syx(D.frameWrite(FRAME_KIND.super, D.EDIT, d)), fromSyx: (msgs) => { for (const m of msgs) { const d = D.frameData(m, FRAME_KIND.super); if (d) return d; } return null; },
};

// ------------------------------------------------------------------ files and texts
const WHAT = { [KIND.system]: 'module settings', [KIND.preset]: 'preset', [KIND.layer]: 'layer', [KIND.tuning]: 'user tuning', [KIND.map]: 'patch map', [KIND.curve]: 'velocity curve', [KIND.name]: 'name of program', [KIND.value]: 'setting' };
const FRAME_WHAT = { [FRAME_KIND.single]: 'mainframe setting', [FRAME_KIND.setup]: 'mainframe settings', [FRAME_KIND.super]: 'superpatch' };
const settingName = (m) => { const p = (m.part === D.FRAME ? D.SETUP_PARAMS : [...D.PRESET_PARAMS, ...D.LAYER_PARAMS, ...D.SYSTEM_PARAMS]).find((x) => x.num === m.n); return p ? `${p.index || p.channel !== undefined ? p.group.replace(/ \d+$/, '') : p.group}, ${p.label}` : `${m.n}`; };
function describe(raw) {
  const m = D.parse(raw); if (!m) return null; const what = (m.part === D.FRAME ? FRAME_WHAT : WHAT)[m.kind];
  if (m.cmd === CMD.command) return `${NAME}: ${m.kind === 5 ? 'program or controller' : m.kind === 0x1f ? 'edit the program of the current channel' : 'command'}`;
  if (!what || (m.cmd !== CMD.ask && m.cmd !== CMD.data)) return `${NAME}: message`;
  const n = m.part === D.MODULE && [KIND.system, KIND.curve].includes(m.kind) ? '' : m.kind === (m.part === D.FRAME ? FRAME_KIND.single : KIND.value) ? ` ${settingName(m)}` : m.n === null ? '' : m.n < 0 ? ' (edit)' : ` ${[KIND.tuning, KIND.map].includes(m.kind) && m.part === D.MODULE ? m.n + 1 : m.n}`;
  return `${NAME}: ${m.cmd === CMD.ask ? 'request, ' : ''}${what}${n}${m.value === undefined ? '' : ` = ${m.value}`}`;
}
function libraryItems(msgs) {
  const out = [], add = (key, label, object, data, m, name = '') => out.push({ key: `${key}${out.length}`, label, name, object, data, msgs: [m] });
  for (const raw of msgs) {
    const m = D.parse(raw); if (!m || m.cmd !== CMD.data || !m.data) continue;
    if (m.part === D.FRAME) { const d = D.frameData(raw, m.kind); if (!d) continue; if (m.kind === FRAME_KIND.super) add('super', m.n < 0 ? 'Superpatch (edit)' : `Superpatch ${m.n}`, 'superpatch', d, raw, D.nameOf(d, 10)); else add('setup', 'Mainframe settings', 'setup', d, raw); continue; }
    const d = D.dataOf(raw, m.kind); if (!d) continue;
    if (m.kind === KIND.preset) add('preset', m.n < 0 ? 'Preset (edit)' : `Preset ${m.n}`, 'preset', d, raw, D.nameOf(d));
    else if (m.kind === KIND.layer) add('layer', m.n < 0 ? 'Layer (edit)' : `Layer ${m.n}`, 'layer', d, raw, D.nameOf(d));
    else if (m.kind === KIND.system) add('system', 'Module settings', 'system', d, raw);
    else if (m.kind === KIND.map) add('map', `Patch map ${m.n + 1}`, 'map', d, raw); else if (m.kind === KIND.tuning) add('tuning', `User tuning ${m.n + 1}`, 'tuning', d, raw); else if (m.kind === KIND.curve) add('curve', 'User velocity curve', 'curve', d, raw);
  }
  return out;
}
const step = (entry, label, kind, n) => ({ label, entry, bytes: (ctx) => D.ask(ctx, kind, n), accept: isReply(kind, n), expect: (got) => got.length > 0, timeout: 2500, quiet: 60, seconds: 0.25 });
const frameStep = (entry, label, kind, n) => ({ label, entry, bytes: () => D.frameAsk(kind, n), accept: isFrame(kind, n), expect: (got) => got.length > 0, timeout: 2500, quiet: 60, seconds: 0.35 });
const count = (n, make) => Array.from({ length: n }, (_, i) => make(i));

const def = {
  simulate,
  coverage: 'Edits the presets, the layers, all settings of a module (16 MIDI channels, vibrato, controllers), the patch maps, the user tunings, the velocity curve, the superpatches, and the mixer, equalizer and MIDI settings of the mainframe. Settings change at once. Checked with its own programs (mainframe 1.09, module 1.13) in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x00, 0x59], model: [0x01], deviceIdDefault: D.ALL_UNITS }, deviceIds: compatibleIds(FAMILY),
  isOwn: D.isOwn, recognise: D.isOwn,
  unitSetup: [
    { name: 'MODULE1, MODULE2', value: 'the port of this editor', where: 'settings of the mainframe', required: true, need: 'everything about the presets.', more: 'Each module listens to MIDI #1, MIDI #2 or both. MIDI #1 is the setting at first.' },
    { name: 'MIDI Port', value: 'the port of this editor', where: 'settings of the mainframe', required: true, need: 'the Mainframe and Superpatch pages.' },
    { name: 'Unit ID', value: 'different for each module', where: 'settings of the module', when: 'two modules are on one port', need: 'editing one module and not both.', more: 'Then set the SysEx device ID on this page to the Unit ID of the module you edit. 127 reaches every module.' },
  ],
  gapAfter: (raw) => { const m = raw[0] === 0xf0 ? D.parse(raw) : null; return m?.data ? 20 : 0; },
  skipOnSend: (raw) => {
    const m = D.parse(raw); if (m?.part !== D.MODULE || m.cmd !== CMD.data) return null;
    return m.kind === KIND.preset && m.n >= D.PRESETS ? 'a ROM preset (the unit has it)' : m.kind === KIND.layer && m.n < 0 ? 'an edited layer without a number (the unit drops it; open it on the Layer page)' : null;
  },
  describe, libraryItems,
  objects: [preset, layer, system, map, tuning, curve, superpatch, setup],
  fullDump: [
    ...count(200, (i) => step('Presets 0 to 199', `Preset ${i}`, KIND.preset, i)), ...count(100, (i) => step('Layers 400 to 499', `Layer ${400 + i}`, KIND.layer, 400 + i)),
    ...count(4, (i) => step('Patch maps', `Patch map ${i + 1}`, KIND.map, i)), ...count(4, (i) => step('User tunings', `User tuning ${i + 1}`, KIND.tuning, i)), step('Module settings', 'Velocity curve', KIND.curve, 0), step('Module settings', 'Module settings', KIND.system, 0),
    ...count(D.SUPERS, (i) => frameStep('Superpatches', `Superpatch ${i}`, FRAME_KIND.super, i)), frameStep('Mainframe settings', 'Mainframe settings', FRAME_KIND.setup),
  ],
  requests: [
    { label: 'Preset (edit)', bytes: (ctx) => D.ask(ctx, KIND.preset, D.EDIT) }, { label: 'Layer (edit)', bytes: (ctx) => D.ask(ctx, KIND.layer, D.EDIT) }, { label: 'Module settings', bytes: (ctx) => D.ask(ctx, KIND.system) }, { label: 'Mainframe settings', bytes: () => D.frameAsk(FRAME_KIND.setup) },
  ],
  midiNotes: [
    'Program change selects presets; with Bank select On, controller 32 selects the bank (100 or 128 programs).',
    'Controllers 7 (volume), 10 (pan) and 64 to 66 (pedals), pitch bend and channel pressure work. The numbers of CTRL1 to CTRL5 and PED1 to PED3 are on the Module page.',
    'On the channel of the mainframe: controllers 102 to 107 are the mixer and 108 to 114 the equalizer (0 to 24).',
    'NRPN also changes the settings of a module: the number is the one of its SysEx message.',
    'Not in this editor: the start of the memories, AutoTune and the copy functions of the panel.',
  ],
};
export default def;
export const _test = { preset, layer, system, map, tuning, curve, superpatch, setup, setting, systemMessages, layerMessages };
