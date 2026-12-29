// Kawai ES920 stage piano (docs/devices/kawai-es920.md). Read from its program (1.25) and checked by running it (tools/kawai/es920_machine.py,
// tests/kawai-es920-*-emu.test.js), not on hardware.
//
// The unit takes changes of its settings as System Exclusive once a session is open, and answers each. It reports most of them on request,
// but not effects, amp simulator, reverb depth and time, metronome and rhythm. It has no message for its 28 registrations: those go as files.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as F from './kawai-es920-data.js';
import * as P from './kawai-es920-params.js';
import * as T from './kawai-es920-translate.js';

const ID = 'kawai-es920', NAME = 'ES920', FILES = '.km1,.km3,.km6', u8 = (d) => Uint8Array.from(d), nowhere = {}, states = new WeakMap(), WAIT = 1500;
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { list: null, open: false, sent: 0, heard: 0, d: null }); return states.get(k); };

// ------------------------------------------------------------------ the session
const starts = (b, ...head) => head.every((v, i) => b[i] === v), fromUnit = (b, kind) => starts(b, 0xf0, 0x40) && b[3] === kind && b[4] === 4 && b[5] === 0x21;
/** The connection stays until a button on the unit ends it, which the unit reports; no answer to the last change tells the same (switched off). */
const alive = (s, now) => s.open && !(s.sent > s.heard && now - s.sent > WAIT);
/** Connecting sets the MIDI channel to 1 on all channels, multi-timbral off and Local control on: these three follow from what the editor shows. */
const again = (d) => (d ? [!d[0x8d] && 'channel', d[0x8c] && 'multi', !d[0x8a] && 'local'].filter(Boolean).map((k) => P.message(P.by(k), d)) : []);
/** The messages, with the connection before them when there is none. d: the registration that the editor shows. */
function session(msgs, ctx, d = null) { const s = stateOf(ctx), now = Date.now(), on = alive(s, now); if (d) s.d = u8(d); s.open = true; s.sent = now; return on ? msgs : [P.OPEN, ...again(s.d), ...msgs]; }
/** Each reported setting waits for this answer, and so does the end of a report: without it the unit reports nothing any more. */
function answer(b, ctx) {
  if (starts(b, 0xf0, 0x40) && b[4] === 4 && b[5] === 0x21) stateOf(ctx).heard = Date.now(); if (fromUnit(b, 0x7e) && b[6] === 1) stateOf(ctx).open = false;
  return (fromUnit(b, 0x10) || fromUnit(b, 3)) && b[2] === 0x7f ? u8([0xf0, 0x40, 0x7f, 7, 8, 2, b[6], b[7], b[8], 0xf7]) : null;
}
async function read(api, into) {
  const got = []; for (const m of session([], api.ctx)) await api.g.client.send(u8(m));
  await api.g.client.request(u8(P.READ), { collect: (_m, raw) => { if (fromUnit(raw, 0x10)) got.push(u8(raw)); return fromUnit(raw, 0x10); }, match: (_m, raw) => fromUnit(raw, 3), timeout: 6000 });
  if (!got.length) throw new Error(`The ${NAME} did not send its settings.`); for (const b of got) into(b); api.toast?.(`${got.length} settings read.`, 'good', 3000);
}

// ------------------------------------------------------------------ files
const save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name), fileName = (s) => String(s).replace(/[^A-Za-z0-9 _+-]/g, '_').trim();
async function open(api) {
  const [f] = await (api.pickFiles ?? pickFiles)(FILES, false) ?? []; if (!f) return; const got = F.readFile(u8(new Uint8Array(await f.arrayBuffer())));
  if (!got) throw new Error(`${f.name} is no registration file of the ${NAME}.`); if (got.kind !== 3) { api.g.setObjectData('sound', got.list[0]); return; }
  stateOf(api.ctx).list = got.list; for (const e of ['names', 'object']) api.g.emit?.(e, 'sound'); api.toast?.(`${F.COUNT} registrations opened. Choose one in the list.`, 'good', 4000);
}
const none = 'Open a file with all registrations first (.KM3)', at = (b, i) => Number(b) * 4 + i;
const slots = {
  label: 'Registrations', banks: Array.from({ length: 7 }, (_, b) => [b, `Bank ${b + 1}`]), count: 4, slotLabel: (b, i) => F.PLACES[at(b, i)], name: F.nameOf, scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx).list,
  names: (b, ctx) => stateOf(ctx).list?.slice(at(b, 0), at(b, 4)).map(F.nameOf) ?? null, cannotRead: (_b, _i, ctx) => (stateOf(ctx).list ? null : none),
  fetch: async (api, b, i) => { const l = stateOf(api.ctx).list; if (!l) throw new Error(`${none}.`); return u8(l[at(b, i)]); },
  store: (b, i, ctx, d) => { const l = stateOf(ctx).list; if (!l) throw new Error(`${none}.`); l[at(b, i)] = P.filled(d); return []; },
  storeQuestion: (b, i, ctx) => { const was = stateOf(ctx).list?.[at(b, i)]; return `Replace registration ${F.PLACES[at(b, i)]}${was ? ` (${F.nameOf(was)})` : ''} in the opened file?`; },
  note: 'No message stores a registration. Open the file of all registrations here, change it, save it and load it from the USB menu of the unit.',
};

// ------------------------------------------------------------------ the pages
const NOT_REPORTED = `The ${NAME} does not report these: "?" until you set them here. A "?" is not sent.`, ONLY_FILE = 'No message sets these: they go with a registration file.';
const sendParam = (obj) => (p, _v, d, ctx) => { const m = obj === 'sound' ? P.messagesFor(p, d) : [P.message(p, d)]; return m.length ? Object.assign(session(m, ctx, obj === 'sound' ? d : null), { sendKey: `${obj}:${p.key}` }) : []; };
const sound = {
  key: 'sound', page: 'Registration', icon: '♪', label: 'Registration', size: F.SIZE, init: P.init, fetchOnOpen: false, params: P.PARAMS, sections: P.SECTIONS, cols: 3, name: F.nameOf, category: () => 'keyboards',
  fetch: async (api) => { const s = stateOf(api.ctx), was = u8(api.data ?? P.init()), d = alive(s, Date.now()) ? was : P.forget(was); await read(api, (b) => P.take(b, d, null)); s.d = u8(d); return d; },
  receive: (raw, d) => { const o = u8(d); return fromUnit(raw, 0x10) && P.take(raw, o, null) ? o : null; },
  sendParam: sendParam('sound'), sendAll: { label: 'Send', memory: false, title: 'All settings that go over MIDI, without those shown as "?". Nothing is stored in the unit', build: (d, ctx) => session(P.all(d), ctx, d) },
  groupInfo: { Reverb: { note: 'The unit does not report depth and time: "?" until you set them here.' }, Effects: { note: NOT_REPORTED }, 'Amp simulator': { note: NOT_REPORTED }, Metronome: { note: NOT_REPORTED }, 'Rhythm section': { note: ONLY_FILE } },
  note: 'Changes sound at once. Connecting ends Registration mode on the unit: a stored registration comes here as a file. The unit forgets changes when it is switched off: store them in a registration there, or save a file for its USB menu.',
  actions: [
    { label: 'Open file', sends: false, title: 'One registration (.KM6), all of them (.KM3) or the startup setting (.KM1) from the USB memory', run: open },
    { label: 'Save file', sends: false, title: `These settings as a .KM6 file, for the USB menu of the ${NAME}. A setting shown as "?" gets its plain value`, run: async (api) => save(api, F.writeFile(6, [P.filled(api.data)]), `${fileName(F.nameOf(api.data)).slice(0, 24)}.KM6`) },
    { label: 'Save all', sends: false, title: 'All 28 registrations of the opened file as a .KM3 file', run: async (api) => { const l = stateOf(api.ctx).list; if (!l) throw new Error(`${none}.`); save(api, F.writeFile(3, l), 'AllReg-000.KM3'); } },
  ],
  toSyx: null, slots, ...T.sounds,
};
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: P.SYSTEM.length, init: P.initSystem, fetchOnOpen: false, params: P.SYSTEM, sections: [{ key: 'system', label: 'System' }], cols: 3,
  fetch: async (api) => { const s = u8(api.data ?? P.initSystem()); await read(api, (b) => P.take(b, null, s)); return s; }, receive: (raw, s) => { const o = u8(s); return fromUnit(raw, 0x10) && P.take(raw, null, o) ? o : null; },
  sendParam: sendParam('system'), sendAll: { label: 'Send', memory: false, title: 'All settings of this page', build: (d, ctx) => session(P.all(d, P.SYSTEM), ctx) }, note: 'Settings of the instrument. They are not part of a registration.', toSyx: null, library: false,
};

// ------------------------------------------------------------------ demo unit
/** Answers as the unit does: nothing without a session, one answer for each message, one reported setting at a time. */
function simulate() {
  const mem = { d: F.init(), s: P.initSystem() }; let on = false, queue = [], busy = false; const unit = (kind, ...b) => [0xf0, 0x40, 0x7f, kind, 4, 0x21, ...b, 0xf7];
  const next = () => (queue.length ? [queue[0]] : [unit(3, 0x5f, 0x7f, 0x7f)]);
  return {
    mem, press: () => { const was = on; on = false; return was ? [unit(0x7e, 1, 0)] : []; },
    handle(raw) {
      const b = [...raw]; if (b[0] !== 0xf0 || b[1] !== 0x40 || b[4] !== 8 || b[5] !== 2) return null; const at = b.slice(6, 9);
      if (b[3] === 0x7e) { on = b[7] === 1; mem.d[0x8a] = 1; if (on) { mem.d[0x88] = 0; mem.d[0x8d] = 255; mem.d[0x8c] = 0; } return on ? [unit(0x7e, 2, 0, 0)] : []; } if (!on) return [];
      if (b[3] === 2) { if (busy) return []; busy = true; queue = P.reported(mem.d, mem.s).map((x) => [...unit(0x10, ...x)]); return next(); } if (b[3] === 7) { if (busy && !queue.length) busy = false; if (queue.length && at.every((v, i) => queue[0][6 + i] === v)) { queue.shift(); return next(); } return []; }
      if (b[3] !== 0x10) return []; P.apply(b, mem.d, mem.s); return [unit(7, ...at)];
    },
  };
}

// ------------------------------------------------------------------ the definition
const itemsOf = (got, name) => (got?.list ?? []).map((data, i, l) => ({ object: 'sound', name: l.length > 1 ? `${F.PLACES[i]} ${F.nameOf(data)}` : F.nameOf(data) || name, data }));
export default {
  coverage: 'Edits all settings of a registration live: sounds in single, dual, split and four hands mode, effects, amp simulator, tone control, Virtual Technician, metronome and MIDI. Rhythm section and the 28 registrations as files of its USB memory. Built from the unit\'s own program.',
  sysex: 0x40, deviceId: false, identity: false, sds: false, minGap: 10, answer,
  isOwn: (b) => starts(b, 0xf0, 0x40) && b[4] === 4 && b[5] === 0x21, isRequest: () => false, recognise: () => false,
  unitSetup: [
    { name: 'Registration, MIDI Channel, Multi Timbre', value: 'Note them', where: 'The first Read, Send or change ends Registration mode, sets channel 1, multi-timbral off.', need: 'setting them again: the unit does not tell the editor what they were.', required: true },
    { name: 'MIDI cables', value: 'USB to Host, or MIDI IN and OUT', where: 'Both directions: the unit answers every change.', need: 'reading the settings.', required: true },
  ],
  speedTest: { only: true }, // the test would write settings that the unit cannot give back
  readFile: (name, bytes) => { const l = itemsOf(F.readFile(u8(bytes)), name); return l.length ? l : null; },
  files: [{ kind: ID, label: `${NAME} file`, accept: FILES, ext: '.km6', identify: (bytes, name) => { const got = F.readFile(u8(bytes)); return got ? { name: String(name).replace(/\.[^.]*$/, '') || NAME, notes: [`${got.list.length} registration${got.list.length > 1 ? 's' : ''}`] } : null; }, patches: (bytes) => itemsOf(F.readFile(u8(bytes)), '') }],
  midiNotes: ['A button on the unit ends the connection with the editor ("App. Disconnected"); the next change opens it again.', 'Connecting sets the MIDI channel to 1 and multi-timbral mode to off; the editor sends its own values again.', 'Program changes choose sounds: bank select MSB 121 or 95, as in the sound list of the manual.'],
  simulate, objects: [sound, system], _test: { stateOf, simulate, answer, WAIT },
};
