// Yamaha QY700: songs and phrases as Standard MIDI Files. Writing follows the unit's own MIDI file save (format 1: a first
// track with tempo, meters and chords, then a track per sequence track on channel 1-16 by its number); reading follows its
// load (format 0: a track per channel; format 1: file track n to song track n, a first track without channel messages
// holds tempo and meters). Both were compared with the v1.10 operating system's routines run in the project's interpreter
// (tests/yamaha-qy700-emu.test.js). What the unit drops (chord pushes, a chord between two beats) is kept where its own
// tracks can hold it; what cannot be kept is in the report.

import * as F from './yamaha-qy700-files.js';
import { PPQ } from './yamaha-qy700-files.js';

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const u16 = (b, i) => (b[i] << 8) | b[i + 1];
const u32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const vlq = (v) => { const out = [v & 0x7f]; while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80); return out; };
const clean = (s) => s.replace(/[^\x20-\x7e]/g, ' ').trimEnd();

// ---- Chords in MIDI files (Yamaha's XF meta events, as the unit writes and reads them) ----------------------------
const XF_ROOT = [0x31, 0x41, 0x32, 0x23, 0x33, 0x34, 0x44, 0x35, 0x26, 0x36, 0x27, 0x37];
const XF_TYPE = [0x02, 0x00, 0x01, 0x0e, 0x05, 0x04, 0x08, 0x09, 0x0a, 0x0b, 0x0f, 0x0d, 0x0c, 0x13, 0x1d, 0x19, 0x16, 0x1b, 0x17, 0x1a, 0x18, 0x14, 0x20, 0x12, 0x07, 0x06, 0x15, 0x22];
// XF type 0-34 -> the unit's type, as its loader turns them (some XF types are not among the unit's 28)
const FROM_XF = [1, 2, 0, 0, 5, 4, 25, 24, 6, 7, 8, 9, 12, 11, 3, 10, 10, 23, 23, 13, 21, 26, 16, 18, 20, 15, 19, 17, 24, 14, 27, 27, 22, 27, 27];
const NATURAL = [0, 0, 2, 4, 5, 7, 9, 11];
const xfRoot = (v) => (((v & 15) >= 1 && (v & 15) <= 7 ? NATURAL[v & 15] + ((v >> 4) - 3) : 0) + 24) % 12;
const xfChord = (c) => [0x43, 0x7b, 1, XF_ROOT[c.root], XF_TYPE[c.type], c.bass < 12 ? XF_ROOT[c.bass] : 0x7f, c.bass < 12 && c.bassType < 28 ? XF_TYPE[c.bassType] : 0x7f];
const XF_HEAD = [0x43, 0x7b, 0, 0x58, 0x46, 0x30, 0x32, 0, 2];

// ---- Events as MIDI messages --------------------------------------------------------------------------------------
/** The MIDI messages of a track event (no notes) on channel ch, as the unit writes them. */
export function eventMessages(e, ch) {
  if (e.param) {
    const nrpn = !!(e.flags & 0x1f);
    return [[0xb0 | ch, nrpn ? 98 : 100, e.lsb], [0xb0 | ch, nrpn ? 99 : 101, e.msb], ...(e.flags & 0x40 ? [[0xb0 | ch, 38, e.dataLsb]] : []), ...(e.flags & 0x20 ? [[0xb0 | ch, 6, e.dataMsb]] : [])];
  }
  if (e.sysex) return [Array.from(e.sysex)];
  if (e.polyTouch !== undefined) return [[0xa0 | ch, e.polyTouch, e.value]];
  if (e.ctl !== undefined) return [[0xb0 | ch, e.ctl, e.value]];
  if (e.program !== undefined) return [...(e.flag ? [[0xb0 | ch, 0, e.bank[0]], [0xb0 | ch, 32, e.bank[1]]] : []), [0xc0 | ch, e.program]];
  if (e.touch !== undefined) return [[0xd0 | ch, e.touch]];
  if (e.bend !== undefined) { const v = e.bend + 8192; return [[0xe0 | ch, v & 127, v >> 7]]; }
  return [];
}

function chunk(list) {
  const parts = [];
  let at = 0, size = 0;
  const put = (x) => { parts.push(x); size += x.length; };
  for (const [tick, bytes] of list) { put([...vlq(tick - at), ...bytes]); at = tick; }
  const o = new Uint8Array(8 + size);
  o.set([0x4d, 0x54, 0x72, 0x6b, size >>> 24, (size >> 16) & 255, (size >> 8) & 255, size & 255]);
  let p = 8;
  for (const x of parts) { o.set(x, p); p += x.length; }
  return o;
}
const meta = (type, data) => [0xff, type, ...vlq(data.length), ...data];
const textMeta = (s) => meta(3, [...s].map((c) => c.charCodeAt(0) & 127));

/** A track's events as timed file bytes: a note's end before what starts at its tick, a note without length whole. */
function trackList(events, ch) {
  const out = [];
  events.forEach((e, i) => {
    if (e.note !== undefined) {
      out.push([e.tick, 1, i, [0x90 | ch, e.note, Math.max(1, e.vel)]], [e.tick + e.gate, e.gate ? 0 : 1, i + 0.5, [0x80 | ch, e.note, 64]]);
    } else eventMessages(e, ch).forEach((m, k) => out.push([e.tick, 1, i + k / 8, m[0] === 0xf0 ? [0xf0, ...vlq(m.length - 1), ...m.slice(1)] : m]));
  });
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(([t, , , b]) => [t, b]);
}

/** The first tick of measure m (0-based) with a meter track's items. */
export function measureTicks(items, m) {
  let tick = 0, at = 0, meter = 0x1c;
  for (const it of items) { if (it.measure >= m) break; tick += (it.measure - at) * F.meterTicks(meter); at = it.measure; meter = it.meter; }
  return tick + (m - at) * F.meterTicks(meter);
}

/** Beats of the chord track in a measure: quarter notes, the last one shorter where the meter has a rest (7/8: 4). */
export const chordBeats = (meter) => Math.ceil(F.meterTicks(meter) / PPQ);
/** Where beat b of the chord track lies: { measure, beat (in it), tick }; it starts anew with every measure. */
export function chordPlace(items, b) {
  let measure = 0, left = b, meter = 0x1c;
  for (let i = 0; ; i++) {
    const it = items[i], n = chordBeats(meter), span = it ? (it.measure - measure) * n : Infinity;
    if (left < span) { measure += Math.floor(left / n); const beat = left % n; return { measure, beat, meter, tick: measureTicks(items, measure) + beat * PPQ }; }
    left -= span; measure = it.measure; meter = it.meter;
  }
}
/** The chord track's beat number for a measure and a beat in it. */
export function chordIndex(items, measure, beat = 0) {
  let n = 0, at = 0, meter = 0x1c;
  for (const it of items) { if (it.measure > measure) break; n += (it.measure - at) * chordBeats(meter); at = it.measure; meter = it.meter; }
  return n + (measure - at) * chordBeats(meter) + beat;
}
/** The chord track's beat nearest to a tick. */
function nearestBeat(items, tick) {
  let m = 0;
  while (measureTicks(items, m + 1) <= tick) m++;
  const at = measureTicks(items, m), end = measureTicks(items, m + 1), base = chordIndex(items, m);
  let best = { beat: base, d: Infinity };
  for (let k = 0, t = at; t < end; k++, t += PPQ) if (Math.abs(t - tick) < best.d) best = { beat: base + k, d: Math.abs(t - tick) };
  return Math.abs(end - tick) < best.d ? { beat: chordIndex(items, m + 1), d: end - tick } : best;
}

/**
 * Tracks as a format 1 MIDI file: { name, tempo (BPM), tempos: [{ tick, tempo }], meters: [{ measure, meter }], chords,
 * tracks: [{ name, channel, events, length }] }.
 */
export function writeMidi({ name = '', tempo = 120, tempos = [], meters = [], chords = [], tracks }) {
  const first = [];
  const add = (tick, bytes) => first.push([tick, first.length, bytes]);
  const mpq = (t) => { const v = Math.floor(6e7 / t); return meta(0x51, [v >> 16, (v >> 8) & 255, v & 255]); };
  if (chords.length) add(0, meta(0x7f, XF_HEAD));
  add(0, textMeta(name));
  if (!tempos.some((e) => e.tick === 0)) add(0, mpq(tempo));
  const list = meters.some((e) => e.measure === 0) ? meters : [{ measure: 0, meter: 0x1c }, ...meters];
  for (const e of list) { const m = F.meterOf(e.meter); add(measureTicks(meters, e.measure), meta(0x58, [m.num, Math.log2(m.den), 24, 8])); }
  for (const e of tempos) add(e.tick, mpq(e.tempo));
  for (const c of chords) add(Math.max(0, chordPlace(meters, c.beat).tick - (F.PUSHES[c.push] ?? 0)), meta(0x7f, xfChord(c)));
  first.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const end = (l, length = 0) => [...l, [Math.max(length, l.at(-1)?.[0] ?? 0), [0xff, 0x2f, 0]]];
  const chunks = [chunk(end(first.map(([t, , b]) => [t, b])))];
  for (const t of tracks) chunks.push(chunk(end([[0, textMeta(t.name)], ...trackList(t.events, t.channel & 15)], t.length)));
  const head = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, chunks.length, PPQ >> 8, PPQ & 255]);
  const o = new Uint8Array(chunks.reduce((n, c) => n + c.length, head.length));
  let p = 0;
  for (const c of [head, ...chunks]) { o.set(c, p); p += c.length; }
  return o;
}

// ---- Reading ------------------------------------------------------------------------------------------------------
/** The file's tracks with ticks at 480 a quarter note: { format, tracks: [{ name, list: [{ tick, meta, data } | { tick, msg }] }] }. */
export function readChunks(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 14 || ascii(b, 0, 4) !== 'MThd') throw new Error('Not a Standard MIDI File.');
  const format = u16(b, 8), division = u16(b, 12);
  if (division & 0x8000 || !division) throw new Error('This MIDI file counts video frames instead of beats, so it has no measures to read.');
  const scale = (t) => Math.round((t * PPQ) / division);
  const tracks = [];
  let p = 8 + u32(b, 4);
  while (p + 8 <= b.length) {
    const end = Math.min(b.length, p + 8 + u32(b, p + 4));
    if (ascii(b, p, 4) !== 'MTrk') { p = end; continue; }
    const list = [];
    let q = p + 8, tick = 0, status = 0, name = '', sysex = null;
    const num = () => { let v = 0, c; do { c = b[q++]; v = v * 128 + (c & 127); } while (c & 128 && q < end); return v; };
    while (q < end) {
      tick += num();
      const t = scale(tick);
      let s = b[q];
      if (s & 0x80) q++; else s = status;
      if (s === 0xff) {
        const type = b[q++], n = num(), data = b.slice(q, q + n);
        q += n;
        if (type === 0x2f) break;
        if (type === 3 && !name) name = clean(String.fromCharCode(...data.subarray(0, 60)));
        list.push({ tick: t, meta: type, data });
      } else if (s === 0xf0 || s === 0xf7) {
        const n = num(), data = [...b.subarray(q, q + n)];
        q += n;
        if (s === 0xf0) sysex = [0xf0, ...data]; else if (sysex) sysex.push(...data);
        if (sysex?.at(-1) === 0xf7) { list.push({ tick: t, msg: sysex }); sysex = null; }
      } else if (s >= 0x80 && s < 0xf0) {
        status = s;
        const n = (s & 0xe0) === 0xc0 ? 1 : 2;
        list.push({ tick: t, msg: [s, ...b.subarray(q, q + n)].map((x, i) => (i ? x & 127 : x)) });
        q += n;
      } else throw new Error('The MIDI file is damaged.');
    }
    tracks.push({ name, list, last: scale(tick) });
    p = end;
  }
  return { format, tracks };
}

/** Channel messages (and SysEx) in time order as track events; the controllers of an RPN, NRPN or bank go together. */
export function trackEvents(list) {
  const events = [], open = new Map(), sel = { bank: null, kind: null, lsb: 127, msb: 127 };
  let last = 0;
  for (const { tick, msg } of list) {
    if (!msg) continue;
    last = tick;
    const [s, a, v] = msg, hi = s & 0xf0;
    if (s === 0xf0) { events.push({ tick, sysex: msg }); continue; }
    if (hi === 0x90 && v > 0) {
      const e = { tick, note: a, vel: v, gate: 0 }, k = (s & 15) * 128 + a;
      events.push(e);
      if (!open.has(k)) open.set(k, []);
      open.get(k).push(e);
    } else if (hi === 0x90 || hi === 0x80) {
      const e = open.get((s & 15) * 128 + a)?.shift();
      if (e) e.gate = tick - e.tick;
    } else if (hi === 0xa0) events.push({ tick, polyTouch: a, value: v });
    else if (hi === 0xc0) { events.push({ tick, program: a, flag: sel.bank ? 1 : 0, bank: sel.bank ? [...sel.bank] : [0, 0] }); }
    else if (hi === 0xd0) events.push({ tick, touch: a });
    else if (hi === 0xe0) events.push({ tick, bend: a + v * 128 - 8192 });
    else if (a === 0 || a === 32) { sel.bank ??= [0, 0]; sel.bank[a ? 1 : 0] = v; }
    else if (a >= 98 && a <= 101) { sel.kind = a < 100 ? 'nrpn' : 'rpn'; sel[a & 1 ? 'msb' : 'lsb'] = v; }
    else if (a === 6 && sel.kind) events.push({ tick, param: sel.kind, flags: sel.kind === 'nrpn' ? 0x21 : 0x20, lsb: sel.lsb, msb: sel.msb, dataLsb: 0, dataMsb: v });
    else events.push({ tick, ctl: a, value: v });
  }
  for (const l of open.values()) for (const e of l) e.gate = Math.max(1, last - e.tick);
  return { events, last };
}

const isChannel = (e) => e.msg && e.msg[0] < 0xf0;

/**
 * Read a MIDI file for the QY700: { name, tempo, tempos (after the start), meters, chords, tracks: [{ to (0-31), name, channel,
 * events, length }], length, report }.
 */
export function readMidi(bytes) {
  const { format, tracks } = readChunks(bytes);
  if (format === 2) throw new Error('A format 2 MIDI file (separate patterns) cannot be read as a song.');
  const report = [], out = { name: tracks[0]?.name ?? '', tracks: [], tempos: [], meters: [], chords: [], report };
  let src;
  if (format === 0 || tracks.length === 1) {
    const list = tracks[0]?.list ?? [];
    src = Array.from({ length: 16 }, (_, ch) => ({ to: ch, name: '', list: list.filter((e) => e.msg && (e.msg[0] === 0xf0 ? ch === 0 : (e.msg[0] & 15) === ch)) }));
  } else {
    const lead = tracks[0].list.some(isChannel) ? 0 : 1;
    // SysEx of the first track goes into track 1
    const sysex = lead ? tracks[0].list.filter((e) => e.msg) : [];
    src = tracks.slice(lead).map((t, i) => ({ to: i, name: i === 0 && !lead ? '' : t.name, list: i === 0 && sysex.length ? [...sysex, ...t.list].sort((x, y) => x.tick - y.tick) : t.list }));
    if (src.length > F.TRACKS) { report.push(`The file has ${src.length} tracks; the QY700 has 32. Left out: track 33 and up.`); src.length = F.TRACKS; }
  }
  for (const t of src) {
    const { events, last } = trackEvents(t.list);
    if (!events.length) continue;
    const ch = t.list.find(isChannel);
    const used = new Set(t.list.filter(isChannel).map((e) => e.msg[0] & 15));
    if (used.size > 1) report.push(`Track ${t.to + 1} used ${used.size} MIDI channels; a QY700 track has one output, so all of it plays on channel ${(ch.msg[0] & 15) + 1}.`);
    out.tracks.push({ to: t.to, name: t.name, channel: ch ? ch.msg[0] & 15 : null, events, length: last });
  }
  // tempo, meter and chords from every track
  const metas = tracks.flatMap((t) => t.list).filter((e) => e.meta !== undefined).sort((a, b) => a.tick - b.tick);
  out.tempo = 120;
  for (const e of metas.filter((x) => x.meta === 0x51 && x.data.length === 3)) {
    const bpm = 6e7 / ((e.data[0] << 16) | (e.data[1] << 8) | e.data[2]), tempo = Math.max(25, Math.min(300, Math.round(bpm * 10) / 10));
    if (Math.abs(tempo - bpm) > 0.06) report.push(`Tempo ${bpm.toFixed(1)} became ${tempo} (the QY700 plays 25 to 300).`);
    if (e.tick === 0) out.tempo = tempo; else out.tempos.push({ tick: e.tick, tempo });
  }
  let at = 0, measure = 0, meter = 0x1c;
  for (const e of metas.filter((x) => x.meta === 0x58 && x.data.length >= 2)) {
    const num = e.data[0], den = 1 << e.data[1];
    let v = num >= 1 && num <= ({ 4: 8, 8: 16, 16: 16 }[den] ?? 0) ? F.meterByte({ num, den }) : null;
    if (!v) {
      // halves as quarters where that fits (2/2 = 4/4)
      v = den === 2 && num >= 1 && num <= 4 ? F.meterByte({ num: num * 2, den: 4 }) : null;
      report.push(v ? `Meter ${num}/${den} became ${num * 2}/4.` : `Meter ${num}/${den} is not one of the QY700's: left out.`);
      if (!v) continue;
    }
    const steps = (e.tick - at) / F.meterTicks(meter);
    if (!Number.isInteger(steps)) report.push(`The meter ${num}/${den} starts inside a measure; it was put at measure ${measure + Math.round(steps) + 1}.`);
    measure += Math.round(steps); at += Math.round(steps) * F.meterTicks(meter); meter = v;
    if (out.meters.at(-1)?.measure === measure) out.meters.pop();
    out.meters.push({ measure, meter: v });
  }
  let moved = 0;
  for (const e of metas.filter((x) => x.meta === 0x7f && x.data.length >= 5 && x.data[0] === 0x43 && x.data[1] === 0x7b && x.data[2] === 1)) {
    const [, , , cr, ct, bn = 0x7f, bt = 0x7f] = e.data;
    if (ct >= FROM_XF.length) continue; // 'chord cancel' and unknown types
    let push = F.PUSHES.findIndex((p) => nearestBeat(out.meters, e.tick + p).d === 0);
    if (push < 0) { push = 0; moved++; }
    const { beat } = nearestBeat(out.meters, e.tick + F.PUSHES[push]), bass = bn < 0x7f;
    if (out.chords.at(-1)?.beat === beat) out.chords.pop();
    out.chords.push({ beat, push, root: xfRoot(cr), type: FROM_XF[ct], bass: bass ? xfRoot(bn) : F.NO_BASS, bassType: bass && bt < FROM_XF.length ? FROM_XF[bt] : F.NO_BASS_CHORD });
  }
  if (moved) report.push(`${moved} chord${moved > 1 ? 's' : ''} moved to the nearest beat.`);
  out.length = Math.max(0, ...out.tracks.flatMap((t) => t.events.map((e) => e.tick + (e.gate ?? 0))));
  return out;
}
