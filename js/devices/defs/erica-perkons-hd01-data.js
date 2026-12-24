// Erica Synths Perkons HD-01 (OS 1.3.0): kits, settings and controllers as its own program has them. A kit here is the 160
// bytes the unit holds in memory; its kit files (Protocol Buffers) and settings files (JSON) become that and back.
// Where each table is in the OS: docs/devices/erica-perkons-hd01.md.

export const VOICES = ['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4'];
const dv = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const f32 = (d, o) => dv(d).getFloat32(o, true), putF = (d, o, v) => dv(d).setFloat32(o, v, true);
export const word = (d, v, i) => dv(d).getUint16(22 * v + 2 * i, true);
export const putWord = (d, v, i, x) => dv(d).setUint16(22 * v + 2 * i, x, true);

// ------------------------------------------------------------------ the kit
export const SIZE = 0xa0;
const DEPTH = 0x5c, RATE = 0x7c, WAVE = 0x80, LFO_LEVEL = 0x84, SYNC = 0x88, TIME = 0x8c, FEEDBACK = 0x90, BBD_RATE = 0x94, BBD_DEPTH = 0x98, SHORT = 0x9c;
/** A voice's eleven settings in the unit's order: [id, label on the panel, name in its JSON files]. */
export const SETTINGS = [
  ['tune', 'TUNE', 'tune'], ['p1', 'PARAM 1', 'param1'], ['cutoff', 'CUTOFF', 'cutoff'], ['send', 'FX SEND', 'fx-send'], ['decay', 'DECAY', 'decay'], ['p2', 'PARAM 2', 'param2'],
  ['drive', 'DRIVE', 'drive'], ['level', 'LEVEL', 'level'], ['algo', 'ALGO', 'algo'], ['mode', 'MODE', 'mode'], ['filter', 'VCF', 'filter'],
];
const [TUNE, P1, CUTOFF, SEND, DECAY, P2, DRIVE, LEVEL, ALGO, MODE, FILTER] = SETTINGS.map((_, i) => i);
export const ID = { TUNE, P1, CUTOFF, SEND, DECAY, P2, DRIVE, LEVEL, ALGO, MODE, FILTER };
/** The order of the panel, the manual's table and the JSON files. */
export const PANEL = [TUNE, DECAY, P1, P2, CUTOFF, DRIVE, SEND, LEVEL, ALGO, MODE, FILTER];

/** The unit's own sums: a controller to what it stores, and what it sends for a stored value. */
export const stored = (i, cc) => (i >= ALGO ? Math.floor(cc / 43) : cc * 516);
export const sent = (i, x) => (i >= ALGO ? Math.min(2, x) * 63 : x >> 9);
/** A control's value as the page has it: 0-127 for a knob, 0-2 for a switch. Its finer value stays until it is changed. */
export const read = (d, v, i) => (i >= ALGO ? Math.min(2, word(d, v, i)) : word(d, v, i) >> 9);
export const write = (d, v, i, x) => { if (read(d, v, i) !== x) putWord(d, v, i, i >= ALGO ? x : x * 516); };

// Switches: 0 is the middle (2), 1 up (1), 2 down (3).
const POSITION = [1, 0, 2];
const places = (names) => [1, 0, 2].map((x) => [x, names[POSITION[x]]]);
const FILTERS = places(['HP', 'BP', 'LP']);
/** [name, modes 1-3, PARAM 1, PARAM 2] of algorithm 1-3 of each voice; a mode with parameters of its own is a list. */
export const ENGINES = [
  [['Fold drum 1', ['No transient', 'Noise transient', 'Pulse transient'], 'Fold amount', 'Pitch envelope'], ['Wavetable drum', ['Wavetable 1', 'Wavetable 2', 'Wavetable 3'], 'Surf', 'Pitch envelope'], ['Simple drum', ['Waveform 1', 'Waveform 2', 'Waveform 3'], 'Pitch decay', 'Pitch envelope']],
  [['Fold drum 2', ['No transient', 'Noise transient', 'Pulse transient'], 'Fold amount', 'Pitch envelope'], ['Wavetable drum', ['Wavetable 1', 'Wavetable 2', 'Wavetable 3'], 'Surf', 'Pitch envelope'], ['Complex drum', ['Waveform 1', 'Waveform 2', 'Waveform 3'], 'Mod osc frequency', 'Pitch envelope']],
  [['Resonant drums', ['Resonant snare', 'Resonant bass drum', 'Noise/tone drum'], 'Noise tone', 'Noise decay'], ['Slap', ['Mode 1', 'Mode 2', 'Mode 3'], 'Reverb', 'Crunch'], ['Karplus', ['Mode 1', 'Mode 2', ['Chord', 'Waveform', 'Chord']], 'Edge', 'Twang']],
  [['Noise hat', ['White noise', 'Metallic noise', 'Pulse stack noise'], 'Envelope amount', 'Attack'], ['Noise/tone', [['Digital noise', 'Timbre', 'Attack'], 'Mode 2', 'Mode 3'], 'Envelope amount', 'Noise/tone mix'], ['Acoustic hats', ['Closed hat', 'Open hat', 'Ride'], 'Sample rate', 'Attack']],
];
/** What a voice plays now: {algo 0-2, mode 0-2, name, mode name, p1, p2}. */
export function engine(d, v) {
  const algo = POSITION[read(d, v, ALGO)], mode = POSITION[read(d, v, MODE)], [name, modes, p1, p2] = ENGINES[v][algo], m = modes[mode];
  return Array.isArray(m) ? { algo, mode, name, modeName: m[0], p1: m[1], p2: m[2] } : { algo, mode, name, modeName: m, p1, p2 };
}
export const switchFor = (place) => POSITION.indexOf(place);
const modeNames = (v, algo) => ENGINES[v][algo][1].map((m, i) => `${i + 1} ${Array.isArray(m) ? m[0] : m}`);

// The twelve chords of voice 3, in half steps from the note played.
const CHORD_NAMES = ['Fifth', 'Major', 'Minor', '7th', 'Minor 7th', 'Major 7th', 'Minor, major 7th', '0 +3 +7 -9', '0 +7 +9 +16', '0 +7 +9 +17', '0 +5 +9 -7', '0 +8 +36 -28'];
/** 080277AAh: which chord a stored value picks. */
export const chordOf = (x) => { const v = x >> 4; return v > 0x1007 ? 11 : Math.floor(((v >> 1) * 0xbfa02fe9) / 2 ** 39); };
const CHORD_CC = CHORD_NAMES.map((_, n) => { const all = Array.from({ length: 128 }, (_x, c) => c).filter((c) => chordOf(c * 516) === n); return all[all.length >> 1]; });
export const CHORDS = CHORD_NAMES.map((l, n) => [CHORD_CC[n], `${n + 1}: ${l}`]);
const isChord = (d, v) => v === 2 && engine(d, v).modeName === 'Chord';

export const amount = (v) => ((v * 10) / 127).toFixed(1);
export const parseAmount = (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(0, Math.min(127, Math.round(n * 12.7))) : null; };
const knob = { min: 0, max: 127, format: amount, parse: parseAmount };
const list = (options) => ({ options, control: 'list' });
const HELP = {
  tune: 'Eight octaves across the knob', decay: 'At 10 the voice sounds on as a drone', cutoff: 'Cutoff of the analogue filter', drive: 'From the clean sound to the full overdrive',
  send: 'To the BBD delay, or to what is plugged into the voice\'s send', level: 'How loud the voice is',
};

// Some settings of the unit change what a control does: the Unit settings page tells.
export const unitState = { settings: null };
const option = (ctx, at) => !!(ctx?.data?.setup ?? unitState.settings?.())?.[at];

export const PARAMS = [];
const add = (p) => { PARAMS.push({ offset: 0, size: 1, ...p }); };
VOICES.forEach((_name, v) => {
  const section = `v${v + 1}`;
  for (const i of [ALGO, MODE, TUNE, DECAY, P1, P2, FILTER, CUTOFF, DRIVE, SEND, LEVEL]) {
    const [id, label] = SETTINGS[i], p = { key: id + (v + 1), label, section, voice: v, index: i, group: i === FILTER || i === CUTOFF ? 'Filter' : [DRIVE, SEND, LEVEL].includes(i) ? 'Mix' : 'Sound', get: (d) => read(d, v, i), set: (d, x) => write(d, v, i, x) };
    if (i === ALGO) Object.assign(p, list(places(ENGINES[v].map((a, n) => `${n + 1} ${a[0]}`))), { relayout: true, help: 'The ALGO switch' });
    else if (i === MODE) Object.assign(p, list(places(modeNames(v, 0))), { relayout: true, help: 'The MODE switch', dynamic: (d) => ({ options: places(modeNames(v, engine(d, v).algo)) }) });
    else if (i === FILTER) Object.assign(p, list(FILTERS), { help: 'The VCF switch' });
    else if (i === P1 || i === P2) {
      const n = i === P1 ? 'p1' : 'p2';
      Object.assign(p, knob, { help: `The ${label} knob`, dynamic: (d, ctx) => ({ label: engine(d, v)[n], ...(i === P2 && v === 3 && engine(d, v).algo === 2 && option(ctx, 0x10) ? { label: 'Sample start', help: 'The PARAM 2 knob: where the sample starts, or which of its cue points' } : {}), ...(i === P2 && isChord(d, v) ? { options: CHORDS, control: 'list', help: 'The PARAM 2 knob: twelve chords' } : {}) }) });
      if (i === P2 && v === 2) p.get = (d) => (isChord(d, v) ? CHORD_CC[chordOf(word(d, v, i))] : read(d, v, i));
      if (i === P2 && v === 2) p.set = (d, x) => { if (p.get(d) !== x) putWord(d, v, i, x * 516); };
    } else Object.assign(p, knob, { help: HELP[id] }, i === LEVEL ? { control: 'fader' } : {});
    add(p);
  }
});
const DEPTHS = [[0, 'Off'], ...Array.from({ length: 8 }, (_, i) => [i + 1, `${(i + 1) * 10} %`])];
VOICES.forEach((_name, v) => { for (const i of PANEL.slice(0, 8)) add({ key: `m${SETTINGS[i][0]}${v + 1}`, label: `${SETTINGS[i][1]} depth`, section: `v${v + 1}`, group: 'LFO to', offset: DEPTH + 8 * v + i, ...list(DEPTHS), fileOnly: true, ...(i === P1 || i === P2 ? { dynamic: (d) => ({ label: `${engine(d, v)[i === P1 ? 'p1' : 'p2']} depth` }) } : {}) }); });

const part = (d, o) => { const x = f32(d, o); return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; };
const real = (o) => ({ get: (d) => Math.round(part(d, o) * 127), set: (d, x) => { if (Math.round(part(d, o) * 127) !== x) putF(d, o, x / 127); } });
/** A knob that picks from a list while synchronised: `of` is the unit's sum for the place in the list. */
function real2(key, o, on, of, names, free) {
  const mids = names.map((_, n) => { const all = Array.from({ length: 128 }, (_x, c) => c).filter((c) => of(c / 127) === n); return all[all.length >> 1]; });
  const r = real(o), get = (d, ctx) => (on(d, ctx) ? mids[of(part(d, o))] : r.get(d));
  return { key, offset: o, min: 0, max: 127, get, set: (d, x) => { if (get(d) !== x) putF(d, o, x / 127); }, dynamic: (d, ctx) => (on(d, ctx) ? { options: names.map((l, n) => [mids[n], l]), control: 'list' } : { format: (x) => free(x / 127, d) }) };
}
const RATIOS = ['÷8', '÷4', '÷2', '×1', '×2', '×4', '×8'];
const TIMES = ['1/32', '1/16T', '1/16', '1/8T', '1/16D', '1/8', '1/4T', '1/8D', '1/4', '1/2T', '1/4D', '1/2', '1/1T', '1/2D', '1/1', '1/1D', '2/1'];
export const ratioOf = (x) => Math.floor(x * 6.99);
export const timeOf = (x) => Math.floor(Math.fround(x) * 16.99);
/** 0810463Ch: the delay time in ms, short or long, without clock. */
export const delayMs = (x, short) => (short ? 5 + 200 * x : x < 0.5 ? 50 + 300 * x : 200 + (2 * x - 1) * 800);
const fx = (p) => add({ section: 'fx', fileOnly: true, ...p });
const hz = (span) => (x) => `${(0.1 + span * x).toFixed(1)} Hz`;
const rate = real2('lrate', RATE, (d) => !!dv(d).getUint32(SYNC, true), ratioOf, RATIOS, hz(19.9));
const flag = (o) => ({ get: (d) => Number(!!d[o]), set: (d, x) => { d[o] = x; } });
fx({ ...rate, label: 'RATE', group: 'LFO', help: 'With SYNC on it multiplies or divides the clock' });
fx({ key: 'lwave', label: 'WAVE', group: 'LFO', offset: WAVE, ...knob, ...real(WAVE), help: 'Moves through sine, ramp, triangle, pulse, double decay saw, saw and random' });
fx({ key: 'llevel', label: 'MOD LVL', group: 'LFO', offset: LFO_LEVEL, ...knob, ...real(LFO_LEVEL), help: 'How much of the LFO reaches all its destinations' });
fx({ key: 'lsync', label: 'SYNC', group: 'LFO', offset: SYNC, options: [[0, 'Off'], [1, 'On']], control: 'switch', relayout: true, ...flag(SYNC) });
const bbdSync = (_d, ctx) => option(ctx, 0x0d);
fx({ ...real2('btime', TIME, bbdSync, timeOf, TIMES, (x, d) => `${Math.round(delayMs(x, d[SHORT]))} ms`), label: 'TIME', group: 'BBD delay', help: 'Note values when BBD sync is on (Unit settings)' });
fx({ key: 'bfeed', label: 'FEEDBACK', group: 'BBD delay', offset: FEEDBACK, ...knob, ...real(FEEDBACK) });
fx({ key: 'bshort', label: 'Range', group: 'BBD delay', offset: SHORT, options: [[0, 'Long'], [1, 'Short']], control: 'switch', relayout: true, ...flag(SHORT) });
fx({ key: 'brate', label: 'LFO rate', group: 'BBD delay', offset: BBD_RATE, min: 0, max: 127, ...real(BBD_RATE), format: (v) => hz(20)(v / 127), help: 'Of the LFO that moves the delay time' });
fx({ key: 'bdepth', label: 'LFO depth', group: 'BBD delay', offset: BBD_DEPTH, ...knob, ...real(BBD_DEPTH) });
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

/** A plain kit of our own: kick, tom, snare, hat. */
export function initKit() {
  const d = new Uint8Array(SIZE), at10 = (x) => Math.round(x * 12.7) * 516;
  //          tune p1 cutoff send decay p2 drive level   algo mode filter (switch places 1-3)
  const rows = [[2.5, 1, 10, 0, 5, 4, 0, 8, 3, 1, 3], [4, 1, 10, 0, 4, 3, 0, 7.5, 3, 1, 3], [4.5, 5, 10, 0, 4, 4, 0, 7.5, 1, 1, 3], [5, 5, 0, 0, 3, 0, 0, 7, 1, 1, 1]];
  rows.forEach((r, v) => r.forEach((x, i) => putWord(d, v, i, i >= ALGO ? switchFor(x - 1) : at10(x))));
  putF(d, RATE, 0.25); putF(d, LFO_LEVEL, 1); putF(d, TIME, 0.4); putF(d, FEEDBACK, 0.3); putF(d, BBD_RATE, 0.1);
  return d;
}

// ------------------------------------------------------------------ kit files: a length, then Protocol Buffers fields
const varint = (n) => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return o; };
/** The fields of a message: [number, wire type, value]; null when it is not one. */
function fields(b) {
  const out = [];
  let i = 0;
  const num = () => { let n = 0, s = 0; for (;;) { if (i >= b.length || s > 28) return -1; const x = b[i++]; n |= (x & 127) << s; s += 7; if (x < 128) return n; } };
  while (i < b.length) {
    const t = num(), type = t & 7;
    if (t < 8) return null;
    if (type === 0) { const n = num(); if (n < 0) return null; out.push([t >> 3, 0, n]); }
    else if (type === 5) { if (i + 4 > b.length) return null; out.push([t >> 3, 5, new DataView(b.buffer, b.byteOffset + i, 4).getFloat32(0, true)]); i += 4; }
    else if (type === 2) { const n = num(); if (n < 0 || i + n > b.length) return null; out.push([t >> 3, 2, b.subarray(i, i + n)]); i += n; }
    else return null;
  }
  return out;
}
/** A kit file of the card to our kit, or null. */
export function fromFile(bytes) {
  let n = 0, i = 0;
  for (; i < 3; i++) { n |= (bytes[i] & 127) << (7 * i); if (bytes[i] < 128) { i++; break; } }
  if (bytes.length > 1024 || n < 60 || i + n > bytes.length) return null;
  const all = fields(Uint8Array.from(bytes.subarray(i, i + n)));
  const voices = all?.filter(([k, t]) => k === 3 && t === 2).map(([, , b]) => fields(b)?.find(([k, t]) => k === 1 && t === 2)?.[2]);
  if (voices?.length !== 4 || voices.some((b) => b?.length !== 22)) return null;
  const d = new Uint8Array(SIZE), of = (k) => fields(all.find(([a, t]) => a === k && t === 2)?.[2] ?? new Uint8Array(0)) ?? [];
  voices.forEach((b, v) => d.set(b, 22 * v));
  const lfo = of(2), bbd = of(4), num = (m, k) => m.find(([a, t]) => a === k && t !== 2)?.[2] ?? 0;
  lfo.filter(([k, t, b]) => k === 5 && t === 2 && b.length === 8).slice(0, 4).forEach(([, , b], v) => d.set(b.map((x) => Math.min(8, x)), DEPTH + 8 * v));
  [[1, RATE], [2, WAVE], [3, LFO_LEVEL]].forEach(([k, o]) => putF(d, o, num(lfo, k)));
  d[SYNC] = num(lfo, 4) ? 1 : 0;
  [[1, TIME], [2, FEEDBACK], [3, BBD_RATE], [4, BBD_DEPTH]].forEach(([k, o]) => putF(d, o, num(bbd, k)));
  d[SHORT] = num(bbd, 5) ? 1 : 0;
  return d;
}
/** Our kit as the unit writes it: what is zero is left out. */
export function toFile(d) {
  const sub = (k, b) => [(k << 3) | 2, ...varint(b.length), ...b], bytes = (o, n) => Array.from(d.subarray(o, o + n));
  const flt = (k, o) => (bytes(o, 4).some(Boolean) ? [(k << 3) | 5, ...bytes(o, 4)] : []), bool = (k, o) => (d[o] ? [k << 3, 1] : []);
  const lfo = [...flt(1, RATE), ...flt(2, WAVE), ...flt(3, LFO_LEVEL), ...bool(4, SYNC), ...[0, 1, 2, 3].flatMap((v) => sub(5, bytes(DEPTH + 8 * v, 8)))];
  const bbd = [...flt(1, TIME), ...flt(2, FEEDBACK), ...flt(3, BBD_RATE), ...flt(4, BBD_DEPTH), ...bool(5, SHORT)];
  const all = [8, 1, ...sub(2, lfo), ...[0, 1, 2, 3].flatMap((v) => sub(3, sub(1, bytes(22 * v, 22)))), ...sub(4, bbd)];
  return Uint8Array.from([...varint(all.length), ...all]);
}
export const two = (n) => String(n).padStart(2, '0');
export const isKitName = (name) => /\.kit$/i.test(name);

// ------------------------------------------------------------------ the settings: SYSTEM/device.json (39 bytes) and the two tables of controllers
export const DEVICE = 39, TABLE = 44, SETUP_SIZE = DEVICE + 2 * TABLE;
const YES = [[0, 'Off'], [1, 'On']], PPQN = [1, 2, 4, 24].map((n) => [n, String(n)]);
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const NOTE = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, `${n} ${NOTE(n)}`]), SENSITIVITY = [[0, 'Off'], ...CHANNELS.map(([i, l]) => [i + 1, l])];
const MIDI = 'MIDI', CHAN = 'Channels', NOTEG = 'Notes that play the voices', CLOCK = 'Clock', PLAY = 'Kits and playing', FXG = 'Effects and sound', TRIG = 'Trigger inputs';
/** [byte, name in device.json, label, group, choices ('': on / off), factory value, step on the CONFIG page (row, step), help] */
const ROWS = [
  [0x1d, 'midi-mode', 'MIDI mode', MIDI, [[0, 'SINGLE'], [1, 'MULTI']], 0, '3: 1, 2', 'SINGLE: one channel for all. MULTI: a channel for each voice'],
  [0x1c, 'midi-cc-in', 'CC in', MIDI, '', 1, '3: 9', 'Off: the unit ignores this editor'], [0x1a, 'midi-cc-out', 'CC out', MIDI, '', 1, '3: 7', 'On: the editor follows the unit\'s knobs'],
  [0x1b, 'midi-velocity', 'Velocity', MIDI, '', 0, '3: 8', 'Off: every note plays at full level'], [0x19, 'midi-seq-out', 'Sequencer out', MIDI, '', 1, '3: 6'], [0x18, 'midi-thru', 'Thru', MIDI, '', 0, '3: 5'],
  ...[1, 2, 3, 4].map((n) => [0x1d + n, `midi-channel.voice${n}`, `Voice ${n}`, CHAN, CHANNELS, n - 1, '1: 15', 'Used in MULTI mode']),
  ...[1, 2, 3, 4].map((n) => [0x22 + n, `midi-trig-note.voice${n}`, `Voice ${n}`, NOTEG, NOTES, 35 + n, '', 'Used in SINGLE mode. Only in the file device.json']),
  [0, 'clock-source', 'Source', CLOCK, [[0, 'Internal'], [2, 'MIDI'], [1, 'Analogue']], 0, '1: 1-3'], [1, 'clock-in-ppqn', 'In PPQN', CLOCK, PPQN, 4, '1: 5-8'], [2, 'clock-out-ppqn', 'Out PPQN', CLOCK, PPQN, 4, '1: 9-12'],
  [0x16, 'midi-clock-out', 'MIDI clock out', CLOCK, '', 1, '3: 3'], [0x17, 'midi-cont-clock', 'Runs when stopped', CLOCK, '', 0, '3: 4'],
  [3, 'kit-link', 'KIT LINK', PLAY, '', 0, '2: 1', 'On: a pattern brings its kit'], [0x0a, 'kit-fx-load', 'Kits load the BBD', PLAY, '', 0, '2: 8', 'Off: the delay keeps its settings when a kit is loaded'], [4, 'pot-catch', 'POT CATCH', PLAY, '', 0, '2: 2', 'On: a knob takes hold when it passes the stored value'],
  [5, 'accent', 'Accent', PLAY, '', 0, '2: 3'], [6, 'smooth-param-rec', 'Smooth recording', PLAY, '', 1, '2: 4', 'On: recorded knob moves glide between steps'], [8, 'trig-key-behav', 'TRIG MUTE', PLAY, '', 0, '2: 6', 'On: the voice keys mute without SHIFT'],
  [0x0b, 'invert-odds', 'Invert odds', PLAY, '', 0, '2: 9'], [0x0e, 'mute-sound', 'Mute the sound', PLAY, '', 0, '2: 11', 'On: a mute stops the sound too, not only the triggers'], [0x0f, 'track-rotate', 'Track rotate', PLAY, '', 0, '2: 12', 'On: the tempo controls rotate the track instead'], [0x0c, 'hide-cursor', 'Hide the cursor', PLAY, '', 0, '', 'Only in the file device.json'],
  [7, 'vintage-bbd', 'Vintage BBD', FXG, '', 0, '2: 5', 'Noisier'], [0x0d, 'bbd-sync', 'BBD sync', FXG, '', 0, '2: 10', 'On: the delay time goes in note values'], [9, 'hard-filter-sw', 'Fast filter switch', FXG, '', 0, '2: 7', 'On: quicker, with a click'], [0x11, 'quantize-tune', 'Quantize TUNE', FXG, '', 0, '2: 13', 'On: the voices play half steps only'], [0x10, 'sampler-config', 'Sampler config', FXG, '', 0, '4: 1', 'On: PARAM 2 of the Acoustic hats picks where a sample starts, not the attack'],
  ...[1, 2, 3, 4].map((n) => [0x11 + n, `trig-sensetivity.ch${n}`, `Voice ${n}`, TRIG, SENSITIVITY, 0, '1: 14']),
];
const SINGLE_CHANNEL = 0x22;
export const SETUP_GROUPS = [MIDI, CHAN, NOTEG, CLOCK, PLAY, FXG, TRIG];
const CC_BASE = [70, 72, 74, 76, 71, 73, 75, 77, 78, 79, 80];
export function initSetup() {
  const d = new Uint8Array(SETUP_SIZE);
  for (const [o, , , , , v] of ROWS) d[o] = v;
  for (let i = 0; i < TABLE; i++) { d[DEVICE + i] = CC_BASE[i % 11] + 11 * Math.floor(i / 11); d[DEVICE + TABLE + i] = CC_BASE[i % 11]; }
  return d;
}
export const isMulti = (s) => s[0x1d] === 1;
export const channelOf = (s, v, ctx) => (isMulti(s) ? s[0x1e + v] & 15 : (ctx?.channel ?? 0) & 15);
export const numberOf = (s, v, i, multi = isMulti(s)) => s[DEVICE + (multi ? TABLE : 0) + 11 * v + i];
export const SETUP_PARAMS = [
  ...ROWS.map(([offset, key, label, group, choices, , step, help]) => ({ key, label, section: 'unit', group, offset, size: 1, help: [help, step && `CONFIG row ${step.replace(': ', ', step ')}`].filter(Boolean).join('. '), ...(choices ? list(choices) : { options: YES, control: 'switch' }), ...(key === 'midi-mode' ? { relayout: true } : {}) })),
  ...[0, 1].flatMap((multi) => VOICES.flatMap((name, v) => PANEL.map((i) => ({ key: `${multi ? 'm' : 's'}.${v + 1}.${SETTINGS[i][2]}`, label: SETTINGS[i][1], section: 'cc', group: name, offset: DEVICE + TABLE * multi + 11 * v + i, size: 1, min: 0, max: 127, input: 'number', dynamic: (d) => (isMulti(d) === !!multi ? {} : { hidden: true }) })))),
];

export const FILES = ['device.json', 'single-midi-cc.json', 'multi-midi-cc.json'];
const crlf = (o) => `${JSON.stringify(o, null, 2).replace(/\n/g, '\r\n')}\r\n`;
const ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26];
const SOURCES = ['INT', 'EXT', 'MIDI'], MODES = ['SINGLE', 'MULTI'];
/** One of the three files, as the unit writes it; `channel` is the one of SINGLE mode. */
export function settingsFile(name, s, channel) {
  if (name !== FILES[0]) return crlf(Object.fromEntries(VOICES.map((_, v) => [`voice${v + 1}`, Object.fromEntries(PANEL.map((i) => [SETTINGS[i][2], numberOf(s, v, i, name === FILES[2])]))])));
  const o = {};
  for (const at of ORDER) {
    const row = ROWS.find((r) => r[0] === at) ?? [at, 'midi-channel.single'], [a, b] = row[1].split('.');
    const v = at === SINGLE_CHANNEL ? channel : a === 'clock-source' ? SOURCES[s[at]] : a === 'midi-mode' ? MODES[s[at]] : row[4] === '' ? !!s[at] : s[at];
    if (b) (o[a] ??= {})[b] = v; else o[a] = v;
  }
  return crlf(o);
}
/** Reads any of the three files into the settings: {data, channel, what}, or null. What a file leaves out stays. */
export function readSettings(name, text, s) {
  let o;
  try { o = JSON.parse(text.replace(/^\uFEFF/, '').replace(/(:\s*)(TRUE|True|FALSE|False)\b/g, (_, a, b) => a + b.toLowerCase())); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const d = Uint8Array.from(s), whole = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  if ('midi-mode' in o || 'clock-source' in o) {
    for (const [at, key, , , choices] of ROWS) {
      const [a, b] = key.split('.'), raw = b ? o[a]?.[b] : o[a], v = a === 'clock-source' ? SOURCES.indexOf(raw) : a === 'midi-mode' ? MODES.indexOf(raw) : typeof raw === 'boolean' ? Number(raw) : raw;
      if (choices ? choices.some(([x]) => x === v) : v === 0 || v === 1) d[at] = v;
    }
    const c = o['midi-channel']?.single;
    return { data: d, channel: whole(c, 15) ? c : null, what: FILES[0] };
  }
  if (!o.voice1 || typeof o.voice1 !== 'object') return null;
  const multi = /multi/i.test(name);
  VOICES.forEach((_, v) => PANEL.forEach((i) => { const n = o[`voice${v + 1}`]?.[SETTINGS[i][2]]; if (whole(n, 127)) d[DEVICE + (multi ? TABLE : 0) + 11 * v + i] = n; }));
  return { data: d, channel: null, what: FILES[multi ? 2 : 1] };
}

// ------------------------------------------------------------------ messages
export const message = (s, v, i, d, ctx) => [0xb0 | channelOf(s, v, ctx), numberOf(s, v, i), sent(i, word(d, v, i))];
/** A whole kit: the switches first. */
export const everything = (s, d, ctx) => VOICES.flatMap((_, v) => [ALGO, MODE, FILTER, TUNE, DECAY, P1, P2, CUTOFF, DRIVE, SEND, LEVEL].map((i) => message(s, v, i, d, ctx)));
/** Takes a controller as the unit does; true when a setting has it. */
export function take(s, d, raw, ctx) {
  let hit = false;
  if ((raw[0] & 0xf0) !== 0xb0) return hit;
  for (let v = 0; v < 4; v++) {
    if (channelOf(s, v, ctx) !== (raw[0] & 15)) continue;
    for (let i = 0; i < 11; i++) if (numberOf(s, v, i) === raw[1]) { putWord(d, v, i, stored(i, raw[2])); hit = true; }
  }
  return hit;
}
