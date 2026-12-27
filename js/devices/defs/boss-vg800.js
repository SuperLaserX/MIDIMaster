// Boss VG-800 V-Guitar processor (docs/devices/boss-vg800.md): the memories and the system settings of its guitar and bass modes. Built from
// Roland's MIDI implementation; its layout agrees with the tables in the readable part of OS 1.50. The main program of the OS is encrypted.

import { rq1, dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { blockChain } from './fx-blocks.js';
import { vg800Params, blankUnit, objectOf, A, CHAIN_NAMES, FX_TYPES, MEMORIES, MEMORY_NUMBERS, MODEL, MODES, PLACES, UNIT_PARAMS, UNIT_SIZE } from './boss-vg800-params.js';
import { vg800Translator, SWITCHES } from './boss-vg800-translate.js';

const CHUNK = 128, STEP = A(0, 4), range = (n) => Array.from({ length: n }, (_, i) => i), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const P = [0, 1].map(vg800Params), T = P.map(vg800Translator), OTHER = [P[1], P[0]], UNIT = { parts: [{ name: 'mode', address: PLACES.common, size: 1, offset: 0 }, { name: 'power', address: PLACES.common + 1, size: UNIT_SIZE - 1, offset: 1 }], size: UNIT_SIZE };
const read = (api, address, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(address), size), write = (dev, address, bytes) => dt1Chunks(MODEL, dev, intToAddr(address), Array.from(bytes), CHUNK);
async function fetchParts(api, L, base) { const out = new Uint8Array(L.size); for (const b of L.parts) out.set(await read(api, base + b.address, b.size), b.offset); return out; }
/** The messages of an object; keep(part): which parts, or a cut one. */
const writeParts = (L, base, data, dev, keep = (b) => b) => L.parts.map(keep).filter(Boolean).flatMap((b) => write(dev, base + b.address, data.slice(b.offset, b.offset + b.size)));
/** Puts a DT1 into an object's data; false when it holds none of it. */
function put(L, base, p, d) {
  const a = addrToInt(p.addr) - base; let hit = false;
  for (const b of L.parts) if (a < b.address + b.size && a + p.data.length > b.address) p.data.forEach((x, i) => { const k = a + i - b.address; if (k >= 0 && k < b.size) { d[b.offset + k] = x; hit = true; } });
  return hit;
}
const receiver = (L, base) => (raw, data) => { const p = parseDt1(raw, MODEL), d = Uint8Array.from(data); return p?.ok && put(L, base, p, d) ? d : null; };

// ------------------------------------------------------------------ what an address holds
const inside = (L, a) => L.parts.some((b) => a >= b.address && a < b.address + b.size), SYSTEM_KEY = ['system', 'systemBass'];
/** { key, object, label, L, base, m, slot } of an address, or null. */
function place(a) {
  const hit = (key, object, label, L, base, m, slot) => (inside(L, a - base) ? { key, object, label, L, base, m, slot } : null);
  if (a < A(1)) return a >= PLACES.common ? hit('unit', 'unit', 'Unit settings', UNIT, 0) : [1, 0].flatMap((m) => (a >= PLACES.system[m] ? [hit(`s${m}`, SYSTEM_KEY[m], `${MODES[m]} system`, P[m].SYSTEM, PLACES.system[m], m)] : []))[0] ?? null;
  if (a >= A(0x10) && a < A(0x11)) { const m = a >= PLACES.live[1] ? 1 : 0; return hit(`t${m}`, objectOf(m), `${MODES[m]}: memory being played`, P[m].MEMORY, PLACES.live[m], m); }
  const i = Math.floor((a - PLACES.user(0, 0)) / STEP); if (i < 0 || i >= 2 * MEMORIES) return null;
  const m = i < MEMORIES ? 0 : 1, n = i % MEMORIES;
  return hit(`p${m}.${n}`, objectOf(m), `${MODES[m]} memory ${MEMORY_NUMBERS[n]}`, P[m].MEMORY, PLACES.user(m, n), m, n);
}
const whole = (raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok || !p.data.length) return null; const a = addrToInt(p.addr), w = place(a), z = place(a + p.data.length - 1); return w && w.key === z?.key ? { p, a, w } : null; };
const fromSyx = (object, blank) => (msgs) => { const d = blank(); let key = null; for (const raw of msgs) { const x = whole(raw); if (x?.w.object === object && (key === null || key === x.w.key) && put(x.w.L, x.w.base, x.p, d)) key = x.w.key; } return key === null ? null : d; };
const NAME_OFFSET = P[0].MEMORY.part('Master').address, isName = (x) => (x.w.object === 'guitar' || x.w.object === 'bass') && x.a === x.w.base + NAME_OFFSET && x.p.data.length >= 16;
const named = (bytes) => byteName({ at: 0, length: 16 }).get(Uint8Array.from(bytes));
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const x = whole(m), w = x?.w ?? { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const item = items.get(w.key); item.msgs.push(m); if (x && isName(x)) item.name = named(x.p.data.slice(0, 16));
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ choosing memories: the memory number of the system settings
const NUMBER_AT = P[0].SYSTEM.part('Setup').address, NUMBER_SIZE = 2, choose = (ctx, m, n) => dt1(MODEL, ctx.deviceId, intToAddr(PLACES.system[m] + NUMBER_AT), [n >> 4, n & 15]);
async function inMode(api, m) { const [mode] = await read(api, PLACES.common, 1); if (mode !== m) throw new Error(`The VG-800 is in ${(MODES[mode] ?? 'another').toLowerCase()} mode. Set it to ${MODES[m].toLowerCase()} mode first`); }
const select = (m) => async (api, _bank, n) => {
  await inMode(api, m);
  const want = await read(api, PLACES.user(m, n) + NAME_OFFSET, 16); await api.g.client.send(Uint8Array.from(choose(api.ctx, m, n)));
  for (let k = 0; k < 10; k++) { const [hi, lo] = await read(api, PLACES.system[m] + NUMBER_AT, NUMBER_SIZE); if (hi * 16 + lo === n && same(await read(api, PLACES.live[m] + NAME_OFFSET, 16), want)) return; await wait(50); }
  throw new Error(`The VG-800 did not select ${MEMORY_NUMBERS[n]}`);
};

// ------------------------------------------------------------------ pictures and curves
const drawChain = (p) => ({ data }) => blockChain(p.chainOf(data).map((e) => {
  const label = CHAIN_NAMES[e], name = SWITCHES.get(label); if (!name) return { label };
  const at = p.MEMORY.at(name), on = data[at] === 1; return { label, sub: on ? (label.startsWith('FX') ? FX_TYPES[data[at + 1]]?.name ?? 'on' : 'on') : 'off' };
}), { perRow: 7, w: 96 });
/** The curve of an equalizer block; the keys of its settings are the block's key and the row's place. */
const eqOf = (key, list) => { const k = (l) => list.find((x) => x.key.startsWith(`${key}_`) && x.label === l)?.key; return { eq: { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k('LOW GAIN'), label: 'Low' }, { type: 'peak', freq: k('LOW-MID FREQ'), q: k('LOW-MID Q'), gain: k('LOW-MID GAIN'), label: 'Low-mid' }, { type: 'peak', freq: k('HIGH-MID FREQ'), q: k('HIGH-MID Q'), gain: k('HIGH-MID GAIN'), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: k('HIGH GAIN'), label: 'High' }] } }; };

// ------------------------------------------------------------------ the memories of a mode
const NAME_HELP = 'Sixteen characters: letters, digits, space and signs';
function memoryObject(m) {
  const p = P[m], t = T[m], L = p.MEMORY, LIVE = PLACES.live[m], mode = MODES[m].toLowerCase(), send = (base) => (data, ctx) => writeParts(L, base, data, ctx.deviceId), key = objectOf(m);
  return {
    key, page: `${MODES[m]} memory`, icon: m ? '▣' : '◆', label: `${MODES[m]} memory`, size: L.size, autoLoad: !m, cols: 3, namesFrom: [key], init: p.blank, fetch: (api) => fetchParts(api, L, LIVE), params: p.MEMORY_PARAMS, sections: p.MEMORY_SECTIONS, receive: receiver(L, LIVE), name: t.nameOf, setName: t.setName, toCommon: t.toCommon, fromCommon: (c) => t.fromCommon(c, OTHER[m]),
    nameField: { ...byteName({ at: p.NAME_AT, length: 16 }), group: 'Name', help: NAME_HELP, send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(LIVE + NAME_OFFSET), Array.from(d.slice(p.NAME_AT, p.NAME_AT + 16))) },
    groupInfo: {
      Place: { note: 'Row 1 carries INST A, row 2 INST B, row 3 the NORMAL INPUT. BALANCER 1 joins rows 1 and 2, BALANCER 2 joins row 3.', draw: drawChain(p), wide: true },
      ...Object.fromEntries([1, 2].map((n) => [`EQUALIZER ${n}`, eqOf(`equalizer${n}`, p.MEMORY_PARAMS)])), 'EQ (A)': eqOf('instequalizer1', p.MEMORY_PARAMS), 'EQ B': eqOf('instequalizer2', p.MEMORY_PARAMS),
      'Pedals and switches': { note: 'Used when "Set by" on the system page is MEMORY.' }, ...Object.fromEntries([1, 2, 3, 4].map((n) => [`MEMORY MIDI ${n}`, { note: 'Sent when you select this memory and TX PC MAP is MEM MIDI.' }])),
    },
    note: `Edits the memory that the ${mode} mode plays. Store keeps it.`,
    sendAll: { label: 'Send to VG-800', memory: false, title: 'Replaces the memory being played, not a stored one', build: send(LIVE) },
    toSyx: (data, ctx) => send(LIVE)(data, ctx).flatMap((x) => Array.from(x)), fromSyx: fromSyx(key, p.blank),
    slots: {
      label: `${MODES[m]} memories`, banks: [[0, '01-1 - 50-3']], count: () => MEMORIES, slotLabel: (_b, i) => MEMORY_NUMBERS[i], name: t.nameOf,
      recall: (_b, i, ctx) => [choose(ctx, m, i)], play: select(m), fetch: (api, _b, i) => fetchParts(api, L, PLACES.user(m, i)), fetchName: async (api, _b, i) => named(await read(api, PLACES.user(m, i) + NAME_OFFSET, 16)),
      store: (_b, i, ctx, data) => send(PLACES.user(m, i))(data, ctx), writable: () => true,
      stored: async (api, _b, i, d) => { const ok = same(await fetchParts(api, L, PLACES.user(m, i)), Uint8Array.from(d)); if (!ok) api.toast?.('Not stored: the VG-800 did not confirm it', 'warn', 8000); return ok; },
      note: () => 'Store writes the editor\'s memory into that number.',
    },
  };
}

// ------------------------------------------------------------------ the system settings of a mode, and of the unit
// The memory number selects a memory and one byte has no explanation: neither goes with the whole page.
const sentPart = (b) => (b.name === 'Setup' ? { ...b, address: b.address + NUMBER_SIZE, offset: b.offset + NUMBER_SIZE, size: 2 } : b);
function systemObject(m) {
  const p = P[m], L = p.SYSTEM, base = PLACES.system[m], mode = MODES[m].toLowerCase(), build = (data, ctx) => writeParts(L, base, data, ctx.deviceId, sentPart), eq = (n) => eqOf(`globaleq${n}`, p.SYSTEM_PARAMS);
  return {
    key: SYSTEM_KEY[m], mainlib: false, page: `${MODES[m]} system`, icon: '⚙', label: `${MODES[m]} system`, size: L.size, cols: 3, namesFrom: [objectOf(m)], init: p.blankSystem, fetch: (api) => fetchParts(api, L, base), params: p.SYSTEM_PARAMS, sections: p.SYSTEM_SECTIONS, receive: receiver(L, base),
    nameField: range(p.GK_SETS).map((i) => { const at = p.setAt(i + 1); return { ...byteName({ at, length: 8 }), label: `SET${i + 1}`, section: 'gk', card: 'Names', keys: range(8).map((c) => `gk${i + 1}n_${c}`), help: 'Eight characters: letters, digits, space and signs', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(base + L.part(`GkSetting ${i + 1}`).address), Array.from(d.slice(at, at + 8))) }; }),
    groupInfo: { ...Object.fromEntries([1, 2, 3].map((n) => [`Global EQ ${n}`, eq(n)])), 'Set by': { note: 'MEMORY: each memory has its own function. SYSTEM: the function on this page.' }, 'Assign hold': { note: 'ON: the pedal keeps its value when you select another memory.' }, 'Knobs on the play screen': { note: 'What each knob changes while you play.' } },
    note: `Settings for all memories of the ${mode} mode; the VG-800 keeps them as you change them.`,
    sendAll: { label: 'Send to VG-800', memory: true, question: () => `Replace all system settings of the ${mode} mode, with its GK settings and program maps?`, build },
    toSyx: (data, ctx) => build(data, ctx).flatMap((x) => Array.from(x)), fromSyx: fromSyx(SYSTEM_KEY[m], p.blankSystem),
  };
}
const buildUnit = (data, ctx) => writeParts(UNIT, 0, data, ctx.deviceId, (b) => (b.name === 'mode' ? null : b));
const unit = {
  key: 'unit', mainlib: false, page: 'Unit', icon: '▤', label: 'Unit settings', size: UNIT_SIZE, init: blankUnit, fetch: (api) => fetchParts(api, UNIT, 0), params: UNIT_PARAMS, receive: receiver(UNIT, 0), note: 'The mode, guitar or bass, and the automatic power off.',
  sendAll: { label: 'Send to VG-800', memory: true, title: 'Sends the power settings, not the mode', build: buildUnit }, toSyx: (data, ctx) => buildUnit(data, ctx).flatMap((x) => Array.from(x)), fromSyx: fromSyx('unit', blankUnit),
};

// ------------------------------------------------------------------ complete dump
const asks = (L, base) => (ctx) => L.parts.map((b) => rq1(MODEL, ctx.deviceId, intToAddr(base + b.address), b.size)), PACE = 0.015;
const step = (label, key, L, base, extra) => ({ label, bytes: asks(L, base), accept: (raw) => whole(raw)?.w.key === key, expect: (got) => got.reduce((n, x) => n + (parseDt1(x, MODEL)?.data.length ?? 0), 0) >= L.size, seconds: Math.round(L.parts.length * PACE * 10) / 10 + 0.5, timeout: 6000, quiet: 1500, ...extra });
const fullDump = [
  step('Unit settings', 'unit', UNIT, 0), ...[0, 1].map((m) => step(`${MODES[m]} system`, `s${m}`, P[m].SYSTEM, PLACES.system[m])),
  ...[0, 1].flatMap((m) => [step(`${MODES[m]}: memory being played`, `t${m}`, P[m].MEMORY, PLACES.live[m]), ...range(MEMORIES).map((i) => step(`${MODES[m]} memory ${MEMORY_NUMBERS[i]}`, `p${m}.${i}`, P[m].MEMORY, PLACES.user(m, i), { entry: `${MODES[m]} memories` }))]),
];

// ------------------------------------------------------------------ demo unit
function simulate() {
  const make = (m, name) => T[m].setName(P[m].blank(), name), users = new Map(), userData = (m, i) => { const id = `${m}.${i}`; if (!users.has(id)) users.set(id, make(m, `${MODES[m].toUpperCase()} DEMO ${i + 1}`)); return users.get(id); };
  const state = { live: [0, 1].map((m) => make(m, `${MODES[m].toUpperCase()} DEMO 1`)), system: P.map((p) => p.blankSystem()), unit: blankUnit() };
  const dataOf = (w) => (w.key === 'unit' ? state.unit : w.object === SYSTEM_KEY[w.m] ? state.system[w.m] : w.slot === undefined ? state.live[w.m] : userData(w.m, w.slot));
  /** The array and index behind an address. */
  const cell = (a, w = place(a)) => { const b = w?.L.parts.find((x) => a - w.base >= x.address && a - w.base < x.address + x.size); return b ? [dataOf(w), b.offset + a - w.base - b.address] : null; };
  return {
    state,
    handle(d) {
      if (d[0] !== 0xf0) return [];
      if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 4, 6, 1, 0, 0, 1, 0, 0, 0xf7])];
      if (d[1] !== 0x41 || MODEL.some((b, i) => d[3 + i] !== b)) return null;
      if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
      const command = d[3 + MODEL.length], at = 4 + MODEL.length;
      if (command === 0x12) {
        const p = parseDt1(d, MODEL); if (!p?.ok) return [];
        const a = addrToInt(p.addr); p.data.forEach((b, i) => { const c = cell(a + i); if (c) c[0][c[1]] = b; });
        const m = state.unit[0], number = PLACES.system[m] + NUMBER_AT;
        if (a < number + NUMBER_SIZE && a + p.data.length > number) { const s = P[m].SYSTEM.at('Setup'), n = state.system[m][s] * 16 + state.system[m][s + 1]; if (n < MEMORIES) state.live[m] = Uint8Array.from(userData(m, n)); }
        return [];
      }
      if (command !== 0x11) return [];
      const a = addrToInt(Array.from(d.slice(at, at + 4))), size = addrToInt(Array.from(d.slice(at + 4, at + 8))), w = place(a), bytes = range(size).map((i) => { const c = cell(a + i, w); return c && c[0][c[1]]; }), out = [];
      for (let i = 0; i < size; i++) { if (bytes[i] === null) continue; let n = 1; while (i + n < size && bytes[i + n] !== null && n < 128) n++; out.push(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a + i), bytes.slice(i, i + n)))); i += n - 1; }
      return out;
    },
  };
}

const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), COMMAND = 3 + MODEL.length, addressOf = (raw) => addrToInt(Array.from(raw.slice(COMMAND + 1, COMMAND + 5)));
const def = {
  keyboard: false, // the MIDI chart: note messages are not recognised
  unitSetup: [{ name: 'Device ID', value: '17', where: 'MENU > MIDI > MIDI SETTING > DEVICE ID', need: 'every message of this editor.', required: true, more: 'Device ID 17 is 16 on this page: one less. For another number, set the device ID here to match.' }],
  coverage: 'Edits what Roland documents for the VG-800 (1.50): guitar and bass memories with instruments, tunings, effects, chain and assigns, and the system settings. The layout agrees with the readable part of the OS. Not checked on hardware: the main program is encrypted.',
  describeIdentity: (raw) => (raw?.length === 15 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 4 && raw[7] === 6 && raw[8] === 1 && raw[9] === 0 ? 'Boss VG-800' : null),
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 10, speedTest: { target: { object: 'guitar', label: 'Guitar memory being played' } },
  describe(raw) {
    if (!isOwn(raw)) return null;
    const p = parseDt1(raw, MODEL), what = place(addressOf(raw))?.label ?? hex(raw.slice(COMMAND + 1, COMMAND + 5));
    return p ? `VG-800 ${what} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}` : raw[COMMAND] === 0x11 ? `VG-800 request ${what}, size ${addrToInt(Array.from(raw.slice(COMMAND + 5, COMMAND + 9)))}` : null;
  },
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn, isRequest: (raw) => isOwn(raw) && raw[COMMAND] === 0x11, simulate, libraryItems, fullDump,
  /** Why a message of a file does not go to the unit, or null. */
  skipOnSend(msg) {
    const raw = Uint8Array.from(msg); if (!isOwn(raw)) return null;
    if (raw[COMMAND] === 0x11) return place(addressOf(raw)) ? null : 'a request outside the known memory of the VG-800';
    const p = parseDt1(raw, MODEL); if (!p?.ok) return 'a damaged message (checksum)';
    if (addrToInt(p.addr) === PLACES.common) return 'the mode of the VG-800: change it on the unit';
    return whole(raw) ? null : 'an address this editor does not know';
  },
  objects: [memoryObject(0), memoryObject(1), systemObject(0), systemObject(1), unit],
  requests: [...[0, 1].map((m) => ({ label: `${MODES[m]}: name and master settings`, bytes: (ctx) => { const b = P[m].MEMORY.part('Master'); return [rq1(MODEL, ctx.deviceId, intToAddr(PLACES.live[m] + b.address), b.size)]; } })), { label: 'Unit settings', bytes: asks(UNIT, 0) }],
};
export default def;
export const _test = { P, T, place, choose, NUMBER_AT, NAME_OFFSET };
