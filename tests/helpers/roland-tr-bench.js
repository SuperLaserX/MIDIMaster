// The TR-707 / TR-727 editor on a port without a cable: its simulated unit, or the board that runs the unit's own program
// (tools/roland/tr). A client with the calls of js/core/midi/device-client.js; the definition's own answers (def.answer) go
// out as they do in the app. Used by tests/roland-tr707*.test.js.
const u8 = (x) => Uint8Array.from(x);

/** { wire(bytes), run(ms) -> [messages that came] } around the simulator. */
export function simPort(sim) {
  let out = [];
  return { sim, wire(b) { out.push(...sim.handle(u8(b))); }, run() { const x = out; out = []; return x.map(u8); } };
}
/** The same around the board; the time is the board's own. */
export function boardPort(b) {
  const raw = [];
  let short = [];
  return {
    b, ms: 0, wire(m) { b.cpu.midiIn(m); },
    run(ms) {
      b.run(ms); this.ms += ms;
      const list = [];
      for (const [, v] of b.cpu.tx.splice(0)) {
        if (v < 0xf8) raw.push(v);
        if (v === 0xf3) short = [v]; else if (short.length && v < 0x80) { list.push(u8([...short, v])); short = []; } // (song select, which the TR-909 passes on)
      }
      for (let e = raw.indexOf(0xf7); e >= 0; e = raw.indexOf(0xf7)) { const m = raw.splice(0, e + 1), a = m.lastIndexOf(0xf0); if (a >= 0) list.push(u8(m.slice(a))); }
      return list;
    },
  };
}
/** cable(bytes, n) -> bytes | null for what we send; tamper(bytes, n) for what the unit sends. */
export function bench(def, port, { ask = () => true, cable = null, tamper = null } = {}) {
  const sent = [], asked = [], said = [], busy = [], events = {}, state = { cable, tamper }, name = def._test.T.name;
  let n = 0, came = 0;
  const out = (m) => { const x = state.cable ? state.cable(m, ++n) : m; if (x) port.wire(x); };
  const heard = new Set(), transport = { on: (e, f) => { if (e === 'midi') heard.add(f); return () => heard.delete(f); } };
  const shorts = (m) => { if (m[0] === 0xf0) return true; heard.forEach((f) => f(m)); return false; };
  const poll = (ms) => port.run(ms).map((m) => (state.tamper ? state.tamper(m, ++came) : m)).filter(Boolean).filter(shorts).map((m) => { const a = def.answer(m, g.ctx); if (a) out(a); return m; });
  def._test.time.rest = async (ms) => { poll(ms); };
  const client = {
    async send(m) { sent.push(m); out(m); poll(m.length * 0.32 + 2 + (def.gapAfter?.(m) ?? 0)); return { sent: true }; },
    async request(m, opts = {}) {
      const got = [], timeout = opts.timeout ?? 3000, quiet = opts.quiet ?? timeout;
      sent.push(m); out(m);
      for (let idle = 0; idle < (got.length ? quiet : timeout);) {
        idle += 5;
        for (const x of poll(5)) {
          if (opts.collect?.(x, x)) { got.push(x); idle = 0; if (opts.complete?.(got)) return { messages: got, complete: true }; } else if (opts.match?.(x, x)) return x;
        }
      }
      if (!got.length || !opts.resolveOnQuiet) throw new Error(`No reply from the ${name} within ${timeout} ms`);
      return { messages: got, partial: true };
    },
    sendNow(m) { port.wire(m); }, on() {}, off() {},
  };
  const g = {
    def, connected: true, entry: { model: name }, objectData: {}, loadedKeys: new Set(), client, transport,
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy(_n, t) { if (t && t !== busy.at(-1)) busy.push(t); }, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 9, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, key: 'memory', get data() { return g.objectData[this.key]; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push([title, text]); return ask(title, text); }, refresh() {} };
  return { g, api, port, sent, asked, said, busy, state, client };
}
/**
 * A complete dump with the app's own code (js/devices/generic/fulldump.js) over a port. Messages wait in a queue for the pauses of
 * def.gapAfter, and def.answer hears a message before the dump does, as in the app; the time is the port's. -> the results
 */
export async function dumpOver(def, port, { cable = (m) => m, onError = (e) => { throw e; } } = {}) {
  const { runFullDump, fullDumpSteps } = await import('../../js/devices/generic/fulldump.js');
  const ctx = { channel: 9, loaded: new Set() }, heard = new Set(), queue = [];
  let ms = 0, due = 0, over = false;
  const out = (m) => { const x = cable(u8(m)); if (x) port.wire(x); };
  const client = { send(m) { queue.push(u8(m)); return Promise.resolve({ sent: true }); } }, transport = { on(e, f) { if (e === 'sysex') heard.add(f); return () => heard.delete(f); } };
  const run = runFullDump({ transport, client, ctx, refusal: def.refusal }, fullDumpSteps(def)).finally(() => { over = true; });
  for (let i = 0; !over; i++) {
    if (queue.length && ms >= due) { const m = queue.shift(); out(m); due = ms + m.length * 0.32 + (def.gapAfter?.(m) ?? 0); }
    ms += 1;
    for (const m of port.run(1)) { if (m[0] !== 0xf0) continue; const a = def.answer(m, ctx); if (a) out(a); for (const f of [...heard]) f(m); await null; }
    if (i % 50 === 0) await new Promise((r) => { setImmediate(r); });
  }
  const { results } = await run;
  await def.afterFullDump?.({ g: { error: onError }, ctx, client, results });
  return results;
}
