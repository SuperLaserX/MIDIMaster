// The unit's answer to a Store or a whole Send (definitions with def.refusal, fulldump.js): when it says no, the person is told
// its reason, and the store does not count as done. Nothing is sent again by itself.
import { toast } from '../../core/ui/dom.js';

let stores = 0;
/** True while the answer to a Store is waited for: a definition then neither tells its refusal itself nor sends anything again. */
export const storeWatched = () => stores > 0;

/**
 * Listen for the answer to the messages `out`, from now on. settle: ms in which a good answer after a refusal cancels it (a
 * definition that puts the unit into the right mode and sends the edit buffer again).
 * Returns { expects: the unit answers these messages (def.awaitOnSend), sent(): they are out, the waiting time starts,
 * done: a Promise of the reason, or null }.
 */
export function watchAnswer(g, out, { settle = 0, store = false, ms = 3000 } = {}) {
  const def = g.def;
  if (!def?.refusal || !g.transport?.on || g.transport.input === null) return { expects: false, sent() {}, done: Promise.resolve(null) };
  const waits = out.map((m) => { try { return def.awaitOnSend?.(Uint8Array.from(m), g.ctx) || null; } catch { return null; } }).filter(Boolean);
  const expects = waits.length > 0;
  const most = Math.min(8000, waits.reduce((n, w) => Math.max(n, w.timeout ?? 5000), ms));
  let finish;
  const done = new Promise((resolve) => {
    let timer = null, over = false, no = null;
    if (store) stores++;
    const off = g.transport.on('sysex', (raw) => {
      let why = null;
      try { why = def.refusal(raw, g.ctx) || null; } catch { why = null; }
      if (why) {
        no = why;
        if (!settle) finish(no); else { clearTimeout(timer); timer = setTimeout(() => finish(no), settle); }
        return;
      }
      const w = waits[0];
      let good = false;
      try { good = !!w && w.answer(raw) && (!w.ok || w.ok(raw)); } catch { good = false; }
      if (!good) return;
      waits.shift();
      if (no || !waits.length) finish(null);
    });
    const closed = g.on?.('destroyed', () => finish(null));
    finish = (why) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      off?.();
      closed?.();
      if (store) setTimeout(() => { stores--; }, 50); // (the definition may hear the same message after this)
      resolve(why);
    };
    finish.start = () => { if (!over && !timer) timer = setTimeout(() => finish(no), most); };
  });
  return { expects, sent: () => finish.start(), done };
}

/**
 * A Store: `send()` sends the messages `out`; what: the slot, for the message. True when the unit took it, or says nothing
 * (as before); false when it refused: the person has been told. A unit that never says "done" is not waited for: a refusal
 * that comes is told then.
 */
export async function sendStore(g, out, send, what) {
  const w = watchAnswer(g, out, { store: true });
  const tell = (why) => { if (why) toast(`The ${g.entry.model} refused to store into ${what}: ${why}.`, 'bad'); return !why; };
  try { await send(); } finally { w.sent(); }
  if (!w.expects) { w.done.then(tell); return true; }
  const why = await Promise.race([w.done, new Promise((r) => setTimeout(() => r(undefined), 3000))]);
  if (why === undefined) { w.done.then(tell); return true; }
  return tell(why);
}

/** A whole Send: a refusal is told as a failed send (the page's head shows it, with its "Try again"). */
export function tellRefusedSend(g, out) {
  const w = watchAnswer(g, out, { settle: 1500 });
  w.done.then((why) => { if (!why || g.destroyed) return; g.sendFailed = true; g.error(new Error(`The ${g.entry.model} refused it: ${why}.`), 'Send'); });
  return w;
}
