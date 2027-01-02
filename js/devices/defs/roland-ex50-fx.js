// Roland E-X50 (OS 1.09): the equalizer and the effects of the microphone input, in the messages that the panel of the unit sends to its own engine
// (F0 00 20 2B 00 05 ..). The MIDI input takes the same messages. Names, ranges and values: the unit's own menu, run in an emulator
// (tools/roland/arr/ex50.py, step "menu"; tests/roland-ex50-emu.test.js). docs/devices/roland-ex50.md
/** An effect message: type 0 with a byte, type 1 with a value of 14 bits; then module, place, setting. */
export const fx = (...b) => [0xf0, 0, 0x20, 0x2b, 0, 5, ...b, 0xf7];
export const fxValue = (module, place, setting, v) => fx(1, module, place, setting, v >> 7, v & 127);

// ------------------------------------------------------------------ equalizer: seven bands; the unit has one page with six curves
export const EQ_NAMES = ['Piano', 'Pop', 'Rock', 'Class', 'Jazz', 'R&B'];
/** Settings 2 to 20 of the module for each curve: frequency in Hz, gain (64 = 0), width. */
export const EQ_CURVES = [
  [80, 64, 200, 64, 100, 500, 64, 100, 1000, 64, 100, 4000, 64, 100, 8000, 64, 100, 8000, 64],
  [250, 64, 800, 67, 40, 370, 57, 70, 780, 58, 600, 1050, 59, 600, 3200, 70, 600, 7320, 62],
  [120, 68, 500, 58, 70, 370, 57, 70, 780, 58, 600, 1050, 59, 600, 3200, 70, 600, 7320, 62],
  [200, 63, 500, 54, 300, 370, 55, 70, 780, 58, 600, 1050, 60, 600, 3200, 66, 600, 7320, 62],
  [250, 64, 500, 58, 100, 370, 57, 70, 780, 62, 600, 1050, 63, 600, 3200, 70, 600, 7320, 65],
  [60, 67, 150, 65, 70, 370, 61, 70, 780, 58, 600, 1050, 59, 600, 3200, 70, 600, 7320, 66],
];
export const eqMessages = (curve) => EQ_CURVES[curve].map((v, i) => fxValue(2, 0, i + 2, v));

// ------------------------------------------------------------------ microphone
const TYPES = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'GM Chorus 1', 'GM Chorus 2', 'Celeste 1', 'Celeste 2', 'Symphonic 1', 'Symphonic 2', 'Delay 1', 'Delay 2', 'Wah', 'Phaser', 'Distortion', 'Overdrive', 'Pan'].map((t, i) => [20 + i, t]);
/** The types from 32 on are modules of their own: [module, the setting that is its level]. */
const OTHER = { 32: [18, 15], 33: [8, 15], 34: [10, 9], 35: [9, 13], 36: [17, 15] }, typeBytes = (t) => (OTHER[t] ? [OTHER[t][0], 0] : [6, t]), levelAt = (t) => OTHER[t]?.[1] ?? 13;
export const DELAY_TIMES = [...Array.from({ length: 11 }, (_, i) => 200 * i), ...Array.from({ length: 16 }, (_, i) => 2500 + 500 * i), 12000, 14000, 16000]; // ms; the last three steps of the unit go round to short times
const FEEDBACK = Array.from({ length: 33 }, (_, i) => (i < 30 ? 63 + 2 * i : 92 + i)), nearest = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
export const MIC_SIZE = 11, micInit = () => Uint8Array.from([64, 64, 64, 10, 60, 31, 0, 0, 10, 14, 32]);
const LEVEL = { min: 0, max: 127, help: '127 is 32 on the unit' }, GAIN = { min: -10, max: 10, bias: 64, format: (v) => (v > 0 ? `+${v}` : String(v)) };
const reverbLevel = (d) => fxValue(4, 4, 8, d[4]), effectLevel = (d) => fxValue(4, 1, levelAt(d[5]), d[6]), both = (a, b, v) => [fxValue(4, 2, a, v), fxValue(4, 2, b, v)];
const time = (d) => both(5, 6, DELAY_TIMES[d[8]] ?? 0), feedback = (d) => both(10, 11, FEEDBACK[d[9]] ?? 0), delayLevel = (d) => [fxValue(4, 2, 18, d[10])];
const P = [], add = (group, key, label, offset, more) => P.push({ section: 'mic', group, key, label, offset, ...more });
[['Low', 5], ['Mid', 8], ['High', 14]].forEach(([t, at], i) => add('Tone', `mic${t.toLowerCase()}`, `${t} Gain`, i, { ...GAIN, send: (v) => [fxValue(4, 0, at, v + 64)] }));
// a new type comes with its own level (0 for reverbs and choruses), so the values of the page go with it
add('Reverb', 'mrev', 'Reverb Type', 3, { options: ['Hall 1', 'Hall 2', 'Hall 3', 'Hall 4', 'Piano Hall', 'Room 1', 'Room 2', 'Room 3', 'Church', 'Garage', 'Std. Hall'].map((t, i) => [i, t]), send: (_v, _c, d) => [fx(0, 4, 4, 4, d[3]), reverbLevel(d)] });
add('Reverb', 'mrevlev', 'Reverb Level', 4, { ...LEVEL, send: (_v, _c, d) => [reverbLevel(d)] });
add('Effect', 'mfx', 'Effect Type', 5, { options: TYPES, send: (_v, _c, d) => [fx(0, 4, 1, ...typeBytes(d[5])), effectLevel(d)] });
add('Effect', 'mfxlev', 'Effect Level', 6, { ...LEVEL, send: (_v, _c, d) => [effectLevel(d)] });
add('Delay', 'mdly', 'Delay Type', 7, { options: [[0, 'Delay'], [1, 'Pan Delay']], send: (_v, _c, d) => [fx(0, 4, 2, 5, d[7] ? 4 : 0), ...time(d), ...feedback(d), ...delayLevel(d)] });
add('Delay', 'mdlytime', 'Delay Time', 8, { min: 0, max: DELAY_TIMES.length - 1, format: (v) => `${DELAY_TIMES[v]} ms`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? nearest(DELAY_TIMES, /\ds\b|\d\s+s\b/i.test(t) ? v * 1000 : v) : null; }, send: (_v, _c, d) => time(d) });
add('Delay', 'mdlyfb', 'Feedback', 9, { min: 0, max: 32, send: (_v, _c, d) => feedback(d) });
add('Delay', 'mdlylev', 'Delay Level', 10, { ...LEVEL, send: (_v, _c, d) => delayLevel(d) });
export const MIC = P, micKey = new Map(P.map((p) => [p.key, p]));
/** The unit puts an equalizer before the microphone when it starts; the gains work in it. */
const TONE = fx(0, 4, 0, 13, 0);
export const micMessages = (d) => [TONE, ...['miclow', 'micmid', 'michigh', 'mrev', 'mfx', 'mdly'].flatMap((k) => { const p = micKey.get(k); return p.send(d[p.offset] - (p.bias ?? 0), {}, d); })];

/** What an effect message does to the microphone page `d`: the bytes after F0 00 20 2B 00 05. True if it was one for it. */
export function takeMic(d, b) {
  if (b[1] !== 4) return false; const [kind, , place, at] = b, v = kind ? b[4] * 128 + b[5] : b[4];
  if (!kind) {
    if (!place) d.fill(64, 0, 3); else if (place === 4 && at === 4 && v < 11) { d[3] = v; d[4] = 0; } else if (place === 2 && at === 5) d[7] = v === 4 ? 1 : 0;
    else if (place === 1) { const t = at === 6 ? v : Number(Object.keys(OTHER).find((k) => OTHER[k][0] === at && v === 0)); if (t >= 20 && t <= 36) { d[5] = t; d[6] = t < 32 ? 0 : 64; } }
    return true;
  }
  const low = Math.min(127, v); if (!place) { const i = [5, 8, 14].indexOf(at); if (i >= 0) d[i] = Math.max(54, Math.min(74, v)); }
  else if (place === 4 && at === 8) d[4] = low; else if (place === 1 && at === levelAt(d[5])) d[6] = low;
  else if (place === 2) { if (at === 5) d[8] = nearest(DELAY_TIMES, v); else if (at === 10) d[9] = nearest(FEEDBACK, v); else if (at === 18) d[10] = low; }
  return true;
}
