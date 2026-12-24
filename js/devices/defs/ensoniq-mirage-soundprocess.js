// Ensoniq Mirage running SoundProcess (Triton, 1986-88): another operating system on its own boot disk. It turns the Mirage into a
// synthesizer of 48 patches (two oscillator pairs, filter, envelopes), 32 programs of six key splits, 16 wavesamples and 56 waves,
// multitimbral over 16 channels. Read and run from the disk (tools/ensoniq/mirage, docs/devices/ensoniq-mirage.md).
// Its messages, as its own program takes them (the printed manual gives another header, 0F 7F, which this disk does not answer):
//   F0 00 00 23 01 cc [n] [data] F7     data: each byte as two, low half first
//   01 front panel, 02 computer control (needed before every other message; the display shows CC), 0F / 10 load / save sound bank 1-3,
//   11 run the disk function of [13]-[17], 12 calculate the wave of [18], 00 ss status (the answer to every command and write)
//   reads 03-0E, writes 43-4E (the answer to a read is the write message):
//   03 parameter 0-99, 04 patch 1-48 (70 bytes), 05 configuration [31]-[53], 06 program 1-32 ([00]-[11]), 07 wavesample loop 1-16
//   ([56]-[58]), 08 wave 17-72 ([19]-[30]), 09 wavesample data (4096 bytes for 1-8, 8192 for 9-16), 0A wave data (256 bytes),
//   0B tuning table, 0C envelope table, 0D default patch, 0E LFO table
// Everything is in RAM: it is lost at power off unless a sound bank is saved to the disk.
// What never goes out from here (never(), def.neverSend): 11 (it runs the disk function), [12] Set Patch to Default and [17] Make Data
// Disk (not even read: a read leaves the panel on that parameter, one ENTER from running it), the loop block 47 (the OS checks it
// against the limits of the wavesample chosen before: loops go as parameters, loopRoute). Load / Save bank go only from their buttons;
// wavesample and wave data (49, 4A) only from their pages, in their exact form, after the Mirage's own data is read (writeSample,
// writeWave). The disk functions are set up here ([13]-[16]) and started on the Mirage with PARAM, ENTER.
import { noteName } from '../../core/music.js';
import { splitSysex } from '../../core/midi/describe.js';

const HEAD = [0xf0, 0x00, 0x00, 0x23, 0x01];
const msg = (...b) => [...HEAD, ...b, 0xf7];
export const nibbles = (bytes) => Array.from(bytes).flatMap((v) => [v & 15, v >> 4]);
export const isSp = (raw) => !!raw && raw.length >= 7 && HEAD.every((v, i) => raw[i] === v);
const isWrite = (code, n) => (raw) => isSp(raw) && raw[5] === (0x40 | code) && (n === undefined || raw[6] === n);
const isStatus = (raw) => isSp(raw) && raw[5] === 0 && raw.length === 8;
/** The data of a write message. */
export const dataOf = (raw) => { const out = new Uint8Array((raw.length - 8) >> 1); for (let i = 0; i < out.length; i++) out[i] = (raw[7 + 2 * i] & 15) | ((raw[8 + 2 * i] & 15) << 4); return out; };
export const PARAM = 3, PATCH = 4, CONFIG = 5, PROGRAM = 6, LOOP = 7, WAVE = 8, SAMPLE_DATA = 9, WAVE_DATA = 0x0a, TUNING = 0x0b, ENV_TABLE = 0x0c, DEFAULT_PATCH = 0x0d, LFO_TABLE = 0x0e;
export const SIZE = { patch: 70, program: 12, setup: 23, wave: 12, loop: 4, disk: 4, waveData: 256 };
const PATCHES = 48, PROGRAMS = 32, FIRST_WAVE = 17, WAVES = 56, SAMPLES = 16;
/** Wavesamples 1-8 hold 16 pages of 256 samples, 9-16 hold 32. */
export const sampleSize = (n) => (n <= 8 ? 4096 : 8192);
const lastPage = (n) => (n <= 8 ? 15 : 31);
const isSampleNo = (n) => Number.isInteger(n) && n >= 1 && n <= SAMPLES, isWaveNo = (n) => Number.isInteger(n) && n >= FIRST_WAVE && n < FIRST_WAVE + WAVES;
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
const refuse = (text) => { throw new Error(text); };
/** Exactly `size` bytes, or an error: the only form a data message is made in. */
const whole = (data, size, what) => {
  if (!data || data.length !== size) refuse(`${what} is ${size} bytes: ${data?.length ?? 0} given.`);
  for (let i = 0; i < size; i++) if (!Number.isInteger(data[i]) || data[i] < 0 || data[i] > 255) refuse(`${what}: byte ${i} is not 0-255.`);
  return data;
};
const hidden = (p) => p === 12 || p === 17; // [12] Set Patch to Default, [17] Make Data Disk: never written, never read
// The numbers that select what the next values go to: the disk function's, the wave [18], the wavesample [55], the oscillator
// pair [60]. SoundProcess keeps such a number although it refuses it (status 05 / 06), and the loop, wave or oscillator values
// sent next then go into memory that is not theirs. Never sent outside these ranges.
const SELECTORS = { 13: [1, 3], 14: [1, 6], 16: [1, 72], 18: [17, 72], 55: [1, 16], 60: [1, 2] };
const selects = (p, v) => !SELECTORS[p] || (v >= SELECTORS[p][0] && v <= SELECTORS[p][1]);
// The one length of each message. A write that ends early makes SoundProcess wait for the rest: it hears nothing but Front
// panel until then.
const BLOCK = { [PATCH]: SIZE.patch, [CONFIG]: SIZE.setup, [PROGRAM]: SIZE.program, [WAVE]: SIZE.wave };
const LENGTH = { 1: 7, 2: 7, 0x12: 7, 0x0f: 8, 0x10: 8, 0x43: 10, 0x44: 8 + 2 * SIZE.patch, 0x45: 8 + 2 * SIZE.setup, 0x46: 8 + 2 * SIZE.program, 0x48: 8 + 2 * SIZE.wave, 0x4b: 536, 0x4c: 264, 0x4d: 132, 0x4e: 520 };
export const M = {
  panel: () => msg(1), computer: () => msg(2), calculate: () => msg(0x12),
  loadBank: (n) => (n >= 1 && n <= 3 ? msg(0x0f, n) : refuse('Sound banks are 1-3.')), saveBank: (n) => (n >= 1 && n <= 3 ? msg(0x10, n) : refuse('Sound banks are 1-3.')),
  read: (code, n = 0) => (code >= PARAM && code <= LFO_TABLE && !(code === PARAM && hidden(n)) ? msg(code, n) : refuse('Not a read of this editor.')),
  /** The blocks this editor writes: a patch, the configuration, a program, a wave's harmonics. */
  write: (code, n, data) => (BLOCK[code] ? msg(0x40 | code, n, ...nibbles(whole(data, BLOCK[code], 'The block'))) : refuse('Not a block this editor writes.')),
  param: (p, v) => (!(Number.isInteger(p) && p >= 0 && p <= 99 && !hidden(p)) ? refuse('Not a parameter this editor sets.') : !(Number.isInteger(v) && v >= 0 && v <= 255) ? refuse(`[${p}]: the value is not 0-255.`)
    : !selects(p, v) ? refuse(`[${p}] is ${SELECTORS[p][0]}-${SELECTORS[p][1]}: SoundProcess would keep ${v} and write the next values into other memory.`) : msg(0x43, p, ...nibbles([v]))),
  /** Wavesample n (1-16) whole: 4096 or 8192 bytes. Any other form is an error. */
  sampleData: (n, data) => (isSampleNo(n) ? msg(0x49, n, ...nibbles(whole(data, sampleSize(n), `Wavesample ${n}`))) : refuse('Wavesamples are 1-16.')),
  /** One page of wave n (17-72): 256 bytes. Any other form is an error. */
  waveData: (n, data) => (isWaveNo(n) ? msg(0x4a, n, ...nibbles(whole(data, SIZE.waveData, `Wave ${n}`))) : refuse('Waves are 17-72.')),
};
export const STATUS = ['OK', 'not in computer control', 'unknown command', 'number too high', 'number too low', 'value too high', 'value too low', 'buffer overflow', 'disk error', 'bank not found', 'unformatted disk',
  'no disk in the drive', 'disk is write protected', 'not a SoundProcess disk', 'the System Disk takes no load or save', '', 'this wave was loaded from a MASOS disk: nothing to calculate', 'source and destination do not match', 'a MASOS wave cannot go on a harmonic wave'];

/** Why a message never goes out from here, whatever asks for it (null: it is not on that list). */
export function never(raw) {
  if (!isSp(raw)) return null;
  const c = raw[5], n = raw[6];
  if (c === 0x11) return 'the disk function command (it can write the disk)';
  if (c === 0x47) return 'wavesample loop block(s): a loop goes as its parameters';
  if ((c === PARAM || c === 0x43) && hidden(n)) return 'message(s) for [12] Set Patch to Default or [17] Make Data Disk';
  const length = c >= PARAM && c <= LFO_TABLE ? 8 : LENGTH[c];
  if (length && (raw.length !== length || raw[raw.length - 1] !== 0xf7 || raw.slice(6, -1).some((v) => v > 127) || (length > 8 && raw.slice(7, -1).some((v) => v > 15)))) return 'message(s) of another length than SoundProcess takes';
  if (c === 0x43 && !selects(n, dataOf(raw)[0])) return 'number(s) SoundProcess does not have (it would keep one and write the next values into other memory)';
  if (c === 0x49 || c === 0x4a) { // only whole, for a number the Mirage has
    const size = c === 0x49 ? (isSampleNo(n) ? sampleSize(n) : 0) : isWaveNo(n) ? SIZE.waveData : 0;
    if (!size || raw.length !== 8 + 2 * size || raw[raw.length - 1] !== 0xf7 || raw.slice(7, -1).some((v) => v > 15)) return `${c === 0x49 ? 'wavesample' : 'wave'} data in another form than the Mirage takes`;
  }
  return null;
}
/** Messages that go only from their own page or button, where the question and the backup are (null: any other). */
export function ownPlace(raw) {
  if (!isSp(raw)) return null;
  const c = raw[5];
  return c === 0x49 ? 'wavesample data: open it on the Wavesamples page and send it from there' : c === 0x4a ? 'wave data: open it on the Wave data page and send it from there'
    : c === 0x0f || c === 0x10 ? 'sound bank load or save: use the buttons of the Setup page' : c === 0x43 && raw[6] >= 13 && raw[6] <= 16 ? 'disk function value(s): set them on the Disk page' : null;
}

// ------------------------------------------------------------------ parameters: the manual's names, its number beside them
const hx = (v) => `${v.toString(16).toUpperCase().padStart(2, '0')} (${v})`; // the display shows these in hexadecimal
const OFF_ON = [[0, 'Off'], [1, 'On']];
const AB = [[0, 'Off'], [1, 'Osc A'], [2, 'Osc B'], [3, 'Osc A and B']];
const ALGORITHMS = ['A and B continuous', 'A one-shot, B continuous', 'A and B one-shot', 'A one-shot, then B loops', 'A one-shot, then B one-shot', 'A one-shot, then B continuous', 'A re-trigger, B continuous',
  'A re-trigger, B one-shot', 'A and B re-trigger', 'A one-shot, then B re-trigger', 'A and B re-trigger in turn'];
const WAVEFORMS = Array.from({ length: 72 }, (_, i) => [i + 1, i < 16 ? `${i + 1} Wavesample ${i + 1}` : `${i + 1} Wave`]);
const ENV = ['Attack rate', 'Peak level', 'Decay rate', 'Sustain level', 'Release rate', 'Decay by key', 'Peak by velocity', 'Sustain by velocity'];
const P = (num, label, group, max, more = {}) => ({ num, key: `p${num}`, label: `[${String(num).padStart(2, '0')}] ${label}`, group, min: 0, max, size: 1, ...more });
const PAIR = [
  ...ENV.map((l, i) => P(61 + i, l, 'Volume envelope', 31)),
  P(69, 'Osc A octave', 'Oscillators', 7), P(70, 'Osc A fine', 'Oscillators', 255, { format: hx, help: '1/256 octave steps' }),
  P(71, 'Osc B octave', 'Oscillators', 7), P(72, 'Osc B fine', 'Oscillators', 255, { format: hx, help: '1/256 octave steps' }),
  P(73, 'Osc A waveform', 'Oscillators', 72, { min: 1, options: WAVEFORMS, help: 'Only a continuous oscillator plays waves 17-72: the others take 17 as wavesample 1' }),
  P(74, 'Osc B waveform', 'Oscillators', 72, { min: 1, options: WAVEFORMS, help: 'Only a continuous oscillator plays waves 17-72: the others take 17 as wavesample 1' }),
  P(75, 'Algorithm', 'Oscillators', 11, { min: 1, options: ALGORITHMS.map((t, i) => [i + 1, `${i + 1} ${t}`]) }),
  P(76, 'LFO frequency', 'LFO and levels', 63, { help: '0: random values' }), P(77, 'LFO depth', 'LFO and levels', 63, { help: '0: the mod wheel sets the depth' }),
  P(78, 'LFO switch', 'LFO and levels', 3, { options: AB }), P(79, 'Keyboard pitch tracking', 'LFO and levels', 3, { options: AB, help: 'Off: every key plays the tuned pitch' }),
  P(80, 'Volume A', 'LFO and levels', 63), P(81, 'Volume B', 'LFO and levels', 63), P(82, 'Keyboard volume tracking', 'LFO and levels', 63, { help: '31: none. Lower: high notes are softer' }),
  P(83, 'Re-trigger time', 'LFO and levels', 255, { format: hx, help: 'Steps of 10 ms' }), P(84, 'Repeat counter', 'LFO and levels', 63, { help: '0: repeats without end' }),
];
const COMMON = [
  P(85, 'Filter frequency', 'Filter', 99), P(86, 'Resonance', 'Filter', 63), P(87, 'Keyboard tracking', 'Filter', 63), P(88, 'Maximum frequency', 'Filter', 99),
  ...ENV.map((l, i) => P(89 + i, l, 'Filter envelope', 31)),
  P(97, 'Transpose', 'Patch', 60, { format: (v) => `${v} (${12 - v > 0 ? '+' : ''}${12 - v} semitones)`, help: '12: none. 0: an octave up. 60: four octaves down' }), P(98, 'Patch volume', 'Patch', 63),
];
export const PATCH_PARAMS = [
  ...[0, 1].flatMap((pair) => PAIR.map((p) => ({ ...p, key: `${p.key}_${pair + 1}`, offset: pair * 24 + p.num - 61, section: `pair${pair + 1}`, pair: pair + 1 }))),
  ...COMMON.map((p) => ({ ...p, offset: 48 + p.num - 85, section: 'common' })),
];
const PATCH_OPTS = Array.from({ length: PATCHES }, (_, i) => [i + 1, `Patch ${i + 1}`]);
export const PROGRAM_PARAMS = [0, 1, 2, 3, 4, 5].flatMap((s) => [
  P(2 * s, `Split ${s + 1} top key`, `Split ${s + 1}`, 127, { format: (v) => `${hx(v)} ${noteName(v)}`, help: 'The first split whose top key is at or above the note plays it. The keyboard is 24-60 (hex)' }),
  P(2 * s + 1, `Split ${s + 1} patch`, `Split ${s + 1}`, PATCHES, { min: 1, options: PATCH_OPTS }),
]).map((p) => ({ ...p, offset: p.num, section: 'all' }));
const PROGRAM_OPTS = [[0, 'Off'], ...Array.from({ length: PROGRAMS }, (_, i) => [i + 1, `Program ${i + 1}`])];
export const SETUP_PARAMS = [
  ...Array.from({ length: 16 }, (_, c) => P(31 + c, `Channel ${c + 1} program`, 'Multi mode', PROGRAMS, { options: PROGRAM_OPTS })),
  P(52, 'Multi mode', 'MIDI', 1, { options: OFF_ON, help: 'On: each channel plays its own program' }),
  P(48, 'Omni mode', 'MIDI', 1, { options: OFF_ON }), P(47, 'Poly channel', 'MIDI', 16, { min: 1, help: 'It also sends on this channel' }),
  P(53, 'Local mode', 'MIDI', 1, { options: OFF_ON, help: 'Off: its own keyboard plays nothing' }), P(50, 'MIDI overflow', 'MIDI', 1, { options: OFF_ON, help: 'On: notes above eight voices go to MIDI OUT only' }),
  P(49, 'Master tune', 'Tuning', 99, { help: '49: A 440. Steps of 1/20 semitone' }), P(51, 'Pitch bend', 'Tuning', 12, { unit: ' semitones' }),
].map((p) => ({ ...p, offset: p.num - 31, section: 'all', noRandom: true }));
export const WAVE_PARAMS = [
  P(20, 'Type / size', 'Wave', 4, { min: 1, options: [[1, '1 page, from the harmonics'], [2, '1 page, own data'], [3, '2 pages, own data'], [4, '4 pages, own data']], noRandom: true,
    help: 'Own data: sent from the Wave data page, or loaded from a Mirage sound disk. The Mirage takes 1 and 2 only from here. A wave of 2 or 4 pages cannot be changed from here' }),
  P(19, 'Amplitude', 'Wave', 63), ...Array.from({ length: 10 }, (_, i) => P(21 + i, `Harmonic ${i + 1} level`, 'Harmonics', 63)),
].map((p) => ({ ...p, offset: p.num - 19, section: 'all' }));
// the loop of a wavesample: [56], [57], [58], and [59] the sample value at the loop end (the Mirage only shows it)
const PAGE_OPTS = Array.from({ length: 256 }, (_, v) => [v, hx(v)]);
export const LOOP_PARAMS = [
  P(56, 'Loop start page', 'Loop', 31, { options: PAGE_OPTS.slice(0, 32), dynamic: (d) => ({ options: PAGE_OPTS.slice(0, Math.min(31, d[1]) + 1) }), help: 'A page is 256 samples. Up to the loop end page' }),
  P(57, 'Loop end page', 'Loop', 31, { options: PAGE_OPTS.slice(0, 32), dynamic: (d, ctx) => ({ options: PAGE_OPTS.slice(Math.min(d[0], 31), Math.max(d[0], lastPage(1 + slotOf(ctx, 'loop'))) + 1) }),
    help: 'From the loop start page. Wavesamples 1-8 have 16 pages (00-0F), 9-16 have 32 (00-1F)' }),
  P(58, 'Loop end fine', 'Loop', 255, { format: hx, help: 'The sample of the end page where the loop ends. FF on the last page: the whole wavesample' }),
  P(59, 'Loop end byte', 'Loop', 255, { format: hx, readOnly: true, help: 'The sample value at the loop end, as the Mirage shows it. 00 on page 00. 00 elsewhere: a stop in the sound; the Mirage then loses the 15 samples after it' }),
].map((p, i) => ({ ...p, offset: i, section: 'all', noRandom: true }));
// the disk function: what [13]-[16] hold before PARAM, ENTER on the Mirage loads it
const BANK_OPTS = [1, 2, 3].map((v) => [v, `Sound bank ${v}`]), HALF_OPTS = [1, 2, 3, 4, 5, 6].map((v) => [v, `${v} ${v & 1 ? 'Lower' : 'Upper'} sound ${(v + 1) >> 1}`]);
/** Where a load may go: a wave to a wave, a wavesample to one of its size (the OS loads nothing else); from a sound disk, anywhere. */
const diskTargets = (d) => (d[0] === 2 ? PATCH_OPTS : d[0] === 3 ? WAVEFORMS : d[2] <= 8 ? WAVEFORMS.slice(0, 8) : d[2] <= 16 ? WAVEFORMS.slice(8, 16) : WAVEFORMS.slice(16));
const intoList = (list, v) => (list.some(([x]) => x === v) ? v : list[0][0]);
export const DISK_PARAMS = [
  P(13, 'Type', 'Load from the disk', 3, { min: 1, options: [[1, '1 Wave or wavesample of a sound bank'], [2, '2 Patch of a sound bank'], [3, '3 Sample of a Mirage sound disk']],
    after: (d, v) => { d[1] = 1; d[2] = v === 3 ? 0 : 1; d[3] = 1; }, help: 'The Mirage starts the other three again when this changes' }),
  P(14, 'Bank', 'Load from the disk', 6, { min: 1, options: HALF_OPTS, dynamic: (d) => ({ options: d[0] === 3 ? HALF_OPTS : BANK_OPTS }) }),
  P(15, 'Source', 'Load from the disk', 255, { options: PAGE_OPTS, dynamic: (d) => (d[0] === 1 ? { options: WAVEFORMS } : d[0] === 2 ? { options: PATCH_OPTS } : { options: PAGE_OPTS, help: 'The first page of the sample in that sound: 00-FF' }),
    after: (d) => { d[3] = intoList(diskTargets(d), d[3]); } }),
  P(16, 'Destination', 'Load from the disk', 72, { min: 1, options: WAVEFORMS, dynamic: (d) => ({ options: diskTargets(d), help: d[0] === 3 ? 'A wave takes it only with Type / size 2-4 (Waves page). A wavesample gets a loop of its last page' : d[0] === 1 ? 'A wave goes to a wave, a wavesample to one of its size' : undefined }) }),
].map((p, i) => ({ ...p, offset: i, section: 'all', noRandom: true }));
// ------------------------------------------------------------------ data
const NAME_AT = 62, NAME_LEN = 8;
export const patchName = (d) => String.fromCharCode(...Array.from(d.slice(NAME_AT, NAME_AT + NAME_LEN), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export const setPatchName = (d, name) => { for (let i = 0; i < NAME_LEN; i++) d[NAME_AT + i] = (name.charCodeAt(i) || 32) & 0x7f; return d; };
const fill = (size, params, set = {}) => { const d = new Uint8Array(size); for (const p of params) d[p.offset] = set[p.num] ?? p.min; return d; };
export const initPatch = () => setPatchName(fill(SIZE.patch, PATCH_PARAMS, { 62: 31, 64: 31, 65: 8, 69: 3, 71: 3, 73: 17, 74: 17, 78: 3, 79: 3, 80: 63, 82: 31, 85: 99, 88: 99, 90: 31, 92: 31, 97: 12, 98: 63 }), 'INIT');
export const initProgram = () => fill(SIZE.program, PROGRAM_PARAMS, { 0: 127 });
export const initSetup = () => { const d = fill(SIZE.setup, SETUP_PARAMS, { 48: 1, 49: 49, 51: 2, 53: 1 }); for (let c = 0; c < 16; c++) d[c] = c + 1; return d; };
export const initWave = () => fill(SIZE.wave, WAVE_PARAMS, { 19: 63, 21: 63 });
export const initLoop = () => Uint8Array.of(0, 15, 255, 0x80);
export const initDisk = () => Uint8Array.of(1, 1, 1, 1);

// The slot a page works on, as far as it was read or stored from here. Keyed by the app's data: it makes ctx anew each time.
const on = new WeakMap();
const slotOf = (ctx, key) => on.get(ctx?.data ?? on)?.[key] ?? 0;
const note = (ctx, key, i) => { const k = ctx?.data; if (k) on.set(k, { ...on.get(k), [key]: i }); return i; };
/** Every message needs computer control first: the Mirage shows CC and takes no button but PLAY SEQ (which leaves it). */
const cc = (...msgs) => [M.computer(), ...msgs];
const read = (api, code, n) => { api.send([M.computer()]); return api.request(M.read(code, n), isWrite(code, n), dataOf); };

function slotted({ key, code, first, count, label, size, store = (n, d) => cc(M.write(code, n, d)) }) {
  return {
    fetch: (api) => read(api, code, first + slotOf(api.ctx, key)),
    sendParam: (_p, _v, d, ctx) => store(first + slotOf(ctx, key), d.slice(0, size)),
    toSyx: (d, ctx) => M.write(code, first + slotOf(ctx, key), d.slice(0, size)),
    fromSyx: (msgs) => { const m = msgs.find(isWrite(code)); return m ? dataOf(m) : null; },
    receive: (raw, _d, ctx) => (isWrite(code, first + slotOf(ctx, key))(raw) ? dataOf(raw) : null),
    slots: {
      label, banks: [[0, label]], count, slotLabel: (_b, i) => String(first + i), needs: ['sysex', 'reply'], storeNeeds: 'sysex', writable: () => true,
      fetch: (api, _b, i) => read(api, code, first + note(api.ctx, key, i)),
      store: (_b, i, ctx, d) => store(first + note(ctx, key, i), d.slice(0, size)),
    },
  };
}
const leave = { label: 'Front panel', title: 'Give the Mirage its buttons back (it leaves computer control)', run: (api) => api.send([M.panel()]) };
const LIVE = 'A change goes straight into this memory of the Mirage. It lasts until power off: save the sound bank to keep it.';

// ------------------------------------------------------------------ translators
const FAMILY = 'ensoniq-mirage-soundprocess';
const u = (v, max) => Math.round((v / max) * 1000) / 1000, back = (x, max) => Math.max(0, Math.min(max, Math.round((x ?? 0) * max)));
const waveId = (v) => (v <= 16 ? `sample:soundprocess-${v}` : `rom:SoundProcess wave ${v}`);
const envOf = (d, at) => ({ attack: u(d[at], 31), decay: u(d[at + 2], 31), sustain: u(d[at + 3], 31), release: u(d[at + 4], 31) });
export function patchToCommon(d) {
  return {
    model: 1, kind: 'patch', name: patchName(d),
    osc: [{ wave: waveId(d[12]), coarse: (d[8] - 3) * 12, fine: Math.round((d[9] / 256) * 1200) }, { wave: waveId(d[13]), coarse: (d[10] - 3) * 12, fine: Math.round((d[11] / 256) * 1200) }],
    mix: { balance: Math.round(((d[20] - d[19]) / 63) * 100) / 100 },
    pitch: { lfo1: u(d[16], 63) },
    filter: { type: 'lpf', cutoff: u(d[48], 99), resonance: u(d[49], 63), keyTrack: u(d[50], 63), env: envOf(d, 52) },
    amp: { level: u(d[61], 63), env: envOf(d, 0) },
    lfo: [{ wave: 'sine', rate: u(d[15], 63) }],
    extra: { family: FAMILY, model: 'patch', data: Array.from(d) },
  };
}
export function patchFromCommon(c) {
  const report = { mapped: [], approximated: [], dropped: [] };
  if (c?.extra?.family === FAMILY && c.extra.model === 'patch' && c.extra.data?.length === SIZE.patch) { report.mapped.push('the whole patch'); return { data: Uint8Array.from(c.extra.data), report }; }
  const d = setPatchName(initPatch(), String(c?.name ?? 'COMMON').toUpperCase());
  const env = (e, at) => { if (!e) return; d[at] = back(e.attack, 31); d[at + 1] = 31; d[at + 2] = back(e.decay, 31); d[at + 3] = back(e.sustain, 31); d[at + 4] = back(e.release, 31); };
  if (c?.filter) { d[48] = back(c.filter.cutoff ?? 1, 99); d[49] = back(c.filter.resonance, 63); d[50] = back(c.filter.keyTrack, 63); env(c.filter.env, 52); report.mapped.push('filter'); }
  if (c?.amp) { d[61] = back(c.amp.level ?? 1, 63); env(c.amp.env, 0); for (let i = 0; i < 8; i++) d[24 + i] = d[i]; report.mapped.push('volume envelope'); }
  if (c?.lfo?.[0]) { d[15] = Math.max(1, back(c.lfo[0].rate, 63)); d[16] = back(c.pitch?.lfo1, 63); report.approximated.push('LFO: sine to pitch only'); }
  report.approximated.push('oscillators: SoundProcess plays its own waves, so wave 17 is used');
  for (const k of ['effects', 'tone', 'velocity', 'controller']) if (c?.[k]) report.dropped.push(k);
  return { data: d, report };
}
/** Programs, waves: the same data for another Mirage with SoundProcess; nothing another instrument could use. */
const exact = (model, size) => ({
  toCommon: (d) => ({ model: 1, kind: model, extra: { family: FAMILY, model, data: Array.from(d) } }),
  fromCommon: (c) => (c?.extra?.family === FAMILY && c.extra.model === model && c.extra.data?.length === size ? { data: Uint8Array.from(c.extra.data), report: { mapped: [`the whole ${model}`], approximated: [], dropped: [] } }
    : { data: null, report: { mapped: [], approximated: [], dropped: [`a ${model} of SoundProcess only`] } }),
});

// ------------------------------------------------------------------ objects
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE.patch, init: initPatch, params: PATCH_PARAMS, cols: 3, needs: ['sysex', 'reply'],
  sections: [{ key: 'pair1', label: 'Oscillator pair 1' }, { key: 'pair2', label: 'Oscillator pair 2' }, { key: 'common', label: 'Filter and patch' }],
  name: patchName, setName: setPatchName,
  ...slotted({ key: 'patch', code: PATCH, first: 1, count: PATCHES, label: 'Patches', size: SIZE.patch }),
  note: `${LIVE} A program decides which keys play the patch. Reading a patch also selects it on the Mirage ([54]).`,
  actions: [{ label: 'Init', title: 'A plain patch to start from (sent when you change something)', run: (api) => api.setData(initPatch()) }, leave],
  generator: { discrete: ['p73_1', 'p74_1', 'p75_1', 'p73_2', 'p74_2', 'p75_2'] },
  toCommon: patchToCommon, fromCommon: patchFromCommon,
};
patch.nameField = { length: NAME_LEN, get: patchName, set: setPatchName, chars: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''), send: (d, ctx) => patch.sendParam(null, 0, d, ctx), help: 'Up to 8 characters. Only the editor shows it: the Mirage has two digits' };
patch.slots.name = patchName;
patch.slots.recall = (_b, i, ctx) => cc(M.param(54, note(ctx, 'patch', i) + 1));

const program = {
  key: 'program', page: 'Program', icon: '▤', label: 'Program', size: SIZE.program, init: initProgram, params: PROGRAM_PARAMS, cols: 3, needs: ['sysex', 'reply'], name: () => '', generator: false,
  ...slotted({ key: 'program', code: PROGRAM, first: 1, count: PROGRAMS, label: 'Programs', size: SIZE.program }),
  note: `Six splits of the keyboard, each with a patch. ${LIVE} The Mirage plays the program last read or stored. With [52] Multi mode on, Recall sets the program of the page's channel.`,
  actions: [leave],
  ...exact('program', SIZE.program),
};
program.slots.recall = (_b, i, ctx) => [[0xc0 | ((ctx?.channel ?? 0) & 15), note(ctx, 'program', i)]]; // program change 0-31: the display shows 01-32

const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Configuration', size: SIZE.setup, init: initSetup, params: SETUP_PARAMS, cols: 2, autoLoad: true, needs: ['sysex', 'reply'], name: () => '', generator: false,
  fetch: (api) => read(api, CONFIG, 0),
  sendParam: (p, _v, d) => cc(M.param(p.num, d[p.offset])),
  sendAll: { label: 'Send all', title: 'Send the whole configuration: it replaces the configuration of the sound bank in memory', memory: true, build: (d) => cc(M.write(CONFIG, 0, d.slice(0, SIZE.setup))) },
  toSyx: (d) => M.write(CONFIG, 0, d.slice(0, SIZE.setup)), fromSyx: (msgs) => { const m = msgs.find(isWrite(CONFIG)); return m ? dataOf(m) : null; },
  receive: (raw) => (isWrite(CONFIG)(raw) ? dataOf(raw) : null),
  note: 'The settings of the sound bank in memory. They last until power off: save the sound bank to keep them.',
  actions: [
    ...[1, 2, 3].map((n) => ({ label: `Load bank ${n}`, title: `Load sound bank ${n} from the disk in the drive: it replaces every patch, program, wave and wavesample in memory`, run: async (api) => { if (await api.confirm(`Load sound bank ${n} from the disk? It replaces everything in the Mirage's memory.`)) api.send(cc(M.loadBank(n))); } })),
    ...[1, 2, 3].map((n) => ({ label: `Save bank ${n}`, title: `Save the memory as sound bank ${n} on the disk in the drive`, run: async (api) => { if (await api.confirm(`Save the memory as sound bank ${n}? It replaces that bank on the disk in the drive.`)) api.send(cc(M.saveBank(n))); } })),
    leave,
  ],
};

const wave = {
  key: 'wave', page: 'Waves', icon: '∿', label: 'Wave', size: SIZE.wave, init: initWave, params: WAVE_PARAMS, cols: 2, needs: ['sysex', 'reply'], name: () => '', generator: { discrete: [] },
  // after the block, [18] chooses the wave again (its single parameters then read the new block) and Calculate makes it from the harmonics;
  // Calculate is refused for a wave loaded from a MASOS disk
  ...slotted({ key: 'wave', code: WAVE, first: FIRST_WAVE, count: WAVES, label: 'Waves', size: SIZE.wave, store: (n, d) => (d[1] > 2 ? [] : cc(M.write(WAVE, n, d), ...(d[1] === 1 ? [M.param(18, n), M.calculate()] : []))) }),
  note: `One cycle, made from ten harmonics. A change is calculated at once. ${LIVE} Type 1 on a wave with its own data replaces that data by the harmonics.`,
  actions: [leave],
  ...exact('wave', SIZE.wave),
};

// ------------------------------------------------------------------ wavesample loops
// The OS checks [56] and [57] against limits it works out only when [55] is written (or one of [56]-[59] is read): [56] up to the
// end page of then, [57] from the start page of then. So [55] goes before each value, and the order below is inside the limits for
// every loop: start 0, the end, the start, the fine end. (The block 47 chooses the wavesample without new limits: never sent.)
export const loopOk = (n, d) => isSampleNo(n) && d[0] <= d[1] && d[1] <= lastPage(n) && d[2] <= 255;
export const loopRoute = (n, d) => [M.param(55, n), M.param(56, 0), M.param(55, n), M.param(57, d[1]), M.param(55, n), M.param(56, d[0]), M.param(58, d[2])];
/** The loops in messages: the block the Mirage sends (47 n), or the parameters above ([55] n, then [56]-[58]). [{n, data}] */
export function loopsOf(msgs) {
  const out = []; let cur = null;
  const end = () => { if (cur && [56, 57, 58].every((p) => cur.v[p] !== undefined)) out.push({ n: cur.n, data: Uint8Array.of(cur.v[56], cur.v[57], cur.v[58], 0x80) }); cur = null; };
  for (const m of msgs) {
    if (isWrite(LOOP)(m) && m.length === 14) { end(); const d = dataOf(m); out.push({ n: m[6], data: Uint8Array.of(d[0], d[1], d[2], 0x80) }); continue; }
    if (!isWrite(PARAM)(m) || m.length !== 10) { if (!(isSp(m) && m[5] === 2)) end(); continue; }
    const p = m[6], v = dataOf(m)[0];
    if (p === 55) { if (cur?.n !== v) { end(); cur = { n: v, v: {} }; } } else if (p >= 56 && p <= 58 && cur) cur.v[p] = v; else end();
  }
  end();
  return out;
}
const loopFetch = async (api, n) => {
  api.send(cc(M.param(55, n)));
  const d = await api.request(M.read(LOOP, n), isWrite(LOOP, n), dataOf), e = await api.request(M.read(PARAM, 59), isWrite(PARAM, 59), dataOf);
  return Uint8Array.of(d[0], d[1], d[2], e[0]);
};
/** The whole loop, then [59] is asked for: the answer comes into the page (receive). Nothing when the loop does not fit the wavesample. */
const loopStore = (n, d) => (loopOk(n, d) ? cc(...loopRoute(n, d), M.read(PARAM, 59)) : []);
const loop = {
  key: 'loop', page: 'Loops', icon: '◇', label: 'Wavesample loop', size: SIZE.loop, init: initLoop, params: LOOP_PARAMS, cols: 2, needs: ['sysex', 'reply'], name: () => '', generator: false, mainlib: false,
  fetch: (api) => loopFetch(api, 1 + slotOf(api.ctx, 'loop')),
  // one control: [55] first (it also makes the limits anew), the value, and for a new end the byte there
  sendParam: (p, _v, d, ctx) => (p.num === 59 ? [] : cc(M.param(55, 1 + slotOf(ctx, 'loop')), M.param(p.num, d[p.offset]), ...(p.num === 56 ? [] : [M.read(PARAM, 59)]))),
  toSyx: (d, ctx) => cc(...loopRoute(1 + slotOf(ctx, 'loop'), d)),
  fromSyx: (msgs) => loopsOf(msgs)[0]?.data ?? null,
  receive: (raw, d, ctx) => {
    if (isWrite(PARAM, 59)(raw) && raw.length === 10) return Uint8Array.of(d[0], d[1], d[2], dataOf(raw)[0]);
    if (isWrite(LOOP, 1 + slotOf(ctx, 'loop'))(raw) && raw.length === 14) { const x = dataOf(raw); return Uint8Array.of(x[0], x[1], x[2], d[3]); }
    return null;
  },
  slots: {
    label: 'Wavesamples', banks: [[0, 'Wavesamples']], count: SAMPLES, slotLabel: (_b, i) => `${i + 1} (${sampleSize(i + 1)} samples)`, needs: ['sysex', 'reply'], storeNeeds: 'sysex', writable: () => true,
    fetch: (api, _b, i) => loopFetch(api, 1 + note(api.ctx, 'loop', i)),
    store: (_b, i, ctx, d) => loopStore(1 + note(ctx, 'loop', i), d),
  },
  note: `Algorithm 4 repeats the part from loop start to loop end. With the loop end below the last sample, the other algorithms stop there. ${LIVE} Nothing is sent for an end page beyond the wavesample.`,
  actions: [leave],
};

// ------------------------------------------------------------------ the disk functions
// The Mirage loads a single patch, wave or wavesample from a disk when ENTER is pressed with one of [13]-[16] chosen. The command that
// does the same by MIDI (11) is never sent: here the four values are set and the panel given back; PARAM, ENTER on the Mirage starts
// it (PARAM brings back the parameter set last, [16]). It reads the disk and writes memory only.
const disk = {
  key: 'disk', page: 'Disk', icon: '⇪', label: 'Disk function', size: SIZE.disk, init: initDisk, params: DISK_PARAMS, cols: 2, needs: 'sysex', name: () => '', generator: false, mainlib: false, notLive: true,
  note: 'Loads one patch, wave or wavesample from the disk in the drive into the memory of the Mirage. Set the four values, press "Set on the Mirage", then press PARAM and ENTER on the Mirage: it loads. Nothing is written to the disk. After the load, read the pages again with Get from device.',
  actions: [{
    label: 'Set on the Mirage', title: 'Sends the four values and gives the Mirage its buttons back. Then press PARAM, ENTER on the Mirage',
    run: (api) => {
      const d = api.data, lim = DISK_LIMITS[d[0]], to = lim ? intoList(diskTargets(d), d[3]) : 0;
      // only values the OS takes for this type: it keeps one it refuses
      if (!lim || [[14, d[1]], [15, d[2]], [16, to]].some(([p, v]) => !(v >= lim[p][0] && v <= lim[p][1]))) { api.toast?.('These values do not go together. Choose the type again.', 'warn', 6000); return; }
      api.send(cc(M.param(13, d[0]), M.param(14, d[1]), M.param(15, d[2]), M.param(16, to), M.panel())); api.toast?.('Now press PARAM, then ENTER on the Mirage.', 'info', 8000);
    },
  }, leave],
};

// ------------------------------------------------------------------ wavesample and wave data
// The pages' own transfers: each message waits for the Mirage's answer. A write reads the Mirage's own data first and hands it to
// `keep` (the backup); when that read or the backup fails nothing is written. After the write the data is read back and compared.
const wireMs = (bytes) => Math.ceil(bytes / 3.125); // on a MIDI cable
const ask = (g, bytes, match, timeout = 3000) => g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout: timeout + wireMs(bytes.length) }).then((r) => r.raw ?? r);
/** A command or a write: the status the Mirage answers. Nothing on the never-send list passes. */
async function order(g, bytes, timeout = 3000) {
  const why = never(bytes); if (why) refuse(`Not sent: ${why}.`);
  return (await ask(g, bytes, isStatus, timeout))[6];
}
const must = (status, what) => { if (status !== 0) refuse(`${what}: the Mirage answers "${STATUS[status] || `status ${status}`}".`); };
async function readData(g, code, n, size, what) {
  must(await order(g, M.computer()), 'Computer control');
  const raw = await ask(g, M.read(code, n), (r) => isWrite(code, n)(r) || isStatus(r), 6000 + 2 * wireMs(8 + 2 * size)); // a Mirage playing notes sends at two thirds of the speed
  if (isStatus(raw)) must(raw[6] || -1, what);
  const data = dataOf(raw);
  if (data.length !== size) refuse(`${what}: ${data.length} bytes came, not ${size}.`);
  return { data, raw };
}
/** The loop of wavesample n as the Mirage holds it: [start page, end page, end fine]. */
export async function readLoop(g, n) {
  must(await order(g, M.computer()), 'Computer control');
  const raw = await ask(g, M.read(LOOP, n), (r) => isWrite(LOOP, n)(r) || isStatus(r));
  if (isStatus(raw)) must(raw[6] || -1, `Wavesample ${n} loop`);
  return dataOf(raw);
}
export const readSample = async (g, n) => (isSampleNo(n) ? (await readData(g, SAMPLE_DATA, n, sampleSize(n), `Wavesample ${n}`)).data : refuse('Wavesamples are 1-16.'));
export const readWave = async (g, n) => (isWaveNo(n) ? (await readData(g, WAVE_DATA, n, SIZE.waveData, `Wave ${n}`)).data : refuse('Waves are 17-72.'));
/** Writes wavesample n (bytes: exactly its size). keep({data, raw}): the Mirage's data from before. Returns that data. */
export async function writeSample(g, n, bytes, keep = null) {
  const out = M.sampleData(n, bytes); // any other form ends here
  const before = await readData(g, SAMPLE_DATA, n, sampleSize(n), `Wavesample ${n}`);
  await keep?.(before);
  must(await order(g, M.computer()), 'Computer control');
  let status;
  try { status = await order(g, out, 4000); } catch (err) { refuse(`Wavesample ${n}: no answer after the data. It may be written in part: send again, or put the backup back. (${err.message})`); }
  must(status, `Wavesample ${n}`);
  if (!same(await readSample(g, n), bytes)) refuse(`Wavesample ${n} reads back different from what was sent. Send again, or put the backup back.`);
  return before.data;
}
/** After a write that SoundProcess refused with 07 (its buffer was full): the OS still works on what it has, and takes the bytes
 *  of the next message for the rest of that write. Front panel is the one message it hears as itself: its answer comes when
 *  that work has ended; computer control again after it. ask(message) -> the status. */
async function fresh(ask) {
  must(await ask(M.panel()), 'Front panel');
  must(await ask(M.computer()), 'Computer control');
}
/** Writes one page of wave n (256 bytes). The wave then has Type / size 2 (own data) when it was 1: Calculate leaves it alone. */
export async function writeWave(g, n, bytes, keep = null) {
  const out = M.waveData(n, bytes);
  const before = await readData(g, WAVE_DATA, n, SIZE.waveData, `Wave ${n}`);
  await keep?.(before);
  must(await order(g, M.computer()), 'Computer control');
  let status = 7;
  for (let k = 0; k < 4 && status === 7; k++) {
    // a wave message that lost bytes on the way leaves the Mirage waiting for the rest: Front panel ends that
    try { status = await order(g, out); } catch (err) { g.client.send(Uint8Array.from(M.panel())).catch(() => {}); refuse(`Wave ${n}: no answer after the data. Send again. (${err.message})`); }
    // refused with 07: only a part is written, and the next message would be taken for the rest. Front panel ends that too
    if (status === 7) await fresh((x) => order(g, x));
  }
  if (status === 7) refuse(`Wave ${n}: the Mirage had no time to take it whole, four times. Stop the notes and send again.`);
  must(status, `Wave ${n}`);
  if (!same(await readWave(g, n), bytes)) refuse(`Wave ${n} reads back different from what was sent. Send again.`);
  must(await order(g, M.param(18, n)), `Wave ${n}`);
  const type = dataOf(await ask(g, M.read(PARAM, 20), isWrite(PARAM, 20)))[0];
  if (type === 1) must(await order(g, M.param(20, 2)), `Wave ${n} type`);
  return { before: before.data, type: type === 1 ? 2 : type };
}
/** What the data pages remember of a device: the Mirage's own data from before a write (backup), what was written last (sent). */
export const dataMemory = (g) => (g.spData ??= { backup: new Map(), sent: new Map() });
/** keep() for the pages: the data goes into the Branch Library as the Mirage sent it, unless it is what was written from here last. */
export const keeper = (g, kind, n) => async ({ data, raw }) => {
  const mem = dataMemory(g), key = `${kind}${n}`;
  if (same(mem.sent.get(key), data)) return;
  if (!g.demo && g.host?.library?.put) {
    await g.host.library.put({ device: g.entry.id, name: `${kind === 'sample' ? 'Wavesample' : 'Wave'} ${n} before a send`, bytes: Uint8Array.from(raw), kind: 'sysex',
      notes: `Read from the Mirage before the editor wrote there (${new Date().toLocaleString()}). To put it back: export it, then open the file on the ${kind === 'sample' ? 'Wavesamples' : 'Wave data'} page.` });
  }
  mem.backup.set(key, data);
};
/** The rate a wavesample plays at on C4 with the oscillator's octave at `octave` (3: the patch's start value): a wave's cycle is then C4. */
export const sampleRate = (n, octave = 3) => Math.round(261.6256 * (sampleSize(n) === 4096 ? 16 : 8) * 2 ** (octave - 3));
export const bytesToSound = (bytes, rate) => ({ rate, bits: 8, float: false, channels: [Float32Array.from(bytes, (b) => (b - 128) / 128)], frames: bytes.length });
const toByte = (x) => Math.max(1, Math.min(255, 128 + Math.round(x * 128))); // 00 stops an oscillator: never made from a sound
/**
 * A sound ({rate, channels}) as the bytes of wavesample n: one channel, at the rate of `octave`, cut or filled to its size.
 * fill 0: 00 after the end (the Mirage stops there); 0x80: silence. resample: core/sample/edit.js. {bytes, rate, notes}
 */
export async function soundToSample(sound, n, { octave = 3, fill = 0 } = {}, resample = null) {
  const size = sampleSize(n), rate = sampleRate(n, octave), notes = [];
  let x = sound.channels[0];
  if (sound.channels.length > 1) { x = new Float32Array(x.length); for (const c of sound.channels) for (let i = 0; i < x.length; i++) x[i] += c[i] / sound.channels.length; notes.push('made mono'); }
  if (sound.rate !== rate) {
    if (!resample) refuse(`The sound is at ${sound.rate} Hz, the wavesample at ${rate} Hz.`);
    x = (await resample([x], sound.rate, rate))[0]; notes.push(`resampled from ${sound.rate} Hz to ${rate} Hz`);
  }
  const bytes = new Uint8Array(size).fill(fill ? 0x80 : 0), len = Math.min(size, x.length);
  let clipped = 0;
  for (let i = 0; i < len; i++) { if (Math.abs(x[i]) > 1) clipped++; bytes[i] = toByte(x[i]); }
  if (clipped) notes.push(`${clipped} samples over full scale clipped`);
  if (x.length > size) notes.push(`cut to ${size} samples (${(size / rate).toFixed(2)} s of ${(x.length / rate).toFixed(2)} s)`);
  else if (x.length < size) notes.push(`${size - x.length} samples after the end ${fill ? 'are silence' : 'are 00: the Mirage stops there'}`);
  return { bytes, rate, notes };
}
/** The wavesample data in messages (49 n, whole): [{n, data}] */
export const samplesOf = (msgs) => msgs.filter((m) => isWrite(SAMPLE_DATA)(m) && !never(m)).map((m) => ({ n: m[6], data: dataOf(m) }));
export const wavesOf = (msgs) => msgs.filter((m) => isWrite(WAVE_DATA)(m) && !never(m)).map((m) => ({ n: m[6], data: dataOf(m) }));

// the shared wavetable tools for the 56 waves (core/wavetable/hook.js): a table of one frame is one page of a wave
const frameBytes = (frame) => Uint8Array.from(frame, toByte);
const waveTable = (bytes, name) => ({ name, frameLength: SIZE.waveData, frames: [Float32Array.from(bytes, (b) => (b - 128) / 128)] });
const wavetables = {
  page: 'Wave data', frameLength: SIZE.waveData, frames: 1, depth: 8, float: false, rate: null, names: null, needs: ['sysex', 'reply'],
  note: 'Waves 17-72: one cycle of 256 samples, 8 bits. Send reads the Mirage\'s own wave first and keeps it in the Branch Library.',
  help: 'A wave sent from here gets Type / size 2 (own data) on the Waves page: its harmonics no longer replace it. A wave of 2 or 4 pages is this wave and the next ones: send each page. Send with no notes playing: a Mirage that plays has no time to take a wave whole. The editor tries four times, then says so. In memory until power off: save the sound bank to keep it.',
  slots: Array.from({ length: WAVES }, (_, k) => ({ id: FIRST_WAVE + k, label: `Wave ${FIRST_WAVE + k}` })),
  toDevice: (table) => frameBytes(table.frames[0]),
  fromDevice: (bytes) => waveTable(bytes, 'Wave'),
  read: async (g, slot = FIRST_WAVE) => waveTable(await readWave(g, slot), `Wave ${slot}`),
  async send(g, table, slot = FIRST_WAVE) {
    const bytes = frameBytes(table.frames[0]);
    const { type } = await writeWave(g, slot, bytes, keeper(g, 'wave', slot));
    dataMemory(g).sent.set(`wave${slot}`, bytes);
    // the Waves page, when it shows this wave: its type as the Mirage has it now
    const d = g.objectData?.wave;
    if (d && FIRST_WAVE + slotOf(g.ctx, 'wave') === slot && d[1] !== type) { const c = Uint8Array.from(d); c[1] = type; g.setObjectData('wave', c); }
  },
  files: [{
    ext: '.syx', label: 'SoundProcess wave data (SysEx)',
    read(buf) { const ws = wavesOf(splitSysex(new Uint8Array(buf))); if (!ws.length) refuse('No SoundProcess wave data in this file.'); return ws.map((w) => waveTable(w.data, `Wave ${w.n}`)); },
    write: (table, { slot = FIRST_WAVE } = {}) => Uint8Array.from(M.waveData(slot, frameBytes(table.frames[0]))),
  }],
};

// ------------------------------------------------------------------ demo mode
const RANGE = (() => { const r = Array.from({ length: 100 }, () => null); for (const p of [...PAIR, ...COMMON, ...PROGRAM_PARAMS, ...SETUP_PARAMS, ...WAVE_PARAMS]) r[p.num] = [p.min, p.max];
  Object.assign(r, { 12: [0, 1], 13: [1, 3], 14: [1, 3], 15: [0, 255], 16: [1, 72], 17: [0, 1], 18: [17, 72], 20: [1, 2], 54: [1, 48], 55: [1, 16], 56: [0, 31], 57: [0, 31], 58: [0, 255], 59: [255, 0], 60: [1, 2], 99: [255, 0] }); return r; })();
const BLOCKS = { [PATCH]: ['patches', 1, PATCHES, 'patch'], [PROGRAM]: ['programs', 1, PROGRAMS, 'program'], [WAVE]: ['waves', FIRST_WAVE, WAVES, 'wave'] };
const NUMS = { [PATCH]: [...PAIR, ...PAIR, ...COMMON].map((p) => p.num), [PROGRAM]: PROGRAM_PARAMS.map((p) => p.num), [WAVE]: Array.from({ length: 12 }, (_, i) => 19 + i), [CONFIG]: Array.from({ length: 23 }, (_, i) => 31 + i) };
const DISK_LIMITS = { 1: { 14: [1, 3], 15: [1, 72], 16: [1, 72] }, 2: { 14: [1, 3], 15: [1, 48], 16: [1, 48] }, 3: { 14: [1, 6], 15: [0, 255], 16: [1, 72] } };
// the demo unit's own sounds (nothing of the System Disk): a tone that dies away in each wavesample, a sine in each wave
const demoSample = (n) => Uint8Array.from({ length: sampleSize(n) }, (_, k) => 128 + Math.round(110 * Math.exp((-4 * k) / sampleSize(n)) * Math.sin((2 * Math.PI * k * (n + 3)) / 256)));
const harmonicWave = (w) => {
  const x = Array.from({ length: 256 }, (_, k) => { let s = 0; for (let i = 0; i < 10; i++) s += (w[2 + i] / 63) * Math.sin((2 * Math.PI * (i + 1) * k) / 256); return s; }), peak = Math.max(1e-9, ...x.map(Math.abs));
  return Uint8Array.from(x, (v) => toByte(((v / peak) * (w[0] / 63) * 127) / 128));
};
/** A Mirage with SoundProcess: its messages as its own program answers them (checked against it: tools/ensoniq/mirage/check_soundprocess.mjs).
 *  The tables and the disk are not in it; a wave calculated from harmonics is this file's own sum, not the OS's. Messages of the
 *  never-send list are only counted (state.never): nothing of this editor sends them. */
export function simulate() {
  const many = (n, f) => Array.from({ length: n }, f);
  const st = { cc: false, setup: initSetup(), patches: many(PATCHES, (_, i) => setPatchName(initPatch(), `PATCH ${i + 1}`)), programs: many(PROGRAMS, initProgram), waves: many(WAVES, initWave),
    program: 0, patch: 0, pair: 0, wave: 0, sample: 0, disk: [0, 1, 1, 1, 1, 0],
    loops: many(SAMPLES, (_, i) => [0, lastPage(i + 1), 255]), samples: many(SAMPLES, (_, i) => demoSample(i + 1)), waveData: many(WAVES, () => harmonicWave(initWave())),
    limits: { 14: [1, 3], 15: [0, 255], 16: [1, 72], 56: [0, 31], 57: [0, 31] }, // the limits the OS holds now: by [13], and by the wavesample of the last [55]
    stuck: false, never: 0 };
  const status = (s) => [msg(0, s)];
  const reply = (code, n, data) => [msg(0x40 | code, n, ...nibbles(data))];
  const cell = (p) => { // where parameter p lives now: [array, index]
    if (p <= 11) return [st.programs[st.program], p]; if (p >= 12 && p <= 17) return [st.disk, p - 12]; if (p >= 19 && p <= 30) return [st.waves[st.wave], p - 19]; if (p >= 31 && p <= 53) return [st.setup, p - 31];
    if (p >= 56 && p <= 58) return [st.loops[st.sample], p - 56];
    if (p >= 61 && p <= 84) return [st.patches[st.patch], st.pair * 24 + p - 61]; if (p >= 85 && p <= 98) return [st.patches[st.patch], 48 + p - 85];
    return null;
  };
  const SELECT = { 18: ['wave', FIRST_WAVE], 54: ['patch', 1], 55: ['sample', 1], 60: ['pair', 1] };
  /** The loop limits for the wavesample chosen: made when [55] is written or one of [56]-[59] is read. */
  const relimit = () => { const [start, end] = st.loops[st.sample]; st.limits[56] = [0, end]; st.limits[57] = [start, lastPage(st.sample + 1)]; };
  // [59]: the sample at the loop end; 0 for an end on page 0 (the OS sets no loop markers then)
  const endByte = () => { const [, end, fine] = st.loops[st.sample]; return end ? st.samples[st.sample][end * 256 + fine] : 0; };
  /** The OS puts its loop markers (00) on the 15 samples after the loop end and keeps those samples aside. With a 00 at the loop end
   *  itself it later takes the markers for not set and never puts the samples back: they are lost. */
  const mark = (i) => { const [, end, fine] = st.loops[i], d = st.samples[i], at = end * 256 + fine; if (end && d[at] === 0) d.fill(0, at + 1, Math.min(d.length, at + 16)); };
  /** A block is taken value by value: the ones before a value outside its range stay written. The status. */
  const put = (code, d, to) => {
    const nums = NUMS[code];
    for (let i = 0; i < nums.length; i++) {
      if (code === PATCH) st.pair = i < 24 ? 0 : 1; // [60] follows the block: it stays on the pair of a refused value
      const [lo, hi] = RANGE[nums[i]]; if (i >= d.length || d[i] > hi) return 5; if (d[i] < lo) return 6; to[i] = d[i];
    }
    for (let i = nums.length; i < to.length && i < d.length; i++) to[i] = d[i]; // the patch name
    return 0;
  };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { // multi mode: the program of that channel; else the program played, on its channel or with omni on
        const c = b[0] & 15, n = b[1] & 31;
        if (st.setup[21]) st.setup[c] = n + 1; else if (st.setup[17] || c === st.setup[16] - 1) st.program = n;
        return [];
      }
      if (!isSp(b) || b[5] === 0) return [];
      const cmd = b[5], n = b[6];
      if (cmd === 0x11 || cmd === 0x47 || ((cmd === PARAM || cmd === 0x43) && hidden(n))) { st.never++; return status(2); }
      if (st.stuck) { if (cmd !== 1) return []; st.stuck = false; } // after wave data that ended early only Front panel is heard
      if (cmd === 1) { st.cc = false; return status(0); }
      if (cmd === 2) { st.cc = true; return status(0); }
      if (!st.cc) return status(1);
      if (cmd === 0x12) { const w = st.waves[st.wave]; if (w[1] !== 1) return status(16); st.waveData[st.wave] = harmonicWave(w); return status(0); }
      if (cmd === 0x0f || cmd === 0x10) return status(n >= 1 && n <= 3 ? 0 : 3); // no disk in the demo unit: nothing moves
      const code = cmd & 0x3f, writing = !!(cmd & 0x40), data = writing ? dataOf(b) : null;
      if (code === PARAM && n <= 99) {
        if (!writing) {
          if (n >= 56 && n <= 59) relimit();
          return reply(PARAM, n, [SELECT[n] ? st[SELECT[n][0]] + SELECT[n][1] : n === 59 ? endByte() : n === 99 ? 19 : cell(n)[0][cell(n)[1]]]);
        }
        const v = data[0], r = st.limits[n] ?? RANGE[n];
        if (v > r[1] || v < r[0]) { if (n >= 14 && n <= 16) { const [a, i] = cell(n); a[i] = v; } return status(v > r[1] ? 5 : 6); } // the disk function's cells keep a refused value
        if (SELECT[n]) st[SELECT[n][0]] = v - SELECT[n][1]; else { const [a, i] = cell(n); a[i] = v; }
        if (n === 55) relimit();
        if (n >= 56 && n <= 58) mark(st.sample);
        if (n === 13) { st.disk[2] = 1; st.disk[3] = v === 3 ? 0 : 1; st.disk[4] = 1; Object.assign(st.limits, DISK_LIMITS[v]); } // the type starts the other three again
        return status(0);
      }
      if (code === CONFIG) return writing ? status(put(CONFIG, data, st.setup)) : reply(CONFIG, 0, st.setup);
      if (code === LOOP || code === SAMPLE_DATA) {
        if (n < 1) return status(4); if (n > SAMPLES) return status(3);
        if (code === LOOP) { st.sample = n - 1; relimit(); return reply(LOOP, n, st.loops[n - 1]); }
        if (!writing) { st.sample = n - 1; return reply(SAMPLE_DATA, n, st.samples[n - 1]); } // the read sets [55] too, not its limits
        // the data goes straight into memory as it comes; the status only after the last byte of a whole wavesample
        const size = sampleSize(n); st.samples[n - 1].set(data.subarray(0, Math.min(size, data.length)));
        if (b.length < 8 + 2 * size) return [];
        st.sample = n - 1; mark(n - 1); return status(0);
      }
      if (code === WAVE_DATA) {
        if (n < FIRST_WAVE) return status(4); if (n >= FIRST_WAVE + WAVES) return status(3);
        if (!writing) return reply(WAVE_DATA, n, st.waveData[n - FIRST_WAVE]);
        st.waveData[n - FIRST_WAVE].set(data.subarray(0, Math.min(SIZE.waveData, data.length)));
        if (b.length < 8 + 2 * SIZE.waveData) { st.stuck = true; return []; }
        return status(0);
      }
      const blk = BLOCKS[code]; if (!blk || cmd > 0x4e) return status(2);
      const [name, first, count, key] = blk;
      if (n < first) return status(4); if (n >= first + count) return status(3);
      st[key] = n - first; if (code === PATCH) st.pair = 1; // the block chooses it: [54] / [18]; a patch leaves [60] on the second pair
      if (!writing) return reply(code, n, st[name][n - first]);
      return status(put(code, data, st[name][n - first]));
    },
  };
}

// ------------------------------------------------------------------ the definition
const WORDS = { 1: 'front panel', 2: 'computer control', 0x0f: 'load sound bank', 0x10: 'save sound bank', 0x11: 'run disk function', 0x12: 'calculate wave', [PARAM]: 'parameter', [PATCH]: 'patch', [CONFIG]: 'configuration', [PROGRAM]: 'program',
  [LOOP]: 'wavesample loop', [WAVE]: 'wave harmonics', [SAMPLE_DATA]: 'wavesample data', [WAVE_DATA]: 'wave data', [TUNING]: 'tuning table', [ENV_TABLE]: 'envelope table', [DEFAULT_PATCH]: 'default patch', [LFO_TABLE]: 'LFO table' };
const step = (label, entry, code, n, seconds = 0.2, more = {}) => ({ label, entry, bytes: () => cc(M.read(code, n)), accept: isWrite(code, n), expect: 1, timeout: 3000, seconds, ...more });
// ------------------------------------------------------------------ loop values in a dump sent back
// SoundProcess checks a loop start or end page against limits it sets when the wavesample number [55] is written (or one of
// [56]-[59] is read), not when it changes otherwise: a wavesample read (09) moves [55] and leaves the limits of the one
// before. An end page past the wavesample is then taken, and the loop's marks go into the next wavesample. So a loop start
// or end goes out only with its wavesample number right before it (loopRoute), and an end fine only after one of those.
const isLoopValue = (raw) => isSp(raw) && raw[5] === 0x43 && raw[6] >= 56 && raw[6] <= 58;
const chain = new WeakMap(); // ctx.data -> {kind, at}: the message before this one in the list being sent
/** def.skipOnSend's part: a loop value without its wavesample number before it. Called for each message of a send, in order. */
function looseLoop(raw, ctx) {
  const key = ctx?.data ?? chain, was = chain.get(key), before = was && Date.now() - was.at < 2000 ? was.kind : null; // an older one is another send
  if (isSp(raw) && raw[5] === 2) return null; // computer control between them changes nothing
  const kind = !isSp(raw) || raw[5] !== 0x43 ? null : raw[6] === 55 ? 'number' : raw[6] >= 56 && raw[6] <= 58 ? 'value' : null;
  const loose = kind === 'value' && (raw[6] === 58 ? !before : before !== 'number');
  chain.set(key, { kind: loose ? null : kind, at: Date.now() });
  return loose ? 'loop value(s) without the wavesample number before them' : null;
}

// ------------------------------------------------------------------ the four tables of a sound bank
// What SoundProcess itself does with a table it is sent (check_soundprocess.mjs, checkTables):
// - the tuning table (4B, 536 bytes on the cable) and the LFO table (4E, 520) are longer than the 512 bytes the OS buffers. It
//   takes them only when its main loop empties the buffer in time: with no note sounding the tuning table is refused with
//   status 07 about one time in three, with eight notes nearly always; the part taken until then stays written.
// - the envelope table (4C) is followed by a rebuild of the envelope steps whose two counters ($80A0, $80A1) the voice
//   interrupt also uses while a voice sounds: the rebuild can then run on through the memory (waves, tables, the OS's own
//   data) and SoundProcess stops. With no voice sounding the interrupt leaves the counters alone.
// - after a write it refused with 07 the OS still works on the part it has, and takes the bytes of the next message for the
//   rest: that message is lost, its bytes are written as table data, and SoundProcess then waits for more and hears nothing
//   but Front panel. (The same holds for wave data 4A, 520 bytes: writeWave.)
// So: a send that holds a table asks first; the tables go last, each waits for its status and has Front panel after it; and
// the tables are read back afterwards and sent again (up to three times) when they did not arrive whole.
const TABLES = [[TUNING, 0, 'tuning table'], [ENV_TABLE, 0, 'envelope table'], [DEFAULT_PATCH, 1, 'default patch'], [LFO_TABLE, 0, 'LFO table']];
const isTable = (raw) => isSp(raw) && [0x40 | TUNING, 0x40 | ENV_TABLE, 0x40 | LFO_TABLE].includes(raw[5]);
/** def.tidySend: the tables go last (the tuning table at the very end), each with computer control before it and Front panel
 *  after it: SoundProcess takes the bytes of the message after a table it refused (07) for the rest of that table, all but
 *  Front panel (see fresh()). */
function tablesLast(msgs) {
  const table = (m) => TABLES.some(([c]) => isWrite(c)(m));
  if (!msgs.some(table)) return msgs;
  return [...msgs.filter((m) => !table(m)), ...[DEFAULT_PATCH, ENV_TABLE, LFO_TABLE, TUNING].flatMap((c) => msgs.filter((m) => table(m) && m[5] === (0x40 | c)).flatMap((m) => [M.computer(), m, M.panel(), M.computer()]))];
}
const TABLE_ASK = 'No note may sound on the Mirage while its tables are sent. Stop playing and wait until it is silent. Send?';
const TABLE_HELP = 'This send holds the tuning, envelope or LFO table of a sound bank. SoundProcess takes a table whole only while it has nothing else to do. An envelope table that arrives while a note sounds can stop SoundProcess: the Mirage must then be started again from its disk, and what was not saved is lost. The editor reads the tables back after the send and sends a table again when it did not arrive whole.';
/** def.afterSend: the tables of `msgs` against what the Mirage holds now; one that differs is sent again, up to three times. */
async function tablesBack(api, msgs) {
  const lost = [], unread = [], status = (x) => api.request(Uint8Array.from(x), isStatus, (r) => r[6]);
  for (const [code, n, label] of TABLES) {
    const sent = [...msgs].reverse().find((m) => isWrite(code)(m)); // whatever number it carries: the Mirage has one of each
    if (!sent) continue;
    let ok = false, readable = true;
    for (let k = 0; k < 4 && !ok && readable; k++) {
      try {
        if (k) await status(Array.from(sent)); // again; refused or not, the read tells
        await fresh(status);
        ok = same(await api.request(M.read(code, n), (r) => isWrite(code)(r) || isStatus(r), (r) => (isStatus(r) ? null : Array.from(dataOf(r)))), Array.from(dataOf(sent)));
      } catch { readable = false; }
    }
    if (!readable) unread.push(label); else if (!ok) lost.push(label);
  }
  return { lost, unread };
}

const def = {
  coverage: 'SoundProcess on the Mirage: all 48 patches with names, 32 programs, the configuration with multi mode, the 56 waves (harmonics and wave data), the 16 wavesamples (sound and loop), the tuning, envelope and LFO tables and the default patch (kept in the complete dump and sent back whole), loading and saving sound banks, and loading a single patch, wave or wavesample from a disk (set up here, started with PARAM, ENTER on the Mirage). Not covered: Set Patch to Default and Make Data Disk, which stay on the panel. Checked with SoundProcess itself in an emulator, not on hardware.',
  deviceId: false, identity: false,
  sds: false, // it takes its own header only: no Sample Dump Standard
  sysex: { manufacturer: [0x00, 0x00, 0x23] },
  minGap: 20,
  // The OS works a message off in its main loop, after the last byte, and what arrives before it is done is lost without an
  // answer. With eight notes sounding the main loop is slow: how slow depends on the patch that sounds. The pause after each
  // message (the app adds the time on the cable and minGap) is about twice what SoundProcess itself needed at the worst in
  // check_soundprocess.mjs (checkPacing): idle / eight notes of a random patch, a parameter 30 / 80 ms, a program or wave
  // block 50 / 100, the configuration 50 / 130, a patch 80 / 180, wavesample data 30 / 30, Front panel 0 / 30; the tuning table
  // is rebuilt for 0.42 s; Calculate answers after 0.83 s (one harmonic) to 1.45 s (ten) and hears nothing before; the disk
  // takes seconds. After the answer to a read the next message is taken at once.
  gapAfter: (bytes) => {
    if (!isSp(bytes)) return 0;
    const c = bytes[5];
    return c === 0x12 ? 2500 : c === 0x0f || c === 0x10 ? 30000 : c === 0x44 ? 300 : c === 0x45 ? 250 : c === 0x49 ? 100 : c === 0x4b ? 800 : c === 0x4c || c === 0x4d ? 300
      : c >= 0x46 && c <= 0x4e ? 200 : c === 0x43 || c === PARAM ? 150 : c === 1 ? 80 : 0;
  },
  // A dump sent back from the Branch Library waits for the answer to each message instead (every command and write is
  // answered with a status, a read with its data): refused and unanswered ones are counted.
  awaitOnSend: (raw) => {
    if (!isSp(raw) || raw[5] === 0) return null;
    const c = raw[5], n = raw[6];
    if (c >= PARAM && c <= LFO_TABLE) return { answer: (r) => isWrite(c, n)(r) || isStatus(r), ok: (r) => isWrite(c, n)(r), timeout: c === SAMPLE_DATA ? 20000 : 4000 };
    return { answer: isStatus, ok: (r) => r[6] === 0, timeout: c === 0x0f || c === 0x10 ? 60000 : c === 0x12 ? 6000 : 4000 };
  },
  // The tables: asked first (see TABLE_HELP), read back after the send and sent again when they did not arrive whole.
  sendQuestion: (msgs) => (msgs.some(isTable) ? { title: 'Tables of the sound bank', text: TABLE_ASK, more: TABLE_HELP, ok: 'Send' } : null),
  tidySend: (msgs) => tablesLast(msgs),
  afterSend: (api, msgs) => tablesBack(api, msgs),
  unitSetup: [
    { name: 'Boot disk', value: 'SoundProcess System Disk', where: 'In the drive at power on', need: 'everything: the Mirage runs the OS of the disk it starts from.', required: true },
    { name: 'CC on the display', value: 'Leave it', where: 'PLAY SEQ leaves it', need: 'every message: the editor puts the Mirage in computer control.', more: 'In computer control only PLAY SEQ works on the panel (STOP on the SoundProcess overlay). Front panel on the editor pages also leaves it.' },
  ],
  recognise: (raw) => isSp(raw),
  isRequest: (raw) => isSp(raw) && raw[5] >= 1 && raw[5] <= 0x12 && raw.length <= 8,
  describe(raw) {
    if (!isSp(raw)) return null;
    if (raw[5] === 0) return `SoundProcess status: ${STATUS[raw[6]] || raw[6]}`;
    const w = WORDS[raw[5] & 0x3f] ?? `command ${raw[5]}`, name = isWrite(PATCH)(raw) && raw.length === 8 + 2 * SIZE.patch ? ` "${patchName(dataOf(raw))}"` : '';
    return `SoundProcess ${raw[5] & 0x40 ? '' : raw[5] >= 3 && raw[5] <= 0x0e ? 'request: ' : ''}${w}${raw.length > 7 && raw[5] > 2 ? ` ${raw[6]}` : ''}${name}`;
  },
  // the console sends none of these; the Branch Library leaves them out of a dump it sends back, and sends a loop as its parameters
  neverSend: (raw) => never(raw) || ownPlace(raw) || (isLoopValue(raw) ? 'loop value: set it on the Loops page' : null),
  skipOnSend: (raw, ctx) => never(raw) || ownPlace(raw) || looseLoop(raw, ctx),
  rewriteOnSend: (raw) => { if (!(isWrite(LOOP)(raw) && raw.length === 14)) return null; const d = dataOf(raw); return loopOk(raw[6], d) ? cc(...loopRoute(raw[6], d)) : null; },
  simulate: () => simulate(),
  objects: [patch, program, setup, wave, loop, disk],
  wavetables,
  // the wavesamples as sounds (core/sample tools): its page is loaded when it opens
  pages: [{
    key: 'wavesamples', label: 'Wavesamples', icon: '∿',
    view(root, g, params) {
      let page = null, gone = false;
      import('./ensoniq-mirage-soundprocess-samples.js').then((m) => { if (!gone) page = m.wavesamplesPage(root, g, params); }).catch((err) => g.error(err, 'Opening the Wavesamples page'));
      return { destroy() { gone = true; page?.destroy?.(); } };
    },
  }],
  libraryItems: (msgs) => {
    const loops = loopsOf(msgs).map((l, k) => ({ key: `loop${k}`, label: `Wavesample ${l.n} loop`, name: '', object: 'loop', data: l.data, msgs: loopOk(l.n, l.data) ? cc(...loopRoute(l.n, l.data)) : [] }));
    return [...msgs.flatMap((m, k) => {
      const item = (code, object, label, name = '') => (isWrite(code)(m) ? [{ key: `${object}${k}`, label: `${label} ${m[6]}`, name, object, data: dataOf(m), msgs: cc(Array.from(m)) }] : []);
      return [...item(PATCH, 'patch', 'Patch', isWrite(PATCH)(m) ? patchName(dataOf(m)) : ''), ...item(PROGRAM, 'program', 'Program'), ...item(WAVE, 'wave', 'Wave'),
        ...(isWrite(CONFIG)(m) ? [{ key: `setup${k}`, label: 'Configuration', name: '', object: 'setup', data: dataOf(m), msgs: cc(Array.from(m)) }] : []),
        ...[[TUNING, 'Tuning table'], [ENV_TABLE, 'Envelope table'], [DEFAULT_PATCH, 'Default patch'], [LFO_TABLE, 'LFO table']].flatMap(([c, l]) => (isWrite(c)(m) ? [{ key: `t${k}`, label: l, name: '', msgs: cc(Array.from(m)) }] : [])),
        // data: listed, and sent only from its own page (skipOnSend)
        ...[[SAMPLE_DATA, 'Wavesample'], [WAVE_DATA, 'Wave']].flatMap(([c, l]) => (isWrite(c)(m) ? [{ key: `d${k}`, label: `${l} ${m[6]} data`, name: '', msgs: [Array.from(m)] }] : []))];
    }), ...loops];
  },
  fullDump: [
    step('Configuration', 'Configuration and tables', CONFIG, 0), step('Tuning table', 'Configuration and tables', TUNING, 0, 0.4), step('Envelope table', 'Configuration and tables', ENV_TABLE, 0),
    step('Default patch', 'Configuration and tables', DEFAULT_PATCH, 1), step('LFO table', 'Configuration and tables', LFO_TABLE, 0, 0.4),
    ...Array.from({ length: PROGRAMS }, (_, i) => step(`Program ${i + 1}`, 'Programs', PROGRAM, i + 1, 0.1)),
    ...Array.from({ length: PATCHES }, (_, i) => step(`Patch ${i + 1}`, 'Patches', PATCH, i + 1, 0.15)),
    ...Array.from({ length: WAVES }, (_, i) => step(`Wave ${FIRST_WAVE + i} harmonics`, 'Wave harmonics', WAVE, FIRST_WAVE + i, 0.1)),
    ...Array.from({ length: SAMPLES }, (_, i) => step(`Wavesample ${i + 1} loop`, 'Wavesample loops', LOOP, i + 1, 0.1)),
    // the sound itself: about 12 s of waves and 65 s of wavesamples on a MIDI cable
    ...Array.from({ length: WAVES }, (_, i) => step(`Wave ${FIRST_WAVE + i} data`, 'Wave data', WAVE_DATA, FIRST_WAVE + i, 0.25, { group: 'Wave data', optional: true, timeout: 4000 })),
    ...Array.from({ length: SAMPLES }, (_, i) => step(`Wavesample ${i + 1} data`, 'Wavesample data', SAMPLE_DATA, i + 1, i < 8 ? 2.8 : 5.5, { group: 'Wavesample data', optional: true, timeout: i < 8 ? 12000 : 20000 })),
  ],
  requests: [{ label: 'Configuration', bytes: () => cc(M.read(CONFIG, 0)) }, { label: 'Patch 1', bytes: () => cc(M.read(PATCH, 1)) }, { label: 'Program 1', bytes: () => cc(M.read(PROGRAM, 1)) }],
  midiNotes: [
    'Program changes 0-31 choose programs 1-32. With [52] Multi mode on, a program change sets the program of its channel ([31]-[46]).',
    'Notes 36-96, mod wheel (CC 1), sustain (CC 64), pitch bend, all notes off (CC 123-127).',
    'SysEx works only in computer control: the display shows CC. PLAY SEQ on the Mirage leaves it.',
    'The complete dump keeps the tables and the loops and, when chosen, the wave and wavesample data. That data goes back from the Wave data and Wavesamples pages; the rest from the Branch Library.',
    'A dump sent back waits for the answer to each message, sends the tables last and asks first: no note may sound on the Mirage while its tables arrive.',
  ],
};
def._test = { simulate, slotted, on, note, slotOf, RANGE };
export default def;
