// Elektron Analog Heat and Analog Heat MKII (OS 1.22): a stereo distortion with an analogue filter. The presets, settings and
// messages: elektron-heat-data.js; the controls: elektron-heat-params.js; docs/devices/elektron-analog-heat.md.
//
// Both units take whole presets and settings as SysEx, controllers and program changes at every port. Requests (names, one
// preset, copy, move, clear) are answered over USB only. No message asks for the sound playing or for the settings.

import { ask, inTurn } from './black-corporation-kx.js';
import { partsDump } from '../generic/partsdump.js';
import * as M from './elektron-heat-data.js';
import * as P from './elektron-heat-params.js';
import { toCommon, fromCommon } from './elektron-heat-translate.js';
import { simulate } from './elektron-heat-sim.js';

const { OP } = M, NAME = 'Analog Heat', USB = /analog heat/i;
const u8 = (m) => Uint8Array.from(m), three = (n) => String(n).padStart(3, '0'), channel = (ctx) => (ctx?.channel ?? 0) & 15;
const NO_ANSWER = `The ${NAME} did not answer. This needs its USB port in both directions, and USB CONFIG on USB MIDI.`;
const answers = (g) => (g.can ? g.can('reply') : true);

// ------------------------------------------------------------------ what the unit sends by itself
const heard = { g: null, off: null, nrpn: null };
/** One controller from the knobs of the unit into the sound; true when it was one of ours. */
function take(g, raw) {
  const d = g.objectData?.sound; if (!d || (raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channel(g.ctx)) return false;
  const [, n, v] = raw;
  if (n === 99) return false;
  if (n === 98) { heard.nrpn = v; return false; }
  if (heard.nrpn !== null && (n === 6 || n === 38)) { const x = M.VALUES.find((y) => y.cc === heard.nrpn); return !!x && (n === 6 ? !!M.takeController(d, x.cc, v) : !!x.lsb && !!M.takeController(d, x.lsb, v)); }
  heard.nrpn = null;
  return !!M.takeController(d, n, v);
}
function follow(g) {
  if (heard.g === g) return;
  heard.off?.(); Object.assign(heard, { g, off: null, nrpn: null });
  if (!g?.transport?.on) return;
  let drawn = null;
  const off = g.transport.on('midi', (raw) => {
    if ((raw[0] & 0xf0) === 0xc0 && (raw[0] & 15) === channel(g.ctx) && !g.job) { g.toast?.(`The ${NAME} plays preset ${three(raw[1] + 1)}.${answers(g) ? ' Press Edit on it to see it here.' : ''}`, 'info', 4000); return; }
    if (take(g, raw)) drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'sound'); }, 80);
  });
  heard.off = () => { off?.(); clearTimeout(drawn); };
}

// ------------------------------------------------------------------ requests over USB
let seq = 0;
const nextSeq = () => (seq = (seq % 0x3fff) + 1);
const asking = (op, data) => M.request(nextSeq(), op, data);
async function rpc(g, op, data = [], timeout = 2500) {
  const msg = asking(op, data), n = seq;
  let m;
  try { m = await ask(g, msg, (raw) => { const a = M.parse(raw); return a?.kind === 'answer' && a.op === op && a.to === n ? a : null; }, timeout); } catch (err) {
    if (err?.cancelled) throw err;
    throw new Error(NO_ANSWER);
  }
  if (!m.ok && op !== OP.ping && op !== OP.version) throw Object.assign(new Error(`The ${NAME} refused this: ${m.text || 'no reason given'}.`), { refused: m.text || 'refused' });
  return m;
}
/** The presets in use: [{ slot, name }], asked for in parts, so that no answer is long. */
async function readList(g) {
  const out = [];
  for (let from = 1; from <= M.SLOTS; from += 32) out.push(...M.listIn((await rpc(g, OP.list, M.body.list(from, Math.min(M.SLOTS + 1, from + 32)))).body));
  return out;
}
async function readSlot(g, slot) {
  const { id } = await rpc(g, OP.open, M.body.open(slot));
  try {
    const { body } = await rpc(g, OP.read, M.body.read(id)), d = M.readIn(body);
    if (!d && !M.hasPreset(body)) throw Object.assign(new Error(`Preset ${three(slot)} is empty.`), { refused: 'empty' }); // (the unit sends an erased block)
    if (!d) throw new Error(`Preset ${three(slot)} did not arrive whole.`);
    return d;
  } finally { await rpc(g, OP.close, M.body.close(id)).catch((err) => { if (err?.cancelled) throw err; }); } // (a preset read to its end is closed already)
}
/** The messages that store a preset. No dump can name preset 128: over USB it changes places with 127 for a moment. */
function storeMessages(slot, d) {
  if (slot < M.SLOTS) return [M.slotDump(slot, d)];
  const swap = () => asking(OP.swap, M.body.two(127, 128));
  return [swap(), M.slotDump(127, d), swap()];
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
async function relist(g) {
  const names = new Map((await readList(g)).map((x) => [x.slot, x.name]));
  for (let n = 1; n <= M.SLOTS; n++) g.setSlotName?.('sound', 0, n - 1, names.get(n) ?? '');
  g.emit?.('refresh');
}
const WHAT = { copy: ['Copy', OP.copy], move: ['Move', OP.move], swap: ['Exchange', OP.swap], clear: ['Clear', OP.clear] };
async function arrange(api) {
  const { g } = api, list = await readList(g);
  if (!list.length) { api.toast('Every preset is empty.', 'warn'); return; }
  const names = new Map(list.map((x) => [x.slot, x.name])), label = (n) => `${three(n)} ${names.get(n) ?? '(empty)'}`;
  const r = await api.form('Arrange the presets', [
    { key: 'from', label: 'Preset', type: 'select', value: String(list[0].slot), options: list.map((x) => ({ value: String(x.slot), label: label(x.slot) })) },
    { key: 'what', label: 'Do', type: 'select', value: 'copy', options: [{ value: 'copy', label: 'Copy to' }, { value: 'move', label: 'Move to' }, { value: 'swap', label: 'Exchange with' }, { value: 'clear', label: 'Clear this preset' }] },
    { key: 'to', label: 'Place', type: 'select', value: String(Array.from({ length: M.SLOTS }, (_, i) => i + 1).find((n) => !names.has(n)) ?? 1), options: Array.from({ length: M.SLOTS }, (_, i) => ({ value: String(i + 1), label: label(i + 1) })) },
  ], 'OK', 'In the memory of the unit. Clear does not use the place.');
  if (!r) return;
  const a = Number(r.from), b = Number(r.to), [word, op] = WHAT[r.what];
  if (r.what !== 'clear' && a === b) { api.toast('Choose another place.', 'warn'); return; }
  if (r.what === 'clear' && !(await api.confirm('Clear the preset', `${label(a)} is lost.`, 'Clear'))) return;
  if ((r.what === 'copy' || r.what === 'move') && names.has(b) && !(await api.confirm(`${word} the preset`, `This replaces ${label(b)}.`, word))) return;
  await rpc(g, op, r.what === 'clear' ? M.body.one(a) : M.body.two(a, b));
  await relist(g);
  api.toast({ copy: `Copied to ${three(b)}.`, move: `Moved to ${three(b)}.`, swap: `${three(a)} and ${three(b)} changed places.`, clear: `${three(a)} is empty now.` }[r.what], 'good');
}

// ------------------------------------------------------------------ the preset
const soundObj = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Preset', size: M.SOUND_SIZE, init: () => M.initSound(), params: P.SOUND, layout: P.SOUND_LAYOUT, groupInfo: P.SOUND_INFO, cols: 3, needs: 'sysex',
  name: M.nameOf, category: () => 'none', patchKinds: ['effect'],
  nameField: { length: M.NAME - 1, get: M.nameOf, set: (d, s) => { M.setName(d, s); return d; }, send: (d) => [M.editDump(d)], allow: M.NAME_CHAR, help: 'Letters, digits, spaces and the usual punctuation' },
  note: 'The unit does not send the sound that plays: open a preset from the list, or send it from its menu SETTINGS > SYSEX DUMP > SYSEX SEND.',
  receive: (raw) => { const m = M.parse(raw); return m?.kind === 'edit' || m?.kind === 'slot' ? m.data : null; },
  sendParam: (p, _v, d, ctx) => M.controllers(d, p.value, channel(ctx)) ?? M.editDump(d),
  sendAll: { label: 'Send to the sound playing', title: 'The whole preset; nothing is stored', needs: 'sysex', memory: false, build: (d) => [M.editDump(d)] },
  toSyx: (d) => [M.editDump(d)],
  fromSyx: (msgs) => { for (const r of msgs) { const m = M.parse(r); if (m?.kind === 'edit' || m?.kind === 'slot') return m.data; } return null; },
  actions: [
    { label: 'Init', title: 'The start values of the unit', needs: 'sysex', run: (api) => { const d = M.initSound(); api.setData(d); api.send([M.editDump(d)]); } },
    { label: 'Store in the first empty preset', title: 'Replaces nothing', needs: 'sysex', run: async (api) => { if (!(await api.confirm('Store', 'The unit puts this sound in its first empty preset and shows the number.', 'Store'))) return; await inTurn(api.g, [M.slotDump(0, api.data)]); if (answers(api.g)) await relist(api.g); api.toast('Sent. The unit shows where it is.', 'good'); } },
    { label: 'Arrange the presets...', title: 'Copy, move, exchange or clear presets in the unit', needs: 'reply', run: arrange },
  ],
  slots: {
    label: 'Presets', needs: 'reply', recallNeeds: 'pc', storeNeeds: 'sysex', banks: [[0, 'Presets']], count: () => M.SLOTS, slotLabel: (_b, i) => three(i + 1), name: M.nameOf, writable: () => true, namesOnOpen: true,
    note: 'Play needs PROG CHG RECEIVE on. Reading needs USB.',
    recall: (_b, i, ctx) => [0xc0 | channel(ctx), i],
    fetch: async ({ g }, _b, i) => { const d = await readSlot(g, i + 1); await inTurn(g, [[0xc0 | channel(g.ctx), i], M.editDump(d)]); return d; }, // (the dump too: with PROG CHG RECEIVE off the unit would play another preset)
    scanBank: async ({ g }, _b, onName) => { const names = new Map((await readList(g)).map((x) => [x.slot, x.name])); for (let n = 1; n <= M.SLOTS; n++) onName(n - 1, names.get(n) ?? ''); },
    store: (_b, i, ctx, d) => { if (i + 1 === M.SLOTS && ctx?.link && !ctx.link.can?.includes('reply')) throw new Error('Preset 128 can be stored over USB only.'); return storeMessages(i + 1, d); },
    storeQuestion: (_b, i, ctx) => { const n = ctx?.names?.sound?.get(`0:${i}`); return `Replace preset ${three(i + 1)}${typeof n === 'string' && n ? ` (${n})` : ''} in the unit?`; },
    stored: async ({ g }, _b, i, d) => (answers(g) ? same(await readSlot(g, i + 1), M.safeSound(d)) : true),
  },
  generator: { exclude: (p) => p.key === 'volume' || p.key === 'mix' || /^(cv|expr|gate)/.test(p.key) },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the settings
const SEND_MENU = 'SETTINGS > SYSEX DUMP > SYSEX SEND > SETTINGS';
const settingsObj = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SETTINGS_SIZE, init: M.initSettings, params: P.SETTINGS, layout: P.SETTINGS_LAYOUT, cols: 3, needs: 'sysex', notLive: true, mainlib: false, name: M.unitName,
  nameField: { length: M.UNIT_NAME.size - 1, get: M.unitName, set: (d, s) => { M.setUnitName(d, s); return d; }, allow: M.NAME_CHAR, help: 'The name the unit gives over USB' },
  note: (ctx) => `${ctx?.loaded?.has?.('global') ? '' : `Press Get from device, then send them on the unit: ${SEND_MENU}. `}They go to the unit together, with Send.`,
  fetchOnOpen: false, readNeedsButton: SEND_MENU,
  fetch: ({ g, toast }) => new Promise((resolve, reject) => {
    toast?.(`On the unit: ${SEND_MENU}.`, 'info', 8000);
    let off = null; const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    const timer = setTimeout(() => end(reject, new Error(`No settings arrived. Send them on the unit: ${SEND_MENU}.`)), 60000);
    off = g.transport.on('sysex', (raw) => { const m = M.parse(raw); if (m?.kind === 'settings') end(resolve, m.data); });
  }),
  receive: (raw) => { const m = M.parse(raw); return m?.kind === 'settings' ? m.data : null; },
  sendAll: { label: 'Send', title: 'Every setting', needs: 'sysex', memory: true, question: (_d, ctx) => (ctx?.loaded?.has?.('global') ? 'Replace the settings of the unit?' : 'Replace every setting of the unit? These values did not come from your unit. Read its settings first to keep them.'), build: (d) => [M.settingsDump(d)] },
  toSyx: (d) => [M.settingsDump(d)],
  fromSyx: (msgs) => { for (const r of msgs) { const m = M.parse(r); if (m?.kind === 'settings') return m.data; } return null; },
};

// ------------------------------------------------------------------ files and dumps
const twoSlots = (m) => { const [a, b] = String.fromCharCode(...m.body).split('\0').map((s) => Number(/^\/presets\/(\d+)$/.exec(s)?.[1])); return [a, b]; };
/** The presets and settings in a list of messages. A preset sent to 127 and then moved to 128 is preset 128. */
export function itemsIn(msgs) {
  const out = [];
  for (const raw of msgs) {
    const m = M.parse(raw); if (!m) continue;
    if (m.kind === 'request' && m.op === OP.move) { const [a, b] = twoSlots(m), x = out.findLast((y) => y.slot === a); if (x && b) { x.slot = b; x.msgs.push(raw); } continue; }
    if (m.data) out.push({ kind: m.kind === 'settings' ? 'settings' : 'sound', slot: m.kind === 'slot' ? m.slot : null, data: m.data, msgs: [raw] });
  }
  return out;
}
const libraryItems = (msgs) => itemsIn(msgs).map((x, i) => (x.kind === 'settings' ? { key: `settings${i}`, label: 'Settings', name: M.unitName(x.data), object: 'global', data: x.data, msgs: x.msgs } : { key: `sound${i}`, label: x.slot ? `Preset ${three(x.slot)}` : 'Preset', name: M.nameOf(x.data), object: 'sound', data: x.data, msgs: x.msgs }));
const overUsb = (g) => { if (!answers(g)) throw new Error(`Reading needs the USB port of the ${NAME}. Over MIDI, send the presets on the unit: SETTINGS > SYSEX DUMP > SYSEX SEND > ALL PRESETS.`); };
const dumpSpec = (g) => ({
  text: 'Every preset in use, over USB. The settings are not in it: the unit sends them only from its own menu.', name: 'The presets', what: 'the presets', empty: 'Every preset is empty.',
  notes: `${NAME}: the presets in use. Without the settings: ${SEND_MENU}. Preset 128 needs USB to go back.`,
  // preset 128 first: it goes to 127, from there to 128; then 127 gets its own
  plan: async () => (await readList(g)).sort((a, b) => (b.slot === M.SLOTS) - (a.slot === M.SLOTS) || a.slot - b.slot).map(({ slot, name }) => ({
    label: `${three(slot)} ${name}`, read: async () => { const d = await readSlot(g, slot); return slot < M.SLOTS ? M.slotDump(slot, d) : u8([...M.slotDump(127, d), ...asking(OP.move, M.body.two(127, 128))]); },
  })),
});
export function sendQuestion(msgs) {
  const all = itemsIn(msgs), slots = [...new Set(all.filter((x) => x.slot !== null).map((x) => x.slot))].sort((a, b) => a - b), set = all.some((x) => x.kind === 'settings');
  if (!slots.length && !set) return null;
  const places = slots.length > 6 ? `${slots.length} presets, ${three(slots[0])} to ${three(slots.at(-1))}` : `preset${slots.length > 1 ? 's' : ''} ${slots.map((n) => (n ? three(n) : '(first empty)')).join(', ')}`;
  return { title: `Send to the ${NAME}`, text: [slots.length ? `This writes ${places}.` : '', set ? 'This replaces the settings of the unit.' : ''].filter(Boolean).join(' '), more: slots.includes(M.SLOTS) ? 'Preset 128 goes through preset 127: what 127 holds now is lost.' : undefined };
}
const WRITES = new Set([OP.move, OP.copy, OP.clear, OP.swap]);
const writes = (m) => m?.kind === 'request' && WRITES.has(m.op);
const TEXT = { edit: 'the sound playing', settings: 'the settings', request: 'a request', answer: 'an answer' };

const def = {
  simulate,
  coverage: 'Edits every value of a preset and every setting. Over USB it lists, reads, stores, copies, moves and clears the 128 presets; over MIDI it stores 127 of them and cannot read. Checked with the OS 1.22 of both generations in an emulator, not yet on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x3c] }, deviceId: false, identity: false,
  ports: { input: USB, output: USB },
  link: ({ input, output }) => (USB.test(output) && USB.test(input)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'reply'], note: 'Everything works here.' }
    : { key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc'], note: 'The unit answers no request at its MIDI sockets: names, reading and preset 128 need USB.' }),
  linkNeeds: { reply: `the ${NAME}'s own USB port in both directions` },
  // a store has no answer; it goes to the flash memory
  gapAfter: (b) => { if (b[0] !== 0xf0) return 0; const m = M.parse(b); return m?.kind === 'slot' || m?.kind === 'settings' || writes(m) ? 150 : m?.kind === 'edit' ? 30 : 3; },
  unitSetup: [
    { name: 'PARAM INPUT', value: 'On', where: 'SETTINGS > MIDI > PORT CONFIG', need: 'changes in the editor.', more: 'Off, the unit ignores controllers. Send still works.' },
    { name: 'PROG CHG RECEIVE', value: 'On', where: 'SETTINGS > MIDI > SYNC', need: 'Play in the list of presets.' },
    { name: 'USB CONFIG', value: 'USB MIDI or USB AUDIO/MIDI', where: 'SETTINGS > SYSTEM', need: 'names and reading.', more: 'In OVERBRIDGE mode there is no MIDI port.' },
    { name: 'INPUT FROM', value: 'MIDI+USB', where: 'SETTINGS > MIDI > PORT CONFIG', need: 'everything in this editor.' },
    { name: 'MIDI CHANNEL', value: 'As in this editor', where: 'SETTINGS > MIDI > CHANNELS', need: 'changes in the editor.' },
    { name: 'ENCODER DEST', value: 'INT+EXT', where: 'SETTINGS > MIDI > PORT CONFIG', need: 'the editor to follow the knobs.' },
  ],
  status: (g) => { follow(g); return []; },
  refusal: (raw) => { const m = M.parse(raw); return m?.kind === 'answer' && WRITES.has(m.op) && !m.ok ? m.text || 'refused' : null; },
  awaitOnSend: (raw) => { const m = M.parse(raw), mine = (r) => { const a = M.parse(r); return a?.kind === 'answer' && a.to === m.seq && a.op === m.op ? a : null; }; return writes(m) ? { timeout: 3000, answer: (r) => !!mine(r), ok: (r) => !!mine(r)?.ok } : null; },
  describe: (raw) => { const m = M.parse(raw); return m ? `${NAME}: ${m.kind === 'slot' ? (m.slot ? `preset ${three(m.slot)}` : 'a preset for the first empty place') : TEXT[m.kind]}` : null; },
  recognise: (raw) => { const m = M.parse(raw); return !!m && (!!m.data || writes(m)); }, isOwn: (raw) => !!M.parse(raw), isRequest: (raw) => { const m = M.parse(raw); return m?.kind === 'request' && !writes(m); },
  sendQuestion, prefer: (msgs) => (msgs.some((m) => M.parse(m)) ? 2 : 0.5), deviceIds: ['elektron-analog-heat'], libraryItems,
  objects: [soundObj, settingsObj],
  requests: [{ label: 'Names of the presets', bytes: () => asking(OP.list, M.body.list(1, M.SLOTS + 1)), needs: 'reply' }, { label: 'OS version', bytes: () => asking(OP.version), needs: 'reply' }],
  completeDump: (g) => { overUsb(g); return partsDump(g, dumpSpec(g)); }, missingParts: (g, entry) => { overUsb(g); return partsDump(g, dumpSpec(g), entry); }, completeDumpTitle: 'Read every preset in use and save them in the Branch Library',
  midiNotes: [
    'A preset: F0 00 20 3C 08 00 53 01 01 <slot 1-127, 0 = first empty> <data, seven in eight> <sum> <length> F7; 59 in place of 53: the sound playing.',
    'Settings: the same with 56. Both generations use the model number 08.',
    'After a store the display names the preset one number too high.',
    'Values with hundredths use two controllers: the high part, and the low part 0 to 127.',
    'NRPN into the unit reaches only half of each range, so the editor uses controllers.',
  ],
};
export default def;
export const _test = { heard, follow, take, readList, readSlot, storeMessages, arrange, dumpSpec, rpc };
