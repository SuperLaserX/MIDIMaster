// The Shruthi-1's own system in an emulator, on a cable to the editor's definition, for the tests mutable-instruments-shruthi-1-emu*.test.js.
import { existsSync } from 'node:fs';
import { def, internals as I, kindOf } from '../../js/devices/defs/mutable-instruments-shruthi-1.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';

const TOOL = new URL('../../tools/mutable/shruthi.mjs', import.meta.url);
export const tool = existsSync(TOOL) ? await import(TOOL.href) : null;
export const skip = tool?.ready() ? false : 'no firmware';
const { M, dataOf } = I;
export const hex = (a) => Buffer.from(a).toString('hex');

/** The unit on a cable: messages go in at MIDI speed with the pauses of the definition; request() waits for an answer. */
export function connect(o) {
  const u = new tool.Shruthi(o), box = { u, sent: [], put: [], toasts: [] };
  let part = null;
  const take = () => { for (const b of u.take()) { if (b === 0xf0) part = []; if (part) part.push(b); else box.sent.push(b); if (b === 0xf7 && part) { box.sent.push(part); part = null; } } };
  const send = (m) => { u.midi(m, def.gapAfter(m) + (def.minGap ?? 0)).forEach((b) => u.out.push(b)); take(); };
  const ask = (m, ok, dec = (x) => x) => { box.sent = []; send([...m]); for (let i = 0; i < 80; i++) { const r = box.sent.find((x) => Array.isArray(x) && ok(x)); if (r) return dec(Uint8Array.from(r)); u.ms(20); take(); } throw new Error('No answer.'); };
  const api = { ctx: { channel: 0, data: {}, loaded: new Set(), names: {} }, send: async (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) send([...x]); }, request: async (m, ok, dec) => ask(m, ok, dec), toast: (...a) => box.toasts.push(a), confirm: async () => false,
    g: { entry: { id: 'x' }, emit() {}, host: { library: { put: async (x) => { box.put.push(x); } } }, client: { send: async (m) => send([...m]) } } };
  const patchNow = () => ask(M.askPatch(), (r) => kindOf(r) === 1, dataOf), allNow = () => ask(M.askAll(), (r) => kindOf(r) === 7, dataOf), settings = () => ask(M.askGlobal(), (r) => kindOf(r) === 4, dataOf);
  return Object.assign(box, { send, all: (ms) => ms.forEach((m) => send([...m])), ask, take, api, patchNow, allNow, settings });
}
export const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
export const sample = (ps, d, k) => { for (const p of ps) if (!p.readOnly && !p.hidden) { const v = valuesOf(p); writeParam(d, p, v[(k * 37 + p.offset * 11 + (p.slot ?? 0)) % v.length]); } return d; };
export const store = async (b, ms) => { if (!(await def.beforeWrite(b.api, ms))) return false; b.all(ms); return true; };
