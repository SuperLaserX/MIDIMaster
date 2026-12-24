// Waldorf Blofeld (desktop and keyboard), OS 1.25: sounds, multis, settings and user wavetables. Messages and data:
// waldorf-blofeld-codec.js; parameters: -params.js; docs/devices/waldorf-blofeld.md.
//
// The unit plays one sound (Sound mode) or a multi of sixteen parts (Multi Mode). MIDI cannot switch the mode at once: the unit takes it
// from its panel, or from the settings when it starts. Each part has a sound edit buffer; part 1's is also the one of Sound mode.
// The multi playing cannot be asked for without harm (see M.multiReq), so the Multi page opens the stored one the settings name.

import { byteName, changedAt, charRange } from '../generic/namefield.js';
import * as X from './waldorf-blofeld-codec.js';
import * as P from './waldorf-blofeld-params.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon } from './waldorf-blofeld-translate.js';
import { blofeldWavetables } from './waldorf-blofeld-wavetable.js';
import { simulate } from './waldorf-blofeld-sim.js';

const { ID, M, AT, EDIT } = X;
const NAME = 'Blofeld';
const nameAt = (offset) => ({ ...byteName({ at: offset, length: 16 }), chars: charRange(32, 126), help: '16 characters: letters, digits and signs', keys: Array.from({ length: 16 }, (_, i) => `name${i + 1}`) });
const SOUND_NAME = nameAt(AT.name);
const MULTI_NAME = nameAt(0);
export const soundName = (d) => SOUND_NAME.get(d).trim();
export const multiName = (d) => MULTI_NAME.get(d).trim();
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const at = (m, b, n) => m.at[0] === b && m.at[1] === n;
const forget = (ctx, ...keys) => keys.forEach((k) => ctx?.loaded?.delete?.(k));
const unit = { part: 0 }; // the part whose sound the Sound page edits
const buffer = () => [EDIT, unit.part];
const SOUND_MODE = `The ${NAME} is in Sound mode and does not take the multi. Switch Multi Mode on at its panel ("Set on the unit first" on the Connect page).`;

// ------------------------------------------------------------------ reading
async function ask(api, bytes, ok) {
  const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = X.parse(raw); return !!m && ok(m); }, timeout: 3000 });
  return Uint8Array.from(X.parse(Uint8Array.from(r.raw ?? r)).data);
}
const readSound = async (api, [b, n]) => X.cleanSound(await ask(api, M.soundReq(dev(api.ctx), [b, n]), (m) => m.id === ID.sound && at(m, b, n)));
const readMulti = async (api, n) => X.cleanMulti(await ask(api, M.multiReq(dev(api.ctx), n), (m) => m.id === ID.multi && at(m, 0, n)));
const readGlobal = async (api) => X.cleanGlobal(await ask(api, M.globalReq(dev(api.ctx)), (m) => m.id === ID.global));
const oneOf = (id, clean) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === id) return clean(m.data); } return null; };

/** Opens a stored sound, whose data is d, in the buffer edited: in Sound mode by bank and program change, so the unit shows its number. */
async function openSound(api, b, n, d) {
  const g = await readGlobal(api);
  if (!g[AT.mode] && unit.part === 0) {
    const ch = g[AT.channel] ? g[AT.channel] - 1 : api.ctx.channel ?? 0;
    api.send([[0xb0 | ch, 0, 0], [0xb0 | ch, 32, b], [0xc0 | ch, n]]);
    forget(api.ctx, 'global');
    for (let i = 0; i < 3; i++) if (same(await readSound(api, buffer()), d)) return; // it may still be loading
  }
  api.send(M.sound(dev(api.ctx), buffer(), d));
}

// ------------------------------------------------------------------ sound
const change = (ctx, p, d) => M.param(dev(ctx), unit.part, p, d[p]);
const soundMsgs = (d, ctx) => M.sound(dev(ctx), buffer(), d);
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUP_INFO, cols: 2, autoLoad: true, namesFrom: [],
  target: {
    label: 'Edit', title: 'The sound playing in Sound mode, or that of a part of the multi',
    options: () => Array.from({ length: X.PARTS }, (_, i) => [i, i ? `Part ${i + 1} of the multi` : 'Sound mode, or part 1']),
    value: () => unit.part, set: (v) => { unit.part = Number(v); },
  },
  note: 'Changes play at once; Store keeps them. Parts 2-16 sound in Multi Mode only.',
  name: soundName, setName: (d, n) => SOUND_NAME.set(d, n),
  nameField: { ...SOUND_NAME, send: (d, ctx, before) => changedAt(d, before, AT.name, 16).map((i) => change(ctx, AT.name + i, d)) },
  fetch: (api) => readSound(api, buffer()),
  // an effect's type may put values of the one before into its own lists
  sendParam: (p, _v, d, ctx) => (p.effect === undefined ? change(ctx, p.offset, d) : [p.effect, ...P.limited(d[p.effect]).map(([o]) => p.effect + o)].map((b) => change(ctx, b, d))),
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', build: soundMsgs },
  toSyx: (d, ctx) => M.sound(dev(ctx), [EDIT, 0], d),
  fromSyx: oneOf(ID.sound, X.cleanSound),
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (m?.id === ID.sound) return at(m, ...buffer()) ? X.cleanSound(m.data) : null;
    if (m?.id !== ID.param || m.data[0] !== unit.part) return null;
    const p = (m.data[1] << 7) | m.data[2];
    if (p >= X.SOUND) return null;
    const out = Uint8Array.from(d); out[p] = m.data[3];
    return X.cleanSound(out);
  },
  actions: [{ label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = X.initSound(); api.setData(d); api.send(soundMsgs(d, api.ctx)); } }],
  slots: {
    label: 'Sounds', banks: Array.from({ length: X.BANKS }, (_, b) => [b, `Bank ${X.bankLetter(b)}`]), count: X.COUNT, slotLabel: X.soundSlot, name: soundName, writable: () => true, autoNames: [0],
    recall: () => null,
    fetchName: async (api, b, i) => soundName(await readSound(api, [b, i])),
    play: async (api, b, i) => { api.setData(await sound.slots.fetch(api, b, i)); },
    fetch: async (api, b, i) => { const d = await readSound(api, [b, i]); await openSound(api, b, i, d); return d; },
    store: (b, i, ctx, d) => M.sound(dev(ctx), [b, i], d),
    stored: async (api, b, i, d) => same(await readSound(api, [b, i]), X.cleanSound(d)),
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  generator: { exclude: ['Not used', 'Category', 'Name'] },
};

// ------------------------------------------------------------------ multi
const multiMsgs = (d, ctx) => { forget(ctx, 'sound'); return M.multi(dev(ctx), [EDIT, 0], d); }; // the sixteen stored sounds are loaded again
/** Sends a multi to the edit buffer, or says why the unit does not take it. */
async function playMulti(api, d) {
  if ((await readGlobal(api))[AT.mode]) api.send(multiMsgs(d, api.ctx)); else api.toast(SOUND_MODE, 'warn', 8000);
}
const multi = {
  key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: X.MULTI, init: X.initMulti, params: P.MULTI_PARAMS, cols: 3, autoLoad: true, namesFrom: ['sound'],
  sections: [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, ...Array.from({ length: X.PARTS }, (_, i) => ({ key: `part${i}`, label: `Part ${i + 1}` }))],
  multi: {
    tab: 'parts', label: 'Parts', count: X.PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`, on: (i, d) => !(d[X.partAt(i) + 12] & P.MUTE),
    channels: Array.from({ length: 16 }, (_, c) => [c + 2, String(c + 1)]),
    columns: [
      { label: 'Status', params: ['Status'] }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Sound', params: ['Sound'], role: 'patch' },
      { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] },
    ],
    note: 'Heard in Multi Mode, which is switched on at the unit. Parts 1-4 have their own effect 1; all share the effect 2 of part 1.',
  },
  note: 'This page opens the stored multi selected on the unit, without changes made there and not stored. A change here sends the whole multi: the parts load their stored sounds again, so store edited sounds first.',
  name: multiName, setName: (d, n) => MULTI_NAME.set(d, n),
  nameField: { ...MULTI_NAME, send: (d, ctx) => multiMsgs(d, ctx) },
  fetch: async (api) => readMulti(api, (await readGlobal(api))[AT.multi]),
  sendParam: (_p, _v, d, ctx) => multiMsgs(d, ctx),
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole multi, in Multi Mode only; nothing is stored', build: multiMsgs },
  toSyx: (d, ctx) => M.multi(dev(ctx), [EDIT, 0], d),
  fromSyx: oneOf(ID.multi, X.cleanMulti),
  receive: (raw) => { const m = X.parse(raw); return m?.id === ID.multi && m.at[0] === EDIT ? X.cleanMulti(m.data) : null; },
  actions: [{ label: 'Init', title: 'The unit\'s own starting multi', run: async (api) => { const d = X.initMulti(); api.setData(d); await playMulti(api, d); } }],
  slots: {
    label: 'Multis', banks: [[0, 'Multis']], count: X.COUNT, slotLabel: X.multiSlot, name: multiName, writable: () => true, autoNames: [0],
    recall: () => null,
    fetchName: async (api, _b, i) => multiName(await readMulti(api, i)),
    play: async (api, b, i) => { api.setData(await multi.slots.fetch(api, b, i)); },
    fetch: async (api, _b, i) => { const d = await readMulti(api, i); await playMulti(api, d); return d; },
    store: (_b, i, ctx, d) => M.multi(dev(ctx), [0, i], d),
    stored: async (api, _b, i, d) => same(await readMulti(api, i), X.cleanMulti(d)),
  },
  toCommon: multiToCommon, fromCommon: multiFromCommon,
};

// ------------------------------------------------------------------ settings
const globalMsgs = (d, ctx) => M.global(dev(ctx), d);
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: X.GLOBAL, init: X.initGlobal, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, cols: 3, autoLoad: true, namesFrom: ['sound', 'multi'],
  note: 'The unit keeps every change. Those under "At power on" count when it is next switched on (wait ten seconds after a change); its panel changes them at once.',
  fetch: readGlobal,
  sendParam: (_p, _v, d, ctx) => globalMsgs(d, ctx), // there is no message for one setting
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings, its device ID too', build: globalMsgs },
  toSyx: globalMsgs,
  fromSyx: oneOf(ID.global, X.cleanGlobal),
  receive: (raw) => { const m = X.parse(raw); return m?.id === ID.global ? X.cleanGlobal(m.data) : null; },
};

// ------------------------------------------------------------------ files and dumps
const KIND = {
  [ID.sound]: { object: 'sound', label: 'Sound', slot: X.soundSlot, clean: X.cleanSound, name: soundName, ask: (d, a) => M.soundReq(d, a) },
  [ID.multi]: { object: 'multi', label: 'Multi', slot: X.multiSlot, clean: X.cleanMulti, name: multiName, ask: (d, [, n]) => M.multiReq(d, n) },
};
const REQUESTED = { [ID.soundReq]: ID.sound, [ID.multiReq]: ID.multi };
const where = ([b, n], k) => (b === EDIT ? (k === KIND[ID.multi] ? 'edit buffer' : `edit buffer of part ${(n & 15) + 1}`) : b === 0x40 || b === 0x60 ? 'bank' : k.slot(b, n));
const tableNo = (m) => m.at[0] - 0x50 + P.USER_TABLE;
const isDump = (raw) => { const m = X.parse(raw); return !!m && (m.id in KIND || m.id === ID.global || m.id === ID.wave); };

function libraryItems(msgs) {
  const items = [];
  const tables = new Map();
  msgs.forEach((r, i) => {
    const m = X.parse(r);
    const k = KIND[m?.id];
    if (k) { const data = k.clean(m.data); items.push({ key: `${i}`, label: `${k.label} ${where(m.at, k)}`, name: k.name(data), object: k.object, data, msgs: [r] }); return; }
    if (m?.id === ID.global) { items.push({ key: `${i}`, label: 'Global settings', name: 'Global settings', object: 'global', data: X.cleanGlobal(m.data), msgs: [r] }); return; }
    if (m?.id === ID.wave) { // the 64 waves of a table are one entry
      if (m.at[1] && tables.has(m.at[0])) { tables.get(m.at[0]).msgs.push(r); return; }
      const item = { key: `${i}`, label: `Wavetable ${tableNo(m)}`, name: String.fromCharCode(...m.data.slice(385, 399)).trim(), msgs: [r] };
      tables.set(m.at[0], item); items.push(item);
      return;
    }
    items.push({ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] });
  });
  return items;
}
function describe(raw) {
  if (!X.isOwn(raw)) return null;
  if (X.isUpdate(raw)) return `${NAME} OS update`;
  const m = X.parse(raw);
  if (!m) return `${NAME} message`;
  const [k, q] = [KIND[m.id], KIND[REQUESTED[m.id]]];
  if (k) return `${NAME} ${k.label.toLowerCase()} ${where(m.at, k)} "${k.name(m.data)}"`;
  if (q) return `${NAME} request ${q.label.toLowerCase()} ${where(m.at, q)}`;
  if (m.id === ID.param) return `${NAME} sound value ${(m.data[1] << 7) | m.data[2]} = ${m.data[3]} (part ${m.data[0] + 1})`;
  if (m.id === ID.wave) return `${NAME} wavetable ${tableNo(m)}, wave ${m.at[1] + 1}`;
  return `${NAME} ${m.id === ID.global ? 'settings' : 'request settings'}`;
}
const stored = (m) => m?.id in KIND && m.at[0] < X.BANKS;
/** The unit takes nothing while it writes its flash memory; what comes then waits in a buffer of 64 (MIDI) or 128 bytes (USB). */
function gapAfter(b) {
  const m = X.parse(b);
  if (stored(m) || m?.id === ID.global) return 60;
  return m?.id === ID.wave ? 20 : m?.id === ID.multi ? 50 : 0;
}
// A dump sent back from the library: each part stored in the unit is read again and compared.
const expected = new Map();
const keyOf = (id, m) => `${id}:${m.at[0]}:${m.at[1]}`;
function rewriteOnSend(bytes, ctx) {
  const m = X.parse(bytes);
  if (!stored(m)) return null;
  expected.set(keyOf(m.id, m), KIND[m.id].clean(m.data));
  return [Uint8Array.from(bytes), KIND[m.id].ask(dev(ctx), [...m.at])];
}
function awaitOnSend(bytes) {
  const q = X.parse(bytes);
  const id = REQUESTED[q?.id];
  const want = id !== undefined && expected.get(keyOf(id, q));
  if (!want) return null;
  return { timeout: 5000, answer: (raw) => { const m = X.parse(raw); return m?.id === id && at(m, ...q.at); }, ok: (raw) => same(KIND[id].clean(X.parse(raw).data), want) };
}
const step = (entry, label, bytes, accept) => ({ entry, label, group: entry, bytes, accept: (raw) => { const m = X.parse(raw); return !!m && accept(m); }, expect: 1, timeout: 1500, seconds: 0.2 });
const bank = (id, b, entry) => Array.from({ length: X.COUNT }, (_, n) => step(entry, `${KIND[id].label} ${KIND[id].slot(b, n)}`, (ctx) => KIND[id].ask(dev(ctx), [b, n]), (m) => m.id === id && at(m, b, n)));

export default {
  coverage: 'Edits every value of the sounds, multis and settings of OS 1.25. Reads and stores the 1024 sounds and 128 multis; sends user wavetables. Not covered: samples (not over MIDI; a sound only selects them). Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x3e], model: 0x13, deviceIdDefault: 0x7f },
  identity: (raw) => !!X.identity(raw),
  gapAfter, simulate: () => simulate(),
  unitSetup: [{
    name: 'Multi Mode', value: 'on', need: 'playing and editing multis.',
    more: 'Or set it on the Global page here, under "At power on". Then wait ten seconds and switch the unit off and on. Sounds, settings and stores work in both modes.',
  }],
  describe, recognise: isDump, isOwn: isDump, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.id < 0x10; },
  neverSend: (raw) => (X.isUpdate(raw) ? `an OS update message for the ${NAME}` : null),
  skipOnSend: (raw) => (X.isUpdate(raw) ? 'OS update message' : null),
  libraryItems, rewriteOnSend, awaitOnSend,
  wavetables: blofeldWavetables(),
  objects: [sound, multi, global],
  requests: [{ label: 'Current sound', bytes: (ctx) => M.soundReq(dev(ctx), buffer()) }, { label: 'Global settings', bytes: (ctx) => M.globalReq(dev(ctx)) }],
  fullDump: [
    step('Global settings', 'Global settings', (ctx) => M.globalReq(dev(ctx)), (m) => m.id === ID.global),
    ...Array.from({ length: X.BANKS }, (_, b) => bank(ID.sound, b, `Sounds ${X.bankLetter(b)}`)).flat(), ...bank(ID.multi, 0, 'Multis'),
  ],
  _unit: unit,
};
