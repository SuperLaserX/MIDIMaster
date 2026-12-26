// Roland TD-9: a recording of its Quick Rec (SEQDnnn.TD9 on the USB memory) and the groove model.
//
//   0     the head all its files have: 'Roland TD-9 ', name (8), 4 bytes that are zero
//   24    u16 how many takes, then two takes of 20 bytes: u32 first event and u32 its end mark (places among the events), u16 tempo, beats, beat unit as a power of two,
//         u32 how far into a song it starts, 1 = with a song, 3 bytes. The unit plays the last take, and the editor keeps that one
//   66    256000 bytes for events of 8 bytes: i32 tick (480 a quarter note), what it is, 3 bytes
//           0 a hit [0, trigger, force], 1 a note of the percussion set [note, force, 0], 2 the hi-hat pedal moves [0, value, 0], 3 a cymbal is choked, 4 the hi-hat closes by foot [0, force, 0]
//           16 [1] the start, [0, u16] a new measure, [2] the end. 32 [1] a song starts, [2] it stops
//   then 72 bytes that are zero, and the sum of the bytes from 24 on
// From the unit's own recorder, player and file functions (tools/roland/td/td9.mjs); docs/devices/roland-td9.md.
export const PPQ = 480, FILE = 256142, EVENT = 8, NAME = 8, TAKE = 20, HEAD = NAME + TAKE, AREA = 0x3e800, ROOM = 0x3e6c0 / EVENT; // the recorder itself stops here
const AT_TAKES = 24, AT_EVENTS = 66;
/** What a recording plays: [name, trigger, the note it stands for here and in a MIDI file, place in a kit]. */
export const HITS = [['KICK', 18, 36, 0], ['SNARE head', 0, 38, 1], ['SNARE rim', 1, 40, 2], ['X stick', 23, 37, 1], ['TOM 1 head', 2, 48, 3], ['TOM 1 rim', 3, 50, 4], ['TOM 2 head', 4, 45, 5], ['TOM 2 rim', 5, 47, 6], ['TOM 3 head', 6, 43, 7], ['TOM 3 rim', 7, 58, 8],
  ['HI-HAT bow', 8, 46, 9], ['HI-HAT edge', 9, 26, 10], ['HI-HAT closed bow', 20, 42, 9], ['HI-HAT closed edge', 21, 22, 10], ['HI-HAT foot', 22, 44, 9], ['CRASH 1 bow', 10, 49, 11], ['CRASH 1 edge', 11, 55, 12], ['CRASH 2 bow', 12, 57, 13], ['CRASH 2 edge', 13, 52, 14],
  ['RIDE bow', 14, 51, 15], ['RIDE edge', 15, 59, 16], ['RIDE bell', 19, 53, 17], ['AUX head', 16, 27, 18], ['AUX rim', 17, 28, 19]];
const BY_TRIGGER = new Map(HITS.map((h) => [h[1], h])), BY_NOTE = new Map(HITS.map((h) => [h[2], h])), FOOT = 44;
export const PARTS = (kit = 'pads', perc = 'perc') => [{ key: 'pads', label: 'Pads', kind: 'drum', channel: 9, kit }, { key: 'perc', label: 'Percussion', kind: 'drum', channel: 10, kit: perc }];
/** A hit has no length on the unit: one of the editor's own, so that it can be seen. */
export const GATE = 60;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v))), i32 = (d, o) => (d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3], put32 = (d, o, v) => { d[o] = v >> 24; d[o + 1] = v >> 16; d[o + 2] = v >> 8; d[o + 3] = v; };
export const barOf = (beats, unit) => (4 * PPQ * (beats || 4)) / unit;
/** The settings of a recording: its name and its take. */
export const sigOf = (head) => [head[NAME + 10] || 4, 2 ** Math.min(4, head[NAME + 11] || 2)];
export function makeRec(name = 'NEW') { const h = new Uint8Array(HEAD); for (let i = 0; i < NAME; i++) h[i] = i < name.length ? name.charCodeAt(i) & 127 : 32; h[NAME + 9] = 120; h[NAME + 10] = 4; h[NAME + 11] = 2; return h; }

export function parse(b) {
  const take = AT_TAKES + 2 + TAKE * Math.max(0, Math.min(2, (b[AT_TAKES] << 8) | b[AT_TAKES + 1]) - 1), head = new Uint8Array(HEAD); head.set(b.subarray(12, 12 + NAME)); head.set(b.subarray(take, take + TAKE), NAME);
  head.fill(0, NAME, NAME + 8); // the places are made new with every file
  const from = i32(b, take), end = i32(b, take + 4); if (from < 0 || end < from || end + EVENT > AREA || from % EVENT || end % EVENT) return { head: makeRec(String.fromCharCode(...b.subarray(12, 12 + NAME))), file: new Uint8Array(0) };
  return { head, file: from === end ? new Uint8Array(0) : b.slice(AT_EVENTS + from, AT_EVENTS + end + EVENT) };
}
/** Puts a recording into the bytes of a file, all but its first 12 and the sum. */
export function fill(b, { head, file }) {
  b.set(head.subarray(0, NAME), 12); b.set(head.subarray(NAME), AT_TAKES + 2); put32(b, AT_TAKES + 2, 0); put32(b, AT_TAKES + 6, Math.max(0, file.length - EVENT)); if (!file.length) return b;
  b[AT_TAKES + 1] = 1; b.set(file, AT_EVENTS); return b;
}
/** A recording made along a song starts inside a measure: that much stands before its first event here. */
const leadOf = (head) => { const bar = barOf(...sigOf(head)), at = i32(head, NAME + 12); return at > 0 ? at % bar : 0; };

export function toModel(name, head, file, kits = []) {
  const events = [], sig = sigOf(head), bar = barOf(...sig), lead = leadOf(head); let end = 0;
  for (let o = 0; o + EVENT <= file.length; o += EVENT) {
    const tick = i32(file, o) + lead, [what, a, b, c] = file.subarray(o + 4, o + EVENT), hit = what === 0 && BY_TRIGGER.get(b);
    if (hit && c) events.push({ part: 'pads', tick, note: hit[2], vel: Math.min(127, c), gate: GATE, ...(b === 22 ? { own: 0 } : {}) });
    else if (what === 4 && b) events.push({ part: 'pads', tick, note: FOOT, vel: Math.min(127, b), gate: GATE });
    else if (what === 1 && b && a < 128) events.push({ part: 'perc', tick, note: a, vel: Math.min(127, b), gate: GATE });
    else if (what === 2) events.push({ part: 'pads', tick, ctl: 'pedal', value: b & 127 });
    else if (what === 3) events.push({ part: a ? 'perc' : 'pads', tick, ctl: 'choke', value: c, raw: [3, a, b] });
    else if (what === 16 && a === 2) end = tick;
    else if (what !== 16 || a > 2) events.push({ part: 'pads', tick, ctl: what === 32 ? 'song' : 'other', value: c, raw: [what, a, b] });
  }
  return { name, ppq: PPQ, length: Math.max(1, Math.ceil(end / bar)) * bar, end, timeSig: sig, tempo: (head[NAME + 8] << 8) | head[NAME + 9], parts: PARTS(...kits), events };
}
/** The events of the model as the unit has them: { file, lead: false when the first measure now has events before the start of the recording }. */
export function toFile(p, head) {
  const bar = barOf(...p.timeSig), list = p.events.map((e, i) => [e, i]).filter(([e]) => e.tick >= 0 && (e.tick < p.length || (e.raw && e.tick === p.length))).sort((x, y) => x[0].tick - y[0].tick || x[1] - y[1]).map(([e]) => e);
  if (!p.events.length) return { file: new Uint8Array(0), lead: 0 };
  let lead = leadOf(head); if (lead && list.some((e) => e.tick < lead)) lead = 0;
  const last = list.at(-1)?.tick ?? 0, same = p.end > p.length - bar && p.end <= p.length && last <= p.end, end = same ? p.end : p.length, out = [];
  const event = (tick, ...body) => { const v = tick - lead; out.push((v >> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255, body[0], body[1] ?? 0, body[2] ?? 0, body[3] ?? 0); };
  let measure = 0, next = lead ? bar : 0; const marks = (to) => { while (next <= to && next < end) { event(next, 16, 0, (measure >> 8) & 255, measure & 255); measure++; next += bar; } };
  event(lead, 16, 1);
  for (const e of list) {
    marks(e.tick); const vel = clamp(e.vel ?? 100, 1, 127), hit = e.part === 'pads' && BY_NOTE.get(e.note);
    if (e.raw) event(e.tick, ...e.raw, clamp(e.value, 0, 255)); else if (e.ctl === 'pedal') event(e.tick, 2, 0, clamp(e.value, 0, 127)); else if (e.note === undefined) continue;
    else if (hit && hit[1] === 22 && e.own !== 0) event(e.tick, 4, 0, vel); else if (hit) event(e.tick, 0, 0, hit[1], vel); else event(e.tick, 1, e.note & 127, vel); // a note no pad stands for is one of the percussion set
  }
  marks(end); event(end, 16, 2);
  if (out.length / EVENT > ROOM) throw new Error(`The TD-9 has room for ${ROOM} events in a recording; this one has ${out.length / EVENT}.`);
  return { file: Uint8Array.from(out), lead };
}
/** The settings of a recording with what the model holds of them. */
export function toHead(head, p, lead = leadOf(head)) {
  const d = Uint8Array.from(head), tempo = clamp(p.tempo, 20, 300); d[NAME + 8] = tempo >> 8; d[NAME + 9] = tempo & 255;
  if (sigOf(head).join() !== p.timeSig.join()) { d[NAME + 10] = clamp(p.timeSig[0], 1, 15); d[NAME + 11] = clamp(Math.log2(p.timeSig[1]), 1, 4); }
  if (!lead && leadOf(head)) put32(d, NAME + 12, 0); return d;
}
/** Settings and events of a model for a recording. */
export function toRec(head, p) { const { file, lead } = toFile(p, head); return { head: toHead(head, p, lead), file }; }
/** A recording whose settings changed (beats): its measures counted again. */
export const fit = (head, file) => (file.length ? toRec(head, toModel('', head, file)) : { head, file });
