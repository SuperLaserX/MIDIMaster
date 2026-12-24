// What every byte of an Ensoniq VFX, VFX-SD and SD-1 program (530 bytes), preset (48) and track set (287) means, and how the
// units show it: read from their own display in an emulator, value by value (docs/devices/ensoniq-vfx.md), and checked through
// it (tools/ensoniq/vfx/check_editor.mjs).
//
// A program: six voices of 83 bytes, 498-508 its name, 509-512 which voices the four patch selects play, 513-518 the program's
// own settings, 519-529 its effect. With byte 513 set, voices 5 and 6 are gone: their bytes hold a pitch table, or on the SD-1 a
// drum map.
// `at` is where the unit keeps a parameter: [page, soft button], what its own parameter message carries; `message(d)` its value
// there when that is not the parameter's own, or several [soft button, value];
// `then(d)` another parameter ([where, value]) that goes behind it.
import { programList } from '../generic/program-list.js';
import { pct, keyName } from './ensoniq-sq-params.js';
import { WAVES, CLASSES, MAP_WAVES, NIB, EFFECTS, DEFAULT_VOICE } from './ensoniq-vfx-fw.js';

export { keyName };
export const PROGRAM_SIZE = 530, VOICE = 83, VOICES = 6, INTERNAL = 60, NAME = 498, MASKS = 509, TABLE_AT = 332, TABLE = 513, EFFECT = 517, NUMBER = 529;
export const PRESET_SIZE = 48, PRESETS = 20, TRACKS_SIZE = 287, TRACKS = 12, TRACK = 22;
export const SELECTS = ['OO', 'O*', '*O', '**'];
const s8 = (v) => (v << 24) >> 24;
const list = (names) => names.map((n, i) => [i, n]);
const OFF_ON = [[0, 'OFF'], [1, 'ON']];

// ------------------------------------------------------------------ how the units show a value
const sign = (v) => (v < 0 ? String(v) : `+${v}`);
export const spct = (v) => sign(v < 0 ? -pct(Math.min(127, -v)) : pct(v));
const cents = (v) => Math.floor((v * 100) / 128);
const near = (show, min, max) => (t) => {
  const want = Number(String(t).replace(/[^-\d.]/g, ''));
  let best = min;
  for (let v = min; v <= max; v++) if (Math.abs(parseFloat(show(v)) - want) < Math.abs(parseFloat(show(best)) - want)) best = v;
  return best;
};
const shown = (show, min, max) => ({ min, max, format: (v) => String(show(v)), parse: near((v) => String(show(v)), min, max) });
const PCT = { bits: 7, ...shown(pct, 0, 127) };
const SPCT = { signed: true, bits: 8, ...shown(spct, -127, 127) };
const RAW99 = { signed: true, bits: 8, min: -99, max: 99, format: sign };
const TIME = { min: 0, max: 99 };
const NIBBLE = { bits: 4, ...shown((v) => NIB[v], 0, 15) };
const KEYS = Array.from({ length: 88 }, (_, i) => [21 + i, keyName(21 + i)]);
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const MIDI_PROGRAMS = Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]);

export const SOURCES = ['LFO', 'ENV 1', 'ENV 2', 'NOISE', 'MIXER', 'VELOC', 'KEYBD', 'TIMBR', 'PEDAL', 'PITCH', 'XCTRL', 'PR+VL', 'WL+PR', 'WHEEL', 'PRESS', '*OFF*'];
export const OFF = 15;
const SHAPES = ['QUIKRISE', 'CONVEX-1', 'CONVEX-2', 'CONVEX-3', 'LINEAR', 'CONCAVE1', 'CONCAVE2', 'CONCAVE3', 'CONCAVE4', 'LATERISE'];
const SCALES = ['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1.0', '1.5', '2.0', '3.0', '4.0', '6.0', '8.0'];
export const FILTERS = ['LO-PASS/2, HI-PASS/2', 'LO-PASS/3, HI-PASS/1', 'LO-PASS/2, LO-PASS/2', 'LO-PASS/3, LO-PASS/1'];

// ------------------------------------------------------------------ waves
const TRANSWAVE = 6, MULTI = 9, DRUM_MAP = 15;
export const classOf = (w) => { let c = 0; while (c < CLASSES.length - 1 && w >= CLASSES[c + 1][1]) c++; return c; };
export const waveName = (w) => WAVES[w] ?? `Wave ${w}`;
export const voiceWave = (d, v) => d[v * VOICE + 74];
/** Choosing a wave of another class clears what the old one had beside it, as on the unit. */
export function setVoiceWave(d, v, w) {
  const o = v * VOICE;
  const c = classOf(w);
  if (d[o + 75] >> 4 === c) d[o + 74] = w; else d.set([w, c << 4, c === MULTI ? 4 : 0, 0], o + 74);
}

// ------------------------------------------------------------------ the pitch table and the drum map in voices 5 and 6
export const PITCH_KEYS = [21, 88], MAP_KEYS = [35, 63]; // [first key, how many]
const bitsAt = (d, base, at, n) => { let v = 0; for (let i = at; i < at + n; i++) v = (v << 1) | ((d[base + (i >> 3)] >> (7 - (i & 7))) & 1); return v; };
const putBits = (d, base, at, n, v) => { for (let i = 0; i < n; i++) { const b = at + i, m = 0x80 >> (b & 7); if ((v >> (n - 1 - i)) & 1) d[base + (b >> 3)] |= m; else d[base + (b >> 3)] &= ~m; } };
export const tableOf = (d) => d[TABLE];
export const voiceCount = (d) => (d[TABLE] ? 4 : VOICES);
const fromHex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
export const defaultVoice = () => fromHex(DEFAULT_VOICE);
/** OFF, a pitch table or a drum map: what the unit itself puts in the program when one is chosen. */
export function setTable(d, kind) {
  if (d[TABLE] === kind) return;
  d[TABLE] = kind;
  if (kind === 1) for (let k = 0; k < PITCH_KEYS[1]; k++) putBits(d, TABLE_AT, 14 * k, 14, (21 + k) << 7);
  if (kind === 2) {
    for (let k = 0; k < MAP_KEYS[1]; k++) putBits(d, TABLE_AT, 21 * k, 21, ((k + 1) << 15) | (4 << 12) | (15 << 8)); // voice D1, volume 15
    for (let v = 0; v < 4; v++) setVoiceWave(d, v, CLASSES[DRUM_MAP][1]);
    d.set([1, 2, 4, 8], MASKS);
  }
  if (kind) for (let i = 0; i < 4; i++) d[MASKS + i] &= ~0x30;
  else {
    for (const v of [4, 5]) d.set(defaultVoice(), v * VOICE);
    for (let v = 0; v < 6; v++) if (d[v * VOICE + 44] === 2) d[v * VOICE + 44] = 0; // no table left to be CUSTOM from
  }
}

// ------------------------------------------------------------------ pieces
const hide = (shows) => ({ dynamic: (d) => ({ hidden: !shows(d) }) });
/** Octave and semitone of one signed byte, as the unit's two fields. */
function pitchPair(offset, key, group, more, at = null) {
  const get = (d) => s8(d[offset]), put = (d, v) => { d[offset] = v & 255; };
  // what the unit makes of one of them depends on what it last had for the other, so both go, from semitone 0
  const both = at ? { at, message: (d) => [[at[1] + 1, 0], [at[1], Math.trunc(get(d) / 12)], [at[1] + 1, get(d) % 12]] } : {};
  return [
    { key: `${key}oct`, group, label: 'Octave', min: -4, max: 4, format: sign, offset, ...more, ...both, get: (d) => Math.trunc(get(d) / 12), set: (d, v) => put(d, v * 12 + (get(d) % 12)) },
    { key: `${key}semi`, group, label: 'Semitone', min: -11, max: 11, format: sign, offset, ...more, ...both, get: (d) => get(d) % 12, set: (d, v) => put(d, Math.trunc(get(d) / 12) * 12 + v) },
  ];
}
const mask = (x) => (1 << (x.bits ?? 8)) - 1;
const readField = (d, base, x) => { const raw = (d[base + x.byte] >> x.shift) & mask(x); return x.signed ? s8(raw) : raw; };

const KIND = { n: (max) => ({ min: 0, max }), x2: (max) => shown((v) => 2 * v, 0, max), pct: () => PCT, spct: () => SPCT, nib: () => NIBBLE };
/** Every effect's fields; two effects share a parameter where label, byte and range agree. */
export function effectFields(M) {
  const fields = [];
  EFFECTS.slice(0, M.effects).forEach(([, , pages], e) => pages.forEach(([head, items], page) => items.forEach(([label, byte, shift, bits, max, kind, slot]) => {
    const name = page ? `${head} ${label}` : label, id = JSON.stringify([name, byte, shift, bits, max, kind, page, slot]);
    let f = fields.find((x) => x.id === id);
    if (!f) fields.push(f = { id, label: name, byte, shift, bits, max, at: [0x1d + page, slot], effects: [], ...(Array.isArray(kind) ? { options: list(kind) } : KIND[kind](max)), ...(kind === 'spct' ? { signed: true } : {}) });
    f.bits = bits;
    f.effects.push(e);
  })));
  return fields;
}
export const effectName = (M, e) => M.spaces && (e === 15 || e === 16) ? EFFECTS[e][0].replace('.', ' ') : EFFECTS[e]?.[0] ?? `Effect ${e}`;
export const effectDefaults = (e) => EFFECTS[e][1];
// A VFX or VFX-SD hangs when it loads DELAY+REVERB 1 or 2 with HF-CUT on and MIX above 49: its code reads past a table there
const HANGS = [10, 11], CUT_MIX = 4;
export const hangs = (M, d, base) => !!M.mixLimit && HANGS.includes(d[base + 12] & 127) && d[base + CUT_MIX] >= 0xc0;
/** Keeps an effect (13 bytes at `base`) off that. */
export function safeEffect(M, d, base) { if (hangs(M, d, base)) d[base + CUT_MIX] = 0xbf; return d; }
/** The effect at `base` (13 bytes, the last its number): choosing one loads the settings the unit starts it with. */
function effectParams(M, base, section, live) {
  const number = (d) => d[base + 12] & 127;
  return [
    { key: 'fx', section, group: 'Effect', label: 'Effect', offset: base + 12, bits: 7, ...(live ? { at: [0x1d, 1] } : {}), options: Array.from({ length: M.effects }, (_, e) => [e, effectName(M, e)]), help: 'A new effect starts with the unit\'s own settings for it.' + (M.lastEffect ?? ''),
      set: (d, e) => { if (number(d) !== e) d.set([...effectDefaults(e).slice(2, 12), e], base + 2); } },
    ...effectFields(M).map((f, i) => ({ key: `fx${i}`, section, group: 'Effect', label: f.label, offset: base + f.byte, shift: f.shift, bits: f.bits, fx: f.effects, ...(live ? { at: f.at, ...(/FX2-MODE$/.test(f.label) ? { then: (d) => [[0x1d, 5], d[EFFECT + 11]] } : {}) } : {}), // setting the mode, the unit also puts FX2 at 50
      
      ...(f.options ? { options: f.options } : { min: f.min, max: f.max, format: f.format, parse: f.parse }), ...(f.signed ? { signed: true } : {}), ...hide((d) => f.effects.includes(number(d))),
      // there the one changed last holds and the other gives way
      ...(M.mixLimit && f.byte === CUT_MIX && HANGS.some((e) => f.effects.includes(e)) ? { help: 'In DELAY+REVERB this unit cannot load a program with HF-CUT on and MIX above 49: setting one moves the other.',
        get: (d) => (d[base + f.byte] >> f.shift) & mask(f),
        set: (d, v) => { const x = base + f.byte; d[x] = (d[x] & ~(mask(f) << f.shift)) | (v << f.shift); if (hangs(M, d, base)) d[x] = f.shift ? 0xbf : d[x] & 0x7f; },
        ...(live ? { then: (d) => (f.shift ? [[0x1e, 5], d[base + f.byte] & 0x7f] : [[0x1f, 5], d[base + f.byte] >> 7]) } : {}) } : {}) })),
  ];
}

// ------------------------------------------------------------------ programs
export const LEVELS = [['Initial', 0], ['Peak', 2], ['Break 1', 4], ['Break 2', 6], ['Sustain', 8]];
export const TIMES = [['Attack', 1], ['Decay 1', 3], ['Decay 2', 5], ['Decay 3', 7], ['Release', 9]];
const releaseText = (v) => (v < 0 ? `*${String(v + 100).padStart(2, '0')}` : String(v));

export function programParams(M) {
  const P = [], sources = list(SOURCES);
  const waves = WAVES.slice(0, M.waves).map((n, i) => [i, n]);
  const classes = CLASSES.map(([n], i) => [i, n]).slice(0, M.classes);
  const byClass = classes.map(([c]) => waves.filter(([w]) => classOf(w) === c));
  for (let v = 0; v < VOICES; v++) {
    const o = v * VOICE, k = `v${v + 1}`, section = `voice${v + 1}`;
    const there = (d) => v < 4 || !d[TABLE];
    const add = (key, group, label, at, spec) => P.push({ key: k + key, section, group: `${group} ${v + 1}`, label, voice: v, ...(at ? { at } : {}), ...(v < 4 ? {} : hide(there)), ...spec, offset: o + spec.offset });
    const source = (offset, help, more = {}) => ({ offset, bits: 4, options: sources, ...more, ...(help ? { help } : {}) });
    const only = (f) => ({ dynamic: (d) => ({ hidden: !there(d) || !f(d[o + 75] >> 4, d) }) });
    const sampled = (c) => ![TRANSWAVE, 7, 8, MULTI].includes(c);

    SELECTS.forEach((name, i) => { add(`on${i}`, 'Select voice', name, null, { offset: 0, options: OFF_ON, help: 'Whether the voice plays with these patch select buttons.', get: (d) => (d[MASKS + i] >> v) & 1, set: (d, x) => { d[MASKS + i] = (d[MASKS + i] & ~(1 << v)) | (x << v); } }); P.at(-1).offset = MASKS + i; });

    add('class', 'Wave', 'Wave class', [7, 0], { offset: 74, options: classes, get: (d) => classOf(d[o + 74]), set: (d, c) => { if (classOf(d[o + 74]) !== c) setVoiceWave(d, v, CLASSES[c][1]); }, message: (d) => d[o + 74] });
    add('wave', 'Wave', 'Wave', [7, 0], { offset: 74, options: waves, set: (d, w) => setVoiceWave(d, v, w), dynamic: (d) => ({ hidden: !there(d), options: byClass[classOf(d[o + 74])] ?? waves }) });
    add('delay', 'Wave', 'Delay', [7, 2], { offset: 79, min: 0, max: 251, format: (x) => (x >= 251 ? 'KUP' : String(x)), parse: (t) => (/k/i.test(t) ? 251 : parseInt(t, 10)), help: '251: KUP, the voice starts when the key is let go.' });
    add('start', 'Wave', 'Start', [7, 3], { offset: 77, ...PCT, ...only((c) => sampled(c) || c === TRANSWAVE) });
    add('startvel', 'Wave', 'Vel-startmod', [7, 4], { offset: 76, ...SPCT, ...only(sampled), help: 'How far key velocity moves the start.' });
    add('startsrc', 'Wave', 'Start modsrc', [8, 4], source(75, '', only((c) => c === TRANSWAVE)));
    add('startamt', 'Wave', 'Start modamt', [8, 5], { offset: 76, ...SPCT, ...only((c) => c === TRANSWAVE) });
    add('multistart', 'Wave', 'Multi-wave start', [0xa, 3], { offset: 77, min: 0, max: 249, ...only((c) => c === MULTI) });
    add('length', 'Wave', 'Multi-wave length', [0xa, 4], { offset: 76, min: 0, max: 243, ...only((c) => c === MULTI) });
    add('dir', 'Wave', 'Direction', [7, 5], { offset: 75, bits: 1, options: [[0, 'FORWARD'], [1, 'REVERSE']], dynamic: (d) => ({ hidden: !there(d) || !(sampled(d[o + 75] >> 4) || d[o + 75] >> 4 === MULTI), at: d[o + 75] >> 4 === MULTI ? [0xa, 5] : [7, 5] }) });

    P.push(...pitchPair(o + 42, k, `Pitch ${v + 1}`, { section, voice: v, ...(v < 4 ? {} : hide(there)) }, [0xb, 0]));
    add('fine', 'Pitch', 'Fine', [0xb, 2], { offset: 43, ...SPCT });
    add('table', 'Pitch', 'Pitch table', [0xb, 4], { offset: 44, options: [[0, 'SYSTEM'], [1, 'ALL-C4'], [2, 'CUSTOM']], help: 'ALL-C4: every key plays the pitch of C4. CUSTOM: the program\'s own pitch table.',
      dynamic: (d) => ({ hidden: !there(d), options: [[0, 'SYSTEM'], [1, 'ALL-C4'], ...(d[TABLE] === 1 || d[o + 44] === 2 ? [[2, 'CUSTOM']] : [])] }) });
    add('pitchsrc', 'Pitch', 'Modsrc', [0xc, 1], source(47));
    add('pitchamt', 'Pitch', 'Modamt', [0xc, 2], { offset: 48, ...RAW99 });
    add('glide', 'Pitch', 'Glide', [0xc, 3], { offset: 47, shift: 4, bits: 3, options: list(['NONE', 'PEDAL', 'MONO', 'LEGATO', 'TRIGGER', ...(M.minimod ? ['MINIMOD'] : [])]) });
    add('pitchenv', 'Pitch', 'ENV1', [0xc, 4], { offset: 45, ...SPCT });
    add('pitchlfo', 'Pitch', 'LFO', [0xc, 5], { offset: 46, ...SPCT });

    add('filter', 'Filters', 'Filter 1, filter 2', [0xe, 0], { offset: 52, shift: 4, bits: 2, options: list(FILTERS), help: 'Kind and poles of the two filters; the unit has these four pairs.' });
    [[1, 0xd, 49, 50, 51, 52, 53], [2, 0xe, 54, 55, 56, 57, 58]].forEach(([n, page, cut, kbd, env, src, amt]) => {
      add(`fc${n}`, 'Filters', `Filter ${n} cutoff`, [page, 1], { offset: cut, bits: 7, min: 0, max: 127 });
      add(`fc${n}key`, 'Filters', `Filter ${n} KBD`, [page, 2], { offset: kbd, ...SPCT });
      add(`fc${n}src`, 'Filters', `Filter ${n} modsrc`, [page, 3], source(src));
      add(`fc${n}amt`, 'Filters', `Filter ${n} modamt`, [page, 4], { offset: amt, ...SPCT });
      add(`fc${n}env`, 'Filters', `Filter ${n} ENV2`, [page, 5], { offset: env, ...SPCT });
    });

    add('vol', 'Output', 'Vol', [0xf, 0], { offset: 62, ...PCT });
    add('volsrc', 'Output', 'Vol modsrc', [0xf, 1], source(63));
    add('volamt', 'Output', 'Vol modamt', [0xf, 2], { offset: 64, ...SPCT });
    add('gain', 'Output', 'Pre-gain', [0x11, 0], { offset: 62, shift: 7, bits: 1, options: OFF_ON });
    add('scale', 'Output', 'KBD-scale', [0xf, 3], { offset: 59, ...SPCT, min: -128, format: (x) => (x === -128 ? 'ZON' : spct(x)), parse: (t) => (/z/i.test(t) ? -128 : near(spct, -127, 127)(t)), help: 'All the way down: ZON, the voice plays between its low and high key only.' });
    const range = (d) => (d[o + 60] << 8) | d[o + 61];
    add('low', 'Output', 'Low key', [0xf, 5], { offset: 60, options: KEYS, message: range });
    add('high', 'Output', 'High key', [0xf, 5], { offset: 61, options: KEYS, message: range });
    add('bus', 'Output', 'Destination bus', [0x10, 2], { offset: 67, options: list(['DRY', 'FX1', 'FX2', ...(M.aux ? ['AUX'] : [])]), get: (d) => (M.aux && d[o + 78] & 0x80 ? 3 : d[o + 67] & 3), set: (d, x) => { d[o + 67] = (d[o + 67] & ~3) | (x === 3 ? 0 : x); d[o + 78] = (d[o + 78] & 0x7f) | (x === 3 ? 0x80 : 0); } });
    add('pan', 'Output', 'Pan', [0x10, 3], { offset: 65, ...PCT });
    add('pansrc', 'Output', 'Pan modsrc', [0x10, 4], source(63, '', { shift: 4 }));
    add('panamt', 'Output', 'Pan modamt', [0x10, 5], { offset: 66, ...SPCT });
    add('priority', 'Output', 'Voice priority', [0x11, 2], { offset: 67, shift: 4, bits: 2, options: list(['LO', 'MED', 'HI']) });
    add('threshold', 'Output', 'Velocity threshold', [0x11, 5], { offset: 82, signed: true, bits: 8, min: -127, max: 127, format: sign, help: 'Plus: plays from this velocity up. Minus: plays up to it.' });

    add('lforate', 'LFO', 'Rate', [0x12, 0], { offset: 72, ...TIME });
    add('lforsrc', 'LFO', 'Rate modsrc', [0x12, 1], source(70));
    add('lforamt', 'LFO', 'Rate modamt', [0x12, 2], { offset: 71, ...SPCT });
    add('lfolevel', 'LFO', 'Level', [0x12, 3], { offset: 69, ...PCT });
    add('lfolsrc', 'LFO', 'Level modsrc', [0x12, 4], source(68));
    add('lfodelay', 'LFO', 'Delay', [0x12, 5], { offset: 73, ...TIME });
    add('lfowave', 'LFO', 'Waveshape', [0x13, 1], { offset: 68, shift: 4, bits: 3, options: list(['TRIANGLE', 'SINE', 'SINE/TRI', 'POS/SIN', 'POS/TRI', 'SAWTOOTH', 'SQUARE']) });
    add('lforestart', 'LFO', 'Restart mode', [0x13, 2], { offset: 70, shift: 4, bits: 1, options: OFF_ON });
    add('noise', 'LFO', 'Noise source rate', [0x13, 5], { offset: 78, ...PCT });

    add('mix1', 'Mixer / shaper', 'SRC-1', [6, 1], source(80, 'The modulation source MIXER is SRC-1 plus the shaped SRC-2.'));
    add('mix2', 'Mixer / shaper', 'SRC-2', [6, 2], source(81));
    add('mixscale', 'Mixer / shaper', 'SRC-2 scale', [6, 4], { offset: 81, shift: 4, bits: 4, options: list(SCALES) });
    add('mixshape', 'Mixer / shaper', 'Shape', [6, 5], { offset: 80, shift: 4, bits: 4, options: list([...SHAPES, 'QUANT-32', 'QUANT-16', 'QUANT-08', 'QUANT-04', 'QUANT-02', 'SMOOTHER']) });

    for (let e = 0; e < 3; e++) {
      const g = `ENV${e + 1} voice`, at = 14 * e, q = `e${e + 1}`, page = 0x14 + 3 * e;
      LEVELS.forEach(([label, x], i) => add(`${q}l${i}`, g, `${label} level`, [page, i + 1], { offset: at + x, ...PCT }));
      TIMES.forEach(([label, x], i) => add(`${q}t${i}`, g, `${label} time`, [page + 1, i + 1], { offset: at + x, ...(i < 4 ? TIME : { signed: true, bits: 8, min: -100, max: 99, format: releaseText, parse: (t) => (/\*/.test(t) ? parseInt(String(t).replace(/\D/g, ''), 10) - 100 : parseInt(t, 10)), help: 'With a star (below 0): the release\'s second kind, *0 to *99, as the unit shows it.' }) }));
      add(`${q}trk`, g, 'KYBD-track', [page + 2, 0], { offset: at + 12, ...SPCT });
      add(`${q}curve`, g, 'Vel-curve', [page + 2, 2], { offset: at + 13, bits: 4, options: list(SHAPES) });
      add(`${q}mode`, g, 'Mode', [page + 2, 3], { offset: at + 13, shift: 4, bits: 2, options: list(['NORMAL', 'FINISH', 'REPEAT']) });
      add(`${q}lev`, g, 'Vel-lev', [page + 2, 4], { offset: at + 10, ...PCT, help: 'How much key velocity sets the levels.' });
      add(`${q}att`, g, 'Vel-atck', [page + 2, 5], { offset: at + 11, ...PCT, help: 'How much key velocity shortens the attack.' });
    }
  }

  const own = (key, label, spec) => P.push({ key, section: 'program', group: 'Program', label, ...spec });
  own('tables', M.map ? 'Pitch table / drum map' : 'Pitch table', { offset: TABLE, options: list(['OFF', M.map ? 'PITCH TABLE' : 'ON', ...(M.map ? ['DRUM MAP'] : [])]), set: setTable, help: 'It takes the place of voices 5 and 6: their settings are lost.' });
  own('pressure', 'Pressure', { offset: MASKS, shift: 6, bits: 2, options: list(['NONE', 'KEY', 'CHAN']) });
  own('bend', 'Bend range', { offset: 515, bits: 4, at: [5, 2], options: [...Array.from({ length: 13 }, (_, i) => [i, String(i)]), [13, '** (system)']] });
  own('delays', 'Delay', { offset: 515, shift: 4, bits: 4, at: [5, 3], options: list(['X1', 'X2', 'X4', 'X8']), help: 'Multiplies the delay of all voices.' });
  own('restrike', 'Restrike', { offset: 516, at: [5, 4], ...TIME });
  own('glidetime', 'Glide time', { offset: 514, at: [5, 5], ...TIME });
  own('timbre', 'Timbre', { offset: 517, ...PCT, help: 'What the modulation source TIMBR starts at.' });
  own('release', 'Release', { offset: 518, signed: true, bits: 8, min: -64, max: 63, format: sign, help: 'Added to the release times of all voices.' });
  P.push(...effectParams(M, EFFECT, 'program', true));

  const table = (kind, key, n, at, bits, section, group, label, spec) => P.push({ key, section, group, label, offset: TABLE_AT + ((at + bits - 1) >> 3), kitKey: n, get: (d) => bitsAt(d, TABLE_AT, at, bits), set: (d, v) => putBits(d, TABLE_AT, at, bits, v), ...hide((d) => d[TABLE] === kind), ...spec });
  for (let i = 0; i < PITCH_KEYS[1]; i++) {
    const n = PITCH_KEYS[0] + i, at = 14 * i, group = `Keys ${Math.floor(n / 12) - 1}`, read = (d) => bitsAt(d, TABLE_AT, at, 7);
    table(1, `pt${n}`, n, at, 7, 'pitch', group, `${keyName(n)} plays`, { options: KEYS, get: (d) => Math.max(21, Math.min(108, read(d))) });
    table(1, `pc${n}`, n, at + 7, 7, 'pitch', group, `${keyName(n)} cents`, shown(cents, 0, 127));
  }
  if (M.map) for (let i = 0; i < MAP_KEYS[1]; i++) {
    const n = MAP_KEYS[0] + i, at = 21 * i, group = `Drum ${keyName(n)}`, name = keyName(n), own4 = (d) => d[TABLE] === 2 && bitsAt(d, TABLE_AT, at + 6, 3) < 4;
    table(2, `dw${n}`, n, at, 6, 'map', group, `${name} wave`, { options: list(MAP_WAVES), dynamic: (d) => ({ hidden: d[TABLE] !== 2, ...(own4(d) ? { options: MAP_WAVES.map((x, w) => [w, `*-VOICE-* (${x})`]) } : {}) }) });
    table(2, `dv${n}`, n, at + 6, 3, 'map', group, `${name} voice`, { options: list([...SELECTS, 'D1', 'D2', 'D3', 'D4']), help: 'D1 to D4: voice 1 to 4 with the wave selected here. OO, O*, *O, **: the voices of that patch select with their own waves.' });
    table(2, `dl${n}`, n, at + 9, 4, 'map', group, `${name} volume`, { min: 0, max: 15 });
    table(2, `dp${n}`, n, at + 13, 5, 'map', group, `${name} pitch`, { min: -16, max: 15, format: sign, get: (d) => (bitsAt(d, TABLE_AT, at + 13, 5) << 27) >> 27, set: (d, v) => putBits(d, TABLE_AT, at + 13, 5, v & 31) });
    table(2, `da${n}`, n, at + 18, 3, 'map', group, `${name} pan`, { options: list(['*VOICE*', 'L------', '-L-----', '--L----', '---C---', '----R--', '-----R-', '------R']) });
  }
  return P;
}

export const programName = (d) => String.fromCharCode(...d.subarray(NAME, NAME + 11)).replace(/[^\x20-\x7e]/g, ' ').trim();
export function setProgramName(d, text) {
  const s = String(text ?? '').toUpperCase().replace(/[^\x20-\x5f]/g, ' ').slice(0, 11).padEnd(11);
  for (let i = 0; i < 11; i++) d[NAME + i] = s.charCodeAt(i);
  return d;
}

// ------------------------------------------------------------------ presets and tracks
export const STATUS = ['BOTH', 'LOCAL', 'MIDI', '*EXT*'];
export const PATCH = ['LIVE', '-OO-', '-O*-', '-*O-', '-**-', 'HOLD'];
export const NONE = 255;
/** The program numbers of a track or preset: 0-59 internal, 60-119 the cartridge's, 120 up the unit's ROM. */
export const programOptions = (M) => ({
  values: [...Array.from({ length: M.programs }, (_, i) => i), NONE],
  label: (v) => (v === NONE ? '-UNDEFINED-' : v < 60 ? `INT ${place(v)}` : v < 120 ? `CART ${place(v - 60)}` : v < 180 ? `ROM ${place(v - 120)}` : `ROM 2 ${place(v - 180)}`),
  slot: (v) => (v < 60 ? [0, v] : null),
});
/** A place as the unit's buttons: bank 0-9 and one of its six soft buttons. */
export const place = (n) => `${Math.floor(n / 6)}-${(n % 6) + 1}`;

/** A track's parameters, over get(d, field) / set(d, field, v): the presets pack in bits what the tracks hold in bytes. */
function trackParams(M, P, t, section, io) {
  const group = `Track ${t + 1}`, k = `t${t + 1}`;
  const add = (key, label, spec) => P.push({ key: k + key, section, group, label, ...spec });
  const f = (name) => io(t, name);
  const pack = (name, more = {}) => ({ ...f(name), ...more });
  const signedField = (name) => { const x = f(name); return { ...x, get: (d) => s8(x.get(d)), set: (d, v) => x.set(d, v & 255) }; };
  const p = programList({ object: 'program', ...programOptions(M) });
  add('program', 'Program', { ...f('program'), options: p.options, dynamic: p.dynamic });
  add('volume', 'Volume', pack('volume', PCT));
  const pan = f('pan');
  add('pan', 'Pan', { ...pan, min: 0, max: 128, get: (d) => (pan.get(d) & 0x80 ? 128 : pan.get(d)), set: (d, v) => pan.set(d, v === 128 ? 255 : v), format: (x) => (x === 128 ? 'VOICE' : `+${pct(x)}`), parse: (x) => (/v/i.test(x) ? 128 : near((v) => String(pct(v)), 0, 127)(x)), help: 'All the way up: VOICE, each voice keeps its own pan.' });
  add('timbre', 'Timbre', pack('timbre', PCT));
  add('release', 'Release', { ...signedField('release'), min: -64, max: 63, format: sign, help: 'Added to the program\'s release times.' });
  const tr = signedField('transpose');
  add('oct', 'Transpose octave', { ...tr, min: -4, max: 4, format: sign, get: (d) => Math.trunc(tr.get(d) / 12), set: (d, v) => tr.set(d, v * 12 + (tr.get(d) % 12)) });
  add('semi', 'Transpose semitone', { ...tr, min: -11, max: 11, format: sign, get: (d) => tr.get(d) % 12, set: (d, v) => tr.set(d, Math.trunc(tr.get(d) / 12) * 12 + v) });
  add('low', 'Key zone low', pack('low', { options: KEYS }));
  add('high', 'Key zone high', pack('high', { options: KEYS }));
  add('patch', 'Patch select', pack('patch', { options: list(PATCH) }));
  add('bus', 'Effect bus', pack('bus', { options: list(['DRY', 'FX1', 'FX2', 'VOICE', 'CNTRL', ...(M.aux ? ['AUX'] : [])]), help: 'VOICE: each voice goes to its own bus. CNTRL: the track that plays the effect\'s controllers.' }));
  add('status', 'Status', pack('status', { options: list(STATUS), help: 'LOCAL: the unit\'s own voices. MIDI: MIDI out. BOTH: the two.' }));
  add('channel', 'MIDI channel', pack('channel', { options: CHANNELS }));
  add('midiprog', 'MIDI program', pack('midiprog', { options: MIDI_PROGRAMS }));
  add('pressure', 'Pressure', pack('pressure', { options: list(['NONE', 'KEY', 'CHAN']) }));
  add('sustain', 'Sustain', pack('sustain', { options: OFF_ON }));
}

// the 12 tracks: bytes
const BYTE = { program: 0, timbre: 4, release: 6, volume: 8, patch: 12, channel: 14, midiprog: 15, pressure: 16, status: 17, low: 18, transpose: 19, high: 20, pan: 21 };
const byteField = (base) => (t, name) => {
  const o = base + TRACK * t;
  if (name === 'sustain') return { offset: o + 13, get: (d) => d[o + 13] >> 7, set: (d, v) => { d[o + 13] = (d[o + 13] & 0x7f) | (v << 7); } };
  if (name === 'bus') return { offset: o + 10, get: (d) => (d[o + 13] & 1 ? 5 : d[o + 10]), set: (d, v) => { d[o + 10] = v === 5 ? 0 : v; d[o + 13] = (d[o + 13] & 0xfe) | (v === 5 ? 1 : 0); } };
  return { offset: o + BYTE[name], get: (d) => d[o + BYTE[name]], set: (d, v) => { d[o + BYTE[name]] = v; } };
};
export const trackField = byteField(0);
export const TRACKS_EFFECT = 274, SELECTED = 264;
export function tracksParams(M) {
  const P = [];
  for (let t = 0; t < TRACKS; t++) trackParams(M, P, t, `track${t + 1}`, byteField(0));
  P.push(...effectParams(M, TRACKS_EFFECT, 'effect', false));
  return P;
}

// a preset: three tracks of 11 bytes and an effect, packed: the bits of a byte lowest first, the bits of a value highest first
const STREAM = [['volume', 7], ['channel', 4], ['status', 2], ['timbre', 7], ['transpose', 8], ['low', 7], ['high', 7], ['patch', 3], ['midiprog', 7], ['pressure', 2], ['release', 8], ['pan', 8], ['bus', 3], ['sustain', 1]];
const PRESET_EFFECT = 33;
export const PACKED_TRACK = 11;
export const EFFECT_STREAM = [[12, 24, 7], [10, 31, 7], [11, 38, 7], [2, 45, 8], [3, 53, 8], [4, 61, 8], [5, 69, 8], [6, 77, 8], [7, 85, 8], [8, 93, 8], [9, 101, 8]]; // [effect byte, first bit, bits]
const streamAt = (d, base, at, n) => { let v = 0; for (let i = at; i < at + n; i++) v = (v << 1) | ((d[base + (i >> 3)] >> (i & 7)) & 1); return v; };
const putStream = (d, base, at, n, v) => { for (let i = 0; i < n; i++) { const b = at + i, m = 1 << (b & 7); if ((v >> (n - 1 - i)) & 1) d[base + (b >> 3)] |= m; else d[base + (b >> 3)] &= ~m; } };
/** The same fields of tracks packed from byte `from` on: a preset's, or those of a sequence's header. */
export const packedField = (from) => (t, name) => {
  const base = from + PACKED_TRACK * t;
  if (name === 'program') return { offset: base + 10, get: (d) => d[base + 10], set: (d, v) => { d[base + 10] = v; } };
  let at = 0, n = 0;
  for (const [k, w] of STREAM) { if (k === name) { n = w; break; } at += w; }
  return { offset: base + (at >> 3), get: (d) => streamAt(d, base, at, n), set: (d, v) => putStream(d, base, at, n, v) };
};
/** A preset's effect as the 13 bytes a program has, and back. */
export function presetEffect(d, from = PRESET_EFFECT) { const e = new Uint8Array(13); for (const [i, at, n] of EFFECT_STREAM) e[i] = streamAt(d, from, at, n); return e; }
export function setPresetEffect(d, e, from = PRESET_EFFECT) { for (const [i, at, n] of EFFECT_STREAM) putStream(d, from, at, n, e[i]); return d; }
export function presetParams(M) {
  const P = [];
  for (let t = 0; t < 3; t++) trackParams(M, P, t, `track${t + 1}`, packedField(0));
  // the effect's parameters work on 13 bytes in a row: unpacked for each, packed again after a change
  for (const p of effectParams(M, 0, 'effect', false)) {
    const read = (d) => { const e = presetEffect(d); return p.get ? p.get(e) : readField(e, 0, { byte: p.offset, shift: p.shift ?? 0, bits: p.bits, signed: p.signed }); };
    const { set, signed, ...rest } = p;
    P.push({ ...rest, offset: PRESET_EFFECT + 3, shift: 0, bits: 8, get: read,
      set: (d, v) => { const e = presetEffect(d); if (set) set(e, v); else { const m = mask(p) << (p.shift ?? 0); e[p.offset] = (e[p.offset] & ~m) | ((v << (p.shift ?? 0)) & m); } setPresetEffect(d, e); },
      ...(p.dynamic ? { dynamic: (d) => p.dynamic(presetEffect(d)) } : {}) });
  }
  return P;
}
