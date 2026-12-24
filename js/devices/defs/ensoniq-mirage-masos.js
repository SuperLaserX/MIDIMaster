// Ensoniq Mirage running MASOS 2.0 (Ensoniq's operating system for sample editors, on its own boot disk) or MASOS_BE 1.0.0 (a later
// version of it that also takes single parameter writes). One editor for both.
// Built from documents only: neither program was read, disassembled or run. The sources, each contradiction between them and what keeps
// the editor safe on it: docs/devices/ensoniq-mirage.md (MASOS).
// Messages: F0 0F 01 cc ... F7, no device ID, no channel; every data byte as two, low half first.
//   to the Mirage    00 configuration request; 01 kk.. 7F panel keys (1-5); 02 configuration (29 bytes); 03 / 13 program dump request
//                    (lower / upper); 05 / 15 program dump (625 bytes: revision, 8 wavesample blocks of 24, 9 segment lists of 32, 4 program
//                    blocks of 36)
//   MASOS_BE only    0D hp oo v v one program byte (oo: the byte in the block; it goes to the SELECTED program of half h, p is ignored);
//                    0E hs oo v v one wavesample byte (8-19); 0C hs d rotate (in MASOS 2.0 0C is "wavesample dump absolute data")
//   from the Mirage  only with [91] on and [83] off: 02, 05 / 15, 07 hp program status, 08 hs wavesample status, 0D hp nn v v and
//                    0E hs nn v v after an edit on the panel (nn: the parameter NUMBER, not the byte)
// Never from here: a changed wavesample block or segment list in a program dump (the dump read last, with only program bytes changed, is
// what goes), wavesample bytes 0-7 and 20-23, configuration byte 0 other than 0, [92] on, [83] on, [91] off, the keys ENTER / START, CANCEL,
// LOAD, SAMPLE and SAVE (so no disk function and no sampling can start), 0C to a Mirage not proven to run MASOS_BE, sample data.
import { noteName } from '../../core/music.js';

const HEAD = [0xf0, 0x0f, 0x01];
const msg = (...b) => [...HEAD, ...b, 0xf7];
export const nibbles = (bytes) => Array.from(bytes).flatMap((v) => [v & 15, (v >> 4) & 15]);
export const isMirage = (raw) => !!raw && raw.length >= 5 && HEAD.every((v, i) => raw[i] === v);
/** The bytes of a dump message (after its command byte). */
export const dataOf = (raw) => { const out = new Uint8Array((raw.length - 5) >> 1); for (let i = 0; i < out.length; i++) out[i] = (raw[4 + 2 * i] & 15) | ((raw[5 + 2 * i] & 15) << 4); return out; };
export const DUMP = 625, WAVES_AT = 1, WAVE = 24, LISTS_AT = 193, PROGRAMS_AT = 481, PROGRAM = 36, CONFIG = 29;
/** The panel keys this editor presses. The others are never sent: ENTER / START 0A, CANCEL 0B, LOAD 10 11 16, SAMPLE 12 13, SAVE 17. */
export const K = { prog: 0x00, param: 0x0c, value: 0x0d, up: 0x0e, down: 0x0f, upper: 0x14, lower: 0x15 };
const KEYS_OK = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, ...Object.values(K)]);
export const M = {
  configRequest: () => msg(0x00),
  keys: (...k) => { if (!k.length || k.length > 5 || !k.every((x) => KEYS_OK.has(x))) throw new Error('Mirage: not a key sequence this editor sends'); return msg(0x01, ...k, 0x7f); },
  config: (d) => msg(0x02, ...nibbles(d)),
  dumpRequest: (h) => msg(0x03 | (h << 4)),
  dump: (h, d) => msg(0x05 | (h << 4), ...nibbles(d)),
  programWrite: (h, n, at, v) => msg(0x0d, (h << 4) | (n & 3), at, v & 15, (v >> 4) & 15),
  waveWrite: (h, w, at, v) => { if (at < 8 || at > 19) throw new Error('Mirage: wavesample bytes 0-7 and 20-23 are never written'); return msg(0x0e, (h << 4) | (w & 7), at, v & 15, (v >> 4) & 15); },
  rotate: (h, w, right) => msg(0x0c, (h << 4) | (w & 7), right ? 1 : 0),
};
const cmd = (raw) => (isMirage(raw) ? raw[3] : -1);
const isConfig = (raw) => cmd(raw) === 0x02 && raw.length === 5 + 2 * CONFIG;
const isDump = (h) => (raw) => (cmd(raw) & 0xef) === 0x05 && raw.length > 100 && (h === undefined || ((raw[3] >> 4) & 1) === h);
const halfIn = (raw) => (raw[4] >> 4) & 1;
const valueIn = (raw) => (raw[6] & 15) | ((raw[7] & 15) << 4);
const HALF = ['Lower', 'Upper'], half = (h) => HALF[h].toLowerCase();

// ------------------------------------------------------------------ parameters: the documents' names, the panel's number and values
const hx = (v) => `${v.toString(16).toUpperCase().padStart(2, '0')} (${v})`; // the display shows these in hexadecimal
const OFF_ON = [[0, 'Off'], [1, 'On']];
/** A parameter at byte `at`. sh: the panel shows the byte divided by 2 (sh 1) or 4 (sh 2); the page works in the panel's steps. */
const P = (at, num, label, group, max, more = {}) => ({
  key: `p${num}`, num, at, offset: at, size: 1, label: `[${num}] ${label}`, group, min: 0, max,
  ...(more.sh ? { get: (d) => d[at] >> more.sh, set: (d, v) => { d[at] = v << more.sh; } } : {}), ...more,
});
/** The byte a parameter may hold: inside the documents' range, on a panel step. */
export const fix = (p, v) => { const sh = p.sh || 0, top = p.top ?? (p.max << sh); return Math.max(p.min << sh, Math.min(top, v)) & ~((1 << sh) - 1); };
const env = (at, num, group) => [
  ...['Attack', 'Peak', 'Decay', 'Sustain', 'Release'].map((l, i) => P(at + i, num + i, l, group, 31)),
  ...['Attack × Velocity', 'Peak × Velocity', 'Decay × Keyboard', 'Sustain × Velocity', 'Release × Velocity'].map((l, i) => P(at + 5 + i, num + 5 + i, l, group, 31, { sh: 2 })),
];
export const PROGRAM_PARAMS = [
  P(0, 29, 'Mono Mode', 'Program', 1, { options: OFF_ON }),
  P(10, 27, 'Initial Wavesample', 'Program', 7, { options: Array.from({ length: 8 }, (_, i) => [i, `Wavesample ${i + 1}`]), help: 'The first wavesample this program plays' }),
  P(11, 28, 'Mix Mode', 'Program', 1, { options: OFF_ON, help: 'Off: both oscillators play one wavesample. On: oscillator 2 plays the next wavesample' }),
  P(3, 33, 'Oscillator Detune', 'Oscillators', 99),
  P(4, 34, 'Oscillator Mix', 'Oscillators', 63, { sh: 2, help: '0: oscillator 1 only. 63: oscillator 2 only' }),
  P(5, 35, 'Osc Mix Velocity Sensitivity', 'Oscillators', 31, { sh: 2 }),
  P(1, 31, 'LFO Frequency', 'LFO', 99), P(2, 32, 'LFO Depth', 'LFO', 99, { help: '0: the mod wheel sets the depth' }),
  P(6, 36, 'Filter Cutoff', 'Filter', 99, { sh: 1 }), P(7, 37, 'Filter Resonance', 'Filter', 40, { sh: 2 }), P(8, 38, 'Filter Keyboard Tracking', 'Filter', 4),
  ...env(12, 40, 'Filter envelope'), ...env(22, 50, 'Amplitude envelope'),
].map((p) => ({ ...p, section: 'all' }));
const KEYS = Array.from({ length: 61 }, (_, i) => [i, `${i + 1} (${noteName(36 + i)})`]);
export const WAVE_PARAMS = [
  P(15, 60, 'Sample Start', 'Sample', 0xfe, { format: hx, help: 'A page of 256 samples' }), P(16, 61, 'Sample End', 'Sample', 0xff, { min: 1, format: hx, help: 'A page of 256 samples' }),
  P(14, 72, 'Top Key', 'Sample', 60, { options: KEYS, control: 'list', help: 'The highest key that plays this wavesample. Key 1 is the lowest key' }),
  P(8, 65, 'Loop Switch', 'Loop', 1, { options: OFF_ON }), P(17, 62, 'Loop Start', 'Loop', 0xfe, { format: hx }), P(18, 63, 'Loop End', 'Loop', 0xff, { min: 1, format: hx }),
  P(19, 64, 'Loop End Fine', 'Loop', 0xff, { format: hx }),
  P(9, 67, 'Coarse Tune', 'Relative settings', 7, { unit: ' octaves' }), P(10, 68, 'Fine Tune', 'Relative settings', 0xff, { format: hx, help: '1/256 octave for each step' }),
  P(11, 69, 'Relative Amplitude', 'Relative settings', 63), P(12, 70, 'Relative Filter Frequency', 'Relative settings', 99, { sh: 1 }),
  P(13, 71, 'Maximum Filter Frequency', 'Relative settings', 99, { sh: 1 }),
].map((p) => ({ ...p, section: 'all' }));
/** To set a full sample and loop range: [60], [61], [62], [63], [64], then [65]; the others after them. */
const WAVE_ORDER = [60, 61, 62, 63, 64, 65, 67, 68, 69, 70, 71, 72].map((n) => WAVE_PARAMS.find((p) => p.num === n));
const KEPT = { readOnly: true, noRandom: true };
export const SETUP_PARAMS = [
  P(1, 21, 'Master Tune', 'Keyboard', 99, { help: '50: A 440' }),
  // the block allows 0-34; the Musician's Manual and the panel card give 0-12: only 0-12 is offered, a higher value read stays as it is
  P(2, 22, 'Pitch Bend Range', 'Keyboard', 12, { top: 34, unit: ' semitones' }),
  P(3, 23, 'Velocity Sensitivity', 'Keyboard', 63), P(4, 24, 'Upper/Lower Balance', 'Keyboard', 63, { sh: 1, help: '0: lower only. 63: upper only' }),
  P(5, 25, 'Program Link', 'Keyboard', 1, { options: OFF_ON }),
  P(11, 81, 'MIDI Omni', 'MIDI', 1, { options: OFF_ON }), P(12, 82, 'MIDI Channel', 'MIDI', 15, { options: Array.from({ length: 16 }, (_, i) => [i, `Channel ${i + 1}`]) }),
  P(14, 84, 'MIDI Controller Enable', 'MIDI', 1, { options: OFF_ON, help: 'On: it takes mod wheel and pitch bend over MIDI' }),
  P(13, 83, 'MIDI Echo', 'MIDI', 1, { options: OFF_ON, ...KEPT, help: 'The editor keeps it Off: with it On the Mirage sends no SysEx' }),
  P(24, 91, 'External Computer Port Enable', 'MIDI', 1, { options: OFF_ON, ...KEPT, help: 'The editor keeps it On: with it Off the Mirage sends no SysEx' }),
  P(25, 92, 'Baud Rate Switch', 'MIDI', 1, { options: OFF_ON, ...KEPT, help: 'The editor keeps it Off: with it On the Mirage takes no MIDI until it starts again' }),
  P(6, 73, 'Sample Time', 'Sampling', 99, { min: 20, help: 'A lower value is a higher sample rate. 34 at the start' }),
  P(7, 74, 'Input Filter Frequency', 'Sampling', 99, { sh: 1 }), P(8, 75, 'Mic/Line', 'Sampling', 1, { options: [[0, 'Mic'], [1, 'Line']] }),
  P(9, 76, 'Sampling Threshold', 'Sampling', 63, { sh: 1 }), P(10, 77, 'Multisample', 'Sampling', 1, { options: OFF_ON }),
  P(26, 93, 'Cartridge Filter', 'Sampling', 25, { help: '0: the filter inside the Mirage. Other values need the input filter cartridge' }),
  P(15, 85, 'Source Start, high byte', 'Sample functions', 255, { format: hx }), P(16, 86, 'Source Start, low byte', 'Sample functions', 255, { format: hx }),
  P(17, 87, 'Source End, high byte', 'Sample functions', 255, { format: hx }), P(18, 88, 'Source End, low byte', 'Sample functions', 255, { format: hx }),
  P(19, 89, 'Destination, high byte', 'Sample functions', 255, { format: hx }), P(20, 90, 'Destination, low byte', 'Sample functions', 255, { format: hx }),
  P(21, 94, 'Destination Bank', 'Sample functions', 1, { options: [[0, 'Lower'], [1, 'Upper']] }),
  P(22, 95, 'Scale Start Factor', 'Sample functions', 255, { format: hx }), P(23, 96, 'Scale End Factor', 'Sample functions', 255, { format: hx }),
  P(27, 97, 'Software version', 'System', 255, { ...KEPT }),
].map((p) => ({ ...p, section: 'all', noRandom: true }));
const byNum = (list) => new Map(list.map((p) => [p.num, p]));
const NUM = { program: byNum(PROGRAM_PARAMS), wave: byNum(WAVE_PARAMS), setup: byNum(SETUP_PARAMS) };

// ------------------------------------------------------------------ data
const fill = (size, params, set = {}) => { const d = new Uint8Array(size); for (const p of params) d[p.at] = (set[p.num] ?? p.min) << (p.sh || 0); return d; };
export const initProgram = () => fill(PROGRAM, PROGRAM_PARAMS, { 31: 30, 36: 99, 51: 31, 53: 31, 54: 12, 41: 31, 43: 31 });
export const initWave = () => fill(WAVE, WAVE_PARAMS, { 61: 0xff, 62: 0xfe, 63: 0xff, 64: 0xff, 67: 4, 69: 63, 70: 99, 71: 99, 72: 60 });
/** The values of a new MASOS_BE disk. */
export const initConfig = () => fill(CONFIG, SETUP_PARAMS, { 21: 50, 22: 2, 23: 30, 24: 32, 73: 34, 74: 80, 76: 24, 81: 1, 84: 1, 87: 255, 88: 239, 90: 1, 96: 255, 91: 1 });
export const programOf = (dump, n) => dump.slice(PROGRAMS_AT + PROGRAM * n, PROGRAMS_AT + PROGRAM * (n + 1));
export const waveOf = (dump, w) => dump.slice(WAVES_AT + WAVE * w, WAVES_AT + WAVE * (w + 1));
/** The dump read from the Mirage with the page's program in place n: only the bytes of its parameters change. */
export function withProgram(dump, n, block) { const out = Uint8Array.from(dump); for (const p of PROGRAM_PARAMS) out[PROGRAMS_AT + PROGRAM * n + p.at] = fix(p, block[p.at]); return out; }
/** The configuration read from the Mirage with the page's changes (against `base`, what the page read) on it. Byte 0 stays 0, [83] and
 *  [92] off, [91] on; the version and the spare byte are the Mirage's own. */
export function safeConfig(fresh, page, base) {
  const out = Uint8Array.from(fresh);
  for (const p of SETUP_PARAMS) if (!p.readOnly && (!base || page[p.at] !== base[p.at])) out[p.at] = fix(p, page[p.at]);
  out[0] = 0; out[13] = 0; out[24] = 1; out[25] = 0;
  return out;
}

// ------------------------------------------------------------------ what is known of the Mirage on the cable
// One Mirage at a time: the device's context (g) of the page that read last, and what the status messages told.
const cur = {
  g: null, be: null, // be: true once a write proved MASOS_BE this session, false once it proved the other, null: not looked yet
  half: [null, null], // the program dump read last, lower / upper
  config: null, // the configuration as the Setup page read it
  panel: null, // the half the panel is on, as far as heard
  sel: [null, null], // the program selected in each half, only when a status answered our own keys and nothing was heard since
  ws: [0, 0], // the wavesample selected in each half, as far as heard
  wait: 500, pending: new Map(), selecting: null, timer: null, work: Promise.resolve(),
};
const forget = () => Object.assign(cur, { g: null, be: null, half: [null, null], config: null, panel: null, sel: [null, null], ws: [0, 0], selecting: null }) && cur.pending.clear();
/** Every message from the Mirage passes here (def.parse). A status makes the program selection of its half unknown: a wavesample
 *  selection also sends a program status that carries the wavesample number, and for wavesamples 1-4 that cannot be told apart. */
function track(raw) {
  const c = cmd(raw);
  if (c === 0x07 || c === 0x08) { const h = halfIn(raw); cur.panel = h; cur.sel[h] = null; if (c === 0x08) cur.ws[h] = raw[4] & 7; }
  if (c === 0x0d || c === 0x0e) cur.panel = halfIn(raw);
  return null;
}
const beOn = (ctx) => cur.be === true || ctx?.settings?.mirageBe === true;
const on = new WeakMap(); // which half and number a page works on, by the app's data (it makes ctx anew each time)
const slotOf = (ctx, key) => on.get(ctx?.data ?? on)?.[key] ?? [0, 0];
const note = (ctx, key, h, i) => { const k = ctx?.data; if (k) on.set(k, { ...on.get(k), [key]: [h, i] }); return [h, i]; };

const send = (g, bytes, opts) => g.client.send(Uint8Array.from(bytes), opts);
const NO_ANSWER = 'No answer from the Mirage. Start it from the MASOS disk. Connect its MIDI IN and MIDI OUT.';
async function ask(g, bytes, match) {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: (g.client.s?.timeout ?? 2500) + 1500 });
  return r.raw ?? r;
}
/** Messages that answer a key press: they come within a moment of each other, or not at all. */
async function hear(g, bytes, match) {
  const heard = [];
  try { await g.client.request(Uint8Array.from(bytes), { collect: (_m, raw) => (match(raw) ? (heard.push(Array.from(raw)), true) : false), quiet: 60, resolveOnQuiet: true, timeout: 1000 }); } catch (err) { if (err?.cancelled) throw err; }
  return heard;
}
/** A read. With no answer: [83] MIDI Echo to Off and [91] External Computer Port Enable to On with panel keys (the Mirage takes
 *  messages in any case; it sends none with [83] on or [91] off), then once more. */
async function read(g, bytes, match) {
  try { return await ask(g, bytes, match); } catch (err) { if (err?.cancelled) throw err; }
  await send(g, M.keys(K.param, 8, 3, K.value, K.down)); await send(g, M.keys(K.param, 9, 1, K.value, K.up));
  try { return await ask(g, bytes, match); } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); }
}
async function readHalf(g, h) {
  const d = dataOf(await read(g, M.dumpRequest(h), isDump(h)));
  if (d.length !== DUMP) throw new Error(`The Mirage sent ${d.length} bytes. A program dump has ${DUMP}.`);
  cur.half[h] = d; return d;
}
async function readConfig(g) { return dataOf(await read(g, M.configRequest(), isConfig)); }

/** Select a wavesample with the panel keys and wait for its status. This also moves the panel to that half. */
async function selectWave(g, h, w) {
  const heard = await hear(g, M.keys(h ? K.upper : K.lower, w + 1), (raw) => (cmd(raw) === 0x07 || cmd(raw) === 0x08) && halfIn(raw) === h);
  if (!heard.some((raw) => raw[3] === 0x08 && (raw[4] & 7) === w)) throw new Error(`The Mirage did not confirm ${half(h)} wavesample ${w + 1}. Set [91] to On.`);
  cur.panel = h; cur.ws[h] = w;
}
/** Select a program with the panel keys and wait for its status: a MASOS_BE write goes to the program selected in its half. */
async function selectProgram(g, h, n) {
  for (let turn = 0; turn < 2; turn++) {
    if (cur.panel !== h) await selectWave(g, h, cur.ws[h] ?? 0); // no key changes the half alone
    const heard = await hear(g, M.keys(K.prog, n + 1), (raw) => cmd(raw) === 0x07);
    const last = heard.at(-1);
    if (last && halfIn(last) === h && (last[4] & 7) === n) { cur.sel[h] = n; return; }
    if (!last) break;
    cur.panel = halfIn(last); // the panel was on the other half
  }
  cur.sel[h] = null;
  throw new Error(`The Mirage did not confirm ${half(h)} program ${n + 1}. Set [91] to On.`);
}
/** Press keys on a wavesample parameter and give its value after them: the message the Mirage sends for a panel edit, else read back. */
async function press(g, h, w, p, keys) {
  const heard = await hear(g, M.keys(...keys), (raw) => cmd(raw) === 0x0e && raw[5] === p.num);
  if (heard.length) return valueIn(heard.at(-1));
  return waveOf(await readHalf(g, h), w)[p.at];
}
/** Bring parameter p of the selected wavesample to `target` as a hand does: PARAM, its number, VALUE, then the arrows. */
async function stepTo(g, h, w, p, from, target) {
  const digits = [Math.floor(p.num / 10), p.num % 10];
  let v = from, first = true;
  for (let n = 0; v !== target; n++) {
    const up = target > v, got = await press(g, h, w, p, [...(first ? [K.param, ...digits, K.value] : []), up ? K.up : K.down]);
    first = false;
    if (got === v || n > 300 || (up ? got > target : got < target)) throw new Error(`The Mirage keeps ${p.label} at ${p.format ? p.format(got) : got >> (p.sh || 0)}.`);
    v = got;
  }
}
/** After a program dump went in: one panel edit and its opposite on [72] Top Key, so that the Mirage does its own work on the new data
 *  (its keyboard map), as an editor of its time did after every program it sent. */
async function settle(g, h, dump) {
  const w = cur.ws[h] ?? 0, p = NUM.wave.get(72), v = waveOf(dump, w)[p.at], away = v < p.max ? v + 1 : v - 1;
  await selectWave(g, h, w);
  await stepTo(g, h, w, p, v, away); await stepTo(g, h, w, p, away, v);
}
/** Which system runs: one program byte written the MASOS_BE way, read back, and put back. MASOS 2.0 does not take the message. */
async function findSystem(g) {
  cur.g = g;
  const h = 0, at = 3, place = (n) => PROGRAMS_AT + PROGRAM * n + at; // [33] Oscillator Detune
  const a = await readHalf(g, h), was = [0, 1, 2, 3].map((n) => a[place(n)]);
  let x = was[0] < 99 ? was[0] + 1 : was[0] - 1; while (was.includes(x)) x = (x + 1) % 100;
  await send(g, M.programWrite(h, 0, at, x));
  const b = await readHalf(g, h), hit = [0, 1, 2, 3].filter((n) => b[place(n)] !== was[n]);
  if (!hit.length) { cur.be = false; return false; }
  await send(g, M.programWrite(h, hit[0], at, was[hit[0]]));
  const c = await readHalf(g, h);
  if (hit.length > 1 || [0, 1, 2, 3].some((n) => c[place(n)] !== was[n])) throw new Error(`[33] of ${half(h)} program ${hit[0] + 1} did not go back to ${was[hit[0]]}. Set it on the Mirage.`);
  cur.be = true; cur.sel[h] = hit[0]; // the write went to the selected program
  return true;
}
const SYSTEM = () => (cur.be === true ? 'MASOS_BE' : cur.be === false ? 'MASOS 2.0' : 'System not found');
const badge = () => ({ text: SYSTEM(), kind: cur.be === true ? 'live' : cur.be === false ? '' : 'warn', title: cur.be === null ? 'Click Find system on the Setup page. Until then the editor sends what both systems take.' : '' });
const told = (g) => { for (const k of ['program', 'wave', 'setup']) g.emit?.('badge', k); g.emit?.('refresh'); };
/** One job after the other: a read, a selection and the writes after it stay together. */
const queue = (job) => { const p = cur.work.then(job, job); cur.work = p.catch(() => {}); return p; };

// ------------------------------------------------------------------ translators
const FAMILY = 'ensoniq-mirage-masos';
const u = (v, max) => Math.round((v / max) * 1000) / 1000, back = (x, max) => Math.max(0, Math.min(max, Math.round((x ?? 0) * max)));
const envOf = (d, at) => ({ attack: u(d[at], 31), decay: u(d[at + 2], 31), sustain: u(d[at + 3], 31), release: u(d[at + 4], 31) });
export function programToCommon(d) {
  return {
    model: 1, kind: 'patch', name: '',
    osc: [{ wave: 'sample:mirage' }, { wave: 'sample:mirage', fine: d[3] }],
    mix: { balance: Math.round(((d[4] / 252) * 2 - 1) * 100) / 100 },
    pitch: { lfo1: u(d[2], 99) },
    filter: { type: 'lpf', cutoff: u(d[6], 198), resonance: u(d[7], 160), keyTrack: u(d[8], 4), env: envOf(d, 12) },
    amp: { level: 1, env: envOf(d, 22) },
    lfo: [{ wave: 'sine', rate: u(d[1], 99) }],
    extra: { family: FAMILY, model: 'program', data: Array.from(d) },
  };
}
export function programFromCommon(c) {
  const report = { mapped: [], approximated: [], dropped: [] };
  if (c?.extra?.family === FAMILY && c.extra.model === 'program' && c.extra.data?.length === PROGRAM) { report.mapped.push('the whole program'); return { data: Uint8Array.from(c.extra.data), report }; }
  const d = initProgram();
  const e = (x, at) => { if (!x) return; d[at] = back(x.attack, 31); d[at + 1] = 31; d[at + 2] = back(x.decay, 31); d[at + 3] = back(x.sustain, 31); d[at + 4] = back(x.release, 31); };
  if (c?.filter) { d[6] = fix(NUM.program.get(36), back(c.filter.cutoff ?? 1, 198)); d[7] = fix(NUM.program.get(37), back(c.filter.resonance, 160)); d[8] = back(c.filter.keyTrack, 4); e(c.filter.env, 12); report.mapped.push('filter'); }
  if (c?.amp) { e(c.amp.env, 22); report.mapped.push('amplitude envelope'); }
  if (c?.lfo?.[0]) { d[1] = back(c.lfo[0].rate, 99); d[2] = back(c.pitch?.lfo1, 99); report.approximated.push('LFO: to pitch only'); }
  if (c?.mix?.balance !== undefined) { d[4] = fix(NUM.program.get(34), back((c.mix.balance + 1) / 2, 252)); report.mapped.push('oscillator mix'); }
  report.approximated.push('oscillators: the Mirage plays the samples in its memory');
  for (const k of ['effects', 'tone', 'velocity', 'controller']) if (c?.[k]) report.dropped.push(k);
  return { data: d, report };
}
/** Wavesample settings: the same data for another Mirage; they mean nothing without the samples. */
const exact = (model, size) => ({
  toCommon: (d) => ({ model: 1, kind: model, extra: { family: FAMILY, model, data: Array.from(d) } }),
  fromCommon: (c) => (c?.extra?.family === FAMILY && c.extra.model === model && c.extra.data?.length === size ? { data: Uint8Array.from(c.extra.data), report: { mapped: [`the whole ${model}`], approximated: [], dropped: [] } }
    : { data: null, report: { mapped: [], approximated: [], dropped: [`${model} settings of the Mirage only`] } }),
});

// ------------------------------------------------------------------ pages
const RATES = 'Attack, Decay and Release are rates: 0 is the fastest.';
const LIVE = 'MASOS_BE: each change goes to the Mirage at once.';
async function fetchProgram(api, h, n) {
  const g = api.g; cur.g = g; note(api.ctx, 'program', h, n);
  return queue(async () => {
    const d = await readHalf(g, h);
    try { await selectProgram(g, h, n); } catch (err) { if (err?.cancelled) throw err; api.toast?.(err.message, 'warn'); }
    return programOf(d, n);
  });
}
/** The page's program to the Mirage. MASOS_BE: selected, then byte by byte. MASOS 2.0: the dump of its half, read now, with this program in it. */
async function sendProgram(api) {
  const g = api.g, [h, n] = slotOf(api.ctx, 'program'), page = Uint8Array.from(api.data); cur.g = g;
  await queue(async () => {
    if (beOn(api.ctx)) {
      await selectProgram(g, h, n);
      for (const p of PROGRAM_PARAMS) await send(g, M.programWrite(h, n, p.at, fix(p, page[p.at])));
    } else {
      const out = withProgram(await readHalf(g, h), n, page);
      await send(g, M.dump(h, out)); cur.half[h] = out;
      await settle(g, h, out);
    }
  });
  api.toast?.(`${HALF[h]} program ${n + 1} sent.`, 'info');
}
/** A change on the Program page with MASOS_BE. The program must be the selected one of its half: if that is not known, select it first. */
function liveProgram(p, d, ctx) {
  const [h, n] = slotOf(ctx, 'program'), m = M.programWrite(h, n, p.at, fix(p, d[p.at]));
  if (cur.sel[h] === n && !cur.selecting) return [m];
  const g = cur.g; if (!g) return [];
  cur.pending.set(`program:${p.key}`, m); // the latest value of each control
  cur.selecting ??= queue(() => selectProgram(g, h, n)).then(() => { for (const [key, x] of cur.pending) send(g, x, { key }).catch(() => {}); }, (err) => g.error?.(err, 'Selecting the program on the Mirage'))
    .finally(() => { cur.pending.clear(); cur.selecting = null; });
  return [];
}
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM, init: initProgram, params: PROGRAM_PARAMS, cols: 3, name: () => '', generator: false,
  groupInfo: { 'Filter envelope': { envelope: false, note: RATES }, 'Amplitude envelope': { envelope: false, note: RATES } },
  fetch: (api) => fetchProgram(api, ...slotOf(api.ctx, 'program')),
  sendParam: (p, _v, d, ctx) => (beOn(ctx) ? liveProgram(p, d, ctx) : []),
  receive(raw, d, ctx) { // an edit on the panel: the message carries the parameter number, the block wants the byte
    const [h, n] = slotOf(ctx, 'program'), p = cmd(raw) === 0x0d && raw.length === 9 && halfIn(raw) === h && (raw[4] & 3) === n ? NUM.program.get(raw[5]) : null;
    if (!p) return null;
    const out = Uint8Array.from(d); out[p.at] = valueIn(raw); return out;
  },
  badge,
  note: (ctx) => (beOn(ctx) ? `${LIVE} Reading a program also selects it on the Mirage.`
    : 'MASOS 2.0 takes whole programs only. Click Send program. Play no notes while it sends. Reading a program also selects it on the Mirage.'),
  actions: [
    { label: 'Send program', title: 'Send this program to the Mirage. MASOS 2.0: the four programs of the half go together, then two key presses on [72] Top Key', run: sendProgram },
    { label: 'Init', title: 'A plain program to start from. Click Send program to send it', run: (api) => api.setData(initProgram()) },
  ],
  slots: {
    label: 'Programs', banks: HALF.map((l, i) => [i, l]), count: 4, slotLabel: (_b, i) => `Program ${i + 1}`, names: () => ['', '', '', ''], namesOnOpen: false, writable: () => false, name: () => '',
    fetch: fetchProgram,
    recall: (b, i) => [...(cur.panel === b ? [] : [M.keys(b ? K.upper : K.lower, (cur.ws[b] ?? 0) + 1)]), M.keys(K.prog, i + 1)],
  },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

const CHECKED = new Set([8, 15, 16, 17, 18, 19]); // the Mirage checks these as it does a panel edit, and may keep another value
async function fetchWave(api, h, w) { const g = api.g; cur.g = g; note(api.ctx, 'wave', h, w); return queue(async () => waveOf(await readHalf(g, h), w)); }
/** Show what the Mirage kept, a moment after the last change. */
function reread(h, w) {
  const g = cur.g; if (!g) return;
  clearTimeout(cur.timer);
  cur.timer = setTimeout(() => queue(async () => { const d = await readHalf(g, h), [h2, w2] = slotOf(g.ctx, 'wave'); if (h2 === h && w2 === w) g.setObjectData?.('wave', waveOf(d, w)); }).catch((err) => g.error?.(err, 'Reading the wavesample')), cur.wait);
}
/** The page's wavesample settings to the Mirage. MASOS_BE: byte by byte, in the order the range needs. MASOS 2.0: with the panel keys. */
async function sendWave(api) {
  const g = api.g, [h, w] = slotOf(api.ctx, 'wave'), page = Uint8Array.from(api.data); cur.g = g;
  const kept = await queue(async () => {
    if (beOn(api.ctx)) for (const p of WAVE_ORDER) await send(g, M.waveWrite(h, w, p.at, fix(p, page[p.at])));
    else {
      await selectWave(g, h, w);
      for (const p of WAVE_ORDER) { const now = waveOf(await readHalf(g, h), w)[p.at], to = fix(p, page[p.at]); if (now !== to) await stepTo(g, h, w, p, now, to); }
    }
    return waveOf(await readHalf(g, h), w);
  });
  api.setData(kept);
  api.toast?.(`${HALF[h]} wavesample ${w + 1} sent.`, 'info');
}
/** MASOS_BE only, and only after a write proved it this session: in MASOS 2.0 the same command byte means sample data. */
async function rotate(api, right) {
  const g = api.g, [h, w] = slotOf(api.ctx, 'wave'); cur.g = g;
  if (cur.be !== true) { try { await queue(() => findSystem(g)); } finally { told(g); } }
  if (cur.be !== true) { api.toast?.('Not sent: the Mirage does not run MASOS_BE.', 'warn'); return; }
  if (!await api.confirm('Rotate wavesample', `${HALF[h]} wavesample ${w + 1} moves one sample to the ${right ? 'right' : 'left'}. Held notes stop.`, 'Rotate')) return;
  await queue(() => send(g, M.rotate(h, w, right)));
  cur.panel = h; cur.ws[h] = w; // the panel moves to the rotated wavesample
}
const wave = {
  key: 'wave', page: 'Wavesample', icon: '∿', label: 'Wavesample', size: WAVE, init: initWave, params: WAVE_PARAMS, cols: 3, name: () => '', generator: false,
  fetch: (api) => fetchWave(api, ...slotOf(api.ctx, 'wave')),
  sendParam(p, _v, d, ctx) {
    if (!beOn(ctx)) return [];
    const [h, w] = slotOf(ctx, 'wave');
    if (CHECKED.has(p.at)) reread(h, w);
    return [M.waveWrite(h, w, p.at, fix(p, d[p.at]))];
  },
  receive(raw, d, ctx) {
    const [h, w] = slotOf(ctx, 'wave'), p = cmd(raw) === 0x0e && raw.length === 9 && halfIn(raw) === h && (raw[4] & 7) === w ? NUM.wave.get(raw[5]) : null;
    if (!p) return null;
    const out = Uint8Array.from(d); out[p.at] = valueIn(raw); return out;
  },
  badge,
  note: (ctx) => (beOn(ctx) ? `${LIVE} The Mirage keeps Start at or below End. A new Sample Start or Sample End moves the loop to the new end.`
    : 'MASOS 2.0 takes these settings from its panel only. Click Send wavesample: the editor presses the panel keys over MIDI. A long way takes some seconds.'),
  actions: [
    { label: 'Send wavesample', title: 'Send these settings to the Mirage: [60] to [65] first, then the others', run: sendWave },
    { label: 'Rotate left', title: 'Move the sample data one sample to the left, to make a loop point quiet. MASOS_BE only', available: (g) => beOn(g.ctx), run: (api) => rotate(api, false) },
    { label: 'Rotate right', title: 'Move the sample data one sample to the right. MASOS_BE only', available: (g) => beOn(g.ctx), run: (api) => rotate(api, true) },
  ],
  slots: {
    label: 'Wavesamples', banks: HALF.map((l, i) => [i, l]), count: 8, slotLabel: (_b, i) => `Wavesample ${i + 1}`, names: () => Array(8).fill(''), namesOnOpen: false, writable: () => false, name: () => '',
    fetch: fetchWave,
    recall: (b, i) => [M.keys(b ? K.upper : K.lower, i + 1)],
  },
  ...exact('wavesample', WAVE),
};

const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Configuration', size: CONFIG, init: initConfig, params: SETUP_PARAMS, cols: 2, autoLoad: true, notLive: true, name: () => '', generator: false,
  groupInfo: { 'Sample functions': { note: 'The values the copy and scale functions of the panel work with.' } },
  fetch: (api) => { const g = api.g; cur.g = g; return queue(async () => { const d = await readConfig(g); cur.config = Uint8Array.from(d); return d; }); },
  sendParam: () => [],
  toSyx: (d) => M.config(safeConfig(d, d)), fromSyx: (msgs) => { const m = msgs.find(isConfig); return m ? dataOf(m) : null; },
  receive(raw, d) { // the Mirage also sends configuration edits of its panel as program parameter messages
    const p = cmd(raw) === 0x0d && raw.length === 9 ? NUM.setup.get(raw[5]) : null;
    if (!p) return null;
    const out = Uint8Array.from(d); out[p.at] = valueIn(raw); if (cur.config) cur.config[p.at] = out[p.at]; return out;
  },
  badge,
  note: 'Click Send settings after a change. The editor reads the configuration, puts your changes on it, and sends it. The Mirage keeps it until power off. Save it with [14] on the MASOS disk only: on a normal Mirage disk it gives unpredictable results.',
  actions: [
    { label: 'Send settings', title: 'Send the changed settings to the Mirage', run: async (api) => {
      const g = api.g, page = Uint8Array.from(api.data); cur.g = g;
      const out = await queue(async () => { const o = safeConfig(await readConfig(g), page, cur.config); await send(g, M.config(o)); return o; });
      cur.config = Uint8Array.from(out); api.setData(out); api.toast?.('Settings sent.', 'info');
    } },
    { label: 'Find system', title: 'Find out if the Mirage runs MASOS 2.0 or MASOS_BE: [33] of one lower program goes one step away and back', run: async (api) => {
      try { await queue(() => findSystem(api.g)); } finally { told(api.g); }
      api.toast?.(`The Mirage runs ${SYSTEM()}.`, 'info');
    } },
  ],
};

// ------------------------------------------------------------------ a stand-in Mirage, written from the specification (not from MASOS)
/** A Mirage as the MASOS_BE MIDI specification describes it (be: false: as it describes MASOS 2.0). Its panel takes the keys this editor
 *  presses; it has no disk, no sampling and no sample memory. It notes what must never arrive: state.broke.
 *  valueEcho: VALUE also sends the parameter's message (the documents do not say; the editor must work with both). */
export function simulate({ be = true, echo = false, port = true, valueEcho = false } = {}) {
  const pointers = (b) => { b.set([b[15], 0, b[16], 0xff, b[17], 0, b[18], b[19]], 0); return b; };
  const makeHalf = (h) => {
    const d = new Uint8Array(DUMP); let s = 7 + h;
    const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
    for (let w = 0; w < 8; w++) {
      const b = initWave(); b[15] = w * 32; b[16] = w * 32 + 31; b[17] = w * 32 + 16; b[18] = b[16]; b[19] = 0x80; b[14] = Math.min(60, 7 * (w + 1)); b[9] = 3 + (w & 1); b[10] = rnd(256); b[11] = 40 + w;
      d.set(pointers(b), WAVES_AT + WAVE * w);
    }
    for (let i = LISTS_AT; i < PROGRAMS_AT; i++) d[i] = rnd(256);
    for (let n = 0; n < 4; n++) { const b = initProgram(); for (const p of PROGRAM_PARAMS) b[p.at] = fix(p, rnd((p.max << (p.sh || 0)) + 1)); d.set(b, PROGRAMS_AT + PROGRAM * n); }
    return d;
  };
  const config = initConfig(); config[13] = echo ? 1 : 0; config[24] = port ? 1 : 0; config[27] = be ? 100 : 20;
  const st = { be, config, half: [makeHalf(0), makeHalf(1)], panel: 0, sel: [0, 0], ws: [0, 0], entry: null, param: 0, stale: [false, false], broke: [], never: [], rotated: [], dumps: 0, ignored: 0 };
  const wsAt = (h, w) => WAVES_AT + WAVE * w, block = (h, at, len) => st.half[h].subarray(at, at + len);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /** A wavesample byte as the Mirage takes it: 8 and 15-19 checked as a panel edit, 9-14 as they come. */
  const setWave = (h, w, at, v) => {
    const b = block(h, wsAt(h, w), WAVE);
    if (at >= 9 && at <= 14) { b[at] = v; if (at === 14) st.stale[h] = false; return; }
    if (at === 8) b[8] = v ? 1 : 0;
    if (at === 15) { b[15] = Math.min(v, b[16]); b[17] = b[18] = b[16]; b[19] = 0xff; }
    if (at === 16) { b[16] = Math.max(v, b[15]); b[17] = b[18] = b[16]; b[19] = 0xff; }
    if (at === 17) b[17] = clamp(v, b[15], b[18]);
    if (at === 18) b[18] = clamp(v, b[17], b[16]);
    if (at === 19) b[19] = v;
    pointers(b);
  };
  const pmsg = (c, h, n, num, v) => msg(c, (h << 4) | n, num, v & 15, v >> 4);
  const where = (num) => { // the parameter the panel shows: [kind, parameter, bytes]
    const h = st.panel;
    if (NUM.program.has(num)) return ['program', NUM.program.get(num), block(h, PROGRAMS_AT + PROGRAM * st.sel[h], PROGRAM)];
    if (NUM.wave.has(num)) return ['wave', NUM.wave.get(num), block(h, wsAt(h, st.ws[h]), WAVE)];
    if (NUM.setup.has(num)) return ['setup', NUM.setup.get(num), st.config];
    return null;
  };
  const tell = (num, out) => { const x = where(num); if (!x) return; const [kind, p, b] = x, h = st.panel; out.push(kind === 'wave' ? pmsg(0x0e, h, st.ws[h], num, b[p.at]) : pmsg(0x0d, h, st.sel[h], num, b[p.at])); };
  const arrow = (dir, out) => {
    const x = where(st.param); if (!x) return;
    const [kind, p, b] = x, h = st.panel, sh = p.sh || 0, v = clamp(b[p.at] + dir * (1 << sh), p.min << sh, p.top ?? (p.max << sh));
    if (kind === 'wave') setWave(h, st.ws[h], p.at, v); else b[p.at] = v;
    if (st.param === 27 || st.param === 72) st.stale[h] = false; // a panel edit: the Mirage does its own work on the data
    tell(st.param, out);
  };
  const key = (k, out) => {
    const e = st.entry;
    if (k === K.upper || k === K.lower) { st.entry = { kind: 'ws', half: k === K.upper ? 1 : 0 }; return; }
    if (k === K.param) { st.entry = { kind: 'param', digits: [] }; st.param = 0; return; }
    if (k === K.value) { st.entry = null; if (valueEcho) tell(st.param, out); return; }
    if (k === K.up || k === K.down) { st.entry = null; arrow(k === K.up ? 1 : -1, out); return; }
    if (k > 9) { st.never.push(k); st.entry = null; return; } // ENTER, CANCEL, LOAD, SAMPLE, SAVE
    if (e?.kind === 'ws') { st.entry = null; if (k >= 1 && k <= 8) { st.panel = e.half; st.ws[e.half] = k - 1; out.push(msg(0x07, (e.half << 4) | (k - 1)), msg(0x08, (e.half << 4) | (k - 1))); } return; }
    if (e?.kind === 'param') { e.digits.push(k); if (e.digits.length === 2) { st.param = e.digits[0] * 10 + e.digits[1]; st.entry = null; } return; }
    if (e?.kind === 'prog') { st.entry = null; if (k === 0) st.panel ^= 1; else if (k <= 4) { st.sel[st.panel] = k - 1; out.push(msg(0x07, (st.panel << 4) | (k - 1))); } return; }
    if (k === 0) { st.entry = { kind: 'prog' }; return; }
    st.entry = { kind: 'param', digits: [k] }; st.param = 0;
  };
  return {
    state: st,
    handle(b) {
      if (!isMirage(b)) return [];
      const out = [], c = b[3];
      if (c === 0x00) out.push(M.config(st.config));
      else if (c === 0x01) { for (const k of b.slice(4, -2)) key(k, out); }
      else if (c === 0x02) { const d = dataOf(b); if (d.length === CONFIG) { if (d[0]) st.broke.push('configuration byte 0'); if (d[25]) st.broke.push('[92] on'); st.config.set(d); } }
      else if ((c & 0xef) === 0x03) out.push(M.dump(c >> 4, st.half[c >> 4]));
      else if ((c & 0xef) === 0x05) {
        const d = dataOf(b), h = c >> 4;
        if (d.length === DUMP) { for (let i = 0; i < PROGRAMS_AT; i++) if (d[i] !== st.half[h][i]) { st.broke.push(`dump byte ${i}`); break; } st.half[h].set(d); st.stale[h] = true; st.dumps++; }
      } else if (c === 0x0d && be) {
        const h = halfIn(b), at = b[5], v = valueIn(b);
        if (at < PROGRAM) { if (!PROGRAM_PARAMS.some((p) => p.at === at) && v) st.broke.push(`program spare byte ${at}`); block(h, PROGRAMS_AT + PROGRAM * st.sel[h], PROGRAM)[at] = v; if (at === 10) st.stale[h] = false; }
      } else if (c === 0x0e && be) { const at = b[5]; if (at < 8 || at > 19) st.broke.push(`wavesample byte ${at}`); else setWave(halfIn(b), b[4] & 7, at, valueIn(b)); }
      else if (c === 0x0c && be) { const h = halfIn(b), w = b[4] & 7; st.rotated.push([h, w, b[5] & 1]); st.panel = h; st.ws[h] = w; }
      else if (c === 0x0d || c === 0x0e) st.ignored++; // MASOS 2.0 only sends these
      else if (be && (c === 0x0b || c === 0x0f)) st.ignored++;
      else st.never.push(`command ${c.toString(16)}`); // sample data, and 0B 0C 0F on MASOS 2.0
      const copy = st.config[13] ? [Array.from(b)] : []; // MIDI Echo: what came in goes out, and nothing of its own
      return st.config[13] ? copy : st.config[24] ? out : [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const KEY_NAMES = { 0: '0/PROG', [K.param]: 'PARAM', [K.value]: 'VALUE', [K.up]: 'UP', [K.down]: 'DOWN', [K.upper]: 'UPPER WAVESAMPLE', [K.lower]: 'LOWER WAVESAMPLE', 0x0a: 'ENTER', 0x0b: 'CANCEL' };
const dumpStep = (label, entry, bytes, accept, seconds) => ({ label, entry, bytes: () => bytes, accept, expect: 1, timeout: 4000, seconds });
const def = {
  fromDocs: true, // the firmware was not read (the level badge says so)
  credits: { text: 'Built from the MASOS_BE MIDI specification by Boxed Ear. Thanks to its makers.', link: 'MASOS_BE page', href: 'https://boxedear.com/software/visage.html' },
  coverage: 'MASOS 2.0 and MASOS_BE on the Mirage: the four programs of each half, the settings of the 16 wavesamples, the configuration. MASOS_BE: each change at once, and Rotate. Not covered: sample data, the disk, the copy and scale functions. Not checked on hardware: built from the published MIDI specification.',
  deviceId: false, identity: false,
  sds: false, // its sample data has its own messages: no Sample Dump Standard
  sysex: { manufacturer: [0x0f] },
  // the specification: 8 ms at least between messages, a moving control every 20 to 30 ms
  minGap: 20, link: () => ({ key: 'din', label: 'DIN MIDI', gap: 20 }),
  // Rotate: up to 200 ms, nothing before it ends. A program dump is written as it arrives; the panel works a key message off in its own time
  gapAfter: (b) => (!isMirage(b) ? 0 : b[3] === 0x0c ? 250 : (b[3] & 0xef) === 0x05 ? 60 : b[3] === 0x01 || b[3] === 0x02 ? 30 : 0),
  connectOptions: [
    { key: 'mirageFind', label: 'Find MASOS 2.0 or MASOS_BE when connecting', default: true, help: 'One lower program gets [33] one step away, and back. MASOS 2.0 does not take that message. Without it the editor sends what both systems take' },
    { key: 'mirageBe', label: 'MASOS_BE without that check', default: false, help: 'Tick it only when the Mirage runs MASOS_BE and Find system does not see it. MASOS 2.0 takes no single changes. Rotate still needs the check' },
  ],
  connectTasks: [{ label: 'Finding MASOS 2.0 or MASOS_BE', enabled: (ctx) => ctx.settings?.mirageFind !== false, run: async (api) => { try { await queue(() => findSystem(api.g)); } finally { told(api.g); } } }],
  unitSetup: [
    { name: 'Boot disk', value: 'MASOS 2.0 or MASOS_BE', where: 'In the drive at power on', need: 'everything: the Mirage runs the OS of the disk it starts from.', required: true },
    { name: '[91] External Computer Port Enable', value: 'On', where: 'PARAM, 9, 1, VALUE, ON {up}', need: 'every read: the Mirage sends SysEx only with it On.', more: 'With no answer the editor presses these keys over MIDI, then reads again.' },
    { name: '[83] MIDI Echo', value: 'Off', where: 'PARAM, 8, 3, VALUE, OFF {down}', need: 'every read: with it On the Mirage sends no SysEx.', more: 'With no answer the editor presses these keys over MIDI, then reads again.' },
  ],
  parse: (raw) => track(raw),
  recognise: (raw) => isMirage(raw),
  isRequest: (raw) => [0x00, 0x03, 0x13, 0x04, 0x0b].includes(cmd(raw)),
  describe(raw) {
    const c = cmd(raw); if (c < 0) return null;
    const h = () => half(halfIn(raw));
    if (c === 0x00) return 'Mirage request: configuration';
    if (c === 0x01) return `Mirage panel keys: ${Array.from(raw.slice(4, -2), (k) => KEY_NAMES[k] ?? (k <= 9 ? k : `key ${k}`)).join(', ')}`;
    if (c === 0x02) return 'Mirage configuration';
    if ((c & 0xef) === 0x03) return `Mirage request: ${HALF[c >> 4].toLowerCase()} programs`;
    if ((c & 0xef) === 0x05) return `Mirage ${HALF[c >> 4].toLowerCase()} programs and wavesample settings`;
    if (c === 0x07) return `Mirage status: ${h()} program ${(raw[4] & 7) + 1}`;
    if (c === 0x08) return `Mirage status: ${h()} wavesample ${(raw[4] & 7) + 1}`;
    if (c === 0x0d) return `Mirage ${h()} program ${(raw[4] & 3) + 1}: ${raw[5]} = ${valueIn(raw)}`;
    if (c === 0x0e) return `Mirage ${h()} wavesample ${(raw[4] & 7) + 1}: ${raw[5]} = ${valueIn(raw)}`;
    if (c === 0x0c && raw.length === 7) return `Mirage rotate ${h()} wavesample ${(raw[4] & 7) + 1} ${raw[5] ? 'right' : 'left'}`;
    return { 0x04: 'Mirage request: wavesample data', 0x06: 'Mirage wavesample data', 0x09: 'Mirage: wavesample data received', 0x0a: 'Mirage: wavesample data received with an error' }[c] ?? `Mirage command ${c.toString(16).toUpperCase()}`;
  },
  simulate: () => simulate(),
  objects: [program, wave, setup],
  libraryItems: (msgs) => msgs.flatMap((m, k) => {
    if (isConfig(m)) return [{ key: `setup${k}`, label: 'Configuration', name: '', object: 'setup', data: dataOf(m), msgs: [Array.from(m)] }];
    if (!isDump()(m) || m.length !== 5 + 2 * DUMP) return [];
    const d = dataOf(m), h = HALF[(m[3] >> 4) & 1], own = [Array.from(m)];
    return [{ key: `half${k}`, label: `${h} programs and wavesample settings`, name: '', msgs: own },
      ...[0, 1, 2, 3].map((n) => ({ key: `program${k}_${n}`, label: `${h} program ${n + 1}`, name: '', object: 'program', data: programOf(d, n), msgs: own })),
      ...Array.from({ length: 8 }, (_, w) => ({ key: `wave${k}_${w}`, label: `${h} wavesample ${w + 1} settings`, name: '', object: 'wave', data: waveOf(d, w), msgs: own }))];
  }),
  // a stored dump holds the sample pointers of the day it was read, a stored configuration the version byte of its own system
  skipOnSend: (m) => (isDump()(m) ? 'program dumps (their sample pointers may not fit the samples in the Mirage now: open a program on the Program page and click Send program)'
    : isConfig(m) ? 'the configuration (open it on the Setup page and click Send settings)' : cmd(m) === 0x0c || cmd(m) === 0x06 || cmd(m) === 0x0f ? 'sample data and sample functions' : null),
  fullDump: [
    dumpStep('Configuration', 'Configuration', M.configRequest(), isConfig, 0.2),
    dumpStep('Lower programs and wavesample settings', 'Lower sound', M.dumpRequest(0), isDump(0), 0.6),
    dumpStep('Upper programs and wavesample settings', 'Upper sound', M.dumpRequest(1), isDump(1), 0.6),
  ],
  requests: [{ label: 'Configuration', bytes: () => M.configRequest() }, { label: 'Lower programs', bytes: () => M.dumpRequest(0) }, { label: 'Upper programs', bytes: () => M.dumpRequest(1) }],
  midiNotes: [
    'Notes 36-96 with velocity, sustain (CC 64), all notes off (CC 123-127). Mod wheel and pitch bend need [84] On.',
    'No program changes: select a program on its page or on the panel.',
    'SysEx has no channel and no device ID. The Mirage sends it only with [91] On and [83] Off.',
    'Sample data also travels by SysEx. This editor does not move it.',
  ],
};
def._test = { cur, forget, track, findSystem, selectProgram, selectWave, stepTo, settle, slotOf, note, queue, beOn };
export default def;
