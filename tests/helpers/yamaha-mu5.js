// The checks of the MU5 editor that run against its simulator (tests/yamaha-mu5.test.js) and against the unit's own operating
// system in an interpreter (tests/yamaha-mu5-emu.test.js). Not checks on hardware.
import assert from 'node:assert/strict';
import def from '../../js/devices/defs/yamaha-mu5.js';
import * as M from '../../js/devices/defs/yamaha-mu5-common.js';
import { readParam, writeParam, paramRange, formatParam } from '../../js/core/model/memmap.js';

const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
export const obj = (key) => def.objects.find((o) => o.key === key);
export const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });
const random = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

/** The places that differ: "part.byte: unit / expected". */
export const differ = (got, want) => [...want].flatMap((v, i) => (got[i] === v ? [] : [`${Math.floor(i / 22)}.${i % 22}: ${got[i]} / ${v}`])).join(', ');
const same = (got, want, what) => assert.equal(differ(got, want), '', what);

/** unit: { send(bytes): the unit's answers as messages } */
export function mu5Checks(unit) {
  const data = {}, ctx = { deviceId: 0, data }, rnd = random(7);
  const api = {
    g: { demo: true, setBusy() {} }, ctx,
    request: async (b, match, decode) => { const r = unit.send(b).find((x) => match(Uint8Array.from(x))); assert.ok(r, `answer to ${b}`); return decode(Uint8Array.from(r)); },
  };
  const load = async (key) => { data[key] = await obj(key).fetch(api); return data[key]; };
  const all = (msgs) => { for (const m of list(msgs)) unit.send(m); };
  const any = (v) => { if (v.options) return v.options[rnd(v.options.length)][0]; const r = paramRange(v); return r.min + rnd(r.max - r.min + 1); };
  const randomData = (key) => { const d = obj(key).init(); for (const p of obj(key).params) if (!p.readOnly) { const v = shown(p, d); writeParam(d, v, any(v)); } return d; };
  return {
    load, all, data, ctx, randomData,
    async start() { for (const key of ['system', 'parts']) same(await load(key), obj(key).init(), `${key}: start values`); },
    /** Every parameter (of the parts given) live, at both ends and at a random value. */
    async live(parts) {
      for (const key of ['system', 'parts']) {
        const d = await load(key);
        for (const pick of [(v) => (v.options ? v.options[0][0] : paramRange(v).min), (v) => (v.options ? v.options.at(-1)[0] : paramRange(v).max), any]) {
          for (const p of obj(key).params) {
            if (p.readOnly || (p.part !== undefined && !parts.includes(p.part))) continue;
            const v = shown(p, d);
            writeParam(d, v, pick(v));
            assert.ok(v.options || formatParam(v, readParam(d, v)) !== '', p.key);
            all(obj(key).sendParam(p, readParam(d, v), d, ctx));
          }
          same(await load(key), d, `${key}: live`);
        }
      }
    },
    /** A bank change alone, with a voice whose number has no kit. */
    async banks() {
      const d = await load('parts'), p = M.PARAMS.find((x) => x.part === 2 && x.label === 'Bank');
      for (const [bank, pgm] of [[M.DRUM_BANK, 82], [0, 0], [M.DRUM_BANK, 25], [0, 25]]) {
        writeParam(d, { ...p, offset: 2 * M.PART_SIZE + 1, get: null, set: null, options: null }, pgm);
        all(M.message(ctx, [2, 3, 1], [pgm]));
        writeParam(d, p, bank);
        all(obj('parts').sendParam(p, bank, d, ctx));
        same(await load('parts'), d, `bank ${bank} with program ${pgm}`);
      }
    },
    async sendAll() {
      for (const key of ['system', 'parts']) {
        const d = randomData(key);
        all(obj(key).sendAll.build(d, ctx));
        same(await load(key), d, `${key}: Send all`);
        assert.deepEqual(obj(key).fromSyx(M.partMessages && obj(key).sendAll.build(d, ctx)), d, `${key}: file`);
      }
    },
    /** The complete dump: every step answered, sorted into the two objects. */
    dump() {
      const msgs = def.fullDump.map((s) => { const r = unit.send(s.bytes(ctx)).filter((x) => s.accept(Uint8Array.from(x))); assert.equal(r.length, 1, s.label); return r[0]; });
      const items = def.libraryItems(msgs.map((m) => Uint8Array.from(m)));
      assert.deepEqual(items.map((i) => [i.object, i.msgs.length]), [['system', 1], ['parts', 16]]);
      for (const i of items) assert.deepEqual(obj(i.object).fromSyx(i.msgs), data[i.object], i.object);
    },
  };
}
