// Roland RD-600 (1996): stage piano. From its owner's manual alone, MIDI implementation p. 64-72 (fromDocs, docs/devices/roland-rd600.md).
// Model 00 09, addresses of four bytes: 00 system, 01 the setup that plays, 02 nn the 64 setups, 03 nn the 128 tones, 04 nn the tones of the two TX parts.
//
// A part plays a tone by its number; the settings of a tone belong to the tone, not to the part, and a stored setup keeps a copy of them for each part.
// Object data of a setup: the blocks of BLOCKS one after the other, the two TX tones, all 128 tones, and one byte a tone: 1 when its settings are known
// (read from the unit, from a setup or a file, or changed here). Only known tones are sent.
import { rq1, dt1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { CATEGORIES, TONES, FIRST_SET, EFX, REVERBS, DAMP, PEDALS } from './roland-rd600-data.js';
import { rd600Translator } from './roland-rd600-translate.js';

const N = 'RD-600', MODEL = [0, 9], SETUPS = 64, PARTS = 16, range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const at = (a, b = 0, c = 0, d = 0) => (((((a << 7) | b) << 7) | c) << 7) | d;
const SYSTEM = at(0), LIVE = at(1), MEMORY = (i) => at(2, i), TONE_AT = (n) => at(3, n), TX_AT = (n) => at(4, n), EFX_AT = LIVE + at(0, 0, 0x40);

// ------------------------------------------------------------------ texts
const named = (l) => ({ options: l.map((s, i) => [i, s]) }), ONOFF = { ...named(['Off', 'On']), control: 'switch' }, SW = ONOFF;
const signed = (mid, min, max, more) => ({ min, max, format: (v) => `${v > mid ? '+' : ''}${v - mid}`, ...more }), LEVEL = { min: 0, max: 127 };
const PAN = { min: 0, max: 127, format: (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`) };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], KEY = { min: 21, max: 108, control: 'list', format: (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}` };
const CHANNEL = { options: range(16, (i) => [i, String(i + 1)]), control: 'list' }, FIFTY = signed(64, 14, 114);
export const toneNo = (n) => `${n < 64 ? 'A' : 'B'}${((n >> 3) & 7) + 1}${(n & 7) + 1}`, setupNo = (i) => `S${(i >> 3) + 1}${(i & 7) + 1}`;
const TONE_LIST = { options: TONES.map((s, i) => [i, `${toneNo(i)} ${s}`]), control: 'list' };
const hasFeedback = (i) => i > 5; // Delay and Pan delay

// ------------------------------------------------------------------ the blocks: [offset, label, card, first value, look]
const KEYS = (part) => [
  [1, 'Lowest key', part, 21, KEY], [0, 'Highest key', part, 108, KEY], [4, 'Transpose', part, 64, signed(64, 16, 112, { help: 'Semitones.' })], [2, 'Velocity sensitivity', part, 127, signed(64, 1, 127)], [3, 'Velocity maximum', part, 127, { min: 1, max: 127 }],
  [5, 'Part', part, 0, { ...SW, help: 'For the keyboard mode Layer.' }], [6, 'Part in a split', part, 1, { ...SW, help: 'For the keyboard mode Split.' }], [7, 'Damper pedal', part, 1, SW], [8, 'FC 1 pedal', part, 1, SW], [9, 'FC 2 pedal', part, 1, SW], [10, 'Modulation lever', part, 1, SW], [11, 'Bend lever', part, 1, SW],
];
const INT = ['INT upper', 'INT lower'], TX = ['TX upper', 'TX lower'];
const COMMON = [
  [0, 'Key touch', 'Keyboard', 1, named(['Light', 'Medium', 'Heavy'])], [1, 'Keyboard mode', 'Keyboard', 0, named(['Layer', 'Split'])], [2, 'Transpose on', 'Keyboard', 0, SW], [3, 'Transpose', 'Keyboard', 64, signed(64, 28, 100, { help: 'Semitones, for all parts.' })],
  [4, 'EFX of', 'Effects on and off', 0, { ...named(INT), help: 'The part whose tone sets the EFX.' }], [5, 'EFX for INT upper', 'Effects on and off', 1, SW], [6, 'EFX for INT lower', 'Effects on and off', 0, SW], [7, 'Equalizer', 'Effects on and off', 0, { ...SW, help: 'The bands are the sliders on the unit.' }], [8, 'Reverb', 'Effects on and off', 1, SW], [9, 'Chorus', 'Effects on and off', 1, SW],
];
const RX = [
  [1, 'Level', 'Part', 100, LEVEL], [2, 'Receive', 'MIDI', 1, SW], [3, 'Channel', 'MIDI', 0, CHANNEL], [4, 'Program changes', 'MIDI', 1, SW], [5, 'Modulation', 'MIDI', 1, SW], [6, 'Volume', 'MIDI', 1, SW], [7, 'Hold 1', 'MIDI', 1, SW], [8, 'Pitch bend', 'MIDI', 1, SW],
];
const EFFECT = [
  [0, 'Type', 'Reverb', 4, { ...named(REVERBS), control: 'list' }], [1, 'Level', 'Reverb', 64, LEVEL], [2, 'Time', 'Reverb', 64, LEVEL], [3, 'HF damp', 'Reverb', 14, { ...named(DAMP), control: 'list', help: 'Cuts the highs above this frequency.' }], [4, 'Delay feedback', 'Reverb', 32, { ...LEVEL, help: 'For the types Delay and Pan delay.' }],
  [5, 'Level', 'Chorus', 64, LEVEL], [6, 'Rate', 'Chorus', 30, LEVEL], [7, 'Depth', 'Chorus', 40, LEVEL], [8, 'Pre delay', 'Chorus', 20, LEVEL], [9, 'Feedback', 'Chorus', 0, LEVEL], [10, 'Output', 'Chorus', 0, { ...named(['Mix', 'Reverb', 'Mix and reverb']), control: 'list' }],
];
const TX_PART = (part) => [
  ...KEYS(part), [12, 'Channel', part, 0, { options: [...CHANNEL.options, [16, 'As the INT part']], control: 'list' }], [15, 'Level', part, 100, LEVEL],
  [13, 'Send program changes', part, 0, SW], [14, 'Program number', part, 0, { options: range(128, (i) => [i, String(i + 1)]), control: 'list' }], [16, 'Send bank select', part, 0, SW], [17, 'Bank MSB', part, 0, { ...LEVEL, input: 'number' }], [18, 'Bank LSB', part, 0, { ...LEVEL, input: 'number' }],
];
const TONE = [
  [0, 'Pan', 'Tone', 64, PAN], [1, 'Coarse tune', 'Tone', 64, signed(64, 16, 112)], [2, 'Fine tune', 'Tone', 64, FIFTY], [3, 'Reverb send', 'Tone', 40, LEVEL], [4, 'Chorus send', 'Tone', 0, LEVEL], [5, 'Bend up', 'Tone', 2, { min: 0, max: 12, format: (v) => `+${v}` }], [6, 'Bend down', 'Tone', 62, signed(64, 16, 64)],
  [7, 'Attack', 'Envelope', 64, FIFTY], [8, 'Decay', 'Envelope', 64, FIFTY], [9, 'Release', 'Envelope', 64, FIFTY], [10, 'Brightness', 'Envelope', 64, FIFTY],
  [11, 'Type', 'EFX', 40, { options: EFX.map(([s], i) => [i, `${i + 1} ${s}`]), control: 'list' }], [12, 'EFX level', 'EFX', 100, { ...LEVEL, help: 'At 0 a part with EFX has no sound.' }], [13, 'Rate / sens', 'EFX', 64, signed(64, 0, 127)], [14, 'Depth / level', 'EFX', 64, signed(64, 0, 127)],
];
const TX_NAMES = [['Pan', 64, PAN], ['Coarse tune', 64, signed(64, 16, 112)], ['Fine tune', 64, FIFTY], ['Reverb send', 40, LEVEL], ['Chorus send', 0, LEVEL], ['Bend range', 2, { min: 0, max: 12, format: (v) => String(v) }], ['Attack', 64, FIFTY], ['Decay', 64, FIFTY], ['Release', 64, FIFTY], ['Brightness', 64, FIFTY]];
const TX_TONE = TX_NAMES.flatMap(([s, first, look], i) => [[10 + i, `Send ${s.charAt(0).toLowerCase()}${s.slice(1)}`, 'Sent with the setup', 0, { ...SW, keepNext: true, lineStart: true }], [i, s, 'Sent with the setup', first, look]]);
const RX_SIZE = 9, TONE_SIZE = 15, TX_SIZE = 20;

/** The blocks of a setup: [address in the setup, bytes, rows, page section, key]. */
const BLOCKS = [
  { at: 0, size: 10, rows: COMMON, section: 'play', key: 'c' }, ...range(2, (n) => ({ at: at(0, 0, 0x10 + n), size: 13, rows: KEYS(INT[n]), section: 'play', key: `i${n}` })), ...range(2, (n) => ({ at: at(0, 0, 0x12 + n), size: 19, rows: TX_PART(TX[n]), section: `t${n}`, key: `t${n}` })),
  ...range(PARTS, (n) => ({ at: at(0, 0, 0x20 + n), size: RX_SIZE, rows: RX, section: `p${n}`, key: `p${n}` })), { at: at(0, 0, 0x30), size: 11, rows: EFFECT, section: 'fx', key: 'fx' },
];
let end = 0;
for (const b of BLOCKS) { b.offset = end; end += b.size; }
const TX_OFF = end, TONES_OFF = TX_OFF + 2 * TX_SIZE, KNOWN = TONES_OFF + 128 * TONE_SIZE, SIZE = KNOWN + 128;
const [INT_AT, RX_OFF, FX_OFF] = [[BLOCKS[1].offset, BLOCKS[2].offset], BLOCKS[5].offset, BLOCKS.at(-1).offset];
const partOf = (d, n) => Math.min(d[INT_AT[n] + 12], 15), rxAt = (n) => RX_OFF + RX_SIZE * n, toneOf = (d, part) => d[rxAt(part)] & 127, toneAt = (n) => TONES_OFF + TONE_SIZE * n;
/** The tone that sets the EFX now. */
const efxTone = (d) => toneOf(d, partOf(d, d[4] & 1));

// ------------------------------------------------------------------ the parameters
const say = (ctx, address, bytes) => dt1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(address), Array.from(bytes, (x) => x & 127)), ask = (ctx, address, size) => rq1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(address), size);
const live = (address, offset) => (_v, ctx, d) => say(ctx, address, [d[offset]]);
const make = (row, base, address, key, section, more) => { const [o, label, group, first, look] = row; return { key: `${key}_${o}`, label, group, section, offset: base + o, default: first, ...look, send: live(address + o, base + o), ...more }; };
const params = [];
for (const b of BLOCKS) {
  const n = Number(b.key.slice(1)), isPart = /^p/.test(b.key), isInt = /^i/.test(b.key);
  if (isInt) params.push({ key: `${b.key}_12`, label: 'Plays', group: INT[n], section: 'play', offset: b.offset + 12, default: n, options: range(PARTS, (i) => [i, `Part ${i + 1}`]), control: 'list', send: live(LIVE + b.at + 12, b.offset + 12), dynamic: (d) => ({ options: range(PARTS, (i) => [i, `Part ${i + 1}: ${TONES[toneOf(d, i)]}`]) }) });
  if (isPart) params.push({ key: `${b.key}_0`, label: 'Tone', group: 'Part', section: b.section, offset: b.offset, default: 0, ...TONE_LIST, relayout: true, send: live(LIVE + b.at, b.offset) });
  for (const row of b.rows) params.push(make(row, b.offset, LIVE + b.at, b.key, b.section, b.key === 'fx' && row[0] === 4 ? { dynamic: (d) => ({ hidden: !hasFeedback(d[FX_OFF]) }) } : b.key === 'fx' && !row[0] ? { relayout: true } : {}));
  // the settings of the tone this part plays: two parts with one tone share them
  if (isPart) for (const [o, label, group, first, look] of TONE) {
    const place = (d) => toneAt(toneOf(d, n)) + o;
    params.push({ key: `${b.key}t${o}`, label, group, section: b.section, offset: TONES_OFF, bytes: 128 * TONE_SIZE + 128, default: first, ...look, get: (d) => d[place(d)], set: (d, v) => { d[place(d)] = v; d[KNOWN + toneOf(d, n)] = 1; }, ...(o === 11 ? { relayout: true } : {}),
      send: (v, ctx, d) => [say(ctx, TONE_AT(toneOf(d, n)) + o, [v]), ...(o > 10 && toneOf(d, n) === efxTone(d) ? [say(ctx, EFX_AT + o - 11, [v])] : [])],
      ...(o > 12 ? { dynamic: (d) => { const t = Math.min(d[toneAt(toneOf(d, n)) + 11], 40); return t === 40 ? { hidden: true } : { label: EFX[t][o - 12] }; } } : {}) });
  }
}
for (const n of [0, 1]) for (const row of TX_TONE) params.push(make(row, TX_OFF + TX_SIZE * n, TX_AT(n), `x${n}`, `t${n}`));

const LIMITS = params.filter((p) => !p.set).map((p) => [p.offset, p.min ?? 0, p.max ?? p.options.length - 1, p.default]);
const TONE_FIRST = new Uint8Array(TONE_SIZE), TONE_LIMITS = TONE.map(([o, , , first, look]) => { TONE_FIRST[o] = first; return [o, look.min ?? 0, look.max ?? look.options.length - 1, first]; });
/** Every value inside its range. */
function safe(data) {
  const d = new Uint8Array(SIZE); d.set(Uint8Array.from(data).slice(0, SIZE));
  for (const [o, min, max, first] of LIMITS) if (d[o] < min || d[o] > max) d[o] = first;
  for (let n = 0; n < 128; n++) { d[KNOWN + n] = d[KNOWN + n] ? 1 : 0; for (const [o, min, max, first] of TONE_LIMITS) { const x = toneAt(n) + o; if (!d[KNOWN + n] || d[x] < min || d[x] > max) d[x] = first; } }
  return d;
}
function init() {
  const d = new Uint8Array(SIZE); for (const [o, , , first] of LIMITS) d[o] = first;
  for (let n = 0; n < 128; n++) d.set(TONE_FIRST, toneAt(n));
  for (let n = 0; n < PARTS; n++) { d[rxAt(n)] = n === 9 ? FIRST_SET : 0; d[rxAt(n) + 3] = n; }
  d[rxAt(1)] = 32; d[INT_AT[0] + 5] = 1; d[BLOCKS[4].offset + 12] = 1; for (const n of [0, 1]) d[BLOCKS[3 + n].offset + 6] = 0;
  return d;
}
/** The unit gives a setup no name: the tones of the INT parts that are on stand for it. */
const isOn = (d, n) => !!d[INT_AT[n] + (d[1] ? 6 : 5)], title = (d) => { const on = [0, 1].filter((n) => isOn(d, n)); return (on.length ? on : [0]).map((n) => TONES[toneOf(d, partOf(d, n))]).join(' + '); };

// ------------------------------------------------------------------ reading and writing. A place: [address, bytes, put(d, bytes from o), take(d)]
const plain = (address, offset, size) => ({ address, size, put: (d, o, x) => d.set(x, offset + o), take: (d) => d.slice(offset, offset + size) });
const tonePlace = (address, number, size = TONE_SIZE, from = 0, mark = true) => ({ address, size, put: (d, o, x) => { const n = number(d); d.set(x, toneAt(n) + from + o); if (mark) d[KNOWN + n] = 1; }, take: (d) => d.slice(toneAt(number(d)) + from, toneAt(number(d)) + from + size) });
const BASE = (a) => BLOCKS.map((b) => plain(a + b.at, b.offset, b.size));
const NOW = [...BASE(LIVE), ...range(2, (n) => plain(TX_AT(n), TX_OFF + TX_SIZE * n, TX_SIZE)), ...range(128, (n) => tonePlace(TONE_AT(n), () => n)), tonePlace(EFX_AT, efxTone, 4, 11)];
/** A stored setup: the copies of the tones by part. Two parts with one tone: the part of the keyboard, else the first one, counts. */
const STORED = (i) => [...BASE(MEMORY(i)), ...range(2, (n) => plain(MEMORY(i) + at(0, 0, 0x50 + n), TX_OFF + TX_SIZE * n, TX_SIZE)), ...range(PARTS, (n) => ({ ...tonePlace(MEMORY(i) + at(0, 0, 0x40 + n), (d) => toneOf(d, n)), part: n }))];
const owner = (d, tone) => [partOf(d, 0), partOf(d, 1), ...range(PARTS)].find((p) => toneOf(d, p) === tone);
function lay(places, d, address, bytes) {
  let hit = false;
  for (const p of places) {
    const from = Math.max(0, p.address - address), to = Math.min(bytes.length, p.address + p.size - address);
    if (from < to) { hit = true; if (p.part === undefined || owner(d, toneOf(d, p.part)) === p.part) p.put(d, address + from - p.address, bytes.slice(from, to)); }
  }
  return hit;
}
/** Which places a list of messages holds whole. */
const covers = (places, list) => places.filter((p) => { const have = new Uint8Array(p.size); for (const m of list) for (let i = 0; i < m.data.length; i++) { const k = m.at + i - p.address; if (k >= 0 && k < p.size) have[k] = 1; } return have.every(Boolean); }).length;
const parsed = (raw) => { const m = parseDt1(raw, MODEL, 4); return m?.ok ? { at: addrToInt(m.addr), data: m.data, raw } : null; };
/** The programs come before the tones in every list of places, so the copies find their tones. */
async function readPlaces(api, places) { const d = init(); for (const p of places) lay([p], d, p.address, await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(p.address), p.size)); return safe(d); }
const known = (d, p) => p.address < TONE_AT(0) || p.address >= TX_AT(0) || !!d[KNOWN + ((p.address - TONE_AT(0)) >> 14)];
/** The setup that plays: the tones first, so a part finds its tone ready. Only tones that a part plays and whose settings are known. */
function writeNow(data, ctx) {
  const d = safe(data), used = new Set(range(PARTS, (n) => toneOf(d, n))), isTone = (p) => p.address >= TONE_AT(0) && p.address < TX_AT(0), efx = NOW.at(-1);
  const go = (p) => say(ctx, p.address, p.take(d)), tones = NOW.filter((p) => isTone(p) && used.has((p.address - TONE_AT(0)) >> 14) && known(d, p));
  return [...tones.map(go), ...NOW.filter((p) => p !== efx && !isTone(p)).map(go), ...(d[KNOWN + efxTone(d)] ? [go(efx)] : [])];
}
const writeStored = (i, data, ctx) => { const d = safe(data); return STORED(i).map((p) => say(ctx, p.address, p.take(d))); };
const select = (i, ctx) => say(ctx, SYSTEM, [i]), slotOf = (a) => (a >= MEMORY(0) && a < TONE_AT(0) ? (a - MEMORY(0)) >> 14 : -1);

/** The setups of a list of messages: the stored ones by their number, the one that plays. [{slot (-1: playing), data, msgs, whole}] */
function setupsOf(msgs) {
  const by = new Map();
  for (const raw of msgs) { const m = parsed(raw); if (!m || m.at < LIVE || m.at >= at(5)) continue; const slot = slotOf(m.at); if (!by.has(slot)) by.set(slot, []); by.get(slot).push(m); }
  return [...by].map(([slot, list]) => { const places = slot < 0 ? NOW : STORED(slot), d = init(); for (const m of [...list].sort((a, b) => a.at - b.at)) lay(places, d, m.at, m.data); if (slot < 0) for (const m of list) if (m.at >= EFX_AT && m.at < EFX_AT + 4) lay(places, d, m.at, m.data); return { slot, data: safe(d), msgs: list.map((m) => m.raw), whole: covers(BASE(slot < 0 ? LIVE : MEMORY(slot)), list) === BLOCKS.length }; });
}
const usable = (msgs) => setupsOf(msgs).filter((x) => x.whole);

// ------------------------------------------------------------------ system
const SETUP_LIST = { options: range(SETUPS, (i) => [i, setupNo(i)]), control: 'list', namesFrom: 'setup' };
const SYSTEM_ROWS = [
  [1, 'Master tune', 'Tuning', 64, { min: 1, max: 127, format: (v) => `${(440 + (v - 64) / 5).toFixed(1)} Hz` }], [2, 'MIDI THRU jack', 'MIDI', 0, named(['Thru', 'Out 2'])], [3, 'Control channel on', 'MIDI', 0, { ...SW, help: 'Program changes on the control channel select setups.' }], [4, 'Control channel', 'MIDI', 15, CHANNEL],
  [5, 'FC 1 pedal', 'Pedals', 5, { ...named(PEDALS), control: 'list' }], [6, 'FC 1 polarity', 'Pedals', 0, named(['Standard', 'Reverse'])], [7, 'FC 2 pedal', 'Pedals', 6, { ...named(PEDALS), control: 'list' }], [8, 'FC 2 polarity', 'Pedals', 0, named(['Standard', 'Reverse'])], [9, 'Damper polarity', 'Pedals', 0, named(['Standard', 'Reverse'])],
  ...range(16, (i) => [10 + i, `${i < 8 ? 'A' : 'B'} ${CATEGORIES[i & 7]}`, 'Tones of the category buttons', 0, { options: range(8, (k) => [k, `${k + 1} ${TONES[8 * i + k]}`]), control: 'list' }]),
];
const SYS_SIZE = 26, SYS_PARAMS = [{ key: 's_0', label: 'Setup', group: 'Setup', offset: 0, default: 0, ...SETUP_LIST, send: live(SYSTEM, 0), help: 'The setup selected last.' }, ...SYSTEM_ROWS.map((r) => make(r, 0, SYSTEM, 's'))];
const initSystem = () => { const d = new Uint8Array(SYS_SIZE); for (const p of SYS_PARAMS) d[p.offset] = p.default; return d; };
const safeSystem = (data) => { const d = Uint8Array.from(data).slice(0, SYS_SIZE); for (const p of SYS_PARAMS) if (d[p.offset] < (p.min ?? 0) || d[p.offset] > (p.max ?? p.options.length - 1)) d[p.offset] = p.default; return d; };
const systemOf = (msgs) => { const d = initSystem(); let hit = false; for (const raw of msgs) { const m = parsed(raw); if (m && m.at < SYS_SIZE) { d.set(m.data.slice(0, SYS_SIZE - m.at), m.at); hit = true; } } return hit ? safeSystem(d) : null; };
/** The setup number is left out: sending the settings does not select another setup. */
const writeSystem = (d, ctx) => [say(ctx, SYSTEM + 1, safeSystem(d).slice(1))];

// ------------------------------------------------------------------ simulator
const demoSetup = (i) => { const d = init(), a = (i * 5) % 125, b = (i * 11 + 32) % 125; d[rxAt(0)] = a; d[rxAt(1)] = b; d[INT_AT[1] + 5] = i % 3 === 1 ? 1 : 0; for (const n of new Set(range(PARTS, (p) => toneOf(d, p)))) { d[KNOWN + n] = 1; d[toneAt(n) + 11] = n % 41; d[toneAt(n) + 3] = 30 + (n % 40); } d[FX_OFF] = i % 6; return d; };
function simulate() {
  const st = { system: initSystem(), now: init(), mem: range(SETUPS, demoSetup) };
  st.now.fill(1, KNOWN); const recall = (i) => { const d = Uint8Array.from(st.mem[i]); for (let n = 0; n < 128; n++) if (!d[KNOWN + n]) { d.set(st.now.slice(toneAt(n), toneAt(n) + TONE_SIZE), toneAt(n)); d[KNOWN + n] = 1; } st.now = d; st.system[0] = i; };
  recall(0);
  const placesAt = (a) => (a < LIVE ? [[plain(SYSTEM, 0, SYS_SIZE)], st.system] : slotOf(a) >= 0 && slotOf(a) < SETUPS ? [STORED(slotOf(a)), st.mem[slotOf(a)]] : [NOW, st.now]);
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (st.system[3] && (raw[0] & 15) === st.system[4] && raw[1] < SETUPS) recall(raw[1]); return []; }
    if (raw[0] !== 0xf0) return [];
    if (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 9, 1, 0, 0, 0, 1, 0, 0, 0xf7]];
    if (!isOwn(raw) || raw[2] !== 0x10) return [];
    const m = parsed(raw);
    if (m) { const [places, d] = placesAt(m.at), one = places.filter((p) => m.at >= p.address && m.at + m.data.length <= p.address + p.size); if (one.length) { one[0].put(d, m.at - one[0].address, m.data); if (m.at === SYSTEM) recall(m.data[0]); } return []; }
    if (raw[5] !== 0x11 || raw.length !== 16) return [];
    const a = addrToInt(Array.from(raw.slice(6, 10))), size = addrToInt(Array.from(raw.slice(10, 14))), [places, d] = placesAt(a), p = places.find((x) => x.address === a && x.size >= size);
    return p ? [dt1(MODEL, 0x10, intToAddr(a), Array.from(p.take(d).slice(0, size)))] : [];
  } };
}

// ------------------------------------------------------------------ the definition
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1], isData = (raw) => !!parsed(raw);
const placeName = (a) => (a < LIVE ? 'system' : a >= EFX_AT && a < EFX_AT + 4 ? 'EFX that plays' : a < MEMORY(0) ? 'setup that plays' : a < TONE_AT(0) ? `setup ${setupNo(slotOf(a))}` : a < TX_AT(0) ? `tone ${toneNo((a - TONE_AT(0)) >> 14)} ${TONES[(a - TONE_AT(0)) >> 14]}` : a < at(4, 2) ? `tone of ${TX[(a - TX_AT(0)) >> 14]}` : 'unknown address');
const describe = (raw) => { if (!isOwn(raw)) return null; const m = parsed(raw); if (m) return `Roland ${N}: ${placeName(m.at)} (${m.data.length} bytes)`; return raw[5] === 0x11 ? `Roland ${N} request: ${placeName(addrToInt(Array.from(raw.slice(6, 10))))}` : `Roland ${N}: checksum error`; };
const askPlaces = (places) => (ctx) => places.map((p) => ask(ctx, p.address, p.size));
const TR = rd600Translator({ family: 'roland-rd600', size: SIZE, init, safe, title, INT_AT, partOf, rxAt, toneAt, toneOf, KNOWN, FX_OFF, isOn });
const PART_NAMES = range(PARTS, (i) => `Part ${i + 1}`), CATS = ['piano', 'piano', 'keys', 'organ', 'strings', 'pad', 'bass', 'keys'];

export default {
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, fromDocs: true,
  minGap: 40, // the manual asks for about 40 ms between messages
  speedTest: { target: { object: 'setup', label: 'Setup' } },
  describe, simulate, isOwn, isRequest: (raw) => isOwn(raw) && raw[5] === 0x11, recognise: isData,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 9 && raw[7] === 1 && !raw[8] && !raw[9],
  libraryItems: (msgs) => { const list = usable(msgs), sys = msgs.filter((m) => (parsed(m)?.at ?? SYS_SIZE) < SYS_SIZE); return [...list.map((x) => ({ key: x.slot < 0 ? 'setup' : `s${x.slot}`, label: x.slot < 0 ? 'Setup that plays' : `Setup ${setupNo(x.slot)}`, name: title(x.data), object: 'setup', msgs: x.msgs, data: x.data })), ...(sys.length ? [{ key: 'system', label: 'System', name: '', object: 'system', msgs: sys, data: systemOf(sys) }] : [])]; },
  requests: [{ label: 'System', bytes: (ctx) => ask(ctx, SYSTEM, SYS_SIZE) }, { label: 'Setup that plays', bytes: askPlaces(NOW) }],
  fullDump: [
    { label: 'System', bytes: (ctx) => ask(ctx, SYSTEM, SYS_SIZE), accept: isData, expect: 1, seconds: 0.2 }, { label: 'Setup that plays and tones', bytes: askPlaces(NOW), accept: isData, expect: NOW.length, seconds: 8 },
    ...range(SETUPS, (i) => ({ label: `Setup ${setupNo(i)}`, entry: 'Setups', group: 'Setups', bytes: askPlaces(STORED(i)), accept: isData, expect: STORED(i).length, seconds: 3 })),
  ],
  unitSetup: [
    { name: 'Device ID', value: '17', where: 'EDIT, PAGE buttons: Device ID', need: 'reading and changes.', more: 'Another number works too: set the same device ID on this page, counted from 0 (17 is 16).' },
    { name: 'EDIT button', value: 'off', where: 'EDIT', need: 'changes and storing.', more: 'The unit takes no data in its Edit mode.', required: true },
  ],
  coverage: "Edits the setup that plays with its 16 parts, tones, effects and TX parts, and the system settings, and stores the 64 setups. Built from the owner's manual, not checked on a unit.",
  midiNotes: ['With the control channel on, a program change 1-64 on that channel selects a setup.'],
  objects: [
    {
      key: 'setup', page: 'Setup', icon: '♫', label: 'Setup', size: SIZE, cols: 3, autoLoad: true, init, params, name: title, category: (d) => { const n = toneOf(d, partOf(d, isOn(d, 0) || !isOn(d, 1) ? 0 : 1)); return n >= FIRST_SET ? 'drums' : CATS[(n >> 3) & 7]; }, toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      sections: [{ key: 'play', label: 'Keyboard' }, ...PART_NAMES.map((label, i) => ({ key: `p${i}`, label })), { key: 'fx', label: 'Reverb and chorus' }, ...TX.map((label, i) => ({ key: `t${i}`, label }))],
      groupInfo: { Tone: { note: 'These belong to the tone: every part with this tone has them.' }, Envelope: { note: 'Added to the values of the tone.', envelope: false }, 'Sent with the setup': { note: 'For the instrument at MIDI OUT.', envelope: false }, [INT[0]]: { note: 'Its tone is on the page of the part.' } },
      layout: ['Keyboard', 'Effects on and off', ...INT, 'Part', 'MIDI', 'Tone', 'Envelope', 'EFX', 'Reverb', 'Chorus', ...TX, 'Sent with the setup'].map((group) => ({ group })),
      note: 'The setup that plays: changes are heard at once.', fetch: (api) => readPlaces(api, NOW),
      receive: (raw, data) => { const m = parsed(raw); if (!m || slotOf(m.at) >= 0) return null; const d = Uint8Array.from(data); return lay(NOW, d, m.at, m.data) ? safe(d) : null; },
      sendAll: { label: `Send to the ${N}`, title: 'The setup that plays and the tones of its parts', memory: false, build: writeNow },
      toSyx: (d, ctx) => writeNow(d, ctx).flat(), fromSyx: (msgs) => usable(msgs)[0]?.data ?? null,
      generator: { exclude: ['Keyboard', 'Effects on and off', ...INT, ...TX, 'Sent with the setup', 'MIDI', 'Tone'], parts: [{ key: 'parts', label: 'Parts', sections: PART_NAMES.map((_, i) => `p${i}`) }, { key: 'fx', label: 'Effects', sections: ['fx'] }] },
      multi: { page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => PART_NAMES[i], on: (i, d) => !!d[rxAt(i) + 2], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Receive', params: ['Receive'] }] },
      slots: {
        label: 'Setups', banks: [[0, 'Setups']], count: SETUPS, slotLabel: (_b, i) => setupNo(i), name: title, writable: () => true, scannable: () => true, recall: (_b, i, ctx) => select(i, ctx),
        fetch: (api, _b, i) => readPlaces(api, STORED(i)), fetchName: async (api, _b, i) => { const s = STORED(i), d = await readPlaces(api, [s[0], s[1], s[2]]), more = [...new Set([partOf(d, 0), partOf(d, 1)])]; for (const n of more) lay([s[5 + n]], d, s[5 + n].address, await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(s[5 + n].address), RX_SIZE)); return title(d); },
        store: (_b, i, ctx, data) => writeStored(i, data, ctx), note: () => 'A setup has no name: the list shows its tones.',
      },
    },
    { key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, size: SYS_SIZE, cols: 3, namesFrom: ['setup'], init: initSystem, params: SYS_PARAMS, fetch: async (api) => safeSystem(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(SYSTEM), SYS_SIZE)),
      receive: (raw, data) => { const m = parsed(raw); if (!m || m.at >= SYS_SIZE) return null; const d = Uint8Array.from(data); d.set(m.data.slice(0, SYS_SIZE - m.at), m.at); return safeSystem(d); },
      sendAll: { label: `Send to the ${N}`, memory: false, build: writeSystem }, toSyx: (d, ctx) => writeSystem(d, ctx).flat(), fromSyx: systemOf },
  ],
  _test: { NOW, STORED, SIZE, KNOWN, toneAt, rxAt, FX_OFF, INT_AT, safe, title, select, writeNow, writeStored, ask, say, usable, demoSetup },
};
