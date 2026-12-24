// The settings of Ensoniq's disk samplers (EPS, EPS-16 PLUS, ASR-10): names, limits and values as the display shows them. The blocks have the
// same places in both; what a unit has of its own comes in U (ensoniq-asr10-params.js, ensoniq-eps16plus-params.js): its texts and
// what it adds, lacks or renames. `cmd` is the page and number of the parameter command (11h), `offset` the place in the unit's block.
import { PAGE } from './ensoniq-eps-protocol.js';

export const list = (s) => s.split('|').map((t, i) => [i, t]);
const same = (l) => l;
/** U: mods, outs, lfos, clickOuts (texts between bars); pitches: the notes a pitch table shows; wave, layer, instrument, system, track: (settings, KIT) => the unit's own settings;
 *  plain: its answers give a choice as its number (the others in the upper bits). */
export function samplerParams(own) {
const U = { wave: same, layer: same, instrument: same, system: same, track: same, ...own };
const WAVE_SIZE = 278, LAYER_SIZE = 214, INSTRUMENT_SIZE = 646, NAME_LENGTH = 12, KEYS = 88, FIRST_KEY = 21, MAP = 0x26, LAYERS = 8, WAVES = 127, INSTRUMENTS = 8;
const PITCH_TABLES = 0x3a, LAYER_TABLE = 0x5a, WAVE_TABLE = 0x7a;
const TABLES = 8, TABLE_SIZE = 200;
const MODS = list(U.mods);
const OUTS = U.outs, ON = list('OFF|ON');
const FILTERS = list('F1=2/LP F2=2/HP|F1=3/LP F2=1/HP|F1=2/LP F2=2/LP|F1=3/LP F2=1/LP');
const LFOS = list(U.lfos);
const LOOPS = list('FORWARD-NO LOOP|BACKWARD-NO LOOP|LOOP FORWARD|LOOP BIDIRECTION|LOOP AND RELEASE');
const GLIDES = list('OFF|LEGATO|PEDAL|TRIGGER|MINIMODE');
const NOTES = ['C ', 'C+', 'D ', 'D+', 'E ', 'F ', 'F+', 'G ', 'G+', 'A ', 'A+', 'B '];
/** A key as the display writes it: KY0-K11 below C0, a plus sign for a sharp. */
const keyName = (n) => (n < 12 ? `K${n < 10 ? 'Y' : ''}${n}` : `${NOTES[n % 12][0]}${Math.floor(n / 12) - 1}${NOTES[n % 12][1].trim()}`);
/** 0-127 as the display's 0-99, and with a sign. */
const to99 = (v) => (v === 47 ? 36 : Math.floor(v * 0.7809 + 0.31)); // its table's one odd value: 47
const plus = (n, neg) => `${neg ? '-' : '+'}${n}`;
const signed99 = (v) => plus(to99(Math.min(127, Math.abs(v))), v < 0);
/** Semitones in eighths. */
const eighths = (v) => `${v < 0 ? '-' : '+'}${Math.abs(v) >> 3}.${Math.abs(v) & 7}`;
const s8 = (v) => (v > 127 ? v - 256 : v);

const make = (group, section, page) => {
  const base = (key, label, num, offset, rest) => ({ key, label, group, section, offset, cmd: num === null ? null : [page, num], ...rest });
  return {
    level: (k, l, n, o) => base(k, l, n, o, { min: 0, max: 127, format: (v) => String(to99(v)) }),
    both: (k, l, n, o, min = -127) => base(k, l, n, o, { min, max: 127, signed: true, format: signed99 }),
    semis: (k, l, n, o) => base(k, l, n, o, { min: -127, max: 127, signed: true, format: eighths, help: 'Semitones and eighths of a semitone' }),
    num: (k, l, n, o, max, min = 0, rest = {}) => base(k, l, n, o, { min, max, ...rest }),
    key: (k, l, n, o, min = FIRST_KEY, max = 108) => base(k, l, n, o, { min, max, options: Array.from({ length: max - min + 1 }, (_, i) => [min + i, keyName(min + i)]) }),
    list: (k, l, n, o, options, rest = {}) => base(k, l, n, o, { min: 0, max: options.length - 1, options, listed: !U.plain, ...rest }),
  };
};

// ------------------------------------------------------------------ names: every other byte
const getName = (d) => String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => d[2 * i] || 32)).trimEnd();
function setName(d, t) { const o = Uint8Array.from(d), s = String(t).toUpperCase().slice(0, NAME_LENGTH).padEnd(NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) o[2 * i] = s.charCodeAt(i); return o; }

// ------------------------------------------------------------------ wavesample
const SPOTS = { start: 0xe6, end: 0xee, loopStart: 0xf6, loopEnd: 0xfe }; // four bytes, on every other byte: 23 bits of sample, 9 of fraction
const spot = (d, k) => { const o = SPOTS[k]; return Math.floor((d[o] * 0x1000000 + (d[o + 2] << 16) + (d[o + 4] << 8) + d[o + 6]) / 512); };
function setSpot(d, k, v) { const o = SPOTS[k], low = d[o + 6] | ((d[o + 4] & 1) << 8), x = v * 512 + low; d[o] = Math.floor(x / 0x1000000); d[o + 2] = x >>> 16; d[o + 4] = x >>> 8; d[o + 6] = x; }
/** A loop end that goes out as a setting leaves the fraction in sixteenths of a sample, in the unit and so here too. */
const cutFine = (d) => { d[SPOTS.loopEnd + 6] &= 0xe0; return d; };
const envGroup = (e) => `Envelope ${e}`;
const waveParams = () => U.wave(baseWave(), KIT), layerParams = () => U.layer(baseLayer(), KIT), instrumentParams = () => U.instrument(baseInstrument(), KIT);
function baseWave() {
  const P = make('Pitch', 'pitch', PAGE.pitch), W = make('Playback', 'wave', PAGE.wave), M = make('Wave modulation', 'wave', PAGE.wave), F = make('Filters', 'filter', PAGE.filter), A = make('Volume', 'amp', PAGE.amp), X = make('Fades across the keys or velocity', 'amp', PAGE.amp), L = make('LFO', 'lfo', PAGE.lfo), N = make('Noise', 'pitch', PAGE.pitch);
  const place = (key, label, num, spotKey) => ({ key, label, group: 'Playback', section: 'wave', offset: SPOTS[spotKey], cmd: [PAGE.wave, num], min: 0, max: 0x7fffff, control: 'number', get: (d) => spot(d, spotKey), set: (d, v) => { setSpot(d, spotKey, v); if (spotKey === 'loopEnd') cutFine(d); }, whole: false, position: true, help: 'Sample number. The unit refuses one outside the wave or in the wrong order.' });
  const env = [1, 2, 3].flatMap((e) => {
    const at = 0x1c + 0x2c * (e - 1), E = make(envGroup(e), `env${e}`, e), k = (x) => `env${e}${x}`, five = [0, 1, 2, 3, 4];
    return [
      ...five.map((i) => E.num(k(`time${i + 1}`), `Time ${i + 1}`, i ? 0x12 + i : 3, at + 6 + 6 * i, 99)),
      ...five.map((i) => E.level(k(`hard${i + 1}`), `Hard vel ${i + 1}`, i ? 0x0a + i : 1, at + 4 + 6 * i)),
      ...five.map((i) => E.level(k(`soft${i + 1}`), `Soft vel ${i + 1}`, i ? 0x0e + i : 2, at + 2 + 6 * i)),
      E.num(k('release2'), '2nd release', 4, at + 0x24, 99), { ...E.both(k('level2'), '2nd release level', 0x17, at + 0x22, -128), format: (v) => signed99(Math.max(v, -127)), raw: (d) => Math.max(s8(d[at + 0x22]), -127) }, E.num(k('attackVel'), 'Attack time vel amt', 5, at + 0x26, 99),
      E.both(k('scale'), 'Kbd time scaling', 6, at + 0x28, -128), E.list(k('curve'), 'Soft vel curve', 7, at + 0x20, list('OFF|VEL|VEL1|VEL2')), E.list(k('mode'), 'Envelope mode', 8, at + 0x2a, list('NORMAL|FINISH|REPEAT')),
    ];
  });
  return [
    W.list('loopMode', 'Mode', 0, 0xe4, LOOPS), place('start', 'Sample start', 0x15, 'start'), place('end', 'Sample end', 0x16, 'end'), place('loopStart', 'Loop start', 0x17, 'loopStart'), place('loopEnd', 'Loop end', 0x18, 'loopEnd'),
    { key: 'loopFine', label: 'Loop end fraction', group: 'Playback', section: 'wave', offset: 0x102, min: 0, max: 511, control: 'number', get: (d) => ((d[0x102] & 1) << 8) | d[0x104], set: (d, v) => { d[0x102] = (d[0x102] & 0xfe) | (v >> 8); d[0x104] = v; }, format: (v) => `.${String(Math.floor((v * 100) / 512)).padStart(2, '0')}`, whole: true, position: true, help: 'Hundredths of a sample, for tuning a short loop' },
    M.list('waveMod', 'Mod', 6, 0x112, list('OFF|LOOP POS|START|START+LP|LOOPSTRT|LOOP END|LPSTRT-X|TRANSWAV')), M.list('waveModSrc', 'Source', 7, 0x10c, MODS), M.both('waveModAmt', 'Mod amt', 8, 0x10e), M.list('waveModRange', 'Range', 9, 0x110, list('2 MG|1 MG|512K|256K|128K|64 K|32 K|16 K|8  K|4  K|2  K|1  K|512|256|128|64|32|16|8|4|2|1')),
    P.key('root', 'Root key', 1, 0xa0, 0, 127), P.both('fine', 'Fine', 0x0a, 0xac), P.list('bend', 'Bend range', 6, 0xa8, list('0|1|2|3|4|5|6|7|8|9|10|11|12|GLOBAL')), P.semis('pitchEnv', 'Env1 amount', 3, 0xa2), P.semis('pitchLfo', 'LFO amount', 2, 0xa4), P.list('pitchMod', 'Pitch mod', 7, 0xaa, MODS), P.both('pitchModAmt', 'Mod amount', 0x0b, 0xae),
    N.level('noiseRate', 'Noise rate', 5, 0xe2), N.both('noiseAmt', 'Noise amt to pitch', 0x0c, 0xa6),
    F.list('filter', 'Mode', 0, 0xb0, FILTERS, { help: 'Poles and kind of the two filters: LP low pass, HP high pass' }), F.num('cutoff1', 'Cutoff F1', 1, 0xb2, 150), F.num('cutoff2', 'Cutoff F2', 0x0b, 0xb4, 150), F.both('env1', 'Env2 amt F1', 2, 0xba), F.both('env2', 'Env2 amt F2', 0x0c, 0xbc), F.both('kbd1', 'Kbd amt F1', 3, 0xb6), F.both('kbd2', 'Kbd amt F2', 0x0d, 0xb8),
    F.list('mod1', 'F1 mod', 7, 0xbe, MODS), F.both('modAmt1', 'F1 mod amount', 0x0e, 0xc2), F.list('mod2', 'F2 mod', 8, 0xc0, MODS), F.both('modAmt2', 'F2 mod amount', 0x0f, 0xc4),
    A.level('volume', 'WS volume', 1, 0xc6), A.both('pan', 'Pan', 2, 0xd3), A.list('boost', 'Boost', 6, 0xd7, ON), A.list('out', 'Out', 9, 0xc7, list(OUTS)), A.list('volMod', 'Volume mod', 7, 0xc8, MODS), A.level('volModAmt', 'Volume mod amount', 0x0a, 0xd4), A.list('panMod', 'Pan mod', 8, 0xc9, MODS), A.both('panModAmt', 'Pan mod amount', 0x0d, 0xd5),
    X.num('fadeA', 'A-B fade in from', 3, 0xca, 127), X.num('fadeB', 'A-B fade in to', 0x0b, 0xcc, 127), X.num('fadeC', 'C-D fadeout from', 4, 0xce, 127), X.num('fadeD', 'C-D fadeout to', 0x0c, 0xd0, 127), X.list('fadeCurve', 'Fadecurve', 5, 0xa1, list('CROSSFADE|LINEAR')),
    L.list('lfoWave', 'Wave', 1, 0xd6, LFOS), L.num('lfoRate', 'Rate', 2, 0xd8, 99), L.level('lfoDepth', 'LFO depth', 3, 0xda), L.num('lfoDelay', 'Delay', 4, 0xdc, 99), { ...L.list('lfoMode', 'Restart', 5, 0xe0, ON), raw: (d) => Math.min(d[0xe0], 1), dynamic: (d) => (d[0xe0] > 1 ? { options: [...ON, [d[0xe0], 'ON*']], help: 'ON*: ON, as some sounds hold it' } : {}) }, L.list('lfoDepthMod', 'Depth mod', 7, 0xde, MODS), L.both('lfoDepthAmt', 'Depth mod amount', 0x0a, 0xdd), L.list('lfoRateMod', 'Rate mod', 8, 0xdf, MODS), L.both('lfoRateAmt', 'Rate mod amount', 0x0b, 0xd9),
    ...env,
  ];
}

// ------------------------------------------------------------------ layer: its settings and which wavesample each key plays
const ZONES = 24;
const zoneAt = (k) => MAP + 2 * k;
/** The runs of keys that play the same wavesample: [first key, last key, wavesample], keys from 0. */
function zones(d) { const o = []; for (let k = 0; k < KEYS; k++) { const w = d[zoneAt(k)]; if (o.length && o.at(-1)[2] === w) o.at(-1)[1] = k; else o.push([k, k, w]); } return o; }
const fill = (d, a, b, w) => { for (let k = a; k <= b; k++) d[zoneAt(k)] = w; };
function setMap(d, runs) { const o = Uint8Array.from(d); let k = 0; for (const [last, w] of runs) { fill(o, k, last, w); k = last + 1; } if (k < KEYS) fill(o, k, KEYS - 1, 0); return o; }
function zoneParams() {
  return Array.from({ length: ZONES }, (_, i) => {
    const shown = (d) => i < zones(d).length, g = { group: 'Keys', section: 'keys', offset: MAP, whole: true, row: i };
    return [
      { ...g, key: `zone${i + 1}wave`, label: `Zone ${i + 1} plays`, min: 0, max: WAVES, get: (d) => zones(d)[i]?.[2] ?? 0, set: (d, v) => { const z = zones(d)[i]; if (z) fill(d, z[0], z[1], v); }, dynamic: (d, ctx) => ({ hidden: !shown(d), options: waveOptions(ctx, zones(d)[i]?.[2] ?? 0) }) },
      { ...g, key: `zone${i + 1}top`, label: `Zone ${i + 1} up to`, min: 0, max: KEYS - 1, get: (d) => zones(d)[i]?.[1] ?? 0, set: (d, v) => {
        const l = zones(d), z = l[i]; if (!z) return;
        const top = Math.max(z[0], v); if (top > z[1]) fill(d, z[1] + 1, top, z[2]); else fill(d, top + 1, z[1], l[i + 1]?.[2] ?? 0);
      }, dynamic: (d) => ({ hidden: !shown(d), options: Array.from({ length: KEYS - (zones(d)[i]?.[0] ?? 0) }, (_, k) => [(zones(d)[i]?.[0] ?? 0) + k, keyName(FIRST_KEY + (zones(d)[i]?.[0] ?? 0) + k)]) }) },
    ];
  }).flat();
}
/** Wavesamples by number and name; the instrument is the one the Layer page is on. */
const at = { layer: { i: 0, l: 0 }, wave: { i: 0, w: 1 }, instrument: 0, table: { i: 0, t: 0 } };
const waveName = (ctx, i, w) => ctx?.names?.wave?.get?.(`${i}:${w - 1}`) || '';
const waveOptions = (ctx, now) => [[0, 'no sound'], ...Array.from({ length: WAVES }, (_, n) => n + 1).filter((n) => n === now || n <= 16 || waveName(ctx, at.layer.i, n)).map((n) => [n, `${n} ${waveName(ctx, at.layer.i, n)}`.trim()])];
/** The tables each instrument has, from its last block. A layer naming one that is missing would play, and a table sent to it would
 *  overwrite the instrument: so only these are offered and sent. */
const tables = new Map();
const tableName = (ctx, i, t) => ctx?.names?.table?.get?.(`${i}:${t}`) || '';
const tableOptions = (ctx, now) => [[0, 'STANDARD'], [1, 'NO PITCH'], ...Array.from({ length: TABLES }, (_, t) => t).filter((t) => t + 2 === now || tables.get(at.layer.i)?.includes(t)).map((t) => [t + 2, `Table ${t + 1} ${tableName(ctx, at.layer.i, t)}`.trim()])];
function baseLayer() {
  const L = make('Layer', 'layer', PAGE.layer), S = make('Velocity and delay', 'layer', PAGE.layer);
  return [
    L.list('glide', 'Glidemode', 0, 0x18, GLIDES), L.num('glideTime', 'Glidetime', 1, 0x1a, 99), L.num('legato', 'Legato layer', 2, 0x1c, 7, 0, { options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) }), L.num('restrike', 'Restrike time', 8, 0x1b, 99), L.list('stereo', 'Stereo layer link', 9, 0x1d, ON),
    { key: 'table', label: 'Pitch tbl', group: 'Layer', section: 'layer', offset: 0x22, min: 0, max: 9, whole: true, options: [[0, 'STANDARD'], [1, 'NO PITCH'], ...Array.from({ length: TABLES }, (_, t) => [t + 2, `Table ${t + 1}`])], dynamic: (d, ctx) => ({ options: tableOptions(ctx, d[0x22]) }), help: 'NO PITCH: every key plays the same pitch. Tables: the instrument\'s own, made on the unit, edited on the Pitch table page.' },
    S.num('velLo', 'Vel lo', 3, 0x1e, 127), S.num('velHi', 'Vel hi', 0x0a, 0x20, 127), { ...S.num('delay', 'Delay', 6, 0x24, 5000), size: 2, control: 'number', get: (d) => (d[0x24] << 8) | d[0x25], set: (d, v) => { d[0x24] = v >> 8; d[0x25] = v; }, unit: 'ms' }, S.both('delayVel', 'Delay vel amt', 7, 0x19, -128),
    ...zoneParams(),
  ];
}

// ------------------------------------------------------------------ instrument
const PATCHES = ['00', '0*', '*0', '**'];
/** The layers and wavesamples an instrument's block says it has. */
const layersOf = (d) => Array.from({ length: LAYERS }, (_, l) => l).filter((l) => d.subarray(LAYER_TABLE + 4 * l, LAYER_TABLE + 4 * l + 4).some(Boolean));
const wavesOf = (d) => Array.from({ length: WAVES }, (_, w) => w + 1).filter((w) => d.subarray(WAVE_TABLE + 4 * w, WAVE_TABLE + 4 * w + 4).some(Boolean));
const tablesOf = (d) => Array.from({ length: TABLES }, (_, t) => t).filter((t) => d.subarray(PITCH_TABLES + 4 * t, PITCH_TABLES + 4 * t + 4).some(Boolean));
const xpos = (d) => s8(d[0x38]);
function baseInstrument() {
  const M = make('MIDI', 'instrument', PAGE.instrument), K = make('Keys', 'instrument', PAGE.instrument), G = make('Patches', 'patches', PAGE.instrument);
  const bits = (key, label, offset, num) => Array.from({ length: LAYERS }, (_, l) => ({ key: `${key}${l + 1}`, label: `Layer ${l + 1}`, group: label, section: 'patches', offset, bits: 1, shift: l, min: 0, max: 1, options: ON, cmd: num === null ? null : [PAGE.instrument, num], raw: (d) => d[offset], fresh: num === null }));
  return [
    K.key('low', 'Range lo', 0x0a, 0x34), K.key('high', 'Range hi', 0x0b, 0x36),
    { key: 'octave', label: 'Xpos oct', group: 'Keys', section: 'instrument', offset: 0x38, min: -4, max: 4, get: (d) => Math.trunc(xpos(d) / 12) || 0, set: (d, v) => { d[0x38] = v * 12 + (xpos(d) % 12); }, cmd: [PAGE.instrument, 0x0c], format: (v) => (v < 0 ? String(v) : `+${v}`) },
    { key: 'semi', label: 'Xpos semi', group: 'Keys', section: 'instrument', offset: 0x38, min: -11, max: 11, get: (d) => (xpos(d) % 12) || 0, set: (d, v) => { d[0x38] = Math.trunc(xpos(d) / 12) * 12 + v; }, cmd: [PAGE.instrument, 0x0d], format: (v) => (v < 0 ? String(v) : `+${v}`) },
    M.num('outChannel', 'MIDI out channel', 3, 0x18, 15, 0, { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }), M.num('outProgram', 'MIDI out program', 4, 0x1a, 128, 1, { options: Array.from({ length: 128 }, (_, i) => [i + 1, String(i + 1)]) }), M.list('pressure', 'Pressure mode', 5, 0x1c, list('OFF|KEY|CHAN')), M.list('status', 'MIDI status', 6, 0x20, list('BOTH|LOCAL|MIDI|EXT'), { help: 'LOCAL: the unit\'s own voices only; MIDI: only sent out; EXT: plays from MIDI only' }),
    G.list('patchMode', 'Patch select mode', 9, 0x2e, list('LIVE|00|0*|*0|**|HELD'), { help: 'LIVE: the patch select buttons' }),
    ...PATCHES.flatMap((p, i) => bits(`patch${i}l`, `${p} patch`, 0x22 + 2 * i, null)), ...bits('down', 'Keydown layers', 0x2a, 1), ...bits('up', 'Keyup layers', 0x2c, 2),
  ];
}

// ------------------------------------------------------------------ pitch tables: a name and for each key A0-C8 a word, 512 to the semitone
const pitchOf = (d, k) => (d[24 + 2 * k] << 8) | d[25 + 2 * k];
const setPitch = (d, k, v) => { d[24 + 2 * k] = v >> 8; d[25 + 2 * k] = v; };
/** The unit shows a semitone's 512 steps as cents 0-99 in 128 steps; entering cents gives the first step that shows them. */
const centsOf = (v) => to99((v >> 2) & 127), CENTS = Array.from({ length: 100 }, (_, c) => Array.from({ length: 128 }, (_x, x) => x).find((x) => to99(x) === c) << 2);
const pitchFrom = (note, cents) => (note << 9) | CENTS[cents];
const TABLE_OCTAVES = Array.from({ length: 9 }, (_, o) => ({ octave: o, group: `Octave ${o}`, keys: Array.from({ length: 12 }, (_x, n) => 12 * (o + 1) + n - FIRST_KEY).filter((k) => k >= 0 && k < KEYS) }));
const TABLE_SECTIONS = [['low', 'A0-B2', 0], ['mid', 'C3-B4', 3], ['high', 'C5-B6', 5], ['top', 'C7-C8', 7]];
const PITCH_RANGE = U.pitches ?? [0, 127], PITCHES = Array.from({ length: 128 }, (_, n) => [n, keyName(n)]).slice(PITCH_RANGE[0], PITCH_RANGE[1] + 1);
/** A note the display doesn't know stays named in its list. */
const outside = (v, options) => (options.some(([n]) => n === v) ? {} : { options: [[v, keyName(v)], ...options] });
function tableParams() {
  return TABLE_OCTAVES.flatMap(({ octave, group, keys }) => {
    const section = TABLE_SECTIONS.findLast(([, , from]) => octave >= from)[0];
    return keys.flatMap((k) => { const g = { group, section, offset: 24 + 2 * k, whole: true, kitKey: FIRST_KEY + k }, name = keyName(FIRST_KEY + k).replace(' ', ''); return [
      { ...g, key: `k${k}note`, label: `${name} plays`, min: PITCH_RANGE[0], max: PITCH_RANGE[1], options: PITCHES, get: (d) => pitchOf(d, k) >> 9, set: (d, v) => setPitch(d, k, (v << 9) | (pitchOf(d, k) & 511)), ...(U.pitches ? { dynamic: (d) => outside(pitchOf(d, k) >> 9, PITCHES) } : {}) },
      { ...g, key: `k${k}cents`, label: `${name} cents`, min: 0, max: 99, control: 'number', get: (d) => centsOf(pitchOf(d, k)), set: (d, v) => { if (centsOf(pitchOf(d, k)) !== v) setPitch(d, k, pitchFrom(pitchOf(d, k) >> 9, v)); } },
    ]; });
  });
}

// ------------------------------------------------------------------ tracks and system: read and written one setting at a time, one place each
/** A track's five settings and whether its instrument is there. The unit takes them for the instrument chosen last, by a message too. */
const TRACK = 6;
function trackParams() {
  return Array.from({ length: INSTRUMENTS }, (_, t) => {
    const o = t * TRACK, T = make(`Track ${t + 1}`, `track${t + 1}`, PAGE.track), k = (x) => `t${t + 1}${x}`;
    return U.track([
      T.level(k('mix'), 'Mix', 1, o), { ...T.both(k('pan'), 'Pan', 2, o + 1, -128), format: (v) => (v === -128 ? 'WS*' : signed99(v)), help: 'WS*: each wavesample\'s own pan' }, T.list(k('out'), 'Out', 4, o + 2, list(`WAVESAMPLE|${OUTS}`)),
      T.list(k('mod'), 'Effect mod control', 5, o + 3, ON), T.num(k('channel'), 'Multi-in MIDI chan', 6, o + 4, 15, 0, { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }),
    ], KIT, k('')).map((p) => ({ ...p, track: t, dynamic: (d) => ({ hidden: !d[o + 5] }) }));
  }).flat();
}
function systemParams() {
  const S = make('System', 'system', PAGE.system), M = make('MIDI', 'midi', PAGE.system), Q = make('Sequencer', 'seq', PAGE.seq), C = make('Click', 'seq', PAGE.seq); 
  const a = (f, k, l, n, ...r) => f(k, l, n, 0, ...r), ro = (p, help) => ({ ...p, readOnly: true, help });
  const seen = {}, while_ = (p, key, ok) => ({ ...p, dynamic: (d) => ({ hidden: !ok(d[seen[key]]) }) }); // the unit refuses it otherwise
  const out = U.system([
    a(S.both, 'tune', 'Master tune', 1), a(S.num, 'bend', 'Global bend range', 0x0b, 12), a(S.list, 'touch', 'Touch', 0x0c, list('SOFT 1|SOFT 2|SOFT 3|SOFT 4|MEDIUM 1|MEDIUM 2|MEDIUM 3|MEDIUM 4|FIRM 1|FIRM 2|FIRM 3|FIRM 4|HARD 1|HARD 2|HARD 3|HARD 4')), a(S.list, 'pedal', 'Pedal', 2, list('VOLUME MIDI=7|MOD MIDI=4')), a(S.list, 'foot', 'Left foot sw', 0x0e, list('OFF|FX MODSRC|SAMPL YES|STOP/CONT')), a(S.list, 'loopFind', 'Auto-loop finding', 3, ON), a(S.key, 'enterKey', 'Enter plays key', 0x15),
    ro(a(M.num, 'baseChannel', 'MIDI base channel', 5, 15, 0, { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }), 'Set it on the unit: the editor talks to it on this channel'), a(M.list, 'inMode', 'MIDI in mode', 7, list('OMNI|POLY|MULTI|MONO A|MONO B')),
    ro(a(M.list, 'sysex', 'MIDI sys-ex', 0x12, ON), 'The editor needs it: it can only be on here'), a(M.list, 'progChange', 'MIDI prog change', 8, ON), a(M.list, 'songSelect', 'MIDI song select', 0x13, ON), a(M.num, 'xctrl', 'MIDI xctrl number', 9, 127), a(M.list, 'multiCtrl', 'Multi controllers', 0x14, ON),
    a(Q.list, 'clock', 'Clock source', 4, list('INTERNAL|MIDI')), while_(a(Q.num, 'tempo', 'Tempo', 2, 250, 20), 'clock', (v) => v === 0), a(Q.list, 'seqLoop', 'Loop', 3, ON), a(Q.list, 'countoff', 'Seq countoff', 8, list('OFF|ON|RECORD|QUIET')), a(Q.list, 'recSource', 'Seq rec source', 0x0d, list('BOTH|KYBD|MIDI|MULTI')), while_(a(Q.list, 'recMode', 'Seq rec mode', 9, list('REPLACE|ADD|LOOPED')), 'recSource', (v) => v !== 3),
    a(C.list, 'click', 'Click', 5, list('OFF|ON|REC')), a(C.list, 'clickNotes', 'Notes', 0x0b, list('1/2|1/2T|1/4|1/4T|1/8|1/8T|1/16|1/16T|1/32|1/32T')), a(C.level, 'clickVolume', 'Click volume', 6), a(C.both, 'clickPan', 'Click pan', 7), a(C.list, 'clickOut', 'Click out', 0x0e, list(U.clickOuts)),
  ], KIT, a).map((p, offset) => ({ ...p, offset }));
  out.forEach((p) => { seen[p.key] = p.offset; });
  return out;
}
const KIT = { outside, make, list, ON, MODS, keyName, signed99, to99 };
return { WAVE_SIZE, LAYER_SIZE, INSTRUMENT_SIZE, NAME_LENGTH, KEYS, FIRST_KEY, MAP, LAYERS, WAVES, INSTRUMENTS, TABLES, TABLE_SIZE, PITCH_RANGE, MODS, FILTERS, LFOS, LOOPS, GLIDES, keyName, to99, signed99, eighths, getName, setName, spot, setSpot, cutFine, envGroup, waveParams, ZONES, zones, setMap, at, waveName, tables, tableName, layerParams, PATCHES, layersOf, wavesOf, tablesOf, instrumentParams, pitchOf, setPitch, pitchFrom, TABLE_OCTAVES, TABLE_SECTIONS, tableParams, TRACK, trackParams, systemParams };
}
