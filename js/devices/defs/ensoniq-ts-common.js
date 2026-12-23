// The Ensoniq TS-10 and TS-12 (1993): one OS (68000), one program of 616 bytes, one set of messages. Everything here was read
// from the units' own OS 3.10, run in an emulator (tools/ensoniq/ts/board.mjs), and the editor's own messages were checked
// through it (check_editor.mjs). See docs/devices/ensoniq-ts10.md. No unit was connected.
//
// SysEx F0 0F 07 00 <device ID less 1> <type> <data as nybbles, high first> F7, no checksum:
//   0 command   1 answer (errors and 04 go on; dumps get none)   3 one program (to the edit buffer)   4 a bank of 60 programs
//   5 one preset   6 a bank of 60 presets   7 one sequence or song   8 all of them   9 the 12 tracks. 4 and 6 carry the bank
//   as one plain byte before the data. Commands: 00 panel button (a release = press + 60h), 01 one parameter (voice, page, soft
//   button, index, value in two bytes), 03 current program, 04 current preset, 05 tracks, 07 / 08 a bank of programs /
//   presets, 09 / 0A the size of one / all sequences that follow, 0B current sequence, 0C all sequences.
// - A parameter message is ignored on the wave and sequencer pages, and one of the effect everywhere but on an effect page. So
//   the button of the PITCH page goes first, then for the effect that of its own page.
// - Messages that come while the unit draws or loads an effect stop with MIDI SYS-EX RECEIVE ERROR: see pauseAfter.
import { charRange } from '../generic/namefield.js';
import { writeParam } from '../../core/model/memmap.js';
import { tsTranslator } from './ensoniq-ts-translate.js';
import { ROM_PROGRAMS, ROM_PRESETS } from './ensoniq-ts-fw.js';
import * as P from './ensoniq-ts-params.js';
import * as Q from './ensoniq-ts-sequences.js';

const { PROGRAM_SIZE, PRESET_SIZE, TRACKS_SIZE, PLACES, USER_BANKS, BANKS } = P;
export const MODELS = {
  ts10: { id: 'ensoniq-ts10', name: 'TS-10', member: 0, version: [3, 10] },
  ts12: { id: 'ensoniq-ts12', name: 'TS-12', member: 1, version: [3, 10] },
};

// ------------------------------------------------------------------ messages
export const TYPE = { command: 0, answer: 1, program: 3, programs: 4, preset: 5, presets: 6, place: 7, places: 8, tracks: 9 };
const rawBytes = (type) => (type === TYPE.programs || type === TYPE.presets ? 1 : 0);
export function body(raw) {
  const at = 6 + rawBytes(raw[5]), out = new Uint8Array(Math.max(0, (raw.length - at - 1) >> 1));
  for (let i = 0; i < out.length; i++) out[i] = ((raw[at + 2 * i] & 15) << 4) | (raw[at + 1 + 2 * i] & 15);
  return out;
}
export const bankOf = (raw) => raw[6] & 1;
export function frame(dev, type, bytes = [], bank = null) {
  const head = [0xf0, 0x0f, 0x07, 0x00, dev & 0x7f, type, ...(bank === null ? [] : [bank])], out = new Uint8Array(head.length + 2 * bytes.length + 1);
  out.set(head);
  for (let i = 0, at = head.length; i < bytes.length; i++) { out[at++] = bytes[i] >> 4; out[at++] = bytes[i] & 15; }
  out[out.length - 1] = 0xf7;
  return out;
}
export const command = (dev, ...bytes) => frame(dev, TYPE.command, bytes);
export const isTs = (raw, type = null) => raw?.[0] === 0xf0 && raw[1] === 0x0f && raw[2] === 0x07 && raw[3] === 0 && raw.length > 7 && raw[raw.length - 1] === 0xf7 && (type === null || raw[5] === type);
const sized = (type, size) => (raw) => isTs(raw, type) && raw.length === 7 + rawBytes(type) + 2 * size;
export const isProgram = sized(TYPE.program, PROGRAM_SIZE);
export const isPrograms = sized(TYPE.programs, PROGRAM_SIZE * PLACES);
export const isPreset = sized(TYPE.preset, PRESET_SIZE);
export const isPresets = sized(TYPE.presets, PRESET_SIZE * PLACES);
export const isTracks = sized(TYPE.tracks, TRACKS_SIZE);
export const isSize = (raw, cmd) => isTs(raw, TYPE.command) && body(raw)[0] === cmd;

const RELEASE = 0x60, SOFT = 0x10, BANK = 0x0a, PITCH = 0x1b, EFFECT = 0x23, EFFECT_PAGES = 0x24;
export const button = (dev, code) => command(dev, 0, code);
const tap = (dev, code) => [button(dev, code), button(dev, code + RELEASE)];
export const programFrame = (dev, d) => frame(dev, TYPE.program, d.subarray(0, PROGRAM_SIZE));
export const presetFrame = (dev, d) => frame(dev, TYPE.preset, P.safePreset(Uint8Array.from(d.subarray(0, PRESET_SIZE))));
export const presetsFrame = (dev, bank, all) => { const d = Uint8Array.from(all); for (let o = 0; o < d.length; o += PRESET_SIZE) P.safePreset(d, o); return frame(dev, TYPE.presets, d, bank); };
/** One parameter (or several: [[soft button, value], ...]) behind the buttons that let the unit take it. */
export const paramFrames = (dev, voice, [page, slot, index = 0xff], value) => [...tap(dev, PITCH), ...(page >= EFFECT_PAGES && page < 0x34 ? tap(dev, EFFECT) : []),
  ...(Array.isArray(value) ? value : [[slot, value]]).map(([s, v]) => command(dev, 1, voice, page, s, index, (v >> 8) & 255, v & 255))];
/** A program to the unit and into place i of bank U0 or U1 by its own buttons: the bank, then on the WRITE page the dump
 * opens a digit and, while that is down, one of the six soft buttons. */
export const storeFrames = (dev, bank, i, d) => {
  const digit = Math.floor(i / 6), soft = SOFT + (i % 6);
  return [...tap(dev, PITCH), button(dev, BANK), ...tap(dev, bank), button(dev, BANK + RELEASE), programFrame(dev, d), button(dev, digit), button(dev, soft), button(dev, digit + RELEASE), button(dev, soft + RELEASE)];
};
/** Bank Select (LSB) and Program Change: programs 0-59, presets 60-119 of a bank. */
export const recallFrames = (ch, bank, n) => [[0xb0 | ch, 0x20, bank], [0xc0 | ch, n]];

/** The pause a unit needs after a message (ms): measured in the emulator, with room to spare. */
export function pauseAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 500;
  if (!isTs(b)) return 0;
  switch (b[5]) {
    case TYPE.command: {
      const c = body(b);
      if (c[0] === 1) return 40;
      if (c[0]) return 0;
      if (c[1] < SOFT + 6 || (c[1] >= RELEASE && c[1] < RELEASE + SOFT)) return 600; // the bank, a digit or a soft button held or let go for storing: an effect may be loading
      if (c[1] >= SOFT + RELEASE && c[1] < SOFT + RELEASE + 6) return 1500; // stored
      return c[1] < RELEASE ? 120 : c[1] === PITCH + RELEASE ? 320 : 220;
    }
    case TYPE.program: return 1000;
    case TYPE.programs: return 2500;
    case TYPE.preset: return 900;
    case TYPE.presets: return 1500;
    case TYPE.place: case TYPE.places: return 3000;
    case TYPE.tracks: return 900;
    default: return 0;
  }
}

const at = (size) => (bank, n) => bank.slice(n * size, (n + 1) * size);
export const programIn = at(PROGRAM_SIZE), presetIn = at(PRESET_SIZE);

/** A program of the unit's own default voices, the first one playing, no effect. */
export function initProgram(name = 'INIT') {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let v = 0; v < P.VOICES; v++) { d.set(P.defaultVoice(), v * P.VOICE); d[v * P.VOICE + 70] = 0x12; } // to the DRY bus
  d.set([1, 1, 1, 1, 0x10, 31, 35], P.MASKS); // pressure KEY, type CUSTOM, restrike 35
  P.setEffect(d, P.EFFECT, 0);
  return P.setProgramName(d, name);
}
// a track not used, as the unit makes it: as a preset or a sequence packs it (21 bytes), and as the 12 tracks hold it (41)
const packedTrack = (t) => [0, 0, 0x7f, 0, 0x15, 0xec, 0x80, 0xff, 0x80 | t, 0, 0x40, 0xc0, 0xc0, 0xc0, 0x80, 0xc0, 0x80 | t, 2, 0x50, 0x80, 0xff];
function openTrack(t) {
  const d = new Uint8Array(P.TRACK);
  for (const [i, v] of [[1, 255], [18, 127], [24, 0xf8], [26, t], [27, t], [28, t], [29, 1], [30, 2], [31, 0x7a], [32, 21], [34, 108], [36, 127], [37, 8], [39, 1], [40, 31]]) d[i] = v;
  return d;
}
function initPreset() {
  const d = new Uint8Array(PRESET_SIZE), io = P.packedField(0);
  for (let t = 0; t < 3; t++) { d.set(packedTrack(t), P.PRESET_TRACK * t); io(t, 'stat').set(d, 0); }
  io(0, 'program').set(d, 0);
  d[P.PRESET_LAYERS] = P.FIRST_PRESET_TRACK;
  P.setEffect(d, P.PRESET_EFFECT, 0);
  return P.setPresetName(d, 'INIT');
}
function initTracks() {
  const d = new Uint8Array(TRACKS_SIZE);
  for (let t = 0; t < P.TRACKS; t++) d.set(openTrack(t), P.TRACK * t);
  d[1] = 0; d[P.LAYERS] = 1; // the first program on the first track, played by the keyboard
  P.setEffect(d, P.TRACKS_EFFECT, 0);
  return d;
}
/** The header of an empty sequence or song. */
export function initHeader(name, song = false) {
  const h = new Uint8Array(Q.HEADER);
  h[1] = song ? 1 : 2; h[Q.BARS + 1] = song ? 0 : 1; h[16] = 4; h[17] = 2; h[Q.TEMPO] = song ? 0 : 120; h[27] = 255;
  for (let t = 0; t < Q.TRACKS; t++) { h.set(packedTrack(t), Q.TRACKS_AT + P.PRESET_TRACK * t); Q.setTrackOn(h, t, true); }
  h[P.PRESET_TRACK * Q.TRACKS + Q.TRACKS_AT] = 1; // track 1 selected
  P.setEffect(h, Q.HEADER_EFFECT, 0);
  return Q.setHeaderName(h, name);
}

export async function busy(api, text, run) {
  api.g.setBusy?.(1, text);
  try { return await run(); } catch (err) { if (!api.g.error) throw err; api.g.error(err, text); return null; } finally { api.g.setBusy?.(0); }
}
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** What the pages and actions do with a unit: g is the editor's own object ({ client, ctx, demo, ... }). */
export function link(g, M) {
  const dev = () => g.ctx?.deviceId ?? 0;
  const ask = async (msg, match, timeout) => { const r = await g.client.request(msg, { match: (_m, raw) => match(raw), timeout }); return r.raw ?? r; };
  const settle = async (msg) => { await g.client.send(msg); await g.client.drain?.(); };
  const rest = (ms) => sleep(g.demo ? 0 : ms);
  const bank = (cmd, match) => async (b) => body(await ask(command(dev(), cmd, b), (raw) => match(raw) && bankOf(raw) === b, cmd === 7 ? 60000 : 15000));
  /** The size, the answer to go on, then the data (the demo unit sends size and data together). */
  async function read(cmd, size, type) {
    const first = await ask(command(dev(), cmd), (raw) => (!g.demo && isSize(raw, size)) || isTs(raw, type), 8000);
    if (isTs(first, type)) return body(first);
    const n = body(first), bytes = n[1] * 0x1000000 + (n[2] << 16) + (n[3] << 8) + n[4] + 21000;
    const d = body(await ask(frame(dev(), TYPE.answer, [4]), (raw) => isTs(raw, type), 10000 + bytes * 0.8));
    await rest(500);
    return d;
  }
  async function write(size, sizeBytes, type, bytes) {
    const a = body(await ask(command(dev(), size, ...sizeBytes), (raw) => isTs(raw, TYPE.answer), 5000));
    if (a[0] !== 1 && a[1] !== 4 && a[0] !== 4) throw new Error(`The ${M.name} has no room for it.`);
    await rest(100);
    await settle(frame(dev(), type, bytes));
  }
  return {
    ask, dev,
    programs: bank(7, isPrograms), presets: bank(8, isPresets),
    program: async () => body(await ask(command(dev(), 3), isProgram, 4000)),
    preset: async () => body(await ask(command(dev(), 4), isPreset, 4000)),
    writePresets: (b, all) => settle(presetsFrame(dev(), b, all)),
    memory: async () => { const d = await read(0x0c, 0x0a, TYPE.places); Q.splitMemory(d); return d; },
    writeMemory: (mem) => write(0x0a, Q.memorySize(mem), TYPE.places, mem),
    addPlace: (x) => write(9, Q.placeSize(x), TYPE.place, Q.placeBytes(x)),
  };
}
/** Preset d into place i of a bank: reads its 60, changes one, writes them and reads them back. */
export async function storePreset(api, M, bank, i, d) {
  const u = link(api.g, M), all = await u.presets(bank); // nothing is written to a unit that cannot be read
  all.set(P.safePreset(Uint8Array.from(d.subarray(0, PRESET_SIZE))), i * PRESET_SIZE);
  await u.writePresets(bank, all);
  const back = await u.presets(bank);
  if (back.some((x, n) => x !== all[n])) throw new Error(`The ${M.name} did not keep the preset as sent.`);
  return true;
}
/** Two sequencer memories hold the same sequences and songs. */
export function sameMemory(a, b) {
  const text = (m) => JSON.stringify(Q.splitMemory(m).places.map((x) => x && [Array.from(x.data), Array.from(x.header.subarray(0, Q.HEADER - 6))]));
  return text(a) === text(b);
}

// ------------------------------------------------------------------ demo mode and tests
function demoMemory() {
  const places = new Array(Q.PLACES).fill(null), notes = [];
  const named = (name, song) => { const h = initHeader(name, song); [9, 14, 20].forEach((n, t) => P.packedField(Q.TRACKS_AT)(t, 'program').set(h, 2 * PLACES + n)); return h; };
  for (let i = 0; i < 16; i++) notes.push({ start: i * 48, end: i * 48 + 40, note: 36 + [0, 12, 7, 12, 3, 12, 10, 7][i % 8], velocity: i % 4 ? 80 : 110, track: 0 });
  for (let b = 0; b < 2; b++) for (const n of [60, 63, 67]) notes.push({ start: b * 384, end: b * 384 + 300, note: n + 5 * b, velocity: 80, track: 1 });
  places[1] = { header: named('DEMO GROOVE'), data: Q.buildData(notes, 768) };
  places[1].header[Q.BARS + 1] = 2;
  places[0] = { header: named('DEMO SONG', true), data: Q.encodeSong([{ place: 1, repeats: 2, transpose: 0, tracks: 'PPPPPPPPPPPP' }, { place: 1, repeats: 2, transpose: 5, tracks: 'TTPPPPPPPPPP' }]) };
  return Q.joinMemory({ front: new Uint8Array(0xe00), places, tail: new Uint8Array(38), room: 390000 });
}
function simulate(M, params) {
  const wave = params.find((p) => p.key === 'v1wave');
  const program = (name, n) => { const d = initProgram(name); P.setVoiceClass(d, 0, n % 13); writeParam(d, wave, n % 4); d[51] = 127 - ((n * 5) % 90); if (n % 60 === 1) P.setOption(d, P.LIST); if (n % 60 === 2) P.setOption(d, P.MAP); if (n % 60 === 3) P.setOption(d, P.PITCH_TABLE); if (n % 3 === 0) P.setEffect(d, P.EFFECT, n % 74); return d; };
  const preset = (name, n) => { const d = initPreset(); d[20] = n % PLACES; return P.setPresetName(d, name); };
  const fill = (size, make) => Array.from({ length: USER_BANKS }, (_, b) => { const all = new Uint8Array(size * PLACES); for (let n = 0; n < PLACES; n++) all.set(make(`DEMO ${b}-${n}`, n), n * size); return all; });
  const st = { programs: fill(PROGRAM_SIZE, program), presets: fill(PRESET_SIZE, preset), tracks: initTracks(), memory: demoMemory(), held: new Set(), bank: 0, select: 0, page: '', size: 0 };
  st.edit = programIn(st.programs[0], 0); st.preset = presetIn(st.presets[0], 0);
  const press = (c) => {
    if (c >= RELEASE) { st.held.delete(c - RELEASE); return; }
    if (c < 5 && st.held.has(BANK)) st.bank = c;
    const digit = [...st.held].find((x) => x < 10);
    if (c >= SOFT && c < SOFT + 6 && st.page === 'write' && digit !== undefined && st.bank < USER_BANKS) { st.programs[st.bank].set(st.edit, (digit * 6 + c - SOFT) * PROGRAM_SIZE); st.page = ''; }
    if (c >= SOFT + 6) st.page = c === PITCH ? 'pitch' : c === EFFECT ? 'effect' : '';
    st.held.add(c);
  };
  const change = (voice, page, slot, index, value) => {
    if (st.page !== (page >= EFFECT_PAGES ? 'effect' : 'pitch')) return;
    const p = params.find((x) => { if ((x.voice ?? 0) !== voice || !x.at) return false; const y = { ...x, ...(x.dynamic?.(st.edit) ?? {}) }; return !y.hidden && y.at[0] === page && y.at[1] === slot && (y.at[2] ?? 0xff) === index; });
    if (p) writeParam(st.edit, p, p.signed || p.min < 0 ? (value << 16) >> 16 : value);
  };
  const dev = 0;
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0, 6, 2, 0x0f, 7, 0, M.member, 0, 0, 0, ...M.version, 0xf7]];
      if ((d[0] & 0xf0) === 0xb0) { if (d[1] === 0x20) st.select = Math.min(4, d[2]); return []; }
      if ((d[0] & 0xf0) === 0xc0) {
        const n = d[1] % PLACES, user = st.select < USER_BANKS;
        if (d[1] < PLACES) st.edit = user ? programIn(st.programs[st.select], n) : program(ROM_PROGRAMS[st.select - USER_BANKS][n], n);
        else if (d[1] < 2 * PLACES) st.preset = user ? presetIn(st.presets[st.select], n) : preset(ROM_PRESETS[st.select - USER_BANKS][n], n);
        return [];
      }
      if (!isTs(d)) return null;
      const x = body(d);
      if (d[5] === TYPE.command) {
        switch (x[0]) {
          case 0: press(x[1]); return [];
          case 1: change(x[1], x[2], x[3], x[4], (x[5] << 8) | x[6]); return [];
          case 3: return [programFrame(dev, st.edit)];
          case 4: return [frame(dev, TYPE.preset, st.preset)];
          case 5: return [frame(dev, TYPE.tracks, st.tracks)];
          case 7: return [frame(dev, TYPE.programs, st.programs[x[1] & 1], x[1] & 1)];
          case 8: return [frame(dev, TYPE.presets, st.presets[x[1] & 1], x[1] & 1)];
          case 9: case 0x0a: st.size = x[0]; return [frame(dev, TYPE.answer, [4])];
          case 0x0b: { const y = Q.splitMemory(st.memory).places.find((q) => q && !Q.isSong(q)); return y ? [command(dev, 9, ...Q.placeSize(y)), frame(dev, TYPE.place, Q.placeBytes(y))] : []; }
          case 0x0c: return [command(dev, 0x0a, ...Q.memorySize(st.memory)), frame(dev, TYPE.places, st.memory)];
          default: return [];
        }
      }
      if (isProgram(d)) { st.edit = x; st.page = 'write'; } else if (isPrograms(d)) st.programs[bankOf(d)] = x; else if (isPreset(d)) st.preset = x; else if (isPresets(d)) st.presets[bankOf(d)] = x; else if (isTracks(d)) st.tracks = x;
      else if (d[5] === TYPE.places && st.size === 0x0a) { st.memory = x; st.size = 0; } else if (d[5] === TYPE.place && st.size === 9) {
        const p = Q.splitMemory(st.memory), n = p.places.findIndex((y) => !y);
        if (n >= 0) { p.places[n] = Q.splitPlace(x); st.memory = Q.joinMemory(p); }
        st.size = 0;
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition of one model
const COMMANDS = ['panel button', 'one parameter', null, 'request: current program', 'request: current preset', 'request: tracks', 'request: everything', 'request: a bank of programs', 'request: a bank of presets', 'size of a sequence', 'size of all sequences', 'request: current sequence', 'request: all sequences'];
const TYPES = [null, 'answer', null, 'program', '60 programs', 'preset', '60 presets', 'a sequence or song', 'all sequences and songs', 'the 12 tracks'];
const bankList = BANKS.map((n, b) => [b, b < USER_BANKS ? n : `${n} (ROM)`]);

export function tsDevice(model) {
  const M = MODELS[model];
  const devOf = (ctx) => ctx?.deviceId ?? 0, chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const params = P.programParams().map((p) => ({ ...p, sendKey: !p.at ? 'whole' : p.message ? `${p.voice}.pitch` : p.key }));
  const preset = P.presetParams().map((p) => ({ ...p, sendKey: 'whole' }));
  const tracks = P.tracksParams().map((p) => ({ ...p, sendKey: 'whole' }));
  const TR = tsTranslator(M, params, preset, tracks);
  const groups = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
  const cache = {};
  const cached = async (what, b, api) => { const k = what + b; if (!cache[k] || Date.now() - cache[k].at > 60000) cache[k] = { data: await link(api.g, M)[what](b), at: Date.now() }; return cache[k].data; };
  const forget = (key) => { delete cache[key]; };
  /** One sound of a bank: from the bank read a moment ago, else chosen on the unit and asked for. */
  const fetchOne = (what, one, size, offset) => async (api, b, i) => {
    const got = cache[what + b];
    if (got && Date.now() - got.at < 60000) return got.data.slice(i * size, (i + 1) * size);
    for (const m of recallFrames(chOf(api.g.ctx), b, offset + i)) await api.g.client.send(Uint8Array.from(m));
    await api.g.client.drain?.();
    return link(api.g, M)[one]();
  };
  const scan = (what, names, nameIn) => async (api, b, onName) => {
    if (b >= USER_BANKS) { names[b - USER_BANKS].forEach((n, i) => onName(i, n)); return; }
    forget(what + b);
    const all = await cached(what, b, api);
    for (let i = 0; i < PLACES; i++) onName(i, nameIn(all, i));
  };

  const envelopes = Object.fromEntries(Array.from({ length: P.VOICES }, (_, v) => [1, 2, 3].map((e) => {
    const k = (x) => `v${v + 1}e${e}${x}`;
    return [`ENV${e} voice ${v + 1}`, { envelope: { times: [0, 1, 2, 3, 4].map((i) => k(`t${i}`)), levels: [k('l1'), k('l2'), k('l3'), k('l4'), 0], sustain: 3 } }];
  })).flat());
  const trackSections = (count) => [...Array.from({ length: count }, (_, t) => ({ key: `track${t + 1}`, label: `Track ${t + 1}` })), { key: 'effect', label: 'Effect' }];
  const kit = {
    label: 'Drum map', section: 'map',
    maps: (d) => (P.optionOf(d) === P.MAP ? [{ key: 'map', label: 'Drum map', kit: { label: 'Drum map', notes: Array.from({ length: P.MAP_KEYS[1] }, (_, i) => ({ note: P.MAP_KEYS[0] + i, label: P.keyName(P.MAP_KEYS[0] + i) })) } }] : []),
    columns: [{ key: 'dw', label: 'Wave' }, { key: 'dv', label: 'Voice', help: 'PATCH: the program\'s voices of that patch select play the wave. The others: the unit\'s own drum voices and their bus.' }, { key: 'dl', label: 'Volume' }, { key: 'dp', label: 'Pitch' }, { key: 'da', label: 'Pan' }],
    param: (_m, col, note) => params.find((p) => p.key === `${col}${note}`),
    channel: (_m, g) => chOf(g.ctx),
  };
  const slot = (d) => ({ fetch: d.fetch, scanBank: d.scanBank, banks: bankList, count: PLACES, slotLabel: (b, i) => `${BANKS[b] ?? ''} ${P.place(i)}`.trim(), recall: (b, i, ctx) => recallFrames(chOf(ctx), b, d.offset + i) });
  const part = (key, page, icon, label, size, list, count, init, cmd, make, match, to, from, more) => ({
    key, page, icon, label, size, init, request: (ctx) => command(devOf(ctx), cmd), match, decode: body,
    params: list, sendParam: (_p, _v, d, ctx) => make(devOf(ctx), d), cols: 4, layout: groups(list), namesFrom: ['program'], sections: trackSections(count),
    sendAll: { label: 'Send', title: `Send all of it (heard at once${key === 'preset' ? ', not stored' : ''})`, build: (d, ctx) => make(devOf(ctx), d) },
    toSyx: (d, ctx) => make(devOf(ctx), d), fromSyx: (msgs) => { const m = msgs.find(match); return m ? body(m) : null; },
    generator: false, toCommon: to, fromCommon: from, ...more,
  });
  const tracksFrame = (dev, d) => frame(dev, TYPE.tracks, d.subarray(0, TRACKS_SIZE));

  return {
    simulate: () => simulate(M, params),
    coverage: `Edits every parameter of the ${M.name}'s programs with their pitch tables, wave lists and drum maps, its 74 effects with their variations, its presets and its 12 tracks; reads, names and stores the 120 programs and 120 presets; reads, edits and sends its sequences and songs, with MIDI file import and export. Not covered: sampled sounds (they come from disk), and the SYSTEM and MIDI settings, which the unit does not send. Checked by running the unit's own software 3.10 in an emulator, not on a unit.`,
    unitSetup: [
      { name: 'SYS-EX', value: 'ON', where: 'Third MIDI page (press the MIDI button three times)', need: 'everything: the unit takes no SysEx otherwise.', required: true, more: 'It is OFF when the unit is reset. DEVICE-ID, beside it, is the ID set here plus one.' },
      { name: 'PROG-CHG', value: 'ON', where: 'Second MIDI page (press the MIDI button twice)', need: 'choosing and opening programs from the editor.' },
    ],
    sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
    minGap: 30,
    gapAfter: pauseAfter,
    deviceIds: [M.id],
    recognise: (raw) => isTs(raw),
    describe(raw) {
      if (!isTs(raw)) return null;
      const x = raw[5] <= 1 ? body(raw) : null;
      const name = isProgram(raw) ? P.programName(body(raw)) : isPreset(raw) ? P.presetName(body(raw)) : null;
      return `Ensoniq ${M.name} ${raw[5] === 0 ? COMMANDS[x[0]] ?? `command ${x[0]}` : TYPES[raw[5]] ?? `message type ${raw[5]}`}${rawBytes(raw[5]) ? ` ${BANKS[bankOf(raw)]}` : ''}${name ? ` "${name}"` : ''}`;
    },
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true, init: () => initProgram(),
        request: (ctx) => command(devOf(ctx), 3), match: isProgram, decode: body,
        params, cols: 4, layout: groups(params),
        sendParam(p, v, d, ctx) {
          const where = p.dynamic?.(d, ctx)?.at ?? p.at;
          return where ? paramFrames(devOf(ctx), p.voice ?? 0, where, p.message ? p.message(d) : v) : programFrame(devOf(ctx), d);
        },
        sections: [...Array.from({ length: P.VOICES }, (_, v) => ({ key: `voice${v + 1}`, label: `Voice ${v + 1}` })), { key: 'program', label: 'Program and effect' }, { key: 'pitch', label: 'Pitch table' }, { key: 'list', label: 'Wave list' }, { key: 'map', label: 'Drum map' }],
        kit, groupInfo: envelopes,
        name: P.programName, setName: P.setProgramName,
        nameField: { length: 11, get: P.programName, set: P.setProgramName, chars: charRange(32, 95), send: (d, ctx) => programFrame(devOf(ctx), d), help: 'Up to 11 capitals, digits, space and signs' },
        note: `Changes are heard at once and are not stored: use Store. Each one takes the ${M.name}'s display to its PITCH, effect or WRITE page. With an option (pitch table, wave list, drum map) on, there are no voices 5 and 6.`,
        sendAll: { label: 'Send to edit buffer', title: 'Send the whole program (heard at once, not stored); the unit then shows its WRITE page', build: (d, ctx) => programFrame(devOf(ctx), d) },
        toSyx: (d, ctx) => programFrame(devOf(ctx), d),
        fromSyx: (msgs) => { const m = msgs.find(isProgram) || msgs.find(isPrograms); return m ? body(m).slice(0, PROGRAM_SIZE) : null; },
        actions: [
          { label: 'Init', title: 'Six of the unit\'s own default voices, the first one playing', run: (api) => api.setData(initProgram()) },
          {
            label: 'Copy voice…', title: 'Copy one voice of this program onto another',
            run: async (api) => {
              const options = Array.from({ length: P.voiceCount(api.data) }, (_, v) => ({ value: v, label: `Voice ${v + 1} ${P.voiceWaveName(api.data, v)}` }));
              const f = await api.form('Copy voice', [{ key: 'from', label: 'From', type: 'select', value: 0, options }, { key: 'to', label: 'To', type: 'select', value: 1, options }], 'Copy', 'This replaces all settings of the second voice.');
              if (!f) return;
              const d = Uint8Array.from(api.data), a = Number(f.from) * P.VOICE;
              d.set(d.slice(a, a + P.VOICE), Number(f.to) * P.VOICE);
              api.setData(d);
            },
          },
        ],
        slots: {
          label: 'Programs', ...slot({ offset: 0, fetch: fetchOne('programs', 'program', PROGRAM_SIZE, 0), scanBank: scan('programs', ROM_PROGRAMS, (all, i) => P.programName(programIn(all, i))) }), name: P.programName,
          store: (b, i, ctx, d) => { forget(`programs${b}`); return storeFrames(devOf(ctx), b, i, d); },
          writable: (b) => b < USER_BANKS,
          note: 'Numbered as on the unit: bank 0-9 and one of its six programs. Store presses the unit\'s own buttons over MIDI: leave its panel alone meanwhile. The names of U0 and U1 take about 25 seconds each to read.',
        },
        generator: true,
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      part('preset', 'Preset', '▤', 'Preset', PRESET_SIZE, preset, 3, initPreset, 4, presetFrame, isPreset, TR.presetToCommon, TR.presetFromCommon, {
        name: P.presetName, setName: P.setPresetName,
        nameField: { length: 11, get: P.presetName, set: P.setPresetName, chars: charRange(32, 95), send: (d, ctx) => presetFrame(devOf(ctx), d), help: 'Up to 11 capitals, digits, space and signs' },
        note: 'Three programs and an effect. Changes are heard at once and are not stored: use Store….',
        actions: [
          { label: 'Init', title: 'One program on all keys', run: (api) => api.setData(initPreset()) },
          {
            label: 'Store…', title: `Write it into one of the ${M.name}'s 120 presets`, needs: ['sysex', 'pauses'],
            run: async (api) => {
              const options = Array.from({ length: USER_BANKS * PLACES }, (_, n) => { const b = Math.floor(n / PLACES), i = n % PLACES; return { value: n, label: `${BANKS[b]} ${P.place(i)} ${api.g.slotNames?.preset?.get?.(`${b}:${i}`) ?? ''}`.trim() }; });
              const f = await api.form(`Store "${P.presetName(api.data)}"`, [{ key: 'n', label: 'Preset', type: 'select', value: 0, options }], 'Store',
                `This replaces that preset. The ${M.name} takes the 60 presets of a bank together, so the editor reads them, changes this one, writes them back and checks them. If the first read fails, nothing is written.`);
              if (!f) return;
              const b = Math.floor(Number(f.n) / PLACES), i = Number(f.n) % PLACES, d = Uint8Array.from(api.data);
              if (!(await busy(api, `Storing in ${BANKS[b]} ${P.place(i)}`, () => storePreset(api, M, b, i, d)))) return;
              forget(`presets${b}`);
              api.g.setSlotName?.('preset', b, i, P.presetName(d));
              api.toast(`Stored in ${BANKS[b]} ${P.place(i)} and checked`, 'good');
            },
          },
        ],
        slots: {
          label: 'Presets', ...slot({ offset: PLACES, fetch: fetchOne('presets', 'preset', PRESET_SIZE, PLACES), scanBank: scan('presets', ROM_PRESETS, (all, i) => P.presetName(presetIn(all, i))) }), name: P.presetName,
          writable: () => false,
          note: 'To write one use Store… above.',
        },
      }),
      part('tracks', 'Tracks', '☰', 'Tracks', TRACKS_SIZE, tracks, P.TRACKS, initTracks, 5, tracksFrame, isTracks, TR.tracksToCommon, TR.tracksFromCommon, {
        note: 'The 12 tracks that play now (MULTI mode, or the current sequence\'s). Each change sends all of them.',
        actions: [{ label: 'Init', title: 'One program on track 1, the others not used', run: (api) => api.setData(initTracks()) }],
        multi: {
          page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: (i) => `track${i + 1}`, partLabel: (i) => `Track ${i + 1}`,
          on: (i, d) => d[P.TRACK * i + 1] < PLACES,
          columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Status', params: ['Status'] }, { label: 'Mix', params: ['Mix'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Effect bus', params: ['Effect bus'] }, { label: 'Keys', params: ['Key zone low', 'Key zone high'] }],
          note: `The tracks answer on their own channels when MODE on the ${M.name}'s MIDI page is MULTI.`,
        },
      }),
    ],
    pages: [{
      key: 'sequences', label: 'Sequences', icon: '♫',
      view: (root, g) => {
        let v = null;
        import('./ensoniq-ts-sequences-view.js').then((m) => { v = m.sequencesView(root, g, M); }).catch((err) => g.error(err, 'Sequences page'));
        return { destroy: () => v?.destroy?.() };
      },
    }],
    libraryItems: (msgs) => msgs.flatMap((m, k) => {
      if (isProgram(m)) { const d = body(m); return [{ key: `p${k}`, label: 'Program', name: P.programName(d), object: 'program', data: d, msgs: [m] }]; }
      if (isPrograms(m)) {
        const all = body(m), b = bankOf(m);
        return [{ key: `b${k}`, label: `Programs ${BANKS[b]}, all 60 (replaces them)`, name: '', msgs: [m] },
          ...Array.from({ length: PLACES }, (_, n) => { const d = programIn(all, n); return { key: `b${k}.${n}`, label: `Program ${BANKS[b]} ${P.place(n)}`, name: P.programName(d), object: 'program', data: d, msgs: storeFrames(m[4], b, n, d) }; })];
      }
      if (isPreset(m)) { const d = body(m); return [{ key: `s${k}`, label: 'Preset', name: P.presetName(d), object: 'preset', data: d, msgs: [presetFrame(m[4], d)] }]; }
      if (isPresets(m)) {
        const all = body(m), b = bankOf(m);
        return [{ key: `s${k}`, label: `Presets ${BANKS[b]}, all 60 (replaces them)`, name: '', msgs: [presetsFrame(m[4], b, all)] },
          ...Array.from({ length: PLACES }, (_, n) => { const d = presetIn(all, n); return { key: `s${k}.${n}`, label: `Preset ${BANKS[b]} ${P.place(n)}`, name: P.presetName(d), object: 'preset', data: d, msgs: [presetFrame(m[4], d)] }; })];
      }
      if (isTracks(m)) return [{ key: `t${k}`, label: 'The 12 tracks (replaces them)', name: '', object: 'tracks', data: body(m), msgs: [m] }];
      const one = (x, key, where) => ({ key, label: `${Q.isSong(x) ? 'Song' : 'Sequence'}${where}`, name: Q.headerName(x.header), msgs: [command(m[4], 9, ...Q.placeSize(x)), frame(m[4], TYPE.place, Q.placeBytes(x))] });
      try {
        if (isTs(m, TYPE.places)) { const mem = body(m); return [{ key: `q${k}`, label: 'All sequences and songs (replaces them)', name: '', msgs: [command(m[4], 0x0a, ...Q.memorySize(mem)), m] }, ...Q.splitMemory(mem).places.flatMap((x, n) => (x ? [one(x, `q${k}.${n}`, ` ${Q.placeLabel(n)}`)] : []))]; }
        if (isTs(m, TYPE.place)) return [one(Q.splitPlace(body(m)), `q${k}`, '')];
      } catch { /* a damaged dump: nothing to offer */ }
      return [];
    }),
    fullDump: [
      ...[0, 1].map((b) => ({ label: `Programs ${BANKS[b]}`, bytes: (ctx) => command(devOf(ctx), 7, b), expect: 1, timeout: 60000, seconds: 25, accept: (raw) => isPrograms(raw) && bankOf(raw) === b })),
      ...[0, 1].map((b) => ({ label: `Presets ${BANKS[b]}`, bytes: (ctx) => command(devOf(ctx), 8, b), expect: 1, timeout: 15000, seconds: 5, accept: (raw) => isPresets(raw) && bankOf(raw) === b })),
      { label: 'Tracks', bytes: (ctx) => command(devOf(ctx), 5), expect: 1, timeout: 5000, seconds: 1, accept: isTracks },
      // the unit says the size first and, unanswered, sends the data by itself
      { label: 'Sequences and songs', bytes: (ctx) => command(devOf(ctx), 0x0c), expect: (got) => got.some((r) => isTs(r, TYPE.places)), timeout: 200000, seconds: 20, accept: (raw) => isSize(raw, 0x0a) || isTs(raw, TYPE.places) },
    ],
    requests: [
      { label: 'Current program', bytes: (ctx) => command(devOf(ctx), 3) },
      { label: 'Current preset', bytes: (ctx) => command(devOf(ctx), 4) },
      { label: 'The 12 tracks', bytes: (ctx) => command(devOf(ctx), 5) },
      ...[0, 1].flatMap((b) => [{ label: `Programs ${BANKS[b]}`, bytes: (ctx) => command(devOf(ctx), 7, b) }, { label: `Presets ${BANKS[b]}`, bytes: (ctx) => command(devOf(ctx), 8, b) }]),
      { label: 'All sequences and songs', bytes: (ctx) => command(devOf(ctx), 0x0c) },
    ],
    midiNotes: [
      'The device ID is DEVICE-ID on the unit\'s third MIDI page less one.',
      'Bank Select LSB 0 to 4 chooses U0, U1, R2, R3 or R4; program changes 1-60 its programs, 61-120 its presets.',
    ],
    _model: M,
  };
}
