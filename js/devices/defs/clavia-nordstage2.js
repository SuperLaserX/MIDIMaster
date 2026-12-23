// The Nord Stage 2 (2011) and Stage 2 EX (2015): 400 programs, 300 synth sounds and what is played now. One editor, because
// one OS (3.00) serves both. Bytes: clavia-nordstage2-data.js; controls: clavia-nordstage2-params.js; evidence and
// hand-over: docs/devices/clavia-nordstage2.md.
import * as D from './clavia-nordstage2-data.js';
import { PROGRAM, SOUND, SECTIONS, LAYOUT, SOUND_LAYOUT, GROUP_INFO, PARTS, ZONES } from './clavia-nordstage2-params.js';
import { programToCommon, programFromCommon, soundToCommon, soundFromCommon, programCategory } from './clavia-nordstage2-translate.js';
import { simulator } from './clavia-nordstage2-sim.js';

const { range, SLOTS, read } = D;
const NAME = 'Nord Stage 2';
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const nameField = (send) => ({ length: 16, chars: D.CHARS, get: D.nameOf, set: D.withName, help: 'Up to 16 characters.', send });
const unit = { slot: 0 };
const slotOf = () => SLOTS[unit.slot];

// an empty place gives no answer: the edited program is asked for then, to tell it from a unit that is not there
const askFor = async (api, bytes, match, what) => {
  try { return await api.request(bytes, match, D.decode); } catch (err) {
    if (!noReply(err)) throw err;
    await api.request(D.askEdit(), D.isEdit, () => true);
    if (!what) return null;
    throw new Error(`${what} is empty.`);
  }
};
const isProg = (n) => (m) => D.isStored(m) && D.numberOf(m) === n, isSnd = (n) => (m) => D.isStoredSound(m) && D.numberOf(m) === n;
const progAsk = (api, n, what) => askFor(api, D.askStored(n), isProg(n), what), soundAsk = (api, n, what) => askFor(api, D.askStoredSound(n), isSnd(n), what);
const nameOr = async (d) => { const x = await d; return x ? D.nameOf(x) || '(no name)' : '(empty)'; };

/** One changed value: its controller, or the whole program when it has none. */
function change(ctx, p, d) {
  if (p.id === 'category') return D.encodeEdit(d);
  const cc = p.morph == null && !D.wholeProgram(d, p.id) && !['dual', 'focus'].includes(p.id) ? D.ccOf(d, p.id) : null;
  if (cc == null) return D.encodeEdit(d);
  const one = (id, n) => [0xb0 | chan(ctx), n, D.toCc(D.FIELDS[id], read(d, id))], slot = D.FIELDS[p.id].slot;
  // the number of a waveform stays in range with its kind
  return p.id === `kind${slot}` ? (read(d, `wave${slot}`) < 128 ? [one(p.id, cc), one(`wave${slot}`, 44)] : D.encodeEdit(d)) : [one(p.id, cc)];
}
const loaded = (ctx, key) => (ctx?.loaded?.has?.(key) && ctx.data?.[key]) || null;
const mirror = (ctx, d) => { const s = loaded(ctx, 'sound'); if (s) s.set(D.soundOf(d, slotOf(), s)); };
const mirrorSound = (ctx, d) => { const p = loaded(ctx, 'program'); if (p) p.set(D.withSound(p, slotOf(), d)); };

const place = (b, i) => b * 100 + i;
const program = {
  key: 'program', namesFrom: [], page: 'Program', icon: '♫', label: 'Program', size: D.SIZE, init: D.initProgram, params: PROGRAM, cols: 3, autoLoad: true, sections: SECTIONS, maxTabs: SECTIONS.length, layout: LAYOUT, groupInfo: GROUP_INFO,
  name: D.nameOf, nameField: nameField((d) => D.encodeEdit(d)),
  note: 'Changes are heard at once; use Store to keep them.',
  request: () => D.askEdit(), match: D.isEdit, decode: D.decode,
  sendParam: (p, _v, d, ctx) => { mirror(ctx, d); return change(ctx, p, d); },
  sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => { mirror(ctx, d); return D.encodeEdit(d); } },
  receive: (raw, data, ctx) => {
    if (raw[0] === 0xf0) return D.isEdit(raw) ? D.decode(raw) : null;
    if (raw[0] !== (0xb0 | chan(ctx))) return null;
    const d = Uint8Array.from(data);
    return D.applyController(d, raw[1], raw[2]) ? d : null;
  },
  toSyx: (d) => D.encodeEdit(d),
  fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.decode(m) : null; },
  actions: [{ label: 'Init', title: 'Start from a plain organ (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
  multi: {
    tab: 'zones', label: 'Sections and zones', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }, { label: 'MIDI out port', params: ['Port'] }, { label: 'MIDI out channel', params: ['Channel'] }],
    on: (i, d) => (read(d, 'dual') === 1 || SLOTS[read(d, 'focus')] === PARTS[i].slot) && read(d, `${PARTS[i].id}On${PARTS[i].slot}`) === 1 && read(d, `${PARTS[i].id}Zone${PARTS[i].slot}`) !== ZONES.indexOf('Off'),
    note: 'The channels on which each section is played from outside are set in the MIDI menu of the unit. Extern plays other instruments on the port and channel shown here.',
  },
  slots: {
    label: 'Programs', banks: [...D.BANKS.map((l, i) => [i, `Bank ${l}`]), [4, 'Live']], count: (b) => (b === 4 ? D.LIVE : 100), slotLabel: (b, i) => (b === 4 ? `Live ${i + 1}` : D.placeOf(place(b, i))), name: D.nameOf, needs: 'reply',
    // the unit has no request for a Live program: it is selected, then what is played is read
    fetch: async (api, b, i) => {
      if (b < 4) return progAsk(api, place(b, i), `Program ${D.placeOf(place(b, i))}`);
      api.send([[0xc0 | chan(api.ctx), 100 + i]]);
      await wait(400);
      return api.request(D.askEdit(), D.isEdit, D.decode);
    },
    fetchName: (api, b, i) => (b === 4 ? Promise.resolve(`Live ${i + 1}`) : nameOr(progAsk(api, place(b, i)))),
    // a program change to the program already selected does nothing: another one goes first
    recall: (b, i, ctx) => { const c = chan(ctx); return b === 4 ? [[0xc0 | c, 100 + i]] : [[0xb0 | c, 0, 0], [0xb0 | c, 32, b], [0xc0 | c, i ^ 1], [0xc0 | c, i]]; },
    // a Live program keeps what is played while it is selected
    store: (b, i, ctx, d) => (b === 4 ? [[0xc0 | chan(ctx), 100 + i], D.encodeEdit(d)] : D.encodeStored(place(b, i), d)),
    note: (b) => (b === 4 ? 'Reading or storing a Live program selects it on the unit.' : 'Five programs on each of 20 pages, as on the unit. Store needs Memory Protection Off on the unit.'),
  },
  generator: true, category: programCategory, toCommon: programToCommon, fromCommon: programFromCommon,
};

const inSlot = (m) => D.isSlotSound(m) && m[7] === unit.slot;
const sound = {
  key: 'sound', page: 'Synth sound', icon: '◆', label: 'Synth sound', size: D.SOUND_SIZE, init: D.initSound, params: SOUND, cols: 3, layout: SOUND_LAYOUT, groupInfo: GROUP_INFO,
  name: D.nameOf, nameField: nameField(null),
  note: 'The synth section of the chosen slot. Its name counts when it is stored.',
  target: { label: 'Slot', title: 'The slot whose synth this page reads and edits', options: () => SLOTS.map((l, i) => [i, l]), value: () => unit.slot, set: (v) => { unit.slot = Number(v); } },
  request: () => D.askSound(unit.slot), match: inSlot, decode: D.decode,
  sendParam: (_p, _v, d, ctx) => { mirrorSound(ctx, d); return D.encodeSlotSound(unit.slot, d); },
  sendAll: { label: 'Send to the slot', title: 'Send the sound to the chosen slot (heard at once, not stored)', build: (d, ctx) => { mirrorSound(ctx, d); return D.encodeSlotSound(unit.slot, d); } },
  receive: (raw, data, ctx) => {
    if (raw[0] === 0xf0) return inSlot(raw) ? D.decode(raw) : null;
    // a controller reaches the slot in focus: only a program that was read tells which one that is
    const p = loaded(ctx, 'program');
    if (raw[0] !== (0xb0 | chan(ctx)) || !p || SLOTS[read(p, 'focus')] !== slotOf()) return null;
    const d = D.withSound(p, slotOf(), data), was = Uint8Array.from(d);
    if (!D.applyController(d, raw[1], raw[2])) return null;
    const s = D.soundOf(d, slotOf(), data);
    return D.soundOf(was, slotOf(), data).some((x, i) => x !== s[i]) ? s : null;
  },
  toSyx: (d) => D.encodeSlotSound(unit.slot, d),
  fromSyx: (msgs) => { const m = msgs.find(D.isSound); return m ? D.decode(m) : null; },
  slots: {
    label: 'Synth sounds', banks: [[0, 'Synth sounds']], count: D.SOUNDS, slotLabel: (_b, i) => D.soundPlace(i), name: D.nameOf, needs: 'reply',
    fetch: (api, _b, i) => soundAsk(api, i, `Synth sound ${D.soundPlace(i)}`), fetchName: (api, _b, i) => nameOr(soundAsk(api, i)),
    play: async (api, _b, i) => { const d = await soundAsk(api, i, `Synth sound ${D.soundPlace(i)}`); mirrorSound(api.ctx, d); api.send([D.encodeSlotSound(unit.slot, d)]); },
    store: (_b, i, _ctx, d) => D.encodeStoredSound(i, d),
    note: 'Play puts the sound into the chosen slot. Store needs Memory Protection Off on the unit.',
  },
  generator: true, category: () => 'other-synth', toCommon: soundToCommon, fromCommon: soundFromCommon,
};

const step = (label, entry, bytes, accept) => ({ label, entry, expect: 1, timeout: 600, silentOk: true, seconds: 0.25, bytes, accept });
const MENU = (n, name) => `SHIFT + PROGRAM ${n} (${name}), then PAGE`;
export default {
  simulate: simulator,
  sysex: { manufacturer: [0x33], model: [D.MODEL], deviceIdDefault: 0x7f },
  deviceId: false, identity: false, // the OS takes every id and answers no identity request
  minGap: 5,
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 200 : b[0] !== 0xf0 ? 0 : D.isStored(b) || D.isStoredSound(b) ? 150 : D.isProgram(b) || D.isSound(b) ? 60 : 0),
  unitSetup: [
    { name: 'MIDI Global, Channel', value: 'MIDI or USB, channel as on this page', where: MENU(3, 'MIDI'), need: 'everything.', more: 'The channel of one connection only: MIDI 1-16 are the sockets, USB 1-16 the USB port.' },
    { name: 'MIDI Ctrl Change and Prog Change', value: 'Snd&Rcv', where: MENU(3, 'MIDI'), need: 'live edits and Play.' },
    { name: 'Memory Protection', value: 'Off', where: MENU(1, 'SYSTEM'), need: 'storing.' },
  ],
  recognise: (raw) => D.isProgram(raw) || D.isSound(raw),
  isOwn: D.isOurs, isRequest: D.isAsk,
  describe: (raw) => {
    if (!D.isOurs(raw)) return null;
    if (D.isProgram(raw)) return `${NAME} program ${D.isStored(raw) ? D.placeOf(D.numberOf(raw)) : '(edit buffer)'}`;
    if (D.isSound(raw)) return D.isStoredSound(raw) ? `${NAME} synth sound ${D.soundPlace(D.numberOf(raw))}` : `${NAME} synth of slot ${SLOTS[raw[7]] ?? ''}`;
    return D.isAsk(raw) ? `${NAME} request` : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    const prog = D.isProgram(m);
    if (!prog && !D.isSound(m)) return [];
    const data = D.decode(m);
    const label = prog ? (D.isStored(m) ? `Program ${D.placeOf(D.numberOf(m))}` : 'Program') : D.isStoredSound(m) ? `Synth sound ${D.soundPlace(D.numberOf(m))}` : `Synth of slot ${SLOTS[m[7]] ?? ''}`;
    return [{ key: String(i), label, name: D.nameOf(data), object: prog ? 'program' : 'sound', data, msgs: [m] }];
  }),
  skipOnSend: (raw) => (D.isAsk(raw) ? 'requests' : null),
  sendQuestion: (msgs) => {
    const p = msgs.filter(D.isStored).length, s = msgs.filter(D.isStoredSound).length, count = (n, what) => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : '');
    return p + s ? { title: 'Store', ok: 'Send', text: `This replaces ${[count(p, 'program'), count(s, 'synth sound')].filter(Boolean).join(' and ')} in the unit's memory.`, more: 'Save the unit\'s own first: Complete dump. Memory Protection must be Off on the unit.' } : null;
  },
  fullDump: [
    { label: 'Edit buffer', expect: 1, timeout: 3000, seconds: 0.5, bytes: () => D.askEdit(), accept: D.isEdit },
    ...range(D.COUNT).map((n) => step(`Program ${D.placeOf(n)}`, `Programs, bank ${D.BANKS[Math.floor(n / 100)]}`, () => D.askStored(n), isProg(n))),
    ...range(D.SOUNDS).map((n) => step(`Synth sound ${D.soundPlace(n)}`, 'Synth sounds', () => D.askStoredSound(n), isSnd(n))),
  ],
  objects: [program, sound],
  usage: 'Use the USB port or the MIDI sockets, whichever the MIDI Global channel on the unit names.',
  coverage: `Edits every value of a ${NAME} or Stage 2 EX program (both slots, morphs, zones, outputs) and of its synth sounds live, reads and stores all 400 programs, the five Live programs and 300 synth sounds, for OS 3.00. Pianos and samples are chosen by number: the unit does not tell their names over MIDI. The System, Sound, MIDI and Extern menu settings are not reachable. Checked against the unit's own OS in an emulator.`,
};
