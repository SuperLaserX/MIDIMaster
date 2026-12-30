// The Viscount Legend editors for the tests: what the app gives a definition, over any unit `send(message) -> messages`.
export function open(def, send) {
  const ears = new Set(), sent = [], toasts = [], entries = [], put = async (m) => { sent.push(Array.from(m)); const out = await send(Uint8Array.from(m)); for (const raw of out) for (const f of [...ears]) f(raw); return out; };
  const client = { send: async (m) => { await put(m); }, request: async (m, { match, collect, complete }) => {
    const got = []; for (const raw of await put(m)) { if (collect?.(null, raw)) { got.push({ raw }); if (complete?.(got)) return { messages: got, complete: true }; } else if (match(null, raw)) return { raw }; } throw new Error('No answer');
  } };
  const ctx = { channel: 0, names: {}, loaded: new Set() }, g = { ctx, connected: true, entry: { id: 'viscount-legend' }, objectData: {}, client, transport: { on: (kind, f) => { if (kind === 'midi') ears.add(f); return () => ears.delete(f); } }, host: { library: { put: async (e) => { entries.push(e); } } } };
  return { g, ctx, sent, toasts, entries, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }, page: (key) => def.objects.find((o) => o.key === key) };
}
