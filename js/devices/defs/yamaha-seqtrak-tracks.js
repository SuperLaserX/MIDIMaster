// Yamaha SEQTRAK (2.00.2): what a whole project holds (yamaha-seqtrak-contents.js): the patterns of its tracks and its
// song, in the shared groove model and back. docs/devices/yamaha-seqtrak.md, "Patterns and song".
// The drum tracks have one hit for each step; the other tracks have notes at free times. Everything the editor does not
// draw stays as it is: a track that was not changed keeps its bytes.

import * as C from './yamaha-seqtrak-common.js';
import { packedSize, pack, unpack } from './yamaha-seqtrak-contents.js';

export const PPQ = 480, STEP = 120, STEPS = 128, PATTERNS = 6, SCENES = 16, DRUMS = 7, PAD_KEY = 60;
const HEAD = 0xa2, SIZES = [0x4e00, 0x200, 0x108000], TRACK = 0x4000, HIT_AT = 14, HIT = 72, FREE = 0xff, ON_BEAT = 60;
const TRACK_AT = 0x24d, TRACK_SIZE = 0xf5, LENGTHS = 9; // in the main part: the lengths of the six patterns of a track
const range = (n) => Array.from({ length: n }, (_, i) => i);
const u16 = (d, o) => d[o] * 256 + d[o + 1], u32 = (d, o) => u16(d, o) * 65536 + u16(d, o + 2);
const put32 = (d, o, v) => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const word = (d, o) => String.fromCharCode(...d.subarray(o, o + 4));

/** The data of a project as { head, main, song, tracks } (bytes) and back. */
export function openProject(data) {
  const parts = []; let o = HEAD;
  for (const n of SIZES) { parts.push(unpack(data.subarray(o, o + packedSize(n)))); o += packedSize(n); }
  const [main, song, tracks] = parts;
  if (o !== data.length || word(song, 0) !== 'Song' || range(11).some((t) => main[TRACK_AT + t * TRACK_SIZE + LENGTHS] > STEPS)) throw new Error('This project has another form than the editor knows.');
  return { head: data.slice(0, HEAD), main, song, tracks };
}
export function closeProject(p) {
  const parts = [p.head, pack(p.main), pack(p.song), pack(p.tracks)], out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0));
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}
export const projectName = (data) => C.nameOf(data, 23, C.SOUND_NAME.length);
const lengthAt = (t, n) => TRACK_AT + t * TRACK_SIZE + LENGTHS + n;
const imageAt = (t, n) => (t * PATTERNS + n) * TRACK;

// ------------------------------------------------------------------ settings locked to a step
// their places in a step, and the address of each setting (the middle byte also holds the track)
const LOCK_ADDRESS = [[0x31, 0x10, 44], [0x31, 0x10, 45], [0x31, 0x10, 25], [0x31, 0x10, 26], [0x30, 0x50, 1], [0x31, 0x10, 20], [0x31, 0x50, 20], [0x31, 0x40, 12], [0x31, 0x40, 2], [0x31, 0x40, 1], [0x31, 0x10, 77], [0x31, 0x10, 72], [0x31, 0x10, 31], [0x31, 0x10, 28],
  ...[5, 4, 3, 2, 1, 0].map((lo) => [0x31, 0x10, lo]), [0x48, 0x09, 0], ...range(24).map((i) => [0x31, 0x20, 3 + 2 * i]), [0x31, 0x30, 3], [0x31, 0x30, 5]];
const SHORT_LOCKS = [0, 1, 2, 3, 13, 4, 10, 11, 9, 8, 7], FIRST_LONG = 21, LONG_LOCKS = 26;
/** The settings a step can lock: { id, hi, mid, lo, at (its place in the step), long (two bytes) }. */
export const LOCKS = [...SHORT_LOCKS.map((id, i) => ({ id, at: 7 + i, long: false })), ...range(LONG_LOCKS).map((i) => ({ id: FIRST_LONG + i, at: 18 + 2 * i, long: true }))].map((x) => { const [hi, mid, lo] = LOCK_ADDRESS[x.id]; return { ...x, hi, mid, lo }; });
export const ctlOf = (t, id) => `t${t}.${id}`;
export const lockOf = (ctl) => { const m = /^t(\d+)\.(\d+)$/.exec(ctl), lock = m && LOCKS.find((x) => x.id === Number(m[2])); return lock ? { track: Number(m[1]), lock } : null; };

export const CHANCES = [100, 87, 74, 61, 49, 36, 23, 10];

// ------------------------------------------------------------------ one track of a pattern
const key = (t) => `t${t}`;
function drumEvents(x, t) {
  const out = [];
  for (let s = 0; s < STEPS; s++) {
    const o = HIT_AT + s * HIT, h = x.subarray(o, o + HIT - 2);
    const tick = s * STEP + (h[3] === FREE ? 0 : h[3] - ON_BEAT);
    if (h[0] !== FREE) out.push({ part: key(t), tick: Math.max(0, tick), ...(tick < 0 ? { early: -tick } : {}), note: h[0], vel: h[1], gate: u16(h, 5), off: h[2], repeats: h[4] & 7, chance: h[4] >> 3 });
    for (const l of LOCKS) if (h[l.at] !== FREE) out.push({ part: key(t), tick: s * STEP, ctl: ctlOf(t, l.id), value: l.long ? h[l.at] * 128 + h[l.at + 1] : h[l.at] });
  }
  return out;
}
const SIZE_OF = { 9: 6, 11: 3, 14: 3, 15: 6 };
function noteEvents(x, t) {
  const end = 8 + u32(x, 4), out = [];
  let i = 10, tick = 0;
  while (i < end) {
    let d = 0, c; do { c = x[i++]; d = d * 128 + (c & 127); } while (c > 127);
    tick += d;
    if (x[i] === 0xff) return { events: out, end: tick };
    const n = SIZE_OF[x[i] >> 4];
    if (!n) break;
    const b = x.subarray(i, i + n); i += n;
    if (b[0] >> 4 === 9) out.push({ part: key(t), tick, note: b[1], vel: b[2], off: b[3], gate: u16(b, 4), status: b[0] });
    else if (b[0] >> 4 === 11) out.push({ part: key(t), tick, ctl: `cc${b[1]}`, value: b[2], status: b[0] });
    else if (b[0] >> 4 === 14) out.push({ part: key(t), tick, ctl: 'bend', value: b[1] + 128 * b[2], status: b[0] });
    else out.push({ part: key(t), tick, ctl: 'setting', value: 0, bytes: Array.from(b) });
  }
  throw new Error(`The notes of ${C.TRACKS[t]} have another form than the editor knows.`);
}
const isDrum = (x) => word(x, 0) === 'STrk';
const readTrack = (x, t) => (isDrum(x) ? { events: drumEvents(x, t), end: 0 } : noteEvents(x, t));

function putDrums(x, events, report, name) {
  const out = Uint8Array.from(x), hits = new Map(), locks = new Map();
  for (const e of events) {
    const at = e.tick - (e.early && e.tick === 0 ? e.early : 0), s = e.ctl !== undefined ? Math.round(at / STEP) : Math.floor((at + ON_BEAT) / STEP);
    if (s < 0 || s >= STEPS) { report.late++; continue; }
    if (e.ctl !== undefined) { const l = lockOf(e.ctl); if (l) locks.set(`${s}.${l.lock.id}`, e.value); continue; }
    if (hits.has(s)) report.twice.add(name); else hits.set(s, { ...e, micro: at - s * STEP + ON_BEAT });
  }
  for (let s = 0; s < STEPS; s++) {
    const o = HIT_AT + s * HIT, e = hits.get(s);
    if (e) {
      const gate = Math.max(0, Math.min(0xffff, Math.round(e.gate ?? STEP / 2)));
      out.set([e.note, Math.max(1, Math.min(127, Math.round(e.vel))), e.off ?? 0, e.micro, ((e.chance ?? 0) << 3) | (e.repeats ?? 0), gate >> 8, gate & 255], o);
    } else out[o] = FREE;
    for (const l of LOCKS) {
      const v = locks.get(`${s}.${l.id}`);
      if (l.long) { out[o + l.at] = v === undefined ? FREE : (v >> 7) & 127; out[o + l.at + 1] = v === undefined ? FREE : v & 127; } else out[o + l.at] = v === undefined ? FREE : v & 127;
    }
  }
  return out;
}
function putNotes(x, events, end, report, name) {
  const bytes = [], list = events.map((e, i) => [e, i]).sort(([a, i], [b, j]) => a.tick - b.tick || i - j).map(([e]) => e).filter((e) => e.tick < STEPS * STEP || (report.late++, false));
  let now = 0;
  const wait = (tick) => { let d = tick - now; now = tick; const v = [d & 127]; while ((d = Math.floor(d / 128))) v.unshift((d & 127) | 128); bytes.push(...v); };
  for (const e of list) {
    if (e.ctl === undefined) {
      const gate = Math.max(0, Math.min(0xffff, Math.round(e.gate ?? STEP)));
      wait(e.tick); bytes.push(e.status ?? 0x91, e.note, Math.max(1, Math.min(127, Math.round(e.vel))), e.off ?? 0, gate >> 8, gate & 255);
    } else if (e.ctl === 'setting') { if (e.bytes) { wait(e.tick); bytes.push(...e.bytes); } } else if (e.ctl === 'bend') { wait(e.tick); bytes.push(e.status ?? 0xe1, e.value & 127, e.value >> 7); } else if (/^cc\d+$/.test(e.ctl)) { wait(e.tick); bytes.push(e.status ?? 0xb1, Number(e.ctl.slice(2)), e.value & 127); }
  }
  wait(now <= end ? end : STEPS * STEP);
  bytes.push(0xff, 0x2f);
  const out = Uint8Array.from(x), size = bytes.length + 2;
  // (an empty track that comes from the unit has its bytes after the end free: so do ours)
  if (8 + size > TRACK) throw new Error(`${name} has more notes than a pattern can hold.`);
  put32(out, 4, size); out.set(bytes, 10); out.fill(FREE, 8 + size);
  return out;
}

// ------------------------------------------------------------------ a pattern
const trimmed = (x) => { let n = x.length; while (n > 32 && x[n - 1] === FREE) n--; return x.slice(0, n); };
const whole = (x) => { const out = new Uint8Array(TRACK).fill(FREE); out.set(x); return out; };
export const kitKey = (t, events) => `${t}:${[...new Set(events.filter((e) => e.ctl === undefined).map((e) => e.note))].filter((n) => n < PAD_KEY || n >= PAD_KEY + (t === C.SAMPLER ? C.PADS : 1)).sort((a, b) => a - b).join(',')}`;
/** The rows of a drum track (its own key 60, and other keys it plays) or of the sampler (its pads on keys 60-66). */
export function kitOf(name) {
  const [t, more] = String(name ?? '0:').split(':'), sampler = Number(t) === C.SAMPLER, others = more ? more.split(',').map(Number) : [];
  const rows = [...(sampler ? range(C.PADS).map((i) => [PAD_KEY + i, `Pad ${i + 1}`]) : [[PAD_KEY, C.TRACKS[t]]]), ...others.map((n) => [n, `${C.TRACKS[t]} ${n > PAD_KEY ? '+' : ''}${n - PAD_KEY}`])];
  return { key: name, label: '', map: rows.map(([note, label]) => ({ note, pad: label, sound: '', label })) };
}
const partOf = (t, events, length) => ({ key: key(t), label: C.TRACKS[t], kind: t < DRUMS || t === C.SAMPLER ? 'drum' : 'melodic', channel: t, vel: 100, length, ...(t < DRUMS || t === C.SAMPLER ? { kit: kitKey(t, events) } : {}) });
export function toModel(project, n, { name = '', tempo = 120 } = {}) {
  const images = [], all = [], ends = [], lengths = [];
  for (let t = 0; t < 11; t++) {
    const x = project.tracks.subarray(imageAt(t, n), imageAt(t, n) + TRACK), r = readTrack(x, t);
    images.push(trimmed(x)); ends.push(r.end); all.push(r.events); lengths.push(Math.max(1, project.main[lengthAt(t, n)]));
  }
  const inside = (e, t) => e.tick < lengths[t] * STEP, flat = all.flatMap((list, t) => list.map((e) => [e, t])).sort(([a], [b]) => a.tick - b.tick);
  return {
    name, ppq: PPQ, timeSig: [4, 4], tempo, swing: 0.5, length: Math.max(...lengths) * STEP, parts: range(11).map((t) => partOf(t, all[t], lengths[t] * STEP)),
    events: flat.filter(([e, t]) => inside(e, t)).map(([e]) => e), tail: flat.filter(([e, t]) => !inside(e, t)).map(([e]) => e), images, ends, lengths,
  };
}
export function emptyPattern() {
  const lengths = range(11).map(() => 16);
  return { name: '', ppq: PPQ, timeSig: [4, 4], tempo: 120, swing: 0.5, length: 16 * STEP, parts: range(11).map((t) => partOf(t, [], 16 * STEP)), events: [], tail: [], images: null, ends: range(11).map(() => 16 * STEP), lengths };
}
/** An empty track, as the unit writes one. */
export function emptyTrack(t) {
  const x = new Uint8Array(TRACK).fill(FREE);
  if (t < DRUMS) { x.set([0x53, 0x54, 0x72, 0x6b, 0, 0, 0x24, 4, 1, 0xe0, 0, 128]); for (let s = 0; s < STEPS; s++) x.set([0, 70, FREE, 0, 0, ON_BEAT, 0, 0, STEP / 2], HIT_AT - 2 + s * HIT); return x; }
  x.set([0x4e, 0x54, 0x72, 0x6b, 0, 0, 0, 6, 1, 0xe0, 0x8f, 0, 0xff, 0x2f]);
  return x;
}
/** An empty project (the parts that the editor knows). */
export function newProject(name) {
  const head = new Uint8Array(HEAD), main = new Uint8Array(SIZES[0]), song = new Uint8Array(SIZES[1]).fill(FREE), tracks = new Uint8Array(SIZES[2]);
  C.setName(head, 23, C.SOUND_NAME.length, name);
  for (let t = 0; t < 11; t++) for (let n = 0; n < PATTERNS; n++) { main[lengthAt(t, n)] = 16; tracks.set(emptyTrack(t), imageAt(t, n)); }
  song.set([0x53, 0x6f, 0x6e, 0x67, 0, 0, 0, 2 + SCENE, 0, 1, 0, 24, ...new Array(24).fill(0)]);
  return { head, main, song, tracks };
}
/** The steps of each track: the ones of full length follow the pattern, and a track grows to its last note. */
export function lengthsOf(p) {
  const old = Math.max(...p.lengths), now = Math.max(1, Math.min(STEPS, Math.round(p.length / STEP)));
  return p.lengths.map((n, t) => {
    const last = Math.max(0, ...p.events.filter((e) => e.part === key(t) && e.tick < p.length).map((e) => Math.floor((e.tick + (t < DRUMS ? ON_BEAT : 0)) / STEP) + 1));
    return Math.min(now, Math.max(last, n === old || n > now ? now : n));
  });
}
/** The pattern with track t of `steps` steps: notes past them stay stored, and come back when the track grows again. */
export function setTrackLength(p, t, steps) {
  const lengths = lengthsOf(p); lengths[t] = Math.max(1, Math.min(STEPS, steps));
  const inside = (e) => e.tick < lengths[Number(e.part.slice(1))] * STEP, all = [...p.events, ...(p.tail ?? [])].sort((a, b) => a.tick - b.tick);
  return { ...p, lengths, length: Math.max(...lengths) * STEP, events: all.filter(inside), tail: all.filter((e) => !inside(e)) };
}
/** Puts a pattern into slot n of an open project; what does not fit is said: [text]. */
export function putModel(project, n, p) {
  const report = { late: 0, twice: new Set() }, said = [], lengths = lengthsOf(p), out = { ...project, main: Uint8Array.from(project.main), tracks: Uint8Array.from(project.tracks) };
  for (let t = 0; t < 11; t++) {
    const x = p.images ? whole(p.images[t]) : emptyTrack(t), was = readTrack(x, t);
    const mine = [...p.events.filter((e) => e.part === key(t)), ...(p.tail ?? []).filter((e) => e.part === key(t) && e.tick >= lengths[t] * STEP)];
    const image = isDrum(x) ? putDrums(x, mine, report, C.TRACKS[t]) : putNotes(x, mine, p.ends[t] || was.end, report, C.TRACKS[t]);
    // the same notes: the bytes of the unit stay
    const kept = plain(readTrack(image, t).events) === plain(was.events) ? x : image;
    out.tracks.set(kept, imageAt(t, n)); out.main[lengthAt(t, n)] = lengths[t];
    if (p.images && lengths[t] > p.lengths[t] && p.lengths[t] < Math.max(...p.lengths)) said.push(`${C.TRACKS[t]} is now ${lengths[t]} steps long, up to its last note.`);
  }
  if (report.twice.size) said.push(`One hit for each step: more hits on a step of ${[...report.twice].join(', ')} were left out.`);
  if (report.late) said.push(`${report.late} notes after step ${STEPS} were left out.`);
  return { project: out, report: said };
}
const plain = (events) => JSON.stringify(events.map((e) => [e.tick, e.early ?? 0, e.note, e.vel, e.gate, e.off, e.repeats, e.chance, e.ctl, e.value, e.status, e.bytes]).sort((a, b) => a[0] - b[0] || String(a[8]).localeCompare(String(b[8])) || a[2] - b[2]));
/** The same project for the player: name, settings, patterns, song (the numbers of its sounds may differ). */
export const sameContents = (a, b) => same(a.song, b.song) && same(a.tracks, b.tracks) && same(a.head.subarray(23, 123), b.head.subarray(23, 123)) && range(11).every((t) => range(PATTERNS).every((n) => a.main[lengthAt(t, n)] === b.main[lengthAt(t, n)]));

// ------------------------------------------------------------------ the song: up to sixteen scenes
const SCENE = 26, SCENE_AT = 10, MUTE = 'm';
export function songModel(project) {
  const d = project.song;
  return {
    name: '', loop: d[8] ? 1 : 0,
    steps: range(d[9]).map((i) => {
      const o = SCENE_AT + i * SCENE + 2, scene = Array.from(d.subarray(o, o + 24)), used = scene.slice(1, 12), count = (v) => used.filter((x) => x === v).length;
      const pattern = [...used].sort((a, b) => count(b) - count(a) || a - b)[0];
      return { pattern, repeats: 1, steps: scene[0], solo: scene[12], ...Object.fromEntries(range(11).map((t) => [key(t), scene[13 + t] & 1 ? MUTE : used[t] === pattern ? '' : used[t]])), scene };
    }),
  };
}
export function putSong(project, song) {
  if (!song.steps.length || song.steps.length > SCENES) throw new Error(`A song has 1 to ${SCENES} scenes.`);
  const d = Uint8Array.from(project.song), last = 8 + u32(d, 4), end = SCENE_AT + SCENE * song.steps.length;
  if (song.loop !== (d[8] ? 1 : 0)) d[8] = song.loop ? 1 : 0;
  d[9] = song.steps.length; put32(d, 4, 2 + SCENE * song.steps.length);
  song.steps.forEach((s, i) => {
    const o = SCENE_AT + i * SCENE, old = s.scene ?? new Array(24).fill(0), before = s.scene ? songStep(s.scene) : null;
    const patterns = range(11).map((t) => { const v = s[key(t)]; return v === MUTE ? (before && before.pattern === s.pattern ? old[1 + t] : s.pattern) : v === '' || v === undefined ? s.pattern : Number(v); });
    const mutes = range(11).map((t) => (s[key(t)] === MUTE ? old[13 + t] | 1 : old[13 + t] & 0xfe));
    d.set([0, 24, s.steps ?? 0, ...patterns, s.solo ?? 0, ...mutes], o);
  });
  if (last > end) d.fill(project.song.at(-1), end, last);
  return { ...project, song: d };
}
const songStep = (scene) => songModel({ song: Uint8Array.from([...new Array(9).fill(0), 1, 0, 24, ...scene]) }).steps[0];
export const SONG_COLUMNS = [
  { key: 'steps', label: 'Steps', options: [[0, 'Longest'], ...range(STEPS).map((i) => [i + 1, String(i + 1)])] }, { key: 'solo', label: 'Solo', options: [[0, 'Off'], ...C.TRACKS.map((l, i) => [i + 1, l])] },
  ...C.TRACKS.map((label, t) => ({ key: key(t), label, options: [['', 'As scene'], ...range(PATTERNS).map((i) => [i, `Pattern ${i + 1}`]), [MUTE, 'Mute']] })),
];
/** A pattern as a scene plays it: its tracks from their own patterns, its length, muted and solo tracks. */
export function scenePattern(project, s) {
  const by = range(11).map((t) => (s[key(t)] === '' || s[key(t)] === undefined || s[key(t)] === MUTE ? s.pattern : Number(s[key(t)])));
  const models = new Map([...new Set(by)].map((n) => [n, toModel(project, n)])), lengths = by.map((n, t) => models.get(n).lengths[t]), steps = s.steps || Math.max(...lengths);
  const events = by.flatMap((n, t) => {
    if (s[key(t)] === MUTE || (s.solo && s.solo !== t + 1)) return [];
    const own = models.get(n).events.filter((e) => e.part === key(t));
    return range(Math.ceil(steps / lengths[t])).flatMap((k) => own.map((e) => ({ ...e, tick: e.tick + k * lengths[t] * STEP }))).filter((e) => e.tick < steps * STEP);
  }).sort((a, b) => a.tick - b.tick);
  return { ...models.get(by[0]), length: steps * STEP, parts: range(11).map((t) => partOf(t, events.filter((e) => e.part === key(t)), steps * STEP)), events, tail: [] };
}
