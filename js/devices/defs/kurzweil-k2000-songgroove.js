// K2000 songs in the shared groove editors (docs/devices/kurzweil-k2000.md, "Song events"): a song's event stream as
// a groove pattern (js/devices/generic/groove/model.js) and back. 16 parts, one per track (key '1'-'16', channel: the
// track's Channel), 768 ticks per quarter note, the song's tempo and time signature.
//
//   songToPattern(data, { name, drums: [bool x 16], labels: [text x 16] }) -> pattern
//     notes (on paired with the next off of that key on the track: velocity, length, offVel = an 8n off's velocity;
//     a 9n off of velocity 0 is kept as off9), controllers (ctl: the CC number), program changes (ctl 'prog'),
//     channel pressure ('press'), pitch bend ('bend', 0-16383, 8192 centre), poly pressure ('poly', with its note); an
//     off without its on and a note never ended are kept as they are. Tempo changes, other meta events and SysEx stay
//     in pattern.k2 and go back at their ticks. pattern.length: the song's end (its end-of-track); a song that ends far
//     after its last event (the K2000's NewSong ends after 32000 bars) shows its events' bars (at least 4) and keeps
//     its end when the length is not changed.
//   patternToSong(pattern, { base }) -> data
//     base: the song's data now (its settings and arrangement, edited meanwhile on the page; default the data the
//     pattern was made from). The events unchanged: the song's own stream (the tempo and time signature written);
//     else the event stream
//     made again: in time order, at one tick note offs, then meta / SysEx, controllers, program changes, note ons;
//     poly pressure after the ons, a SysEx last (its bytes take time); running status as the K2000 keeps it (a status after every meta or SysEx), the F8 mark after the first channel
//     status when the song had one (an SMF import's), the end of track at the length. The settings block and the
//     arrangement are kept.
//   ctlOfMessage(bytes) -> { ctl, value, note? } | null   a channel message as a knob event (live recording)
//   knobMessages(ctl, value, ch, event) -> messages       a knob event as MIDI (the editor plays the song)
//   CC_NAMES, ctlLabel(ctl)

import { PPQ, decodeSong, encodeSong, commonOffset, TRACKS } from './kurzweil-k2000-song.js';
import { sortEvents, isNote } from '../generic/groove/model.js';

const u16 = (d, a) => (d[a] << 8) | d[a + 1];

export const CC_NAMES = {
  0: 'Bank MSB', 1: 'Mod Wheel', 2: 'Breath', 4: 'Foot', 5: 'Portamento time', 6: 'Data', 7: 'Volume', 8: 'Balance', 10: 'Pan',
  11: 'Expression', 32: 'Bank LSB', 64: 'Sustain', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft pedal', 91: 'Effect depth',
};
/** A knob event's name: CC n (and its name), Program, Pressure, Pitch bend, Poly pressure. */
export function ctlLabel(ctl) {
  if (typeof ctl === 'number') return `CC ${ctl}${CC_NAMES[ctl] ? ` ${CC_NAMES[ctl]}` : ''}`;
  return { prog: 'Program', press: 'Pressure', bend: 'Pitch bend', poly: 'Poly pressure', raw: 'Other' }[ctl] ?? String(ctl);
}

/** The stream as the K2000 reads it (song.js songEvents), keeping each event's bytes. */
function readStream(stream) {
  const out = [];
  let p = 0, time = 0, status = 0, marker = null, firstChannel = true;
  const vlq = () => {
    let v = 0;
    for (;;) {
      if (p >= stream.length) throw new Error('end');
      const b = stream[p++];
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v >>> 0;
    }
  };
  try {
    while (p < stream.length) {
      time += vlq();
      if (stream[p] >= 0x80) {
        status = stream[p++];
        if (stream[p] & 0x80) {
          if (status >= 0x80 && status < 0xf0 && firstChannel) marker = stream[p];
          p++;
        }
        if (status >= 0x80 && status < 0xf0) firstChannel = false;
      }
      if (status === 0xff) {
        const type = stream[p++];
        const len = vlq();
        out.push({ time, kind: 'meta', type, data: Array.from(stream.slice(p, p + len)) });
        p += len;
        if (type === 0x2f) break;
      } else if (status === 0xf0) {
        const at = p, t0 = time;
        while (p < stream.length && stream[p] !== 0xf7) { p++; time += vlq(); }
        p += 2;
        out.push({ time: t0, kind: 'sysex', raw: Array.from(stream.slice(at, p)), gaps: time - t0 });
      } else if (status >= 0x80 && status < 0xf0) {
        const n = [0xc0, 0xd0].includes(status & 0xf0) ? 1 : 2;
        out.push({ time, kind: 'ch', status, data: Array.from(stream.slice(p, p + n)) });
        p += n;
      } else break;
    }
  } catch { /* a stream cut short */ }
  return { events: out, marker };
}

/** A channel message (status, data) as a knob event, or null (a note). */
export function ctlOfMessage(b) {
  const s = b[0] & 0xf0;
  if (s === 0xb0) return { ctl: b[1], value: b[2] };
  if (s === 0xc0) return { ctl: 'prog', value: b[1] };
  if (s === 0xd0) return { ctl: 'press', value: b[1] };
  if (s === 0xe0) return { ctl: 'bend', value: (b[1] & 127) | ((b[2] & 127) << 7) };
  if (s === 0xa0) return { ctl: 'poly', note: b[1], value: b[2] };
  return null;
}

/** A knob event as MIDI on channel ch (0-15): [[bytes]]. */
export function knobMessages(ctl, value, ch, e = {}) {
  const v = Math.max(0, Math.round(value ?? 0));
  if (typeof ctl === 'number') return [[0xb0 | ch, ctl & 127, Math.min(127, v)]];
  if (ctl === 'prog') return [[0xc0 | ch, v & 127]];
  if (ctl === 'press') return [[0xd0 | ch, Math.min(127, v)]];
  if (ctl === 'bend') { const b = Math.min(16383, v); return [[0xe0 | ch, b & 127, b >> 7]]; }
  if (ctl === 'poly') return [[0xa0 | ch, (e.note ?? 60) & 127, Math.min(127, v)]];
  if (ctl === 'raw' && e.raw) return [[(e.raw[0] & 0xf0) | ch, ...e.raw.slice(1)]];
  return [];
}

const partKey = (t) => String(t);
const trackOf = (key) => Number(key);
const sigOf = (p) => JSON.stringify(sortEvents(p).events);

/** A song as a groove pattern (see the header). */
export function songToPattern(data, { name = '', drums = [], labels = [] } = {}) {
  const d = decodeSong(data);
  const c = commonOffset(data);
  const num = (c >= 0 && data[c + 24]) || 4, den = (c >= 0 && data[c + 27]) || 4;
  const bar = Math.round((PPQ * 4 * num) / den);
  const { events: raw, marker } = readStream(d.stream);
  const parts = Array.from({ length: TRACKS }, (_, i) => {
    const t = i + 1;
    const ch = c >= 0 ? (data[c + 8 + i] || t) - 1 : i;
    return { key: partKey(t), label: String(t), kind: drums[i] ? 'drum' : 'melodic', channel: ch & 15, kit: `t${t}`, track: t, ...(labels[i] ? { sound: { label: labels[i] } } : {}) };
  });
  const events = [], globals = [];
  const open = new Map();
  let eot = null, last = 0;
  for (const e of raw) {
    if (e.kind === 'meta') {
      if (e.type === 0x2f) { eot = e; break; }
      globals.push({ tick: e.time, kind: 'meta', type: e.type, data: e.data });
      last = Math.max(last, e.time);
      continue;
    }
    if (e.kind === 'sysex') { globals.push({ tick: e.time, kind: 'sysex', raw: e.raw, gaps: e.gaps }); last = Math.max(last, e.time + e.gaps); continue; }
    const tr = (e.status & 15) + 1, part = partKey(tr), s = e.status & 0xf0;
    last = Math.max(last, e.time);
    if (s === 0x90 && e.data[1]) {
      const ev = { part, tick: e.time, note: e.data[0], vel: e.data[1], gate: 1 };
      const k = `${tr}:${e.data[0]}`;
      if (!open.has(k)) open.set(k, []);
      open.get(k).push(ev);
      events.push(ev);
    } else if (s === 0x80 || s === 0x90) {
      const list = open.get(`${tr}:${e.data[0]}`);
      const on = list?.shift();
      if (on) {
        on.gate = Math.max(1, e.time - on.tick);
        if (s === 0x80) on.offVel = e.data[1]; else on.off9 = true;
        if (on.gate !== e.time - on.tick) on.gate0 = true; // an off on the on's own tick
      } else events.push({ part, tick: e.time, ctl: 'raw', value: e.data[1], raw: [e.status, ...e.data] });
    } else {
      const k = ctlOfMessage([e.status, ...e.data]);
      if (k) events.push({ part, tick: e.time, ...k });
    }
  }
  const end = eot ? eot.time : last;
  // notes never ended: to the end, flagged (no off is written for them)
  for (const list of open.values()) for (const on of list) { on.gate = Math.max(1, end - on.tick); on.noOff = true; }
  let lastEnd = 0;
  for (const e of events) lastEnd = Math.max(lastEnd, e.tick + (isNote(e) ? e.gate : 1));
  for (const g of globals) lastEnd = Math.max(lastEnd, g.tick + 1);
  const openEnded = end > lastEnd + 64 * bar;
  const length = openEnded ? Math.max(4 * bar, Math.ceil(lastEnd / bar) * bar) : Math.max(1, end);
  const p = sortEvents({
    name, ppq: PPQ, length, timeSig: [num, den], tempo: (data.length >= 2 && u16(data, 0)) || 120, swing: 0.5, parts, events,
  });
  p.k2 = { data, sig: sigOf(p), end, viewLength: length, openEnded, marker, eot: eot ? { type: 0x2f, data: eot.data } : null, globals, tempoWord: data.length >= 2 ? u16(data, 0) : 0, timeSig: [num, den] };
  return p;
}

function putVlq(out, v) {
  v = Math.max(0, Math.round(v));
  const b = [v & 0x7f];
  while ((v = Math.floor(v / 128)) > 0) b.unshift((v & 0x7f) | 0x80);
  out.push(...b);
}

/** The event stream of a pattern (see the header). */
function encodeStream(p) {
  const k2 = p.k2 ?? {};
  const items = [];
  let seq = 0;
  const L = Math.max(1, Math.round(p.length));
  for (const e of p.events) {
    const tr = trackOf(e.part);
    if (!(tr >= 1 && tr <= 16)) continue;
    const ch = tr - 1;
    if (isNote(e)) {
      const tick = Math.max(0, Math.round(e.tick));
      const vel = Math.max(1, Math.min(127, Math.round(e.vel ?? 100)));
      items.push({ tick, pri: 4, seq: seq++, bytes: [0x90 | ch, e.note & 127, vel] });
      if (!e.noOff) {
        // an off on the on's own tick (gate0, its length not changed since): after the on
        const zero = e.gate0 && e.gate === 1;
        const off = zero ? tick : tick + Math.max(1, Math.round(e.gate ?? 1));
        items.push({ tick: off, pri: zero ? 6 : 0, seq: seq++, bytes: e.off9 ? [0x90 | ch, e.note & 127, 0] : [0x80 | ch, e.note & 127, Math.max(0, Math.min(127, e.offVel ?? 64))] });
      }
    } else if (e.ctl !== undefined) {
      const msgs = knobMessages(e.ctl, e.value, ch, e);
      const pri = e.ctl === 'raw' ? 0 : e.ctl === 'prog' ? 3 : e.ctl === 'poly' ? 5 : 2;
      for (const m of msgs) items.push({ tick: Math.max(0, Math.round(e.tick)), pri, seq: seq++, bytes: m });
    }
  }
  // a SysEx takes time (each byte has its delta): last at its tick, so nothing of that tick moves after it
  for (const g of k2.globals ?? []) items.push({ tick: g.tick, pri: g.kind === 'sysex' ? 7 : 1, seq: seq++, global: g });
  items.sort((a, b) => a.tick - b.tick || a.pri - b.pri || a.seq - b.seq);
  const out = [];
  let time = 0, status = null, first = true, lastTick = 0;
  for (const it of items) {
    putVlq(out, Math.max(0, it.tick - time));
    time = Math.max(time, it.tick);
    if (it.global) {
      const g = it.global;
      if (g.kind === 'meta') { out.push(0xff, g.type); putVlq(out, g.data.length); out.push(...g.data); status = 0xff; } else { out.push(0xf0, ...g.raw); time += g.gaps; status = 0xf0; }
      lastTick = Math.max(lastTick, time);
      continue;
    }
    const [s, ...dataBytes] = it.bytes;
    if (s !== status) {
      out.push(s);
      if (first && k2.marker != null) out.push(k2.marker);
      status = s;
    }
    first = false;
    out.push(...dataBytes);
    lastTick = Math.max(lastTick, it.tick);
  }
  const keepEnd = k2.end != null && L === k2.viewLength;
  const end = Math.max(keepEnd ? k2.end : L, lastTick);
  putVlq(out, end - time);
  const eot = k2.eot ?? { data: [] };
  out.push(0xff, 0x2f);
  putVlq(out, eot.data.length);
  out.push(...eot.data);
  return Uint8Array.from(out);
}

/** A groove pattern as the song's data again (see the header). */
export function patternToSong(p, { base = null } = {}) {
  const k2 = p.k2;
  if (!k2?.data) throw new Error('Not a K2000 song pattern');
  const now = base ?? k2.data;
  const d = decodeSong(now);
  const L = Math.max(1, Math.round(p.length));
  const same = L === k2.viewLength && sigOf(p) === k2.sig;
  const stream = same ? decodeSong(k2.data).stream : encodeStream(p);
  let common = d.common;
  if (common) {
    common = Uint8Array.from(common);
    const [num, den] = p.timeSig ?? k2.timeSig;
    common[24] = num & 0xff;
    common[27] = den & 0xff;
  }
  // the tempo word (a song without one, 0, shows 120 and keeps its 0 until the tempo is changed)
  const tempo = p.tempo === (k2.tempoWord || 120) ? k2.tempoWord : Math.max(1, Math.min(0xffff, Math.round(p.tempo)));
  const out = encodeSong({ tempo, stream, common, steps: d.steps, extra: d.extra });
  return out.length === now.length && out.every((b, i) => b === now[i]) ? now : out;
}
