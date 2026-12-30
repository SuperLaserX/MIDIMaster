// The Yamaha A3000 editor with a unit on its cable: `go(message) -> answers` is the demo unit or the OS in the emulator.
import { writeShown } from '../../js/core/model/memmap.js';
import { runFullDump } from '../../js/devices/generic/fulldump.js';

export function desk(def, go) {
  const T = def._test, u8 = (x) => Uint8Array.from(x), subs = new Set(), x = { sent: [], said: [], errors: [], answers: [], asked: [] }, o = x.o = Object.fromEntries(def.objects.map((k) => [k.key, k]));
  const out = (b) => { x.sent.push(u8(b)); const l = go(u8(b)); setImmediate(() => { for (const m of l) for (const f of [...subs]) f(u8(m)); }); };
  const on = (_e, f) => { subs.add(f); return () => subs.delete(f); };
  const g = x.g = { def, demo: true, entry: { id: def.id, model: def.model }, objectData: {}, loadedKeys: new Set(), job: null, leaveGuards: new Map(), emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message), setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); },
    transport: { send: out, on }, client: { hold: null, drain: async () => {}, send: async (b) => { out(b); return { at: 0 }; }, request: (b, { match, timeout }) => new Promise((ok, no) => { const end = (f, v) => { clearTimeout(t); off(); f(v); }, off = on('sysex', (m) => { if (match(null, m)) end(ok, m); }); out(b); const t = setTimeout(end, Math.min(timeout, 1500), no, new Error('No reply')); }) } };
  g.ctx = { deviceId: 0, channel: 0, data: {}, loaded: g.loadedKeys, loadedKeys: g.loadedKeys }; T.SETTLE.ms = 1; Object.assign(T.cur, { g, cat: null, program: 0, sample: 0, bank: 0, names: Array(128).fill(''), asked: null });
  for (const k of def.objects) if (k.receive) subs.add((raw) => { const r = g.loadedKeys.has(k.key) && k.receive(raw, g.objectData[k.key], g.ctx); if (r) g.setObjectData(k.key, r); });
  const form = async (t, fields) => { const a = x.answers.shift(); x.asked.push([t, fields]); return a === null ? null : { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...a }; }, api = x.api = (k) => ({ g, ctx: g.ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), refresh() {}, confirm: async () => true, form, toast: (t) => x.said.push(t) });
  x.form = form; x.quiet = () => new Promise((k) => { setTimeout(k, 5); }); x.read = async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return u8(g.objectData[k]); };
  x.set = async (k, key, v) => { const p = o[k].params.find((y) => y.key === key), d = g.objectData[k]; if (!p) throw new Error(key); if (!writeShown(d, p, v, g.ctx)) return []; const l = o[k].sendParam(p, v, d, g.ctx), m = !l.length ? [] : typeof l[0] === 'number' ? [l] : l; m.forEach(out); await x.quiet(); return m; };
  x.act = (k, label, ...a) => { x.answers = a; return o[k].actions.find((y) => y.label === label).run(api(k)); }; x.whole = async (k, d) => { const l = o[k].sendAll.build(d, g.ctx); l.forEach(out); await x.quiet(); return l; };
  x.file = (name, bytes) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }); return Object.assign(x, { runFullDump, out });
}
