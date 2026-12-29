// TC Electronic G-Sharp (OS 1.3): messages, the numbers behind the knobs and the simulator. Proven with the unit's own OS in an emulator; see
// docs/devices/tcelectronic-gsharp.md.
//
// A preset is kept as it travels: 20 characters, the tap time (two bytes of seven bits, the low ones first), then ten knob values 0-127.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const MODEL = 0x57, NAME = 20, SIZE = 32, USERS = 99, TAP = [100, 3500];
/** The numbers of the values, as in type 22. A preset has 0-9 and the tap time. */
export const V = { gain: 0, effectsMix: 1, reverbMix: 2, effect: 3, timing: 4, feedback: 5, reverb: 6, preDelay: 7, decay: 8, color: 9, bypass: 10, routing: 11, killDry: 12, tap: 13, channel: 14, pedal: 15, editor: 16, effectsOn: 17, reverbOn: 18 }, VALUES = 19;
export const EFFECTS = ['Off', 'Dynamic Delay', 'Soft Delay', 'Tape Delay', 'Lo-Fi Delay', 'Clean Delay', 'Ping Pong Delay', 'Slapback Delay', 'Vintage Phaser', 'Smooth Phaser', 'Swell Tremolo', 'Hard Tremolo', 'Vibrato', 'Flanger', 'Lush Chorus', 'Soft Chorus'];
export const REVERBS = ['Off', 'TC Classic Hall', 'Pro Studio', 'Classic Spring', 'Vintage Spring', 'Plain Spring', 'Gold Plate', 'Silver Plate', 'Tin Plate', 'Ambience', 'Stomp', 'Club', 'Soft Room', 'Tiled Room', 'Church', 'Concert Hall'];
export const SLAPBACK = 7, isDelay = (t) => t >= 1 && t <= SLAPBACK, isTremolo = (t) => t === 10 || t === 11;

// ------------------------------------------------------------------ the numbers of the sound program
const between = (a, b, x) => a + (b - a) * x, half = (v, [a, b, c]) => (v < 64 ? between(a, b, v / 63) : between(b, c, (v - 64) / 63));
/** A list of [place, value]: straight lines between them. */
const curve = (l, x) => { const j = Math.max(1, l.findIndex(([at]) => at >= x)), [a, y] = l[j - 1], [b, z] = l[j]; return between(y, z, (x - a) / (b - a)); };
const SPEED = { 8: [24, 62, 156], 9: [24, 62, 156], 12: [132, 166, 193], 13: [0, 62, 156], 14: [0, 80, 132], 15: [0, 48, 132] };
/** The place of a speed in the table of the unit, 80 places for each factor of ten. */
export const speedCode = (t, v) => Math.trunc(0.5 + (isTremolo(t) ? (v < 32 ? 96 + 2 * v * 0.571428 : v < 64 ? 97.46 + 2 * v * 0.5397 : v < 96 ? 166 + (2 * v - 128) * 0.2857 : 171.82 + (2 * v - 128) * 0.1904) : half(v, SPEED[t])));
export const speedHz = (t, v) => 10 ** ((speedCode(t, v) - 104) / 80);
/** The time of a delay: the tap time counts, the knob makes it half to twice as long. The slapback has its own times. */
export const delayMs = (t, v, tap) => (t === SLAPBACK ? Math.trunc(0.5 + half(v, [50, 175, 300])) : clampTo(Math.trunc(0.5 + tap * (v < 61 ? 0.5 + (v * 0.5) / 63 : v < 68 ? 1 : 1 + (v - 64) / 63)), 100, 2460));
const DEPTH = { 8: [0, 75, 100], 9: [0, 75, 100], 12: [0, 6, 15], 13: [0, 50, 100], 14: [0, 20, 80], 15: [0, 50, 100] };
/** Feedback of a delay or depth of a modulation, in percent. */
export const amount = (t, v) => (isDelay(t) ? half(v, [0, 35, 100]) : isTremolo(t) ? (100 * v) / 127 : half(v, DEPTH[t]));
const DECAY = [[1.5, 15, 25], [2, 10, 30], [2, 7, 25], [0.5, 3, 3.5], [0.1, 3, 3.5], [0.2, 4, 9], [0.2, 0.5, 1.5], [0.4, 1.3, 3], [0.7, 0.8, 1.2], [0.2, 1.5, 8], [0.35, 2, 6], [1, 5, 12], null, null, [1, 3, 8]].map((l) => (l ? [[0, l[0]], [31, l[1]], [62, l[2]]] : [[0, 1.2], [10, 1.3], [19, 1.5], [25, 1.7], [31, 2], [37, 2.2], [43, 2.6], [62, 3.5]]));
const BIG = [[0, 0], [31, 100], [62, 300]], LATE = [[31, 40], [43, 100], [55, 200], [62, 300]], MID = [[0, 0], ...LATE], ROOM = [[0, 6], ...LATE], SMALL = [[0, 0], [31, 20], [55, 60], [62, 300]];
/** Pre delay of each reverb in ms, at the unit's own 44.1 kHz. */
const PRE = [BIG, BIG, [[0, 0], [31, 10], [62, 300]], MID, ROOM, BIG, SMALL, [[0, 0], [31, 10], [62, 200]], SMALL, [[0, 0], [31, 20], [62, 280]], ROOM, [[0, 0], [31, 40], [62, 260]], [[0, 0], [31, 10], [43, 50], [55, 100], [62, 300]], MID, MID], step = (v) => Math.min(62, v >> 1);
export const decaySeconds = (t, v) => curve(DECAY[t - 1], step(v)), preDelayMs = (t, v) => curve(PRE[t - 1], step(v));
/** Input gain in dB: for a guitar, and for the digital input. */
export const gainDb = (v) => -10 + Math.trunc(v < 64 ? v * 0.15873 + 0.5 : 10.5 + (v - 64) * 0.2222);
/** The knob position whose number is nearest to the wanted one. */
export const nearest = (f, want) => { let best = 0, off = Infinity; for (const v of range(128)) { const e = Math.abs(f(v) - want); if (e < off - 1e-9 || (v === 64 && e <= off + 1e-9)) { off = e; best = v; } } return best; };

// ------------------------------------------------------------------ the preset
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), (c) => (c < 32 || c > 126 ? 32 : c))).trim(), setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; }), 0); return d; };
/** Value i of a preset (0-9 or the tap time), within the limits: the OS does not check them. */
export const val = (d, i) => (i === V.tap ? clampTo(d[NAME] | d[NAME + 1] << 7, ...TAP) : i === V.effect || i === V.reverb ? d[22 + i] & 15 : d[22 + i] & 127);
export const setVal = (d, i, v) => { if (i === V.tap) { const t = clampTo(v, ...TAP); d[NAME] = t & 127; d[NAME + 1] = t >> 7; } else d[22 + i] = clampTo(v, 0, i === V.effect || i === V.reverb ? 15 : 127); return d; };
export function initPreset(name = 'Init') { const d = setName(new Uint8Array(SIZE), name); setVal(d, V.tap, 500); [64, 64, 64, 5, 64, 64, 1, 62, 62, 64].forEach((v, i) => setVal(d, i, v)); return d; }
/** The preset with nothing outside the limits. */
export const tidyPreset = (d) => { const out = setName(Uint8Array.from(d), String.fromCharCode(...d.slice(0, NAME))); [...range(10), V.tap].forEach((i) => setVal(out, i, val(d, i))); return out; };

// ------------------------------------------------------------------ the settings: all 19 values as two bytes each, as type 22 brings them
export const SETTINGS_SIZE = 2 * VALUES, setting = (d, i) => d[2 * i] | d[2 * i + 1] << 7, setSetting = (d, i, v) => { d[2 * i] = v & 127; d[2 * i + 1] = v >> 7 & 127; return d; };
export const initSettings = () => { const d = new Uint8Array(SETTINGS_SIZE); for (const [i, v] of [[V.gain, 64], [V.tap, 500], [V.channel, 1], [V.effectsOn, 127], [V.reverbOn, 127]]) setSetting(d, i, v); return d; };

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x20, 0x1f]; export const idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f, sum = (a) => a.reduce((x, v) => x + v, 0) & 127, msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]);
/** Preset n: 0 the sound in use, 1-99 stored at once. */
export const presetMessage = (id, n, d) => msg(id, 0x20, n & 127, n >> 7, ...d, sum(Array.from(d))), request = (id, n) => msg(id, 0x45, n & 127, n >> 7);
/** Values of the sound in use and of the unit: [[number, value], ...]. */
export const valueMessage = (id, l) => msg(id, 0x22, l.length, ...l.flatMap(([i, v]) => [i, v & 127, v >> 7])), requestValues = (id) => msg(id, 0x47, VALUES), settingsMessage = (id, d) => valueMessage(id, range(VALUES).map((i) => [i, setting(d, i)]));
export const refusal = (id) => Uint8Array.from([0xf0, 0x7e, id, 0x7e, 0, 0xf7]), isRefusal = (b) => b?.length === 6 && b[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x7e && b[4] === 0;
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: preset, ask, askValues, values, settings, factory, broken, other; id, n, data, values}. settings: all values at once. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], n = a[0] | a[1] << 7, broken = { what: 'broken', id };
  if (op === 0x45) return a.length === 2 ? { what: 'ask', id, n } : broken; if (op === 0x47) return { what: 'askValues', id }; if (op === 0x7e) return { what: 'factory', id };
  if (op === 0x20) return a.length === SIZE + 3 && n <= USERS && sum(a.slice(2, -1)) === a[a.length - 1] ? { what: 'preset', id, n, data: Uint8Array.from(a.slice(2, -1)) } : broken;
  if (op !== 0x22) return { what: 'other', id, op }; if (a.length !== 1 + 3 * a[0] || !a[0]) return broken;
  const values = range(a[0]).map((k) => [a[1 + 3 * k], a[2 + 3 * k] | a[3 + 3 * k] << 7]); if (values.some(([i]) => i >= VALUES)) return broken;
  if (!values.every(([i], k) => i === k) || values.length !== VALUES) return { what: 'values', id, values }; const data = new Uint8Array(SETTINGS_SIZE); for (const [i, v] of values) setSetting(data, i, v); return { what: 'settings', id, values, data };
}

// ------------------------------------------------------------------ simulator
const DEMO = [['Clean Echo', 5, 1], ['Slow Phaser', 8, 6], ['Soft Chorus', 15, 12], ['Tape and Spring', 3, 3], ['Swell', 10, 9], ['Jet', 13, 7], ['Slap', 7, 11], ['Wide Hall', 0, 15], ['Ping Pong', 6, 2], ['Lush', 14, 14], ['Vibrato Club', 12, 11], ['Dry Lo-Fi', 4, 0]];
export function demoPreset(n) { const [name, effect, reverb] = DEMO[n % DEMO.length], d = initPreset(name); setVal(d, V.effect, effect); setVal(d, V.reverb, reverb); setVal(d, V.tap, 300 + 20 * n); setVal(d, V.effectsMix, 40 + 2 * n); setVal(d, V.reverbMix, 50 + n); setVal(d, V.decay, 40 + 4 * n); return d; }
/** A unit for demo mode and the tests, by the rules that the OS follows. The first twelve places are full. */
export function simulate() {
  const st = { values: range(VALUES).map((i) => setting(initSettings(), i)), effect: 0, reverb: 0, places: range(USERS).map((i) => (i < 12 ? demoPreset(i) : null)) }, id = () => (st.values[V.channel] === 17 ? 0x7f : st.values[V.channel] - 1);
  const put = (i, v) => {
    if (i === V.effect) { st.effect = v & 15; st.values[V.effectsOn] = 127; } else if (i === V.reverb) { st.reverb = v & 15; st.values[V.reverbOn] = 127; } else st.values[i] = [V.bypass, V.routing, V.killDry, V.pedal, V.editor, V.effectsOn, V.reverbOn].includes(i) ? (v >= 0x3f ? 127 : 0) : v;
    if (i === V.tap && isTremolo(st.effect)) st.values[V.timing] = nearest((x) => Math.log(speedHz(st.effect, x)), Math.log(4000 / v)); // four waves for each tap
  };
  const load = (d) => { for (const i of [...range(9).map((k) => k + 1), V.tap]) if (i !== V.timing) put(i, val(d, i)); put(V.timing, val(d, V.timing)); }, now = (i) => (i === V.effect ? (st.values[V.effectsOn] ? st.effect : 0) : i === V.reverb ? (st.values[V.reverbOn] ? st.reverb : 0) : st.values[i]);
  const edit = () => { const d = setName(new Uint8Array(SIZE), ''); [...range(10), V.tap].forEach((i) => setVal(d, i, i === V.effect ? st.effect : i === V.reverb ? st.reverb : now(i))); return d; }; load(st.places[0]);
  return {
    state: st, edit, now,
    /** A knob of the panel: the unit reports it only in Editor Mode. */
    turn: (i, v) => { put(i, v); return st.values[V.editor] ? [valueMessage(id(), [[i, v]])] : []; },
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === id())) return [Uint8Array.from([0xf0, 0x7e, id(), 6, 2, 0, 0x20, 0x1f, MODEL, 0, 0, 0, 0, 0, 1, 3, 0xf7])];
      if ((b[0] & 0xf0) === 0xc0) { const d = st.places[b[1]]; if (d && !st.values[V.editor]) load(d); return []; } const m = b[0] === 0xf0 ? parse(b) : null; if (!m || (m.id !== id() && id() !== 0x7f)) return [];
      if (m.what === 'ask') { const d = !m.n ? edit() : st.places[m.n - 1]; return [d ? presetMessage(id(), m.n, d) : refusal(id())]; } if (m.what === 'askValues') return [valueMessage(id(), range(VALUES).map((i) => [i, now(i)]))];
      if (m.what === 'preset') { if (m.n) st.places[m.n - 1] = m.data; else load(m.data); } else if (m.values) for (const [i, v] of m.values) put(i, v); else if (m.what === 'broken') return [refusal(id())]; return [];
    },
  };
}
