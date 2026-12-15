// Live MIDI capture into a groove pattern (intdocs/GROOVEBOX_CONTROLS.md, "Recording and step input"): what a MIDI
// input plays while the transport runs becomes notes (velocity, length) and controller moves of the pattern. Pure: the
// page gives each message with its time as a tick of the pattern's clock (groove/player.js tickAt); nothing here
// knows a device or a MIDI port.
//
//   createTake({ length, loop, quantize, early, part(channel, status) -> part key | null,
//                ctl(part, bytes) -> { ctl, value, note? } | null })
//     take.input(bytes, tick)  a channel message at absolute tick `tick` (ticks since the first pass began; negative in
//                              the count-in; in a loop, pass n starts at n x length)
//     take.end(tick)           recording stopped at `tick`: notes still held end there
//     take.result(tick)        { events, parts (keys of parts that got notes), ctls (`part:ctl` that got moves), span:
//                              [[from, to]] (ticks of the pattern played over), notes, moves, ignored: { noPart, late,
//                              noLane, countIn }, held (notes ended by the stop) }; before end(): what is finished so
//                              far (held notes left out), to hear the take on the next pass of a loop
//   length: the pattern's ticks; loop: passes wrap onto the pattern (loop recording), else what comes after its end is
//   left out; quantize: ticks of the grid a note's start moves to (0: as played; the length stays as played); early: a
//   note-on this many ticks before the first beat (in the count-in) counts as played on it (default: the grid, else a
//   64th of the pattern). part: which part a message goes to (the part shown, or the part with that channel); ctl: a
//   controller move as a knob event of the part (a motion lane), or null (left out, counted). A note-off velocity (8n)
//   is kept as offVel.
//
//   applyTake(pattern, result, { mode: 'replace' | 'overdub' }) -> { pattern, report: [text] }
//     replace: the parts that got notes lose their old notes in the span played over, the knob lanes that got moves
//     lose their old moves there; then the take is added. overdub: the take is added (an old note on the same tick
//     and key of the same part gives way).
//
//   clickTicks(from, to, { ppq, timeSig }) -> [{ tick, accent }]   the metronome's beats in [from, to) (accent on a
//   bar's first beat; negative ticks: the count-in)

import { isNote, isCtl, sortEvents, barTicks } from './model.js';

export function createTake({ length, loop = true, quantize = 0, early = null, part = () => null, ctl = null } = {}) {
  const L = Math.max(1, Math.round(length));
  const q = Math.max(0, Math.round(quantize || 0));
  const grace = early ?? (q || Math.max(1, Math.round(L / 64)));
  const open = new Map(); // `${part}:${note}` -> [{ part, note, vel, abs }] (oldest first)
  const events = [];
  const parts = new Set(), ctls = new Set();
  const ignored = { noPart: 0, late: 0, noLane: 0, countIn: 0 };
  let last = 0, held = 0, ended = false, any = false;

  /** The pattern tick of an absolute tick, or null (past the end without loop). */
  const place = (abs, snap) => {
    let t = snap && q ? Math.round(abs / q) * q : Math.round(abs);
    if (t < 0) t = 0;
    if (!loop && t >= L) return null;
    return ((t % L) + L) % L;
  };
  function close(key, abs, offVel) {
    const list = open.get(key);
    const o = list?.shift();
    if (!o) return;
    if (!list.length) open.delete(key);
    const tick = place(o.abs, true);
    if (tick == null) { ignored.late++; return; }
    const gate = Math.max(1, Math.min(Math.round(abs - o.abs), L - tick));
    const ev = { part: o.part, tick, note: o.note, vel: o.vel, gate };
    if (offVel != null) ev.offVel = offVel;
    events.push(ev);
    parts.add(o.part);
  }
  function result(upTo = last) {
    const notes = events.filter(isNote).length;
    const to = Math.max(last, upTo ?? 0);
    const span = any || to > 0 ? [[0, loop && to >= L ? L : Math.min(L, Math.floor(to) + 1)]] : [];
    return { events: events.slice(), parts: new Set(parts), ctls: new Set(ctls), span, notes, moves: events.length - notes, ignored: { ...ignored }, held };
  }
  return {
    input(bytes, abs) {
      if (ended || !bytes?.length) return;
      const s = bytes[0] & 0xf0, ch = bytes[0] & 15;
      if (s < 0x80 || s >= 0xf0) return;
      const on = s === 0x90 && bytes[2] > 0;
      const off = s === 0x80 || (s === 0x90 && !bytes[2]);
      if (abs < 0) {
        // the count-in: a note-on a hair early counts as played on the first beat (its off too); the rest is left out
        if (off || (on && abs >= -grace)) abs = 0;
        else { ignored.countIn++; return; }
      }
      const key = part(ch, s);
      if (key == null) { ignored.noPart++; return; }
      last = Math.max(last, abs);
      any = true;
      if (on) {
        const k = `${key}:${bytes[1]}`;
        if (!open.has(k)) open.set(k, []);
        open.get(k).push({ part: key, note: bytes[1], vel: bytes[2], abs });
      } else if (off) {
        close(`${key}:${bytes[1]}`, abs, s === 0x80 ? bytes[2] : null);
      } else {
        const c = ctl?.(key, Array.from(bytes));
        if (!c) { ignored.noLane++; return; }
        const tick = place(abs, false);
        if (tick == null) { ignored.late++; return; }
        events.push({ part: key, tick, ...(c.note != null ? { note: c.note } : {}), ctl: c.ctl, value: c.value });
        ctls.add(`${key}:${c.ctl}`);
      }
    },
    end(abs) {
      if (ended) return;
      last = Math.max(last, abs ?? last);
      for (const k of [...open.keys()]) while (open.has(k)) { held++; close(k, last, null); }
      ended = true;
    },
    result,
    get ended() { return ended; },
  };
}

const inSpan = (span, t) => span.some(([a, b]) => t >= a && t < b);

/** Put a take into a pattern (see the header). */
export function applyTake(p, r, { mode = 'overdub' } = {}) {
  let events = p.events;
  if (mode === 'replace') {
    events = events.filter((e) => !(inSpan(r.span, e.tick) && ((isNote(e) && r.parts.has(e.part)) || (isCtl(e) && r.ctls.has(`${e.part}:${e.ctl}`)))));
  } else {
    const fresh = new Set(r.events.filter(isNote).map((e) => `${e.part}:${e.tick}:${e.note}`));
    events = events.filter((e) => !(isNote(e) && fresh.has(`${e.part}:${e.tick}:${e.note}`)));
  }
  const report = [];
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  if (r.notes || r.moves) report.push(`${[r.notes ? n(r.notes, 'note', 'notes') : '', r.moves ? n(r.moves, 'controller move', 'controller moves') : ''].filter(Boolean).join(' and ')} recorded${mode === 'replace' ? ', replacing what was there' : ''}.`);
  else report.push('Nothing was recorded.');
  if (r.held) report.push(`${n(r.held, 'note was', 'notes were')} still held at Stop: ended there.`);
  if (r.ignored.late) report.push(`${n(r.ignored.late, 'message', 'messages')} after the pattern's end left out (Loop was off).`);
  if (r.ignored.noLane) report.push(`${n(r.ignored.noLane, 'controller move has', 'controller moves have')} no lane here: left out.`);
  if (r.ignored.noPart) report.push(`${n(r.ignored.noPart, 'message', 'messages')} on channels without a part left out.`);
  return { pattern: sortEvents({ ...p, events: [...events, ...r.events] }), report };
}

/** The metronome's beats in [from, to) ticks: { tick, accent } (accent: a bar's first beat). */
export function clickTicks(from, to, { ppq = 96, timeSig = [4, 4] } = {}) {
  const beat = Math.max(1, Math.round((ppq * 4) / (timeSig[1] || 4)));
  const bar = barTicks({ ppq, timeSig });
  const out = [];
  for (let t = Math.ceil(from / beat) * beat; t < to; t += beat) out.push({ tick: t, accent: ((t % bar) + bar) % bar === 0 });
  return out;
}
