// A copy of what a store replaces (def.beforeWrite), for the units that hold numbered programs and give them back.
/** T: { name, count: programs in the unit, storesIn(messages) -> [n], read(api, n) -> data, label(n), message(ctx, n, data) -> bytes }. */
export function keepBefore(T) {
  const kept = new WeakMap();
  return async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
    const key = api.g.loadedKeys ?? api.g, done = kept.get(key) ?? new Set(), list = [...new Set(T.storesIn(msgs))].filter((n) => !done.has(n)), got = []; kept.set(key, done);
    if (!list.length || api.g.can?.('reply') === false || (dumpAsked && list.length === T.count)) return true;
    try {
      for (const [k, n] of list.entries()) { api.g.setBusy?.(1, `Copying program ${T.label(n)} first: ${k + 1} of ${list.length}`); got.push([n, await T.read(api, n)]); }
    } catch (err) {
      api.g.setBusy?.(0); if (err?.cancelled) throw err; if (!(await api.confirm('Store without a copy?', `${err.message} What is in the memory will be lost.`, 'Store without a copy'))) return false;
    } finally { api.g.setBusy?.(0); }
    if (!got.length || !api.g.host?.library?.put) return true;
    const what = got.length > 6 ? `${got.length} programs` : `program${got.length > 1 ? 's' : ''} ${got.map(([n]) => T.label(n)).join(', ')}`;
    await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${what} before a store`, bytes: Uint8Array.from(got.flatMap(([n, d]) => [...T.message(api.ctx, n, d)])), kind: 'sysex', notes: `${T.name}, ${new Date().toLocaleString()}: what the unit held before it was replaced. Send it to put it back.` });
    got.forEach(([n]) => done.add(n)); api.g.emit?.('library'); return true;
  };
}
