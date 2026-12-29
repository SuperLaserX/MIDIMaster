// Studiologic Sledge (Sledge 1, Sledge 2.0, Black Edition), OS 2.5: sounds with split and layer, and settings. Messages and data:
// studiologic-sledge-codec.js; parameters: -params.js; docs/devices/studiologic-sledge.md.
//
// The unit has two edit buffers: the sound, and the second sound of a split or layer. It loads the second one itself when a stored
// sound is chosen by number, not when data come over MIDI ("Load the second sound").

import { byteName, changedAt, charRange } from '../generic/namefield.js';
import * as X from './studiologic-sledge-codec.js';
import * as P from './studiologic-sledge-params.js';
import { soundToCommon, soundFromCommon } from './studiologic-sledge-translate.js';
import { simulate } from './studiologic-sledge-sim.js';

const { ID, M, AT, EDIT } = X;
const NAME = 'Sledge';
const [SHOWN, KEPT] = [12, 16]; // characters of a name: on the display, in the data
const chars = byteName({ at: AT.name, length: SHOWN });
const SOUND_NAME = {
  ...chars, chars: charRange(32, 126), help: '12 characters: letters, digits and signs', keys: Array.from({ length: KEPT }, (_, i) => `name${i + 1}`),
  set: (d, text) => { const out = chars.set(d, text) ?? d; out.fill(32, AT.name + SHOWN, AT.name + KEPT); return out; },
};
export const soundName = (d) => SOUND_NAME.get(d).trim();
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const at = (m, b, n) => m.at[0] === b && m.at[1] === n;
const [MAIN, SECOND] = [0, 1];
const unit = { part: MAIN }; // the edit buffer the Sound page edits
const buffer = () => [EDIT, unit.part];

// ------------------------------------------------------------------ reading
async function ask(api, bytes, ok) {
  const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = X.parse(raw); return !!m && ok(m); }, timeout: 3000 });
  return Uint8Array.from(X.parse(Uint8Array.from(r.raw ?? r)).data);
}
const readSound = async (api, [b, n]) => X.cleanSound(await ask(api, M.soundReq(dev(api.ctx), [b, n]), (m) => m.id === ID.sound && at(m, b, n)));
const readGlobal = async (api) => X.cleanGlobal(await ask(api, M.globalReq(dev(api.ctx)), (m) => m.id === ID.global));
const oneOf = (id, clean) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === id) return clean(m.data); } return null; };

// ------------------------------------------------------------------ sound
/** The unit keeps the changes of a stored sound in a page of its flash memory. When that page is full, it starts a new one but writes only
 * what differs from the old sound, so the rest falls back to the starting sound. The same store again puts it right; if nothing is
 * missing, the unit writes nothing. */
const twice = (msg) => [msg, msg];
const change = (ctx, p, d) => M.param(dev(ctx), unit.part, p, d[p]);
const TEMPO = 326;
/** The unit takes the tempo of a whole sound only from a stored one, so it follows as a change. */
const soundMsgs = (d, ctx, part = unit.part) => [M.sound(dev(ctx), [EDIT, part], d), M.param(dev(ctx), part, TEMPO, X.cleanSound(d)[TEMPO])];

/** Opens a stored sound, whose data is d, in the buffer edited: by bank and program change where that loads it, so the display shows it. */
async function openSound(api, b, n, d) {
  if (unit.part === MAIN) {
    const g = await readGlobal(api);
    const ch = g[AT.channel] ? g[AT.channel] - 1 : api.ctx.channel ?? 0;
    api.send([[0xb0 | ch, 0, 0], [0xb0 | ch, 32, b], [0xc0 | ch, n]]);
    for (let i = 0; i < 3; i++) if (same(await readSound(api, buffer()), d)) return; // it may still be loading
  }
  api.send(soundMsgs(d, api.ctx));
}
const second = {
  label: 'Load the second sound', title: 'Plays the second sound of this split or layer now', available: () => true,
  run: async (api) => {
    const d = api.data;
    if (unit.part !== MAIN || !d[AT.dual]) { api.toast('This sound has no second sound: see "Split, layer".', 'warn', 5000); return; }
    api.send(soundMsgs(await readSound(api, P.secondOf(d)), api.ctx, SECOND));
  },
};
/** A knob of the unit, sent as a controller while Send Control is on. */
function panelChange(raw, d, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== (ctx?.channel ?? 0) || unit.part !== MAIN || raw.length !== 3) return null;
  const offset = raw[1] === P.TRIGGER_CC ? P.TRIGGER_AT : P.CONTROLLERS.get(raw[1]);
  if (offset === undefined) return null;
  const out = Uint8Array.from(d);
  const p = P.SOUND_PARAMS.find((q) => q.offset === offset);
  if (p?.set && p.whole) p.set(out, raw[2]); else out[offset] = raw[2];
  return X.cleanSound(out);
}
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUP_INFO, cols: 2, autoLoad: true, namesFrom: ['sound'],
  target: {
    label: 'Edit', title: 'The sound playing, or the second sound of a split or layer', options: () => [[MAIN, 'Sound'], [SECOND, 'Second sound']],
    value: () => unit.part, set: (v) => { unit.part = Number(v); },
  },
  note: 'Changes play at once; Store keeps them.',
  name: soundName, setName: (d, n) => SOUND_NAME.set(d, n),
  nameField: { ...SOUND_NAME, send: (d, ctx, before) => changedAt(d, before, AT.name, KEPT).map((i) => change(ctx, AT.name + i, d)) },
  fetch: (api) => readSound(api, buffer()),
  sendParam: (p, _v, d, ctx) => (p.with ? p.with.map((b) => change(ctx, b, d)) : change(ctx, p.offset, d)),
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', memory: false, build: (d, ctx) => soundMsgs(d, ctx) },
  toSyx: (d, ctx) => M.sound(dev(ctx), [EDIT, MAIN], d),
  fromSyx: oneOf(ID.sound, X.cleanSound),
  receive: (raw, d, ctx) => {
    const m = X.parse(raw);
    if (!m) return panelChange(raw, d, ctx);
    if (m.id === ID.sound) return at(m, ...buffer()) ? X.cleanSound(m.data) : null;
    if (m.id !== ID.param || m.data[0] !== unit.part) return null;
    const p = (m.data[1] << 7) | m.data[2];
    if (p >= X.SOUND) return null;
    const out = Uint8Array.from(d); out[p] = m.data[3];
    return X.cleanSound(out);
  },
  actions: [second, { label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = X.initSound(); api.setData(d); api.send(soundMsgs(d, api.ctx)); } }],
  slots: {
    label: 'Sounds', banks: Array.from({ length: X.BANKS }, (_, b) => [b, `${X.soundSlot(b, 0)}-${X.soundSlot(b, X.countOf(b) - 1)}`]), count: X.countOf, slotLabel: X.soundSlot, name: soundName, writable: () => true, autoNames: [0],
    recall: () => null,
    fetchName: async (api, b, i) => soundName(await readSound(api, [b, i])),
    play: async (api, b, i) => { api.setData(await sound.slots.fetch(api, b, i)); },
    fetch: async (api, b, i) => { const d = await readSound(api, [b, i]); await openSound(api, b, i, d); return d; },
    store: (b, i, ctx, d) => twice(M.sound(dev(ctx), [b, i], d)),
    stored: async (api, b, i, d) => same(await readSound(api, [b, i]), X.cleanSound(d)),
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  generator: { exclude: ['Not used', 'Category', 'Name', 'Split and layer'] },
};

// ------------------------------------------------------------------ settings
const globalMsgs = (d, ctx) => M.global(dev(ctx), d);
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: X.GLOBAL, init: X.initGlobal, params: P.GLOBAL_PARAMS, cols: 3, autoLoad: true,
  note: 'Changes count at once, until the unit is switched off: at power on its panel sends its own settings again, and its display does not show changes made here.',
  fetch: readGlobal,
  sendParam: (p, _v, d, ctx) => M.setting(dev(ctx), p.offset, d[p.offset]),
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings, its device ID too', build: globalMsgs },
  toSyx: globalMsgs,
  fromSyx: oneOf(ID.global, X.cleanGlobal),
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (m?.id === ID.global) return X.cleanGlobal(m.data);
    if (m?.id !== ID.panel || m.data[1] >= X.GLOBAL) return null;
    const out = Uint8Array.from(d); out[m.data[1]] = m.data[2];
    return X.cleanGlobal(out);
  },
};

// ------------------------------------------------------------------ files and dumps
const where = ([b, n]) => (b === EDIT ? (n ? 'second edit buffer' : 'edit buffer') : b < X.BANKS ? X.soundSlot(b, n) : 'bank');
const isDump = (raw) => { const m = X.parse(raw); return m?.id === ID.sound || m?.id === ID.global; };
const libraryItems = (msgs) => msgs.map((r, i) => {
  const m = X.parse(r);
  if (m?.id === ID.sound) { const data = X.cleanSound(m.data); return { key: `${i}`, label: `Sound ${where(m.at)}`, name: soundName(data), object: 'sound', data, msgs: [r] }; }
  if (m?.id === ID.global) return { key: `${i}`, label: 'Global settings', name: 'Global settings', object: 'global', data: X.cleanGlobal(m.data), msgs: [r] };
  return { key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] };
});
function describe(raw) {
  if (!X.isOwn(raw)) return null;
  if (X.isUpdate(raw)) return `${NAME} OS update`;
  const m = X.parse(raw);
  if (!m) return `${NAME} message`;
  if (m.id === ID.sound) return `${NAME} sound ${where(m.at)} "${soundName(m.data)}"`;
  if (m.id === ID.soundReq) return `${NAME} request sound ${where(m.at)}`;
  if (m.id === ID.param) return `${NAME} sound value ${(m.data[1] << 7) | m.data[2]} = ${m.data[3]}${m.data[0] ? ' (second sound)' : ''}`;
  if (m.id === ID.panel) return `${NAME} setting ${m.data[1]} = ${m.data[2]}`;
  return `${NAME} ${m.id === ID.global ? 'settings' : 'request settings'}`;
}
const stored = (m) => m?.id === ID.sound && m.at[0] < X.BANKS;
/** The unit takes nothing while it writes its flash memory (as the Blofeld, whose board it has). */
const gapAfter = (b) => { const m = X.parse(b); return stored(m) || m?.id === ID.global ? 60 : 0; };
// A dump sent back from the library: each sound stored in the unit is read again and compared.
const expected = new Map();
const keyOf = (m) => `${m.at[0]}:${m.at[1]}`;
function rewriteOnSend(bytes, ctx) {
  const m = X.parse(bytes);
  if (!stored(m)) return null;
  expected.set(keyOf(m), X.cleanSound(m.data));
  return [...twice(Uint8Array.from(bytes)), M.soundReq(dev(ctx), [...m.at])];
}
function awaitOnSend(bytes) {
  const q = X.parse(bytes);
  const want = q?.id === ID.soundReq && expected.get(keyOf(q));
  if (!want) return null;
  return { timeout: 5000, answer: (raw) => { const m = X.parse(raw); return m?.id === ID.sound && at(m, ...q.at); }, ok: (raw) => same(X.cleanSound(X.parse(raw).data), want) };
}
const step = (entry, label, bytes, accept) => ({ entry, label, group: entry, bytes, accept: (raw) => { const m = X.parse(raw); return !!m && accept(m); }, expect: 1, timeout: 1500, seconds: 0.2 });

export default {
  coverage: 'Edits every value of the sounds and settings of OS 2.5, split and layer included. Reads and stores the 1000 sounds. Not covered: samples and user wavetables. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x3e], model: 0x15, deviceIdDefault: 0x7f },
  identity: (raw) => !!X.identity(raw),
  gapAfter, simulate: () => simulate(),
  unitSetup: [{
    name: 'SEND CTRL', value: 'ON', need: 'this editor to follow the knobs of the unit.',
    more: 'On the MIDI pages of the unit. The editor works without it. A Sledge 1 needs OS 2.5: the update is free.',
  }],
  describe, recognise: isDump, isOwn: isDump, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.id < 0x10; },
  neverSend: X.unsafe,
  skipOnSend: (raw) => (X.isUpdate(raw) ? 'OS update message' : null),
  libraryItems, rewriteOnSend, awaitOnSend,
  objects: [sound, global],
  requests: [{ label: 'Current sound', bytes: (ctx) => M.soundReq(dev(ctx), buffer()) }, { label: 'Global settings', bytes: (ctx) => M.globalReq(dev(ctx)) }],
  fullDump: [
    step('Global settings', 'Global settings', (ctx) => M.globalReq(dev(ctx)), (m) => m.id === ID.global),
    ...Array.from({ length: X.BANKS }, (_, b) => Array.from({ length: X.countOf(b) }, (_x, n) => step(`Sounds ${sound.slots.banks[b][1]}`, `Sound ${X.soundSlot(b, n)}`, (ctx) => M.soundReq(dev(ctx), [b, n]), (m) => m.id === ID.sound && at(m, b, n)))).flat(),
  ],
  _unit: unit,
};
