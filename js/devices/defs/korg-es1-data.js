// The Korg ES-1 (Electribe S) and ES-1 mkII: messages, and the bytes of a pattern, a song and the global settings. From the
// units' own programs (1.04 and mkII 1.00), run in an emulator (tools/korg/es1); names from the owner's manual.
// docs/devices/korg-es1.md. n = MIDI channel. Data bytes go 7 to 8, bit 7 first.
//   F0 42 3n 57 10 F7        -> 40 + 1732 bytes   the pattern being edited; sent to the unit it goes there (answer 23)
//               11 xx pp     -> 21                writes it into pattern pp (0-127), which the unit then selects
//               1C           -> 4C                all 128 patterns; sent to the unit they go into its memory
//               0A, 1A ss, 0B                     the same for songs: 58 the current song, write into song ss (0-15), 57 all 16
//               0E           -> 51 + 128 bytes    global settings; sent to the unit they are stored at once
//   answers: 21 written, 22 not written, 23 taken, 24 refused (it plays, or Protect is on), 26 not understood
//   NRPN 5 / part x 8 + 0-7, 60-68, 6B, 6C (Data Entry MSB): one setting, heard at once. Program change 0-127: a pattern.
// Never sent: messages with 22h in place of 3n (the makers' own, updates) and update messages.

export const MODEL = 0x57, PATTERN = 1732, PATTERNS = 128, SONGS = 16, SONG_HEAD = 0x206, GLOBAL = 128, STEPS = 64, PARTS = 11, AUDIO = 10, SLICE = 9;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const two = (v) => String(v).padStart(2, '0');
export const PART_NAMES = ['1', '2', '3', '4', '5', '6A', '6B', '7A', '7B', 'Slice', 'Audio In'];
export const EFFECTS = ['Reverb', 'Flg./Cho.', 'Phaser', 'Ring Mod.', 'Pitch Shifter', 'Compressor', 'Distortion', 'Decimator', 'Isolator', 'Reso. Filt.', 'Wah'];
export const EDITS = [['Time', 'Level'], ['LFO Rate', 'Depth'], ['LFO Rate', 'Depth'], ['Frequency', 'Balance'], ['Pitch', 'Dry level'], ['Sensitivity', 'Attack'], ['Gain', 'Level'], ['Sampling frequency', 'Number of bits'], ['Low / High Control', 'Mid Control'], ['Cutoff Frequency', 'Resonance'], ['LFO Rate', 'Cutoff Frequency']];
export const SCALES = ['16', '32', 'tri', 'tr2'], PPQ = [4, 8, 3, 6];
export const NOTES = [36, 38, 40, 41, 43, 60, 61, 42, 46, 47, 45]; // the factory's note numbers
export const patternLabel = (i) => `${i < 64 ? 'A' : 'B'}${two(i % 64 + 1)}`;
export const songLabel = (i) => `Song ${i + 1}`;

// ------------------------------------------------------------------ messages
export function pack(d) {
  const out = new Uint8Array(d.length + Math.ceil(d.length / 7));
  for (let i = 0, o = 0; i < d.length; i += 7) { const at = o++; for (let k = 0; k < 7 && i + k < d.length; k++) { out[at] |= d[i + k] >> 7 << k; out[o++] = d[i + k] & 127; } }
  return out;
}
export function unpack(p) {
  const out = new Uint8Array(p.length - Math.ceil(p.length / 8));
  for (let i = 0, o = 0; i < p.length; i += 8) for (let k = 0; k < 7 && i + 1 + k < p.length; k++) out[o++] = p[i + 1 + k] | (p[i] >> k & 1) << 7;
  return out;
}
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const isOurs = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b.at(-1) === 0xf7;
export const fnOf = (b) => (isOurs(b) ? b[4] : null);
export const is = (...fns) => (b) => fns.includes(fnOf(b));
const say = (ctx, fn, data = []) => { const m = new Uint8Array(6 + data.length); m.set([0xf0, 0x42, 0x30 | chOf(ctx), MODEL, fn]); m.set(data, 5); m[m.length - 1] = 0xf7; return m; };
export const M = {
  askPattern: (c) => say(c, 0x10), askPatterns: (c) => say(c, 0x1c), askSongs: (c) => say(c, 0x0b), askSong: (c) => say(c, 0x0a), askGlobal: (c) => say(c, 0x0e),
  pattern: (c, d) => say(c, 0x40, pack(d)), patterns: (c, d) => say(c, 0x4c, pack(d)), song: (c, d) => say(c, 0x58, pack(d)), songs: (c, d) => say(c, 0x57, pack(d)), global: (c, d) => say(c, 0x51, pack(d)),
  writePattern: (c, i) => say(c, 0x11, [0, i & 127]), writeSong: (c, i) => say(c, 0x1a, [i & 15]),
  select: (c, i) => Uint8Array.of(0xc0 | chOf(c), i & 127),
  value: (c, lsb, v) => { const s = 0xb0 | chOf(c); return Uint8Array.of(s, 99, 5, s, 98, lsb, s, 6, v & 127); },
};
export const dataOf = (b) => unpack(b.subarray(5, b.length - 1));
const eventsIn = (d, i) => d[i * SONG_HEAD + 4] << 8 | d[i * SONG_HEAD + 5];
/** The data of a dump, or null when it is not whole. */
export function dump(b) {
  const fn = fnOf(b); if (![0x40, 0x4c, 0x58, 0x57, 0x51].includes(fn)) return null;
  const d = dataOf(b), n = d.length;
  if (fn === 0x40) return n === PATTERN ? d : null;
  if (fn === 0x4c) return n === PATTERN * PATTERNS ? d : null;
  if (fn === 0x51) return n === GLOBAL ? d : null;
  if (fn === 0x58) return n >= SONG_HEAD && n === SONG_HEAD + 4 * eventsIn(d, 0) ? d : null;
  return n >= SONGS * SONG_HEAD && n === SONGS * SONG_HEAD + 4 * upTo(SONGS).reduce((s, i) => s + eventsIn(d, i), 0) ? d : null;
}

// ------------------------------------------------------------------ pattern
export const AT = { tempo: 0, form: 2, swing: 3, type: 4, edit1: 5, edit2: 6, fxMotion: 7, depth: 8, time: 9, delay: 0x0a, accent: 0x0b, mEdit1: 0x0c, mEdit2: 0x4c, mDepth: 0x8c, mTime: 0xcc, parts: 0x10c, accSteps: 0x67c, mAccent: 0x684 };
/** Where a part's settings are. The Audio In part has no reverse: its tables of the steps stand closer. */
export const part = (n) => { const o = AT.parts + n * 128, a = n === AUDIO; return { sample: o, filter: o + 1, level: o + 2, pan: o + 3, pitch: o + 4, flags: o + 5, steps: o + 6, motion: o + 14, dest: o + 15, values: o + 16, reverse: a ? 0 : o + 0x50, effect: o + (a ? 0x50 : 0x60), roll: o + (a ? 0x60 : 0x70) }; };
export const bit = (d, at, s) => d[at + (s >> 3)] >> (s & 7) & 1;
export const setBit = (d, at, s, on) => { const o = at + (s >> 3), m = 1 << (s & 7); d[o] = on ? d[o] | m : d[o] & ~m; };
export const OFF = -1, FLAG_OFF = 0x80, FLAG_TAKEN = 0x40;
export const DESTS = ['Pitch', 'Level', 'Filter', 'Pan'], DEST_AT = ['pitch', 'level', 'filter', 'pan'];
export const lengthOf = (d) => (d[AT.form] & 3) + 1, scaleOf = (d) => d[AT.form] >> 4 & 3, tripletOf = (d) => scaleOf(d) > 1, barSteps = (d) => (tripletOf(d) ? 12 : 16);
/** Whether the pattern plays step s of its 64 (a triplet pattern leaves 13-16 of every 16 out). */
export const plays = (d, s) => s < 16 * lengthOf(d) && (!tripletOf(d) || s % 16 < 12);
export const tempoOf = (d) => (d[0] << 8 | d[1]) / 128;
export const sampleOf = (d, n) => (d[part(n).flags] & FLAG_OFF ? OFF : d[part(n).sample]);
export const sampleName = (v) => (v < 0 ? 'oFF' : v & 0x80 ? `${two(v & 127)}.S` : two(v));
export const isStereo = (v) => v >= 0x80;
/** Another sample for part n: a stereo one (parts 1 and 3) takes the part after it, as on the unit. */
export function setSample(d, n, v) {
  const p = part(n);
  if (v < 0) { d[p.flags] |= FLAG_OFF; } else { d[p.flags] &= ~FLAG_OFF; d[p.sample] = v; }
  if (n === 0 || n === 2) { const f = part(n + 1).flags; d[f] = v >= 0x80 ? d[f] | FLAG_TAKEN : d[f] & ~FLAG_TAKEN; }
}
/** Our own start: no steps, every part off, plain settings. */
export function initPattern() {
  const d = new Uint8Array(PATTERN);
  d.set([60, 0, 0x03, 0, 0, 64, 64, 0, 0, 64, 0, 64]); d.fill(0x80, AT.mEdit1, AT.parts);
  for (let n = 0; n < PARTS; n++) { const p = part(n); d.set([0, 127, 100, 64, 64, n === AUDIO ? 0 : FLAG_OFF], p.sample); d.fill(0x80, p.values, p.values + 64); }
  d.fill(0x80, AT.mAccent, PATTERN);
  return d;
}
/** A pattern as the memory holds it after "write": the steps of a short one are repeated up to 64. */
export function asStored(d) {
  const e = Uint8Array.from(d), from = [[0, 0, 0, 0], [0, 1, 0, 1], [0, 1, 2, 2], [0, 1, 2, 3]][lengthOf(d) - 1];
  const copy = (at, size) => { for (const k of [1, 2, 3]) e.set(d.subarray(at + size * from[k], at + size * (from[k] + 1)), at + size * k); };
  for (const n of upTo(PARTS)) { const p = part(n); copy(p.steps, 2); copy(p.values, 16); for (const at of [p.reverse, p.effect, p.roll]) if (at) { copy(at, 2); copy(at + 8, 2); } }
  copy(AT.accSteps, 2); for (const at of [AT.mEdit1, AT.mEdit2, AT.mDepth, AT.mTime, AT.mAccent]) copy(at, 16);
  return e;
}
/** What the unit makes of a pattern it is sent: the part after a stereo sample is marked as taken. */
export function asTaken(d) { const e = Uint8Array.from(d); for (const n of [0, 2]) setSample(e, n, sampleOf(e, n)); return e; }
export const isEmptyPattern = (d) => upTo(PARTS).every((n) => d.subarray(part(n).steps, part(n).steps + 8).every((b) => !b));
export const patternWord = (d) => `${Math.round(tempoOf(d) * 10) / 10} BPM${isEmptyPattern(d) ? ', empty' : `, ${lengthOf(d) * barSteps(d)} steps`}`;

/** The message that sets the byte at `at` alone: [lsb, value], or null (the whole pattern has to go). */
export function liveOf(d, at) {
  const common = { [AT.depth]: 0x60, [AT.time]: 0x61, [AT.type]: 0x62, [AT.edit1]: 0x63, [AT.edit2]: 0x64, [AT.accent]: 0x68 }[at];
  if (common) return [common, d[at] & 127];
  if (at < AT.parts || at >= AT.accSteps) return null;
  const n = (at - AT.parts) >> 7, k = (at - AT.parts) & 127, lsb = { 4: 0, 2: 1, 1: 2, 3: 3, 14: 7 }[k];
  return lsb === undefined ? null : [n * 8 + lsb, d[at] & 127];
}
/** A setting as the unit's knobs and keys send it, put into d. -> true when it was one of the pattern's. */
export function takeLive(d, lsb, v) {
  if (lsb < PARTS * 8) {
    const p = part(lsb >> 3), k = lsb & 7, flag = [0, 0, 0, 0, 1, 2, 4][k];
    if (flag) d[p.flags] = v ? d[p.flags] | flag : d[p.flags] & ~flag; else d[k === 7 ? p.motion : p[DEST_AT[k]]] = v;
    return true;
  }
  const at = { 0x60: AT.depth, 0x61: AT.time, 0x62: AT.type, 0x63: AT.edit1, 0x64: AT.edit2 }[lsb], on = { 0x65: [AT.delay, 2], 0x66: [AT.delay, 1], 0x67: [AT.fxMotion, 1] }[lsb];
  if (at) d[at] = v; else if (on) d[on[0]] = v ? d[on[0]] | on[1] : d[on[0]] & ~on[1]; else if (lsb === 0x68) d[AT.accent] = d[AT.accent] & 0x80 | v; else return false;
  return true;
}

// ------------------------------------------------------------------ settings of a pattern
export const SOFF = -1; // no motion at a step ("diS")
const ONOFF = [[0, 'Off'], [1, 'On']], MOTIONS = [[0, 'Off'], [1, 'Smooth'], [2, 'Trig Hold']], STEP_FLAG = [[0, '-'], [1, 'Off'], [2, 'On']];
const centre = (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), pan = (v) => (v === 64 ? 'CNT' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
export const valueText = (dest, v) => (v < 0 ? 'diS' : dest === 0 ? centre(v) : dest === 3 ? pan(v) : String(v));
const flagParam = (at, mask) => ({ offset: at, options: ONOFF, control: 'switch', get: (d) => (d[at] & mask ? 1 : 0), set: (d, v) => { d[at] = v ? d[at] | mask : d[at] & ~mask; } });
const motionValue = (at) => ({ offset: at, min: SOFF, max: 127, get: (d) => (d[at] & 0x80 ? SOFF : d[at]), set: (d, v) => { d[at] = v < 0 ? d[at] | 0x80 : v; } });
const stepOn = (at, s) => ({ offset: at + (s >> 3), options: ONOFF, get: (d) => bit(d, at, s), set: (d, v) => setBit(d, at, s, v) });
const stepFlag = (at, s) => ({ offset: at + (s >> 3), options: STEP_FLAG, get: (d) => (bit(d, at, s) ? 1 + bit(d, at + 8, s) : 0), set: (d, v) => { setBit(d, at, s, v > 0); setBit(d, at + 8, s, v === 2); } });
const hiddenStep = (s) => ({ dynamic: (d) => ({ hidden: !plays(d, s) }) });
const shownBpm = (v) => (v / 128).toFixed(1);

function patternParams() {
  const ps = [], P = (key, label, group, section, o) => ps.push({ key, label, group, section, ...o }), C = 'pattern', K = { min: 0, max: 127, size: 1 };
  P('tempo', 'Tempo', 'Pattern', C, { offset: 0, size: 2, min: 20 * 128, max: 300 * 128, control: 'knob', format: shownBpm, unit: 'BPM', parse: (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 128) : null; } });
  P('length', 'Length', 'Pattern', C, { offset: AT.form, shift: 0, bits: 2, options: [[0, '1'], [1, '2'], [2, '3'], [3, '4']], relayout: true, help: '16 steps each, 12 with Scale at tri or tr2.' });
  P('scale', 'Scale/Beat', 'Pattern', C, { offset: AT.form, shift: 4, bits: 2, options: SCALES.map((x, i) => [i, x]), relayout: true, help: 'A step: 16 a sixteenth note, 32 a thirty-second, tri an eighth triplet, tr2 a sixteenth triplet.' });
  P('swing', 'Swing', 'Pattern', C, { offset: AT.swing, size: 1, min: 0, max: 25, format: (v) => `${v + 50} %`, parse: (t) => { const v = parseInt(t, 10); return Number.isFinite(v) ? v - 50 : null; }, help: 'Moves every second step. No effect with tri and tr2.' });
  P('roll', 'Roll Type', 'Pattern', C, { offset: AT.form, shift: 6, bits: 2, options: [[0, '2'], [1, '3'], [2, '4']], help: 'How many times a step with Roll on sounds.' });
  P('fxtype', 'Type', 'Effect', C, { offset: AT.type, size: 1, options: EFFECTS.map((x, i) => [i, x]), relayout: true });
  for (const [k, at] of [[0, AT.edit1], [1, AT.edit2]]) P(`edit${k + 1}`, `Edit ${k + 1}`, 'Effect', C, { offset: at, ...K, dynamic: (d) => ({ help: `${EFFECTS[d[AT.type]] ?? 'Effect'}: ${EDITS[d[AT.type]]?.[k] ?? ''}.` }) });
  P('fxmotion', 'Motion Seq', 'Effect', C, { ...flagParam(AT.fxMotion, 1), help: 'Plays the recorded Edit 1 and Edit 2.' });
  P('depth', 'Depth', 'Delay', C, { offset: AT.depth, ...K, help: 'Level and repeats of the delay.' });
  P('time', 'Time', 'Delay', C, { offset: AT.time, ...K, help: '5 ms to 2 s. With BPM Sync: 1/4 to 8 times the tempo, in 16 steps.' });
  P('sync', 'BPM Sync', 'Delay', C, flagParam(AT.delay, 1));
  P('dlymotion', 'Motion Seq', 'Delay', C, { ...flagParam(AT.delay, 2), help: 'Plays the recorded Depth and Time.' });
  for (const s of upTo(STEPS)) for (const [key, label, at] of [['me1', 'Edit 1', AT.mEdit1], ['me2', 'Edit 2', AT.mEdit2], ['mdd', 'Delay Depth', AT.mDepth], ['mdt', 'Delay Time', AT.mTime]]) P(`${key}${s}`, `Step ${s + 1} ${label}`, 'Motion', C, { ...motionValue(at + s), format: (v) => valueText(1, v), ...hiddenStep(s) });
  upTo(PARTS).forEach((n) => {
    const p = part(n), S = `p${n}`, N = PART_NAMES[n], G = `Part ${N}`, taken = n === 1 || n === 3 ? { dynamic: (d) => (d[p.flags] & FLAG_TAKEN ? { help: `Silent: the stereo sample of part ${N - 1} takes this part.` } : {}) } : {};
    if (n !== AUDIO) P(`${S}sample`, 'Sample', G, S, {
      offset: p.sample, size: 1, options: [[OFF, 'oFF'], ...upTo(100).map((i) => [i, two(i)]), ...(n === 0 || n === 2 ? upTo(50).map((i) => [128 + i, `${two(i)}.S`]) : [])], control: 'list', get: (d) => sampleOf(d, n), set: (d, v) => setSample(d, n, v),
      help: n === SLICE ? 'Only a sliced sample sounds here.' : n === 0 || n === 2 ? `.S: a stereo sample. It takes part ${n + 2} too.` : undefined, ...taken,
    });
    P(`${S}pitch`, 'Pitch', G, S, { offset: p.pitch, size: 1, min: 0, max: n === AUDIO ? 63 : 127, format: centre, help: '64 steps are two octaves.' });
    P(`${S}level`, 'Level', G, S, { offset: p.level, ...K });
    P(`${S}filter`, 'Filter', G, S, { offset: p.filter, ...K });
    P(`${S}pan`, 'Pan', G, S, { offset: p.pan, ...K, format: pan });
    P(`${S}effect`, 'Effect', G, S, { ...flagParam(p.flags, 1), live: [n * 8 + 4, 1] });
    P(`${S}roll`, 'Roll', G, S, { ...flagParam(p.flags, 2), live: n === AUDIO ? null : [n * 8 + 5, 2] }); // (the unit takes the Audio In part's message for the Slice part)
    if (n !== AUDIO) P(`${S}reverse`, 'Reverse', G, S, { ...flagParam(p.flags, 4), live: [n * 8 + 6, 4] });
    P(`${S}motion`, 'Motion Seq', G, S, { offset: p.motion, size: 1, options: MOTIONS, help: 'Smooth: values glide. Trig Hold: a hit takes the value of its step.' });
    P(`${S}dest`, 'Motion Dest', G, S, { offset: p.dest, size: 1, options: DESTS.map((x, i) => [i, x]), relayout: true, help: 'What the Motion row sets.' });
    for (const s of upTo(STEPS)) {
      P(`${S}on${s}`, `Step ${s + 1}`, `Steps ${N}`, S, { ...stepOn(p.steps, s), ...hiddenStep(s) });
      P(`${S}mv${s}`, `Step ${s + 1} Motion`, `Steps ${N}`, S, { ...motionValue(p.values + s), dynamic: (d) => ({ hidden: !plays(d, s), format: (v) => valueText(d[p.dest], v) }) });
      if (n !== AUDIO) P(`${S}rv${s}`, `Step ${s + 1} Reverse`, `Steps ${N}`, S, { ...stepFlag(p.reverse, s), ...hiddenStep(s) });
      P(`${S}fx${s}`, `Step ${s + 1} Effect`, `Steps ${N}`, S, { ...stepFlag(p.effect, s), ...hiddenStep(s) });
      P(`${S}rl${s}`, `Step ${s + 1} Roll`, `Steps ${N}`, S, { ...stepFlag(p.roll, s), ...hiddenStep(s) });
    }
  });
  P('acclevel', 'Level', 'Accent', 'accent', { offset: AT.accent, shift: 0, bits: 7, min: 0, max: 127, help: 'How much louder an accented step is.' });
  P('accmotion', 'Motion Seq', 'Accent', 'accent', { ...flagParam(AT.accent, 0x80), help: 'Plays the Level row of the steps.' });
  for (const s of upTo(STEPS)) {
    P(`acon${s}`, `Step ${s + 1}`, 'Steps Accent', 'accent', { ...stepOn(AT.accSteps, s), ...hiddenStep(s) });
    P(`acmv${s}`, `Step ${s + 1} Level`, 'Steps Accent', 'accent', { ...motionValue(AT.mAccent + s), format: (v) => valueText(1, v), ...hiddenStep(s) });
  }
  return ps;
}
export const PATTERN_PARAMS = patternParams();

// ------------------------------------------------------------------ pattern <-> the shared groove model (a step is a tick)
const LANES = [['fx1', 'Effect Edit 1', AT.mEdit1], ['fx2', 'Effect Edit 2', AT.mEdit2], ['dld', 'Delay Depth', AT.mDepth], ['dlt', 'Delay Time', AT.mTime], ['aclevel', 'Accent Level', AT.mAccent]];
const FLAGS = [['rev', 'Reverse', 'reverse'], ['eff', 'Effect', 'effect'], ['rol', 'Roll', 'roll']];
const tickOf = (d, s) => (tripletOf(d) ? (s >> 4) * 12 + s % 16 : s);
const stepAt = (p, t) => (p.ppq === 3 || p.ppq === 6 ? Math.floor(t / 12) * 16 + t % 12 : t);
/** notes: the note numbers of the parts. */
export function toModel(d, { notes = NOTES, channel = 0 } = {}) {
  const events = [], P = 'ES';
  for (const s of upTo(STEPS)) if (plays(d, s)) {
    const tick = tickOf(d, s);
    for (const n of upTo(PARTS)) {
      const p = part(n);
      if (bit(d, p.steps, s)) events.push({ part: P, tick, note: notes[n], vel: 100, gate: 1, track: n });
      if (!(d[p.values + s] & 0x80)) events.push({ part: P, tick, ctl: `m${n}`, value: d[p.values + s] });
      for (const [key, , at] of FLAGS) if (p[at] && bit(d, p[at], s)) events.push({ part: P, tick, ctl: `${key}${n}`, value: bit(d, p[at] + 8, s) });
    }
    if (bit(d, AT.accSteps, s)) events.push({ part: P, tick, ctl: 'accent', value: 1 });
    for (const [key, , at] of LANES) if (!(d[at + s] & 0x80)) events.push({ part: P, tick, ctl: key, value: d[at + s] });
  }
  return {
    name: '', ppq: PPQ[scaleOf(d)], timeSig: [4, 4], tempo: Math.round(tempoOf(d) * 10) / 10, swing: tripletOf(d) ? 0.5 : (50 + d[AT.swing]) / 100, length: lengthOf(d) * barSteps(d),
    parts: [{ key: P, label: 'ES-1', kind: 'drum', channel, kit: 'parts' }], events, dests: upTo(PARTS).map((n) => (d[part(n).motion] ? d[part(n).dest] : -1)), notes: [...notes],
  };
}
/** The groove pattern back into the bytes: only what differs from them changes. */
export function fromModel(p, d0) {
  const d = Uint8Array.from(d0), was = toModel(d0, { notes: p.notes ?? NOTES }), notes = p.notes ?? NOTES, unit = tripletOf(d) ? 12 : 16;
  if (Math.abs((p.tempo ?? was.tempo) - was.tempo) > 0.04) { const v = Math.round(Math.max(20, Math.min(300, p.tempo)) * 128); d[0] = v >> 8; d[1] = v & 255; }
  const bars = Math.max(1, Math.min(4, Math.ceil((p.length ?? was.length) / unit)));
  d[AT.form] = d[AT.form] & ~3 | bars - 1;
  const hit = new Set(), ctl = new Map(); let other = 0;
  for (const e of p.events) {
    const s = stepAt(was, e.tick); if (e.tick < 0 || s >= 16 * bars) continue;
    if (e.ctl !== undefined) ctl.set(`${e.ctl}@${s}`, e.value); else { const n = notes.indexOf(e.note); if (n < 0) other++; else hit.add(`${n}@${s}`); }
  }
  const value = (at, key, s) => { const v = ctl.get(`${key}@${s}`); if (v === undefined) { if (!(d[at + s] & 0x80)) d[at + s] = 0x80; } else d[at + s] = Math.max(0, Math.min(127, Math.round(v))); };
  for (const s of upTo(STEPS)) if (plays(d, s)) {
    for (const n of upTo(PARTS)) {
      const q = part(n);
      setBit(d, q.steps, s, hit.has(`${n}@${s}`)); value(q.values, `m${n}`, s);
      for (const [key, , at] of FLAGS) if (q[at]) { const v = ctl.get(`${key}${n}@${s}`), on = v !== undefined; if (on || bit(d, q[at], s)) { setBit(d, q[at], s, on); setBit(d, q[at] + 8, s, on && v > 0); } }
    }
    setBit(d, AT.accSteps, s, ctl.get(`accent@${s}`) > 0);
    for (const [key, , at] of LANES) value(at, key, s);
  }
  return { data: d, other };
}
/** The rows under the grid: Accent, the effects, each part's motion; its switches only where the pattern uses them (all are in Pattern settings). */
export function controls(p) {
  const used = new Set((p?.events ?? []).map((e) => e.ctl)), onOff = { min: 0, max: 1, format: (v) => (v ? 'On' : 'Off') };
  return [
    { key: 'accent', label: 'Accent', ...onOff }, ...LANES.map(([key, label]) => ({ key, label, min: 0, max: 127 })),
    ...PART_NAMES.flatMap((name, n) => { const dest = p?.dests?.[n] ?? -1; return [{ key: `m${n}`, label: `${name} Motion: ${dest < 0 ? 'Off' : DESTS[dest]}`, min: 0, max: 127, format: (v) => valueText(dest, v) }, ...FLAGS.filter(([key]) => used.has(`${key}${n}`)).map(([key, label]) => ({ key: `${key}${n}`, label: `${name} ${label}`, ...onOff }))]; }),
  ];
}

// ------------------------------------------------------------------ songs
/** The song of 16 at place i, as the bytes of one song (head and events). */
export function songsOf(d) {
  let at = SONGS * SONG_HEAD;
  return upTo(SONGS).map((i) => { const n = 4 * eventsIn(d, i), s = new Uint8Array(SONG_HEAD + n); s.set(d.subarray(i * SONG_HEAD, (i + 1) * SONG_HEAD)); s.set(d.subarray(at, at + n), SONG_HEAD); at += n; return s; });
}
export function joinSongs(list) {
  const out = new Uint8Array(list.reduce((n, s) => n + s.length, 0)); let at = SONGS * SONG_HEAD;
  list.forEach((s, i) => { out.set(s.subarray(0, SONG_HEAD), i * SONG_HEAD); out.set(s.subarray(SONG_HEAD), at); at += s.length - SONG_HEAD; });
  return out;
}
export const EVENTS_MAX = 43704; // for all 16 songs together
export const songTempo = (d) => (d[0] << 8 | d[1]) / 128, songLength = (d) => d[2] + 1, eventsOf = (d) => (d.length - SONG_HEAD) / 4;
export function initSong() { const d = new Uint8Array(SONG_HEAD); d[0] = 60; return d; }
export const songWord = (d) => `${Math.round(songTempo(d) * 10) / 10} BPM, ${songLength(d)} position${d[2] ? 's' : ''}${eventsOf(d) ? `, ${eventsOf(d)} events` : ''}`;
/** Its positions with their events: { pattern, events: [[step, parameter, value]] } */
export const songSteps = (d) => {
  const steps = upTo(songLength(d)).map((i) => ({ pattern: d[6 + i] & 127, events: [] }));
  for (let o = SONG_HEAD; o < d.length; o += 4) steps[d[o]]?.events.push([d[o + 1], d[o + 2], d[o + 3]]);
  return steps;
};
/** Positions -> the song's bytes. old: its tempo and the rest stay. */
export function songBytes(steps, old) {
  const list = steps.slice(0, 256), all = list.flatMap((s, i) => (s.events ?? []).map((e) => [i, ...e])), d = new Uint8Array(SONG_HEAD + 4 * all.length);
  d.set(old.subarray(0, SONG_HEAD)); d[2] = Math.max(0, list.length - 1); d[4] = all.length >> 8; d[5] = all.length & 255;
  if (!list.length) d[6] = 0; list.forEach((s, i) => { d[6 + i] = s.pattern & 127; });
  all.forEach((e, k) => d.set(e, SONG_HEAD + 4 * k));
  return d;
}
const LIVE_WORDS = ['Pitch', 'Level', 'Filter', 'Pan', 'Effect', 'Roll', 'Reverse', 'Motion Seq'];
const EVENT_WORDS = { 0x60: 'Delay Depth', 0x61: 'Delay Time', 0x62: 'Effect Type', 0x63: 'Effect Edit 1', 0x64: 'Effect Edit 2', 0x65: 'Delay Motion Seq', 0x66: 'Delay BPM Sync', 0x67: 'Effect Motion Seq', 0x68: 'Accent Level', 0x69: 'Tempo, high part', 0x6a: 'Tempo, low part', 0x6b: 'Mutes 1-4, Audio In', 0x6c: 'Mutes 5-7B, Slice' };
/** What a song event does, by its parameter byte. */
export const eventName = (v) => (v >= 0x80 ? `Hit ${PART_NAMES[v & 127] ?? '?'}` : v < 0x58 ? `${PART_NAMES[v >> 3]} ${LIVE_WORDS[v & 7]}` : EVENT_WORDS[v] ?? `Parameter ${v}`);
export const EVENT_KINDS = [...upTo(PARTS).map((n) => 0x80 + n), ...upTo(0x58).filter((v) => v !== AUDIO * 8 + 6), ...Object.keys(EVENT_WORDS).map(Number)].map((v) => [v, eventName(v)]);

/** What an event's value is: [[value, text]] to choose from, 'parts' (a mute value), 'none' (a hit), or null: 0-127 as valueNote() shows it. */
export function eventChoices(kind) {
  if (kind >= 0x80) return 'none';
  if (kind === 0x6b || kind === 0x6c) return 'parts';
  if (kind === 0x62) return EFFECTS.map((x, i) => [i, x]);
  if (kind < 0x58 && (kind & 7) === 7) return MOTIONS;
  return kind < 0x58 && (kind & 7) > 3 || kind >= 0x65 && kind <= 0x67 ? ONOFF : null;
}
export const eventValue = (kind, v) => { const c = eventChoices(kind); return c === 'none' ? '' : c === 'parts' ? `${v & 0x40 ? 'Mute' : 'Solo'}: ${halfParts(kind).filter((_, b) => v >> b & 1).map((n) => PART_NAMES[n]).join(' ') || 'none'} sound` : c ? c.find(([x]) => x === v)?.[1] ?? String(v) : kind < 0x58 ? valueText([0, 1, 2, 3][kind & 7], v) : String(v); };

// mutes and solos, over two values. Bit 6 on (the Mute key): the parts whose bit is on sound. Off (the Solo key): only the parts
// whose bit is on sound, all of them when none is on.
const HALVES = [[0, 1, 2, 3, AUDIO], [4, 5, 6, 7, 8, SLICE]];
/** The two messages for the parts muted here. muted: 11 values, 0 or 1. */
export const muteValues = (muted) => HALVES.map((list, k) => [0x6b + k, list.reduce((v, n, b) => v | (muted[n] ? 0 : 1 << b), 0x40)]);
export const halfParts = (lsb) => HALVES[lsb - 0x6b];
/** muted: put in what the two values last heard mean. halves: [value of 6B, value of 6C]. */
export function mutesFrom(muted, halves) {
  const solo = halves.some((v) => !(v & 0x40) && v & 63);
  HALVES.forEach((list, k) => list.forEach((n, b) => { muted[n] = (halves[k] & 0x40 || solo) && !(halves[k] >> b & 1) ? 1 : 0; }));
}

// ------------------------------------------------------------------ global settings
export const SET_LIST = 64;
export function initGlobal() { const d = new Uint8Array(GLOBAL); d.set([0, 0, 0, ...NOTES]); for (const i of upTo(64)) d[SET_LIST + i] = i; return d; }
export const GLOBAL_PARAMS = [
  { key: 'channel', label: 'MIDI ch', group: 'MIDI', offset: 0, size: 1, options: upTo(16).map((i) => [i, String(i + 1)]), readOnly: true, help: 'Set on the unit: it keeps its own channel when it is sent this page.' },
  { key: 'clock', label: 'Clock', group: 'MIDI', offset: 14, size: 1, options: [[0, 'Int'], [1, 'Ext']], help: 'Ext: the unit follows the tempo, Start and Stop from MIDI.' },
  { key: 'metronome', label: 'Metronome', group: 'Unit', offset: 1, size: 1, options: [[0, 'oFF'], [1, 'r-0'], [2, 'r-1'], [3, 'r-2'], [4, 'on']], help: 'r-0 to r-2: only while recording, with 0 to 2 bars before it. Not kept at power-off.' },
  { key: 'audio', label: 'Audio In Mode', group: 'Unit', offset: 15, size: 1, options: [[0, 'Mono'], [1, 'Stereo']] },
  { key: 'protect', label: 'Protect', group: 'Unit', offset: 2, shift: 0, bits: 1, options: ONOFF, readOnly: true, help: 'Set on the unit: Shift and step key 16.' },
  ...PART_NAMES.map((name, n) => ({ key: `note${n}`, label: name, group: 'Note No.', offset: 3 + n, size: 1, min: 0, max: 127, control: 'number' })),
  ...upTo(64).map((i) => ({ key: `set${i}`, label: `Key ${i % 16 + 1}`, group: `Pattern Set ${(i >> 4) + 1}`, offset: SET_LIST + i, size: 1, options: upTo(PATTERNS).map((p) => [p, patternLabel(p)]), control: 'list' })),
];
export const notesIn = (d) => Array.from(d.subarray(3, 3 + PARTS));
