// What a store replaces is read first and goes into the Branch Library; "Put back" stores it again.
import { startTransfer } from '../generic/dumpjob.js';

/** unit: the name of the unit. what: 'patch', 'program'. keyOf(message) -> the place that the message writes, or null.
 *  ask(key, ctx) -> the request for that place; answers(key) -> (raw) => true for its answer; label(key); toStore(raw, key) -> the message
 *  (or a list of messages) that stores the answer again (default: the answer itself). after(messages, ctx) -> what follows them, if anything. */
export function storeKeeper({ unit, what, keyOf, ask, answers, label, toStore = (raw) => raw, after = () => [] }) {
  const kept = { saved: new Set(), last: null, count: 0 }, plural = `${what}s`;
  async function beforeWrite(api, msgs, { dumpAsked } = {}) {
    const at = [...new Set(msgs.map((m) => keyOf(m)).filter((k) => k !== null && k !== undefined))], old = [];
    if (!at.length) return true;
    const take = (k, raw) => { const m = toStore(raw, k); old.push({ k, ms: (Array.isArray(m[0]) ? m : [m]).map((x) => Array.from(x)) }); };
    try {
      if (at.length < 4) for (const k of at) take(k, await api.request(ask(k, api.ctx), answers(k), (raw) => raw));
      else if (!(await startTransfer(api.g, { title: `Copying ${at.length} ${plural} first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
        for (const k of at) {
          if (io.signal?.aborted) return false;
          io.progress(old.length, at.length, label(k));
          let raw = null;
          for (let t = 0; t < 3 && !raw; t++) { const w = io.waitFor(answers(k), 2000); io.send(ask(k, api.ctx)); raw = await w; }
          if (!raw) throw new Error(`No answer for ${label(k)}.`);
          take(k, raw);
        }
        return true;
      } }))) return false;
    } catch (err) {
      if (err?.cancelled) throw err;
      if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
    }
    kept.count = old.length;
    kept.last = old.length ? old.flatMap((x) => x.ms) : null;
    const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.k));
    if (fresh.length && api.g?.host?.library?.put) {
      try {
        await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} ${plural}` : label(fresh[0].k)} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.ms.flat())), kind: 'sysex', notes: `${unit}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
        for (const x of fresh) kept.saved.add(x.k);
        api.g.emit?.('library');
      } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
    }
    return true;
  }
  const putBack = { label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last, run: async (api) => {
    const back = kept.last;
    if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${kept.count === 1 ? `one ${what}` : `${kept.count} ${plural}`})?`, 'Put back'))) return false;
    for (const m of [...back, ...after(back, api.ctx)]) await api.g.client.send(m);
    kept.last = null;
    api.toast('What was there before the last store is back.', 'good');
    api.g.emit?.('refresh');
    return false;
  } };
  return { beforeWrite, putBack, kept };
}
