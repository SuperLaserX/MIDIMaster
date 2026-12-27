// Boss GT-1000 and GT-1000CORE: parameters, addresses, the chain, assignments, the editor against a demo unit, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gt from '../js/devices/defs/boss-gt1000.js';
import core from '../js/devices/defs/boss-gt1000core.js';
import { _test as TG } from '../js/devices/defs/boss-gt1000.js';
import { _test as TC } from '../js/devices/defs/boss-gt1000core.js';
import { FX_TYPES, MODEL, PLACES, validChain } from '../js/devices/defs/boss-gt1000-params.js';
import * as D from '../js/devices/defs/boss-gt1000-data.js';
import { nameOf, setName } from '../js/devices/defs/boss-gt1000-translate.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, dt1, rq1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { identityTakes } from '../js/devices/identify.js';
import { wrongHeaders } from './helpers/roland-header.js';

const UNITS = [['GT-1000', gt, TG], ['GT-1000CORE', core, TC]], ctx = { deviceId: 0x10, names: {} }, U8 = (m) => Uint8Array.from(m);
const obj = (def, k) => def.objects.find((o) => o.key === k), list = (m) => (m[0] === 0xf0 ? [m] : m), hidden = (p, d) => !!(p.dynamic?.(d, ctx)?.hidden ?? p.hidden);
const get = (p, d) => (p.get ? p.get(d) : readParam(d, p)), set = (p, d, v) => (p.set ? p.set(d, v) : writeParam(d, p, v));
const split = (b) => { const out = []; for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); out.push(U8(b.slice(i, j + 1))); i = j + 1; } return out; };
function bench(def) {
  const sim = def.simulate(), sent = [], c = { ...ctx };
  const client = {
    send: async (b) => { sent.push(b); sim.handle(b); },
    request: async (b, o) => { const r = sim.handle(U8(b)).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; },
  };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}

test('every parameter holds and shows its whole range, and keys are unique', () => {
  for (const [name, def] of UNITS) {
    let n = 0;
    for (const o of def.objects) {
      const keys = new Set(), d = o.init(ctx); assert.equal(d.length, o.size, o.key); assert.ok(d.every((b) => b < 128));
      for (const p of o.params) {
        assert.ok(!keys.has(p.key), p.key); keys.add(p.key); n++;
        if (p.get) continue;
        const l = p.options?.map(([v]) => v), all = l ?? [p.min, p.max, p.default ?? p.min];
        for (const v of l && l.length > 12 ? [l[0], l.at(-1)] : all) { const e = U8(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, `${name} ${o.key} ${p.key} ${v}`); assert.ok(e.every((b) => b < 128)); if (p.format) assert.ok(p.format(v), p.key); if (p.format && p.parse) assert.equal(p.format(p.parse(p.format(v))), p.format(v), `${p.key} ${v}`); }
        const first = readParam(d, p); if (!p.hidden) assert.ok(l ? l.includes(first) : first >= p.min && first <= p.max, `${name} ${o.key} ${p.key}: first value ${first}`);
      }
    }
    assert.ok(n > 2500, name);
  }
});

test('texts of the other model are gone', () => {
  for (const [name, def] of UNITS) for (const o of def.objects) for (const p of o.params) {
    if (p.hidden) continue;
    assert.ok(!/\*/.test(p.label) && !/\w>\w/.test(p.label) && p.label, `${name} ${p.key} ${p.label}`);
    for (const [, t] of p.options ?? []) assert.ok(t !== '' && !/\*$/.test(t), `${name} ${p.key} ${t}`);
  }
});

test('parameters cover every documented byte', () => {
  for (const [name, def, { P }] of UNITS) for (const [k, L] of [['patch', P.PATCH], ['system', P.SYSTEM]]) {
    const used = new Uint8Array(L.size), o = obj(def, k);
    for (const p of o.params) used.fill(1, p.offset, p.offset + (p.nibbles || 1));
    used.fill(1, P.CHAIN_AT, k === 'patch' ? P.CHAIN_AT + 49 : 0);
    for (const b of L.parts) for (const block of [b.block, `${b.block}Bass`]) for (const r of (D.BLOCKS[block] ?? []).filter((x) => x[5] !== 'ON OFF STATE')) for (let i = 0; i < r[1]; i++) assert.ok(used[b.offset + r[0] + i], `${name} ${b.name} ${r[5]}`);
  }
});

test('a parameter goes to its own address', () => {
  for (const [name, def, { P }] of UNITS) for (const [k, L] of [['patch', P.PATCH], ['system', P.SYSTEM]]) {
    const o = obj(def, k), d = o.init(ctx);
    for (const p of o.params) {
      if (p.readOnly || p.key.startsWith('chain_')) continue;
      const part = L.parts.find((b) => p.offset >= b.offset && p.offset < b.offset + b.size), a = part.address + p.offset - part.offset;
      assert.ok(list(p.send(0, ctx, d)).some((m) => { const x = parseDt1(U8(m), MODEL); return x.ok && addrToInt(x.addr) <= a && addrToInt(x.addr) + x.data.length > a; }), `${name} ${k} ${p.key}`);
    }
  }
  const { P } = TG; assert.deepEqual(PLACES.user(249).map((a) => intToAddr(a)), [[0x21, 0x79, 0, 0], [0x23, 0x73, 0, 0], [0x25, 0x6d, 0, 0]]);
  assert.deepEqual(intToAddr(P.PATCH.part('fx1').address).slice(0, 2), [0x10, 0]); assert.deepEqual(TG.stompAddress(9, 43), TG.stompAddress(0, 43) + 9 * 128 * 128);
  assert.deepEqual([0, 37, 43].map((i) => intToAddr(TG.stompAddress(0, i))), [[0x30, 0x0a, 0, 0], [0x30, 0x14, 0, 0], [0x30, 0x28, 0, 0]]);
});

test('the chain always stays one the unit takes, and linked elements stay side by side', () => {
  for (const [name, def, { P }] of UNITS) {
    const o = obj(def, 'patch'), d = o.init(ctx), ps = o.params.filter((p) => p.key.startsWith('chain_')), links = [52, 69, 82].map((n) => P.byKey.get(`efct_${n}`)), chain = () => Array.from(d.slice(P.CHAIN_AT, P.CHAIN_AT + 49));
    assert.equal(ps.length, P.core ? 47 : 48); assert.ok(validChain(chain()));
    for (let n = 0; n < 500; n++) {
      const p = ps[(n * 13) % ps.length]; if (n % 9 === 0) { const l = links[(n / 9) % 3]; set(l, d, 1 - get(l, d)); assert.ok(validChain(chain(), P.linksOf(d)), `${n} ${l.label}`); }
      const dyn = p.dynamic(d); if (dyn.hidden) continue;
      const v = dyn.options[(n * 7) % dyn.options.length][0]; p.set(d, v); assert.equal(p.get(d), v, `${name} ${p.label}`); assert.ok(validChain(chain(), P.linksOf(d)), `${n} ${p.label}`);
    }
    d.fill(0, P.CHAIN_AT, P.CHAIN_AT + 49); assert.ok(validChain(P.chainOf(d)), 'a broken chain is replaced');
    const on = P.byKey.get('efct_52'), msgs = on.send(1, ctx, d).map((m) => parseDt1(U8(m), MODEL)); assert.deepEqual(msgs.map((m) => m.data.length), [49, 1], 'the chain goes before its link');
  }
  const c = [...D.CHAIN_ORDER], swap = (a, b) => { const l = [...c], i = l.indexOf(a), j = l.indexOf(b); [l[i], l[j]] = [l[j], l[i]]; return l; };
  assert.ok(!validChain(swap(35, 37)) && !validChain(swap(35, 36)) && !validChain(swap(44, 34)) && !validChain(swap(35, 40)));
});

test('only the chosen FX type shows', () => {
  for (const [name, def, { P }] of UNITS) for (const f of P.FXS.map((n) => `fx${n}`)) {
    const o = obj(def, 'patch'), d = o.init(ctx);
    for (const [t, [type]] of FX_TYPES.entries()) {
      writeParam(d, P.byKey.get(`${f}_1`), t);
      const groups = new Set(o.params.filter((p) => p.section === f && !hidden(p, d)).map((p) => p.group.replace(/:.*/, '')));
      assert.deepEqual([...groups], [f.toUpperCase(), type], name);
      assert.ok(o.params.filter((p) => p.section === f && !hidden(p, d)).length > 4, type);
    }
  }
  const { P } = TG, o = obj(gt, 'patch'), d = o.init(ctx), shown = (s, g) => o.params.filter((p) => p.section === s && p.group.startsWith(g) && !hidden(p, d)).map((p) => p.label);
  writeParam(d, P.byKey.get('mdly_1'), 11); assert.ok(shown('delay', 'MASTER').includes('FALL TIME') && !shown('delay', 'MASTER').includes('TIME') && !shown('delay', 'MASTER').includes('FADE TIME'));
  writeParam(d, P.byKey.get('rev_1'), 9); assert.ok(shown('space', 'REVERB').includes('SPREAD TIME') && !shown('space', 'REVERB').includes('DENSITY'));
});

test('assignments: every target with its own range, sent whole', () => {
  for (const [name, def, { P }] of UNITS) {
    const o = obj(def, 'patch'), d = o.init(ctx), ps = o.params.filter((p) => p.group === 'Assign 3'), by = (l) => ps.find((p) => p.label === l), target = by('TARGET'), lo = by('TARGET MIN'), hi = by('TARGET MAX');
    for (const t of P.TARGETS.keys()) {
      target.set(d, t); assert.equal(target.get(d), t); assert.ok(target.dynamic(d).options.some(([x]) => x === t));
      const r = lo.dynamic(d); if (r.hidden) { assert.match(P.TARGETS.get(t).label, /^MIDI (CC|PC)#/); continue; }
      const v = [readParam(d, lo), readParam(d, hi)]; assert.deepEqual(v, [r.min, r.max], `${name} ${t}`); for (const x of v) assert.ok(r.options ? r.options.some(([y]) => y === x) : r.format(x), `${t}`);
    }
    for (const p of ps) { const m = parseDt1(U8(p.send(0, ctx, d)), MODEL); assert.equal(m.data.length, 44); }
    by('ACTIVE FROM').set(d, 120); by('ACTIVE TO').set(d, 5); assert.ok(readParam(d, by('ACTIVE FROM')) < readParam(d, by('ACTIVE TO')));
  }
  assert.deepEqual([TG.P.TARGETS.size, TC.P.TARGETS.size], [1442, 1175]);
});

test('the editor reads, selects, stores and edits a demo unit', async () => {
  for (const [name, def, { P }] of UNITS) {
    const { sim, api, sent } = bench(def), o = obj(def, 'patch'), d = await o.fetch(api);
    assert.equal(nameOf(d), 'DEMO 1'); assert.equal(nameOf(await o.slots.fetch(api, 0, 41)), 'DEMO 42'); assert.equal(await o.slots.fetchName(api, 0, 249), 'DEMO 250'); assert.equal(sent.length, 0, 'user patches are read without choosing them');
    assert.ok(o.slots.scanNote(1) && !o.slots.scanNote(0)); assert.equal(nameOf(await o.slots.fetch(api, 1, 3)), 'PRESET 4'); assert.deepEqual(Array.from(sent[0].slice(8, 16)), [0, 0, 0, 0, 0, 0, 15, 13]);
    await o.slots.play(api, 0, 199); assert.equal(nameOf(await o.fetch(api)), 'DEMO 200');
    const e = setName(U8(d), 'My sound'); for (const x of o.slots.store(0, 98, ctx, e)) { assert.ok(x.length <= 256); sim.handle(U8(x)); }
    assert.ok(await o.slots.stored(api, 0, 98, e)); assert.ok(!await o.slots.stored(api, 0, 97, e));
    for (const [i, q] of o.params.entries()) {
      if (i % 11 || q.key.startsWith('chain_') || q.key.startsWith('name_') || (q.hidden && !q.send)) continue;
      const opts = q.dynamic?.(d, ctx)?.options ?? q.options, last = opts ? opts.at(-1)[0] : q.max; set(q, d, last); for (const x of list(q.send(last, ctx, d))) sim.handle(U8(x));
    }
    const live = await o.fetch(api); setName(live, nameOf(d)); assert.deepEqual(live, d);
    const s = obj(def, 'system'), sd = await s.fetch(api); assert.deepEqual(Array.from(sd.slice(0, 4)), [0, 0, 12, 7]);
    assert.ok(s.sendAll.build(sd, ctx).every((x) => { const a = addrToInt(parseDt1(U8(x), MODEL).addr); return a >= 4 && a < P.SYSTEM.part('setup').address; }), 'neither the patch number nor the current state is sent');
    const n = obj(def, 'stompbox'), nd = await n.slots.fetch(api, 0, 6); assert.equal(n.nameField.length, 44); assert.ok(n.nameField.every((f) => f.label && f.get(nd) === 'STOMPBOX 7')); n.nameField[43].set(nd, 'Mine'); for (const x of n.slots.store(0, 6, ctx, nd)) sim.handle(U8(x)); assert.deepEqual(await n.slots.fetch(api, 0, 6), nd);
    assert.equal(o.slots.banks.length, P.core ? 2 : 3);
  }
  const { sim, api } = bench(gt), o = obj(gt, 'patch'); assert.equal(nameOf(await o.slots.fetch(api, 2, 0)), 'PEDALBOARD');
  for (const x of o.slots.store(2, 0, ctx, setName(o.init(ctx), 'Board 2'))) sim.handle(U8(x)); assert.equal(nameOf(await o.slots.fetch(api, 2, 0)), 'Board 2');
});

test('.syx, complete dump, library and what is not sent', () => {
  for (const [name, def] of UNITS) {
    const { sim } = bench(def), all = [];
    for (const k of ['patch', 'system', 'stompbox']) { const o = obj(def, k), d = o.init(ctx), back = o.fromSyx(split(o.toSyx(d, ctx))); assert.deepEqual(back, d, k); }
    for (const s of def.fullDump) { const got = list(s.bytes(ctx)).flatMap((x) => sim.handle(U8(x))); assert.ok(got.every(s.accept) && s.expect(got) && !s.expect(got.slice(1)), s.label); all.push(...got); }
    const items = def.libraryItems(all), n = (o) => items.filter((x) => x.object === o).length;
    assert.deepEqual([n('patch'), n('system'), n('stompbox'), n(null)], [name === 'GT-1000' ? 252 : 251, 1, 10, 0]); assert.equal(items.find((x) => x.key === 'user.249').name, 'DEMO 250');
    assert.ok(all.every((x) => def.skipOnSend(x) === null && def.recognise(x)));
    const say = (a, b = [1]) => dt1(MODEL, 0x10, a, b); assert.ok([say([0x7f, 0, 1, 0], [0, 1]), say([0, 0x7f, 0, 0]), say([0x30, 0, 0, 0]), rq1(MODEL, 0x10, [0x7f, 0, 0, 0], 1)].every((m) => def.skipOnSend(m)));
    const bad = say([0x10, 0, 0, 0], [65]); bad[bad.length - 2] ^= 1; assert.match(def.skipOnSend(bad), /checksum/);
    assert.equal(!!def.skipOnSend(say([0x28, 0, 0, 0], [65])), name !== 'GT-1000', 'only the GT-1000 has a pedalboard');
  }
});

test('whole messages: another model, maker or device ID is not taken; the identity reply tells the models apart', () => {
  const reply = (nn, vv) => U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x4f, 3, 0, 0, nn, 0, vv, 0, 0xf7]), takes = (def, r) => identityTakes({ sysex: '41' }, def, r);
  assert.deepEqual([[0, 1], [1, 1], [2, 0]].map((r) => [takes(gt, reply(...r)), takes(core, reply(...r))]), [[true, false], [true, false], [false, true]]);
  for (const [, def] of UNITS) {
    const ask = rq1(MODEL, 0x10, [0x10, 0, 0, 0], 16), put = dt1(MODEL, 0x10, [0x10, 0, 0, 0], [66]);
    assert.equal(def.simulate().handle(U8(ask)).length, 1); { const s = def.simulate(); s.handle(U8(put)); assert.equal(s.state.live[0], 66); }
    for (const [what, m] of wrongHeaders(ask, MODEL).slice(0, 5)) assert.ok(!(def.simulate().handle(m) ?? []).length, what);
    for (const [what, m] of wrongHeaders(put, MODEL)) { const s = def.simulate(), b = U8(s.state.live); s.handle(m); assert.deepEqual(s.state.live, b, what); }
  }
});

test('shared model: exact between units of one model, sensible from another', () => {
  for (const [name, def] of UNITS) {
    const o = obj(def, 'patch'), d = o.init(ctx), { P, T } = name === 'GT-1000' ? TG : TC, c = o.toCommon(d); assert.deepEqual(o.fromCommon(c).data, d);
    const fx = { dynamics: { type: 'compressor', level: 1 }, distortion: { type: 'MUFF FUZZ', drive: 0.5, level: 1 }, eq: { type: 'EQ', bands: [{ kind: 'lowshelf', gain: 6, hz: 100 }, { kind: 'peak', gain: -4, hz: 1000, q: 2 }] }, modulation: { type: 'Phaser', rate: 0.4, depth: 0.7, level: 0.9 }, pitch: { type: 'Pitch shifter', cents: 700, level: 0.5 }, delay: { type: 'Delay', ms: 2500, feedback: 0.3, level: 0.5 }, reverb: { type: 'Plate', seconds: 3.2, preDelayMs: 40, level: 0.35 } };
    const { data, report } = o.fromCommon({ name: 'From else', kind: 'effect', effects: fx }); assert.equal(nameOf(data), 'From else'); assert.deepEqual(report.dropped, []);
    const e = o.toCommon(data).effects; assert.deepEqual([e.distortion.type, e.distortion.drive, e.modulation, e.pitch.cents, e.delay.ms, e.delay.feedback, e.reverb.type, e.reverb.seconds, e.reverb.preDelayMs], ['MUFF FUZZ', 0.5, { type: 'Phaser', rate: 0.4, depth: 0.7, level: 0.9 }, 700, 2500, 0.3, 'PLATE', 3.2, 40]);
    assert.deepEqual(e.eq.bands.map((b) => b.gain), [6, 0, -4, 0]); assert.match(T.summary(data), /COMPRESSOR > DISTORTION 1 > PHASER/); assert.ok(validChain(P.chainOf(data)));
  }
});
