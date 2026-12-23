// The Nord Wave (2008): 1024 programs of two slots each. Bytes: clavia-nordwave-data.js; controls: clavia-nordwave-params.js;
// evidence and hand-over: docs/devices/clavia-nordwave.md.
import * as D from './clavia-nordwave-data.js';
import { PROGRAM, SECTIONS, LAYOUT, GROUP_INFO } from './clavia-nordwave-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordwave-translate.js';
import { simulator } from './clavia-nordwave-sim.js';

const { range, SLOTS, read, FIELDS } = D;
const NAME = 'Nord Wave';
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const partOf = (ctx, status) => ((status & 15) - chan(ctx)) & 15; // 0 slot A and the shared values, 1 slot B
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
const RECEIVE = 'MIDI Recv Bank, Bank:All, STORE';
const WARN = 'On the unit first: Memory Protect Off, then SHIFT + SLOT B, UP to MIDI Recv Bank, dial to Bank:All, STORE.';

// An empty place gives no answer. Something else is asked for then, to tell it from a unit that is not there: the edited
// program, and when that is an empty place too, the controllers.
const alive = async (api) => {
  try { await api.request(D.askEdit(), D.isEdit, () => true); } catch (err) {
    if (!noReply(err)) throw err;
    await api.request(D.askControllers(), (m) => (m[0] & 0xf0) === 0xb0 && m[1] === FIELDS.focus.cc, () => true);
  }
};
const isPlace = (n) => (m) => D.isStored(m) && D.numberOf(m) === n;
const stored = async (api, n) => {
  try { return await api.request(D.askStored(n), isPlace(n), D.decode); } catch (err) {
    if (!noReply(err)) throw err;
    await alive(api);
    return null;
  }
};

/** One changed value: its controllers, or the whole program when they can't say it. */
function change(ctx, p, d) {
  const one = (id) => { const f = FIELDS[id], v = f.cc == null ? null : D.toCc(f, read(d, id)); return v == null ? null : [0xb0 | ((chan(ctx) + (f.slot === 'B' ? 1 : 0)) & 15), f.cc, v]; };
  const out = p.id === 'category' || p.morph != null ? [null] : (p.key === 'playing' ? ['layer', 'focus'] : [p.id]).map(one);
  return out.includes(null) ? D.encodeEdit(d) : out;
}

const place = (b, i) => b * D.PLACES + i;
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: D.SIZE, init: D.initProgram, params: PROGRAM, cols: 3, autoLoad: true, sections: SECTIONS, maxTabs: SECTIONS.length, layout: LAYOUT, groupInfo: GROUP_INFO,
  name: D.nameOf, nameField: { length: 16, chars: D.CHARS, get: D.nameOf, set: D.withName, help: 'Up to 16 characters.', send: (d) => D.encodeEdit(d) },
  note: 'Changes are heard at once; use Store to keep them.',
  request: () => D.askEdit(), match: D.isEdit, decode: D.decode,
  sendParam: (p, _v, d, ctx) => change(ctx, p, d),
  sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored)', build: (d) => D.encodeEdit(d) },
  receive: (raw, data, ctx) => {
    if (raw[0] === 0xf0) return D.isEdit(raw) ? D.decode(raw) : null;
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const d = Uint8Array.from(data);
    return D.applyController(d, partOf(ctx, raw[0]), raw[1], raw[2]) ? d : null;
  },
  toSyx: (d) => D.encodeEdit(d),
  fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.decode(m) : null; },
  actions: [{ label: 'Init', title: 'Start from a plain sound (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
  multi: {
    tab: 'slots', label: 'Slots', count: SLOTS.length, section: (i) => `sound${SLOTS[i]}`, partLabel: (i) => `Slot ${SLOTS[i]}`,
    columns: [{ label: 'Level', params: ['Level'] }, { label: 'Waveform 1', params: ['Waveform'] }, { label: 'Filter', params: ['Freq'] }, { label: 'Chorus', params: ['Chorus'] }],
    on: (i, d) => read(d, 'layer') === 1 || read(d, 'focus') === i,
    note: 'Slot A takes controllers on the unit\'s MIDI channel, slot B on the next one. To play the slots from two channels, set MIDI Channel on the unit to Bi-Timb: slot A is then on channel 1, slot B on 2.',
  },
  slots: {
    label: 'Programs', banks: range(D.BANKS).map((i) => [i, `Bank ${i + 1}`]), count: D.PLACES, slotLabel: (b, i) => D.placeOf(place(b, i)), name: D.nameOf, needs: 'reply',
    fetch: async (api, b, i) => { const n = place(b, i), d = await stored(api, n); if (!d) throw new Error(`Program ${D.placeOf(n)} is empty.`); return d; },
    fetchName: async (api, b, i) => { const d = await stored(api, place(b, i)); return d ? D.nameOf(d) || '(no name)' : '(empty)'; },
    // a program change to the program already selected does nothing: another one goes first
    recall: (b, i, ctx) => { const c = chan(ctx); return [[0xb0 | c, 32, b], [0xc0 | c, i ^ 1], [0xc0 | c, i]]; },
    store: (b, i, _ctx, d) => D.encodeStored(place(b, i), d),
    storeQuestion: (b, i) => `Store into ${D.placeOf(place(b, i))}? This replaces what is there. ${WARN} The manual says that this STORE erases the banks (OS 2.14 kept them when we ran it): save a complete dump first.`,
    // the unit takes it only on its Receive Bank page, and says nothing over MIDI when it does not
    stored: async (api, b, i, d) => { const r = await stored(api, place(b, i)); return !!r && r.every((x, k) => x === d[k]); },
    note: `Store works only while the unit shows Ready to receive (${RECEIVE}). That STORE may erase the banks: save them first. Without it: Send to the edit buffer, then STORE twice on the unit.`,
  },
  generator: true, category: programCategory, toCommon: programToCommon, fromCommon: programFromCommon,
};

const MENU = 'SHIFT + SLOT B (MIDI), then UP';
export default {
  simulate: simulator,
  sysex: { manufacturer: [0x33], model: [D.MODEL], deviceIdDefault: 0x7f },
  deviceId: false, identity: false, // the OS takes every id and answers no identity request
  minGap: 5,
  // measured: a program change loads after about a third of a second, and a dump or a second change before that is lost
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 450 : b[0] !== 0xf0 ? 0 : D.isStored(b) ? 150 : D.isEdit(b) ? 60 : 0),
  unitSetup: [
    { name: 'MIDI Ctrl A and Ctrl B Channel', value: 'Auto', where: MENU, need: 'live edits.', more: 'Slot A is then on the MIDI Channel, slot B on the next one. With MIDI Channel at Bi-Timb: slot A on 1, slot B on 2.' },
    { name: 'MIDI Ctrl Change and Prog Change', value: 'Snd&Rcv', where: MENU, need: 'live edits and Play.' },
    { name: 'Memory Protect', value: 'Off', where: 'SHIFT + SLOT A (System), then UP', need: 'Store.' },
    { name: 'MIDI Recv Bank', value: 'Bank:All, STORE, each time', where: MENU, need: 'Store.', more: 'The manual says this STORE erases the banks at once. Make a complete dump first. OS 2.14 kept them in our tests.' },
    { name: 'Program', value: 'one that is not empty', need: 'reading the edit buffer.' },
  ],
  recognise: D.isProgram, isOwn: D.isOurs, isRequest: D.isAsk,
  describe: (raw) => {
    if (!D.isOurs(raw)) return null;
    if (D.isProgram(raw)) return `${NAME} program ${D.isStored(raw) ? D.placeOf(D.numberOf(raw)) : '(edit buffer)'}`;
    return D.isAsk(raw) ? `${NAME} request` : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!D.isProgram(m)) return [];
    const data = D.decode(m);
    return [{ key: String(i), label: D.isStored(m) ? `Program ${D.placeOf(D.numberOf(m))}` : 'Program', name: D.nameOf(data), object: 'program', data, msgs: [m] }];
  }),
  skipOnSend: (raw) => (D.isAsk(raw) ? 'requests' : null),
  sendQuestion: (msgs) => {
    const n = new Set(msgs.filter(D.isStored).map(D.numberOf)).size;
    return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n === 1 ? '1 program' : `${n} programs`} in the unit's memory. ${WARN}`, more: 'That STORE may erase the banks at once (so says the manual). Save the unit\'s own programs first: Complete dump.' } : null;
  },
  fullDump: [
    { label: 'Edit buffer', expect: 1, timeout: 1500, silentOk: true, seconds: 0.3, bytes: () => D.askEdit(), accept: D.isEdit },
    ...range(D.COUNT).map((n) => ({ label: `Program ${D.placeOf(n)}`, entry: `Programs, bank ${Math.floor(n / D.PLACES) + 1}`, expect: 1, timeout: 600, silentOk: true, seconds: 0.25, bytes: () => D.askStored(n), accept: isPlace(n) })),
  ],
  objects: [program],
  usage: 'Connect both MIDI sockets. The USB port is for the maker\'s sound manager and carries no MIDI.',
  coverage: `Edits every value of a ${NAME} program live (both slots, morphs, effects), reads all 1024 programs, and stores them while the unit is on its Receive Bank page. For OS 2.14. Samples and sampled waves are chosen by number: the unit does not tell their names over MIDI. The System and MIDI menu settings are not reachable. Checked against the unit's own OS in an emulator.`,
};
