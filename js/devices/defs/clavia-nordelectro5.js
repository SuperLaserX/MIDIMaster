// The Nord Electro 5 (5D and 5HP, 2015): 400 programs of two parts and what is played now. Bytes:
// clavia-nordelectro5-data.js; controls: clavia-nordelectro5-params.js; evidence and hand-over:
// docs/devices/clavia-nordelectro5.md.
import * as D from './clavia-nordelectro5-data.js';
import { PROGRAM, SECTIONS, LAYOUT, GROUP_INFO, PARTS } from './clavia-nordelectro5-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordelectro5-translate.js';
import { simulator } from './clavia-nordelectro5-sim.js';

const { range, read } = D;
const NAME = 'Nord Electro 5';
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// The places as the picker has them: [first, how many, label]. The unit's messages carry 1:01 to 3:28 only.
const BLOCKS = [[0, 50, 'Bank 1'], [50, 50, 'Bank 2'], [100, 28, 'Bank 3, 01-28'], [128, 22, 'Bank 3, 29-50'], ...range(5).map((i) => [150 + i * 50, 50, `Bank ${i + 4}`])];
const place = (b, i) => BLOCKS[b][0] + i, reached = (b) => BLOCKS[b][0] < D.REACH;
const isPlace = (n) => (m) => D.isStored(m) && D.numberOf(m) === n;
/** A program, or null for an empty place. */
async function stored(api, n) {
  if (n < D.REACH) {
    try { return await api.request(D.askStored(n), isPlace(n), D.decode); } catch (err) {
      if (!noReply(err)) throw err;
      await api.request(D.askEdit(), D.isEdit, () => true); // an empty place gives no answer: is the unit there?
      return null;
    }
  }
  api.send(D.select(chan(api.ctx), n));
  await wait(250);
  const d = await api.request(D.askEdit(), D.isEdit, D.decode);
  return D.isEmpty(d) ? null : d;
}

/** One changed value: its controller, or the whole program when it has none. */
function change(ctx, p, d) {
  const cc = D.ccOf(d, p.id);
  return cc == null ? D.encodeEdit(d) : [[0xb0 | chan(ctx), cc, D.toCc(D.FIELDS[p.id], read(d, p.id))]];
}

const program = {
  key: 'program', namesFrom: [], page: 'Program', icon: '♫', label: 'Program', size: D.SIZE, init: D.initProgram, params: PROGRAM, cols: 3, autoLoad: true, sections: SECTIONS, maxTabs: SECTIONS.length, layout: LAYOUT, groupInfo: GROUP_INFO,
  name: D.nameOf, nameField: { length: 16, chars: D.CHARS, get: D.nameOf, set: D.withName, help: 'Up to 16 characters.', send: (d) => D.encodeEdit(d) },
  note: 'Changes are heard at once; use Store to keep them. Works on programs, not on Live or Set List.',
  request: () => D.askEdit(), match: D.isEdit, decode: D.decode,
  sendParam: (p, _v, d, ctx) => change(ctx, p, d),
  // the unit takes it in Program mode only, so that is chosen first
  sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => [D.programMode(chan(ctx)), D.encodeEdit(d)] },
  receive: (raw, data, ctx) => {
    if (raw[0] === 0xf0) return D.isEdit(raw) ? D.decode(raw) : null;
    if (raw[0] !== (0xb0 | chan(ctx))) return null;
    const d = Uint8Array.from(data);
    return D.applyController(d, raw[1], raw[2]) ? d : null;
  },
  toSyx: (d) => D.encodeEdit(d),
  fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.decode(m) : null; },
  actions: [{ label: 'Init', title: 'Start from the unit\'s own start values (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
  multi: {
    tab: 'parts', label: 'Parts', count: 2, section: (i) => `part${i}`, partLabel: (i) => `Part ${PARTS[i]}`,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Engine', params: ['Engine'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'SustPed', params: ['SustPed'] }, { label: 'CtrlPed', params: ['CtrlPed'] }],
    on: (i, d) => read(d, `on${'LU'[i]}`) === 1,
    note: 'The channels on which each part is played from outside (Lower Rcv, Upper Rcv) are set in the MIDI menu of the unit.',
  },
  slots: {
    label: 'Programs', banks: BLOCKS.map(([, , l], i) => [i, l]), count: (b) => BLOCKS[b][1], slotLabel: (b, i) => D.placeOf(place(b, i)), name: D.nameOf, needs: 'reply',
    writable: reached, namesOnOpen: reached,
    fetch: async (api, b, i) => { const n = place(b, i), d = await stored(api, n); if (!d) throw new Error(`Program ${D.placeOf(n)} is empty.`); return d; },
    fetchName: async (api, b, i) => { const d = await stored(api, place(b, i)); return d ? D.nameOf(d) || '(no name)' : '(empty)'; },
    scanNote: (b) => (reached(b) ? null : 'The unit selects these programs one after another to read them. Unsaved changes on the unit are lost.'),
    recall: (b, i, ctx) => D.select(chan(ctx), place(b, i)),
    store: (b, i, _ctx, d) => D.encodeStored(place(b, i), d),
    note: (b) => (reached(b) ? 'Store needs Memory Protect Off on the unit.' : 'Reading a program here selects it on the unit. To store here: Send, then STORE on the unit.'),
  },
  generator: true, category: programCategory, toCommon: programToCommon, fromCommon: programFromCommon,
};

const LATE = 'Programs 3:29 to 8:50';
const step = (n) => {
  const far = n >= D.REACH;
  return {
    label: `Program ${D.placeOf(n)}`, entry: `Programs, bank ${Math.floor(n / 50) + 1}`, expect: 1, timeout: far ? 900 : 600, silentOk: true, seconds: far ? 0.5 : 0.25,
    ...(far ? { group: LATE, optional: true } : {}),
    bytes: (ctx) => (far ? [...D.select(chan(ctx), n), D.askEdit()] : D.askStored(n)),
    accept: far ? (m) => D.isEdit(m) && !D.isEmpty(D.decode(m)) : isPlace(n), // an empty place loads the start values
  };
};
const MENU = (key, n) => `SHIFT + ${key}, item ${n}; SHIFT and the dial change it`;
export default {
  simulate: simulator,
  sysex: { manufacturer: [0x33], model: [D.MODEL], deviceIdDefault: 0x7f },
  deviceId: false, identity: false, // the OS takes every id and answers no identity request
  minGap: 5,
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 200 : b[0] !== 0xf0 ? 0 : D.isStored(b) ? 100 : D.isEdit(b) ? 60 : 0),
  unitSetup: [
    { name: 'Program', value: 'a program selected', where: 'PROG dial; the LED of Live 1-3 and Set List off', need: 'everything: the unit does not send or take Live programs and set lists.', required: true },
    { name: 'Channel Global', value: 'the channel on this page', where: MENU('MIDI', 2), need: 'live edits and Play.' },
    { name: 'Control Change Mode and Program Change Mode', value: 'Send/Receive', where: MENU('MIDI', '6 and 7'), need: 'live edits and Play.' },
    { name: 'Memory Protect', value: 'Off', where: MENU('SYSTEM', 1), need: 'storing.' },
  ],
  recognise: (raw) => D.isProgram(raw),
  isOwn: D.isOurs, isRequest: D.isAsk,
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
    const n = msgs.filter(D.isStored).length;
    return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n} program${n === 1 ? '' : 's'} in the unit's memory.`, more: 'Save the unit\'s own first: Complete dump. Memory Protect must be Off on the unit.' } : null;
  },
  fullDump: [
    { label: 'Edit buffer', expect: 1, timeout: 3000, seconds: 0.5, bytes: () => D.askEdit(), accept: D.isEdit },
    ...range(D.COUNT).map(step),
  ],
  objects: [program],
  usage: 'Use the USB port or the MIDI sockets: the unit listens to both.',
  coverage: `Edits every value of a ${NAME} program live, stores programs 1:01 to 3:28 and reads all 400, for OS 2.04. Over MIDI the unit stores no other places: send the program and press STORE on the unit. Live programs, set lists and the menus are not reachable. Pianos and samples are chosen by number: the unit does not tell their names. Checked against the unit's own OS in an emulator, not on hardware.`,
};
