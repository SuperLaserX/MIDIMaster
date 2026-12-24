// Machinedrum patterns and songs in the shared groove model (def.groove). A step is a sixteenth note. A trig is a note on
// its track's row (NOTES: the default key map), an accent a trig at full velocity; parameter locks are knob events
// 't<track>.<parameter 0-23>' on their step; slides and swing steps are the lanes 'slide' and 'swing' (one for all
// tracks) or 'slide@<track>', 'swing@<track>'. The pattern keeps its image: the settings and every byte not drawn.
import { PATTERN as P, SHORT, LONG, ROW, END } from './elektron-md-format.js';
import { NOTES, TRACKS, machineOf, machineText, nameOf, paramName, paramView, patternText, putName, stateOf } from './elektron-md-params.js';

export const PPQ = 96, STEP = 24, PLAIN = 100, ACCENT = 127, KINDS = ['accent', 'slide', 'swing'];
const range = (n) => Array.from({ length: n }, (_, i) => i);
const get32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const put32 = (d, o, v) => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; };
const wide = (d) => d.length >= LONG;
export const stepsOf = (d) => (wide(d) ? 64 : 32);
/** A 32-bit mask in the first half and its place in the second (0: none): bit `s` of both, for step s. */
const bit = (d, a, b, s) => (s < 32 ? (get32(d, a) >>> s) & 1 : (get32(d, b) >>> (s - 32)) & 1);
const setBit = (d, a, b, s, on) => { const o = s < 32 ? a : b, m = (1 << (s & 31)) >>> 0, v = get32(d, o); put32(d, o, on ? v | m : v & ~m); };
const at = {
  trig: (t) => [P.trig + 4 * t, SHORT + 4 * t],
  shared: (k) => [P.accent + 4 * k, SHORT + 0x40 + 4 * k],
  own: (k, t) => [P.base + 12 + 64 * k + 4 * t, SHORT + 0x84c + 64 * k + 4 * t],
  lock: (row, s) => (s < 32 ? P.locks + 32 * row + s : SHORT + 0x4c + 32 * row + s - 32),
};
export const isShared = (d, k) => get32(d, P.base + 4 * k) !== 0;

// ---- settings in the image
export const SPEEDS = [[0, '1x'], [1, '2x'], [2, '3/4x'], [3, '3/2x']];
export const swingPct = (d) => (((Math.floor((get32(d, P.amount) * 100) / 0x4000) + 1) >> 1) + 50);
export const putSwing = (d, pct) => put32(d, P.amount, Math.trunc((pct * 0x8000 - 0x18ffce) / 100));
export const accentAmount = (d) => d[P.accentAmount] >> 3;
export const putAccent = (d, v) => { d[P.accentAmount] = (v << 3) | (v >> 1); };

export function emptyPattern(steps = 32, kit = 0) {
  const d = new Uint8Array(steps === 64 ? LONG : SHORT);
  putSwing(d, 50); d[P.accentAmount] = 0x40; // as the unit clears a pattern
  d[P.length] = 16; d[P.kit] = kit;
  put32(d, P.swing, 0xaaaaaaaa);
  d.fill(0xff, P.locks, P.locks + 0x800);
  KINDS.forEach((_, k) => put32(d, P.base + 4 * k, 1));
  for (let t = 0; t < 16; t++) put32(d, at.own(2, t)[0], 0xaaaaaaaa);
  if (wide(d)) { put32(d, at.shared(2)[1], 0xaaaaaaaa); d.fill(0xff, SHORT + 0x4c, SHORT + 0x84c); }
  return d;
}

/** The locks of an image: [{ t, i, row }] in the order the unit keeps their rows: by track, then by parameter. */
export function lockRows(d) {
  const out = [];
  for (let t = 0; t < 16; t++) { const m = get32(d, P.mask + 4 * t); for (let i = 0; i < 24; i++) if ((m >>> i) & 1) out.push({ t, i, row: out.length }); }
  return out;
}

/** An image as the pattern the editors draw. ctx gives the channel and the tempo. */
export function toModel(d, slot, ctx = null) {
  const all = [], n = stepsOf(d), len = d[P.length] || 16, ev = (s, e) => all.push({ part: 'D', tick: s * STEP, ...e });
  const shared = KINDS.map((_, k) => isShared(d, k));
  const mark = (k, t, s) => bit(d, ...(shared[k] ? at.shared(k) : at.own(k, t)), s);
  for (let t = 0; t < 16; t++) for (let s = 0; s < n; s++) if (bit(d, ...at.trig(t), s)) ev(s, { note: NOTES[t], vel: mark(0, t, s) ? ACCENT : PLAIN, gate: STEP / 2 });
  for (const k of [1, 2]) for (const t of shared[k] ? [null] : range(16)) for (let s = 0; s < n; s++) if (mark(k, t ?? 0, s)) ev(s, { ctl: t === null ? KINDS[k] : `${KINDS[k]}@${t}`, value: 1 });
  for (const { t, i, row } of lockRows(d)) { if (row > 63) break; for (let s = 0; s < n; s++) { const v = d[at.lock(row, s)]; if (v < 128) ev(s, { ctl: `t${t}.${i}`, value: v }); } }
  all.sort((a, b) => a.tick - b.tick);
  const st = stateOf(ctx), length = len * STEP;
  return {
    name: patternText(slot), ppq: PPQ, timeSig: [4, 4], tempo: st.tempo ?? 120, swing: 0.5, length, slot,
    parts: [{ key: 'D', label: 'Tracks', kind: 'drum', channel: st.base ?? 0, kit: String(d[P.kit]), vel: PLAIN }],
    events: all.filter((e) => e.tick < length), tail: all.filter((e) => e.tick >= length), image: Uint8Array.from(d),
  };
}

/** The pattern as an image, and what did not fit: { data, report }. */
export function toImage(p, steps = null) {
  const src = p.image ?? emptyPattern(), report = [], want = steps ?? stepsOf(src);
  let d = Uint8Array.from(src);
  if (stepsOf(d) !== want) { const x = emptyPattern(want); x.set(d.slice(0, Math.min(d.length, x.length))); d = x; }
  const n = stepsOf(d), len = Math.max(2, Math.min(n, Math.round(p.length / STEP)));
  if (p.length / STEP > n) report.push(`The unit holds ${n} steps: the rest was left out.`);
  d[P.length] = len;
  while (16 * (d[P.scale] + 1) < len) d[P.scale]++;
  const step = (e) => Math.round(e.tick / STEP), events = [...p.events, ...(p.tail ?? []).filter((e) => e.tick >= p.length)].filter((e) => step(e) >= 0 && step(e) < n);
  const trigs = range(16).map(() => new Map()), locks = new Map(), lanes = [null, new Set(), new Set()];
  let strange = 0;
  for (const e of events) {
    const s = step(e);
    if (e.ctl === undefined) { const t = NOTES.indexOf(e.note); if (t < 0) strange++; else trigs[t].set(s, (trigs[t].get(s) ?? false) || e.vel > 113); continue; }
    const m = /^t(\d+)\.(\d+)$/.exec(e.ctl), k = KINDS.indexOf(String(e.ctl).split('@')[0]);
    if (m) { const row = Number(m[1]) * 24 + Number(m[2]); if (!locks.has(row)) locks.set(row, new Map()); locks.get(row).set(s, Math.max(0, Math.min(127, Math.round(e.value)))); } else if (k > 0 && e.value) lanes[k].add(`${String(e.ctl).split('@')[1] ?? ''}:${s}`);
  }
  if (strange) report.push(`${strange} note${strange > 1 ? 's' : ''} belong to no track and were left out.`);
  trigs.forEach((m, t) => { for (let s = 0; s < n; s++) setBit(d, ...at.trig(t), s, m.has(s)); });
  // accents: for all tracks as long as every trig of a step says the same, else per track
  if (isShared(d, 0)) {
    const mixed = range(n).some((s) => new Set(trigs.filter((m) => m.has(s)).map((m) => m.get(s))).size > 1);
    if (mixed) { share(d, 0, false); report.push('Accents differ between the tracks of a step: they are now set per track.'); }
  }
  for (let s = 0; s < n; s++) trigs.forEach((m, t) => { if (m.has(s)) setBit(d, ...(isShared(d, 0) ? at.shared(0) : at.own(0, t)), s, m.get(s)); });
  for (const k of [1, 2]) for (let s = 0; s < n; s++) { if (isShared(d, k)) setBit(d, ...at.shared(k), s, lanes[k].has(`:${s}`)); else for (let t = 0; t < 16; t++) setBit(d, ...at.own(k, t), s, lanes[k].has(`${t}:${s}`)); }
  const rows = [...locks.keys()].sort((a, b) => a - b);
  if (rows.length > 64) throw new Error(`${rows.length} parameters are locked: a pattern holds 64 (each parameter of a track counts once).`);
  d.fill(0, P.mask, P.mask + 64); d.fill(0xff, P.locks, P.locks + 0x800);
  if (wide(d)) d.fill(0xff, SHORT + 0x4c, SHORT + 0x84c);
  rows.forEach((key, row) => {
    const o = P.mask + 4 * Math.floor(key / 24);
    put32(d, o, get32(d, o) | ((1 << (key % 24)) >>> 0));
    for (const [s, v] of locks.get(key)) d[at.lock(row, s)] = v;
  });
  d[P.rows] = rows.length;
  d[P.kit] = Number(p.parts?.[0]?.kit ?? d[P.kit]) & 63;
  return { data: d, report };
}
/** Accents, slides or swing steps for all tracks together (on) or per track: the marks stay where they are heard. */
export function share(d, k, on) {
  if (isShared(d, k) === on) return d;
  const n = stepsOf(d);
  for (let s = 0; s < n; s++) {
    if (!on) { const v = bit(d, ...at.shared(k), s); for (let t = 0; t < 16; t++) setBit(d, ...at.own(k, t), s, v); } else {
      const playing = range(16).filter((t) => bit(d, ...at.trig(t), s));
      setBit(d, ...at.shared(k), s, (playing.length ? playing : range(16)).some((t) => bit(d, ...at.own(k, t), s)));
    }
  }
  put32(d, P.base + 4 * k, on ? 1 : 0);
  return d;
}
/** Two images that play the same (the places the unit ignores may differ). */
export const samePattern = (a, b) => {
  const plain = (d) => { const { data } = toImage(toModel(d, 0), 64); data[P.scale] = 0; return data; };
  const x = plain(a), y = plain(b);
  return x.every((v, i) => v === y[i]);
};
/** A changed setting of the pattern: change(image) on a copy that holds the events as they are drawn. */
export function withImage(p, change, ctx) {
  const { data } = toImage(p);
  change(data);
  return { ...toModel(data, p.slot ?? 0, ctx), tempo: p.tempo, slot: p.slot };
}

// ---------------------------------------------------------------- kits: names for the rows and the locks
/** The rows of the drum grid for a kit image (null: not read). */
export const kitRows = (key, kit) => ({
  key: String(key), label: `Kit ${String(Number(key) + 1).padStart(2, '0')}${kit ? ` ${nameOf(kit)}` : ''}`,
  map: TRACKS.map((pad, t) => { const sound = kit ? machineText(machineOf(kit, t)) : ''; return { note: NOTES[t], pad, sound, label: `${pad} ${sound}`.trim() }; }),
});
const plain = { min: 0, max: 127 };
export function laneOf(ctl, kit) {
  const [name, own] = String(ctl).split('@'), k = KINDS.indexOf(name);
  if (k >= 0) return { key: ctl, label: `${own === undefined ? 'All tracks' : TRACKS[own]}: ${name}`, min: 0, max: 1, format: (v) => (v ? 'on' : 'off') };
  const m = /^t(\d+)\.(\d+)$/.exec(ctl);
  if (!m) return null;
  const t = Number(m[1]), i = Number(m[2]), id = kit ? machineOf(kit, t) : null, v = id === null ? {} : paramView(id, i, 0, (x) => machineOf(kit, x & 15));
  const name1 = id === null ? `parameter ${i + 1}` : paramName(id, i) ?? `parameter ${i + 1}`;
  return { key: ctl, label: `${TRACKS[t]} ${name1}`, ...plain, format: v.options ? (x) => v.options.find(([o]) => o === x)?.[1] ?? String(x) : v.format };
}
/** The lanes under the grid: slide, swing and every locked parameter. */
export function lanes(p, kit) {
  const d = p?.image, used = new Set((p?.events ?? []).filter((e) => e.ctl !== undefined).map((e) => e.ctl));
  const marks = [1, 2].flatMap((k) => (!d || isShared(d, k) ? [KINDS[k]] : [...used].filter((c) => c.startsWith(`${KINDS[k]}@`))));
  const locks = [...used].filter((c) => /^t\d/.test(c)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)) || Number(a.split('.')[1]) - Number(b.split('.')[1]));
  return [...marks, ...locks].map((c) => laneOf(c, kit)).filter(Boolean);
}

// ---------------------------------------------------------------- songs
export const CMD = 0xfe, REM = 0xfd;
export const emptySong = () => { const d = new Uint8Array(26); d.set(END, 16); return d; };
export function songModel(d) {
  const steps = [];
  for (let o = 16; o + ROW <= d.length && d[o] !== 0xff; o += ROW) {
    const bpm = (d[o + 6] << 8) | d[o + 7], cmd = d[o] >= 0x80;
    steps.push({ pattern: d[o], repeats: cmd ? 1 : d[o + 2] + 1, start: d[o + 8], len: Math.max(2, d[o + 9] - d[o + 8]), bpm: bpm >= 0x8000 || bpm < 24 ? 0 : Math.floor(bpm / 24), to: cmd ? d[o + 3] + 1 : 1, loops: cmd ? d[o + 2] : 0, mutes: (d[o + 4] << 8) | d[o + 5], row: Array.from(d.slice(o, o + ROW)) });
  }
  return { name: nameOf(d), loop: 0, steps };
}
export function songBytes(song) {
  if (song.steps.length > 255) throw new Error('A song holds 255 rows and its end.');
  const d = new Uint8Array(16 + ROW * (song.steps.length + 1));
  putName(d, song.name ?? '');
  song.steps.forEach((s, i) => {
    const o = 16 + ROW * i, r = s.row?.length === ROW ? s.row : END.map(() => 0), cmd = s.pattern >= 0x80;
    d.set(r, o);
    d[o] = s.pattern;
    d[o + 2] = cmd ? s.loops ?? 0 : (s.repeats ?? 1) - 1;
    d[o + 3] = cmd ? (s.to ?? 1) - 1 : 0;
    d[o + 4] = (s.mutes ?? 0) >> 8; d[o + 5] = (s.mutes ?? 0) & 255;
    const bpm = s.bpm ? s.bpm * 24 : 0xffff;
    if (!cmd) { if (!(r[6] * 256 + r[7] >= 24 && Math.floor((r[6] * 256 + r[7]) / 24) === s.bpm)) { d[o + 6] = bpm >> 8; d[o + 7] = bpm & 255; } d[o + 8] = s.start ?? 0; d[o + 9] = Math.min(64, (s.start ?? 0) + (s.len ?? 16)); }
  });
  d.set(END, 16 + ROW * song.steps.length);
  return d;
}
/** What a row says besides its pattern, as on the unit's song page. */
export const rowText = (s, i) => (s.pattern === CMD ? (s.to - 1 === i ? 'HALT' : s.to - 1 < i ? `LOOP to ${s.to}${s.loops ? `, ${s.loops} times` : ', endless'}` : `JUMP to ${s.to}`) : s.pattern === REM ? 'REM' : patternText(s.pattern));
/** A row's pattern as it is played there: from its start step, its length, without the muted tracks. */
export function rowPattern(step, p) {
  if (!p) return p;
  const t0 = (step.start ?? 0) * STEP, t1 = t0 + (step.len ?? 16) * STEP;
  const muted = new Set(range(16).filter((t) => ((step.mutes ?? 0) >> t) & 1).map((t) => NOTES[t]));
  return { ...p, tempo: step.bpm || p.tempo, length: t1 - t0, events: p.events.filter((e) => e.tick >= t0 && e.tick < t1 && !muted.has(e.note)).map((e) => ({ ...e, tick: e.tick - t0 })) };
}
