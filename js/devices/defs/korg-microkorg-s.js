// Korg microKORG S (2016): the microKorg engine (the same 254-byte program, the same parameters and display texts)
// with built-in speakers, 256 programs and favorites, under its own SysEx model ID. Sources: Korg's microKORG S
// MIDI Implementation rev 1.01 (2026.06.22), the Owner's Manual (E1a, 2016.09.01) and Voice Name List, and Korg's
// microKORG Sound Editor 2.00 (2016.11.25, for the microKORG and the microKORG S; how it talks to the S read from
// its code). Korg posts no system update for the S, so its own OS is not available: nothing here is run against
// the S's receiver. See docs/devices/korg-microkorg-s.md.
//
// What differs from the microKorg (korg-microkorg.js, reused for the program):
// - SysEx F0 42 3g 00 01 40 ff (3-byte model ID; the microKorg's 58); identity family 40 01, member 01 00.
// - 256 programs A.11-A.88, b.11-b.88 (0-127, bank select 00 00), C.11-C.88, d.11-d.88 (bank select 00 01).
// - 1C pp PP asks for one program (4C pp PP + 254 bytes, also taken into that memory); 0F asks for all 256
//   programs (50, 65 024 bytes, no global); 11 pp PP writes program 0-255 (7-bit LSB, MSB); 41 parameter change
//   with the parameter IDs of the MS2000 (not used here: Korg's Sound Editor sends the whole program, as this does).
// - Global: Speaker (72 b0), Favorites 1-8 (80-87, programs 0-255); no user scale and no program change map
//   (60-71 and 88-199 reserved); POSITION is on the MIDI page.

import { named, readText } from '../../core/model/memmap.js';
import { pack, unpack } from './korg-ms2000.js';
import { ms2000Translator, setMs2000Name } from './korg-ms2000-translate.js';
import { byteName, charRange } from '../generic/namefield.js';
import {
  PROGRAM as MK_PROGRAM, LISTS as MK_LISTS, GENRES, PROGRAM_SIZE, GLOBAL_SIZE, initProgram, unitLoad, VOC_INIT, VOC_END,
  CC_MAP, NO_CC, initGlobal as mkInitGlobal, GENERATOR as MK_GENERATOR,
} from './korg-microkorg.js';

export { PROGRAM_SIZE, GLOBAL_SIZE, GENRES, initProgram, unitLoad, pack, unpack };
const ID = [0x00, 0x01, 0x40]; // the microKORG S model ID (MIDI implementation, 1-3 and 3)
export const PROGRAMS = 256;
const VMODE = (d) => (d[16] >> 4) & 3;

// ------------------------------------------------------------------ messages
const isS = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === ID[0] && raw[4] === ID[1] && raw[5] === ID[2];
const fn = (raw) => (isS(raw) ? raw[6] : -1);
const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ((ctx?.deviceId ?? 0) & 15), ...ID, f];
const pp = (n) => [n & 0x7f, (n >> 7) & 0x7f];
export const msg = {
  programRequest: (ctx) => [...hdr(ctx, 0x10), 0xf7],
  oneProgramRequest: (ctx, n) => [...hdr(ctx, 0x1c), ...pp(n), 0xf7],
  globalRequest: (ctx) => [...hdr(ctx, 0x0e), 0xf7],
  allProgramsRequest: (ctx) => [...hdr(ctx, 0x0f), 0xf7],
  program: (ctx, data) => [...hdr(ctx, 0x40), ...pack(data), 0xf7],
  oneProgram: (ctx, n, data) => [...hdr(ctx, 0x4c), ...pp(n), ...pack(data), 0xf7],
  allPrograms: (ctx, data) => [...hdr(ctx, 0x50), ...pack(data), 0xf7],
  global: (ctx, data) => [...hdr(ctx, 0x51), ...pack(data), 0xf7],
  writeProgram: (ctx, n) => [...hdr(ctx, 0x11), ...pp(n), 0xf7],
};
/** The program number of a 4C (one program dump) or 11 / 1C message. */
const progNo = (raw) => raw[7] | (raw[8] << 7);
const dumpData = (raw) => unpack(raw.slice(fn(raw) === 0x4c ? 9 : 7, -1));
// unpacked sizes (MIDI implementation, NOTE 1-3)
const DUMPS = { 0x40: PROGRAM_SIZE, 0x4c: PROGRAM_SIZE, 0x50: PROGRAM_SIZE * PROGRAMS, 0x51: GLOBAL_SIZE };
// the functions the microKORG S receives (3 of the MIDI implementation)
const TAKES = [0x10, 0x11, 0x1c, 0x0e, 0x0f, 0x40, 0x4c, 0x50, 0x51, 0x41];
const NAMES = {
  0x10: 'current program request', 0x11: 'program write request', 0x1c: 'program request', 0x0e: 'global request',
  0x0f: 'all programs request', 0x40: 'current program dump', 0x4c: 'program dump', 0x50: 'all programs dump',
  0x51: 'global dump', 0x41: 'parameter change', 0x21: 'write completed', 0x22: 'write error', 0x23: 'data load completed',
  0x24: 'data load error', 0x26: 'data format error',
};
function describe(raw) {
  if (!isS(raw)) return null;
  const n = NAMES[raw[6]];
  if (!n) return null;
  return [0x11, 0x1c, 0x4c].includes(raw[6]) && raw.length > 9 ? `microKORG S ${n} ${progLabel(progNo(raw))}` : `microKORG S ${n}`;
}

// ------------------------------------------------------------------ programs: A.11-d.88
// The BANK SELECT dial picks one of 8 genre banks, the BANK SIDE key side A, b, C or d, the keys 1-8 the program
// (Owner's Manual p.8; the display shows b and d in lower case): A 0-63, b 64-127, C 128-191, d 192-255.
export const progLabel = (n) => `${'AbCd'[(n >> 6) & 3]}.${((n >> 3) & 7) + 1}${(n & 7) + 1}`;
/** Genre bank g (0-7), slot i (0-31: sides A, b, C, d of 8 each) -> program 0-255. */
export const progOf = (g, i) => ((i >> 3) & 3) * 64 + g * 8 + (i & 7);
/** Bank select (MSB 0, LSB 0 for A / b, 1 for C / d) and program change (MIDI implementation *2). */
export const programChange = (ctx, n) => {
  const c = (ctx?.deviceId ?? 0) & 15;
  return [[0xb0 | c, 0x00, 0x00], [0xb0 | c, 0x20, (n >> 7) & 1], [0xc0 | c, n & 0x7f]];
};

// ------------------------------------------------------------------ program parameters
// The microKorg program (korg-microkorg.js): Tables 1-3 of both MIDI implementations give the same bytes, values
// and parameter IDs, and Korg's Sound Editor reads and writes both models' programs with one code path. The bytes
// the microKorg MIDI implementation gives fixed MS2000 values are "(Reserved)" in the S one: shown read only, the
// editor keeps them at what the microKorg OS sets.
const sHelp = (p) => {
  const h = p.help || '';
  if (p.key === 'c12') return 'Reserved on the microKORG S (no page). The editor sets it in Layer as the microKorg does, from the two Assign modes (timbre 1 Mono, timbre 2 Poly 1+3; Poly and Mono 3+1; else 2+2).';
  if (p.key === 'v2b') return 'No page on the microKORG S: 0 (stored 64), as Table 3 of its MIDI implementation gives it.';
  const fixed = h.match(/^No page on the microKorg: the microKorg sets it (?:to )?(.*)\.$/);
  if (fixed) return `Reserved on the microKORG S (no page). The editor keeps the microKorg value: ${fixed[1]}.`;
  if (p.key === 'v23') return 'AEG to Mod (1-7, Table 3 of the MIDI implementation).';
  return h.replace(/microKorg/g, 'microKORG S');
};
export const PROGRAM = MK_PROGRAM.map((p) => (p.help ? { ...p, help: sHelp(p) } : p));
export const LISTS = MK_LISTS;

// ------------------------------------------------------------------ sending and reading
const nameOf = (d) => readText(d, 0, 12, (b) => (b < 32 || b > 126 ? 32 : b));
const REPLY_BYTES = { 0x40: 300, 0x4c: 302, 0x51: 240, 0x50: 74330 };
async function ask(api, bytes, want, ok = () => true) {
  const c = api.g.client;
  const timeout = (c.s?.timeout ?? 2500) + ((REPLY_BYTES[want] ?? 200) / (c.s?.replyBps || c.s?.bytesPerSecond || 2900)) * 1000 + 1000;
  const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => (fn(r) === want && ok(r)) || [0x24, 0x26].includes(fn(r)), timeout });
  const r = reply.raw ?? reply;
  if (fn(r) !== want) throw new Error(fn(r) === 0x24 ? 'The microKORG S refused the request.' : 'The microKORG S did not understand the request.');
  return r;
}
let busy = Promise.resolve();
const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };

const fetchProgram = serial(async (api) => dumpData(await ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, PROGRAM_SIZE));
// one program from memory (1C pp PP -> 4C pp PP): the current program stays as it is
const readOne = async (api, n) => dumpData(await ask(api, msg.oneProgramRequest(api.ctx, n), 0x4c, (r) => progNo(r) === n)).slice(0, PROGRAM_SIZE);
const fetchSlot = serial(async (api, g, i) => readOne(api, progOf(g, i)));
// the 32 names of a genre bank, one program request each (about 3 s at MIDI speed)
const scanPrograms = serial(async (api, g, onName) => {
  for (let i = 0; i < 32; i++) onName(i, nameOf(await readOne(api, progOf(g, i))));
});

// ------------------------------------------------------------------ Branch Library
function libraryItems(msgs, ctx) {
  const items = [];
  const edits = []; // edit buffer items last: program items write through the edit buffer
  for (const m of msgs) {
    const f = fn(m);
    if (f === 0x50 && m.length > 10) {
      const d = dumpData(m);
      for (let i = 0; i < PROGRAMS && (i + 1) * PROGRAM_SIZE <= d.length; i++) {
        const one = d.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
        items.push({
          key: `p:${i}`, label: `Program ${progLabel(i)}`, name: nameOf(one), object: 'program', single: one,
          msgs: [msg.program(ctx, one), msg.writeProgram(ctx, i)].map((x) => Uint8Array.from(x)),
        });
      }
    } else if (f === 0x4c && m.length > 10) {
      const one = dumpData(m).slice(0, PROGRAM_SIZE);
      items.push({ key: `p:${progNo(m)}:${items.length}`, label: `Program ${progLabel(progNo(m))}`, name: nameOf(one), object: 'program', single: one, msgs: [m] });
    } else if (f === 0x40) {
      edits.push({ key: `e${edits.length}`, label: 'Program (edit buffer)', name: nameOf(dumpData(m)), object: 'program', msgs: [m] });
    } else {
      const glob = f === 0x51 ? dumpData(m).slice(0, GLOBAL_SIZE) : null;
      items.push({ key: `x${items.length}`, label: isS(m) ? `microKORG S ${NAMES[m[6]] || 'message'}` : 'Other message', name: '', object: glob ? 'global' : null, ...(glob ? { single: glob } : {}), msgs: [m] });
    }
  }
  return [...items, ...edits];
}

// Sending a dump back (Branch Library): the 50 of all programs goes whole, as Korg's Sound Editor writes a setup into
// the S; the dump's own edit buffer (its 40) goes again after it, in case the S reloads the current program from
// memory then (the microKorg does). Each answer is waited for (awaitOnSend); SysEx is taken on the global channel.
const sendBack = { cand: null, armed: false };
const sized = (m) => DUMPS[fn(m)] !== undefined && m.length > 8 && m[m.length - 1] === 0xf7 && dumpData(m).length >= DUMPS[fn(m)];
const channelled = (m, ctx) => { const x = Uint8Array.from(m); x[2] = 0x30 | ((ctx?.deviceId ?? 0) & 15); return x; };
function rewriteOnSend(m, ctx) {
  if (!isS(m)) return null;
  if (!sendBack.armed) { sendBack.armed = true; queueMicrotask(() => Object.assign(sendBack, { cand: null, armed: false })); }
  const f = fn(m);
  const own = (m[2] & 15) === ((ctx?.deviceId ?? 0) & 15);
  const mine = own ? m : channelled(m, ctx);
  if (f === 0x40) sendBack.cand = mine;
  else if (f === 0x11) sendBack.cand = null; // a program item: its 40 was for the write
  else if (f === 0x50 && sized(m) && sendBack.cand) { const edit = sendBack.cand; sendBack.cand = null; return [mine, edit]; }
  return own ? null : [mine];
}
const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x26];
const REQUESTS = [0x0e, 0x0f, 0x10, 0x1c];
function skipOnSend(m) {
  const f = fn(m);
  if (ANSWERS.includes(f)) return 'answers of the microKORG S (not data it takes)';
  if (REQUESTS.includes(f)) return 'requests (they ask the microKORG S for data)';
  if (DUMPS[f] !== undefined && !sized(m)) return 'incomplete dumps';
  return null;
}
function awaitOnSend(m) {
  const f = fn(m);
  const is = (...list) => (raw) => list.includes(fn(raw));
  if (f === 0x11) return { answer: is(0x21, 0x22, 0x24, 0x26), ok: is(0x21), timeout: 5000 };
  // a dump: its transfer time and the memory write (the S writes 64 KB for a 50)
  if (DUMPS[f] !== undefined) return { answer: is(0x23, 0x24, 0x26), ok: is(0x23), timeout: (f === 0x50 ? 20000 : 5000) + Math.round((m.length / 2900) * 1000) };
  return null;
}

function fromSyx(msgs) {
  const m = msgs.find((r) => fn(r) === 0x40) || msgs.find((r) => fn(r) === 0x4c || fn(r) === 0x50);
  if (!m) return null;
  const d = dumpData(m);
  return d.length >= PROGRAM_SIZE ? d.slice(0, PROGRAM_SIZE) : null;
}

// ------------------------------------------------------------------ global (200 bytes, Table 5)
// Read with 0E (-> 51), written whole with 51 (into memory at once: Send only). The S keeps its GLOBAL, MIDI and
// SHIFT settings and the favorites itself when it is turned off (Owner's Manual p.58); a dump writes them at once.
const num = (v) => String(v);
const cc = (i) => `C.${String(i).padStart(2, '0')}`;
const ccOpts = [[-1, 'off'], ...Array.from({ length: 96 }, (_, i) => [i, cc(i)])];
const midiSrc = [[0, 'P.Bend'], [1, 'A.Touch'], ...Array.from({ length: 96 }, (_, i) => [i + 2, `CC#${i}`])];
const progOpts = Array.from({ length: PROGRAMS }, (_, k) => [k, progLabel(k)]);
const G = (offset, label, extra) => ({ offset, label, key: `g${offset}${extra.shift !== undefined && extra.bits < 8 ? `_${extra.shift}` : ''}`, section: 'global', ...extra });
const GFIX = (what) => ({ readOnly: true, group: 'Not on the panel', help: `No page on the microKORG S: ${what} (Table 5 of its MIDI implementation).` });
export const GLOBAL = [
  G(0, 'Master Tune', { signed: true, bits: 8, min: -100, max: 100, format: (v) => ((4400 + v) / 10 - 400).toFixed(1), group: 'GLOBAL', help: '430.0 to 450.0 Hz: the display leaves out the 4 (40.0 is 440.0 Hz).' }),
  G(1, 'Transpose', { signed: true, bits: 8, min: -12, max: 12, format: num, group: 'GLOBAL' }),
  {
    key: 'gVel', offset: 4, label: 'Velocity Curve', group: 'GLOBAL', section: 'global', min: 0, max: 127, format: (v) => (v ? String(v) : 'CrV'),
    get: (g) => (g[4] === 8 ? g[3] : 0), set: (g, v) => { if (v > 0) { g[4] = 8; g[3] = v; } else g[4] = 2; },
    help: 'CrV: the velocity follows your playing strength; 1-127: every note at this velocity.',
  },
  G(72, 'Speaker', { shift: 0, bits: 1, options: named(['oFF', 'on']), group: 'GLOBAL', help: 'GLOBAL knob 4: the built-in speakers.' }),
  G(5, 'Memory Protect', { shift: 0, bits: 1, options: named(['oFF', 'on']), readOnly: true, group: 'GLOBAL', help: 'WRITE PROTECT (SHIFT + 8, knob 1): with on the microKORG S refuses program writes and dumps. Set it on the unit; Send writes it off.' }),
  G(9, 'MIDI Ch', { shift: 0, bits: 4, min: 0, max: 15, format: (v) => String(v + 1), readOnly: true, group: 'MIDI', help: 'The global MIDI channel, also the channel of the SysEx messages. Set it on the microKORG S (MIDI page); Send keeps the channel the editor uses.' }),
  G(5, 'Local', { shift: 2, bits: 1, options: named(['oFF', 'on']), group: 'MIDI' }),
  G(8, 'Clock', { shift: 0, bits: 2, options: named(['int', 'Ext', 'Aut']), group: 'MIDI' }),
  G(2, 'Position', { shift: 0, bits: 1, options: named(['PoS', 'PrE']), group: 'MIDI', help: 'MIDI knob 4: Post KBD or Pre TG, where the MIDI IN and OUT connect.' }),
  G(17, 'Prog Change', { shift: 0, bits: 1, options: named(['P-D', 'P-E']), group: 'MIDI Filter', help: 'MIDI FILTER (SHIFT + 4) knob 1: P-E program changes enabled, P-D disabled.' }),
  G(17, 'Ctrl Change', { shift: 2, bits: 1, options: named(['C-D', 'C-E']), group: 'MIDI Filter', help: 'MIDI FILTER knob 2: C-E control changes enabled, C-D disabled.' }),
  G(17, 'Pitch Bend', { shift: 6, bits: 1, options: named(['b-D', 'b-E']), group: 'MIDI Filter', help: 'MIDI FILTER knob 3: b-E pitch bend enabled, b-D disabled.' }),
  G(16, 'System Excl', { shift: 7, bits: 1, options: named(['E-D', 'E-E']), readOnly: true, group: 'MIDI Filter', help: 'MIDI FILTER knob 4. With E-D the microKORG S ignores SysEx: the editor cannot read or write it then. Send keeps it E-E.' }),
  G(10, 'Sync Ctrl', { signed: true, bits: 8, options: ccOpts, group: 'MIDI Filter', help: 'CONTROL CHANGE (SHIFT + 5) on the MIDI page, knob 2: the control change number of SYNC CTRL.' }),
  G(11, 'Timbre Select', { signed: true, bits: 8, options: ccOpts, group: 'MIDI Filter', help: 'CONTROL CHANGE (SHIFT + 5) on the MIDI page, knob 1: the control change number of TIMBRE SELECT.' }),
  G(14, 'MIDI1', { options: midiSrc, ...GFIX('P.Bend') }),
  G(15, 'MIDI2', { options: midiSrc, ...GFIX('CC#1 (the MOD wheel)') }),
  G(16, 'Note Receive', { shift: 0, bits: 2, options: named(['ALL', 'EVN', 'ODD']), ...GFIX('ALL') }),
  // CONTROL CHANGE (SHIFT + 5): T-9 of the MIDI implementation; [+18] and [+36] are N/A there (no control)
  ...CC_MAP.map((name, i) => G(18 + i, name, {
    signed: true, bits: 8, options: ccOpts, group: 'Control Change', section: 'cc',
    ...(NO_CC.includes(i) ? { readOnly: true, help: 'N/A on the microKORG S (T-9 of its MIDI implementation): no control uses it.' } : {}),
  })),
  // Favorites mode (hold BANK SIDE): the 8 PROGRAM NUMBER keys recall these programs (Owner's Manual p.59)
  ...Array.from({ length: 8 }, (_, i) => G(80 + i, `Favorite ${i + 1}`, { options: progOpts, group: 'Favorites', section: 'fav', help: `PROGRAM NUMBER key ${i + 1} in Favorites mode (hold BANK SIDE).` })),
];
// What Send writes besides the edits: the values Table 5 gives the fixed bytes (MIDI1 P.Bend, MIDI2 CC#01, Note
// Receive All), VELOCITY CURVE as T-7 has it (2 = CrV or 8 = a constant), SysEx enabled, Memory Protect off and the
// MIDI channel the editor talks on (a dump must not lock the editor out).
export function globalToSend(g, channel = g[9] & 15, protect = 0) {
  if (g[4] !== 8) g[4] = 2;
  g[5] = (g[5] & 0xfe) | (protect & 1);
  g[9] = (g[9] & 0xf0) | (channel & 15);
  g[14] = 0;
  g[15] = 3;
  g[16] = (g[16] | 0x80) & 0xfc;
  return g;
}
const fetchGlobal = serial(async (api) => dumpData(await ask(api, msg.globalRequest(api.ctx), 0x51)).slice(0, GLOBAL_SIZE));
const globalFromSyx = (msgs) => { const g = msgs.find((r) => fn(r) === 0x51); return g ? dumpData(g).slice(0, GLOBAL_SIZE) : null; };
// The global of an editor without a unit and of the simulator: the microKorg factory global (its knob CC map, MIDI
// settings) with the S bytes: 60-199 reserved (zero), Speaker on, Favorites A.11-A.18 (the S factory values are not
// documented).
export function initGlobal() {
  const g = mkInitGlobal();
  g.fill(0, 60);
  g[72] = 1;
  for (let i = 0; i < 8; i++) g[80 + i] = i;
  return g;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
// What the MIDI implementation documents: dumps into the edit buffer (40) or memory (4C / 50 / 51), 11 pp PP writes,
// WRITE PROTECT (22 / 24), bank select and program change, the identity and Search Device replies. Not the S's own
// rules for reserved bytes (its OS is not available); the 41 parameter change is not modelled (no answer).
function simulate() {
  const named12 = (d, s) => { for (let i = 0; i < 12; i++) d[i] = s.charCodeAt(i) || 32; return d; };
  const programs = Array.from({ length: PROGRAMS }, (_, i) => named12(initProgram(), `Program ${progLabel(i)}`));
  const glob = initGlobal();
  const s = { current: 0, bank: 0, edit: Uint8Array.from(programs[0]) };
  const locked = () => (glob[5] & 1) === 1;
  const reply = (f, ...data) => [[...hdr({ deviceId: glob[9] & 15 }, f), ...data, 0xf7]];
  const cat = () => { const out = new Uint8Array(PROGRAMS * PROGRAM_SIZE); programs.forEach((x, i) => out.set(x, i * PROGRAM_SIZE)); return out; };
  return {
    state: s, programs, glob,
    handle(d) {
      const st = d[0] & 0xf0;
      if (st === 0xb0 && d[1] === 0x20) { s.bank = d[2] & 1; return []; }
      if (st === 0xc0) { s.current = s.bank * 128 + (d[1] & 127); s.edit = Uint8Array.from(programs[s.current]); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, glob[9] & 15, 0x06, 0x02, 0x42, 0x40, 0x01, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0xf7]];
      if (d[1] === 0x42 && d[2] === 0x50 && d[3] === 0x00) return [[0xf0, 0x42, 0x50, 0x01, (glob[9] & 15) | (glob[16] & 0x80 ? 0 : 0x10), d[4], 0x40, 0x01, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0xf7]];
      if (!isS(d) || (d[2] & 15) !== (glob[9] & 15)) return null;
      const data = () => dumpData(d);
      switch (d[6]) {
        case 0x10: return reply(0x40, ...pack(s.edit));
        case 0x1c: { const n = progNo(d); return n < PROGRAMS ? reply(0x4c, ...pp(n), ...pack(programs[n])) : reply(0x24); }
        case 0x0e: return reply(0x51, ...pack(glob));
        case 0x0f: return reply(0x50, ...pack(cat()));
        case 0x40: if (!sized(d)) return reply(0x26); s.edit = data().slice(0, PROGRAM_SIZE); return reply(0x23);
        case 0x4c: {
          if (!sized(d) || progNo(d) >= PROGRAMS) return reply(0x26);
          if (locked()) return reply(0x24);
          programs[progNo(d)] = data().slice(0, PROGRAM_SIZE);
          return reply(0x23);
        }
        case 0x50: {
          if (!sized(d)) return reply(0x26);
          if (locked()) return reply(0x24);
          const all = data();
          for (let i = 0; i < PROGRAMS; i++) programs[i] = all.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
          s.edit = Uint8Array.from(programs[s.current]);
          return reply(0x23);
        }
        case 0x51: {
          if (!sized(d)) return reply(0x26);
          if (locked()) return reply(0x24);
          glob.set(globalToSend(data().slice(0, GLOBAL_SIZE), glob[9], 0));
          return reply(0x23);
        }
        case 0x11: { const n = progNo(d); if (locked() || n >= PROGRAMS) return reply(0x22); programs[n] = Uint8Array.from(s.edit); return reply(0x21); }
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ objects
// The same family as the microKorg: a program goes between the two byte for byte.
const TR = ms2000Translator({
  params: PROGRAM, initProgram, vocInit: VOC_INIT, family: 'korg-microkorg', model: 'korg-microkorg-s',
  split: null, layerName: 'Layer', bands: Array.from({ length: 8 }, (_, i) => [`v${(0x50 + i * 2).toString(16)}`, `v${(0x60 + i * 2).toString(16)}`]),
  vocEnd: VOC_END,
});

const SECTIONS = [
  { key: 'common', label: 'Common' }, { key: 't1', label: 'Timbre 1' }, { key: 't2', label: 'Timbre 2' }, { key: 'voc', label: 'Vocoder' },
];

export default {
  unitSetup: [
    { name: 'System Excl', value: 'E-E', where: 'MIDI FILTER, knob 4', need: 'everything this editor reads and sends.', required: true },
    { name: 'WRITE PROTECT', value: 'oFF', where: 'SHIFT + 8, knob 1', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits the microKORG S programs (voice, effects, EQ, arpeggio, both timbres, the vocoder) and the global settings with Speaker and Favorites. Read from and sent to the unit (each change sends the program), Store into the 256 programs. Built from the microKORG S MIDI implementation, manual and Korg Sound Editor; not checked on a microKORG S.',
  sysex: { manufacturer: [0x42], model: ID, deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): every change is the whole program sent to its edit buffer
  speedTest: { target: { object: 'program', label: 'Program edit buffer', whole: true } },
  // a write request right after a program dump: the Korg Sound Editor waits for the answer to the dump (23) first;
  // the 40 itself takes about 0.1 s on DIN, then about 0.1 s for the S to take it (not measured on a unit)
  gapAfter: (bytes) => (fn(bytes) === 0x40 ? 200 : 0),
  describe,
  // identity reply: family 40 01, member 01 00 (MIDI implementation 1-3)
  identity: (raw) => raw?.[1] === 0x7e && raw[5] === 0x42 && raw[6] === 0x40 && raw[7] === 0x01 && raw[8] === 0x01 && raw[9] === 0x00,
  describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[5] === 0x42 && raw[6] === 0x40 && raw[7] === 0x01 && raw[8] === 0x01 && raw[9] === 0x00 ? `Korg microKORG S (OS ${raw[12]}.${String(raw[10]).padStart(2, '0')})` : null),
  recognise: (raw) => isS(raw) && TAKES.includes(raw[6]),
  isOwn: (raw) => isS(raw),
  isRequest: (raw) => REQUESTS.includes(fn(raw)),
  deviceIds: ['korg-microkorg-s'],
  simulate,
  libraryItems,
  rewriteOnSend,
  skipOnSend,
  awaitOnSend,
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true,
      init: () => initProgram(), fetch: fetchProgram, params: PROGRAM, name: nameOf, cols: 3,
      sections: SECTIONS,
      groupInfo: {
        'Arpeggio Steps': { note: 'The arpeggio pattern: the 8 program keys switch each step on or off (ARPEG. B page); Last Step sets how many play.' },
        'CH Level': { note: 'The 8 bands of the vocoder (CH LEVEL A / B pages).' },
        'CH Pan': { note: 'The pan of the 8 vocoder bands (CH PAN A / B pages).' },
      },
      // no MIDI channels page: one global MIDI channel for both timbres and the vocoder (Owner's Manual p.52)
      emptySection: (section, d) => {
        const m = VMODE(d);
        const name = { 0: 'a Single synth program (SGL)', 2: 'a Layer synth program (LAy)', 3: 'a vocoder program (Vcd)' }[m] ?? `voice mode ${m}`;
        if (section === 't2') return `Timbre 2 plays in Layer programs (LAy); this is ${name}.`;
        if (section === 'voc') return `The vocoder plays in vocoder programs (Vcd); this is ${name}.`;
        return 'In Vocoder mode the vocoder settings replace timbre 1 (see the Vocoder tab).';
      },
      sendParam: (_p, _v, data, ctx) => msg.program(ctx, unitLoad(data)),
      note: 'Each change sends the whole program to the edit buffer, as the Korg Sound Editor does. Store writes it into a memory.',
      sendAll: { label: 'Send to microKORG S', title: 'Send the whole program to the edit buffer to hear it', build: (data, ctx) => msg.program(ctx, unitLoad(Uint8Array.from(data))) },
      toSyx: (data, ctx) => msg.program(ctx, data),
      fromSyx,
      toCommon: (d) => TR.programToCommon(d),
      fromCommon: (c, base) => TR.programFromCommon(c, base),
      setName: setMs2000Name,
      // the name as one text box (generic/namefield.js): 12 characters, printable ASCII (the program keeps them; the
      // LED display cannot show a name); sent with the whole program, as Rename sent it
      nameField: {
        ...byteName({ at: 0, length: 12 }), chars: charRange(32, 126),
        help: 'Printable ASCII (the microKORG S keeps the name; its display cannot show it); sent with the whole program',
        send: (d, ctx) => msg.program(ctx, unitLoad(Uint8Array.from(d))),
      },
      // the Generator page (queue row 60): the microKorg's (the same program), each result sent whole as every change is
      generator: MK_GENERATOR,
      actions: [
        { label: 'Init', title: 'INIT PROGRAM (a vocoder program becomes the INIT vocoder), into the editor and the edit buffer', run: async (api) => { const d = initProgram(VMODE(api.data) === 3); api.send(msg.program(api.ctx, d)); api.setData(d); } },
      ],
      slots: {
        label: 'Programs', banks: GENRES.map((n, g) => [g, `${g + 1} ${n}`]), count: 32,
        slotLabel: (g, i) => progLabel(progOf(g, i)), name: nameOf,
        recall: (g, i, ctx) => programChange(ctx, progOf(g, i)),
        fetch: fetchSlot,
        scanBank: scanPrograms,
        store: (g, i, ctx, data) => [msg.program(ctx, unitLoad(Uint8Array.from(data))), msg.writeProgram(ctx, progOf(g, i))],
        writable: () => true,
        autoNames: [0, 1, 2, 3, 4, 5, 6, 7],
        note: (_g, ctx) => `The 8 genre banks of the BANK SELECT dial, each with sides A, b, C and d. Play sends bank select and a program change on the global channel (${(ctx.deviceId & 15) + 1}). Store needs WRITE PROTECT off (SHIFT + 8).`,
      },
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_SIZE, autoLoad: true,
      init: initGlobal, fetch: fetchGlobal, params: GLOBAL, cols: 3, notLive: true,
      sections: [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'Control Change' }, { key: 'fav', label: 'Favorites' }],
      note: 'Changes stay in the editor until Send: the microKORG S writes the global settings into its memory and needs WRITE PROTECT off for it.',
      sendAll: { label: 'Send to microKORG S', title: 'Write the global settings into the microKORG S (needs WRITE PROTECT off)', build: (data, ctx) => msg.global(ctx, globalToSend(Uint8Array.from(data), ctx?.deviceId ?? 0, 0)) },
      toSyx: (data, ctx) => msg.global(ctx, data),
      fromSyx: globalFromSyx,
    },
  ],
  fullDump: [
    { request: 'Current program', expect: 1, accept: (raw) => fn(raw) === 0x40 },
    { request: 'All programs', timeout: 45000, expect: 1, seconds: 25, accept: (raw) => fn(raw) === 0x50 },
    { request: 'Global', expect: 1, accept: (raw) => fn(raw) === 0x51 },
  ],
  requests: [
    { label: 'Current program', bytes: (ctx) => msg.programRequest(ctx) },
    { label: 'All programs', bytes: (ctx) => msg.allProgramsRequest(ctx) },
    { label: 'Global', bytes: (ctx) => msg.globalRequest(ctx) },
  ],
};

export const _test = { globalToSend, nameOf, VMODE, DUMPS, TAKES, sendBack, isS, fn, progNo, dumpData };
