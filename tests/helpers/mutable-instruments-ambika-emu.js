// The Ambika's own system in an emulator, on a cable to the editor's definition, for the tests mutable-instruments-ambika-emu*.test.js.
import { existsSync } from 'node:fs';
import { def, internals as I, kindOf, M, dataOf } from '../../js/devices/defs/mutable-instruments-ambika.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';

const TOOL = new URL('../../tools/mutable/ambika.mjs', import.meta.url);
export const tool = existsSync(TOOL) ? await import(TOOL.href) : null;
export const skip = tool?.ready() ? false : 'no firmware';
export const hex = (a) => Buffer.from(a).toString('hex');
let started = null; // the internal memory after the first start (that fills it, about 5 seconds)

/** The unit on a cable: messages go in at MIDI speed with the pauses of the definition; request() waits for an answer. */
export function connect({ card = null } = {}) {
  const u = new tool.Ambika({ card, eeprom: started && Uint8Array.from(started) }), box = { u, sent: [], put: [], toasts: [], names: new Map() };
  started ??= Uint8Array.from(u.eeprom);
  let part = null, listen = null;
  const take = () => { for (const b of u.take()) { if (b === 0xf0) part = []; if (part) part.push(b); else box.sent.push(b); if (b === 0xf7 && part) { box.sent.push(part); listen?.(Uint8Array.from(part)); part = null; } } };
  const send = (m) => { u.midi(m, def.gapAfter(m) + (def.minGap ?? 0)).forEach((b) => u.out.push(b)); take(); };
  const until = (ok, tries = 150) => { for (let i = 0; i < tries; i++) { const r = box.sent.find((x) => Array.isArray(x) && ok(Uint8Array.from(x))); box.sent = []; if (r) return Uint8Array.from(r); u.ms(20); take(); } return null; };
  const ask = (m, ok, dec = (x) => x) => { box.sent = []; send([...m]); const r = until(ok); if (!r) throw new Error('No answer.'); return dec(r); };
  const ctx = { channel: 0, data: {}, loaded: new Set(), names: {} };
  // what startTransfer() uses of the page's context
  const bus = new Set(); const transport = { on: (_e, f) => { bus.add(f); return () => bus.delete(f); }, send: (m) => send([...m]) };
  listen = (raw) => { for (const f of bus) f(raw); };
  const g = { entry: { id: 'x', model: 'x' }, emit() {}, setBusy() {}, on: () => () => {}, error: (err) => { throw err; }, host: { library: { put: async (x) => { box.put.push(x); } } }, transport, client: { send: async (m) => send([...m]) } };
  const api = { ctx, g, send: async (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) if (x.length) send([...x]); }, request: async (m, ok, dec) => ask(m, ok, dec), toast: (...a) => box.toasts.push(a), confirm: async () => true, setData() {} };
  const program = (p) => { const got = []; ask(M.askProgram(p), (r) => { if ([1, 5].includes(kindOf(r))) got.push(...dataOf(r)); return kindOf(r) === 5; }); return Uint8Array.from(got); };
  const multi = () => { const r = ask(M.askAll(), (x) => kindOf(x) === 4, dataOf); u.ms(1200); take(); box.sent = []; return r; };
  const know = async () => { ctx.data.multi = multi(); ctx.loaded.add('multi'); ctx.data.global = await def.objects[2].fetch(api); ctx.loaded.add('global'); return ctx; };
  return Object.assign(box, { send, all: (ms) => (ms ?? []).forEach((m) => send([...m])), ask, take, until, api, ctx, program, multi, know });
}
export const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
export const sample = (ps, d, k) => { for (const p of ps) if (!p.readOnly && !p.hidden) { const v = valuesOf(p); writeParam(d, p, v[(k * 37 + p.offset * 11 + (p.slot ?? 0)) % v.length]); } return d; };
export { I, readParam, writeParam };
