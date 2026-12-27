// An editor connected to a Quasimidi: the demo unit, or its own OS in the emulator (tools/quasimidi, when it is there).
export const hx = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const split = (out) => { const r = []; let m = null; for (const x of out) { if (x >= 0xf8) continue; if (x === 0xf0) m = [x]; else if (m) { m.push(x); if (x === 0xf7) { r.push(Uint8Array.from(m)); m = null; } } } return r; };
/** unit: { handle(bytes) -> messages }. */
export function bench(def, unit) {
  const sent = [], said = [], g = { connected: true, loadedKeys: new Set(), slotNames: {}, channel: 0, objectData: {}, emit() {}, setBusy() {}, error: (e) => { throw e; }, setSlotName() {} };
  g.ctx = { channel: 0, loaded: g.loadedKeys, data: g.objectData, names: {} };
  const out = (b) => { sent.push(Uint8Array.from(b)); return (unit.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x)); };
  g.client = { send: async (b) => { out(b); }, request: async (b, { match }) => { const r = out(b).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; } };
  const send = (m) => { if (!m) return []; const list = Array.isArray(m[0]) || ArrayBuffer.isView(m[0]) ? m : [m]; return list.flatMap(out); };
  const api = (obj) => ({ g, ctx: g.ctx, send, confirm: async () => true, refresh() {}, get data() { return g.objectData[obj]; }, setData(d) { g.objectData[obj] = d; }, toast: (t) => said.push(t) });
  return { g, sent, said, send, api, out, unit };
}
/** The unit's own OS as a unit; null when its image is not on this computer. */
export async function board(name) {
  try { const { unit } = await import('../../tools/quasimidi/unit.mjs'), b = unit(name); return { b, handle: (m) => split(b.send(Array.from(m), 200000)) }; } catch (err) { if (err.code === 'ENOENT' || err.code === 'ERR_MODULE_NOT_FOUND') return null; throw err; }
}
