// Complete dump: request every kind of data a device holds, in turn, and record the replies.
//
// A definition lists the requests that together hold all of its data:
//   fullDump: [request label | {request: label, ...options} | {label, bytes(ctx), ...options}]
//   options: timeout (ms for the first reply), quiet (ms after the last reply), expect (the number of
//            replies, or (got) => true once complete: the step ends at once when they are in, with no
//            timer, so a background tab is not slowed by Chrome's timer throttling), seconds (how long
//            the step usually takes, for the estimate), group (steps listed under one name in the
//            start dialog), optional (with group: steps the user may leave out together, e.g. 'ROM banks'),
//            accept(raw) (the replies that belong to this step; others, e.g. a knob the user turns or
//            the answer to another page's request, are not recorded and do not count),
//            end(raw) (a reply that ends the step without being recorded, e.g. the K2000's ENDOFBANK after
//            the objects of a bank read: an empty bank then records nothing),
//            record(msg) -> true for the step's own request messages that belong in the dump: kept first,
//            so sending the dump back repeats them (e.g. a Matrix-1000 bank select before the bank's patches),
//            twice((got) => true for a reading that is whole) (the reply says nothing of its own damage, and damage would be harmful: read it until two readings are the
//            same, three times at most; else nothing is recorded, and the step is listed as unsure (result.unsure), its slot by name),
//            run(io) -> messages (instead of a request: a step that talks with the unit, e.g. the SEQTRAK's projects, each piece
//            confirmed; io: send(bytes), last(bytes) (goes out after Stop too), waitFor(match, ms) -> message | null, wait(ms),
//            signal, ctx, demo (the simulated unit), progress(pieces); [] with step.silentOk set: nothing there; an error is the reason in the result's
//            refused),
//            kind (with separate: true: the Branch Library entry's kind, a def.files kind instead of SysEx),
//            entry (the Branch Library entry the step's sounds go into: steps of one bank that each fetch one
//            sound, e.g. the EX5's 128 voice requests of Internal 1, name the bank; without it a step is an
//            entry of its own, as a step that fetches a whole bank is),
//            gap (ms after the device's last reply before the request goes out: a device that drops a request
//            coming the moment it finished sending), retry (times the request is sent again when nothing came
//            within `timeout`: for a device that may drop one; not for requests an empty memory leaves unanswered),
//            silentOk (a request the device answers in some modes only: no reply is not reported as missing),
//            refusal(raw, ctx) (this step's own test for a reply that refuses the request; default: def.refusal)
// def.refusal(raw, ctx) -> text | null (opt-in): a reply in which the unit says no to a request (wrong mode, memory
// protected, a request it does not know), named in the unit's words ("message format error"). Such a reply is not
// data: a dump does not record it. A step that got nothing else ends at once (one with `retry` first asks again, as
// after no reply: the unit may only be busy) and is listed as refused, with the text (result.refused), not as "no
// reply". A single read that such a reply answers says the text as well, not "No reply" (device-client.js). The Head
// Library import leaves such messages out.
// def.afterFullDump({ g, ctx, client, results, messages, send }) (opt-in): called by dumpjob.js once a complete dump
// is over (not when nothing came back), before it is saved: for a device whose dump requests change its current
// state (the MC-303 loads each pattern's part settings while it sends its sequencer data: it sends its sound module
// back as the dump read it). Awaited; `send` sends one message. It may rewrite a step's recorded messages
// (results[i].messages and results[i].count) before they are saved: the MC-303 stores its drum maps in the order its
// receiver takes them, so the saved dump can be sent back.
// Without fullDump, a definition's requests are all used. Each request is sent and every SysEx
// reply recorded until the expected replies are in, or `quiet` ms pass without one (the first reply
// may take `timeout` ms); a request with no reply (e.g. an empty memory) is noted and skipped.
// The browser hands over a SysEx message only once it is whole, so `timeout` must cover a long one's whole
// transfer (the TG33's 64 voices: one 37 631-byte message, 14.8 s). A reply that comes after its step gave
// up is kept with that step when its accept takes it (and the current step's does not), and the current
// step's request goes out again: a device busy sending may drop a request (the TG33 does).

import { splitSysex } from '../../core/midi/describe.js';

/**
 * Why a complete dump of this device cannot be made at all, or null. def.noDump (text): the unit has nothing to send, not from
 * its panel either; def.noSysex says it for a unit without SysEx.
 */
export function noDumpText(def, model = 'unit') {
  if (!def || def.sendOnly || fullDumpSteps(def) || def.panelDump || typeof def.completeDump === 'function') return null;
  return def.noDump || (def.noSysex ? `The ${model} sends no data over MIDI, so there is no complete dump.` : null);
}

/** The steps of a complete dump for definition `def`, or null when it has no requests. */
export function fullDumpSteps(def) {
  const requests = def?.requests || [];
  const spec = def?.fullDump || (requests.length ? requests : null);
  if (!spec) return null;
  return spec.map((s) => {
    if (typeof s === 'string') return requests.find((r) => r.label === s);
    if (s.request) { const r = requests.find((x) => x.label === s.request); return r ? { ...r, ...s } : null; }
    return s;
  }).filter(Boolean);
}

const isHandshake = (d) => d[1] === 0x7e && (d[3] === 0x06 || d[3] >= 0x7c); // identity, ACK/NAK/WAIT

/** True when `got` holds every reply `step` expects (any reply, for a step without `expect`). */
export function stepComplete(step, got) {
  if (typeof step.expect === 'function') return !!step.expect(got);
  return got.length >= (step.expect || 1);
}

/** A step with a `run` of its own (see the header): its messages. */
async function runStep({ transport, ctx, demo = false }, step, { cancelled = () => false, progress = () => {}, signal = null } = {}) {
  const over = () => cancelled() || !!signal?.aborted, stopped = () => new Error('Stopped.');
  let bytes = 0, n = 0;
  const until = (ms, start = () => {}) => new Promise((resolve, reject) => {
    let off = null;
    const poll = setInterval(() => { if (over()) end(stopped()); }, 200), timer = setTimeout(() => end(null, null), Math.max(0, ms)), abort = () => end(stopped());
    const end = (err, v) => { clearInterval(poll); clearTimeout(timer); off?.(); signal?.removeEventListener('abort', abort); if (err) reject(err); else resolve(v); };
    signal?.addEventListener('abort', abort);
    off = start((v) => end(null, v));
    if (over()) end(stopped());
  });
  const io = {
    ctx, signal, demo, last: (b) => transport.send(Uint8Array.from(b)), wait: (ms) => until(ms), progress: () => progress(n, bytes),
    send: (b) => { if (!over()) transport.send(Uint8Array.from(b)); }, // (Stop: the wait for the answer ends)
    waitFor: (match, ms) => until(ms, (done) => transport.on('sysex', (d) => { let ok = false; try { ok = match(d); } catch { /* not this one */ } if (ok) { n++; bytes += d.length; done(Uint8Array.from(d)); } })),
  };
  step.silentOk = false;
  try { return Array.from(await step.run(io) ?? [], (m) => Uint8Array.from(m)); } catch (err) { return Object.assign([], over() ? {} : { refused: err.message }); }
}

/** Send one step's request(s) and collect every SysEx reply until the device goes quiet.
 *  late: the results of earlier steps still missing replies ({step, ...}); onLate(result, raw) takes a
 *  reply that belongs to one of them. */
export function requestAndRecord({ transport, client, ctx, refusal = null }, step, { cancelled = () => false, progress = () => {}, signal = null, late = [], onLate = () => {} } = {}) {
  return new Promise((resolve) => {
    const got = []; // (got.refused: the text of a refusal, when the unit answered the step with one)
    const refused = (d) => { try { return (step.refusal ?? refusal)?.(d, ctx) || null; } catch { return null; } };
    let bytes = 0;
    let timer = null;
    let over = false;
    let replies = 0;
    let resends = 0;
    const done = () => { if (over) return; over = true; clearTimeout(timer); clearInterval(poll); off(); signal?.removeEventListener('abort', done); resolve(got); };
    // stopping ends the step at once (the poll below is slowed in a background tab)
    signal?.addEventListener('abort', done);
    const out = step.bytes(ctx);
    const list = (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]).map((m) => Uint8Array.from(m));
    const parts = list.flatMap((b) => (b[0] === 0xf0 ? splitSysex(b) : [b]));
    // A request coming back (MIDI thru or a merging interface) is not part of the dump.
    const sent = new Set(parts.map((b) => b.join(',')));
    // the step's own messages that belong in the dump (step.record), kept before the replies
    if (step.record) for (const b of parts) if (step.record(b)) got.push(Uint8Array.from(b));
    const complete = typeof step.expect === 'function' ? step.expect : step.expect ? (list) => list.length >= step.expect : null;
    // step.gap: ms between the device's last reply and this request (the TG33 drops a request that comes the
    // moment its multis end); a Web MIDI timestamp, not a page timer (throttled in a background tab)
    const sendRequest = (gap = step.gap) => {
      if (gap && client.sendAt) {
        const at = performance.now() + gap;
        for (const part of parts) { try { client.sendAt(part, at); } catch { /* no output: the step times out */ } }
      } else for (const part of parts) client.send(part).catch(() => {});
    };
    // the wait for the first reply starts when the request goes out (after its gap)
    const waitAfter = (gap = step.gap) => (step.timeout ?? 5000) + (gap && client.sendAt ? gap : 0);
    const wait = waitAfter();
    // nothing within `timeout`: the request again (step.retry times), else the step ends empty
    let retries = 0;
    const noReply = () => {
      if (!replies && retries < (step.retry || 0) && !cancelled() && !signal?.aborted) {
        retries++;
        timer = setTimeout(noReply, wait);
        sendRequest();
        return;
      }
      done();
    };
    const off = transport.on('sysex', (d) => {
      if (step.end?.(d)) { done(); return; }
      if (isHandshake(d) || sent.has(Array.from(d).join(','))) return;
      // the unit says no: not data. With nothing else in, the step ends at once (as it did when the refusal was
      // taken for the reply)
      const no = refused(d);
      if (no) { got.refused = String(no); if (!replies && retries >= (step.retry || 0)) done(); return; }
      if (step.accept && !step.accept(d)) {
        // an earlier step's reply, late: kept with it; the device was busy sending it, so this step's request
        // may have been dropped: sent again (twice at most) 100 ms on at least (the moment a dump ends is too
        // soon for the TG33), with the full wait
        const owner = late.find((r) => r.step.accept?.(d));
        if (!owner) return;
        onLate(owner, Uint8Array.from(d));
        if (!replies && resends < 2) {
          resends++;
          clearTimeout(timer);
          const gap = Math.max(step.gap || 0, 100);
          timer = setTimeout(noReply, waitAfter(gap));
          sendRequest(gap);
        }
        return;
      }
      replies++;
      got.push(Uint8Array.from(d));
      bytes += d.length;
      progress(got.length, bytes);
      clearTimeout(timer);
      if (complete?.(got)) { done(); return; }
      // still waiting for more: a reply may be slow (expected), or the dump has ended (quiet)
      timer = setTimeout(done, complete ? Math.max(step.quiet ?? 2000, step.timeout ?? 5000) : step.quiet ?? 2000);
    });
    const poll = setInterval(() => { if (cancelled() || signal?.aborted) done(); }, 200);
    timer = setTimeout(noReply, wait);
    sendRequest();
  });
}

/**
 * How a complete dump is kept in the Branch Library: each step that brought sounds (patches,
 * performances, banks of them) is an entry of its own, named after the step, or after its step.entry
 * (the bank) when the steps of a bank each fetch one sound (bank: that name; results: what went in); the rest (settings, templates, system data)
 * goes into one entry together. step.separate: true / false overrides.
 * isSound(messages) -> bool. Returns [{label, bank, messages, merged: [labels], results}].
 */
export function dumpEntries(results, isSound) {
  const own = [];
  const rest = { label: null, messages: [], merged: [], results: [] };
  for (const r of results) {
    if (!r.count) continue;
    const separate = r.step?.separate ?? isSound(r.messages);
    const bank = r.step?.entry;
    const same = bank ? own.find((e) => e.label === bank) : null;
    if (separate && r.step?.kind) own.push({ label: bank || r.label, bank: bank || r.label, kind: r.step.kind, messages: [...r.messages], merged: [r.label], results: [r] });
    else if (separate && same) { same.messages.push(...r.messages); same.merged.push(r.label); same.results.push(r); }
    else if (separate) own.push({ label: bank || r.label, bank: bank || r.step?.label || r.label, messages: [...r.messages], merged: [r.label], results: [r] });
    else {
      rest.messages.push(...r.messages);
      rest.results.push(r);
      const name = r.step?.group || r.label;
      if (!rest.merged.includes(name)) rest.merged.push(name);
    }
  }
  if (rest.messages.length) own.push({ ...rest, label: own.length ? 'Settings and other data' : null });
  return own;
}

/** One file's bytes from what obj.toSyx gives: one message, or a list of messages. */
export const syxBytes = (out) => Uint8Array.from(typeof out[0] === 'number' ? out : Array.from(out).flatMap((m) => Array.from(m)));

/** The optional groups of `steps`: [{group, steps, seconds}] in order. */
export function optionalGroups(steps) {
  const out = [];
  for (const s of steps) {
    if (!s.optional) continue;
    let g = out.find((x) => x.group === (s.group || s.label));
    if (!g) out.push(g = { group: s.group || s.label, steps: [], seconds: 0 });
    g.steps.push(s);
    g.seconds += s.seconds || 0;
  }
  return out;
}

const sameReading = (a, b) => a.length === b.length && a.every((m, i) => m.length === b[i].length && m.every((v, k) => v === b[i][k]));
/** step.twice: read again until two readings are the same. again(n): the next reading. -> the reading, or an empty one with `unsure`. */
async function confirmed(step, first, again) {
  const seen = [first];
  for (let n = 2; n <= 3; n++) {
    const got = await again(n);
    if (!got) return []; // stopped: what only one reading says is not kept
    if (got.length && step.twice(got) && seen.some((x) => sameReading(x, got))) return got;
    seen.push(got);
  }
  return Object.assign([], { unsure: true });
}

/** Estimated seconds for `steps` (the definition's own estimates; steps without one count 1 s). */
export const estimateSeconds = (steps) => steps.reduce((n, s) => n + (s.seconds ?? 1), 0);

/** "about 1 h 12 min" / "about 4 min" / "under a minute". */
export function durationText(sec) {
  if (sec < 60) return 'under a minute';
  const m = Math.round(sec / 60);
  return m < 60 ? `about ${m} min` : `about ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/**
 * Run every step. Returns {messages, results: [{label, count, bytes}], cancelled}.
 * hooks: onStep(i, step), onAgain(i, step, n) (the nth reading of a step with `twice`), onProgress(messages, bytes), cancelled() -> bool; signal: an AbortSignal
 * that stops it at once
 */
export async function runFullDump(io, steps, { onStep = () => {}, onAgain = () => {}, onProgress = () => {}, cancelled = () => false, signal = null } = {}) {
  const messages = [];
  const results = [];
  let total = 0;
  const stop = () => cancelled() || !!signal?.aborted;
  // steps (with accept) whose replies are not all in: a late one is still theirs
  const waiting = [];
  const onLate = (r, d) => {
    r.messages.push(d);
    r.count++;
    r.bytes += d.length;
    r.late = (r.late || 0) + 1;
    messages.push(d);
    total += d.length;
    if (stepComplete(r.step, r.messages)) waiting.splice(waiting.indexOf(r), 1);
  };
  for (let i = 0; i < steps.length && !stop(); i++) {
    onStep(i, steps[i]);
    const read = () => (steps[i].run ? runStep : requestAndRecord)(io, steps[i], { cancelled, signal, late: waiting, onLate, progress: (n, b) => onProgress(messages.length + n, total + b) });
    let got = await read();
    if (steps[i].twice && got.length) got = await confirmed(steps[i], got, async (n) => { if (stop()) return null; onAgain(i, steps[i], n); const x = await read(); return stop() ? null : x; });
    const bytes = got.reduce((a, m) => a + m.length, 0);
    messages.push(...got);
    total += bytes;
    const r = { label: steps[i].label, count: got.length, bytes, messages: got, step: steps[i], ...(got.refused ? { refused: got.refused } : {}), ...(got.unsure ? { unsure: true } : {}) };
    results.push(r);
    // (a late reply to a step with `twice` would be one reading only)
    if (steps[i].accept && !steps[i].twice && !stepComplete(steps[i], got)) waiting.push(r);
  }
  return { messages, results, cancelled: stop() };
}
