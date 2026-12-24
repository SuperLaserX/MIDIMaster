// Boss GX-700 guitar effects processor: patches, system settings and the program map, from its OS 1.10 (docs/devices/boss-gx700.md).
// Changes are heard at once and at any time; user patches and system settings are taken only while the unit shows MIDI BULK LOAD.

import { rq1, dt1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { blockChain } from './fx-blocks.js';
import * as P from './boss-gx700-params.js';
import { toCommon, fromCommon, nameOf, setName, summary } from './boss-gx700-translate.js';

const { MODEL, SIZE, BLOCKS, TEMP, SYS } = P;
const USERS = 100, SPAN = 14 * 128, LOAD = 'MIDI BULK LOAD';
/** Address of patch i of bank 0 (user) or 1 (preset). */
const memory = (bank, i) => bank * 2 ** 21 + i * 2 ** 14;
const U8 = (m) => Uint8Array.from(m), dev = (ctx) => ctx?.deviceId ?? 0;

// ------------------------------------------------------------------ messages
const patchMessages = (d, ctx, at) => BLOCKS.map((b) => dt1(MODEL, dev(ctx), intToAddr(at + b.index * 128), Array.from(d.slice(b.offset, b.offset + b.size))));
const DONE = [4, 0x7f, 0x7f, 0x7f];
/** The patch being played, all of it: the blocks, then the message that makes the unit take them. */
export const playMessages = (d, ctx) => [...patchMessages(d, ctx, TEMP), dt1(MODEL, dev(ctx), DONE, [0])];
// the program map goes in whole messages of 128 bytes: the unit takes no shorter one
const systemMessages = (d, ctx) => [dt1(MODEL, dev(ctx), intToAddr(SYS), Array.from(d.slice(0, P.SYSTEM))), ...[0, 1].map((i) => dt1(MODEL, dev(ctx), intToAddr(SYS + 128 * (i + 1)), Array.from(d.slice(P.SYSTEM + 128 * i, P.SYSTEM + 128 * (i + 1)))))];
const SYS_PARTS = [[SYS, 0, P.SYSTEM], [SYS + 128, P.SYSTEM, 128], [SYS + 256, P.SYSTEM + 128, 128]];

/** What a DT1 is for: {kind: 'patch' | 'live' | 'system' | 'done', key, offset, label}; null when nothing of the unit's. */
function place(p) {
  const a = addrToInt(p.addr), top = a >> 21, block = (a >> 7) & 127, at = a & 127;
  if (p.addr.every((b, i) => b === DONE[i])) return { kind: 'done', key: 'temp' };
  if (top === 2) { const s = SYS_PARTS.find(([x, , n]) => a >= x && a < x + n); return s ? { kind: 'system', key: 'system', offset: s[1] + a - s[0], label: 'System settings' } : null; }
  if (block >= 14 || at >= BLOCKS[block].size || ![0, 1, 4, 8].includes(top)) return null;
  const n = (a >> 14) & 127, offset = BLOCKS[block].offset + at;
  if (top === 8) return { kind: 'live', key: 'live', offset, label: 'Changes' };
  if (top === 4) return { kind: 'patch', key: 'temp', offset, label: 'Patch being played' };
  return n < USERS ? { kind: 'patch', key: `${top}:${n}`, offset, label: `${top ? 'Preset' : 'User patch'} ${top * USERS + n + 1}` } : null;
}
const own = (raw) => { const p = parseDt1(raw, MODEL); return p?.ok ? { ...p, at: place(p) } : null; };
/** The data of the first whole object of a kind in messages. */
function gather(msgs, kind, size) {
  const found = new Map();
  for (const raw of msgs) {
    const p = own(U8(raw)); if (p?.at?.kind !== kind) continue;
    if (!found.has(p.at.key)) found.set(p.at.key, { d: new Uint8Array(size), have: new Set() });
    const x = found.get(p.at.key); p.data.forEach((b, i) => { if (p.at.offset + i < size) { x.d[p.at.offset + i] = b; x.have.add(p.at.offset + i); } });
    if (x.have.size === size) return x.d;
  }
  return null;
}
async function fetchPatch(api, at) {
  const c = api.g.client, id = dev(api.ctx), got = [];
  await c.request(U8(rq1(MODEL, id, intToAddr(at), SPAN)), {
    collect: (m, r) => { const raw = r ?? m.raw, p = own(raw); if (p?.at?.kind !== 'patch' || Math.floor(addrToInt(p.addr) / 2 ** 14) !== Math.floor(at / 2 ** 14)) return false; got.push(raw); return true; },
    complete: () => !!gather(got, 'patch', SIZE), quiet: 600, resolveOnQuiet: true, timeout: 2500,
  });
  const d = gather(got, 'patch', SIZE);
  if (!d) throw new Error('The GX-700 sent an incomplete patch. Read it again.');
  return d;
}
async function fetchSystem(api) {
  const got = [], whole = () => gather(got, 'system', P.SYSTEM_SIZE);
  await api.g.client.request(U8(rq1(MODEL, dev(api.ctx), intToAddr(SYS), 384)), { collect: (m, r) => { const raw = r ?? m.raw; if (own(raw)?.at?.kind !== 'system') return false; got.push(raw); return true; }, complete: () => !!whole(), quiet: 600, resolveOnQuiet: true, timeout: 2500 });
  if (!whole()) throw new Error('The GX-700 sent incomplete system settings. Read them again.');
  return whole();
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
let told = 0; // when the last refusal was shown
const refused = () => new Error(`Not stored: the GX-700 has to show ${LOAD}. See the Connect page.`);
async function sendSystem(api) {
  if (api.confirm && !(await api.confirm('Send to GX-700', `Replace all system settings and the 128 program changes of the GX-700? It must show ${LOAD}.`, 'Send', true))) return;
  const d = Uint8Array.from(api.data);
  await fetchSystem(api); // nothing is written to a unit that does not answer
  for (const m of systemMessages(d, api.ctx)) await api.g.client.send(U8(m));
  if (!same(await fetchSystem(api), d)) throw refused();
  api.toast?.('The GX-700 has taken the system settings', 'good');
}

// ------------------------------------------------------------------ the chain as a picture
const kindText = (d, e) => { if (!P.isOn(d, e)) return 'off'; const p = e.kind && P.PARAMS.find((x) => x.key === e.kind); return p ? p.options.find(([v]) => v === d[p.offset])?.[1] ?? 'on' : 'on'; };
const drawChain = ({ data }) => blockChain(P.chainOf(data).map((n) => P.EFFECTS[n - 1]).map((e) => ({ label: e.name, sub: kindText(data, e) })), { perRow: 5, w: 92 });

const nameField = {
  length: P.CHARS, get: nameOf, set: setName, chars: [...Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)), ...Object.values(P.SYMBOLS)].join(''), label: 'Name',
  help: 'Letters, digits and signs. Marks such as ␖ stand for symbols of the GX-700\'s own display', send: (d, ctx) => P.change(ctx, d, P.NAME, P.CHARS),
};
const DEMO = ['INIT', 'CLEAN CHORUS', 'LEAD', 'CRUNCH', 'WIDE DELAY', 'PHASER', 'HARMONY'];
/** Patches of the demo unit, made here. */
function demoPatch(i) {
  const d = P.blank(), on = (...names) => P.EFFECTS.filter((e) => names.includes(e.name)).forEach((e) => { d[BLOCKS[e.block].offset] = 1; }), put = (key, v) => { d[P.PARAMS.find((p) => p.key === key).offset] = v; }, k = i % DEMO.length;
  setName(d, `${DEMO[k]}${i < DEMO.length ? '' : ` ${i + 1}`}`);
  if (k === 1) { on('COMP', 'CHORUS', 'REVERB'); } else if (k === 2) { on('OD/DIST', 'PREAMP', 'SP.SIM', 'DELAY', 'REVERB'); put('dist_1', 1); put('pre_1', 7); } else if (k === 3) { on('PREAMP', 'SP.SIM', 'NS'); put('pre_1', 4); } else if (k === 4) on('DELAY', 'REVERB'); else if (k === 5) { on('MOD', 'PREAMP'); put('mod_1', 1); } else if (k === 6) { on('MOD', 'OD/DIST'); put('mod_1', 3); }
  return d;
}

// ------------------------------------------------------------------ demo unit: takes and refuses as the OS does
export function simulate({ bulkLoad = true } = {}) {
  const st = { user: Array.from({ length: USERS }, (_, i) => demoPatch(i)), preset: Array.from({ length: USERS }, (_, i) => demoPatch(i)), temp: demoPatch(0), next: demoPatch(0), system: P.initSystem(), bulkLoad };
  const held = (key) => (key === 'temp' ? st.temp : st[key[0] === '1' ? 'preset' : 'user'][Number(key.slice(2))]);
  return {
    state: st,
    handle(raw) {
      if ((raw[0] & 0xf0) === 0xc0) { if (st.bulkLoad) return []; const at = P.SYSTEM + 2 * raw[1], n = st.system[at] * 16 + st.system[at + 1] - 1; st.temp = Uint8Array.from(held(`${n < USERS ? 0 : 1}:${n % USERS}`)); return []; }
      if (raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[3] !== MODEL[0] || (raw[2] !== 0 && raw[2] !== 0x7f)) return [];
      if (raw[4] === 0x11) {
        const a = addrToInt(Array.from(raw.slice(5, 9))), top = a >> 21, n = (a >> 14) & 127, block = (a >> 7) & 127, ctx = { deviceId: 0 };
        if (top === 2) return systemMessages(st.system, ctx).map(U8);
        const key = top === 4 ? 'temp' : top < 2 && n < USERS ? `${top}:${n}` : null; if (!key) return [];
        const size = addrToInt(Array.from(raw.slice(9, 13))), out = patchMessages(held(key), ctx, a - (a % 2 ** 14)).slice(block, Math.max(block + 1, Math.ceil((a % 2 ** 14 + size) / 128)));
        return [...out, ...(top === 4 ? [dt1(MODEL, 0, DONE, [0])] : [])].map(U8);
      }
      const p = own(raw); if (!p?.at) return [];
      const { kind, key, offset } = p.at, into = (d) => p.data.forEach((b, i) => { if (offset + i < d.length) d[offset + i] = b; });
      if (kind === 'done') st.temp = P.fit(st.next);
      else if (kind === 'live') { into(st.temp); st.temp = P.fit(st.temp); st.next = Uint8Array.from(st.temp); }
      else if (key === 'temp') into(st.next);
      else if (st.bulkLoad && kind === 'system') into(st.system);
      else if (st.bulkLoad && key[0] === '0') into(st.user[Number(key.slice(2))]);
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump, descriptions
const complete = (kind, size) => (got) => !!gather(got, kind, size);
const patchStep = (bank, i) => ({ label: `${bank ? 'Preset' : 'User patch'} ${bank * USERS + i + 1}`, entry: bank ? 'Presets 101-200' : 'User patches 1-100', bytes: (ctx) => rq1(MODEL, dev(ctx), intToAddr(memory(bank, i)), SPAN), accept: (raw) => own(raw)?.at?.key === `${bank}:${i}`, expect: complete('patch', SIZE), seconds: 0.2, timeout: 2500, quiet: 600 });
const systemStep = { label: 'System settings', entry: 'System settings', bytes: (ctx) => rq1(MODEL, dev(ctx), intToAddr(SYS), 384), accept: (raw) => own(raw)?.at?.kind === 'system', expect: complete('system', P.SYSTEM_SIZE), seconds: 0.2, timeout: 2500, quiet: 600 };
const FULL = [systemStep, ...[0, 1].flatMap((bank) => Array.from({ length: USERS }, (_, i) => patchStep(bank, i)))];
function describe(raw) {
  const p = own(raw);
  if (p) return p.at ? (p.at.kind === 'done' ? 'GX-700: take the patch sent' : `GX-700 ${p.at.label.toLowerCase()}, ${p.data.length} bytes`) : `GX-700 data at ${p.addr.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
  return raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11 ? `GX-700 request ${place({ addr: Array.from(raw.slice(5, 9)) })?.label?.toLowerCase() ?? ''}`.trimEnd() : null;
}
function libraryItems(msgs) {
  const items = new Map();
  for (const raw of msgs) {
    const p = own(U8(raw)); if (!p) continue;
    const key = p.at?.key ?? 'other', kind = p.at?.kind;
    if (!items.has(key)) items.set(key, { key, label: p.at?.label ?? 'Other messages', object: kind === 'patch' ? 'patch' : kind === 'system' ? 'system' : null, name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw);
    if (kind === 'patch' && p.at.offset === 0 && p.data.length >= P.NAME + P.CHARS) x.name = nameOf(p.data);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ objects
const slotName = (bank, i) => String(bank * USERS + i + 1);
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'],
  init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: nameOf, setName, nameField, category: () => 'none', toCommon, fromCommon,
  fetch: (api) => fetchPatch(api, TEMP),
  note: 'Changes are heard at once. Store keeps them: they are lost when another patch is selected.',
  groupInfo: {
    Chain: { note: 'The guitar goes through the effects in this order.', draw: drawChain, wide: true },
    '3BAND EQ': { eq: { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: 'eq_1', label: 'Low' }, { type: 'peak', freq: 'eq_2', q: 'eq_4', gain: 'eq_3', label: 'Mid' }, { type: 'highshelf', freq: 10000, gain: 'eq_5', label: 'High' }] } },
    ...Object.fromEntries([1, 2, 3].map((v) => [`User scale, voice ${v}`, { note: 'For each note played, the note this voice plays (and how many semitones away).' }])),
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [`Assign ${n}`, { note: 'A pedal, switch or MIDI controller moves one setting between Min and Max.' }])),
  },
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: playMessages },
  toSyx: (d, ctx) => playMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'patch', SIZE); return d && P.fit(d); },
  slots: {
    label: 'Patches', banks: [[0, 'User 1-100'], [1, 'Presets 101-200']], count: () => USERS, slotLabel: slotName, name: nameOf, writable: (bank) => bank === 0,
    note: (bank) => (bank ? 'Edit opens a preset here and plays it.' : `Edit opens a patch here and plays it. Store needs ${LOAD} on the unit's display.`),
    fetch: async (api, bank, i) => { const d = await fetchPatch(api, memory(bank, i)); for (const m of playMessages(d, api.ctx)) await api.g.client.send(U8(m)); return d; },
    play: async (api, bank, i) => { const d = await fetchPatch(api, memory(bank, i)); for (const m of playMessages(d, api.ctx)) await api.g.client.send(U8(m)); },
    fetchName: async (api, bank, i) => nameOf(await readBlock(api.g.client, MODEL, dev(api.ctx), intToAddr(memory(bank, i)), BLOCKS[0].size)),
    store: (bank, i, ctx, d) => patchMessages(d, ctx, memory(bank, i)),
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into user patch ${slotName(bank, i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}? The GX-700 must show ${LOAD}: TUNER/UTILITY, then PARAMETER > until it appears.`; },
    stored: async (api, bank, i, d) => { if (same(await fetchPatch(api, memory(bank, i)), Uint8Array.from(d))) return true; if (Date.now() - told > 5000) { told = Date.now(); api.toast?.(refused().message, 'warn', 8000); } return false; },
  },
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: P.SYSTEM_SIZE, autoLoad: true, cols: 4, namesFrom: ['patch'], notLive: true,
  init: P.initSystem, params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, fetch: fetchSystem,
  note: `Changes stay here until Send to GX-700, with ${LOAD} on the unit's display.`,
  actions: [{ label: 'Send to GX-700', title: 'Replaces the settings and the program map, and reads them back', run: sendSystem }],
  toSyx: (d, ctx) => systemMessages(d, ctx).flat(), fromSyx: (msgs) => gather(msgs, 'system', P.SYSTEM_SIZE),
};

export default {
  keyboard: false, // it ignores note messages (OS 1.10)
  identity: false,
  unitSetup: [
    { name: 'MIDI DEVICE ID', value: '1', where: 'TUNER/UTILITY, then PARAMETER > to MIDI DEVICE ID', need: 'every message of this editor.', required: true, more: '1 from the factory: SysEx device ID 0 on this page. For another number, set one less here.' },
    { name: LOAD, value: 'on the display', where: `TUNER/UTILITY, then PARAMETER > to ${LOAD}`, need: 'storing patches and sending the system settings.', more: 'The GX-700 writes to its memories only while it shows this page. Everything else works on every page. PLAY leaves it.' },
  ],
  coverage: 'Edits every setting the GX-700 (OS 1.10) stores: the thirteen effects with their order, the four control assigns, the system settings and the program map. Reads the presets. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 },
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe, libraryItems, simulate,
  recognise: (raw) => { const k = own(raw)?.at?.kind; return !!k && k !== 'live' && k !== 'done'; },
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && (raw[4] === 0x11 || raw[4] === 0x12),
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11,
  fullDump: FULL,
  objects: [patch, system],
  requests: [{ label: 'Patch being played', bytes: (ctx) => rq1(MODEL, dev(ctx), intToAddr(TEMP), SPAN) }, { label: 'System settings', bytes: systemStep.bytes }],
};

export const _test = { patch, system, patchMessages, systemMessages, gather, own, memory, fetchPatch, fetchSystem, sendSystem, demoPatch, summary, BLOCKS };
