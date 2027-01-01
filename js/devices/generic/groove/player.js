// The editor plays a pattern itself (intdocs/GROOVEBOX_CONTROLS.md, "Hear an edit without sending"): the pattern's
// notes and knob motion become MIDI messages on each part's channel, sent with timestamps a little ahead of time, in a
// loop or once. Generic: a device opts in with def.groove.preview (groove-common.js); nothing here knows a device.
//
//   patternMessages(pattern, { channel(part) -> 0-15 | null, knob(part, ctl, value, ch, event) -> messages | null,
//                              start(part) -> messages | null, beforeNote(part, event, ch) -> messages | null, loop })
//                -> [{ tick, msg, off? }]
//     notes as note on / off (the off with the note's offVel, else 0; in a loop by the pattern's end at the latest),
//     knob events through `knob` (a numeric ctl is a control change), muted parts and parts without a channel left
//     out; `start` gives messages a part sends at the top of each pass (e.g. its knobs back to the pattern's setup),
//     in time order (offs first at one tick); `beforeNote` gives messages sent just before a note on, at its tick (a hit's
//     own pitch or pan on a unit that takes them as controllers for the next note); `lengthOf(part)` -> ticks of a part
//     that is shorter than the pattern: it repeats at its own length and runs on through the passes (`pass`: 0, 1, ...)
//   songMessages(steps, { channel, knob, start, beforeNote, setup(part, pattern, ch, prev) -> messages, loop }) -> { events,
//                length, ppq, marks }
//     a song as one pass: steps [{ pattern, repeats, key }] in order, each pattern's messages as above; where the
//     pattern changes (key), `setup` gives what a part needs for the new pattern (its sound), at the step's first tick;
//     the first step's setup only from the second pass on (the device sets it before playing) and only when the song
//     ends on another pattern. marks: [{ tick, step, repeat }] where each step's pass begins (the step shown).
//   createPlayer({ now, send(bytes, at), timer, lookahead, interval }) -> player
//     (events: a list, or (pass) -> list where the passes differ: parts with lengths of their own)
//     player.play(events, { ppq, length, tempo, loop, onEnd }); player.update(events, length) (from the next pass
//     on); player.swap(events, length) (at once, for Solo and Mute: the pass goes on with the new events, notes that no
//     longer end by themselves end now, controllers that were left out get their last value; a new length still waits
//     for the next pass); player.setTempo(bpm); player.stop() -> notes still sounding are ended at once; player.beat() -> quarter
//     notes since Play (null when stopped); player.pos() -> quarter notes into the pass that plays now (the position
//     shown: it starts again at 0 when the pattern loops); player.playing. An event flagged `again` is sent from the
//     second pass on. play's `delay`: ms from now to the first tick (a count-in plays before it).
//     player.tickAt(t) -> the absolute tick at time t (negative before the first tick); player.timeOf(tick) -> its
//     time: recording (groove/capture.js) places what a MIDI input plays with them.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// at one tick: the pass's first messages, then offs (a repeated note is not cut), then the rest
const byTick = (a, b) => a.tick - b.tick || (b.first ? 1 : 0) - (a.first ? 1 : 0) || (b.off ? 1 : 0) - (a.off ? 1 : 0);

/** The messages of one pass of a pattern, by tick (see the header). */
export function patternMessages(p, { channel = (part) => part.channel ?? null, knob = null, start = null, beforeNote = null, loop = true, lengthOf = null, pass = 0 } = {}) {
  const out = [], from = pass * p.length; // from: where this pass starts for the parts that run on
  const parts = new Map(p.parts.map((x) => [x.key, x]));
  for (const part of p.parts) {
    if (part.mute) continue;
    const ch = channel(part);
    if (ch == null) continue;
    for (const msg of start?.(part, p) ?? []) out.push({ tick: 0, msg: Array.from(msg), first: true });
  }
  for (const e of p.events) {
    const part = parts.get(e.part);
    if (!part || part.mute) continue;
    const ch = channel(part);
    if (ch == null) continue;
    const own = lengthOf?.(part) ?? 0;
    if (own > 0 && own < p.length) {
      // a part of its own length: every repeat of the event that starts, or whose note ends, in this pass
      if (e.tick >= own) continue;
      for (let lap = Math.max(0, Math.floor(from / own) - 1) * own; lap + e.tick < from + p.length; lap += own) {
        const on = lap + e.tick - from, starts = on >= 0;
        if (e.note === undefined || e.ctl !== undefined) { if (starts) control(part, e, ch, on); continue; }
        const off = Math.min(lap + e.tick + Math.max(1, e.gate ?? 1), lap + own) - from;
        if (starts) noteOn(part, e, ch, on);
        if ((starts || off > 0) && (off <= p.length || !loop)) noteOff(e, ch, off);
      }
      continue;
    }
    if (e.note !== undefined && e.ctl === undefined) {
      noteOn(part, e, ch, e.tick);
      // in a loop a note ends by the pattern's end at the latest (the next pass starts there)
      const end = e.tick + Math.max(1, e.gate ?? 1);
      noteOff(e, ch, loop ? Math.min(end, p.length) : end);
    } else if (e.ctl !== undefined) control(part, e, ch, e.tick);
  }
  return out.sort(byTick);
  function noteOn(part, e, ch, tick) {
    for (const m of beforeNote?.(part, e, ch) ?? []) out.push({ tick, msg: Array.from(m) });
    out.push({ tick, msg: [0x90 | ch, e.note & 127, clamp(Math.round(e.vel ?? 100), 1, 127)] });
  }
  function noteOff(e, ch, tick) { out.push({ tick, msg: [0x80 | ch, e.note & 127, clamp(Math.round(e.offVel ?? 0), 0, 127)], off: true }); }
  function control(part, e, ch, tick) {
    const msgs = typeof e.ctl === 'number' ? [[0xb0 | ch, e.ctl & 127, clamp(Math.round(e.value), 0, 127)]] : knob?.(part, e.ctl, e.value, ch, e) ?? [];
    for (const m of typeof msgs[0] === 'number' ? [msgs] : msgs) out.push({ tick, msg: Array.from(m) }); // one bare message counts as a list of one
  }
}

/** A song as one pass for the player (see the header). */
export function songMessages(steps, { channel = (part) => part.channel ?? null, knob = null, start = null, beforeNote = null, setup = null } = {}) {
  const list = (steps ?? []).filter((s) => s?.pattern);
  if (!list.length) return { events: [], length: 0, ppq: 96, marks: [] };
  const ppq = list[0].pattern.ppq ?? 96;
  const out = [], marks = [];
  const wrapsToOther = list.length > 1 && list.at(-1).key !== list[0].key;
  let at = 0, prev = null;
  list.forEach((s, i) => {
    const p = s.pattern;
    const scale = ppq / (p.ppq ?? ppq);
    const len = Math.max(1, Math.round(p.length * scale));
    if (setup && (i === 0 ? wrapsToOther : s.key !== prev.key)) {
      // the parts' sound for the new pattern, at its first tick (step 1: from the second pass on, after the last step)
      const before = i === 0 ? list.at(-1).pattern : prev.pattern;
      for (const part of p.parts) {
        if (part.mute) continue;
        const ch = channel(part);
        if (ch == null) continue;
        for (const msg of setup(part, p, ch, before) ?? []) out.push({ tick: at, msg: Array.from(msg), first: true, ...(i === 0 ? { again: true } : {}) });
      }
    }
    const one = patternMessages(p, { channel, knob, start, beforeNote, loop: true });
    for (let r = 0; r < Math.max(1, s.repeats ?? 1); r++) {
      marks.push({ tick: at, step: i, repeat: r });
      for (const m of one) out.push({ ...m, tick: at + Math.round(m.tick * scale) });
      at += len;
    }
    prev = s;
  });
  return { events: out.sort(byTick), length: at, ppq, marks };
}

export function createPlayer({ now = () => performance.now(), send, timer = { set: (f, ms) => setInterval(f, ms), clear: (id) => clearInterval(id) }, lookahead = 100, interval = 20 } = {}) {
  let source = null; // what was given to play: a list, or (pass) -> list
  const listOf = (x) => (typeof x === 'function' ? x(pass) : x);
  let events = [], next = null, nextLen = null, ppq = 96, length = 384, tempo = 120, loop = true, onEnd = null;
  let playing = false, id = null;
  let t0 = 0, tick0 = 0; // the time and the absolute tick the tempo is counted from
  let pass = 0, idx = 0; // the pass (loop) and the next event in it
  let passStart = 0; // the absolute tick the pass being sent starts at
  let passes = []; // [{ start, length }]: the last passes sent, for pos()
  let sentTo = -Infinity; // the absolute tick up to which events have gone out
  const sounding = new Map(); // `${ch}:${note}` -> absolute tick its off is due
  const msPerTick = () => 60000 / (tempo * ppq);
  const timeOf = (abs) => t0 + (abs - tick0) * msPerTick();
  const tickAt = (t) => tick0 + (t - t0) / msPerTick();

  function pump() {
    if (!playing) return;
    const until = now() + lookahead;
    sentTo = Math.max(sentTo, tickAt(until));
    for (;;) {
      if (idx >= events.length) {
        if (!loop) {
          // once: stop when the last off is due
          if (tickAt(now()) >= passStart + length) { finish(); onEnd?.(); }
          return;
        }
        // the next pass begins when this one ends: not before it is due
        if (timeOf(passStart + length) > until) return;
        passStart += length; pass++; idx = 0;
        const changed = !!next;
        if (next) { source = next; next = null; if (nextLen) length = nextLen; nextLen = null; }
        if (changed || typeof source === 'function') events = listOf(source);
        passes.push({ start: passStart, length });
        if (passes.length > 4) passes = passes.slice(-4);
        continue;
      }
      const e = events[idx];
      if (e.again && pass === 0) { idx++; continue; }
      const abs = passStart + e.tick;
      const at = timeOf(abs);
      if (at > until) return;
      idx++;
      const [s, n] = e.msg;
      const key = `${s & 15}:${n}`;
      if ((s & 0xf0) === 0x90) sounding.set(key, abs);
      else if ((s & 0xf0) === 0x80) sounding.delete(key);
      send(e.msg, Math.max(at, now()));
    }
  }
  const keyOf = (m) => `${m[0] & 15}:${m[1]}`, isOn = (m) => (m[0] & 0xf0) === 0x90, isOff = (m) => (m[0] & 0xf0) === 0x80;
  /** The setting a message makes: a controller or a key's pressure by its number, the others by their status. */
  const settingOf = (m) => ((m[0] & 0xf0) === 0xb0 || (m[0] & 0xf0) === 0xa0 ? `${m[0]}:${m[1]}` : m[0] < 0xf0 ? `${m[0]}` : m.join(','));
  function swap(given, len = null) {
    const list = listOf(given);
    const at = now(), sent = (e) => passStart + e.tick <= sentTo;
    const longer = len > 0 && len !== length;
    // (a pattern of another length: what fits into the pass that plays, the whole of it from the next one)
    const all = longer ? list.filter((e) => e.tick < length || (e.off && e.tick === length)) : list;
    const had = new Set(events.filter(sent).map((e) => e.msg.join(','))), late = new Map();
    // settings before this place that the old events did not make (a part that was muted): their last values now; a
    // SysEx only when it belongs to the start of the pass
    for (const e of all) if (sent(e) && !isOn(e.msg) && !isOff(e.msg) && (e.msg[0] < 0xf0 || e.first) && !(e.again && pass === 0)) { const k = settingOf(e.msg); late.delete(k); late.set(k, e.msg); }
    for (const m of late.values()) if (!had.has(m.join(','))) send(m, at);
    events = all; source = given; next = longer ? given : null; nextLen = longer ? len : null;
    idx = events.findIndex((e) => !sent(e)); if (idx < 0) idx = events.length;
    // a note that sounds and has no end of its own any more
    for (const [key, on] of [...sounding]) {
      const e = events.slice(idx).find((x) => (isOn(x.msg) || isOff(x.msg)) && keyOf(x.msg) === key);
      if (e && isOff(e.msg)) continue;
      const [ch, n] = key.split(':').map(Number);
      sounding.delete(key); send([0x80 | ch, n, 0], Math.max(at, timeOf(on) + 1));
    }
  }
  function finish() {
    playing = false;
    if (id != null) { timer.clear(id); id = null; }
  }
  return {
    get playing() { return playing; },
    play(list, opts = {}) {
      if (playing) this.stop();
      ppq = opts.ppq ?? 96; length = Math.max(1, opts.length ?? 384); tempo = opts.tempo ?? 120; loop = opts.loop !== false; onEnd = opts.onEnd ?? null;
      pass = 0; source = list; events = listOf(list); next = null; nextLen = null;
      idx = 0; passStart = 0; sentTo = -Infinity; passes = [{ start: 0, length }]; tick0 = 0; t0 = now() + (opts.delay ?? 30);
      playing = true;
      pump();
      id = timer.set(pump, interval);
    },
    /** New events (and length) from the next pass on (an edit while playing). */
    update(list, len = null) { if (playing) { next = list; nextLen = len > 0 ? len : null; } else { source = list; events = listOf(list); if (len > 0) length = len; } },
    /** New events at once, in the middle of the pass (Solo, Mute). */
    swap(list, len = null) { if (playing) swap(list, len); else this.update(list, len); },
    setLoop(v) { loop = !!v; },
    setTempo(bpm) {
      if (!(bpm > 0)) return;
      if (playing) { const t = now(); tick0 = tickAt(t); t0 = t; }
      tempo = bpm;
    },
    /** Stop: every note still sounding gets its off now, a little after what was already sent ahead. */
    stop() {
      if (!playing) return [];
      finish();
      const at = now() + lookahead + 5;
      const offs = [...sounding.keys()].map((k) => { const [ch, n] = k.split(':').map(Number); return [0x80 | ch, n, 0]; });
      sounding.clear();
      for (const m of offs) send(m, at);
      return offs;
    },
    beat() { return playing ? Math.max(0, tickAt(now())) / ppq : null; },
    /** The absolute tick (since Play; negative before the first beat, e.g. in a count-in) at time t (now() clock). */
    tickAt(t = now()) { return playing ? tickAt(t) : null; },
    /** The time (now() clock) an absolute tick is due. */
    timeOf(abs) { return timeOf(abs); },
    /** Quarter notes into the pass that plays now (from 0 again at each loop), or null when stopped. */
    pos() {
      if (!playing) return null;
      const t = Math.max(0, tickAt(now()));
      const p = [...passes].reverse().find((x) => x.start <= t) ?? passes[0];
      return Math.max(0, t - p.start) / ppq;
    },
  };
}
