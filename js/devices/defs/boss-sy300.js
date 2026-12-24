// Boss SY-300 guitar synthesizer: patches, system settings and the play state, from its OS 1.03 (docs/devices/boss-sy300.md).
// Three oscillators driven by the guitar signal, four effects, a chain, and controls assigned to any of 991 parameters.

import { rq1, dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import * as P from './boss-sy300-params.js';
import * as D from './boss-sy300-data.js';
import { toCommon, fromCommon, nameOf, setName } from './boss-sy300-translate.js';

const { MODEL, PATCH, SYSTEM, PLAY, TEMP } = P;
const PATCH_SPAN = PATCH.parts.at(-1).address + 226 - TEMP; // one request for a whole patch
const USER = 99, PRESETS = 70;
const CHUNK = 240; // the unit takes and sends at most 242 data bytes per message

async function fetchParts(api, L, move = 0) {
  const out = new Uint8Array(L.size);
  for (const b of L.parts) out.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(b.address + move), b.size), b.offset);
  return out;
}
const writeParts = (L, data, dev, move = 0) => L.parts.flatMap((b) => dt1Chunks(MODEL, dev, intToAddr(b.address + move), Array.from(data.slice(b.offset, b.offset + b.size)), CHUNK));
/** Puts a DT1 into an object's data; false when it holds none of it. */
function put(L, p, d, move = 0) {
  const a = addrToInt(p.addr) - move;
  let hit = false;
  for (const b of L.parts) for (let i = 0; i < p.data.length; i++) { const k = a + i - b.address; if (k >= 0 && k < b.size) { d[b.offset + k] = p.data[i]; hit = true; } }
  return hit;
}
const receiver = (L) => (raw, data) => { const p = parseDt1(raw, MODEL), d = Uint8Array.from(data); return p?.ok && put(L, p, d) ? d : null; };

/** What an address holds: {key, object, label, move}. */
function place(a) {
  const top = a >> 21;
  if (top === 0x10) return { key: 'system', object: 'system', label: 'System', move: 0 };
  if (top < 0x20 || top > 0x23) return null;
  const n = Math.floor((a - TEMP) / (P.userPatch(0) - TEMP));
  if (n > USER) return null;
  return { key: `p${n}`, object: 'patch', label: n ? `User patch U${String(n).padStart(2, '0')}` : 'Temporary patch', move: n ? P.userPatch(n - 1) - TEMP : 0, slot: n };
}
function fromSyx(L, params, object) {
  return (msgs) => {
    const d = P.defaults(L, params);
    let key = null;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), w = p?.ok ? place(addrToInt(p.addr)) : null;
      if (w?.object === object && (key === null || key === w.key) && put(L, p, d, w.move)) key = w.key;
    }
    return key === null ? null : d;
  };
}
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : 0, w = (p?.ok && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const item = items.get(w.key);
    item.msgs.push(m);
    if (w.object === 'patch' && a === TEMP + w.move && p.data.length >= 16) item.name = nameOf(Uint8Array.from(p.data));
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ choosing patches
const setup = (dev, n) => dt1(MODEL, dev, [0, 0, 0, 0], [n >> 4, n & 15]);
const numberOf = (bank, i) => (bank ? USER + i : i);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** Selects a patch and waits until the unit says it is playing it. */
async function select(api, bank, i) {
  const n = numberOf(bank, i), dev = api.ctx.deviceId;
  await api.g.client.send(Uint8Array.from(setup(dev, n)));
  for (let k = 0; k < 10; k++) {
    const d = await readBlock(api.g.client, MODEL, dev, [0, 0, 0, 0], 2);
    if (d[0] * 16 + d[1] === n) return;
    await wait(50);
  }
  throw new Error(`The SY-300 did not select ${P.PATCH_NUMBERS[n]}`);
}

// ------------------------------------------------------------------ following the panel
const FOLLOW = [0x7f, 0, 0, 1];
const following = (g) => !!g?.ctx?.sy300Follow;
const follow = (on) => async (api) => {
  await api.g.client.send(Uint8Array.from(dt1(MODEL, api.ctx.deviceId, FOLLOW, [on ? 1 : 0])));
  api.g.ctx.sy300Follow = on;
  api.toast?.(on ? 'Knob turns and patch changes on the SY-300 now show here' : 'No longer following the panel');
  api.refresh?.();
};
const FOLLOW_ACTIONS = [
  { label: 'Follow the panel', title: 'The SY-300 sends what you change on it. A factory reset is not possible while this is on.', run: follow(true), available: (g) => !following(g) },
  { label: 'Stop following', title: 'The SY-300 stops sending what you change on it', run: follow(false), available: (g) => following(g) },
];

// ------------------------------------------------------------------ the chain as a picture
const SVG = 'http://www.w3.org/2000/svg';
const ROWS = ['OSC1', 'OSC2', 'OSC3', 'Channel A', 'Channel B', 'OSC MIXER', 'RETURN', 'OUTPUT MIXER'];
function drawChain({ data }) {
  const chain = P.readChain(data), H = 34, W = 110 + 5 * 92;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${ROWS.length * H + 4}`); svg.setAttribute('width', String(W));
  const el = (tag, at, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); };
  ROWS.forEach((label, r) => {
    const y = 4 + r * H, mid = y + 14;
    el('text', { x: 4, y: mid + 4, 'font-size': 11, fill: 'currentColor' }, label);
    if (chain[r].length) el('line', { x1: 96, x2: 102 + chain[r].length * 92 - 8, y1: mid, y2: mid, stroke: 'currentColor', 'stroke-opacity': 0.5 });
    chain[r].forEach((id, i) => {
      const x = 104 + i * 92, fx = id < 5, base = PATCH.parts[5 + id]?.offset, on = !fx || data[base];
      el('rect', { x, y, width: 80, height: 28, rx: 4, fill: 'var(--panel, #222)', stroke: 'currentColor', 'stroke-opacity': on ? 1 : 0.35 });
      el('text', { x: x + 40, y: y + (fx ? 12 : 18), 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, P.CHAIN_ITEMS[id - 1]);
      if (fx) el('text', { x: x + 40, y: y + 23, 'text-anchor': 'middle', 'font-size': 8, fill: 'currentColor', 'fill-opacity': on ? 1 : 0.5 }, `${D.FX_TYPES[data[base + 1]]}${on ? '' : ' (off)'}`);
    });
  });
  return svg;
}
const eq = (n) => {
  const k = (i) => `sys_${n + i}`;
  return { range: 20, bands: [
    { type: 'lowshelf', freq: 100, gain: k(1), label: 'Low' }, { type: 'peak', freq: k(3), q: k(4), gain: k(5), label: 'Low-mid' },
    { type: 'peak', freq: k(6), q: k(7), gain: k(8), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: k(2), label: 'High' },
  ] };
};

// ------------------------------------------------------------------ demo unit
function simulate() {
  const mem = new Map();
  const load = (L, d, move = 0) => { for (const b of L.parts) for (let i = 0; i < b.size; i++) mem.set(b.address + move + i, d[b.offset + i]); };
  const take = (L, move = 0) => { const d = new Uint8Array(L.size); for (const b of L.parts) for (let i = 0; i < b.size; i++) d[b.offset + i] = mem.get(b.address + move + i); return d; };
  const init = P.defaults(PATCH, P.PATCH_PARAMS), named = (s) => setName(Uint8Array.from(init), s);
  for (let i = 0; i < USER; i++) load(PATCH, named(`DEMO PATCH ${i + 1}`), P.userPatch(i) - TEMP);
  load(SYSTEM, P.defaults(SYSTEM, P.SYSTEM_PARAMS)); load(PLAY, P.defaults(PLAY, P.PLAY_PARAMS)); load(PATCH, take(PATCH, P.userPatch(0) - TEMP));
  return {
    mem,
    handle(d) {
      if (d[0] !== 0xf0) return [];
      if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x13, 3, 0, 0, 0, 0, 0, 0, 0xf7])];
      if (d[1] !== 0x41 || MODEL.some((b, i) => d[3 + i] !== b)) return null;
      if (d[7] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const a = addrToInt(p.addr), k = a - P.ASSIGN_PRESET;
        if (k >= 0 && k < 60) {
          const L = k < 30 ? PATCH : SYSTEM, q = (k < 30 ? P.PATCH_PARAMS : P.SYSTEM_PARAMS).find((x) => x.key === `ctl${Math.floor((k % 30) / 6) + 1}${(k % 6) + 1}_preset`), x = take(L);
          q.set(x, p.data[0]); load(L, x);
          return [];
        }
        p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
        if (a < 2) { const n = mem.get(0) * 16 + mem.get(1); load(PATCH, n < USER ? take(PATCH, P.userPatch(n) - TEMP) : named(D.PRESET_NAMES[n - USER] ?? '')); }
        return [];
      }
      if (d[7] === 0x11) {
        const a = addrToInt(Array.from(d.slice(8, 12))), size = addrToInt(Array.from(d.slice(12, 16))), out = [];
        for (let i = 0; i < size; i++) {
          if (!mem.has(a + i)) continue;
          let n = 1; while (i + n < size && mem.has(a + i + n) && n < 242) n++;
          out.push(Uint8Array.from(dt1(MODEL, d[2], intToAddr(a + i), Array.from({ length: n }, (_, j) => mem.get(a + i + j)))));
          i += n - 1;
        }
        return out;
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump
const inside = (from, to) => (raw) => { const p = parseDt1(raw, MODEL), a = p?.ok ? addrToInt(p.addr) : -1; return a >= from && a < to; };
const count = (size) => (got) => got.reduce((n, m) => n + (parseDt1(m, MODEL)?.data.length ?? 0), 0) >= size;
const patchStep = (label, at, extra) => ({ label, bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(at), PATCH_SPAN), accept: inside(at, at + PATCH_SPAN), expect: count(PATCH.size), seconds: 1.1, timeout: 3000, quiet: 800, ...extra });
const systemStep = { label: 'System', bytes: (ctx) => SYSTEM.parts.map((b) => rq1(MODEL, ctx.deviceId, intToAddr(b.address), b.size)), accept: inside(SYSTEM.parts[0].address, TEMP), expect: count(SYSTEM.size), seconds: 1, timeout: 3000, quiet: 800 };
const FULL = [systemStep, patchStep('Temporary patch', TEMP), ...Array.from({ length: USER }, (_, i) => patchStep(`User patch U${String(i + 1).padStart(2, '0')}`, P.userPatch(i), { entry: 'User patches' }))];

const wide = (note) => ({ note, wide: true });
const NAME_BOX = byteName({ at: 0, length: 16 });
/** The last message of a write into a user patch. */
function endsUserPatch(b) {
  if (b[0] !== 0xf0 || b[1] !== 0x41 || b[7] !== 0x12) return false;
  const p = parseDt1(Uint8Array.from(b), MODEL), w = p?.ok ? place(addrToInt(p.addr)) : null;
  return !!w?.slot && addrToInt(p.addr) + p.data.length === TEMP + w.move + PATCH_SPAN;
}

export default {
  keyboard: false, // it ignores note messages (OS 1.03)
  unitSetup: [{ name: 'Device ID', value: '17', where: 'MENU > SYSTEM > MIDI > DEVICE ID', need: 'every message of this editor.', required: true, more: '17 from the factory: device ID 10 (hex) on this page. For another number set the device ID on this page to match.' }],
  coverage: 'Edits every setting the SY-300 (OS 1.03) stores: patches with oscillators, effects, chain and control assignments, the system settings and the Blender. The factory presets load into the editor. Checked with its own OS in an emulator, not on hardware.',
  identity: { family: [0x13, 0x03], model: [0x00, 0x00] },
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  // the unit writes a user patch to its flash memory about 0.2 s after the last message for it
  gapAfter: (b) => (endsUserPatch(b) ? 500 : 0),
  speedTest: { target: { object: 'patch', label: 'Temporary patch' } },
  describe(raw) {
    const p = parseDt1(raw, MODEL), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
    if (p) return `SY-300 DT1 ${hex(p.addr)} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
    return raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && raw[7] === 0x11 ? `SY-300 RQ1 ${hex(raw.slice(8, 12))} size ${addrToInt(Array.from(raw.slice(12, 16)))}` : null;
  },
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b),
  isRequest: (raw) => raw?.[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && raw[7] === 0x11,
  simulate, libraryItems,
  fullDump: FULL,
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH.size, autoLoad: true, cols: 3, namesFrom: ['patch'],
      init: () => P.defaults(PATCH, P.PATCH_PARAMS), fetch: (api) => fetchParts(api, PATCH), params: P.PATCH_PARAMS, receive: receiver(PATCH), sections: P.PATCH_SECTIONS,
      name: nameOf, setName, toCommon, fromCommon,
      nameField: { ...NAME_BOX, group: 'Name', help: 'Sixteen characters: letters, digits, space and signs', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, 16))) },
      groupInfo: {
        Place: { note: 'Where each effect and the SUB OUT tap sit.', draw: drawChain, wide: true },
        Input: { note: 'SYSTEM uses the input settings of the System page.' },
        Sequencer: { note: 'Each step shifts the pitch of this oscillator while you hold a note: +7 is seven semitones up, -12 an octave down, 0 the note you play. Depth scales all the shifts, Rate sets the speed, and the pattern repeats after Loop length steps.', steps: { lanes: { '': 'Pitch shift' } } },
      },
      note: 'Edits the patch being played. Store keeps it in a user patch.',
      actions: FOLLOW_ACTIONS,
      sendAll: { label: 'Send to SY-300', title: 'Replaces the patch being played, not a memory', build: (data, ctx) => writeParts(PATCH, data, ctx.deviceId) },
      toSyx: (data, ctx) => writeParts(PATCH, data, ctx.deviceId).flatMap((m) => Array.from(m)), fromSyx: fromSyx(PATCH, P.PATCH_PARAMS, 'patch'),
      slots: {
        label: 'Patches', banks: [[0, 'User (U01-U99)'], [1, 'Preset (P01-P70)']], count: (bank) => (bank ? PRESETS : USER), slotLabel: (bank, i) => P.PATCH_NUMBERS[numberOf(bank, i)], name: nameOf,
        names: (bank) => (bank ? D.PRESET_NAMES : null),
        recall: (bank, i, ctx) => setup(ctx.deviceId, numberOf(bank, i)),
        play: select,
        fetch: async (api, bank, i) => { if (!bank) return fetchParts(api, PATCH, P.userPatch(i) - TEMP); await select(api, bank, i); return fetchParts(api, PATCH); },
        fetchName: async (api, bank, i) => (bank ? D.PRESET_NAMES[i] : nameOf(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(P.userPatch(i)), 16))),
        store: (bank, i, ctx, data) => writeParts(PATCH, data, ctx.deviceId, P.userPatch(i) - TEMP), writable: (bank) => bank === 0,
        note: (bank) => (bank ? 'Loading a preset also selects it on the SY-300.' : 'Store writes the editor\'s patch into that memory.'),
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYSTEM.size, autoLoad: true, cols: 3, namesFrom: ['patch'],
      init: () => P.defaults(SYSTEM, P.SYSTEM_PARAMS), fetch: (api) => fetchParts(api, SYSTEM), params: P.SYSTEM_PARAMS, receive: receiver(SYSTEM), sections: P.SYSTEM_SECTIONS,
      groupInfo: { 'MAIN global EQ': { eq: eq(21) }, 'SUB global EQ': { eq: eq(30) }, MIDI: wide('Device ID, contrast, auto off and the locks are only on the unit.') },
      note: 'Changes are kept by the SY-300 as you make them.',
      sendAll: { label: 'Send to SY-300', question: () => 'Replace all system settings of the SY-300, with its control assignments and program map?', build: (data, ctx) => writeParts(SYSTEM, data, ctx.deviceId) },
      toSyx: (data, ctx) => writeParts(SYSTEM, data, ctx.deviceId).flatMap((m) => Array.from(m)), fromSyx: fromSyx(SYSTEM, P.SYSTEM_PARAMS, 'system'),
    },
    {
      key: 'utility', page: 'Play', icon: '▶', label: 'Play', size: PLAY.size, cols: 3, namesFrom: ['patch'],
      init: () => P.defaults(PLAY, P.PLAY_PARAMS), fetch: (api) => fetchParts(api, PLAY), params: P.PLAY_PARAMS, receive: receiver(PLAY),
      groupInfo: { Blender: wide('Builds a new patch from the oscillators and the chain of other patches.') },
      note: 'What the SY-300 is doing now; not stored.',
    },
  ],
  requests: [
    { label: 'System', bytes: systemStep.bytes },
    { label: 'Temporary patch', bytes: FULL[1].bytes },
  ],
};

export const _test = { fetchParts, writeParts, place, select, setup, simulate, PATCH_SPAN, FULL };
