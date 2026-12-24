// Kawai R-100: its instruments and its patterns, songs and chains in the shared groove model (def.groove). Texts as on its
// display and in its owner's manual; docs/devices/kawai-r100.md.
import * as M from './kawai-r100-memory.js';
import { noteName } from '../../core/music.js';

const { clamp } = M;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** [the display's name, the manual's, the note it sends (MIDI OUT KEY.NO after a reset)], pads 1-8 of banks 1, 2 and 3. */
export const INST = [
  ['BD1', 'Bass Drum 1', 38], ['SD1', 'Snare Drum 1', 40], ['TOMH', 'Tom High', 45], ['TOMM', 'Tom Mid', 48], ['TOML', 'Tom Low', 52], ['HHCL', 'Hi-Hat Closed', 44], ['RID1', 'Ride 1', 54], ['CRS1', 'Crash 1', 49],
  ['BD2', 'Bass Drum 2', 36], ['SD2', 'Snare Drum 2', 41], ['COWB', 'Cowbell', 65], ['CLAP', 'Claps', 42], ['SHAK', 'Shaker', 60], ['HHOP', 'Hi-Hat Open', 46], ['RID2', 'Ride 2', 56], ['CRS2', 'Crash 2', 51],
  ['BD3', 'Bass Drum 3', 37], ['SD3', 'Snare Drum 3', 39], ['AGOG', 'Agogo', 63], ['CONG', 'Conga', 55], ['TAMB', 'Tambourine', 74], ['TMBL', 'Timbale', 68], ['CLVS', 'Claves', 84], ['CHNA', 'China', 58],
];
export const instName = (i) => (INST[i] ? `${INST[i][0]} ${INST[i][1]}` : 'none');

// ------------------------------------------------------------------ the Sounds and MIDI IN keys pages
export const FIELDS = [['level', 'LEVEL', 0, 15, 'Its volume, 0-15'], ['sens', 'SENS', 0, 15, 'How much the force of a hit changes its volume, 0-15'], ['tune', 'TUNE', 0, 15, 'Its pitch in semitones; 8 is as recorded'], ['pan', 'PAN', 1, 15, 'Its place in the stereo outputs, 1-15; 8 is the middle']];
export const NO_INST = 24;
/** 24 instruments of four bytes. The unit never says how they stand: these are the values after a reset. */
export function initSounds() {
  const d = new Uint8Array(M.INSTRUMENTS * 4), pan = [8, 8, 14, 9, 1, 15, 1, 15, 8, 8, 12, 1, 3, 14, 1, 15, 8, 8, 14, 1, 11, 13, 15, 14], loud = [1, 9, 17, 19, 21];
  for (let i = 0; i < M.INSTRUMENTS; i++) d.set([[5, 13].includes(i) ? 8 : loud.includes(i) ? 15 : 12, 8, 8, pan[i]], 4 * i);
  return d;
}
// keys 21-91 after a reset, an instrument each, A = 0
const KEYS = 'IHIIQAQAARBJBJBIQARBJLCFCNDDHEPETGTOTXMMSMSKKVLVLVLUHUHWWWWWWWWWWWWWWWW';
export const initKeys = () => Uint8Array.from({ length: 128 }, (_, n) => (n >= 21 && n <= 91 ? KEYS.charCodeAt(n - 21) - 65 : NO_INST));
export const keyLabel = (n) => `${n} ${noteName(n)}`;
/** The note that plays instrument i now: its own if the map still says so, else the first key it has. */
export const noteFor = (keys, i) => (keys[INST[i][2]] === i ? INST[i][2] : keys.indexOf(i));

// ------------------------------------------------------------------ patterns
export const NOTE = INST.map((x) => x[2]);
const BY_NOTE = new Map(NOTE.map((n, i) => [n, i]));
export const KIT = { key: 'R', label: '24 instruments', map: INST.map(([s, name], i) => ({ note: NOTE[i], sound: name, pad: s, label: `${s} ${name}` })) };
const GATE = 6;
const part = (key, label) => ({ key, label, kind: 'drum', channel: 0, kit: 'R', mute: false });
/** Which instrument an event of the drum grid means, by its row, or by the note a MIDI file or a pad sent. */
const instOf = (e, keys) => BY_NOTE.get(e.note) ?? (keys?.[e.note] < NO_INST ? keys[e.note] : -1);
const spread = (sounds, i) => ({ tune: sounds[4 * i + 2], pan: Math.max(1, sounds[4 * i + 3]) });

export function patternModel(d, tempo = 120) {
  const p = M.decodePattern(d);
  return { name: '', ppq: M.TICKS, length: p.bars * M.barTicks(p.beats, p.unit), timeSig: [p.beats, p.unit], tempo, swing: 0.5, parts: [part('R', 'Drums')],
    events: p.hits.map((h) => ({ part: 'R', tick: h.tick, note: NOTE[h.inst] ?? 0, vel: h.vel, gate: GATE, tune: h.tune, pan: h.pan })) };
}
/** -> { data, foreign } */
export function patternBytes(p, sounds, keys) {
  const [beats, unit] = p.timeSig, bar = M.barTicks(beats, unit), hits = [];
  let foreign = 0;
  for (const e of p.events) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const inst = instOf(e, keys);
    if (inst < 0) { foreign++; continue; }
    const own = spread(sounds, inst);
    hits.push({ tick: Math.round(e.tick), vel: clamp(e.vel ?? 100, 0, 127), inst, tune: clamp(e.tune ?? own.tune, 0, 15), pan: clamp(e.pan ?? own.pan, 0, 15) });
  }
  return { data: M.encodePattern({ bars: Math.max(1, Math.round(p.length / bar)), beats, unit, hits }), foreign };
}
export const lengthsOf = () => upTo(99).map((i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]);
export const metre = (d) => `${d[1]}/${d[2]}`;
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const patternWord = (d) => (M.isEmptyPattern(d) ? 'empty' : `${many(d[0], 'bar')} ${metre(d)}, ${many(M.decodePattern(d).hits.length, 'hit')}`);

// ------------------------------------------------------------------ songs and chains
export const songWord = (d) => (d ? M.decodeSong(d).name || many(M.word(d, 0), 'step') : 'empty');
export const placeOf = (i) => (i < M.SONGS ? ['songs', i] : ['chains', i - M.SONGS]);
export const songModel = (d) => ({ ...M.decodeSong(d), loop: 0 });
export const songBytes = (s) => M.encodeSong({ ...s, steps: s.steps.map((x) => ({ pattern: x.pattern, levelBy: x.levelBy ?? 0, tempoBy: x.tempoBy ?? 0 })) });
/** The steps in the order they play (0 the first): repeats and jumps followed; at most `max`. */
export function playOrder(s, max = 2000) {
  const out = [], rep = s.repeats.map(() => 0), jmp = s.jumps.map(() => 0);
  for (let i = 0; i < s.steps.length && out.length < max;) {
    out.push(i);
    // each counts how often its step has come, taken or not; a repeat goes before a jump
    s.repeats.forEach((x, k) => { if (x.to === i + 1) rep[k]++; });
    s.jumps.forEach((x, k) => { if (x.from === i + 1) jmp[k]++; });
    const r = s.repeats.findIndex((x, k) => x.to === i + 1 && rep[k] <= x.times);
    if (r >= 0) { i = s.repeats[r].from - 1; continue; }
    const j = s.jumps.findIndex((x, k) => x.from === i + 1 && jmp[k] === x.times);
    if (j >= 0) { i = s.jumps[j].to - 1; continue; }
    i++;
  }
  return out;
}
const flat = (list) => { // patterns one after the other, as one
  let at = 0; const events = [];
  for (const p of list) { for (const e of p.events) events.push({ ...e, tick: e.tick + at }); at += p.length; }
  return { ...list[0], length: at, events };
};
/** A song as one pattern, for the chain that plays it. */
export function songPattern(s, at, tempo) {
  const list = playOrder(s).map((i) => patternModel(at(s.steps[i].pattern), tempo));
  return list.length ? flat(list) : null;
}

// ------------------------------------------------------------------ overdubs: hits of one instrument over a whole song
const segments = (s, at) => { let t = 0; return s.steps.map((x) => { const d = at(x.pattern), bar = M.barTicks(d[1], d[2]), seg = { at: t, bar, bars: d[0] }; t += bar * d[0]; return seg; }); };
/** The song's steps one after the other, each once. Hits past the end of their pattern are kept aside (stray). */
export function overdubModel(d, at, tempo = 120) {
  const s = M.decodeSong(d), segs = segments(s, at), first = s.steps.length ? at(s.steps[0].pattern) : null, end = segs.at(-1), stray = [], events = [];
  for (const h of s.overdub?.hits ?? []) {
    const seg = segs[h.step], t = h.whole * M.WHOLE + h.tick;
    if (!seg || h.bar >= seg.bars || t >= seg.bar) { stray.push(h); continue; }
    events.push({ part: 'O', tick: seg.at + h.bar * seg.bar + t, note: NOTE[s.overdub.inst] ?? 0, vel: h.vel, gate: GATE, tune: h.tune, pan: h.pan });
  }
  return { name: s.name, ppq: M.TICKS, length: end ? end.at + end.bar * end.bars : M.WHOLE, timeSig: first ? [first[1], first[2]] : [4, 4], tempo, swing: 0.5, parts: [part('O', 'Overdub')], events, stray, ofSong: true };
}
/** -> { data, foreign: hits left out because they are of a second instrument } */
export function overdubBytes(p, d, at, sounds, keys) {
  const s = M.decodeSong(d), segs = segments(s, at), hits = [...(p.stray ?? [])];
  let inst = null, foreign = 0;
  for (const e of [...p.events].sort((a, b) => a.tick - b.tick)) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const i = instOf(e, keys), k = segs.findLastIndex((x) => x.at <= e.tick);
    if (i < 0 || k < 0 || (inst !== null && i !== inst)) { foreign++; continue; }
    inst = i;
    const t = Math.round(e.tick) - segs[k].at, bar = Math.floor(t / segs[k].bar), r = t % segs[k].bar, own = spread(sounds, i);
    if (bar >= segs[k].bars) { foreign++; continue; }
    hits.push({ step: k, bar, whole: Math.floor(r / M.WHOLE), tick: r % M.WHOLE, vel: clamp(e.vel ?? 100, 0, 127), tune: clamp(e.tune ?? own.tune, 0, 15), pan: clamp(e.pan ?? own.pan, 0, 15) });
  }
  return { data: M.encodeSong({ ...s, overdub: hits.length ? { inst: inst ?? s.overdub?.inst ?? 0, hits } : null }), foreign };
}
export const wordOf = (what, d) => (what === 'patterns' ? patternWord(d) : songWord(d));
/** The changes not sent, each with its Undo. */
export const pendingItems = (st) => M.WHAT.flatMap((what) => [...st[what]].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({
  key: `${what}:${i}`, label: M.nameOf(what, i), detail: d && !(what === 'patterns' && M.isEmptyPattern(d)) ? wordOf(what, d) : 'cleared', undo: () => st[what].delete(i),
})));
