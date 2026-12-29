// Boss SE-50 effects processor (1990): patches, program map and foot switch range. Built from its owner's manual alone; nothing ran in an
// emulator or on hardware (docs/devices/boss-se-50.md).
//
//   F0 41 0n 37 12 aa bb cc <data> cs F7      DT1; RQ1 is the same with 11 and a size of three bytes. 0n: MIDI channel less one
//   00 00 00 program map   00 01 00 range of the SHIFT jack   02 00 00 the patch that plays   03 nn 00 user patch nn
//
// The unit never sends the patch that plays, so the editor reads user patches. It stores data only while its display shows BULK LOAD.

import { readParam, formatParam, paramRange } from '../../core/model/memmap.js';
import { eqGraph } from '../../core/ui/eqgraph.js';
import { blockChain } from './fx-blocks.js';
import * as P from './boss-se50-params.js';
import { toCommon, fromCommon } from './boss-se50-translate.js';

const { SIZE, USERS, PRESETS, CHARS, nameOf, setName, patchLabel } = P;
const LOAD = 'BULK LOAD', WHERE = 'UTILITY until the MIDI settings show, then PARAMETER to BULK LOAD';
const U8 = (m) => Uint8Array.from(m), upTo = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const channel = (ctx) => (ctx?.channel ?? 0) & 15, pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

// ------------------------------------------------------------------ messages from the unit or a file
const isOwn = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[2] < 16 && m[3] === P.MODEL && (m[4] === 0x11 || m[4] === 0x12), isRequest = (m) => isOwn(m) && m[4] === 0x11;
/** {key, kind: 'patch' | 'system', slot, label, at (first byte in it), data}, or null. */
function parse(m) {
  if (!isOwn(m) || m[4] !== 0x12 || m.length < 11 || m.at(-1) !== 0xf7) return null;
  const body = Array.from(m.slice(5, -1)); if (body.some((x) => x > 127) || body.reduce((s, x) => s + x, 0) & 127) return null;
  const [a, b, c] = body, data = body.slice(3, -1);
  if (a === 0 && b < 2) return { key: 'system', kind: 'system', label: 'System', at: 128 * b + c, data };
  if (a === 2 && !b) return { key: 'temp', kind: 'patch', label: 'Patch that plays', at: c, data };
  return a === 3 && b < USERS ? { key: `0:${b}`, kind: 'patch', slot: b, label: `User patch ${patchLabel(b)}`, at: c, data } : null;
}
/** The first patch or system that a list of messages holds whole. */
function gather(msgs, kind, key = null) {
  const found = new Map(), size = kind === 'patch' ? SIZE : P.SYSTEM_SIZE;
  for (const raw of msgs ?? []) {
    const m = parse(U8(raw)); if (m?.kind !== kind || (key && m.key !== key)) continue;
    if (!found.has(m.key)) found.set(m.key, []); const x = found.get(m.key); m.data.forEach((v, i) => { x[m.at + i] = v; });
    if (upTo(size).every((i) => x[i] !== undefined)) return x.slice(0, size);
  }
  return null;
}
const patchOf = (msgs, key) => { const x = gather(msgs, 'patch', key); return x && P.fit(x); }, systemOf = (msgs) => { const x = gather(msgs, 'system'); return x && P.fitSystem(x); };

async function ask(api, requests, whole) {
  const got = [];
  try { for (const r of requests) { const want = r[5] * 16384 + r[6] * 128 + r[7]; got.push(await api.request(r, (raw) => { const m = isOwn(raw) && raw[4] === 0x12 && parse(raw); return !!m && raw[5] * 16384 + raw[6] * 128 + raw[7] === want; }, (raw) => Array.from(raw))); } } catch (e) {
    if (e?.cancelled || !/^No reply/.test(e?.message ?? '')) throw e; throw new Error('The SE-50 did not answer. Check its MIDI channel and both cables (see the Connect page).');
  }
  const d = whole(got); if (!d) throw new Error('The SE-50 sent its data incompletely. Read again.'); return d;
}
const readUser = (api, n) => ask(api, [P.askUser(api.ctx, n)], (m) => patchOf(m, `0:${n}`)), readSystem = (api) => ask(api, P.SYSTEM_ASKS(api.ctx), systemOf);
const last = new WeakMap(); // the user patch opened last, for each connection
/** A user patch, sent back to the patch that plays: so the page and the sound agree. */
async function open(api, n) { const d = await readUser(api, n); for (const m of P.playMessages(d, api.ctx)) await api.send(m); if (api.ctx?.loaded) last.set(api.ctx.loaded, n); return d; }

// ------------------------------------------------------------------ selecting on the unit
/** The program change for a patch or preset: through the unit's map where the editor has read it, else as from the factory. */
function programFor(ctx, v) {
  if (!ctx?.loaded?.has?.('system') || !ctx.data?.system) return v; const n = Array.from(ctx.data.system.slice(0, 128)).indexOf(v);
  if (n < 0) throw new Error(`No program change leads to ${patchLabel(v)}. Give it one on the System page.`); return n;
}
const recall = (bank, i, ctx) => [[0xc0 | channel(ctx), programFor(ctx, Number(bank) * USERS + i)]];

async function sendSystem(api) {
  if (api.confirm && !(await api.confirm('Send to SE-50', `Replace the program map and the foot switch range of the SE-50? It must show ${LOAD}.`, 'Send', true))) return;
  const d = P.fitSystem(api.data); await readSystem(api); // nothing is written to a unit that does not answer
  for (const m of P.systemMessages(d, api.ctx)) await api.send(m);
  await pause(api.g?.demo ? 5 : 300); if (!same(await readSystem(api), d)) throw new Error(`The SE-50 did not take the settings. It has to show ${LOAD}: ${WHERE}.`);
  api.toast?.('The SE-50 has taken the settings', 'good');
}

// ------------------------------------------------------------------ pictures
/** The effects only. How they are connected is not drawn: some run side by side. */
const draw = (d, state) => { const a = P.algorithm(d); return blockChain(a.heads.filter((h) => !/^(Direct|Master|Output|Filter|Delay filter)$/.test(h)).map((label) => ({ label, sub: state && a.switches.some(([h]) => h === label) ? (P.isOn(d, label) ? 'on' : 'off') : undefined })), state ? { perRow: 6, w: 92 } : {}); };
const EQS = ['Equalizer', 'Channel 1', 'Channel 2'];
/** Two shelves and a peak. The manual gives no corner frequency for the shelves: 100 Hz and 10 kHz are for the picture. */
function drawEq(title, { data, set, prev }) {
  const a = P.algorithm(data), key = (l) => { const s = a.settings.find((x) => x.head === title && x.label === l); return s && `a${a.n}_${s.par}`; }; if (!key('Low EQ')) return null;
  const get = (k) => { const p = P.PARAMS.find((x) => x.key === k); return p && { ...paramRange(p), v: readParam(data, p), text: formatParam(p, readParam(data, p)), label: p.label, format: (x) => formatParam(p, x) }; };
  const el = eqGraph({ spec: { range: 12, bands: [{ type: 'lowshelf', freq: 100, gain: key('Low EQ'), label: 'Low' }, { type: 'peak', freq: key('Mid frequency'), q: 1, gain: key('Mid EQ'), label: 'Mid' }, { type: 'highshelf', freq: 10000, gain: key('High EQ'), label: 'High' }] }, get, set, prev: prev?.algorithm === a.n ? prev : undefined });
  if (el) el.algorithm = a.n; return el;
}

// ------------------------------------------------------------------ demo unit
const DEMO = [['Wide Hall', 0], ['Slap Echo', 7], ['Slow Swirl', 10], ['Fifth Up', 11], ['Robot', 15], ['Lead', 20], ['Singer', 21], ['Bright Room', 2], ['Organ Box', 16], ['Electric Pno', 19]];
/** Patches of the demo unit, made here. */
const demoPatch = (i) => { const [n, a] = DEMO[i % DEMO.length]; return setName(P.blank(a), i < DEMO.length ? n : `${n.split(' ')[0]} ${i + 1}`); };
export function simulate({ load = true } = {}) {
  const st = { user: upTo(USERS).map((i) => { const d = demoPatch(i); d[1] = 0; return d; }), temp: demoPatch(0), next: demoPatch(0), system: P.initSystem(), load }, all = (m) => m[5] * 16384 + m[6] * 128 + m[7];
  return {
    state: st,
    handle(raw) {
      const m = Array.from(raw);
      if ((m[0] & 0xf0) === 0xc0) { const v = st.system[m[1]]; st.temp = v < USERS ? Uint8Array.from(st.user[v]) : setName(P.blank(v - USERS), PRESETS[v - USERS]); st.next = Uint8Array.from(st.temp); return []; }
      if (isRequest(m)) {
        const n = m[8] * 16384 + m[9] * 128 + m[10], at = m[5] === 0 ? st.system.slice(all(m), all(m) + n) : m[5] === 3 && m[6] < USERS ? st.user[m[6]].slice(m[7], m[7] + n) : null; // what plays is never sent
        return at?.length ? [U8(P.dt1({ deviceId: m[2] }, m.slice(5, 8), at))] : [];
      }
      const p = parse(m); if (!p) return [];
      if (p.key === 'temp') { p.data.forEach((v, i) => { if (p.at + i < SIZE) st.next[p.at + i] = v; }); if (p.at + p.data.length > P.REFRESH) st.temp = Uint8Array.from(st.next); return []; }
      if (st.load) { const to = p.kind === 'system' ? st.system : st.user[p.slot]; p.data.forEach((v, i) => { if (p.at + i < to.length) to[p.at + i] = v; }); }
      return [];
    },
  };
}

// ------------------------------------------------------------------ files, descriptions
const small = (t) => t[0].toLowerCase() + t.slice(1);
function describe(raw) {
  if (!isOwn(raw)) return null; if (isRequest(raw)) return raw[5] === 3 ? `SE-50 request user patch ${patchLabel(raw[6])}` : raw[5] === 0 ? 'SE-50 request system' : 'SE-50 request';
  const m = parse(raw); if (!m) return 'SE-50 message that is damaged or unknown'; return `SE-50 ${small(m.label)}${m.kind === 'patch' && !m.at && m.data.length === SIZE ? `: ${nameOf(m.data)}` : m.at === P.REFRESH ? ', change the sound' : ''}`;
}
function libraryItems(msgs) {
  const items = new Map(); let run = 0;
  for (const raw of msgs) {
    const m = parse(U8(raw)); if (!m) continue; if (m.key === 'temp' && !m.at) run++; const key = m.key === 'temp' ? `temp${run}` : m.key;
    if (!items.has(key)) items.set(key, { key, label: m.label, object: m.kind, name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw); if (m.kind === 'patch') { const d = patchOf(x.msgs); if (d) x.name = nameOf(d); }
  }
  return [...items.values()];
}
const starts = (m) => m[5] * 16384 + m[6] * 128 + m[7], step = (label, entry, bytes) => ({ label, entry, bytes, accept: (raw) => !!parse(raw) && starts(raw) === starts(bytes({})), seconds: 0.2, timeout: 2500 });

// ------------------------------------------------------------------ objects
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, cols: 3, generator: true, patchKinds: ['effect'], fetchOnOpen: false,
  init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: (d) => nameOf(d), setName, category: () => 'none', toCommon, fromCommon,
  fetch: (api) => open(api, last.get(api.ctx?.loaded) ?? 0),
  nameField: { length: CHARS, get: (d) => nameOf(d), set: setName, label: 'Name', help: 'Letters, digits and signs', send: P.nameMessages },
  note: 'Changes are heard; Store keeps them. The SE-50 never sends the patch that plays: Get from device reads the user patch that you opened last (at first number 1) and plays it.',
  groupInfo: { Algorithm: { note: 'The effects of this algorithm, not how they are connected.', draw: ({ data }) => draw(data, true), wide: true }, ...Object.fromEntries(EQS.map((t) => [t, { draw: (x) => drawEq(t, x) }])), 'MIDI control': { note: 'A MIDI controller moves one setting.' } },
  galleries: [{ key: 'algorithms', page: 'Algorithms', param: 'algorithm', after: 'fx', label: (v, l) => l, note: 'The effects of each algorithm, not how they are connected. Another algorithm starts with its own settings.', draw: ({ value }) => draw(P.blank(value), false) }],
  sendParam: (p, _v, d, ctx) => P.changeMessages(p, d, ctx),
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', memory: false, build: P.playMessages },
  actions: [{ label: 'Init', title: 'Start with Hall 1', run: async (api) => api.setData(P.blank()) }],
  toSyx: (d, ctx) => P.playMessages(d, ctx).flat(), fromSyx: (msgs) => patchOf(msgs),
  slots: {
    label: 'Patches', banks: [[0, 'User 1-100'], [1, 'Presets 101-128']], count: (bank) => (Number(bank) ? PRESETS.length : USERS), slotLabel: (bank, i) => patchLabel(Number(bank) * USERS + i), name: (d) => nameOf(d), writable: (bank) => Number(bank) === 0, scannable: (bank) => Number(bank) === 0,
    names: (bank) => (Number(bank) ? PRESETS : null), recall,
    note: (bank) => (Number(bank) ? 'The unit does not send its presets: they can only be selected.' : `Edit opens a patch here and plays it. Storing needs ${LOAD} on the unit's display.`),
    fetch: (api, bank, i) => { if (Number(bank)) throw new Error('The SE-50 does not send its presets. Select one to hear it.'); return open(api, i); },
    fetchName: async (api, bank, i) => (Number(bank) ? PRESETS[i] : nameOf(await readUser(api, i))),
    store: (_bank, i, ctx, d) => [P.storeMessage(d, ctx, i)],
    storeQuestion: (_bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`0:${i}`); return `Write "${nameOf(d)}" into user patch ${patchLabel(i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}? The SE-50 must show ${LOAD}.`; },
    stored: async (api, _bank, i, d) => { if (same(await readUser(api, i), P.fit(d))) return true; api.toast?.(`Not stored: the SE-50 has to show ${LOAD}. See the Connect page.`, 'warn', 8000); return false; },
  },
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: P.SYSTEM_SIZE, cols: 4, namesFrom: ['patch'], notLive: true,
  init: P.initSystem, params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, fetch: readSystem,
  note: `Changes stay here until Send to SE-50, which needs ${LOAD} on the unit's display.`,
  actions: [{ label: 'Send to SE-50', title: `Replaces the program map and the foot switch range, and reads them back. Needs ${LOAD} on the unit's display`, run: sendSystem }],
  toSyx: (d, ctx) => P.systemMessages(d, ctx).flat(), fromSyx: systemOf,
};

export default {
  fromDocs: true, identity: false, minGap: 20,
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel of this page', where: 'UTILITY until the MIDI settings show, then PARAMETER to CHANNEL', need: 'every message of this editor.', required: true, more: 'It is the SysEx device ID as well: ID 0 here is channel 1. SysEx needs the same channel even with OMNI on.' },
    { name: LOAD, value: 'on the display', where: WHERE, need: 'storing patches, and sending the system.', required: true, more: 'EXIT leaves it.' },
  ],
  coverage: 'Edits all 28 algorithms with their MIDI control, the program map and the foot switch range. Built from the owner\'s manual, not checked on a unit.',
  sysex: { manufacturer: [0x41], model: [P.MODEL], deviceIdDefault: 0 },
  describe, libraryItems, simulate, isOwn, isRequest,
  recognise: (raw) => { const m = parse(raw); return !!m && !(m.key === 'temp' && m.at > 0); },
  fullDump: [step('Program map', 'System', (ctx) => P.SYSTEM_ASKS(ctx)[0]), step('Foot switch range', 'System', (ctx) => P.SYSTEM_ASKS(ctx)[1]), ...upTo(USERS).map((i) => step(`User patch ${patchLabel(i)}`, 'User patches 1-100', (ctx) => P.askUser(ctx, i)))],
  objects: [patch, system],
  requests: [{ label: 'User patch 1', bytes: (ctx) => P.askUser(ctx, 0) }, { label: 'Program map', bytes: (ctx) => P.SYSTEM_ASKS(ctx)[0] }],
};

export const _test = { patch, system, parse, demoPatch, sendSystem, programFor };
