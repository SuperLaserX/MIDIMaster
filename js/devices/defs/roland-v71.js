// Roland V71 (V-Drums sound module, also the module of the TD-713 and TD-716 kits): kits, set lists, trigger banks and the setup over SysEx. Built from Roland's MIDI Implementation 1.12
// (2024), the Data List and the Reference Manual; the program that runs the unit was not read: nothing here was checked against it, nor on a unit. docs/devices/roland-v71.md.
//
// The address map has no edit buffer: the 200 kits, 32 set lists and 16 trigger banks lie in the memory itself, and the unit keeps what is changed. So the pages work on one kit, list or bank of
// the memory, the one read last (stateOf), whatever the unit plays since. Every send of a whole kit asks first and names the kit. The TD-50 (roland-td50.js) works the same way.
import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { zencore } from './zencore-layout.js';
import { zencoreAreas, at } from './zencore-areas.js';
import * as P from './roland-v71-params.js';
import { notes } from './roland-v71-lists.js';
import { toCommon, fromCommon } from './roland-v71-translate.js';

const { KIT, SET_LIST, TRIGGER, SETUP, CURRENT, upTo, num } = P;
const N = 'V71', KITS = 200, LISTS = 32, BANKS = 16;
const Z = zencore({ model: [1, 6, 1] });
const A = zencoreAreas(Z, {
  name: N, definition: () => def,
  areas: [
    { key: 'current', label: 'Kit being played', base: 0, L: CURRENT, object: null, dump: false, seconds: 1 },
    { key: 'setup', label: 'Setup', base: at(1), L: SETUP, object: 'setup', seconds: 1 },
    { key: 'triggers', label: (i) => `Trigger bank ${i + 1}`, base: at(2), step: at(0, 1), count: BANKS, L: TRIGGER, object: 'trigger', entry: 'Trigger banks', seconds: 2, init: (i) => P.setSplitText(TRIGGER.init(), `Trigger bank ${i + 1}`) },
    { key: 'lists', label: (i) => `Set list ${i + 1}`, base: at(3), step: at(0, 0, 16), count: LISTS, L: SET_LIST, object: 'setlist', entry: 'Set lists', seconds: 1, init: (i) => { const d = P.setSplitText(SET_LIST.init(), `Set list ${i + 1}`); d.fill(0, 32, 36); return d; } },
    { key: 'kits', label: (i) => `Kit ${num(i + 1)}`, base: at(4), step: at(0, 4), count: KITS, L: KIT, object: 'kit', entry: 'Kits', seconds: 9, init: (i) => P.setSubName(P.setKitName(KIT.init(), `Kit ${i + 1}`), 'Demo') },
  ],
});
const CUR = 0, TRIG_IN_USE = at(1, 0, 1);

/** What is known of one connection: kit, list, bank = the place in the memory that the page shows (null: not read); playing: the kit the unit was last known to play. */
const states = new WeakMap();
function stateOf(x) { const k = x?.loadedKeys ?? x?.loaded ?? x; if (!k || typeof k !== 'object') return { kit: null, list: null, bank: null, playing: null }; if (!states.has(k)) states.set(k, { kit: null, list: null, bank: null, playing: null }); return states.get(k); }
/** The set list and the trigger bank chosen in the page's list. bank null: the one in use on the unit. */
const chosen = { list: 0, bank: null };

/** Only the bytes that changed, into the place the page shows; `ask`: blocks the unit may change with it, read again. from: a step of undo, whose messages carry every value. */
const sendParam = (area, L, place) => (p, _v, data, ctx, from) => {
  const i = place(ctx);
  if (i === null || (p.local && !p.others)) return null;
  const base = A.address(area, i), message = ([o, n]) => { const w = Z.locate(L, o); return dt1(Z.model, ctx.deviceId, intToAddr(base + w.addr), Array.from(data.subarray(o, o + n))); };
  if (p.others) return p.changed(data, from).map(message);
  const out = [message(p.where(data))];
  if (p.ask && !from) for (const o of p.ask(data)) { const { block } = Z.locate(L, o); out.push(rq1(Z.model, ctx.deviceId, intToAddr(base + block.addr), block.size)); }
  return out;
};
/** A page over one place of an area. */
const page = (area, L, place, load) => ({
  size: L.size, params: L.params, init: L.init, needs: 'sysex', fetch: load, sendParam: sendParam(area, L, place),
  receive: (raw, data, ctx) => { const i = place(ctx); if (i === null) return null; const d = Uint8Array.from(data); return Z.place(L, A.address(area, i), raw, d) ? d : null; },
  toSyx: (data, ctx) => A.write(ctx?.deviceId ?? 0x10, L, A.address(area, place(ctx ?? {}) ?? 0), data),
  fromSyx: A.fromSyx(L, [area]),
});
const field = (label, length, get, set, message) => ({ label, length, get, set, chars: P.ascii, help: `${length} characters: letters, digits and signs`, send: message });
const sections = (list) => list.map(([key, label]) => ({ key, label })), groups = (list) => list.map((group) => ({ group }));
const NOT_TRIED = 'Never tried on a unit: make a complete dump first.', KEPT = 'keeps every change at once: it has no edit buffer.';

// ------------------------------------------------------------------ kit
/** Until a place of the memory was read, a change has no address: it is not sent, and the page says so. */
const unread = (place) => (ctx) => (place(ctx) === null ? `Nothing read from the ${N} yet: changes stay in the editor.` : '');
const kitPlace = (ctx) => stateOf(ctx).kit;
const nameIn = (ctx, i) => String(ctx?.names?.kit?.get?.(`0:${i}`) ?? '').trim();
const readKit = async (api, i) => { const d = await A.read(api, KIT, A.address('kits', i)); stateOf(api.g).kit = i; return d; };
const nibbles = (i) => [0, 0, i >> 4, i & 15], kitNo = (b) => ((b[0] * 16 + b[1]) * 16 + b[2]) * 16 + b[3];
const select = (ctx, i) => { stateOf(ctx).playing = i; return A.setBytes(ctx.deviceId, CUR, nibbles(i)); };
async function fetchKit(api) {
  const i = kitNo(await A.readBytes(api, CUR, 4));
  if (i >= KITS) throw new Error(`The ${N} answers with kit ${i + 1}.`);
  stateOf(api.g).playing = i;
  return readKit(api, i);
}
const holds = (n) => (n ? ` It holds "${n}".` : '');
const kitLive = page('kits', KIT, kitPlace, fetchKit);
const nameMessage = (o, n) => (d, ctx) => { const i = kitPlace(ctx); return i === null ? null : [dt1(Z.model, ctx.deviceId, intToAddr(A.address('kits', i) + o), Array.from(d.subarray(o, o + n)))]; };
const kitKey = new Map(KIT.params.map((p) => [p.key, p]));
const NO_CURVE = { envelope: false };
/** The curve of an equalizer card. list: [band, label, setting of its type (0: shelf) or null]; low cut: a key whose OFF is 0. */
const curve = (prefix, list, cut) => ({ envelope: false, eq: (_ps, d) => ({ bands: [
  ...(cut ? [{ type: 'lowcut', label: 'Low cut', freq: `${prefix}low_cut`, on: `${prefix}low_cut` }] : []),
  ...list.map(([k, label, type]) => ({ type: /mid/.test(k) || (type && KIT.byKey.get(prefix + type).options && valueOf(d, prefix + type)) ? 'peak' : k === 'low' ? 'lowshelf' : 'highshelf', label, freq: `${prefix}${k}_freq`, gain: `${prefix}${k}_gain`, ...(KIT.byKey.has(`${prefix}${k}_q`) ? { q: `${prefix}${k}_q` } : {}) })),
] }) });
const valueOf = (d, key) => { const p = KIT.byKey.get(key); return d[p.where(d)[0]]; };
const LMH = [['low', 'Low'], ['mid', 'Mid'], ['high', 'High']], LMMH = [['low', 'Low', 'low_type'], ['mid_1', 'Mid 1'], ['mid_2', 'Mid 2'], ['high', 'High', 'high_type']], MASTER = [['low', 'Low', 'low_eq_type'], LMMH[1], LMMH[2], ['high', 'High', 'high_eq_type']];
const numbered = (note) => ({ ...NO_CURVE, note }), typed = (say, key) => numbered((d) => say(P.typeNow(d, key))); // which settings a type has, for cards whose numbers are not known
const KIT_CARDS = P.cardsOf(KIT);
const kit = {
  ...kitLive, key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', cols: 3, autoLoad: true, namesFrom: ['kit'],
  receive: (raw, data, ctx) => {
    const m = parseDt1(raw, Z.model), st = stateOf(ctx);
    if (m?.ok && addrToInt(m.addr) === CUR && m.data.length === 4 && kitNo(m.data) < KITS) { st.playing = kitNo(m.data); return Uint8Array.from(data); } // (the page's note follows)
    return kitLive.receive(raw, data, ctx);
  },
  sections: sections([['pads', 'Pads'], ['pad', 'Pad'], ['layers', 'Layers'], ['kit', 'Kit'], ['buses', 'Buses'], ['overhead', 'Overhead'], ['room', 'Room'], ['reverb', 'Reverb'], ['resonance', 'Resonance'], ['master', 'Master'], ['midi', 'MIDI']]),
  layout: groups(KIT_CARDS),
  groupInfo: {
    ...Object.fromEntries(KIT_CARDS.map((c) => [c, NO_CURVE])), 'Pad compressor parameters': typed(notes.padComp, 'whole.pad_comp_type'), 'Kit compressor parameters': typed(notes.kitComp, 'mcomp.kit_comp_type'),
    'Room parameters': typed(notes.room, 'room.type'), 'Reverb parameters': typed(notes.reverb, 'reverb.reverbtype'), 'Bus reverb parameters': typed(notes.reverb, 'busreverb.reverbtype'),
    'V-Edit': numbered((d) => notes.vedit(P.editGroup(d))), FX1: typed(notes.fx, 'fx1.bus_fx_type'), FX2: typed(notes.fx, 'fx2.bus_fx_type'),
    'Whole pad': { ...NO_CURVE, note: 'One for the whole pad: its head and rim share it, and the pad compressor too.' },
    Instrument: { ...NO_CURVE, note: 'Bank 0 is taken for the built-in instruments. Expansions, user samples and SYNTH WAVE: choose them on the V71 and use Get from device.' },
    Equalizer: curve('pad.pad_eq_', LMMH.map(([k, l]) => [k, l]), true), 'Layer equalizer': curve('layer.layer_eq_', LMH),
    'Kit equalizer': curve('meq.', MASTER), 'Side equalizer': curve('meq.side_', MASTER),
    'Room pre equalizer': curve('room.pre_eq_', LMMH, true), 'Resonance pre equalizer': curve('resonance.pre_eq_', LMMH.slice(1, 3), true),
    ...Object.fromEntries(['Room', 'Overhead', 'Resonance'].flatMap((w) => [[`${w} post equalizer`, curve(`${w.toLowerCase()}.post_eq_`, LMH)], [`${w} side equalizer`, curve(`${w.toLowerCase()}.post_eq_side_`, LMH)]])),
  },
  kit: {
    label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: P.HEADS.map((label, note) => ({ note, label })) } }],
    columns: P.COLUMNS.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, s) => kitKey.get(`p${s}.${col}`) ?? null, channel: () => null, note: 'Compressor and equalizer are on the Pad tab, the other layers and V-Edit on the Layers tab.',
  },
  warning: unread(kitPlace),
  name: P.kitName, setName: P.setKitName,
  nameField: [field('Name', P.NAME, P.kitName, P.setKitName, nameMessage(0, P.NAME)), field('Sub name', P.SUB_NAME, P.subName, P.setSubName, nameMessage(P.NAME, P.SUB_NAME))],
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, generator: false,
  badge: (g) => { const i = stateOf(g).kit; return i === null ? null : { text: `Kit ${num(i + 1)}`, title: 'The kit of the memory that this page shows and changes' }; },
  note: (ctx) => {
    const { kit: i, playing } = stateOf(ctx), other = i !== null && playing !== null && playing !== i ? ` The ${N} plays kit ${num(playing + 1)} now: Get from device reads that one.` : '';
    return i === null ? `${NOT_TRIED} The ${N} ${KEPT}` : `Your changes go into kit ${num(i + 1)}. The ${N} ${KEPT} ${NOT_TRIED}${other}`;
  },
  sendAll: {
    label: `Send to ${N}`, title: 'Write the whole kit into the memory, in place of the kit this page was read from',
    question: (d, ctx) => { const i = kitPlace(ctx); return `Write "${P.kitName(d)}" into kit ${num((i ?? 0) + 1)} of the ${N}?${holds(nameIn(ctx, i ?? 0))}${i === null ? ' No kit was read yet, so it is the first one.' : ''}${P.ownKit(d) ? ' This kit does not come from a V71: its V-Edit values are all 0.' : ''} Writing over MIDI has not been tried on a ${N}.`; },
    build: (d, ctx) => A.write(ctx.deviceId, KIT, A.address('kits', kitPlace(ctx) ?? 0), d),
  },
  slots: {
    label: 'Kits', banks: [[0, 'Kits']], count: () => KITS, slotLabel: (_b, i) => num(i + 1), needs: 'sysex', name: P.kitName,
    recall: (_b, i, ctx) => select(ctx, i),
    fetchName: async (api, _b, i) => P.kitName(await A.readBytes(api, A.address('kits', i), P.NAME)),
    fetch: async (api, _b, i) => { await api.g.client.send(Uint8Array.from(select(api.ctx, i))); return readKit(api, i); },
    store: (_b, i, ctx, d) => A.write(ctx.deviceId, KIT, A.address('kits', i), d),
    storeQuestion: (_b, i, ctx, d) => `Store "${P.kitName(d)}" as kit ${num(i + 1)}?${holds(nameIn(ctx, i))} Writing over MIDI has not been tried on a ${N}.`,
    note: () => 'Play selects the kit. Edit selects and reads it: your changes then go into that kit.',
  },
};

// ------------------------------------------------------------------ set lists and trigger banks
const splitName = (area, place, label, length, get, set) => field(label, length, get, set, (d, ctx) => { const i = place(ctx); return i === null ? null : [dt1(Z.model, ctx.deviceId, intToAddr(A.address(area, i)), Array.from(d.subarray(0, 2 * length)))]; });
const wholeSend = (area, L, place, what, get) => ({
  label: `Send to ${N}`, title: `Write all of it into the ${what} this page was read from`,
  question: (d, ctx) => `Write "${get(d)}" into ${what} ${(place(ctx) ?? 0) + 1} of the ${N}? Writing over MIDI has not been tried on a ${N}.`, build: (d, ctx) => A.write(ctx.deviceId, L, A.address(area, place(ctx) ?? 0), d),
});
const listPlace = (ctx) => stateOf(ctx).list, bankPlace = (ctx) => stateOf(ctx).bank;
const setlist = {
  ...page('lists', SET_LIST, listPlace, async (api) => { const i = chosen.list, d = await A.read(api, SET_LIST, A.address('lists', i)); stateOf(api.g).list = i; return d; }),
  key: 'setlist', page: 'Set lists', icon: '⛓', label: 'Set list', cols: 1, namesFrom: ['kit'], mainlib: false, generator: false,
  target: { label: 'Set list', title: 'The set list this page shows', options: () => upTo(LISTS).map((i) => [String(i), String(i + 1)]), value: () => String(chosen.list), set: (v) => { chosen.list = Number(v); } },
  groupInfo: { Steps: { note: 'The kits in the order they are played, up to the first END.', steps: false } },
  warning: unread(listPlace),
  name: P.splitText, setName: P.setSplitText, nameField: splitName('lists', listPlace, 'Name', 16, P.splitText, P.setSplitText),
  sendAll: wholeSend('lists', SET_LIST, listPlace, 'set list', P.splitText), note: `${NOT_TRIED} The ${N} ${KEPT}`,
};
const trigger = {
  ...page('triggers', TRIGGER, bankPlace, async (api) => {
    if (chosen.bank === null) chosen.bank = Math.min(BANKS - 1, (await A.readBytes(api, TRIG_IN_USE, 1))[0]);
    const i = chosen.bank, d = await A.read(api, TRIGGER, A.address('triggers', i)); stateOf(api.g).bank = i; return d;
  }),
  key: 'trigger', page: 'Triggers', icon: '◎', label: 'Trigger bank', cols: 3, mainlib: false, generator: false,
  target: { label: 'Bank', title: 'The trigger bank this page shows; the one in use is chosen on the Setup page', options: () => upTo(BANKS).map((i) => [String(i), String(i + 1)]), value: () => String(chosen.bank ?? 0), set: (v) => { chosen.bank = Number(v); } },
  sections: sections([['inputs', 'Analog'], ['digital', 'Digital'], ['bank', 'Bank']]),
  layout: groups(P.cardsOf(TRIGGER)),
  groupInfo: { Basic: NO_CURVE, Advanced: NO_CURVE, 'Digital basic': { ...NO_CURVE, note: 'For a pad on DIGITAL TRIGGER IN that is assigned to this input. Roland advises to set these on the V71 itself.' }, 'Hi-hat': NO_CURVE },
  warning: unread(bankPlace),
  name: P.splitText, setName: P.setSplitText, nameField: splitName('triggers', bankPlace, 'Name', 16, P.splitText, P.setSplitText),
  sendAll: wholeSend('triggers', TRIGGER, bankPlace, 'trigger bank', P.splitText), note: `${NOT_TRIED} The ${N} ${KEPT}`,
};
const setup = {
  ...page('setup', SETUP, () => 0, (api) => A.read(api, SETUP, A.address('setup'))), key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', cols: 3, mainlib: false, generator: false,
  sections: sections([['out', 'General'], ['assign', 'Output assign']]), layout: groups(P.cardsOf(SETUP)), groupInfo: { Click: NO_CURVE },
  note: `${NOT_TRIED} MIDI, pedals and pad switches can only be set on the unit.`,
};

// ------------------------------------------------------------------ simulator
const IDENTITY = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x01, 0x06, 0x01, 0x00, 0x00, 0x01, 0x01, 0x02, 0xf7]; // as printed, software revision included
/** The memory as the address map prints it, with first values of the editor's own. */
function simulate() { const S = A.simulator(IDENTITY, { extra: [[CUR, [0, 0, 0, 0]]] }); S.ensure(at(1)); return S; }

export const def = {
  identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) },
  unitSetup: [
    { name: 'Device ID', value: '17', where: '[SETUP], SYSTEM MIDI, BASIC tab', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'MIDI Tx/Rx Sw', value: 'ON', where: '[SETUP], SYSTEM MIDI, BASIC tab', need: 'notes and program changes.' },
    { name: 'Transmit Edit Data', value: 'ON', where: '[SETUP], SYSTEM MIDI, BASIC tab', need: 'following what you change on the unit.' },
    { name: 'Receive Exclusive', value: 'ON', where: '[SETUP], SYSTEM MIDI, BASIC tab', need: 'everything the editor sends.', required: true },
  ],
  coverage: 'Edits the 200 kits (28 sounds with three layers, pads, buses with effects, overhead, room, reverb, resonance, MIDI), set lists, trigger banks and the setup in the memory of the V71, also of the TD-713 and TD-716. V-Edit, compressor, room and reverb settings by number. Built from Roland\'s documents. Not checked on hardware.',
  sysex: { manufacturer: [0x41], model: Z.model, deviceIdDefault: 0x10 }, minGap: 20,
  speedTest: { only: true, read: { dump: 'kit' } }, // requests only
  ...A.messages, simulate,
  objects: [kit, setlist, trigger, setup],
  midiNotes: ['Each pad sends and is played by the note set in the kit; the pedal position is a control change chosen in the MIDI setup of the unit.', 'Program changes select kits by the table in the MIDI setup of the unit.'],
};
export const _test = { Z, A, P, stateOf, chosen, IDENTITY, CUR };
export default def;
