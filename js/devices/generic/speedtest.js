// Measure how fast a device really takes and sends MIDI, instead of assuming 1980s DIN MIDI (31250
// baud, about 3125 bytes/s, and a gap after every SysEx message). A device on USB MIDI can often take
// messages back to back; an old one may need time to process each.
//
// The method is the first one the editor can use (speedPlan):
//  edit    an edit buffer (speedObject: an object that is read, sent whole and sent a parameter at a time):
//          1. Reply speed: the edit buffer is read and its bytes timed (request to last byte: a lower bound of
//             what the link carries, with the device's own turnaround in it).
//          2. Send speed: bursts of parameter changes (one per parameter, each to a new value) go out at
//             shrinking gaps; after each burst the edit buffer is read back and every change checked. The
//             smallest gap with nothing lost is the device's pace.
//          3. Whole buffers: three back to back (each with one more change), then a change; the smallest gap
//             between them with nothing lost (bulkGap). Then the same once more with the read right behind them:
//             its answer holds the last change only once the device has taken them all, so their bytes over that
//             time (less a read's own) is how fast it takes long messages (intakeBps).
//          4. The edit buffer is sent back as it was and read again to confirm.
//  target  the same on a part the definition declares safe to write (def.speedTest.target): a temporary
//          patch's common block, a value with no audible effect. Read, changed, put back. When it is a part read on
//          its own, the whole object (if read when the device connects) is read once too, for the reply speed.
//  whole   a target whose changes are each a whole write (no short parameter messages: an M1 program sent to its
//          edit buffer): four whole writes (each with one more change) at shrinking gaps, read back, put back. The
//          pace between them is both the send gap and the bulk gap.
//  slot    a user memory slot (def.speedTest.slot; opt-in, for a unit whose writes go to memory only): read and
//          kept first (also in the device's settings, speedBackup, until it is back: a test cut short is put back
//          by the next one or the card's Put it back), then as `whole`, then written back and read again.
//  read    read only (def.speedTest.read): nothing is written. A small request (the identity request when the
//          device answered it, or the definition's probe) goes out in bursts of six at shrinking gaps; the smallest
//          gap with no reply lost is the pace (sendGap). A larger read (dump) times the reply speed.
//
// def.speedTest.only: true  never the edit method, even when an object would allow it (it would change stored data).
// def.speedTest (opt-in, for an editor without an edit buffer the first method can use; the Connect page's card,
// views/intro.js):
//   target: {object, label?, read?(api) -> data, write?(data, ctx) -> msgs, params?(p) -> bool, whole?: true}
//     object   the key of the object whose parameters (each p.send, else the object's sendParam) and whole send
//              (sendAll) are used
//     read     a quick read of part of it (offsets as in the object's data; default: the object's own read)
//     write    puts read's data back (default: the object's sendAll)
//     params   which parameters may move (default: every plain one inside the data read; never the name)
//     whole    every change is the whole target written (the object has no short parameter messages)
//   slot: {object, bank, index, label?, write?(data, ctx) -> msgs}
//     a user slot of that object, read with its slots.fetch and written with write (default: slots.store)
//   read: true | {probe?: {label, bytes(ctx), match(raw)}, dump?: object key, needs?}
//     probe    a small request the device answers (default: the identity request, when it answers that)
//     dump     the object whose read times the reply speed (default: the largest object read when it connects)
//     needs    what the connection must carry for it (def.link; default: the dump object's)
// The result is kept with the device's settings (speed: {sendGap, receiveBps, sendBps, bulkGap, intakeBps, method,
// measured, object, port}) and used by its request queue (generic/module.js clientSettings) and by the Branch
// Library's sends (views/librarian.js, sendPaceBps).

import { readParam, writeParam, paramRange, byteLength } from '../../core/model/memmap.js';
import { loadObject, canFetch, asList, objectApi } from './objects.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SPEED_GAPS = [0, 2, 5, 10, 20, 50, 100, 200];
export const BULK_GAPS = [0, 20, 50, 100, 200, 400, 800];
/** Read only: request bursts from slow to fast, until a reply is lost. */
export const REQUEST_GAPS = [200, 100, 50, 20, 10, 5, 2, 0];
const BURST = 6; // requests per burst (read only)
const WHOLE = 4; // whole writes per burst
const SHORT = 32; // a parameter change: a message this long at most (a longer one is the whole object sent again)

/** What each method is called on the card. */
export const METHOD_NAMES = { edit: 'edit buffer', target: 'safe target', whole: 'whole writes', slot: 'user slot', read: 'requests only' };

// plain parameters only: none that changes others (after, relayout), depends on others (dynamic), is sent as the whole
// object (whole) or is a name character
const plain = (p) => !p.readOnly && !p.hidden && !p.dynamic && !p.after && !p.relayout && !p.whole && p.kind !== 'char';
const movable = (p) => { const r = paramRange(p); return r.max > r.min; };
const u8 = (m) => Uint8Array.from(m);
/** "Program A58" -> "program A58" (a label inside a sentence). */
export const lowerFirst = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : '');
const objectOf = (def, key) => (def?.objects || []).find((o) => o.key === key) || null;

/** The object a speed test uses: readable, with a whole-object send and parameters sent one by one. None with
 *  def.speedTest.only: then the declared method and no other (a unit whose edits go into the user's project). */
export function speedObject(def) {
  if (def?.speedTest?.only) return null;
  return (def?.objects || []).find((o) => canFetch(o) && o.sendAll && o.sendParam && !o.notLive && testParams(o, o.init()).length >= 4) || null;
}

/**
 * How the Measure speed card can measure this editor's device: {method, label, obj, needs} (method: edit | target |
 * whole | slot | read; needs: what the connection must carry, def.link), or null. The edit buffer first, then what the
 * definition declares (def.speedTest).
 */
export function speedPlan(def) {
  const obj = speedObject(def);
  if (obj) return { method: 'edit', label: obj.label, obj, needs: obj.needs };
  const st = def?.speedTest;
  if (!st) return null;
  if (st.target) {
    const o = objectOf(def, st.target.object);
    if (o) return { method: st.target.whole ? 'whole' : 'target', label: st.target.label || o.label, obj: o, needs: o.needs };
  }
  if (st.slot) {
    const o = objectOf(def, st.slot.object);
    if (o?.slots?.fetch) return { method: 'slot', label: st.slot.label || slotLabel(o, st.slot), obj: o, needs: o.slots.storeNeeds ?? o.slots.needs ?? o.needs };
  }
  if (st.read) {
    const r = st.read === true ? {} : st.read;
    const o = r.dump ? objectOf(def, r.dump) : dumpObject(def);
    return { method: 'read', label: r.probe?.label || 'identity request', obj: o, needs: r.needs ?? o?.needs };
  }
  return null;
}

const slotLabel = (o, s) => `${o.slots.label ? `${lowerFirst(o.slots.label.replace(/s$/, ''))} ` : ''}${o.slots.slotLabel?.(s.bank, s.index) ?? s.index + 1}`;
// read only: the reply speed comes from an object read when the device connects (that read is known to change nothing):
// the largest, so the time is the bytes' more than the device's turnaround
const dumpObject = (def) => (def?.objects || []).filter((o) => o.autoLoad && canFetch(o)).sort((a, b) => (b.size || 0) - (a.size || 0))[0] || null;

/** Spread up to n parameters over the data, one per byte (idOf: what counts as the same place). */
function spread(list, n, idOf = (p) => p.offset) {
  const seen = new Set();
  const picked = [];
  const step = Math.max(1, Math.floor(list.length / n));
  for (let i = 0; i < list.length && picked.length < n; i += step) {
    const p = list[i];
    if (seen.has(idOf(p))) continue;
    seen.add(idOf(p));
    picked.push(p);
  }
  return picked;
}

/** Up to n parameters that can each be moved by one step and sent alone, as a short parameter change. */
function testParams(obj, data, n = 16, ctx = { deviceId: 0, channel: 0 }) {
  // none with a message of its own (send); and none sent as the whole object (whole, or a long message: an EX5 element
  // switch sends the whole voice, which the unit then needs half a second to take: the user, 2026-12-02, the test failed)
  const short = (p) => {
    try { const out = asList(obj.sendParam(p, readParam(data, p), data, ctx)); return out.length > 0 && out.every((m) => m.length <= SHORT); } catch { return false; }
  };
  return spread(obj.params.filter((p) => plain(p) && !p.send && short(p)).filter(movable), n);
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

// ------------------------------------------------------------------ what a write test changes
// {method, label, obj, read() -> data, write(data) -> msgs (the whole target), change(p, v, data) -> msgs | null (a
// short change; null: whole writes only), params(data, n) -> [p], slot?}

function editTarget(g, obj) {
  const ctx = g.ctx;
  return {
    method: 'edit', label: obj.label, obj,
    read: () => loadObject(g, obj),
    write: (d) => asList(obj.sendAll.build(d, ctx)),
    change: (p, v, d) => asList(obj.sendParam(p, v, d, ctx)),
    params: (data, n) => testParams(obj, data, n, ctx),
  };
}

/** Parameters of a declared target: plain, inside the data read, short when sent alone (unless whole). */
function targetParams(obj, data, n, { filter, change, full }) {
  const inside = (p) => full || (!p.get && p.offset != null && p.offset + byteLength(p) <= data.length);
  const short = (p) => {
    if (!change) return true;
    try { const out = change(p, readParam(data, p), data); return out.length > 0 && out.every((m) => m.length <= SHORT); } catch { return false; }
  };
  // a parameter with its own get / set (bit-packed: the Sequential programs) may live anywhere: one of its own
  return spread(obj.params.filter((p) => plain(p) && inside(p) && (!filter || filter(p)) && movable(p) && short(p)), n, (p) => (p.get ? p.key : p.offset));
}

function declaredTarget(g, def) {
  const t = def.speedTest.target;
  const obj = objectOf(def, t.object);
  const ctx = g.ctx;
  const api = objectApi(g, obj);
  const change = t.whole ? null : (p, v, d) => asList(p.send ? p.send(v, ctx, d) : obj.sendParam?.(p, v, d, ctx));
  return {
    method: t.whole ? 'whole' : 'target', label: t.label || obj.label, obj,
    read: async () => Uint8Array.from(t.read ? await t.read(api) : await loadObject(g, obj)),
    // a small read times the device's turnaround more than the link: the whole object, read when the device connects
    // anyway, times the reply speed
    replyRead: t.read && obj.autoLoad && canFetch(obj) ? () => loadObject(g, obj) : null,
    write: (d) => asList(t.write ? t.write(d, ctx) : obj.sendAll.build(d, ctx)),
    change,
    params: (data, n) => targetParams(obj, data, n, { filter: t.params, change, full: !t.read }),
  };
}

function slotTarget(g, def) {
  const s = def.speedTest.slot;
  const obj = objectOf(def, s.object);
  const ctx = g.ctx;
  const api = objectApi(g, obj);
  return {
    method: 'slot', label: s.label || slotLabel(obj, s), obj, slot: { bank: s.bank, index: s.index },
    read: async () => Uint8Array.from(await obj.slots.fetch(api, s.bank, s.index)),
    write: (d) => asList(s.write ? s.write(d, ctx) : obj.slots.store(s.bank, s.index, ctx, d)),
    change: null,
    params: (data, n) => targetParams(obj, data, n, { filter: null, change: null, full: true }),
  };
}

// ------------------------------------------------------------------ a slot's copy, kept until it is back
/** The copy of a user slot a speed test kept and did not put back (it was cut short), or null. */
export const pendingBackup = (g) => g.host?.device?.value?.speedBackup || null;
const keepBackup = (g, t, data) => g.host?.device?.update?.({ speedBackup: { object: t.obj.key, bank: t.slot.bank, index: t.slot.index, label: t.label, data: Array.from(data), at: Date.now() } });
const dropBackup = (g) => { if (pendingBackup(g)) g.host.device.update({ speedBackup: null }); };

/** Put back the slot a cut-short test left changed: written and read back. True when it reads back equal. */
export async function putBackBackup(g) {
  const b = pendingBackup(g);
  if (!b) return true;
  const obj = objectOf(g.def, b.object);
  if (!obj?.slots) { dropBackup(g); return true; }
  const s = g.def.speedTest?.slot;
  const data = Uint8Array.from(b.data);
  const msgs = asList(s?.object === b.object && s.write ? s.write(data, g.ctx) : obj.slots.store(b.bank, b.index, g.ctx, data)).map(u8);
  for (const m of msgs) await g.client.send(m);
  await g.client.drain();
  await sleep(500);
  const back = Uint8Array.from(await obj.slots.fetch(objectApi(g, obj), b.bank, b.index));
  const same = back.length === data.length && back.every((x, i) => x === data[i]);
  if (same) dropBackup(g);
  return same;
}

// ------------------------------------------------------------------ helpers shared by the methods
const noReply = (err) => /no reply|within|timed? ?out/i.test(String(err?.message));

function tools(g) {
  const send = (bytes, at) => (at === undefined ? g.transport.send(bytes) : g.transport.send(bytes, at));
  // The time a device needs for messages it was sent: their bytes at DIN speed and its own pause after each (the
  // definition's gapAfter: an EX5 takes 0.3 s for a voice and answers no request meanwhile). Reads wait for it.
  const pauseAfter = (m) => { try { return Number((g.client.ownPause || g.client.gapAfterFn)?.(m)) || 0; } catch { return 0; } };
  const busyFor = (msgs, gap = 0) => msgs.reduce((t, m) => t + Math.max(gap, (m.length / 3125) * 1000 * 1.05 + pauseAfter(m)), 0);
  return { send, pauseAfter, busyFor };
}

/** A small request the device answers ({label, bytes, match}): the definition's probe, else identity if it answered. */
function probeOf(g) {
  const r = g.def?.speedTest?.read;
  if (r && r !== true && r.probe) return { label: r.probe.label || 'request', bytes: u8(r.probe.bytes(g.ctx)), match: r.probe.match };
  if (g.identityReply) return { label: 'identity request', bytes: Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]), match: (raw) => raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 };
  return null;
}

/** Send `bytes` at `at` and resolve with {at: the performance.now() time its answer arrived, bytes: its length} (null:
 *  none within timeout). */
function answerTime(g, probe, at, timeout) {
  return new Promise((resolve) => {
    const off = g.transport.on('sysex', (raw) => { if (probe.match(raw)) { off(); clearTimeout(timer); resolve({ at: performance.now(), bytes: raw.length }); } });
    const timer = setTimeout(() => { off(); resolve(null); }, Math.max(0, at - performance.now()) + timeout);
    if (at > performance.now() + 1) g.transport.send(probe.bytes, at); else g.transport.send(probe.bytes);
  });
}

/** Time a read: {data, bytes, seconds} (bytes: every SysEx byte that arrived meanwhile). */
async function timedRead(g, read) {
  let bytes = 0;
  const off = g.transport.on('sysex', (d) => { bytes += d.length; });
  const t0 = performance.now();
  let data;
  try { data = await read(); } finally { off(); }
  return { data, bytes, seconds: (performance.now() - t0) / 1000 };
}

// ------------------------------------------------------------------ the test
/**
 * Run the test on device module g. onProgress(text). Returns {method, object, receiveBps, sendGap, sendBps, bulkGap,
 * intakeBps, runs: [{gap, ok, total}], restored, diff, params, bytes, seconds}. Throws when the device does not answer.
 */
export async function measureSpeed(g, { onProgress = () => {}, gaps = SPEED_GAPS } = {}) {
  const plan = speedPlan(g.def);
  if (!plan) throw new Error(`The ${g.entry.model} editor has nothing the test can use.`);
  if (!g.connected) throw new Error('First select the MIDI ports on the Connect page.');
  if (g.job) throw new Error(`Wait for the ${g.job.title.toLowerCase()} to finish, then measure.`);
  // the reads made when the device connects first (a JV-2080's board search puts its temporary patch back at the end)
  if (g.loadingStandard) {
    onProgress('Waiting for the reads made when it connected...');
    while (g.loadingStandard) await sleep(100);
  }
  await g.client.drain();
  if (plan.method === 'read') return measureRead(g, plan, { onProgress });
  const t = plan.method === 'edit' ? editTarget(g, plan.obj) : plan.method === 'slot' ? slotTarget(g, g.def) : declaredTarget(g, g.def);
  if (t.slot && pendingBackup(g)) {
    onProgress('Putting back the slot an earlier test left...');
    if (!(await putBackBackup(g))) throw new Error(`${pendingBackup(g).label} did not read back as the copy that the earlier test kept. Check it on the ${g.entry.model}. The copy is kept.`);
  }
  return measureWrite(g, t, { onProgress, gaps });
}

async function measureWrite(g, t, { onProgress, gaps }) {
  const { send, busyFor } = tools(g);
  // a read-back the device does not answer (still busy, or a burst it choked on): asked once more after a pause;
  // still no answer counts as nothing taken (null) instead of ending the test
  const readBack = async () => {
    try { return await t.read(); } catch (err) {
      if (!noReply(err)) throw err;
      await sleep(1500);
      try { return await t.read(); } catch (again) { if (again?.cancelled) throw again; return null; }
    }
  };
  // write messages one after the other, each when the device has taken the one before (slowly)
  const writeSlowly = async (msgs) => {
    let at = performance.now() + 5;
    for (const m of msgs) { send(m, at); at += Math.max(60, busyFor([m], 60)); }
    await sleep(Math.max(0, at - performance.now()));
  };
  let original;
  const restore = async () => {
    const msgs = t.write(original).map(u8);
    if (t.change) { for (const m of msgs) send(m); await sleep(Math.max(300, busyFor(msgs) + 100)); } else { await writeSlowly(msgs); await sleep(300); }
  };

  // 1. reply speed: time the bytes of a read
  // how the texts name it: "the kit", "program 99" (a slot)
  const it = `${t.slot ? '' : 'the '}${lowerFirst(t.label)}`;
  onProgress(`Reading ${it}...`);
  const first = await timedRead(g, t.read);
  original = Uint8Array.from(first.data);
  const readSeconds = first.seconds; // a read's own time (the timed run below takes it off)
  let { bytes, seconds } = first;
  if (t.slot) keepBackup(g, t, original);
  if (t.replyRead) {
    onProgress(`Reading the ${lowerFirst(t.obj.label)}...`);
    const whole = await timedRead(g, t.replyRead);
    if (whole.bytes > bytes) ({ bytes, seconds } = whole);
  }
  const receiveBps = Math.round(bytes / Math.max(0.001, seconds));

  let params = t.params(original, t.change ? 16 : 8);
  // Which of them the device takes at all as it stands (an EX5 ignores changes to the elements its voice does not
  // have: 8 of 16 were never taken, at any pace): sent once, slowly, and read back; only those are timed.
  {
    onProgress('Checking which changes it takes...');
    const view = Uint8Array.from(original);
    const want = params.map((p) => { writeParam(view, p, nextValue(p, readParam(original, p))); return [p, readParam(view, p)]; });
    if (t.change) {
      for (const [p] of want) {
        const one = Uint8Array.from(original);
        writeParam(one, p, readParam(view, p));
        const msgs = t.change(p, readParam(one, p), one).map(u8);
        for (const m of msgs) send(m);
        await sleep(Math.max(60, busyFor(msgs, 60)));
      }
    } else await writeSlowly(t.write(view).map(u8));
    await sleep(300);
    const back = await readBack();
    await restore();
    const taken = back ? want.filter(([p, v]) => readParam(back, p) === v).map(([p]) => p) : [];
    if (taken.length < 2) throw new Error(`The ${g.entry.model} took ${taken.length ? 'only one' : 'none'} of the test changes to ${it} (sent slowly): check the mode it is in, then measure again.`);
    params = taken;
  }
  const runs = [];
  let sendGap = null;
  let bulkGap = null; // ms a whole buffer needs before the next message
  let bulkBytes = 0;
  let intakeBps = null;
  try {
    // short changes (not for whole targets: their changes are the whole writes below)
    for (const gap of t.change ? gaps : []) {
      onProgress(`Sending ${params.length} changes ${gap} ms apart...`);
      const expected = new Map(params.map((p) => [p, nextValue(p, readParam(original, p))]));
      const msgs = [];
      for (const [p, v] of expected) {
        // each message as the editor sends it, for the value on its own
        const view = Uint8Array.from(original);
        writeParam(view, p, v);
        msgs.push(...t.change(p, readParam(view, p), view).map(u8));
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
    // long messages: whole buffers back to back (each with one more change), then (short changes) a parameter change;
    // all of it must be there when read back. Passing means a long message needs no wait for its bytes to go out
    // (USB), so the queue stops allowing DIN-MIDI time after it. (The gap after each whole buffer: shrinking until
    // something is lost.)
    const count = t.change ? Math.min(3, params.length - 1) : Math.min(WHOLE, params.length);
    const burst = (gap) => {
      const d = Uint8Array.from(original);
      const want = [];
      const sent = [];
      const start = performance.now() + 20;
      let at = start;
      for (let k = 0; k < count; k++) {
        const p = params[k];
        writeParam(d, p, nextValue(p, readParam(original, p)));
        want.push([p, readParam(d, p)]);
        for (const m of t.write(Uint8Array.from(d)).map(u8)) { sent.push(m); send(m, at); at += Math.max(gap, sendGap ?? 0); }
      }
      const whole = sent.length;
      if (t.change) {
        const last = params[params.length - 1];
        const view = Uint8Array.from(d);
        writeParam(view, last, nextValue(last, readParam(original, last)));
        want.push([last, readParam(view, last)]);
        for (const m of t.change(last, readParam(view, last), view).map(u8)) { sent.push(m); send(m, at); }
      }
      return { want, sent, start, at, whole };
    };
    const allThere = (back, want) => (back ? want.filter(([p, v]) => readParam(back, p) === v).length : 0);
    for (const gap of t.change && sendGap === null ? [] : BULK_GAPS) {
      onProgress(`Sending ${t.change ? 'the whole buffer' : it} ${count} times, ${gap} ms apart...`);
      const { want, sent, start, at, whole } = burst(gap);
      // the device takes the whole buffers one after the other: wait for that (each one's bytes and its own pause)
      await sleep(Math.max(0, Math.max(at - performance.now(), start + busyFor(sent) - performance.now())) + 600);
      const back = await readBack();
      const ok = allThere(back, want);
      runs.push({ gap, ok, total: want.length, bulk: true, ...(back ? {} : { noAnswer: true }) });
      await restore();
      await sleep(Math.max(0, gap - 300));
      if (ok === want.length) {
        bulkGap = gap;
        // the average message of a whole write (the last may be a short remainder)
        bulkBytes = Math.round(sent.slice(0, whole).reduce((a, m) => a + m.length, 0) / Math.max(1, whole));
        break;
      }
    }
    // How fast it takes long messages: the same burst with the read right behind it (not after the time the bytes
    // take at DIN speed). The answer holds the last change only once the device has taken everything before the
    // request, so the burst's bytes over (that time less a read's own) is its intake. A read that does not show it
    // (no answer in time, or answered before taking the burst) measures nothing.
    if (bulkGap !== null) {
      onProgress('Timing whole writes...');
      const { want, sent, start, at } = burst(bulkGap);
      await sleep(Math.max(0, at - performance.now()));
      let back = null;
      try { back = await t.read(); } catch (err) { if (err?.cancelled) throw err; back = null; }
      const ms = performance.now() - start - readSeconds * 1000;
      const total = sent.reduce((a, m) => a + m.length, 0);
      const ok = allThere(back, want);
      runs.push({ gap: bulkGap, ok, total: want.length, bulk: true, timed: true, ...(back ? {} : { noAnswer: true }) });
      if (ok === want.length) intakeBps = Math.min(1000000, Math.round(total / (Math.max(1, ms) / 1000)));
      else await sleep(Math.max(0, start + busyFor(sent) - performance.now()) + 1500); // a late answer goes by before the restore
      await restore();
    }
    if (!t.change) sendGap = bulkGap; // whole writes: every change is one
  } finally {
    // restore and confirm
    onProgress(`Restoring ${it}...`);
    await restore();
  }
  const after = await readBack();
  if (!after) throw new Error(`The ${g.entry.model} did not answer after the test: ${it} was sent back as it was; read it again${t.slot ? ' (the copy is kept: Put it back on the Connect page)' : ' on its page'}.`);
  const restored = params.every((p) => readParam(after, p) === readParam(original, p));
  // every byte compared too (a device may keep status bytes of its own, e.g. an "edited" flag)
  const diff = [];
  for (let i = 0; i < Math.max(original.length, after.length); i++) if (original[i] !== after[i]) diff.push(i);
  if (t.slot && restored && !diff.length) dropBackup(g);
  // the pace whole buffers were taken at, as bytes/s: the queue waits (bytes / sendBps) after a long
  // message; back to back (0 ms) means no wait at all (a link faster than DIN MIDI)
  const sendBps = bulkGap === null ? null : bulkGap === 0 ? 1000000 : Math.round(bulkBytes / (bulkGap / 1000));
  return { method: t.method, object: t.label, receiveBps, sendBps, bulkGap, intakeBps, bytes, seconds, sendGap, runs, restored, diff, params: params.length, ...(t.slot ? { slot: t.slot } : {}) };
}

/** Read only: request bursts at shrinking gaps (the pace), and a larger read (the reply speed). Nothing is written. */
async function measureRead(g, plan, { onProgress }) {
  if (!g.identityReply && !g.def?.speedTest?.read?.probe) {
    onProgress('Identity request...');
    await g.identify?.();
  }
  const probe = probeOf(g);
  const runs = [];
  let receiveBps = null;
  let bytes = 0;
  let seconds = 0;
  // the reply speed: a read the editor makes anyway when the device connects
  if (plan.obj && g.can?.(plan.obj.needs) !== false) {
    onProgress(`Reading the ${plan.obj.label}...`);
    try {
      const r = await timedRead(g, () => loadObject(g, plan.obj));
      ({ bytes, seconds } = r);
      receiveBps = Math.round(bytes / Math.max(0.001, seconds));
    } catch (err) { if (!probe || err?.cancelled) throw err; }
  }
  if (!probe && receiveBps === null) throw new Error(`The ${g.entry.model} did not answer.`);
  let sendGap = null;
  if (probe) {
    // one alone first: its turnaround, and the window a burst's answers get
    const s = performance.now();
    const one = await answerTime(g, probe, s, 2000);
    if (one === null) throw new Error(`The ${g.entry.model} did not answer the ${probe.label}.`);
    const turn = one.at - s;
    // no object to read: a long answer (a preset) times the reply speed itself
    if (receiveBps === null && one.bytes >= 100) { bytes = one.bytes; seconds = turn / 1000; receiveBps = Math.round(bytes / Math.max(0.001, seconds)); }
    for (const gap of REQUEST_GAPS) {
      onProgress(`Sending ${BURST} requests ${gap} ms apart...`);
      let got = 0;
      let last = 0;
      const start = performance.now() + 20;
      const off = g.transport.on('sysex', (raw) => { if (probe.match(raw)) { got++; last = performance.now(); } });
      for (let i = 0; i < BURST; i++) g.transport.send(probe.bytes, start + i * gap);
      // every answer within its turn after the last request, with room for answers queued behind each other
      const window = BURST * gap + BURST * turn + 800;
      const t0 = performance.now();
      while (got < BURST && performance.now() - t0 < window) await sleep(20);
      await sleep(Math.min(300, turn + 100)); // late ones (more answers than requests: an echo through a merge)
      off();
      runs.push({ gap, ok: Math.min(got, BURST), total: BURST, ms: got ? Math.round(last - start) : null });
      if (got < BURST) break;
      sendGap = gap;
      await sleep(200);
    }
  }
  return { method: 'read', object: plan.obj?.label || null, probe: probe?.label || null, receiveBps, sendBps: null, bulkGap: null, intakeBps: null, bytes, seconds, sendGap, runs, restored: true, diff: [], params: 0 };
}

// ------------------------------------------------------------------ the result in words (the card, views/intro.js)
const bps = (n) => (n >= 1000000 ? 'no wait' : n >= 10000 ? `${Math.round(n / 1000)} KB/s` : `${n} B/s`);

/** The Measure speed button's tooltip: what the method does to the device. */
export function planTitle(plan) {
  const lead = 'Finds the fastest pace this port takes: ';
  const label = lowerFirst(plan.label);
  switch (plan.method) {
    case 'edit': return `${lead}the test sends changes to the ${label} edit buffer at shrinking gaps and reads them back. Then it puts the edit buffer back. It stores nothing in memory.`;
    case 'target': return `${lead}the test sends changes to the ${label} at shrinking gaps and reads them back. Then it puts the ${label} back as it was. It stores nothing in memory.`;
    case 'whole': return `${lead}the test sends the whole ${label} at shrinking gaps and reads it back. Then it puts it back as it was. It stores nothing in memory.`;
    case 'slot': return `${lead}the test asks first. It reads ${label} and keeps a copy. It stores ${label} at shrinking gaps and reads it back. Then it stores the copy again and checks it.`;
    default: return `Finds the pace this port takes and changes nothing: the test sends small requests (${label}) in bursts at shrinking gaps and counts the answers${plan.obj ? `. It also times a read of the ${lowerFirst(plan.obj.label)}` : ''}.`;
  }
}

/** One plain line for a kept measurement (speed: the device's settings), and its details for a tooltip. */
export function speedSummary(sp) {
  if (!sp) return null;
  const what = lowerFirst(sp.object);
  const how = {
    edit: `changes to the ${what || 'edit buffer'}, read back`,
    target: `changes to the ${what}, read back`,
    whole: `whole ${what} writes, read back`,
    slot: `writes to ${what}, kept and put back`,
    read: 'requests only, nothing written',
  }[sp.method || 'edit'];
  const parts = [];
  if (sp.sendGap != null) parts.push(sp.method === 'read' ? `requests ${sp.sendGap} ms apart all answered` : `${sp.sendGap} ms between messages`);
  if (sp.receiveBps) parts.push(`replies ${bps(sp.receiveBps)}`);
  if (sp.bulkGap != null && sp.method !== 'whole' && sp.method !== 'slot') parts.push(sp.bulkGap === 0 ? 'whole sounds back to back' : `whole sounds ${sp.bulkGap} ms apart`);
  if (sp.intakeBps) parts.push(`long messages ${bps(sp.intakeBps)}`);
  const line = `By ${how}: ${parts.join(', ') || 'nothing measured'}.`;
  const title = [
    `Method: ${METHOD_NAMES[sp.method || 'edit']}${sp.object ? ` (${sp.object})` : ''}.`,
    sp.sendGap != null ? `Send gap ${sp.sendGap} ms: the smallest gap between messages with nothing lost${sp.method === 'read' ? ' (here: requests, the pace it takes messages at)' : ''}.` : '',
    sp.receiveBps ? `Reply speed ${sp.receiveBps} bytes/s (a read timed from request to last byte).` : '',
    sp.bulkGap != null ? `Whole writes ${sp.bulkGap} ms apart all taken.` : '',
    sp.intakeBps ? `Long messages: ${sp.intakeBps >= 1000000 ? 'taken as fast as they arrive' : `${sp.intakeBps} bytes/s taken`} (whole writes with a read right behind them); the Branch Library sends at this pace when it is faster than the reply speed.` : '',
  ].filter(Boolean).join(' ');
  return { line, title };
}

/**
 * Bytes per second the Branch Library paces a long message by: the request queue's (the measured send pace, else the
 * reply speed, else DIN MIDI), or the intake a speed test measured when that is faster.
 */
export function sendPaceBps(g) {
  const base = g.client.s.bytesPerSecond;
  const sp = g.measuredSpeed?.();
  return Math.max(base, sp?.intakeBps || 0);
}
