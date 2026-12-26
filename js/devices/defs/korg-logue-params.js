// Parameters of the Korg minilogue family. A model (korg-minilogue.js) lists its rows with the makers here; the sequencer,
// its motion lanes, the global settings and the tunings are built from the model's shape. Every place, range and text comes
// from the system programs (docs/devices/korg-minilogue.md).

export const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const list = (...x) => x.map((l, i) => [i, l]);
export const OFF_ON = list('Off', 'On'), WAVES = list('SQR', 'TRI', 'SAW'), FEET = list('16\'', '8\'', '4\'', '2\''), TRACK = list('0%', '50%', '100%');
export const plus = (v) => (v > 0 ? `+${v}` : String(v));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const cut = (text) => (t) => { const v = Number.parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? text(v) : null; };

// ---------------------------------------------------------------- what the display says
/** The PITCH knob: a dead place in the middle, then in steps of 1, 2 and 8. */
export function pitchCents(v) {
  const x = Math.abs(v - 512), n = x < 20 ? 0 : x < 36 ? x - 20 : x < 156 ? 2 * x - 56 : x < 508 ? 8 * x - 992 : 3072;
  return ((v < 512 ? -n : n) * 100 + 255) >> 8;
}
export const pitchEgCents = (v) => { const x = Math.abs(v - 512), n = x < 20 ? 0 : x < 36 ? x - 20 : x < 156 ? 2 * x - 56 : x < 508 ? 8 * x - 992 : 3072; return ((v < 512 ? -n : n) * 400 + 255) >> 8; };
export function egPercent(v) {
  const x = Math.max(0, Math.min(Math.abs(v - 512) - 20, 481)), y = (x * x * 0x1221) >> 18, p = (y * 100 + 0xfff) >> 12;
  return v < 512 ? -p : p;
}
const cents = (t) => { const v = Number.parseFloat(String(t)); return Number.isFinite(v) ? v : null; };
/** The knob setting whose shown number f() is nearest to a wanted one, and the same for a typed text. */
export const nearest = (f, want) => { let best = 512; for (let v = 0; v < 1024; v++) if (Math.abs(f(v) - want) < Math.abs(f(best) - want)) best = v; return best; };
export const near = (f) => (t) => { const want = cents(t); return want === null ? null : nearest(f, want); };
export const PITCH = { format: (v) => ct(pitchCents(v)), parse: near(pitchCents), help: 'Up to an octave down or up, in cents. The middle of the knob is 0.' };
export const SCALES = [...['Equal Temp', 'Pure Major', 'Pure Minor', 'Pythagorean', 'Werckmeister', 'Kirnberger', 'Slendro', 'Pelog', 'Ionian', 'Dorian', 'Aeolian', 'Major Penta', 'Minor Penta', 'Reverse', ...range(6, (i) => `AFX00${i + 1}`), ...range(3, (i) => `DC00${i + 1}`)].map((l, i) => [i, l]),
  ...range(6, (i) => [128 + i, `USER SCALE ${i + 1}`]), ...range(6, (i) => [134 + i, `USER OCTAVE ${i + 1}`])];
export const ct = (v) => `${plus(v)} Ct`;
const SYNC = ['4', '2', '1', '3/4', '1/2', '3/8', '1/3', '1/4', '3/16', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32', '1/64'];
export const lfoSync = (v) => SYNC[v >> 6];

// ---------------------------------------------------------------- makers of parameters
/** A knob of 1024 values: the high byte at hi, the two low bits at lo from bit `shift`. */
export const ten = (key, label, group, hi, lo, shift, cc, x = {}) => ({
  key, label, group, offset: hi, min: 0, max: 1023, control: 'knob', cc,
  get: (d) => (d[hi] << 2) | ((d[lo] >> shift) & 3), set: (d, v) => { d[hi] = v >> 2; d[lo] = (d[lo] & ~(3 << shift)) | ((v & 3) << shift); }, ...x,
});
export const pick = (key, label, group, offset, shift, bits, options, cc, x = {}) => ({ key, label, group, offset, shift, bits, options, cc, ...x });
/** A whole byte; a stored FF is the unit's own default. */
export const byte = (key, label, group, offset, min, max, x = {}) => {
  const { bias = 0, start, ...rest } = x;
  return { key, label, group, offset, min, max, ...rest, get: (d) => (start !== undefined && d[offset] === 255 ? start : d[offset] - bias), set: (d, v) => { d[offset] = v + bias; } };
};

/** The CC value for a setting, and back. A knob has 128 places over MIDI, a switch splits the 128 evenly. */
export const toCC = (p, v) => (p.options ? Math.round((127 * p.options.findIndex(([k]) => k === v)) / (p.options.length - 1)) : v >> 3);
export const fromCC = (p, c) => (p.options ? p.options[(c * p.options.length) >> 7][0] : (c << 3) | (c >> 4));

export const TIE = 73, NONE = -1, STEPS = 16;
const u16 = (d, o) => d[o] | (d[o + 1] << 8), put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8; };
const bit = (d, o, s) => (u16(d, o) >> s) & 1, setBit = (d, o, s, on) => put16(d, o, on ? u16(d, o) | (1 << s) : u16(d, o) & ~(1 << s));
export const RESOLUTION = list('1/16', '1/8', '1/4', '1/2', '1/1');
export const gateText = (v) => (v >= TIE ? 'TIE' : `${Math.trunc((v * 100) / 72)}%`);

/**
 * T.seq: { at, voices, steps, size, motion } where the sequence starts, how many notes a step holds, its first step, their size,
 * where the motion starts in one. The rest defaults to the minilogue: length, resolution, on, has (steps with notes; without it
 * the velocity tells), active, moves (steps with motion), slide, slots, bits (offsets), room (places for the notes of a step), points (values of a lane in a step),
 * fine (values of 1024: the high bytes of the points, then their two low bits), lane (bytes of a lane in a step), swing (what is added to the stored swing).
 */
export function sequencer(T, byId) {
  const Q = { length: 7, resolution: 10, on: 12, slots: 16, bits: 24, room: T.seq.voices, points: 2, lane: T.seq.points ?? 2, ...T.seq }, at = Q.at, V = Q.voices, ON = at + Q.on, SLOT = at + Q.slots, BITS = at + Q.bits, N = Q.points, step = (s) => at + Q.steps + Q.size * s;
  const HAS = Q.has && at + Q.has, ACTIVE = Q.active && at + Q.active, MOVES = Q.moves && at + Q.moves, SLIDE = Q.slide && at + Q.slide;
  const note = (s, v) => step(s) + v, vel = (s, v) => step(s) + Q.room + v, gate = (s, v) => step(s) + 2 * Q.room + v, first = (s, k) => step(s) + Q.motion + Q.lane * k, TOP = Q.fine ? 1023 : 255;
  const value = (d, f, o) => (Q.fine ? (d[f + o] << 2) | ((d[f + N + (o >> 2)] >> (2 * (o & 3))) & 3) : d[f + o]);
  const setValue = (d, f, o, v) => { if (!Q.fine) { d[f + o] = v; return; } const low = f + N + (o >> 2), s = 2 * (o & 3); d[f + o] = v >> 2; d[low] = (d[low] & ~(3 << s)) | ((v & 3) << s); };
  const holds = (d, s) => range(V).some((v) => d[vel(s, v)]), firstActive = (d) => { const n = ACTIVE ? range(STEPS).findIndex((s) => bit(d, ACTIVE, s)) : 0; return n < 0 ? 0 : n; };
  /** A step is on when it gets its first note, and off when it loses its last: as the unit records and clears it. */
  const settle = (d, s, had) => { const has = holds(d, s); if (HAS) setBit(d, HAS, s, has); if (has !== had) setBit(d, ON, s, has); };
  const sound = (d, s, v) => { if (!d[vel(s, v)]) { d[vel(s, v)] = 100; d[gate(s, v)] = 128 | d[at + 9]; if (!d[note(s, v)]) d[note(s, v)] = 60; } };
  const G = 'Sequencer', S = 'Steps', X = 'Motion', big = { section: 'seq', generator: false };
  const settings = [
    { key: 'bpm', label: 'BPM', group: G, offset: at + 4, size: 2, littleEndian: true, min: 100, max: 3000, control: 'knob', format: (v) => (v / 10).toFixed(1), parse: cut((v) => Math.round(v * 10)) },
    { key: 'length', label: 'Step Length', group: G, offset: at + Q.length, min: 1, max: 16, relayout: true, help: `The steps that play, 1 to 16.${ACTIVE ? ' Not below the first active step.' : ''}`, ...(ACTIVE ? { get: (d) => d[at + Q.length], set: (d, v) => { d[at + Q.length] = Math.max(v, firstActive(d) + 1); } } : {}) },
    { key: 'resolution', label: 'Step Resolution', group: G, offset: at + Q.resolution, options: RESOLUTION },
    { key: 'swing', label: 'Swing', group: G, offset: at + 8, ...(Q.swing ? { bias: Q.swing } : { signed: true }), min: -75, max: 75, unit: '%' },
    { key: 'gate', label: 'Default Gate Time', group: G, offset: at + 9, min: 0, max: 72, format: gateText, parse: cut((v) => Math.ceil((v * 72) / 100)), help: 'The gate time new notes get.' },
  ].map((p) => ({ ...p, ...big }));
  const steps = range(STEPS).flatMap((s) => [
    { key: `s${s}on`, label: `Step ${s + 1}`, group: S, offset: ON, options: OFF_ON, get: (d) => bit(d, ON, s), set: (d, v) => setBit(d, ON, s, v && holds(d, s)) },
    ...(ACTIVE ? [{ key: `s${s}active`, label: `Step ${s + 1} Active`, group: S, offset: ACTIVE, options: OFF_ON, get: (d) => bit(d, ACTIVE, s), set: (d, v) => { const l = d[at + Q.length]; if (v || range(l).some((x) => x !== s && bit(d, ACTIVE, x)) || s >= l) setBit(d, ACTIVE, s, v); } }] : []),
    ...(SLIDE ? [{ key: `s${s}slide`, label: `Step ${s + 1} Slide`, group: S, offset: SLIDE, options: OFF_ON, get: (d) => bit(d, SLIDE, s), set: (d, v) => setBit(d, SLIDE, s, v) }] : []),
    ...(MOVES ? [{ key: `s${s}moves`, label: `Step ${s + 1} Motion`, group: X, section: 'motion', offset: MOVES, options: OFF_ON, get: (d) => bit(d, MOVES, s), set: (d, v) => setBit(d, MOVES, s, v) }] : []),
    ...range(V).flatMap((v) => {
      const L = V > 1 ? `Step ${s + 1} Voice ${v + 1}` : `Step ${s + 1}`;
      return [
        { key: `s${s}n${v}`, label: `${L} Note`, group: S, offset: note(s, v), min: NONE, max: 127, get: (d) => (d[vel(s, v)] ? d[note(s, v)] : NONE), set: (d, x) => { const had = holds(d, s); if (x < 0) d[vel(s, v)] = 0; else { sound(d, s, v); d[note(s, v)] = x; } settle(d, s, had); }, format: (x) => (x < 0 ? '-' : `${noteName(x)} (${x})`) },
        { key: `s${s}v${v}`, label: `${L} Velocity`, group: S, offset: vel(s, v), min: 0, max: 127, set: (d, x) => { const had = holds(d, s); if (x) sound(d, s, v); d[vel(s, v)] = x; settle(d, s, had); }, get: (d) => d[vel(s, v)] },
        { key: `s${s}g${v}`, label: `${L} Gate Time`, group: S, offset: gate(s, v), min: 0, max: TIE, get: (d) => Math.min(TIE, d[gate(s, v)] & 127), set: (d, x) => { d[gate(s, v)] = (d[gate(s, v)] & 128) | (x >= TIE ? 127 : x); }, format: gateText },
        { key: `s${s}t${v}`, label: `${L} Trigger`, group: S, offset: gate(s, v), shift: 7, bits: 1, options: OFF_ON },
      ];
    }),
  ]).map((p) => ({ ...big, generator: false, ...p }));

  // ---- motion: four lanes, each of one control
  const POINTS = [['s', 'Start'], ...[['b', 'Point 2'], ['c', 'Point 3'], ['x', 'Point 4']].slice(0, N - 2), ['e', 'End']];
  const targets = T.motion, info = (id) => { // what a lane's values are of: highest value, its text
    const p = byId.get(id);
    if (!p) return { max: TOP, text: (v) => (T.motionText?.[id] ? T.motionText[id](v) : String(v)) };
    if (p.whole) return { max: p.max, text: (v) => p.format(v), whole: true };
    if (p.options) return { max: p.options.length - 1, text: (v) => p.options[v]?.[1] ?? String(v), names: p.options.map(([, l]) => l) };
    return { max: TOP, text: (v) => (p.motionText ?? p.format ?? String)(Q.fine ? v : v << 2) };
  };
  const lane = (k) => (d) => info(d[SLOT + 2 * k + 1]);
  const motion = range(4).flatMap((k) => {
    const flags = SLOT + 2 * k, id = flags + 1, bits = BITS + 2 * k, none = (d) => !d[id], L = `Lane ${k + 1}`, M = { group: X, section: 'motion', generator: false };
    const val = (key, label, s, o) => ({
      key, label, offset: first(s, k) + o, min: NONE, max: TOP, get: (d) => (d[id] && bit(d, bits, s) ? value(d, first(s, k), o) : NONE),
      set: (d, v) => { if (!d[id]) return; if (v < 0) { setBit(d, bits, s, 0); return; } const x = clamp(v, 0, lane(k)(d).max); for (const i of bit(d, bits, s) ? [o] : range(N)) setValue(d, first(s, k), i, x); setBit(d, bits, s, 1); if (MOVES) setBit(d, MOVES, s, 1); },
      format: (v) => (v < 0 ? '-' : String(v)), dynamic: (d) => { const i = lane(k)(d); return { hidden: none(d), format: (v) => (v < 0 ? '-' : i.text(v)) }; },
    });
    return [
      { key: `m${k}id`, label: `${L} Control`, offset: id, options: [[0, 'None'], ...targets], relayout: true, get: (d) => d[id], set: (d, v) => {
        d[id] = v; d[flags] = v ? d[flags] | 3 : 0; const { max } = info(v); // as a recording starts one
        if (!v) put16(d, bits, 0); else for (let s = 0; s < STEPS; s++) for (const o of range(N)) setValue(d, first(s, k), o, Math.min(max, value(d, first(s, k), o)));
      } },
      { key: `m${k}on`, label: `${L} Motion`, offset: flags, shift: 0, bits: 1, options: OFF_ON, dynamic: (d) => ({ hidden: none(d) }) },
      { key: `m${k}smooth`, label: `${L} Smooth`, offset: flags, shift: 1, bits: 1, options: OFF_ON, relayout: true, dynamic: (d) => ({ hidden: none(d) || !!lane(k)(d).names || !!lane(k)(d).whole }) },
      ...range(STEPS).flatMap((s) => POINTS.map(([f, name], o) => val(`m${k}${f}${s}`, `${L} Step ${s + 1}${o ? ` ${name}` : ''}`, s, o))),
    ].map((p) => ({ ...p, ...M }));
  });

  function stepsGrid({ params, data }) {
    const by = new Map(params.map((p) => [p.key, p])), row = (label, f, x) => ({ label, kind: 'bar', zero: 0, steps: range(STEPS, (s) => by.get(`s${s}${f}`)), ...x });
    const empty = (v) => (s) => !data[vel(s, v)];
    return {
      length: STEPS, end: data[at + Q.length],
      groups: [{ key: 'step', label: 'Step' }, ...range(V, (v) => ({ key: `v${v}`, label: V > 1 ? `Voice ${v + 1}` : 'Notes', folded: v > 0 && range(STEPS).every(empty(v)) }))],
      lanes: [
        row('On', 'on', { group: 'step', min: 0, max: 1, height: 24, names: ['Off', 'On'], blank: (s) => !holds(data, s), hint: 'Off: the step rests but keeps its notes. A step without notes is always off.' }),
        ...(ACTIVE ? [row('Active', 'active', { group: 'step', min: 0, max: 1, height: 24, names: ['Off', 'On'], hint: 'Off: the sequence jumps over the step.' })] : []),
        ...(SLIDE ? [row('Slide', 'slide', { group: 'step', min: 0, max: 1, height: 24, names: ['Off', 'On'], hint: 'On: the pitch glides from this step to the next, for the Slide Time.' })] : []),
        ...range(V).flatMap((v) => [
          row('Note', `n${v}`, { group: `v${v}`, min: NONE, max: 127, zero: NONE, names: { [NONE]: '-' }, input: 'note', hint: 'The note; - for none.' }),
          row('Velocity', `v${v}`, { group: `v${v}`, min: 0, max: 127, blank: empty(v) }),
          row('Gate', `g${v}`, { group: `v${v}`, min: 0, max: TIE, blank: empty(v), show: (x) => gateText(x), parse: (t) => (/^t/i.test(t.trim()) ? TIE : cut((x) => clamp(Math.ceil((x * 72) / 100), 0, 72))(t)), hint: 'Gate time in percent, or TIE into the next step.' }),
          row('Trigger', `t${v}`, { group: `v${v}`, min: 0, max: 1, height: 24, names: ['Off', 'On'], blank: empty(v), hint: 'Off: the note carries on from a tie and does not start again.' }),
        ]),
      ],
    };
  }
  function motionGrid({ params, data }) {
    const by = new Map(params.map((p) => [p.key, p]));
    const groups = [], lanes = [];
    if (MOVES) { groups.push({ key: 'step', label: 'Step' }); lanes.push({ label: 'Motion', kind: 'bar', group: 'step', zero: 0, min: 0, max: 1, height: 24, names: ['Off', 'On'], steps: range(STEPS, (s) => by.get(`s${s}moves`)), hint: 'Off: no lane moves its control on the step.' }); }
    range(4).forEach((k) => {
      const i = lane(k)(data), used = !!data[SLOT + 2 * k + 1], switchy = !!i.names || !!i.whole, smooth = used && !switchy && data[SLOT + 2 * k] & 2;
      groups.push({ key: `m${k}`, label: `Lane ${k + 1}`, header: [`m${k}id`, ...(used ? [`m${k}on`, ...(switchy ? [] : [`m${k}smooth`])] : [])].map((x) => by.get(x)) });
      if (!used) return;
      const row = (label, f, hint) => ({
        label, hint, kind: 'bar', group: `m${k}`, zero: NONE, min: NONE, max: i.max, height: i.names ? 40 : 72, steps: range(STEPS, (s) => by.get(`m${k}${f}${s}`)),
        names: { [NONE]: '-', ...(i.names ?? {}) }, show: (v) => (v < 0 ? '-' : i.text(v)),
      });
      lanes.push(row(smooth ? 'Start' : 'Value', 's', 'The value the step sets; - for none.'));
      if (smooth) for (const [f, name] of POINTS.slice(1)) lanes.push(row(name, f, `Smooth: the control moves from ${N > 2 ? 'point to point' : 'Start to End'} during the step.`));
    });
    return { length: STEPS, end: data[at + Q.length], groups, lanes };
  }
  return { params: [...settings, ...steps, ...motion], stepsGrid, motionGrid, at: { ON, HAS, SLOT, BITS, step, note, vel, gate, first } };
}

// ---------------------------------------------------------------- names
const NAME_OK = /[ !#$%&'()*+,\-./0-9:;<=>?@A-Za-z]/;
export const nameAt = (d) => String.fromCharCode(...d.slice(4, 16)).replace(/\0.*$/s, '').trimEnd();
/** Twelve characters of the unit's own set, zeros after the last. */
export function setName(d, name) { const t = [...String(name)].map((c) => (NAME_OK.test(c) ? c : ' ')).join('').slice(0, 12).trimEnd(); for (let i = 0; i < 12; i++) d[4 + i] = t.charCodeAt(i) || 0; return d; }
export const nameField = { length: 12, allow: (c) => NAME_OK.test(typeof c === 'number' ? String.fromCharCode(c) : c), get: nameAt, set: setName, help: 'Up to 12 letters, digits and signs of the unit.' };

// ---------------------------------------------------------------- tunings
const FULL = 0x200000, HALF = 8192; // three 7-bit bytes: a semitone and 1/16384 of one; 7F 7F 7F: the key keeps its own pitch
const centText = (v) => { const c = (v * 100) / 16384; return `${c > 0 ? '+' : ''}${c.toFixed(2)} Ct`; };
/** Two settings a key: the note it is nearest to, and how far it is from that note in cents. */
export function tuning(octave) {
  const keys = octave ? 12 : 128, lo = octave ? -64 : 0, hi = octave ? 63 : 127;
  const label = octave ? (v) => `${NOTES[((v % 12) + 12) % 12]}${v < 0 ? Math.floor(v / 12) : v > 11 ? `+${Math.floor(v / 12)}` : ''}` : noteName;
  const all = (d, n) => { const v = (d[3 * n] << 14) | (d[3 * n + 1] << 7) | d[3 * n + 2]; return v === FULL - 1 ? n * 16384 : octave && v >= FULL / 2 ? v - FULL : v; };
  const put = (d, n, v) => { const x = clamp(v, lo * 16384, hi * 16384 + 16383); d[3 * n] = (x >> 14) & 127; d[3 * n + 1] = (x >> 7) & 127; d[3 * n + 2] = x & 127; };
  const near = (d, n) => Math.min(hi, (all(d, n) + HALF) >> 14), off = (d, n) => all(d, n) - near(d, n) * 16384;
  const params = range(keys).flatMap((n) => [
    { key: `k${n}n`, label: `${label(n)} Note`, group: 'Keys', offset: 3 * n, min: lo, max: hi, get: (d) => near(d, n), set: (d, v) => put(d, n, v * 16384 + off(d, n)), format: label },
    { key: `k${n}c`, label: `${label(n)} Cents`, group: 'Keys', offset: 3 * n + 1, min: -HALF, max: HALF - 1, get: (d) => off(d, n), set: (d, v) => put(d, n, near(d, n) * 16384 + v), format: centText, parse: cut((c) => clamp(Math.round(c * 163.84), -HALF, HALF - 1)) },
  ]);
  const none = { key: 'none', label: '-', offset: 0, min: 0, max: 0, get: () => 0, set: () => {}, format: () => '-' }, names = Object.fromEntries(range(hi - lo + 1, (i) => [lo + i, label(lo + i)]));
  function grid({ params: ps }) {
    const by = new Map(ps.map((p) => [p.key, p])), octaves = Math.ceil(keys / 12), row = (o, f, x) => ({ kind: 'bar', group: `o${o}`, steps: range(12, (i) => by.get(`k${12 * o + i}${f}`) ?? none), blank: (i) => 12 * o + i >= keys, ...x });
    return {
      length: 12, column: 'key', stepLabel: (i) => NOTES[i], groups: range(octaves, (o) => ({ key: `o${o}`, label: octave ? 'Every octave' : `Octave ${o - 1}`, folded: octaves > 1 && (o < 3 || o > 7) })),
      lanes: range(octaves).flatMap((o) => [
        row(o, 'n', { label: 'Note', min: lo, max: hi, zero: lo, names, height: 40, ...(octave ? {} : { input: 'note' }), hint: 'The note the key is nearest to.' }),
        row(o, 'c', { label: 'Cents', min: -HALF, max: HALF - 1, zero: 0, show: (v) => centText(v).replace(' Ct', ''), parse: cut((c) => clamp(Math.round(c * 163.84), -HALF, HALF - 1)), hint: 'How far the key is from that note, in cents.' }),
      ]),
    };
  }
  return { params, grid };
}
export const initTuning = (octave) => Uint8Array.from(range(octave ? 12 : 128).flatMap((n) => [n, 0, 0]));
