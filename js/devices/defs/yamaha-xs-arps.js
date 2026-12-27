// Yamaha MOX and the units after it: the 256 user arpeggios of a card file. Layout from files the MOX's operating system 1.02 saved after its own job
// "Put Track To Arp" (docs/devices/yamaha-mox6.md). The functions are those of yamaha-motif-arps.js. No DOM.
//
// data: an address and 256; 256 x (number, number, main category << 8 | sub category; FFFF none); 76800 bytes (MOXF: 1 MB) for the arpeggios, one after the other,
// FF where nothing is; 256 x (offset there, length). An arpeggio is a row of chunks (4 letters, length, bytes): PHhd (1, number of tracks, clocks of a
// quarter note, name), an ATrk for each track, ARPa (name, length, time signature). A track names its fixed notes in a list; its events are those of a
// MIDI file, but a note is an index with its length: 91 index velocity 00 length.
//
// arpeggio: as in yamaha-motif-arps.js; category -1 or main << 8 | sub. The notes of a normal track are the keys held, 0 the lowest one.

import { damaged, meterOf, meterByte, meterTicks, PPQ } from './yamaha-motif-files.js';
import { change, retype, takeTrack, TYPES } from './yamaha-motif-arps.js';

const ARPS = 256, ARP_TRACKS = 4, LIST = 16, NAME = 20, MOST_MEASURES = 256;
const TABLE = 8, POOL = 0x608, REST = POOL + ARPS * 8;
export const ARPEGGIOS = REST + 76800;
const MAIN = ['Piano / keyboard', 'Organ', 'Guitar / plucked', 'Guitar for Mega Voice', 'Bass', 'Bass for Mega Voice', 'Strings', 'Brass', 'Reed / pipe', 'Lead', 'Pad / musical effect', 'Chromatic percussion', 'Drum / percussion', 'Sequence', 'Chord', 'Hybrid', 'Control'];
const SUB = ['rock', 'R&B', 'electronic', 'jazz', 'world', 'general', 'combination', 'zone velocity', 'zone velocity for pads', 'filter', 'expression', 'pan', 'modulation', 'pitch bend', 'assign 1 / 2'];
const DRUMS = 12, subsOf = (main) => (main === 15 ? [6, 7, 8] : main === 16 ? [9, 10, 11, 12, 13, 14, 5] : [0, 1, 2, 3, 4, 5]);
const CATEGORIES = [[-1, 'None'], ...MAIN.flatMap((m, i) => subsOf(i).map((s) => [i << 8 | s, `${m}: ${SUB[s]}`]))];

const w16 = (b, o) => (b[o] << 8) | b[o + 1], w32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const be = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** (n - 1 - i)) & 255), ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
const nameBytes = (a) => ascii(a.name.padEnd(NAME).slice(0, NAME)), textOf = (b) => String.fromCharCode(...b).replace(/\0/g, ' ').trimEnd();
const label = (a) => `${String(a.no + 1).padStart(3, '0')} ${a.name || '(no name)'}`;
const newArp = (no) => ({ no, name: `User${String(no + 1).padStart(3, '0')}`, category: -1, meter: 0x1c, measures: 1, root: 60, tracks: Array(ARP_TRACKS).fill(null), raw: null });

// ---- The events of a track ---------------------------------------------------------------------------------------------
const varlen = (v) => { const out = [v & 127]; while ((v >>>= 7)) out.unshift(v & 127 | 128); return out; };
const DATA = [2, 2, 2, 2, 1, 1, 2]; // bytes behind 8n-En
/** A registered or other parameter: its number (low, high), its value (low, high; FF without). flags of the event: which of the two it has. */
const LOW = 0x40, HIGH = 0x20, PARAMETERS = { 0xb1: 'nrpn', 0xb2: 'rpn' };
function readEvents(b, at, list) {
  const events = [], num = () => { let v = 0, c; do { c = b[at++]; if (c === undefined) throw damaged(); v = (v << 7) | (c & 127); } while (c > 127); return v; };
  for (let tick = 0; ;) {
    tick += num();
    const c = b[at++], n = PARAMETERS[c] ? 4 : DATA[(c >> 4) - 8], [x, y] = [b[at], b[at + 1]];
    if (c === 0xff && x === 0x2f) return { events, length: tick };
    if (n === undefined || at + n > b.length) throw damaged();
    at += n;
    const kind = c >> 4;
    if (PARAMETERS[c]) { const [, , l, m] = b.subarray(at - 4, at); events.push({ tick, param: PARAMETERS[c], flags: (c === 0xb2 ? 0 : 1) | (l > 127 ? 0 : LOW) | (m > 127 ? 0 : HIGH), lsb: x, msb: y, dataLsb: l & 127, dataMsb: m & 127 }); } else if (kind === 9) { at++; const gate = num(); events.push({ tick, note: list ? list[x] ?? x : x, vel: y, gate }); }
    else if (kind === 10) events.push({ tick, polyTouch: x, value: y });
    else if (kind === 11) events.push({ tick, ctl: x, value: y });
    else if (kind === 12) events.push({ tick, program: x, flag: 0, bank: [0, 0] });
    else if (kind === 13) events.push({ tick, touch: x });
    else if (kind === 14) events.push({ tick, bend: ((y << 7) | x) - 8192 });
  }
}
/** The bytes of an event; an arpeggio has no place for system exclusive messages. */
function eventBytes(e, place) {
  if (e.note !== undefined) return [[0x91, place(e.note), e.vel, 0, ...varlen(Math.max(1, e.gate))]];
  if (e.ctl !== undefined) return [[0xb0, e.ctl, e.value]];
  if (e.bend !== undefined) return [[0xe0, (e.bend + 8192) & 127, (e.bend + 8192) >> 7]];
  if (e.touch !== undefined) return [[0xd0, e.touch]];
  if (e.polyTouch !== undefined) return [[0xa0, e.polyTouch, e.value]];
  if (e.program !== undefined) return [[0xc0, e.program]];
  if (e.param) return [[e.param === 'rpn' ? 0xb2 : 0xb1, e.lsb, e.msb, e.flags & LOW ? e.dataLsb : 255, e.flags & HIGH ? e.dataMsb : 255]];
  return [];
}
function writeEvents(events, length, place) {
  const out = [];
  let tick = 0;
  for (const e of events) for (const b of eventBytes(e, place)) { out.push(...varlen(e.tick - tick), ...b); tick = e.tick; }
  out.push(...varlen(length - tick), 0xff, 0x2f, 0);
  return out;
}

// ---- An arpeggio -------------------------------------------------------------------------------------------------------
const isNormal = (t) => !t || t.type === 'normal', notesOf = (t) => (t?.events ?? []).filter((e) => e.note !== undefined).map((e) => e.note);
/** The fixed notes of all tracks in the order they first play, and how many keys the normal ones use. */
const noteList = (a) => ({ list: [...new Set(a.tracks.filter((t) => !isNormal(t)).flatMap(notesOf))], held: Math.max(0, ...a.tracks.filter(isNormal).flatMap(notesOf).map((n) => n + 1)) });
const placesOf = (a) => { const { list, held } = noteList(a); return Math.max(list.length, held); };
const chunk = (id, bytes) => [...ascii(id), ...be(bytes.length, 4), ...bytes];
const TRACK_HEAD = Uint8Array.from([0, 0, 0, 0, 0, 0, 1, 0x80, 1, 0xff, ...Array(18).fill(0)]), ORIGINAL = 3;

function readArp(b, no, category) {
  const a = { ...newArp(no), category: category === 0xffff ? -1 : category, name: '', tracks: [], raw: b };
  let ticks = 0;
  for (let p = 0; p + 8 <= b.length;) {
    const id = String.fromCharCode(...b.subarray(p, p + 4)), n = w32(b, p + 4), d = b.subarray(p + 8, p + 8 + n);
    if (d.length < n) throw damaged();
    p += 8 + n;
    if (id === 'PHhd') { if (w16(d, 4) !== PPQ) throw damaged(); a.name = textOf(d.subarray(6, 6 + NAME)); } else if (id === 'ATrk') {
      const type = !d[5] ? 'normal' : d[21] === ORIGINAL ? 'chord' : 'fixed', list = Array.from({ length: d[29] }, (_, i) => d[30 + i * 2]);
      a.root = d[28];
      a.tracks.push({ type, ...readEvents(d, 31 + d[29] * 2, d[5] ? list : null), head: d.slice(0, 28) });
    } else if (id === 'ARPa') { const t = d.subarray(4 + NAME); a.name ||= textOf(d.subarray(4, 4 + NAME)); ticks = w32(t, 12); a.meter = meterByte({ num: t[18], den: 1 << t[19] }); } else throw damaged();
  }
  a.measures = Math.max(1, Math.ceil(ticks / meterTicks(a.meter)));
  while (a.tracks.length < ARP_TRACKS) a.tracks.push(null);
  return a;
}
function bytesOf(a, unit) {
  if (a.raw) return a.raw;
  const { list } = noteList(a), need = placesOf(a), length = a.measures * meterTicks(a.meter), { num, den } = meterOf(a.meter);
  if (need > LIST) throw new Error(`Arpeggio ${label(a)} uses ${need} different notes or keys. The ${unit} takes ${LIST}.`);
  const tracks = a.tracks.filter((t) => t?.events.length).map((t) => {
    const h = Uint8Array.from(t.head ?? TRACK_HEAD), normal = isNormal(t);
    h[5] = Number(!normal); if ((h[21] === ORIGINAL) !== (t.type === 'chord')) h[21] = t.type === 'chord' ? ORIGINAL : 0;
    const names = normal ? [] : list.flatMap((n) => [n, Number(t.type === 'chord')]);
    return chunk('ATrk', [...h, a.root, names.length / 2, ...names, 0, ...writeEvents(t.events.filter((e) => e.tick < length), length, normal ? (n) => n : (n) => list.indexOf(n))]);
  });
  return Uint8Array.from([...chunk('PHhd', [0, 1, ...be(tracks.length, 2), ...be(PPQ, 2), ...nameBytes(a)]), ...tracks.flat(),
    ...chunk('ARPa', [0, 0, 0, 0x14, ...nameBytes(a), 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0xe0, 1, ...be(length, 4), 1, 0xe0, num, Math.log2(den), 0, 0, 255, 255, 255, 0, 0])]);
}

/** The arpeggios of a unit, for yamaha-motif-card.js. arpMemory: where they lie in the unit's memory, arpeggios: the bytes of the record. */
export function xsArps({ name, arpMemory, arpeggios: SIZE = ARPEGGIOS }) {
  const POOL_SIZE = SIZE - REST, PLACES = POOL + POOL_SIZE;
  function readArps(d) {
    if (d.length !== SIZE) throw damaged();
    const out = [];
    for (let no = 0; no < ARPS; no++) {
      const p = PLACES + no * 8, at = w32(d, p), n = w32(d, p + 4);
      if (!n) continue;
      if (at + n > POOL_SIZE) throw damaged();
      out.push(readArp(d.slice(POOL + at, POOL + at + n), no, w16(d, TABLE + no * 6 + 4)));
    }
    return out;
  }
  function writeArps(arps) {
    const d = new Uint8Array(SIZE), sorted = [...arps].sort((x, y) => x.no - y.no);
    let used = 0;
    d.set([...be(arpMemory, 4), ...be(ARPS, 4)]); d.fill(255, POOL, PLACES);
    for (let no = 0; no < ARPS; no++) d.set([...be(no, 2), ...be(no, 2), 255, 255], TABLE + no * 6);
    for (const a of sorted) {
      const b = bytesOf(a, name);
      if (used + b.length > POOL_SIZE) throw new Error(`The arpeggios need more memory than the ${name} has for them.`);
      d.set(b, POOL + used); d.set([...be(used, 4), ...be(b.length, 4)], PLACES + a.no * 8); used += b.length;
      if (a.category >= 0) d.set(be(a.category, 2), TABLE + a.no * 6 + 4);
    }
    return d;
  }
  const memoryUsed = (arps) => { try { return Math.ceil((100 * arps.reduce((n, a) => n + bytesOf(a, name).length, 0)) / POOL_SIZE); } catch { return null; } };
  return { ARPS, ARP_TRACKS, LIST, NAME, MOST_MEASURES, CATEGORIES, TYPES, isDrums: (category) => category >> 8 === DRUMS, placesOf, label, newArp, change, retype, takeTrack, readArps, writeArps, memoryUsed };
}
