// The editor of the VL1, VL7 and VL1-m: one format (docs/devices/yamaha-vl1.md, docs/devices/yamaha-vl7.md). Live over MIDI: the voice being
// played (common settings, effects, the VL elements with every parameter of the acoustic model) and the system; the voice memories; the
// two Internal micro tunings; the VL1-m's program change table.
//   vlEditor({ id, name, elements, banks, table, os, where })
// elements 1 (VL7) or 2; banks of 16 voices; table: it has the program change table; os: the settings and texts come from the unit's own
// OS (the VL1), else from Yamaha's MIDI document for the three; without: system settings the unit does not have; where: the panel steps.

import * as F from './yamaha-vl1-format.js';
import { vlSimulator } from './yamaha-vl1-sim.js';
import { voiceTranslator } from './yamaha-vl1-translate.js';
import { loadObject } from '../generic/objects.js';
import { programList } from '../generic/program-list.js';

const { EDIT, EL, NAME_LEN } = F;
const BANK = 16;
export const slotText = (i) => `${'ABCDEFGH'[i >> 4]}${String((i & 15) + 1).padStart(2, '0')}`;
const TIMEOUT = 5000;

// ------------------------------------------------------------------ reading
const isDump = (kind, type, no) => (raw) => { const m = F.parseDump(raw); return !!m && m.kind === kind && (kind === 'system' || kind === 'program' || (kind === 'voice' && type === EDIT ? m.type === EDIT : m.type === type && m.no === no)); };
async function read(api, kind, type = 0, no = 0) {
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, type, no)), { match: (_m, raw) => isDump(kind, type, no)(raw), timeout: TIMEOUT });
  return Uint8Array.from(F.parseDump(r.raw ?? r).data);
}

// ------------------------------------------------------------------ choices that load other values into the voice: the page reads it again
const OPEN = new WeakMap(); // objectData (ctx.data) -> { g, obj, timer }
function follow(api, obj) { if (!OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, obj, timer: 0 }); }
function readAgain(ctx, ms) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => {
    o.g.setBusy?.(1, 'Reading the voice');
    loadObject(o.g, o.obj).catch((err) => o.g.error?.(err, 'Read the voice')).finally(() => o.g.setBusy?.(0));
  }, ms);
}
const LOADS = new Set([F.MOD, F.FBD, F.REV]);
function sendVoice(p, v, d, ctx) {
  if (p.msg.type === F.COMMON && LOADS.has(p.msg.at)) readAgain(ctx, 300);
  return F.sendVoiceParam(p, v, d, ctx);
}

// ------------------------------------------------------------------ libraries and the complete dump
const libraryItems = (unit) => (msgs) => msgs.map((m, i) => {
  const x = F.parseDump(m);
  if (!x) return { key: `other-${i}`, label: 'Other message', name: '', object: null, msgs: [m] };
  const d = Uint8Array.from(x.data);
  if (x.kind === 'system') return { key: 'system', label: 'System', name: '', object: 'system', msgs: [m] };
  if (x.kind === 'tuning') return { key: `tuning-${x.no}`, label: `Micro tuning I-${x.no + 1}`, name: F.textAt(d, 256, NAME_LEN), object: 'tuning', msgs: [m], ...(x.no < 2 ? { bank: 0, slot: x.no } : {}) };
  if (x.kind === 'program') return unit.table ? { key: 'program', label: 'Program change table', name: '', object: 'program', msgs: [m] } : { key: `other-${i}`, label: 'VL1-m program change table', name: '', object: null, msgs: [m] };
  if (x.type === EDIT) return { key: 'voice', label: 'Current voice', name: F.voiceName(d), object: 'voice', msgs: [m] };
  return { key: `voice-${x.no}`, label: `Voice ${slotText(x.no)}`, name: F.voiceName(d), object: 'voice', msgs: [m], bank: x.no >> 4, slot: x.no & 15 };
});
const fromFile = (kind, size) => (msgs) => { const m = msgs.map(F.parseDump).find((x) => x?.kind === kind); return !m ? null : size ? F.fitVoice(m.data, size) : Uint8Array.from(m.data); };
const step = (label, group, kind, type = 0, no = 0) => ({
  label, group, entry: group, seconds: (F.ANSWER_MS[kind] + 350) / 1000, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, type, no), accept: isDump(kind, type, no),
});
const fullDump = (unit) => [
  step('System', 'System', 'system'), step('Current voice', 'Current voice', 'voice', EDIT),
  ...[0, 1].map((i) => step(`Micro tuning I-${i + 1}`, 'Micro tunings', 'tuning', 0, i)),
  ...(unit.table ? [step('Program change table', 'Program change table', 'program')] : []),
  ...Array.from({ length: unit.banks * BANK }, (_, i) => step(`Voice ${slotText(i)}`, `Voices ${slotText(i)[0]}`, 'voice', 0, i)),
];

/** Messages no voice needs: one opens a mode of the unit's own (docs/devices/yamaha-vl1.md). */
const neverSend = (raw) => (raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x18 ? 'a message for the factory' : null);

// ------------------------------------------------------------------ pages
const elementName = (unit, e) => ({
  length: NAME_LEN, label: unit.elements > 1 ? `Element ${e + 1} name` : 'Element name', section: `e${e + 1}`, card: 'Name', part: e, help: '10 characters: letters, digits, signs and spaces.',
  get: (d) => F.textAt(d, EL[e] + F.ELE_NAME, NAME_LEN), set: (d, s) => F.setText(d, EL[e] + F.ELE_NAME, NAME_LEN, s),
  send: (d, ctx, before) => F.nameChanges(ctx, d, before, EL[e] + F.ELE_NAME, F.ELEMENT, e, F.ELE_NAME, NAME_LEN),
});
const NO_SCREEN = 'The VL1 has no screen for it.';
// attack rate 1 to level 1, attack rate 2 to the top, decay to the sustain level, release
const envelope = (a1, l1, a2, decay, sustain, release) => (ps) => {
  const e = /^e\d_/.exec(ps[0]?.key ?? '')?.[0];
  return e ? { rates: [a1, a2, decay, release].map((o) => e + o), levels: [e + l1, 1, e + sustain, 0], start: 0, sustain: 2 } : false;
};
const groupInfo = (unit) => ({
  'Pressure EG': { envelope: envelope(900, 909, 918, 927, 936, 945) },
  'Amplitude & Filter EG': { envelope: envelope(1025, 1030, 1035, 1040, 1045, 1050) },
  ...(unit.os ? { 'Voice categories': { note: `Stored with the voice. ${NO_SCREEN}` } } : {}),
  Horn: { note: `A horn at the end of the pipe, in place of its short length.${unit.os ? ` ${NO_SCREEN}` : ''}` },
  ...Object.fromEntries(['Pipe/String', 'Driver', 'Outputs and tap', 'Reed', 'Embouchure', 'Beat', 'Pipe/String length'].map((k) => [k, { note: `The acoustic model itself.${unit.os ? ` ${NO_SCREEN}` : ''}` }])),
  'Pipe/String length derivative': { note: `How much the pitch moves with the length, per key.${unit.os ? ` ${NO_SCREEN}` : ''}` },
});

/** Play on the VL1-m: its program change table says which program number calls a voice. A voice no number calls is sent as the voice that plays. */
async function playByTable(api, obj, voice) {
  const own = api.g.objectData?.program ?? await read(api, 'program'), n = own.indexOf(voice);
  if (n >= 0) { readAgain(api.ctx, 1200); api.send([0xc0 | api.ctx.channel, n]); return; }
  const d = await read(api, 'voice', 0, voice);
  api.send(F.dumpMsg(api.ctx, 'voice', d, EDIT, 0));
  readAgain(api.ctx, 1500);
}

// ------------------------------------------------------------------ what a unit has of the format
/** The voice parameters of a unit: without element 2 and its settings on the VL7; what Yamaha's document calls reserve only on the VL1. */
function voiceParams(unit) {
  let list = F.VOICE_PARAMS;
  if (!unit.os) list = list.filter((p) => !(p.group === 'Voice categories' || /^mod3_6[56]$/.test(p.key)));
  if (unit.elements === 1) list = list.filter((p) => (p.msg.type === F.ELEMENT ? p.msg.element === 0 : !F.TWO_ELEMENTS.has(p.msg.at)));
  return list;
}
const layout = (params) => {
  const has = new Set(params.map((p) => p.key)), groups = new Set(params.map((p) => p.group));
  return F.LAYOUT.filter((l) => groups.has(l.group)).map((l) => (l.rows ? { ...l, rows: l.rows.map((r) => ({ ...r, keys: r.keys.filter((k) => has.has(k)) })) } : l));
};
const sections = (unit) => F.SECTIONS.filter(([key]) => unit.elements > 1 || !/2$/.test(key)).map(([key, label]) => ({ key, label: unit.elements > 1 ? label : label.replace(/^Element 1:? (.)/, (_, c) => c.toUpperCase()).replace(/^Setting$/, 'Element') }));

function voiceObject(unit) {
  const { name: NAME, elements } = unit, SIZE = elements > 1 ? F.VOICE_SIZE : F.ONE_SIZE, params = voiceParams(unit);
  const readOne = async (api, type, no) => F.fitVoice(await read(api, 'voice', type, no), SIZE);
  const obj = {
    key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: SIZE, autoLoad: true, cols: 3,
    init: () => F.fitVoice(F.voiceInit(), SIZE), fetch: (api) => { follow(api, obj); return readOne(api, EDIT, 0); }, params, sendParam: sendVoice, layout: layout(params), groupInfo: groupInfo(unit),
    sections: sections(unit), sectionLabel: 'Page',
    name: F.voiceName, setName: F.setName, namesFrom: ['tuning'],
    nameField: [{
      length: NAME_LEN, label: 'Voice name', get: F.voiceName, set: F.setName, help: '10 characters: letters, digits, signs and spaces.',
      send: (d, ctx, before) => F.nameChanges(ctx, d, before, 0, F.COMMON, 0, 0, NAME_LEN),
    }, ...Array.from({ length: elements }, (_, e) => elementName(unit, e))],
    note: `Live over MIDI. Store keeps the voice (${unit.os ? 'UTILITY, Miscellaneous: ' : ''}Memory Protect off).${elements > 1 ? ' Voice Mode Single plays element 1 only.' : ''}`,
    sendAll: { label: `Send to ${NAME}`, title: `Send the whole voice to what plays now (about ${elements > 1 ? '1' : 'half a'} s); no memory is changed`, build: (d, ctx) => F.dumpMsg(ctx, 'voice', d, EDIT, 0) },
    toSyx: (d, ctx) => F.dumpMsg(ctx, 'voice', d, EDIT, 0),
    fromSyx: fromFile('voice', SIZE),
    receive: (raw, d) => {
      const x = F.parseDump(raw);
      const out = Uint8Array.from(d);
      if (x?.kind === 'voice' && x.type === EDIT) { out.set(x.data.slice(0, SIZE)); return out; } // a voice of one element leaves the second as it is
      const m = F.parseChange(raw), at = m ? F.placeOf(m) : -1;
      if (at < 0 || at >= SIZE) return null;
      out.set(m.bytes, at);
      return out;
    },
    slots: {
      label: 'Voice', banks: Array.from({ length: unit.banks }, (_, i) => [i, 'ABCDEFGH'[i]]), count: () => BANK, slotLabel: (b, i) => slotText(b * BANK + i), name: F.voiceName, writable: () => true, namesOnOpen: false,
      fetch: (api, b, i) => readOne(api, 0, b * BANK + i),
      recall: (b, i, ctx) => { readAgain(ctx, 1200); return [0xc0 | ctx.channel, b * BANK + i]; },
      store: (b, i, ctx, d) => F.dumpMsg(ctx, 'voice', d, 0, b * BANK + i),
      stored: async (api, b, i, d) => { const kept = await readOne(api, 0, b * BANK + i); return kept.every((x, k) => x === d[k]); },
      ...(unit.table ? { play: (api, b, i) => playByTable(api, obj, b * BANK + i) } : {}),
      note: () => `Edit reads a memory into this page; Send to ${NAME} plays it. Play chooses the voice on the unit and reads it from there.`,
    },
    multi: elements < 2 ? undefined : {
      label: 'Elements', count: 2, section: (i) => `e${i + 1}`, partLabel: (i) => `Element ${i + 1}`,
      columns: [{ label: 'Name', role: 'name' }, { label: 'MIDI channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan L', params: ['Pan L'] }, { label: 'Pan R', params: ['Pan R'] }, { label: 'Note shift', params: ['Note Shift'] }, { label: 'Detune', params: ['Detune'] }],
      mode: { param: 'Key Mode', value: F.PART, note: 'With this Key Mode both elements play on the unit\'s receive channel. Key Mode Part gives each element its own channel.', button: 'Set Key Mode to Part' },
    },
    ...voiceTranslator(unit),
  };
  return obj;
}

/** The system settings of a unit; the help names the VL1's own panel only there. */
const systemParams = (unit) => F.SYSTEM_PARAMS.filter((p) => !unit.without?.includes(p.offset))
  .map((p) => (!unit.os && p.offset === 38 ? { ...p, help: 'All: the unit answers whatever this editor\'s device number is. Set on the unit.' } : p));

const systemObject = (unit) => ({
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true,
  init: F.systemInit, fetch: (api) => read(api, 'system'), params: systemParams(unit), sendParam: F.sendSystemParam,
  nameField: { length: F.GREETING_LEN, label: 'Greeting', get: (d) => F.textAt(d, 0, F.GREETING_LEN), set: (d, s) => F.setText(d, 0, F.GREETING_LEN, s), help: '20 characters: shown when the unit is switched on.', send: (d, ctx, before) => F.nameChanges(ctx, d, before, 0, F.SYSTEM, 0, 0, F.GREETING_LEN) },
  note: 'Live over MIDI.',
  sendAll: { label: `Send to ${unit.name}`, title: 'Send all system settings (Memory Protect must be off)', build: (d, ctx) => F.dumpMsg(ctx, 'system', F.systemToSend(d, ctx)) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, 'system', d), fromSyx: fromFile('system'),
  receive: (raw, d) => {
    const m = F.parseChange(raw);
    if (m?.type !== F.SYSTEM || m.at >= F.SYSTEM_SIZE) return null;
    const out = Uint8Array.from(d);
    out.set(m.bytes, m.at);
    return out;
  },
});

const voiceNumber = (v) => `${String(v + 1).padStart(3, '0')} (${slotText(v)})`;
const PROGRAM = {
  key: 'program', page: 'Program table', icon: '⇄', label: 'Program change table', size: F.TABLE_SIZE, autoLoad: true, mainlib: false, namesFrom: ['voice'],
  init: F.tableInit, fetch: (api) => read(api, 'program'),
  params: Array.from({ length: F.TABLE_SIZE }, (_, i) => ({
    key: `p${i}`, label: `Program ${i + 1}`, group: `Programs ${(i & ~15) + 1}-${(i | 15) + 1}`, offset: i, size: 1, min: 0, max: 127,
    ...programList({ object: 'voice', count: 128, label: voiceNumber, slot: (v) => [v >> 4, v & 15] }),
  })),
  sendParam: (p, _v, d, ctx) => F.change(ctx, F.TABLE, 0, p.offset, [d[p.offset]]),
  note: 'The voice each MIDI program change calls. Live over MIDI.',
  sendAll: { label: 'Send to VL1-m', title: 'Send the whole table (Memory Protect must be off)', build: (d, ctx) => F.dumpMsg(ctx, 'program', d) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, 'program', d), fromSyx: fromFile('program'),
  receive: (raw, d) => {
    const m = F.parseChange(raw), x = F.parseDump(raw);
    if (x?.kind === 'program') return Uint8Array.from(x.data);
    if (m?.type !== F.TABLE || m.at >= F.TABLE_SIZE) return null;
    const out = Uint8Array.from(d);
    out[m.at] = m.bytes[0];
    return out;
  },
};

const TUNING = {
  key: 'tuning', page: 'Micro tuning', icon: '♯', label: 'Micro tuning', size: F.TUNING_SIZE, notLive: true, mainlib: false,
  init: F.tuningInit, fetch: (api) => read(api, 'tuning', 0, 0), params: F.TUNING_PARAMS,
  name: (d) => F.textAt(d, 256, NAME_LEN), setName: (d, s) => F.setText(d, 256, NAME_LEN, s),
  nameField: { length: NAME_LEN, label: 'Name', get: (d) => F.textAt(d, 256, NAME_LEN), set: (d, s) => F.setText(d, 256, NAME_LEN, s), help: '10 characters: letters, digits, signs and spaces.' },
  note: 'A pitch per key: a note and cents, in steps of 1.17 cent. Store into Internal 1 or 2, then choose it for an element of a voice.',
  toSyx: (d, ctx) => F.dumpMsg(ctx, 'tuning', d), fromSyx: fromFile('tuning'),
  slots: {
    label: 'Micro tuning', banks: [[0, 'Internal'], [1, 'Preset']], count: (b) => (b ? 84 : 2), slotLabel: (b, i) => (b ? `P-${String(i + 1).padStart(2, '0')}` : `I-${i + 1}`), writable: (b) => b === 0, autoNames: [0],
    names: (b) => (b ? F.TUNING_NAMES : null), name: (d) => F.textAt(d, 256, NAME_LEN),
    fetch: (api, b, i) => read(api, 'tuning', 0, b ? i + 2 : i), store: (_b, i, ctx, d) => F.dumpMsg(ctx, 'tuning', d, 0, i),
    stored: async (api, _b, i, d) => { const kept = await read(api, 'tuning', 0, i); return kept.every((x, k) => x === d[k]); },
  },
};

/** Which unit a dump is from: the voices of the VL7 are shorter (one element), the VL1-m alone has a program change table. The voices of the VL1 and
 *  the VL1-m, and the system and micro tunings of all three, are the same messages. */
const isOne = (m) => m.kind === 'voice' && m.data.length === F.ONE_SIZE;
const reads = (unit) => (raw) => {
  const m = F.parseDump(raw);
  if (m) return m.kind === 'system' || (m.kind === 'voice' && isOne(m) === (unit.elements === 1)) || (m.kind === 'program' && unit.elements > 1);
  const c = raw?.[3] === 0x54 ? F.parseChange(raw) : null;
  return !!c && (c.type === F.TABLE ? !!unit.table : unit.elements > 1 || c.type !== F.ELEMENT || c.element === 0);
};

export function vlEditor(unit) {
  const voice = voiceObject(unit), all = unit.banks * BANK;
  const at = (page) => (unit.where?.[page] ? { where: unit.where[page] } : {}); // the panel steps, only where a manual or the OS gives them
  return {
    coverage: `Edits the ${unit.name} live: the voice with its controllers, effects and every parameter of ${unit.elements > 1 ? 'both VL elements' : 'its VL element'}, the ${all} voice memories, the system settings, ${unit.table ? 'the program change table, ' : ''}and the two Internal micro tunings.`,
    sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 },
    identity: false,
    minGap: 20,
    gapAfter: F.gapAfter,
    unitSetup: [
      { name: 'Device Number', value: 'All, or this editor\'s device number', ...at('midi'), need: 'everything this editor does.', required: true, ...(unit.os ? { more: 'All as delivered. off: the VL1 neither answers nor takes a change.' } : {}) },
      { name: 'Memory Protect', value: 'off', ...at('protect'), when: 'before storing', need: unit.table ? 'storing voices, and sending system settings, program table, micro tunings.' : 'storing voices, and sending the system settings and micro tunings.', required: true },
      { name: 'Receive Channel', value: 'Omni, or this editor\'s channel', ...at('midi'), when: 'for Play', need: 'Play in the voice list and playing notes.' },
    ],
    recognise: reads(unit),
    ...(unit.table ? { prefer: (msgs) => (msgs.some((m) => F.parseDump(m)?.kind === 'program') ? 2 : 1) } : {}),
    isOwn: (raw) => !!F.parseDump(raw) || !!F.parseChange(raw),
    isRequest: (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a,
    simulate: () => vlSimulator(unit),
    neverSend, skipOnSend: neverSend,
    requests: [
      { label: 'Current voice', bytes: (ctx) => F.askDump(ctx, 'voice', EDIT) }, { label: 'Voice A01', bytes: (ctx) => F.askDump(ctx, 'voice', 0, 0) },
      { label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, ...(unit.table ? [{ label: 'Program change table', bytes: (ctx) => F.askDump(ctx, 'program') }] : []), { label: 'Micro tuning I-1', bytes: (ctx) => F.askDump(ctx, 'tuning', 0, 0) },
    ],
    fullDump: fullDump(unit), libraryItems: libraryItems(unit),
    objects: [voice, systemObject(unit), ...(unit.table ? [PROGRAM] : []), TUNING],
  };
}
