// The editor's side of the cable to an OS started in tools/roland/sn (unit.mjs), for the emulator tests of its units.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../../js/core/midi/roland.js';
import { step } from './random.js';

const at = new URL('../../tools/roland/sn/unit.mjs', import.meta.url);
export const M = existsSync(at) ? await import(at) : null;
export const list = (m) => (typeof m[0] === 'number' ? [m] : m);
export const hex = (a) => intToAddr(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** id: its image; msCycles: instructions of the emulated CPU in a millisecond of the editor's pauses; start: how it is switched on (unit.mjs boot); boot(id, start): another way to switch it on. */
export function snEmu({ id, def, MODEL, msCycles = 200000, start = {}, boot = M?.boot }) {
  const obj = (k) => def.objects.find((o) => o.key === k);
  let unit = null, seed = 29;
  const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
  function power(flash) {
    const u = boot(id, { ...start, ...(flash ? { flash } : {}) });
    const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
    const raw = (m, quiet = 3e6) => u.send(Array.from(m), quiet);
    const send = (msgs) => { for (const m of list(msgs)) { if (def.skipOnSend) assert.ok(!def.skipOnSend(Uint8Array.from(m)), 'a message the editor would hold back'); raw(m, 1e6); const gap = def.gapAfter?.(Uint8Array.from(m), ctx); if (gap) u.b.run(Math.min(gap, 200) * msCycles); } };
    const client = {
      request: async (bytes, { collect, complete }) => {
        await new Promise(setImmediate); // the emulator holds Node's event loop: let it report
        const got = []; let n = 0;
        for (let more = raw(bytes, 5e6), k = 0; ; more = raw([], 5e6), k++) {
          for (const m of more) { if (collect({ raw: Uint8Array.from(m) })) got.push(m); n++; }
          if ((n && !complete) || complete?.(got) || k > 20) break; // no answer yet: the unit may be writing its flash
        }
        if (!n) throw new Error('no answer');
      },
    };
    const ask = (a, size, quiet = 5e6) => raw(rq1(MODEL, 0x10, intToAddr(a), size), quiet).map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok).map((p) => [addrToInt(p.addr), Array.from(p.data)]);
    const g = { client, demo: true, ctx, settings: { value: { midi: {} } }, device: { value: {}, update(v) { Object.assign(this.value, v); } } };
    return { u, ctx, raw, send, ask, api: { g, ctx, toast: () => {}, send }, writes: () => u.b.flash.writes };
  }
  const shown = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, { data: {}, names: {}, settings: {} }, p) } : p; return q.hidden || q.readOnly ? null : q; };
  const pick = (q) => (q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
  const set = (d, p, v) => { if (p.set) p.set(d, v); else writeParam(d, { ...p, dynamic: undefined, options: undefined }, v); };
  const get = (d, p) => (p.get ? p.get(d) : readParam(d, p));
  /** Every parameter somewhere in its range, effect parameters in the range of their type; skip: parameters left as they are. */
  function fill(o, d, skip = () => false) {
    const put = (p) => { const q = shown(p, d); if (!q) return; const v = pick(q); set(d, { ...p, min: q.min, max: q.max }, v); p.after?.(d, v, {}); };
    for (const p of o.params) if (p.fx && !skip(p)) put(p);
    for (const p of o.params) if (!p.fx && p.kind !== 'char' && !skip(p)) put(p);
    for (const [i, p] of o.params.entries()) if (/range lower$/i.test(p.label) && d[p.offset] > d[o.params[i + 1].offset]) d[o.params[i + 1].offset] = d[p.offset];
    return d;
  }
  function same(o, got, want, what, skip = () => false) {
    const bad = [];
    for (let i = 0; i < want.length && bad.length < 8; i++) if (got[i] !== want[i]) { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || 1) + (x.bank ? 1 : 0)); if (!p || !skip(p)) bad.push(`byte ${i} (${p ? `${p.section} ${p.group} ${p.label}` : 'reserved'}): the unit has ${got[i]}, sent ${want[i]}`); }
    assert.deepEqual(bad, [], `${o.key}: ${what}`);
  }
  /** Each sound mode: the unit then has the master tune, key shift and level the editor shows, also when it has the mode already. */
  async function modes() {
    const { send, api, ctx } = unit ??= power(), o = obj('system'), part = (l) => o.params.find((p) => l.test(p.label)), mode = part(/^Sound mode$/i), masters = [/^Master tune$/i, /^Master key shift$/i, /^Master level$/i].map(part);
    const now = (d) => masters.map((p) => get(d, p)), d = await o.fetch(api), was = d.slice();
    const put = (p, v) => { set(d, p, v); send(p.send(v, ctx, d)); p.after?.(d, v, ctx); };
    for (const [v, name] of mode.options) for (let k = 0; k < 2; k++) {
      masters.forEach((p, i) => put(p, p.min + 3 + i + k));
      put(mode, v);
      assert.deepEqual(now(await o.fetch(api)), now(d), `${name}, ${k ? 'again' : 'chosen'}`);
      assert.equal(now(d)[0] === masters[0].min + 3 + k, !/^(GM\d|GS)$/.test(name), name);
    }
    for (const p of [mode, ...masters]) put(p, get(was, p));
  }
  return { modes, skip: !(M?.haveImage(id)) && 'no emulator tools or image', obj, rnd, shown, pick, set, get, fill, same, power, on: () => (unit ??= power()), off: () => { const f = unit.u.b.flash.m; unit = power(f); return unit; } };
}
