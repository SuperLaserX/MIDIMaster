// The Ensoniq VFX, VFX-SD and SD-1 (1989-91): one OS family (68000), one program of 530 bytes, one set of messages. Everything
// here was read from the units' own OS, run in an emulator (tools/ensoniq/vfx/board.mjs), and the editor's own messages were
// checked through it (check_editor.mjs). See docs/devices/ensoniq-vfx.md. No unit was connected.
//
// SysEx F0 0F 05 <00 | 01> <base channel> <type> <data as nybbles, high first> F7, no checksum:
//   0 command   1 answer (errors only; dumps get none)   2 one program (to the edit buffer)   3 all 60 programs   4 one preset
//   5 all 20 presets   B the 12 tracks. Commands: 00 panel button (a release = press + 60h), 01 one parameter (voice, page,
//   soft button, value in two bytes), 05 current program, 06 current preset, 07 tracks, 09 all programs, 0A all presets.
// - A parameter message is taken only while the page shown is not one of the wave pages, and one of the effect only on its own
//   page. So the button of the PITCH page, a single one, goes first, then for the effect the page's own (page + 16h).
// - Only known buttons are pressed: some other numbers stop the VFX, and so does the button of effect page 2 or 3 pressed while
//   that page shows (it goes past the last one): hence PITCH before it. Command 0D stops an SD-1 with no sequencer loaded.
// - Sequences need the sequencer software, which the SD models load from a disk (an SD-1's 4.10 and a VFX-SD's 2.10 were run). 0B and 0C + a size say that
//   one sequence (type 09) or all (0A) follow, answered 01 04; 0D and 0E ask for them: the unit says the size, then sends.
import { charRange } from '../generic/namefield.js';
import { writeParam } from '../../core/model/memmap.js';
import { vfxTranslator } from './ensoniq-vfx-translate.js';
import * as P from './ensoniq-vfx-params.js';
import * as Q from './ensoniq-vfx-sequences.js';

export const { PROGRAM_SIZE, INTERNAL, PRESET_SIZE, PRESETS, TRACKS_SIZE } = P;
export const MODELS = {
  vfx: { id: 'ensoniq-vfx', name: 'VFX', member: 0, version: [2, 30], checked: '2.10b and 2.30', mixLimit: true, effects: 23, waves: 109, classes: 10, programs: 180, lastEffect: ' A VFX with software 2.10 does not have the last one: it refuses a program with it, and a preset or tracks keep the effect the unit had.' },
  vfxsd: { id: 'ensoniq-vfxsd', name: 'VFX-SD', member: 0, version: [2, 0], checked: '1.33 and 2.00, sequencer 2.10', sequencer: '2.10', madeBy: [2, 10], sequencerNote: 'Version 2.10 of the disk needs software 2.00 in the unit: 1.33 refuses it.', mixLimit: true, effects: 23, waves: 109, classes: 10, programs: 180, aux: true, spaces: true, lastEffect: ' A VFX-SD with software 1.33 does not have the last one, and needs "Store by bank" in place of Store.' },
  sd1: { id: 'ensoniq-sd1', name: 'SD-1', member: 3, version: [4, 10], checked: '3.00B, 4.02 and 4.10', effects: 27, waves: 168, classes: 16, programs: 240, aux: true, minimod: true, map: true, sequencer: '4.10', madeBy: [4, 10] },
};

// ------------------------------------------------------------------ messages
export const TYPE = { command: 0, answer: 1, program: 2, programs: 3, preset: 4, presets: 5, place: 9, places: 0x0a, tracks: 0x0b };
export const nybbles = (bytes) => { const o = new Array(bytes.length * 2); for (let i = 0; i < bytes.length; i++) { o[2 * i] = bytes[i] >> 4; o[2 * i + 1] = bytes[i] & 15; } return o; };
export function body(raw) {
  const out = new Uint8Array(Math.max(0, (raw.length - 7) >> 1));
  for (let i = 0; i < out.length; i++) out[i] = ((raw[6 + 2 * i] & 15) << 4) | (raw[7 + 2 * i] & 15);
  return out;
}
export const frame = (ch, type, bytes = []) => Uint8Array.from([0xf0, 0x0f, 0x05, 0x00, ch & 15, type, ...nybbles(bytes), 0xf7]);
export const command = (ch, ...bytes) => frame(ch, TYPE.command, bytes);
export const isVfx = (raw, type = null) => raw?.[0] === 0xf0 && raw[1] === 0x0f && raw[2] === 0x05 && raw[3] <= 1 && raw.length > 7 && raw[raw.length - 1] === 0xf7 && (type === null || raw[5] === type);
const sized = (type, size) => (raw) => isVfx(raw, type) && raw.length === 7 + 2 * size;
export const isProgram = sized(TYPE.program, PROGRAM_SIZE);
export const isBank = sized(TYPE.programs, PROGRAM_SIZE * INTERNAL);
export const isPreset = sized(TYPE.preset, PRESET_SIZE);
export const isPresets = sized(TYPE.presets, PRESET_SIZE * PRESETS);
export const isTracks = sized(TYPE.tracks, TRACKS_SIZE);
export const isSize = (raw, cmd) => isVfx(raw, TYPE.command) && body(raw)[0] === cmd;
const RELEASE = 0x60, WRITE = 0x3e, SOFT = 0x10, PAGE = 0x16;
export const button = (ch, code) => command(ch, 0, code);
export const programFrame = (ch, d) => frame(ch, TYPE.program, d.subarray(0, PROGRAM_SIZE));
/** What goes to a VFX or VFX-SD with nothing in it that hangs the unit (see safeEffect in ensoniq-vfx-params.js). */
export function safe(M, type, data) {
  if (!M.mixLimit) return data;
  if (type === TYPE.place) return Q.placeBytes(Q.forVfxsd(M, Q.splitPlace(data)));
  if (type === TYPE.places) { const p = Q.splitMemory(data), places = p.places.map((x) => x && Q.forVfxsd(M, x)); return places.some((x, i) => x !== p.places[i]) ? Q.joinMemory({ ...p, places }) : data; }
  const out = Uint8Array.from(data);
  if (type === TYPE.tracks) return P.safeEffect(M, out, P.TRACKS_EFFECT);
  if (type === TYPE.program || type === TYPE.programs) for (let o = 0; o < out.length; o += PROGRAM_SIZE) P.safeEffect(M, out, o + P.EFFECT);
  else for (let o = 0; o < out.length; o += PRESET_SIZE) { const one = out.subarray(o, o + PRESET_SIZE), e = P.presetEffect(one); if (P.hangs(M, e, 0)) P.setPresetEffect(one, P.safeEffect(M, e, 0)); }
  return out;
}
const PITCH = 0x21, EFFECT_PAGE = 0x1d;
const tap = (ch, code) => [button(ch, code), button(ch, code + RELEASE)];
/** One parameter (or several: [[soft button, value], ...]) behind the button that lets the unit take it. */
export const paramFrames = (ch, voice, [page, slot], value) => [...tap(ch, PITCH), ...(page >= EFFECT_PAGE ? tap(ch, page + PAGE) : []),
  ...(Array.isArray(value) ? value : [[slot, value]]).map(([s, v]) => command(ch, 1, voice, page, s, (v >> 8) & 255, v & 255))];
/** A program to the unit and into internal place n by its own buttons: WRITE, the bank, the soft button, WRITE let go. The two
 * between stay down until then: letting one go ends the writing. */
export const storeFrames = (ch, n, d) => { const bank = Math.floor(n / 6), soft = SOFT + (n % 6); return [programFrame(ch, d), button(ch, WRITE), button(ch, bank), button(ch, soft), button(ch, WRITE + RELEASE), button(ch, bank + RELEASE), button(ch, soft + RELEASE)]; };

/** The effect by number: the unit loads its settings with it. */
const effectFrames = (ch, e) => paramFrames(ch, 0, [EFFECT_PAGE, 1], e);
/** A program to the unit's edit buffer. A VFX or VFX-SD takes the bytes of another effect but goes on with the one it has (seen on
 * 2.10 and 2.00; 2.30 and the SD-1 change), so its effect is chosen first; the program then puts all settings right. */
export const loadFrames = (ch, M, d) => [...(M.member === MODELS.vfx.member ? effectFrames(ch, d[P.NUMBER] & 127) : []), programFrame(ch, d)];

/** The pause a unit needs after a message (ms): measured in the emulator, with room to spare. */
export function pauseAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 400;
  if (!isVfx(b)) return 0;
  switch (b[5]) {
    case TYPE.command: { const c = body(b); if (c[0] === 1) return c[2] === EFFECT_PAGE && c[3] === 1 ? 700 : 60; // a new effect's settings come a little later
      if (c[0]) return 0; return c[1] === WRITE + RELEASE ? 2000 : c[1] < 0x16 || c[1] === WRITE || c[1] === PITCH + RELEASE ? 220 : c[1] === PITCH ? 150 : 110; }
    case TYPE.program: return 600;
    case TYPE.programs: return 1000;
    case TYPE.preset: return 200;
    case TYPE.presets: return 400;
    case TYPE.tracks: return 250;
    case TYPE.place: case TYPE.places: return 3000;
    default: return 0;
  }
}

const at = (size) => (bank, n) => bank.slice(n * size, (n + 1) * size);
export const programIn = at(PROGRAM_SIZE), presetIn = at(PRESET_SIZE);

/** A program of the unit's own default voices, the first one playing. */
export function initProgram(name = 'INIT') {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let v = 0; v < P.VOICES; v++) d.set(P.defaultVoice(), v * P.VOICE);
  d.set([0x41, 1, 1, 1], P.MASKS); d[515] = 13; d.set(P.effectDefaults(0), P.EFFECT);
  d[517] = 0; d[518] = 0;
  return P.setProgramName(d, name);
}
// an unused track as the unit makes it: volume 99, its own pan and bus, all keys, pressure per key, sustain on
const TRACK_INIT = { program: P.NONE, volume: 127, pan: 128, bus: 3, low: 21, high: 108, pressure: 1, sustain: 1 };
function fillTracks(params, d, count, first = null) {
  const by = new Map(params.map((p) => [p.key, p]));
  for (let t = 1; t <= count; t++) for (const [k, v] of Object.entries({ ...TRACK_INIT, channel: t - 1, ...(first && t === 1 ? { program: first.program } : {}) })) writeParam(d, by.get(`t${t}${k}`), v);
  return d;
}
const effectAtStart = () => { const e = Uint8Array.from(P.effectDefaults(0)); e[0] = e[1] = 0; return e; };

async function busy(api, text, run) {
  api.g.setBusy?.(1, text);
  try { return await run(); } catch (err) { if (!api.g.error) throw err; api.g.error(err, text); return null; } finally { api.g.setBusy?.(0); }
}
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** What the pages and actions do with a unit: g is the editor's own object ({ client, ctx, demo, ... }). */
export function link(g, M = MODELS.sd1) {
  const ch = () => (g.ctx?.deviceId ?? 0) & 15;
  const request = async (msg, match, timeout) => { const r = await g.client.request(msg, { match: (_m, raw) => match(raw), timeout }); return r.raw ?? r; };
  const ask = async (cmd, match, timeout) => body(await request(command(ch(), cmd), match, timeout));
  /** The size, the answer to go on, then the data (the demo unit sends size and data together). A unit without its sequencer software is silent. */
  async function read(cmd, size, type) {
    const first = await request(command(ch(), cmd), (raw) => (!g.demo && isSize(raw, size)) || isVfx(raw, type), 8000);
    if (isVfx(first, type)) return body(first);
    const n = body(first);
    if (!n.subarray(1, 5).some(Boolean)) { await sleep(500); throw new Error('The sequencer software is not loaded: load SEQUENCER-OS from its disk on the unit.'); } // it says 0 and sends an empty dump
    const d = body(await request(frame(ch(), TYPE.answer, [4]), (raw) => isVfx(raw, type), 20000 + ((n[2] << 16) + (n[3] << 8) + n[4]) * 0.8));
    if (!g.demo) await sleep(500);
    return d;
  }
  async function write(size, sizeBytes, type, bytes) {
    const a = body(await request(command(ch(), size, ...sizeBytes), (raw) => isVfx(raw, TYPE.answer), 5000));
    if (a[0] !== 4) throw new Error('The unit has no room for it, or its sequencer software is not loaded.');
    if (!g.demo) await sleep(100);
    await g.client.send(frame(ch(), type, bytes)); await g.client.drain?.();
  }
  return {
    memory: async () => { const d = await read(0x0e, 0x0c, TYPE.places); Q.splitMemory(d); return d; },
    writeMemory: (mem) => write(0x0c, Q.memorySize(mem), TYPE.places, safe(M, TYPE.places, mem)), // (its size stays)
    addPlace: (x) => write(0x0b, Q.placeSize(x), TYPE.place, safe(M, TYPE.place, Q.placeBytes(x))),
    programs: () => ask(9, isBank, 40000), presets: () => ask(0x0a, isPresets, 6000),
    writePrograms: async (all) => { await g.client.send(frame(ch(), TYPE.programs, all)); await g.client.drain?.(); if (!g.demo) await sleep(1000); },
    writePresets: async (all) => { await g.client.send(frame(ch(), TYPE.presets, all)); await g.client.drain?.(); if (!g.demo) await sleep(300); },
  };
}
/** Two sequencer memories hold the same sequences and songs. */
export function sameMemory(a, b) {
  const text = (m) => JSON.stringify(Q.splitMemory(m).places.map((x) => x && [Array.from(x.data), Array.from(x.header.subarray(0, Q.MADE_BY - 3))]));
  return text(a) === text(b);
}
/** The header of an empty sequence or song, as the unit makes it. */
export function initHeader(name, song = false, M = MODELS.sd1) {
  const h = new Uint8Array(Q.HEADER), field = P.packedField(Q.TRACKS_AT);
  h[1] = song ? 1 : 2; h[Q.BARS + 1] = song ? 0 : 1; h[16] = 4; h[17] = 2; h[Q.TEMPO] = song ? 0 : 120; h[27] = 255;
  for (let t = 0; t < Q.TRACKS; t++) { for (const [k, v] of Object.entries({ ...TRACK_INIT, pan: 255, status: 1, channel: t, midiprog: t, pressure: t ? 1 : 2, program: t ? P.NONE : 0 })) field(t, k).set(h, v); Q.setTrackOn(h, t, true); }
  h[Q.HEADER_SELECTED] = 1; P.setPresetEffect(h, effectAtStart(), Q.HEADER_EFFECT); h.set(M.madeBy, Q.MADE_BY);
  return Q.setHeaderName(h, name);
}

/** Preset d into place n: reads all 20, changes one, writes them and reads them back. */
export async function storePreset(api, M, n, d) {
  const u = link(api.g), all = await u.presets(); // nothing is written to a unit that cannot be read
  all.set(d.subarray(0, PRESET_SIZE), n * PRESET_SIZE);
  await u.writePresets(all);
  const back = await u.presets();
  if (back.some((x, i) => x !== all[i])) throw new Error(`The ${M.name} did not keep the preset as sent.`);
  return true;
}

/** Program d into place n through the whole bank. VFX-SD 1.33 has no button releases over MIDI (it answers 03), so the Store of the
 * others, which holds WRITE, does nothing there. */
export async function storeByBank(api, M, n, d) {
  const u = link(api.g), all = Uint8Array.from(await u.programs());
  all.set(d.subarray(0, PROGRAM_SIZE), n * PROGRAM_SIZE);
  await u.writePrograms(all);
  const back = await u.programs();
  if (back.length !== all.length || back.some((x, i) => x !== all[i])) throw new Error(`The ${M.name} did not keep the programs as sent.`);
  return true;
}

// ------------------------------------------------------------------ demo mode and tests
function demoMemory(M) {
  const places = new Array(Q.PLACES).fill(null), notes = [], field = P.packedField(Q.TRACKS_AT);
  const named = (name, song) => { const h = initHeader(name, song, M); [9, 14, 20].forEach((n, t) => field(t, 'program').set(h, n)); return h; };
  for (let i = 0; i < 16; i++) notes.push({ start: i * 48, end: i * 48 + 40, note: 36 + [0, 12, 7, 12, 3, 12, 10, 7][i % 8], velocity: i % 4 ? 80 : 110, track: 0 });
  for (let b = 0; b < 2; b++) for (const n of [60, 63, 67]) notes.push({ start: b * 384, end: b * 384 + 300, note: n + 5 * b, velocity: 80, track: 1 });
  places[1] = { header: named('DEMO GROOVE'), data: Q.buildData(notes, 768) };
  places[1].header[Q.BARS + 1] = 2;
  places[0] = { header: named('DEMO SONG', true), data: Q.encodeSong([{ place: 1, repeats: 2, transpose: 0, tracks: 'PPPPPPPPPPPP' }, { place: 1, repeats: 2, transpose: 5, tracks: 'TTPPPPPPPPPP' }]) };
  return Q.joinMemory({ front: new Uint8Array(0), places, tail: Uint8Array.from([0, 1, 0, 0, 0, 0, 127, 0, 2, 0, 2, 2, 2, 1, 1, 0, 1, 0, 0, 0, 0]), room: 299008 });
}
function simulate(M, params, starts) {
  const bank = new Uint8Array(PROGRAM_SIZE * INTERNAL);
  const wave = params.find((p) => p.key === 'v1wave');
  for (let n = 0; n < INTERNAL; n++) {
    const d = initProgram(`DEMO ${P.place(n)}`);
    writeParam(d, wave, (n * 7) % M.waves); writeParam(d, params.find((p) => p.key === 'v1fc1'), 127 - ((n * 5) % 90));
    if (n === 1) P.setTable(d, 1);
    if (n === 2 && M.map) P.setTable(d, 2);
    if (n % 3 === 0) { P.setVoiceWave(d, 1, (n * 11 + 3) % M.waves); for (let i = 0; i < 4; i++) d[P.MASKS + i] |= 2; }
    bank.set(d, n * PROGRAM_SIZE);
  }
  const presets = new Uint8Array(PRESET_SIZE * PRESETS);
  for (let n = 0; n < PRESETS; n++) { const d = starts.preset(); d[10] = n; d[21] = n + 6; presets.set(d, n * PRESET_SIZE); }
  const st = { bank, presets, edit: programIn(bank, 0), preset: presetIn(presets, 0), tracks: starts.tracks(), held: [], sound: 0 };
  for (let t = 0; t < 4; t++) st.tracks[P.TRACK * t] = t;
  if (M.sequencer) { st.memory = demoMemory(M); st.size = 0; }
  const press = (c) => {
    if (c === WRITE + RELEASE) { if (st.held[0] === WRITE && st.held[1] < 10 && st.held[2] >= SOFT) st.bank.set(st.edit, (st.held[1] * 6 + st.held[2] - SOFT) * PROGRAM_SIZE); st.held = []; } else if (c >= RELEASE) st.held = []; else st.held.push(c);
  };
  const change = (voice, page, slot, value) => {
    const p = params.find((x) => (x.voice ?? 0) === voice && x.at && !/class|low|high/.test(x.key) && (() => { const y = { ...x, ...(x.dynamic?.(st.edit) ?? {}) }; return !y.hidden && y.at[0] === page && (/semi$/.test(x.key) ? y.at[1] + 1 : y.at[1]) === slot; })());
    if (page === 7 && slot === 0) P.setVoiceWave(st.edit, voice, value);
    else if (page === 0xf && slot === 5) st.edit.set([value >> 8, value & 255], voice * P.VOICE + 60);
    else if (p) writeParam(st.edit, p, p.signed || p.min < 0 ? (value << 24) >> 24 : value);
  };
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0, 6, 2, 0x0f, 5, 0, M.member, 0, 0, 0, ...M.version, 0xf7]];
      if ((d[0] & 0xf0) === 0xc0) { st.edit = programIn(st.bank, d[1] < 120 ? d[1] % INTERNAL : 0); return []; }
      if (!isVfx(d)) return null;
      const x = body(d);
      if (d[5] === TYPE.command) {
        if (x[0] === 0) { press(x[1]); return []; }
        if (x[0] === 1) { change(x[1], x[2], x[3], (x[4] << 8) | x[5]); return []; }
        if (x[0] === 5) return [programFrame(0, st.edit)];
        if (x[0] === 6) return [frame(0, TYPE.preset, st.preset)];
        if (x[0] === 7) return [frame(0, TYPE.tracks, st.tracks)];
        if (x[0] === 9) return [frame(0, TYPE.programs, st.bank)];
        if (x[0] === 0x0a) return [frame(0, TYPE.presets, st.presets)];
        if (M.sequencer && (x[0] === 0x0b || x[0] === 0x0c)) { st.size = x[0]; return [frame(0, TYPE.answer, [4])]; }
        if (M.sequencer && x[0] === 0x0e) return [command(0, 0x0c, ...Q.memorySize(st.memory)), frame(0, TYPE.places, st.memory)];
        return [];
      }
      if (isProgram(d)) st.edit = x; else if (isBank(d)) st.bank = x; else if (isPreset(d)) st.preset = x; else if (isPresets(d)) st.presets = x; else if (isTracks(d)) st.tracks = x;
      else if (d[5] === TYPE.places && st.size === 0x0c) { st.memory = x; st.size = 0; } else if (d[5] === TYPE.place && st.size === 0x0b) {
        const p = Q.splitMemory(st.memory), n = p.places.findIndex((y) => !y);
        if (n >= 0) { p.places[n] = Q.splitPlace(x); st.memory = Q.joinMemory(p); }
        st.size = 0;
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition of one model
const COMMANDS = ['panel button', 'one parameter', null, null, null, 'request: current program', 'request: current preset', 'request: tracks', 'request: everything', 'request: all programs', 'request: all presets', 'size of a sequence', 'size of all sequences', 'request: a sequence', 'request: all sequences'];
const TYPES = { 1: 'answer', 2: 'program', 3: 'all 60 programs', 4: 'preset', 5: 'all 20 presets', 9: 'a sequence', 10: 'all sequences', 11: 'the 12 tracks' };
const presetPlace = (n) => `${n < 10 ? 'A' : 'B'}${n % 10}`;

export function vfxDevice(model) {
  const M = MODELS[model];
  const chOf = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const params = P.programParams(M).map((p) => ({ ...p, sendKey: !p.at ? 'whole' : p.message ? `${p.at}.${p.voice}` : p.key }));
  const preset = P.presetParams(M).map((p) => ({ ...p, sendKey: 'whole' }));
  const tracks = P.tracksParams(M).map((p) => ({ ...p, sendKey: 'whole' }));
  const TR = vfxTranslator(M, params, preset, tracks);
  const groups = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
  const starts = {
    preset: () => { const d = fillTracks(preset, new Uint8Array(PRESET_SIZE), 3, { program: 0 }); d[33] = 0x0d; return P.setPresetEffect(d, effectAtStart()); },
    tracks: () => { const d = fillTracks(tracks, new Uint8Array(TRACKS_SIZE), P.TRACKS, { program: 0 }); d[P.SELECTED] = 1; d.set(effectAtStart(), P.TRACKS_EFFECT); return d; },
  };

  const dump = (ch, type, d) => frame(ch, type, safe(M, type, d));
  const program = (ch, d) => dump(ch, TYPE.program, d);
  const cache = {};
  const cached = async (what, api) => { if (!cache[what] || Date.now() - cache[what].at > 60000) cache[what] = { data: await link(api.g)[what](), at: Date.now() }; return cache[what].data; };
  const forget = (out) => { cache.programs = null; return out; };

  const envelopes = Object.fromEntries(Array.from({ length: P.VOICES }, (_, v) => [1, 2, 3].map((e) => {
    const k = (x) => `v${v + 1}e${e}${x}`;
    return [`ENV${e} voice ${v + 1}`, { envelope: { times: [0, 1, 2, 3, 4].map((i) => k(`t${i}`)), levels: [k('l1'), k('l2'), k('l3'), k('l4'), 0], start: k('l0'), sustain: 3 } }];
  })).flat());
  const programLabel = P.programOptions(M).label;
  const presetText = (names, d) => [10, 21, 32].map((o) => d[o]).filter((n) => n !== P.NONE).map((n) => names?.get?.(`0:${n}`) || programLabel(n)).join(', ') || 'No programs';
  const trackSections = (count) => [...Array.from({ length: count }, (_, t) => ({ key: `track${t + 1}`, label: `Track ${t + 1}` })), { key: 'effect', label: 'Effect' }];
  const kit = !M.map ? {} : {
    kit: {
      label: 'Drum map', section: 'map',
      maps: (d) => (d[P.TABLE] === 2 ? [{ key: 'map', label: 'Drum map', kit: { label: 'Drum map', notes: Array.from({ length: P.MAP_KEYS[1] }, (_, i) => ({ note: P.MAP_KEYS[0] + i, label: P.keyName(P.MAP_KEYS[0] + i) })) } }] : []),
      columns: [{ key: 'dw', label: 'Wave' }, { key: 'dv', label: 'Voice', help: 'D1 to D4: voice 1 to 4 with the wave of this row. OO, O*, *O, **: the voices of that patch select with their own waves.' }, { key: 'dl', label: 'Volume' }, { key: 'dp', label: 'Pitch' }, { key: 'da', label: 'Pan' }],
      param: (_m, col, note) => params.find((p) => p.key === `${col}${note}`),
      channel: (_m, g) => chOf(g.ctx),
    },
  };
  const part = (key, page, icon, label, size, list, count, init, cmd, type, match, to, from, more) => ({
    key, page, icon, label, size, init, request: (ctx) => command(chOf(ctx), cmd), match, decode: body,
    params: list, sendParam: (_p, _v, d, ctx) => dump(chOf(ctx), type, d), cols: 4, layout: groups(list), namesFrom: ['program'], sections: trackSections(count),
    sendAll: { label: 'Send', title: `Send all of it (heard at once${key === 'preset' ? ', not stored' : ''})`, build: (d, ctx) => dump(chOf(ctx), type, d) },
    toSyx: (d, ctx) => dump(chOf(ctx), type, d), fromSyx: (msgs) => { const m = msgs.find(match); return m ? body(m) : null; },
    generator: false, toCommon: to, fromCommon: from, ...more,
  });

  return {
    simulate: () => simulate(M, params, starts),
    coverage: `Edits every parameter of the ${M.name}'s programs and effects, pitch tables${M.map ? ' and drum maps' : ''}, its presets and its 12 tracks; reads, names and stores the 60 programs and 20 presets${M.sequencer ? '; reads and writes the 60 sequences and songs, with notes from and to MIDI files' : ''}. Not covered: the MASTER and MIDI settings, which the unit does not send. Checked by running the ${M.name}'s own software (${M.checked}) in an emulator, not on a unit.`,
    unitSetup: [
      { name: 'SYS-EX', value: 'ON', where: 'Second MIDI page (press the MIDI button twice)', need: 'everything: the unit takes no SysEx otherwise.', required: true, more: 'It is OFF when the unit is reset.' },
      { name: 'PROG-CHG', value: 'ON', where: 'Second MIDI page (press the MIDI button twice)', need: 'choosing programs from the editor.' },
      ...(M.sequencer ? [{ name: 'SEQUENCER-OS', value: 'loaded', where: 'STORAGE, DISK, LOAD, TYPE = SEQUENCER-OS, with the unit\'s own disk', need: 'the Sequences page. Everything else works without it.', ...(M.sequencerNote ? { more: M.sequencerNote } : {}) }] : []),
    ],
    sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
    minGap: 40,
    gapAfter: pauseAfter,
    deviceIds: [M.id],
    recognise: (raw) => isVfx(raw),
    describe(raw) {
      if (!isVfx(raw)) return null;
      const x = raw[5] <= 1 ? body(raw) : null;
      return `Ensoniq ${M.name} ${raw[5] === 0 ? COMMANDS[x[0]] ?? `command ${x[0]}` : TYPES[raw[5]] ?? `message type ${raw[5]}`}${isProgram(raw) ? ` "${P.programName(body(raw))}"` : ''}`;
    },
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true, init: () => initProgram(),
        request: (ctx) => command(chOf(ctx), 5), match: isProgram, decode: body,
        params, cols: 4, layout: groups(params),
        sendParam(p, v, d, ctx) {
          const where = p.dynamic?.(d, ctx)?.at ?? p.at;
          if (!where) return program(chOf(ctx), d);
          return [...paramFrames(chOf(ctx), p.voice ?? 0, where, p.message ? p.message(d) : v), ...(p.then ? paramFrames(chOf(ctx), 0, ...p.then(d)) : [])];
        },
        sections: [...Array.from({ length: P.VOICES }, (_, v) => ({ key: `voice${v + 1}`, label: `Voice ${v + 1}` })), { key: 'program', label: 'Program and effect' }, { key: 'pitch', label: 'Pitch table' }, ...(M.map ? [{ key: 'map', label: 'Drum map' }] : [])],
        ...kit, groupInfo: envelopes,
        name: P.programName, setName: P.setProgramName,
        nameField: { length: 11, get: P.programName, set: P.setProgramName, chars: charRange(32, 95), send: (d, ctx) => program(chOf(ctx), d), help: 'Up to 11 capitals, digits, space and signs' },
        note: `Changes are heard at once and are not stored: use Store. Each one takes the ${M.name}'s display to its PITCH or effect page. With a pitch table${M.map ? ' or drum map' : ''} on, there are no voices 5 and 6.`,
        sendAll: { label: 'Send to edit buffer', title: 'Send the whole program (heard at once, not stored); the unit then shows its WRITE page', build: (d, ctx) => loadFrames(chOf(ctx), M, safe(M, TYPE.program, d)) },
        toSyx: (d, ctx) => program(chOf(ctx), d),
        fromSyx: (msgs) => { const m = msgs.find(isProgram) || msgs.find(isBank); return m ? body(m).slice(0, PROGRAM_SIZE) : null; },
        actions: [
          { label: 'Init', title: 'Six of the unit\'s own default voices, the first one playing', run: (api) => api.setData(initProgram()) },
          {
            label: 'Copy voice…', title: 'Copy one voice of this program onto another',
            run: async (api) => {
              const options = Array.from({ length: P.voiceCount(api.data) }, (_, v) => ({ value: v, label: `Voice ${v + 1} ${P.waveName(P.voiceWave(api.data, v))}` }));
              const f = await api.form('Copy voice', [{ key: 'from', label: 'From', type: 'select', value: 0, options }, { key: 'to', label: 'To', type: 'select', value: 1, options }], 'Copy', 'This replaces all settings of the second voice.');
              if (!f) return;
              const d = Uint8Array.from(api.data), a = Number(f.from) * P.VOICE;
              d.set(d.slice(a, a + P.VOICE), Number(f.to) * P.VOICE);
              api.setData(d);
            },
          },
          ...(M.id === 'ensoniq-vfxsd' ? [{
            label: 'Store by bank…', title: 'For old software (1.33), where Store does nothing. Takes about 70 seconds.', needs: ['sysex', 'pauses'],
            run: async (api) => {
              const f = await api.form('Store by bank', [{ key: 'n', label: 'Program', type: 'select', value: 0, options: Array.from({ length: INTERNAL }, (_, n) => ({ value: n, label: `${P.place(n)} ${api.g.slotNames?.program?.get?.(`0:${n}`) ?? ''}`.trim() })) }], 'Store',
                'This replaces that program. The editor reads all 60, changes this one, writes them back and checks them. If the first read fails, nothing is written.');
              if (!f) return;
              const n = Number(f.n), d = safe(M, TYPE.program, api.data);
              if (!(await busy(api, `Storing in ${P.place(n)}`, () => storeByBank(api, M, n, d)))) return;
              cache.programs = null;
              api.g.setSlotName?.('program', 0, n, P.programName(d));
              api.toast(`Stored in ${P.place(n)} and checked`, 'good');
            },
          }] : []),
        ],
        slots: {
          label: 'Programs', banks: [[0, 'Internal']], count: INTERNAL, slotLabel: (_b, i) => P.place(i), name: P.programName,
          fetch: async (api, _b, i) => programIn(await cached('programs', api), i),
          scanBank: async (api, _b, onName) => { cache.programs = null; const bank = await cached('programs', api); for (let i = 0; i < INTERNAL; i++) onName(i, P.programName(programIn(bank, i))); },
          recall: (_b, i, ctx) => [[0xc0 | chOf(ctx), i]],
          store: (_b, i, ctx, d) => forget(storeFrames(chOf(ctx), i, safe(M, TYPE.program, d))),
          writable: () => true,
          note: 'Numbered as on the unit: bank 0-9 and one of its six programs. Store presses the unit\'s own buttons over MIDI: leave its panel alone meanwhile. The names take about 20 seconds to read.',
        },
        generator: true,
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      part('preset', 'Preset', '▤', 'Preset', PRESET_SIZE, preset, 3, starts.preset, 6, TYPE.preset, isPreset, TR.presetToCommon, TR.presetFromCommon, {
        note: 'Three programs and an effect. Changes are heard at once and are not stored: use Store. Presets have no names of their own.',
        actions: [
          { label: 'Init', title: 'One program on all keys', run: (api) => api.setData(starts.preset()) },
          {
            label: 'Store…', title: `Write it into one of the ${M.name}'s 20 presets`, needs: ['sysex', 'pauses'],
            run: async (api) => {
              const f = await api.form('Store preset', [{ key: 'n', label: 'Preset', type: 'select', value: 0, options: Array.from({ length: PRESETS }, (_, n) => ({ value: n, label: `${presetPlace(n)} ${api.g.slotNames?.preset?.get?.(`0:${n}`) ?? ''}`.trim() })) }], 'Store',
                `This replaces that preset. The ${M.name} takes its presets together, so the editor reads all 20, changes this one, writes them back and checks them. If the first read fails, nothing is written.`);
              if (!f) return;
              const n = Number(f.n), d = safe(M, TYPE.preset, api.data);
              if (!(await busy(api, `Storing in ${presetPlace(n)}`, () => storePreset(api, M, n, d)))) return;
              cache.presets = null;
              api.g.setSlotName?.('preset', 0, n, presetText(api.g.slotNames?.program, d));
              api.toast(`Stored in ${presetPlace(n)} and checked`, 'good');
            },
          },
        ],
        slots: {
          label: 'Presets', banks: [[0, 'Presets']], count: PRESETS, slotLabel: (_b, i) => presetPlace(i), name: (d) => presetText(null, d),
          fetch: async (api, _b, i) => presetIn(await cached('presets', api), i),
          scanBank: async (api, _b, onName) => { cache.presets = null; const all = await cached('presets', api); for (let i = 0; i < PRESETS; i++) onName(i, presetText(api.g.slotNames?.program, presetIn(all, i))); },
          writable: () => false,
          note: 'Shown by the programs they use. Edit opens one here; Send plays it. To write one use Store… above.',
        },
      }),
      part('tracks', 'Tracks', '☰', 'Tracks', TRACKS_SIZE, tracks, P.TRACKS, starts.tracks, 7, TYPE.tracks, isTracks, TR.tracksToCommon, TR.tracksFromCommon, {
        note: 'The 12 tracks that play now (MULTI mode, or the current sequence\'s). Each change sends all of them.',
        actions: [{ label: 'Init', title: 'One program on track 1, the others not used', run: (api) => api.setData(starts.tracks()) }],
        multi: {
          page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: (i) => `track${i + 1}`, partLabel: (i) => `Track ${i + 1}`,
          on: (i, d) => d[P.TRACK * i] !== P.NONE,
          columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Status', params: ['Status'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Effect bus', params: ['Effect bus'] }, { label: 'Keys', params: ['Key zone low', 'Key zone high'] }],
          note: `The tracks answer on their own channels when MODE on the ${M.name}'s MIDI page is MULTI.`,
        },
      }),
    ],
    ...(!M.sequencer ? {} : { pages: [{
      key: 'sequences', label: 'Sequences', icon: '♫',
      view: (root, g) => {
        let v = null;
        import('./ensoniq-vfx-sequences-view.js').then((m) => { v = m.sequencesView(root, g, M); }).catch((err) => g.error(err, 'Sequences page'));
        return { destroy: () => v?.destroy?.() };
      },
    }] }),
    libraryItems: (msgs) => msgs.flatMap((m, k) => {
      if (isProgram(m)) { const d = body(m); return [{ key: `p${k}`, label: 'Program', name: P.programName(d), object: 'program', data: d, msgs: loadFrames(m[4], M, safe(M, TYPE.program, d)) }]; }
      if (isBank(m)) {
        const bank = body(m);
        return [{ key: `b${k}`, label: 'All 60 programs (replaces them)', name: '', msgs: [dump(m[4], m[5], body(m))] },
          ...Array.from({ length: INTERNAL }, (_, n) => { const d = programIn(bank, n); return { key: `b${k}.${n}`, label: `Program ${P.place(n)}`, name: P.programName(d), object: 'program', data: d, msgs: storeFrames(m[4], n, safe(M, TYPE.program, d)) }; })];
      }
      if (isPreset(m)) { const d = body(m); return [{ key: `s${k}`, label: 'Preset', name: presetText(null, d), object: 'preset', data: d, msgs: [dump(m[4], TYPE.preset, d)] }]; }
      if (isPresets(m)) {
        const all = body(m);
        return [{ key: `s${k}`, label: 'All 20 presets (replaces them)', name: '', msgs: [dump(m[4], m[5], body(m))] },
          ...Array.from({ length: PRESETS }, (_, n) => { const d = presetIn(all, n); return { key: `s${k}.${n}`, label: `Preset ${presetPlace(n)}`, name: presetText(null, d), object: 'preset', data: d, msgs: [dump(m[4], TYPE.preset, d)] }; })];
      }
      if (isTracks(m)) return [{ key: `t${k}`, label: 'The 12 tracks (replaces them)', name: '', object: 'tracks', data: body(m), msgs: [dump(m[4], TYPE.tracks, body(m))] }];
      const one = (x, key, where) => ({ key, label: `${Q.isSong(x) ? 'Song' : 'Sequence'}${where}`, name: Q.headerName(x.header), msgs: [command(m[4], 0x0b, ...Q.placeSize(x)), dump(m[4], TYPE.place, Q.placeBytes(x))] });
      if (M.sequencer) try {
        if (isVfx(m, TYPE.places)) { const mem = body(m); return [{ key: `q${k}`, label: 'All sequences and songs (replaces them)', name: '', msgs: [command(m[4], 0x0c, ...Q.memorySize(mem)), dump(m[4], TYPE.places, mem)] }, ...Q.splitMemory(mem).places.flatMap((x, n) => (x ? [one(x, `q${k}.${n}`, ` ${Q.placeLabel(n)}`)] : []))]; }
        if (isVfx(m, TYPE.place)) return [one(Q.splitPlace(body(m)), `q${k}`, '')];
      } catch { /* a damaged dump: nothing to offer */ }
      return [];
    }),
    fullDump: [
      { label: 'Programs', bytes: (ctx) => command(chOf(ctx), 9), expect: 1, timeout: 40000, seconds: 21, accept: isBank },
      { label: 'Presets', bytes: (ctx) => command(chOf(ctx), 0x0a), expect: 1, timeout: 8000, seconds: 1, accept: isPresets },
      { label: 'Tracks', bytes: (ctx) => command(chOf(ctx), 7), expect: 1, timeout: 5000, seconds: 1, accept: isTracks },
      // the unit says the size first and, unanswered, sends the data by itself
      ...(M.sequencer ? [{ label: 'Sequences and songs', bytes: (ctx) => command(chOf(ctx), 0x0e), expect: (got) => got.some((r) => isVfx(r, TYPE.places)), timeout: 260000, seconds: 20, accept: (raw) => isSize(raw, 0x0c) || isVfx(raw, TYPE.places) }] : []),
    ],
    requests: [
      { label: 'Current program', bytes: (ctx) => command(chOf(ctx), 5) },
      { label: 'Current preset', bytes: (ctx) => command(chOf(ctx), 6) },
      { label: 'The 12 tracks', bytes: (ctx) => command(chOf(ctx), 7) },
      { label: 'All 60 programs', bytes: (ctx) => command(chOf(ctx), 9) },
      { label: 'All 20 presets', bytes: (ctx) => command(chOf(ctx), 0x0a) },
      ...(M.sequencer ? [{ label: 'All sequences and songs', bytes: (ctx) => command(chOf(ctx), 0x0e) }] : []),
    ],
    midiNotes: [
      'The SysEx device ID is the base channel less one: set both to the unit\'s BASE-CHAN.',
      'Program changes 1-60 choose the internal programs, 61-120 a cartridge\'s. The ROM programs cannot be reached over MIDI.',
    ],
    _model: M,
  };
}
