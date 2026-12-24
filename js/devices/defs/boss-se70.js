// Boss SE-70 effects processor: patches, system settings and the program map, from its OS 1.01 (docs/devices/boss-se70.md).
// The patch being played is taken on the unit's play page and on MIDI Bulk Load; memories, settings and the map only on the latter.
// Requests are answered on every page. A preset can only be read after a program change has chosen it (play page).

import { readParam, formatParam, paramRange } from '../../core/model/memmap.js';
import { eqGraph } from '../../core/ui/eqgraph.js';
import { blockChain } from './fx-blocks.js';
import * as P from './boss-se70-params.js';
import { toCommon, fromCommon, summary } from './boss-se70-translate.js';

const { MODEL, SIZE, PLAYED, SYSTEM, MAP, USERS, PRESETS, SETTINGS, UTILITY_SIZE, CHARS, nameOf, setName } = P;
const LOAD = 'MIDI Bulk Load', WHERE = 'UTILITY until MIDI Channel shows, then PARAMETER > to MIDI Bulk Load';
const U8 = (m) => Uint8Array.from(m), range = (n) => Array.from({ length: n }, (_, i) => i), RELOAD = 250;

// ------------------------------------------------------------------ messages
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL && (raw[4] === 0x11 || raw[4] === 0x12);
/** What patch or area n is: {kind: 'patch' | 'system' | 'map', key, label}. */
const place = (n) => (n < USERS ? { kind: 'patch', key: `0:${n}`, slot: n, label: `User patch ${P.patchLabel(n)}` } : n === PLAYED ? { kind: 'patch', key: 'temp', label: 'Patch being played' } : n === SYSTEM ? { kind: 'system', key: 'system', label: 'System settings' } : n === MAP ? { kind: 'map', key: 'map', label: 'Program map' } : null);
/** A data message of the unit's: {n, at (first item), data, place}, or null. */
function own(raw) {
  if (!isOwn(raw) || raw[4] !== 0x12 || raw.length < 11 || raw.at(-1) !== 0xf7) return null;
  const body = Array.from(raw.slice(5, -1)); if (body.reduce((a, x) => a + x, 0) & 127) return null;
  return { n: body[0], at: body[1] * 128 + body[2], data: body.slice(3, -1), place: place(body[0]) };
}
/** The items of one patch or area gathered from messages: the first that is whole, or null. */
function gather(msgs, kind, key = null) {
  const found = new Map();
  for (const raw of msgs) {
    const p = own(U8(raw)); if (p?.place?.kind !== kind || (key && p.place.key !== key)) continue;
    if (!found.has(p.place.key)) found.set(p.place.key, []); const x = found.get(p.place.key); p.data.forEach((v, i) => { x[p.at + i] = v; });
    const need = kind === 'patch' ? (x[0] < P.ALGOS.length ? P.itemsOf(x[0]).length : Infinity) : kind === 'system' ? SETTINGS : 256;
    if (range(Math.min(need, 1000)).every((i) => x[i] !== undefined)) return x.slice(0, need);
  }
  return null;
}
const patchOf = (msgs, key) => { const x = gather(msgs, 'patch', key); return x && P.take(new Uint8Array(SIZE), 0, x); };
const settingsOf = (msgs) => gather(msgs, 'system'), mapOf = (msgs) => { const x = gather(msgs, 'map'); return x && range(128).map((i) => ((x[2 * i] & 1) << 7) | x[2 * i + 1]); };
function utilityOf(msgs) { const s = settingsOf(msgs), m = mapOf(msgs); return s && m ? U8([...s, ...m]) : null; }

/** The unit loads the whole effect again after each change of the patch being played (measured with its OS). */
const gapAfter = (b) => { const p = b[0] === 0xf0 ? own(b) : null; return p?.n === PLAYED && p.data.at(-1) === 0 && p.at + p.data.length > 40 ? RELOAD : 0; };

async function fetchWhole(api, n, whole, what) {
  const got = [], key = place(n).key;
  try { await api.g.client.request(U8(P.ask(api.ctx, n)), { collect: (m, r) => { const raw = r ?? m.raw; if (own(raw)?.place?.key !== key) return false; got.push(raw); return true; }, complete: () => !!whole(got), quiet: 600, resolveOnQuiet: true, timeout: 2500 }); } catch (err) {
    if (!got.length && /time|answer|respon|reply/i.test(err?.message ?? '')) throw new Error('No answer: check that MIDI Out/Thru of the SE-70 is on MIDI Out, and its MIDI channel (see the Connect page).'); throw err;
  }
  const d = whole(got); if (!d) throw new Error(`The SE-70 sent ${what} incompletely. Read again.`); return d;
}
const fetchPatch = (api, n) => fetchWhole(api, n, (m) => patchOf(m, place(n).key), 'the patch');
const fetchUtility = async (api) => U8([...(await fetchWhole(api, SYSTEM, settingsOf, 'its settings')), ...(await fetchWhole(api, MAP, mapOf, 'its program map'))]);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), samePatch = (a, b) => same(P.patchData(a), P.patchData(b));
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const play = async (api, d) => { for (const m of P.playMessages(d, api.ctx)) await api.g.client.send(U8(m)); };

// ------------------------------------------------------------------ slots
/** Presets by program change: the program that the unit's map leads to preset i. */
async function presetProgram(api, i) { const m = await fetchWhole(api, MAP, mapOf, 'its program map'); return m.indexOf(USERS + i); }
const choose = async (api, program) => { await api.g.client.send(U8([0xc0 | ((api.ctx?.channel ?? 0) & 15), program])); await pause(api.g.demo ? 5 : 500); };
/** Choose a preset on the unit. Each of the 45 has an algorithm of its own, which tells whether the unit has followed. */
async function choosePreset(api, i) {
  const at = await presetProgram(api, i); if (at < 0) throw new Error(`No program change leads to preset ${P.patchLabel(USERS + i)}: turn the NUMBER knob of the SE-70 to it and press Read, or give it a program change on the System page.`);
  const refuse = () => { throw new Error('The SE-70 did not follow the program change: it does so on its play page only (press EXIT), and on its own MIDI channel or with Omni on.'); };
  if ((await fetchPatch(api, PLAYED))[0] === i) { const m = await fetchWhole(api, MAP, mapOf, 'its program map'), other = m.findIndex((v) => v >= USERS && v !== USERS + i); if (other >= 0) { await choose(api, other); if ((await fetchPatch(api, PLAYED))[0] === i) refuse(); } }
  await choose(api, at); const d = await fetchPatch(api, PLAYED); if (d[0] !== i) refuse(); return d;
}
async function openSlot(api, bank, i) { if (bank) return choosePreset(api, i); const d = await fetchPatch(api, i); await play(api, P.fit(d)); return d; }
const warn = (api) => { api.toast?.(`Not stored: the SE-70 has to show ${LOAD}. See the Connect page.`, 'warn', 8000); return false; };
async function sendUtility(api) {
  if (api.confirm && !(await api.confirm('Send to SE-70', `Replace the system settings and the program map of the SE-70? It must show ${LOAD}.`, 'Send', true))) return;
  const d = P.fitUtility(api.data); await fetchUtility(api); // nothing is written to a unit that does not answer
  for (const m of [P.settingsMessage(d, api.ctx), ...P.mapMessages(d, api.ctx)]) await api.g.client.send(U8(m));
  await pause(api.g.demo ? 5 : 200); if (!same(await fetchUtility(api), d)) throw new Error(`The SE-70 did not take the settings. It has to show ${LOAD}: ${WHERE}.`);
  api.toast?.(`The SE-70 has taken the settings and the program map. EXIT leaves ${LOAD}`, 'good');
}

// ------------------------------------------------------------------ pictures
const SIDE = { 'EQ(L)': 'left', 'EQ(R)': 'right' };
const WHERE_IS = { Ch1: 'channel 1', Ch2: 'channel 2', '+': 'side by side' };
const draw = (d, state) => blockChain(P.algorithm(d).effects.map((e) => ({ label: e.name, sub: [WHERE_IS[e.where] ?? SIDE[e.name], state && (P.isOn(e, d) ? 'on' : 'off')].filter(Boolean).join(', ') || undefined })), state ? { perRow: 5, w: 92 } : {});
const EQ = P.ALGOS.map((a) => [...new Set(a.settings.map((s) => s.head))].filter((h) => a.settings.some((s) => s.head === h && s.label === 'Lo-Mid EQ' && !s.when)));
/** The curve of an equalizer with two shelves and two peaks. */
function drawEq(title, { data, set, prev }) {
  const a = P.algorithm(data); if (!EQ[a.n].includes(title)) return null;
  const k = (l) => { const s = a.settings.find((x) => x.head === title && x.label === l); return s && `a${a.n}_${s.at}`; }, get = (key) => { const p = P.PARAMS.find((x) => x.key === key); return p && { ...paramRange(p), v: readParam(data, p), text: formatParam(p, readParam(data, p)), label: p.label, format: (x) => formatParam(p, x) }; };
  const spec = { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k('Low EQ'), label: 'Low' }, ...['Lo-Mid', 'Hi-Mid'].filter((n) => k(`${n} EQ`)).map((n) => ({ type: 'peak', freq: k(`${n} f`), q: k(`${n} Q`), gain: k(`${n} EQ`), label: n })), { type: 'highshelf', freq: 10000, gain: k('High EQ'), label: 'High' }].filter((b) => b.gain) };
  const el = eqGraph({ spec, get, set, prev: prev?.algorithm === a.n ? prev : undefined }); if (el) el.algorithm = a.n; return el;
}

// ------------------------------------------------------------------ demo unit: takes and refuses as the OS does
const DEMO = [['Init', 0], ['Warm Hall', 0], ['Slap Echo', 7], ['Slow Swirl', 12], ['Fifth Up', 16], ['Robot', 20], ['Blues Lead', 25], ['Round Bass', 29], ['Singer', 30], ['Bright Room', 1]];
/** Patches of the demo unit, made here. */
const demoPatch = (i) => { const [n, a] = DEMO[i % DEMO.length], d = P.blank(a); return setName(d, i < DEMO.length ? n : `${n.slice(0, 8)} ${i + 1}`.slice(0, CHARS)); };
const demoPreset = (i) => setName(P.blank(i), PRESETS[i]);
export function simulate({ bulkLoad = true } = {}) {
  const st = { user: range(USERS).map(demoPatch), temp: demoPatch(0), next: demoPatch(0), utility: P.initUtility(), bulkLoad }, ctx = { deviceId: 0 };
  return {
    state: st,
    handle(raw) {
      // the demo unit takes program changes on every page, so that all of the editor can be seen
      if ((raw[0] & 0xf0) === 0xc0) { const v = Math.min(144, st.utility[SETTINGS + raw[1]]); st.temp = v < USERS ? Uint8Array.from(st.user[v]) : demoPreset(v - USERS); st.next = Uint8Array.from(st.temp); return []; }
      if (!isOwn(raw) || (raw[2] !== 0 && raw[2] !== 0x7f)) return [];
      if (raw[4] === 0x11) { const at = place(raw[5]); if (!at) return []; if (at.kind === 'system') return [U8(P.settingsMessage(st.utility, ctx))]; if (at.kind === 'map') return P.mapMessages(st.utility, ctx).map(U8); return at.key === 'temp' ? P.playMessages(st.temp, ctx).map(U8) : [U8(P.patchMessage(st.user[at.slot], ctx, at.slot))]; }
      const p = own(raw); if (!p?.place) return [];
      if (p.place.key === 'temp') { P.take(st.next, p.at, p.data); if (p.at + p.data.length > P.itemsOf(st.next[0]).length) st.temp = Uint8Array.from(st.next); return []; }
      if (!st.bulkLoad) return [];
      if (p.place.kind === 'patch') P.take(st.user[p.place.slot], p.at, p.data);
      else if (p.place.kind === 'system') p.data.forEach((v, i) => { if (p.at + i < SETTINGS) st.utility[p.at + i] = v; });
      else p.data.forEach((v, i) => { const k = p.at + i; if (k & 1) st.utility[SETTINGS + (k >> 1)] = Math.min(144, ((p.data[i - 1] ?? 0) << 7) | v); });
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump, descriptions
const wait = { seconds: 0.2, timeout: 2500, quiet: 600 };
const step = (n, label, entry, whole) => ({ label, entry, bytes: (ctx) => P.ask(ctx, n), accept: (raw) => own(raw)?.n === n, expect: (got) => !!whole(got), ...wait });
const FULL = [step(SYSTEM, 'System settings', 'System settings', settingsOf), step(MAP, 'Program map', 'System settings', mapOf), ...range(USERS).map((i) => step(i, `User patch ${P.patchLabel(i)}`, 'User patches 1-100', (got) => patchOf(got, `0:${i}`)))];
const small = (t) => t[0].toLowerCase() + t.slice(1);
function describe(raw) {
  if (!isOwn(raw)) return null; const p = own(raw);
  if (p) return p.place ? `SE-70 ${small(p.place.label)}, ${p.data.length} values${p.at ? ` from ${p.at}` : ''}` : `SE-70 data for ${p.n}`;
  return raw[4] === 0x11 ? `SE-70 request ${small(place(raw[5])?.label ?? 'for data')}` : 'SE-70 message with a wrong checksum';
}
function libraryItems(msgs) {
  const items = new Map(); let run = 0;
  for (const raw of msgs) {
    const p = own(U8(raw)); if (!p?.place) continue; const { kind, label } = p.place, temp = p.place.key === 'temp'; if (temp && p.at === 0) run++;
    const key = temp ? `temp${run}` : kind === 'patch' ? p.place.key : 'utility';
    if (!items.has(key)) items.set(key, { key, label: kind === 'patch' ? label : 'System settings', object: kind === 'patch' ? 'patch' : 'utility', name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw); if (kind === 'patch') { const d = patchOf(x.msgs); if (d) x.name = nameOf(d); }
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ objects
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'],
  init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: (d) => nameOf(d), setName, category: () => 'none', toCommon, fromCommon,
  fetch: (api) => fetchPatch(api, PLAYED),
  nameField: { length: CHARS, get: (d) => nameOf(d), set: setName, chars: P.CHARSET, label: 'Name', help: 'Letters, digits, signs and arrows', send: (d, ctx) => P.change(ctx, d, range(CHARS).map((i) => P.NAME + i)) },
  note: 'Heard as you change it, with a short gap: the unit loads the effect again each time. Store keeps it.',
  groupInfo: {
    Algorithm: { note: 'The effects in the order of the signal.', draw: ({ data }) => draw(data, true), wide: true },
    ...Object.fromEntries([...new Set(EQ.flat())].map((t) => [t, { draw: (x) => drawEq(t, x) }])),
    ...Object.fromEntries(range(P.ASSIGNS).map((n) => [`Assign ${n + 1}`, { note: 'A pedal, foot switch or MIDI controller moves one setting between Min and Max.' }])),
  },
  galleries: [{ key: 'algorithms', page: 'Algorithms', param: 'algorithm', after: 'patch', label: (v, l) => l, note: 'Another algorithm starts with its own settings.', draw: ({ value }) => draw(P.blank(value), false) }],
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: P.playMessages },
  toSyx: (d, ctx) => P.playMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = patchOf(msgs); return d && P.fit(d); },
  slots: {
    label: 'Patches', banks: [[0, 'User 1-100'], [1, 'Presets 101-145']], count: (bank) => (bank ? PRESETS.length : USERS), slotLabel: (bank, i) => P.patchLabel(bank * USERS + i), name: (d) => nameOf(d), writable: (bank) => bank === 0,
    names: (bank) => (bank ? PRESETS : null),
    note: (bank) => (bank ? 'Edit selects a preset on the unit and reads it: the unit must show its play page. The factory program map reaches 101-128.' : `Edit opens a patch here and plays it. Storing needs ${LOAD} on the unit's display.`),
    fetch: openSlot, play: async (api, bank, i) => { await openSlot(api, bank, i); },
    fetchName: async (api, bank, i) => (bank ? PRESETS[i] : nameOf(await fetchPatch(api, i))),
    store: (bank, i, ctx, d) => [P.patchMessage(P.fit(d), ctx, i)],
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into user patch ${P.patchLabel(i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}? The SE-70 must show ${LOAD}.`; },
    stored: async (api, bank, i, d) => samePatch(await fetchPatch(api, i), P.fit(d)) || warn(api),
  },
};
const utility = {
  key: 'utility', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: UTILITY_SIZE, autoLoad: true, cols: 4, namesFrom: ['patch'], notLive: true,
  init: P.initUtility, params: P.UTILITY_PARAMS, sections: P.UTILITY_SECTIONS, fetch: fetchUtility,
  note: `Changes stay here until Send to SE-70, which needs ${LOAD} on the unit's display.`,
  groupInfo: { System: { note: 'MIDI channel, omni mode and MIDI Out/Thru are set on the unit only.' } },
  actions: [{ label: 'Send to SE-70', title: `Replaces the settings and the program map, and reads them back. Needs ${LOAD} on the unit's display`, run: sendUtility }],
  toSyx: (d, ctx) => [P.settingsMessage(d, ctx), ...P.mapMessages(d, ctx)].flat(), fromSyx: (msgs) => { const d = utilityOf(msgs); return d && P.fitUtility(d); },
};

export default {
  identity: false,
  minGap: 5, gapAfter,
  unitSetup: [
    { name: LOAD, value: 'on the display', where: WHERE, need: 'storing patches, and sending the settings and the program map.', required: true, more: 'Changes are heard there too. Presets need the play page: EXIT leaves MIDI Bulk Load.' },
    { name: 'MIDI Out/Thru', value: 'MIDI Out', where: 'UTILITY until MIDI Channel shows, then PARAMETER > to the last page', need: 'reading from the unit.', required: true, more: 'MIDI Out from the factory.' },
    { name: 'MIDI Channel', value: '1', where: 'UTILITY until MIDI Channel shows', need: 'every message of this editor.', required: true, more: 'It is the SysEx device ID as well: device ID 0 on this page is channel 1. For another channel, set one less here.' },
  ],
  coverage: 'Edits every setting a patch stores (all 45 algorithms, the four assigns), the system settings and the program map. Reads the presets that a program change leads to. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: [MODEL], deviceIdDefault: 0 },
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe, libraryItems, simulate, isOwn,
  recognise: (raw) => { const p = own(raw); return !!p?.place && !(p.place.key === 'temp' && p.at > 0); },
  isRequest: (raw) => isOwn(raw) && raw[4] === 0x11,
  fullDump: FULL,
  objects: [patch, utility],
  requests: [{ label: 'Patch being played', bytes: (ctx) => P.ask(ctx, PLAYED) }, { label: 'System settings', bytes: (ctx) => P.ask(ctx, SYSTEM) }, { label: 'Program map', bytes: (ctx) => P.ask(ctx, MAP) }],
};

export const _test = { patch, utility, own, gather, patchOf, utilityOf, fetchPatch, fetchUtility, sendUtility, openSlot, choosePreset, gapAfter, demoPatch, summary };
