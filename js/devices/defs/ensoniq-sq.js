// The Ensoniq SQ-1 family (1990-93): the SQ-1 (Plus), SQ-2 and KS-32 keyboards and the SQ-R (Plus) rack. One OS family
// (68000), one program of 204 bytes, one set of messages. The KT-76 (ensoniq-kt76.js) speaks the same messages about sounds
// of its own: its model object brings the parameters (`P`) and the family code its messages carry (`product`). Everything here was read from the units' own OS, run in an
// emulator (tools/ensoniq/sq1/board.mjs), and the editor's own messages were checked through it (check_editor.mjs).
// See docs/devices/ensoniq-sq1.md. No unit was connected.
//
// SysEx F0 0F <06, the KT-76: 08> 00 <base channel> <type> <data as nybbles, high first> F7, no checksum:
//   0 command   1 answer (01 go on, 00 no)   2 one program (to the edit buffer)   3 all 80 programs   4 one preset,
//   sequence or song   5 all of them. Commands: 00 panel button (a release = press + 60h), 01 current program, 02 all
//   programs, 03 current sequence or preset, 04 all sequences, 06 / 07 the size of one / all.
// - The units say the size (06 / 07) before type 4 / 5 and wait for an answer; the keyboards want the same.
// - A program is edited by sending it whole. Nothing stores one but the panel: the keyboards' buttons are pressed over
//   MIDI; the racks have no number buttons, so there Store writes all 80 back with one changed.
import { charRange } from '../generic/namefield.js';
import { sqTranslator } from './ensoniq-sq-translate.js';
import { STANDARD_INIT, DRUM_INIT } from './ensoniq-sq-fw.js';
import * as SQ_PARAMS from './ensoniq-sq-params.js';
import * as Q from './ensoniq-sq-sequences.js';

export const { PROGRAM_SIZE, INTERNAL } = SQ_PARAMS;
const paramsOf = (M) => M.P ?? SQ_PARAMS;
export const MODELS = {
  sq1: { id: 'ensoniq-sq1', name: 'SQ-1', version: [3, 2], checked: '1.01, 1.10 (Plus) and 2.03', sources: 'sq1', effects: 'sq1', rom: 'sq1', places: 100, track: 0x10 },
  sq2: { id: 'ensoniq-sq2', name: 'SQ-2', version: [0, 2], checked: '2.00', sources: 'sq2', effects: 'sq1', rom: 'sq2', places: 100, track: 0x90 },
  sqr: { id: 'ensoniq-sqr', name: 'SQ-R', rack: true, version: [3, 2], checked: '1.00, 1.02 and 2.03 (Plus)', sources: 'sq1', effects: 'sq1', rom: 'sq1', places: 80, track: 0x50 },
  ks32: { id: 'ensoniq-ks32', name: 'KS-32', version: [1, 3], checked: '3.00 and 3.01', sources: 'ks32', effects: 'ks32', rom: 'ks32', startVelocity: true, places: 100, track: 0x90 },
};

// ------------------------------------------------------------------ messages
export const TYPE = { command: 0, answer: 1, program: 2, programs: 3, place: 4, places: 5 };
export const nybbles = (bytes) => { const o = new Array(bytes.length * 2); for (let i = 0; i < bytes.length; i++) { o[2 * i] = bytes[i] >> 4; o[2 * i + 1] = bytes[i] & 15; } return o; };
export function body(raw) {
  const out = new Uint8Array(Math.max(0, (raw.length - 7) >> 1));
  for (let i = 0; i < out.length; i++) out[i] = ((raw[6 + 2 * i] & 15) << 4) | (raw[7 + 2 * i] & 15);
  return out;
}
const SQ = 6, KT = 8;
/** Where a message goes: the SysEx ID, with the unit's family code above it (none: the SQ-1's). */
export const address = (M, id) => ((M.product ?? SQ) << 8) | (id & 15);
const sender = (raw) => (raw[2] << 8) | raw[4];
export const frame = (to, type, bytes = []) => Uint8Array.from([0xf0, 0x0f, (to >> 8) || SQ, 0x00, to & 15, type, ...nybbles(bytes), 0xf7]);
export const command = (ch, ...bytes) => frame(ch, TYPE.command, bytes);
export const isSq = (raw, type = null) => raw?.[0] === 0xf0 && raw[1] === 0x0f && (raw[2] === SQ || raw[2] === KT) && raw[3] === 0 && raw.length > 7 && raw[raw.length - 1] === 0xf7 && (type === null || raw[5] === type);
export const isProgram = (raw) => isSq(raw, TYPE.program) && raw.length === 7 + 2 * PROGRAM_SIZE;
export const isBank = (raw) => isSq(raw, TYPE.programs) && raw.length === 7 + 2 * PROGRAM_SIZE * INTERNAL;
export const isSize = (raw, cmd) => isSq(raw, TYPE.command) && body(raw)[0] === cmd;
const RELEASE = 0x60;
/** Panel buttons pressed and let go, a message each. */
export const press = (ch, ...codes) => codes.flatMap((c) => [command(ch, 0, c), command(ch, 0, c + RELEASE)]);
const KEY = { tens: 0x00, units: 0x0a, enter: 0x1c, soft: 0x18, places: 0x15, sound: 0x14 };
export const programFrame = (ch, d) => frame(ch, TYPE.program, d.subarray(0, PROGRAM_SIZE));
/** A program to a keyboard and into internal place n by its own buttons: Enter, Enter, (away from ROM,) the number, Enter.
    The KT-76 leaves its sequencer pages first: there it would save the track's sound instead. */
export const storeFrames = (ch, n, d) => [...(ch >> 8 === KT ? press(ch, KEY.sound) : []), programFrame(ch, d), ...press(ch, KEY.enter, KEY.enter, KEY.soft, KEY.tens + Math.floor(n / 10), KEY.units + (n % 10), KEY.enter)];

/** A keyboard to preset or sequence n: its place page, the number (the tens twice: with a sequence chosen the first number button only opens the list). */
export const recallFrames = (ch, n) => { const tens = KEY.tens + Math.floor(n / 10); return press(ch, KEY.places, tens, tens, KEY.units + (n % 10)); };

// All 80 programs travel in number order
const bankAt = (n) => n * PROGRAM_SIZE;
export const programIn = (bank, n) => bank.slice(bankAt(n), bankAt(n) + PROGRAM_SIZE);
export const putProgram = (bank, n, d) => { bank.set(d.subarray(0, PROGRAM_SIZE), bankAt(n)); return bank; };

/** The pause a unit needs after a message (ms): measured in the emulator, with room to spare. */
export function pauseAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 400;
  if (!isSq(b)) return 0;
  switch (b[5]) {
    case TYPE.command: { const c = body(b); return c[0] ? 0 : c[1] >= RELEASE ? 500 : 80; }
    case TYPE.program: return 700;
    case TYPE.programs: return 2500;
    case TYPE.place: case TYPE.places: return 1500 + Math.ceil(b.length * 0.05);
    default: return 0;
  }
}

const fromHex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const startOf = (M, drum) => fromHex((M.starts ?? [STANDARD_INIT, DRUM_INIT])[drum ? 1 : 0]);
export const initProgram = (drum = false, M = MODELS.sq1) => paramsOf(M).setProgramName(startOf(M, drum), drum ? 'INIT DRUMS' : 'INIT');
/** A preset as the unit's own empty one: no track in use but the first, on ROM sound 0. */
export function initPreset(name = 'INIT PRESET', M = MODELS.sq1) {
  const h = new Uint8Array(Q.HEADER), P = paramsOf(M);
  h.set([0x1a], 1); h.set([4, 2], 0x14); h[0x1e] = 120;
  for (let t = 0; t < P.TRACKS; t++) h.set([0xff, 0xff, 127, M.centre ?? 0x80, 0, 0, 0x80, 4, M.track | t, 0x80 | (M.midiProgram ?? t), 21, 0, 108, 0], P.FIRST_TRACK + P.TRACK * t);
  h.set([0x40, 0], P.FIRST_TRACK);
  h[2] |= 0x80; h[0x90] = 1;
  h.set(startOf(M, false).subarray(193, 204), 0x98);
  h[0xa2] &= 31;
  return Q.setHeaderName(h, name);
}

// ------------------------------------------------------------------ demo mode and tests
function demoMemory(M) {
  const P = paramsOf(M);
  const places = new Array(Q.PLACES).fill(null);
  const preset = (n, name, sounds) => { const h = initPreset(name, M); sounds.forEach((s, t) => { h.set([0x40, s], P.FIRST_TRACK + P.TRACK * t); h[2 + t] |= 0x80; }); h[0] = n; return { data: Q.NO_DATA.slice(), header: h }; };
  if (M.rack) for (let n = 0; n < M.places; n++) places[n] = preset(n, `Preset-${Q.placeLabel(n)}`, [n]);
  else {
    places[0] = preset(0, 'SPLIT BASS', [3, 12]);
    const notes = [];
    for (let i = 0; i < 16; i++) notes.push({ start: i * 48, end: i * 48 + 40, note: 36 + [0, 12, 7, 12, 3, 12, 10, 7][i % 8], velocity: i % 4 ? 80 : 110, track: 0 });
    for (let b = 0; b < 2; b++) for (const n of [60, 63, 67]) notes.push({ start: b * 384, end: b * 384 + 300, note: n + 5 * b, velocity: 80, track: 1 });
    const s = preset(1, 'DEMO GROOVE', [9, 14]);
    s.header[0x13] = 2; s.data = Q.buildData(notes, 768);
    places[1] = s;
    const song = preset(70, 'DEMO SONG', [0]);
    song.header[1] = 0x1b; song.header[0x1e] = 0; song.data = Q.encodeSong([{ place: 1, repeats: 2, transpose: 0, tracks: 'PPPPPPPP' }, { place: 1, repeats: 2, transpose: 5, tracks: 'TTPPPPPP' }]);
    places[70] = song;
  }
  return Q.joinMemory({ places, tail: new Uint8Array(M.tail ?? Q.TAIL), mark: M.mark, room: 60000 });
}
function simulate(M) {
  const P = paramsOf(M);
  const named = (n) => { const d = initProgram(n % 10 === 9, M); P.setProgramName(d, `Demo ${Q.placeLabel(n)}`); if (!P.isDrum(d)) for (let v = 0; v < 3; v++) { P.setVoiceWave(d, v * P.VOICE, M.demoWave?.(n) ?? (n * 7) % 121); d[v * P.VOICE + 36] = 127 - ((n * 5) % 90); } return d; };
  const bank = new Uint8Array(PROGRAM_SIZE * INTERNAL);
  for (let n = 0; n < INTERNAL; n++) putProgram(bank, n, named(n));
  const memory = demoMemory(M), rom = P.romNames(M);
  const st = { bank, memory, edit: named(0), sound: [124, 0], page: '', tens: 0, number: 0, preset: Q.splitMemory(memory).places.find(Boolean) };
  const choose = () => { const [b, n] = st.sound; if (b === 124 && n < INTERNAL) st.edit = programIn(st.bank, n); else if (b === 125 && rom[n]) st.edit = P.setProgramName(named(n), rom[n].replace(/ \(1\.0x.*/, '')); };
  const button = (c) => {
    if (M.rack || c >= RELEASE) return;
    if (c === KEY.places) { st.page = 'places'; return; }
    if (st.page === 'places' && c < 8) { st.tens = c; return; }
    if (st.page === 'places' && c >= 10 && c < 20) { st.preset = Q.splitMemory(st.memory).places[st.tens * 10 + c - 10] ?? st.preset; return; }
    if (c === KEY.enter) {
      if (st.page === 'new') st.page = 'save'; else if (st.page === 'save') st.page = 'where'; else if (st.page === 'where') { putProgram(st.bank, st.number, st.edit); st.page = ''; }
    } else if (st.page === 'where' && c < 8) st.number = c * 10 + (st.number % 10); else if (st.page === 'where' && c >= 10 && c < 20) st.number = Math.floor(st.number / 10) * 10 + c - 10;
  };
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0, 6, 2, 0x0f, M.product ?? SQ, 0, M.rack ? 1 : 0, 0, 0, 0, ...M.version, 0xf7]];
      if (M.choose && (d[0] & 0xf0) === 0xb0) { if (d[1] === 32) st.sound = [124 + d[2], st.sound[1]]; return []; }
      if ((d[0] & 0xf0) === 0xc0) { if (d[1] >= 124) st.sound = [d[1], st.sound[1]]; else { st.sound = [st.sound[0], d[1]]; choose(); } return []; }
      if (!isSq(d) || d[2] !== (M.product ?? SQ)) return null;
      const x = body(d), me = address(M, 0);
      if (d[5] === TYPE.command) {
        if (x[0] === 0) { button(x[1]); return []; }
        if (x[0] === 1) return [programFrame(me, st.edit)];
        if (x[0] === 2) return [frame(me, TYPE.programs, st.bank)];
        if (x[0] === 3) return [command(me, 6, ...Q.placeSize(st.preset)), frame(me, TYPE.place, Q.placeBytes(st.preset))];
        if (x[0] === 4) return [command(me, 7, ...Q.memorySize(st.memory)), frame(me, TYPE.places, st.memory)];
        if (x[0] === 6 || x[0] === 7) { st.size = x[0]; return [frame(me, TYPE.answer, [1])]; }
        return [];
      }
      if (d[5] === TYPE.program) { if ((x[203] & 31) <= 12) { st.edit = x; st.page = 'new'; } return []; }
      if (d[5] === TYPE.programs) { st.bank = x; return []; }
      if (d[5] === TYPE.places) { if (st.size === 7) st.memory = x; st.size = 0; return []; }
      if (d[5] === TYPE.place) {
        if (st.size !== 6) return [];
        if (M.rack) { const y = Q.splitPlace(x), h = y.header; h.set(st.preset.header.subarray(2, 18), 2); h[0] = st.preset.header[0]; h[0x1e] = st.preset.header[0x1e]; st.preset = y; } else {
          const p = Q.splitMemory(st.memory), y = Q.splitPlace(x), from = Q.isSong(y) ? Q.FIRST_SONG : 0;
          let n = from; while (p.places[n]) n++;
          p.places[n] = y; st.memory = Q.joinMemory(p); st.preset = y;
        }
        st.size = 0;
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ reading and writing a unit
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** What the pages and actions do with a unit: g is the editor's own object ({ client, ctx, demo, ... }). */
export function link(g, M) {
  const ch = () => address(M, g.ctx?.deviceId ?? 0);
  const ask = async (msg, match, timeout) => { const r = await g.client.request(Uint8Array.from(msg), { match: (_m, raw) => match(raw), timeout }); return r.raw ?? r; };
  const rest = (ms) => sleep(g.demo ? 0 : ms);
  const settle = async (msg) => { await g.client.send(Uint8Array.from(msg)); await g.client.drain?.(); }; // gapAfter gives the unit its time
  /** Size, the answer, then the data (the demo unit sends size and data together). */
  async function read(cmd, size, type) {
    const first = await ask(command(ch(), cmd), (raw) => (!g.demo && isSize(raw, size)) || isSq(raw, type), 5000);
    if (isSq(first, type)) return body(first);
    const n = body(first), bytes = n[1] * 0x1000000 + (n[2] << 16) + (n[3] << 8) + n[4] + 20000;
    const d = body(await ask(frame(ch(), TYPE.answer, [1]), (raw) => isSq(raw, type), 8000 + bytes * 0.8));
    await rest(500);
    return d;
  }
  async function write(size, sizeBytes, type, bytes) {
    const a = body(await ask(command(ch(), size, ...sizeBytes), (raw) => isSq(raw, TYPE.answer), 5000));
    if (a[0] !== 1) throw new Error(`The ${M.name} has no room for it.`);
    await settle(frame(ch(), type, bytes));
  }
  return {
    ch,
    programs: async () => { const d = body(await ask(command(ch(), 2), isBank, 20000)); await rest(500); return d; },
    writePrograms: (bank) => settle(frame(ch(), TYPE.programs, bank)),
    memory: async () => { const d = await read(4, 7, TYPE.places); Q.splitMemory(d); return d; },
    writeMemory: (mem) => write(7, Q.memorySize(mem), TYPE.places, mem),
    place: async () => Q.splitPlace(await read(3, 6, TYPE.place)),
    addPlace: (x) => write(6, Q.placeSize(x), TYPE.place, Q.placeBytes(x)),
  };
}
/** Two sequencer memories hold the same presets, sequences and songs. */
export function sameMemory(a, b) {
  const text = (m) => JSON.stringify(Q.splitMemory(m).places.map((x) => x && Array.from(Q.placeBytes(x))));
  return text(a) === text(b);
}

async function busy(api, text, run) {
  api.g.setBusy?.(1, text);
  try { return await run(); } catch (err) { if (!api.g.error) throw err; api.g.error(err, text); return null; } finally { api.g.setBusy?.(0); }
}
/** Racks: program d into internal place n. Reads all 80, changes one, writes them and reads them back. */
export async function storeByBank(api, M, n, d) {
  const u = link(api.g, M), bank = await u.programs(); // nothing is written to a unit that cannot be read
  putProgram(bank, n, d);
  await u.writePrograms(bank);
  const back = programIn(await u.programs(), n);
  if (back.some((x, i) => x !== d[i])) throw new Error(`The ${M.name} did not keep the program as sent.`);
  return true;
}
/** A preset into place n, the same way; notes already in that place stay. */
export async function storePreset(api, M, n, h) {
  const u = link(api.g, M), mem = await u.memory(), p = Q.splitMemory(mem);
  const header = Uint8Array.from(h), old = p.places[n];
  if (old && Q.hasNotes(old)) header.set(old.header.subarray(0x12, 0x16), 0x12); // bars and time belong to its notes
  p.places[n] = { data: old ? old.data : Q.NO_DATA.slice(), header };
  const want = Q.joinMemory(p);
  await u.writeMemory(want);
  if (!sameMemory(await u.memory(), want)) throw new Error(`The ${M.name} did not keep the preset as sent.`);
  return true;
}

// ------------------------------------------------------------------ the definition of one model
const COMMANDS = ['panel button', 'request: current program', 'request: all programs', 'request: current sequence or preset', 'request: all sequences', 'request: everything', 'size of one sequence', 'size of all sequences'];
const TYPES = [null, 'answer', 'program', 'all 80 programs', 'one preset, sequence or song', 'all presets, sequences and songs'];
const two = (n) => String(n).padStart(2, '0');

/** `model`: a key of MODELS, or a model object of its own. */
export function sqDevice(model) {
  const M = typeof model === 'string' ? MODELS[model] : model, P = paramsOf(M);
  const own = (raw, type) => isSq(raw, type) && raw[2] === (M.product ?? SQ), ownProgram = (raw) => isProgram(raw) && own(raw), ownBank = (raw) => isBank(raw) && own(raw);
  const params = P.programParams(M).map((p) => ({ ...p, sendKey: 'whole' }));
  const preset = P.presetParams(M).map((p) => ({ ...p, sendKey: 'whole' }));
  const TR = sqTranslator(M, params, preset);
  const chOf = (ctx) => address(M, ctx?.deviceId ?? 0);
  /** A sound chosen by MIDI: its bank, then its number. */
  const choose = M.choose ?? ((ctx, b, i) => [[0xc0 | (chOf(ctx) & 15), 124 + b], [0xc0 | (chOf(ctx) & 15), i]]);
  const groups = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
  const rom = P.romNames(M);

  // The last dump of the programs and of the sequencer memory: pages of names need the whole of it
  const cache = {};
  const cached = async (what, read) => { if (!cache[what] || Date.now() - cache[what].at > 30000) cache[what] = { data: await read(), at: Date.now() }; return cache[what].data; };
  const forget = (out) => { cache.programs = null; return out; };
  const programs = (api) => cached('programs', () => link(api.g, M).programs());
  const places = async (api) => Q.splitMemory(await cached('memory', () => link(api.g, M).memory())).places;
  const placeText = (x) => (x ? Q.headerName(x.header) + (Q.isSong(x) ? ' (song)' : Q.hasNotes(x) ? ' (sequence)' : '') : '');

  const envelopes = Object.fromEntries([1, 2, 3].flatMap((v) => (P.ENVELOPES ?? ['ENV1', 'ENV2', 'AMP']).map((name, e) => {
    const k = (x) => `v${v}e${e + 1}${x}`;
    return [`${name} voice ${v}`, { envelope: { times: ['t1', 't2', 't3', 't4'].map(k), levels: [k('l2'), k('l3'), k('l4'), 0], start: P.ENVELOPES ? 0 : k('l1'), sustain: 2 } }];
  })));
  const presetPlaces = M.rack ? M.places : Q.FIRST_SONG;
  const storeChoice = (names, bank, count) => Array.from({ length: count }, (_, n) => ({ value: n, label: `${two(n)} ${names?.get?.(`${bank}:${n}`) ?? ''}`.trim() }));
  // the size goes ahead (the racks need no pause for the answer). A rack takes the tracks and the effect live, not the name
  const presetFrames = (d, ctx) => { const x = { data: Q.NO_DATA, header: d }; return [command(chOf(ctx), 6, ...Q.placeSize(x)), frame(chOf(ctx), TYPE.place, Q.placeBytes(x))]; };

  return {
    simulate: () => simulate(M),
    coverage: `Edits every parameter of the ${M.name}'s standard and drum sounds and their effects, and its presets; reads, names and stores the 80 programs${M.rack ? ' and 80 presets' : '; reads, edits and sends its sequences and songs, with MIDI files in and out'}. The system settings do not travel over MIDI. Checked by running the ${M.name}'s own software (${M.checked}) in an emulator, not on a unit.`,
    unitSetup: M.setup ?? [
      { name: 'System Excl', value: 'ON', where: M.rack ? 'System button, then the Left / Right arrows' : 'MIDI pages, with Base Channel', need: 'everything: the unit takes no SysEx otherwise.', required: true, more: 'It is OFF when the unit is reset, and cannot be set over MIDI.' },
      { name: 'Prog Change', value: 'ON', where: M.rack ? 'System button, then the Left / Right arrows' : 'MIDI pages, with Base Channel', need: 'choosing sounds from the editor.', more: 'ON when the unit is reset.' },
    ],
    sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
    minGap: 20,
    gapAfter: (b) => (M.programPause && isProgram(b) ? M.programPause : pauseAfter(b)),
    deviceIds: [M.id],
    recognise: (raw) => own(raw),
    describe(raw) {
      if (!own(raw)) return null;
      const x = raw[5] <= 1 ? body(raw) : null;
      return `Ensoniq ${M.name} ${raw[5] === 0 ? COMMANDS[x[0]] ?? `command ${x[0]}` : TYPES[raw[5]] ?? `message type ${raw[5]}`}${isProgram(raw) ? ` "${P.programName(body(raw))}"` : ''}`;
    },
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true, init: () => initProgram(false, M),
        request: (ctx) => command(chOf(ctx), 1), match: ownProgram, decode: body,
        params, sendParam: (_p, _v, d, ctx) => programFrame(chOf(ctx), d), cols: 4, layout: groups(params),
        sections: [{ key: 'voice1', label: 'Voice 1' }, { key: 'voice2', label: 'Voice 2' }, { key: 'voice3', label: 'Voice 3' }, { key: 'drums1', label: 'Drums 1-6' }, { key: 'drums2', label: 'Drums 7-12' }, { key: 'drums3', label: 'Drums 13-17' }, { key: 'program', label: 'Program and effect' }],
        groupInfo: envelopes,
        name: P.programName, setName: P.setProgramName,
        nameField: { length: 16, get: P.programName, set: P.setProgramName, chars: charRange(32, 126), send: (d, ctx) => programFrame(chOf(ctx), d), help: 'Up to 16 letters, digits, space and signs; the unit centres it' },
        note: `Changes are heard at once and are not stored: use Store. Each one sends the whole sound; the ${M.name} then shows "Press ENTER to save new sound".`,
        sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound (heard at once, not stored)', build: (d, ctx) => programFrame(chOf(ctx), d) },
        toSyx: (d, ctx) => programFrame(chOf(ctx), d),
        fromSyx: (msgs) => { const m = msgs.find(ownProgram) || msgs.find(ownBank); return m ? body(m).slice(0, PROGRAM_SIZE) : null; },
        actions: [
          { label: 'Init sound', title: 'The unit\'s own plain standard sound', run: (api) => api.setData(initProgram(false, M)) },
          { label: 'Init drums', title: 'The unit\'s own starting drum sound: 17 drums, each with its key range', run: (api) => api.setData(initProgram(true, M)) },
          ...(M.rack ? [{
            label: 'Store…', title: `Write this sound into one of the ${M.name}'s 80 internal places`, needs: ['sysex', 'pauses'],
            run: async (api) => {
              const f = await api.form(`Store "${P.programName(api.data)}"`, [{ key: 'n', label: 'Internal sound', type: 'select', value: 0, options: storeChoice(api.g.slotNames?.program, 0, INTERNAL) }], 'Store',
                `This replaces that sound. The ${M.name} takes its sounds together, so the editor reads all 80, changes this one, writes them back and checks it (about 40 seconds). If the first read fails, nothing is written.`);
              if (!f) return;
              const n = Number(f.n), d = Uint8Array.from(api.data);
              if (!(await busy(api, `Storing in ${two(n)}`, () => storeByBank(api, M, n, d)))) return;
              cache.programs = null;
              api.g.setSlotName?.('program', 0, n, P.programName(d));
              api.toast(`Stored in INT ${two(n)} and checked`, 'good');
            },
          }] : []),
        ],
        slots: {
          label: 'Sounds', banks: [[0, 'Internal'], [1, 'ROM']], count: (b) => (b ? P.ROM : INTERNAL), slotLabel: (_b, i) => two(i), name: P.programName,
          names: (b) => (b ? rom : null),
          fetch: async (api, b, i) => {
            if (!b) return programIn(await programs(api), i);
            const ch = chOf(api.ctx);
            for (const x of choose(api.ctx, 1, i)) await api.g.client.send(Uint8Array.from(x));
            const r = await api.g.client.request(command(ch, 1), { match: (_m, raw) => ownProgram(raw), timeout: 4000 });
            const d = body(r.raw ?? r);
            if (!rom[i].includes(P.programName(d))) throw new Error(`The ${M.name} did not change to ROM ${two(i)}. Set Prog Change to ON on its ${M.rack ? 'System' : 'MIDI'} pages.`);
            return d;
          },
          scanBank: async (api, b, onName) => { if (b) rom.forEach((n, i) => onName(i, n)); else { cache.programs = null; const bank = await programs(api); for (let i = 0; i < INTERNAL; i++) onName(i, P.programName(programIn(bank, i))); } },
          recall: (b, i, ctx) => choose(ctx, b, i),
          ...(M.rack ? {} : { store: (_b, i, ctx, d) => forget(storeFrames(chOf(ctx), i, d)) }),
          writable: (b) => !M.rack && !b,
          note: (b) => (b ? 'In ROM: Edit opens one here, Play chooses it on the unit.' : M.rack ? 'Edit opens a sound here. To write one use Store… above.' : 'Store presses the unit\'s own buttons over MIDI: leave its panel alone meanwhile.'),
        },
        generator: true,
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      {
        key: 'preset', page: 'Preset', icon: '▤', label: 'Preset', size: Q.HEADER, init: () => initPreset(undefined, M), notLive: !M.rack,
        params: preset, cols: 4, layout: groups(preset), namesFrom: ['program'],
        fetch: async (api) => (await link(api.g, M).place()).header,
        receive: (raw) => { if (!own(raw, TYPE.place)) return null; try { return Q.splitPlace(body(raw)).header; } catch { return null; } },
        ...(M.rack ? { sendParam: (_p, _v, d, ctx) => presetFrames(d, ctx) } : {}),
        sections: [{ key: 'preset', label: 'Preset' }, ...Array.from({ length: P.TRACKS }, (_, t) => ({ key: `track${t + 1}`, label: `Track ${t + 1}` })), { key: 'effect', label: 'Effect' }],
        name: Q.headerName, setName: Q.setHeaderName,
        nameField: { length: 16, get: Q.headerName, set: Q.setHeaderName, chars: charRange(32, 126), help: `Up to 16 letters, digits, space and signs${M.rack ? '; goes to the unit with Store' : ''}` },
        note: M.rack ? 'Changes are heard at once and are not stored: use Store. The name and which tracks are on go with Store only.' : `Eight tracks and an effect: a preset, or what heads a sequence. Edits stay here until you use one of the buttons: the ${M.name} takes whole presets into a free place, not single changes.`,
        ...(M.rack ? { sendAll: { label: 'Send', title: 'Send the whole preset (heard at once, not stored)', build: presetFrames } } : {}),
        toSyx: (d, ctx) => presetFrames(d, ctx).flatMap((m) => Array.from(m)),
        fromSyx: (msgs) => { const m = msgs.find((x) => own(x, TYPE.place)); return m ? Q.splitPlace(body(m)).header : null; },
        actions: [
          { label: 'Init', title: 'One track on ROM sound 00', run: (api) => api.setData(initPreset(undefined, M)) },
          ...(M.rack ? [] : [{
            label: 'Add to the unit', title: `Send it as a new preset into the ${M.name}'s first free place; nothing is replaced`, needs: ['sysex', 'pauses'],
            run: async (api) => {
              const x = { data: Q.NO_DATA.slice(), header: Uint8Array.from(api.data) };
              x.header[1] &= ~1;
              if (await busy(api, 'Sending the preset', async () => { await link(api.g, M).addPlace(x); return true; })) { cache.memory = null; api.toast(`"${Q.headerName(x.header)}" is in the ${M.name}'s first free place`, 'good'); }
            },
          }]),
          {
            label: 'Store…', title: 'Write it into the place you choose', needs: ['sysex', 'pauses'],
            run: async (api) => {
              const f = await api.form(`Store "${Q.headerName(api.data)}"`, [{ key: 'n', label: 'Place', type: 'select', value: 0, options: storeChoice(api.g.slotNames?.preset, 0, presetPlaces) }], 'Store',
                `This replaces the preset in that place${M.rack ? '' : ' (the tracks and effect of a sequence there; its notes stay)'}. The ${M.name} takes its whole ${M.rack ? 'preset' : 'sequencer'} memory at once, so the editor reads it, changes this place, writes it back and checks it. If the first read fails, nothing is written.${M.rack ? '' : ' Stop the sequencer first.'}`);
              if (!f) return;
              const n = Number(f.n), d = Uint8Array.from(api.data);
              if (!(await busy(api, `Storing in ${two(n)}`, () => storePreset(api, M, n, d)))) return;
              cache.memory = null;
              api.g.setSlotName?.('preset', 0, n, Q.headerName(d));
              api.toast(`Stored in ${two(n)} and checked`, 'good');
            },
          },
        ],
        slots: {
          label: M.rack ? 'Presets' : 'Presets and sequences', banks: [[0, M.rack ? 'Presets' : 'Presets and sequences']], count: presetPlaces, slotLabel: (_b, i) => two(i), name: Q.headerName,
          fetch: async (api, _b, i) => { const x = (await places(api))[i]; if (!x) throw new Error(`Place ${two(i)} is empty.`); return Uint8Array.from(x.header); },
          scanBank: async (api, _b, onName) => { cache.memory = null; const p = await places(api); for (let i = 0; i < presetPlaces; i++) onName(i, placeText(p[i])); },
          ...(M.rack ? {} : { recall: (_b, i, ctx) => recallFrames(chOf(ctx), i) }),
          writable: () => false,
          note: M.rack ? 'Edit opens a preset here; Send plays it. To write one use Store… above.' : 'Play presses the unit\'s own buttons over MIDI. To write one use Store… above.',
        },
        multi: {
          page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: (i) => `track${i + 1}`, partLabel: (i) => `Track ${i + 1}`,
          on: (i, d) => !!P.trackSound(d, i) && !!(d[2 + i] & 0x80),
          columns: [{ label: 'On', params: ['Track on'], role: 'on' }, { label: 'Sound', params: ['Sound bank', 'Sound'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Status', params: ['Status'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }],
          note: `The tracks answer on their own channels when the ${M.name}'s MIDI Mode (${M.rack ? 'System' : 'MIDI'} pages) is MULTI.`,
        },
        generator: false,
        toCommon: TR.presetToCommon, fromCommon: TR.presetFromCommon,
      },
    ],
    ...(M.rack ? {} : { pages: [{
      key: 'sequences', label: 'Sequences', icon: '♫',
      view: (root, g) => {
        let v = null;
        import('./ensoniq-sq-sequences-view.js').then((m) => { v = m.sequencesView(root, g, M, { changed: () => { cache.memory = null; }, kind: M.sequences?.(m.SQ) }); }).catch((err) => g.error(err, 'Sequences page'));
        return { destroy: () => v?.destroy?.() };
      },
    }] }),
    libraryItems: (msgs) => msgs.flatMap((m, k) => {
      if (!own(m)) return [];
      const from = sender(m);
      if (isProgram(m)) { const d = body(m); return [{ key: `p${k}`, label: 'Program', name: P.programName(d), object: 'program', data: d, msgs: [programFrame(from, d)] }]; }
      if (isBank(m)) {
        const bank = body(m);
        return [{ key: `b${k}`, label: 'All 80 programs (replaces them)', name: '', msgs: [m] },
          ...Array.from({ length: INTERNAL }, (_, n) => { const d = programIn(bank, n); return { key: `b${k}.${n}`, label: `Program ${two(n)}`, name: P.programName(d), object: 'program', data: d, msgs: M.rack ? [programFrame(from, d)] : storeFrames(from, n, d) }; })];
      }
      try {
        if (isSq(m, TYPE.places)) {
          const mem = body(m);
          return [{ key: `s${k}`, label: `All ${M.rack ? 'presets' : 'presets, sequences and songs'} (replaces them)`, name: '', msgs: [command(from, 7, ...Q.memorySize(mem)), m] },
            ...Q.splitMemory(mem).places.flatMap((x, n) => (!x ? [] : [{ key: `s${k}.${n}`, label: `${Q.isSong(x) ? 'Song' : Q.hasNotes(x) ? 'Sequence' : 'Preset'} ${two(n)}`, name: Q.headerName(x.header), ...(Q.isSong(x) ? {} : { object: 'preset', data: x.header }), msgs: [command(from, 6, ...Q.placeSize(x)), frame(from, TYPE.place, Q.placeBytes(x))] }]))];
        }
        if (isSq(m, TYPE.place)) { const x = Q.splitPlace(body(m)); return [{ key: `s${k}`, label: Q.isSong(x) ? 'Song' : Q.hasNotes(x) ? 'Sequence' : 'Preset', name: Q.headerName(x.header), ...(Q.isSong(x) ? {} : { object: 'preset', data: x.header }), msgs: [command(from, 6, ...Q.placeSize(x)), m] }]; }
      } catch { /* a damaged dump: nothing to offer */ }
      return [];
    }),
    fullDump: [
      { label: 'Programs', bytes: (ctx) => command(chOf(ctx), 2), expect: 1, timeout: 20000, seconds: 11, accept: ownBank },
      // the unit says the size first and, unanswered, sends the data by itself
      { label: M.rack ? 'Presets' : 'Presets, sequences and songs', bytes: (ctx) => command(chOf(ctx), 4), expect: (got) => got.some((r) => isSq(r, TYPE.places)), timeout: 120000, seconds: M.rack ? 14 : 6, accept: (raw) => isSize(raw, 7) || isSq(raw, TYPE.places) },
    ],
    requests: [
      { label: 'Current program', bytes: (ctx) => command(chOf(ctx), 1) },
      { label: 'All 80 programs', bytes: (ctx) => command(chOf(ctx), 2) },
      { label: M.rack ? 'Current preset' : 'Current preset or sequence', bytes: (ctx) => command(chOf(ctx), 3) },
      { label: M.rack ? 'All presets' : 'All presets, sequences and songs', bytes: (ctx) => command(chOf(ctx), 4) },
    ],
    midiNotes: M.midiNotes ?? [
      'The SysEx device ID is the base channel less one: set both to the unit\'s base channel.',
      'Program changes 1-100 choose a sound; 125 to 128 choose its bank: internal, ROM, card A, card B.',
    ],
    _model: M,
  };
}
