// Monomachine patterns and songs in the shared groove model (def.groove). A step is a sixteenth note. Parts T1-T6 are
// the synth tracks, M1-M6 the MIDI tracks. A note event may carry `trigs` (1 amplifier, 2 filter, 4 LFO; default all,
// 0: the pitch changes only) and `o`, its place in a chord. Knob events of a part: 'p<page>.<parameter>' a parameter
// lock, 'trig' a trig without a note (its bits), 'off' a note-off trig, 'slide', 'swing', and 'lock' a lock step without a
// lock. The pattern keeps its image: the settings and every byte not drawn.
import { PATTERN as P, SONG } from './elektron-mnm-format.js';
import { PAGES, TRACKS, at as kitAt, isEmpty, machineOf, machineText, nameOf, paramName, paramView, patternText, putName, stateOf } from './elektron-mnm-params.js';

export const PPQ = 96, STEP = 24, STEPS = 64, ROWS = 62, CHORDS = 192, MIDI_NOTES = 400, VEL = 100;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const PARTS = [...TRACKS.map((label, t) => ({ key: `T${t + 1}`, label, t, midi: false })), ...range(6).map((t) => ({ key: `M${t + 1}`, label: `MIDI ${t + 1}`, t, midi: true }))];
const partOf = new Map(PARTS.map((p) => [p.key, p]));
/** Step s of track t in a set of trigs: 64 bits a track, step 1 the lowest. */
const bit = (d, o, t, s) => (d[o + 8 * t + 7 - (s >> 3)] >> (s & 7)) & 1;
const putBit = (d, o, t, s, on) => { const a = o + 8 * t + 7 - (s >> 3), m = 1 << (s & 7); d[a] = on ? d[a] | m : d[a] & ~m; };
const word = (d, o) => (d[o] << 8) | d[o + 1], putWord = (d, o, v) => { d[o] = v >> 8; d[o + 1] = v & 255; };

// ---- settings in the image
export const SPEEDS = [[0, '1x'], [1, '2x'], [2, '3/4x'], [3, '3/2x']];
export const swingPct = (d) => 50 + d[P.amount + 3];
export const putSwing = (d, pct) => d.set([0, 0, 0, pct - 50], P.amount);

export function emptyPattern(kit = 0) {
  const d = new Uint8Array(P.size);
  for (const o of [P.swing, P.midiSwing]) for (let t = 0; t < 6; t++) d.fill(0xaa, o + 8 * t + 4, o + 8 * t + 8); // as the unit clears: every second one of the first 32 steps
  d.fill(0xff, P.notes, P.notes + 384);
  d[P.length] = 16; d[P.kit] = kit;
  for (const o of [P.arp, P.midiArp]) { const midi = o === P.midiArp; d.fill(5, o + 18, o + 24); if (!midi) d.fill(7, o + 24, o + 30); const n = o + (midi ? 24 : 30); d.fill(8, n, n + 6); d.fill(0x40, n + 6, n + 102); }
  d.fill(0xff, P.locks, P.size);
  return d;
}

/** The locks of an image: [{ t, page, i }] in the order the unit keeps their rows: by track, page, parameter. */
export function lockRows(d) {
  const out = [];
  for (let t = 0; t < 6; t++) for (let page = 0; page < 8; page++) for (let i = 0; i < 8; i++) if ((d[P.mask + 8 * t + page] >> i) & 1) out.push({ t, page, i });
  return out;
}
const noteList = (d, o, n) => range(n).map((k) => { const v = word(d, o + 2 * k); return { note: v >> 9, t: (v >> 6) & 7, s: v & 63 }; }).filter((x) => x.t < 6);

/** An image as the pattern the editors draw. ctx gives the channels and the tempo, kit the names of the parts. */
export function toModel(d, slot, ctx = null, kit = null) {
  const all = [], content = new Set(), part = (midi, t) => `${midi ? 'M' : 'T'}${t + 1}`;
  const ev = (midi, t, s, e) => all.push({ part: part(midi, t), tick: s * STEP, ...e });
  const note = (midi, t, s, n, trigs, o) => { ev(midi, t, s, { note: n, vel: VEL, gate: STEP, o, ...(trigs === 7 ? {} : { trigs }) }); content.add(`${midi}${t}.${s}`); };
  lockRows(d).forEach(({ t, page, i }, row) => {
    for (let s = 0; s < STEPS && row < ROWS; s++) { const v = d[P.locks + 64 * row + s]; if (v < 128) { ev(page === 7, t, s, { ctl: `p${page}.${i}`, value: v }); content.add(`${page === 7}${t}.${s}`); } }
  });
  for (let t = 0; t < 6; t++) for (let s = 0; s < STEPS; s++) {
    const trigs = bit(d, P.amp, t, s) | (bit(d, P.flt, t, s) << 1) | (bit(d, P.lfo, t, s) << 2), n = d[P.notes + 64 * t + s];
    if (n < 128) note(false, t, s, n, trigs, 0); else if (trigs) { ev(false, t, s, { ctl: 'trig', value: trigs }); content.add(`false${t}.${s}`); }
  }
  const seen = new Map(), place = (k) => { const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return n; };
  for (const { note: n, t, s } of noteList(d, P.chords, Math.min(CHORDS, d[P.chordCount]))) note(false, t, s, n, bit(d, P.amp, t, s) | (bit(d, P.flt, t, s) << 1) | (bit(d, P.lfo, t, s) << 2), place(`T${t}.${s}`));
  for (const { note: n, t, s } of noteList(d, P.midiNotes, Math.min(MIDI_NOTES, word(d, P.midiCount)))) note(true, t, s, n, bit(d, P.midi, t, s) ? 7 : 0, place(`M${t}.${s}`) - 1);
  for (const midi of [false, true]) for (let t = 0; t < 6; t++) for (let s = 0; s < STEPS; s++) {
    if (midi && bit(d, P.midi, t, s) && !seen.has(`M${t}.${s}`)) { ev(true, t, s, { ctl: 'trig', value: 1 }); content.add(`true${t}.${s}`); }
    if (bit(d, midi ? P.midiOff : P.off, t, s)) ev(midi, t, s, { ctl: 'off', value: 1 });
    if (bit(d, midi ? P.midiSlide : P.slide, t, s)) ev(midi, t, s, { ctl: 'slide', value: 1 });
    if (bit(d, midi ? P.midiSwing : P.swing, t, s)) ev(midi, t, s, { ctl: 'swing', value: 1 });
    if (bit(d, midi ? P.midiAny : P.any, t, s) && !content.has(`${midi}${t}.${s}`)) ev(midi, t, s, { ctl: 'lock', value: 1 });
  }
  all.sort((a, b) => a.tick - b.tick);
  const st = stateOf(ctx), length = Math.max(2, Math.min(STEPS, d[P.length])) * STEP;
  return withKit({
    name: patternText(slot), ppq: PPQ, timeSig: [4, 4], tempo: st.tempo ?? 120, swing: 0.5, length, slot,
    parts: PARTS.map(({ key, label, t, midi }) => ({ key, label, kind: 'melodic', channel: midi ? st.midi?.[t] ?? 9 + t : ((st.base ?? 0) + t) & 15, vel: VEL })),
    events: all.filter((e) => e.tick < length), tail: all.filter((e) => e.tick >= length), image: Uint8Array.from(d),
  }, kit);
}
/** The parts named with the machines of the pattern's kit. */
export const withKit = (p, kit) => (kit ? { ...p, parts: p.parts.map((x) => { const q = partOf.get(x.key); return q && !q.midi ? { ...x, label: `${q.t + 1} ${machineText(machineOf(kit, q.t))}` } : x; }) } : p);

/** The pattern as an image, and what did not fit: { data, report }; clean: the places the unit ignores emptied too. */
export function toImage(p, clean = false) {
  const d = Uint8Array.from(p.image ?? emptyPattern()), report = [], step = (e) => Math.round(e.tick / STEP);
  if (p.length / STEP > STEPS) report.push('The unit holds 64 steps: the rest was left out.');
  d[P.length] = Math.max(2, Math.min(STEPS, Math.round(p.length / STEP)));
  const grid = new Map(PARTS.map((x) => [x.key, range(STEPS).map(() => ({ notes: [], trigs: null, locks: new Map() }))]));
  let strange = 0;
  for (const e of [...p.events, ...(p.tail ?? []).filter((x) => x.tick >= p.length)]) {
    const s = step(e), c = grid.get(e.part)?.[s];
    if (!c) { strange++; continue; }
    if (e.ctl === undefined) { c.notes.push(e); c.trigs = (c.trigs ?? 0) | (e.trigs ?? 7); continue; }
    const m = /^p([0-7])\.([0-7])$/.exec(e.ctl);
    if (m) { if ((Number(m[1]) === 7) === partOf.get(e.part).midi) c.locks.set(`${m[1]}.${m[2]}`, Math.max(0, Math.min(127, Math.round(e.value)))); else strange++; } else if (e.ctl === 'trig') c.trigs = (c.trigs ?? 0) | e.value; else c[e.ctl] = !!e.value;
  }
  if (strange) report.push(`${strange} event${strange > 1 ? 's' : ''} fit no track of the unit and were left out.`);
  const chords = [], midi = [], locks = new Map();
  for (const { key, t, midi: m } of PARTS) grid.get(key).forEach((c, s) => {
    const list = [...new Set(c.notes.map((e, k) => [e.o ?? 1000 + k, e]).sort((a, b) => a[0] - b[0]).map(([, e]) => e.note & 127))], trigs = c.trigs ?? 0;
    if (m) { putBit(d, P.midi, t, s, trigs); list.forEach((note) => midi.push({ note, t, s })); } else {
      [P.amp, P.flt, P.lfo].forEach((o, k) => putBit(d, o, t, s, (trigs >> k) & 1));
      d[P.notes + 64 * t + s] = list[0] ?? 0xff;
      putBit(d, P.chord, t, s, list.length > 1);
      list.slice(1).forEach((note) => chords.push({ note, t, s }));
    }
    const o = m ? [P.midiOff, P.midiSlide, P.midiSwing, P.midiAny] : [P.off, P.slide, P.swing, P.any];
    putBit(d, o[0], t, s, c.off); putBit(d, o[1], t, s, c.slide); putBit(d, o[2], t, s, c.swing);
    putBit(d, o[3], t, s, trigs || list.length || c.locks.size || c.lock);
    for (const [k, v] of c.locks) { const row = 64 * t + 8 * Number(k[0]) + Number(k[2]); if (!locks.has(row)) locks.set(row, new Map()); locks.get(row).set(s, v); }
  });
  for (const [list, o, max, what] of [[chords, P.chords, CHORDS, 'more notes in chords'], [midi, P.midiNotes, MIDI_NOTES, 'notes on the MIDI tracks']]) {
    list.sort((a, b) => a.s - b.s || a.t - b.t);
    if (list.length > max) { report.push(`A pattern holds ${max} ${what}: ${list.length - max} were left out.`); list.length = max; }
    if (clean) d.fill(0xff, o, o + 2 * max);
    list.forEach((x, k) => putWord(d, o + 2 * k, (x.note << 9) | (x.t << 6) | x.s));
  }
  for (const { t, s } of PARTS.slice(0, 6).flatMap(({ t: x }) => range(STEPS).map((y) => ({ t: x, s: y })))) if (bit(d, P.chord, t, s)) putBit(d, P.chord, t, s, chords.some((c) => c.t === t && c.s === s));
  putWord(d, P.midiCount, midi.length); d[P.chordCount] = chords.length;
  const rows = [...locks.keys()].sort((a, b) => a - b);
  if (rows.length > ROWS) throw new Error(`${rows.length} parameters are locked: a pattern holds ${ROWS} (each parameter of a track counts once).`);
  d.fill(0, P.mask, P.mask + 48); d.fill(0xff, P.locks, P.locks + 64 * ROWS);
  rows.forEach((key, row) => { d[P.mask + (key >> 3)] |= 1 << (key & 7); for (const [s, v] of locks.get(key)) d[P.locks + 64 * row + s] = v; });
  d[P.rows] = rows.length;
  return { data: d, report };
}
/** Two images that play the same (the places the unit ignores may differ). */
export const samePattern = (a, b) => { const plain = (d) => toImage(toModel(d, 0), true).data, x = plain(a), y = plain(b); return x.every((v, i) => v === y[i]); };
/** A changed setting of the pattern: change(image) on a copy that holds the events as they are drawn. */
export function withImage(p, change, ctx, kit) {
  const { data } = toImage(p);
  change(data);
  return { ...toModel(data, p.slot ?? 0, ctx, kit), tempo: p.tempo, slot: p.slot };
}

// ---------------------------------------------------------------- lanes
const TRIG_BITS = ['AMP', 'FLT', 'LFO'];
export const trigText = (v) => TRIG_BITS.filter((_, k) => (v >> k) & 1).join('+') || '-';
const onOff = (v) => (v ? 'on' : 'off');
const MARKS = { trig: ['Trig without a note', 7, trigText], off: ['Note off', 1, onOff], slide: ['Slide', 1, onOff], swing: ['Swing', 1, onOff], lock: ['Lock step', 1, onOff] };
/** A knob event's words and range; part and kit (null: not read) name a synthesis parameter by its machine. */
export function laneOf(ctl, part = null, kit = null) {
  const mark = MARKS[ctl], m = /^p([0-7])\.([0-7])$/.exec(ctl);
  if (mark) return { key: ctl, label: mark[0], min: 0, max: mark[1], format: mark[2] };
  if (!m) return null;
  const page = Number(m[1]), i = Number(m[2]), t = partOf.get(part)?.t, id = kit && t !== undefined ? machineOf(kit, t) : null;
  if (page === 0 && id === null) return { key: ctl, label: `Synthesis ${i + 1}`, min: 0, max: 127 };
  const v = paramView(id ?? 0, page, i, 0, kit && t !== undefined ? kit[kitAt(t, page, 0)] : 0), n = v.options?.length;
  return { key: ctl, label: `${page ? `${PAGES[page]}: ` : ''}${paramName(id ?? 0, page, i) ?? `parameter ${i + 1}`}`, min: 0, max: 127, format: v.options ? (x) => v.options[Math.floor((x * n) / 128)][1] : v.format };
}
/** The lanes under a part's grid: its marks and every locked parameter. */
export function lanes(p, part, kit) {
  const key = part?.key ?? part, used = new Set((p?.events ?? []).filter((e) => e.part === key && e.ctl !== undefined).map((e) => e.ctl));
  return ['off', 'slide', 'swing', ...['trig', 'lock'].filter((k) => used.has(k)), ...[...used].filter((c) => /^p\d/.test(c)).sort()].map((c) => laneOf(c, key, kit)).filter(Boolean);
}

// ---------------------------------------------------------------- songs
export const CMD = 0xfe, MAX_ROWS = SONG.count - 1;
const signed = (v) => (v > 127 ? v - 256 : v);
export const emptySong = () => { const d = new Uint8Array(SONG.size); d[SONG.rows] = 0xff; return d; };
export function songModel(d) {
  const steps = [];
  for (let i = 0; i < SONG.count; i++) {
    const r = Array.from(d.slice(SONG.rows + SONG.row * i, SONG.rows + SONG.row * (i + 1))), cmd = r[0] === CMD, bpm = word(r, 22);
    if (r[0] === 0xff) break;
    steps.push({
      pattern: r[0], repeats: cmd ? 1 : r[2] + 1, start: r[6], len: Math.max(2, Math.min(64, r[7] - r[6])), bpm: bpm >= 20 && bpm <= 500 ? bpm : 0, transpose: signed(r[8]),
      to: cmd ? r[3] + 1 : 1, loops: cmd ? r[2] : 0, mutes: r[4] | (r[5] << 6), trans: r.slice(9, 21).map(signed), row: r,
    });
  }
  return { name: isEmpty(d) ? '' : nameOf(d), loop: 0, steps, image: Uint8Array.from(d) };
}
export function songBytes(song) {
  if (song.steps.length > MAX_ROWS) throw new Error(`A song holds ${MAX_ROWS} rows and its end.`);
  const d = Uint8Array.from(song.image ?? emptySong());
  if (song.name || !isEmpty(d)) { if (isEmpty(d) || nameOf(d) !== song.name) putName(d, song.name ?? ''); } else if (song.steps.length) putName(d, 'NEW SONG');
  song.steps.forEach((s, i) => {
    const o = SONG.rows + SONG.row * i, r = s.row?.length === SONG.row ? s.row : Array(SONG.row).fill(0), cmd = s.pattern === CMD, start = s.start ?? 0;
    d.set(r, o);
    d[o] = s.pattern; d[o + 2] = cmd ? s.loops ?? 0 : (s.repeats ?? 1) - 1; d[o + 3] = cmd ? (s.to ?? 1) - 1 : r[3];
    if (cmd) return;
    d[o + 4] = (s.mutes ?? 0) & 63; d[o + 5] = (s.mutes ?? 0) >> 6; d[o + 6] = start; d[o + 7] = Math.min(64, start + (s.len ?? 16)); d[o + 8] = s.transpose ?? 0;
    (s.trans ?? []).forEach((v, k) => { d[o + 9 + k] = v; });
    putWord(d, o + 22, s.bpm || 0xffff);
  });
  d[SONG.rows + SONG.row * song.steps.length] = 0xff;
  return d;
}
/** Two songs that play the same: everything up to the end row. */
export const sameSong = (a, b) => { const f = (d) => { const s = songModel(d); return JSON.stringify([s.name, s.steps.map((x) => ({ ...x, row: 0 }))]); }; return f(a) === f(b); };
/** What a row says besides its pattern, as on the unit's song page. */
export const rowText = (s, i) => (s.pattern === CMD ? (s.to - 1 === i ? 'HALT' : s.to - 1 < i ? `LOOP to ${s.to}${s.loops ? `, ${s.loops} times` : ', endless'}` : `JUMP to ${s.to}`) : patternText(s.pattern));
/** A row's pattern as it is played there: from its start step, its length, transposed, without the muted tracks. */
export function rowPattern(step, p) {
  if (!p) return p;
  const t0 = (step.start ?? 0) * STEP, t1 = t0 + (step.len ?? 16) * STEP, key = (n) => Math.max(0, Math.min(127, n));
  return {
    ...p, tempo: step.bpm || p.tempo, length: t1 - t0,
    events: p.events.filter((e) => e.tick >= t0 && e.tick < t1).flatMap((e) => {
      const k = PARTS.findIndex((x) => x.key === e.part);
      if (((step.mutes ?? 0) >> k) & 1) return [];
      return [{ ...e, tick: e.tick - t0, ...(e.note === undefined ? {} : { note: key(e.note + (step.transpose ?? 0) + (step.trans?.[k] ?? 0)) }) }];
    }),
  };
}
