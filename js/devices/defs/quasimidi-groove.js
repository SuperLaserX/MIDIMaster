// Motifs and songs of the Sirius and the Rave-O-Lution 309 in the shared groove model. A motif holds a track for each
// part, each with a length of its own (1 to 8 bars). Notes are kept from C1 (36) up, velocity in 64 steps, times in 24
// ticks a quarter note. format: a motif format of quasimidi-common.js; without one the Sirius's.
import { TICKS, BAR, motifFormat, readMotif, writeMotif } from './quasimidi-common.js';

export const PPQ = TICKS, FIRST = 36, LAST = 96, MAX_BARS = 8, LEN = 'len', SOUND = 'snd';
const velOf = (v) => (v >= 63 ? 127 : v * 2), velByte = (v) => Math.max(1, Math.min(63, v >> 1));

/** The pattern the editor draws. parts: [{ key, label, kind, channel, kit }], tempo: the song's. */
export function toModel(d, parts, more = {}, format = motifFormat(parts.length)) {
  const m = d && readMotif(d, format), events = [];
  const tracks = m?.tracks ?? parts.map(() => ({ list: [], end: BAR, none: true }));
  tracks.forEach((x, i) => {
    const part = parts[i].key, open = new Map();
    events.push({ part, tick: 0, ctl: LEN, value: Math.max(1, Math.min(MAX_BARS, Math.round(x.end / BAR))) });
    if (format.sounds) events.push({ part, tick: 0, ctl: SOUND, value: m?.head[format.sounds + i] ?? 0 });
    for (const e of x.list) {
      const tick = Math.min(e.t, Math.max(0, x.end - 1)), at = { t: e.t, tick };
      if (e.ctl !== undefined) { events.push({ part, tick, ctl: e.ctl, value: e.value, at }); continue; }
      const on = open.get(e.note);
      if (on) { on.gate = Math.max(1, e.t - on.at.t); on.at.off = e.t; on.at.gate = on.gate; open.delete(e.note); }
      if (e.vel) { const n = { part, tick, note: e.note + FIRST, vel: velOf(e.vel), gate: Math.max(1, x.end - e.t), at: { ...at, vel: e.vel } }; events.push(n); open.set(e.note, n); }
    }
  });
  return { name: '', ppq: PPQ, timeSig: [4, 4], tempo: 120, swing: 0.5, length: Math.max(BAR, ...tracks.map((x) => x.end)), ...more, parts, events: events.sort((a, b) => a.tick - b.tick), head: m?.head ?? format.head() };
}

/** The motif's bytes, and what did not fit: { data, report }. */
export function toMotif(p, format = motifFormat(p.parts.length)) {
  const head = p.head?.length === format.size ? [...p.head] : format.head(), own = (e) => e.ctl === LEN || e.ctl === SOUND, report = new Set(), total = Math.max(1, Math.min(MAX_BARS, Math.ceil(p.length / BAR)));
  const tracks = p.parts.map(({ key }, i) => {
    const mine = p.events.filter((e) => e.part === key && e.tick < p.length), set = mine.find((e) => e.ctl === LEN)?.value ?? total;
    const last = Math.max(0, ...mine.filter((e) => !own(e)).map((e) => e.tick)), bars = Math.max(Math.min(set, total), Math.floor(last / BAR) + 1), end = Math.min(MAX_BARS, bars) * BAR, list = [];
    const snd = format.sounds && mine.findLast((e) => e.ctl === SOUND);
    if (snd) head[format.sounds + i] = snd.value & 127;
    for (const e of mine) {
      if (own(e)) continue;
      const t = e.at?.tick === e.tick ? Math.min(end, e.at.t) : Math.min(end - 1, e.tick);
      if (e.ctl !== undefined) {
        if (typeof e.ctl !== 'number' || e.ctl > 31) { report.add('A motif keeps controllers 0 to 31: the others were left out.'); continue; }
        list.push({ t, o: 1, ctl: e.ctl, value: Math.max(0, Math.min(127, Math.round(e.value))) });
        continue;
      }
      if (e.note < FIRST || e.note > LAST) { report.add('A motif keeps the notes C1 to C6 (36 to 96): the others were left out.'); continue; }
      const vel = e.at && velOf(e.at.vel) === e.vel ? e.at.vel : velByte(e.vel);
      list.push({ t, o: 2, note: e.note - FIRST, vel, on: e }, { t: Math.min(end, e.at?.tick === e.tick && e.at.gate === e.gate ? e.at.off : t + Math.max(1, Math.round(e.gate))), o: e.at?.off === t ? 3 : 0, note: e.note - FIRST, vel: 0, on: e });
    }
    // a note played again before its end: the older one stops there
    list.sort((a, b) => a.t - b.t || a.o - b.o);
    const sounding = new Map(), out = [];
    for (const e of list) {
      if (e.ctl !== undefined) { out.push(e); continue; }
      if (e.vel) { if (sounding.has(e.note)) out.push({ t: e.t, note: e.note, vel: 0 }); sounding.set(e.note, e.on); out.push(e); } else if (sounding.get(e.note) === e.on) { sounding.delete(e.note); out.push(e); }
    }
    return { list: out.map(({ t, note, vel, ctl, value }) => (ctl === undefined ? { t, note, vel } : { t, ctl, value })), end };
  });
  return { data: writeMotif({ head, tracks }), report: [...report] };
}
/** Two motifs that play the same. */
export function sameMotif(a, b, format) {
  const plain = (d) => { const m = readMotif(d, format); return m && JSON.stringify(m.tracks.map((x) => [x.list, x.end])); };
  return !!plain(a) && plain(a) === plain(b);
}

/** The lanes of a part: its length and the knobs a motif records. names: controller -> label. */
export function lanes(p, part, names, format) {
  const key = part?.key ?? part, used = new Set((p?.events ?? []).filter((e) => e.part === key && typeof e.ctl === 'number').map((e) => e.ctl));
  return [{ key: LEN, label: 'Track bars', min: 1, max: MAX_BARS }, ...(format?.sounds ? [{ key: SOUND, label: 'Sound', min: 0, max: 127 }] : []), ...[...new Set([0, 16, 17, ...used])].filter((c) => c < 32).sort((a, b) => a - b).map((c) => ({ key: c, label: names(c), min: 0, max: 127, cc: c }))];
}

// ------------------------------------------------------------------ songs: 4 bytes a step; 0 bars is the end
export const STEPS = 99; // the unit has room for 100, but the last lies on the next song's name
/** zero: the byte of transpose 0: 12 on the Sirius; the 309 keeps a signed byte (0). */
export const songSteps = (list, parts, zero = 12) => list.map(([bars, pattern, transpose, mutes]) => ({ pattern: Math.min(99, pattern), repeats: 1, bars: Math.max(1, Math.min(64, bars)), transpose: Math.max(-12, Math.min(12, zero ? transpose - zero : transpose << 24 >> 24)), ...Object.fromEntries(parts.map((x, i) => [`m${i}`, mutes >> i & 1])) }));
export const stepBytes = (s, parts, zero = 12) => [Math.max(1, Math.min(64, s.bars ?? 1)), s.pattern, ((s.transpose ?? 0) + zero) & 255, parts.reduce((a, _x, i) => a | (s[`m${i}`] ? 1 << i : 0), 0)];
export const songColumns = (parts) => [
  { key: 'bars', label: 'Bars', min: 1, max: 64, initial: 4 }, { key: 'transpose', label: 'Transpose', min: -12, max: 12, initial: 0 },
  ...parts.map((label, i) => ({ key: `m${i}`, label, options: [[0, 'PLAY'], [1, 'MUTE']] })),
];
