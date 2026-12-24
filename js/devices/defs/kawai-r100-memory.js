// The Kawai R-100's memory of patterns, songs and chains and its one dump message, from its OS (rev. C, Mitsubishi M50734)
// and checked against it in an emulator (tools/kawai/r100_board.mjs, tests/kawai-r100-emu.test.js); docs/devices/kawai-r100.md.
// No DOM; the editor's copy is at the end.
//
// `F0 40 ch 21 02 01 ... F7`: 10, the 100 patterns, 20; 11, the 100 songs, 21; 12, the 10 chains, 22. Every byte of a record
// comes as two nibbles, low first; the marks (and 31 n for an empty song, 32 n for an empty chain) as they are. A record
// here has no number in front, so it is the same in every place. An empty song or chain is null; a pattern always exists.
export const PATTERNS = 100, SONGS = 100, CHAINS = 10, INSTRUMENTS = 24;
export const WHOLE = 192, TICKS = 48; // ticks a whole note and a quarter note
// The unit keeps its records (each with its number in front) from 09E8 up to 3FFF, but its receiver gives up, and erases, once
// it is past 3EFF: that is what can be sent.
export const FREE = 0x3f00 - 0x09e8 - 4;
export const NAME = 16, SONG_HEAD = 22, LOOP = 5, MAX_LOOPS = 10, MAX_STEPS = 999;
export const TEMPO_OFF = 39, UNITS = [4, 8, 16];
const HEAD = [0xf0, 0x40], TAIL = [0x21, 0x02, 0x01], END = 0xf7;
const u8 = (x) => Uint8Array.from(x);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((v, i) => v === b[i]));
export const word = (d, i) => d[i] | d[i + 1] << 8;
export const putWord = (d, i, v) => { d[i] = v & 255; d[i + 1] = v >> 8; };
const bad = (what) => { throw new Error(`The R-100's memory is damaged: ${what}.`); };

// ------------------------------------------------------------------ patterns
// bars, beats a bar, the unit of a beat (4, 8, 16), what a bar is over its whole notes in ticks, whole notes a bar, the length
// in 1/16 (a word); then the hits, four bytes each (tick in the running whole note, velocity, instrument, tune and pan) and
// the marks C1 (a whole note is over), C2 (the bar is over), both together C3; C4 ends it.
export const barTicks = (beats, unit) => beats * WHOLE / unit;
export const initPattern = () => encodePattern({ bars: 1, beats: 4, unit: 4, hits: [] });
/** -> { bars, beats, unit, hits: [{ tick, vel, inst, tune, pan }] } with ticks from the start. */
export function decodePattern(d) {
  const p = { bars: d[0], beats: d[1], unit: d[2], hits: [] }, bar = barTicks(p.beats, p.unit);
  let n = 0, whole = 0;
  for (let i = 7; ;) {
    const v = d[i];
    if (v === undefined) bad('a pattern has no end');
    if (v >= 0xc0) { if (v & 4) return p; if (v & 2) { n++; whole = 0; } else whole++; i++; continue; }
    p.hits.push({ tick: n * bar + whole * WHOLE + v, vel: d[i + 1], inst: d[i + 2], tune: d[i + 3] >> 4, pan: d[i + 3] & 15 });
    i += 4;
  }
}
export function encodePattern(p) {
  const bars = clamp(p.bars, 1, 99), beats = clamp(p.beats, 1, 99), unit = UNITS.includes(p.unit) ? p.unit : 4;
  const bar = barTicks(beats, unit), wholes = Math.floor(bar / WHOLE), rest = bar % WHOLE, total = bars * bar / (WHOLE / 16);
  const out = [bars, beats, unit, rest, wholes, total & 255, total >> 8];
  const hits = p.hits.map((h, i) => [h, i]).filter(([h]) => h.tick >= 0 && h.tick < bars * bar).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map(([h]) => h);
  let k = 0;
  const until = (end, from) => { for (; k < hits.length && hits[k].tick < end; k++) { const h = hits[k]; out.push(h.tick - from, h.vel & 127, h.inst, h.tune << 4 | h.pan); } };
  for (let b = 0; b < bars; b++) {
    const at = b * bar;
    for (let w = 0; w < wholes; w++) { until(at + (w + 1) * WHOLE, at + w * WHOLE); out.push(w === wholes - 1 && !rest ? 0xc3 : 0xc1); }
    if (rest) { until(at + bar, at + wholes * WHOLE); out.push(0xc2); }
  }
  out.push(0xc4);
  return u8(out);
}
const patternEnd = (d, i) => { for (i += 7; ;) { const v = d[i]; if (v === undefined) return -1; if (v >= 0xc0) { i++; if (v & 4) return i; } else i += 4; } };

// ------------------------------------------------------------------ songs and chains
// steps (a word), the first step's pattern, the name, FF with an overdub, the tempo (39 off), repeats in the high nibble and
// jumps in the low one; five bytes for each repeat, then each jump (first step, last step: words; times); four bytes a step
// (pattern, or the song of a chain; level and tempo change, bit 7 is minus; 0); D0. With an overdub: D1, its instrument, and
// ten bytes a hit (tick, whole note, bar, step - 1 as a word, FF FF, velocity, tune and pan, D2, the last one D6).
// Checked by playing in the emulator: a repeat of n plays its steps n more times; a jump is taken after its first step has
// played for the nth time; both changes stay for all steps after them; only a chain's tempo does anything (songs carry the
// byte too); an overdub plays its hits once, the first time its step comes.
const signed = (v) => (v & 128 ? -(v & 127) : v & 127);
const coded = (v) => (v < 0 ? 128 | -v : v);
/** -> { name, tempo (0: off), repeats: [{ from, to, times }], jumps: the same, steps: [{ pattern, levelBy, tempoBy }], overdub: null | { inst, hits } } */
export function decodeSong(d) {
  if (!d) return { name: '', tempo: 0, repeats: [], jumps: [], steps: [], overdub: null };
  const s = { name: nameIn(d.slice(3, 3 + NAME)), tempo: d[20] === TEMPO_OFF ? 0 : d[20], steps: [], overdub: null };
  let i = SONG_HEAD;
  const loops = (n) => Array.from({ length: n }, () => { const l = { from: word(d, i), to: word(d, i + 2), times: d[i + 4] }; i += LOOP; return l; });
  s.repeats = loops(d[21] >> 4); s.jumps = loops(d[21] & 15);
  for (; d[i] < 0xd0; i += 4) s.steps.push({ pattern: d[i], levelBy: signed(d[i + 1]), tempoBy: signed(d[i + 2]) });
  if (d[i] === 0xd1) {
    s.overdub = { inst: d[i + 1], hits: [] };
    for (i += 2; i + 9 < d.length; i += 10) s.overdub.hits.push({ tick: d[i], whole: d[i + 1], bar: d[i + 2], step: word(d, i + 3), vel: d[i + 7], tune: d[i + 8] >> 4, pan: d[i + 8] & 15 });
  }
  return s;
}
export function encodeSong(s) {
  const steps = s.steps.slice(0, MAX_STEPS);
  if (!steps.length) return null;
  const inside = (list, first) => (list ?? []).filter((l) => l.from >= 1 && l.to >= 1 && l.from <= steps.length && l.to <= steps.length && (!first || l.from <= l.to)).slice(0, MAX_LOOPS);
  const rep = inside(s.repeats, true), jmp = inside(s.jumps), od = (s.overdub?.hits ?? []).filter((h) => h.step < steps.length)
    .sort((a, b) => a.step - b.step || a.bar - b.bar || a.whole - b.whole || a.tick - b.tick);
  const out = [steps.length & 255, steps.length >> 8, steps[0].pattern, ...nameOut(s.name), od.length ? 0xff : 0, s.tempo ? clamp(s.tempo, 40, 250) : TEMPO_OFF, rep.length << 4 | jmp.length];
  for (const l of [...rep, ...jmp]) out.push(l.from & 255, l.from >> 8, l.to & 255, l.to >> 8, clamp(l.times, 1, 99));
  for (const x of steps) out.push(x.pattern, coded(clamp(x.levelBy, -99, 99)), coded(clamp(x.tempoBy, -50, 50)), 0);
  if (!od.length) return u8([...out, 0xd0]);
  out.push(0xd1, s.overdub.inst);
  od.forEach((h, i) => out.push(h.tick, h.whole, h.bar, h.step & 255, h.step >> 8, 0xff, 0xff, h.vel & 127, h.tune << 4 | h.pan, i === od.length - 1 ? 0xd6 : 0xd2));
  return u8(out);
}
function songEnd(d, i) {
  const loops = (d[i + 21] >> 4) + (d[i + 21] & 15);
  i += SONG_HEAD + LOOP * loops;
  for (; ;) { if (d[i] === undefined) return -1; if (d[i] === 0xd0) return i + 1; if (d[i] === 0xd1) break; i += 4; }
  for (i += 2; ; i += 10) { if (d[i + 9] === undefined) return -1; if (d[i + 9] === 0xd6) return i + 10; }
}
// What the unit's own name page can write: ASCII, and these characters of its display.
const GLYPHS = { '·': 0xa5, 'α': 0xe0, 'β': 0xe2, 'π': 0xf7, '¥': 0x5c, '→': 0x7e, '←': 0x7f }, BY_CODE = new Map(Object.entries(GLYPHS).map(([c, v]) => [v, c]));
export const CHARS = ` ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,"'·:;*+-/αβ?!π#$%&¥<>→←=`;
export const cleanName = (s) => [...String(s ?? '')].map((c) => (CHARS.includes(c) ? c : CHARS.includes(c.toUpperCase()) ? c.toUpperCase() : ' ')).join('').slice(0, NAME).trimEnd();
const nameOut = (s) => [...cleanName(s).padEnd(NAME)].map((c) => GLYPHS[c] ?? c.charCodeAt(0));
const nameIn = (d) => [...d].map((v) => BY_CODE.get(v) ?? String.fromCharCode(v)).join('').trimEnd();

// ------------------------------------------------------------------ the message
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[2] < 16 && raw[4] === 2 && raw[5] === 1 && (raw[3] === 0x10 || raw[3] === 0x21) && raw.at(-1) === END;
export const isDump = (raw) => isOwn(raw) && raw[3] === 0x21;
const AREAS = [['patterns', PATTERNS, 0x10, 0x20], ['songs', SONGS, 0x11, 0x21], ['chains', CHAINS, 0x12, 0x22]];
/** The parsed memory of a dump; throws when it is not a whole one. */
export function parseDump(raw) {
  if (!isDump(raw)) bad('this is not its memory');
  const m = { patterns: [], songs: [], chains: [] };
  let i = 6;
  for (const [what, count, start, end] of AREAS) {
    if (raw[i++] !== start) bad(`the ${what} do not start where they should`);
    for (let n = 0; n < count; n++) {
      if (what !== 'patterns' && raw[i] === (what === 'songs' ? 0x31 : 0x32)) { if (raw[i + 1] !== n) bad(`the ${what} are not in order`); m[what].push(null); i += 2; continue; }
      const from = i;
      while (raw[i] < 16) i += 2;
      // records follow each other without a mark: their own bytes say where each one ends
      const all = u8(Array.from({ length: (i - from) >> 1 }, (_, k) => raw[from + 2 * k] | raw[from + 2 * k + 1] << 4));
      if (all[0] !== n) bad(`the ${what} are not in order`);
      const stop = (what === 'patterns' ? patternEnd : songEnd)(all, 1);
      if (stop < 0) bad(`the ${what} end too early`);
      m[what].push(all.slice(1, stop));
      i = from + 2 * stop;
    }
    if (raw[i++] !== end) bad(`the ${what} do not end where they should`);
  }
  if (raw[i] !== END) bad('more follows after its end');
  return m;
}
/** The message, once it is sure that the unit can take it: one it cannot use erases its memory. */
export function buildDump(m, channel = 0) {
  const free = freeBytes(m);
  if (free < 0) throw new Error(`Too much for the R-100 to receive: ${-free} bytes over. Clear or shorten patterns or songs.`);
  const raw = buildAny(m, channel);
  if (differences(m, parseDump(raw)).length) bad('the message does not say what it should');
  return raw;
}
/** The same whatever its size: the panel can fill the memory a little more than the receiver takes. */
export function buildAny(m, channel = 0) {
  const out = [...HEAD, channel & 15, ...TAIL];
  for (const [what, count, start, end] of AREAS) {
    out.push(start);
    for (let n = 0; n < count; n++) {
      const d = m[what][n];
      if (!d) out.push(what === 'songs' ? 0x31 : 0x32, n); else for (const v of [n, ...d]) out.push(v & 15, v >> 4);
    }
    out.push(end);
  }
  return u8([...out, END]);
}
export const emptyMemory = () => ({ patterns: Array.from({ length: PATTERNS }, initPattern), songs: Array(SONGS).fill(null), chains: Array(CHAINS).fill(null) });
/** The parts of `now` that are all empty but were not in `before`: a send that broke off leaves that. */
export const erased = (now, before) => WHAT.filter((what) => now[what].every((d) => !d || same(d, EMPTY)) && before[what].some((d) => d && !same(d, EMPTY)));
export const usedBytes = (m) => AREAS.reduce((n, [what]) => n + m[what].reduce((k, d) => k + (d ? d.length + 1 : 0), 0), 0);
export const freeBytes = (m) => FREE - usedBytes(m);
const EMPTY = initPattern();
export const isEmptyPattern = (d) => !d || same(d, EMPTY);
export const hasHits = (d) => d.length > 7 && d.slice(7).some((v) => v < 0xc0);

// ------------------------------------------------------------------ the live message: a sound setting, a MIDI note
export const LIVE = { level: 0, sens: 0x20, tune: 0x40, pan: 0x60 };
export const setMessage = (channel, key, inst, value) => u8([0xf0, 0x40, channel & 15, 0x10, 2, 1, 0, LIVE[key] | inst, value, END]);
export const noteMessage = (channel, note, inst) => u8([0xf0, 0x40, channel & 15, 0x10, 2, 1, 1, note, inst, END]);
/** -> { key, inst, value } | { note, inst } | null */
export function liveOf(raw) {
  if (!isOwn(raw) || raw[3] !== 0x10 || raw.length !== 10) return null;
  if (raw[6] === 1) return { note: raw[7], inst: raw[8] };
  const inst = raw[7] & 31;
  return raw[6] || inst >= INSTRUMENTS ? null : { key: Object.keys(LIVE)[raw[7] >> 5], inst, value: raw[8] };
}

// ------------------------------------------------------------------ the editor's copy, a state per open device
export const WHAT = AREAS.map(([w]) => w);
export const nameOf = (what, i) => (what === 'patterns' ? `PTN ${String(i).padStart(2, '0')}` : what === 'songs' ? `SONG ${String(i).padStart(2, '0')}` : `CHAIN ${i}`);
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), chains: new Map(), place: { patterns: 0, songs: 0 }, waiting: null, tempo: null });
  return states.get(key);
}
export const itemAt = (st, what, i) => (st[what].has(i) ? st[what].get(i) : st.copy ? st.copy[what][i] : what === 'patterns' ? EMPTY : null);
/** Keep an edit; one that is as the copy holds it is no edit. */
export function keep(st, what, i, d) {
  if (same(d, st.copy ? st.copy[what][i] : what === 'patterns' ? EMPTY : null)) st[what].delete(i); else st[what].set(i, d ? u8(d) : null);
}
/** The memory `base` with every change on top. */
export function merged(st, base) {
  const m = { patterns: [...base.patterns], songs: [...base.songs], chains: [...base.chains] };
  for (const what of WHAT) for (const [i, d] of st[what]) m[what][i] = d;
  return m;
}
export const clearEdits = (st) => WHAT.forEach((what) => st[what].clear());
/** After a read: edits that say the same as the unit are done. */
export const settle = (st) => WHAT.forEach((what) => { for (const [i, d] of st[what]) if (same(st.copy[what][i], d)) st[what].delete(i); });
export const differences = (a, b) => WHAT.flatMap((what) => a[what].flatMap((d, i) => (same(d, b[what][i]) ? [] : [nameOf(what, i)])));
