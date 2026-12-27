// Akai S01 (1993): eight banks of one 16-bit sample each, always 32 kHz, eight voices, 500,000 words of memory (twice that
// with the EXM01). Read from its own code (version 1.0: a Mitsubishi 740 and a DSP56001, two 32 KB chips) and checked by
// running both (tools/akai/s01_machine.mjs, check_s01.mjs); docs/devices/akai-s01.md.
//
//   F0 47 id op 57 ... F7           id: its SysEx ID (0 as it starts), 7F any. Numbers of 3 bytes: low 7 bits first
//   01                              -> 02 version(2, twice) memory(3) largest free part(3) program change channel, state
//   03                              -> 04 <8 values of the whole unit> <8 x 10 values of the banks>; 04 sent: they take effect
//   05 bb                           -> 06 bb loop mode, address(3) length(3) start(3) end(3) loop length(3)
//   06 bb ...                       bank empty: memory for the sample is set aside, and data packets of the Sample Dump
//                                   Standard fill it. Bank loaded: the points change (the same length only: another one spoils it)
//   07 bb                           erases a bank;  08: the id of this message becomes the unit's own
//   F0 7E id 03 bb 00 F7            -> the sample by the Sample Dump Standard, 16 bits
// It answers what it takes with F0 7E id 7F pp F7; "wait" (7C) comes before that, without its F7.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';
import { ask, wireMs } from './akai-sampler-common.js';
import { wavOf, openOne, askNew, checkOf, toB64, fromB64, PICK, wordsText } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';

export const BANKS = 8, RATE = 32000, PACK = 40, SETTINGS = 88, WHOLE = 8, BANK_SETTINGS = 10, MEMORY = 500000;
export const HEAD = 10, BANK_SIZE = 18, SETUP_SIZE = SETTINGS + 1; // sample: 10 bytes, then its words; bank: 6 settings and 12 bytes of points
const FAMILY = 'akai-s01', ANY = 0x7f, FILE_FORMAT = 'akai-s01-sample';
const NAME = 'S01';

// ------------------------------------------------------------------ messages
const u21 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], at21 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14);
const msg = (op, ...d) => Uint8Array.from([0xf0, 0x47, ANY, op, 0x57, ...d, 0xf7]);
const LENGTHS = { 1: 6, 2: 18, 3: 6, 4: SETTINGS + 6, 5: 7, 6: 23, 7: 7, 8: 6, 9: 8, 10: 7, 11: 6, 12: 13, 13: 8 };
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[4] === 0x57 && b.length === LENGTHS[b[3]] && b[b.length - 1] === 0xf7;
const isSds = (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b.length > 5;
export const allMsg = (d) => msg(4, ...d.subarray(0, SETTINGS));
export const headMsg = (n, h) => msg(6, n, h.mode & 3, 0, 0, 0, ...u21(h.words), ...u21(h.start), ...u21(h.end), ...u21(h.loop));
const LOW = [0, 0, 0, 0, 0, 0, 0, 0], HIGH = [127, 127, 127, 100, 127, 127, 127, 127], BANK_HIGH = [127, 24, 100, 100, 127, 127, 127, 127, 127, 127];
/** The 88 values of a 04 message, or null when it is none or holds a value the unit cannot have. */
export function allOf(b) {
  if (!isUnit(b) || b[3] !== 4) return null;
  const d = Uint8Array.from(b.subarray(5, 5 + SETTINGS));
  return d.every((v, i) => (i < WHOLE ? v >= LOW[i] && v <= HIGH[i] : v <= BANK_HIGH[(i - WHOLE) % BANK_SETTINGS])) ? d : null;
}
/** A 06 message: { bank, mode, words, start, end, loop } (end: the last word that sounds; loop: the length before it). */
export const headOf = (b) => (isUnit(b) && b[3] === 6 && b[5] < BANKS ? { bank: b[5], mode: b[6] & 3, words: at21(b, 10), start: at21(b, 13), end: at21(b, 16), loop: at21(b, 19) } : null);
const EMPTY = 1; // a bank without a sample has a length of one word

// ------------------------------------------------------------------ a sample: mode, start(3), end(3), loop(3), then its words, low byte first
export const wordsOf = (d) => (d.length - HEAD) >> 1;
const wordAt = (d, i) => d[HEAD + 2 * i] | (d[HEAD + 2 * i + 1] << 8);
const putWord = (d, i, w) => { d[HEAD + 2 * i] = w & 255; d[HEAD + 2 * i + 1] = w >> 8; };
const headFrom = (d, words = wordsOf(d)) => fixPoints({ mode: d[0] & 3, words, start: at21(d, 1), end: at21(d, 4), loop: at21(d, 7) });
export function fixPoints(h, moved = 'start') {
  const last = Math.max(0, h.words - 1); let { start, end } = h;
  if (moved === 'end') { end = clamp(end, 0, last); start = clamp(start, 0, end); } else { start = clamp(start, 0, last); end = clamp(end, start, last); }
  return { ...h, start, end, loop: clamp(h.loop, 1, end - start + 1) };
}
export function sampleFrom(h, words) { const d = new Uint8Array(HEAD + 2 * words.length); d.set([h.mode & 3, ...u21(h.start), ...u21(h.end), ...u21(h.loop)]); words.forEach((w, i) => putWord(d, i, w)); return d; }
export const samplesOf = (d) => Uint16Array.from({ length: wordsOf(d) }, (_, i) => wordAt(d, i));
/** Packet p of a sample: 40 words, 3 bytes each; silence after the end. */
export function packetMsg(d, p) {
  const b = [0x7e, ANY, 2, p & 127], n = wordsOf(d); let x = 0;
  for (let i = p * PACK; i < (p + 1) * PACK; i++) { const w = i < n ? wordAt(d, i) : 0x8000; b.push(w >> 9, (w >> 2) & 127, (w & 3) << 5); }
  for (const v of b) x ^= v;
  return Uint8Array.from([0xf0, ...b, x, 0xf7]);
}
/** The 40 words of a packet; null when it does not add up. */
export function packetOf(b) {
  if (!isSds(b) || b[3] !== 2 || b.length !== 127) return null;
  let x = 0; for (let i = 1; i < 125; i++) x ^= b[i];
  return x === b[125] ? Uint16Array.from({ length: PACK }, (_, i) => ((b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5)) & 0xffff) : null;
}
const packsOf = (words) => Math.ceil(words / PACK);
export const sampleMsgs = (d, n) => [headMsg(n, headFrom(d)), ...Array.from({ length: packsOf(wordsOf(d)) }, (_, p) => packetMsg(d, p))];
/** The samples in messages: [{ bank, data, msgs }]. A header is a 06 of the unit or a Sample Dump Standard one of 16 bits. */
export function samplesIn(msgs) {
  const out = []; let cur = null;
  for (const m of msgs) {
    const h = headOf(m) ?? (isSds(m) && m[3] === 1 && m.length === 21 && m[6] === 16 ? { bank: m[4] & 7, words: at21(m, 10), ...sdsPoints(at21(m, 10), at21(m, 13), at21(m, 16), m[19]) } : null);
    if (h) { cur = h.words > EMPTY ? { h, words: [], msgs: [m] } : null; continue; }
    const w = cur && packetOf(m); if (!w) { if (isSds(m) && m[3] === 2) cur = null; continue; }
    if ((m[4] & 127) !== ((cur.words.length / PACK) & 127)) { cur = null; continue; }
    cur.words.push(...w); cur.msgs.push(m);
    if (cur.words.length >= cur.h.words) { out.push({ bank: cur.h.bank, data: sampleFrom(fixPoints(cur.h), cur.words.slice(0, cur.h.words)), msgs: cur.msgs }); cur = null; }
  }
  return out;
}
const sdsPoints = (words, from, to, type) => (type === 0x7f || to <= from ? { mode: 2, start: 0, end: words - 1, loop: words } : { mode: 0, start: 0, end: Math.min(words - 1, to), loop: to - from + 1 });

// ------------------------------------------------------------------ a bank: 6 of its settings, then mode-free points (length, start, end, loop)
export const SOUND = [0, 1, 2, 3, 4, 5], MAP = [6, 7, 8, 9]; // of the 10 values: those of the Bank page, those of the Setup page
export const pointsOf = (d) => ({ mode: d[0] & 3, words: at21(d, 6), start: at21(d, 9), end: at21(d, 12), loop: at21(d, 15) });
const putPoints = (d, h) => { d.set([...u21(h.words), ...u21(h.start), ...u21(h.end), ...u21(h.loop)], 6); };
const loaded = (d) => at21(d, 6) > EMPTY;
const slotAt = (n) => WHOLE + BANK_SETTINGS * n;
export function initAll() { const d = new Uint8Array(SETTINGS); d.set([0, 0, ANY, 50]); for (let n = 0; n < BANKS; n++) d.set([2, 2, 80, 45, 0, 0, 127, 0, n, 127], slotAt(n)); return d; }
export function bankFrom(all, h, n) { const d = new Uint8Array(BANK_SIZE); d.set(all.subarray(slotAt(n), slotAt(n) + 6)); putPoints(d, h ?? { words: EMPTY, start: 0, end: 0, loop: 0 }); return d; }
export const initBank = () => bankFrom(initAll(), null, 0);
const s7 = (v) => (v & 0x40 ? v - 128 : v), plus = (v) => (v > 0 ? `+${v}` : String(v)); // the sign comes as bit 6
const bit = (key, label, mask, on, off, help) => ({ group: 'Playing', key, label, offset: 0, size: 1, options: [[0, off], [mask, on]], help, get: (d) => d[0] & mask, set: (d, v) => { d[0] = (d[0] & ~mask) | (v & mask); } });
const point = (key, label, help) => ({
  group: 'Points', key, label, offset: 6, size: 1, min: 0, max: 2 * MEMORY, control: 'number', input: 'number', generator: false, help, sendKey: 'points',
  dynamic: (d) => (loaded(d) ? { min: key === 'loop' ? 1 : 0, max: key === 'loop' ? pointsOf(d).end - pointsOf(d).start + 1 : pointsOf(d).words - 1 } : { readOnly: true }),
  get: (d) => pointsOf(d)[key], set: (d, v) => { if (loaded(d)) putPoints(d, fixPoints({ ...pointsOf(d), [key]: v }, key)); },
});
const amount = (group, key, label, offset, max, help) => ({ group, key, label, offset, size: 1, min: 0, max, help });
const signed = (key, label, offset, unit, help) => ({ group: 'Pitch', key, label, offset, size: 1, min: -50, max: 50, format: (v) => `${plus(v)} ${unit}`, help, get: (d) => s7(d[offset]), set: (d, v) => { d[offset] = v & 127; } });
export const BANK_PARAMS = [
  { group: 'Points', key: 'mode', label: 'Loop', offset: 0, size: 1, options: [[0, 'On'], [2, 'Off'], [3, 'One shot']], help: 'LOOP on the unit. One shot (o-S): the sample plays to its end, however short the note', get: (d) => ((d[0] & 3) === 1 ? 0 : d[0] & 3), set: (d, v) => { d[0] = (d[0] & ~3) | v; } },
  point('start', 'Start', 'The word the sample starts at'),
  point('end', 'End', 'The last word that sounds'),
  point('loop', 'Loop length', 'With Loop on, this many words before End repeat'),
  amount('Level', 'level', 'Level', 2, 100, 'How loud the bank is'),
  { ...bit('vel', 'Velocity', 16, 'Off', 'On', 'Off: every note is as loud as the loudest'), group: 'Level' },
  amount('Level', 'release', 'Release', 3, 100, 'How long a note sounds after the key is let go'),
  signed('coarse', 'Transpose', 4, 'st', 'In semitones'), signed('fine', 'Fine tune', 5, 'ct', 'In hundredths of a semitone'),
  { group: 'Pitch', key: 'bend', label: 'Bend range', offset: 1, size: 1, min: 0, max: 24, format: (v) => `${v} st`, help: 'How far the pitch wheel bends, in semitones' },
  { ...bit('fixed', 'Constant pitch', 8, 'On', 'Off', 'Every key plays the same pitch'), group: 'Pitch' },
  bit('one', 'One voice', 4, 'On', 'Off', 'A new note of this bank stops the one before'),
].map((p) => ({ sendKey: 'all', ...p }));

// ------------------------------------------------------------------ the whole unit: 8 values, keys, program and channel of each bank, the SysEx ID
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEYS = Array.from({ length: 128 }, (_, n) => [n, `${NAMES[n % 12]}${Math.floor(n / 12) - 2} (${n})`]);
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const whole = (key, label, offset, o) => ({ section: 'common', group: 'Unit', key, label, offset, size: 1, sendKey: 'all', ...o });
export const SETUP_PARAMS = [
  whole('coarse', 'Master tune', 0, { min: -24, max: 24, format: (v) => `${plus(v)} st`, help: 'In semitones', get: (d) => s7(d[0]), set: (d, v) => { d[0] = v & 127; } }),
  whole('fine', 'Master fine tune', 1, { min: -50, max: 50, format: (v) => `${plus(v)} ct`, help: 'In hundredths of a semitone', get: (d) => s7(d[1]), set: (d, v) => { d[1] = v & 127; } }),
  whole('pc', 'Program change channel', 2, { options: [...CHANNELS, [16, 'Off'], [ANY, 'All']], control: 'list', help: 'A program change here selects which banks play' }),
  whole('threshold', 'Record threshold', 3, { min: 0, max: 100, help: 'How loud the input must be before recording starts. 100: it waits for a sample by MIDI' }),
  whole('id', 'SysEx ID', SETTINGS, { min: 0, max: 126, control: 'number', input: 'number', generator: false, sendKey: 'id', help: 'The number of this unit in SysEx messages. It is 0 when the unit starts' }),
  ...Array.from({ length: BANKS }, (_, n) => {
    const o = slotAt(n), b = (key, label, at, x) => ({ section: `b${n}`, group: 'Notes it plays', key: `${key}${n}`, label, offset: o + at, size: 1, sendKey: 'all', control: 'list', ...x });
    return [
      b('low', 'Low key', 7, { options: KEYS }), b('high', 'High key', 6, { options: KEYS }),
      b('program', 'Program', 8, { options: Array.from({ length: 128 }, (_, i) => [i, `Program ${i + 1}`]), help: 'The bank plays while the unit is on this program' }),
      b('channel', 'Channel', 9, { options: [...CHANNELS, [ANY, 'All']] }),
    ];
  }).flat(),
];
export const initSetup = () => Uint8Array.from([...initAll(), 0]);

// ------------------------------------------------------------------ talking to it
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { id: 0, all: null, heads: [], mem: null, before: null, waveBank: null });
  return states.get(key);
}
const NO_ANSWER = `The ${NAME} does not answer. Connect its MIDI IN and MIDI OUT, and let it finish recording or using the disk.`;
const get = async (api, bytes, op, ok = () => true) => { const r = await ask(api, bytes, (b) => isUnit(b) && b[3] === op && ok(b), wireMs(LENGTHS[op]) + 400); if (r) stateOf(api.g).id = r[2]; return r; };
export async function readAll(api) {
  const r = await get(api, msg(3), 4); if (!r) throw new Error(NO_ANSWER);
  const d = allOf(r); if (!d) throw new Error(`The ${NAME} sent settings that do not add up. Read them again.`);
  stateOf(api.g).all = d; return d;
}
export async function readHead(api, n) {
  const r = await get(api, msg(5, n), 6, (b) => b[5] === n), h = r && headOf(r); if (!h) throw new Error(NO_ANSWER);
  stateOf(api.g).heads[n] = h; return h;
}
/** { version, words, free }: free: the largest free part of the memory. */
export async function readMemory(api) { const r = await get(api, msg(1), 2); if (!r) throw new Error(NO_ANSWER); return (stateOf(api.g).mem = { version: `${r[6]}.${String(r[5]).padStart(2, '0')}`, words: at21(r, 9), free: at21(r, 12) }); }
/** What a message of the Sample Dump Standard says: "wait" and the answer after it can come as one message. */
function answerIn(b) {
  if (b?.[0] !== 0xf0 || b[1] !== 0x7e) return null;
  const o = b.lastIndexOf(0xf0), op = b[o + 3];
  return op >= 0x7d ? { op, packet: b[o + 4] } : null;
}
/** Send a message and wait for "taken": 7F, 7E (send again), 7D (stopped) or null (silence). */
async function put(api, bytes, ms = 1500) { let op = null; await ask(api, bytes, (b) => { const a = answerIn(b); if (a) op = a.op; return !!a; }, ms); return op; }
const sds = (op, p) => Uint8Array.from([0xf0, 0x7e, ANY, op, p & 127, 0xf7]);
const minutes = (words) => { const s = Math.ceil((packsOf(words) * 46) / 1000); return s < 60 ? `${Math.max(1, s)} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }

/** Read the sample of bank n: { h, d }. */
async function readSample(api, n, title = 'Reading the sample') {
  const g = api.g, h = await readHead(api, n), tr = g.transport;
  if (h.words <= EMPTY) return { h, d: null };
  const words = new Uint16Array(h.words + PACK), packs = packsOf(h.words); let at = 0, bad = 0;
  await new Promise((resolve, reject) => {
    let timer = null;
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); }, late = () => end(reject, new Error(`The ${NAME} stopped sending at ${Math.floor((100 * at) / packs)}%. Nothing was changed. Try again.`)), arm = () => { clearTimeout(timer); timer = setTimeout(late, 2000); };
    const send = (b) => { arm(); Promise.resolve(g.client.send(b)).catch((e) => end(reject, e)); };
    const off = tr.on('sysex', (b) => {
      if (!isSds(b)) return;
      if (b[3] === 1) { send(sds(0x7f, 0)); return; }
      if (b[3] !== 2 || at >= packs) return;
      const w = packetOf(b);
      if (!w || b[4] !== (at & 127)) { if (w && b[4] === ((at - 1) & 127)) { arm(); return; } if (++bad > 20) { g.client.send(sds(0x7d, 0)); end(reject, new Error('The sample arrived with errors. Read it again.')); return; } send(sds(0x7e, at)); return; }
      words.set(w, at * PACK); send(sds(0x7f, at)); at++;
      if (!(at % 8)) g.setBusy?.(1, `${title}: ${Math.floor((100 * at) / packs)}%`);
      if (at >= packs) end(resolve);
    });
    send(Uint8Array.from([0xf0, 0x7e, ANY, 3, n, 0, 0xf7]));
  });
  return { h, d: sampleFrom(h, words.subarray(0, h.words)) };
}
/** Put a sample into bank n, which is emptied first; the bank's settings are kept. -> packets the unit left without an answer. */
async function writeSample(api, d, n, title = 'Sending the sample') {
  const g = api.g, st = stateOf(g), all = await readAll(api), was = await readHead(api, n), h = headFrom(d);
  if (was.words > EMPTY && (await put(api, msg(7, n), 4000)) !== 0x7f) throw new Error(`The ${NAME} did not empty bank ${n + 1}. Nothing was sent.`);
  const back = async () => { const now = Uint8Array.from(await readAll(api)); now.set(all.subarray(slotAt(n), slotAt(n) + BANK_SETTINGS), slotAt(n)); now[slotAt(n)] = (now[slotAt(n)] & ~3) | h.mode; await g.client.send(allMsg(now)); st.all = now; };
  if ((await put(api, headMsg(n, h), 3000)) !== 0x7f) { await back(); throw new Error(`The ${NAME} did not take the sample. Bank ${n + 1} is empty now: use Put back.`); }
  const packs = packsOf(h.words); let silent = 0;
  for (let p = 0, again = 0; p < packs; p++) {
    const op = await put(api, packetMsg(d, p), 600);
    if (op === 0x7d || (op === 0x7e && ++again > 5) || (op === null && ++silent > 20)) { await g.client.send(sds(0x7d, p)); throw new Error(`The ${NAME} stopped taking the sample at ${Math.floor((100 * p) / packs)}%. Send it again, or use Put back.`); }
    if (op === 0x7e) { p--; continue; }
    again = 0; if (!(p % 8)) g.setBusy?.(1, `${title}: ${Math.floor((100 * p) / packs)}%`);
  }
  await back(); await readHead(api, n); await readMemory(api);
  return silent;
}

// ------------------------------------------------------------------ to and from other units
const IO = paramIO(BANK_PARAMS);
const bankCommon = {
  toCommon: (d) => ({
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: d[0] & 4 ? 'mono' : 'poly', bendUp: d[1], bendDown: d[1] }, osc: [{ wave: 'sample:akai-s01', coarse: s7(d[4]), fine: s7(d[5]) }], mix: { balance: -1 },
    filter: { type: 'lpf', cutoff: 1, resonance: 0, envDepth: 0 }, amp: { level: d[2] / 100, env: { attack: 0, decay: 0, sustain: 1, release: d[3] / 100 } }, velocity: { on: !(d[0] & 16), depths: { amp: d[0] & 16 ? 0 : 1 } },
    extra: { family: FAMILY, bank: toBase64(d), match: hashBytes(d.subarray(0, 6)) },
  }),
  fromCommon(c, base) {
    const d = Uint8Array.from(base?.length === BANK_SIZE ? base : initBank()), r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.bank) {
      const x = fromBase64(c.extra.bank); d.set(x.subarray(0, 6)); r.mapped.push('all settings of the bank (same unit)');
      if (loaded(d) && at21(d, 6) === at21(x, 6)) d.set(x.subarray(6), 6); else r.dropped.push('its points (they belong to the sample it had)');
      return { data: d, report: r };
    }
    const { set } = paramIO(BANK_PARAMS, r), o = (c.osc || []).find(Boolean) || {}, n = (v, k, scale, what) => { if (Number.isFinite(v)) set(d, k, clamp(v * scale, 0, 100), what); };
    set(d, 'coarse', clamp((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0), -50, 50), 'transpose'); set(d, 'fine', clamp(Number(o.fine) || 0, -50, 50), 'fine tune');
    n(c.amp?.level, 'level', 100, 'level'); n(c.amp?.env?.release, 'release', 100, 'release');
    if (Number.isFinite(c.voice?.bendUp)) set(d, 'bend', clamp(c.voice.bendUp, 0, 24), 'bend range');
    set(d, 'one', c.voice?.mode && c.voice.mode !== 'poly' ? 4 : 0, 'one voice'); set(d, 'vel', c.velocity?.on === false || c.velocity?.depths?.amp === 0 ? 16 : 0, 'velocity');
    r.dropped.push('the waves: it plays the samples it holds');
    if (Number.isFinite(c.filter?.cutoff) && c.filter.cutoff < 1) r.dropped.push('the filter');
    if (c.amp?.env && (c.amp.env.attack || (c.amp.env.sustain ?? 1) < 1)) r.dropped.push('attack, decay and sustain');
    if (c.lfo?.some?.(Boolean)) r.dropped.push('LFOs');
    if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
    if (c.name) r.dropped.push('the name (banks have numbers only)');
    return { data: d, report: tidy(r) };
  },
};
const setupCommon = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts: Array.from({ length: BANKS }, (_, n) => { const o = slotAt(n); return { on: d[o + 7] <= d[o + 6], name: `Bank ${n + 1}`, channel: d[o + 9] > 15 ? 0 : d[o + 9], program: { number: d[o + 8] }, low: d[o + 7], high: d[o + 6], transpose: 0 }; }), extra: { family: `${FAMILY}-setup`, setup: toBase64(d), match: hashBytes(d) } }),
  fromCommon(c, base) {
    const d = Uint8Array.from(base?.length === SETUP_SIZE ? base : initSetup()), r = emptyReport();
    if (c.extra?.family === `${FAMILY}-setup` && c.extra.setup) { const x = fromBase64(c.extra.setup); d.set(x.subarray(0, WHOLE)); for (let n = 0; n < BANKS; n++) for (const i of MAP) d[slotAt(n) + i] = x[slotAt(n) + i]; r.mapped.push('the whole setup (same unit)'); return { data: d, report: r }; }
    const parts = (c.parts || []).filter((p) => p && p.on !== false && !p.rhythm);
    for (let n = 0; n < BANKS; n++) { const p = parts[n], o = slotAt(n); if (!p) { d[o + 6] = 0; d[o + 7] = 127; continue; } d[o + 7] = clamp(p.low ?? 0, 0, 127); d[o + 6] = clamp(p.high ?? 127, 0, 127); d[o + 8] = 0; d[o + 9] = clamp(p.channel ?? 0, 0, 15); }
    if (parts.length) { r.mapped.push('key ranges', 'MIDI channels'); r.approximated.push('parts as banks 1 up, on program 1: their samples must be loaded there'); }
    if (parts.length > BANKS) r.dropped.push('further parts (8 banks)');
    if (parts.some((p) => p.transpose)) r.dropped.push('transpose of the parts (on the Bank page here)');
    return { data: d, report: tidy(r) };
  },
};
const sampleTitle = (d) => `${(wordsOf(d) / RATE).toFixed(2)} s, peak ${peakOf(d)}%`;
const sampleCommon = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: sampleTitle(d), extra: { family: `${FAMILY}-sample`, sample: toBase64(d), match: hashBytes(d) } }),
  fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === `${FAMILY}-sample` && c.extra.sample) { r.mapped.push('the whole sample'); return { data: fromBase64(c.extra.sample), report: r }; }
    r.dropped.push('samples of another model (they do not translate)'); return { data: Uint8Array.from(base?.length ? base : initSample()), report: r };
  },
};

// ------------------------------------------------------------------ the picture of a sample
export function peakOf(d) { let p = 0; for (let i = 0, n = wordsOf(d); i < n; i++) p = Math.max(p, Math.abs(wordAt(d, i) - 0x8000)); return Math.round((p * 100) / 0x8000); }
function drawSample(d, marks) {
  const NS = 'http://www.w3.org/2000/svg', el = (tag, o) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(o)) e.setAttribute(k, v); return e; };
  const W = 512, H = 96, n = wordsOf(d), step = n / W, box = document.createElement('div'); let path = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `The sample${marks.map(([v, t]) => `, ${t} at ${v}`).join('')}` }); svg.style.cssText = 'display:block;width:100%;height:96px';
  for (let x = 0; x < W; x++) {
    let lo = 0x8000, hi = 0x8000; const a = Math.floor(x * step), e = Math.max(a + 1, Math.floor((x + 1) * step)), jump = Math.max(1, (e - a) >> 8);
    for (let i = a; i < e && i < n; i += jump) { const v = wordAt(d, i); if (v < lo) lo = v; if (v > hi) hi = v; }
    path += `M${x + 0.5} ${(H - (hi * H) / 65536 - 0.4).toFixed(1)}V${(H - (lo * H) / 65536 + 0.4).toFixed(1)}`;
  }
  svg.append(el('path', { d: path, stroke: 'currentColor', fill: 'none', opacity: marks.length ? 0.6 : 1 }));
  for (const [v] of marks) svg.append(el('path', { d: `M${(v / step).toFixed(1)} 0V${H}`, stroke: 'var(--accent, #3b82f6)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', fill: 'none' }));
  box.append(svg);
  const key = document.createElement('p'); key.className = 'muted'; key.textContent = marks.map(([v, t]) => `${t} ${wordsText(v)}`).join(' · '); box.append(key);
  return box;
}
const marksOf = (h) => [[h.start, 'Start'], ...(h.mode < 2 ? [[h.end - h.loop + 1, 'Loop']] : []), [h.end, 'End']];

// ------------------------------------------------------------------ demo mode: answers as its own code does
export function initSample(words = 400) { const w = new Uint16Array(words).fill(0x8000); return sampleFrom({ mode: 2, start: 0, end: words - 1, loop: words }, w); }
function demoSample(n) {
  const words = [19200, 9600, 6400][n], w = new Uint16Array(words); let seed = 7;
  for (let i = 0; i < words; i++) { const t = i / 128, e = Math.min(1, i / 60) * Math.exp(-i / [11000, 2200, 700][n]); seed = (seed * 1103515245 + 12345) & 0x7fffffff; w[i] = Math.round(0x8000 + 28000 * e * [0.7 * Math.sin(2 * Math.PI * t) + 0.3 * Math.sin(6 * Math.PI * t), Math.sin(2 * Math.PI * (t / 2 + 6 * (1 - Math.exp(-i / 500)))), seed / 0x3fffffff - 1][n]); }
  return sampleFrom({ mode: n ? 3 : 0, start: 0, end: words - 1, loop: n ? words : 256 }, w);
}
function simulate() {
  const st = { id: 0, all: initAll(), heads: [], waves: [], words: MEMORY, arm: null, send: null };
  for (let n = 0; n < BANKS; n++) { const d = n < 3 ? demoSample(n) : null; st.waves[n] = d && samplesOf(d); st.heads[n] = d ? headFrom(d) : { mode: 2, words: EMPTY, start: 0, end: 0, loop: 0 }; st.all[slotAt(n)] = st.heads[n].mode; }
  const out = (op, ...d) => Uint8Array.from([0xf0, 0x47, st.id, op, 0x57, ...d, 0xf7]), say = (op, p = 0) => Uint8Array.from([0xf0, 0x7e, st.id, op, p & 127, 0xf7]);
  const free = () => st.words - 169 - st.heads.reduce((a, h) => a + (h.words > EMPTY ? h.words : 0), 0);
  const packet = () => { const s = st.send, d = sampleFrom({ mode: 0, start: 0, end: 0, loop: 0 }, st.waves[s.n] ?? new Uint16Array(1).fill(0x8000)); if (s.p >= packsOf(wordsOf(d))) { st.send = null; return []; } const m = packetMsg(d, s.p); m[125] ^= ANY ^ st.id; m[2] = st.id; return [m]; };
  return {
    state: st,
    handle(b) {
      if (b?.[0] !== 0xf0 || (b[2] !== ANY && b[2] !== st.id) && !(b[1] === 0x47 && b[3] === 8)) return [];
      if (b[1] === 0x7e) {
        if (b[3] === 3 && b.length === 7 && b[4] < BANKS) { const h = st.heads[b[4]]; st.send = { n: b[4], p: -1 }; return [Uint8Array.from([0xf0, 0x7e, st.id, 1, b[4], 0, 16, ...u21(31250), ...u21(h.words), ...u21(Math.max(0, h.end - h.loop + 1)), ...u21(h.end), h.mode ? 0x7f : 0, 0xf7])]; }
        if (b[3] === 0x7f && st.send) { st.send.p++; return packet(); }
        if (b[3] === 0x7e && st.send) return packet();
        if (b[3] === 0x7d) { st.send = st.arm = null; return []; }
        if (b[3] === 2 && st.arm) { const w = packetOf(b), a = st.arm; if (!w) return [say(0x7e, b[4])]; a.words.push(...w); if (a.words.length >= st.heads[a.n].words) { st.waves[a.n] = Uint16Array.from(a.words.slice(0, st.heads[a.n].words)); st.arm = null; } return [say(0x7f, b[4])]; }
        return b[3] === 2 ? [say(0x7d, b[4])] : [];
      }
      if (!isUnit(b)) return [];
      const n = b[5];
      switch (b[3]) {
        case 1: return [out(2, 0, 1, 0, 1, ...u21(st.words), ...u21(free()), st.all[2], 0)];
        case 3: return [out(4, ...st.all)];
        case 4: { st.all = Uint8Array.from(b.subarray(5, 5 + SETTINGS)); st.heads.forEach((h, i) => { h.mode = st.all[slotAt(i)] & 3; }); return [say(0x7f, 7)]; }
        case 5: { if (n >= BANKS) return [say(0x7d, 7)]; const m = Array.from(headMsg(n, st.heads[n])); m[2] = st.id; return [Uint8Array.from(m)]; }
        case 6: { const h = headOf(b); if (!h) return [say(0x7d)]; const was = st.heads[n]; if (was.words <= EMPTY) st.arm = { n, words: [] }; else if (was.words !== h.words) st.waves[n] = new Uint16Array(h.words).fill(0x8000); const { bank, ...o } = h; st.heads[n] = o; st.all[slotAt(n)] = (st.all[slotAt(n)] & 0x7c) | h.mode; return [say(0x7f)]; }
        case 7: st.heads[n] = { mode: 2, words: EMPTY, start: 0, end: 0, loop: 0 }; st.waves[n] = null; st.all.set([2, 2, 80, 45, 0, 0, 127, 0, n, 127], slotAt(n)); return [say(0x7f, n)];
        case 8: st.id = b[2]; return [say(0x7f)];
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ the pages
const cur = { bank: 0, g: null, extra: null };
const bankTarget = { label: 'Bank', title: `The bank of the ${NAME} edited here`, options: () => Array.from({ length: BANKS }, (_, i) => [i, `Bank ${i + 1}`]), value: () => cur.bank, set: (v) => { cur.bank = Number(v); for (const k of ['bank', 'sample']) cur.g?.loadedKeys?.delete(k); } };
const NOT_READ = `Read the bank first: a message to the ${NAME} holds the settings of all eight.`;
/** The settings of all banks with these for bank n; the unit has them once it is sent. */
function withBank(ctx, d, n = cur.bank) { const st = stateOf(ctx); if (!st.all) throw new Error(NOT_READ); st.all = Uint8Array.from(st.all); st.all.set(d.subarray(0, 6), slotAt(n)); return allMsg(st.all); }
function withPoints(ctx, d, n = cur.bank) { const st = stateOf(ctx), h = pointsOf(d); if (!loaded(d) || (st.heads[n] && st.heads[n].words !== h.words)) return []; st.heads[n] = { bank: n, ...h }; return [headMsg(n, h)]; }
/** The keys, program and channel of the Setup page, over the other settings as the unit has them. */
function withSetup(ctx, d) { const st = stateOf(ctx), all = Uint8Array.from(st.all ?? d.subarray(0, SETTINGS)); all.set(d.subarray(0, WHOLE)); for (let n = 0; n < BANKS; n++) for (const i of MAP) all[slotAt(n) + i] = d[slotAt(n) + i]; st.all = all; return allMsg(all); }
const idMsg = (id) => Uint8Array.from([0xf0, 0x47, id, 8, 0x57, 0xf7]);
const heldSample = (g) => (g?.loadedKeys?.has?.('sample') && stateOf(g).waveBank === cur.bank ? g.objectData.sample : null);

const bank = {
  key: 'bank', page: 'Bank', icon: '♪', label: 'Bank', size: BANK_SIZE, init: initBank, params: BANK_PARAMS, cols: 3, target: bankTarget, name: () => '',
  fetch: async (api) => { cur.g = api.g; const all = await readAll(api), h = await readHead(api, cur.bank); return bankFrom(all, h, cur.bank); },
  groupInfo: { Points: { wide: true, envelope: false, draw: ({ data, g }) => {
    const s = heldSample(g), h = pointsOf(data); if (s && wordsOf(s) === h.words) return drawSample(s, marksOf(h));
    const e = document.createElement('p'); e.className = 'muted'; e.textContent = loaded(data) ? `${wordsText(h.words)} words. Read the sample (Sample page) to see it here with its points.` : 'This bank has no sample. Record one, or send one from the Sample page.'; return e;
  } } },
  note: `Changes are heard from the next note. The ${NAME} forgets banks and samples when it is switched off: save them to its disk or in the Branch Library.`,
  sendParam: (p, v, d, ctx) => (p.sendKey === 'points' ? withPoints(ctx, d) : withBank(ctx, d)),
  sendAll: { memory: true, label: 'Send', title: 'Send these settings to the bank selected', build: (d, ctx) => [withBank(ctx, d), ...withPoints(ctx, d)] },
  toSyx: (d) => { const all = initAll(); for (let n = 0; n < BANKS; n++) all.set(d.subarray(0, 6), slotAt(n)); return [allMsg(all), headMsg(cur.bank, pointsOf(d))]; },
  fromSyx: (msgs) => { const all = msgs.map(allOf).find(Boolean); if (!all) return null; const heads = msgs.map(headOf).filter(Boolean), h = heads.find((x) => x.bank === cur.bank) ?? heads[0]; return bankFrom(all, h, h?.bank ?? cur.bank); },
  generator: { send: 'all', parts: [{ key: 'pitch', label: 'Pitch', groups: ['Pitch'] }, { key: 'level', label: 'Level and release', groups: ['Level'] }, { key: 'play', label: 'Loop, one voice', groups: ['Points', 'Playing'] }] },
  ...bankCommon,
};
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, init: initSetup, params: SETUP_PARAMS, cols: 3, name: () => '',
  sections: [{ key: 'banks', label: 'Banks' }, { key: 'common', label: 'Unit' }, ...Array.from({ length: BANKS }, (_, n) => ({ key: `b${n}`, label: `Bank ${n + 1}` }))],
  multi: {
    tab: 'banks', page: false, label: 'Banks', count: BANKS, section: (i) => `b${i}`, partLabel: (i) => `Bank ${i + 1}`,
    columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Program', params: ['Program'] }, { label: 'Low key', params: ['Low key'] }, { label: 'High key', params: ['High key'] }],
    on: (i, d) => d[slotAt(i) + 7] <= d[slotAt(i) + 6],
    note: 'A bank plays the notes from its Low key to its High key, on its channel, while the unit is on its program. Banks with the same settings play together.',
  },
  fetch: async (api) => { cur.g = api.g; const all = await readAll(api); return Uint8Array.from([...all, stateOf(api.g).id]); },
  sendParam: (p, v, d, ctx) => (p.key === 'id' ? idMsg(v) : withSetup(ctx, d)),
  sendAll: { memory: true, label: 'Send', title: 'Send the setup and the keys, programs and channels of all banks', build: (d, ctx) => withSetup(ctx, d) },
  toSyx: (d) => allMsg(d), fromSyx: (msgs) => { const d = msgs.map(allOf).find(Boolean); return d ? Uint8Array.from([...d, 0]) : null; },
  ...setupCommon,
};

// ------------------------------------------------------------------ samples: read, send, put back, WAV files
const fact = (key, label, group, value, help) => ({ key, label, help, group, readOnly: true, generator: false, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d, ctx) => ({ options: [[0, String(value(d, ctx))]] }) });
const memory = (f) => (_d, ctx) => { const m = stateOf(ctx).mem; return m ? f(m) : 'Not read'; };
const unitFor = (g) => ({ family: FAMILY, model: NAME, bits: 16, words: stateOf(g).mem?.words ?? MEMORY, rates: [{ hz: RATE }] });
const forget = (...keys) => { for (const k of keys) cur.g?.loadedKeys?.delete(k); };
/** Replace the sample of bank n. keep: whether the one there is read first, for Put back. */
async function replaceSample(api, d, n, title) {
  const words = wordsOf(d), g = api.g, st = stateOf(g);
  const { was, mem } = await busy(api, async () => ({ was: await readHead(api, n), mem: await readMemory(api) })), full = was.words > EMPTY, room = mem.free + (full ? was.words : 0);
  if (words > room) throw new Error(`The sample has ${wordsText(words)} words. The ${NAME} has room for ${wordsText(room)} in one piece. Erase another bank first. Nothing was changed.`);
  const how = full ? await api.form(title, [{ key: 'keep', label: 'Sample there now', type: 'select', value: 'yes', options: [{ value: 'yes', label: `Keep a copy for Put back (${minutes(was.words)})` }, { value: 'no', label: 'Do not keep it' }] }], title, `Replaces the sample of bank ${n + 1} in the ${NAME}. The bank keeps its settings. Sending takes ${minutes(words)}.`)
    : (await api.confirm(title, `Puts this sample into bank ${n + 1} of the ${NAME}, which is empty. Sending takes ${minutes(words)}.`, title)) && { keep: 'none' };
  if (!how) return false;
  await busy(api, async () => {
    if (how.keep === 'yes') st.before = { n, d: (await readSample(api, n, `Reading bank ${n + 1} first`)).d }; else if (how.keep === 'none') st.before = { n, d: null };
    const silent = await writeSample(api, d, n); forget('bank', 'setup'); if (st.waveBank !== n && cur.bank === n) st.waveBank = n;
    api.toast(silent ? `Sent, but the ${NAME} did not answer ${silent} times. Read the sample to check it.` : `Sent: the ${NAME} took the whole sample.`, silent ? 'warn' : 'good', 6000);
  });
  return true;
}
async function putBack(api) {
  const b = stateOf(api.g).before; if (!b) { api.toast(`No sample was replaced since the ${NAME} was connected.`, 'info', 4000); return false; }
  return b.d ? replaceSample(api, b.d, b.n, 'Put back') : eraseBank(api, b.n, `Bank ${b.n + 1} was empty before the last send.`);
}
async function eraseBank(api, n = cur.bank, why = '') {
  if (!(await api.confirm('Erase bank', `${why ? `${why} ` : ''}Erases the sample of bank ${n + 1} in the ${NAME} and sets the bank as at power on.`, 'Erase bank', true))) return false;
  return busy(api, async () => {
    if ((await put(api, msg(7, n), 4000)) !== 0x7f) throw new Error(`The ${NAME} did not erase bank ${n + 1}.`);
    await readMemory(api); await readHead(api, n); forget('bank', 'setup'); api.toast(`Bank ${n + 1} is empty.`, 'good', 4000); api.refresh?.(); return true;
  });
}
function readSide(bytes) {
  let s; try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FILE_FORMAT) return null;
  if (!(s.version <= 1) || !(s.words > 0) || !(s.rate > 0) || !s.head) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return s;
}
export function sampleFiles(d, name) {
  const h = headFrom(d), values = samplesOf(d), side = { format: FILE_FORMAT, version: 1, about: `A sample of an Akai ${NAME}. Keep this file with the WAV file: with it the WAV file makes the same sample again.`, family: FAMILY, model: NAME, file: `${name}.wav`, rate: RATE, bits: 16, words: values.length, check: checkOf(values), head: toB64(d.subarray(0, HEAD)) };
  return [{ name: side.file, bytes: wavOf(values, RATE, h.mode < 2 && h.loop > 1 ? { start: h.end - h.loop + 1, end: h.end } : null, 16) }, { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
function saveWav(api) {
  const name = safeFileName(`${NAME} bank ${cur.bank + 1}`);
  (api.save ?? downloadBlob)(zipBytes(sampleFiles(api.data, name)), `${name}.zip`, 'application/zip');
  api.toast(`Saved the sample as WAV in a ZIP file. Keep ${name}.json with the WAV file: it makes the same sample again.`, 'good', 8000);
}
async function importWav(api) {
  const files = await (api.pick ?? pickFiles)(PICK, true); if (!files.length) return;
  const picked = []; for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  const unit = unitFor(api.g), r = await openOne(picked, { readSide, mine: (s) => s.family === FAMILY, words: unit.words, bits: 16 }), not = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  let d, text;
  if (r.values) {
    const head = fromB64(r.side.head); if (head.length !== HEAD || head.some((v) => v > 127)) throw new Error('The settings file is damaged.');
    d = sampleFrom({ mode: 0, start: 0, end: 0, loop: 0 }, r.values); d.set(head); text = r.changed ? 'The changed sample, with the points it was saved with.' : 'The same sample as the one that was saved, with its points.';
  } else {
    const n = await askNew(api, r, unit); if (!n) return;
    const words = n.values.length, l = n.loop && n.loop.end > n.loop.start && !n.loop.alternate ? n.loop : null, words2 = Math.max(2, words), v = new Uint16Array(words2).fill(0x8000); v.set(n.values);
    d = sampleFrom(fixPoints({ mode: l ? 0 : 2, words: words2, start: 0, end: l ? l.end : words2 - 1, loop: l ? l.end - l.start + 1 : words2 }), v);
    text = `${n.text}${n.loop?.alternate ? ` The ${NAME} has no alternating loop: Loop is off.` : l && l.end < words - 1 ? ' It loops: the part after the loop is stored and does not sound.' : ''}`;
  }
  stateOf(api.g).waveBank = null; api.setData(d); api.refresh?.();
  api.toast(`Imported "${r.name}". ${text}${not} Send sample puts it into the ${NAME}.`, 'good', 12000);
}
const noSample = (g) => (g.loadedKeys?.has('sample') ? null : 'Read or import a sample first');
const sample = {
  key: 'sample', page: 'Sample', icon: '∿', label: 'Sample', autoLoad: false, fetchOnOpen: false, notLive: true, init: () => initSample(), target: bankTarget, cols: 4, name: () => '',
  fetch: (api) => busy(api, async () => { cur.g = api.g; const { d } = await readSample(api, cur.bank); await readMemory(api); if (!d) throw new Error(`Bank ${cur.bank + 1} has no sample.`); stateOf(api.g).waveBank = cur.bank; return d; }),
  params: [
    fact('length', 'Length', 'Sample', (d) => `${wordsText(wordsOf(d))} words, 16 bit`, 'The whole sample, with the parts before Start and after End'),
    fact('time', 'Lasts', 'Sample', (d) => `${(wordsOf(d) / RATE).toFixed(2)} s at 32 kHz`, 'The unit has one sampling rate'),
    fact('peak', 'Peak', 'Sample', (d) => `${peakOf(d)}%`, 'The loudest point; 100% is as loud as it stores'),
    fact('dump', 'Reading or sending', 'Sample', (d) => `about ${minutes(wordsOf(d))}`, 'Each way, over a MIDI cable'),
    fact('memory', 'Memory', 'Memory', memory((m) => `${wordsText(m.words)} words, ${(m.words / RATE).toFixed(1)} s`), 'With the EXM01 expansion it is twice as much'),
    fact('free', 'Largest free part', 'Memory', memory((m) => `${wordsText(m.free)} words, ${(m.free / RATE).toFixed(1)} s`), 'The longest sample there is room for now'),
    fact('version', 'Software version', 'Memory', memory((m) => m.version)),
  ],
  groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => drawSample(data, marksOf(headFrom(data))) } },
  note: `One second of sound takes about 37 seconds each way. The ${NAME} loses its samples when it is switched off: save them in the Branch Library or as WAV.`,
  actions: [
    { label: 'Send sample', title: 'Send this sample to the bank selected. It replaces the one there; the settings of the bank stay', sends: true, run: (api) => replaceSample(api, Uint8Array.from(api.data), cur.bank, 'Send sample') },
    { label: 'Put back', title: 'Send the sample that bank had before the last send from here', sends: true, run: putBack },
    { label: 'Erase bank', title: 'Remove the sample of the bank selected from the memory of the unit', sends: true, run: (api) => eraseBank(api) },
    { label: 'Import WAV', title: 'Load a WAV or AIFF file, or a ZIP file of Save as WAV, into this page', run: importWav },
    { label: 'Save as WAV', title: 'Save this sample as a WAV file with its loop, and its settings beside it', disabled: noSample, run: saveWav },
  ],
  toSyx: (d) => sampleMsgs(d, cur.bank), fromSyx: (msgs) => { const l = samplesIn(msgs); return (l.find((s) => s.bank === cur.bank) ?? l[0])?.data ?? null; },
  ...sampleCommon,
};

// ------------------------------------------------------------------ the definition
const TEXT = { 1: 'ask for its state', 2: 'state', 3: 'ask for the settings', 4: 'settings of all banks', 8: 'set the SysEx ID', 9: 'a key', 10: 'the data knob', 11: 'ask for the display', 12: 'display', 13: 'lamps' };
function describe(b) {
  if (isUnit(b)) return `${NAME}: ${{ 5: `ask for the points of bank ${b[5] + 1}`, 6: `points of bank ${b[5] + 1}`, 7: `erase bank ${b[5] + 1}` }[b[3]] ?? TEXT[b[3]]}`;
  if (!isSds(b)) return null;
  if (b[3] === 1) return `${NAME}: sample of bank ${b[4] + 1}, ${at21(b, 10)} words`;
  if (b[3] === 2) return `${NAME}: sample data ${b[4]}`;
  if (b[3] === 3) return `${NAME}: ask for the sample of bank ${b[4] + 1}`;
  const t = { 0x7c: 'wait', 0x7d: 'stop', 0x7e: 'send that again', 0x7f: 'taken' }[b[b.lastIndexOf(0xf0) + 3]]; return t ? `${NAME}: ${t}` : null;
}
function libraryItems(msgs) {
  const out = [], samples = samplesIn(msgs), inSample = new Set(samples.flatMap((s) => s.msgs)), all = msgs.map((m, i) => ({ m, i, d: allOf(m) })).filter((x) => x.d), heads = msgs.map((m) => ({ m, h: headOf(m) })).filter((x) => x.h && !inSample.has(x.m));
  for (const { m, i, d } of all) {
    out.push({ key: `u${i}`, label: 'Setup', name: '', object: 'setup', data: Uint8Array.from([...d, 0]), msgs: [m] });
    const list = heads.length ? heads : Array.from({ length: BANKS }, (_, n) => ({ m: null, h: { bank: n, words: EMPTY, start: 0, end: 0, loop: 0 } }));
    for (const x of list) out.push({ key: `b${i}-${x.h.bank}`, label: `Bank ${x.h.bank + 1}`, name: x.h.words > EMPTY ? `${(x.h.words / RATE).toFixed(2)} s` : '', object: 'bank', data: bankFrom(d, x.h, x.h.bank), msgs: x.m ? [m, x.m] : [m] });
  }
  samples.forEach((s, i) => out.push({ key: `s${i}`, label: `Sample of bank ${s.bank + 1}`, name: sampleTitle(s.data), object: 'sample', data: s.data, msgs: s.msgs }));
  return out;
}
const def = {
  coverage: `Edits every setting of the ${NAME}: its eight banks, their keys, programs and channels, and the setup. Reads and sends the samples, WAV files too. Checked with its own software in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x47] }, identity: false,
  sds: false, // a sample goes into a bank by a header of its own; the Sample page does it
  minGap: 20,
  recognise: (b) => !!allOf(b) || !!headOf(b),
  isOwn: (b) => isUnit(b) || (isSds(b) && (b[3] <= 3 || b[3] >= 0x7c)),
  isRequest: (b) => (isUnit(b) && [1, 3, 5, 11].includes(b[3])) || (isSds(b) && b[3] === 3 && b.length === 7),
  describe, simulate, libraryItems,
  sendQuestion: (msgs) => (msgs.some((b) => headOf(b)) && !msgs.some((b) => allOf(b)) ? `This changes samples in the ${NAME}. A bank that holds a sample of another length loses it: use the Sample page instead.` : null),
  fullDump: [
    { label: 'Settings', bytes: () => msg(3), accept: (b) => !!allOf(b), expect: 1, timeout: 800, seconds: 0.2 },
    ...Array.from({ length: BANKS }, (_, n) => ({ label: `Bank ${n + 1}`, entry: 'Banks', bytes: () => msg(5, n), accept: (b) => headOf(b)?.bank === n, expect: 1, timeout: 600, seconds: 0.1 })),
  ],
  objects: [bank, sample, setup],
  midiNotes: ['Notes, velocity, pitch bend, program change, volume (CC 7), sustain pedal (CC 64), all notes off (CC 123).'],
};
export default def;
def._test = { simulate, stateOf, cur, readSample, writeSample, readAll, readHead, readMemory, replaceSample, putBack, eraseBank, importWav, saveWav, idMsg, msg, IO };
