// Elektron Analog Heat and Analog Heat MKII (OS 1.22): the bytes of a preset and of the settings, and the unit's messages.
// Everything here was read from the unit's own program; docs/devices/elektron-analog-heat.md tells how.
//
// A dump: F0 00 20 3C <08> 00 <what> 01 01 <slot> <data, seven bytes in eight> <sum, 14 bits> <length, 14 bits> F7.
// The data: "EAHP" (preset) or "EAHS" (settings), u32 size of what follows it, u32 version, u32 CRC-32 of the body, the body.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export const HEAD = [0xf0, 0x00, 0x20, 0x3c], MODEL = 0x08, MODEL_MK2 = 0x0e, RPC = 0x10;
export const DUMP = { slot: 0x53, settings: 0x56, edit: 0x59, settings2: 0x5c };
export const SLOTS = 128; // as the unit counts them: 1 to 128
export const NAME = 32, SOUND_SIZE = 126, SETTINGS_SIZE = 102;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ the values of a preset
/** [key, the unit's name, its place in the unit's own struct, CC, second CC (the low bits), top value, start value, one step on the display, signed].
 *  A value is 16 bits; the display shows it divided by the step. The four gate values have no CC and no page on the unit. */
export const VALUES = [
  ['circuit', 'Circuit Type', 2, 70, 0, 0x700, 0, 256, 0], ['drive', 'Drive', 4, 12, 37, 0x7f00, 0x4000, 256, 0], ['wet', 'Wet Level', 6, 11, 38, 0x7f00, 0x7f00, 256, 0],
  ['mix', 'Dry/Wet Mix', 8, 8, 39, 0x7f00, 0x7f00, 256, 1], ['volume', 'Preset Vol', 10, 7, 0, 0x7f00, 0x6400, 256, 0],
  ['gateThreshold', 'Threshold', 12, 0, 0, 0x7f00, 0x800, 256, 0], ['gateHold', 'Hold', 14, 0, 0, 0x7f00, 0x4000, 256, 0], ['gateRelease', 'Release', 16, 0, 0, 0x7f00, 0x4000, 256, 0], ['gateRange', 'Range', 18, 0, 0, 0x7f00, 0x4000, 256, 0],
  ['eqLow', 'EQ Low', 20, 9, 40, 0x7f00, 0x4000, 256, 1], ['eqHigh', 'EQ High', 22, 10, 41, 0x7f00, 0x4000, 256, 1],
  ['filterType', 'Filter Type', 24, 80, 0, 0xd00, 0x100, 256, 0], ['freq', 'Filter Freq', 26, 74, 42, 0x7f00, 0x7f00, 256, 0], ['freqPan', 'Filter Pan', 28, 79, 49, 0x7f00, 0x4000, 256, 1],
  ['reso', 'Filter Reso', 30, 71, 43, 0x7f00, 0, 256, 0], ['dirt', 'Filter Dirt', 32, 13, 0, 0x7f00, 0, 256, 0],
  ['trigLevel', 'Trig Level', 34, 16, 46, 0x7f00, 0x7f00, 256, 0], ['attack', 'Env Attack', 36, 73, 0, 0x7f00, 0, 256, 0], ['release', 'Env Release', 38, 72, 0, 0x7f00, 0x4000, 256, 0],
  ['filterEnv', 'Filter Env', 40, 14, 44, 0x7f80, 0x4000, 128, 1], ['base', 'Env Base', 42, 17, 0, 0x7f00, 0, 256, 0], ['width', 'Env Width', 44, 18, 0, 0x7f00, 0x7f00, 256, 0],
  ['envDest1', 'Env Dest1', 46, 75, 0, 0x7f00, 0x200, 256, 0], ['envDepth1', 'Env Depth1', 48, 20, 47, 0x7f80, 0x4000, 128, 1], ['envMode', 'Env Mode', 50, 19, 0, 0x7d00, 0x5400, 256, 0],
  ['lfoWave', 'LFO Wave', 52, 83, 0, 0x600, 0, 256, 0], ['lfoSpeed', 'LFO Speed', 54, 22, 0, 0x7f00, 0x6000, 256, 1], ['lfoMult', 'LFO Mult', 56, 23, 0, 0x1700, 0x300, 256, 0],
  ['filterLfo', 'Filter LFO', 58, 15, 45, 0x7f80, 0x4000, 128, 1], ['lfoFade', 'LFO Fade', 60, 24, 0, 0x7f00, 0x4000, 256, 1], ['lfoMode', 'LFO Mode', 62, 25, 0, 0x400, 0, 256, 0],
  ['lfoDest1', 'LFO Dest1', 64, 77, 0, 0x7f00, 0x400, 256, 0], ['lfoDepth1', 'LFO Depth1', 66, 27, 48, 0x7f80, 0x4000, 128, 1], ['lfoStart', 'LFO Start', 68, 26, 0, 0x7f00, 0, 256, 0],
  ['envDest2', 'Env Dest2', 70, 76, 0, 0x7f00, 0xf00, 256, 0], ['envDepth2', 'Env Depth2', 72, 21, 0, 0x7f80, 0x4000, 128, 1], ['lfoDest2', 'LFO Dest2', 74, 78, 0, 0x7f00, 0xe00, 256, 0], ['lfoDepth2', 'LFO Depth2', 76, 28, 0, 0x7f80, 0x4000, 128, 1],
  ['cvADest', 'CV A Dest', 78, 85, 0, 0x7f00, 0xd00, 256, 0], ['cvADepth', 'CV A Depth', 80, 86, 0, 0x7f80, 0x4000, 128, 1], ['exprADest', 'Expr A Dest', 82, 87, 0, 0x7f00, 0x1d00, 256, 0], ['exprADepth', 'Expr A Depth', 84, 88, 0, 0x7f80, 0x4000, 128, 1],
  ['cvBDest', 'CV B Dest', 86, 89, 0, 0x7f00, 0x400, 256, 0], ['cvBDepth', 'CV B Depth', 88, 90, 0, 0x7f80, 0x4000, 128, 1], ['exprBDest', 'Expr B Dest', 90, 91, 0, 0x7f00, 0x1400, 256, 0], ['exprBDepth', 'Expr B Depth', 92, 92, 0, 0x7f80, 0x4000, 128, 1],
].map(([key, name, place, cc, lsb, max, start, step, signed]) => ({ key, name, place, cc: cc || null, lsb: lsb || null, max, start, step, signed: !!signed, at: placeOf(3, place) }));
/** Where version `v` of the stored form keeps a value (null: that version does not have it). Version 0 keeps one byte of each. */
function placeOf(v, place) {
  if (v === 3) return place < 0x46 ? place + 0x20 : place < 0x4e ? place + 0x30 : place + 0x18;
  if (place === 28 || (v < 2 && place > 0x44)) return null;
  if (v === 0) return 0x21 + (place - 2) / 2 - (place > 28 ? 1 : 0);
  if (place < 0x46) return place + (place > 28 ? 0x1e : 0x20);
  return place < 0x4e ? place + 0x2e : place + 0x16;
}
export const valueOf = (key) => VALUES.find((x) => x.key === key);
const byCc = new Map(VALUES.flatMap((x) => [...(x.cc ? [[x.cc, { x, high: true }]] : []), ...(x.lsb ? [[x.lsb, { x, high: false }]] : [])]));

/** The places a source can move, by the unit's own numbers, and which each source can take. */
export const DESTS = { 0: 'None', 2: 'Drive', 3: 'Wet Level', 4: 'Dry/Wet Mix', 5: 'Preset Vol', 10: 'EQ Low', 11: 'EQ High', 13: 'Filter Freq', 14: 'Filter Pan', 15: 'Filter Reso', 16: 'Filter Dirt', 17: 'Trig Level', 18: 'Env Attack', 19: 'Env Release', 20: 'Filter Env', 21: 'Env Base', 22: 'Env Width', 23: 'Env Dest1', 24: 'Env Depth1', 26: 'LFO Wave', 27: 'LFO Speed', 28: 'LFO Mult', 29: 'Filter LFO', 30: 'LFO Fade', 31: 'LFO Mode', 32: 'LFO Dest1', 33: 'LFO Depth1', 34: 'LFO Start', 35: 'Env Dest2', 36: 'Env Depth2', 37: 'LFO Dest2', 38: 'LFO Depth2' };
const SOUND_DESTS = [0, 2, 3, 4, 5, 10, 11, 13, 14, 15, 16], LFO_OWN = [26, 27, 28, 29, 30, 31, 32, 33, 34, 37, 38];
export const ENV_DESTS = [...SOUND_DESTS, ...LFO_OWN], LFO_DESTS = [...SOUND_DESTS, 20, 29], CONTROL_DESTS = Object.keys(DESTS).map(Number);
const destsOf = (key) => (/^env/.test(key) ? ENV_DESTS : /^lfo/.test(key) ? LFO_DESTS : CONTROL_DESTS);

export const raw = (d, x) => (d[x.at] << 8) | d[x.at + 1];
export const put = (d, x, v) => { d[x.at] = (v >> 8) & 255; d[x.at + 1] = v & 255; return d; };
/** The number on the display: "63.99" where the unit shows hundredths, else the whole part. */
export function shown(x, v, whole = !x.lsb) {
  const n = v / x.step - (x.signed ? 0x4000 / x.step : 0);
  if (whole) return String(Math.trunc(n) + 0);
  if (v === (x.signed ? 0x4001 : 1)) return '0.01'; // the unit rounds this one up
  return `${n < 0 ? '-' : ''}${(Math.trunc(Math.abs(n) * 100 + 1e-9) / 100).toFixed(2)}`;
}
/** One value the unit accepts: inside its limits, whole where the unit has whole steps, a place the source can reach. */
export function legal(x, v) {
  const n = clamp(Math.round(Number(v) || 0), 0, x.max);
  if (/Dest\d?$/.test(x.key)) return destsOf(x.key).includes(n >> 8) ? n & 0xff00 : x.start;
  return x.lsb ? n : n & (0x10000 - x.step);
}

// ------------------------------------------------------------------ names
export const NAME_CHAR = (c) => c >= 32 && c < 127;
const text = (d, at, n) => { let s = ''; for (let i = 0; i < n && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s; };
const putText = (d, at, n, s) => { d.fill(0, at, at + n); Array.from(String(s ?? '')).filter((c) => NAME_CHAR(c.charCodeAt(0))).slice(0, n - 1).forEach((c, i) => { d[at + i] = c.charCodeAt(0); }); return d; };
export const nameOf = (d) => text(d, 0, NAME).trimEnd();
export const setName = (d, s) => putText(d, 0, NAME, s);

export function initSound(name = 'INIT PRESET') { const d = new Uint8Array(SOUND_SIZE); for (const x of VALUES) put(d, x, x.start); return setName(d, name); }
export function safeSound(data) {
  const d = Uint8Array.from(data ?? initSound()), o = new Uint8Array(SOUND_SIZE);
  if (d.length !== SOUND_SIZE) throw new Error('This is not an Analog Heat preset.');
  for (const x of VALUES) put(o, x, legal(x, raw(d, x)));
  return setName(o, nameOf(d));
}
/** A stored body of any version, as version 3. What an old version does not have gets the unit's start value. */
export function soundFrom(version, body) {
  if (version === 3) return safeSound(body.slice(0, SOUND_SIZE));
  const d = initSound(''); d.set(body.slice(0, NAME));
  for (const x of VALUES) { const at = placeOf(version, x.place); if (at !== null) put(d, x, version === 0 ? body[at] << 8 : (body[at] << 8) | body[at + 1]); }
  return safeSound(d);
}

// ------------------------------------------------------------------ the settings
/** [key, the unit's name, place in the body, bytes, lowest, highest, start]. Signed where the lowest is under 0. */
export const SETTINGS = [
  ['active', 'Active', 0, 1, 0, 1, 0], ['channels', 'FX on Channels', 1, 1, 0, 2, 0], ['slot', 'Active Preset Slot', 2, 1, -1, 127, -1], ['tempo', 'Internal Tempo', 3, 2, 3600, 36000, 14400],
  ['turbo', 'Turbo Speed', 5, 1, 0, 11, 0], ['channel', 'MIDI Channel', 6, 1, -1, 15, 0], ['outFunc', 'MIDI OUT Port Func', 7, 1, 0, 2, 0], ['thruFunc', 'MIDI THRU Port Func', 8, 1, 0, 2, 0],
  ['inputFrom', 'MIDI Input From', 9, 1, 0, 3, 3], ['outputTo', 'MIDI Output To', 10, 1, 0, 3, 3], ['paramOut', 'Parameter Output Mode', 11, 1, 0, 1, 1], ['clockIn', 'MIDI Clock Receive', 12, 1, 0, 1, 0], ['clockOut', 'MIDI Clock Send', 13, 1, 0, 1, 0],
  ['pcIn', 'Program Change Receive', 14, 1, 0, 1, 0], ['pcOut', 'Program Change Send', 15, 1, 0, 1, 0], ['paramIn', 'Parameter Input Enabled', 16, 1, 0, 1, 0], ['noteIn', 'Note Input Enabled', 17, 1, 0, 1, 0], ['encoder', 'Encoder Destination', 18, 1, 0, 1, 0],
  ['sensitivity', 'Analog Input Sensitivity', 19, 1, 0, 3, 2], ['gateMode', 'Noise Gate Mode', 20, 1, 0, 1, 0],
  ...['A', 'B'].flatMap((p, i) => ['Control Mode:mode:1:0:3:0', 'CV Zero Level:cvZero:2:-5500:5500:0', 'CV Max Level:cvMax:2:-5500:5500:5000', 'Expr Up Level:exprUp:2:-5500:5500:0', 'Expr Down Level:exprDown:2:-5500:5500:5000', 'Footswitch Up Level:footUp:2:-5500:5500:0', 'Footswitch Down Level:footDown:2:-5500:5500:5000', 'Footswitch Dest:footDest:1:0:5:0']
    .map((t, k) => { const [name, key, , lo, hi, start] = t.split(':'); return [`${key}${p}`, name, 21 + 20 * i + 2 * k, 2, Number(lo), Number(hi), Number(start)]; })),
  ['atStart', 'Active At Start', 61, 1, 0, 1, 1], ['analogIo', 'Analog In/Out', 62, 1, 0, 4, 0], ['knobMode', 'Knob Mode', 63, 1, 0, 1, 0], ['usbMode', 'USB Mode', 64, 1, 0, 2, 1],
  ['inChannels', 'Input Channels', 97, 1, 0, 2, 2], ['outChannels', 'Output Channels', 98, 1, 0, 2, 2], ['usbToMain', 'USB to Main', 99, 1, 0, 3, 0], ['usbCc', 'USB CC Mode', 100, 1, 0, 3, 0], ['fxToUsb', 'FX to USB', 101, 1, 0, 5, 5],
].map(([key, name, at, bytes, min, max, start]) => ({ key, name, at, bytes, min, max, start }));
export const UNIT_NAME = { at: 65, size: 32 }; // the name the unit gives over USB
export const setting = (d, x) => { const v = x.bytes === 2 ? (d[x.at] << 8) | d[x.at + 1] : d[x.at], top = x.bytes === 2 ? 0x8000 : 0x80; return x.min < 0 && v >= top ? v - 2 * top : v; };
export const putSetting = (d, x, v) => { const n = clamp(Math.round(Number(v) || 0), x.min, x.max); if (x.bytes === 2) { d[x.at] = (n >> 8) & 255; d[x.at + 1] = n & 255; } else d[x.at] = n & 255; return d; };
export const unitName = (d) => text(d, UNIT_NAME.at, UNIT_NAME.size), setUnitName = (d, s) => putText(d, UNIT_NAME.at, UNIT_NAME.size, s);
export function initSettings() { const d = new Uint8Array(SETTINGS_SIZE); for (const x of SETTINGS) putSetting(d, x, x.start); return setUnitName(d, 'Analog Heat'); }
/** A stored body of any version: versions 0 and 1 end before the last one or two values. */
export function settingsFrom(version, body) {
  const d = initSettings(), had = [100, 101, 102][version]; d.set(body.slice(0, had));
  const o = new Uint8Array(SETTINGS_SIZE); for (const x of SETTINGS) putSetting(o, x, setting(d, x));
  return setUnitName(o, unitName(d));
}

// ------------------------------------------------------------------ dumps
export const pack = (d) => { const o = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); o.push(g.reduce((h, v, k) => (v & 128 ? h | (64 >> k) : h), 0), ...g.map((v) => v & 127)); } return o; };
export const unpack = (d) => { const o = []; for (let i = 0; i < d.length; i += 8) for (let k = 1; k < 8 && i + k < d.length; k++) o.push(d[i + k] | (d[i] & (64 >> (k - 1)) ? 128 : 0)); return Uint8Array.from(o); };
const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], read32 = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const MAGIC = { sound: 0x45414850, settings: 0x45414853 }, WHOLE = { sound: [90, 140, 140, 142], settings: [116, 117, 118] };
const stored = (kind, version, body) => Uint8Array.from([...u32(MAGIC[kind]), ...u32(body.length + 8), ...u32(version), ...u32(crc32(body)), ...body]);
/** What a stored block holds: { kind, data } or null when the unit would not take it. */
export function openStored(b) {
  if (b.length < 16) return null;
  const kind = read32(b, 0) === MAGIC.sound ? 'sound' : read32(b, 0) === MAGIC.settings ? 'settings' : null, version = read32(b, 8), size = read32(b, 4) + 8;
  if (!kind || WHOLE[kind][version] !== size || b.length < size) return null;
  const body = b.slice(16, size);
  if (crc32(body) !== read32(b, 12)) return null;
  return { kind, version, data: kind === 'sound' ? soundFrom(version, body) : settingsFrom(version, body) };
}
function dump(what, slot, block) { const p = pack(block), sum = p.reduce((a, v) => a + v, 0) & 0x3fff, n = p.length + 5; return Uint8Array.from([...HEAD, MODEL, 0, what, 1, 1, slot, ...p, sum >> 7, sum & 127, n >> 7, n & 127, 0xf7]); }
const soundBlock = (d) => stored('sound', 3, safeSound(d));
export const editDump = (d) => dump(DUMP.edit, 0, soundBlock(d));
/** A preset for slot 1 to 127; 0: the first empty slot. */
export const slotDump = (slot, d) => dump(DUMP.slot, slot, soundBlock(d));
export const settingsDump = (d) => dump(DUMP.settings, 0, stored('settings', 2, settingsFrom(2, d)));

// ------------------------------------------------------------------ requests, over USB only
export const OP = { ping: 0x01, version: 0x02, list: 0x53, open: 0x54, read: 0x55, close: 0x56, move: 0x5a, copy: 0x5b, clear: 0x5c, swap: 0x5d };
export const request = (seq, op, data = []) => Uint8Array.from([...HEAD, RPC, 0, ...pack([seq >> 8, seq & 255, 0, 0, op, ...data]), 0xf7]);
const zero = (s) => [...Array.from(s, (c) => c.charCodeAt(0)), 0];
export const path = (slot) => `/presets/${slot}`;
export const body = {
  list: (from, to, used = true) => [...zero('/presets'), ...u32(from), ...u32(to), used ? 1 : 0], open: (slot) => [...zero(path(slot)), ...u32(0x800), 0],
  read: (id) => [...u32(id), ...u32(1)], close: (id) => [...u32(id), ...u32(1)], two: (a, b) => [...zero(path(a)), ...zero(path(b))], one: (a) => zero(path(a)),
};
/** The presets in an answer to a list request: [{ slot, name }], the empty places left out. */
export function listIn(b) {
  const out = []; let i = 13;
  while (i < b.length) { const name = text(b, i, 64); i += name.length + 1; if (i + 14 > b.length) break; const used = b[i + 12]; if (used) out.push({ slot: read32(b, i + 2), name }); i += 14; }
  return out;
}
/** The preset inside the block that a read gives (the unit wraps it for its own librarian). */
export function readIn(b) { for (let i = 0; i + 16 <= b.length; i++) if (read32(b, i) === MAGIC.sound) { const s = openStored(b.slice(i)); if (s) return s.data; } return null; }
export const hasPreset = (b) => b.some((_v, i) => i + 4 <= b.length && read32(b, i) === MAGIC.sound);

/** Take a message apart. kind: 'edit' | 'slot' | 'settings' (with data), 'request', 'answer', or null: not one the unit would take. */
export function parse(m) {
  if (!m || m.length < 9 || HEAD.some((v, i) => m[i] !== v) || m[m.length - 1] !== 0xf7) return null;
  if (m[4] === RPC && m[5] === 0) {
    const b = unpack(m.slice(6, -1)); if (b.length < 5) return null;
    const seq = (b[0] << 8) | b[1], to = (b[2] << 8) | b[3], op = b[4] & 127;
    return b[4] & 128 ? { kind: 'answer', seq, to, op, ok: b[5] === 1, id: read32(b, 6), body: b.slice(5), text: b[5] === 1 ? '' : text(b, 6, 80) } : { kind: 'request', seq, op, body: b.slice(5) };
  }
  if ((m[4] !== MODEL && m[4] !== MODEL_MK2) || m[5] !== 0 || m[7] !== 1 || m[8] !== 1 || m.length < 31) return null;
  const p = m.slice(10, -5), e = m.length, sum = p.reduce((a, v) => a + v, 0) & 0x3fff;
  if (((m[e - 5] << 7) | m[e - 4]) !== sum || ((m[e - 3] << 7) | m[e - 2]) !== p.length + 5) return null;
  const s = openStored(unpack(p)), what = m[6];
  if (!s) return null;
  if (s.kind === 'sound' && what === DUMP.slot) return { kind: 'slot', slot: m[9], data: s.data };
  if (s.kind === 'sound' && what === DUMP.edit && m[9] === 0) return { kind: 'edit', data: s.data };
  if (s.kind === 'settings' && (what === DUMP.settings || what === DUMP.settings2)) return { kind: 'settings', data: s.data };
  return null;
}

// ------------------------------------------------------------------ controllers
const DATA_LOW = 38;
/** The controllers that set one value exactly, or null: then only the whole preset can carry it. The low bits go first
 *  as 0, because the unit refuses a high part that would pass the top with the low bits it still has. */
export function controllers(d, x, channel) {
  const v = raw(d, x), s = 0xb0 | channel, low = v & 255;
  if (!x.cc || (x.lsb ? low & 1 : low || x.step === 128)) return null;
  // Wet Level's low part is controller 38, which the unit takes as data entry of an NRPN and not as this value. An NRPN carries
  // the whole value, but only the lower half of the range fits in it: above that the whole preset goes.
  if (x.lsb === DATA_LOW) return v < 0x4000 ? [[s, 99, 0], [s, 98, x.cc], [s, 6, v >> 7], [s, DATA_LOW, v & 127]] : null;
  return x.lsb ? [[s, x.lsb, 0], [s, x.cc, v >> 8], ...(low ? [[s, x.lsb, low >> 1]] : [])] : [[s, x.cc, v >> 8]];
}
/** A controller the unit sends when a knob moves, taken into the preset: the value's key, or null. */
export function takeController(d, n, v) {
  const c = byCc.get(n); if (!c) return null;
  const was = raw(d, c.x), now = c.high ? (v << 8) | (c.x.lsb ? was & 255 : 0) : (was & 0xff00) | (v << 1);
  put(d, c.x, clamp(now, 0, c.x.max)); return c.x.key;
}
