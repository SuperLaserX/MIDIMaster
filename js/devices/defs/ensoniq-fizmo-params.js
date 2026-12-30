// What the bytes of an Ensoniq Fizmo preset, sound and system block mean (docs/devices/ensoniq-fizmo.md). Offsets, ranges and
// value texts are those of the unit's own software; its display has four characters, so most settings are on no page of it.
//
// A preset is kept as the unit sends it with its four sounds (99Eh bytes):
//   000 preset (19Eh: parts at 1C, knobs, effects at 3C, arpeggiator at 15E)   19E + n*200h sound n (1F4h: settings at 20, layers at 8C, 140)
import { TEXTS, EFFECTS, REVERB, SHELL, ORDERS, FEELS, PATTERNS, WAVES } from './ensoniq-fizmo-fw.js';
import { CONTROLLERS, TUNINGS, CATEGORIES, GM_ALIAS } from './ensoniq-mr-fw.js';
import { shown, signed, num, list, upTo, SYNC, SOURCES as MR_SOURCES, DIVISIONS, CURVES, TRACK, KEY_LIST, BREAK, OFF_ON, CONTROL, bend, put16, s16, cents, keyName, putText, getText } from './ensoniq-mr-params.js';
export { putText, getText, keyName, put16, s16 };

export const PRESET_SIZE = 0x99e, OWN = 0x19e, SOUND_SIZE = 0x1f4, STRIDE = 0x200, SYSTEM_SIZE = 0x32;
export const SOUNDS_IN = 4, LAYERS = 2, LAYER = 0xb4, LAYER_AT = 0x8c, PROGRAM = 0x20, NAME = 8, NAME_LENGTH = 16;
export const soundAt = (n) => OWN + n * STRIDE;
export const PART_AT = 0x1c, KNOBS = { F: [0x22, 12], I: [0x23, 71], Z: [0x2a, 74], M: [0x2b, 79], O: [0x32, 78] };
export const FX = { mod: 0x40, shell: 0x6e, own: 0xae, chorus: 0x76, send: 0x7a, mix: 0x88, varMix: 0x124, reverb: 0x126, choice: 0x14a, variation: 0x14c, revVariation: 0x14d };
export const ARP = 0x15e, ARP_SIZE = 0x40;
const pan = (v) => (v ? `${v < 0 ? 'Left' : 'Right'} ${Math.abs(v)}` : 'Center');
const u16 = (d, o) => (d[o] << 8) | d[o + 1], u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const put32 = (d, o, v) => { put16(d, o, v >>> 16); put16(d, o + 2, v & 0xffff); };

// ------------------------------------------------------------------ effects
const split = {};
/** The text of an effect parameter's value: fmt is a list's number, 'sync', or decimals and unit ("1Hz"). */
export function effectText(fmt, v) {
  if (typeof fmt === 'number') { const [first, all] = TEXTS[fmt]; return (split[fmt] ??= all.split(';'))[v - first]?.trim() ?? String(v); }
  if (fmt === 'sync') return v < SYNC.length ? SYNC[v] : `${v - SYNC.length}ms`;
  const m = /^(\d?)(.*)$/.exec(fmt);
  return `${m[1] && m[1] !== '0' ? (v / 10 ** Number(m[1])).toFixed(Number(m[1])) : v}${m[2]}`;
}
const cache = new Map();
/** Range, format or choices of an effect parameter [name, min, max, fmt]. */
export function effectValue([, min, max, fmt]) {
  const key = `${min} ${max} ${fmt}`;
  if (!cache.has(key)) {
    const all = typeof fmt === 'number' && max - min < 64 ? upTo(max - min + 1).map((i) => [min + i, effectText(fmt, min + i)]) : null;
    cache.set(key, all && all.filter(([, t]) => !/\d/.test(t)).length * 2 >= max - min ? { min, max, options: all } : { options: null, ...shown((v) => effectText(fmt, v), min, max) });
  }
  return cache.get(key);
}
const find = (f, m) => EFFECTS.findIndex((e) => e[2] === f && e[3] === m);
/** The insert effect chosen; -1 for one the unit does not know (it then plays the first). */
export const insertOf = (d) => find(d[FX.choice], d[FX.choice + 1]);
/** Whether the preset's own values play, not one of the effect's variations. */
export const ownInsert = (d) => d[FX.variation] > 127;
export const ownReverb = (d) => d[FX.revVariation] > 127;
/** The effect's first variation as the preset's own values. */
function putOwn(d, e) {
  const fx = EFFECTS[e];
  put16(d, FX.own, fx[2]); put16(d, FX.own + 2, fx[3]); putText(d, FX.own + 4, fx[9]);
  for (let i = 0; i < 32; i++) put16(d, FX.own + 20 + 2 * i, fx[6][i] ?? 0);
  d[FX.mod] = fx[8][0]; d[FX.mod + 1] = fx[8][1];
  for (let i = 0; i < 4; i++) put16(d, FX.mod + 2 + 2 * i, fx[8][2 + i]);
  [FX.chorus, FX.send, FX.mix].forEach((o, i) => put16(d, o, fx[7][i]));
  put16(d, FX.varMix, fx[7][2]);
}
export function setInsert(d, e) {
  if (e < 0 || !EFFECTS[e]) return;
  d[FX.choice] = EFFECTS[e][2]; d[FX.choice + 1] = EFFECTS[e][3]; d[FX.variation] = 0;
  putOwn(d, e);
}
export function setVariation(d, v) {
  const e = insertOf(d), mix = u16(d, ownInsert(d) ? FX.mix : FX.varMix);
  if (v < 0 && e >= 0 && !agrees(d)) putOwn(d, e);
  put16(d, v < 0 ? FX.mix : FX.varMix, mix);
  d[FX.variation] = v < 0 ? 255 : v;
}
const agrees = (d) => u16(d, FX.own) === d[FX.choice] && u16(d, FX.own + 2) === d[FX.choice + 1];
/** The same preset as the unit can take it: with own values of another effect than the one chosen it reads wild memory and stops. */
export function safe(d) {
  if (!ownInsert(d) || insertOf(d) < 0 || agrees(d)) return d;
  const out = Uint8Array.from(d); putOwn(out, insertOf(out)); return out;
}
export function setReverbVariation(d, v) {
  if (v < 0 && u16(d, FX.reverb) !== 1) { put16(d, FX.reverb, 1); put16(d, FX.reverb + 2, 0); putText(d, FX.reverb + 4, REVERB[1][0]); REVERB[2].forEach((x, i) => put16(d, FX.reverb + 20 + 2 * i, x)); }
  d[FX.revVariation] = v < 0 ? 128 : v;
}
const OWN_VALUES = 'Own values';
function effectParams() {
  const out = [], add = (key, label, group, more) => out.push({ key, label, group, section: 'effects', ...more });
  const word = (key, label, group, o, spec, more = {}) => add(key, label, group, { ...effectValue(spec), get: (d) => s16(d, o), set: (d, v) => put16(d, o, v), spans: () => [[o, 2]], ...more });
  const G = 'Insert effect', mixAt = (d) => (ownInsert(d) ? FX.mix : FX.varMix);
  add('insert', 'Effect', G, { min: 0, max: EFFECTS.length - 1, options: EFFECTS.map((e, i) => [i, `${String(i + 1).padStart(2, '0')} ${e[0]} (${e[1]})`]), get: insertOf, set: (d, v) => { if (v !== insertOf(d)) setInsert(d, v); }, relayout: true,
    dynamic: (d) => (insertOf(d) < 0 ? { options: [[-1, 'Not known'], ...EFFECTS.map((e, i) => [i, `${String(i + 1).padStart(2, '0')} ${e[0]} (${e[1]})`])] } : {}),
    whole: true, help: 'In brackets as the display shows it.' });
  add('variation', 'Variation', G, { min: -1, max: 12, get: (d) => (ownInsert(d) ? -1 : d[FX.variation]), set: setVariation, relayout: true, options: [[-1, OWN_VALUES], ...upTo(13).map((v) => [v, String(v + 1)])],
    dynamic: (d) => ({ options: [[-1, OWN_VALUES], ...upTo(EFFECTS[insertOf(d)]?.[5] ?? 1).map((v) => [v, String(v + 1)])] }), whole: true,
    help: 'A variation of the unit, or settings kept in the preset. The settings show with Own values.' });
  add('inmix', 'Mix', G, { ...effectValue(SHELL[13]), get: (d) => s16(d, mixAt(d)), set: (d, v) => put16(d, mixAt(d), v), spans: (d) => [[mixAt(d), 2]], help: 'Dry to wet.' });
  const mine = (d) => ({ hidden: !ownInsert(d) });
  word('inrev', 'Reverb send', G, FX.send, SHELL[6], { dynamic: mine });
  for (let n = 0; n < Math.max(...EFFECTS.map((e) => e[4].length)); n++) {
    const o = FX.own + 20 + 2 * n;
    add(`fx${n + 1}`, `Parameter ${n + 1}`, G, { min: -32768, max: 32767, get: (d) => s16(d, o), set: (d, v) => put16(d, o, v), spans: () => [[o, 2]],
      dynamic: (d) => { const p = EFFECTS[insertOf(d)]?.[4][n]; return ownInsert(d) && p && p[0] !== 'Reserved' ? { label: p[0], ...effectValue(p) } : { hidden: true }; } });
  }
  const M = 'Insert modulation', aim = (d) => EFFECTS[insertOf(d)]?.[4][d[FX.mod + 1]];
  add('modsrc', 'Source', M, { offset: FX.mod, size: 1, options: list(SOURCES.slice(0, 23)), dynamic: mine });
  const range = (key, label, k, of) => word(key, label, M, FX.mod + 2 + 2 * k, ['', 0, 127, ''], { dynamic: (d) => (!ownInsert(d) ? { hidden: true } : of && aim(d) ? effectValue(aim(d)) : {}) });
  range('modsmin', 'Source from', 0); range('modsmax', 'Source to', 1);
  add('moddest', 'Destination', M, { offset: FX.mod + 1, size: 1, min: 0, max: 31, options: list(upTo(32).map(String)), relayout: true, spans: () => [[FX.mod + 1, 9]],
    set: (d, v) => { if (d[FX.mod + 1] === v) return; d[FX.mod + 1] = v; const p = aim(d); if (p) { put16(d, FX.mod + 6, p[1]); put16(d, FX.mod + 8, p[2]); } }, // (its message carries the new ends)
    dynamic: (d) => { const e = EFFECTS[insertOf(d)]; return e && ownInsert(d) ? { options: e[4].map((p, i) => [i, p[0]]).filter(([i, t]) => t !== 'Reserved' || i === d[FX.mod + 1]) } : { hidden: true }; } });
  range('moddmin', 'Destination from', 2, true); range('moddmax', 'Destination to', 3, true);

  const R = 'Reverb';
  add('revvar', 'Variation', R, { min: -1, max: 7, get: (d) => (ownReverb(d) ? -1 : d[FX.revVariation]), set: setReverbVariation, relayout: true, options: [[-1, OWN_VALUES], ...list(REVERB[1])], whole: true });
  const shell = (n, key, label, group, more) => word(key, label, group, FX.shell + 2 * n, SHELL[n], more);
  shell(27, 'revmix', 'Mix', R, { help: 'Dry to wet.' });
  REVERB[0].forEach((p, i) => word(`rev${i}`, p[0], R, FX.reverb + 20 + 2 * i, p, { dynamic: (d) => ({ hidden: !ownReverb(d) }) }));
  shell(8, 'light', 'LightReverb send', R); shell(9, 'medium', 'MediumReverb send', R); shell(10, 'wet', 'WetReverb send', R);
  const L = 'Effect levels', by = { help: 'Not on the panel.' };
  [[11, 'inin', 'Insert input'], [12, 'inout', 'Insert output'], [14, 'inbal', 'Insert wet balance'], [15, 'inbyp', 'Insert bypass'], [16, 'inmute', 'Insert mute'], [17, 'inpoint', 'Insert mutes its'],
    [25, 'revin', 'Reverb input'], [26, 'revout', 'Reverb output'], [28, 'revbal', 'Reverb wet balance'], [29, 'revbyp', 'Reverb bypass'], [30, 'revmute', 'Reverb mute'], [31, 'revpoint', 'Reverb mutes its'],
    [0, 'outin', 'Insert goes to'], [2, 'outrev', 'Reverb goes to'], [3, 'outdry', 'Dry bus goes to']].forEach(([n, key, label]) => shell(n, key, label, L, by));
  const C = 'Chorus bus'; // the unit skips the chorus of the preset
  [[4, 'chomix1', 'Insert to chorus', { ...by, dynamic: mine }], [5, 'chomix', 'Chorus bus mix'], [7, 'chorev', 'Chorus bus to reverb'], [18, 'choin', 'Chorus input'], [19, 'choout', 'Chorus output'], [20, 'chowet', 'Chorus mix'], [21, 'chobal', 'Chorus wet balance'], [22, 'chobyp', 'Chorus bypass'], [23, 'chomute', 'Chorus mute'], [24, 'chopoint', 'Chorus mutes its'], [1, 'outcho', 'Chorus goes to']]
    .forEach(([n, key, label, more]) => shell(n, key, label, C, more ?? by));
  return out;
}

// ------------------------------------------------------------------ waves
/** Waves of the unit in the order of its display: [value (number * 65536 + checksum), "nn NAME"]. */
export const WAVE_LIST = WAVES.map((x, i) => [parseInt(x.slice(0, 7), 16), `${String(i + 1).padStart(2, '0')} ${x.slice(7) || '(no name)'}`]);
const waveNames = new Map(WAVES.map((x) => [parseInt(x.slice(0, 7), 16), x.slice(7)]));
export const waveValue = (d, at) => ((d[at + 0x4c] << 24) | (d[at + 0x4d] << 16) | (d[at + 0x4f] << 8) | d[at + 0x4e]) >>> 0;
export const setWave = (d, at, v) => { d[at + 0x4c] = v >>> 24; d[at + 0x4d] = (v >>> 16) & 255; d[at + 0x4f] = (v >>> 8) & 255; d[at + 0x4e] = v & 255; };
export const waveName = (v) => waveNames.get(v) || (waveNames.has(v) ? `Wave ${WAVE_LIST.findIndex(([x]) => x === v) + 1}` : `Wave ${v >>> 16} (${(v & 0xffff).toString(16).padStart(4, '0')})`);

// ------------------------------------------------------------------ a sound
export const SOURCES = [...MR_SOURCES, 'PatchSel', 'Global LFO'];
export const SOURCE = Object.fromEntries(SOURCES.map((s, i) => [s, i]));
export const FILTERS = ['2 pole LP + 2 pole HP', '3 pole LP + 1 pole HP', '2 pole LP + 2 pole LP', '3 pole LP + 1 pole LP', 'Resonant 2 LP + 2 LP', 'Resonant 2 BP + 2 BP', 'Bypass'];
export const LFO_WAVES = ['Triangle', 'Sine + Tri', 'Sine', 'Positive Tri', 'Positive Sine', 'Sawtooth', 'Square', 'Positive Saw', 'Positive Ramp'];
const BUSES = list(['Insert', 'Chorus (LightReverb here)', 'LightReverb', 'MediumReverb', 'WetReverb', 'Dry']);
const PITCH = TUNINGS;
export const envGroup = (n, l, e) => `${n ? `Sound ${n} ` : ''}Layer ${l + 1} ENV${e} (${['pitch', 'filter', 'volume'][e - 1]})`;

/** Settings of a sound at byte `base`. n: 1 to 4 in a preset, 0 a sound by itself. */
export function soundParams(base, n) {
  const out = [], k = n ? `s${n}` : '', T = n ? `Sound ${n} ` : '';
  const S = n ? `sound${n}` : 'sound';
  const own = (key, label, o, more, group = `${T || 'Sound '}settings`) => out.push({ key: `${k}${key}`, label, group, section: S, offset: base + PROGRAM + o, size: 1, ...more });
  own('bus', 'FX bus', 0x1d, { options: [[255, 'As the layers'], ...BUSES], help: 'Instead of the bus of each layer.' });
  own('tuning', 'Pitch table', 0x18, { options: list(PITCH) }); // 19, 1A: bend ranges, not used: the unit always takes those of the system
  own('held', 'Pitch bend', 0x21, { shift: 0, bits: 1, options: [[0, 'All keys'], [1, 'Held keys only']], help: 'Counts when Pitch bend on the System page is set to As the sound.' });
  own('restrike', 'Voices a key', 0x22, { options: [[0, 'Default'], ...upTo(16).map((v) => [v + 1, String(v + 1)])], help: 'How many voices a layer keeps for one key struck again.' });
  own('category', 'Category', 0x23, { shift: 0, bits: 6, options: CATEGORIES.slice(0, 39).map((t, i) => [i, t]) }); own('pref', 'Marked as', 0x23, { shift: 6, bits: 2, options: list(['None', 'Demo sound', 'User sound', 'User and demo']) });
  own('alias', 'GM alias', 0x20, { options: list(GM_ALIAS), help: 'The General MIDI sound it stands for.' });
  for (let l = 0; l < LAYERS; l++) layerParams(out, base + LAYER_AT + l * LAYER, n, l, k, T);
  return out;
}
function layerParams(out, at, n, l, k, T) {
  const section = n ? `s${n}l${l + 1}` : `layer${l + 1}`, H = `${T}Layer ${l + 1}`;
  let G = H;
  const add = (key, label, o, more) => out.push({ key: `${k}l${l + 1}${key}`, label, group: G, section, ...(o === null ? {} : { offset: at + o, size: 1 }), ...more });
  const src = (key, label, o) => add(key, label, o, { options: list(SOURCES) }), amt = (key, label, o) => add(key, label, o, signed(-127, 127));
  add('on', 'Layer', 0x0a, { options: OFF_ON });
  add('vol', 'Volume', 0x15, { bits: 8, signed: true, ...shown((v) => `${v > 0 ? '+' : ''}${v}dB`, -72, 14) }); add('pan', 'Pan', 0x16, { bits: 8, signed: true, ...shown(pan, -64, 63) });
  add('bus', 'FX bus', 0x1d, { options: BUSES });
  add('delay', 'Delay', null, { min: 0, max: 0x3fff, get: (d) => u16(d, at + 0x13), set: (d, v) => put16(d, at + 0x13, v), spans: () => [[at + 0x13, 2]], help: 'Between the key and the layer.' });
  add('mono', 'Voices', 0x19, { options: [[0, 'Poly'], [1, 'Mono']] }); add('glide', 'Glide', 0x1a, { options: OFF_ON }); add('glidetime', 'Glide time', 0x1b, num(0, 127));
  add('bend', 'Pitch bend', 0x65, { shift: 0, bits: 1, options: OFF_ON }); add('sustain', 'Sustain pedal', 0x65, { shift: 1, bits: 1, options: OFF_ON });
  G = `${H} wave`;
  add('wave', 'Wave', null, { min: 0, max: 0xffffffff, options: WAVE_LIST, get: (d) => waveValue(d, at), set: (d, v) => setWave(d, at, v), spans: () => [[at + 0x4c, 4]], dynamic: (d) => { const v = waveValue(d, at); return waveNames.has(v) ? {} : { options: [...WAVE_LIST, [v, waveName(v)]] }; }, help: 'The number is the one on the display.' });
  add('start', 'Start', 0x53, { ...num(0, 127), help: 'Where in the wave a note starts: the place in a Transwave.' }); src('startsrc', 'Start mod source', 0x54); amt('startamt', 'Start mod amount', 0x55);
  add('back', 'Direction', 0x50, { options: [[0, 'Forward'], [1, 'Backward']] }); add('shift', 'Shift', 0x51, signed(-64, 63)); add('shiftmode', 'Shift mode', 0x52, { options: list(['Off', 'Shift All', 'Stretch', 'Pick One', 'Shift Vel']), help: 'Which part of the wave\'s samples each key plays.' });
  G = `${H} pitch`;
  add('semi', 'Semitone', 0x17, { bits: 8, signed: true, ...shown((v) => `${v > 0 ? '+' : ''}${v}st`, -64, 63) }); add('fine', 'Fine tune', 0x18, { bits: 8, signed: true, ...shown(cents, -127, 127) });
  add('track', 'Key track', 0x32, { bits: 8, signed: true, options: [...TRACK, [17, 'Pitch table']] });
  amt('pitchenv', 'ENV1 amount', 0x30); add('pitchlfo', 'LFO amount', 0x31, num(0, 127));
  src('pitchsrc', 'Mod source', 0x33); amt('pitchamt', 'Mod amount', 0x34); add('pitchrange', 'Mod range', 0x35, num(0, 64));
  G = `${H} filter`;
  add('filter', 'Filters', 0x37, { options: list(FILTERS) }); add('link', 'Link 1+2', 0x38, { options: OFF_ON, help: 'On: filter 2 follows the settings of filter 1.' });
  for (const [f, o] of [[1, 0x39], [2, 0x42]]) {
    add(`fc${f}`, `${f} Cutoff`, o, num(0, 127)); if (f === 1) add('q1', '1 Resonance', o + 1, { ...num(0, 50), help: 'Only the resonant filters have it.' }); /* 43, that of filter 2: not used */ add(`fc${f}env`, `${f} ENV2 amount`, o + 2, num(0, 127));
    src(`fc${f}src`, `${f} Mod source`, o + 3); amt(`fc${f}amt`, `${f} Mod amount`, o + 4);
    add(`fc${f}key`, `${f} Key track`, o + 5, { bits: 8, signed: true, options: TRACK }); add(`fc${f}break`, `${f} Key track centre`, o + 6, { options: BREAK.slice(0, 128) });
  }
  G = `${H} amplitude`;
  src('ampsrc', 'Volume mod source', 0x58); amt('ampamt', 'Volume mod amount', 0x59); src('pansrc', 'Pan mod source', 0x5a); amt('panamt', 'Pan mod amount', 0x5b);
  add('roll', 'Rolloff', 0x5e, { options: list(['Off', 'Below', 'Above']), help: 'Quieter below or above the key.' }); add('rollkey', 'Rolloff key', 0x5d, { options: BREAK.slice(0, 128) }); add('slope', 'Rolloff slope', 0x5c, shown((v) => `${v}dB/oct`, 0, 127));
  for (const [e, o] of [[1, 0x6c], [2, 0x80], [3, 0x94]]) {
    G = envGroup(n, l, e);
    ['t0', 'l1', 't1', 'l2', 't2', 'l3', 't3', 'l4', 't4'].forEach((x, i) => add(`e${e}${x}`, ['Attack time', 'Peak level', 'Decay 1 time', 'Break 1 level', 'Decay 2 time', 'Break 2 level', 'Decay 3 time', 'Sustain level', 'Release time'][i], o + 1 + i, num(0, x[0] === 't' ? 99 : 127)));
    add(`e${e}mode`, 'Mode', o + 13, { options: list(['Normal', 'Finish', 'Repeat']), help: 'Finish: plays to its end after the key is let go. Repeat: starts again from the peak while it is held.' });
    add(`e${e}lev`, 'Velocity to level', o + 10, num(0, 127)); add(`e${e}att`, 'Velocity to attack', o + 11, num(0, 99)); add(`e${e}curve`, 'Velocity curve', o + 14, { options: list(CURVES) });
    add(`e${e}key`, 'Key scaling', o + 12, num(0, 99)); amt(`e${e}rel`, 'Velocity to release', o);
  }
  G = `${H} LFO and noise`;
  add('lfowave', 'Wave', 0xa8, { options: list(LFO_WAVES) }); add('lforate', 'Rate', 0xaa, num(0, 99)); add('lfosync', 'Sync', 0xb2, { options: list(DIVISIONS), help: 'Normal: the rate. Else a note of the tempo.' });
  add('lfodepth', 'Depth', 0xa9, num(0, 127)); add('lfodelay', 'Delay', 0xab, num(0, 99)); add('lfophase', 'Phase', 0xac, { ...num(0, 127), help: 'Where it starts, with Restart on.' }); add('lforetrig', 'Restart', 0xb1, { options: OFF_ON, help: 'On: starts anew with each key.' });
  src('lfodsrc', 'Depth mod source', 0xad); amt('lfodamt', 'Depth mod amount', 0xae); src('lforsrc', 'Rate mod source', 0xaf); amt('lforamt', 'Rate mod amount', 0xb0);
  add('noise', 'Noise rate', 0x61, num(0, 127)); add('noisesync', 'Noise sync', 0x67, { options: list(DIVISIONS) });
  G = `${H} when it plays`;
  add('low', 'Lowest key', 0x10, { options: KEY_LIST }); add('high', 'Highest key', 0x0f, { options: KEY_LIST }); add('vlow', 'Lowest velocity', 0x12, num(0, 127)); add('vhigh', 'Highest velocity', 0x11, num(0, 127));
  add('trig', 'Starts on', 0x0e, { options: [[0x90, 'Key down'], [0x80, 'Key up']] });
  add('ctl', 'Controller', 0x0b, { options: upTo(121).map((v) => [v, CONTROL(v)]), help: 'The layer plays only while this controller is within the two limits.' }); add('clow', 'Controller from', 0x0d, num(0, 127)); add('chigh', 'Controller to', 0x0c, num(0, 127));
}

// ------------------------------------------------------------------ the preset
const RATES = [1536, 768, 384, 192, 96, 48, 32, 64, 128, 256, 512, 1024], RATE_TEXT = ['Whole', 'Half', 'Quarter', '8th', '16th', '32nd', '32nd triplet', '16th triplet', '8th triplet', 'Quarter triplet', 'Half triplet', 'Whole triplet'];
/** Steps of the arpeggiator: ticks and names, long to short (180h ticks to a quarter). */
const RATE_LIST = RATES.map((v, i) => [v, RATE_TEXT[i]]).sort((a, b) => b[0] - a[0]);
const NONE = 0xffff, orNone = (names, none) => [[NONE, none], ...names.map((t, i) => [i, `${String(i + 1).padStart(3, '0')} ${t}`])];
function arpParams() {
  const out = [];
  const add = (key, label, group, o, more) => out.push({ key: `a${key}`, label, group, section: 'arp', ...(o === null ? {} : { offset: ARP + o, size: 1 }), ...more });
  const word = (key, label, group, o, more) => add(key, label, group, null, { get: (d) => u16(d, ARP + o), set: (d, v) => put16(d, ARP + o, v), spans: () => [[ARP + o, 2]], ...more });
  const long = (key, label, group, o, more) => add(key, label, group, null, { get: (d) => u32(d, ARP + o), set: (d, v) => put32(d, ARP + o, v), spans: () => [[ARP + o, 4]], ...more });
  const flag = (key, label, group, o, help) => add(key, label, group, o, { options: OFF_ON, ...(help ? { help } : {}) });
  let G = 'Arpeggiator';
  add('on', 'Arpeggiator', G, 0x21, { shift: 1, bits: 1, options: OFF_ON }); add('auto', 'Starts with a key', G, 0x21, { shift: 0, bits: 1, options: OFF_ON, help: 'When the arpeggiator is off, a key switches it on.' });
  long('tempo', 'Tempo', G, 0x38, { ...shown((v) => `${v} bpm`, 25, 320) }); long('rate', 'Step', G, 0x34, { min: 1, max: 1536, options: RATE_LIST, dynamic: (d) => { const v = u32(d, ARP + 0x34); return RATES.includes(v) ? {} : { options: [...RATE_LIST, [v, `${v} ticks`]] }; } });
  flag('held', 'Hold', G, 0x01, 'Goes on after the keys are let go.'); flag('loop', 'Repeat', G, 0x00, 'Off: plays once.'); flag('sync', 'Wait for the beat', G, 0x03, 'Starts in time with the clock.');
  flag('bypass', 'Keyboard only', G, 0x02, 'On: the keys play as they are, without the arpeggiator.'); flag('thru', 'Hear the keys too', G, 0x08); flag('toggle', 'Keys switch on and off', G, 0x05, 'A key joins the arpeggio when pressed and leaves it when pressed again.');
  G = 'Notes';
  add('dir', 'Direction', G, 0x10, { options: list(['Up', 'Down', 'As played', 'As played, backwards']), help: 'Where it starts. Most order patterns set their own direction.' }); word('order', 'Order pattern', G, 0x28, { options: orNone(ORDERS, 'None'), help: 'Without one there is no arpeggio, only the phrase.' });
  flag('random', 'Random', G, 0x09); flag('norepeat', 'No note twice in a row', G, 0x0a);
  const oct = (min, max) => ({ min, max, options: upTo((max - min) / 12 + 1).map((i) => [min + 12 * i, `${Math.abs(min / 12 + i)} oct`]) });
  add('up', 'Octaves up', G, 0x11, oct(0, 48)); add('down', 'Octaves down', G, 0x12, { bits: 8, signed: true, ...oct(-48, 0) }); add('jump', 'Range step', G, 0x13, num(0, 48)); flag('centre', 'Centred', G, 0x20, 'Up and down around the keys played.');
  ['Minor 3rd', 'Major 3rd', '4th', '5th', 'Octave'].forEach((t, i) => flag(`add${i}`, `Add ${t}`, G, 0x0b + i, i ? undefined : 'With several of them, two notes at most sound.'));
  word('limit', 'Start over after', G, 0x24, { ...shown((v) => (v ? `${v} note${v === 1 ? '' : 's'}` : 'The whole pattern'), 0, 99) });
  add('low', 'Keys from', G, 0x14, { options: KEY_LIST }); add('high', 'Keys to', G, 0x15, { options: KEY_LIST, help: 'Keys outside play as they are.' }); add('olow', 'Plays from', G, 0x16, { options: KEY_LIST }); add('ohigh', 'Plays to', G, 0x17, { options: KEY_LIST, help: 'Notes beyond move by octaves.' });
  G = 'Feel';
  word('feel', 'Feel', G, 0x2a, { options: orNone(FEELS, 'Off') }); add('len', 'Note length', G, 0x23, shown((v) => `${Math.floor((v * 100) / 256)}%`, 2, 255)); word('delay', 'Start delay', G, 0x26, { ...shown((v) => `${v} ticks`, 0, 1536), help: 'Only counts when the clock is not running yet as the first key is pressed.' });
  add('touch', 'Velocity', G, 0x22, shown((v) => (v ? String(v) : 'As played'), 0, 127));
  G = 'Phrase';
  word('phrase', 'Phrase', G, 0x2c, { options: orNone(PATTERNS, 'None'), help: 'Plays beside the arpeggio: notes, or movements of the controllers.' });
  flag('transpose', 'Follows the lowest key', G, 0x06); flag('chord', 'Follows the chord', G, 0x07); flag('gate', 'Only where keys are held', G, 0x04, 'Each range of keys below plays only while one of its keys is held.');
  const zones = [[35, 40], [41, 50], [51, 60], [61, 69], [70, 78], [79, 85], [86, 91], [92, 98]], swap = [[0x83, 'Off'], [0x81, 'Key held, arpeggio'], [0x82, 'Key held, phrase'], ...upTo(128).map((v) => [v, `${keyName(v)}: key held`])];
  zones.forEach(([a, b], i) => add(`zone${i + 1}`, `${keyName(a)} to ${keyName(b)}`, G, 0x18 + i, { min: 0, max: 255, options: swap, dynamic: (d) => ({ hidden: !d[ARP + 4] }), help: 'Which note of the phrase the held key replaces.' }));
  return out;
}

const MODES = ['Off', 'Whole keyboard', 'Automatic split', 'Own range'];
export function presetParams() {
  const out = [], P = { section: 'preset' };
  for (const [k, [offset, cc]] of Object.entries(KNOBS)) out.push({ key: `knob${k}`, label: k, group: 'F I Z M O knobs', ...P, offset, size: 1, ...num(0, 127), help: `Controller ${cc}. What it changes is up to the sounds and the effect.` });
  out.push({ key: 'selected', label: 'Sound on the panel', group: 'Preset', ...P, offset: 0x1a, size: 1, options: upTo(4).map((v) => [v, `Sound ${v + 1}`]), help: 'The sound the panel edits.' });
  for (let n = 0; n < SOUNDS_IN; n++) {
    const o = PART_AT + 8 * n, G = `Sound ${n + 1} in the preset`, add = (key, label, more) => out.push({ key: `p${n + 1}${key}`, label, group: G, section: `sound${n + 1}`, ...more });
    add('on', 'Sound', { offset: 0x1b, size: 1, shift: n, bits: 1, options: OFF_ON });
    add('mode', 'Keys', { offset: o + 2, size: 1, options: list(MODES), relayout: true, help: 'Automatic split: the unit divides the keyboard among the sounds that are on.' });
    const range = (d) => ({ hidden: d[o + 2] !== 3 });
    add('low', 'Lowest key', { offset: o, size: 1, options: KEY_LIST, dynamic: range }); add('high', 'Highest key', { offset: o + 1, size: 1, options: KEY_LIST, dynamic: range });
    add('layers', 'Layers', { offset: o + 3, size: 1, options: [[1, '1'], [2, '2'], [3, '1 and 2']] });
    add('channel', 'MIDI channel', { readOnly: true, options: [[0, `Base channel + ${n + 2}`]], get: () => 0, set: () => {}, help: 'The base MIDI channel is on the System page.' });
    out.push(...soundParams(soundAt(n), n + 1));
  }
  return [...out, ...effectParams(), ...arpParams()];
}

// ------------------------------------------------------------------ the system
const FOOT = ['Off', 'Sustain', 'Sostenuto', 'SysCTRL1', 'SysCTRL2', 'SysCTRL3', 'SysCTRL4', 'Arpeggiator on / off', 'Arpeggiator hold', 'Tap tempo', 'Next preset', 'Previous preset'];
export function systemParams() {
  const out = [], add = (key, label, group, offset, more) => out.push({ key, label, group, offset, size: 1, ...more });
  const bit = (key, label, group, b, more) => add(key, label, group, 0x19, { shift: b, bits: 1, options: OFF_ON, ...more });
  const out3 = list(['Keyboard sounds only', 'Sounds and MIDI Out', 'MIDI Out only']);
  let G = 'Pitch';
  add('bendup', 'Pitch bend up', G, 0x0a, { bits: 8, signed: true, options: bend(true) }); add('benddown', 'Pitch bend down', G, 0x09, { bits: 8, signed: true, options: bend(false) });
  add('bendmode', 'Pitch bend', G, 0x1c, { options: [[0, 'As the sound'], [1, 'All keys'], [2, 'Held keys only']] });
  add('fine', 'Fine tuning', G, 0x0b, { bits: 8, signed: true, ...shown(cents, -128, 127) }); add('tuning', 'Pitch table', G, 0x0c, { options: list(PITCH).slice(0, 45), help: 'Not on the panel.' });
  G = 'Clock and arpeggiator';
  add('clock', 'Clock', G, 0x10, { options: [[0, 'Internal'], [1, 'MIDI']] }); add('sendclock', 'Send clock', G, 0x28, { options: OFF_ON });
  add('tempo', 'Tempo', G, null, { ...shown((v) => `${v} bpm`, 25, 320), get: (d) => u16(d, 0x0e), set: (d, v) => put16(d, 0x0e, v), spans: () => [[0x0e, 2]] });
  add('arptempo', 'Tempo of', G, 0x2f, { options: [[0, 'The preset'], [1, 'The panel']] }); add('arpout', 'Arpeggiator plays', G, 0x2d, { options: out3.map(([v, t]) => [v, t.replace('Keyboard sounds', 'Sounds')]) });
  add('arpkeys', 'Keyboard only', G, 0x2e, { options: list(['Off', 'On', 'As the preset', 'As the panel', 'While the arpeggiator is off']), help: 'On: the keys play without the arpeggiator.' });
  G = 'MIDI';
  add('channel', 'Base MIDI channel', G, 0x2c, { options: upTo(16).map((v) => [v, String(v + 1)]) }); add('out', 'Keyboard plays', G, 0x2b, { options: out3.map(([v, t]) => [v, t.replace('Keyboard sounds', 'Sounds')]) });
  bit('pc', 'Receive program change', G, 2); bit('resetctl', 'Receive reset controllers', G, 6); bit('notesoff', 'Receive all notes off', G, 0); bit('nrpn', 'Send NRPN', G, 7, { help: 'The panel sends what it changes as NRPN.' });
  bit('reset', 'Reset sound settings', G, 3, { help: 'On: a sound selected starts with its MIDI settings at their normal values.' });
  bit('sysex', 'SysEx', G, 1, { readOnly: true, help: 'Off stops everything between this editor and the unit, so it is changed on the unit only.' });
  add('device', 'SysEx device ID', G, 0x1a, { options: upTo(128).map((v) => [v, String(v)]), readOnly: true, help: 'Changed on the unit only: with another number it no longer answers this editor. The number on the Connect page must be the same.' });
  add('dumpdelay', 'Pause between dumps', G, 0x0d, { options: upTo(4).map((v) => [v, String(v)]), help: 'Longer for slow receivers.' });
  G = 'Controllers';
  for (let i = 0; i < 4; i++) add(`ctrl${i + 1}`, `SysCTRL${i + 1}`, G, 0x15 + i, { options: list(CONTROLLERS.slice(0, 120).map((x) => x.replace(/ *#/, ' #'))) });
  G = 'Keyboard, pedals, input';
  add('touch', 'Touch curve', G, 0x1e, { options: list(['1', '2', '3', '4', 'Always 64', 'Always 127']) });
  add('foot1', 'Foot switch 1', G, 0x21, { options: list(FOOT) }); add('foot2', 'Foot switch 2', G, 0x22, { options: list(FOOT) });
  add('linein', 'Line in to the insert effect', G, 0x11, { options: OFF_ON, help: 'For the Vocoder and the other effects.' });
  return out;
}
export const effectName = (e) => EFFECTS[e]?.[0] ?? '';
