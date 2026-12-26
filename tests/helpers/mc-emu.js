// The editors made by roland-mc909-common.js against the units' own OS, run in tools/roland/fantom (skipped without its image): the messages the
// editor sends go into the OS's SysEx receiver, and what the OS then answers to a request must be what the editor holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam } from '../../js/core/model/memmap.js';
import { parseDt1, intToAddr, addrToInt, dt1 } from '../../js/core/midi/roland.js';
import { headerCheck, NO_SUM } from './roland-header-check.js';
import { fxTypes } from '../../js/devices/defs/roland-xv-map.js';
import { rangesAsOnUnit } from './range-emu.js';

let Unit = null, haveImage = () => false;
try { ({ Unit, haveImage } = await import('../../tools/roland/fantom/unit.mjs')); } catch { /* the emulator is not in this copy */ }
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

/** id: the OS image; at: routines and variables of that OS (named for what they do). */
export function mcEmu({ id, def, T, at }) {
  const opts = { skip: haveImage(id) ? false : 'no OS image' };
  const obj = (k) => def.objects.find((o) => o.key === k);
  const list = (m) => (Array.isArray(m[0]) || m[0]?.length ? m : [m]);
  const give = (u, msgs) => { for (const m of list(msgs)) { const p = parseDt1(Uint8Array.from(m), T.MODEL); assert.ok(p.ok); u.write(p.addr, Array.from(p.data)); } };
  const ask = (u, a, n) => u.read(intToAddr(a), n).flatMap((x) => x.data);
  /** Values a stored field can take: written raw, so that ranges are the OS's and not writeParam's. */
  function put(d, p, v) { if (p.set) p.set(d, v); else for (let i = (p.nibbles || 1) - 1, x = v; i >= 0; i--) { d[p.offset + i] = p.nibbles ? x & 15 : x; x >>= 4; } }
  const fetched = (u, key, base) => { const built = T.BUILT[key], d = T.defaults(built).fill(255); for (const q of built.parts) d.set(ask(u, (base ?? built.rebase(built.parts[0].address)) + q.address - built.parts[0].address, q.size), q.offset); return d; };

  /** Lowest and highest value of every parameter, by the message the editor sends for it. */
  function ends(u, key, only = () => true) {
    const built = T.BUILT[key], bad = [];
    let n = 0;
    for (const p of built.params) {
      if (p.hidden || p.fx || p.fxSlot !== undefined || !only(p)) continue;
      for (const v of [p.min, p.max]) {
        const d = T.defaults(built);
        put(d, p, v);
        if (p.rhythmOnly === v) { const b = built.params.find((x) => x.section === p.section && x.label === 'Sound'); d.set(T.RHYTHM_SOUND, b.offset - 2); give(u, b.send(0, ctx, d)); }
        const m = list(p.send(v, ctx, d));
        give(u, m);
        const q = parseDt1(Uint8Array.from(m[0]), T.MODEL);
        if (ask(u, addrToInt(q.addr), q.data.length).join() !== Array.from(q.data).join()) bad.push(`${p.section} ${p.label} ${v}`);
        n++;
      }
    }
    assert.deepEqual(bad, [], key);
    return n;
  }

  test('the OS answers the identity request as the editor expects', opts, () => {
    const u = new Unit(id), { m } = u, got = [];
    m.stub(at.sendIdentity, 0, (_m, _r4, r5) => { const p = m.r32(r5 + 4) >>> 0; got.push(Array.from(m.bytes(p + 4, m.r32(p)))); });
    m.call(at.identity, [u.at.sysex, 0x7f], 1e6);
    assert.equal(got.length, 1);
    assert.ok(def.identity(Uint8Array.from(got[0])));
    const [sim] = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
    assert.deepEqual(got[0].slice(3), sim.slice(3));
  });

  test('the OS keeps the lowest and highest value of every parameter: system, parts, arpeggio, chord', opts, () => {
    const u = new Unit(id), n = ['system', 'parts', 'arp', 'chord'].reduce((s, k) => s + ends(u, k), 0);
    assert.ok(n > 2100, String(n));
  });

  test('the same for the patch and the rhythm set (common, first and last pad)', opts, () => {
    const u = new Unit(id);
    let n = ends(u, 'patch');
    u.kind(2);
    n += ends(u, 'rhythm', (p) => ['common', `k${T.PADS[0]}`, `k${T.PADS.at(-1)}`].includes(p.section));
    assert.ok(n > 1700, String(n));
  });

  test('whole messages in the OS\'s own receiver: a wrong header is ignored; it does not look at the checksum, so the editor holds damaged messages back', opts, async () => {
    const u = new Unit(id), m = dt1(T.MODEL, 0x10, [0x01, 0, 0, 0], [1]);
    await headerCheck({ model: T.MODEL, obj: obj('patch'), send: (b) => u.receive(b), lax: NO_SUM, ctx });
    m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/); assert.deepEqual(def.tidySend([m], ctx), []);
  });

  test('the ends of a range moved past each other: the unit holds what the editor shows', opts, () => {
    const u = new Unit(id);
    assert.equal(rangesAsOnUnit(u, T, T.BUILT.patch, ctx), 8);
    assert.ok(rangesAsOnUnit(u, T, T.BUILT.system, ctx) > 0);
    u.kind(2);
    assert.equal(rangesAsOnUnit(u, T, T.BUILT.rhythm, ctx), 64);
  });

  test('every effect type goes in with its first values and lowest and highest parameters', opts, () => {
    const u = new Unit(id), built = T.BUILT.parts;
    let n = 0;
    for (const p of built.params.filter((x) => x.fx)) {
      const block = built.parts.find((x) => p.offset >= x.offset && p.offset < x.offset + x.size);
      for (let v = 0; v < fxTypes(T.id, p.fx).length; v++) {
        const d = T.defaults(built);
        put(d, p, v); p.after(d, v);
        give(u, p.send(v, ctx, d));
        for (const x of built.params.filter((y) => y.typeOffset === p.typeOffset && y.fxSlot !== undefined)) {
          const q = { ...x, ...x.dynamic(d, ctx) };
          if (q.hidden) continue;
          for (const w of [q.min, q.max]) { put(d, x, w + q.bias); give(u, x.send(w, ctx, d)); assert.equal(readParam(Uint8Array.from([...d.slice(0, x.offset), ...ask(u, x.address, 4), ...d.slice(x.offset + 4)]), { ...x, dynamic: undefined }), w, `${fxTypes(T.id, p.fx)[v].name} ${q.label} ${w}`); n++; }
        }
        assert.deepEqual(ask(u, block.address, block.size).slice(0, 1), [v]);
      }
    }
    assert.ok(n > 1100, String(n));
  });

  test('whole objects go into the memory being played and come back, for the first and the last part', opts, () => {
    const u = new Unit(id);
    for (const part of [0, 15]) {
      T.target.patch = T.target.rhythm = part;
      try {
        for (const key of Object.keys(T.BUILT)) {
          u.kind(key === 'rhythm' ? 2 : 1);
          const o = obj(key), built = T.BUILT[key], d = o.init();
          if (o.setName) o.setName(d, `Part ${part} ${key}`);
          for (const p of built.params) if (!p.hidden && !p.fx && p.fxSlot === undefined && !p.set) put(d, p, Math.max(p.min, p.max - 1)); // away from the first values
          give(u, o.sendAll.build(d, ctx));
          const got = fetched(u, key);
          for (const p of built.params) if (p.hidden && p.group !== 'Name') got.set(d.slice(p.offset, p.offset + (p.nibbles || 1)), p.offset); // reserved: the OS keeps nothing there
          assert.deepEqual([...got], [...d], `${key} part ${part}`);
        }
      } finally { T.target.patch = 0; T.target.rhythm = 9; }
    }
  });

  test('user memories answer in the editor\'s layout, first and last, and nothing lies beyond; the OS as it starts refuses writes there', opts, () => {
    const u = new Unit(id), { m } = u;
    const names = { patch: true, rhythm: true };
    for (const [kind, [, step, count]] of Object.entries(T.USER)) {
      const built = T.BUILT[kind];
      for (const i of [0, count - 1]) assert.equal(ask(u, T.userAddress(kind, i), step).length, built.size, `${kind} ${i}`);
      if (!T.place(T.userAddress(kind, count))) assert.equal(ask(u, T.userAddress(kind, count), step).length, 0, `${kind} beyond the last`); // else the next kind starts there
    }
    const write = (kind) => { // is a write kept?
      const o = obj(kind), d = o.init(), to = T.userAddress(kind, 1);
      if (names[kind]) o.setName(d, 'Is it kept'); else d.fill(1, d.length - 2);
      give(u, T.writeParts(T.BUILT[kind], d, 0x10, to));
      return fetched(u, kind, to).join() === d.join();
    };
    m.call(at.boot, [], 1e6); // the OS sets its own settings as at power on
    m.call(at.changed, [], 2e7);
    assert.equal(m.r8(at.protect), at.protectAtStart);
    if (at.protectAtStart) for (const kind of Object.keys(T.USER)) assert.equal(write(kind), false, kind);
    give(u, obj('patch').sendAll.build(obj('patch').init(), ctx)); // the sound of a part still goes in
    assert.deepEqual([...fetched(u, 'patch').slice(0, 12)], [...obj('patch').init().slice(0, 12)]);
  });

  test('knob messages set in the OS what the editor shows for them', opts, () => {
    const u = new Unit(id), model = u.at.model;
    const quick = (a, b, v, mask) => { u.at = { ...u.at, model: 0x5d }; u.write([0, 0, a, b], [v, mask]); u.at = { ...u.at, model }; };
    for (const kind of ['patch', 'rhythm']) {
      u.kind(kind === 'rhythm' ? 2 : 1);
      give(u, obj(kind).sendAll.build(obj(kind).init(), ctx));
      let d = obj(kind).init(), hits = 0;
      for (let b = 0; b < 0x1b; b++) for (const [v, mask] of [[b === 0x0a ? 2 : 60, 5], [b === 0x0a ? 3 : 66, 15]]) {
        const x = [(kind === 'rhythm' ? 0x20 : 0) + T.target[kind], b, v, mask], raw = Uint8Array.from([0xf0, 0x41, 0x10, 0x5d, 0x12, ...x, (128 - (x.reduce((s, y) => s + y, 0) & 127)) & 127, 0xf7]);
        const next = obj(kind).receive(raw, d);
        if (!next) continue;
        quick(...x);
        d = next; hits++;
        if (kind === 'patch') assert.deepEqual([...fetched(u, 'patch')], [...d], `${kind} ${b.toString(16)} ${v}`);
      }
      assert.deepEqual([...fetched(u, kind)], [...d], kind);
      assert.ok(hits > 35, String(hits));
    }
  });
}
