// Roland ZEN-Core tones and drum kits: the bytes, their SysEx addresses, value texts and reads that check themselves.
// Shared by every ZEN-Core editor; nothing here belongs to one model. First user: roland-mv1.js.
//
// HOW TO USE IT FOR ANOTHER MODEL
//   const Z = zencore({ model: [0, 0, 0, 0x6f], synthPartial: 29, categories: 49 });    options: DEFAULTS below
//   Z.tone, Z.kit      layouts: { size, blocks, params, init() }. An object's data is one Uint8Array, all blocks in
//                      address order; params are memmap.js parameters with `section` and `group` for the editor page
//   Z.read(client, dev, layout, base)            the object, every byte checked; throws rather than give a partial one
//   Z.write(dev, layout, base, data)             DT1 messages for all of it
//   Z.change(dev, layout, base, p, data)         the DT1 of one parameter (p.sends: 'mfx' = the whole MFX block)
//   Z.place(layout, base, raw, data)             put a received DT1 into data; true when it belongs there
//   Z.effects(spec, {readOnly})                  a layout of a project's or scene's effect blocks (EFFECT_BLOCKS below)
//   Z.fromSyx(layout, msgs, baseOf)              data from messages; baseOf(address) -> object base or null
//   zencore-views.js gives the page settings (sections, cards, envelopes, kit table), zencore-translate.js the Head
//   Library translators, zencore-sim.js a unit that answers RQ1 / DT1. `base` is an address as a number (addrToInt).
// Check per model, from its MIDI implementation: the options, the areas' addresses, and whether a size counts data
// bytes (the MV-1) or address span.
//
// Parameters, texts, ranges and defaults come from the engine's own tables (zencore-data.js); the addresses from
// Roland's published ZEN-Core maps.

import { addrToInt, intToAddr, dt1, dt1Chunks, parseDt1, rq1 } from '../../core/midi/roland.js';
import { noteName } from '../../core/music.js';
import { writeParam } from '../../core/model/memmap.js';
import { TEXTS, BLOCKS, MFX, CHORUS, REVERB } from './zencore-data.js';
import { WAVES as COMMON_WAVES, INSTS as COMMON_INSTS } from './zencore-waves.js';
import { WAVES, INSTS } from './zencore-waves-more.js';

export const DEFAULTS = {
  model: null, // SysEx model ID bytes
  synthPartial: 29, // bytes of a Synth Partial block (30 on the Jupiter-X and Juno-D)
  categories: 49, // highest tone category
  portamentoCurve: [0, 2], // stored values of Portamento Curve Type (1-3 on the Jupiter-X)
  drift: true, // Synth Common pitch drift and condition exist (reserved on the Fantom-0 and Juno-D)
  sizeIs: 'data', // an RQ1's size: 'data' = data bytes sent (MV-1, see requestSize), 'span' = the address span asked for
  chunk: 256, // most data bytes in a DT1: the MV-1 sends each block (up to 158 bytes) whole and takes it so
  insts: null, // the group IDs of the drum instruments the model has (null: all of zencore-waves.js)
  waves: Object.keys(COMMON_WAVES).map(Number), // the group IDs of the waves the model has
  kitPhrase: true, // Drum Kit Common has the phrase settings (reserved on the Fantom-0 and Juno-D)
  // highest value the model takes where it is lower than the engine's: { parameter key without its partial, key or
  // compressor number: value }, found by writing every value and reading back (the MV-1 has no COMP or SUB outputs)
  limits: {},
  mfxTypes: 93, chorusTypes: 9, reverbTypes: 7, // highest type numbers
  moreMfx: [], moreChorus: [], moreReverb: [], // types after those of zencore-data.js, in its form
  mfxDefaults: {}, // { MFX type: { parameter index: first value } } where they differ from the MV-1's
  junoModes: null, // the JUNO-106 Chorus' modes where the model has more of them than the MV-1
  blockLabels: {}, // names of the chorus and delay blocks' settings that differ on the model's screen
  typeLabels: {}, // { mfx, chorus, delay, reverb: [[stored, text]] }: the type lists where the model's screen numbers them its own way
};

export const NOTES22 = ['1/64T', '1/64', '1/32T', '1/32', '1/16T', '1/32.', '1/16', '1/8T', '1/16.', '1/8', '1/4T', '1/8.', '1/4', '1/2T', '1/4.', '1/2', '1T', '1/2.', '1', '2T', '1.', '2'];
/** Tone categories (Roland's lists for its ZEN-Core instruments), index = the stored number. */
export const TONE_CATEGORIES = ['No Assign', 'Ac.Piano', 'Pop Piano', 'E.Grand Piano', 'E.Piano1', 'E.Piano2', 'E.Organ', 'Pipe Organ', 'Reed Organ', 'Harpsichord', 'Clav', 'Celesta', 'Accordion', 'Harmonica', 'Bell', 'Mallet', 'Ac.Guitar', 'E.Guitar', 'Dist.Guitar', 'Ac.Bass', 'E.Bass', 'Synth Bass', 'Plucked/Stroke', 'Solo Strings', 'Ensemble Strings', 'Orchestral', 'Solo Brass', 'Ensemble Brass', 'Wind', 'Flute', 'Sax', 'Recorder', 'Vox/Choir', 'Scat', 'Synth Lead', 'Synth Brass', 'Synth Pad/Str', 'Synth Bellpad', 'Synth PolyKey', 'Synth FX', 'Synth Seq/Pop', 'Phrase', 'Pulsating', 'Beat&Groove', 'Hit', 'Sound FX', 'Drums', 'Percussion', 'Stack', 'Zone'];
/** With the one more that the Juno-X and Jupiter-X have. */
export const ALL_CATEGORIES = [...TONE_CATEGORIES, 'Vocoder'];

// ------------------------------------------------------------------ value texts
const UNITS = { EQGAIN: ' dB', dB: ' dB', EQFREQ: ' Hz', Hz: ' Hz', kHz: ' kHz', EQQ: '', cent: ' cent', semitone: ' semi', semi: ' semi', 'dB/Oct': ' dB/oct', deg: '°', '%': '%', ms: ' ms', msec: ' ms', sec: ' s', s: ' s' };
const textCache = new Map();
const listCache = new Map();

/** How a value of the engine's text is shown: { options } or { format }. lo / hi: the values the text's ends stand for. */
export function display(text, lo, hi) {
  const key = `${text}/${lo}/${hi}`;
  if (textCache.has(key)) return textCache.get(key);
  const t0 = typeof text === 'number' ? TEXTS[text] : text;
  const m = /^(.*?)(?: \[([^\]]+)\])?$/.exec(t0);
  const [t, unit] = [m[1], m[2] ? UNITS[m[2]] ?? ` ${m[2]}` : ''];
  let out;
  if (t === 'MUSICAL-NOTES') out = { options: list(NOTES22, lo) };
  else if (t === 'L64~63R') out = { format: (v) => { const n = v - lo - 64; return n < 0 ? `L${-n}` : n ? `${n}R` : '0'; } };
  else if (t === 'D100:0W~D0:100W') out = { format: (v) => `D${100 - (v - lo)}:${v - lo}W` };
  else if (t.includes('~')) {
    const [a, b] = t.split('~');
    const dec = Math.max(...[a, b].map((x) => (x.split('.')[1] || '').length));
    const [from, to] = [Number(a), Number(b)];
    const plus = b.startsWith('+');
    const k = hi === lo ? 0 : (to - from) / (hi - lo);
    out = { format: (v) => { const x = (from + (v - lo) * k).toFixed(dec); return `${plus && Number(x) > 0 ? '+' : ''}${Number(x) === 0 ? (0).toFixed(dec) : x}${unit}`; } };
  } else out = { options: list(t.split('|').map((x) => (unit && /^[-+]?[\d.]+$/.test(x) ? x + unit : x)), lo) };
  textCache.set(key, out);
  return out;
}
/** The same list object for the same names, so that an unchanged list is not rebuilt. */
function list(names, first) {
  const key = `${first}:${names.join('|')}`;
  if (!listCache.has(key)) listCache.set(key, names.map((n, i) => [i + first, n]));
  return listCache.get(key);
}
const noteFormat = (v) => `${noteName(v)} (${v})`;

// ------------------------------------------------------------------ blocks
const slug = (s) => s.toLowerCase().replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const at = (hi, lo = 0) => hi * 128 + lo; // address offset from the object's base: third and fourth byte

/** The blocks of a tone: [key, address offset, index of the partial (0-3) or null]. */
const toneBlocks = [
  ['common', at(0)], ['mfx', at(1)], ['pmt', at(0x10)],
  ...[0, 1, 2, 3].map((p) => ['partial', at(0x20 + p), p]), ...[0, 1, 2, 3].map((p) => ['penv', at(0x24 + p), p]),
  ...[0, 1, 2, 3].map((p) => ['fenv', at(0x28 + p), p]), ...[0, 1, 2, 3].map((p) => ['aenv', at(0x2c + p), p]),
  ...[0, 1, 2, 3].map((p) => ['lfo', at(0x30 + 2 * p), p]), ...[0, 1, 2, 3].map((p) => ['eq', at(0x38 + p), p]),
  ['syncom', at(0x3c)], ['synpmt', at(0x3d)], ...[0, 1, 2, 3].map((p) => ['synpart', at(0x3e + p), p]),
];
/** A kit has 88 keys, notes 21-108. */
export const KIT_FIRST = 21;
export const KIT_KEYS = 88;
const kitBlocks = [
  ['kitcom', at(0)], ['mfx', at(1)], ...[0, 1, 2, 3, 4, 5].map((p) => ['comp', at(0x10 + p), p]),
  ...Array.from({ length: KIT_KEYS }, (_, p) => ['kitpart', at(0x16 + p), p]), ...Array.from({ length: KIT_KEYS }, (_, p) => ['keyeq', at(0x6e + p), p]),
];
const MFX_SIZE = 144;
const EQ_HZ = '20|25|31|40|50|63|80|100|125|160|200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000|10000|12600|16000 [Hz]';
const SPLIT_HZ = `16|${EQ_HZ.replace('12600', '12500')}`;
const EQ_Q = '0.5|1.0|2.0|4.0|8.0|16.0';
const COMP_RATIO = '1:1|2:1|3:1|4:1|8:1|16:1|32:1|INF:1';
/** The effect blocks of a project or scene and their bytes; rows [offset, label, text, lowest, highest, default] as stored. */
const gain = (o, l) => [o, `${l} gain`, '-24~+24 [dB]', 40, 88, 64];
const EFFECT_ROWS = {
  parteq: [gain(0, 'Input'), gain(1, 'Low'), gain(2, 'Mid'), gain(3, 'High'), [4, 'Low frequency', EQ_HZ, 0, 29, 10], [5, 'Mid frequency', EQ_HZ, 0, 29, 17], [6, 'High frequency', EQ_HZ, 0, 29, 20], [7, 'Mid Q', EQ_Q, 0, 5, 1], [8, 'Switch', 'OFF|ON', 0, 1, 1]],
  mastereq: [gain(0, 'Input'), gain(1, 'Low'), gain(2, 'Mid 1'), gain(3, 'Mid 2'), gain(4, 'Mid 3'), gain(5, 'High'), [6, 'Low frequency', EQ_HZ, 0, 29, 2], [7, 'Mid 1 frequency', EQ_HZ, 0, 29, 7], [8, 'Mid 2 frequency', EQ_HZ, 0, 29, 14],
    [9, 'Mid 3 frequency', EQ_HZ, 0, 29, 20], [10, 'High frequency', EQ_HZ, 0, 29, 27], [11, 'Mid 1 Q', EQ_Q, 0, 5, 1], [12, 'Mid 2 Q', EQ_Q, 0, 5, 1], [13, 'Mid 3 Q', EQ_Q, 0, 5, 1], [14, 'Switch', 'OFF|ON', 0, 1, 0]],
  mastercomp: [[0, 'Switch', 'OFF|ON', 0, 1, 0], ...['Low', 'Mid', 'High'].flatMap((b, i) => [
    [1 + 6 * i, `${b} attack`, `${['0.1', ...Array.from({ length: 100 }, (_, n) => n + 1)].join('|')} [ms]`, 0, 100, 10], [2 + 6 * i, `${b} release`, '10~1000 [ms]', 0, 99, 9], [3 + 6 * i, `${b} threshold`, '-60~0 [dB]', 4, 64, 64],
    [4 + 6 * i, `${b} ratio`, COMP_RATIO, 0, 7, 0], [5 + 6 * i, `${b} knee`, '0~30 [dB]', 0, 30, 0], [6 + 6 * i, `${b} output gain`, '-24.0~+24.0 [dB]', 16, 112, 64]]),
  [19, 'Split low', SPLIT_HZ, 0, 30, 10], [20, 'Split high', SPLIT_HZ, 0, 30, 24]],
};
/** Default sizes; a spec entry may give its own (the MV-1's master compressor has 24 bytes, the last 3 unnamed). */
export const EFFECT_BLOCKS = { mfx: MFX_SIZE, chorus: 84, reverb: 83, parteq: 9, mastereq: 15, mastercomp: 21 };

/**
 * The size to ask for so that a whole object comes back. The MV-1 counts the data bytes it sends down from it, and also
 * stops when the next block starts further away than what is left (measured: a tone's 2,120 bytes asked as 2,120 gave
 * its first 3 blocks, as 2,249 all of them). Rounded up to 4,096s, with which it sends every block unsplit.
 */
function requestSize(blocks, total) {
  let need = total;
  blocks.forEach((b, i) => { const p = blocks[i - 1]; if (p) need = Math.max(need, b.off + b.addr - (p.addr + p.size) + 1); });
  return Math.ceil(need / 4096) * 4096;
}

const OSC = { PCM: 0, VA: 1, SYNC: 2, SUPERSAW: 3, NOISE: 4 };

export function zencore(options = {}) {
  const O = { ...DEFAULTS, ...options };
  const model = O.model;
  const sizeOf = (k) => (k === 'mfx' ? MFX_SIZE : k === 'synpart' ? O.synthPartial : k === 'keyeq' ? BLOCKS.eq[0] : BLOCKS[k][0]);

  function layout(spec, kind) {
    let off = 0;
    const blocks = spec.map(([key, addr, part = null]) => { const b = { key, addr, part, off, size: sizeOf(key) }; off += b.size; return b; });
    const L = { kind, size: off, blocks, params: [] };
    L.block = (key, part = null) => blocks.find((b) => b.key === key && b.part === part);
    L.byKey = new Map();
    L.span = blocks.at(-1).addr + blocks.at(-1).size;
    L.request = O.sizeIs === 'span' ? L.span : requestSize(blocks, off);
    return L;
  }

  /** A parameter from a table row, at flat offset `base` + row offset. */
  function param(row, base, prefix, extra = {}) {
    const [o, n, bias, name, text, min, max, def] = row;
    const p = { key: `${prefix}${slug(extra.label ?? name)}`, label: name, offset: base + o, min, max, default: def, ...display(text, min, max), ...extra };
    if (n > 1) p.nibbles = n; else p.size = 1;
    p.max = Math.min(p.max, O.limits[p.key.replace(/^(p|k|comp)\d+_/, '$1_')] ?? p.max);
    if (p.options?.length && p.options.at(-1)[0] > p.max) p.options = list(p.options.filter(([v]) => v <= p.max).map(([, t]) => t), p.options[0][0]);
    if (bias) p.bias = bias;
    if (/Key ?Range|Bias Position|Base Point|KeyFade/i.test(name) && !/Fade/i.test(name) && max === 127) p.format = noteFormat;
    return p;
  }

  const read = (d, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (d[o + i] & 15); return v; };

  // ---------------------------------------------------------------- effects (a tone's or kit's MFX, chorus, reverb)
  /** Parameters of an effect whose type chooses its settings. g: the card's title. */
  function effect({ types, base, typeAt, first, slots, prefix, section, group, fixed, sends, names = {} }) {
    const typeOf = (d) => d[base + typeAt];
    const rowsOf = (d) => { const t = types[typeOf(d)]; return t ? t.rows : []; };
    const out = [...fixed];
    for (let i = 0; i < slots; i++) {
      const o = base + first + 4 * i;
      out.push({
        key: `${prefix}p${i + 1}`, label: `Parameter ${i + 1}`, section, group, offset: o, nibbles: 4, bias: 32768, min: -20000, max: 20000, default: 0, sends,
        dynamic: (d) => {
          const r = rowsOf(d)[i];
          if (!r) return { hidden: true };
          const [name, text, min, max] = r;
          const valueOf = (k) => read(d, base + first + 4 * k, 4) - 32768;
          return { label: names[name] ?? name, min, max, options: undefined, format: undefined, ...display(text, min, max), hidden: syncHidden(name, rowsOf(d), valueOf) };
        },
      });
    }
    return out;
  }
  /** "Rate (sync sw)" ON shows "Rate (note)", OFF the time or frequency. */
  function syncHidden(name, rows, valueOf) {
    const m = /^(.*?)\s*\((note|Hz|msec|sec)\)$/i.exec(name);
    if (!m) return false;
    const k = rows.findIndex((r) => r[0].toLowerCase() === `${m[1]} (sync sw)`.toLowerCase());
    if (k < 0) return false;
    return (valueOf(k) === 1) !== (m[2].toLowerCase() === 'note');
  }
  /** Set an effect's type with that type's own default values. */
  function setType(d, base, typeAt, first, slots, types, v) {
    d[base + typeAt] = v;
    for (let i = 0; i < slots; i++) {
      const stored = (types[v]?.rows[i]?.[4] ?? 0) + 32768;
      for (let k = 0; k < 4; k++) d[base + first + 4 * i + k] = (stored >> (12 - 4 * k)) & 15;
    }
  }
  const juno = (name, rows) => (O.junoModes && name === 'JUNO-106 Chorus' ? rows.map((r) => (r[0] === 'Mode' ? ['Mode', O.junoModes, 0, O.junoModes.split('|').length - 1, r[4]] : r)) : rows);
  const mfxTypes = [...MFX.slice(0, O.mfxTypes + 1), ...O.moreMfx].map(([name, dest, rows], t) => ({ name, dest: dest.split('|'), rows: juno(name, rows).map((r, i) => (O.mfxDefaults[t]?.[i] === undefined ? r : [...r.slice(0, 4), O.mfxDefaults[t][i]])) }));
  const chorusTypes = [...CHORUS.slice(0, O.chorusTypes + 1), ...O.moreChorus].map(([name, rows]) => ({ name, rows: juno(name, rows) }));
  const reverbTypes = [...REVERB.slice(0, O.reverbTypes + 1), ...O.moreReverb].map(([name, rows]) => ({ name, rows }));
  const typeList = (types) => types.map((t, i) => [i, `${String(i).padStart(2, '0')} ${t.name}`]);
  const typeParam = (label, prefix, section, group, base, typeAt, first, slots, types, sends, labels) => ({
    key: `${prefix}type`, label, section, group, offset: base + typeAt, size: 1, options: labels ?? typeList(types), default: 0, sends, relayout: true,
    get: (d) => d[base + typeAt], set: (d, v) => { if (d[base + typeAt] !== v) setType(d, base, typeAt, first, slots, types, v); },
  });
  const sw = (key, label, section, group, offset, def = 1) => ({ key, label, section, group, offset, size: 1, options: list(['OFF', 'ON'], 0), control: 'switch', default: def });
  const amount = (key, label, section, group, offset, def) => ({ key, label, section, group, offset, size: 1, min: 0, max: 127, default: def });

  const CTRL_SOURCES = BLOCKS.partial[1].find((r) => r[3] === 'MCTL1 Source');
  /** The 144 bytes of a multi-effect at flat offset base. */
  function mfxParams(base, { prefix = 'mfx_', section = 'mfx', group = 'MFX', ctrlGroup = 'MFX control' } = {}) {
    const sources = display(CTRL_SOURCES[4], 0, 108).options.slice(0, 101);
    const ctrl = [0, 1, 2, 3].flatMap((i) => [
      { key: `${prefix}src${i + 1}`, label: `Source ${i + 1}`, section, group: ctrlGroup, offset: base + 4 + 2 * i, size: 1, options: sources, default: 0 },
      { key: `${prefix}dst${i + 1}`, label: `Destination ${i + 1}`, section, group: ctrlGroup, offset: base + 12 + i, size: 1, min: 0, max: 11, default: 0, options: list(['OFF'], 0),
        dynamic: (d) => { const t = mfxTypes[d[base]]; const v = d[base + 12 + i]; const names = t?.dest?.[0] ? t.dest : ['OFF']; return { options: v < names.length ? list(names, 0) : [...list(names, 0), [v, `${v} (not used by this type)`]] }; } },
      { key: `${prefix}sens${i + 1}`, label: `Sens ${i + 1}`, section, group: ctrlGroup, offset: base + 5 + 2 * i, size: 1, bias: 64, min: -63, max: 63, default: 0, format: (v) => (v > 0 ? `+${v}` : String(v)) },
    ]);
    return effect({
      types: mfxTypes, base, typeAt: 0, first: 16, slots: 32, prefix, section, group, sends: undefined,
      fixed: [typeParam('Type', prefix, section, group, base, 0, 16, 32, mfxTypes, 'mfx', O.typeLabels.mfx), sw(`${prefix}switch`, 'Switch', section, group, base + 1),
        amount(`${prefix}cho`, 'Chorus send', section, group, base + 2, 127), amount(`${prefix}rev`, 'Reverb send', section, group, base + 3, 127), ...ctrl],
    });
  }
  /** An effect in the 144 bytes of a multi-effect that has no sends and control sources of its own (GAIA 2). types: [{ name, rows }]. */
  function plainFxParams(base, { types = mfxTypes, prefix, section, group, labels }) {
    return effect({ types, base, typeAt: 0, first: 16, slots: 32, prefix, section, group, sends: undefined, fixed: [typeParam('Type', prefix, section, group, base, 0, 16, 32, types, 'block', labels), sw(`${prefix}switch`, 'Switch', section, group, base + 1)] });
  }
  /** Chorus-delay (84 bytes) and reverb (83 bytes) blocks of a scene or project. */
  function chorusParams(base, { prefix = 'cho_', section = 'chorus', group = 'Chorus / delay', labels = O.typeLabels.chorus } = {}) {
    return effect({ types: chorusTypes, names: O.blockLabels, base, typeAt: 1, first: 4, slots: 20, prefix, section, group, fixed: [typeParam('Type', prefix, section, group, base, 1, 4, 20, chorusTypes, 'block', labels),
      sw(`${prefix}switch`, 'Switch', section, group, base), amount(`${prefix}level`, 'Level', section, group, base + 2, 127), amount(`${prefix}rev`, 'Reverb send', section, group, base + 3, 0)] });
  }
  function reverbParams(base, { prefix = 'rev_', section = 'reverb', group = 'Reverb' } = {}) {
    return effect({ types: reverbTypes, base, typeAt: 1, first: 3, slots: 20, prefix, section, group, fixed: [typeParam('Type', prefix, section, group, base, 1, 3, 20, reverbTypes, 'block', O.typeLabels.reverb),
      sw(`${prefix}switch`, 'Switch', section, group, base), amount(`${prefix}level`, 'Level', section, group, base + 2, 127)] });
  }

  /**
   * The effects of a project or scene as one object. spec: [{ key (of EFFECT_BLOCKS), addr (from the object's base, in
   * address order), prefix (of the parameter keys), section, group, size? }]. readOnly: shown, never sent.
   */
  function effects(spec, { readOnly = false } = {}) {
    let off = 0;
    const blocks = spec.map((s, part) => { const b = { key: s.key, addr: s.addr, part, off, size: s.size ?? EFFECT_BLOCKS[s.key] }; off += b.size; return b; });
    const L = { kind: 'effects', size: off, blocks, byKey: new Map(), span: blocks.at(-1).addr + blocks.at(-1).size };
    L.request = O.sizeIs === 'span' ? L.span : requestSize(blocks, off);
    L.block = (key, part = null) => blocks.find((b) => b.key === key && (part === null || b.part === part));
    L.params = spec.flatMap(({ key, prefix, section, group }, i) => {
      const base = blocks[i].off;
      if (key === 'mfx') return mfxParams(base, { prefix, section, group, ctrlGroup: `${group} control` });
      if (key === 'chorus') return chorusParams(base, { prefix, section, group });
      if (key === 'reverb') return reverbParams(base, { prefix, section, group });
      return EFFECT_ROWS[key].map(([o, label, text, min, max, def]) => ({ key: `${prefix}${slug(label)}`, label, section, group: key === 'mastercomp' && /^(Low|Mid|High) /.test(label) ? `${group}: ${label.split(' ')[0].toLowerCase()} band` : group, offset: base + o, size: 1, min, max, default: def, ...display(text, min, max), ...(label === 'Switch' ? { control: 'switch' } : {}) }));
    });
    if (readOnly) for (const p of L.params) p.readOnly = true;
    for (const p of L.params) L.byKey.set(p.key, p);
    L.init = () => {
      const d = new Uint8Array(L.size);
      for (const b of blocks) {
        if (b.key === 'mfx') { setType(d, b.off, 0, 16, 32, mfxTypes, 0); d[b.off + 1] = 1; d[b.off + 2] = d[b.off + 3] = 127; for (const i of [5, 7, 9, 11]) d[b.off + i] = 64; }
        else if (b.key === 'chorus' || b.key === 'reverb') { const t = b.key === 'chorus' ? chorusTypes : reverbTypes; setType(d, b.off, 1, b.key === 'chorus' ? 4 : 3, 20, t, 1); d[b.off] = 1; d[b.off + 2] = 127; }
        else for (const [o, , , , , def] of EFFECT_ROWS[b.key]) d[b.off + o] = def;
      }
      return d;
    };
    return L;
  }

  // ---------------------------------------------------------------- the tone
  const waveLists = new Map();
  function waveOptions(type, id, v) {
    const names = type === 0 ? WAVES[id] : null;
    if (!names) return { options: undefined, input: 'number', format: undefined };
    if (!waveLists.has(id)) waveLists.set(id, [[0, 'OFF'], ...names.map((n, i) => [i + 1, `${String(i + 1).padStart(3, '0')} ${n}`])]);
    const all = waveLists.get(id);
    return { options: v < all.length ? all : [...all, [v, String(v)]] };
  }

  function buildTone() {
    const L = layout(toneBlocks, 'tone');
    const add = (p) => { L.params.push(p); L.byKey.set(p.key, p); };
    const rows = (k) => BLOCKS[k][1].filter((r) => r[3] !== 'Reserved');
    for (const b of L.blocks) {
      const n = b.part;
      const P = n === null ? null : `Partial ${n + 1}`;
      const pre = n === null ? '' : `p${n + 1}_`;
      const val = (key, bk) => { const r = BLOCKS[bk][1].find((x) => x[3] === key); const f = L.block(bk, n).off + r[0]; return (d) => (r[1] > 1 ? read(d, f, r[1]) : d[f]) - r[2]; };
      if (b.key === 'mfx') { mfxParams(b.off).forEach(add); continue; }
      if (b.key === 'common') {
        for (const r of rows('common')) {
          const nm = r[3];
          const group = /Porta/.test(nm) ? 'Portamento' : /Bend/.test(nm) ? 'Bend' : /Tune|Octave/.test(nm) ? 'Pitch' : 'Tone';
          const x = { section: 'common', group };
          if (nm === 'Category') Object.assign(x, { min: 0, max: O.categories, options: ALL_CATEGORIES.slice(0, O.categories + 1).map((t, i) => [i, t]), format: undefined });
          if (nm === 'Portamento Curve Type') { const [a, c] = O.portamentoCurve; Object.assign(x, { min: a, max: c, format: (v) => String(v - a + 1), default: a, control: 'list' }); }
          add(param(r, b.off, 'c_', x));
        }
      } else if (b.key === 'pmt') {
        for (const r of rows('pmt')) {
          const m = /^PMT(\d) (.*)$/.exec(r[3]);
          add(m ? param(r, b.off, `p${m[1]}_`, { section: 'mix', group: `Partial ${m[1]}`, label: m[2].replace('KeyRange', 'Key range').replace('KeyFade', 'Key fade').replace('VeloRange', 'Velocity range').replace('VeloFade', 'Velocity fade').replace('Lower', 'low').replace('Upper', 'high') })
            : param(r, b.off, 'c_', { section: 'mix', group: 'Partial mix' }));
        }
      } else if (b.key === 'synpmt') {
        const hide = { 'RING1-2': [0, 2], 'RING3-4': [1, 2], 'RING OSC1': [0, 2], 'RING OSC2': [0, 2], 'RING OSC3': [1, 2], 'RING OSC4': [1, 2], 'CrossMod1-2': [0, 3], 'CrossMod3-4': [1, 3], 'CrossMod OSC1': [0, 3], 'CrossMod OSC2': [0, 3], 'CrossMod OSC3': [1, 3], 'CrossMod OSC4': [1, 3], 'CrossMod2 1-2': [0, 4], 'CrossMod2 3-4': [1, 4] };
        for (const r of rows('synpmt')) {
          const h = Object.entries(hide).find(([k]) => r[3].startsWith(k))?.[1];
          add(param(r, b.off, 'c_', { section: 'mix', group: 'Structure', ...(h ? { dynamic: (d) => ({ hidden: d[b.off + h[0]] !== h[1] }) } : { relayout: true }) }));
        }
      } else if (b.key === 'syncom') {
        for (const r of rows('syncom')) {
          if (!O.drift && /Drift|Condition/.test(r[3])) continue;
          add(param(r, b.off, 'c_', { section: 'common', group: /Bend/.test(r[3]) ? 'Bend' : /Unison/.test(r[3]) ? 'Unison' : 'Tone' }));
        }
      } else if (b.key === 'partial') {
        const type = val('Wave Group Type', 'partial'); const id = val('Wave Group ID', 'partial'); const osc = val('OSC Type', 'synpart');
        for (const r of rows('partial')) {
          const nm = r[3];
          const m = /^MCTL(\d) (.*)$/.exec(nm);
          const x = { group: P };
          if (m) Object.assign(x, { section: 'matrix', label: `${m[1]}: ${m[2]}` });
          else if (/^Vibrato/.test(nm)) x.section = 'matrix';
          else if (/^TVF Env|^TVA Env|^Pitch Env/.test(nm)) x.section = nm.startsWith('TVF') ? 'filter' : nm.startsWith('TVA') ? 'amp' : 'pitch';
          else if (/^TVF|^Bias/.test(nm)) x.section = nm.startsWith('TVF') ? 'filter' : 'amp';
          else if (/^TVA|Pan|Send|Output|^Level|Env(elope)? Mode|Expression|Hold|Damper|Redamper/.test(nm)) x.section = 'amp';
          else if (/Tune|Pitch|Bender|Stereo Detune/.test(nm)) x.section = 'pitch';
          else x.section = 'osc';
          if (nm === 'Wave Group ID') Object.assign(x, { control: undefined, input: 'number', relayout: true, dynamic: (d) => { const v = id(d); return type(d) === 0 ? { options: [...O.waves.map((k) => [k, `INT ${k}`]), ...(O.waves.includes(v) ? [] : [[v, `INT ${v}`]])], hidden: osc(d) !== OSC.PCM } : { hidden: osc(d) !== OSC.PCM }; } });
          else if (/^Wave Number/.test(nm)) { const v = val(nm, 'partial'); Object.assign(x, { label: nm.replace('Number ', ''), input: 'number', dynamic: (d) => ({ ...waveOptions(type(d), id(d), v(d)), hidden: osc(d) !== OSC.PCM }) }); }
          else if (nm === 'Wave Group Type') Object.assign(x, { relayout: true, dynamic: (d) => ({ hidden: osc(d) !== OSC.PCM }) });
          else if (/^(FXM|Wave Tempo|Gain|Stereo Width)/.test(nm)) x.dynamic = (d) => ({ hidden: osc(d) !== OSC.PCM });
          else if (nm === 'DelayTime Sync') x.relayout = true;
          else if (/^DelayTime/.test(nm)) { const s = val('DelayTime Sync', 'partial'); const note = /note/.test(nm); x.dynamic = (d) => ({ hidden: (s(d) === 1) !== note }); }
          add(param(r, b.off, pre, x));
        }
      } else if (b.key === 'lfo') {
        for (const r of rows('lfo')) {
          const m = /^LFO(\d) (.*)$/.exec(r[3]);
          const wave = val(`LFO${m[1]} Waveform`, 'lfo'); const sync = val(`LFO${m[1]} Rate Sync`, 'lfo');
          const x = { section: `lfo${m[1]}`, group: P, label: m[2] };
          let step = null;
          if (/^Step/.test(m[2])) {
            step = Number(/\d+$/.exec(m[2])?.[0] ?? 0);
            const size = val(`LFO${m[1]} Step Size`, 'lfo');
            x.section = `step${m[1]}`;
            x.dynamic = (d) => ({ hidden: wave(d) !== 10 || (step > 0 && step > size(d) + 1) });
            if (!step) x.relayout = true;
            if (/^Step Curve/.test(m[2])) x.control = 'list';
          } else if (m[2] === 'Rate (note)') x.dynamic = (d) => ({ hidden: sync(d) === 0 });
          else if (m[2] === 'Rate') x.dynamic = (d) => ({ hidden: sync(d) === 1 });
          else if (/^(Waveform|Rate Sync)$/.test(m[2])) x.relayout = true;
          add(param(r, b.off, `${pre}l${m[1]}_`, x));
        }
      } else if (b.key === 'synpart') {
        const osc = val('OSC Type', 'synpart'); const vcf = val('Filter Type', 'synpart');
        const only = { 'VA Waveform': [OSC.VA], 'VA Waveform Invert Switch': [OSC.VA], 'Pulse Width': [OSC.VA], 'PWM Depth': [OSC.VA], 'PCM-Sync Wave Number': [OSC.SYNC], 'SuperSAW Detune': [OSC.SUPERSAW] };
        for (const r of rows('synpart')) {
          const nm = r[3];
          const x = { group: P, section: /Filter|HPF|VCF|FENV|TVF|Cutoff/.test(nm) ? 'filter' : /AENV|ADSR|Attenuator|Click/.test(nm) ? 'amp' : /PENV|Pitch/.test(nm) ? 'pitch' : 'osc' };
          if (only[nm]) x.dynamic = (d) => ({ hidden: !only[nm].includes(osc(d)) });
          else if (/^VCF/.test(nm)) x.dynamic = (d) => ({ hidden: vcf(d) !== 1 });
          else if (nm === 'OSC Type' || nm === 'Filter Type') x.relayout = true;
          if (/^VCF Type/.test(nm)) x.label = nm;
          add(param(r, b.off, pre, x));
        }
      } else {
        const section = { penv: 'pitch', fenv: 'filter', aenv: 'amp', eq: 'eq' }[b.key];
        for (const r of rows(b.key)) add(param(r, b.off, pre, { group: P, section, label: r[3].replace(/^(Pitch|TVF|TVA) Env (?=Time|Level)/, (_, a) => `${a} env `).replace(/(env (?:Time|Level))(\d)/, (_, a, n) => `${a.toLowerCase()} ${n}`).replace(/^EQ /, '') }));
      }
    }
    order(L, TONE_ORDER);
    L.init = () => init(L, 'INIT TONE');
    return L;
  }

  // ---------------------------------------------------------------- the drum kit
  function buildKit() {
    const L = layout(kitBlocks, 'kit');
    const add = (p) => { L.params.push(p); L.byKey.set(p.key, p); };
    for (const b of L.blocks) {
      if (b.key === 'kitcom') for (const r of BLOCKS.kitcom[1]) { if (O.kitPhrase || r[3] === 'Level') add(param(r, b.off, 'c_', { section: 'common', group: /^Phrase/.test(r[3]) ? 'Phrase' : 'Kit', ...(r[3] === 'Phrase Number' ? { input: 'number' } : {}) })); }
      else if (b.key === 'mfx') mfxParams(b.off).forEach(add);
      else if (b.key === 'comp') for (const r of BLOCKS.comp[1]) add(param(r, b.off, `comp${b.part + 1}_`, { section: 'comp', group: `Compressor ${b.part + 1}`, label: r[3].replace(/^Comp /, '') }));
      else {
        const note = KIT_FIRST + b.part;
        const x = { section: 'keys', group: noteFormat(note) };
        if (b.key === 'kitpart') {
          add(instParam(b, x));
          for (const r of BLOCKS.kitpart[1].slice(3)) add(param(r, b.off, `k${note}_`, x));
        } else for (const r of BLOCKS.eq[1]) add(param(r, b.off, `k${note}_`, x));
      }
    }
    L.init = () => init(L, 'INIT KIT');
    return L;
  }
  /** A key's instrument: bank, group ID and number as one list. */
  function instParam(b, x) {
    const o = b.off;
    const known = O.insts ? ALL_INSTS.filter(([v]) => v === 0 || O.insts.includes(instOf(v)[1])) : INST_LIST;
    const names = new Map(known);
    const get = (d) => instCode(d[o + 4], read(d, o + 5, 4), read(d, o, 4));
    return { key: `k${KIT_FIRST + b.part}_inst`, label: 'Instrument', ...x, offset: o, size: 9, options: known, default: 0, control: 'list', get,
      set: (d, v) => { const [bank, id, n] = instOf(v); for (let i = 0; i < 4; i++) { d[o + i] = (n >> (12 - 4 * i)) & 15; d[o + 5 + i] = (id >> (12 - 4 * i)) & 15; } d[o + 4] = bank; },
      dynamic: (d) => { const v = get(d); return names.has(v) ? {} : { options: [...known, [v, instName(v)]] }; } };
  }

  function init(L, name) {
    const d = new Uint8Array(L.size);
    for (const b of L.blocks) { // the engine's defaults, and each reserved field at its zero
      const table = b.key === 'mfx' ? [] : BLOCKS[b.key === 'keyeq' ? 'eq' : b.key][1];
      for (const r of table) { const v = r[7] + r[2]; const n = r[1]; for (let i = 0; i < n; i++) d[b.off + r[0] + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; }
      if (b.key === 'mfx') { setType(d, b.off, 0, 16, 32, mfxTypes, 0); d[b.off + 1] = 1; d[b.off + 2] = d[b.off + 3] = 127; for (const i of [5, 7, 9, 11]) d[b.off + i] = 64; }
      if (b.key === 'synpart' && b.size > 29) d.fill(0, b.off + 29, b.off + b.size);
    }
    for (const p of L.params) if (p.key === 'c_portamento_curve_type') writeParam(d, p, p.default);
    if (L.kind === 'tone') { d[L.block('pmt').off + 2] = 1; for (let p = 0; p < 4; p++) { const o = L.block('partial', p).off; d[o + 0x1f] = 8; d[o + 0x23] = 1; } }
    else for (let k = 0; k < KIT_KEYS; k++) { const o = L.block('kitpart', k).off; d[o + 0x0b] = d[o + 0x0c] = 127; } // as the unit's own initial kit
    setName(d, name);
    return d;
  }

  // ---------------------------------------------------------------- messages
  /** Where flat offset o sits: { block, addr } (addr: offset from the object's base). */
  const locate = (L, o) => { const b = L.blocks.find((x) => o >= x.off && o < x.off + x.size); return b && { block: b, addr: b.addr + o - b.off }; };
  const write = (dev, L, base, data) => L.blocks.flatMap((b) => dt1Chunks(model, dev, intToAddr(base + b.addr), data.subarray(b.off, b.off + b.size), O.chunk));
  function change(dev, L, base, p, data) {
    const w = locate(L, p.offset);
    if (p.sends) return dt1Chunks(model, dev, intToAddr(base + w.block.addr), data.subarray(w.block.off, w.block.off + w.block.size), O.chunk);
    return [dt1(model, dev, intToAddr(base + w.addr), Array.from(data.subarray(p.offset, p.offset + (p.nibbles || p.size || 1))))];
  }
  /** Put a parsed or raw DT1 into data; have (optional): marks of the bytes received. */
  function place(L, base, raw, data, have = null) {
    const p = raw.addr ? raw : parseDt1(raw, model);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr) - base;
    const b = L.blocks.find((x) => a >= x.addr && a < x.addr + x.size);
    if (!b || a - b.addr + p.data.length > b.size) return false;
    const o = b.off + a - b.addr;
    for (let i = 0; i < p.data.length; i++) { data[o + i] = p.data[i]; if (have) have[o + i] = 1; }
    return true;
  }
  /**
   * Read an object: one request for all of it (L.requests: [[address offset, size]], one after the other, for blocks far apart), then again whatever did not arrive whole (a wrong checksum, a short or
   * missing message). Never gives a partial object. onRetry(block count) is told of every repeat.
   */
  async function readObject(client, dev, L, base, { tries = 4, quiet = 400, timeout = 2500, onRetry = null } = {}) {
    const data = new Uint8Array(L.size);
    const have = new Uint8Array(L.size);
    // a block's `spare` last bytes may stay away: a field that the unit's document prints in another block
    const short = (b) => have.subarray(b.off, b.off + b.size - (b.spare ?? 0)).includes(0);
    const missing = () => L.blocks.filter(short);
    const ask = async (addr, size, want) => {
      try {
        await client.request(Uint8Array.from(rq1(model, dev, intToAddr(base + addr), size)), {
          collect: (m, r) => place(L, base, r ?? m.raw, data, have), complete: () => !want.some(short), quiet, resolveOnQuiet: true, timeout,
        });
      } catch (err) { if (err.cancelled || client.hold) throw err; }
    };
    if (L.requests) for (const [addr, size] of L.requests) await ask(addr, size, L.blocks.filter((b) => b.addr >= addr && b.addr < addr + size));
    else await ask(0, L.request, L.blocks);
    for (let t = 1; t < tries && missing().length; t++) {
      const m = missing();
      onRetry?.(m.length);
      for (const b of m) await ask(b.addr, b.size, [b]);
    }
    const m = missing();
    if (m.length === L.blocks.length) throw new Error('No reply to the data request.');
    if (m.length) throw new Error(`Incomplete reply: ${m.length} of ${L.blocks.length} blocks missing after ${tries} tries. Nothing was changed.`);
    return data;
  }
  function fromSyx(L, msgs, baseOf) {
    const d = L.init();
    const have = new Uint8Array(L.size);
    let base = null;
    for (const raw of msgs) {
      const p = parseDt1(raw, model);
      if (!p?.ok) continue;
      const b = baseOf(addrToInt(p.addr));
      if (b == null || (base !== null && b !== base)) continue;
      if (place(L, b, p, d, have)) base = b;
    }
    return base === null ? null : { data: d, base, complete: !have.includes(0) };
  }

  /** The name (16 characters) as one DT1. */
  const nameMessage = (dev, base, d) => dt1(model, dev, intToAddr(base), Array.from(d.subarray(0, NAME_LENGTH)));

  /** An effect block of a model's own, as effect() takes it, with its type list; labels: [[stored, text]]. */
  const typedParams = ({ labels, fixed = [], ...o }) => effect({ ...o, fixed: [typeParam('Type', o.prefix, o.section, o.group, o.base, o.typeAt, o.first, o.slots, o.types, 'block', labels), ...fixed] });

  const Z = { options: O, model, mfxTypes, chorusTypes, reverbTypes, mfxParams, plainFxParams, chorusParams, reverbParams, typedParams, effects, setType, locate, write, change, nameMessage, place, read: readObject, fromSyx };
  Z.tone = buildTone();
  Z.kit = buildKit();
  return Z;
}

/** Sections in the order a sound is made; within a card, the important settings first. */
const TONE_ORDER = {
  osc: [/^OSC Type/, /^VA Waveform$/, /Pulse/, /PWM/, /SuperSAW/, /PCM-Sync/, /Wave Group Type/, /Wave Group/, /^Wave L/, /^Wave R/, /^Gain/, /^Fat/, /Invert/, /Stereo/, /Tempo Sync/, /^FXM/, /Soft EQ/, /^Delay/],
  pitch: [/Coarse/, /^Fine/, /Stereo/, /Random/, /Keyfollow$/, /Env Depth/, /env time/, /env level/],
  filter: [/^Filter Type/, /TVF Filter/, /Slope/, /VCF Type/, /Cutoff Freq/, /TVF Resonance$/, /HPF/, /Cutoff Key/, /TVF Env Depth/, /Fine Depth/, /env time/, /env level/],
  amp: [/^Level$/, /^Pan$/, /env time/, /env level/],
};
function order(L, ranks) {
  const rank = (p) => { const r = ranks[p.section]; if (!r) return 0; const i = r.findIndex((re) => re.test(p.label)); return i < 0 ? r.length : i; };
  const cards = new Map();
  for (const p of L.params) { const k = `${p.section}/${p.group}`; if (!cards.has(k)) cards.set(k, []); cards.get(k).push(p); }
  L.params = [...cards.values()].flatMap((ps) => ps.map((p, i) => [rank(p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]));
}

// ------------------------------------------------------------------ names and instruments
export const NAME_LENGTH = 16;
/** The name: the first 16 bytes of a tone or kit. */
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME_LENGTH)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function setName(d, text) {
  const s = String(text ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME_LENGTH).padEnd(NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) d[i] = s.charCodeAt(i);
  return d;
}

const instCode = (bank, id, n) => (bank * 16384 + id) * 65536 + n;
export const instOf = (v) => { const hi = Math.floor(v / 65536); return [Math.floor(hi / 16384), hi % 16384, v % 65536]; };
const instList = (sets) => Object.entries(sets).flatMap(([id, names]) => names.map((n, i) => [instCode(0, Number(id), i), n]).slice(Number(id) ? 1 : 0));
const INST_LIST = instList(COMMON_INSTS);
const ALL_INSTS = instList(INSTS);
const INST_NAMES = new Map(ALL_INSTS);
/** The name of an instrument code (a kit's "Instrument" parameter). */
export const instName = (v) => { const [bank, id, n] = instOf(v); return INST_NAMES.get(v) ?? (n === 0 ? 'Off' : `${['Preset', 'User', 'Expansion'][bank] ?? bank} ${id}: ${n}`); };
/** The code of the instrument with this name in the lists every model shares, or null. */
export const instByName = (name) => INST_LIST.find(([, n]) => n === name)?.[0] ?? null;
export const waveName = (type, id, n) => (type === 0 ? WAVES[id]?.[n - 1] ?? null : null);
