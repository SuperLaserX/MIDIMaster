// The checks of the TG100 editor that run against its simulator (tests/yamaha-tg100.test.js) and against the unit's own operating
// system in an interpreter (tests/yamaha-tg100-emu.test.js). Not checks on hardware.
import assert from 'node:assert/strict';
import def, { _test } from '../../js/devices/defs/yamaha-tg100.js';
import * as T from '../../js/devices/defs/yamaha-tg100-common.js';
import { readParam, writeParam, paramRange, formatParam } from '../../js/core/model/memmap.js';

const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
export const obj = (key) => def.objects.find((o) => o.key === key);
const random = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const ROW = { system: 100, parts: T.PART_SIZE, voice: T.VOICE_SIZE, drums: 3 };
/** The places that differ: "row.byte: unit / expected". */
export const differ = (key, got, want) => [...want].flatMap((v, i) => (got[i] === v ? [] : [`${Math.floor(i / ROW[key])}.${i % ROW[key]}: ${got[i]} / ${v}`])).join(', ');
export const same = (key, got, want, what = '') => assert.equal(differ(key, got, want), '', `${key} ${what}`);
export const KEYS = ['system', 'parts', 'voice', 'drums'];

/** unit: { send(bytes): the unit's answers as messages, wait(ms) } */
export function tg100Checks(unit, seed = 7) {
  const data = {}, rnd = random(seed), loaded = new Set();
  // the editor makes a new context at every use
  const ctx = () => ({ deviceId: 0, data, loaded, names: { voice: new Map() } });
  const api = {
    get ctx() { return ctx(); }, get data() { return data.system; }, confirm: async () => true,
    g: { demo: true, setBusy() {}, setSlotName() {}, loadedKeys: loaded, client: { send: async (b) => { unit.send(Array.from(b)); } }, setObjectData: (key, d) => { data[key] = d; } },
    send: (b) => all(b),
    request: async (b, match, decode) => { const r = unit.send(b).find((x) => match(Uint8Array.from(x))); assert.ok(r, `answer to ${b}`); return decode(Uint8Array.from(r)); },
  };
  const all = (msgs) => { for (const m of list(msgs)) { const why = def.neverSend(m); assert.equal(why, null); unit.send(m); } };
  const load = async (key) => { data[key] = await obj(key).fetch(api); return data[key]; };
  const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
  const any = (v) => { if (v.options) return v.options[rnd(v.options.length)][0]; const r = paramRange(v); return r.min + rnd(r.max - r.min + 1); };
  // in the modes that set the banks themselves, from what the unit holds
  const randomData = (key) => { const d = key === 'parts' && data.system?.[T.MODE_AT] ? Uint8Array.from(data.parts) : obj(key).init(); for (const p of obj(key).params) { const v = shown(p, d); if (!v.readOnly) writeParam(d, v, any(v)); } return d; };
  const mode = async (m) => { api.form = async () => ({ mode: String(m) }); await _test.changeMode(api); assert.equal(data.system[T.MODE_AT], m); await load('drums'); };
  return {
    load, all, data, ctx, api, randomData, shown, mode, rnd,
    /** The unit's own pan and reverb of the drum notes are its kits': only the levels are compared. */
    async start() { for (const key of ['system', 'parts', 'drums']) { const d = await load(key), at = (x, i) => key !== 'drums' || i % 3 === 0; same(key, d.filter(at), obj(key).init().filter(at), 'start values'); } },
    /** Every parameter live, at both ends and at a random value. */
    async live(key, only = () => true) {
      const d = await load(key);
      for (const pick of [(v) => (v.options ? v.options[0][0] : paramRange(v).min), (v) => (v.options ? v.options.at(-1)[0] : paramRange(v).max), any]) {
        for (const p of obj(key).params) {
          const v = shown(p, d);
          if (v.readOnly || !only(p)) continue;
          writeParam(d, v, pick(v));
          assert.ok(v.options || formatParam(v, readParam(d, v)) !== '', p.key);
          all(obj(key).sendParam(v, readParam(d, v), d, ctx()));
        }
        same(key, await load(key), d, 'live');
      }
    },
    async sendAll(key) {
      const d = randomData(key);
      if (key === 'system') d[T.MODE_AT] = data.system[T.MODE_AT];
      const msgs = list(obj(key).sendAll.build(d, ctx()));
      all(msgs);
      same(key, await load(key), d, 'Send all');
      return d;
    },
    async file(key) { const d = randomData(key), m = obj(key).toSyx(d, ctx()), out = []; let s = -1; m.forEach((b, i) => { if (b === 0xf0) s = i; if (b === 0xf7) out.push(m.slice(s, i + 1)); }); assert.deepEqual(obj(key).fromSyx(out), d, key); },
    /** The complete dump: every step answered, sorted into its objects. */
    dump() {
      const msgs = def.fullDump.flatMap((s) => { const r = unit.send(s.bytes(ctx()), s.expect).filter((x) => s.accept(Uint8Array.from(x))); assert.equal(r.length, s.expect, s.label); return r; }).map((m) => Uint8Array.from(m));
      assert.equal(msgs.length, 164);
      const items = def.libraryItems(msgs);
      assert.deepEqual([...new Set(items.map((i) => i.object))], KEYS);
      assert.equal(items.length, 67);
      return { msgs, items };
    },
    /** A complete dump goes back with everything as it was, whatever the unit holds in between. */
    async restore(msgs, start) {
      const v = {};
      for (const key of KEYS) v[key] = await load(key);
      const names = v.voice;
      for (const m of [1, 2, 0]) if (m !== start) await mode(m);
      for (const key of ['system', 'parts', 'drums', 'voice']) all(list(obj(key).sendAll.build(Object.assign(randomData(key), key === 'system' ? { [T.MODE_AT]: data.system[T.MODE_AT] } : {}), ctx())));
      await load('parts'); await load('system');
      all(def.tidySend(msgs, ctx()));
      for (const key of KEYS) same(key, await load(key), v[key], 'complete dump sent back');
      return names;
    },
  };
}
