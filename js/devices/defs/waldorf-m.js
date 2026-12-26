// Waldorf M, firmware 1.11: sounds, multis, settings, and user wavetables as files for its SD card. Messages and data:
// waldorf-m-codec.js; parameters: -params.js; docs/devices/waldorf-m.md.
//
// The unit is in Single or Multi mode, and each takes its own messages only. No message says which it is in (the state message 61 has a
// place for it, always 0): a value of a multi part is answered in Multi mode alone. Every message is one at a time: what comes while the
// unit writes its flash memory is lost, so def.gapAfter waits, and stores are read back.

import { byteName, charRange } from '../generic/namefield.js';
import * as X from './waldorf-m-codec.js';
import * as P from './waldorf-m-params.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon } from './waldorf-m-translate.js';
import { mWavetables } from './waldorf-m-wavetable.js';
import { simulate } from './waldorf-m-sim.js';

const { ID, M } = X;
const MODEL = 'M';
const NAME_FIELD = { ...byteName({ at: 0, length: X.LETTERS }), chars: charRange(32, 126), help: '25 characters: letters, digits and signs. The display has room for 23', keys: Array.from({ length: X.LETTERS }, (_, i) => `name${i + 1}`) };
export const nameOf = (d) => NAME_FIELD.get(d).trim();
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const forget = (ctx, ...keys) => keys.forEach((k) => ctx?.loaded?.delete?.(k));
const unit = { part: 0, tries: 0 }; // what the Sound page edits: 0 the sound of Single mode, 1-4 that of a part
const IN_SINGLE = 'The M is in Single mode and takes no multi. "Multi mode" on this page switches it.';

// ------------------------------------------------------------------ reading
async function ask(api, bytes, ok, timeout = 3000) {
  const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = X.parse(raw); return !!m && ok(m); }, timeout });
  return X.parse(Uint8Array.from(r.raw ?? r));
}
const USER_WT = 96;
const WT = [30, 43];
/** Loading a user wavetable from the flash memory: nothing else is heard meanwhile. */
const LOADING = 17000;
const userTables = (d) => WT.filter((i) => X.val(d, i) >= USER_WT).length;
/** From now on the unit may be loading n user wavetables: how often to ask before giving up. */
const mayLoad = (n) => { unit.tries = Math.ceil((LOADING * n) / 1500); };
/** Asks until the unit answers. */
async function ready(api) {
  for (;;) {
    try { await ask(api, M.state(), (m) => m.id === ID.stateIs, unit.tries ? 1500 : 3000); unit.tries = 0; return; } catch (err) { if (!unit.tries || err?.cancelled) throw err; unit.tries--; }
  }
}
/** True in Multi mode. The first question tells a silent unit from one in Single mode. */
async function inMulti(api) {
  await ready(api);
  try { await ask(api, M.partReq(0, X.PART_IDS[0]), (m) => m.id === ID.part, 600); return true; } catch (err) { if (err?.cancelled) throw err; return false; }
}
/** bank 0-15; a sound comes without its place, so one question at a time. */
const readSound = async (api, b, n) => (await ask(api, M.soundReq(b + 1, n), (m) => m.id === ID.sound)).data;
const readEdited = async (api) => (await ask(api, M.soundReq(0, 0), (m) => m.id === ID.sound)).data;
const readMulti = async (api, n) => (await ask(api, M.multiReq(n), (m) => m.id === ID.multi && (n === null ? !m.stored : m.stored && m.n === n))).data;
async function multiHere(api, n) {
  try { return await readMulti(api, n); } catch (err) { if (!(await inMulti(api))) throw new Error(IN_SINGLE, { cause: err }); throw err; }
}
const partValue = async (api, part, k) => (await ask(api, M.partReq(part, X.PART_IDS[k]), (m) => m.id === ID.part && m.part === part && m.p === X.PART_IDS[k])).v;
/** The sound a part plays, value by value; its name is that of the stored sound. */
async function readPart(api, part) {
  const d = Uint8Array.from(await readSound(api, await partValue(api, part, 2), (await partValue(api, part, 3)) - 1));
  for (let i = 0; i < X.VALUES; i++) {
    if (i % 24 === 0) api.g.setBusy?.(1, `Reading the sound of part ${part + 1}`);
    X.putWord(d, X.soundAt(i), (await ask(api, M.paramReq(part, i), (m) => m.id === ID.param && m.p === i && m.part === part)).v);
  }
  return X.cleanSound(d);
}
async function readGlobal(api) {
  const d = X.initGlobal();
  for (const n of X.GLOBAL_NUMBERS) X.putWord(d, 2 * n, (await ask(api, M.globalReq(n), (m) => m.id === ID.global && m.p === n)).v);
  return X.cleanGlobal(d);
}
const oneOf = (id) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === id) return m.data; } return null; };

/** The page follows the unit's mode: a part of the multi in Multi mode, the one sound in Single mode. */
async function followMode(api) {
  const multi = await inMulti(api);
  if (multi === unit.part > 0) return;
  api.toast(multi ? 'The M is in Multi mode: this is the sound of part 1.' : 'The M is in Single mode: this is its sound.', 'info', 5000);
  unit.part = multi ? 1 : 0;
}
async function switchMode(api, multi) {
  api.send(M.mode(multi));
  mayLoad(multi ? 2 * X.PARTS : 2);
  forget(api.ctx, 'sound', 'multi');
  if ((await inMulti(api)) !== multi) api.toast(`The M did not change to ${multi ? 'Multi' : 'Single'} mode. Use its MODE button.`, 'warn', 6000);
}

// ------------------------------------------------------------------ sound
/** To the sound edited; nothing is stored. A part takes no whole sound, so its values go one by one. */
const soundMsgs = (d) => (unit.part ? Array.from({ length: X.VALUES }, (_, i) => M.param(unit.part - 1, i, X.val(d, i))) : [M.sound(0, 0, d)]);
/** Opens stored sound b, n, whose data is d: in Single mode by bank and program change, so the unit shows its number. */
async function openSound(api, b, n, d) {
  if (!unit.part) {
    const ch = (await ask(api, M.globalReq(6), (m) => m.id === ID.global && m.p === 6)).v - 1;
    // the unit loads a sound at each of the two: at the bank change that of the number it is on
    const { bank } = await ask(api, M.state(), (m) => m.id === ID.stateIs);
    api.send([...(bank === b ? [] : [[0xb0 | ch, 32, b]]), [0xc0 | ch, n]]);
    mayLoad(userTables(d) + (bank === b ? 0 : 2));
    await ready(api);
    for (let i = 0; i < 2; i++) if (same(await readEdited(api), d)) return;
  }
  api.send(soundMsgs(d));
}
// the unit's panel sends these controllers (settings > CControls Send): [controller, value of a sound, what is added]
const PANEL = [[5, 180], [14, 109], [15, 110], [16, 111], [17, 112], [18, 94], [19, 95], [20, 96], [21, 97], [24, 161], [25, 162], [26, 173], [28, 174], [33, 0, 2], [34, 1, 12], [35, 2, 64], [38, 14, 2], [39, 15, 12], [40, 16, 64], [41, 28],
  [45, 57], [46, 58], [47, 59], [48, 60], [50, 69], [51, 74, 64], [52, 72, 64], [53, 73, 64], [56, 71], [57, 82], [58, 84, 64], [59, 83, 64], [63, 43], [65, 179], [70, 30], [71, 31], [73, 33, 64], [78, 44], [79, 46, 64],
  ...Array.from({ length: 8 }, (_, i) => [85 + i, 149 + i])];
export const PANEL_CC = new Map(PANEL.map(([cc, i, plus = 0]) => [cc, { i, plus }]));
const followed = new WeakSet();
/** Puts what is turned on the unit into the Sound page, drawn a few times a second. */
function followPanel(g) {
  if (!g?.transport?.on || followed.has(g)) return;
  followed.add(g);
  let timer = null;
  g.transport.on('midi', (raw) => {
    const cc = (raw[0] & 0xf0) === 0xb0 ? PANEL_CC.get(raw[1]) : null;
    const d = g.objectData?.sound;
    if (!cc || !d || unit.part || !g.loadedKeys?.has('sound')) return;
    X.putWord(d, X.soundAt(cc.i), raw[2] - cc.plus);
    d.set(X.cleanSound(d));
    timer ??= setTimeout(() => { timer = null; g.emit('object', 'sound'); }, 200);
  });
}

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUP_INFO, cols: 2, autoLoad: true, namesFrom: [],
  target: {
    label: 'Edit', title: 'The sound of Single mode, or that of a part of the multi in Multi mode',
    options: () => [[0, 'Single mode'], ...Array.from({ length: X.PARTS }, (_, i) => [i + 1, `Part ${i + 1} of the multi`])],
    value: () => unit.part, set: (v) => { unit.part = Number(v); },
  },
  note: 'Changes play at once. Store keeps them, in Single mode only.',
  name: nameOf, setName: (d, n) => NAME_FIELD.set(d, n),
  nameField: { ...NAME_FIELD, send: (d) => (unit.part ? [] : soundMsgs(d)) },
  fetch: async (api) => { followPanel(api.g); await followMode(api); return unit.part ? readPart(api, unit.part - 1) : readEdited(api); },
  sendParam: (p, v) => M.param(Math.max(0, unit.part - 1), p.id, v),
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', build: soundMsgs },
  toSyx: (d) => M.sound(0, 0, d),
  fromSyx: oneOf(ID.sound),
  actions: [
    { label: 'Init', title: 'The unit\'s own starting values', run: (api) => { const d = X.initSound(); api.setData(d); api.send(soundMsgs(d)); } },
    { label: 'Single mode', title: 'Switches the M to Single mode, where sounds can be stored', run: async (api) => { await switchMode(api, false); unit.part = 0; api.setData(await readEdited(api)); } },
  ],
  slots: {
    label: 'Sounds', banks: Array.from({ length: X.BANKS }, (_, b) => [b, `Bank ${X.bankLabel(b)}`]), count: X.COUNT, slotLabel: X.soundSlot, name: nameOf, writable: () => true,
    recall: () => null,
    fetchName: async (api, b, i) => nameOf(await readSound(api, b, i)),
    play: async (api, b, i) => { api.setData(await sound.slots.fetch(api, b, i)); },
    fetch: async (api, b, i) => { await followMode(api); const d = await readSound(api, b, i); await openSound(api, b, i, d); return d; },
    store: (b, i, _ctx, d) => [M.sound(b + 1, i, d)],
    stored: async (api, b, i, d) => {
      if (same(await readSound(api, b, i), X.cleanSound(d))) return true;
      if (await inMulti(api)) api.toast('The M stores sounds in Single mode only ("Single mode" on this page).', 'warn', 8000);
      return false;
    },
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  generator: { exclude: ['Not used', 'Name', 'Transition', 'MPE bend'] },
};

// ------------------------------------------------------------------ multi
const [ON, CHANNEL, BANK, SOUND, BANK_FILTER, PROGRAM_FILTER] = [0, 1, 2, 3, 11, 16];
const word = (d, p, k) => X.wordAt(d, X.partAt(p, k));
/** Makes a part load its sound. The unit changes the numbers alone; bank and program change load it, when no other part hears them. */
function loadPart(d, p) {
  const ch = word(d, p, CHANNEL);
  const alone = word(d, p, ON) && !word(d, p, BANK_FILTER) && !word(d, p, PROGRAM_FILTER) && Array.from({ length: X.PARTS }, (_, q) => q).every((q) => q === p || !word(d, q, ON) || word(d, q, CHANNEL) !== ch);
  return alone ? [[0xb0 | (ch - 1), 32, word(d, p, BANK)], [0xc0 | (ch - 1), word(d, p, SOUND) - 1]] : [];
}
const UNUSED = X.PART_IDS.indexOf(23);
/** The multi playing, value by value: message 73 would also store it over the multi selected. */
const multiLive = (d) => Array.from({ length: X.PARTS }, (_, p) => [...X.PART_IDS.flatMap((id, k) => (k === UNUSED ? [] : [M.part(p, id, word(d, p, k))]))]).flat().concat(Array.from({ length: X.PARTS }, (_, p) => loadPart(d, p)).flat());
const multi = { // not read on connecting: in Single mode there is none
  key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: X.MULTI, init: X.initMulti, params: P.MULTI_PARAMS, cols: 2, namesFrom: ['sound'],
  sections: [{ key: 'parts', label: 'MIDI channels' }, ...Array.from({ length: X.PARTS }, (_, i) => ({ key: `part${i}`, label: `Part ${i + 1}` }))],
  groupInfo: { 'MIDI filters': { note: 'On: the part ignores it.' }, Part: { note: 'A new sound loads at once when the part has a MIDI channel of its own, else with the multi.' } },
  multi: {
    tab: 'parts', label: 'Parts', count: X.PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`, on: (i, d) => !!word(d, i, ON),
    channels: Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)]),
    columns: [
      { label: 'On', params: ['ENABLE'] }, { label: 'Channel', params: ['MIDI CH'], role: 'channel' }, { label: 'Bank', params: ['P.BANK'] }, { label: 'Sound', params: ['P.SOUND'], role: 'patch' },
      { label: 'Volume', params: ['P.VOL'] }, { label: 'Pan', params: ['PAN'] }, { label: 'Output', params: ['AUXOUT'] }, { label: 'Voices', params: ['V.TOTAL'] },
    ],
    note: 'Only one arpeggiator plays, that of the first part with one. Only part 1 can play a sound in MW2 mode.',
  },
  note: 'Works in Multi mode only. Store keeps the multi and its name.',
  name: nameOf, setName: (d, n) => NAME_FIELD.set(d, n),
  nameField: { ...NAME_FIELD, help: `${NAME_FIELD.help}. Sent with Store` },
  fetch: async (api) => { if (!(await inMulti(api))) throw new Error(IN_SINGLE); return readMulti(api, null); },
  sendParam: (p, v, d, ctx) => { forget(ctx, 'sound'); return [M.part(p.part, X.PART_IDS[p.word], v), ...([BANK, SOUND].includes(p.word) ? loadPart(d, p.part) : [])]; },
  sendAll: { label: 'Send to the multi playing', title: 'Send every value of the four parts, in Multi mode; nothing is stored, the name stays here', build: (d, ctx) => { forget(ctx, 'sound'); return multiLive(d); } },
  toSyx: (d) => M.multi(null, d),
  fromSyx: oneOf(ID.multi),
  receive: (raw) => { const m = X.parse(raw); return m?.id === ID.multi && !m.stored ? m.data : null; },
  actions: [
    { label: 'Init', title: 'A plain multi: part 1 on', run: async (api) => { const d = X.initMulti(); api.setData(d); if (await inMulti(api)) api.send(multiLive(d)); else api.toast(IN_SINGLE, 'warn', 6000); } },
    { label: 'Multi mode', title: 'Switches the M to Multi mode', run: async (api) => { await switchMode(api, true); api.setData(await multiHere(api, null)); } },
  ],
  slots: {
    label: 'Multis', banks: [[0, 'Multis']], count: X.COUNT, slotLabel: X.multiSlot, name: nameOf, writable: () => true,
    note: () => 'After a store the M loads its current multi again: store that one first.',
    recall: () => null,
    fetchName: async (api, _b, i) => nameOf(await multiHere(api, i)),
    play: async (api, b, i) => { api.setData(await multi.slots.fetch(api, b, i)); },
    fetch: async (api, _b, i) => { const d = await multiHere(api, i); api.send(M.load(i)); mayLoad(2 * X.PARTS); forget(api.ctx, 'sound'); return d; },
    store: (_b, i, ctx, d) => { forget(ctx, 'sound'); return [M.multi(i, d)]; },
    stored: async (api, _b, i, d) => { mayLoad(2 * X.PARTS); await ready(api); return same(await multiHere(api, i), X.cleanMulti(d)); },
  },
  toCommon: multiToCommon, fromCommon: multiFromCommon,
};

// ------------------------------------------------------------------ settings
const settable = (n) => !X.READ_ONLY.includes(n) && !P.isTrim(n);
const globalMsgs = (d) => X.GLOBAL_NUMBERS.filter(settable).map((n) => M.global(n, X.wordAt(d, 2 * n)));
/** The settings of messages 7D, or null without one. */
function globalIn(msgs) {
  const d = X.initGlobal();
  const found = msgs.map((r) => X.parse(r)).filter((m) => m?.id === ID.global && X.GLOBAL_LIMITS[m.p]);
  for (const m of found) X.putWord(d, 2 * m.p, m.v);
  return found.length ? X.cleanGlobal(d) : null;
}
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: X.GLOBAL, init: X.initGlobal, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, groupInfo: P.GLOBAL_INFO, cols: 3, autoLoad: true, namesFrom: [],
  note: 'Changes count at once, until the M is switched off: to keep them, press STORE on its settings page. MPE, tuning tables, the PC/BC filter and the LFO LEDs are set on the unit only.',
  fetch: readGlobal,
  sendParam: (p, v) => M.global(p.id, v),
  sendAll: { label: 'Send to unit', title: 'Replace the settings, except the voice calibration', build: globalMsgs },
  toSyx: (d) => X.GLOBAL_NUMBERS.map((n) => M.global(n, X.wordAt(d, 2 * n))),
  fromSyx: globalIn,
  receive: (raw, d) => { const m = X.parse(raw); if (m?.id !== ID.global || !X.GLOBAL_LIMITS[m.p]) return null; const out = Uint8Array.from(d); X.putWord(out, 2 * m.p, m.v); return X.cleanGlobal(out); },
};

// ------------------------------------------------------------------ files and dumps
const KIND = {
  [ID.sound]: { object: 'sound', label: 'Sound', place: (m) => (m.bank ? X.soundSlot(m.bank - 1, m.n) : 'edit buffer') },
  [ID.multi]: { object: 'multi', label: 'Multi', place: (m) => (m.stored ? X.multiSlot(0, m.n) : 'edit buffer') },
};
const isDump = (raw) => { const m = X.parse(raw); return !!m && (m.id in KIND || (m.id === ID.global && !!X.GLOBAL_LIMITS[m.p])); };
function libraryItems(msgs) {
  const items = [];
  let settings = null;
  msgs.forEach((r, i) => {
    const m = X.parse(r);
    const k = KIND[m?.id];
    if (k) { items.push({ key: `${i}`, label: `${k.label} ${k.place(m)}`, name: nameOf(m.data), object: k.object, data: m.data, msgs: [r] }); return; }
    if (m?.id === ID.global) {
      if (!settings) { settings = { key: `${i}`, label: 'Global settings', name: 'Global settings', object: 'global', msgs: [] }; items.push(settings); }
      settings.msgs.push(r);
      return;
    }
    items.push({ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] });
  });
  if (settings) settings.data = globalIn(settings.msgs);
  return items;
}
const isButton = (raw) => X.isOwn(raw) && raw[4] === 0x62;
function describe(raw) {
  if (!X.isOwn(raw)) return null;
  if (isButton(raw)) return `${MODEL} button press`;
  const m = X.parse(raw);
  if (!m) return `${MODEL} message`;
  const k = KIND[m.id];
  if (k) return `${MODEL} ${k.label.toLowerCase()} ${k.place(m)} "${nameOf(m.data)}"`;
  const setting = (n) => P.GLOBAL_PARAMS.find((p) => p.id === n)?.label ?? n;
  switch (m.id) {
    case ID.param: return `${MODEL} sound value ${m.p} = ${m.v} (part ${m.part + 1})`;
    case ID.part: return `${MODEL} multi value ${m.p} = ${m.v} (part ${m.part + 1})`;
    case ID.global: return `${MODEL} setting ${setting(m.p)} = ${m.v}`;
    case ID.soundReq: return `${MODEL} request sound ${KIND[ID.sound].place(m)}`;
    case ID.multiReq: return `${MODEL} request multi ${m.n === null ? 'edit buffer' : X.multiSlot(0, m.n)}`;
    case ID.globalReq: return `${MODEL} request setting ${setting(m.p)}`;
    case ID.mode: return `${MODEL} to ${m.multi ? 'Multi' : 'Single'} mode`;
    case ID.load: return `${MODEL} load multi ${X.multiSlot(0, m.n)}`;
    case ID.stateIs: return `${MODEL} state: sound ${X.soundSlot(m.bank, m.n)}, multi ${X.multiSlot(0, m.multi)}`;
    default: return `${MODEL} request`;
  }
}
const REQUESTS = new Set([ID.state, ID.paramReq, ID.soundReq, ID.multiReq, ID.partReq, ID.globalReq]);
const storedSound = (m) => m?.id === ID.sound && m.bank > 0;
const storedMulti = (m) => m?.id === ID.multi && m.stored;
/** How long the unit may be deaf after a message, measured with its own program and half as much again; with the message's time on DIN. */
function gapAfter(b) {
  if (b[0] !== 0xf0) return (b[0] & 0xf0) === 0xc0 || ((b[0] & 0xf0) === 0xb0 && b[1] === 32) ? 450 : 0;
  const m = X.parse(b);
  const wire = b.length / 3.125;
  if (!m) return 0;
  // the bank is one file, written again from the sound on
  if (storedSound(m)) return wire + 2700 + (127 - m.n) * 50;
  if (m.id === ID.sound) return wire + 1300 + LOADING * userTables(m.data);
  if (m.id === ID.param && WT.includes(m.p)) return m.v >= USER_WT ? LOADING : 40;
  if (m.id === ID.part) return [0, 1, 4, 5, 25].includes(m.p) ? 120 : 12; // on, channel, output, voices: the voices are dealt out again
  if (m.id === ID.global) return m.p === 4 ? 60 : 12;
  if (m.id === ID.multi) return wire + 12000;
  if (m.id === ID.mode || m.id === ID.load) return 3700;
  return REQUESTS.has(m.id) ? 0 : 12;
}
/** Sent back from the library: each store is read again and compared, and a dump without a place never lands on a stored sound or multi. */
const expected = new Map();
const keyOf = (m) => `${m.id}:${m.bank ?? 0}:${m.n}`;
function rewriteOnSend(bytes) {
  const m = X.parse(bytes);
  if (storedSound(m)) { expected.set(keyOf(m), m.data); return [Uint8Array.from(bytes), M.soundReq(m.bank, m.n)]; }
  if (storedMulti(m)) { expected.set(keyOf(m), m.data); return [Uint8Array.from(bytes), M.multiReq(m.n)]; }
  if (m?.id === ID.sound) return [M.sound(0, 0, m.data)];
  if (m?.id === ID.multi) return multiLive(m.data);
  return null;
}
function awaitOnSend(bytes) {
  const q = X.parse(bytes);
  const id = q?.id === ID.soundReq ? ID.sound : q?.id === ID.multiReq ? ID.multi : null;
  const want = id && expected.get(keyOf({ ...q, id }));
  if (!want) return null;
  return { timeout: 5000, answer: (raw) => X.parse(raw)?.id === id, ok: (raw) => same(X.parse(raw).data, want) };
}
function sendQuestion(msgs) {
  const list = msgs.map((r) => X.parse(r));
  const [s, m] = [list.filter(storedSound).length, list.filter(storedMulti).length];
  if (!s && !m) return null;
  const seconds = Math.round((s * 6 + m * 12.5));
  return {
    title: `Store in the ${MODEL}`, ok: 'Send',
    text: `${[s ? `${s} sound${s > 1 ? 's' : ''}: the ${MODEL} must be in Single mode` : '', m ? `${m} multi${m > 1 ? 's' : ''}: it must be in Multi mode` : ''].filter(Boolean).join('. ')}. About ${seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`}.`,
    more: 'The M writes a whole bank again for each sound it stores. Each one is read back and compared. "Single mode" (Sound page) and "Multi mode" (Multi page) switch it.',
  };
}
const step = (entry, label, bytes, accept, more = {}) => ({ entry, label, group: entry, bytes: () => bytes, accept: (raw) => { const m = X.parse(raw); return !!m && accept(m); }, expect: 1, timeout: 2500, retry: 1, ...more });
const fullDump = [
  ...X.GLOBAL_NUMBERS.map((n) => step('Global settings', `Setting ${n}`, M.globalReq(n), (m) => m.id === ID.global && m.p === n, { seconds: 0.05 })),
  ...Array.from({ length: X.BANKS }, (_, b) => Array.from({ length: X.COUNT }, (_x, n) => step(`Sounds ${X.bankLabel(b)}`, `Sound ${X.soundSlot(b, n)}`, M.soundReq(b + 1, n), (m) => m.id === ID.sound, { seconds: 0.6, optional: true, place: [b + 1, n] }))).flat(),
  ...Array.from({ length: X.COUNT }, (_, n) => step('Multis (in Multi mode only)', `Multi ${X.multiSlot(0, n)}`, M.multiReq(n), (m) => m.id === ID.multi && m.stored && m.n === n, { seconds: 0.4, timeout: 1200, retry: 0, optional: true, silentOk: true })),
];
/** A sound comes without its place: the dump gets the one that was asked for, so it can be sent back. */
function afterFullDump({ results }) {
  for (const r of results) {
    const place = r.step?.place;
    if (place) r.messages = r.messages.map((raw) => { const b = Uint8Array.from(raw); if (X.parse(b)?.id === ID.sound) b.set(place, 32); return b; });
  }
}
const USB = /M Wavetable|Waldorf M\b/i;
const CAN = ['sysex', 'cc', 'pc', 'notes', 'reply'];
const link = ({ output = '', input = '' } = {}) => (USB.test(output) || USB.test(input)
  ? { key: 'usb', label: 'USB', short: 'USB', can: CAN, gap: 12, note: 'USB: every message, both ways.' }
  : { key: 'din', label: 'MIDI', short: 'DIN', can: CAN, gap: 12, note: 'MIDI: every message, both ways; whole dumps take longer than over USB.' });

export default {
  coverage: 'Edits every value of the sounds and multis and the 69 settings MIDI reaches in firmware 1.11. Reads and stores the 2048 sounds and 128 multis. Makes user wavetable files for the SD card. Checked with its own firmware in an emulator, not on hardware.',
  sysex: { manufacturer: [0x3e], model: 0x30 },
  identity: false, deviceId: false,
  gapAfter, link, simulate: () => simulate(),
  describe, recognise: isDump, isOwn: isDump, isRequest: (raw) => REQUESTS.has(X.parse(raw)?.id),
  neverSend: (raw) => (isButton(raw) ? `a button press for the ${MODEL}` : null),
  skipOnSend: (raw) => { const m = X.parse(raw); return isButton(raw) ? 'button press' : m?.id === ID.global && !settable(m.p) ? 'setting that belongs to the unit (voice calibration, read-only)' : null; },
  libraryItems, rewriteOnSend, awaitOnSend, sendQuestion, afterFullDump,
  wavetables: mWavetables(),
  objects: [sound, multi, global],
  requests: [{ label: 'Current sound', bytes: () => M.soundReq(0, 0) }, { label: 'What is selected', bytes: () => M.state() }],
  fullDump,
  _unit: unit,
};
