// Roland A-90EX (1997): master keyboard with the voice board VE-RD1. From its owner's manual alone (fromDocs, docs/devices/roland-a90ex.md).
// Only the sound part is edited: the four internal zones, reverb, chorus, equalizer and the system settings that go with them.
// Everything else of a performance (external zones, effectors, tempo ranges, comments) stays in the data and goes back unchanged.
// Model 7D, addresses of four bytes: 00 00 00 00 system, 00 00 20 00 the performance that plays, 01 nn 20 00 the 64 internal performances.
import { rq1, dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { programList } from '../generic/program-list.js';
import { storeKeeper } from './store-keeper.js';
import { PATCHES, REVERBS, DAMP, MIDS, CONTROLLERS, kindOf } from './roland-a90ex-data.js';
import { a90Translator } from './roland-a90ex-translate.js';

const N = 'A-90EX', MODEL = [0x7d], COUNT = 64, range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const at = (a, b = 0, c = 0, d = 0) => (((((a << 7) | b) << 7) | c) << 7) | d;
const LIVE = at(0, 0, 0x20), MANUAL = at(0, 1, 0x20), MEMORY = (i) => at(1, i, 0x20), CONTROL = at(0, 0, 0x10), CHAIN = (i) => at(1, 0x40 + i, 0x30), NAMES = (i) => at(1, 0x4a + i, 0x40);
export const number = (i) => `${i < COUNT ? 'I' : 'C'}${((i >> 3) & 7) + 1}${(i & 7) + 1}`;

// ------------------------------------------------------------------ the blocks of a performance: [address, bytes, name]
const ZONES = ['A', 'B', 'C', 'D'], BLOCKS = [[0, 161, 'common'], ...ZONES.map((z, i) => [at(0, 0, 2 + i), 90, `external zone ${z}`]), ...ZONES.map((z, i) => [at(0, 0, 6 + i), 95, `internal zone ${z}`]), [at(0, 0, 10), 272, 'comments']];
let SIZE = 0; const OFF = BLOCKS.map(([, n]) => { const o = SIZE; SIZE += n; return o; });
const zone = (n) => OFF[5 + n], FX = 0x1e;
const blockOf = (offset) => OFF.findLastIndex((o) => o <= offset), placeOf = (offset) => { const b = blockOf(offset); return BLOCKS[b][0] + offset - OFF[b]; };

// ------------------------------------------------------------------ messages
const say = (ctx, address, bytes) => dt1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(address), Array.from(bytes, (x) => x & 127)), ask = (ctx, address, size) => rq1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(address), size);
const sayAll = (ctx, address, bytes) => dt1Chunks(MODEL, ctx?.deviceId ?? 0x10, intToAddr(address), Array.from(bytes, (x) => x & 127));
const parsed = (raw) => { const m = parseDt1(raw, MODEL, 4); return m?.ok && m.data.length ? { at: addrToInt(m.addr), data: m.data, raw } : null; };
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0], isData = (raw) => !!parsed(raw);
/** Which performance an address belongs to: -1 the one that plays, -2 the manual one, 0-63 the internal ones, null none. */
function slotOf(a) {
  if (a >= LIVE && a < LIVE + at(0, 0, 0x10)) return -1; if (a >= MANUAL && a < MANUAL + at(0, 0, 0x10)) return -2;
  const i = (a - MEMORY(0)) >> 14, o = (a - MEMORY(0)) & 0x3fff; return a >= MEMORY(0) && i < COUNT && o < at(0, 0, 0x10) ? i : null;
}
const baseOf = (slot) => (slot === -1 ? LIVE : slot === -2 ? MANUAL : MEMORY(slot)), label = (slot) => (slot === -1 ? 'The performance that plays' : slot === -2 ? 'Manual performance' : `Performance ${number(slot)}`);
/** Puts the data of a message into a performance; have marks the bytes that came. */
function lay(d, from, bytes, have) { let hit = false; bytes.forEach((v, i) => { const a = from + i, b = BLOCKS.findLastIndex(([x]) => x <= a); if (b >= 0 && a < BLOCKS[b][0] + BLOCKS[b][1]) { const o = OFF[b] + a - BLOCKS[b][0]; d[o] = v; if (have) have[o] = 1; hit = true; } }); return hit; }
const messages = (d, ctx, base = LIVE) => { const x = safe(d); return BLOCKS.flatMap(([a, n], b) => sayAll(ctx, base + a, x.slice(OFF[b], OFF[b] + n))); };
const asks = (ctx, base) => BLOCKS.map(([a, n]) => ask(ctx, base + a, n));
async function read(api, base) { const d = new Uint8Array(SIZE); for (const [b, [a, n]] of BLOCKS.entries()) d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(base + a), n), OFF[b]); return safe(d); }
const sendList = async (api, list) => { for (const m of list) await api.g.client.send(Uint8Array.from(m)); };

// ------------------------------------------------------------------ the parameters
const named = (l) => ({ options: l.map((s, i) => [i, s]), control: 'list' }), SW = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, LEVEL = { min: 0, max: 127 };
const signed = (min, max, more) => ({ min, max, format: (v) => `${v > 64 ? '+' : ''}${v - 64}`, ...more }), FIFTY = signed(14, 114), PAN = { min: 0, max: 127, format: (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`) };
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], KEY = { min: 0, max: 127, control: 'list', format: (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}` };
const CHANNEL = { options: range(16, (i) => [i, String(i + 1)]), control: 'list' }, PATCH = { options: PATCHES.map((s, i) => [i, `${i + 1} ${s}`]), control: 'list' };
const live = (offset) => (_v, ctx, d) => say(ctx, LIVE + placeOf(offset), [d[offset]]);
const make = (offset, key, text, group, section, first, look, more) => ({ key, label: text, group, section, offset, default: first, ...look, send: live(offset), ...more });
/** A value and the switch that says if it goes to the sound. */
const pair = (o, text, first, look, on = 1) => [[o + 1, `Send ${/^AUX/.test(text) ? text : text.toLowerCase()}`, on, { ...SW, keepNext: true, lineStart: true }], [o, text, first, look]];
const CARDS = {
  Sound: [[0, 'Zone', null, SW], [0x15, 'Patch', 0, { ...PATCH, relayout: true }], [0x16, 'Send patch', 1, SW], [0x52, 'Attack', 64, FIFTY], [0x53, 'Decay', 64, FIFTY], [0x54, 'Release', 64, FIFTY], [0x55, 'Brightness', 64, FIFTY], [0x56, 'Fine tune', 64, { ...FIFTY, help: 'Cents.' }]],
  Level: [...pair(0x0d, 'Volume', 100, LEVEL), ...pair(0x0f, 'Pan', 64, PAN), ...pair(0x11, 'Reverb', 40, LEVEL), ...pair(0x13, 'Chorus', 0, LEVEL)],
  Keyboard: [[1, 'Local keyboard', 1, { ...SW, help: 'Off: the keys of the unit do not play this zone.' }], [7, 'Lowest key', 0, KEY], [8, 'Highest key', 127, KEY], [9, 'Transpose', 64, signed(28, 100, { help: 'Semitones.' })], [0x4e, 'Global transpose', 1, SW], [0x0a, 'Velocity curve', 0, { options: range(7, (i) => [i, String(i + 1)]), control: 'list' }], [0x0b, 'Velocity sensitivity', 96, signed(1, 127, { help: '+32 is standard, 0 always plays at full velocity, below 0 is reversed.' })], [0x0c, 'Velocity maximum', 127, { min: 1, max: 127 }]],
  MIDI: [[6, 'Channel', null, CHANNEL], ...range(4, (i) => [2 + i, `Also to MIDI OUT ${i + 1}`, 0, SW]), [0x19, 'Send bank select', 0, SW], [0x17, 'Bank MSB', 0, { ...LEVEL, input: 'number' }], [0x18, 'Bank LSB', 0, { ...LEVEL, input: 'number' }]],
  Pedals: [[0x51, 'Hold pedal', 1, SW], [0x4f, 'Total volume slider', 1, SW], [0x50, 'Total volume pedal', 1, SW]],
  'Sent values': [...pair(0x57, 'Modulation', 0, LEVEL, 0), ...pair(0x59, 'Aftertouch', 0, LEVEL, 0), ...pair(0x5b, 'Expression', 127, LEVEL, 0), ...pair(0x5d, 'Portamento time', 0, LEVEL, 0), ...pair(0x1a, 'AUX 1', 0, LEVEL, 0), ...pair(0x1c, 'AUX 2', 0, LEVEL, 0)],
  Controllers: CONTROLLERS.flatMap(([text, sw], i) => [[0x1e + 3 * i, `${text} switch`, i > 12 || i === 10 ? 1 : 0, SW], [0x1f + 3 * i, `${text} ${sw ? 'off' : 'low'}`, 0, LEVEL], [0x20 + 3 * i, `${text} ${sw ? 'on' : 'high'}`, 127, LEVEL]]),
};
const HIDE_BACK = { dynamic: (d) => ({ hidden: d[FX] < 6 }) }, GAIN = signed(49, 79, { help: 'dB.' });
const params = [
  ...[[0, 'Type', 'Reverb', 4, { ...named(REVERBS), relayout: true }], [1, 'Level', 'Reverb', 64, LEVEL], [2, 'Time', 'Reverb', 64, LEVEL], [3, 'HF damp', 'Reverb', 14, { ...named(DAMP), help: 'Cuts the highs above this frequency.' }], [4, 'Feedback', 'Reverb', 32, { ...LEVEL, ...HIDE_BACK }],
    [5, 'Level', 'Chorus', 64, LEVEL], [6, 'Rate', 'Chorus', 30, LEVEL], [7, 'Depth', 'Chorus', 40, LEVEL], [8, 'Pre delay', 'Chorus', 20, LEVEL], [9, 'Feedback', 'Chorus', 0, LEVEL], [10, 'Output', 'Chorus', 0, named(['Mix', 'Reverb', 'Mix and reverb'])],
    [11, 'Low gain', 'Equalizer', 64, GAIN], [12, 'Mid gain', 'Equalizer', 64, GAIN], [14, 'Mid frequency', 'Equalizer', 7, named(MIDS)], [13, 'High gain', 'Equalizer', 64, GAIN]].map(([o, text, group, first, look]) => make(FX + o, `fx${o}`, text, group, 'fx', first, look)),
  make(0x19, 'in2', 'MIDI IN 2 plays the voice board', 'Inputs', 'fx', 1, SW), ...ZONES.map((z, n) => make(0x15 + n, `rem${n}`, `MIDI IN 1 plays zone ${z}`, 'Inputs', 'fx', 0, SW)),
  ...ZONES.flatMap((_z, n) => Object.entries(CARDS).flatMap(([group, rows]) => rows.map(([o, text, first, look]) => make(zone(n) + o, `z${n}_${o}`, text, group, `z${n}`, first ?? (o ? n : n ? 0 : 1), look, group === 'Controllers' ? { generator: false } : {})))),
];
// the highest key is never below the lowest one: the other one follows, and both go in one message
for (const n of range(4)) for (const o of [7, 8]) { const p = params.find((x) => x.key === `z${n}_${o}`), lo = zone(n) + 7, hi = lo + 1; Object.assign(p, { offset: lo, bytes: 2, get: (d) => d[lo + o - 7], set: (d, v) => { d[lo + o - 7] = v; if (d[hi] < d[lo]) d[o === 7 ? hi : lo] = v; }, send: (_v, ctx, d) => say(ctx, LIVE + placeOf(lo), [d[lo], d[hi]]) }); }

const LIMITS = params.map((p) => [p.bytes ? p.offset + Number(p.key.slice(-1)) - 7 : p.offset, p.min ?? 0, p.max ?? p.options.length - 1, p.default]);
/** Every value that the editor shows inside its range; the others only as 7 bits. */
function safe(data) {
  const d = new Uint8Array(SIZE); d.set(Uint8Array.from(data, (x) => x & 127).slice(0, SIZE));
  for (const [o, min, max, first] of LIMITS) if (d[o] < min || d[o] > max) d[o] = first;
  for (let i = 0; i < 12; i++) if (d[i] < 32) d[i] = 32;
  for (const n of range(4)) if (d[zone(n) + 8] < d[zone(n) + 7]) d[zone(n) + 8] = d[zone(n) + 7];
  return d;
}
const NAME = 12, name = (d) => String.fromCharCode(...d.slice(0, NAME)).trimEnd(), setName = (d, s) => { for (let i = 0; i < NAME; i++) { const c = String(s).charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; } return d; };
function init() {
  const d = new Uint8Array(SIZE); for (const [o, , , first] of LIMITS) d[o] = first; setName(d, 'New Perform');
  d[0x0d] = 7; d[0x0e] = 8; for (let i = 0; i < 16; i++) d.set([1, 4, 15, 10], 0x61 + 4 * i); // tempo 120, controller tempo 20-250
  for (const n of range(4)) { const e = OFF[1 + n]; d[e + 6] = n; d.set([0, 127, 64, 0, 96, 127, 100], e + 7); d[e + 0x0f] = 64; for (let i = 0; i < 16; i++) d[e + 0x20 + 3 * i] = 127; d[e + 0x56] = 127; }
  return d.fill(32, OFF[9]);
}

// ------------------------------------------------------------------ files, the copy before a store
/** The performances of a list of messages. whole: every byte that the editor shows came. */
function performances(msgs) {
  const by = new Map();
  for (const raw of msgs) { const m = parsed(raw), slot = m && slotOf(m.at); if (!m || slot === null) continue; if (!by.has(slot)) by.set(slot, { slot, d: init(), have: new Uint8Array(SIZE), msgs: [] }); const x = by.get(slot); if (lay(x.d, m.at - baseOf(slot), m.data, x.have)) x.msgs.push(raw); }
  return [...by.values()].map((x) => ({ slot: x.slot, data: safe(x.d), msgs: x.msgs, whole: x.have.every(Boolean) }));
}
const usable = (msgs) => performances(msgs).filter((x) => x.whole);
/** Collects the answer to a request, which can come as several messages. */
function collector(address, size) { const d = new Uint8Array(size), have = new Uint8Array(size); return { d, match: (raw) => { const m = parsed(raw); if (!m || m.at < address || m.at + m.data.length > address + size) return false; d.set(m.data, m.at - address); have.fill(1, m.at - address, m.at - address + m.data.length); return have.every(Boolean); } }; }
const whole = (address, size) => (got) => { const c = collector(address, size); return got.some((m) => c.match(m)); }, inside = (address, size) => (raw) => { const m = parsed(raw); return !!m && m.at >= address && m.at + m.data.length <= address + size; };
const waiting = new Map(), keyParts = (k) => [k >> 4, k & 15], keyPlace = (k) => { const [slot, b] = keyParts(k); return [MEMORY(slot) + BLOCKS[b][0], BLOCKS[b][1]]; };
const keeper = storeKeeper({
  unit: `Roland ${N}`, what: 'part', label: (k) => `${label(k >> 4)}, ${BLOCKS[k & 15][2]}`, ask: (k, ctx) => ask(ctx, ...keyPlace(k)),
  keyOf: (raw) => { const m = parsed(raw), slot = m ? slotOf(m.at) : null; if (slot === null || slot < 0) return null; const o = m.at - MEMORY(slot), b = BLOCKS.findLastIndex(([a]) => a <= o); return slot * 16 + b; },
  answers: (k) => { const c = collector(...keyPlace(k)); waiting.set(k, c); return c.match; }, toStore: (raw, k) => sayAll({ deviceId: raw[2] }, keyPlace(k)[0], waiting.get(k).d),
});
const TR = a90Translator({ size: SIZE, init, safe, title: name, setTitle: setName, zone, fx: FX });

// ------------------------------------------------------------------ system
const SYS = 56, SYS_ROWS = [
  [1, 'Performance', 'Performance', 0, { ...programList({ object: 'performance', count: 128, label: number, slot: (v) => [v < COUNT ? 0 : 1, v % COUNT] }), control: 'list', help: 'I: in the unit. C: on a memory card.' }], [0, 'Mode', 'Performance', 0, named(['Performance', 'Manual', 'Chain'])],
  [0x37, 'Master tune', 'Voice board', 64, { min: 1, max: 127, format: (v) => `${(440 + (v - 64) / 5).toFixed(1)} Hz` }], [0x0e, 'Local control', 'Voice board', 0, { ...named(['On', 'Off']), help: 'Off: the keyboard of the unit does not play the voice board.' }], [0x0d, 'Global transpose', 'Voice board', 64, signed(28, 100, { help: 'Semitones.' })],
  [3, 'Control channel on', 'MIDI', 1, { ...SW, help: 'Program changes on the control channel select performances.' }], [4, 'Control channel', 'MIDI', 15, CHANNEL], ...range(4, (i) => [5 + i, `MIDI OUT ${i + 1}`, 'MIDI', 1, SW]), ...range(4, (i) => [9 + i, `MIDI OUT ${i + 1}`, 'Sequencer control', 1, { ...SW, help: 'Timing clock, start and stop go to this output.' }]),
];
const SYS_PARAMS = SYS_ROWS.map(([o, text, group, first, look]) => ({ key: `s${o}`, label: text, group, offset: o, default: first, ...look, send: (_v, ctx, d) => say(ctx, o, [d[o]]) }));
const initSystem = () => { const d = new Uint8Array(SYS); for (const p of SYS_PARAMS) d[p.offset] = p.default; return d; };
const safeSystem = (data) => { const d = Uint8Array.from(data, (x) => x & 127).slice(0, SYS); for (const p of SYS_PARAMS) if (d[p.offset] < (p.min ?? 0) || d[p.offset] > (p.max ?? p.options.length - 1)) d[p.offset] = p.default; return d; };
function systemOf(msgs) { const c = collector(0, SYS); return msgs.some((m) => c.match(m)) ? safeSystem(c.d) : null; }
/** Mode, performance and chain number are left out: sending the settings does not select another performance. */
const writeSystem = (d, ctx) => [say(ctx, 3, safeSystem(d).slice(3))], fileSystem = (d, ctx) => [say(ctx, 0, safeSystem(d))];

// ------------------------------------------------------------------ simulator
const demo = (i) => { const d = setName(init(), `Demo ${number(i)}`); for (const n of range(4)) { const z = zone(n); d[z] = n <= i % 3 ? 1 : 0; d[z + 0x15] = (i * 7 + n * 41) % 128; d[z + 0x0d] = 127 - 9 * n; d[z + 0x11] = 20 + i; } d[FX] = i % 8; d[OFF[2] + 0x15] = i; setTextAt(d, OFF[9] + 136, `Zone text ${i}`); return d; };
function setTextAt(d, o, s) { [...s].forEach((c, i) => { d[o + i] = c.charCodeAt(0); }); }
function simulate() {
  const st = { system: initSystem(), now: demo(0), manual: init(), mem: range(COUNT, demo), other: new Map() }, recall = (i) => { if (i < COUNT) { st.now = Uint8Array.from(st.mem[i]); st.system[1] = i; } };
  const store = (slot) => (slot === -1 ? st.now : slot === -2 ? st.manual : st.mem[slot]);
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (st.system[3] && (raw[0] & 15) === st.system[4]) recall(raw[1]); return []; }
    if (raw[0] !== 0xf0) return [];
    if (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x1a, 0, 0, 1, 0, 1, 0, 0, 0xf7])];
    if (!isOwn(raw) || raw[2] !== 0x10) return [];
    const m = parsed(raw);
    if (m) { const slot = slotOf(m.at); if (slot !== null) lay(store(slot), m.at - baseOf(slot), m.data); else if (m.at + m.data.length <= SYS) { st.system.set(m.data, m.at); if (m.at <= 1 && m.at + m.data.length > 1) recall(st.system[1]); } else m.data.forEach((v, i) => st.other.set(m.at + i, v)); return []; }
    if (raw[4] !== 0x11 || raw.length !== 15) return [];
    const a = addrToInt(Array.from(raw.slice(5, 9))), size = addrToInt(Array.from(raw.slice(9, 13))), slot = slotOf(a);
    if (slot !== null) { const b = BLOCKS.findIndex(([x, n]) => a - baseOf(slot) === x && size <= n); return b < 0 ? [] : sayAll({}, a, store(slot).slice(OFF[b], OFF[b] + size)).map((x) => Uint8Array.from(x)); }
    return sayAll({}, a, a + size <= SYS ? st.system.slice(a, a + size) : range(size, (i) => st.other.get(a + i) ?? 0)).map((x) => Uint8Array.from(x));
  } };
}

// ------------------------------------------------------------------ the definition
const OTHER = [[CONTROL, 508, 'Controller settings'], ...range(10, (i) => [CHAIN(i), 66, `Chain ${i + 1}`]), ...range(4, (i) => [NAMES(i), 1540, `Program names, user map ${i + 1}`])];
const placeName = (a) => { const slot = slotOf(a); return slot !== null ? label(slot).toLowerCase().replace(/ i(\d\d)$/, ' I$1') : a < SYS ? 'system' : OTHER.find(([x, n]) => a >= x && a < x + n)?.[2].toLowerCase() ?? 'unknown address'; };
const step = (address, size, text, entry) => ({ label: text, entry, group: entry, bytes: (ctx) => ask(ctx, address, size), accept: inside(address, size), expect: whole(address, size), timeout: 3000, seconds: 0.1 + size / 2500 });
const needs = ['sysex', 'reply'], show = (d) => PATCHES[d[zone(range(4).find((n) => d[zone(n)]) ?? 0) + 0x15]];

export default {
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, fromDocs: true, minGap: 40, // the pause is not in the manual: that of the RD-600
  speedTest: { target: { object: 'performance', label: 'Performance' } },
  coverage: 'Edits the sound part of a performance (four internal zones, reverb, chorus, equalizer) and the system settings, and stores the 64 performances. The master keyboard part is kept, not shown. Built from the owner\'s manual, not checked on a unit.',
  unitSetup: [{ name: 'MIDI cable', value: 'MIDI IN 2', where: 'MIDI IN 2 jack', need: 'reading, changes and storing.', required: true, more: 'The manual names this input for data. It does not say which MIDI OUT answers: try OUT 1 first.' }, { name: 'Device ID', value: '17', where: 'Edit mode, E01: Dev ID', need: 'reading and changes.', required: true, more: 'Another number works too: set the same device ID on this page, counted from 0 (17 is 16).' }],
  midiNotes: ['With the control channel on, a program change 1-64 on that channel selects a performance.'],
  describe: (raw) => { if (!isOwn(raw)) return null; const m = parsed(raw); if (m) return `Roland ${N}: ${placeName(m.at)} (${m.data.length} bytes)`; return raw[4] === 0x11 ? `Roland ${N} request: ${placeName(addrToInt(Array.from(raw.slice(5, 9))))}` : `Roland ${N}: checksum error`; },
  simulate, isOwn, isRequest: (raw) => isOwn(raw) && raw[4] === 0x11, recognise: isData,
  // the manual prints the family code as 1A 00 or 7D 00; what follows says A-90 (0) or A-90EX (1)
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && (raw[6] === 0x1a || raw[6] === 0x7d) && raw[7] === 0,
  skipOnSend: (raw) => (!isOwn(raw) || parsed(raw) || raw[4] === 0x11 ? null : 'its checksum is wrong'),
  beforeWrite: (api, msgs, x) => { keeper.kept.saved.clear(); return keeper.beforeWrite(api, msgs, x); },
  libraryItems: (msgs) => { const s = systemOf(msgs); return [...usable(msgs).map((x) => ({ key: x.slot < 0 ? (x.slot === -1 ? 'now' : 'manual') : String(x.slot), label: label(x.slot), name: name(x.data), object: 'performance', msgs: x.msgs, data: x.data })), ...(s ? [{ key: 'system', label: 'System', name: '', object: 'system', msgs: fileSystem(s, {}), data: s }] : [])]; },
  requests: [{ label: 'System', bytes: (ctx) => ask(ctx, 0, SYS) }, { label: 'Performance that plays', bytes: (ctx) => asks(ctx, LIVE) }],
  fullDump: [step(0, SYS, 'System', 'System'), ...[...range(COUNT), -2].flatMap((slot) => BLOCKS.map(([a, n, part]) => step(baseOf(slot) + a, n, `${label(slot)}, ${part}`, slot < 0 ? 'Manual performance' : 'Performances'))), ...OTHER.map(([a, n, text]) => step(a, n, text, 'Controllers, chains and names'))],
  objects: [
    {
      key: 'performance', page: 'Performance', icon: '♫', label: 'Performance', size: SIZE, cols: 4, autoLoad: true, needs, init, params, name, category: (d) => kindOf(d[zone(range(4).find((n) => d[zone(n)]) ?? 0) + 0x15]), ...TR,
      nameField: { length: NAME, get: name, set: (d, s) => setName(d, s), label: 'Name', help: '12 letters, digits and signs', send: (d, ctx) => [say(ctx, LIVE, d.slice(0, NAME))] },
      sections: [...ZONES.map((z, n) => ({ key: `z${n}`, label: `Zone ${z}` })), { key: 'fx', label: 'Effects and inputs' }],
      layout: [...Object.keys(CARDS), 'Reverb', 'Chorus', 'Equalizer', 'Inputs'].map((group) => (group === 'Controllers' ? { group, wide: true, rows: ZONES.flatMap((_z, n) => CONTROLLERS.map(([text], i) => ({ label: text, keys: range(3, (k) => `z${n}_${0x1e + 3 * i + k}`) }))) } : { group })),
      groupInfo: { Sound: { note: 'Attack to brightness are added to the values of the patch.', envelope: false }, 'Sent values': { note: 'Sent when the performance is selected.' }, Controllers: { note: 'What each controller changes is set on the unit.' } },
      note: 'The sound part of the performance that plays. If the sound does not follow a change, press PANIC on the unit.', fetch: (api) => read(api, LIVE),
      receive: (raw, data) => { const m = parsed(raw); if (!m || slotOf(m.at) !== -1) return null; const d = Uint8Array.from(data ?? init()); return lay(d, m.at - LIVE, m.data) ? safe(d) : null; },
      sendAll: { label: `Send to the ${N}`, title: 'The performance that plays (heard, not stored)', memory: false, build: (d, ctx) => messages(d, ctx) }, toSyx: (d, ctx) => messages(d, ctx).flat(), fromSyx: (msgs) => usable(msgs)[0]?.data ?? null,
      actions: [{ label: 'Init', title: 'A plain performance (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, keeper.putBack],
      generator: { exclude: ['Keyboard', 'MIDI', 'Pedals', 'Sent values', 'Controllers', 'Inputs'], parts: [{ key: 'zones', label: 'Zones', sections: ZONES.map((_, n) => `z${n}`) }, { key: 'fx', label: 'Effects', sections: ['fx'] }] },
      multi: { page: 'MIDI channels', label: 'Zones', count: 4, section: (i) => `z${i}`, partLabel: (i) => `Zone ${ZONES[i]}`, on: (i, d) => !!d[zone(i)], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Patch', params: ['Patch'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Zone', params: ['Zone'] }] },
      slots: {
        label: 'Performances', banks: [[0, 'Internal']], count: COUNT, slotLabel: (_b, i) => number(i), name, needs, storeNeeds: needs, scannable: () => true, writable: () => true,
        note: () => 'Edit and Play send the performance to the one that plays.', recall: () => [], play: async (api, _b, i) => { for (const m of messages(await read(api, MEMORY(i)), api.ctx)) await api.send(m); },
        fetch: async (api, _b, i) => { const d = await read(api, MEMORY(i)); await sendList(api, messages(d, api.ctx)); return d; },
        fetchName: async (api, _b, i) => String.fromCharCode(...(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(MEMORY(i)), NAME)).map((c) => (c < 32 ? 32 : c))).trimEnd(),
        store: (_b, i, ctx, d) => messages(d, ctx, MEMORY(i)), storeQuestion: (_b, i, _ctx, d) => `Store "${name(d)}" in ${number(i)}, replacing what it holds? The editor copies the old performance first, then reads the new one back and compares.`,
        stored: async (api, _b, i, d) => { const x = await read(api, MEMORY(i)), y = safe(d); return x.every((v, k) => v === y[k]); },
      },
    },
    { key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, needs, size: SYS, cols: 3, namesFrom: ['performance'], init: initSystem, params: SYS_PARAMS, note: 'The unit keeps changes at once.', fetch: async (api) => safeSystem(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(0), SYS)),
      receive: (raw, data) => { const m = parsed(raw); if (!m || m.at + m.data.length > SYS) return null; const d = Uint8Array.from(data ?? initSystem()); d.set(m.data, m.at); return safeSystem(d); },
      sendAll: { label: `Send to the ${N}`, title: 'Replaces the system settings', memory: true, question: `Replace the system settings of the ${N}?`, build: writeSystem }, toSyx: (d, ctx) => fileSystem(d, ctx).flat(), fromSyx: systemOf },
  ],
  _test: { SIZE, OFF, BLOCKS, FX, zone, safe, name, messages, asks, ask, say, demo, usable, systemOf, MEMORY, LIVE, show, OTHER, slotOf, keeper },
};
