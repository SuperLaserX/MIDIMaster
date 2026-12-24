// What the K2500 / K2600 / K2661 pages for songs, samples and object files share: the K2000's client (kurzweil-k2000/client.js) on the
// editor's own message queue, the unit's lists and free memory, the Sample Dump Standard, and the K2000's words changed to
// the unit's in the errors of the K2000 modules these pages use.

import { K2Client } from '../kurzweil-k2000/client.js';
import { isK2, parse } from '../kurzweil-k2000/protocol.js';
import { SampleDump } from '../../core/midi/sds.js';
import { sdsNumberForId } from '../kurzweil-k2000/sds-ids.js';
import { sleep } from '../../core/bits.js';
import { h } from '../../core/ui/dom.js';
import { T, extId, intId, validId } from './kurzweil-k2500-model.js';

export const RAM_FROM = 200;
export const EMPTY = '(empty)';

/** An error or a note of a K2000 module, about this unit. */
export const wordsFor = (name) => (text) => String(text ?? '').replace(/\bK2000\b/g, name);

/** The K2000 client's object calls, sent through the generic editor's queue: one conversation with the unit at a time. */
export function unitClient(g, name) {
  const read = (raw) => (isK2(raw) ? parse(Uint8Array.from(raw)) : null), say = wordsFor(name);
  const c = Object.create(K2Client.prototype, {
    s: { get: () => g.client.s }, dev: { get: () => g.client.s.deviceId ?? 0 }, pending: { get: () => g.client.pending }, stats: { value: { naks: 0 } },
  });
  const told = (err) => { err.message = say(err.message); throw err; };
  c.request = (bytes, opts = {}) => {
    const on = (f) => f && ((_m, raw) => { const m = read(raw); return !!m && f(m, raw); });
    return g.client.request(bytes, { ...opts, match: on(opts.match), collect: on(opts.collect) }).then((r) => {
      if (!r || r.superseded || r.sent) return r;
      if (r.messages) return { ...r, messages: r.messages.map((m) => read(m.raw ?? m)) };
      return read(r.raw ?? r);
    }).catch(told);
  };
  c._checkAck = (reply) => { try { return K2Client.prototype._checkAck.call(c, reply); } catch (err) { return told(err); } };
  c.send = (bytes, opts = {}) => g.client.send(bytes, opts);
  return c;
}

/** The first ID of a type from `from` that is free, in ROM too (the K2600 has factory samples up to 999); list: [{id}]. */
export function freeId(type, list, from = RAM_FROM) {
  const taken = new Set(list.map((i) => i.id));
  for (let id = from; id <= 999; id++) if (validId(type, id) && !taken.has(id)) return id;
  return null;
}

/** The sample number to ask for sample `id`, part `sub` (from 0): the OS adds 1 to it (K2500 1AA1A26, K2600 D4F96, K2661 D2A9C). */
export const askNumber = (id, sub = 0) => ((id - 1) & 0x3ff) | ((sub & 15) << 10);

const KEPT = new WeakMap();
/** The tools of an open editor: one set for all its pages, so that a transfer goes on when another page is shown. */
export function toolsOf(g, u, D) { if (!KEPT.has(g)) KEPT.set(g, unitTools(g, u, D)); return KEPT.get(g); }

/** What the pages get besides the generic editor's context `g`. */
export function unitTools(g, u, D) {
  const say = wordsFor(u.name), client = unitClient(g, u.name);
  const waiting = [];
  const tools = {
    /** f is called when the running transfer is over. */
    whenDone: (f) => { waiting.push(f); },
    g, name: u.name, id: u.id, say, client, names: D.NAMES,
    online: () => !!g.connected,
    error: (err, what) => { if (err && err.message) err.message = say(err.message); g.error(err, what); },
    /** Every object of a type the unit lists: [{id, name, inRam, size}], in order of ID. */
    async list(type, ramOnly = false) {
      const infos = await client.dirAll(type, ramOnly);
      return infos.filter((i) => i.size > 0).map((i) => ({ id: i.id, name: String(i.objName ?? '').trim(), inRam: !!i.inRam, size: i.size })).sort((a, b) => a.id - b.id);
    },
    /** {programFreeK, sampleFreeK}, or null when the unit does not say. */
    async memory() { try { return await client.memory(); } catch { return null; } },
    /** Runs fn(sds, progress) while nothing else is sent; box: where the progress is shown. */
    async sds(box, fn) {
      if (tools.busy) throw new Error('A transfer is already running.');
      tools.busy = true;
      const bar = h('div'), text = h('div.small.grow'), sds = new SampleDump(g.transport, g.client.s.deviceId ?? 0);
      const card = h('div.card', h('div.row', text, h('button.btn.small.danger', { onclick: () => { tools.cancelled = true; sds.cancel(); } }, 'Cancel')), h('div.progress', bar));
      tools.cancelled = false; tools.current = sds; tools.card = card;
      box?.prepend?.(card);
      try {
        while (g.client.pending) await sleep(20);
        g.client.hold = `A sample is being sent or read. Wait until it is done.`;
        await sleep(g.client.s.minGap ?? 20);
        return await fn(sds, (f, t) => { bar.style.width = `${Math.round(f * 100)}%`; if (t) text.textContent = t; });
      } catch (err) { err.message = say(err.message); throw err; } finally {
        tools.busy = false; tools.current = null; tools.card = null; g.client.hold = null; card.remove(); for (const f of waiting.splice(0)) f();
      }
    },
    send: (sds, id, pcm, opts) => sds.send(pcm, { ...opts, number: sdsNumberForId(id) }),
    receive: (sds, id, sub, onProgress) => sds.receive(askNumber(id, sub), onProgress),
  };
  return tools;
}

export { T, extId, intId, validId };
