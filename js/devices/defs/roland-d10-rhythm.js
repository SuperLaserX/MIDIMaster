// Roland D-10 rhythm section: the 32 user patterns (P-51 to P-88) and the rhythm track, read and written over MIDI
// (docs/devices/roland-d10.md). Formats checked by playing them on the D-10's own OS (tests/roland-d10-emu.test.js).
//
//   0A 00 00  32 patterns x 294 bytes, each byte as two nibbles, low one first (588 on the wire):
//             beats - 1 (1/4 .. 8/4), number of events (2 bytes, low first), then events of 3 bytes: tick (24 a beat),
//             key, velocity; in time order. The first tick FF ends the pattern; the rest is FF 80 00.
//   0C 00 00  the track: number of measures (low, high 7 bits), then 500 pattern numbers (0-31 presets, 32-63 user)
// The 32 preset patterns can be chosen in the track, but their notes cannot be read.

export const PATTERN = 294, PATTERN_WIRE = 588, PATTERNS = 32, TICKS = 24, MAX_EVENTS = 96, MAX_MEASURES = 500, TRACK = 2 + MAX_MEASURES;
export const PRESET_NAMES = ['8Beat 1', '8Beat 2', '8Beat 3', '8Beat 4', '8Beat 5', '8Beat 6', 'Ballad', 'Reggae', '16Beat 1', '16Beat 2', '16Beat 3', '16Beat 4', '16Beat 5', '16Beat 6', 'Shuffle 1', 'Shuffle 2',
  'Disco 1', 'Disco 2', 'Elec Pop 1', 'Elec Pop 2', 'Jazz 1', 'Jazz 2', 'Jazz 3', 'Jazz Waltz', 'Samba 1', 'Samba 2', 'Samba 3', 'Bossanova 1', 'Bossanova 2', 'Mambo', 'Merengue', 'Rhumba'];
/** 'P-11' for pattern 0 ... 'P-88' for 63. */
export const patternNumber = (n) => `P-${(n >> 3) + 1}${(n & 7) + 1}`;
export const patternLabel = (n) => `${patternNumber(n)} ${n < 32 ? PRESET_NAMES[n] : 'user pattern'}`;

export const toNibbles = (d) => Uint8Array.from(Array.from(d).flatMap((b) => [b & 15, b >> 4]));
export const fromNibbles = (d) => Uint8Array.from({ length: d.length >> 1 }, (_, i) => (d[2 * i] & 15) | ((d[2 * i + 1] & 15) << 4));

/** A stored pattern (294 bytes) -> { beats, events: [[tick, key, velocity]] }. */
export function parsePattern(b) {
  const events = [];
  for (let at = 3; at + 2 < b.length && b[at] !== 0xff; at += 3) events.push([b[at], b[at + 1] & 127, b[at + 2] & 127]);
  return { beats: Math.min(8, (b[0] & 15) + 1), events };
}
/** { beats, events } -> 294 bytes; events must fit (patternOf makes them fit). */
export function buildPattern({ beats, events }) {
  const b = new Uint8Array(PATTERN);
  for (let at = 3; at < PATTERN; at += 3) b.set([0xff, 0x80, 0], at);
  b[0] = beats - 1; b[1] = events.length & 255; b[2] = events.length >> 8;
  events.forEach((e, i) => b.set(e, 3 + 3 * i));
  return b;
}

const PART = { key: 'R', label: 'Rhythm', kind: 'drum', channel: 9, kit: 'R', range: [24, 108] };
/** The pattern as the groove pages edit it (groove/model.js). */
export function patternModel(p = { beats: 4, events: [] }) {
  return {
    name: '', ppq: TICKS, timeSig: [p.beats, 4], length: p.beats * TICKS, tempo: 120, swing: 0.5, parts: [{ ...PART }],
    events: p.events.map(([tick, note, vel]) => ({ part: 'R', tick, note, vel: vel || 1, gate: 2 })),
  };
}
/** The model as the D-10 holds it, and what had to change: { pattern, report }. */
export function patternOf(m) {
  const beats = Math.max(1, Math.min(8, Math.round(m.length / TICKS)));
  const report = [];
  let ev = m.events.filter((e) => e.note !== undefined && e.ctl === undefined)
    .map((e) => [Math.round(e.tick), e.note & 127, Math.max(1, Math.min(127, Math.round(e.vel ?? 100)))]).filter(([t]) => t >= 0 && t < beats * TICKS);
  const seen = new Set(), all = ev.length;
  ev = ev.filter(([t, k]) => !seen.has(t * 128 + k) && seen.add(t * 128 + k)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (ev.length < all) report.push(`${all - ev.length} doubled notes left out.`);
  if (ev.length > MAX_EVENTS) { report.push(`${ev.length - MAX_EVENTS} notes at the end left out: a pattern holds ${MAX_EVENTS}.`); ev = ev.slice(0, MAX_EVENTS); }
  return { pattern: { beats, events: ev }, report };
}

/** The track's bytes -> its measures (pattern numbers). */
export const parseTrack = (d) => Array.from(d.slice(2, 2 + Math.min(MAX_MEASURES, (d[0] & 127) | ((d[1] & 127) << 7))), (v) => v & 63);
/** Measures -> the bytes to send: the length and the measures it has. */
export function buildTrack(list) {
  if (list.length > MAX_MEASURES) throw new Error(`The track has ${list.length} measures. The unit holds ${MAX_MEASURES}.`);
  return Uint8Array.from([list.length & 127, list.length >> 7, ...list]);
}
/** The track as messages, its length on its own: the D-20's OS 1.00 puts measures that follow the length in one message two places too low and stops. */
export const trackMessages = (write, at, d) => [...write(at, d.slice(0, 2)), ...write(at + 2, d.slice(2))];
/** Measures <-> song steps (a pattern and how often it repeats). */
export const stepsOf = (list) => { const out = []; for (const v of list) { const l = out.at(-1); if (l && l.pattern === v) l.repeats++; else out.push({ pattern: v, repeats: 1 }); } return out; };
export const measuresOf = (steps) => steps.flatMap((s) => Array(Math.max(1, s.repeats ?? 1)).fill(s.pattern ?? 0));

/** def.groove of the D-10 and D-20. io: { model, read(api, at, n), write(ctx, at, bytes), patternAt, trackAt, kit(api) -> Promise<map>, unitNote } */
export function d10Groove(io) {
  const { model } = io;
  const got = new WeakMap(); // connection -> user patterns read for the track page
  const held = (api) => { if (!got.has(api.g)) got.set(api.g, new Map()); return got.get(api.g); };
  const at = (i) => io.patternAt + i * PATTERN_WIRE;
  const readPattern = async (api, i) => patternModel(parsePattern(fromNibbles(await io.read(api, at(i), PATTERN_WIRE))));
  return {
    pages: ['pattern', 'song'], ppq: TICKS, parts: [PART],
    kits: async (_k, api) => ({ key: 'R', label: 'Rhythm setup', map: await io.kit(api) }),
    patterns: {
      label: 'Rhythm pattern', banks: [['U', 'User patterns']], count: PATTERNS, slotLabel: (_b, i) => patternNumber(32 + i),
      empty: () => patternModel(),
      read: async (api, _b, i) => { const p = await readPattern(api, i); held(api).set(i, p); return p; },
      write: async (api, _b, i, m) => { const r = patternOf(m); api.send(io.write(api.ctx, at(i), toNibbles(buildPattern(r.pattern)))); held(api).set(i, patternModel(r.pattern)); return r.report; },
      writable: () => true,
      lengthTicks: true,
      // a pattern is one measure of 1-8 beats: its length is its time signature
      lengths: (p) => { p.timeSig = [Math.max(1, Math.round(p.length / TICKS)), 4]; return Array.from({ length: 8 }, (_, i) => [(i + 1) * TICKS, `${i + 1}/4`]); },
      limits: { grid: 1, length: 8 * TICKS, maxEvents: MAX_EVENTS, velocity: [1, 127], range: [24, 108] },
      note: () => `One measure of up to ${MAX_EVENTS} notes. The preset patterns P-11 to P-48 cannot be read over MIDI: on the ${model}, WRITE copies one to a user pattern.`,
    },
    songs: {
      label: 'Rhythm track', count: 1, slotLabel: () => 'Track',
      read: async (api) => ({ name: '', loop: 0, steps: stepsOf(parseTrack(await io.read(api, io.trackAt, TRACK))) }),
      write: async (api, _i, song) => { api.send(trackMessages((at, d) => io.write(api.ctx, at, d), io.trackAt, buildTrack(measuresOf(song.steps)))); },
      patternChoices: () => Array.from({ length: 64 }, (_, v) => [v, patternLabel(v)]),
      pattern: async (api, v) => {
        if (v < 32) throw new Error(`${patternLabel(v)} is a preset: its notes cannot be read.`);
        const i = v - 32;
        if (!held(api).has(i)) held(api).set(i, await readPattern(api, i));
        return held(api).get(i);
      },
      repeats: [1, MAX_MEASURES], maxSteps: MAX_MEASURES,
      note: `Up to ${MAX_MEASURES} measures, each with one pattern.`,
    },
    transport: {
      tempo: { min: 40, max: 250, step: 1 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc], clock: 'always',
      unitNote: io.unitNote ?? 'The D-10 plays the pattern or track selected on its panel, as stored in it. It follows the editor with Clock Mode at MIDI: hold TEMPO and press PAGE until Clock Mode shows, then VALUE.',
    },
    preview: { label: 'Editor plays', unitLabel: `${model} plays`, note: 'Your edits, sent as notes on MIDI channel 10 (the rhythm part).', channel: () => 9 },
  };
}
