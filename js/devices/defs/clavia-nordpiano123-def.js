// The Nord Piano (2010), Piano 2 (2012) and Piano 3 (2016): one editor for all three. Bytes: clavia-nordpiano123-data.js; controls:
// clavia-nordpiano123-params.js; evidence and hand-over: docs/devices/clavia-nordpiano123.md.
import { UNITS, CHARS, REACH, range } from './clavia-nordpiano123-data.js';
import { controls, sections, layout } from './clavia-nordpiano123-params.js';
import { translatorOf } from './clavia-nordpiano123-translate.js';
import { simulatorOf } from './clavia-nordpiano123-sim.js';
import { programFiles } from './clavia-nord-files.js';

const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// The places as the picker has them: [first, how many, label, may be empty]. The messages of the Piano 2 and 3 carry the first 128 only.
const BLOCKS = {
  p1: range(4).map((i) => [i * 30, 30, `${i * 6 + 1}:1 to ${i * 6 + 6}:5`]),
  p2: [[0, 60, 'Bank A, 1:1 to 12:5'], [60, 60, 'Bank A, 13:1 to 24:5'], [120, 8, 'Bank B, 1:1 to 2:3'], [128, 52, 'Bank B, 2:4 to 12:5'], [180, 60, 'Bank B, 13:1 to 24:5']],
  p3: [[0, 50, 'Bank A'], [50, 50, 'Bank B'], [100, 28, 'Bank C, 1:1 to 6:3'], [128, 22, 'Bank C, 6:4 to 10:5'], [150, 50, 'Bank D']],
};
const MENUS = {
  p1: { chan: 'MIDI Channel', cc: 'Control Change Mode', pc: 'Program Change Mode' }, p2: { chan: 'MIDI Channel', cc: 'Control Change (CC) Mode', pc: 'Program Change Mode' },
  p3: { chan: 'Channel Global', cc: 'Control Change Mode', pc: 'Program Change Mode' },
};

export function pianoDef(key) {
  const U = UNITS[key], NAME = U.NAME, params = controls(key, U), blocks = BLOCKS[key], T = translatorOf(key, U), three = key === 'p3';
  const place = (b, i) => blocks[b][0] + i, reached = (b) => blocks[b][0] < REACH, isPlace = (n) => (m) => U.isStored(m) && U.numberOf(m) === n;
  /** A program, or null for an empty place. */
  async function stored(api, n) {
    if (n < REACH) {
      try { return await api.request(U.askStored(n), isPlace(n), U.decode); } catch (err) {
        if (!noReply(err)) throw err;
        await api.request(U.askEdit(), U.isEdit, () => true); // an empty place gives no answer: is the unit there?
        return null;
      }
    }
    for (const m of U.load(chan(api.ctx), n)) { api.send(m); if ((m[0] & 0xf0) === 0xc0) await wait(250); }
    const d = await api.request(U.askEdit(), U.isEdit, U.decode);
    return U.isEmpty(d) ? null : d;
  }
  const FILES = programFiles({ P: U.files, NAME, live: U.live, nameOf: U.nameOf, fromFile: U.files.fromFile, label: () => 'Program', opened: 'Send puts it into the unit.', saved: 'Saved as a file for the sound manager.' });
  const program = {
    key: 'program', namesFrom: [], page: 'Program', icon: '♫', label: 'Program', size: U.SIZE, init: U.initProgram, params, cols: 3, autoLoad: true, sections: sections(U), layout: layout(params),
    name: U.nameOf, nameField: { length: 16, chars: CHARS, get: U.nameOf, set: U.withName, help: 'Up to 16 characters.', send: (d) => U.encodeEdit(d) },
    note: 'Changes are heard at once; use Store to keep them. In Live the unit keeps them itself.',
    request: () => U.askEdit(), match: U.isEdit, decode: U.decode,
    sendParam: (p, _v, d, ctx) => { const cc = U.ccOf(p.id); return cc == null ? U.encodeEdit(d) : [[0xb0 | chan(ctx), cc, U.toCc(U.FIELDS[p.id], U.read(d, p.id))]]; },
    sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored; in Live the unit keeps it)', memory: false, build: (d) => [U.encodeEdit(d)] },
    receive: (raw, data, ctx) => {
      if (raw[0] === 0xf0) return U.isEdit(raw) ? U.decode(raw) : null;
      if (raw[0] !== (0xb0 | chan(ctx))) return null;
      const d = Uint8Array.from(data);
      return U.applyController(d, raw[1], raw[2]) ? d : null;
    },
    toSyx: (d) => U.encodeEdit(d),
    fromSyx: (msgs) => { const m = msgs.find(U.isProgram); return m ? U.decode(m) : null; },
    actions: [{ label: 'Init', title: 'Start from the unit\'s own start values (not sent until you change something or press Send)', run: (api) => api.setData(U.initProgram()) }, ...FILES.actions],
    slots: {
      label: 'Programs', banks: blocks.map(([, , l], i) => [i, l]), count: (b) => blocks[b][1], slotLabel: (b, i) => U.placeOf(place(b, i)), name: U.nameOf, needs: 'reply',
      writable: reached, namesOnOpen: reached,
      fetch: async (api, b, i) => { const n = place(b, i), d = await stored(api, n); if (!d) throw new Error(`Program ${U.placeOf(n)} is empty.`); return d; },
      fetchName: async (api, b, i) => { const d = await stored(api, place(b, i)); return d ? U.nameOf(d) || '(no name)' : '(empty)'; },
      scanNote: (b) => (reached(b) ? null : 'The unit selects these programs one after another to read them. Unsaved changes on the unit are lost.'),
      recall: (b, i, ctx) => U.select(chan(ctx), place(b, i)),
      store: (b, i, _ctx, d) => U.encodeStored(place(b, i), d),
      note: (b) => (reached(b) ? 'Store needs Memory Protect Off on the unit.' : 'Reading a program here selects it on the unit. To store here: Send, then STORE on the unit.'),
    },
    generator: true, category: T.category, toCommon: T.toCommon, fromCommon: T.fromCommon,
  };
  const last = U.count - 1, LATE = `Programs ${U.placeOf(REACH)} to ${U.placeOf(last)}`;
  const step = (n) => {
    const far = n >= REACH, b = blocks.findIndex(([at, len]) => n < at + len);
    return {
      label: `Program ${U.placeOf(n)}`, entry: U.banks > 1 ? `Programs, bank ${'ABCD'[Math.floor(n / U.places)]}` : `Programs ${blocks[b][2]}`, expect: 1, timeout: far ? 900 : 600, silentOk: true, seconds: far ? (key === 'p2' ? 0.7 : 0.5) : 0.25,
      ...(far ? { group: LATE, optional: true } : {}),
      bytes: (ctx) => (far ? [...U.load(chan(ctx), n), U.askEdit()] : U.askStored(n)),
      accept: far ? (m) => U.isEdit(m) && !U.isEmpty(U.decode(m)) : isPlace(n), // an empty place loads the start values
    };
  };
  const M = MENUS[key], menu = (name, button) => (three ? `${name} menu: PROG/MENU dial; VALUE and the dial change it` : `SHIFT + PROGRAM ${button} (${name}), Up / Down; SHIFT + Up / Down changes it`);
  return {
    simulate: simulatorOf(U),
    sysex: { manufacturer: [0x33], model: [U.model], deviceIdDefault: 0x7f },
    deviceId: false, identity: false, // the unit takes every id and answers no identity request
    minGap: 5,
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 200 : b[0] !== 0xf0 ? 0 : U.isStored(b) ? 100 : U.isEdit(b) ? 60 : 0),
    unitSetup: [
      { name: M.chan, value: 'the channel on this page', where: menu('MIDI', 2), need: 'live edits and Play.', required: true },
      { name: `${M.cc} and ${M.pc}`, value: three ? 'Send/Receive' : 'Send/Recv', where: menu('MIDI', 2), need: 'live edits and Play.' },
      { name: three ? 'Memory Protection' : 'Memory Protect', value: 'Off', where: menu('SYSTEM', 1), need: 'storing.' },
    ],
    recognise: (raw) => U.isProgram(raw),
    isOwn: U.isOurs, isRequest: U.isAsk,
    describe: (raw) => {
      if (!U.isOurs(raw)) return null;
      if (U.isProgram(raw)) return `${NAME} program ${U.isStored(raw) ? U.placeOf(U.numberOf(raw)) : '(edit buffer)'}`;
      return U.isAsk(raw) ? `${NAME} request` : null;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      if (!U.isProgram(m)) return [];
      const data = U.decode(m);
      return [{ key: String(i), label: U.isStored(m) ? `Program ${U.placeOf(U.numberOf(m))}` : 'Program', name: U.nameOf(data), object: 'program', data, msgs: [m] }];
    }),
    readFile: FILES.readFile,
    skipOnSend: (raw) => (U.isAsk(raw) ? 'requests' : null),
    sendQuestion: (msgs) => {
      const n = msgs.filter(U.isStored).length;
      return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n} program${n === 1 ? '' : 's'} in the unit's memory.`, more: 'Save the unit\'s own first: Complete dump. Memory Protect must be Off on the unit.' } : null;
    },
    fullDump: [
      { label: 'Edit buffer', expect: 1, timeout: 3000, seconds: 0.5, bytes: () => U.askEdit(), accept: U.isEdit },
      ...range(U.count).map(step),
    ],
    objects: [program],
    usage: `Use the USB port or the MIDI sockets: the unit listens to both.${key === 'p2' ? ' After a Send or a Store its display shows a message for two seconds; Play works after that.' : ''}`,
    coverage: `Edits ${NAME} programs live (OS ${U.os}) and reads all ${U.count}. ${U.count > REACH ? `Stores ${U.placeOf(0)} to ${U.placeOf(REACH - 1)}; for other places, send the program and press STORE on the unit.` : 'Stores to every place.'} Opens and saves the files of the sound manager (.${U.kind}). Pianos${U.has('sample') ? ' and samples' : ''} show by number: the unit does not send their names. Not covered: reading or storing the five Live programs, and the menus. Checked with its own OS in an emulator, not on hardware.`,
  };
}
