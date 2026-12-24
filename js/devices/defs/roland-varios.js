// Roland VariOS: what the editors of its programs VariOS-8 1.20 (VPD-01) and VariOS 303 1.20 (VPD-02) share.
//
// The VariOS is an open box: the program started in it decides what it is. Both programs are builds of an early V-Synth
// OS with one zone, and answer one small SysEx map, model ID 00 6D (the manuals' MIDI Implementation; read and checked
// in the programs themselves, docs/devices/roland-varios.md):
//
//   01 00 00 00  setup (9 bytes)      10 00 bb 00  temporary patch      20 nn bb 00  user patch nn (0-127)
//   blocks bb:  VariOS-8  00 Common, 01 Effect, 02 Tone     VariOS 303  10 Common, 11 Effect, 12 Tone, 13-18 Pattern 1-6
//   7F 00 00 00 [57 00 nn]  (not in the manuals) copies the temporary patch into user patch nn and saves its file
//
// Both programs have a fault at 20 nn: for the values of the effects and the filter they use the wrong table. An RQ1
// answers wrong bytes there (even some over 7F, which break the message), and a DT1 changes other patches in memory.
// So a user patch is read by selecting it and reading the temporary patch, stored with the 7F command, and 20 nn is
// only asked for the parts that are right (spec.safe: names, and the check after a store). Nothing is written to 20 nn.
//
// The two programs answer the same identity reply (the V-Synth keyboard's), so the block numbers tell them apart.
// The data of a patch object is its blocks one after the other. variosDef(spec) makes the definition of one program.

import { readText } from '../../core/model/memmap.js';
import { byteName, charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { rq1, dt1, parseDt1, readBlock, intToAddr, addrToInt, checksum } from '../../core/midi/roland.js';

export const MODEL = [0x00, 0x6d];
export const IDENTITY = [0x41, 0x53, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00];
export const PATCHES = 128;
const TEMP = addrToInt([0x10, 0, 0, 0]), USER = addrToInt([0x20, 0, 0, 0]), SPAN = addrToInt([1, 0, 0]);
const SETUP = [1, 0, 0, 0], SETUP_SIZE = 9, STORE = [0x7f, 0, 0, 0], STORE_BANK = [87, 0];
const STORE_TIME = 1500; // ms after a store: the program writes the patch file into its flash memory
const LOAD_TIME = 400; // ms after a patch is selected, before the first look at it
const NAME = 12, HEAD = 0x12; // the start of the Common block: the name and the tempo are in it, in both programs
const REPLY_MS = 0.32; // a byte of a reply on a MIDI cable
export const slotNo = (n) => String(n + 1).padStart(3, '0');
export const userPatch = (n) => USER + n * SPAN;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

// ------------------------------------------------------------------ the values as the programs show them
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const two = (v) => String(v).padStart(2, '0');
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const table = (texts, unit = '') => ({ min: 0, max: texts.length - 1, format: (v) => (texts[v] === undefined ? String(v) : `${texts[v]}${texts[v] === 'THRU' ? '' : unit}`) });
const LOW = [50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000];
const MID = [...LOW, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
const HIGH = [2000, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
// The programs' own list of reverb times: 0.31 to 0.46 in steps of 0.01, then 2.00 (as their display routine gives it)
const ROOM = range(50, (i) => (i === 49 ? 38.3 : 3.5 + Math.floor(i / 10) * 7.1 + (i % 10) * 0.7).toFixed(1));
const REVERB_TIME = ['0.06', '0.10', '0.15', '0.20', '0.25', '0.30', ...range(16, (i) => (0.31 + i / 100).toFixed(2)), ...range(13, (i) => (2 + i / 4).toFixed(2)), ...range(4, (i) => (5.5 + i / 2).toFixed(2)), ...range(25, (i) => (8 + i).toFixed(2)), ...range(16, (i) => (34 + 2 * i).toFixed(2))];
export const V = {
  amount: { min: 0, max: 127 },
  depth: { min: 1, max: 127, format: (v) => plus(v - 64) },
  onOff: { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' },
  bypass: { options: [[0, 'BYPASS'], [1, 'ON']], control: 'switch' },
  list: (names) => ({ options: names.map((n, i) => [i, n]) }),
  offset: (min, max, centre, unit = '') => ({ min, max, format: (v) => `${plus(v - centre)}${unit}` }),
  lowFreq: table(LOW, ' Hz'), midFreq: table(MID, ' Hz'), highFreq: table(HIGH, ' Hz'),
  postFreq: table([...LOW.slice(5), 5000, 6300, 8000, 10000, 12500, 15000, 'THRU'], ' Hz'),
  gain: { min: 0, max: 30, format: (v) => `${plus(v - 15)} dB` },
  damp: { min: 0, max: 36, format: (v) => `${v - 36} dB` },
  feedback: { min: 0, max: 98, format: (v) => `${plus(2 * v - 98)} %` },
  balance: { min: 0, max: 100, format: (v) => (v % 100 ? `D${two(100 - v)}:${two(v)}E` : v ? 'D0:100E' : 'D100:0E'), parse: (t) => { const m = /(\d+)\D*$/.exec(String(t).replace(/e\s*$/i, '')); return m ? Number(m[1]) : null; } },
  rate: { min: 0, max: 111, format: (v) => `${v < 80 ? ((v + 1) * 0.05).toFixed(2) : v < 105 ? (4.1 + (v - 80) * 0.1).toFixed(2) : (7 + (v - 105) * 0.5).toFixed(2)} Hz` },
  // the program's own text counts half of this (0-650); the manuals (0-1300 ms) and the V-Synth GT's OS give the time
  delayTime: { min: 0, max: 105, format: (v) => `${v <= 80 ? 10 * v : 800 + 20 * (v - 80)} ms` },
  chorusDelay: { min: 0, max: 100, format: (v) => `${(v <= 50 ? v / 10 : v <= 60 ? 5 + (v - 50) / 2 : v - 50).toFixed(1)} ms` },
  reverbDelay: { min: 0, max: 115, format: (v) => `${(v <= 50 ? v : v <= 75 ? 50 + 2 * (v - 50) : 100 + 2.5 * (v - 75)).toFixed(1)} ms` },
  reverbTime: table(REVERB_TIME, ' s'),
  roomSize: table(ROOM, ' m'),
  tempo: { nibbles: 2, min: 20, max: 250, format: (v) => `${v} BPM` },
};

// ------------------------------------------------------------------ the blocks
/** The layout of a patch: blocks {id, size}, each with its offset in the object's data. */
export function layout(blocks) {
  let offset = 0;
  const parts = blocks.map((b) => { const p = { ...b, offset }; offset += b.size; return p; });
  return { parts, size: offset, part: (id) => parts.find((p) => p.id === id) };
}

/** A parameter of a patch block. def: the value of the Init patch. */
export function param(lay, block, at, key, section, group, label, ui, def = 0, more = {}) {
  const part = lay.part(block), offset = part.offset + at, len = ui.nibbles || 1;
  return {
    key, section, group, label, offset, block, at, def, ...ui, ...more,
    send: more.send || ((_v, ctx, data) => dt1(MODEL, ctx.deviceId, intToAddr(TEMP + block * 128 + at), Array.from(data.slice(offset, offset + len)))),
  };
}
export const nameParams = (lay, block) => range(NAME, (i) => param(lay, block, i, `name${i}`, 'main', 'Name', `Name ${i + 1}`, { min: 32, max: 126 }, 32));

/** The values of a patch as the program keeps and answers them (a list of values: the next lower one it has). */
export function quantiser(lay, FW) {
  const rule = new Array(lay.size).fill(null);
  for (const [block, at, count, , , , , lo, hi] of FW.runs) for (let i = 0; i < count; i++) rule[lay.part(block).offset + at + i] = { lo, hi };
  for (const [a, l] of Object.entries(FW.lut)) { const [block, at] = a.split('.').map(Number), seen = l[3]; rule[lay.part(block).offset + at] = { lo: Math.min(...seen), hi: Math.max(...seen) }; }
  for (const [a, keep] of Object.entries(FW.keep)) { const [block, at] = a.split('.').map(Number); rule[lay.part(block).offset + at] = { keep, top: FW.top?.[a] ?? 127 }; }
  const lower = (keep, v) => { let r = keep[0]; for (const x of keep) if (x <= v) r = x; return r; };
  return (data) => {
    const out = Uint8Array.from(data, (v, i) => { const r = rule[i]; return !r ? 0 : r.keep ? (v >= r.top ? r.keep.at(-1) : lower(r.keep, v)) : clamp(v, r.lo, r.hi); });
    const t = clamp(data[lay.tempo] * 16 + data[lay.tempo + 1], 20, 250);
    out[lay.tempo] = t >> 4; out[lay.tempo + 1] = t & 15;
    if (lay.unread !== undefined) out[lay.unread] = data[lay.unread];
    return out;
  };
}

// ------------------------------------------------------------------ the programs' patch files (.p00)
// 5260 bytes: a 32-byte header and the program's packed patch (5228 bytes), the same shape for both programs; the
// effect in the MFX slot (KEYBOARD MULTI or BASS MULTI) says whose it is. Only read: a file also holds the values of
// the V-Synth voice under the program that no message reaches.
const P00 = 5260, P00_HEAD = [0x00, 0x1e, 0x53, 0x56, 0x44, 0x30, ...Array(10).fill(0), 0x50, 0x41, 0x54, 0x61, 0x4b, 0x41, 0x54, 0x45, 0, 0, 0, 0x20, 0, 0, 0x14, 0x6c];
const bits = (b, at, n) => { let v = 0; for (let i = at; i < at + n; i++) v = v * 2 + ((b[i >> 3] >> (7 - (i & 7))) & 1); return v; };
export function readP00(bytes, lay, FW, mfx, init) {
  if (bytes?.length !== P00 || !P00_HEAD.every((x, i) => bytes[i] === x) || bytes[32 + 84] >> 1 !== mfx) return null;
  const b = bytes.subarray(32), d = init();
  for (const [block, at, count, first, step, n, add, lo, hi, below, above] of FW.runs) {
    for (let i = 0; i < count; i++) {
      const raw = bits(b, first + i * step, n), v = raw + add;
      d[lay.part(block).offset + at + i] = n === 8 && raw > 127 ? lo : v < lo ? below : v > hi ? above : v;
    }
  }
  for (const [a, [first, n, from, values, below, above]] of Object.entries(FW.lut)) {
    const [block, at] = a.split('.').map(Number), i = bits(b, first, n) - from;
    d[lay.part(block).offset + at] = i < 0 ? below : i >= values.length ? above : values[i];
  }
  const t = clamp(bits(b, 139, 12) / 10, 20, 250); // the tempo, in tenths
  d[lay.tempo] = t >> 4; d[lay.tempo + 1] = t & 15;
  if (lay.unread !== undefined) d[lay.unread] = { 0: 1, 5: 0 }[bits(b, 33077, 16) - 32768] ?? NOT_READ;
  return d;
}
/** The value of the one byte a program does not report (lay.unread, the VariOS-8's filter type) while it is not known. */
export const NOT_READ = 2;

// ------------------------------------------------------------------ setup: the settings of the box while the program runs
const setupParam = (at, n, key, label, ui, more = {}) => ({ key, section: 'setup', group: 'Setup', label, offset: at, ...(n > 1 ? { nibbles: n } : {}), ...ui, ...more, send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, [1, 0, 0, at], Array.from(d.slice(at, at + n))) });
const hz = (v) => 440 * 2 ** ((v - 1024) / 12000);
function setupParams(clock, clockHelp) {
  return [
    { ...setupParam(2, 1, 'patch', 'Patch', { control: 'list', ...programList({ object: 'patch', count: PATCHES, label: slotNo }) }, { help: 'The user patch the VariOS plays', after: () => 'The VariOS plays another patch now. Use Get on the Patch page to see it.' }),
      get: (d) => d[2], set: (d, v) => { [d[0], d[1]] = STORE_BANK; d[2] = v; }, send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, SETUP, Array.from(d.slice(0, 3))) },
    setupParam(3, 4, 'tune', 'Master Tune', { min: 24, max: 2024, format: (v) => `${hz(v).toFixed(2)} Hz` }, { help: 'The pitch of A4: 415.3 to 466.2 Hz, in tenths of a cent' }),
    setupParam(7, 1, 'clock', 'Clock Source', { options: clock === 0 ? [[0, 'INT'], [1, 'MIDI']] : [[0, 'MIDI'], [1, 'INT']] }, { help: clockHelp }),
    setupParam(8, 1, 'channel', 'Receive Channel', { options: range(16, (i) => [i, String(i + 1)]) }, { help: 'The MIDI channel the VariOS plays on (Menu2 Receive Channel on the unit)' }),
  ];
}
const initSetup = (clockInt) => Uint8Array.from([...STORE_BANK, 0, 0, 4, 0, 0, clockInt, 0]);

// ------------------------------------------------------------------ the definition of one program
/**
 * spec: { program ('VariOS-8'), file ('VPD-01'), folder ('VA.prj'), lay (layout, .tempo: offset of the tempo, .unread:
 *   offset of the byte the program does not report), safe ([[block, first offset, count]]: what 20 nn answers right), FW, whenStored(data) (what a store changes),
 *   mfx (the MFX type of its patch files), clockInt (the setup's
 *   value for INT), clockHelp, params, sections, groupInfo, notes, actions, generator, demos [[name, {key: value}]],
 *   toCommon, fromCommon, coverage }
 */
export function variosDef(spec) {
  const { program, lay, FW } = spec;
  const owns = (block) => !!lay.part(block);
  const quantise = quantiser(lay, FW), keptBy = (d) => (spec.whenStored ? spec.whenStored(quantise(d)) : quantise(d)), FIRST = lay.parts[0];
  const blank = () => {
    const d = new Uint8Array(lay.size);
    for (const p of spec.params) { if (p.nibbles) { d[p.offset] = p.def >> 4; d[p.offset + 1] = p.def & 15; } else d[p.offset] = p.def; }
    return d;
  };
  const setName = (d, text) => { const s = String(text).replace(/[^ -~]/g, ' ').slice(0, NAME).padEnd(NAME); for (let i = 0; i < NAME; i++) d[i] = s.charCodeAt(i); return d; };
  const init = () => setName(blank(), 'INIT PATCH');
  const nameOf = (d) => readText(d, 0, NAME);

  /** DT1 of a whole patch at a base address, a message per block; the byte the program does not report has its own. */
  function write(data, dev, base) {
    const out = [];
    for (const p of lay.parts) {
      const at = base + p.id * 128, block = Array.from(data.subarray(p.offset, p.offset + p.size)), k = lay.unread - p.offset;
      if (!(k >= 0 && k < p.size)) { out.push(dt1(MODEL, dev, intToAddr(at), block)); continue; }
      out.push(dt1(MODEL, dev, intToAddr(at), block.slice(0, k)), dt1(MODEL, dev, intToAddr(at + k + 1), block.slice(k + 1)));
      if (block[k] !== NOT_READ) out.push(dt1(MODEL, dev, intToAddr(at + k), [block[k]]));
    }
    return out;
  }
  const forget = (d) => { if (lay.unread !== undefined) d[lay.unread] = NOT_READ; return d; };
  async function read(api, base, label) {
    const d = init();
    for (const [i, p] of lay.parts.entries()) {
      if (label) api.g?.setBusy?.(1, `Reading ${label} ${i + 1}/${lay.parts.length}`);
      d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(base + p.id * 128), p.size), p.offset);
    }
    return forget(d);
  }
  const askTemp = (ctx) => lay.parts.map((p) => rq1(MODEL, ctx.deviceId, intToAddr(TEMP + p.id * 128), p.size));
  const selectMsg = (dev, n) => dt1(MODEL, dev, SETUP, [...STORE_BANK, n]);
  // the fourth byte is not read by the program: it says which program a stored message belongs to
  const storeMsg = (dev, n) => dt1(MODEL, dev, STORE, [...STORE_BANK, n, FIRST.id]);

  /** Does the patch at `base` hold `data`, as far as 20 nn answers right? */
  async function holds(api, base, data) {
    for (const [block, at, n] of spec.safe) {
      const got = await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(base + block * 128 + at), n), from = lay.part(block).offset + at;
      if (!got.every((x, i) => x === data[from + i])) return false;
    }
    return true;
  }
  /** User patch n: selected, then read as the temporary patch once the program has loaded it (the start of its Common block is there). */
  async function readUser(api, n) {
    const head = (base) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(base + FIRST.id * 128), HEAD).then((d) => d.join());
    const want = await head(userPatch(n));
    await api.g.client.send(Uint8Array.from(selectMsg(api.ctx.deviceId, n)));
    for (let i = 0; i < 12; i++) {
      await sleep(LOAD_TIME);
      if (await head(TEMP) === want) return read(api, TEMP, slotNo(n));
    }
    throw new Error(`The VariOS did not load patch ${slotNo(n)}.`);
  }

  /** Puts the bytes of a DT1 at `at` (from the patch's base) into the data. False when none belongs to a block. */
  function put(d, at, bytes) {
    const p = lay.part(at >> 7), from = at & 127;
    if (!p || from >= p.size) return false;
    d.set(bytes.subarray(0, p.size - from), p.offset + from);
    const k = lay.unread - p.offset;
    if (bytes.length > 1 && k >= from && k < from + bytes.length) forget(d); // a dump of the unit: always 0 there
    return true;
  }
  const where = (raw) => {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return null;
    const a = addrToInt(p.addr);
    if (p.addr[0] === STORE[0]) return p.data[0] === STORE_BANK[0] && p.data.length > 2 ? { store: p.data[2], block: p.data[3] } : null;
    if (p.addr[0] === 1) return { setup: true, at: a - addrToInt(SETUP), data: p.data };
    if (a >= USER && a < USER + PATCHES * SPAN) return { user: Math.floor((a - USER) / SPAN), at: (a - USER) % SPAN, data: p.data };
    if (a >= TEMP && a < TEMP + SPAN) return { user: -1, at: a - TEMP, data: p.data };
    return null;
  };
  const mine = (w) => !!w && (w.setup || (w.store !== undefined ? w.block === undefined || owns(w.block) : owns(w.at >> 7)));
  const recognise = (raw) => mine(where(raw));
  const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1];

  const setup = {
    key: 'system', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, autoLoad: true,
    init: () => initSetup(spec.clockInt),
    fetch: (api) => readBlock(api.g.client, MODEL, api.ctx.deviceId, SETUP, SETUP_SIZE),
    params: setupParams(spec.clockInt, spec.clockHelp), sections: [{ key: 'setup', label: 'Setup' }], cols: 3, namesFrom: ['patch'],
    receive: (raw, data) => { const w = where(raw); if (!w?.setup || w.at >= SETUP_SIZE) return null; const d = Uint8Array.from(data); d.set(w.data.subarray(0, SETUP_SIZE - w.at), w.at); return d; },
    sendAll: { label: 'Send to VariOS', build: (data, ctx) => [dt1(MODEL, ctx.deviceId, SETUP, Array.from(data))] },
    toSyx: (data, ctx) => dt1(MODEL, ctx.deviceId, SETUP, Array.from(data)),
    fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (w?.setup && w.at < SETUP_SIZE) { d ??= initSetup(spec.clockInt); d.set(w.data.subarray(0, SETUP_SIZE - w.at), w.at); } } return d; },
  };
  const channelOf = (ctx) => ctx.data?.system?.[8] ?? ctx.channel ?? 0;

  const patch = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: lay.size, autoLoad: true,
    init, fetch: (api) => read(api, TEMP), params: spec.params, sections: spec.sections, groupInfo: spec.groupInfo, cols: 3,
    receive: (raw, data) => { const w = where(raw); if (!(w?.user < 0)) return null; const d = Uint8Array.from(data); return put(d, w.at, w.data) ? d : null; },
    name: nameOf, setName,
    nameField: { ...byteName({ at: 0, length: NAME }), chars: charRange(32, 126), group: 'Name', help: 'Letters, digits, space and ASCII punctuation', send: (d, ctx, before) => {
      if (before && before.subarray(0, NAME).every((x, i) => x === d[i])) return [];
      return [dt1(MODEL, ctx.deviceId, intToAddr(TEMP + FIRST.id * 128), Array.from(d.slice(0, NAME)))];
    } },
    toCommon: spec.toCommon, fromCommon: (c, base) => spec.fromCommon(c, base || init()),
    note: spec.note,
    // 10 00 is the temporary patch and nothing else (tests/roland-varios-emu.test.js): lost when a patch is selected
    sendAll: { memory: false, label: 'Send to VariOS', title: 'Send the whole patch to the temporary patch, to hear it', build: (data, ctx) => write(data, ctx.deviceId, TEMP) },
    generator: spec.generator,
    actions: [...(spec.actions || []), {
      label: 'Open .p00', title: `Load a patch file of the ${program} program (from the ${spec.folder} folder) into the editor`,
      run: async (api) => {
        const { pickFiles } = await import('../../core/ui/dom.js');
        const [file] = await pickFiles('.p00', false);
        if (!file) return;
        const d = readP00(new Uint8Array(await file.arrayBuffer()), lay, FW, spec.mfx, init);
        if (!d) { api.toast(`Not a patch file of the ${program} program.`, 'warn'); return; }
        api.setData(d);
        api.toast('Loaded into the editor. Use Send to VariOS to hear it.', 'info');
      },
    }],
    toSyx: (data, ctx) => write(data, ctx.deviceId, TEMP).flat(),
    // a file with many patches: the temporary patch, else the first user patch
    fromSyx: (msgs) => {
      const found = new Map();
      for (const m of msgs) { const w = where(m); if (w?.user === undefined || !owns(w.at >> 7)) continue; if (!found.has(w.user)) found.set(w.user, forget(init())); put(found.get(w.user), w.at, w.data); }
      return found.get(-1) || found.values().next().value || null;
    },
    slots: {
      label: 'Patches', banks: [[0, 'User 001-128']], count: PATCHES, slotLabel: (_b, i) => slotNo(i), name: nameOf,
      recall: (_b, i, ctx) => { const ch = channelOf(ctx); return [[0xb0 | ch, 0, STORE_BANK[0]], [0xb0 | ch, 32, STORE_BANK[1]], [0xc0 | ch, i]]; },
      fetch: (api, _b, i) => readUser(api, i),
      fetchName: async (api, _b, i) => nameOf(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(userPatch(i) + FIRST.id * 128), NAME)),
      store: (_b, i, ctx, data) => [...write(data, ctx.deviceId, TEMP), storeMsg(ctx.deviceId, i)],
      stored: (api, _b, i, data) => holds(api, userPatch(i), keptBy(data)),
      writable: () => true, autoNames: [0],
      note: (_b, ctx) => `Play selects the patch on channel ${channelOf(ctx) + 1}. Edit selects it too: the VariOS gives a whole patch only while it plays. Store first puts the editor's patch into the temporary patch, then saves that as the user patch.${spec.slotNote ? ` ${spec.slotNote}` : ''}`,
    },
  };

  /** Items of a dump, one per patch: the blocks of a temporary patch belong to the store message after them. */
  function libraryItems(msgs) {
    const items = [], once = new Map();
    let temp = null;
    const add = (key, label, object, m) => { let it = once.get(key); if (!it) { it = { key, label, object, name: '', msgs: [] }; once.set(key, it); items.push(it); } it.msgs.push(m); return it; };
    for (const m of msgs) {
      const w = where(m);
      if (!mine(w)) { add('other', `Other ${program} messages`, null, m); continue; }
      if (w.setup) { add('setup', 'Setup', 'system', m); continue; }
      if (w.store !== undefined) {
        if (temp) Object.assign(temp, { key: `u${w.store}`, label: `User patch ${slotNo(w.store)}` }).msgs.push(m); else add('other', `Other ${program} messages`, null, m);
        temp = null;
        continue;
      }
      if (w.user < 0 && (!temp || (w.at === FIRST.id * 128 && w.data.length > NAME))) { temp = { key: `temp${items.length || ''}`, label: 'Temporary patch', object: 'patch', name: '', msgs: [] }; items.push(temp); }
      if (w.user < 0) temp.msgs.push(m);
      const it = w.user < 0 ? temp : add(`u${w.user}`, `User patch ${slotNo(w.user)}`, 'patch', m);
      if (w.at === FIRST.id * 128 && w.data.length >= NAME) it.name = readText(w.data, 0, NAME);
    }
    return items;
  }

  // A complete dump reads each user patch as the temporary patch (see the header) and the start of its Common block at 20 nn. Before it
  // is saved, the two are compared, and the patch becomes its blocks and the store message: sent back, it stores itself.
  async function afterFullDump({ results, ctx, send }) {
    const all = (r) => r?.messages ?? [], temps = (r) => all(r).filter((m) => where(m)?.user < 0);
    for (const r of results) {
      const n = r.step?.slot;
      if (n === undefined || !r.count) continue;
      const got = temps(r).map((m) => Uint8Array.from(m)), common = got.find((m) => where(m).at === FIRST.id * 128), user = all(r).find((m) => where(m)?.user === n);
      const ok = got.length === lay.parts.length && common && user && where(common).data.slice(0, HEAD).join() === where(user).data.join();
      r.messages = ok ? [...got, Uint8Array.from(storeMsg(ctx.deviceId, n))] : [];
      r.count = r.messages.length;
    }
    // the patch that played before, with its changes
    const before = (label) => all(results.find((r) => r.label === label)), setupBefore = before('Setup').map(where).find((w) => w?.setup);
    if (!results.some((r) => r.step?.slot !== undefined)) return;
    if (setupBefore) { send(dt1(MODEL, ctx.deviceId, SETUP, Array.from(setupBefore.data.slice(0, 3)))); await sleep(4 * LOAD_TIME); }
    const d = setupBefore && patch.fromSyx(before('Temporary patch').map((m) => Uint8Array.from(m)));
    if (d) for (const m of write(d, ctx.deviceId, TEMP)) send(m);
  }

  // Demo mode answers as the program does (tests/roland-varios-emu.test.js compares the two): values limited and rounded
  // as it keeps them, one block per request, no answer for an address it does not have.
  function simulate() {
    let sys = initSetup(spec.clockInt);
    const hold = (d) => quantise(d);
    const users = range(PATCHES, (i) => {
      const d = init(), demo = spec.demos[i];
      if (demo) { setName(d, demo[0]); for (const [k, v] of Object.entries(demo[1])) { const p = spec.params.find((x) => x.key === k); if (p.nibbles) { d[p.offset] = v >> 4; d[p.offset + 1] = v & 15; } else d[p.offset] = v; } }
      return hold(d);
    });
    let temp = users[0].slice();
    const load = () => { if (sys[0] === STORE_BANK[0] && sys[1] === STORE_BANK[1]) temp = users[sys[2]].slice(); };
    const answer = (addr, bytes) => [dt1(MODEL, 0x10, addr, Array.from(bytes))];
    return {
      handle(m) {
        if (m[0] !== 0xf0) {
          if ((m[0] & 15) !== sys[8]) return null;
          if ((m[0] & 0xf0) === 0xb0 && m[1] === 0) sys[0] = m[2];
          else if ((m[0] & 0xf0) === 0xb0 && m[1] === 32) sys[1] = m[2];
          else if ((m[0] & 0xf0) === 0xc0) { sys[2] = m[1]; load(); }
          return null;
        }
        if (m[2] !== 0x10 && m[2] !== 0x7f) return [];
        if (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, ...IDENTITY, 0xf7]];
        if (!isOurs(m) || checksum(Array.from(m.slice(6, -2))) !== m[m.length - 2]) return [];
        const addr = Array.from(m.slice(6, 10)), a = addrToInt(addr), user = a >= USER && a < USER + PATCHES * SPAN ? Math.floor((a - USER) / SPAN) : -1;
        const inPatch = user >= 0 || (a >= TEMP && a < TEMP + SPAN), rel = user >= 0 ? (a - USER) % SPAN : a - TEMP, part = inPatch ? lay.part(rel >> 7) : null, off = rel & 127;
        if (m[5] === 0x11) {
          const n = addrToInt(Array.from(m.slice(10, 14)));
          if (addr[0] === 1 && !addr[1] && !addr[2] && addr[3] < SETUP_SIZE) return answer(addr, sys.slice(addr[3], addr[3] + n));
          if (!part || off >= part.size || (user >= 0 && !spec.safe.some(([b, at, count]) => b === part.id && off >= at && off + n <= at + count))) return [];
          const d = (user < 0 ? temp : users[user]).slice();
          if (lay.unread !== undefined) d[lay.unread] = 0;
          return answer(addr, d.slice(part.offset + off, part.offset + Math.min(part.size, off + n)));
        }
        if (m[5] !== 0x12) return [];
        const data = m.slice(10, -2);
        if (addr.every((x, i) => x === STORE[i])) { if (data.length > 2 && data[0] === STORE_BANK[0] && data[1] === STORE_BANK[1]) { temp = keptBy(temp); users[data[2]] = temp.slice(); } return []; }
        if (addr[0] === 1 && !addr[1] && !addr[2] && addr[3] < SETUP_SIZE) {
          const before = sys.slice(0, 3).join();
          sys.set(data.slice(0, SETUP_SIZE - addr[3]), addr[3]);
          const t = clamp(((sys[3] & 15) << 12) | ((sys[4] & 15) << 8) | ((sys[5] & 15) << 4) | (sys[6] & 15), 24, 2024);
          sys = Uint8Array.from([sys[0], sys[1], sys[2], 0, t >> 8, (t >> 4) & 15, t & 15, Math.min(1, sys[7]), Math.min(15, sys[8])]);
          if (before !== sys.slice(0, 3).join()) load();
          return [];
        }
        if (!part || off >= part.size || user >= 0) return []; // (nothing is written to 20 nn)
        const d = temp.slice();
        d.set(data.slice(0, part.size - off), part.offset + off);
        temp = hold(d);
        return [];
      },
    };
  }

  const other = program === 'VariOS-8' ? 'VariOS 303' : 'VariOS-8';
  return {
    unitSetup: [
      { name: 'Program', value: `${spec.file} (${program})`, required: true, need: 'this editor: it works only while this program runs in the VariOS.',
        where: 'Power on while you hold [MENU] and [<CURSOR]. Turn [VALUE] to the program, press [ENTER]',
        more: `A normal start runs the VariOS's own program. Not in the list: copy "${spec.file} for VariOS" and ${spec.folder} to its flash drive first.` },
      { name: 'Menu1 MIDI Mode', value: 'Internal', when: 'on the MIDI sockets', need: 'editing through the MIDI sockets while a USB cable is connected.', where: '[MENU], turn [VALUE] to Menu1 MIDI Mode, press [VALUE]', more: 'In PC mode with USB connected, the MIDI sockets belong to the computer. Over USB, use the port "Roland VariOS MIDI" in either mode.' },
    ],
    coverage: spec.coverage,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 20,
    // a request: the time its reply takes on a MIDI cable; a store: the program writes a file; a selected patch: it loads
    gapAfter: (b) => {
      if (!isOurs(b)) return (b[0] & 0xf0) === 0xc0 ? LOAD_TIME : 0;
      if (b[5] === 0x11) return Math.ceil((addrToInt(Array.from(b.slice(10, 14))) + 12) * REPLY_MS) + 5;
      return b[6] === STORE[0] ? STORE_TIME : b[6] === 1 && b[9] < 3 ? LOAD_TIME : 0;
    },
    simulate,
    describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && IDENTITY.every((x, i) => raw[5 + i] === x) ? `VariOS (${program}, ${other}) or V-Synth: all three give this reply` : null),
    speedTest: { target: {
      object: 'patch', label: 'Temporary patch (common)',
      read: (api) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(TEMP + FIRST.id * 128), FIRST.size),
      write: (data, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP + FIRST.id * 128), Array.from(data))],
    } },
    describe: (raw) => {
      if (!isOurs(raw)) return null;
      const w = where(raw), a = Array.from(raw.slice(6, 10)), hex = a.map((x) => x.toString(16).padStart(2, '0')).join(' ');
      if (raw[5] === 0x11) return `VariOS RQ1 ${hex} size ${addrToInt(Array.from(raw.slice(10, 14)))}`;
      if (raw[5] !== 0x12) return null;
      const what = a[0] === STORE[0] ? 'store the temporary patch' : !w?.setup && w?.user === undefined ? '' : w.setup ? 'setup' : w.user < 0 ? 'temporary patch' : `user patch ${slotNo(w.user)}`;
      return `VariOS DT1 ${hex} ${what} (${raw.length - 12} bytes)`;
    },
    recognise, isOwn: (raw) => { if (!isOurs(raw)) return false; const w = where(raw); return !w || mine(w); },
    isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
    libraryItems,
    readFile: (name, bytes) => { const d = readP00(bytes, lay, FW, spec.mfx, init); return d ? [{ object: 'patch', data: d, label: String(name).split(/[\\/]/).pop().replace(/\.p00$/i, '') }] : null; },
    // the first request is also how a scan asks for the program: only this one answers its first block
    fullDump: ['Setup', 'Temporary patch', ...range(PATCHES, (n) => ({
      label: `User patch ${slotNo(n)}`, group: 'User patches', entry: 'User patches', slot: n, expect: lay.parts.length + 1, seconds: spec.seconds,
      accept: (raw) => { const w = where(raw); return w?.user < 0 || w?.user === n; },
      bytes: (ctx) => [selectMsg(ctx.deviceId, n), rq1(MODEL, ctx.deviceId, intToAddr(userPatch(n) + FIRST.id * 128), HEAD), ...askTemp(ctx)],
    }))],
    afterFullDump,
    requests: [
      { label: 'Temporary patch', bytes: askTemp },
      { label: 'Setup', bytes: (ctx) => rq1(MODEL, ctx.deviceId, SETUP, SETUP_SIZE) },
      { label: 'User patch names', bytes: (ctx) => range(PATCHES, (i) => rq1(MODEL, ctx.deviceId, intToAddr(userPatch(i) + FIRST.id * 128), NAME)) },
    ],
    objects: [setup, patch],
    _test: { keptBy, lay, FW, safe: spec.safe, quantise, write, init, simulate, setName, readP00: (b) => readP00(b, lay, FW, spec.mfx, init) },
  };
}
