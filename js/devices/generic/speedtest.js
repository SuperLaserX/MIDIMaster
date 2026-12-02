// Measure how fast a device really takes and sends MIDI, instead of assuming 1980s DIN MIDI (31250
// baud, about 3125 bytes/s, and a gap after every SysEx message). A device on USB MIDI can often take
// messages back to back; an old one may need time to process each.
//
// 1. Reply speed: an edit buffer is read and its bytes timed (request to last byte: a lower bound of
//    what the link carries, with the device's own turnaround in it).
// 2. Send speed: bursts of parameter changes (one per parameter, each to a new value) go out at
//    shrinking gaps; after each burst the edit buffer is read back and every change checked. The
//    smallest gap with nothing lost is the device's pace.
// 3. The edit buffer is sent back as it was and read again to confirm.
// Only the edit buffer of one object is touched. The result is kept with the device's settings
// (speed: {sendGap, receiveBps, measured, object}) and used by its request queue.

import { readParam, writeParam, paramRange } from '../../core/model/memmap.js';
import { loadObject, canFetch, asList } from './objects.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SPEED_GAPS = [0, 2, 5, 10, 20, 50, 100, 200];
export const BULK_GAPS = [0, 20, 50, 100, 200, 400, 800];

/** The object a speed test uses: readable, with a whole-object send and parameters sent one by one. */
export function speedObject(def) {
  return (def?.objects || []).find((o) => canFetch(o) && o.sendAll && o.sendParam && !o.notLive && testParams(o, o.init()).length >= 4) || null;
}

const SHORT = 32; // a parameter change: a message this long at most (a longer one is the whole object sent again)

/** Up to n parameters that can each be moved by one step and sent alone, as a short parameter change. */
function testParams(obj, data, n = 16, ctx = { deviceId: 0, channel: 0 }) {
  // plain parameters only: none that changes others (after, relayout), depends on others (dynamic) or
  // has its own message (send); and none sent as the whole object (whole, or a long message: an EX5 element switch
  // sends the whole voice, which the unit then needs half a second to take: the user, 2026-12-02, the test failed)
  const short = (p) => {
    try { const out = asList(obj.sendParam(p, readParam(data, p), data, ctx)); return out.length > 0 && out.every((m) => m.length <= SHORT); } catch { return false; }
  };
  const ok = obj.params.filter((p) => !p.readOnly && !p.hidden && !p.dynamic && !p.after && !p.relayout && !p.send && !p.whole && p.kind !== 'char' && short(p));
  const usable = ok.filter((p) => { const r = paramRange(p); return r.max > r.min; });
  // spread over the object, one per byte
  const seen = new Set();
  const picked = [];
  const step = Math.max(1, Math.floor(usable.length / n));
  for (let i = 0; i < usable.length && picked.length < n; i += step) {
    const p = usable[i];
    if (seen.has(p.offset)) continue;
    seen.add(p.offset);
    picked.push(p);
  }
  return picked;
}

/** The value one step from the current one, inside the range (option lists: the next option). */
function nextValue(p, v) {
  if (p.options?.length) {
    const vals = p.options.map(([x]) => x);
    const i = vals.indexOf(v);
    return vals[i >= 0 && i + 1 < vals.length ? i + 1 : Math.max(0, i - 1)];
  }
  const { min, max } = paramRange(p);
  return v < max ? v + 1 : Math.max(min, v - 1);
}

/**
 * Run the test on device module g. onProgress(text). Returns {object, receiveBps, sendGap, runs:
 * [{gap, ok, total}], restored}. Throws when the device does not answer.
 */
export async function measureSpeed(g, { onProgress = () => {}, gaps = SPEED_GAPS } = {}) {
  const obj = speedObject(g.def);
  if (!obj) throw new Error(`The ${g.entry.model} editor has no edit buffer the test can use.`);
  if (!g.connected) throw new Error('Choose the MIDI ports on the Connect page first.');
  await g.client.drain();
  const ctx = g.ctx;
  const send = (bytes, at) => (at === undefined ? g.transport.send(bytes) : g.transport.send(bytes, at));
  // The time a device needs for messages it was sent: their bytes at DIN speed and its own pause after each (the
  // definition's gapAfter: an EX5 takes 0.3 s for a voice and answers no request meanwhile). Reads wait for it.
  const pauseAfter = (m) => { try { return Number(g.client.gapAfterFn?.(m)) || 0; } catch { return 0; } };
  const busyFor = (msgs, gap = 0) => msgs.reduce((t, m) => t + Math.max(gap, (m.length / 3125) * 1000 * 1.05 + pauseAfter(m)), 0);
  // a read-back the device does not answer (still busy, or a burst it choked on): asked once more after a pause;
  // still no answer counts as nothing taken (null) instead of ending the test
  const readBack = async () => {
    try { return await loadObject(g, obj); } catch (err) {
      if (!/no reply|within|timed? ?out/i.test(String(err?.message))) throw err;
      await sleep(1500);
      try { return await loadObject(g, obj); } catch { return null; }
    }
  };
  const restore = async () => {
    const msgs = asList(obj.sendAll.build(original, ctx)).map((m) => Uint8Array.from(m));
    for (const m of msgs) send(m);
    await sleep(Math.max(300, busyFor(msgs) + 100));
  };

  // 1. reply speed: time the bytes of a read
  onProgress(`Reading the ${obj.label}...`);
  let bytes = 0;
  const off = g.transport.on('sysex', (d) => { bytes += d.length; });
  const t0 = performance.now();
  let original;
  try { original = Uint8Array.from(await loadObject(g, obj)); } finally { off(); }
  const seconds = (performance.now() - t0) / 1000;
  const receiveBps = Math.round(bytes / Math.max(0.001, seconds));

  let params = testParams(obj, original, 16, ctx);
  // Which of them the device takes at all as it stands (an EX5 ignores changes to the elements its voice does not
  // have: 8 of 16 were never taken, at any pace): sent once, slowly, and read back; only those are timed.
  {
    onProgress('Checking which changes it takes...');
    const view = Uint8Array.from(original);
    const want = params.map((p) => { const v = nextValue(p, readParam(original, p)); writeParam(view, p, v); return [p, readParam(view, p)]; });
    for (const [p] of want) {
      const one = Uint8Array.from(original);
      writeParam(one, p, readParam(view, p));
      const msgs = asList(obj.sendParam(p, readParam(one, p), one, ctx)).map((m) => Uint8Array.from(m));
      for (const m of msgs) send(m);
      await sleep(Math.max(60, busyFor(msgs, 60)));
    }
    await sleep(300);
    const back = await readBack();
    await restore();
    const taken = back ? want.filter(([p, v]) => readParam(back, p) === v).map(([p]) => p) : [];
    if (taken.length < 2) throw new Error(`The ${g.entry.model} took ${taken.length ? 'only one' : 'none'} of the test changes to its ${obj.label.toLowerCase()} (sent slowly): check the mode it is in, then measure again.`);
    params = taken;
  }
  const runs = [];
  let sendGap = null;
  let bulkGap = null; // ms a whole buffer needs before the next message
  let bulkBytes = 0;
  try {
    for (const gap of gaps) {
      onProgress(`Sending ${params.length} changes ${gap} ms apart...`);
      const expected = new Map(params.map((p) => [p, nextValue(p, readParam(original, p))]));
      const msgs = [];
      for (const [p, v] of expected) {
        // each message as the editor sends it, for the value on its own
        const view = Uint8Array.from(original);
        writeParam(view, p, v);
        msgs.push(...asList(obj.sendParam(p, readParam(view, p), view, ctx)).map((m) => Uint8Array.from(m)));
      }
      const start = performance.now() + 20;
      msgs.forEach((m, i) => send(m, start + i * gap));
      await sleep(20 + Math.max(msgs.length * gap, busyFor(msgs, gap)) + 300);
      const back = await readBack();
      const ok = back ? [...expected].filter(([p, v]) => readParam(back, p) === v).length : 0;
      runs.push({ gap, ok, total: expected.size, ...(back ? {} : { noAnswer: true }) });
      // put it back before the next burst
      await restore();
      if (ok === expected.size) { sendGap = gap; break; }
    }
    // long messages: the whole buffer three times back to back (each with one more change), then a
    // parameter change; all of it must be there when read back. Passing means a long message needs no
    // wait for its bytes to go out (USB), so the queue stops allowing DIN-MIDI time after it.
    // (the gap after each whole buffer: shrinking until something is lost)
    for (const gap of sendGap === null ? [] : BULK_GAPS) {
      onProgress(`Sending the whole buffer three times, ${gap} ms apart...`);
      const d = Uint8Array.from(original);
      const want = [];
      const start = performance.now() + 20;
      let at = start;
      for (let k = 0; k < 3 && k < params.length - 1; k++) {
        const p = params[k];
        writeParam(d, p, nextValue(p, readParam(original, p)));
        want.push([p, readParam(d, p)]);
        for (const m of asList(obj.sendAll.build(Uint8Array.from(d), ctx))) { bulkBytes = m.length; send(Uint8Array.from(m), at); at += Math.max(gap, sendGap); }
      }
      const last = params[params.length - 1];
      const view = Uint8Array.from(d);
      writeParam(view, last, nextValue(last, readParam(original, last)));
      want.push([last, readParam(view, last)]);
      for (const m of asList(obj.sendParam(last, readParam(view, last), view, ctx))) send(Uint8Array.from(m), at);
      // the device takes the whole buffers one after the other: wait for that (each one's bytes and its own pause)
      const bulk = asList(obj.sendAll.build(Uint8Array.from(d), ctx)).map((m) => Uint8Array.from(m));
      await sleep(Math.max(at - performance.now(), busyFor([...bulk, ...bulk, ...bulk])) + 600);
      const back = await readBack();
      const ok = back ? want.filter(([p, v]) => readParam(back, p) === v).length : 0;
      runs.push({ gap, ok, total: want.length, bulk: true, ...(back ? {} : { noAnswer: true }) });
      await restore();
      await sleep(Math.max(0, gap - 300));
      if (ok === want.length) { bulkGap = gap; break; }
    }
  } finally {
    // restore and confirm
    onProgress(`Restoring the ${obj.label}...`);
    await restore();
  }
  const after = await readBack();
  if (!after) throw new Error(`The ${g.entry.model} did not answer after the test: its ${obj.label.toLowerCase()} was sent back as it was; read it again on its page.`);
  const restored = params.every((p) => readParam(after, p) === readParam(original, p));
  // every byte compared too (a device may keep status bytes of its own, e.g. an "edited" flag)
  const diff = [];
  for (let i = 0; i < Math.max(original.length, after.length); i++) if (original[i] !== after[i]) diff.push(i);
  // the pace whole buffers were taken at, as bytes/s: the queue waits (bytes / sendBps) after a long
  // message; back to back (0 ms) means no wait at all (a link faster than DIN MIDI)
  const sendBps = bulkGap === null ? null : bulkGap === 0 ? 1000000 : Math.round(bulkBytes / (bulkGap / 1000));
  return { object: obj.label, receiveBps, sendBps, bulkGap, bytes, seconds, sendGap, runs, restored, diff, params: params.length };
}
