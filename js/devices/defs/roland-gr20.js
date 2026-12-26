// Roland GR-20 guitar synthesizer (docs/devices/roland-gr20.md): its 99 user patches, the patch link and the system. Read from its OS 2.00 and
// checked by running it (tests/roland-gr20-emu.test.js), not on hardware.
//
// The unit answers and takes its SysEx only on its page Bulk Load (the display shows Ld). What it receives waits in a buffer: [WRITE] on the unit
// keeps it, [EXIT] without [WRITE] drops it. A read comes from the stored memory, so it shows the old data until [WRITE]. There is no message for
// the patch that plays, thus no live edit. The OS does not check every value (-params.js), so every send goes through its ranges.

import { toast } from '../../core/ui/dom.js';
import * as P from './roland-gr20-params.js';
import * as T from './roland-gr20-translate.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), LAST = P.USERS - 1, USER = 0, chan = (ctx) => (ctx?.channel ?? 0) & 15;
const OPEN = 'Hold [PATCH EDIT] at power on, then turn [NUMBER/VALUE] to Ld', KEEP = 'Then press [WRITE] on the unit to keep the data, and [EXIT] to play.';
const ASKS = `The unit must show Ld. ${KEEP}`;
const states = new WeakMap(), none = {};
/** What is known for this session: the banks of the patch link read or sent, and the user patch opened last. */
function stateOf(ctx) { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, { links: new Map(), at: 0 }); return states.get(key); }

/** Asks for `size` bytes at an address. The unit is silent unless it shows Ld. */
async function ask(api, at, size) {
  try { return await api.request(P.rq1(at, size), (raw) => { const m = P.parse(raw); return m?.at === at && m.data.length === size; }, (raw) => P.parse(raw).data); } catch (e) {
    if (e?.cancelled || !/^No reply/.test(e?.message ?? '')) throw e; throw new Error(`The unit did not answer. It must show Ld. ${OPEN}.`);
  }
}
const readPatch = async (api, n) => { const d = P.legalPatch(await ask(api, P.patchAt(n), P.PATCH_SIZE)); stateOf(api.ctx).at = n; return d; };

/** Bank Select MSB and Program Change for a patch: the plain ones, or the first program that the known patch link sends there. */
function selects(bank, i, ctx) {
  const n = bank ? P.STARTS[bank - 1] + i : P.PRESETS + i, { links } = stateOf(ctx), link = (b) => links.get(b) ?? P.plainLink(b), msgs = (b, p) => [[0xb0 | chan(ctx), 0, b], [0xc0 | chan(ctx), p]];
  if (P.linked(link(bank), i) === n) return msgs(bank, i);
  for (const b of upTo(P.LINK_BANKS)) for (const p of upTo(P.PROGRAMS)) if (P.linked(link(b), p) === n) return msgs(b, p);
  return msgs(bank, i);
}

// ------------------------------------------------------------------ the pages
const patch = {
  key: 'patch', page: 'Patch', icon: '♪', label: 'Patch', size: P.PATCH_SIZE, init: P.initPatch, params: P.PATCH_PARAMS, cols: 2, layout: P.PATCH_LAYOUT.map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'show Ld on the unit', notLive: true, name: P.nameOf,
  note: 'A patch has no name of its own: it shows the name of its preset. Get from device reads the user patch you opened last, at first USER 1.',
  fetch: (api) => readPatch(api, stateOf(api.ctx).at),
  sendAll: { label: `Send (writes USER ${P.USERS})`, question: () => `Replace USER ${P.USERS} on the unit? ${ASKS}`, build: (d) => P.patchMessages(d, LAST) },
  actions: [{ label: 'Init', title: 'The first preset, with every setting as the unit starts it', run: async (api) => api.setData(P.initPatch()) }],
  toSyx: (d) => P.patchMessages(d, LAST), fromSyx: (msgs) => [...P.collect(msgs).patches.values()][0] ?? null,
  slots: {
    label: 'Patches', banks: [[USER, 'USER'], ...P.BANKS.map(([n], i) => [i + 1, n])], count: (b) => (Number(b) ? P.BANKS[b - 1][1].length : P.USERS), slotLabel: (_b, i) => String(i + 1), name: P.nameOf,
    names: (b) => (Number(b) ? P.BANKS[b - 1][1] : null), writable: (b) => Number(b) === USER, namesOnOpen: false,
    recall: (b, i, ctx) => selects(Number(b), i, ctx),
    fetch: async (api, b, i) => (Number(b) ? P.setPreset(P.initPatch(), P.STARTS[b - 1] + i) : readPatch(api, i)),
    store: (_b, i, _ctx, d) => P.patchMessages(d, i),
    storeQuestion: (_b, i, ctx) => { const was = ctx?.names?.patch?.get?.(`0:${i}`); return `Replace USER ${i + 1}${was ? ` (${was})` : ''} on the unit? ${ASKS}`; },
    note: (b) => (Number(b) ? 'The presets of the unit. Loading one here starts a patch from it with neutral settings, not its factory effects.' : 'Reading needs Ld on the unit. Selecting needs the play display.'),
  },
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};

const target = { link: 0 };
const link = {
  key: 'link', page: 'Patch link', icon: '⇄', label: 'Patch link', mainlib: false, size: P.LINK_SIZE, init: () => P.plainLink(target.link), params: P.LINK_PARAMS, cols: 2, sections: P.LINK_SECTIONS, layout: [...new Set(P.LINK_PARAMS.map((p) => p.group))].map((group) => ({ group })),
  namesFrom: ['patch'], fetchOnOpen: false, readNeedsButton: 'show Ld on the unit', notLive: true, note: 'The patch that each Program Change selects, for each Bank Select MSB.',
  target: { label: 'Bank', title: 'The Bank Select MSB whose programs you edit', options: () => upTo(P.LINK_BANKS).map((b) => [String(b), `Bank MSB ${b} (${P.linkBankName(b)})`]), value: () => String(target.link), set: (v) => { target.link = Number(v); } },
  fetch: async (api) => { const b = target.link, d = P.legalLink([...await ask(api, P.linkAt(b, 0), P.PAGE), ...await ask(api, P.linkAt(b, 1), P.PAGE)]); stateOf(api.ctx).links.set(b, d); return d; },
  sendAll: { label: 'Send (writes this bank)', question: () => `Replace the patch link of bank MSB ${target.link} on the unit? ${ASKS}`, build: (d, ctx) => { stateOf(ctx).links.set(target.link, P.legalLink(d)); return P.linkMessages(d, target.link); } },
  actions: [{ label: 'Init', title: 'Each program selects the patch with the same number, as on a new unit', run: async (api) => api.setData(P.plainLink(target.link)) }],
  toSyx: (d) => P.linkMessages(d, target.link), fromSyx: (msgs) => { const { links } = P.collect(msgs); return links.get(target.link) ?? [...links.values()][0] ?? null; },
};

const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, size: P.SYSTEM_SIZE, init: P.initSystem, params: P.SYSTEM_PARAMS, cols: 3, layout: P.SYSTEM_LAYOUT.map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'show Ld on the unit', notLive: true, note: 'GK sensitivity belongs to your guitar: set it on the unit, or keep it here for each guitar.',
  fetch: async (api) => P.legalSystem(await ask(api, P.AT.system, P.SYSTEM_SIZE)),
  sendAll: { label: 'Send (writes the system)', question: () => `Replace the system settings on the unit? ${ASKS}`, build: (d) => P.systemMessages(d) },
  toSyx: (d) => P.systemMessages(d), fromSyx: (msgs) => P.collect(msgs).system,
};

// ------------------------------------------------------------------ demo unit: always on Ld, and it keeps data without [WRITE]
function simulate() {
  const own = (bank, i, more = {}) => { const d = P.setPreset(P.initPatch(), P.STARTS[bank] + i); for (const [o, v] of Object.entries(more)) d[o] = v; return d; };
  const unit = { patches: upTo(P.USERS).map((i) => own(i % P.BANKS.length, Math.floor(i / P.BANKS.length), { 5: (i * 7) % 60 })), links: upTo(P.LINK_BANKS).map(P.plainLink), system: P.initSystem(), now: P.PRESETS, bank: 0, handle: null, dump: null };
  unit.dump = () => [...P.systemMessages(unit.system), ...unit.links.flatMap((d, b) => P.linkMessages(d, b)), ...unit.patches.flatMap((d, i) => P.patchMessages(d, i))];
  const half = new Map();
  unit.handle = (raw) => {
    const m = Array.from(raw), kind = m[0] & 0xf0;
    if (kind === 0xb0 && m[1] === 0) { if (m[2] < P.LINK_BANKS) unit.bank = m[2]; return []; } if (kind === 0xc0) { unit.now = P.linked(unit.links[unit.bank], m[1]); return []; }
    if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [IDENTITY];
    if (P.isRequest(m)) { const num = (o) => (m[o] << 21) | (m[o + 1] << 14) | (m[o + 2] << 7) | m[o + 3], from = num(6), to = from + num(10); return unit.dump().filter((x) => { const { at } = P.parse(x); return at >= from && at < to; }); }
    const p = P.parse(m); if (!p) return null; const c = P.collect([m]); if (c.system) unit.system = c.system; for (const [n, d] of c.patches) unit.patches[n] = d;
    if (p.at >= P.AT.link && p.at < P.AT.patch) { half.set(p.at, m); const b = (p.at - P.AT.link) >> 8; for (const d of P.collect([half.get(P.linkAt(b, 0)), half.get(P.linkAt(b, 1))].filter(Boolean)).links.values()) unit.links[b] = d; }
    return [];
  };
  return unit;
}

// ------------------------------------------------------------------ the definition
const IDENTITY = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x72, 0x01, 0, 0, 0, 0, 0, 0, 0xf7];
const inWords = (c) => [c.patches.size ? (c.patches.size === 1 ? `USER ${[...c.patches.keys()][0] + 1}` : `${c.patches.size} user patches`) : null, c.links.size ? `${c.links.size} bank(s) of the patch link` : null, c.system ? 'the system settings' : null].filter(Boolean);
const step = (label, entry, at, size) => ({ label, entry, group: entry, bytes: () => P.rq1(at, size) });
const isRoland = (m) => m[0] === 0xf0 && m[1] === 0x41;
export default {
  coverage: 'Edits, stores and selects the 99 user patches; edits the patch link and the system. The unit takes and sends data only while it shows Ld, and keeps data after [WRITE]. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], deviceIdDefault: P.DEVICE }, deviceId: false, controllers: false,
  identity: (raw) => raw?.[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 0x72 && raw[7] === 0x01,
  minGap: 20, gapAfter: (b) => (P.isOwn(b) && !P.isRequest(b) ? 30 : 0),
  unitSetup: [
    { name: 'BULK', value: 'Ld (Bulk Load)', where: `${OPEN}.`, need: 'reading, each send and store.', required: true, more: 'After a send or store, press [WRITE] to keep the data, then [EXIT] to play. [EXIT] without [WRITE] drops it. A read shows the old data until [WRITE].' },
    { name: 'MIDI CH', value: 'The MIDI channel selected here', where: 'Press [SYSTEM EDIT] until MIDI CH lights, then turn [NUMBER/VALUE].', need: 'patch selection and notes.', required: true, more: 'The unit offers channels 1 to 11. The factory setting is 1.' },
  ],
  isOwn: P.isOwn, isRequest: P.isRequest, recognise: (raw) => !!P.parse(raw),
  fullDump: [step('System', 'System', P.AT.system, P.SYSTEM_SIZE), ...upTo(P.LINK_BANKS * 2).map((i) => step(`Patch link, bank MSB ${i >> 1}, part ${1 + (i & 1)}`, 'Patch link', P.linkAt(i >> 1, i & 1), P.PAGE)), ...upTo(P.USERS).map((i) => step(`USER ${i + 1}`, 'User patches', P.patchAt(i), P.PATCH_SIZE))],
  panelDump: { text: 'Hold [PATCH EDIT] at power on (display: dP), then press [WRITE]', quiet: 3000 },
  describe: (raw) => {
    if (P.isRequest(raw)) return 'Data request'; const m = P.parse(raw); if (!m) return P.isOwn(raw) ? 'Damaged message' : null; const { at, data } = m;
    if (at < P.AT.link) return 'System settings'; if (at >= P.AT.patch) return `USER ${((at - P.AT.patch) >> 7) + 1}: ${P.nameOf(data)}`; const b = (at - P.AT.link) >> 8; return `Patch link, bank MSB ${b} (${P.linkBankName(b)})`;
  },
  libraryItems: (msgs) => {
    const c = P.collect(msgs);
    return [...[...c.patches].map(([n, data]) => ({ key: `patch${n}`, label: `USER ${n + 1}`, name: P.nameOf(data), object: 'patch', data, msgs: P.patchMessages(data, n) })),
      ...[...c.links].map(([b, data]) => ({ key: `link${b}`, label: `Patch link, bank MSB ${b}`, name: `Patch link ${P.linkBankName(b)}`, object: 'link', data, msgs: P.linkMessages(data, b) })),
      ...(c.system ? [{ key: 'system', label: 'System', name: 'System', object: 'system', data: c.system, msgs: P.systemMessages(c.system) }] : [])];
  },
  sendQuestion: (msgs) => { const l = inWords(P.collect(msgs)); return l.length ? `This replaces ${l.join(' and ')} on the unit. ${ASKS}` : null; },
  /** Only whole parts go, each value in its range. Every other message for Roland units stays out: 7Fh is the updater of this unit. */
  tidySend: (msgs, ctx) => {
    if (!msgs.some(isRoland)) return msgs;
    const own = msgs.filter((m) => P.isOwn(m) && !P.isRequest(m)), c = P.collect(own); for (const [b, d] of c.links) stateOf(ctx).links.set(b, d);
    const out = [...(c.system ? P.systemMessages(c.system) : []), ...[...c.links].flatMap(([b, d]) => P.linkMessages(d, b)), ...[...c.patches].flatMap(([n, d]) => P.patchMessages(d, n))];
    const left = c.rest + msgs.filter((m) => isRoland(m) && !P.isOwn(m)).length; if (left) toast(`${left} message(s) left out: not a whole patch, link bank or system of this unit.`, 'warn', 8000);
    return [...msgs.filter((m) => !isRoland(m) || P.isRequest(m)), ...out];
  },
  simulate, objects: [patch, link, system],
};
export const _test = { stateOf, target };
