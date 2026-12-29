// Oberheim (Viscount) OB-12, OS 1.52: 256 timbres (one sound each) and 256 programs (up to four timbres with effects, equalizer, arpeggiator).
// Everything was read from the unit's own OS and checked by running it: docs/devices/oberheim-ob12.md. The messages are in oberheim-ob12-data.js.
//
// Single settings travel as NRPN or controllers and reach the part on the panel; what has no number goes with the whole edit memory. The unit
// has no message that writes its memory, except one that starts the program that loads an OS: that one is never sent. To store, the editor
// presses the keys of the panel by SysEx: Esc, Program or Timbre, the wheel to the place, then Write twice, with the sound in the edit memory.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import * as D from './oberheim-ob12-data.js';
import * as S from './oberheim-ob12-system.js';
import { simulate } from './oberheim-ob12-sim.js';
import { timbreToCommon, timbreFromCommon, programToCommon, programFromCommon } from './oberheim-ob12-translate.js';

const NAME = 'OB-12', FAMILY = 'oberheim-ob12', wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const { KEYS, ASK } = D, BANKS = [[0, 'Bank A'], [1, 'Bank B']], joined = (l) => Uint8Array.from(l.flatMap((m) => [...m]));
const unit = { part: 0 }, menu = { open: false };
const loaded = (ctx, key) => (ctx?.loaded?.has?.(key) ? ctx.data?.[key] : null);
/** The part that the panel and single settings reach: known once the program was read. */
const active = (ctx) => loaded(ctx, 'program')?.[0x0f] ?? null;

/** The OS takes 5 to 9 ms for a number, and more for a part that goes on or off (it loads the effects anew). */
const lastNumber = { hi: 0, lo: 0 };
function settingGap([s, c, v]) {
  if ((s & 0xf0) === 0xc0) return 200;
  if ((s & 0xf0) !== 0xb0) return 0;
  if (c === 99) lastNumber.hi = v; else if (c === 98) lastNumber.lo = v; else if (c === 38) { const n = (lastNumber.hi << 7) | lastNumber.lo; return n > 214 && n < 218 ? 120 : 12; }
  return [5, 6, 7, 10, 65, 68, 126, 127].includes(c) ? 8 : 0;
}
// ------------------------------------------------------------------ reading
const partsOf = (size) => 1 + Math.ceil(size / 42);
async function readBlock(api, what, size, timeout = 2500) {
  let on = false;
  const mine = (raw) => { const m = D.parse(raw); if (m?.command === 0x40 + what) { on = true; return true; } return on && m?.command === 0x7f; };
  const got = [];
  await api.g.client.request(D.ask(what), { collect: (_m, raw) => { const ok = mine(raw); if (ok) got.push(raw); return ok; }, complete: (l) => l.length === partsOf(size), timeout, quiet: 1500 });
  const b = D.blocks(got)[0];
  if (b?.data.length !== size) throw new Error('The dump arrived damaged: read again');
  return b.data;
}
const readTimbre = (api, part) => readBlock(api, part, D.TIMBRE), readProgram = async (api) => D.settle(await readBlock(api, ASK.program, D.PROGRAM));
async function readBank(api, object, b) { const size = object === 'timbre' ? D.TIMBRE : D.PROGRAM, d = await readBlock(api, (object === 'timbre' ? ASK.timbreBank : ASK.programBank) + b, size * D.HALF, 5000); return Array.from({ length: D.HALF }, (_, i) => d.slice(i * size, (i + 1) * size)); }

// ------------------------------------------------------------------ the keys of the panel
/** Turns the wheel to place n: down to A-001, then up. */
const wheelTo = (n) => { const out = [D.panelKey(KEYS.down, 100), D.panelKey(KEYS.down, 100), D.panelKey(KEYS.down, 100)]; for (let left = n; left > 0; left -= 100) out.push(D.panelKey(KEYS.up, Math.min(100, left))); return out; };
const leave = () => [KEYS.escape, KEYS.escape, KEYS.escape, KEYS.escape].map((k) => D.panelKey(k));
/** A program with part 1 on the panel: a timbre is stored from the part on the panel. */
const plainProgram = (ctx) => { const d = Uint8Array.from(loaded(ctx, 'program') ?? D.initProgram()); d[0x0e] = 1; d[0x0f] = 0; d[D.partAt(0) + 2] = 1; return d; };
export function selectMessages(object, n, ctx) {
  const mode = D.panelKey(KEYS.program);
  return object === 'program' ? [...leave(), mode, ...wheelTo(n)] : [...leave(), mode, ...D.write(4, plainProgram(ctx)), D.panelKey(KEYS.timbre), ...wheelTo(n)];
}
export const storeMessages = (object, n, d, ctx) => [...selectMessages(object, n, ctx), ...D.write(object === 'program' ? 4 : 0, object === 'program' ? D.settle(d) : d), D.panelKey(KEYS.write), D.panelKey(KEYS.write, 2)];
const selectAndRead = async (api, object, n) => { for (const m of selectMessages(object, n, api.ctx)) api.send(m); await wait(300); return object === 'program' ? readProgram(api) : readTimbre(api, 0); };
/** The pitch wheel's own byte follows its switch: the unit makes it. */
const same = (object, a, b) => (object === 'program' ? D.settle(a) : a).every((v, i) => v === b[i] || (object === 'timbre' && (i === 0x9d || i === 0x35 || i === 0x38)));

// ------------------------------------------------------------------ single settings
function sendTimbre(p, v, d, ctx) { return (active(ctx) === unit.part && D.single(p, v, ctx?.channel ?? 0)) || D.write(unit.part, d); }
/** A whole program makes the unit load the timbres of its parts again: the timbre in the editor goes after it. */
function wholeProgram(d, ctx, changedPart = -1) { const t = loaded(ctx, 'timbre'); return [...D.write(4, D.settle(d)), ...(t && unit.part !== changedPart ? D.write(unit.part, t) : [])]; }
function sendProgram(p, v, d, ctx) { const part = [0, 1, 2, 3].findIndex((x) => D.partAt(x) + 2 === p.offset); if (part >= 0 && !v) { d[p.offset] = 1; D.partOff(d, part); } if (v && p.offset === 0x30) d[0x3e] = 0; if (v && p.offset === 0x3e) d[0x30] = 0; return D.single(p, v, ctx?.channel ?? 0) || wholeProgram(d, ctx, [0, 1, 2, 3].findIndex((x) => D.partAt(x) === p.offset)); }

// ------------------------------------------------------------------ following the panel
const byNrpn = new Map([['timbre', D.TIMBRE_PARAMS], ['program', D.PROGRAM_PARAMS]].flatMap(([o, l]) => l.filter((p) => p.nrpn !== undefined).map((p) => [p.nrpn, [o, p]])));
const CONTROLS = { 5: 0x68, 7: 0x63, 10: 0x66, 65: 0x67 };
const follow = { g: null, off: null };
/** What is turned on the unit shows in the editor: it sends the same numbers that it takes. */
function followUnit(g) {
  if (follow.g === g) return;
  follow.off?.(); follow.g = g; follow.off = null;
  if (!g?.transport?.on) return;
  const nr = { hi: 127, lo: 127 }, changed = new Set(); let timer = null;
  const off = g.transport.on('midi', (raw) => {
    if (raw[0] !== (0xb0 | (g.ctx?.channel ?? 0))) return;
    const [, c, v] = raw;
    if (c === 99) nr.hi = v; else if (c === 98) nr.lo = v;
    let hit = c === 38 ? byNrpn.get((nr.hi << 7) | nr.lo) : CONTROLS[c] !== undefined ? ['timbre', D.TIMBRE_PARAMS.find((p) => p.offset === CONTROLS[c])] : null;
    if (!hit) return;
    const [object, p] = hit, d = loaded(g.ctx, object);
    if (!d || (object === 'timbre' && active(g.ctx) !== unit.part)) return;
    if (object === 'program') D.takeProgram(p, v, d); else d[p.offset] = c === 65 ? (v > 63 ? 1 : 0) : c === 38 ? D.taken(p, v) : v;
    changed.add(object); timer ??= setTimeout(() => { timer = null; for (const k of changed) g.emit?.('object', k); changed.clear(); }, 80);
  });
  follow.off = () => { off?.(); clearTimeout(timer); };
}

// ------------------------------------------------------------------ pages
const NAME_HELP = '12 characters: letters, digits, spaces and signs';
const nameField = (send) => ({ length: D.NAME, chars: D.NAME_CHARS, help: NAME_HELP, get: D.nameOf, set: (d, t) => D.putName(Uint8Array.from(d), t), send });
const found = (object) => (msgs) => { for (const b of D.blocks(msgs)) { const s = D.soundsOf(b).find((x) => x.object === object); if (s) return s.data; } return null; };
const init = (make, what) => ({ label: 'Init', title: `A plain ${what} to start from. Nothing goes to the unit yet.`, run: (api) => api.setData(make()) });
const slots = (object, label) => ({
  label, banks: BANKS, count: D.HALF, slotLabel: (_b, i) => String(i + 1).padStart(3, '0'), writable: () => true, scannable: () => true, name: D.nameOf,
  note: 'Reading a name list takes a minute a bank. Store and Get press the keys of the unit: leave its panel alone until they are done.',
  scanBank: async (api, b, onName, stop) => { const l = await readBank(api, object, b); l.forEach((d, i) => { if (!stop?.()) onName(i, D.nameOf(d)); }); },
  fetch: (api, b, i) => selectAndRead(api, object, 128 * b + i), fetchName: async (api, b, i) => D.nameOf(await selectAndRead(api, object, 128 * b + i)),
  recall: (b, i, ctx) => { const ch = ctx?.channel ?? 0; return [[0xb0 | ch, 0, object === 'program' ? 64 : 0], [0xb0 | ch, 32, b ? 64 : 0], [0xc0 | ch, i]]; },
  store: (b, i, ctx, d) => storeMessages(object, 128 * b + i, d, ctx),
  stored: async (api, b, i, d) => same(object, d, await selectAndRead(api, object, 128 * b + i)),
});
const timbre = {
  key: 'timbre', page: 'Timbre', icon: '◆', label: 'Timbre', size: D.TIMBRE, init: D.initTimbre, params: D.TIMBRE_PARAMS, sections: D.TIMBRE_SECTIONS, cols: 3, namesFrom: ['timbre', 'program'],
  name: D.nameOf, nameField: nameField((d) => D.write(unit.part, d)), patchKinds: ['patch'],
  note: 'One sound. Changes are heard at once; Store keeps them. A program plays up to four timbres.',
  groupInfo: {
    Balance: { note: 'Osc 2 goes from oscillator 1 alone to oscillator 2 alone.' }, 'Filters': { note: 'Filter 2 follows filter 1 at the distance of its offset.' },
    'Velocity influence': { note: 'How much the velocity moves each setting, -100 to +100.' }, 'Aftertouch influence': { note: 'How much aftertouch moves each setting, -100 to +100.' },
  },
  target: { label: 'Part', title: 'The part of the program whose timbre is edited', options: () => [0, 1, 2, 3].map((i) => [i, `Part ${i + 1}`]), value: () => unit.part, set: (v) => { unit.part = Number(v); } },
  fetch: async (api) => { const p = await readProgram(api); if (!loaded(api.ctx, 'program')) api.g.setObjectData?.('program', p, { fromUnit: true }); else api.ctx.data.program[0x0f] = p[0x0f]; return readTimbre(api, unit.part); },
  sendParam: sendTimbre,
  sendAll: { label: 'Send', title: 'The whole timbre into the edit memory of the part. Nothing is stored.', memory: false, build: (d) => D.write(unit.part, d) },
  actions: [init(D.initTimbre, 'timbre')],
  toSyx: (d) => joined(D.write(0, d)), fromSyx: found('timbre'), slots: slots('timbre', 'Timbres'), toCommon: timbreToCommon, fromCommon: timbreFromCommon,
};
const program = {
  key: 'program', page: 'Program', icon: '▤', label: 'Program', size: D.PROGRAM, init: D.initProgram, autoLoad: true, params: D.PROGRAM_PARAMS, sections: D.PROGRAM_SECTIONS, cols: 3, namesFrom: ['timbre'],
  name: D.nameOf, nameField: nameField((d, ctx) => wholeProgram(d, ctx)), patchKinds: ['performance'],
  note: 'Up to four timbres with their keys, effects, equalizer, arpeggio and pedals. Changes are heard at once; Store keeps them.',
  groupInfo: {
    Program: { note: 'Store a timbre before you change its program: some settings here make the unit load the stored timbres again. The editor then sends the timbre of its Timbre page once more.' },
    Routing: { note: 'Order: the way through the four effects.' }, 'Pedal 1': { note: 'What the pedal moves in each part, and its range.' }, 'Pedal 2': { note: 'What the pedal moves in each part, and its range.' },
  },
  fetch: readProgram, sendParam: sendProgram,
  sendAll: { label: 'Send', title: 'The whole program into the edit memory. The unit loads the stored timbres of its parts. Nothing is stored.', memory: false, build: (d, ctx) => wholeProgram(d, ctx) },
  actions: [init(D.initProgram, 'program')],
  toSyx: (d) => joined(D.write(4, d)), fromSyx: found('program'), slots: slots('program', 'Programs'), toCommon: programToCommon, fromCommon: programFromCommon,
};

// ------------------------------------------------------------------ the system settings, by the keys of the panel
const systemDump = (raw) => { const c = D.parse(raw)?.command; return c === 0x7a || c === 0x7f; };
const SYSTEM_PARTS = 1 + Math.ceil(D.SYSTEM / 42);
async function readSystem(api) {
  const got = [], keys = S.readKeys();
  for (const m of keys.slice(0, -1)) await api.g.client.send(m);
  await api.g.client.request(keys[keys.length - 1], { collect: (_m, raw) => { const ok = systemDump(raw); if (ok) got.push(raw); return ok; }, complete: (l) => l.length === SYSTEM_PARTS, timeout: 9000, quiet: 2500 });
  await wait(300); await api.g.client.send(S.done());
  const b = D.blocks(got)[0];
  if (b?.data.length !== D.SYSTEM) throw new Error('The dump arrived damaged: read again');
  return S.clean(b.data);
}
async function writeSystem(api) {
  if (!api.needsConnection({ both: true })) return false;
  const to = S.fit(api.data), from = await readSystem(api), n = S.changes(from, to).length;
  if (!n) { api.toast('The unit has these settings already'); return true; }
  const keys = S.writeKeys(from, to), time = Math.ceil(keys.length * 0.35);
  if (!(await api.confirm('Store the system settings', `${n} setting${n === 1 ? '' : 's'} will change in the memory of the unit. It takes about ${time > 90 ? `${Math.round(time / 60)} minutes` : `${time} seconds`}. Do not touch the panel until it is done.`, 'Store'))) return false;
  for (const m of keys) await api.g.client.send(m);
  await wait(3000);
  const now = await readSystem(api), left = S.changes(now, to).length;
  if (left) throw new Error(`${left} setting${left === 1 ? ' was' : 's were'} not taken. Leave the panel alone and store again`);
  api.setData(now); api.toast('Stored and checked'); return true;
}
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: D.SYSTEM, init: S.init, params: S.PARAMS, sections: S.SECTIONS, cols: 3, namesFrom: ['timbre', 'program'], notLive: true,
  note: 'Changes wait for Store. The editor presses the keys of the unit, so the display of the unit follows. Leave its panel alone until it is done.',
  groupInfo: { 'Keep out (in)': { note: 'On keeps these messages out.' }, 'Keep out (out)': { note: 'On keeps these messages in the unit.' }, 'Program map': { note: 'On: a program change plays the place that you give it here.' } },
  fetch: readSystem,
  actions: [{ label: 'Store', title: 'Set what differs in the menus of the unit, then read the settings again to check', sends: true, run: writeSystem }],
  toSyx: (d) => joined(D.dump(0x7a, D.SYSTEM_AT, d)), fromSyx: (msgs) => { const d = found('system')(msgs); return d && S.clean(d); },
};

// ------------------------------------------------------------------ files and texts
const EDIT = (c) => (c <= 0x43 ? `timbre of part ${c - 0x3f}` : 'program'), BANK = { 0x45: 'timbres of bank A', 0x46: 'timbres of bank B', 0x47: 'programs of bank A', 0x48: 'programs of bank B' };
const DUMP = { 0x7a: 'system settings', 0x7b: 'all programs', 0x7c: 'all timbres', 0x7d: 'end of a dump', 0x6d: 'timbres', 0x6e: 'programs', 0x73: 'motions 1', 0x74: 'motions 2', 0x75: 'phrases 1', 0x76: 'phrases 2', 0x77: 'phrases 3', 0x78: 'phrases 4', 0x67: 'operating system (DSP)', 0x7e: 'operating system', 0x68: 'start of a dump', 0x6f: 'text of a dump', 0x70: 'text of a dump' };
function describe(raw) {
  const m = D.parse(raw);
  if (!m) return D.isOwn(raw) ? `${NAME}: message` : null;
  if (m.command === 4) return m.key === D.REQUEST ? `${NAME}: request, ${m.value > 3 && m.value < 9 ? BANK[0x40 + m.value] ?? 'program' : EDIT(0x40 + m.value)}` : `${NAME}: key ${m.key} of the panel`;
  if (m.command === 5) return `${NAME}: a lamp of the panel`;
  if (m.command === 0x7f) return `${NAME}: data, ${m.data.length} bytes`;
  return `${NAME}: ${m.command >= 0x40 && m.command <= 0x44 ? EDIT(m.command) : BANK[m.command] ?? DUMP[m.command] ?? 'message'}`;
}
function libraryItems(msgs) {
  return D.blocks(msgs).flatMap((b, k) => D.soundsOf(b).map((s) => {
    const what = s.object === 'timbre' ? 'Timbre' : 'Program', at = s.slot === null || s.slot === undefined ? null : 128 * s.bank + s.slot;
    if (s.object === 'system') return { key: `s${k}`, label: 'System settings', name: '', object: 'system', data: s.data, msgs: b.msgs };
    return { key: `${s.object}${k}.${at ?? 'e'}`, label: at === null ? `${what} (edit)` : `${what} ${D.slotName(at)}`, name: D.nameOf(s.data), object: s.object, data: s.data, msgs: D.write(s.object === 'timbre' ? 0 : 4, s.data) };
  }));
}
/** What the unit may get: keys of the panel and its edit memories. 68 starts the program that loads an OS and writes the whole memory. */
const allowed = (raw) => { const m = D.parse(raw); return !!m && (m.command === 4 || m.command === 5 || (m.command >= 0x40 && m.command <= 0x44) || (m.command === 0x7f && m.at >= 0xf0000 && m.at < 0xf0000 + 512)); };
const neverSend = (raw) => (D.isOwn(raw) && !allowed(raw) ? 'a part of a dump that only the start program of the unit takes. It writes the whole memory. Store the sounds from the Head Library' : null);
const step = (label, what, size) => ({ label, entry: label, bytes: () => D.ask(what), accept: (raw) => { const c = D.parse(raw)?.command; return c === 0x40 + what || c === 0x7f; }, expect: partsOf(size), timeout: 5000, quiet: 2500, seconds: 55 });

const def = {
  simulate,
  coverage: 'Edits every setting of the timbres and of the programs, for all 512 places. Changes are heard at once, and the knobs of the unit show in the editor. The system settings are read and stored through the menus of the unit. Not covered: recorded phrases and motions, which the unit does not take over MIDI. Checked with its own OS 1.52 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x31], model: [0x30, 0x00] }, deviceIds: compatibleIds(FAMILY), deviceId: false, identity: false,
  isOwn: D.isOwn, recognise: (raw) => D.isOwn(raw),
  unitSetup: [
    { name: 'SYS-EX', value: 'OFF', where: 'SYSTEM > 1-MIDI COMMON > IN FLT and OUT FLT', required: true, need: 'reading and storing.', more: 'These are filters: ON keeps the messages out.' },
    { name: 'CHANNEL', value: 'the channel of this editor', where: 'SYSTEM > 1-MIDI COMMON > CHANNELS', required: true, need: 'changes that are heard at once.', more: 'With MODE = MULTI it is CHANNEL 1.' },
    { name: 'CC', value: 'OFF', where: 'SYSTEM > 1-MIDI COMMON > IN FLT and OUT FLT', need: 'changes that are heard at once, and knobs that show here.', more: 'These are filters: ON keeps the messages out.' },
    { name: 'LOCAL', value: 'ON', where: 'SYSTEM > 2-MIDI CONTROLS > LOCAL', required: true, need: 'reading and storing.', more: 'With OFF, OS 1.52 stops answering over MIDI until it is ON and the unit was switched off and on.' },
    { name: 'SETTING', value: 'PRESET', where: 'SYSTEM > 2-MIDI CONTROLS > SLIDERS', need: 'the editor to follow the knobs.', more: 'With CUSTOM the knobs send controllers of your choice.' },
  ],
  // the OS needs a moment for each key, a second and more for a store in its flash memory
  gapAfter: (raw) => { const m = raw[0] === 0xf0 ? D.parse(raw) : null; if (!m) return settingGap(raw); if (m.command === 4) { if (m.key === S.KEY.system || m.key === KEYS.program) menu.open = m.key === S.KEY.system; else if (menu.open) return 300; } if (m.command === 4) return m.key === D.REQUEST ? 0 : m.key === KEYS.write ? (m.value === 2 ? 5000 : 500) : m.key === KEYS.escape ? 150 : 500; return m.command === 0x7f ? (m.data.length < 42 ? 400 : 40) : 20; },
  neverSend, skipOnSend: neverSend, status: (g) => { followUnit(g); return []; },
  describe, libraryItems, objects: [timbre, program, system],
  fullDump: [step('Timbres of bank A', 5, D.TIMBRE * D.HALF), step('Timbres of bank B', 6, D.TIMBRE * D.HALF), step('Programs of bank A', 7, D.PROGRAM * D.HALF), step('Programs of bank B', 8, D.PROGRAM * D.HALF),
    { label: 'System settings', bytes: () => S.readKeys(), accept: systemDump, expect: SYSTEM_PARTS, timeout: 12000, quiet: 2500, seconds: 8 }],
  requests: [{ label: 'Program (edit)', bytes: () => D.ask(ASK.program) }, ...[0, 1, 2, 3].map((p) => ({ label: `Timbre of part ${p + 1}`, bytes: () => D.ask(p) }))],
  midiNotes: [
    'Bank select, then program change 0 to 127: controller 0 below 64 selects a timbre, 64 and above a program; controller 32 below 64 bank A, 64 and above bank B.',
    'Controllers: 1 modulation, 5 portamento time, 7 amount, 10 pan, 65 portamento, 68 legato, 126 mono, 127 poly. The bend range is RPN 0.',
    'The unit also sends the keys of its panel by SysEx (SYSTEM > 2-MIDI CONTROLS > BUTTONS, SEND SYS-EX).',
    'A dump that you start on the unit (SYSTEM > 4-BULK DUMP) opens in the Head Library: timbres and programs. It cannot go back as a whole: the unit takes it only in its start program.',
  ],
};
export default def;
export const _test = { timbre, program, system, S, unit, selectMessages, storeMessages, sendTimbre, sendProgram, wholeProgram, libraryItems, neverSend, D };
