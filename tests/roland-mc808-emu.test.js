// The Roland MC-808 editor against the unit's own OS 1.03: tests/helpers/mc-emu.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dt1, parseDt1, intToAddr } from '../js/core/midi/roland.js';
import def, { _test as T } from '../js/devices/defs/roland-mc808.js';
import { mcEmu } from './helpers/mc-emu.js';

mcEmu({
  id: 'mc808', def, T,
  at: { identity: 0x8c088aa0, sendIdentity: 0x8c09c250, boot: 0x8c09ab80, changed: 0x8c088760, protect: 0x8c323066, protectAtStart: 1 },
});

// PC Mode, the sample messages and the names of banks: no manual names them. The file system and the screen's window code are stubbed.
let Unit = null, haveImage = () => false;
try { ({ Unit, haveImage } = await import('../tools/roland/fantom/unit.mjs')); } catch { /* the emulator is not in this copy */ }
const opts = { skip: haveImage('mc808') ? false : 'no OS image' }, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k), PROTECT = 0x8c323066, OPEN = 0x8c1499b0, CLOSE = 0x8c149930, WINDOW = 0x8fb80000;

function running() {
  const u = new Unit('mc808'), { m } = u, acks = [], file = [], stops = [];
  for (const a of [0x8c3163b0, 0x8c316450, 0x8c316220, 0x8c316170]) m.stub(a, 0); // the kernel's waits
  m.stub(0x8c1a9080, 0, () => { stops.push(1); return 0; }); // the sequencer's stop
  m.stub(0x8c0ee4e0, 0, () => { acks.push(Array.from(m.bytes(0x8c324e34, m.r32(0x8c324e30)))); return 0; });
  m.call(0x8c09ab80, [], 1e6);
  m.call(0x8c088760, [], 2e7);
  m.stub(0x8c2ae4f0, 0); m.stub(0x8c2ae440, 0, (_m, _f, from, size) => { file.push(Buffer.from(m.bytes(from, size))); return size; });
  m.stub(0x8c08b9f0, 1); m.stub(0x8c08ba20, 1); m.w32(0x8c58cfb0, 1);
  const give = (msgs) => { for (const x of msgs) { const p = parseDt1(Uint8Array.from(x), T.MODEL); assert.ok(p.ok); u.write(p.addr, Array.from(p.data)); } };
  return {
    u, m, acks, stops, give, saved: () => Buffer.concat(file.splice(0)),
    /** The screen loop's part of 0F 00 7F 00, which only notes the request. */
    page: (on) => { m.call(on ? OPEN : CLOSE, [WINDOW], 2e7); m.call(0x8c088760, [], 2e7); },
    ask: (addr, n) => u.read(addr, n).flatMap((x) => x.data),
  };
}

test('PC Mode: every kind of user memory is kept, first and last, and the saved file changes only there; Patch Protect does not count', opts, () => {
  const r = running(), { m, u } = r, [open, save, close] = T.PC.keep(ctx, []);
  const store = (kind, i) => {
    const o = obj(kind), d = o.init(), at = T.userAddress(kind, i), built = T.BUILT[kind];
    for (const p of built.params) if (!p.hidden && !p.fx && p.fxSlot === undefined && !p.set && !p.nibbles) d[p.offset] = i ? p.max : Math.min(p.max, p.min + 1);
    if (o.setName && ['patch', 'rhythm'].includes(kind)) o.setName(d, `Kept ${i}`);
    r.give(T.writeParts(built, d, 0x10, at));
    return built.parts.every((q) => { const got = r.ask(intToAddr(at + q.address - built.parts[0].address), q.size); return [...got.keys()].every((k) => !used[kind].has(q.offset + k) || got[k] === d[q.offset + k]); });
  };
  const used = Object.fromEntries(Object.keys(T.USER).map((k) => [k, new Set(T.BUILT[k].params.filter((p) => !p.hidden || p.group === 'Name').flatMap((p) => Array.from({ length: p.nibbles || 1 }, (_, i) => p.offset + i)))]));
  assert.equal(m.r8(PROTECT), 1);
  assert.equal(store('patch', 3), false, 'refused before');
  r.give([save]);
  assert.equal(r.saved().length, 0, 'no save before');
  r.give([open]);
  assert.deepEqual(r.ask([0x0f, 0, 0x7f, 0], 1), [1]);
  r.page(true);
  assert.deepEqual([m.r8(PROTECT), r.stops.length, r.acks.at(-1)], [0, 1, [0xf0, 0x41, 0x10, 0, 0, 0x14, 0x12, 0x0f, 0, 0x7f, 1, 1, 0x70, 0xf7]]);
  assert.equal(T.PC.answers(Uint8Array.from(r.acks.at(-1))), 1, 'the editor understands the answer');
  for (const [prop, banks] of [[21, 8], [22, 2]]) for (let b = 0; b < banks; b++) m.call(0x8c1a6db0, [0x8c62c0e0, prop, 1, b], 2e7); // Patch Protect of every bank
  r.give([save]);
  let before = r.saved();
  assert.equal(before.length, 0x12aa6e);
  r.give([save]);
  assert.ok(before.equals(r.saved()), 'a save without a change is the same file');
  // where the file holds each kind, and its size for one memory
  const SECTION = { patch: [0x80, 0x95890], rhythm: [0x95890, 0x1198a0], arp: [0x1199ce, 0x12a25e], chord: [0x12a25e, 0x12aa6e] };
  for (const [kind, [, , count]] of Object.entries(T.USER)) {
    const [from, end] = SECTION[kind], one = Math.floor((end - from) / count);
    for (const i of [0, count - 1]) {
      assert.ok(store(kind, i), `${kind} ${i}`);
      r.give([save]);
      const now = r.saved(), changed = [];
      for (let k = 0; k < now.length; k++) if (now[k] !== before[k]) changed.push(k);
      before = now;
      assert.ok(changed.length, `${kind} ${i}: is in the file`);
      const head = end - from - one * count;
      assert.ok(changed[0] >= from + one * i && changed.at(-1) < from + head + one * (i + 1), `${kind} ${i}: ${changed[0].toString(16)}-${changed.at(-1).toString(16)}`);
    }
  }
  r.give([close]);
  r.page(false);
  assert.deepEqual([m.r8(PROTECT), T.PC.answers(Uint8Array.from(r.acks.at(-1)))], [1, 0]);
  assert.equal(store('patch', 5), false, 'refused after');
  r.give([save]);
  assert.equal(r.saved().length, 0);
});

test('the names of a bank come as the editor asks for them', opts, async () => {
  const r = running(), { m } = r, names = async (kind, b) => {
    let list = [];
    const api = { ctx, g: { client: { request: async (raw, o) => {
      const d = Array.from(raw).slice(7, -2), size = d.slice(4).reduce((a, x) => a * 128 + x, 0);
      for (const x of r.u.read(d.slice(0, 4), size)) { const answer = Uint8Array.from(dt1(T.MODEL, 0x10, x.addr, x.data)); if (o.match(null, answer)) break; o.collect(null, answer); }
      return { messages: [1] };
    } } } };
    list = await T.PC.bankNames(api, kind, b);
    return list;
  };
  for (const kind of ['patch', 'rhythm']) for (const b of T.BANKS[kind].filter((x) => x.user)) {
    const o = obj(kind), d = o.init();
    o.setName(d, `Last ${b.label}`.slice(0, 12));
    m.w8(PROTECT, 0);
    r.give(T.writeParts(T.BUILT[kind], d, 0x10, T.userAddress(kind, b.from + 127)));
    const got = await names(kind, b);
    assert.equal(got.length, 128, `${kind} ${b.label}`);
    assert.equal(got[127], o.name(d).padEnd(12));
  }
});

test('samples: each setting keeps its lowest and highest value, and a job gets what the editor sends', opts, () => {
  const r = running(), { u, m } = r, o = obj('sample'), store = new Map(), cannot = [];
  // one sample, number 1, in memory: its record is in a map instead of the sample file system
  for (const a of [0x8c316640, 0x8c316810, 0x8c041ea0]) m.stub(a, 0);
  m.stub(0x8c316170, 0, () => { m.call(0x8c05a3b0, [0x8c32ca50], 5e6); return 1; });
  m.stub(0x8c060d50, 0, (_m, _r4, a, buf, n) => { m.put(buf, store.get(a) ?? new Uint8Array(n)); return 0; });
  m.stub(0x8c060de0, 0, (_m, _r4, a, _buf, n) => { store.set(a, Uint8Array.from(m.bytes(0x8c3400c0, n))); return 0; });
  m.w16(0x8c32e87a, 5);
  for (const k of [0, 12]) if (!m.r32(0x8c32e5e0 + k)) m.w32(0x8c32e5e0 + k, 0x8f800000 + k * 0x10000);
  const flat = (x) => (Array.isArray(x[0]) || x[0]?.length ? x : [x]);
  r.give(flat(o.slots.recall(0, 0, ctx)));
  assert.deepEqual(r.ask([0x0f, 1, 0, 0], 3), [2, 0, 1]);
  let n = 0;
  for (const p of o.params) for (const v of [p.min, p.max]) {
    const d = o.init();
    if (p.set) p.set(d, v); else d[p.offset] = v;
    const msgs = flat(p.send(v, ctx, d));
    if (!msgs[0]?.length) continue;
    r.give(msgs);
    const q = parseDt1(Uint8Array.from(msgs[0]), T.MODEL);
    if (r.ask(q.addr, q.data.length).join() !== Array.from(q.data).join()) cannot.push(p.label); else n++;
  }
  // a sample without audio has no start or end but 0
  assert.ok([...new Set(cannot)].every((l) => /^(Start|End|Start beat|End beat)$/.test(l)), [...new Set(cannot)].join());
  assert.ok(n > 80, `${n}: ${[...new Set(cannot)].join()}`);
  let started = 0;
  const fields = [];
  m.stub(0x8c04ec30, 0, () => { started++; return 0; });
  m.hooks.set(0x8c044e70, () => { fields.push([m.cpu.r[5], m.cpu.r[6]]); return false; });
  const job = (c, data) => { started = fields.length = 0; u.write([0x0f, 1, c, 0], data); return [started, Object.fromEntries(fields)]; };
  assert.deepEqual([job(0x11, [1])[0], job(0x13, [0])[0], job(0x12, [0, 1])[0]], [1, 1, 1]);
  assert.equal(job(0x11, [1])[1][4], 0);
  assert.equal(job(0x13, [1])[1][4], 5);
  assert.ok(Object.values(job(0x14, [0, 3, 16])[1]).includes(400));
  const stretch = Object.values(job(0x15, [7, 41, 64, 4, 9])[1]);
  assert.ok([1200, 4, 9].every((v, i) => stretch.includes(v - (i ? 1 : 0))), stretch.join()); // 120.0 %, type and quality from 0
});
