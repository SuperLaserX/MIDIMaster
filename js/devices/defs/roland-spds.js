// Roland SPD-S (2003): sampling pad, 9 pads, 2 trigger and 2 foot switch inputs, 128 patches, 30 effect types. From its own program, OS 1.20, run in an
// emulator (tools/roland/td/spds.mjs). Settings and messages: roland-spds-model.js; docs/devices/roland-spds.md.
//
// It answers a request for the setup or for all patches, and takes them back; there is no edit buffer and no message for one setting. One patch is stored
// by a transfer that leaves out the blocks of the others (transferBlocks). Its waves never travel over MIDI: it loads and saves WAV and AIFF on its card.
import { byteName } from '../generic/namefield.js';
import * as M from './roland-spds-model.js';
import { toCommon, fromCommon } from './roland-spds-translate.js';

const { upTo, PATCH, PATCHES, PADS, OBJECTS } = M;
const dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31;
const nameText = (d) => M.nameOf(d) || '(no name)';
const states = new WeakMap();
/** What was read or stored in this session: { patches, setup, place }. */
function stateOf(x) {
  const at = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(at)) states.set(at, { patches: null, setup: null, place: 0 });
  return states.get(at);
}
const redraw = (g) => ['patch', 'setup'].forEach((k) => g.emit?.('names', k));

// ---------------------------------------------------------------- reading
async function read(g, key) {
  const n = M.blocksOf(key), got = [];
  let have = 0;
  g.setBusy?.(1, key === 'patches' ? 'Reading all patches: 0%' : 'Reading the setup');
  try {
    await g.client.request(M.request(key, dev(g.ctx)), {
      collect: (_m, raw) => { const p = M.parse(raw); if (p?.key !== key) return false; got.push(Uint8Array.from(raw)); if (key === 'patches' && ++have % 19 === 0) g.setBusy?.(1, `Reading all patches: ${Math.round((100 * have) / n)}%`); return true; },
      complete: (list) => list.length >= n, quiet: 2000, resolveOnQuiet: true, timeout: 4000,
    });
  } finally { g.setBusy?.(0); }
  const o = M.gather(got)[key];
  if (!o?.whole) throw new Error(`A part of the dump was lost: ${o?.has.size ?? 0} of ${n} messages came. Read again.`);
  stateOf(g)[key] = o.data; redraw(g);
  return o.data;
}
const patches = async (g) => stateOf(g).patches ?? read(g, 'patches');

// ---------------------------------------------------------------- storing
/** Stores patches: list of [number, data]. The first and last block of all patches, and what shares a block, go out as read here. */
function storeMessages(ctx, list) {
  const st = stateOf(ctx);
  if (!st.patches) throw new Error('Read the patches of the SPD-S first: the parts around a patch go out with it.');
  const all = Uint8Array.from(st.patches);
  for (const [n, d] of list) all.set(d, n * PATCH);
  st.patches = all;
  return M.messages('patches', all, dev(ctx), M.transferBlocks(list.map(([n]) => n)));
}
/** Several stores in a row become one transfer: the newest of every block, in order. */
function tidySend(msgs) {
  const parts = msgs.map((m) => M.parse(Uint8Array.from(m))), at = parts.map((p) => (p?.key === 'patches' ? p.block : -1));
  if (at.filter((b) => b === 0).length < 2) return msgs;
  const newest = new Map(at.map((b, i) => [b, msgs[i]]));
  newest.delete(-1);
  return [...msgs.filter((_, i) => at[i] < 0), ...[...newest].sort((a, b) => a[0] - b[0]).map(([, m]) => m)];
}

// ---------------------------------------------------------------- objects
const COLUMNS = [[14, 'Note'], [0, 'Wave A'], [2, 'Level A'], [3, 'Pan A'], [8, 'Switch'], [4, 'Wave B'], [6, 'Level B'], [11, 'Effect'], [13, 'Mute']];
const NAME_FIELD = { ...byteName({ at: M.NAME_AT, length: M.NAME_LENGTH }), help: '8 characters of the SPD-S\'s display' };
const channelOf = (ctx) => { const v = stateOf(ctx).setup?.[8] ?? 10; return v ? v - 1 : null; };
const NO_CURVE = { envelope: false };
/** One patch on its own: at place 2, without the blocks that open and close a transfer, so the unit stores nothing of it. */
const ALONE = 1;
const patch = {
  key: 'patch', page: 'Patch', icon: '▦', label: 'Patch', size: PATCH, init: M.firstPatch, params: M.PATCH_PARAMS, cols: 3, notLive: true, fetchOnOpen: false, name: nameText, nameField: NAME_FIELD,
  sections: [{ key: 'pads', label: 'Pads' }, { key: 'patch', label: 'Patch' }, { key: 'fx', label: 'Effect' }, ...PADS.map((label, i) => ({ key: `p${i}`, label }))],
  kit: {
    label: 'Pads', keepOrder: true, places: true, section: 'pads',
    maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: PADS.map((label, note) => ({ note, label })) } }],
    columns: COLUMNS.map(([at, label]) => ({ key: String(at), label, help: M.padParam(0, at).help, ...(at === 0 ? { dims: true } : {}) })), param: (_k, col, p) => M.padParam(p, Number(col)), channel: () => null,
  },
  groupInfo: { Effect: NO_CURVE, ...Object.fromEntries(PADS.map((p) => [p, NO_CURVE])) },
  category: () => 'none', patchKinds: ['rhythm'], toCommon, fromCommon,
  note: 'The SPD-S has no edit buffer over MIDI: Store puts the patch into it, then it is heard. Its waves have numbers only: their names stay in the unit.',
  fetch: async (api) => { const st = stateOf(api.g); return M.patchOf(await read(api.g, 'patches'), st.place); },
  slots: {
    label: 'Patches', banks: [[0, 'User']], count: PATCHES, slotLabel: (_b, i) => String(i + 1), name: nameText,
    names: (_b, ctx) => { const all = stateOf(ctx).patches; return all ? upTo(PATCHES).map((i) => nameText(M.patchOf(all, i))) : null; },
    namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex', writable: (_b, ctx) => !!stateOf(ctx).patches,
    scanNote: () => 'The SPD-S sends all 128 patches. It takes about a minute.',
    scanBank: async (api, _b, onName) => { const all = await read(api.g, 'patches'); upTo(PATCHES).forEach((i) => onName(i, nameText(M.patchOf(all, i)))); },
    fetch: async (api, _b, i) => { const all = await patches(api.g); stateOf(api.g).place = i; return M.patchOf(all, i); },
    store: (_b, i, ctx, d) => { const out = storeMessages(ctx, [[i, d]]); stateOf(ctx).place = i; return out; },
    storeQuestion: (_b, i, ctx) => { const all = stateOf(ctx).patches; return `Store into patch ${i + 1}${all ? ` "${nameText(M.patchOf(all, i))}"` : ''} of the SPD-S? This replaces what is there. Parts of the patches next to it, and of patches 1 and 128, go out as they were read: read again first if you changed patches on the SPD-S.`; },
    recall: (_b, i, ctx) => { const ch = channelOf(ctx); return ch === null ? [] : [0xc0 | ch, i]; },
    note: () => 'The first Edit reads all 128 patches, about a minute. Play sends a program change: the SPD-S must have a MIDI channel and PC Tx/Rx on.',
  },
  toSyx: (d, ctx) => { const all = new Uint8Array(OBJECTS.patches.size); all.set(d, ALONE * PATCH); return M.messages('patches', all, dev(ctx), M.patchBlocks(ALONE)); },
  fromSyx: (msgs) => { const o = M.gather(msgs).patches, n = M.patchesIn(o)[0]; return n === undefined ? null : M.patchOf(o.data, n); },
  actions: [{ label: 'Read patches', title: 'Read all 128 patches again (about a minute)', needs: 'reply', run: async (api) => { await read(api.g, 'patches'); api.toast('128 patches read.', 'good', 3000); api.refresh?.(); } }],
  generator: false,
};

const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: OBJECTS.setup.size, init: M.firstSetup, params: M.SETUP_PARAMS, cols: 3, notLive: true, name: () => '',
  sections: [['sys', 'System'], ['midi', 'MIDI'], ['inputs', 'Inputs'], ['sensing', 'Pad sensing'], ['phrase', 'Phrase maker']].map(([key, label]) => ({ key, label })),
  note: 'Changes are heard once you send the setup.',
  fetch: async (api) => Uint8Array.from(await read(api.g, 'setup')),
  sendAll: {
    label: 'Send setup', title: 'Replace the setup of the SPD-S', needs: 'sysex', build: (d, ctx) => { const st = stateOf(ctx), own = st.setup?.[12] ?? dev(ctx); st.setup = Uint8Array.from(d); st.setup[12] = own; return M.messages('setup', d, dev(ctx)); },
    question: (d, ctx) => `This replaces the setup of the SPD-S.${stateOf(ctx).setup ? '' : ' Its own setup has not been read: Get reads it.'} Its Device ID stays. Go on?`,
  },
  toSyx: (d, ctx) => M.messages('setup', d, dev(ctx)), fromSyx: (msgs) => { const o = M.gather(msgs).setup; return o?.whole ? o.data : null; },
  actions: [{ label: 'Trigger type values', title: 'Give TRIG IN the SPD-S\'s first values for the chosen trigger type', run: (api) => { api.g.setObjectData?.('setup', M.triggerDefaults(Uint8Array.from(api.data))); api.refresh?.(); } }],
  mainlib: false, generator: false,
};

// ---------------------------------------------------------------- demo mode: a unit with patches of our own
export function simulate() {
  const own = { setup: M.firstSetup(), patches: new Uint8Array(OBJECTS.patches.size) };
  for (let n = 0; n < PATCHES; n++) {
    const d = M.putName(M.firstPatch(), `Demo${String(n + 1).padStart(3)}`);
    M.setEffect(d, n % M.D.EFFECTS.length);
    for (let p = 0; p < 9; p++) { const w = 1 + ((n * 9 + p) % M.INTERNAL), o = M.padAt(p); d[o] = w >> 8; d[o + 1] = w & 255; }
    own.patches.set(d, n * PATCH);
  }
  const st = { memory: own, device: 0x10, patch: 0, errors: 0 };
  let cur = null;
  return {
    state: st,
    handle(b) {
      const raw = Uint8Array.from(b);
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, st.device, 6, 2, 0x41, 0x67, 1, 0, 0, 0, 0, 0, 0, 0xf7]];
      if (raw[0] >> 4 === 12) { if (own.setup[13] && own.setup[8] === (raw[0] & 15) + 1) st.patch = raw[1]; return []; }
      if (!M.isOwn(raw)) return null;
      if (raw[2] !== st.device) return [];
      if (M.isRequest(raw)) { const key = { 0x70: 'setup', 0x71: 'patches' }[raw[6]]; return key && !raw[7] && !raw[8] && !raw[9] ? M.messages(key, own[key], st.device) : []; }
      const p = M.parse(raw);
      if (!p) { st.errors++; cur = null; return []; }
      if (p.block === 0) cur = { key: p.key, list: [] };
      if (!cur || cur.key !== p.key || cur.list.some((x) => x.block >= p.block)) { st.errors++; cur = null; return []; } // it wants the first block first
      cur.list.push(p);
      if (p.last) { for (const x of cur.list) own[p.key].set(x.data, x.block * 112); own.setup[12] = st.device; cur = null; } // it keeps its Device ID
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
function describe(raw) {
  if (!M.isOwn(raw)) return null;
  if (M.isRequest(raw)) return `SPD-S request: ${raw[6] === 0x70 ? 'setup' : raw[6] === 0x71 ? 'all patches' : 'not known'}`;
  const p = M.parse(raw);
  return p ? `SPD-S ${p.key === 'setup' ? 'setup' : 'patches'}, part ${p.block + 1} of ${M.blocksOf(p.key)}` : 'SPD-S data (damaged)';
}
function libraryItems(msgs) {
  const got = M.gather(msgs), items = [], of = (key) => msgs.filter((m) => M.parse(Uint8Array.from(m))?.key === key);
  if (got.setup?.whole) items.push({ key: 'setup', label: 'Setup', name: '', object: 'setup', data: got.setup.data, msgs: of('setup') });
  if (got.patches) {
    items.push({ key: 'patches', label: got.patches.whole ? 'All patches' : 'Patches (a part)', name: '', object: null, data: got.patches.data, msgs: of('patches') });
    for (const n of M.patchesIn(got.patches)) { const data = M.patchOf(got.patches.data, n); items.push({ key: `patch${n}`, label: `Patch ${n + 1}`, name: nameText(data), object: 'patch', data, msgs: [] }); }
  }
  return items;
}
/** What a send from outside the pages replaces. */
function sendQuestion(msgs) {
  const got = M.gather(msgs), lines = [], p = got.patches;
  if (got.setup) lines.push('the setup');
  if (p && !(p.has.has(0) && p.has.has(M.blocksOf('patches') - 1))) return 'This is one patch without the rest, and the SPD-S stores nothing of it. Import it on the Patch page and use Store there. Send it anyway?';
  if (p) { const list = M.patchesIn(p); lines.push(p.whole ? 'all 128 patches' : `patch ${list.map((n) => n + 1).slice(0, 12).join(', ')}${list.length > 12 ? ' ...' : ''}`); }
  return lines.length ? `This replaces on the SPD-S: ${lines.join(' and ')}. Go on?` : null;
}
const step = (key, label, seconds) => ({ label, bytes: (ctx) => M.request(key, dev(ctx)), accept: (raw) => M.parse(raw)?.key === key, expect: M.blocksOf(key), timeout: 4000, quiet: 2000, gap: 300, seconds });
const requests = [step('setup', 'Setup', 1), step('patches', 'All patches', 56)];

export const def = {
  simulate,
  coverage: 'Edits the SPD-S\'s patches (pads, both waves, the 30 effect types) and its setup, reads and stores them. Waves do not travel over MIDI: the SPD-S loads and saves WAV and AIFF files on its card. Checked with its own OS 1.20 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: [0x00, 0x67], deviceIdDefault: 0x10 },
  identity: { family: [0x67, 0x01] },
  gapAfter: (raw) => (M.isOwn(raw) && !M.isRequest(raw) ? (M.parse(raw)?.last ? M.SETTLE : M.GAP) : 0),
  unitSetup: [
    { name: 'Device ID', value: '17', where: 'SETUP, MIDI', need: 'reading and storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'PC Tx/Rx', value: 'ON', where: 'SETUP, MIDI', need: 'Play: choosing a patch from the editor.', more: 'MIDI Ch must not be OFF. Its channel is read with the setup; until then the editor uses 10.' },
  ],
  recognise: (raw) => !!M.parse(raw), isOwn: M.isOwn, isRequest: M.isRequest,
  requests, fullDump: requests, tidySend, describe, libraryItems, sendQuestion,
  objects: [patch, setup],
  midiNotes: [
    'One MIDI channel for everything. Each pad sends and is played by its own note, set in the patch.',
    'Program changes 1-128 select a patch. It also takes control changes 4, 11, 12 and 13 (CC Tx/Rx).',
    'The SPD-S sends one message in about 0.15 seconds: all patches take about a minute.',
    'Waves: use its card (WAV and AIFF, both ways).',
  ],
};
export default def;
export const _test = { stateOf, read, storeMessages, tidySend, channelOf };
