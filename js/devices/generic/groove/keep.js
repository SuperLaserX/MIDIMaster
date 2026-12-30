// What a groove editor read from its unit, kept while the app is open: the pages show it again without a read, and
// after the device is opened again too (it is then said to be "may be out of date"). For patterns.autoRead (groove-common.js).
//
//   const K = keepOf(g);  K.get(key) -> value | null; K.set(key, value); K.drop(key); K.clear(); K.age(key) -> { text, title } | null
//   memoryReads(P, { read, unread, key }) -> the same for a unit that sends one memory with all of them
//   choosePattern({ slot, select, text }) -> patterns.play for a unit that goes to a pattern by a message and loses what was not stored
//   K.data: other things a device keeps with it; K.watch(cb) -> off, K.changed(): the unit opened something else
//   keepReads(P, { key, tag, why }) -> P with autoRead, open and age, for patterns (bank, i) or songs (i) of which each is one read
//
// The demo unit has a store of its own.

const states = new WeakMap(), kept = new WeakMap();

export function keepOf(g) {
  if (!g) return keepOf({}); // (nothing open: kept for nobody)
  if (states.has(g)) return states.get(g);
  const all = g.demo || !g.host ? null : kept.get(g.host) ?? kept.set(g.host, new Map()).get(g.host), id = g.entry?.id;
  const items = all?.get(id)?.items ?? new Map(), watchers = new Set();
  const K = {
    items, data: all?.get(id)?.data ?? {},
    get: (key) => items.get(key)?.value ?? null,
    set(key, value) { items.set(key, { value, at: new Date(), old: false }); return value; },
    drop(key) { items.delete(key); },
    clear() { items.clear(); },
    /** The unit may have changed since: said beside what is shown. */
    old() { for (const x of items.values()) x.old = true; K.data.mayChoose = false; },
    age(key) {
      const x = items.get(key); if (!x) return null;
      const at = x.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return { text: x.old ? `Read ${at}, may be out of date` : `Read ${at}`, title: 'The editor keeps what it read. If you changed it on the unit since then, read it again' };
    },
    watch(cb) { watchers.add(cb); return () => { watchers.delete(cb); }; },
    get watched() { return watchers.size > 0; },
    changed() { for (const f of [...watchers]) f(); },
  };
  // kept for one connection: other ports may be another unit
  const ports = () => [g.transport?.input, g.transport?.output].map((p) => p?.name ?? '').join('|');
  const samePorts = () => { if (!g.connected) return; const now = ports(); if (K.data.ports !== undefined && K.data.ports !== now) { K.clear(); K.data = {}; K.changed(); } K.data.ports = now; };
  K.old(); samePorts();
  if (all) all.set(id, K);
  states.set(g, K);
  // (the unit was away: another state may be in it)
  const off = g.transport?.on?.('connection', () => { if (g.connected) samePorts(); else K.old(); });
  g.on?.('destroyed', () => off?.());
  return K;
}

/** A copy of plain data (the pages and the device files may change what they were given); functions stay. */
const copy = (v) => (ArrayBuffer.isView(v) ? v.slice() : Array.isArray(v) ? v.map(copy) : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);

/**
 * Patterns or songs of a unit that sends all of them in one memory, which the device file keeps itself (def.groove.batch): the first page reads it.
 * read(api) -> Promise (the whole memory into the copy; changes not sent stay on top); unread(api) -> nothing was read yet.
 */
export const memoryReads = (P, { read, unread, key = 'memory' }) => ({
  ...P, autoRead: 'groove-read', autoKey: () => key, unread: (api) => unread(api),
  read: async (api, ...rest) => {
    const opts = typeof rest.at(-1) === 'object' && rest.at(-1) ? rest.pop() : {};
    if (!opts.auto) return P.read(api, ...rest);
    try { await read(api); } catch (err) { if (err?.cancelled) throw err; throw hinted(err.message); }
    return P.open(api, ...rest);
  },
});

/**
 * patterns.play of a unit that goes to a pattern by a message, and loses what was changed in its pattern and not stored: asked once for a
 * connection, and again when edited(api) says that the editor changed the unit's pattern since (sent live, not stored). slot(bank, i) -> number | null (null: what it plays now); here(api) -> the slot it has (Promise); without it, or null: not known, the message always goes;
 * select(api, slot): sends the message; text(slot): the question.
 */
export const choosePattern = ({ slot, here = null, select, text, edited = null }) => async (api, bank, i, { start = false, playing = false } = {}) => {
  const n = slot(bank, i), K = keepOf(api.g);
  if (n === null || (!start && !playing)) return true; // (Start selects it)
  if (here && await here(api) === n) return true;
  if ((!K.data.mayChoose || edited?.(api)) && !(await api.confirm('Play this pattern', `${text(n)} Asked once until you disconnect, and again after changes made here.`, 'Play'))) return false;
  K.data.mayChoose = true; await select(api, n);
  return true;
};

/** An error that is only a line beside Get. */
export const hinted = (text) => Object.assign(new Error(text), { hint: text });

/**
 * Patterns (or songs) of which each is read alone, as pages that read by themselves and keep it. P: read, write, open.
 * key(bank, i) -> the name in the store; null: the device keeps it itself (its own open and age), e.g. one memory with all patterns. why: a text, or (api, bank, i) -> text | null (Promise): not read by itself, the line beside Get.
 * opened(api, value): called when a kept one is shown (its kit's names, for example).
 */
export function keepReads(P, { key, tag = 'groove-read', why = null, opened = null }) {
  const at = (args) => key(...args), put = (K, k, v) => (k === null ? v : K.set(k, copy(v))), drop = (K, k) => { if (k !== null) K.drop(k); };
  return {
    ...P, autoRead: tag, autoKey: key,
    read: async (api, ...rest) => {
      const opts = typeof rest.at(-1) === 'object' && rest.at(-1) ? rest.pop() : {};
      if (opts.auto && why) { const text = typeof why === 'function' ? await why(api, ...rest) : why; if (text) throw hinted(text); }
      const K = keepOf(api.g);
      let value;
      try { value = await P.read(api, ...rest, opts); } catch (err) { throw opts.auto && !err?.cancelled && !err?.hint ? hinted(err.message) : err; } // (nobody asked for it: no error window)
      put(K, at(rest), value);
      return value;
    },
    open: (api, ...rest) => {
      const v = copy(keepOf(api.g).get(at(rest)));
      if (v !== null) opened?.(api, v);
      return v ?? P.open?.(api, ...rest) ?? null;
    },
    age: (api, ...rest) => (at(rest) === null ? P.age?.(api, ...rest) ?? null : keepOf(api.g).age(at(rest))),
    ...(P.write ? { write: async (api, ...rest) => {
      const value = rest.pop(), K = keepOf(api.g);
      let report;
      // (a write that failed: the unit may have a part of it. One taken with changes: it has something else than was sent)
      try { report = await P.write(api, ...rest, value); } catch (err) { drop(K, at(rest)); throw err; }
      if (report?.length) drop(K, at(rest)); else put(K, at(rest), value);
      return report;
    } } : {}),
  };
}
