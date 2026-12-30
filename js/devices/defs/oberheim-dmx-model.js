// Oberheim DMX and DX: their drums, and their sequences and songs in the shared groove model (def.groove). Names as in the
// owner's manuals; the notes are the ones the units have by default (their OS). docs/devices/oberheim-dmx.md.
import * as M from './oberheim-dmx-memory.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
// voice (the bit pair in an event): [key, [top button, middle, bottom]: [name on the pads, sound, the default note]]
const BASS = ['BASS', ['Bass Drum soft', 55], ['Bass Drum medium', 53], ['Bass Drum loud', 36]];
const SNARE = ['SNARE', ['Snare soft', 59], ['Snare medium', 57], ['Snare loud', 38]];
const HAT = ['HI-HAT', ['Closed Hi-Hat', 42], ['Hi-Hat accent', 44], ['Open Hi-Hat', 46]];
const CYMBAL = ['CYMBAL', ['Ride soft', 52], ['Ride loud', 51], ['Crash', 49]];
const DMX = [BASS, SNARE, HAT, ['TOM 1', ['High Tom 1', 48], ['Mid Tom 1', 45], ['Low Tom 1', 41]],
  ['TOM 2', ['High Tom 2', 50], ['Mid Tom 2', 47], ['Low Tom 2', 43]], CYMBAL,
  ['PERC 1', ['Tambourine soft', 62], ['Tambourine loud', 60], ['Rimshot', 54]], ['PERC 2', ['Shaker soft', 58], ['Shaker loud', 56], ['Claps', 37]]];
const STRETCH = (n, notes) => [`STRETCH ${n}`, ...['top button', 'middle button', 'bottom button'].map((b, i) => [`Stretch ${n} ${b}`, notes[i]])];
const DX = [BASS, SNARE, HAT, ['TOMS', ['High Tom', 48], ['Mid Tom', 45], ['Low Tom', 41]], STRETCH(1, [50, 47, 43]), CYMBAL,
  STRETCH(2, [62, 60, 54]), ['PERC', ['Shaker soft', 58], ['Shaker loud', 56], ['Claps', 37]]];
/** Every sound: { voice, level (1 top, 2 middle, 3 bottom button), label, group, note, plays (a note reaches it by default) } */
const soundsOf = (voices, silent) => voices.flatMap(([group, ...three], voice) => three.map(([label, note], k) => ({ voice, level: k + 1, label, group, note, plays: !silent.includes(voice) })));
export const SOUNDS = { 'oberheim-dmx': soundsOf(DMX, []), 'oberheim-dx': soundsOf(DX, [4, 6]) };
const kitOrder = [2, 1, 0]; // the bottom button first: the one with priority
/** The grid shows the buttons as they stand on the unit: a drum's three together, the top one first. */
export const kitOf = (m) => ({ key: 'D', label: 'The drum buttons', keepOrder: SOUNDS[m.id].map((s) => s.note), map: upTo(8).filter((v) => m.id === 'oberheim-dmx' || (v !== 4 && v !== 6)).concat(m.id === 'oberheim-dx' ? [4, 6] : [])
  .flatMap((v) => kitOrder.map((k) => SOUNDS[m.id][3 * v + k])).map((s) => ({ note: s.note, sound: s.label, pad: s.group, label: s.label })) });
export const soundAt = (m, note) => SOUNDS[m.id].find((s) => s.note === note) ?? null;

const PART = { key: 'D', label: 'Drums', kind: 'drum', channel: 0, kit: 'D', mute: false }, GATE = 6, VEL = 100;
export function seqModel(m, d) {
  const s = M.decodeSeq(d);
  return { name: '', ppq: M.TICKS, length: s.length, timeSig: [s.beats, M.WHOLE / s.unit], tempo: M.bpmOf(s.period), period: s.period, swing: 0.5, parts: [{ ...PART }],
    events: s.hits.map((h) => ({ part: 'D', tick: h.tick, note: SOUNDS[m.id][3 * h.voice + h.level - 1].note, vel: VEL, gate: GATE })) };
}
/** -> { data, foreign: hits no button plays, double: hits left out because another button of the drum plays then } */
export function seqBytes(m, p) {
  const hits = new Map(); let foreign = 0, double = 0;
  for (const e of p.events) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const s = soundAt(m, e.note), key = s && `${Math.round(e.tick)}:${s.voice}`;
    if (!s) { foreign++; continue; }
    if (hits.has(key) && hits.get(key).level !== s.level) double++;
    if (!(hits.get(key)?.level > s.level)) hits.set(key, { tick: Math.round(e.tick), voice: s.voice, level: s.level });
  }
  return { data: M.encodeSeq({ length: p.length, period: p.period && M.bpmOf(p.period) === Math.round(p.tempo) ? p.period : M.periodOf(p.tempo), unit: M.WHOLE / p.timeSig[1], beats: p.timeSig[0], hits: [...hits.values()] }), foreign, double };
}
export const SIGNS = M.UNITS.map((u) => [u, String(M.WHOLE / u)]).reverse();
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const barsOf = (s) => { const n = s.length / M.barTicks(s); return Number.isInteger(n) ? many(n, 'bar') : `${(s.length / M.TICKS).toFixed(2).replace(/\.?0+$/, '')} quarters`; };
export function wordOf(what, d) {
  if (!d) return 'empty';
  if (what === 'songs') { const s = M.decodeSong(d); return many(s.steps.length, 'part'); }
  const s = M.decodeSeq(d);
  return `${barsOf(s)} ${s.beats}/${M.WHOLE / s.unit}, ${M.bpmOf(s.period)} BPM${s.hits.length ? '' : ', no drums'}`;
}
export const songModel = (d) => { const s = M.decodeSong(d); return { name: '', tempo: s.tempo, loop: 0, steps: s.steps.map((pattern) => ({ pattern })) }; };
export const songBytes = (s, old) => M.encodeSong({ tempo: s.tempo ?? M.decodeSong(old).tempo, steps: s.steps.map((x) => x.pattern) });
/** The changes not sent, each with its Undo. */
export const pendingItems = (st) => M.WHAT.flatMap((what) => [...st[what]].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({
  key: `${what}:${i}`, label: M.nameOf(what, i), detail: d ? wordOf(what, d) : 'cleared', undo: () => st[what].delete(i),
})));
