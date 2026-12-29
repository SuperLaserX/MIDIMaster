// Korg SV-1: the settings of what plays, the global settings, the tuning curve, and the messages. From the unit's own system program 1.3,
// run in an emulator (docs/devices/korg-sv1.md). A message carries one setting: F0 42 30 60 00, what to do, a group, a number, a value of 14 bits, F7.
import { FX, LISTS, BASE_NOTES } from './korg-sv1-fx.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const HEAD = [0xf0, 0x42, 0x30, 0x60, 0x00], FAMILY = 'korg-sv1', NAME = 17, SOUNDS = 36, FAVORITES = 8, PLACES = SOUNDS + FAVORITES;
export const FN = { set: 0x00, value: 0x01, ask: 0x02, reset: 0x20, run: 0x40, event: 0x41 };
/** Groups: what is selected and the effect types, the sound that plays, the whole unit, one for the settings of each effect. */
export const G = { edit: 0, sound: 1, unit: 2, pre: 6, amp: 7, cab: 9, mod: 10, rev: 11, total: 13 };
const low = (v) => [v & 127, (v >> 7) & 127];
export const isOurs = (b) => b?.length >= 9 && HEAD.every((x, i) => b[i] === x) && b[5] < 0x60 && b.at(-1) === 0xf7; // 60h and up: the SV-2
export const fnOf = (b) => (isOurs(b) ? b[5] : null);
export const is = (fn, g, i) => (b) => fnOf(b) === fn && (g === undefined || b[6] === g) && (i === undefined || (b[7] | (b[8] << 7)) === i);
const m = (fn, g, i, ...data) => [...HEAD, fn, g, ...low(i), ...data, 0xf7];
const chars = (t) => Array.from(t, (c) => c.charCodeAt(0) & 127);
export const M = {
  set: (g, i, v) => m(FN.set, g, i, ...low(v & 0x3fff)), value: (g, i, v) => m(FN.value, g, i, ...low(v & 0x3fff)), ask: (g, i) => m(FN.ask, g, i, 0, 0), run: (g, i) => m(FN.run, g, i, 0, 0),
  /** Names go with their length and an end mark: without either the unit takes rubbish. */
  text: (g, i, t, fn = FN.set) => m(fn, g, i, ...low(t.length), ...chars(t), 0),
  select: (n) => (n < SOUNDS ? M.set(G.edit, 52, n) : M.set(G.edit, 53, n - SOUNDS)),
};
/** The value in a message, as a number of 14 bits; signed: with its sign. */
export const valueOf = (b, signed) => { const v = b[9] | (b[10] << 7); return signed && v > 0x1fff ? v - 0x4000 : v; };
export const textOf = (b) => String.fromCharCode(...b.slice(11, -1)).split('\0')[0];
export const placeName = (n) => (n < SOUNDS ? `${Math.floor(n / 6) + 1}-${(n % 6) + 1}` : `Fav ${n - SOUNDS + 1}`);
export const BANKS = ['E.Piano 1', 'E.Piano 2', 'Clav', 'Piano', 'Organ', 'Other'];

// ---- the sound: words of 16 bits, then the name
export const SLOTS = [
  { key: 'pre', card: 'Pre-FX', g: G.pre, type: 54, on: 10, names: ['Comp', 'Boost', 'U-Vibe', 'Vibrato', 'Tremolo', 'Vox Wah'], fx: [171, 184, 173, 53, 178, 172], knobs: { 171: { 0: 'SPEED', 2: 'INTENSITY' }, 184: { 0: 'SPEED', 1: 'INTENSITY' }, 173: { 0: 'SPEED', 1: 'INTENSITY' }, 53: { 2: 'SPEED' }, 178: { 0: 'SPEED', 1: 'INTENSITY' }, 172: { 5: 'SPEED', 0: 'INTENSITY' } } },
  { key: 'amp', card: 'Amp model', g: G.amp, type: 55, on: 11, names: ['Amp1 Clean Combo', 'Amp2 California', 'Amp3 Tweed', 'Amp4 AC30', 'Amp5 Modded OD', 'Organ Amp'], fx: [185, 186, 187, 158, 188, 98], knobs: { 185: { 0: 'DRIVE' }, 186: { 0: 'DRIVE' }, 187: { 0: 'DRIVE' }, 158: { 4: 'DRIVE' }, 188: { 0: 'DRIVE' }, 98: { 1: 'DRIVE' } } },
  { key: 'cab', card: 'Cabinet', g: G.cab, type: 56, on: 12, names: LISTS.find((l) => l.length === 10), fx: Array(10).fill(190), knobs: {} },
  { key: 'mod', card: 'Modulation FX', g: G.mod, type: 57, on: 13, names: ['Chorus 1', 'Chorus 2', 'Phaser 1', 'Phaser 2', 'Flanger', 'Rotary'], fx: [176, 189, 174, 175, 177, 54], knobs: { 176: { 0: 'SPEED', 1: 'INTENSITY' }, 189: { 0: 'SPEED', 1: 'INTENSITY' }, 174: { 0: 'SPEED', 1: 'INTENSITY' }, 175: { 0: 'SPEED', 1: 'INTENSITY' }, 177: { 0: 'SPEED', 1: 'INTENSITY' }, 54: { 10: 'SPEED', 9: 'INTENSITY' } } },
  { key: 'rev', card: 'Reverb/Delay', g: G.rev, type: 58, on: 14, names: ['Room', 'Plate', 'Hall', 'Spring', 'Tape Echo', 'St. Delay'], fx: [182, 72, 70, 180, 179, 65], knobs: { 182: { 4: 'DEPTH' }, 72: { 7: 'DEPTH' }, 70: { 7: 'DEPTH' }, 180: { 4: 'DEPTH' }, 179: { 6: 'DEPTH' }, 65: { 10: 'DEPTH' } } },
  { key: 'total', card: 'Total FX', g: G.total, type: 59, on: 15, names: ['Stereo Limiter', 'Stereo Mastering Limiter'], fx: [2, 4], knobs: {} },
];
/** Settings of an effect that another setting here stands for: the type of the cabinet; the tempo, which needs more than 14 bits there. */
const ELSEWHERE = new Set(['190.2', '65.0']);
const WORD = { place: 0, type: 1, on: 7, pm: 13, bpm: 29, fx: 30 };
/** Words of the sound itself: [key, number in group 1]. */
const PM = [['eqBass', 4], ['eqMid', 5], ['eqTreble', 6], ['eqOn', 7], ['eqFreq', 8], ['curve', 9], ['touch', 17], ['fixed', 18], ['rxLevel', 20], ['rxMute', 21], ['rxFx', 22], ['rxBass', 23], ['rxMid', 24], ['rxTreble', 25], ['rxEqOn', 26], ['rxFreq', 27]];
const FXAT = {}; let words = WORD.fx;
for (const [id, [, ps]] of Object.entries(FX)) { FXAT[id] = words; words += ps.length; }
export const WORDS = words, SOUND = 2 * WORDS + NAME;
const get = (d, w) => { const v = (d[2 * w] << 8) | d[2 * w + 1]; return v > 32767 ? v - 65536 : v; }, set = (d, w, v) => { d[2 * w] = (v >> 8) & 255; d[2 * w + 1] = v & 255; };
export const placeOf = (d) => get(d, WORD.place), typeOf = (d, s) => get(d, WORD.type + s), fxOf = (d, s) => SLOTS[s].fx[typeOf(d, s)] ?? SLOTS[s].fx[0];
export const nameOf = (d) => String.fromCharCode(...d.slice(2 * WORDS)).split('\0')[0];
export const withName = (d, t) => { const o = Uint8Array.from(d); o.fill(0, 2 * WORDS); o.set(chars(String(t).slice(0, NAME)), 2 * WORDS); return o; };
export const withPlace = (d, n) => { const o = Uint8Array.from(d); set(o, WORD.place, n); return o; };

const list = (...t) => t.map((x, i) => [i, x]), sw = { options: list('Off', 'On'), control: 'switch' }, signed = (v) => (v > 0 ? `+${v}` : String(v)), half = (v) => `${v > 0 ? '+' : ''}${(v / 2).toFixed(1)}`;
export const SOURCES = ['Off', 'Gate1', 'Gate1+Dmpr', 'Gate2', 'Gate2+Dmpr', 'Note Numbr', 'Velocity', 'Exp Velocity', 'After Touch', 'JS X', 'JS+Y: #01', 'JS-Y: #02', 'Pedal: #04', 'FXCtrl1:#12', 'FXCtrl2:#13', 'Ribbon: #16', 'ValSldr:#18', 'SldrM5:#17', 'SldrM6:#19', 'SldrM7:#20', 'SldrM8:#21', 'SldrM5 [+]', 'SldrM6 [+]', 'SldrM7 [+]', 'SldrM8 [+]', 'Damper:#64', 'PrtaSW:#65', 'Sostenu:#66', 'Soft: #67', 'SW 1: #80', 'SW 2: #81', 'FootSW:#82', 'MIDI CC#83', 'XY +X: #85', 'XY -X: #86', 'XY +Y: #87', 'XY -Y: #88', 'Tempo'];
export const CURVES = ['Equal', 'Grand Piano 1 Stretch', 'Grand Piano 2 Stretch', 'Electric Piano Stretch', 'Electric Grand Stretch', 'Upright Stretch', 'User #1', 'User #2'];
export const TOUCH = ['Normal', 'Soft 1', 'Soft 2', 'Medium 1', 'Medium 2', 'Hard 1', 'Hard 2', 'Fixed'];
/** 100 Hz to 10 kHz in 166 steps, as the other Korg units with this equalizer show them. */
const FREQS = [...upTo(41).map((i) => 100 + 10 * i), ...upTo(25).map((i) => 520 + 20 * i), ...upTo(20).map((i) => 1050 + 50 * i), ...upTo(80).map((i) => 2100 + 100 * i)];
export const freqText = (v) => { const f = FREQS[v] ?? 0; return f < 1000 ? String(f) : f < 10000 ? `${(f / 1000).toFixed(2)}k` : '10.0k'; };
const textFor = (f, lo) => {
  if (f === 's') return { options: list(...SOURCES) }; if (f === 'b') return { options: list(...BASE_NOTES) };
  if (typeof f === 'number') { const l = LISTS[f], numeric = l.length > 12 && !/^x?\d+$/.test(l[1]) === false; return l.length <= 40 && !numeric ? { options: l.map((t, i) => [lo + i, t]), ...(l.length === 2 && l[0] === 'Off' ? { control: 'switch' } : {}) } : { format: (v) => l[v - lo] ?? String(v) }; }
  const [k, at, word] = Array.isArray(f) ? f : [f]; if (k === 'w') return { format: (v) => (v === 0 ? 'Dry' : v === 100 ? 'Wet' : `${v}: ${100 - v}`) };
  const plus = k[0] === '+', [div, dec, off] = (plus ? k.slice(1) : k).split('.').map(Number);
  return { format: (v) => (v === at ? word : `${plus && v + off >= 0 ? '+' : ''}${((v + off) / div).toFixed(dec)}`) };
};
const word = (w, min, max, x) => ({ offset: 2 * w, min, max, ...(min < 0 ? { signed: true } : {}), get: (d) => get(d, w), set: (d, v) => set(d, w, v), ...x });

/** The settings of an effect with names that stand alone: a source and its amount carry the name of the setting they move. */
function fxNames(ps) {
  let main = '', src = '', band = '';
  return ps.map((p) => {
    if (!p) return ''; let n = p[0]; const b = /^((?:Low|Mid\d|High|Band\d) )Cutoff/.exec(n); if (b) band = b[1];
    if (/^(Q|Gain \[dB\])$/.test(n) && band) return `${band}${n}`;
    if (/^(L|R) Delay Base Note$/.test(n)) { main = n[0]; return n; } if (/^(Times|Adjust \[%\])$/.test(n)) return `${main} Delay ${n}`;
    if (n === 'Src') { src = main.replace(/ \[.*\]/, ''); return `${src} Src`; } if (/^(Amt|Sw)( [LR])?$/.test(n)) return `${src} ${n}`; main = n; return n;
  });
}
const unique = (names) => names.map((n, i) => (names.indexOf(n) === i ? n : `${n} 2`));
export const SOUND_PARAMS = [];
{
  const P = (key, label, section, group, w, min, max, msg, x = {}) => SOUND_PARAMS.push({ key, label, section, group, ...word(w, min, max, x), msg });
  const pm = (key, label, group, min, max, x) => { const i = PM.findIndex(([k]) => k === key); P(key, label, 'sound', group, WORD.pm + i, min, max, [G.sound, PM[i][1]], x); };
  const eq = (a, group, x = {}) => { pm(`${a}On`, 'ON', group, 0, 1, { ...sw, ...x }); };
  eq('eq', 'Equalizer'); pm('eqBass', 'Bass', 'Equalizer', -36, 36, { format: half, unit: 'dB' }); pm('eqMid', 'Mid', 'Equalizer', -36, 36, { format: half, unit: 'dB' }); pm('eqFreq', 'Mid Frequency', 'Equalizer', 0, 165, { format: freqText, unit: 'Hz' }); pm('eqTreble', 'Treble', 'Equalizer', -36, 36, { format: half, unit: 'dB' });
  pm('touch', 'Touch', 'Keyboard', 0, 7, { options: list(...TOUCH) }); pm('fixed', 'Fixed velocity', 'Keyboard', 1, 127, { dynamic: (d) => ({ hidden: get(d, WORD.pm + 6) !== 7 }) });
  pm('curve', 'Tuning curve', 'Keyboard', 0, 7, { options: list(...CURVES), help: 'The page Tuning curve changes it key by key.' });
  pm('rxLevel', 'Volume', 'RX noise and layer', 0, 127); pm('rxMute', 'Mute', 'RX noise and layer', 0, 1, sw); pm('rxFx', 'Through the effects', 'RX noise and layer', 0, 1, sw);
  pm('rxEqOn', 'EQ', 'RX noise and layer', 0, 1, sw); pm('rxBass', 'Bass', 'RX noise and layer', -36, 36, { format: half, unit: 'dB' }); pm('rxMid', 'Mid', 'RX noise and layer', -36, 36, { format: half, unit: 'dB' }); pm('rxFreq', 'Mid Frequency', 'RX noise and layer', 0, 165, { format: freqText, unit: 'Hz' }); pm('rxTreble', 'Treble', 'RX noise and layer', -36, 36, { format: half, unit: 'dB' });
  SLOTS.forEach((s, i) => {
    P(`${s.key}On`, 'ON', 'effects', s.card, WORD.on + i, 0, 1, [G.sound, s.on], { ...sw });
    P(`${s.key}Type`, 'TYPE', 'effects', s.card, WORD.type + i, 0, s.names.length - 1, [G.edit, s.type], { options: list(...s.names), typeOf: i });
    if (s.key === 'rev') P('bpm', 'BPM', 'effects', s.card, WORD.bpm, 799, 6000, [G.edit, 66], { format: (v) => (v === 799 ? 'MIDI' : (v / 20).toFixed(2)), dynamic: (d) => ({ hidden: fxOf(d, i) !== 65 }), help: 'TAP on the panel. The lowest value follows MIDI Clock.' });
    for (const id of new Set(s.fx)) {
      const ps = FX[id][1], names = unique(fxNames(ps)); if (id === 98) { names[16] = 'Drive Src'; names[17] = 'Drive Amt'; } // the last pair, of half the range
      ps.forEach((p, k) => { if (!p || ELSEWHERE.has(`${id}.${k}`)) return;
        const [, lo, hi, , f] = p, u = /^(.*?) \[(.*)\]$/.exec(names[k]), knob = s.knobs[id]?.[k];
        P(`f${id}_${k}`, u ? u[1] : names[k], 'effects', s.card, FXAT[id] + k, lo, hi, [s.g, k], { ...textFor(f, lo), ...(u ? { unit: u[2] } : {}), ...(knob ? { help: `The ${knob} knob of the panel.` } : {}), dynamic: (d) => ({ hidden: fxOf(d, i) !== id }), fx: id });
      });
    }
  });
}
export const byMessage = (g, i, d) => SOUND_PARAMS.find((p) => p.msg[0] === g && p.msg[1] === i && (!p.fx || p.fx === fxOf(d, SLOTS.findIndex((s) => s.g === g))));
export const setting = (p, d) => M.set(p.msg[0], p.msg[1], p.get(d));

export function initSound(name = 'Init') {
  const d = new Uint8Array(SOUND), put = (k, v) => SOUND_PARAMS.find((p) => p.key === k).set(d, v);
  put('eqFreq', 90); put('rxFreq', 90); put('fixed', 100); put('rxLevel', 100); put('rxFx', 1); put('bpm', 2400);
  for (const [id, [, ps]] of Object.entries(FX)) ps.forEach((p, k) => p && set(d, FXAT[id] + k, p[3]));
  return withName(d, name);
}
/** Every setting that counts now, in the order the unit needs: the types first, as another type brings its own settings. */
export function soundMessages(d) {
  const live = SOUND_PARAMS.filter((p) => !p.dynamic?.(d).hidden || p.key === 'fixed'), types = live.filter((p) => p.typeOf !== undefined);
  return [...types, ...live.filter((p) => !types.includes(p))].map((p) => setting(p, d));
}
/** The settings of the effect in slot i. */
export const fxMessages = (d, i) => SOUND_PARAMS.filter((p) => p.fx === fxOf(d, i) && SLOTS[i].g === p.msg[0] || (p.key === 'bpm' && SLOTS[i].key === 'rev' && fxOf(d, i) === 65)).map((p) => setting(p, d));
/** The current place, or -1 where another is asked for: only the place that plays can be stored to. */
export const storeMessages = (d, n) => [M.select(n), ...soundMessages(d), M.set(G.sound, 0, -1), M.text(G.sound, 16, nameOf(d) || placeName(n))];
export const storesTo = (msgs) => { let at = null; const out = []; for (const b of msgs) { if (is(FN.set, G.edit, 52)(b)) at = valueOf(b); else if (is(FN.set, G.edit, 53)(b)) at = SOUNDS + valueOf(b); else if (is(FN.set, G.sound, 16)(b) || is(FN.run, G.sound, 1)(b)) out.push(at); } return out; };

/** What is asked for one sound: always the same list, as the unit answers a setting an effect does not have with -1. */
export const READS = [[G.edit, 52], [G.edit, 53], ...SLOTS.map((s) => [G.edit, s.type]), ...SLOTS.map((s) => [G.sound, s.on]), ...PM.map(([, i]) => [G.sound, i]), [G.edit, 66]];
export const MOST = Object.fromEntries(SLOTS.map((s) => [s.g, Math.max(...s.fx.map((id) => FX[id][1].length))]));
export const FXREADS = (d) => SLOTS.flatMap((s, i) => FX[fxOf(d, i)][1].map((p, k) => (p && !ELSEWHERE.has(`${fxOf(d, i)}.${k}`) ? [s.g, k] : null)).filter(Boolean));
/** Values (messages with 01 or 00) -> the sound, over `base`. Types count before the settings, wherever they stand. */
export function soundFrom(msgs, base = initSound()) {
  let d = Uint8Array.from(base), n = null; const vals = msgs.map((b) => Uint8Array.from(b)).filter((b) => [FN.set, FN.value].includes(fnOf(b)));
  const type = (b) => b[6] === G.edit && b[7] >= 54 && b[7] <= 59;
  for (const b of [...vals.filter(type), ...vals.filter((b) => !type(b))]) {
    const g = b[6], i = b[7] | (b[8] << 7);
    if (g === G.edit && (i === 52 || i === 53)) { const v = valueOf(b, true); if (v >= 0) n = i === 52 ? v : SOUNDS + v; continue; }
    if ((g === G.edit && i < PLACES) || (g === G.sound && i === 16)) { d = withName(d, textOf(b)); if (g === G.edit && n === null) n = i; continue; }
    const p = byMessage(g, i, d); if (!p) continue; const v = valueOf(b, p.min < 0); if (v >= p.min && v <= p.max) p.set(d, v);
  }
  return n === null ? d : withPlace(d, n);
}

// ---- the whole unit
const U = (key, label, group, at, min, max, msg, x = {}) => ({ key, label, group, offset: at, min, max, ...(min < 0 ? { signed: true, get: (d) => (d[at] > 127 ? d[at] - 256 : d[at]), set: (d, v) => { d[at] = v & 255; } } : {}), msg, ...x });
export const GLOBAL = 7, GLOBAL_PARAMS = [
  U('channel', 'MIDI channel', 'MIDI', 0, 0, 15, [G.edit, 61], { options: upTo(16).map((v) => [v, String(v + 1)]) }),
  U('local', 'Local', 'MIDI', 1, 0, 1, [G.unit, 15], { ...sw, help: 'Off: the keys play over MIDI only.' }),
  U('transpose', 'Transpose', 'Pitch', 2, -12, 12, [G.unit, 14], { format: signed, unit: 'semitones' }), U('tune', 'Master tune', 'Pitch', 3, -100, 100, [G.unit, 17], { format: signed, unit: 'cents' }),
];
export const initGlobal = () => Uint8Array.from([0, 1, 0, 0, 1, 3, 0]);
export const globalMessages = (d) => GLOBAL_PARAMS.map((p) => M.set(...p.msg, p.get ? p.get(d) : d[p.offset]));
export const VERSION = [62, 63, 64], versionOf = (d) => `${d[4]}.${d[5]}.${d[6]}`;
export function globalFrom(msgs, base) {
  const d = Uint8Array.from(base ?? initGlobal()); let any = false;
  for (const b of msgs) { if (![FN.set, FN.value].includes(fnOf(b))) continue; const p = GLOBAL_PARAMS.find((q) => q.msg[0] === b[6] && q.msg[1] === b[7]); if (p) { const v = valueOf(b, p.min < 0); if (v >= p.min && v <= p.max) { d[p.offset] = v & 255; any = true; } } const k = b[6] === G.edit ? VERSION.indexOf(b[7]) : -1; if (k >= 0) d[4 + k] = b[9]; }
  return any ? d : null;
}

// ---- the tuning curve in use: its number, a value of -99 to 99 cents for each of 88 keys, its name
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const LOWEST = 21, KEYS = 88, CURVE = 1 + KEYS + NAME, USER = [6, 7];
export const CURVE_PARAMS = upTo(KEYS).map((k) => ({ key: `k${k}`, label: `${NOTES[(k + LOWEST) % 12]}${Math.floor((k + LOWEST) / 12) - 1}`, group: 'Cents', offset: 1 + k, min: -99, max: 99, signed: true, format: signed, get: (d) => (d[1 + k] > 127 ? d[1 + k] - 256 : d[1 + k]), set: (d, v) => { d[1 + k] = v & 255; } }));
export const initCurve = () => { const d = new Uint8Array(CURVE); d[0] = 6; return withCurveName(d, 'My curve'); };
export const curveName = (d) => String.fromCharCode(...d.slice(1 + KEYS)).split('\0')[0];
export const withCurveName = (d, t) => { const o = Uint8Array.from(d); o.fill(0, 1 + KEYS); o.set(chars(String(t).slice(0, NAME)), 1 + KEYS); return o; };
export const keyMessages = (d, k) => [M.set(G.unit, 1, LOWEST + k), M.set(G.unit, 2, CURVE_PARAMS[k].get(d))];
export const curveMessages = (d) => upTo(KEYS).flatMap((k) => keyMessages(d, k));
/** The number first, always: the unit writes to address 0 and stops when it stores a curve without one. */
export const curveStore = (d, n) => { if (!USER.includes(n)) throw new Error('Only the user curves 1 and 2 can be stored.'); return [...curveMessages(d), M.set(G.unit, 4, n), M.text(G.unit, 5, curveName(d) || CURVES[n]), M.run(G.unit, 3)]; };
export function curveFrom(msgs, base = initCurve()) {
  const d = Uint8Array.from(base); let key = null, any = false, o = d;
  for (const b of msgs) { if (![FN.set, FN.value].includes(fnOf(b))) continue; if (b[6] === G.sound && b[7] === 9) o[0] = b[9] & 7; if (b[6] !== G.unit) continue; if (b[7] === 1) key = valueOf(b) - LOWEST; else if (b[7] === 2 && key >= 0 && key < KEYS && key !== null) { o[1 + key] = valueOf(b, true) & 255; any = true; } else if (b[7] === 4 && USER.includes(b[9])) o[0] = b[9]; else if (b[7] === 5) o = withCurveName(o, textOf(b)); }
  return any ? o : null;
}
