// The editor plays a pattern itself (intdocs/GROOVEBOX_CONTROLS.md, "Hear an edit without sending"): the pattern's
// notes and knob motion become MIDI messages on each part's channel, sent with timestamps a little ahead of time, in a
// loop or once. Generic: a device opts in with def.groove.preview (groove-common.js); nothing here knows a device.
//
//   patternMessages(pattern, { channel(part) -> 0-15 | null, knob(part, ctl, value) -> messages | null,
//                              start(part) -> messages | null, loop }) -> [{ tick, msg, off? }]
//     notes as note on / off (the off with the note's offVel, else 0; in a loop by the pattern's end at the latest),
//     knob events through `knob` (a numeric ctl is a control change), muted parts and parts without a channel left
//     out; `start` gives messages a part sends at the top of each pass (e.g. its knobs back to the pattern's setup),
//     in time order (offs first at one tick)
//   createPlayer({ now, send(bytes, at), timer, lookahead, interval }) -> player
//     player.play(events, { ppq, length, tempo, loop, onEnd }); player.update(events) (from the next pass on);
//     player.setTempo(bpm); player.stop() -> notes still sounding are ended at once; player.beat() -> the position in
//     quarter notes (null when stopped); player.playing

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The messages of one pass of a pattern, by tick (see the header). */
export function patternMessages(p, { channel = (part) => part.channel ?? null, knob = null, start = null, loop = true } = {}) {
  const out = [];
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
    if (e.note !== undefined && e.ctl === undefined) {
      const note = e.note & 127;
      out.push({ tick: e.tick, msg: [0x90 | ch, note, clamp(Math.round(e.vel ?? 100), 1, 127)] });
      // in a loop a note ends by the pattern's end at the latest (the next pass starts there)
      const end = e.tick + Math.max(1, e.gate ?? 1);
      out.push({ tick: loop ? Math.min(end, p.length) : end, msg: [0x80 | ch, note, clamp(Math.round(e.offVel ?? 0), 0, 127)], off: true });
    } else if (e.ctl !== undefined) {
      const msgs = typeof e.ctl === 'number' ? [[0xb0 | ch, e.ctl & 127, clamp(Math.round(e.value), 0, 127)]] : knob?.(part, e.ctl, e.value, ch) ?? [];
      for (const m of msgs) out.push({ tick: e.tick, msg: Array.from(m) });
    }
  }
  // at one tick: the pass's first messages, then offs (a repeated note is not cut), then the rest
  return out.sort((a, b) => a.tick - b.tick || (b.first ? 1 : 0) - (a.first ? 1 : 0) || (b.off ? 1 : 0) - (a.off ? 1 : 0));
}

export function createPlayer({ now = () => performance.now(), send, timer = { set: (f, ms) => setInterval(f, ms), clear: (id) => clearInterval(id) }, lookahead = 100, interval = 20 } = {}) {
  let events = [], next = null, ppq = 96, length = 384, tempo = 120, loop = true, onEnd = null;
  let playing = false, id = null;
  let t0 = 0, tick0 = 0; // the time and the absolute tick the tempo is counted from
  let pass = 0, idx = 0; // the pass (loop) and the next event in it
  const sounding = new Map(); // `${ch}:${note}` -> absolute tick its off is due
  const msPerTick = () => 60000 / (tempo * ppq);
  const timeOf = (abs) => t0 + (abs - tick0) * msPerTick();
  const tickAt = (t) => tick0 + (t - t0) / msPerTick();

  function pump() {
    if (!playing) return;
    const until = now() + lookahead;
    for (;;) {
      if (idx >= events.length) {
        if (!loop) {
          // once: stop when the last off is due
          if (tickAt(now()) >= length * (pass + 1)) { finish(); onEnd?.(); }
          return;
        }
        pass++; idx = 0;
        if (next) { events = next; next = null; }
        if (!events.length && timeOf(length * pass) > until) return;
        continue;
      }
      const e = events[idx];
      const abs = pass * length + e.tick;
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
  function finish() {
    playing = false;
    if (id != null) { timer.clear(id); id = null; }
  }
  return {
    get playing() { return playing; },
    play(list, opts = {}) {
      if (playing) this.stop();
      events = list; next = null;
      ppq = opts.ppq ?? 96; length = Math.max(1, opts.length ?? 384); tempo = opts.tempo ?? 120; loop = opts.loop !== false; onEnd = opts.onEnd ?? null;
      pass = 0; idx = 0; tick0 = 0; t0 = now() + (opts.delay ?? 30);
      playing = true;
      pump();
      id = timer.set(pump, interval);
    },
    /** New events from the next pass on (an edit while playing). */
    update(list) { if (playing) next = list; else events = list; },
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
  };
}
