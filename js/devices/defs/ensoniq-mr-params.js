// What the bytes of an Ensoniq MR-Rack, MR-61, MR-76 and ZR-76 sound, drum kit, performance and system block mean, and how
// the units show them. Offsets, ranges and value texts of performances, kits, effects and the system are the units' own
// (docs/devices/ensoniq-mrrack.md); a sound's layers are on no page of the units: their names are those of Ensoniq's document.
//
// A sound on the wire has as many layers as it uses (up to 16) and an insert effect or none. Here it always has the same size:
//   000 program settings (24h)   024 number of layers   025 an insert effect (0/1)   030 insert effect (6Ah)   0A0 16 layers of B4h
import { programList } from '../generic/program-list.js';
import { TEXTS, EFFECTS, CHORUS, REVERB, TUNINGS, CONTROLLERS, AUDITIONS, FOOT, CATEGORIES, GM_ALIAS, WAVES, SOUNDS, SOUNDS_RACK, SOUNDS_KEYS } from './ensoniq-mr-fw.js';

export const SOUND_SIZE = 0xbe0, LAYERS = 16, LAYER = 0xb4, COUNT = 0x24, HAS_INSERT = 0x25, INSERT = 0x30, INSERT_SIZE = 0x6a, LAYER_AT = 0xa0;
export const KIT_SIZE = 412, KEYS = 64, FIRST_KEY = 35, KEY_AT = 0x1c, KEY_SIZE = 6;
export const PERF_SIZE = 1398, PARTS = 16, PART_AT = 0x2c, PART = 42, FX = 0x2cc, EDIT_KIT = 0x3da;
export const NAME = 8, NAME_LENGTH = 11;
export const layerAt = (n) => LAYER_AT + n * LAYER;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (names, first = 0) => names.map((n, i) => [first + i, n]);

// ------------------------------------------------------------------ text shown
const sign = (v) => (v > 0 ? `+${v}` : String(v));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`; // 60 is C4
export const cents = (v) => `${sign(Math.trunc((v * 50) / 128) || 0)}cents`;
const DELAYS = upTo(128).map((v) => (v <= 50 ? v : v <= 100 ? 50 + 5 * (v - 50) : v <= 104 ? 300 + 25 * (v - 100) : v <= 114 ? 400 + 50 * (v - 104) : v <= 125 ? 900 + 100 * (v - 114) : 2000 + 250 * (v - 125)));
const pan = (v) => (v ? `${v < 0 ? 'Left' : 'Right'} ${sign(v)}` : 'Center');
/** A number typed, however it is shown: the value whose text is nearest. */
const near = (show, min, max) => (t) => {
  const s = String(t).trim().toLowerCase(), num = (x) => { const m = /-?\d+(\.\d+)?/.exec(x); return m ? Number(m[0]) * (/khz/i.test(x) || /\ds$/i.test(x.trim()) ? 1000 : /us/i.test(x) ? 0.001 : 1) : null; };
  let best = min, gap = Infinity;
  for (let v = min; v <= max; v++) {
    const x = String(show(v));
    if (x.trim().toLowerCase() === s) return v;
    const a = num(x), b = num(s), d = a === null || b === null ? Infinity : Math.abs(a - b);
    if (d < gap) { gap = d; best = v; }
  }
  return best;
};
const shown = (show, min, max) => ({ min, max, format: (v) => String(show(v)), parse: near(show, min, max) });
const plusMinus = (min, max) => shown(sign, min, max);

// ------------------------------------------------------------------ effects
const SYNC = ['1/1 Sys', '1/1T Sys', '1/2 Sys', '1/2T Sys', '1/4 Sys', '1/4T Sys', '1/8 Sys', '1/8T Sys', '1/16 Sys', '1/16T Sys', '1/32 Sys'];
/** The text of an effect parameter's value: fmt is a list's number, 'sync', or decimals and unit ("1Hz"), + with a sign. */
export function effectText(fmt, v) {
  if (typeof fmt === 'number') { const [first, all] = TEXTS[fmt]; return (split[fmt] ??= all.split(';'))[v - first]?.trim() ?? String(v); }
  if (fmt === 'sync') return v < SYNC.length ? SYNC[v] : `${v - SYNC.length}ms`;
  const m = /^(\+?)(\d?)(.*)$/.exec(fmt), n = m[2] && m[2] !== '0' ? (v / 10 ** Number(m[2])).toFixed(Number(m[2])) : String(v);
  return `${m[1] && v > 0 ? '+' : ''}${n}${m[3]}`;
}
const split = {};
const cache = new Map();
/** Range, format or choices of an effect parameter [name, min, max, fmt]. */
export function effectValue([, min, max, fmt]) {
  const key = `${min} ${max} ${fmt}`;
  if (cache.has(key)) return cache.get(key);
  const words = typeof fmt === 'number' && max - min < 64 && upTo(max - min + 1).filter((i) => !/\d/.test(effectText(fmt, min + i))).length * 2 >= max - min;
  const out = words ? { min, max, options: upTo(max - min + 1).map((i) => [min + i, effectText(fmt, min + i)]) } : { options: null, ...shown((v) => effectText(fmt, v), min, max) };
  cache.set(key, out);
  return out;
}
export const effectAt = (d, at) => { const f = (d[at] << 8) | d[at + 1], m = (d[at + 2] << 8) | d[at + 3]; return EFFECTS.findIndex((e) => e[1] === f && e[2] === m); };
const s16 = (d, at) => (((d[at] << 8) | d[at + 1]) << 16) >> 16;
const put16 = (d, at, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; };
export const putText = (d, at, text, size = 16) => { for (let i = 0; i < size; i++) d[at + i] = i < text.length ? text.charCodeAt(i) & 127 : 0; };
export const getText = (d, at, size = NAME_LENGTH) => { let s = ''; for (let i = 0; i < size && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s.trimEnd(); };
// the unit's own name of an effect: an arrow is a character of its display
const wireName = (e) => e[0].replaceAll('\u2192', '~');
/** Insert effect e with its first preset: at = its family word; mod = the modulation bytes; mix = [chorus, reverb, input] places. */
function putEffect(d, at, e, mod, mix, count) {
  const fx = EFFECTS[e];
  put16(d, at, fx[1]); put16(d, at + 2, fx[2]); putText(d, at + 4, wireName(fx));
  for (let i = 0; i < 32; i++) put16(d, at + 20 + 2 * i, fx[5][i] ?? 0);
  d[mod] = fx[7][0]; d[mod + 1] = fx[7][1];
  for (let i = 0; i < 4; i++) put16(d, mod + 2 + 2 * i, fx[7][2 + i]);
  mix.forEach((o, i) => { d[o] = fx[6][i]; });
  if (count !== undefined) d[count] = fx[3].length;
}
const INS = INSERT;
export function setSoundInsert(d, e) {
  if (e < 0) { d[HAS_INSERT] = 0; d.fill(0, INS, INS + INSERT_SIZE); return; }
  d[HAS_INSERT] = 1;
  put16(d, INS, 0); put16(d, INS + 2, 0x2a + 2 * EFFECTS[e][3].length); putText(d, INS + 4, 'IFX1', 4);
  putEffect(d, INS + 0x16, e, INS + 8, [INS + 0x12, INS + 0x13, INS + 0x14], INS + 0x15);
}
export const setPerfInsert = (d, e) => putEffect(d, FX + 0x72, e, FX + 4, [FX + 0x3b, FX + 0x3f, FX + 0x4d]);
export const soundInsert = (d) => (d[HAS_INSERT] ? effectAt(d, INS + 0x16) : -1);
export const perfInsert = (d) => effectAt(d, FX + 0x72);

const MOD_SOURCES = () => list(TEXTS[34][1].split(';'));
/** The insert effect's parameters. o: { at: family word, mod, mix: [[label, offset, fmt]...], which(d), set(d, e), none, sub }
 * Dest Min and Max of a time or rate start after the tempo values: every unit of the line shows and uses a lower one as the first after them. */
function insertParams(o, common) {
  const out = [], G = 'Insert effect', there = (d) => o.which(d) >= 0;
  const add = (key, label, group, more) => out.push({ key, label, group, ...common, ...more });
  add('insert', 'Insert effect', G, { min: o.none ? -1 : 0, max: 39, options: [...(o.none ? [[-1, 'None']] : []), ...EFFECTS.map((e, i) => [i, `${String(i + 1).padStart(2, '0')} ${e[0]}`])], get: o.which, set: (d, v) => { if (v !== o.which(d)) o.set(d, v); }, relayout: true, whole: true, help: 'Another effect starts with its own first preset.' });
  for (const [key, label, offset, fmt] of o.mix) add(key, label, G, { offset, size: 1, ...effectValue(['', 0, 127, fmt]), dynamic: (d) => ({ hidden: !there(d) }), word: o.words });
  const place = (n, d) => { const e = EFFECTS[o.which(d)]; return e && n < e[4].length ? e[4][n] : null; };
  const slot = (n, group, where) => add(`${group === G ? 'fx' : 'fxh'}${n + 1}`, `Parameter ${n + 1}`, group, {
    min: -32768, max: 32767, get: (d) => { const i = where(n, d); return i === null ? 0 : s16(d, o.at + 20 + 2 * i); }, set: (d, v) => { const i = where(n, d); if (i !== null) put16(d, o.at + 20 + 2 * i, v); },
    spot: (d) => { const i = where(n, d); return i === null ? null : o.at + 20 + 2 * i; },
    dynamic: (d) => { const i = where(n, d); if (i === null) return { hidden: true }; const p = EFFECTS[o.which(d)][3][i]; return { label: p[0], ...effectValue(p) }; },
  });
  for (let n = 0; n < Math.max(...EFFECTS.map((e) => e[4].length)); n++) slot(n, G, place);
  const rest = (n, d) => { const e = EFFECTS[o.which(d)]; return e ? upTo(e[3].length).filter((i) => !e[4].includes(i))[n] ?? null : null; };
  for (let n = 0; n < Math.max(...EFFECTS.map((e) => e[3].length - e[4].length)); n++) slot(n, HIDDEN, rest);
  const M = 'Insert modulation', aim = (d) => EFFECTS[o.which(d)]?.[3][d[o.mod + 1]];
  add('modsrc', 'Mod Src', M, { offset: o.mod, size: 1, options: MOD_SOURCES(), dynamic: (d) => ({ hidden: !there(d) }) });
  const reach = (p) => (/Sys$/.test(effectText(p[3], 0)) ? [p[0], SYNC.length, p[2], p[3]] : p);
  const range = (key, label, k, of) => add(key, label, M, { offset: o.mod + 2 + 2 * k, size: 2, bits: 16, signed: true, get: (d) => { const v = s16(d, o.mod + 2 + 2 * k), p = of && there(d) && aim(d); return p ? Math.max(v, reach(p)[1]) : v; }, set: (d, v) => put16(d, o.mod + 2 + 2 * k, v), min: 0, max: 127, spot: () => o.mod + 2 + 2 * k,
    dynamic: (d) => (!there(d) ? { hidden: true } : of ? (aim(d) ? effectValue(reach(aim(d))) : {}) : {}) });
  range('modsmin', 'Mod Src Min', 0); range('modsmax', 'Mod Src Max', 1);
  add('moddest', 'Dest', M, { offset: o.mod + 1, size: 1, min: 0, max: 31, options: list(upTo(32).map(String)), relayout: true,
    spans: () => [[o.mod + 1, 1], [o.mod + 6, 4]],
    set: (d, v) => { if (d[o.mod + 1] === v) return; d[o.mod + 1] = v; const p = aim(d); if (p) { put16(d, o.mod + 6, reach(p)[1]); put16(d, o.mod + 8, p[2]); } }, // (its messages carry the new ends)
    dynamic: (d) => { const e = EFFECTS[o.which(d)]; return e ? { options: [...e[4]].map((i) => [i, e[3][i][0]]).concat(e[4].includes(d[o.mod + 1]) ? [] : [[d[o.mod + 1], e[3][d[o.mod + 1]]?.[0] ?? `Parameter ${d[o.mod + 1]}`]]) } : { hidden: true }; } });
  range('moddmin', 'Dest Min', 2, true); range('moddmax', 'Dest Max', 3, true);
  return out;
}
export const HIDDEN = 'Insert effect, not on the panel';

// ------------------------------------------------------------------ waves: number, checksum
/** Waves by class of a model: [label, [[value, name], ...]]; value = number * 65536 + checksum. */
function waveClasses(keys) {
  const out = [];
  const read = (n, prefix) => { for (const [c, text] of Object.entries(WAVES[n][1])) out.push([`${prefix}${c}`, text.split('|').map((x) => [parseInt(x.slice(0, 7), 16), x.slice(7)])]); };
  read(0, ''); read(2, keys ? 'Drums: ' : 'EXP-2 Drum: '); read(1, 'EXP-1 World: '); read(3, 'EXP-3 Urban: ');
  return out;
}
export const CLASSES = { rack: waveClasses(false), keys: waveClasses(true) };
export const BUILT_IN = { rack: Object.keys(WAVES[0][1]).length, keys: Object.keys(WAVES[0][1]).length + Object.keys(WAVES[2][1]).length };
const waveIndex = new Map(), waveNames = new Map();
CLASSES.rack.forEach(([, w], c) => w.forEach(([v, n]) => { if (!waveIndex.has(v)) { waveIndex.set(v, c); waveNames.set(v, n); } }));
export const waveValue = (d, at) => ((d[at + 0x4c] << 24) | (d[at + 0x4d] << 16) | (d[at + 0x4f] << 8) | d[at + 0x4e]) >>> 0;
export const setWave = (d, at, v) => { d[at + 0x4c] = v >>> 24; d[at + 0x4d] = (v >>> 16) & 255; d[at + 0x4f] = (v >>> 8) & 255; d[at + 0x4e] = v & 255; };
export const classOf = (v) => waveIndex.get(v) ?? -1;
export const waveName = (v) => waveNames.get(v) ?? `Wave ${v >>> 16} (${(v & 0xffff).toString(16).padStart(4, '0')})`;

// ------------------------------------------------------------------ a layer
const SOURCES = ['Off', 'Full Amount', 'LFO', 'Stepped noise', 'Smooth noise', 'ENV1', 'ENV2', 'ENV3', 'Velocity', 'Vel+Press', 'MIDIKey', 'Keyboard', 'Pressure', 'Pitch Wheel', 'Mod Wheel', 'Whl+Press', 'Ft Pedal', 'Sustain', 'Sostenuto', 'SysCTRL1', 'SysCTRL2', 'SysCTRL3', 'SysCTRL4'];
export const SOURCE = Object.fromEntries(SOURCES.map((s, i) => [s, i]));
const DIVISIONS = ['Normal', '1/1', '1/1T', '1/2', '1/2T', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32'];
const CURVES = ['Quick Rise', 'Convex 1', 'Convex 2', 'Convex 3', 'Linear', 'Concave 1', 'Concave 2', 'Concave 3', 'Concave 4', 'Late Rise'];
const eighths = (v) => { if (!v) return 'Off'; const n = Math.abs(v), g = n % 8 === 0 ? [n / 8] : n % 4 === 0 ? [n / 4, 2] : n % 2 === 0 ? [n / 2, 4] : [n, 8]; return `${v < 0 ? '-' : '+'}${g.join('/')}`; };
const TRACK = upTo(33).map((i) => [i - 16, eighths(i - 16)]);
const CONTROL = (v) => (v === 0 ? 'Off' : v >= 120 ? `SysCTRL${v - 119}` : CONTROLLERS[v].replace(/ *#/, ' #'));
const KEY_LIST = upTo(128).map((v) => [v, keyName(v)]);
const BREAK = upTo(130).map((v) => [v, keyName(v)]);
const OFF_ON = [[0, 'Off'], [1, 'On']];
export const FILTERS = ['2 pole LP + 2 pole HP', '3 pole LP + 1 pole HP', '2 pole LP + 2 pole LP', '3 pole LP + 1 pole LP'];
export const LFO_WAVES = ['Triangle', 'Sine + Tri', 'Sine', 'Positive Tri', 'Positive Sine', 'Sawtooth', 'Square'];
const signed = (min, max) => ({ size: 1, bits: 8, signed: true, ...plusMinus(min, max) });
const num = (min, max, more) => ({ size: 1, min, max, ...more });

export const envGroup = (n, e) => `Layer ${n + 1} ENV${e} (${['pitch', 'filter', 'volume'][e - 1]})`;
function layerParams(n, keys) {
  const at = layerAt(n), out = [], classes = CLASSES[keys ? 'keys' : 'rack'], there = (d) => n < d[COUNT];
  const add = (key, label, group, o, more) => {
    const dyn = more.dynamic;
    out.push({ key: `l${n + 1}${key}`, label, group, section: `layer${n + 1}`, layer: n, ...(o === null ? {} : { offset: at + o }), ...more, dynamic: (d, ctx) => (there(d) ? dyn?.(d, ctx) ?? { hidden: false } : { hidden: true }) });
  };
  const src = (key, label, group, o) => add(key, label, group, o, { size: 1, options: list(SOURCES) });
  const amt = (key, label, group, o) => add(key, label, group, o, signed(-127, 127));
  let G = 'Layer';
  add('on', 'Layer', G, 0x0a, { size: 1, options: list(['Off', 'On', 'Mute', 'Solo']) });
  add('vol', 'Volume', G, 0x15, { size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}dB`, -72, 14) });
  add('pan', 'Pan', G, 0x16, { size: 1, bits: 8, signed: true, ...shown(pan, -64, 63) });
  add('delay', 'Delay', G, 0x13, { size: 2, bits: 16, min: 0, max: 9999, get: (d) => (d[at + 0x13] << 8) | d[at + 0x14], set: (d, v) => put16(d, at + 0x13, v), spot: () => at + 0x13, help: 'Between the key and the layer.' });
  add('mono', 'Voices', G, 0x19, { size: 1, options: [[0, 'Poly'], [1, 'Mono']] });
  add('glide', 'Glide', G, 0x1a, { size: 1, options: OFF_ON }); add('glidetime', 'Glide time', G, 0x1b, num(0, 127));
  add('group', 'Key group', G, 0x1c, { size: 1, options: [[0, 'Off'], ...upTo(16).map((v) => [v + 1, String(v + 1)])], help: 'Layers of one group cut each other off, as a closed hi-hat the open one.' });
  add('bend', 'Pitch bend', G, 0x65, { size: 1, shift: 0, bits: 1, options: OFF_ON }); add('sustain', 'Sustain pedal', G, 0x65, { size: 1, shift: 1, bits: 1, options: OFF_ON });
  G = 'When it plays';
  add('low', 'Lowest key', G, 0x10, { size: 1, options: KEY_LIST }); add('high', 'Highest key', G, 0x0f, { size: 1, options: KEY_LIST });
  add('vlow', 'Lowest velocity', G, 0x12, num(0, 127)); add('vhigh', 'Highest velocity', G, 0x11, num(0, 127));
  add('trig', 'Starts on', G, 0x0e, { size: 1, options: [[0x90, 'Key down'], [0x80, 'Key up']] });
  add('ctl', 'Controller', G, 0x0b, { size: 1, options: upTo(124).map((v) => [v, CONTROL(v)]), help: 'The layer plays only while this controller is within the two limits.' });
  add('clow', 'Controller from', G, 0x0d, num(0, 127)); add('chigh', 'Controller to', G, 0x0c, num(0, 127));
  G = 'Wave';
  add('class', 'Class', G, null, { min: -1, max: classes.length - 1, options: list(classes.map(([c]) => c)), get: (d) => classOf(waveValue(d, at)), set: (d, c) => { if (c >= 0 && c !== classOf(waveValue(d, at))) setWave(d, at, classes[c][1][0][0]); }, spans: () => [[at + 0x4c, 4]], relayout: true,
    dynamic: (d) => (classOf(waveValue(d, at)) < 0 ? { options: [[-1, 'Not in the lists'], ...list(classes.map(([c]) => c))] } : {}) });
  add('wave', 'Wave', G, null, { min: 0, max: 0xffffffff, options: classes[0][1], get: (d) => waveValue(d, at), set: (d, v) => setWave(d, at, v), spans: () => [[at + 0x4c, 4]],
    dynamic: (d) => { const v = waveValue(d, at), c = classOf(v); return { options: c < 0 ? [[v, waveName(v)]] : classes[c][1] }; } });
  add('back', 'Direction', G, 0x50, { size: 1, options: [[0, 'Forward'], [1, 'Backward']] });
  add('shift', 'Shift', G, 0x51, signed(-64, 63)); add('shiftmode', 'Shift mode', G, 0x52, { size: 1, options: list(['Off', 'Shift All', 'Stretch', 'Pick One', 'Shift Vel']), help: 'Which part of the wave\'s samples each key plays.' });
  add('start', 'Start', G, 0x53, num(0, 127)); src('startsrc', 'Start mod source', G, 0x54); amt('startamt', 'Start mod amount', G, 0x55);
  G = 'Pitch';
  add('semi', 'Semitone', G, 0x17, { size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}st`, -64, 63) }); add('fine', 'Fine tune', G, 0x18, { size: 1, bits: 8, signed: true, ...shown(cents, -128, 127) });
  add('track', 'Key track', G, 0x32, { size: 1, bits: 8, signed: true, options: [...TRACK, [17, 'Pitch table']] });
  amt('pitchenv', 'ENV1 amount', G, 0x30); add('pitchlfo', 'LFO amount', G, 0x31, num(0, 127));
  src('pitchsrc', 'Mod source', G, 0x33); amt('pitchamt', 'Mod amount', G, 0x34); add('pitchrange', 'Mod range', G, 0x35, num(0, 64));
  G = 'Filter';
  add('filter', 'Filters', G, 0x37, { size: 1, options: list(FILTERS) }); add('link', 'Link 1+2', G, 0x38, { size: 1, options: OFF_ON, help: 'On: filter 2 follows the settings of filter 1.' });
  for (const [f, o] of [[1, 0x39], [2, 0x42]]) {
    add(`fc${f}`, `${f} Cutoff`, G, o, num(0, 127)); add(`fc${f}env`, `${f} ENV2 amount`, G, o + 2, num(0, 127));
    src(`fc${f}src`, `${f} Mod source`, G, o + 3); amt(`fc${f}amt`, `${f} Mod amount`, G, o + 4);
    add(`fc${f}key`, `${f} Key track`, G, o + 5, { size: 1, bits: 8, signed: true, options: TRACK }); add(`fc${f}break`, `${f} Key track centre`, G, o + 6, { size: 1, options: BREAK });
  }
  G = 'Amplitude';
  src('ampsrc', 'Volume mod source', G, 0x58); amt('ampamt', 'Volume mod amount', G, 0x59); src('pansrc', 'Pan mod source', G, 0x5a); amt('panamt', 'Pan mod amount', G, 0x5b);
  add('roll', 'Rolloff', G, 0x5e, { size: 1, options: list(['Off', 'Below', 'Above']), help: 'Quieter below or above the key.' }); add('rollkey', 'Rolloff key', G, 0x5d, { size: 1, options: BREAK });
  add('slope', 'Rolloff slope', G, 0x5c, shown((v) => `${v}dB/oct`, 0, 127));
  for (const [e, o] of [[1, 0x6c], [2, 0x80], [3, 0x94]]) {
    G = envGroup(n, e);
    ['t0', 'l1', 't1', 'l2', 't2', 'l3', 't3', 'l4', 't4'].forEach((k, i) => add(`e${e}${k}`, ['Attack time', 'Peak level', 'Decay 1 time', 'Break 1 level', 'Decay 2 time', 'Break 2 level', 'Decay 3 time', 'Sustain level', 'Release time'][i], G, o + 1 + i, num(0, k[0] === 't' ? 99 : 127)));
    add(`e${e}mode`, 'Mode', G, o + 13, { size: 1, options: list(['Normal', 'Finish', 'Repeat']), help: 'Finish: plays to its end after the key is let go. Repeat: starts again from the peak while it is held.' });
    add(`e${e}lev`, 'Velocity to level', G, o + 10, num(0, 99)); add(`e${e}att`, 'Velocity to attack', G, o + 11, num(0, 99)); add(`e${e}curve`, 'Velocity curve', G, o + 14, { size: 1, options: list(CURVES) });
    add(`e${e}key`, 'Key scaling', G, o + 12, num(0, 99)); amt(`e${e}rel`, 'Velocity to release', G, o);
  }
  G = 'LFO and noise';
  add('lfowave', 'Wave', G, 0xa8, { size: 1, options: list(LFO_WAVES) }); add('lforate', 'Rate', G, 0xaa, num(0, 99)); add('lfosync', 'Sync', G, 0xb2, { size: 1, options: list(DIVISIONS), help: 'Normal: the rate. Else a note of the system tempo.' });
  add('lfodepth', 'Depth', G, 0xa9, num(0, 127)); add('lfodelay', 'Delay', G, 0xab, num(0, 99)); add('lfophase', 'Phase', G, 0xac, num(0, 127)); add('lforetrig', 'Restart', G, 0xb1, { size: 1, options: OFF_ON, help: 'On: starts anew with each key.' });
  src('lfodsrc', 'Depth mod source', G, 0xad); amt('lfodamt', 'Depth mod amount', G, 0xae); src('lforsrc', 'Rate mod source', G, 0xaf); amt('lforamt', 'Rate mod amount', G, 0xb0);
  add('noise', 'Noise rate', G, 0x61, num(0, 127)); add('noisesync', 'Noise sync', G, 0x67, { size: 1, options: list(DIVISIONS) });
  return out;
}
/** Bend ranges: `off` marks the value of Off, `lead` what stands below it (Prog, Sys). */
const bend = (up, lead = []) => { const a = up ? ['dn', 'up'] : ['up', 'dn'], r = upTo(12).map((i) => `${12 - i}${a[0]}`), s = upTo(12).map((i) => `${i + 1}${a[1]}`); return list([...r, ...lead, 'Off', ...s], -12); };

/** Every parameter of a sound. keys: the keyboards (their own waves). */
export function soundParams(keys) {
  const S = { section: 'sound' }, G = 'Sound';
  const own = (key, label, offset, more) => ({ key, label, group: G, ...S, offset, size: 1, ...more });
  return [
    { key: 'layers', label: 'Layers', group: G, ...S, get: (d) => d[COUNT], options: upTo(LAYERS).map((v) => [v + 1, String(v + 1)]), set: setLayers, relayout: true, whole: true, help: 'Layers added start as a copy of the last one.' },
    own('bus', 'FX Bus', 0x1d, { options: list(['Default', 'Chorus', 'LightReverb', 'MediumReverb', 'WetReverb', 'Dry']), help: 'Default: the insert effect, when the sound has one.' }),
    own('category', 'SoundFinder category', 0x23, { options: [...list(CATEGORIES), ...upTo(CATEGORIES.length).map((v) => [v + 64, `${CATEGORIES[v]} (+64)`])], dynamic: (d) => ({ options: d[0x23] < 64 ? list(CATEGORIES) : [...list(CATEGORIES), [d[0x23], `${CATEGORIES[d[0x23] - 64] ?? d[0x23]} (kit)`]] }) }),
    own('alias', 'GM alias', 0x20, { options: list(GM_ALIAS), help: 'The General MIDI sound it stands for.' }),
    own('tuning', 'Pitch table', 0x18, { options: list(TUNINGS) }), own('bendup', 'Pitch bend up', 0x19, { bits: 8, signed: true, options: bend(true) }), own('benddown', 'Pitch bend down', 0x1a, { bits: 8, signed: true, options: bend(false) }),
    own('held', 'Bend held keys only', 0x21, { shift: 0, bits: 1, options: OFF_ON }), own('restrike', 'Voices a key', 0x22, { options: [[0, 'Default'], ...upTo(16).map((v) => [v + 1, String(v + 1)])], help: 'Re-strike limit: how many voices a layer keeps for one key struck again.' }),
    ...insertParams({ at: INS + 0x16, mod: INS + 8, none: true, which: soundInsert, set: setSoundInsert, mix: [['inmix', 'Input Mix', INS + 0x14, 20], ['inrev', 'GlobalReverb Amt', INS + 0x13, ''], ['incho', 'Chorus Mix', INS + 0x12, 20]] }, { section: 'effect', whole: true }),
    ...upTo(LAYERS).flatMap((n) => layerParams(n, keys)),
  ];
}
export function setLayers(d, n) {
  const was = Math.max(1, d[COUNT]);
  for (let i = was; i < n; i++) { const typed = getText(d, layerAt(i) + 0x20, 16); d.copyWithin(layerAt(i), layerAt(was - 1), layerAt(was)); d[layerAt(i) + 9] = i; if (typed) putText(d, layerAt(i) + 0x20, typed); }
  d[COUNT] = n;
  d.fill(0, layerAt(n)); // what the unit does not hold
}

// ------------------------------------------------------------------ sounds by bank and number
export const RACK = { ram: 'RAM001', first: 19 }, KEYBOARDS = { ram: 'FLS001', first: 23 };
const three = (v) => String(v).padStart(3, '0');
export const bankLabel = (b, keys) => (b === 1 ? (keys ? 'FLS001' : 'RAM001') : `${b === 8 || b === 9 ? 'GM' : b === 10 ? 'EDIT' : b === 96 ? 'CRD' : b >= (keys ? 23 : 19) ? 'EXP' : b >= 11 ? 'DRM' : 'ROM'}${three(b)}`);
const names = {};
/** Names of a bank's sounds as the units hold them ('' an empty place), or null for memory and boards. */
export function romNames(keys, bank) {
  const k = `${keys ? 'k' : 'r'}${bank}`;
  if (!(k in names)) { const t = SOUNDS[bank] ?? (keys ? SOUNDS_KEYS : SOUNDS_RACK)[bank]; names[k] = t === undefined ? null : t.split('|'); }
  return names[k];
}
export const ROM_BANKS = (keys) => [...Object.keys(SOUNDS), ...Object.keys(keys ? SOUNDS_KEYS : SOUNDS_RACK)].map(Number).sort((a, b) => a - b);
export const isKitName = (n) => String(n ?? '').startsWith('*');
const plain = (n) => String(n).replace(/^\*/, '').trim();
/** The name of sound n of a bank: a ROM's, or what the editor has read. */
export function soundName(keys, bank, n, ctx) {
  if (bank === 10) return n === 0 ? (keys ? 'SongEditKit' : 'PerfEditKit') : n === 1 && keys ? 'RthmEditKit' : '';
  const rom = romNames(keys, bank);
  if (rom) return plain(rom[n] ?? '');
  return ctx?.names?.sound?.get?.(`${bank}:${n}`) || ctx?.names?.kit?.get?.(`${bank}:${n}`) || '';
}
const programs = new Map();
/** All 128 programs of a bank with their names; of a ROM only those that are there. */
export function programOptions(keys, bank, ctx) {
  const rom = romNames(keys, bank), k = `${keys}${bank}`;
  if (rom && programs.has(k)) return programs.get(k);
  const out = upTo(128).map((n) => [n, soundName(keys, bank, n, ctx)]).filter(([, t]) => t || !(rom || bank === 10)).map(([n, t]) => [n, `${three(n)} ${t}`.trim()]);
  if (rom) programs.set(k, out);
  return out;
}
export const bankOptions = (keys, kits = false) => [1, ...ROM_BANKS(keys), 10, ...upTo(96 - (keys ? 23 : 19)).map((i) => i + (keys ? 23 : 19)), 96].filter((b) => !kits || b !== 10).sort((a, b) => a - b).map((b) => [b, bankLabel(b, keys)]);
/** Bank and program of a part or drum key at bytes o and o + 1, as two lists. */
function bankAndProgram(keys, o, add, more = {}) {
  const banks = bankOptions(keys);
  const withNow = (all, v, text) => (all.some(([x]) => x === v) ? all : [...all, [v, text(v)]]);
  add('bank', 'Bank', { offset: o, size: 1, options: banks, relayout: true, spans: () => [[o, 2]], ...more, dynamic: (d) => ({ options: withNow(banks, d[o], (v) => `Bank ${v}`) }),
    set: (d, v) => { if (d[o] === v) return; d[o] = v; const all = programOptions(keys, v, null); if (all.length && !all.some(([n]) => n === d[o + 1])) d[o + 1] = all[0][0]; } }); // (its message carries the program)
  add('program', 'Sound', { offset: o + 1, size: 1, spans: () => [[o, 2]], ...programList({ object: 'sound', count: 128 }), ...more, dynamic: (d, ctx) => ({ options: withNow(programOptions(keys, d[o], ctx), d[o + 1], (v) => `${three(v)} (empty)`) }) });
}
const BUSES = list(['Insert', 'Chorus', 'LightReverb', 'MediumReverb', 'WetReverb', 'Dry']);

// ------------------------------------------------------------------ a drum kit
/** The 64 keys of the kit at byte `base`. */
export function kitParams(keys, base = 0, common = {}) {
  return upTo(KEYS).flatMap((k) => {
    const o = base + KEY_AT + k * KEY_SIZE, note = FIRST_KEY + k, out = [];
    const add = (key, label, more) => out.push({ key: `k${key}${note}`, label, group: `Key ${keyName(note)}`, ...common, ...more });
    bankAndProgram(keys, o, add);
    add('pan', 'Key Pan', { offset: o + 2, size: 1, bits: 8, signed: true, ...shown(pan, -64, 63) });
    add('vol', 'Key Volume', { offset: o + 3, size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}dB`, -50, 14) });
    add('tune', 'Tuning Shift', { offset: o + 4, size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}st`, -64, 63) });
    add('bus', 'FX Bus', { offset: o + 5, size: 1, options: BUSES });
    return out;
  });
}

// ------------------------------------------------------------------ a performance
const biased = (show = sign, min = -64, max = 63) => ({ size: 1, bias: 64, ...shown(show, min, max) });
const RECV = [['ProgramChngeRecv', 0x32, 0], ['Bank Select Recv', 0x32, 1], ['Data Entry Recv', 0x32, 2], ['Pitch Bend Recv', 0x32, 3], ['Mod Wheel(1)Recv', 0x32, 4], ['FootPedal(4)Recv', 0x32, 5], ['Volume(7)Recv', 0x32, 6], ['Pan(10)Recv', 0x32, 7], ['Expressn(11)Recv', 0x33, 0], ['Sustain/SostRecv', 0x33, 1], ['SysCTRL1 Recv', 0x33, 2], ['SysCTRL2 Recv', 0x33, 3], ['SysCTRL3 Recv', 0x33, 4], ['SysCTRL4 Recv', 0x33, 5]];
export function perfParams({ keys = false, zr = false } = {}) {
  const out = [];
  for (let t = 0; t < PARTS; t++) {
    const base = PART * t, p = `p${t + 1}`;
    const add = (key, label, o, more, group = 'Part') => out.push({ key: `${p}${key}`, label, group, section: `part${t + 1}`, ...(o === null ? {} : { offset: base + o, size: 1 }), ...more });
    add('on', 'Part Enable', 0x53, { options: list(['Off', 'On', 'Mute', 'Solo']) });
    bankAndProgram(keys, base + 0x2d, (key, label, more) => add(key, label, null, more));
    add('channel', 'Part MIDI Chan', 0x2c, { options: [...upTo(16).map((v) => [v, String(v + 1).padStart(2, '0')]), [16, 'Stak']] });
    add('vol', 'Part Volume', 0x30, num(0, 127)); add('mix', 'Expression (Mix)', 0x51, num(0, 127)); add('polarity', 'Vol/MixPolarity', 0x33, { shift: 6, bits: 1, options: [[0, '+Pos'], [1, '-Neg']], help: '-Neg: the part gets quieter as the controller goes up, to cross-fade with another.' });
    add('pan', 'Part Pan', 0x31, biased(pan)); add('bus', 'FX Bus', 0x50, { options: BUSES });
    let G = 'Pitch';
    add('oct', 'Octave Shift', 0x3a, biased((v) => `${sign(v)}oct`, -4, 4), G); add('semi', 'Semitone Shift', 0x34, biased((v) => `${sign(v)}st`), G); add('fine', 'Fine Tuning', 0x35, { bits: 8, signed: true, ...shown(cents, -128, 127) }, G);
    add('bendup', 'Pitch Bend Up', 0x45, { bits: 8, signed: true, options: bend(true, ['Prog', 'Sys']) }, G); add('benddown', 'Pitch Bend Down', 0x46, { bits: 8, signed: true, options: bend(false, ['Prog', 'Sys']) }, G);
    add('tuning', 'PitchTbl', 0x44, { options: list(['Prog', 'Sys', ...TUNINGS]) }, G); add('glide', 'Glide Mode', 0x4e, { options: list(['Prog', 'Off', 'On']) }, G); add('glidetime', 'Glide Time', 0x4f, biased(), G);
    G = 'Sound';
    add('delay', 'Delay Offset', 0x47, shown((v) => `${v ? '+' : ''}${DELAYS[v]}ms`, 0, 127), G); add('sync', 'SyncLFO&Noise', 0x48, { options: list(['Prog', ...DIVISIONS]) }, G);
    for (const [k, l, o] of [['lforate', 'Normal LFO Rates', 0x37], ['lfodepth', 'LFO Depth', 0x38], ['lfodelay', 'LFO Delay Time', 0x39], ['aa', 'Amp Env Attack', 0x3d], ['ad', 'Amp Env Decay', 0x3e], ['ar', 'Amp Env Release', 0x3f], ['cutoff', 'Filter Cutoff', 0x3b], ['fa', 'Filt Env Attack', 0x40], ['fd', 'Filt Env Decay', 0x41], ['fr', 'Filt Env Release', 0x42], ['vel', 'Amp&Filt Env Vel', 0x43]]) add(k, l, o, biased(), G);
    G = 'Keys and velocity';
    const range = upTo(88).map((i) => [21 + i, keyName(21 + i)]);
    add('low', 'Key Range Lo', 0x49, { options: range }, G); add('high', 'Key Range Hi', 0x4a, { options: range }, G); add('vlow', 'VelocityRange Lo', 0x4b, num(0, 127), G); add('vhigh', 'VelocityRange Hi', 0x4c, num(0, 127), G);
    add('velmode', 'VelocityMode', 0x52, shown((v) => (v ? `Fix ${three(v)}` : 'Normal'), 0, 127), G); add('pressure', 'PressureMode', 0x4d, { bits: 8, signed: true, options: list(['Off', 'Auto', 'Channel', 'Key'], -1) }, G);
    G = 'MIDI receive';
    for (const [label, o, bit] of RECV) add(`r${o - 0x32}${bit}`, label, o, { shift: bit, bits: 1, options: OFF_ON }, G);
    if (zr) add('out', 'TrackMIDIOut', 0x54, { options: [[0, 'Disable'], [1, 'Enable']] }, G);
  }
  const E = { section: 'effects', word: true }, S = FX + 0x32, at = (n) => S + 2 * n + 1; // the low byte of a shell parameter
  out.push({ key: 'control', label: 'InsertContrlPart', group: 'Insert effect', section: 'effects', offset: 0x19, size: 1, options: [[0, 'Off'], ...upTo(16).map((v) => [v + 1, String(v + 1)])], help: 'The part whose sound brings its own insert effect.' });
  out.push(...insertParams({ at: FX + 0x72, mod: FX + 4, words: true, which: perfInsert, set: setPerfInsert, mix: [['inmix', 'Input Mix', at(13), 20], ['inrev', 'GlobalReverb Amt', at(6), ''], ['incho', 'Chorus Mix', at(4), 20]] }, { section: 'effects' }));
  const fx = (key, label, group, offset, spec) => out.push({ key, label, group, ...E, offset, size: 1, ...effectValue(spec) });
  const word = (key, label, group, offset, spec) => out.push({ key, label, group, section: 'effects', ...effectValue(spec), get: (d) => s16(d, offset), set: (d, v) => put16(d, offset, v), spot: () => offset });
  fx('chomix', 'Input Mix', 'Global chorus', at(5), ['', 0, 127, 20]); fx('chorev', 'GlobalReverb Amt', 'Global chorus', at(7), ['', 0, 127, '']);
  CHORUS[3].forEach((p, i) => word(`cho${i}`, p[0], 'Global chorus', 0x3a6 + 2 * i, p));
  fx('light', 'LightReverb Amt', 'Global reverb', at(8), ['', 0, 63, '']); fx('medium', 'MedReverb Amt', 'Global reverb', at(9), ['', 32, 95, '']); fx('wet', 'WetReverb Amt', 'Global reverb', at(10), ['', 64, 127, '']);
  fx('return', 'Return Level', 'Global reverb', at(26), ['', 0, 127, '']);
  REVERB[3].forEach((p, i) => word(`rev${i}`, p[0], 'Global reverb', 0x3ca + 2 * i, p));
  ['Insert', 'Global Chorus', 'Global Reverb', 'Dry FX Bus'].forEach((l, i) => fx(`out${i}`, `${l} Out`, 'Outputs', at(i), ['', 0, 1, 22]));
  return [...out, ...kitParams(keys, EDIT_KIT, { section: 'kit' })];
}

// ------------------------------------------------------------------ the system
export function systemParams({ keys = false, zr = false } = {}) {
  const out = [], add = (key, label, group, offset, more) => out.push({ key, label, group, offset, size: 1, ...more });
  const bit = (key, label, group, b, more) => add(key, label, group, 0x17, { shift: b, bits: 1, options: OFF_ON, ...more });
  let G = 'Pitch';
  add('bendup', 'Pitch Bend Up', G, 9, { bits: 8, signed: true, options: bend(true) }); add('benddown', 'Pitch Bend Down', G, 8, { bits: 8, signed: true, options: bend(false) });
  add('bendmode', 'PitchBendMode', G, 0x1a, { options: list(['Prog', 'Normal', 'Held']), help: 'Held: bends only the keys held down.' }); add('fine', 'Fine Tuning', G, 0x0a, { bits: 8, signed: true, ...shown(cents, -128, 127) });
  add('tuning', 'PitchTbl', G, 0x0b, { options: list(TUNINGS) });
  G = 'Tempo and system';
  add('clock', keys ? 'ClockSource' : 'Tempo Clock Src', G, 0x0e, { options: [[0, keys ? 'Internal' : 'Int'], [1, 'MIDI']] });
  if (!keys) add('tempo', 'System Tempo', G, null, { size: 2, bits: 16, ...shown((v) => `${v}bpm`, 25, 250), get: (d) => (d[0x0c] << 8) | d[0x0d], set: (d, v) => put16(d, 0x0c, v) });
  if (keys) add('sendclock', 'Xmit MIDI Clocks', G, 0x25, { options: OFF_ON });
  add('reset', keys ? 'Track ParamReset' : 'Part Param Reset', G, 0x17, { shift: 3, bits: 1, options: OFF_ON, help: 'On: a sound selected for a part starts with the part\'s settings at their normal values.' });
  bit('autobus', 'AutoSelect FXBus', G, 5, { help: 'On: a sound selected brings its FX bus.' }); add('aux', 'AuxToMainOuts', G, 0x1b, { options: list(['Never', 'Always', 'Auto']) });
  if (!keys) { add('audition', 'Audition', G, 0x0f, { options: list(AUDITIONS) }); add('wake', 'WakeUpMode', G, 0x10, { options: list(['LastPage', 'LastSound', 'GM', 'Demo']) }); }
  add('protect', 'Write Protect', G, 0x11, { options: [[0, 'Off'], [1, 'Prompt']] });
  if (keys) add('rewind', 'Rewind Sound', G, 0x27, { options: OFF_ON });
  G = 'MIDI';
  add('channel', keys ? 'Base MIDI Channel' : 'Stak MIDI Channel', G, 0x12, { options: upTo(16).map((v) => [v, String(v + 1)]) });
  if (!keys) { add('stak', 'Stak Coherence', G, 0x19, { options: OFF_ON }); bit('perfpc', 'Perf ProgChgRecv', G, 4); }
  bit('pc', 'Bank&ProgChgRecv', G, 2); bit('resetctl', 'ResetControlRecv', G, 6); bit('notesoff', 'AllNotesOff Recv', G, 0);
  bit('sysex', 'SysEx Recv', G, 1, { readOnly: true, help: 'Off stops everything between this editor and the unit, so it is changed on the unit only.' });
  add('device', 'SysEx Device ID', G, 0x18, { options: upTo(128).map((v) => [v, String(v)]), readOnly: true, help: 'Changed on the unit only: with another number it no longer answers this editor. The number on the Connect page must be the same.' });
  G = 'Controllers';
  for (let i = 0; i < 4; i++) add(`ctrl${i + 1}`, `CTRL${i + 1}`, G, 0x13 + i, { options: list(CONTROLLERS.slice(0, 120).map((x) => x.replace(/ *#/, ' #'))) });
  if (keys) {
    G = 'Keyboard and pedals';
    add('touch', 'Touch Curve', G, 0x1c, { options: list(['Table-1', 'Table-2', 'Table-3', 'Table-4', 'Fixed 64', 'Fixed127']) }); add('press', 'Press Threshold', G, 0x1d, { options: list(['Soft', 'Med', 'Firm', 'Hard']) });
    ['1L', '1R', '2L', '2R'].forEach((x, i) => add(`foot${x}`, `FtSw ${x}`, G, 0x1e + i, { options: list(FOOT.slice(0, zr ? 38 : 36)) }));
    add('pedal', 'CVPedal', G, 0x22, { options: list(['FootCtrl #004', 'Volume #007', 'SysCTRL1', 'SysCTRL2', 'SysCTRL3', 'SysCTRL4']) }); add('pedalmin', 'CVPedal Min Amt', G, 0x23, num(0, 127)); add('pedalmax', 'CVPedal Max Amt', G, 0x24, num(0, 127));
    G = 'Outputs';
    ['Insert FX Out', 'GlobalChorusOut', 'GlobalReverbOut', 'Dry FX Bus Out'].forEach((l, i) => add(`out${i}`, l, G, 0x26, { shift: i, bits: 1, options: [[0, 'Main'], [1, 'Aux']] }));
  }
  return out;
}
export const effectName = (e) => EFFECTS[e]?.[0] ?? '';
// what the Fizmo and the ASR-X, which keep their layers in the same bytes, share with these units (ensoniq-fizmo-params.js, ensoniq-asrx-params.js)
export { insertParams, DELAYS, shown, plusMinus, signed, num, list, upTo, SYNC, SOURCES, DIVISIONS, CURVES, TRACK, KEY_LIST, BREAK, OFF_ON, CONTROL, bend, put16, s16 };
