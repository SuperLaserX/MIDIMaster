// The memory map of a Roland ZEN-Core synthesizer as a list of areas: requests, the complete dump, files, message
// texts and the simulated memory come from it. Made for units whose map Roland publishes with user memories
// (roland-ax-edge.js); the pages are the model's own.
//
//   const A = zencoreAreas(Z, { name: 'AX-Edge', areas: [...] })
//     area: { key, label | (i) -> label, base, step, count, L, object (its page's key, or null), entry (of the complete dump),
//             seconds, dump: false (left out of the complete dump), init }
//     L is a layout of zencore-layout.js or zencore-scene.js. Areas may not overlap, unless all have `regions`
//     regions: [offset, ...]: the object's blocks lie in several address ranges, each with the area's step (GAIA 2: a user
//     tone's settings at 40 xx, its model at 50 xx). An address then belongs to an area only inside one of its blocks, and
//     two areas may share blocks (the effects of the GAIA 2 and SH-101 pages)
//     name(data): the name of an object without a page, for the lists of a dump
//   A.find(address) -> { area, i, base, label } | null         A.address(key, i)
//   A.live(L, base)                                            fetch, receive, sendParam, toSyx of a page
//   A.messages: requests, fullDump, afterFullDump, libraryItems, describe, recognise, isOwn, isRequest for the definition
//   A.simulator(identity, { after(S, address, data) })          a unit whose memories are made when first asked for
//
// Every block is asked for by itself with the size the address map prints: no unit counts that differently.

import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { writeObject, changeObject } from './zencore-scene.js';
import { zencoreSim } from './zencore-sim.js';

export const at = (aa, bb = 0, cc = 0, dd = 0) => ((aa * 128 + bb) * 128 + cc) * 128 + dd;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export function zencoreAreas(Z, { name: N, areas, definition }) {
  const MODEL = Z.model;
  const AREAS = areas.map((a) => ({ count: 1, step: 0, ...a }));
  const byKey = new Map(AREAS.map((a) => [a.key, a]));
  const labelOf = (a, i) => (typeof a.label === 'function' ? a.label(i) : a.label);
  const address = (key, i = 0) => { const a = byKey.get(key); return a.base + i * a.step; };
  /** All the areas an address belongs to. */
  function findAll(x) {
    const out = [];
    for (const a of AREAS) {
      if (a.regions) {
        for (const r of a.regions) {
          const i = a.step ? Math.floor((x - a.base - r) / a.step) : 0;
          const base = a.base + i * a.step;
          if (i >= 0 && i < a.count && a.L.blocks.some((b) => x >= base + b.addr && x < base + b.addr + b.size)) { out.push({ area: a, i, base, label: labelOf(a, i) }); break; }
        }
        continue;
      }
      const i = a.step ? Math.floor((x - a.base) / a.step) : 0;
      const base = a.base + i * a.step;
      if (i >= 0 && i < a.count && x >= base && x < base + a.L.span) out.push({ area: a, i, base, label: labelOf(a, i) });
    }
    return out;
  }
  const find = (x) => findAll(x)[0] ?? null;
  /** The base of the object of one area kind that an address lies in, or null. */
  const baseIn = (keys) => (x) => findAll(x).find((f) => keys.includes(f.area.key))?.base ?? null;
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
  const op = (raw) => raw[3 + MODEL.length];

  const read = (api, L, base) => Z.read(api.g.client, api.ctx.deviceId, L, base);
  async function readBytes(api, a, size) {
    return Z.read(api.g.client, api.ctx.deviceId, { size, blocks: [{ key: 'x', part: null, addr: 0, off: 0, size }], requests: [[0, size]] }, a);
  }
  const live = (L, base) => ({
    size: L.size, params: L.params, needs: 'sysex',
    fetch: (api) => read(api, L, base()),
    receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(L, base(), raw, d) ? d : null; },
    sendParam: (p, v, data, ctx) => changeObject(Z, ctx.deviceId, L, base(), p, data),
    toSyx: (data, ctx) => Z.write(ctx?.deviceId ?? 0x10, L, base(), data),
  });
  const write = (dev, L, base, data) => writeObject(Z, dev, L, base, data);

  // ------------------------------------------------------------------ complete dump
  /** Where a message lies in the object at base: [flat offset, bytes], or null. */
  function inside(L, base, raw) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return null;
    const a = addrToInt(p.addr) - base;
    const b = a >= 0 && L.blocks.find((x) => a >= x.addr && a + p.data.length <= x.addr + x.size);
    return b ? [b.off + a - b.addr, p.data.length] : null;
  }
  /** Bytes that must come: a block's `spare` last bytes may be missing (see roland-ax-edge.js). */
  const missing = (L, have) => L.blocks.filter((b) => have.subarray(b.off, b.off + b.size - (b.spare ?? 0)).includes(0));
  const haveOf = (s, msgs) => { const have = new Uint8Array(s.L.size); for (const m of msgs) { const x = inside(s.L, s.base, m); if (x) have.fill(1, x[0], x[0] + x[1]); } return have; };
  const requests = AREAS.filter((a) => a.dump !== false).flatMap((a) => range(a.count, (i) => {
    const s = { L: a.L, base: a.base + i * a.step };
    return {
      label: labelOf(a, i), seconds: a.seconds ?? 2, ...(a.entry ? { entry: a.entry, group: a.entry } : {}),
      bytes: (ctx) => a.L.blocks.map((b) => rq1(MODEL, ctx.deviceId, intToAddr(s.base + b.addr), b.size)),
      accept: (raw) => !!inside(s.L, s.base, raw), expect: (got) => got.length >= a.L.blocks.length && !missing(s.L, haveOf(s, got)).length, timeout: 4000, quiet: 1000, retry: 2, area: s,
    };
  }));
  /** Blocks lost or damaged are read again before the dump is saved; what stays incomplete is said. */
  async function afterFullDump({ ctx, client, results }) {
    const bad = [];
    for (const r of results) {
      const s = r.step?.area;
      if (!s || !r.count) continue;
      const all = new Map(); // flat offset -> [message, bytes]
      const add = (raw) => { const x = inside(s.L, s.base, raw); if (!x) return false; if (!(all.get(x[0])?.[1] >= x[1])) all.set(x[0], [Uint8Array.from(raw), x[1]]); return true; };
      r.messages.forEach(add);
      const lost = () => missing(s.L, haveOf(s, [...all.values()].map((x) => x[0])));
      if (!lost().length) continue;
      for (let t = 0; t < 3 && lost().length; t++) {
        for (const b of lost()) {
          try {
            await client.request(Uint8Array.from(rq1(MODEL, ctx.deviceId, intToAddr(s.base + b.addr), b.size)), { collect: (m, raw) => add(raw ?? m.raw), complete: () => !lost().includes(b), quiet: 400, resolveOnQuiet: true, timeout: 2500 });
          } catch (err) { if (err.cancelled || client.hold) throw err; }
        }
      }
      r.messages = [...all].sort((x, y) => x[0] - y[0]).map(([, m]) => m[0]);
      r.count = r.messages.length;
      if (lost().length) bad.push(r.label);
    }
    if (bad.length) throw new Error(`Incomplete after 3 more tries: ${bad.join(', ')}.`);
  }

  // ------------------------------------------------------------------ files and message texts
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      if (!p?.ok) continue;
      const found = findAll(addrToInt(p.addr));
      for (const f of found.length ? found : [null]) {
        const key = f ? `${f.area.key}${f.i}` : 'other';
        if (!items.has(key)) items.set(key, { key, f, msgs: [] });
        items.get(key).msgs.push(m);
      }
    }
    // areas with common blocks: only those stay whose own blocks came too
    const list0 = [...items.values()];
    const shared = list0.filter((x) => x.f?.area.regions && !x.f.area.step);
    const whole = new Set(shared.filter((x) => !missing(x.f.area.L, haveOf({ L: x.f.area.L, base: x.f.base }, x.msgs)).length));
    const kept = list0.filter((x) => !shared.includes(x) || whole.has(x) || !shared.some((y) => y !== x && (whole.has(y) || y.msgs.length > x.msgs.length) && x.msgs.every((m) => y.msgs.includes(m))));
    return kept.map(({ key, f, msgs: list }) => {
      if (!f?.area.object) {
        const it = { key, object: null, label: f?.label ?? 'Other data', name: '', msgs: list };
        if (!f?.area.name || missing(f.area.L, haveOf({ L: f.area.L, base: f.base }, list)).length) return it;
        const data = f.area.L.init();
        for (const m of list) Z.place(f.area.L, f.base, m, data);
        return { ...it, name: f.area.name(data) };
      }
      const L = f.area.L;
      const have = haveOf({ L, base: f.base }, list);
      const it = { key, object: f.area.object, label: f.label, name: '', msgs: list };
      if (missing(L, have).length) return { ...it, object: null, label: `${f.label} (incomplete)` };
      const o = definition().objects.find((x) => x.key === f.area.object);
      const data = L.init();
      for (const m of list) Z.place(L, f.base, m, data);
      return { ...it, name: o.name ? o.name(data) : '', data };
    });
  }
  /** One object out of a file: whole, or null. keys: the areas it may lie in. */
  function fromSyx(L, keys) {
    const base = baseIn(keys);
    return (msgs) => {
      const r = Z.fromSyx(L, msgs, base);
      if (!r) return null;
      return missing(L, haveOf({ L, base: r.base }, msgs)).length ? null : r.data;
    };
  }
  const hex4 = (a) => intToAddr(a).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes): ${find(a)?.label ?? 'other data'}${p.ok ? '' : ', checksum error'}`; }
    if (isOwn(raw) && op(raw) === 0x11) { const b = Array.from(raw.slice(4 + MODEL.length, 12 + MODEL.length)); const a = addrToInt(b.slice(0, 4)); return `${N} RQ1 ${hex4(a)} size ${addrToInt(b.slice(4))}: ${find(a)?.label ?? 'other data'}`; }
    return null;
  }

  // ------------------------------------------------------------------ simulator
  function simulator(identity, { after, extra = [] } = {}) {
    const S = zencoreSim(Z, { identity });
    const mem = S.state.mem;
    const put = (L, base, d) => S.addObject(L, base, d);
    const block = (L, base) => Uint8Array.from(L.blocks.flatMap((b) => Array.from(mem.get(base + b.addr))));
    const ensure = (a) => {
      for (const f of findAll(a)) {
        const lost = f.area.L.blocks.filter((b) => !mem.has(f.base + b.addr));
        if (!lost.length) continue;
        const d = f.area.init ? f.area.init(f.i) : f.area.L.init();
        for (const b of lost) S.add(f.base + b.addr, d.subarray(b.off, b.off + b.size));
      }
    };
    for (const [a, bytes] of extra) S.add(a, bytes);
    return { state: S.state, put, block, ensure, handle: (m) => {
      if (m[0] !== 0xf0) return (m[0] & 0xf0) === 0xb0 || (m[0] & 0xf0) === 0xc0 ? [] : null;
      const kind = isOwn(m) ? op(m) : 0;
      const a = kind ? addrToInt(Array.from(m.slice(4 + MODEL.length, 8 + MODEL.length))) : null;
      if (kind) ensure(a);
      const out = S.handle(m);
      if (kind === 0x12 && parseDt1(m, MODEL)?.ok) after?.(a, mem);
      return out;
    } };
  }

  return {
    AREAS, find, findAll, address, baseIn, live, write, read, readBytes, fromSyx, simulator,
    messages: {
      requests, fullDump: requests.map((r) => r.label), afterFullDump, libraryItems, describe, isOwn,
      recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isRequest: (raw) => isOwn(raw) && op(raw) === 0x11,
    },
    setBytes: (dev, a, bytes) => dt1(MODEL, dev, intToAddr(a), bytes),
  };
}
