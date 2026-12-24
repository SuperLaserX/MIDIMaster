// Yamaha VL70-m Virtual Acoustic Tone Generator (V1.11): queue row 86. Live over MIDI: the voice it plays (its settings, effects and
// the whole VL element), the memories Custom and Internal, the presets, and the system, in the sound module modes VOICE and VL-XG.
// docs/devices/yamaha-vl70m.md.

import * as F from './yamaha-vl70m-format.js';
import { PRESETS } from './yamaha-vl70m-data.js';
import { vl70Simulator } from './yamaha-vl70m-sim.js';
import { voiceToCommon, voiceFromCommon } from './yamaha-vl70m-translate.js';
import { isTestStart } from './yamaha-xg-core.js';
import { loadObject, isEcho } from '../generic/objects.js';

const { VOICE, VLXG, MODE_AT, PART_AT, PART, PART9, ELEMENT } = F;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const eq = (a, b) => a.every((x, i) => x === b[i]);
const bytes = (raw) => Array.from(raw);
const n3 = (i) => String(i + 1).padStart(3, '0');
const isBulk = (addr) => (raw) => { const m = F.parse(raw); return !!m?.bulk && eq(m.addr, addr); };
const isParam = (addr) => (raw) => { const m = F.parse(raw); return !!m && !m.bulk && eq(m.addr, addr); };
// After a dump its display shows it for 1.8 s: a request waits that long for its answer.
const SLOW = 5000, DUMP_SECONDS = 1.9;
// Its dump task waits, above every other task, for that display: when the display is being redrawn at that moment (about 20 to 40 ms
// after any message), the unit stops for good. So a dump is asked for after QUIET ms without a message; the client
// sends nothing else until it has arrived.
const QUIET = 150;
let lastSent = 0; // when the last message was over on the cable (gapAfter sees each one)
const wire = (b) => Math.ceil(b.length * 0.32); // ms at the MIDI speed: the client counts a pause from the start of a message

// ------------------------------------------------------------------ reading
/** One value: { data, model }. */
async function ask(api, addr) {
  const r = await api.g.client.request(Uint8Array.from(F.askParam(api.ctx, addr)), { match: (_m, raw) => isParam(addr)(raw), timeout: SLOW });
  return F.parse(r.raw ?? r);
}
/** What tells the sound module: the model the unit answers with. */
async function readMode(api) { return (await ask(api, [0, 0, 6])).model === F.XG_MODEL ? VLXG : VOICE; }
/** VL-XG: the part number set on the unit; it answers 7F for the other parts. */
async function readPart(api, first = 0) {
  for (const p of [first, ...Array.from({ length: 16 }, (_, i) => i).filter((i) => i !== first)]) if ((await ask(api, [8, p, 5])).data[0] < 2) return p;
  return 0;
}
async function readSystem(api) {
  const d = F.systemInit();
  for (const [l] of F.SYSTEM_ADDR) d.set((await ask(api, [0, 0, l])).data, l);
  d[MODE_AT] = await readMode(api);
  d[PART_AT] = d[MODE_AT] === VLXG ? await readPart(api, api.g.objectData.system?.[PART_AT]) : 0;
  return d;
}
/** The mode and part as they are now, into the System page. */
async function readPlace(api) {
  const g = api.g, old = g.objectData.system, d = Uint8Array.from(old ?? F.systemInit());
  d[MODE_AT] = await readMode(api);
  d[PART_AT] = d[MODE_AT] === VLXG ? await readPart(api, d[PART_AT]) : 0;
  if (!old || d[MODE_AT] !== old[MODE_AT] || d[PART_AT] !== old[PART_AT]) { g.objectData.system = d; g.emit('object', 'system'); }
  return d;
}
/** The voice that plays: every value a request of its own (about 3 s), the VL element as a dump (2.3 s). */
async function readVoice(api) {
  const g = api.g, sys = await readPlace(api), d = F.voiceInit(), xg = sys[MODE_AT] === VLXG, ctx = { ...api.ctx, data: { ...g.objectData, system: sys } };
  const list = F.VOICE_READ.filter(([, , , mode]) => mode === undefined || !xg);
  for (const [i, [addr, at, n]] of list.entries()) {
    if (i % 20 === 0) g.setBusy?.(1, `Reading the voice (${Math.round((i / list.length) * 100)}%)`);
    d.set((await ask(api, F.onPart(addr, ctx))).data.slice(0, n), at);
  }
  g.setBusy?.(1, 'Reading the voice: VL element');
  d.set((await dump(api, [0x20, 0, 0])).data, ELEMENT);
  if (xg) F.setName(d, xgName(d));
  return d;
}
async function dump(api, addr) {
  const left = lastSent + QUIET - Date.now();
  if (!api.g.demo && left > 0) await pause(left);
  const r = await api.g.client.request(Uint8Array.from(F.askBulk(api.ctx, addr)), { match: (_m, raw) => isBulk(addr)(raw), timeout: SLOW });
  return F.parse(r.raw ?? r);
}
const programText = (d, ctx) => { const p = F.VOICE_PARAMS.find((x) => x.key === 'program'); return p.dynamic(d, ctx).options.find(([v]) => v === d[PART + 3])?.[1].slice(4) ?? ''; };
const XG_CTX = { data: { system: Uint8Array.from({ length: F.SYSTEM_SIZE }, (_, i) => (i === MODE_AT ? VLXG : 0)) } };
const xgName = (d) => programText(d, XG_CTX);

// ------------------------------------------------------------------ choices that load a voice or an element: the page reads it again
const OPEN = new WeakMap(); // objectData (ctx.data) -> { g, timer }
function follow(api) { if (!OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timer: 0 }); }
function readAgain(ctx, ms = 400) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => {
    o.g.setBusy?.(1, 'Reading the voice');
    loadObject(o.g, VOICE_OBJECT).catch((err) => o.g.error?.(err, 'Read the voice')).finally(() => o.g.setBusy?.(0));
  }, ms);
}
function sendVoice(p, v, d, ctx) {
  if (p.kind === 'voice' || p.kind === 'element') readAgain(ctx);
  return F.sendVoiceParam(p, v, d, ctx);
}

// ------------------------------------------------------------------ memories
const BANKS = F.BANK_NAMES.map((n, i) => [i, n]); // the number is the Bank Select LSB
/** Choose a voice on the unit, as the page's lists do. */
const choose = (bank, slot, ctx) => [[1, 33], [2, bank], [3, slot]].map(([l, v]) => F.setMsg(ctx, F.onPart([8, 0, l], ctx), [v]));
/** A voice of a bank: the unit plays it, and the page reads what it plays (a memory's own dump lacks the VL element). */
async function readSlot(api, bank, slot) {
  for (const m of choose(bank, slot, api.ctx)) await api.g.client.send(Uint8Array.from(m));
  await (api.g.demo ? null : pause(300));
  return readVoice(api);
}
const slotName = async (api, bank, slot) => { const { data } = await dump(api, F.MEMORY[bank].addr(slot)); return String.fromCharCode(...data.slice(0, F.NAME_LEN).map((c) => (c < 32 || c > 126 ? 32 : c))).trimEnd(); };

// ------------------------------------------------------------------ the sound module
async function changeModule(api) {
  const { g } = api;
  const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(api.data[MODE_AT]), options: [['0', 'VOICE'], ['1', 'VL-XG']].map(([value, label]) => ({ value, label })) }], 'Change',
    'The VL70-m loads another voice and sets its effects to the start values of the mode: store what you want to keep first.');
  if (!r) return;
  await g.client.send(Uint8Array.from(F.modeMsg(api.ctx, Number(r.mode))));
  await (g.demo ? null : pause(600));
  api.setData(await readSystem(api));
  g.loadedKeys?.delete('voice'); delete g.objectData.voice; g.emit('object', 'voice');
  if (g.objectData.system[MODE_AT] !== Number(r.mode)) api.toast('The VL70-m did not change its sound module.', 'warn', 6000);
}

// ------------------------------------------------------------------ libraries and the complete dump
const GROUPS = { system: 'System', voice: 'Current voice', cus: 'Custom voices', int: 'Internal voices' };
function libraryItems(msgs) {
  const items = new Map();
  const add = (key, label, object, m, more = {}) => { if (!items.has(key)) items.set(key, { key, label, name: '', object, msgs: [], ...more }); items.get(key).msgs.push(m); };
  for (const m of msgs) {
    const a = F.parse(m)?.addr;
    if (!a) { add('other', 'Other messages', null, m); continue; }
    if (a[0] === 0x40) add(`int-${a[2]}`, `Internal ${n3(a[2])}`, 'voice', m, { bank: F.INT, slot: a[2] });
    else if (a[0] === 0x30 || a[0] === 0x31) add(`cus-${a[2]}`, `Custom ${n3(a[2])}`, 'voice', m, { bank: F.CUS, slot: a[2] });
    else if (!a[0]) add('system', GROUPS.system, 'system', m);
    else if (F.placeOf(a) >= 0) add('voice', GROUPS.voice, 'voice', m);
    else add('other', 'Other messages', null, m);
  }
  const list = [...items.values()];
  for (const i of list) if (i.object === 'voice') i.name = F.voiceName(fromFile(i.msgs) ?? F.voiceInit());
  return list;
}
function fromFile(msgs) { const r = F.applyVoice(msgs, F.voiceInit()); return r.count ? r.data : null; }
const dumpStep = (group, label, addr, more = {}) => ({
  label, group: GROUPS[group], entry: GROUPS[group], seconds: DUMP_SECONDS, expect: 1, retry: 1, timeout: SLOW, bytes: (ctx) => F.askBulk(ctx, F.onPart(addr, ctx)),
  accept: (raw) => { const m = F.parse(raw); return !!m?.bulk && m.addr[0] === addr[0] && m.addr[2] === addr[2] && ([8, 9].includes(addr[0]) || m.addr[1] === addr[1]); }, ...more,
});
const fullDump = [
  dumpStep('system', 'System', [0, 0, 0]),
  ...F.BLOCKS.map((b, i) => dumpStep('voice', `Current voice, block ${i + 1}`, b.addr, b.mode === undefined ? {} : { silentOk: true })), // not there in VL-XG
  ...Array.from({ length: 6 }, (_, i) => [dumpStep('cus', `Custom ${n3(i)}`, F.MEMORY[F.CUS].addr(i)), dumpStep('cus', `Custom ${n3(i)}, VL element`, F.MEMORY[F.CUS].element(i))]).flat(),
  ...Array.from({ length: 64 }, (_, i) => dumpStep('int', `Internal ${n3(i)}`, F.MEMORY[F.INT].addr(i))),
];

const neverSend = (raw) => (isTestStart(raw) ? 'the message that starts the VL70-m\'s test program' : F.isVl(raw) && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && raw[6] === 0x7f ? 'a message that resets the VL70-m' : null);

// ------------------------------------------------------------------ pages
const NAME = {
  length: F.NAME_LEN, label: 'Voice name', get: F.voiceName, set: (d, name) => F.setName(d, name), help: '8 characters. The sound module VL-XG keeps no name.',
  send: (d, ctx, before) => (F.modeOf(ctx) === VLXG ? null : Array.from({ length: F.NAME_LEN }, (_, i) => i).filter((i) => d[F.NAME + i] !== before?.[F.NAME + i]).map((i) => F.setMsg(ctx, [0x10, 0, i], [d[F.NAME + i]]))),
};
const ELEMENT_NAME = {
  length: 10, label: 'Element name', section: 'vlCtrl', card: 'Name', group: 'Name', help: '10 characters: letters, digits, signs and spaces.',
  get: (d) => F.vlName(d, ELEMENT), set: (d, name) => F.setVlName(d, name, ELEMENT),
  send: (d, ctx, before) => Array.from({ length: 10 }, (_, i) => i).filter((i) => d[ELEMENT + i] !== before?.[ELEMENT + i]).map((i) => F.setMsg(ctx, [0x20, 0, i], [d[ELEMENT + i]])),
};
const HIDDEN_NOTE = { note: 'Kept by the VL70-m, without a screen.' };

const VOICE_OBJECT = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3,
  init: F.voiceInit, fetch: readVoice, params: F.VOICE_PARAMS, sendParam: sendVoice,
  sections: F.SECTIONS.map(([key, label]) => ({ key, label })), sectionLabel: 'Page',
  name: F.voiceName, setName: (d, n) => F.setName(d, n), nameField: [NAME, ELEMENT_NAME], namesFrom: ['voice'],
  groupInfo: { 'Not on the unit\'s screens': HIDDEN_NOTE },
  note: (ctx) => (F.modeOf(ctx) === VLXG
    ? 'Live over MIDI. Sound module VL-XG: a voice of the unit with settings on top, nothing is stored. Change the mode on the System page to edit and store voices.'
    : 'Live over MIDI. Store keeps the voice. An Internal memory keeps the element\'s number and its controllers; a Custom memory keeps the whole VL element, but not the Filter, EG, Vibrato and Pitch EG cards.'),
  sendAll: { label: 'Send to VL70-m', title: 'Send the whole voice to what plays now (about 2 s; an Internal voice from a file 12 s); no memory is changed', build: (d, ctx) => { if (d[F.PARTIAL]) readAgain(ctx, 1500); return F.voiceMessages(d, ctx); } },
  toSyx: (d, ctx) => F.voiceFile(d, ctx).flat(),
  fromSyx: fromFile,
  receive: (raw, d, ctx) => {
    const m = F.parse(raw);
    if (!m || m.addr[0] >= 0x30 || ([8, 9].includes(m.addr[0]) && m.addr[1] !== F.partOf(ctx)) || F.placeOf(m.addr) < 0) return null;
    return F.applyVoice([raw], d).data;
  },
  slots: {
    label: 'Voice', banks: BANKS, count: (bank) => [128, 128, 6, 64][bank], slotLabel: (_b, i) => n3(i), name: F.voiceName,
    names: (bank) => (bank < 2 ? PRESETS[bank] : null),
    writable: (bank) => bank >= F.CUS,
    fetch: readSlot, fetchName: slotName, recall: (bank, slot, ctx) => { readAgain(ctx); return choose(bank, slot, ctx); }, store: (bank, slot, ctx, d) => F.storeMessages(bank, slot, d, ctx),
    note: () => 'Edit plays the voice on the unit and reads it from there.',
  },
  toCommon: voiceToCommon, fromCommon: voiceFromCommon,
};

export default {
  coverage: 'Edits the VL70-m live in both sound modules: the voice with every parameter of the VL element, the 256 preset voices by name, the 6 Custom and 64 Internal memories, and the system with the breath settings. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 },
  minGap: 10,
  gapAfter: (b) => {
    lastSent = Date.now() + wire(b);
    if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return 0;
    if (F.isModeChange(b)) return wire(b) + 600;
    return (b[2] & 0xf0) === 0x10 ? wire(b) + 60 : wire(b); // a change: its redraw is over before a dump can be asked for
  },
  unitSetup: [
    { name: 'RcvSysExcl', value: 'on', where: 'UTIL, SYSTEM, then SEL + to RcvSysExcl', need: 'everything this editor does.', required: true, more: 'On as delivered. Off: the VL70-m neither answers nor takes a change.' },
    { name: 'DevNo.', value: 'all, or this editor\'s device number', where: 'PLAY, then SEL - to DevNo.', need: 'everything this editor does.', required: true },
    { name: 'Host select switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
  ],
  recognise: (raw) => { const m = F.parse(raw); return !!m && (m.model === F.MODEL ? m.addr[0] <= 3 || [8, 9, 0x10, 0x20, 0x30, 0x40].includes(m.addr[0]) || (m.addr[0] === 0x31 && m.addr[2] < 6) : m.addr[0] === 9); },
  isOwn: F.isVl,
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && [F.MODEL, F.XG_MODEL].includes(raw[3]),
  simulate: () => vl70Simulator(),
  neverSend,
  skipOnSend: neverSend,
  requests: [
    { label: 'System', bytes: (ctx) => F.askBulk(ctx, [0, 0, 0]) }, { label: 'Voice: name and level', bytes: (ctx) => F.askBulk(ctx, [0x10, 0, 0]) }, { label: 'VL element', bytes: (ctx) => F.askBulk(ctx, [0x20, 0, 0]) },
    { label: 'Part', bytes: (ctx) => F.askBulk(ctx, F.onPart([8, 0, 0], ctx)) }, { label: 'Custom 001', bytes: (ctx) => F.askBulk(ctx, [0x30, 0, 0]) }, { label: 'Internal 001', bytes: (ctx) => F.askBulk(ctx, [0x40, 0, 0]) },
  ],
  fullDump, libraryItems,
  connectTasks: [{ label: 'Following the VL70-m', run: follow }],
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true,
      init: F.systemInit, fetch: readSystem, params: F.SYSTEM, sendParam: F.sendSystemParam,
      note: 'Live over MIDI. The sound module decides what the Voice page shows.',
      sendAll: { label: 'Send to VL70-m', build: F.systemMessages },
      toSyx: (d, ctx) => F.bulkMsg(ctx, [0, 0, 0], Array.from(d.subarray(0, F.SYSTEM_BYTES))),
      fromSyx: (msgs) => { const r = F.applySystem(msgs, F.systemInit()); return r.count ? r.data : null; },
      actions: [{ label: 'Sound module…', title: 'Change the sound module: VOICE or VL-XG', run: changeModule }],
    },
    VOICE_OBJECT,
  ],
};

export const _test = { F, readSystem, readVoice, readSlot, readMode, readPart, changeModule, slotName, OPEN, follow };
