// Every setting of the JoMoX XBase 999 and XBase 888 with its display's texts, from their OS; the bytes are in
// jomox-xbase999-memory.js. A kit and a step of a pattern hold their sounds in the same places, so one list makes both.
import * as M from './jomox-xbase999-memory.js';

const { L, H, REC, STEPS, S, P } = M;
const OFF_ON = [[0, 'OFF'], [1, 'ON']];
const WAVES = ['Sup (saw up)', 'Sdo (saw down)', 'TRI (triangle)', 'RCT (rectangle)'].map((t, i) => [i, t]);
const HEARD = { kick: 'Kick', snare: 'Snare', lotom: 'LoTom', hitom: 'HiTom', ch: 'HiHat closed', oh: 'HiHat open', clap: 'Clap', rim: 'Rims', crash: 'Crash', ride: 'Ride', filter: 'Filter' };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A Midi Track's note as the display spells it: 0 is C 1, MIDI note 36. */
export const NOTE0 = 36;
export const noteText = (v) => `${NOTES[v % 12].padEnd(2)}${Math.floor(v / 12) + 1}`;
const parseNote = (t) => { const m = /^\s*([a-g]#?)\s*([1-6])\s*$/i.exec(t); if (!m) return null; const v = NOTES.indexOf(m[1].toUpperCase()) + 12 * (Number(m[2]) - 1); return v >= 0 && v < 64 ? v : null; };
/** A knob's byte as the display shows it, 0-127; the unit keeps half steps. */
export const half = (v) => `${v >> 1}${v & 1 ? '.5' : ''}`;
const parseHalf = (t) => { const x = Number(String(t).trim().replace(',', '.')); return Number.isFinite(x) ? Math.round(x * 2) : null; };
const KNOB = { min: 0, max: 255, format: half, parse: parseHalf };
const times = (n, max) => ({ min: 0, max, format: (v) => String(v * n), parse: (t) => { const x = parseInt(t, 10); return Number.isFinite(x) ? Math.round(x / n) : null; } });

/** unit: 999 or 888. */
export function xbaseParams(unit) {
  const FULL = unit === 999;
  const three = M.three, SAMPLES = Array.from({ length: 31 }, (_, i) => [i, (FULL ? ['909', '808', 'CR7', 'JMX'][i] : null) ?? `S${String(i + 1).padStart(2, '0')}`]);

  // ------------------------------------------------------------------ the sounds
  // what a setting is: byte `at` of a kit, its controller cc and value(v) -> what that sends (default: the top seven bits)
  const SOUNDS = [];
  const add = (part, group, key, label, shown, at, o = {}) => SOUNDS.push({ part, group, key: `${part}.${key}`, label, shown, at, ...(o.options || o.bits ? {} : KNOB), ...o });
  const flag = (part, group, key, label, shown, at, shift, o = {}) => add(part, group, key, label, shown, at, { shift, bits: 1, options: OFF_ON, control: 'switch', ...o });
  const VELOCITY = 'ON: a note\'s velocity sets its loudness';

  add('kick', 'Kick', 'tune', 'Tune', 'Tune', L(0), { cc: 100 });
  add('kick', 'Kick', 'pitch', 'Pitch', 'Pitch', H(0), { cc: 101 });
  add('kick', 'Kick', 'decay', 'Decay', 'Decay', H(1), { cc: 102 });
  add('kick', 'Kick', 'harmonics', 'Harmonics', 'Harmo', L(2), { cc: 103 });
  add('kick', 'Kick', 'pulse', 'Pulse', 'Pulse', H(2), { cc: 104 });
  if (!FULL) add('kick', 'Kick', 'pitchenv', 'Pitch Envelope', 'PitEv', L(0x26));
  add('kick', 'Kick', 'noise', 'Noise', 'Noise', L(3), { cc: 105 });
  add('kick', 'Kick', 'attack', 'Attack', 'Attac', L(1), { cc: 106, bits: 7, min: 0, max: 127, value: (v) => v, back: (c) => c });
  add('kick', 'Kick', 'gate', 'Gate time', 'Gate', H(3), { cc: 99, shift: 3, bits: 4, min: 0, max: 15, value: (v) => v << 3, back: (c) => c >> 3 });
  add('kick', 'Kick', 'eq', 'EQ', 'EQ', H(3), { cc: 107, bits: 3, min: 0, max: 7, value: (v) => v << 4, back: (c) => c >> 4 });
  add('kick', 'Kick', 'compression', 'Compression', 'Compr', L(4), { cc: 98 });
  add('kick', 'Kick', 'level', 'Level', 'Level', H(4), { cc: 117 });
  flag('kick', 'Kick', 'velocity', 'Velocity', 'Veloc', H(3), 7, { help: VELOCITY });
  add('kick', 'Kick', 'scale', 'Scale', 'Scale', L(1), { shift: 7, bits: 1, options: [[0, 'LIN'], [1, 'SEM']], help: 'SEM: Tune goes in semitones' });

  add('snare', 'Snare', 'tune', 'Tune', 'Tune', L(5), { cc: 108 });
  add('snare', 'Snare', 'snappy', 'Snappy', 'Snapp', H(5), { cc: 109 });
  add('snare', 'Snare', 'decay', 'Decay', 'Decay', L(6), { cc: 110 });
  add('snare', 'Snare', 'detune', 'Detune', 'Detun', H(6), { cc: 111, bits: 4, ...times(8, 15), value: (v) => v << 3, back: (c) => c >> 3 });
  if (!FULL) { add('snare', 'Snare', 'metala', 'Metal Noise A', 'MtNzA', L(0x28), { help: 'With A and B at 0 the noise is white' }); add('snare', 'Snare', 'metalb', 'Metal Noise B', 'MtNzB', H(0x28)); }
  add('snare', 'Snare', 'noisetune', 'Noise Tune', 'NoiTu', L(7), { cc: 112 });
  add('snare', 'Snare', 'level', 'Level', 'Level', H(7), { cc: 118 });
  flag('snare', 'Snare', 'velocity', 'Velocity', 'Veloc', H(6), 7, { help: VELOCITY });

  for (const [part, group, w, cc, env] of [['lotom', 'LoTom', 8, 12, L(0x27)], ['hitom', 'HiTom', 10, 15, H(0x27)]]) {
    add(part, group, 'tune', 'Tune', 'Tune', L(w), { cc });
    add(part, group, 'decay', 'Decay', 'Decay', H(w), { cc: cc + 1, bits: 6, ...times(2, 63), value: (v) => v << 1, back: (c) => c >> 1 });
    if (!FULL) add(part, group, 'pitchenv', 'Pitch Envelope', 'PitEv', env);
    add(part, group, 'level', 'Level', 'Level', L(w + 1), { cc: cc + 2 });
    flag(part, group, 'velocity', 'Velocity', 'Veloc', H(w), 6, { help: VELOCITY });
  }

  add('hihat', 'HiHat', 'tune', 'Tune', 'Tune', L(12), { cc: 18 });
  add('hihat', 'HiHat', 'chattack', 'Closed Attack', 'CHAtt', H(12), { cc: 19 });
  add('hihat', 'HiHat', 'chpeak', 'Closed Peaktime', 'CHPkT', H(13), { cc: 20 });
  add('hihat', 'HiHat', 'chdecay', 'Closed Decay', 'CHDec', L(13), { cc: 21, max: 250 });
  add('hihat', 'HiHat', 'ohattack', 'Open Attack', 'OHAtt', L(14), { cc: 22 });
  add('hihat', 'HiHat', 'ohpeak', 'Open Peaktime', 'OHPkT', L(15), { cc: 23 });
  add('hihat', 'HiHat', 'ohdecay', 'Open Decay', 'OHDec', H(14), { cc: 24, max: 250 });
  add('hihat', 'HiHat', 'sample', 'Sample', 'Smple', L(16), { cc: 63, bits: 5, options: SAMPLES, control: 'list', value: (v) => v });
  flag('hihat', 'HiHat', 'reverse', 'Reverse', 'Revrs', L(16), 6, { cc: 62, value: (v) => 20 + v });
  const source = [0, 1, 0, 2]; // the bits 2 are no choice of the unit's
  add('hihat', 'HiHat', 'source', 'Source', 'Sourc', H(18), {
    cc: 62, shift: 3, bits: 2, options: [[0, 'NOR'], [1, 'FIL'], [2, 'NOI']], value: (v) => 32 + v, help: 'NOR: the sample. FIL: the sample through the HiHat filter. NOI: noise through it',
    read: (b) => source[b >> 3 & 3], write: (b, v) => (source[b >> 3 & 3] === v ? b : b & ~0x18 | [0, 8, 24][v]),
  });
  add('hihat', 'HiHat', 'cutlp', 'Cutoff LP', 'CutLP', L(17), { cc: 60 });
  add('hihat', 'HiHat', 'cuthp', 'Cutoff HP', 'CutHP', H(17), { cc: 59 });
  add('hihat', 'HiHat', 'reso', 'Resonance', 'Reson', L(18), { cc: 61 });
  add('hihat', 'HiHat', 'level', 'Level', 'Level', H(16), { cc: 25 });
  flag('hihat', 'HiHat', 'velocity', 'Velocity', 'Veloc', L(16), 7, { help: VELOCITY });

  for (const [part, group, w, cc, sampleCc, sample0, reverse, peak] of [['clap', 'Clap', 0x13, 26, 63, 32, 24, 255], ['rim', 'Rims', 0x17, 44, 63, 64, 22, 255], ['crash', 'Crash', 0x1b, 49, 63, 96, 26, 250], ['ride', 'Ride', 0x1f, 54, 70, 0, 28, 250]]) {
    add(part, group, 'tune', 'Tune', 'Tune', L(w), { cc });
    add(part, group, 'attack', 'Attack', 'Attac', H(w), { cc: cc + 1 });
    add(part, group, 'peak', 'Peaktime', 'PeakT', H(w + 1), { cc: cc + 2, max: peak });
    add(part, group, 'decay', 'Decay', 'Decay', L(w + 1), { cc: cc + 3 });
    add(part, group, 'sample', 'Sample', 'Smple', H(w + 2), { cc: sampleCc, bits: 5, options: SAMPLES, control: 'list', value: (v) => sample0 + v });
    flag(part, group, 'reverse', 'Reverse', 'Revrs', H(w + 2), 6, { cc: 62, value: (v) => reverse + v });
    add(part, group, 'level', 'Level', 'Level', L(w + 3), { cc: cc + 4 });
    flag(part, group, 'velocity', 'Velocity', 'Veloc', H(w + 2), 7, { help: VELOCITY });
  }

  if (FULL) {
    for (const [key, label, w, left, right] of [['cut', 'Cutoff', 0x26, 88, 85], ['q', 'Q', 0x27, 89, 86], ['res', 'Resonance', 0x28, 90, 87]]) {
      add('filter', 'Filter', `${key}l`, `${label} Left`, { cut: 'CutL', q: 'Q_L', res: 'ResL' }[key], H(w), { cc: left });
      add('filter', 'Filter', `${key}r`, `${label} Right`, { cut: 'CutR', q: 'Q_R', res: 'ResR' }[key], L(w), { cc: right });
    }
    add('filter', 'Filter', 'gain', 'Gain', 'Gain', H(0x29), { help: 'Into both filters, and from the stereo input. Controller 91, which the manual gives it, moves VCA Out' });
    add('filter', 'Filter', 'vca', 'VCA Out', 'VCAOu', L(0x29), { cc: 92 });
  }

  // ------------------------------------------------------------------ what only a kit has: LFOs, the filter's wiring
  const KIT_ONLY = SOUNDS.length;
  const DESTS = ['BDt Kick Tune', 'SDt Snare Tune', 'LTt LoTom Tune', 'HTt HiTom Tune', 'HHt HiHat Tune', 'HHF HiHat filter', 'CPt Clap Tune', 'RMt Rims Tune', 'CRt Crash Tune', 'RDt Ride Tune', ...(FULL ? ['FCR Cutoff Right', 'FCL Cutoff Left'] : [])];
  const DESTS2 = [...DESTS.slice(0, 4), ...DESTS.slice(10)];
  [[1, 0x23, 75, 0, DESTS], [2, 0x24, 79, 4, DESTS2]].forEach(([n, w, cc, shift, dests]) => {
    const group = `LFO ${n}`, opts = dests.map((t, i) => [i, t]);
    add('lfo', group, `wave${n}`, 'Waveform', `L${n}Wav`, H(0x25), { cc, shift, bits: 2, options: WAVES, nibble: shift });
    add('lfo', group, `dest${n}`, 'Destination', `L${n}Des`, L(0x25), { cc: cc + 1, shift, bits: 4, options: opts, value: (v) => v, dynamic: (d) => { const v = d[L(0x25)] >> shift & 15; return v < dests.length ? {} : { options: [...opts, [v, `none (${v})`]] }; } });
    add('lfo', group, `int${n}`, 'Intensity', `L${n}Int`, L(w), { cc: cc + 2, help: '0 turns it off' });
    add('lfo', group, `rate${n}`, 'Rate', `L${n}Rat`, H(w), { cc: cc + 3, help: 'Follows the tempo' });
    flag('lfo', group, `sync${n}`, 'Synchronization', `L${n}Syn`, H(0x25), shift + 3, { cc, nibble: shift, help: 'ON: starts again with every hit of the instrument it moves' });
  });
  const MODES = [[0, 'LP'], [1, 'HP'], [2, 'BP'], [3, 'Not']], ROUTES = [[0x01, 'Stereo'], [0x19, 'Parall'], [0x03, 'Serial'], [0x06, 'Fedback'], [0x1e, 'FedbPar']];
  if (FULL) {
    const W = 'Filter wiring', one = (key, label, at, shift, cc0) => flag('filter', W, `in.${key}`, label, '', at, shift, { options: [[0, 'x (out)'], [1, '^ (in)']], cc: 93, value: (v) => cc0 + v, help: `Filter Routing: ^ plugs ${label} into the filter` });
    add('filter', W, 'model', 'Mode Left', 'MdeL', H(0x2a), { cc: 93, bits: 2, options: MODES, value: (v) => 4 + v });
    add('filter', W, 'moder', 'Mode Right', 'MdeR', L(0x2a), { cc: 93, shift: 6, bits: 2, options: MODES, value: (v) => v });
    add('filter', W, 'route', 'Routing', '', L(0x2a), { cc: 93, bits: 6, options: ROUTES, value: (v) => 8 + ROUTES.findIndex(([x]) => x === v), dynamic: (d) => { const v = d[L(0x2a)] & 63; return ROUTES.some(([x]) => x === v) ? {} : { options: [...ROUTES, [v, `(${v})`]] }; }, help: 'Filter Routing: how the two filters are joined' });
    ['Kick', 'Snare', 'LoTom', 'HiTom', 'HiHat', 'Clap'].forEach((n, i) => one(n.toLowerCase(), n, H(0x2a), 2 + i, 13 + 2 * i));
    one('rim', 'Rims', H(9), 6, 25); one('crash', 'Crash', H(9), 7, 27); one('ride', 'Ride', H(9), 5, 29);
  }

  // ------------------------------------------------------------------ the kit page
  const rawOf = (p, d) => (p.read ? p.read(d[p.at]) : d[p.at] >> (p.shift ?? 0) & (1 << (p.bits ?? 8)) - 1);
  /** The controller that says how setting p stands in kit d, or null. */
  const controllerOf = (p, d, ctx, now = rawOf(p, d)) => {
    if (!p.cc) return null;
    const v = p.nibble !== undefined ? d[p.at] >> p.nibble & 11 : (p.value ?? ((x) => x >> 1))(now);
    return v < 0 ? null : [0xb0 | (ctx?.channel ?? 0) & 15, p.cc, Math.min(127, v)];
  };
  const helpOf = (p) => [p.help, p.shown && p.shown !== p.label ? `${p.shown} on the display` : null, p.cc ? `controller ${p.cc}` : 'no controller: heard after Send changes'].filter(Boolean).join('; ');
  const plain = ({ part, at, cc, value, back, read, write, nibble, shown, ...p }) => ({ ...p, offset: at, ...(read ? { get: (d) => read(d[at]), set: (d, v) => { d[at] = write(d[at], v); } } : {}) });
  const SECTION = { kick: 'kick', snare: 'snare', lotom: 'toms', hitom: 'toms', hihat: 'hihat', clap: 'clap', rim: 'clap', crash: 'cymbals', ride: 'cymbals', filter: 'filter', lfo: 'lfo' };
  const SECTIONS = [['kick', 'Kick'], ['snare', 'Snare'], ['toms', 'Toms'], ['hihat', 'HiHat'], ['clap', 'Clap, Rims'], ['cymbals', 'Crash, Ride'], ...(FULL ? [['filter', 'Filter']] : []), ['lfo', 'LFOs']].map(([key, label]) => ({ key, label }));
  const KIT_PARAMS = SOUNDS.map((p) => ({ ...plain(p), section: SECTION[p.part], help: helpOf(p), send: (v, ctx, d) => controllerOf(p, d, ctx, v) }));
  const groups = (ps) => [...new Set(ps.map((p) => p.group))].map((group) => ({ group }));
  const envelope = (part, a, h, dec) => ({ envelope: { keys: { attack: `${part}.${a}`, hold: `${part}.${h}`, decay: `${part}.${dec}` } } });
  const KIT_INFO = {
    ...Object.fromEntries(['Kick', 'Snare', 'LoTom', 'HiTom', 'HiHat'].map((g) => [g, { envelope: false }])),
    Clap: envelope('clap', 'attack', 'peak', 'decay'), Rims: envelope('rim', 'attack', 'peak', 'decay'), Crash: envelope('crash', 'attack', 'peak', 'decay'), Ride: envelope('ride', 'attack', 'peak', 'decay'),
  };
  /** Every controller of a kit, each once. */
  function controllers(d, ctx) {
    const seen = new Set(), out = [];
    for (const p of SOUNDS) { const m = controllerOf(p, d, ctx), k = m && (p.nibble !== undefined ? `n${p.cc}` : `${p.at}.${p.shift ?? 0}.${p.cc}`); if (m && !seen.has(k)) { seen.add(k); out.push(m); } }
    return out;
  }
  /** What controller `cc` with value `v` does to kit `d`, as the unit takes it: true when something changed. */
  function applyController(d, cc, v) {
    if (cc === 113 || cc === 114) cc -= 15; // the two that also come from the knobs' second numbers
    if (cc === 91) cc = 92;
    const hits = SOUNDS.filter((p) => p.cc === cc);
    if (!hits.length) return false;
    let p = hits[0], before = d[p.at];
    if (p.nibble !== undefined) { d[p.at] = d[p.at] & ~(15 << p.nibble) | (v & 15) << p.nibble; return d[p.at] !== before; }
    let x;
    const put = (key, n) => { p = SOUNDS.find((q) => q.key === key); before = d[p.at]; const m = (1 << p.bits) - 1 << (p.shift ?? 0); d[p.at] = d[p.at] & ~m | n << (p.shift ?? 0) & m; return d[p.at] !== before; };
    // values beyond those it sends, as it takes them
    if (cc === 62 && v < 20) return put(`${['hihat', 'rim', 'clap', 'crash', 'ride'][v >> 2]}.sample`, v & 3);
    if (cc === 62 && v >= 32 && v < 64) v = [32, 33, 34, 33][v & 3];
    if (cc === 63) return put(`${['hihat', 'clap', 'rim', 'crash'][v >> 5]}.sample`, v & 31);
    if (cc === 70) return v < 32 && put('ride.sample', v);
    if (cc === 76 || cc === 80) return put(p.key, v & 15);
    if ([62, 63, 93].includes(cc) || p.options) {
      p = hits.find((q) => q.options.some(([o]) => q.value(o) === v)); if (!p) return false;
      before = d[p.at]; x = p.options.find(([o]) => p.value(o) === v)[0];
    } else { if (controllerOf(p, d)[2] === v) return false; x = Math.min(p.max, (p.back ?? ((c) => c << 1))(v)); }
    if (p.write) d[p.at] = p.write(d[p.at], x);
    else { const m = (1 << (p.bits ?? 8)) - 1 << (p.shift ?? 0); d[p.at] = d[p.at] & ~m | x << (p.shift ?? 0) & m; }
    return d[p.at] !== before;
  }

  // ------------------------------------------------------------------ a pattern: 16 steps with sounds of their own
  const each = (f) => Array.from({ length: STEPS }, (_, k) => f(k, k * REC));
  const ps = [];
  const PATTERN_GROUP = 'Pattern', TRACKS = [0, 1, 2, 3].map((t) => `Midi Track ${t + 1}`);
  ps.push(
    { section: 'steps', key: 'last', label: 'Last Step', group: PATTERN_GROUP, offset: P.last, min: 1, max: STEPS, control: 'number', get: M.lastOf, set: (d, v) => { d[P.last] = v; }, help: 'How many of the 16 steps play' },
    { section: 'steps', key: 'scale', label: 'Scale', group: PATTERN_GROUP, offset: P.scale, bits: 2, options: M.SCALES.map((s, i) => [i, s.label]), relayout: true, help: 'The length of a step, as the SCALE lamps' },
    { section: 'steps', key: 'alt', label: 'A/B Play Mode', group: PATTERN_GROUP, offset: P.flags, bits: 1, options: [[0, 'FIX'], [1, 'ALT']], help: 'FIX: one part over and over. ALT: A, then B, 32 steps in all; A/B Play M. on the display' },
    { section: 'steps', key: 'part', label: 'Part', group: PATTERN_GROUP, offset: P.flags, shift: 6, bits: 1, options: [[0, 'A'], [1, 'B']], help: 'The part FIX plays, as the A/B lamps' },
  );
  const drums = M.DRUMS.map((key, n) => [key, n]).filter(([key]) => FULL || key !== 'filter'), sounding = drums.filter(([key]) => key !== 'filter');
  ['A', 'B'].forEach((part, b) => {
    const G = `Part ${part}`;
    for (const [what, word, list] of [['hits', '', drums], ['accents', ' Accent', sounding]]) for (const [key, n] of list) {
      ps.push(...each((k) => ({ section: 'steps', key: `${part}.${key}${word ? '.acc' : ''}${k + 1}`, label: `Step ${k + 1} ${HEARD[key]}${word}`, group: `${G}${word ? ' accents' : ''}`, offset: k * REC + (n < 8 ? L : H)(S[what][b]), shift: n & 7, bits: 1, options: [[0, '-'], [1, 'on']] })));
    }
  });
  for (const [key, [at, shift]] of Object.entries(M.SHIFT)) {
    ps.push(...each((k, o) => ({
      section: 'steps', key: `shuffle.${key}${k + 1}`, label: `Step ${k + 1} ${key === 'ch' ? 'HiHat' : HEARD[key]}`, group: 'Shuffle', offset: o + at, shift, bits: 4, min: -8, max: 7, format: (v) => (v > 0 ? `+${v}` : String(v)),
      get: (d) => ((d[o + at] >> shift & 15) ^ 8) - 8, set: (d, v) => { d[o + at] = d[o + at] & ~(15 << shift) | (v & 15) << shift; },
      dynamic: (d) => { const v = ((d[o + at] >> shift & 15) ^ 8) - 8, r = M.shuffleRange(d); return { min: Math.min(v, r.min), max: Math.max(v, r.max) }; },
    })));
  }
  const inSteps = SOUNDS.slice(0, KIT_ONLY);
  const enums = (options) => (options ? { options } : {});
  for (const p of inSteps) {
    ps.push(...each((k, o) => ({
      ...plain(p), ...enums(p.options), control: undefined, help: undefined, section: SECTION[p.part], key: `${p.key}${k + 1}`, label: `Step ${k + 1} ${p.label}`, offset: o + p.at,
      ...(p.read ? { get: (d) => p.read(d[o + p.at]), set: (d, v) => { d[o + p.at] = p.write(d[o + p.at], v); } } : {}),
    })));
  }
  TRACKS.forEach((group, t) => {
    const at = H(S.notes[t]), own = { section: 'tracks', group: `${group} out`, offset: P.tracks[t] };
    ps.push({ ...own, key: `t${t}.ch`, label: 'Channel', bits: 4, control: 'list', options: each((k) => [k, `Ch${String(k + 1).padStart(2, '0')}`]), help: `The MIDI channel it sends on${!FULL && t < 2 ? '. OS 1.13 forgets it when a kit is selected or at power-on and sends on 1, until the next pattern starts' : ''}` });
    ps.push({ ...own, key: `t${t}.len`, label: 'Length', shift: 7, bits: 1, options: [[0, 'Sta'], [1, 'Leg']], help: 'Sta: every step starts its note. Leg: the same note on the next step goes on' });
    ps.push(...each((k, o) => ({ section: 'tracks', key: `t${t}.on${k + 1}`, label: `Step ${k + 1} On`, group, offset: o + at, shift: 7, bits: 1, options: [[0, '-'], [1, 'on']] })));
    ps.push(...each((k, o) => ({ section: 'tracks', key: `t${t}.note${k + 1}`, label: `Step ${k + 1} Note`, group, offset: o + at, bits: 6, min: 0, max: 63, format: noteText, parse: parseNote })));
    ps.push(...each((k, o) => ({ section: 'tracks', key: `t${t}.acc${k + 1}`, label: `Step ${k + 1} Accent`, group, offset: o + at, shift: 6, bits: 1, options: [[0, '-'], [1, 'on']] })));
  });
  const wide = (group) => ({ group, wide: true });
  const instruments = groups(inSteps).map((g) => g.group);
  const PATTERN_LAYOUT = [{ group: PATTERN_GROUP }, ...['Part A', 'Part A accents', 'Part B', 'Part B accents', 'Shuffle', ...instruments].map(wide), ...TRACKS.flatMap((t) => [{ group: `${t} out` }, wide(t)])];
  const PATTERN_SECTIONS = [{ key: 'steps', label: 'Steps' }, ...SECTIONS.filter((x) => x.key !== 'lfo'), { key: 'tracks', label: 'Midi Tracks' }];
  const lanes = (group) => Object.fromEntries([...new Set(ps.filter((p) => p.group === group && /^Step \d/.test(p.label)).map((p) => p.label.replace(/^Step \d+ /, '')))].map((l) => [l, l]));
  const steps = (group, height, o = {}) => ({ end: M.lastOf, lanes: lanes(group), height, ...o });
  const HITS = `Which steps play each instrument.${FULL ? ' Filter: the step sets the filter from the Filter tab (PATT mode).' : ''}`, ACC = 'Steps played louder. An accent is heard only where the instrument plays.';
  const PATTERN_INFO = {
    'Part A': { note: HITS, steps: steps('Part A', 26) }, 'Part A accents': { note: ACC, steps: steps('Part A accents', 26) },
    'Part B': { note: `${HITS} Part B plays after A with ALT, or alone.`, steps: steps('Part B', 26) }, 'Part B accents': { note: ACC, steps: steps('Part B accents', 26) },
    Shuffle: { note: 'How much later (+) or earlier (-) a step comes, in 1/192 of a bar. Both parts share it.', steps: steps('Shuffle', 40, { zero: Object.fromEntries(Object.keys(lanes('Shuffle')).map((l) => [l, 0])) }) },
    ...Object.fromEntries(instruments.map((g) => [g, { envelope: false, note: g === 'Filter' ? 'The filter settings of each step, 0-127: used in PATT mode where Filter is on for that step.' : `The ${g} sound of each step, amounts in the display's 0-127: heard in PATT mode where it plays. In PERF mode the kit sounds instead.${g === 'HiHat' ? ' Source shares its place with the note of Midi Track 3: one changes the other.' : ''}`, steps: steps(g, 30) }])),
    ...Object.fromEntries(TRACKS.map((t) => [t, { note: `Notes for another instrument on MIDI OUT; C 1 is MIDI note 36. Both parts play the same ones.${t === TRACKS[2] ? ' In PATT mode the note also sets the HiHat\'s Source on that step: C 3-G 3 and G#5-D#6 make it NOI, G#1-D#2 and E 4-B 4 FIL.' : ''}`, steps: steps(t, 48) }])),
  };

  // ------------------------------------------------------------------ pans and mutes: live only, never in a kit
  const PANNED = ['Snare', 'LoTom', 'HiTom', 'HiHat', 'Clap', 'Rims', 'Crash', 'Ride'], MUTED = FULL ? ['Kick', ...PANNED] : [];
  const cc = (n, v, ctx) => [0xb0 | (ctx?.channel ?? 0) & 15, n, v];
  const panText = (v) => (v === 64 ? 'c' : v < 64 ? `< ${64 - v}` : `> ${v - 64}`);
  const parsePan = (t) => { const m = /^\s*([<>lr]?)\s*(\d+)\s*$/i.exec(t); return /^\s*c/i.test(t) ? 64 : m ? 64 + (/[<l]/i.test(m[1]) ? -1 : 1) * Number(m[2]) : null; };
  const MIX_SIZE = PANNED.length + MUTED.length;
  const MIX_PARAMS = [
    ...PANNED.map((n, i) => ({ key: `pan${i}`, label: n, group: 'Stereo Panning', offset: i, min: 0, max: 127, format: panText, parse: parsePan, bipolar: true, center: 64, help: `c is the centre; controller ${33 + i}`, send: (v, ctx) => cc(33 + i, v, ctx) })),
    ...MUTED.map((n, i) => ({ key: `mute${i}`, label: n, group: 'Mutes', offset: PANNED.length + i, bits: 1, options: OFF_ON, control: 'switch', help: 'ON is silent in the stereo mix; controller 93', send: (v, ctx) => cc(93, 31 + 2 * i + v, ctx) })),
  ];
  const initMix = () => Uint8Array.from({ length: MIX_SIZE }, (_, i) => (i < PANNED.length ? 64 : 0));
  const PAN_AT = [H(9), L(9), H(10), L(10), H(11), L(11), H(12), L(12)];
  /** The pans as the settings of a dump hold them. */
  const mixFrom = (settings, was = initMix()) => { const d = Uint8Array.from(was); PAN_AT.forEach((at, i) => { d[i] = settings[at] >> 1; }); return d; };

  // ------------------------------------------------------------------ the unit's settings: shown only
  const show = (key, label, group, offset, o) => ({ key, label, group, offset, size: 1, min: 0, max: 255, control: 'list', readOnly: true, ...o });
  const plus1 = { format: (v) => three(v + 1) };
  const FLAGS = H(1), sw = (key, label, shift, options, help) => show(key, label, 'MIDI', FLAGS, { shift, bits: 1, options, help });
  const SETTINGS = [
    show('rx', 'Receive Channel', 'MIDI', L(0), { ...plus1, help: 'RcvCh on the display' }), show('tx', 'Transmit Channel', 'MIDI', H(0), { ...plus1, help: 'TxmCh on the display' }),
    sw('split', 'Split Mode', 0, [[0, 'SM1'], [1, 'SM2']], 'SM1: a note for each instrument. SM2: notes 36-71 play the Kick at their pitch, the instruments follow 36 notes higher'),
    sw('clock', 'Clock Source', 3, [[0, 'INT'], [1, 'MID']]), sw('txprg', 'Transmit Program Change', 2, OFF_ON, 'TxPrg on the display'), sw('txctr', 'Transmit Controllers', 4, OFF_ON, 'TxCtr on the display'),
    sw('txtrg', 'Transmit Note Triggers', 7, OFF_ON, 'TxTrg on the display'), sw('txclk', 'Transmit MIDI Clock', 5, OFF_ON, 'TxClk on the display'),
    show('mode', 'Mode', 'Playing', L(2), { options: [[0, 'PERF'], [1, 'PATT'], [2, 'SONG']], get: (d) => (d[L(2)] & 4 ? 2 : d[L(2)] & 2 ? 1 : 0), set: () => {} }),
    show('tempo', 'BPM', 'Playing', H(2), { format: (v) => (v ? three(v + 38) : 'MID'), help: 'MID follows the MIDI clock' }), show('metro', 'Metronome', 'Playing', FLAGS, { shift: 6, bits: 1, options: OFF_ON }),
    show('kit', 'Kit', 'Playing', L(3), { format: three }), show('pattern', 'Pattern', 'Playing', L(13), plus1),
    ...[['Kick', H(4)], ['Snare', L(4)], ['LoTom', H(5)], ['HiTom', L(5)], ['HiHat', H(6)], ['Clap', L(6)], ['Rims', H(7)], ['Crash', L(7)], ['Ride', H(8)], ['Vol', L(8)]].map(([label, at], i) => show(`vol${i}`, label, 'Volume', at, { format: (v) => three(v >> 1) })),
    ...PANNED.map((n, i) => show(`span${i}`, n, 'Stereo Panning', PAN_AT[i], { format: (v) => panText(v >> 1) })),
  ];
  const groupsOf = (list) => groups(list).map((g) => ({ ...g }));
  return {
    unit, FULL, SAMPLES, SOUNDS, HEARD, KIT_PARAMS, KIT_SECTIONS: SECTIONS, KIT_LAYOUT: groupsOf(KIT_PARAMS), KIT_INFO, controllers, controllerOf, applyController,
    PATTERN_PARAMS: ps, PATTERN_SECTIONS, PATTERN_LAYOUT, PATTERN_INFO, MIX_SIZE, MIX_PARAMS, MIX_LAYOUT: groupsOf(MIX_PARAMS), PANNED, MUTED, initMix, mixFrom, SETTINGS, SETTINGS_LAYOUT: groupsOf(SETTINGS),
  };
}
