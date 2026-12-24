// Akai S700 and X7000 (1986-87): 6 or 16 sounds of 12-bit samples, 32 programs of key ranges. One design and one
// protocol, read from their own code (S700 v1.6 and v2.1, X7000 v1.2 and v1.6, 16 KB, Z80) and checked by running it
// (tools/akai/s700_machine.mjs, check_s700.mjs); docs/devices/akai-s700.md. akai-s700.js and akai-x7000.js are made here.
//
//   F0 47 0c 01 41 00 00 F7         ask for the MIDI settings;  ... 08 41 00 00 <12 values> xx F7: the settings
//   F0 47 0c 04 41 nn 00 F7         ask for sound nn (0-15);    ... 0A 41 nn 00 <32 x 4 program values, 27 of the sound> xx F7
//     each value as its low 7 bits, then bit 7; xx: the XOR of them all. Taken without an answer; a sound it has not
//     stays silent. c: its MIDI channel, any while it is on Omni.
//   F0 7E 00 nn 00 F7               ask for the wave of sound nn, from its Start to its End
//   F0 7E 01 nn 00 0C <period 3> <length 3> <loop start 3> <loop end 3> type {number, 60 words, xx} F7
//     one long message each way, the Sample Dump Standard's forerunner. The sender waits for F0 7E 7F F7 after the header and
//     after each packet, inside its message; 7E: again, 7D: stop.
//
// The browser sees that message only when it is whole, so the "go on"s are sent by the clock, slower than the packets.
//
// X7000 OS 1.2 loses bit 7 of every value it receives (1.6 does not): sent as it is, a sound would turn its triggers on
// and the settings Omni off. A value whose second byte is above 1 is skipped by every version, so to such a unit the
// values from 128 up go out as skipped and stay as they are on it (st.lossy, found with a byte the unit does not use).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';
import { ask, sleep, wireMs, wordAt, putWord, peakOf, waveCard } from './akai-sampler-common.js';
import { importSample, saveSample, wordsText } from './akai-wav.js';
import { toB64, fromB64 } from '../../core/sample/keep.js';

export const SOUNDS = 16, PROGRAMS = 32, SOUND_SIZE = 155, SYSTEM_SIZE = 12, PROGRAM_SIZE = 4 * SOUNDS, MAX_WORDS = 32752;
const B = 128, FAMILY = 'akai-s700', PACK = 60, HEAD = 9; // B: the sound's own 27 values follow the programs'
const ACK_GAP = 45; // ms; a packet takes 39 ms on the cable, and the unit holds 31 answers

// ------------------------------------------------------------------ messages
const xor = (l) => l.reduce((a, b) => a ^ b, 0), pairs = (d) => [...d].flatMap((v) => (v < 0 ? [0, 2] : [v & 127, v >> 7])); // -1: leave the unit's
const careful = (d) => [...d].map((v) => (v > 127 ? -1 : v));
const msg = (ch, op, n, data = null) => { const p = data ? pairs(data) : []; return Uint8Array.from([0xf0, 0x47, ch, op, 0x41, n, 0, ...p, ...(data ? [xor(p)] : []), 0xf7]); };
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[4] === 0x41 && b[2] < 16 && b[5] < SOUNDS && [1, 4, 5, 6, 8, 10].includes(b[3]);
export const isWave = (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[2] === 1 && b[3] < SOUNDS && b[4] === 0 && b.length > 20 && (b.length - 20) % (2 * PACK + 2) === 0;
const isAnswer = (b) => b?.length === 4 && b[1] === 0x7e && b[2] >= 0x7d;
export const systemMsg = (d, ch = 0) => msg(ch, 8, 0, d);
export const soundMsg = (d, n, ch = 0) => msg(ch, 10, n, d);
function valuesOf(b, op, size) {
  if (!isUnit(b) || b[3] !== op || b.length !== 9 + 2 * size) return null;
  if (xor([...b.subarray(7, -2)]) !== b[b.length - 2]) return null;
  if (b.subarray(7, -2).some((v, i) => i & 1 && v > 1)) return null;
  return Uint8Array.from({ length: size }, (_, i) => b[7 + 2 * i] | (b[8 + 2 * i] << 7));
}
export const systemOf = (b) => valuesOf(b, 8, SYSTEM_SIZE);
export const soundOf = (b) => { const d = valuesOf(b, 10, SOUND_SIZE); return d && valid(d) ? d : null; };

// ------------------------------------------------------------------ a wave: 9 bytes (period, loop start, loop end), then the words
const u21 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], at21 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14);
export const wordsOf = (d) => (d.length - HEAD) >> 1;
const wavePart = (d) => d.subarray(HEAD);
/** Nanoseconds a word for key k, as the unit's own table has them (keys 36-77). */
export const periodOf = (k) => Math.round(63704 / 2 ** ((k - 60) / 12));
const keyFor = (ns) => clamp(60 - 12 * Math.log2(ns / 63704), 36, 77);
export function waveMsg(d, n) {
  const words = wordsOf(d), w = wavePart(d), b = [0xf0, 0x7e, 1, n, 0, 12, ...d.subarray(0, 3), ...u21(words), ...d.subarray(3, 9), 0];
  for (let i = 0, k = 0; i < words; i += PACK, k++) {
    let x = 0; b.push(k & 127);
    for (let j = i; j < i + PACK; j++) { const lo = j < words ? w[2 * j] : 0, hi = j < words ? w[2 * j + 1] : 64; b.push(hi, lo); x ^= hi ^ lo; }
    b.push(x);
  }
  return Uint8Array.from([...b, 0xf7]);
}
/** The wave of a dump; null when a packet does not add up. */
export function waveOf(b) {
  if (!isWave(b)) return null;
  const words = at21(b, 9), packs = (b.length - 20) / (2 * PACK + 2);
  if (words < 1 || words > packs * PACK) return null;
  const d = new Uint8Array(HEAD + 2 * words); d.set(b.subarray(6, 9)); d.set(b.subarray(12, 18), 3);
  for (let k = 0; k < packs; k++) {
    const o = 19 + k * (2 * PACK + 2); let x = 0;
    if (b[o] !== (k & 127)) return null;
    for (let j = 0; j < PACK; j++) { const hi = b[o + 1 + 2 * j], lo = b[o + 2 + 2 * j], i = k * PACK + j; x ^= hi ^ lo; if (i < words) { d[HEAD + 2 * i] = lo; d[HEAD + 2 * i + 1] = hi; } }
    if (x !== b[o + 1 + 2 * PACK]) return null;
  }
  return d;
}

// ------------------------------------------------------------------ a sound's values
const AT = { mode: B + 1, start: B + 2, len: B + 4, end: B + 6, loop: B + 8, loopLen: B + 10, speed: B + 12, depth: B + 13, delay: B + 14, filter: B + 15, release: B + 16, level: B + 17, tune: B + 18, key: B + 19, rate: B + 20, reversed: B + 21, velFilter: B + 22, velLevel: B + 23, velRelease: B + 24 };
const w16 = (d, o) => d[o] | (d[o + 1] << 8), put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
const signed = (v) => (v > 127 ? v - 256 : v);
const SHORTEST = 200, minLoop = (d) => (d[AT.mode] === 4 ? 200 : 10); // as its panel and its code keep them
export const points = (d) => ({ start: w16(d, AT.start), end: w16(d, AT.end), loop: w16(d, AT.loop) });
export function setPoints(d, { start, end, loop }, moved = 'start') {
  if (moved === 'end') { end = clamp(end, SHORTEST, MAX_WORDS); start = clamp(start, 0, end - SHORTEST); } else { start = clamp(start, 0, MAX_WORDS - SHORTEST); end = clamp(end, start + SHORTEST, MAX_WORDS); }
  loop = clamp(loop, 0, end - minLoop(d));
  put16(d, AT.start, start); put16(d, AT.end, end); put16(d, AT.loop, loop); put16(d, AT.len, end - start - 1); put16(d, AT.loopLen, end - loop - 1);
}
/** The nearest point below (up: above) whose low byte is under 128, for a unit that loses bit 7. */
const plain = (v, up) => (!(v & 128) ? v : up && (v & 0xff00) + 256 <= MAX_WORDS ? (v & 0xff00) + 256 : (v & 0xff00) | 127);
function plainPoints(d) {
  const p = points(d), start = plain(Math.min(p.start, MAX_WORDS - 700)); let end = plain(p.end);
  if (end - start < SHORTEST) end = plain(start + SHORTEST, true);
  setPoints(d, { start, end, loop: plain(clamp(p.loop, 0, end - minLoop(d))) }, 'end'); return d;
}
/** Values the unit can hold; anything else is not sent. */
export function valid(d) {
  const p = points(d);
  return d.length === SOUND_SIZE && [1, 2, 4, 9].includes(d[AT.mode]) && p.start < p.end && p.loop < p.end && p.end <= 32768 && ['speed', 'depth', 'delay', 'filter', 'release', 'level', 'velFilter', 'velLevel', 'velRelease'].every((k) => d[AT[k]] <= 99) && Math.abs(signed(d[AT.tune])) <= 16;
}
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`; // its C3 is note 60
const KEYS = Array.from({ length: 128 }, (_, n) => [n, `${noteName(n)} (${n})`]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const amount = (group, key, label, help) => ({ group, key, label, offset: AT[key], size: 1, min: 0, max: 99, help });
const point = (key, label, help) => ({ group: 'Points', key, label, offset: 0, size: 1, min: 0, max: MAX_WORDS, control: 'number', input: 'number', generator: false, help, get: (d) => points(d)[key], set: (d, v) => setPoints(d, { ...points(d), [key]: v }, key) });
const MODES = [[1, 'One shot'], [2, 'Looping'], [4, 'Alternating'], [9, 'Drum trigger']];
export const SOUND_PARAMS = [
  { group: 'Points', key: 'mode', label: 'Mode', offset: AT.mode, size: 1, options: MODES, get: (d) => d[AT.mode], set: (d, v) => { d[AT.mode] = v; setPoints(d, points(d)); } },
  point('start', 'Start', 'The word the sound starts at. Start and End are at least 200 words apart'),
  point('end', 'End', 'Where the sound stops or loops. Words after the recording are silent or old'),
  point('loop', 'Loop', 'The loop runs from here to End: at least 10 words, 200 with Alternating'),
  amount('LFO', 'speed', 'Speed', 'Speed of the vibrato'), amount('LFO', 'depth', 'Depth', 'Depth of the vibrato'), amount('LFO', 'delay', 'Delay', 'How long after a key the vibrato comes in'),
  amount('Filter', 'filter', 'Filter', 'Low-pass filter: 99 is open'), amount('Filter', 'velFilter', 'By velocity', 'Vlcty/Fltr: how much playing harder opens the filter'),
  amount('Level', 'level', 'Level', 'How loud the sound is'), amount('Level', 'velLevel', 'By velocity', 'Vlcty/Levl: how much playing harder makes it louder'),
  amount('Release', 'release', 'Release', 'How long a note sounds after the key is let go'), amount('Release', 'velRelease', 'By velocity', 'Vlcty/Rlse: how much velocity changes the release'),
  { group: 'Pitch', key: 'tune', label: 'Tune', offset: AT.tune, size: 1, min: -16, max: 16, format: (v) => `${plus(v * 6.25)} ct`, help: 'PRG TUNE: this sound only, in steps of 6.25 cents', dynamic: (_d, ctx) => (stateOf(ctx).lossy ? { min: 0 } : {}), get: (d) => signed(d[AT.tune]), set: (d, v) => { d[AT.tune] = v & 255; } },
  { group: 'Pitch', key: 'key', label: 'Original key', offset: AT.key, size: 1, options: KEYS, control: 'list', generator: false, help: 'The key that plays the sound at its sampling rate' },
  { group: 'Pitch', key: 'rate', label: 'Sampling rate', offset: AT.rate, size: 1, options: Array.from({ length: 42 }, (_, i) => [36 + i, `${(1e6 / periodOf(36 + i)).toFixed(1)} kHz`]), control: 'list', generator: false, help: 'The rate the original key plays at. A sample sent from here sets it' },
  { group: 'Pitch', key: 'reversed', label: 'Reversed', offset: AT.reversed, size: 1, readOnly: true, generator: false, options: [[0, 'No'], [255, 'Yes']], help: 'Whether Reverse was used on the unit. It turns the wave round in the memory, which MIDI cannot ask for', get: (d) => (d[AT.reversed] ? 255 : 0), set: () => {} },
].map((p) => ({ ...p, sendKey: 'all' })); // every change is the whole sound: one waiting to go out is replaced by the newer
export function initSound(n = 0) { // as the unit starts
  const d = new Uint8Array(SOUND_SIZE); for (let p = 0; p < PROGRAMS; p++) d.set([24, n === 0 && p === 0 ? 99 : 0, 0, 0xbc], 4 * p);
  d.set([n, 2, 0, 0, 0x67, 1, 0x68, 1, 0, 0, 0x67, 1, 50, 0, 64, 99, 30, 75, 0, 60, 48, 0, 0, 50, 0, 0, 0], B);
  return d;
}

// ------------------------------------------------------------------ a program: 4 values for each sound (low key, high key, transpose, trigger)
const S7 = (v) => ((v & 127) > 63 ? (v & 127) - 128 : v & 127);
const PROGRAM_PARAMS = Array.from({ length: SOUNDS }, (_, i) => {
  const o = 4 * i, 
    // lock: what a unit that loses bit 7 cannot take
    see = (lock) => (d, ctx) => { const st = stateOf(ctx); return { hidden: i >= (st.count || SOUNDS), readOnly: !!st.lossy && lock(d) }; }, at = { group: 'Sounds', size: 1, sendKey: `sound${i}`, dynamic: see(() => false) };
  return [
    { ...at, key: `low${i}`, label: 'Low key', offset: o, options: KEYS, control: 'list', get: (d) => d[o] & 127, set: (d, v) => { d[o] = v; } },
    { ...at, key: `high${i}`, label: 'High key', offset: o + 1, options: KEYS, control: 'list', help: 'Below Low key: the sound does not play in this program', get: (d) => d[o + 1] & 127, set: (d, v) => { d[o + 1] = v; } },
    { ...at, key: `trans${i}`, label: 'Transpose', offset: o + 2, dynamic: see((d) => d[o + 2] > 127), min: -60, max: 60, format: (v) => `${plus(v)} st`, help: 'In semitones', get: (d) => clamp(S7(d[o + 2]), -60, 60), set: (d, v) => { d[o + 2] = (d[o + 2] & 128) | (v & 127); } },
    { ...at, key: `fix${i}`, label: 'Constant pitch', offset: o + 2, dynamic: see(() => true), options: [[0, 'Off'], [128, 'On']], help: 'Every key plays the same pitch', get: (d) => d[o + 2] & 128, set: (d, v) => { d[o + 2] = (d[o + 2] & 127) | v; } },
    { ...at, key: `trig${i}`, label: 'Trigger', offset: o + 3, dynamic: see(() => true), options: [[128, 'Off'], [0, 'On']], help: 'TRIGG on the unit', get: (d) => d[o + 3] & 128, set: (d, v) => { d[o + 3] = (d[o + 3] & 127) | v; } },
    { ...at, key: `note${i}`, label: 'Trigger note', offset: o + 3, dynamic: see((d) => d[o + 3] > 127), options: KEYS.slice(24, 97), control: 'list', help: 'The note the trigger plays', get: (d) => clamp(d[o + 3] & 127, 24, 96), set: (d, v) => { d[o + 3] = (d[o + 3] & 128) | v; } },
  ];
}).flat();
export const programFrom = (sounds, p) => { const d = new Uint8Array(PROGRAM_SIZE); for (let i = 0; i < SOUNDS; i++) d.set((sounds[i] || initSound(i)).subarray(4 * p, 4 * p + 4), 4 * i); return d; };
const plays = (d, i) => d[4 * i + 1] >= d[4 * i] && d[4 * i + 1] > 0;
const used = (d) => Array.from({ length: SOUNDS }, (_, i) => i).filter((i) => plays(d, i));

// ------------------------------------------------------------------ talking to it
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { ch: null, count: null, sounds: [], cached: false, before: null, lossy: null });
  return states.get(key);
}
const SHORT = 250, askSound = (api, ch, n) => ask(api, msg(ch, 4, n), (b) => isUnit(b) && b[3] === 10 && b[5] === n, wireMs(319) + SHORT);
/** Ask for the MIDI settings on the channel known, else on each of the sixteen. */
async function askSystem(api, model) {
  const st = stateOf(api.g);
  for (const ch of new Set([...(st.ch === null ? [] : [st.ch]), ...Array(16).keys()])) {
    const r = await ask(api, msg(ch, 1, 0), (b) => isUnit(b) && b[3] === 8, wireMs(33) + SHORT);
    if (!r) continue;
    const d = systemOf(r); if (!d) throw new Error(`The ${model} sent settings that do not add up. Nothing was changed.`);
    st.ch = ch; return d;
  }
  throw new Error(`The ${model} does not answer. Connect its MIDI IN and MIDI OUT, and let it finish sampling or using the disk.`);
}
async function readSound(api, n, model) {
  const st = stateOf(api.g); if (st.ch === null) await askSystem(api, model);
  let r = await askSound(api, st.ch, n); if (!r) { await askSystem(api, model); r = await askSound(api, st.ch, n); }
  if (!r) { if (n >= 6) { st.count = 6; throw new Error(`This ${model} has 6 sounds.`); } throw new Error(`The ${model} does not send sound ${n + 1}.`); }
  const d = soundOf(r); if (!d) throw new Error(`The ${model} sent a sound that does not add up. Read it again.`);
  if (n >= 6) st.count = SOUNDS;
  st.sounds[n] = d;
  if (st.lossy === null) { // does it keep bit 7? Asked with the last byte of the sound, which it stores and does not use
    const only = (v) => msg(st.ch, 10, n, Array.from(d, (_, i) => (i === SOUND_SIZE - 1 ? v : -1)));
    if (!model.startsWith('X')) st.lossy = false;
    else { await api.g.client.send(only(128 | d[SOUND_SIZE - 1])); const t = await askSound(api, st.ch, n), e = t && soundOf(t); await api.g.client.send(only(d[SOUND_SIZE - 1] & 127)); if (e) st.lossy = !(e[SOUND_SIZE - 1] & 128); }
  }
  return Uint8Array.from(d);
}
/** The message for sound n, and what the unit then holds in st.sounds. */
function putSound(st, d, n) {
  const o = Uint8Array.from(d); o[B] = n;
  if (st.lossy) { plainPoints(o); const was = st.sounds[n] || o, m = msg(st.ch ?? 0, 10, n, careful(o)); st.sounds[n] = o.map((v, i) => (v > 127 && ![AT.len, AT.loopLen].includes(i) ? was[i] : v)); return m; }
  st.sounds[n] = o; return soundMsg(o, n, st.ch ?? 0);
}
async function readAll(api, model) {
  const st = stateOf(api.g); let count = 6;
  await askSystem(api, model);
  for (let i = 0; i < count; i++) {
    if (i === 5) { const r = await askSound(api, st.ch, SOUNDS - 1); st.count = count = r ? SOUNDS : 6; } // without the expansion it is silent
    await readSound(api, i, model); api.g.setBusy?.(1, `Reading sound ${i + 1} of ${count}`);
  }
  st.cached = true;
}
/** Read the wave of sound n: the answers to its packets go out by the clock. */
async function readWave(api, n, words, model, title = 'Reading the wave') {
  const g = api.g, packs = Math.ceil(words / PACK), GO = Uint8Array.from([0xf0, 0x7e, 0x7f, 0xf7]), total = (packs + 1) * ACK_GAP;
  let got = null, over = false, t0 = performance.now();
  const answers = () => { // once the request has gone out; two to spare, which it ignores after the end
    t0 = performance.now() + 60;
    if (g.client.sendAt) for (let i = 0; i < packs + 3; i++) g.client.sendAt(GO, t0 + i * ACK_GAP); // timed by the MIDI port: a background tab does not slow them
    else (async () => { await sleep(60); for (let i = 0; i < packs + 3 && !over; i++) { await g.client.send(GO); await sleep(ACK_GAP); } })().catch(() => {});
  };
  const via = { g: { transport: g.transport, client: { send: async (b) => { await g.client.send(b); answers(); } } } };
  const wait = ask(via, Uint8Array.from([0xf0, 0x7e, 0, n, 0, 0xf7]), (b) => isWave(b) && b[3] === n, total + 4000).then((r) => { got = r; over = true; });
  const tick = setInterval(() => { g.setBusy?.(1, `${title}: ${clamp((100 * (performance.now() - t0)) / total, 0, 99)}%`); }, 500);
  try { await wait; } finally { clearInterval(tick); }
  const d = got && waveOf(got);
  if (!d) { if (!got) await g.client.send(Uint8Array.from([0xf0, 0x7e, 0x7d, 0xf7])); throw new Error(got ? 'The wave arrived with errors. Read it again.' : `The ${model} did not send the whole wave. Nothing was changed. Try again with nothing else on its MIDI IN.`); }
  return d;
}
/** Send a wave: true when the unit took every packet. */
async function sendWave(api, d, n) {
  const m = waveMsg(d, n), packs = (m.length - 20) / (2 * PACK + 2); let ok = 0, bad = 0;
  const done = await ask(api, m, (b) => { if (!isAnswer(b)) return false; if (b[2] === 0x7f) ok++; else bad++; return ok + bad > packs || b[2] === 0x7d; }, 3000);
  return !!done && !bad && ok === packs + 1;
}
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }

function translators(model, id) {
  const { get } = paramIO(SOUND_PARAMS), u = (d, k) => get(d, k) / 99;
  const sound = {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc: [{ wave: 'sample:akai-s700', coarse: 0, fine: get(d, 'tune') * 6.25 }], mix: { balance: -1 },
      pitch: { lfo1: u(d, 'depth') }, filter: { type: 'lpf', cutoff: u(d, 'filter'), resonance: 0, envDepth: 0 }, amp: { level: u(d, 'level'), env: { attack: 0, decay: 0, sustain: 1, release: u(d, 'release') } },
      lfo: [{ wave: 'sine', rate: u(d, 'speed'), fade: u(d, 'delay') }], velocity: { on: true, depths: { amp: u(d, 'velLevel'), filter: u(d, 'velFilter') } },
      extra: { family: FAMILY, model: id, sound: toBase64(d), match: hashBytes(d.subarray(B + 1)) },
    }),
    fromCommon(c, base) {
      const d = Uint8Array.from(base?.length === SOUND_SIZE ? base : initSound()), r = emptyReport();
      if (c.extra?.family === FAMILY && c.extra.sound) { d.set(fromBase64(c.extra.sound).subarray(B + 1), B + 1); r.mapped.push('all values of the sound (same family)'); r.dropped.push('the key ranges it had in the programs (those here stay)'); return { data: d, report: r }; }
      const { set } = paramIO(SOUND_PARAMS, r), v = (k, x, what) => { if (Number.isFinite(x)) set(d, k, clamp(x * 99, 0, 99), what); }, o = (c.osc || []).find(Boolean) || {};
      set(d, 'tune', clamp((Number(o.fine) || 0) / 6.25, -16, 16), 'tune'); if ((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0)) r.dropped.push('transpose (the programs hold it)');
      v('filter', c.filter?.cutoff, 'filter cutoff'); v('level', c.amp?.level, 'level'); v('release', c.amp?.env?.release, 'release'); v('depth', Math.abs(c.pitch?.lfo1 ?? 0), 'vibrato depth'); v('speed', c.lfo?.[0]?.rate, 'LFO speed'); v('delay', c.lfo?.[0]?.fade, 'LFO delay');
      const z = c.velocity?.on === false ? {} : c.velocity?.depths || {}; v('velLevel', Math.abs(z.amp ?? NaN), 'velocity to level'); v('velFilter', Math.abs(z.filter ?? NaN), 'velocity to filter');
      r.dropped.push('the waves: it plays the samples it holds');
      if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono (a MIDI setting of the whole unit)');
      if (c.filter?.resonance) r.dropped.push('resonance');
      if (c.filter?.envDepth) r.dropped.push('the filter envelope');
      if (c.amp?.env && (c.amp.env.attack || (c.amp.env.sustain ?? 1) < 1)) r.dropped.push('attack, decay and sustain');
      if (c.filter?.type && c.filter.type !== 'lpf') r.approximated.push(`filter type ${c.filter.type} as low-pass`);
      if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
      if (c.name) r.dropped.push('the name (sounds have numbers only)');
      return { data: d, report: tidy(r) };
    },
  };
  const program = {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts: used(d).map((i) => ({ on: true, name: `Sound ${i + 1}`, channel: 0, program: { number: i }, low: d[4 * i] & 127, high: d[4 * i + 1] & 127, transpose: S7(d[4 * i + 2]) })), extra: { family: `${FAMILY}-program`, model: id, program: toBase64(d), match: hashBytes(d) } }),
    fromCommon(c, base) {
      const d = Uint8Array.from(base?.length === PROGRAM_SIZE ? base : programFrom([], 1)), r = emptyReport();
      if (c.extra?.family === `${FAMILY}-program` && c.extra.program) { d.set(fromBase64(c.extra.program)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
      const parts = (c.parts || []).filter((p) => p && p.on !== false && !p.rhythm);
      for (let i = 0; i < SOUNDS; i++) { const p = parts[i]; if (!p) { d[4 * i + 1] = 0; continue; } d[4 * i] = clamp(p.low ?? 0, 0, 127); d[4 * i + 1] = clamp(p.high ?? 127, 0, 127); d[4 * i + 2] = clamp(Number(p.transpose) || 0, -60, 60) & 127; }
      if (parts.length) { r.mapped.push('key ranges'); r.approximated.push('parts as sounds 1 up: their samples must be loaded there'); }
      if (parts.length > SOUNDS) r.dropped.push('further parts (16 sounds)');
      if (new Set(parts.map((p) => p.channel)).size > 1) r.dropped.push('MIDI channels of the parts');
      return { data: d, report: tidy(r) };
    },
  };
  const wave = {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: waveTitle(d), extra: { family: `${FAMILY}-wave`, model: id, wave: toBase64(d), match: hashBytes(d) } }),
    fromCommon(c, base) {
      const r = emptyReport();
      if (c?.extra?.family === `${FAMILY}-wave` && c.extra.wave) { r.mapped.push('the whole sample'); return { data: fromBase64(c.extra.wave), report: r }; }
      r.dropped.push('samples of another model (they do not translate)'); return { data: Uint8Array.from(base?.length ? base : initWave()), report: r };
    },
  };
  return { sound, program, wave };
}
const same = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
// ------------------------------------------------------------------ WAV files (akai-wav.js)
/** The rates of its own table: the unit takes a sample at any period, and plays it at the nearest of these keys. */
export const RATES = Array.from({ length: 42 }, (_, i) => ({ hz: Math.round(1e9 / periodOf(36 + i)), period: periodOf(36 + i) }));
/**
 * Where a new sound of so many words plays: all of it, or up to the end of its loop. -> { points: { mode, end, loop }, words
 * (at least SHORTEST: silence is added), tell }
 */
export function pointsFor(words, loop) {
  const tell = [], long = Math.max(words, SHORTEST); let mode = 1, end = long, at = 0;
  const kind = loop?.alternate ? 4 : 2, least = kind === 4 ? 200 : 10, size = loop ? loop.end + 1 - loop.start : 0;
  if (loop && size >= least && loop.end + 1 >= SHORTEST) {
    mode = kind; end = loop.end + 1; at = loop.start;
    if (end < words) tell.push('It loops: the part after the loop is stored and does not sound.');
  } else if (loop) tell.push(size < least ? `Its loop is shorter than ${least} words, the shortest of the unit: it becomes One shot.` : `Its loop ends before word ${SHORTEST}, the lowest End of the unit: it becomes One shot.`);
  if (words < long) tell.push(`Silence was added up to ${SHORTEST} words, the shortest sound of the unit.`);
  return { points: { mode, end, loop: at }, words: long, tell };
}
const OWN = SOUND_SIZE - B; // a sound's own values, without the programs'
/** The sound's values for a sample that came with settings. at: the word of the unit's memory the sample began at. */
function withStored(was, now, x, words) {
  const o = Uint8Array.from(was), n = was[B], p = points(Uint8Array.from([...new Uint8Array(B), ...x.sound]));
  o.set(x.sound, B); o[B] = n; o[AT.rate] = now[AT.rate];
  const end = clamp(p.end - x.at, SHORTEST, Math.max(words, SHORTEST));
  setPoints(o, { start: clamp(p.start - x.at, 0, end - SHORTEST), end, loop: Math.max(0, p.loop - x.at) }, 'end'); return o;
}
const waveTitle = (d) => (peakOf(wavePart(d)) > 1 ? `${wordsOf(d)} words, peak ${peakOf(wavePart(d))}%` : 'Silence');

// ------------------------------------------------------------------ demo mode: answers as their OS does
export function initWave(words = 360, key = 48) { const d = new Uint8Array(HEAD + 2 * words); d.set([...u21(periodOf(key)), ...u21(0), ...u21(words)]); for (let i = 0; i < words; i++) putWord(wavePart(d), i, 2048); return d; }
function demoWave(n) {
  const words = [16000, 9000, 6000, 360, 360, 360][n] ?? 360, d = initWave(words, 60), w = wavePart(d); if (n > 2) return d;
  for (let i = 0; i < words; i++) { const e = Math.min(1, i / 60) * Math.exp(-i / [9000, 2500, 900][n]), t = i / 60; putWord(w, i, clamp(2048 + 1800 * e * [0.6 * Math.sin(2 * Math.PI * t) + 0.4 * Math.sin(4 * Math.PI * t + i / 4000), Math.sin(2 * Math.PI * t * (1 + 3 * Math.exp(-i / 400))), Math.sin(i * i * 12.9898) ][n], 0, 4095)); }
  return d;
}
function simulator(count, lossy = false) {
  const st = { system: Uint8Array.from([0, 3, 0, 0x80, 12, 0, 31, 0, 0, 0, 0, 0]), sounds: [], waves: [], count, sending: null, program: 0 };
  for (let i = 0; i < SOUNDS; i++) { st.sounds.push(initSound(i)); st.waves.push(new Uint8Array(2 * MAX_WORDS)); const w = demoWave(i); for (let k = 0; k < MAX_WORDS; k++) putWord(st.waves[i], k, 2048); st.waves[i].set(wavePart(w)); if (i < 3) { const d = st.sounds[i]; d[AT.rate] = 60; setPoints(d, { start: 0, end: wordsOf(w), loop: Math.round(wordsOf(w) / 2) }, 'end'); d.set([i ? 48 + 12 * i : 24, i ? 59 + 12 * i : 59, 0, 0xbc], 0); d.set([24, i ? 0 : 99, 0, 0xbc], 4); d[AT.mode] = i ? 1 : 2; } }
  const take = (b, was) => { const d = Uint8Array.from(was); for (let i = 0; i < d.length && 8 + 2 * i < b.length - 2; i++) if (b[8 + 2 * i] < 2) d[i] = b[7 + 2 * i] | (lossy ? 0 : b[8 + 2 * i] << 7); return d; };
  const hears = (ch) => { const s = st.system; return s[3] & 0x80 || (s[3] & 0x40 ? ch >= s[0] : ch === s[0]); };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { if (b[1] < PROGRAMS && !st.system[5]) { st.program = b[1]; if (st.system[3]) st.system[6] = 31 - b[1]; } return []; }
      if (isAnswer(b)) { const s = st.sending; if (!s) return []; if (b[2] !== 0x7f) { st.sending = null; return []; } if (--s.left) return []; st.sending = null; return [s.msg]; }
      if (b[1] === 0x7e && b[2] === 0 && b.length === 6 && b[3] < st.count) {
        const d = st.sounds[b[3]], p = points(d), n = p.end - p.start, out = new Uint8Array(HEAD + 2 * n), x = d[AT.mode] === 1 ? 0 : Math.max(0, p.loop - p.start);
        out.set([...u21(periodOf(d[AT.rate])), ...u21(x), ...u21(n)]); out.set(st.waves[b[3]].subarray(2 * p.start, 2 * p.end), HEAD);
        st.sending = { left: Math.ceil(n / PACK) + 1, msg: waveMsg(out, b[3]) }; return [];
      }
      if (isWave(b) && b[3] < st.count) {
        const d = waveOf(b), n = b[3], packs = (b.length - 20) / 122, no = Uint8Array.from([0xf0, 0x7e, 0x7e, 0xf7]), go = Uint8Array.from([0xf0, 0x7e, 0x7f, 0xf7]);
        if (d) { const s = st.sounds[n], w = wordsOf(d); st.waves[n].set(wavePart(d)); s[AT.mode] = 2; s[AT.tune] = 0; s[AT.key] = 60; s[AT.rate] = keyFor(at21(d, 0)); s[AT.reversed] = 0; put16(s, AT.start, 0); put16(s, AT.end, w); put16(s, AT.len, w - 1); put16(s, AT.loop, at21(d, 3)); put16(s, AT.loopLen, w - at21(d, 3) - 1); }
        return [...Array(packs).fill(go), d ? go : no];
      }
      if (!isUnit(b) || !hears(b[2]) || b[5] >= st.count) return [];
      if (b[3] === 1 && b[5] === 0) return [msg(st.system[2], 8, 0, st.system)];
      if (b[3] === 4) return [msg(st.system[2], 10, b[5], st.sounds[b[5]])];
      if (b[3] === 8) { const d = take(b, st.system); d[6] = d[3] ? 31 - st.program : 5; d.fill(0, 8); st.system = d; }
      if (b[3] === 10) { const d = take(b, st.sounds[b[5]]); d[B] = b[5]; const p = points(d); put16(d, AT.len, p.end - p.start - 1); put16(d, AT.loopLen, p.end - p.loop - 1); st.sounds[b[5]] = d; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition of either model
export function makeDef({ id, model, keyboard }) {
  const cur = { sound: 0, program: 0, quick: false, g: null, extra: null }, tr = translators(model, id);
  const soundList = (ctx) => Array.from({ length: stateOf(ctx).count || SOUNDS }, (_, i) => [i, `Sound ${i + 1}`]);
  const forget = (...keys) => { for (const k of keys) cur.g?.loadedKeys?.delete(k); };
  const soundTarget = { label: 'Sound', title: `The sound of the ${model} edited here`, options: soundList, value: () => cur.sound, set: (v) => { cur.sound = Number(v); forget('sound', 'wave'); } };
  /** The sound's message: its own values from the page, its key ranges as the unit has them (the Program page's). */
  const soundOut = (d, ctx, n = cur.sound) => { const st = stateOf(ctx), o = Uint8Array.from(d); if (st.sounds[n]) o.set(st.sounds[n].subarray(0, B)); return putSound(st, o, n); };
  const programOut = (d, ctx, list) => { const st = stateOf(ctx); return list.filter((i) => st.sounds[i]).map((i) => { const o = Uint8Array.from(st.sounds[i]); o.set(d.subarray(4 * i, 4 * i + 4), 4 * cur.program); return putSound(st, o, i); }); };
  const warning = (ctx) => (stateOf(ctx).lossy ? `This ${model} has OS 1.2, which cannot take some values over MIDI. Set Tune below 0, triggers, constant pitch, Omni and program change on its panel. Points move in steps.` : null);
  const loadedWave = (g) => (g?.loadedKeys?.has?.('wave') ? g.objectData.wave : null);

  async function fetchWave(api) {
    cur.g = api.g; const n = cur.sound;
    return busy(api, async () => { const s = await readSound(api, n, model), p = points(s); return readWave(api, n, Math.min(p.end, MAX_WORDS) - p.start, model); });
  }
  /** Replace the wave of a sound: its settings and the part overwritten are read first, and the settings put back after. */
  async function replaceWave(api, d, n, title, text, after, checkFirst = false) {
    const words = wordsOf(d), g = api.g, st = stateOf(g);
    if (words < 1 || words > MAX_WORDS || wavePart(d).some((v) => v > 127)) throw new Error(`This is no ${model} sample.`);
    if (!(await api.confirm(title, `${text} Takes up to a minute and a half. Do not play or touch the ${model} meanwhile.`, title))) return;
    await busy(api, async () => {
      const was = await readSound(api, n, model), all = Uint8Array.from(was); let old;
      setPoints(all, { start: 0, end: Math.max(words, points(was).end), loop: 0 }, 'end'); if (st.lossy) setPoints(all, { start: 0, end: plain(points(all).end, true), loop: 0 }, 'end');
      await g.client.send(putSound(st, all, n)); await readSound(api, n, model); // the unit sends from Start to End: open them for the copy
      try { old = await readWave(api, n, points(all).end, model, `Reading sound ${n + 1} first`); } catch (e) { await g.client.send(putSound(st, was, n)); throw e; }
      st.before = { n, sound: was, wave: old };
      g.setBusy?.(1, 'Sending the sample'); let ok = await sendWave(api, d, n); if (!ok) { g.setBusy?.(1, 'Sending the sample again'); ok = await sendWave(api, d, n); }
      if (!ok) throw new Error(`The ${model} did not take the whole sample. Send it again, or use Put back.`);
      const now = await readSound(api, n, model), want = after(now, was), whole = (s) => { const p = points(s); return p.start === 0 && p.end === words; };
      const check = async () => { const back = await readWave(api, n, words, model, 'Checking what it holds'); return wavePart(back).every((v, i) => v === d[HEAD + i]); };
      let good = true; const early = checkFirst && !whole(want) && whole(now); if (early) good = await check(); // the unit sends from Start to End: now it is all of it
      await g.client.send(st.lossy && same(points(now), points(want)) ? msg(st.ch, 10, n, careful(want)) : putSound(st, want, n)); await readSound(api, n, model); forget('sound'); st.waveAt = { n, start: 0, hash: hashBytes(d) };
      if (!early && whole(st.sounds[n])) good = await check();
      api.toast(good ? 'Sent: the unit took every packet.' : 'Read back different. Send again.', good ? 'good' : 'warn', 6000);
    });
  }
  const extraOf = (d) => (cur.extra?.hash === hashBytes(d) ? cur.extra : null);
  const modeText = (m) => MODES.find(([v]) => v === m)?.[1];
  function sendAction(api) {
    const d = Uint8Array.from(api.data), x = extraOf(d), n = cur.sound;
    const text = !x ? '' : x.sound ? ' Its settings (points, tune, LFO, filter, level, release) are replaced with those saved with the WAV file.' : ` Its mode becomes ${modeText(x.points.mode)}, End ${wordsText(x.points.end)}.`;
    return replaceWave(api, d, n, 'Send sample', `Replaces the sample of sound ${n + 1} in the ${model}.${text}`, (now, was) => {
      if (x?.sound) return withStored(was, now, x, wordsOf(d));
      const o = newWave(now, was);
      if (x) { o[AT.mode] = x.points.mode; setPoints(o, { start: 0, end: x.points.end, loop: x.points.loop }, 'end'); }
      return o;
    }, true);
  }
  const newWave = (now, was) => {
    const o = Uint8Array.from(was); for (const k of ['start', 'len', 'end', 'loop', 'loopLen']) put16(o, AT[k], w16(now, AT[k])); // filter, level and the rest stay
    for (const k of ['tune', 'key', 'rate', 'reversed']) o[AT[k]] = now[AT[k]];
    setPoints(o, points(o), 'end'); return o;
  };
  const noWave = (g) => (g.loadedKeys?.has('wave') ? null : 'Read or import a sample first');
  const UNIT = { family: FAMILY, model, words: MAX_WORDS, rates: RATES };
  function saveWav(api) {
    const d = Uint8Array.from(api.data), n = cur.sound, words = wordsOf(d), st = stateOf(api.g), x = extraOf(d), keep = { head: toB64(d.subarray(0, HEAD)) }; let loop = null, p = null;
    const held = st.waveAt?.n === n && st.waveAt.hash === hashBytes(d); // the unit's sound holds this sample: its values as they are now
    if (x?.points && !held) { keep.points = x.points; p = x.points; } else {
      const s = held ? st.sounds[n]?.subarray(B) : x?.sound, at = held ? st.waveAt.start : x?.at ?? 0;
      if (s) { keep.sound = toB64(s); keep.at = at; const q = points(Uint8Array.from([...new Uint8Array(B), ...s])); p = { mode: s[AT.mode - B], end: Math.min(words, q.end - at), loop: Math.max(0, q.loop - at) }; }
    }
    if (p) { if (p.mode === 2 || p.mode === 4) loop = { start: p.loop, end: p.end - 1, ...(p.mode === 4 ? { alternate: true } : {}) }; } else { const l = at21(d, 3); if (l > 0 && l < words) loop = { start: l, end: words - 1 }; }
    saveSample(api, wavePart(d), { ...UNIT, name: `${model} sound ${n + 1}`, rate: Math.round(1e9 / Math.max(1, at21(d, 0))), loop: loop && loop.end > loop.start ? loop : null, keep });
  }
  async function importWav(api) {
    const r = await importSample(api, UNIT); if (!r) return;
    let words = r.d.length >> 1, head, extra = null, tell = [];
    if (r.keep) {
      head = fromB64(r.keep.head);
      const s = r.keep.sound ? fromB64(r.keep.sound) : null, p = r.keep.points;
      if (head.length !== HEAD || head.some((v) => v > 127) || !at21(head, 0) || (s && (s.length !== OWN || !valid(Uint8Array.from([...new Uint8Array(B), ...s])) || !(r.keep.at >= 0))) || (p && (![1, 2, 4].includes(p.mode) || !(p.end >= SHORTEST && p.end <= words) || !(p.loop >= 0 && p.loop < p.end)))) throw new Error('The settings file is damaged.');
      if (s) extra = { sound: s, at: r.keep.at }; else if (p) extra = { points: { mode: p.mode, end: p.end, loop: p.loop } };
    } else {
      const p = pointsFor(words, r.loop); words = p.words; tell = p.tell; extra = { points: p.points };
      head = [...u21(r.rate.period), ...u21(p.points.mode === 1 ? 0 : p.points.loop), ...u21(words)];
    }
    const d = initWave(words); d.set(head); d.set(r.d, HEAD);
    cur.extra = extra && { ...extra, hash: hashBytes(d) };
    const st = stateOf(api.g); if (st.waveAt) st.waveAt.hash = null; // what is on the page now is the file's
    api.setData(d); api.refresh?.();
    api.toast(`Imported "${r.name}". ${[r.text, ...tell].join(' ')} Send sample puts it into the ${model}.`, 'good', 12000);
  }
  async function putBack(api) {
    const b = stateOf(api.g).before; if (!b) { api.toast(`No sample was sent to the ${model} since it was connected.`, 'info', 4000); return; }
    await replaceWave(api, b.wave, b.n, 'Put sample back', `Replaces the sample of sound ${b.n + 1} with the one it had before the last send, with its settings.`, () => b.sound);
  }

  const fact = (key, label, get, help) => ({ key, label, help, group: 'Sample', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(get(d))]] }) });
  const sound = {
    key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', size: SOUND_SIZE, init: () => initSound(cur.sound), params: SOUND_PARAMS, cols: 3, target: soundTarget,
    name: () => '',
    fetch: (api) => { cur.g = api.g; return readSound(api, cur.sound, model); },
    groupInfo: { Points: { wide: true, envelope: false, draw: ({ data, g }) => {
      const s = loadedWave(g), p = points(data);
      if (s && stateOf(g).waveAt?.n === cur.sound) { const o = stateOf(g).waveAt.start, n = wordsOf(s), marks = [[p.start - o, 'Start'], [p.end - o, 'End'], ...(data[AT.mode] & 1 ? [] : [[p.loop - o, 'Loop']])].filter(([v]) => v >= 0 && v <= n); return waveCard(wavePart(s), n, marks); }
      const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'Read the sample (Sample page) to see it here with its points.'; return e;
    } } },
    warning,
    note: `Changes are heard at once. The ${model} forgets them when it is switched off: save them to its disk or in the Branch Library.`,
    sendParam: (p, v, d, ctx) => soundOut(d, ctx),
    sendAll: { memory: true, label: 'Send', title: 'Send these values to the sound selected', build: (d, ctx) => soundOut(d, ctx) },
    toSyx: (d) => soundMsg(d, cur.sound), fromSyx: (msgs) => msgs.map(soundOf).find(Boolean) ?? null,
    generator: { send: 'all', parts: [{ key: 'lfo', label: 'LFO', groups: ['LFO'] }, { key: 'out', label: 'Filter, level, release', groups: ['Filter', 'Level', 'Release'] }, { key: 'pitch', label: 'Tune', groups: ['Pitch'] }, { key: 'mode', label: 'Mode', groups: ['Points'] }] },
    ...tr.sound,
  };
  const program = {
    key: 'program', page: 'Program', icon: '▤', label: 'Program', size: PROGRAM_SIZE, init: () => programFrom([], cur.program), params: PROGRAM_PARAMS, cols: 1,
    target: { label: 'Program', title: 'The program edited here', options: () => Array.from({ length: PROGRAMS }, (_, i) => [i, `Program ${i + 1}`]), value: () => cur.program, set: (v) => { cur.program = Number(v); cur.quick = true; } },
    layout: [{ group: 'Sounds', wide: true, rows: Array.from({ length: SOUNDS }, (_, i) => ({ label: `Sound ${i + 1}`, keys: ['low', 'high', 'trans', 'fix', 'trig', 'note'].map((k) => k + i) })) }],
    name: () => '',
    fetch: (api) => busy(api, async () => { cur.g = api.g; const st = stateOf(api.g); if (!(cur.quick && st.cached)) await readAll(api, model); cur.quick = false; return programFrom(st.sounds, cur.program); }),
    warning,
    note: 'Which keys play each sound. A sound whose High key is below its Low key is silent in this program.',
    sendParam: (p, v, d, ctx) => programOut(d, ctx, [Math.floor(p.offset / 4)]),
    sendAll: { memory: true, label: 'Send', title: 'Send this program to the unit', build: (d, ctx) => programOut(d, ctx, [...Array(stateOf(ctx).count || SOUNDS).keys()]) },
    actions: [{ label: 'Play this one', title: 'Select this program on the unit (a program change)', run: (api) => { api.send([0xc0 | (stateOf(api.g).ch ?? 0), cur.program]); } }],
    toSyx: (d) => Array.from({ length: SOUNDS }, (_, i) => { const s = Uint8Array.from(stateOf(cur.g).sounds[i] || initSound(i)); s.set(d.subarray(4 * i, 4 * i + 4), 4 * cur.program); return soundMsg(s, i); }),
    fromSyx: (msgs) => { const s = []; for (const m of msgs) { const d = soundOf(m); if (d) s[m[5]] = d; } return s.length ? programFrom(s, cur.program) : null; },
    ...tr.program,
  };
  const wave = {
    key: 'wave', page: 'Sample', icon: '∿', label: 'Sample', autoLoad: false, fetchOnOpen: false, init: () => initWave(), notLive: true, target: soundTarget, cols: 4,
    fetch: async (api) => { const d = await fetchWave(api); const st = stateOf(api.g); st.waveAt = { n: cur.sound, start: points(st.sounds[cur.sound]).start, hash: hashBytes(d) }; cur.extra = null; return d; },
    params: [
      fact('length', 'Length', (d) => `${wordsOf(d).toLocaleString('en')} words, 12 bit`, `From Start to End; at most ${MAX_WORDS.toLocaleString('en')} words a sound`),
      fact('rate', 'Sampling rate', (d) => `${(1e6 / Math.max(1, at21(d, 0))).toFixed(1)} kHz`, 'The rate its original key plays at'),
      fact('time', 'Lasts', (d) => `${((wordsOf(d) * at21(d, 0)) / 1e9).toFixed(2)} s`, 'At its original key'),
      fact('peak', 'Peak', (d) => `${peakOf(wavePart(d))}%`, 'The loudest point; 100% is as loud as it stores'),
    ],
    groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => { const n = wordsOf(data), l = at21(data, 3); return waveCard(wavePart(data), n, l > 0 && l < n ? [[l, 'Loop']] : []); } } },
    name: () => '',
    note: `The ${model} sends the sample between Start and End of the sound selected, up to 25 seconds. Samples are lost when it is switched off: save them in the Branch Library or as WAV.`,
    actions: [
      { label: 'Send sample', title: 'Send this sample to the sound selected: it replaces the one there. Filter, level, release and LFO stay', run: sendAction },
      { label: 'Put back', title: 'Send the sample and settings that sound had before the last send from here', run: putBack },
      { label: 'Import WAV', title: 'Load a WAV or AIFF file, or a ZIP file of Save as WAV, into this page', run: importWav },
      { label: 'Save as WAV', title: 'Save this sample as a WAV file with its loop, and its settings beside it', disabled: noWave, run: saveWav },
    ],
    toSyx: (d) => waveMsg(d, cur.sound), fromSyx: (msgs) => msgs.map(waveOf).find(Boolean) ?? null,
    ...tr.wave,
  };
  const sys = (key, label, offset, o) => ({ group: 'MIDI', key, label, offset, size: 1, sendKey: 'all', ...o }), CH = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
  const locked = (_d, ctx) => ({ readOnly: !!stateOf(ctx).lossy }), sysOut = (d, st) => msg(st.ch ?? 0, 8, 0, st.lossy ? careful(d) : d);
  const midi = {
    key: 'midi', page: 'MIDI', icon: '⚙', label: 'MIDI settings', size: SYSTEM_SIZE, mainlib: false, init: () => Uint8Array.from([0, 3, 0, 0x80, 12, 0, 31, 0, 0, 0, 0, 0]), cols: 1,
    fetch: async (api) => { cur.g = api.g; const d = await askSystem(api, model); if (stateOf(api.g).lossy === null) await readSound(api, 0, model); return d; },
    params: [
      sys('channel', keyboard ? 'Receive channel' : 'Channel', 0, { options: CH, control: 'list' }),
      ...(keyboard ? [sys('transmit', 'Transmit channel', 2, { options: CH, control: 'list' })] : []),
      sys('omni', 'Omni', 3, { dynamic: locked, options: [[0, 'Omni off'], [0x80, 'Omni on'], [0x40, 'Multi program']], help: 'Multi program: a program for each MIDI channel, from the unit\'s channel up' }),
      sys('poly', 'Voices', 1, { options: [[3, 'Polyphonic'], [8, 'Monophonic'], [0x10, 'Special mono']], help: 'With Omni off, Monophonic plays a voice on each channel, from the unit\'s channel up' }),
      sys('pc', 'Program change', 5, { dynamic: locked, options: [[0, 'On'], [255, 'Off']], get: (d) => (d[5] ? 255 : 0) }),
      sys('wheel', 'Pitch wheel', 4, { min: 0, max: 12, format: (v) => `${v} st`, help: 'How far the pitch wheel bends, in semitones' }),
      sys('pressure', 'Pressure sens', 7, { min: 0, max: 99, help: 'How much key pressure does. On the unit it is with LFO DEPTH' }),
      sys('now', 'Program now', 6, { readOnly: true, options: [[0, '']], get: () => 0, set: () => {}, dynamic: (d) => ({ options: [[0, d[3] ? String(32 - Math.min(31, d[6])) : 'Not told while Omni is off']] }), help: 'The program selected on the unit. Play this one on the Program page changes it' }),
    ],
    name: () => '',
    warning,
    note: `Master tune${keyboard ? ' and Key transpose are' : ' is'} set on the ${model} only: MIDI does not carry ${keyboard ? 'them' : 'it'}.`,
    sendParam: (p, v, d, ctx) => { const st = stateOf(ctx), m = sysOut(d, st); if (p.key === 'channel') st.ch = v; return m; },
    sendAll: { label: 'Send', title: 'Send these settings', build: (d, ctx) => { const st = stateOf(ctx), m = sysOut(d, st); st.ch = d[0]; return m; } },
    toSyx: (d) => systemMsg(d), fromSyx: (msgs) => msgs.map(systemOf).find(Boolean) ?? null,
  };

  const describe = (b) => {
    if (isWave(b)) return `${model}: sample of sound ${b[3] + 1}, ${at21(b, 9)} words`;
    if (b?.[1] === 0x7e && b[2] === 0 && b.length === 6 && b[3] < SOUNDS) return `${model}: ask for the sample of sound ${b[3] + 1}`;
    if (isAnswer(b)) return `${model}: ${{ 0x7f: 'go on', 0x7e: 'send that again', 0x7d: 'stop' }[b[2]] ?? 'answer'}`;
    if (!isUnit(b)) return null;
    return { 1: `${model}: ask for the MIDI settings`, 4: `${model}: ask for sound ${b[5] + 1}`, 5: `${model}: 05`, 6: `${model}: 06`, 8: `${model}: MIDI settings`, 10: `${model}: sound ${b[5] + 1}` }[b[3]];
  };
  function libraryItems(msgs) {
    const out = [], all = [];
    msgs.forEach((m, i) => {
      const s = soundOf(m), y = s ? null : systemOf(m), w = isWave(m) ? waveOf(m) : null;
      if (s) { all[m[5]] = { s, m }; out.push({ key: `s${i}`, label: `Sound ${m[5] + 1}`, name: '', object: 'sound', data: s, msgs: [m] }); }
      else if (y) out.push({ key: `m${i}`, label: 'MIDI settings', name: '', object: 'midi', data: y, msgs: [m] });
      else if (w) out.push({ key: `w${i}`, label: `Sample of sound ${m[3] + 1}`, name: waveTitle(w), object: 'wave', data: w, msgs: [m] });
    });
    const have = all.filter(Boolean); if (have.length > 1) for (let p = 0; p < PROGRAMS; p++) { const d = programFrom(all.map((x) => x?.s), p); if (used(d).length) out.push({ key: `p${p}`, label: `Program ${p + 1}`, name: `Sounds ${used(d).map((i) => i + 1).join(', ')}`, object: 'program', data: d, msgs: have.map((x) => x.m) }); }
    return out;
  }
  const chan = (ctx) => stateOf(ctx).ch ?? 0;
  const def = {
    coverage: `Edits every value the ${model} sends over MIDI: its sounds, the key ranges of its 32 programs and its MIDI settings. Reads and sends the samples, WAV files too. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x47] },
    sds: false, // its dump is a forerunner of the Sample Dump Standard, with other messages
    minGap: 5,
    unitSetup: [
      { name: 'Prog change', value: 'on', where: keyboard ? 'MIDI pages' : 'MIDI CHANNEL pages', need: 'Play this one on the Program page.', more: 'The editor\'s MIDI page can switch it on too.' },
    ],
    recognise: (b) => !!soundOf(b) || !!systemOf(b) || isWave(b),
    isOwn: (b) => isUnit(b) || isWave(b) || isAnswer(b),
    isRequest: (b) => (isUnit(b) && (b[3] === 1 || b[3] === 4)) || (b?.[1] === 0x7e && b[2] === 0 && b.length === 6),
    describe, simulate: () => simulator(SOUNDS), libraryItems,
    sendQuestion: (msgs) => (cur.g && stateOf(cur.g).lossy && msgs.some((b) => isUnit(b) && (b[3] === 8 || b[3] === 10)) ? 'This X7000 has OS 1.2, which misreads these: triggers go on, Omni goes off, points and tunes change. Load them on the pages and send them from there instead. Send anyway?' : msgs.some(isWave) ? `This replaces samples in the ${model}.` : null),
    fullDump: [
      { label: 'MIDI settings', bytes: (ctx) => msg(chan(ctx), 1, 0), accept: (b) => !!systemOf(b), expect: 1, timeout: 700, seconds: 0.1 },
      ...Array.from({ length: SOUNDS }, (_, i) => ({ label: `Sound ${i + 1}`, entry: 'Sounds', bytes: (ctx) => msg(chan(ctx), 4, i), accept: (b) => isUnit(b) && b[3] === 10 && b[5] === i, expect: 1, timeout: 800, seconds: 0.2, silentOk: i >= 6 })),
    ],
    objects: [sound, program, wave, midi],
    midiNotes: ['Notes, velocity, pitch bend, program change 1-32, pressure, modulation wheel.'],
  };
  def._test = { importWav, saveWav, simulator, stateOf, cur, readWave, sendWave, askSystem, readSound, readAll, wordAt };
  return def;
}
