// Yamaha AN1x (OS 1.04): two scenes of an analogue modelling voice, its effects, Free EG, arpeggio and step sequencer, live over MIDI; the 128
// voices, the 128 step patterns and the system settings (docs/devices/yamaha-an1x.md).
import * as F from './yamaha-an1x-format.js';
import * as TR from './yamaha-an1x-translate.js';
import { an1xSimulator } from './yamaha-an1x-sim.js';
import { drawTrack } from './yamaha-an1x-freeeg.js';
import { loadObject } from '../generic/objects.js';

const TIMEOUT = 4000;
const number = (i) => String(i + 1).padStart(3, '0');
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ------------------------------------------------------------------ reading
const isBlock = (a) => (raw) => raw[6] === a[0] && raw[7] === a[1] && raw[8] === 0 && !!F.parseDump(raw);
async function read(api, a) {
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, a)), { match: (_m, raw) => isBlock(a)(raw), timeout: TIMEOUT });
  return F.parseDump(r.raw ?? r).data;
}
/** The voice in the edit buffer. In OS 1.04 a scene request detaches the Free EG tracks that move the scene, and that can overrun the
 *  stack of the task that answers (seen in the emulator, with factory voices too): so the tracks' scene switches are off meanwhile. */
async function readEdit(api) {
  const d = new Uint8Array(F.VOICE_SIZE), [common, ...others] = F.BLOCKS;
  d.set(await read(api, common[0]), common[1]);
  const tracks = [0, 1, 2, 3].map((t) => F.FEG_SCENE + 2 * t).filter((at) => d[at]), put = (at, v) => (api.send ?? api.g.send)(F.change(api.ctx, F.addressAt(at), [v]));
  const twice = tracks.some((at) => (d[at] & 3) !== d[at] >> 2); // a track that waits for another's parameter gets it at the first round
  [...tracks, ...(twice ? tracks : [])].forEach((at) => put(at, 0));
  F.settleTracks(d);
  try { for (const [a, at] of others) d.set(await read(api, a), at); } finally { tracks.filter((at) => d[at]).forEach((at) => put(at, d[at])); }
  return d;
}

// ------------------------------------------------------------------ an effect type loads its own settings: the page reads the voice again
const OPEN = new WeakMap(); // objectData (ctx.data) -> { g, timer }
function readAgain(ctx, ms) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => {
    o.g.setBusy?.(1, 'Reading the voice');
    loadObject(o.g, VOICE).catch((err) => o.g.error?.(err, 'Read the voice')).finally(() => o.g.setBusy?.(0));
  }, ms);
}
const EFFECT_TYPES = [F.VARI, F.DELAY, F.REVERB];
function sendVoice(p, v, d, ctx) {
  if (EFFECT_TYPES.includes(p.offset)) { F.effectStart(d, p.offset); readAgain(ctx, 350); }
  return F.sendVoiceParam(p, v, d, ctx);
}

/** What the unit sends when something is moved on it, put into the voice. */
function receiveVoice(raw, d) {
  const x = F.parseDump(raw), m = x ? null : F.parseChange(raw);
  if (x ? x.kind !== 'edit' : !m || m.system || m.at < 0) return null;
  const out = Uint8Array.from(d);
  out.set(x ? x.data : m.bytes, x ? x.at : m.at);
  return out;
}

// ------------------------------------------------------------------ scenes
const sceneOf = (d, s) => d.slice(F.SCENE[s], F.SCENE[s] + F.SCENE_SIZE);
const sendScene = (api, d, s) => api.send(F.dumpMsg(api.ctx, F.BLOCKS[1 + s][0], sceneOf(d, s)));
async function withScenes(api, change) {
  const d = Uint8Array.from(api.data), now = [0, 1].map((s) => sceneOf(d, s));
  change(d, now);
  api.setData(d);
  [0, 1].filter((s) => !same(now[s], sceneOf(d, s))).forEach((s) => sendScene(api, d, s));
}
const copyScene = (from) => (api) => withScenes(api, (d, now) => d.set(now[from], F.SCENE[1 - from]));
const swapScenes = (api) => withScenes(api, (d, now) => { d.set(now[1], F.SCENE[0]); d.set(now[0], F.SCENE[1]); });
/** Scene Control plays a mix of the two scenes: put it into scene s as it sounds now (the control matrix of the scene stays). */
const keepMix = (s) => async (api) => {
  try { const mix = await read(api, [0x10, 0x12, 0]); await withScenes(api, (d) => d.set(mix, F.SCENE[s])); } catch (err) { api.g.error?.(err, 'Read the mix'); }
};
const mixing = (g) => (g.objectData?.voice?.[F.SCENE_SELECT] === 3 ? null : 'Only while Scene is Scene Control');

// ------------------------------------------------------------------ pages
const adsr = (keys) => (ps) => { const k = (n) => ps.find((p) => p.label === n)?.key; return k('Attack') ? { keys: { attack: k('Attack'), decay: k('Decay'), sustain: k('Sustain'), release: k('Release') } } : false; };
const STEPS = { note: 'Each step plays a note: Note its pitch, Velocity how hard (0 is a rest), Gate Time how long in % of the Base Unit. Control sends its value (0-127) as the Control Number.', steps: { lanes: { Note: 'Note', Velocity: 'Velocity', 'Gate Time': 'Gate time', Control: 'Control' }, end: 'qlen' } };
const CURVE = 'Moves the parameter up or down from its setting while the note plays; the middle line is no change. Draw with the mouse.';
const MATRIX = { note: 'A source moves a parameter of this scene by its depth. "direct" (depth 0): the source sets the parameter itself.' };
const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3,
  init: F.voiceInit, fetch: (api) => { if (api.g.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timer: 0 }); return readEdit(api); },
  params: F.VOICE_PARAMS, sendParam: sendVoice, sections: F.SECTIONS, sectionLabel: 'Page', namesFrom: ['pattern'],
  layout: [
    ...['Voice', 'Layer'].map((group) => ({ group })),
    { group: 'Common control matrix', rows: [0, 1].map((i) => ({ label: `Set ${i + 1}`, keys: [`cm${i}s`, `cm${i}p`, `cm${i}d`] })) },
    ...['Sync / FM', 'VCO 1', 'VCO 2', 'Mixer', 'LFO', 'Pitch EG', 'VCF', 'Filter EG', 'Amp EG', 'VCA', 'Play'].map((group) => ({ group })),
    ...[1, 2].map((s) => ({ group: `Control matrix, scene ${s}`, wide: true, rows: Array.from({ length: 16 }, (_, i) => ({ label: `Set ${i + 1}`, keys: [0, 1, 2].map((k) => `s${s}_${(F.MTX + 3 * i + k).toString(16)}`) })) })),
    ...['Variation', 'Equalizer', 'Delay', 'Reverb', 'Free EG'].map((group) => ({ group })), ...[1, 2, 3, 4].map((t) => ({ group: `Track ${t}`, wide: true })),
    ...['Arpeggio / Step sequencer', 'Play effects', 'Pattern'].map((group) => ({ group })), { group: 'Steps', wide: true },
  ],
  groupInfo: {
    'Filter EG': { envelope: adsr() }, 'Amp EG': { envelope: adsr() }, 'Pitch EG': { envelope: false },
    'Control matrix, scene 1': MATRIX, 'Control matrix, scene 2': MATRIX,
    Equalizer: { eq: { bands: [{ type: 'lowshelf', freq: 'eq0', gain: 'eq1' }, { type: 'peak', freq: 'eq2', gain: 'eq3', q: 'eq4' }, { type: 'highshelf', freq: 'eq5', gain: 'eq6' }], range: 12 } },
    'Free EG': { note: 'Four curves over the Length, each for one parameter of the scenes.' },
    ...Object.fromEntries([0, 1, 2, 3].map((t) => [`Track ${t + 1}`, { draw: drawTrack(t), note: CURVE }])),
    Pattern: { note: 'The voice\'s own pattern. The 128 user patterns have a page of their own.' }, Steps: STEPS,
  },
  name: F.nameOf, setName: F.setName, category: TR.category,
  nameField: { length: F.NAME_LEN, label: 'Voice name', get: F.nameOf, set: F.setName, help: '10 characters: letters, digits, signs and spaces.', send: (d, ctx, before) => F.nameChanges(ctx, d, before) },
  note: 'Live over MIDI. Store keeps the voice.',
  sendAll: { label: 'Send to AN1x', title: 'Send the whole voice to what plays now (about 0.7 s); no memory is changed', build: (d, ctx) => F.editDumps(ctx, d) },
  actions: [
    { label: 'Scene 1 → 2', title: 'Copy scene 1 to scene 2', run: copyScene(0) }, { label: 'Scene 2 → 1', title: 'Copy scene 2 to scene 1', run: copyScene(1) }, { label: 'Swap scenes', title: 'Exchange the two scenes', run: swapScenes },
    ...[0, 1].map((s) => ({ label: `Mix → scene ${s + 1}`, title: `Put the mix of the two scenes that plays now into scene ${s + 1}`, needs: 'reply', disabled: mixing, run: keepMix(s) })),
  ],
  toSyx: (d, ctx) => F.editDumps(ctx, d),
  fromSyx: (msgs) => {
    const all = msgs.map(F.parseDump).filter(Boolean), one = all.find((x) => x.kind === 'voice');
    if (one) return Uint8Array.from(one.data);
    const parts = all.filter((x) => x.kind === 'edit');
    if (!parts.some((x) => x.at === 0)) return null;
    const d = F.voiceInit();
    for (const x of parts) d.set(x.data, x.at);
    return d;
  },
  receive: receiveVoice,
  slots: {
    label: 'Voice', banks: [[0, 'Voices']], count: 128, slotLabel: (_b, i) => number(i), name: F.nameOf, writable: () => true, namesOnOpen: false,
    fetch: (api, _b, i) => read(api, F.addressOf.voice(i)),
    recall: (_b, i, ctx) => { readAgain(ctx, 400); return [0xc0 | ctx.channel, i]; },
    store: (_b, i, ctx, d) => F.dumpMsg(ctx, F.addressOf.voice(i), d),
    stored: async (api, _b, i, d) => same(await read(api, F.addressOf.voice(i)), d),
    note: () => 'Edit reads a memory into this page; Send to AN1x plays it. Play selects the voice on the unit and reads it from there. Store does not change what plays.',
  },
  toCommon: TR.toCommon, fromCommon: TR.fromCommon,
};

const PATTERN = {
  key: 'pattern', page: 'Step patterns', icon: '▦', label: 'Step pattern', size: F.SEQ_SIZE, notLive: true, mainlib: false,
  init: F.patternInit, fetch: (api) => read(api, F.addressOf.pattern(0)), params: F.PATTERN_PARAMS,
  layout: [{ group: 'Pattern' }, { group: 'Steps', wide: true }], groupInfo: { Steps: STEPS },
  note: 'The 128 user patterns. Store keeps one; voices select them by key (Keyboard Mode "select").',
  sendAll: { label: 'Put into the voice', title: 'Make it the pattern of the voice that plays now', build: (d, ctx) => F.dumpMsg(ctx, F.BLOCKS[3][0], d) },
  actions: [{ label: 'Take from the voice', title: 'Copy the pattern of the voice that plays now to this page', needs: 'reply', run: async (api) => { try { api.setData(await read(api, F.BLOCKS[3][0])); } catch (err) { api.g.error?.(err, 'Read the pattern'); } } }],
  toSyx: (d, ctx) => F.dumpMsg(ctx, F.addressOf.pattern(0), d),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === 'pattern' || (m?.kind === 'edit' && m.at === F.SEQ)); return x ? Uint8Array.from(x.data) : null; },
  slots: {
    label: 'Pattern', banks: [[0, 'User patterns']], count: 128, slotLabel: (_b, i) => F.patternText(i), scannable: () => false, writable: () => true,
    fetch: (api, _b, i) => read(api, F.addressOf.pattern(i)), store: (_b, i, ctx, d) => F.dumpMsg(ctx, F.addressOf.pattern(i), d),
    stored: async (api, _b, i, d) => same(await read(api, F.addressOf.pattern(i)), d),
  },
};

const SYSTEM = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true, mainlib: false,
  init: F.systemInit, fetch: (api) => read(api, F.addressOf.system()), params: F.SYSTEM_PARAMS, sendParam: F.sendSystemParam,
  layout: ['Keyboard', 'MIDI', 'Controllers', 'Assignable knobs'].map((group) => ({ group })),
  groupInfo: { Controllers: { note: 'The controller number each one sends and is known by.' } },
  note: 'Live over MIDI.',
  sendAll: { label: 'Send to AN1x', title: 'Send all system settings', build: (d, ctx) => F.dumpMsg(ctx, F.addressOf.system(), F.systemToSend(d, ctx)) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, F.addressOf.system(), d), fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === 'system'); return x ? Uint8Array.from(x.data) : null; },
  receive: (raw, d) => {
    const x = F.parseDump(raw), m = x ? null : F.parseChange(raw);
    if (x?.kind === 'system') return Uint8Array.from(x.data);
    if (!m?.system) return null;
    const out = Uint8Array.from(d);
    out.set(m.bytes, m.at);
    return out;
  },
  multi: {
    label: 'Scenes', count: 2, section: (i) => `scene${i + 1}`, partLabel: (i) => `Scene ${i + 1}`, columns: [{ label: 'MIDI channel', params: ['Receive Channel'], role: 'channel' }],
    channels: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]),
    note: 'In a voice whose Layer Mode is dual or split each scene plays on its own channel; in the others scene 1\'s channel plays both.',
  },
};

// ------------------------------------------------------------------ dumps and files
const step = (label, group, a, seconds) => ({ label, group, entry: group, seconds, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, a), accept: isBlock(a) });
function libraryItems(msgs) {
  const out = [], edit = [];
  msgs.forEach((m, i) => {
    const x = F.parseDump(m);
    if (x?.kind === 'voice') out.push({ key: `voice-${x.no}`, label: `Voice ${number(x.no)}`, name: F.nameOf(x.data), object: 'voice', msgs: [m], bank: 0, slot: x.no });
    else if (x?.kind === 'pattern') out.push({ key: `pattern-${x.no}`, label: `Pattern ${F.patternText(x.no)}`, name: '', object: 'pattern', msgs: [m], bank: 0, slot: x.no });
    else if (x?.kind === 'system') out.push({ key: 'system', label: 'System', name: '', object: 'system', msgs: [m] });
    else if (x?.kind === 'edit') {
      if (x.at === 0 || !edit.length) { edit.push({ key: `edit-${edit.length}`, label: 'Current voice', name: '', object: null, msgs: [] }); out.push(edit.at(-1)); }
      const e = edit.at(-1);
      e.msgs.push(m);
      if (x.at === 0) { e.object = 'voice'; e.name = F.nameOf(x.data); }
    } else out.push({ key: `other-${i}`, label: 'Other message', name: '', object: null, msgs: [m] });
  });
  return out;
}
/** Two messages of the maker's for service use: a test mode and a copy of the display. */
const neverSend = (raw) => (raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x18 ? 'a service message' : null);
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && raw[3] === F.MODEL && (raw[2] & 0xf0) < 0x20 && (!!F.parseDump(raw) || !!F.parseChange(raw));

export default {
  coverage: 'Edits the AN1x live: voices with both scenes, effects, Free EG, arpeggio and step sequencer, the 128 voice memories, the 128 user patterns and the system settings. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 },
  minGap: 5, gapAfter: F.gapAfter,
  unitSetup: [
    { name: 'Device Number', value: 'all, or this editor\'s device number', where: 'UTILITY SETUP, DeviceNo', need: 'everything this editor does.', required: true, more: 'all as delivered. off: the AN1x neither answers nor takes a change.' },
    { name: 'Receive Channel', value: 'this editor\'s channel', where: 'UTILITY SETUP, Rx Ch', when: 'for Play', need: 'Play in the voice list and playing notes.' },
  ],
  recognise: isOwn, isOwn,
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === F.MODEL,
  simulate: an1xSimulator, neverSend, skipOnSend: neverSend,
  requests: [
    { label: 'Current voice, common', bytes: (ctx) => F.askDump(ctx, F.BLOCKS[0][0]) }, { label: 'Voice 001', bytes: (ctx) => F.askDump(ctx, F.addressOf.voice(0)) },
    { label: 'Pattern Usr001', bytes: (ctx) => F.askDump(ctx, F.addressOf.pattern(0)) }, { label: 'System', bytes: (ctx) => F.askDump(ctx, F.addressOf.system()) },
  ],
  fullDump: [
    step('System', 'System', F.addressOf.system(), 0.1), // not the voice being edited: its scene requests need the care of readEdit
    ...Array.from({ length: 128 }, (_, i) => step(`Voice ${number(i)}`, 'Voices', F.addressOf.voice(i), 0.7)), ...Array.from({ length: 128 }, (_, i) => step(`Pattern ${F.patternText(i)}`, 'User patterns', F.addressOf.pattern(i), 0.1)),
  ],
  libraryItems, objects: [VOICE, PATTERN, SYSTEM],
};
