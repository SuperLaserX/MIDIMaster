// The Roland V-Piano editor against the unit's own OS (2.10): the main board and the sound board run in tools/roland/rd/vpiano.mjs, messages go in and out by MIDI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vpiano.js';
import { headerCheck } from './helpers/roland-header-check.js';

const tool = await import('../tools/roland/rd/vpiano.mjs').catch(() => null);
const opts = { skip: tool?.haveVpiano() ? false : 'needs the OS images under re/roland/sn' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, [S, U, Y] = def.objects;
let u = null, fresh = null;
/** The unit as it is after it was switched on. */
const boot = () => { if (!u) { u = tool.bootVpiano(); fresh = u.save(); } else fresh(); return u; };
const list = (m) => (!m?.length ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), own = (l) => l.map((m) => Uint8Array.from(m)).filter((m) => m[6] === 0x12);
/** With the times of the editor: 200000 steps of the emulator are 1 ms. */
const send = (m, quiet = 0) => list(m).flatMap((x) => own(u.send(Array.from(x), Math.max(quiet, 2e5 * Math.min(100, Math.max(def.minGap, def.gapAfter(Uint8Array.from(x))))))));
const read = (o, at) => { const d = o.init(); let n = 0; for (const r of at === undefined ? list(o === S ? def.requests[0].bytes(ctx) : T.askAll(o.key)(ctx)) : [def.fullDump[at].bytes(ctx)]) for (const m of send(r, 6e6)) { const p = parseDt1(m, T.MODEL), a = addrToInt(p.addr); if (o === S) { d.set(p.data, a & 0x3fff); n += p.data.length; } else { const x = o.receive(m, d, ctx); if (x) { d.set(x); n += p.data.length; } } } assert.equal(n, o.size, `${o.key} ${at}`); return d; };
const name = (o, i) => { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || x.size || 1)); return p ? `${p.group}/${p.label}` : i; };
const differ = (o, a, b) => [...a].flatMap((v, i) => (v === b[i] || (o === S && i >= T.CURRENT && i < T.USER) ? [] : [`${name(o, i)}: ${v}/${b[i]}`]));
const curve = (d) => [...d.slice(T.CURRENT, T.USER)];
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const write = (d, p, v) => { if (p.set) p.set(d, v); else if (p.nibbles) for (let i = 0; i < 4; i++) d[p.offset + i] = (v >> (12 - 4 * i)) & 15; else d[p.offset] = v; };
const values = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max, p.min + rnd(p.max - p.min + 1)]);
const shown = (o) => o.params.filter((p) => !p.hidden && !p.readOnly);

test('the unit answers the identity request and every request of the editor, piece by piece', opts, () => {
  boot();
  assert.ok(u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).some((m) => def.identity(Uint8Array.from(m))));
  const tone = own(u.send(def.requests[0].bytes(ctx), 6e6)); assert.equal(tone.length, def.fullDump[0].expect); assert.equal(tone.reduce((n, m) => n + parseDt1(m, T.MODEL).data.length, 0), S.size);
  for (const k of ['setup', 'system']) assert.deepEqual(T.askAll(k)(ctx).flatMap((r) => send(r)).map((m) => [...parseDt1(m, T.MODEL).addr, parseDt1(m, T.MODEL).data.length].join()), T.BUILT[k].parts.map((p) => [p.address >> 21, (p.address >> 14) & 127, (p.address >> 7) & 127, p.address & 127, p.size].join()));
  for (const o of [S, U, Y]) { const d = read(o); assert.deepEqual(differ(o, d, T.safe(o.key, d)), [], `${o.key}: every value of the unit is one the editor knows`); }
});

test('the 28 presets: names, pianos and values that the editor knows', opts, () => {
  boot();
  for (let i = 0; i < 28; i++) { const d = read(S, 3 + i); assert.equal(S.name(d), T.PIANOS[i]); assert.equal(T.get(d, 'piano'), i); const x = T.safe('tone', d); x.set(d.slice(0, 16)); assert.deepEqual(differ(S, d, x), [], S.name(d)); }
  assert.ok(T.isEmpty(read(S, 31)));
});

for (const o of [S, U, Y]) test(`whole sends (${o.key}): the lowest, the highest and mixed values of every setting are kept as sent`, opts, () => {
  boot();
  for (const what of ['min', 'max', 'mix', 'mix', 'init']) {
    const d = o.init();
    if (what !== 'init') for (const p of shown(o)) { if (p.key === 'tone') continue; const v = values(p); write(d, p, what === 'mix' ? v[rnd(v.length)] : what === 'min' ? v[0] : p.options ? v.at(-1) : v[1]); }
    if (o === U) { write(d, o.params.find((p) => p.key === 'tone'), what === 'max' ? 27 : rnd(28)); }
    const x = T.safe(o.key, d); send(T.write(o.key, x, 0x10)); u.run(3e7);
    assert.deepEqual(differ(o, read(o), x), [], `${o.key} ${what}`);
  }
});

for (const [k, part] of [[0, 'first half'], [1, 'second half']]) test(`every control of the tone alone changes its own setting and nothing else (${part})`, opts, () => {
  boot(); let now = read(S);
  const all = shown(S).filter((p) => !/\d\d$/.test(p.key) || /(21|47|87)$/.test(p.key));
  for (const p of all.slice(...(k ? [all.length >> 1] : [0, all.length >> 1]))) {
    const v = values(p).filter((x) => x !== p.get(now)), d = now.slice(); write(d, p, v[rnd(v.length)]); const m = list(p.send(p.get(d), ctx, d)), back = send(m);
    if (p.key === 'piano') u.run(3e7);
    if (/^stretch(Lo|Hi)/.test(p.key)) assert.equal(parseDt1(back.at(-1), T.MODEL).data.length, 176);
    now = read(S); assert.deepEqual(differ(S, now, d), [], p.key);
  }
});

for (const o of [U, Y]) test(`every control of the ${o.key} alone changes its own setting and nothing else`, opts, () => {
  boot(); let now = read(o);
  for (const p of shown(o)) {
    if (p.key === 'tone') continue;
    const cur = p.get ? p.get(now) : p.nibbles ? -1 : now[p.offset], v = values(p).filter((x) => x !== cur), d = now.slice(); write(d, p, v[rnd(v.length)]); send(p.send(0, ctx, d));
    now = read(o); assert.deepEqual(differ(o, now, d), [], p.key);
  }
});

test('the ranges of the pedals stay as they are after whole sends', opts, () => {
  boot(); const raw = () => u.read(0x20000011, 2).concat(u.read(0x3000011c, 2)), low = raw(), ram = () => Buffer.from(u.m.ram).toString('latin1');
  const before = ram().length; assert.ok(before); send(T.write('system', read(Y), 16)); send(T.write('setup', read(U), 16)); assert.deepEqual(raw(), low);
  for (const m of [...T.write('system', Y.init(), 16), ...T.write('setup', U.init(), 16)]) { assert.equal(T.skipOnSend(Uint8Array.from(m)), null); }
});

test('choosing a tone in the setup loads it, and the reply brings the new tone', opts, () => {
  boot(); const p = U.params.find((x) => x.key === 'tone'), d = read(U);
  for (const v of [8, 26]) {
    write(d, p, v); const [dt, rq] = p.send(v, ctx, d); send(dt); u.run(14e7 * (def.gapAfter(Uint8Array.from(dt)) / 700)); send(rq);
    const t = read(S); assert.equal(S.name(t), T.PIANOS[v]); assert.deepEqual(differ(U, read(U), d), []);
  }
});

test('storing: the tone goes to the memory without touching the tone that plays, is there after the flash is written, and can be selected', opts, () => {
  boot(); const was = read(S), d = S.init(); S.nameField.set(d, 'My piano'); T.put(d, 'piano', 11); T.put(d, 'hammer40', -33); T.put(d, 'stretchLo', 2);
  const m = S.slots.store(1, 41, ctx, d), erased = u.s.flash.erases.length; for (const x of m) send(x); u.run(3e8);
  assert.equal(u.s.flash.erases.length - erased, 4); assert.deepEqual(u.read(0x04000004, 2), [0, 0]);
  const k = def.fullDump.findIndex((s) => s.label === 'User tone 042'); assert.deepEqual(differ(S, read(S, k), T.safe('tone', d)), []); assert.deepEqual(differ(S, read(S), was), []);
  assert.equal(u.read(0x04000010, 100)[41], 1); assert.ok(T.isEmpty(read(S, k + 1)));
  send(S.slots.recall(1, 41, ctx)); u.run(1.4e8); const t = read(S); assert.equal(S.name(t), 'My piano'); assert.deepEqual(differ(S, t, T.safe('tone', d)), []);
  assert.notDeepEqual(curve(t), curve(was)); // the unit works out the curve itself
  send(S.slots.recall(1, 42, ctx)); u.run(1.4e8); assert.equal(S.name(read(S)), 'My piano'); // an empty tone is refused
  send(S.slots.recall(0, 27, ctx)); u.run(1.4e8); assert.equal(S.name(read(S)), 'Metallic SB');
});

test('the curve in use is copied to the user tuning', opts, async () => {
  boot(); let done = null; const api = { ctx, data: read(S), send: async (l) => { send(l); }, g: { client: { request: async (r, o) => { for (const m of send(r)) o.collect({ raw: m }, m); } } }, setData: (d) => { done = d; }, refresh() {}, toast() {} };
  await S.actions[0].run(api); const t = read(S); assert.deepEqual([...t.slice(T.USER, T.USER + 176)], curve(t)); assert.deepEqual([...done], [...t]);
  // with the type User the curve of the keys is the one in use
  const now = t.slice(); for (const [k, v] of [['stretchLo', 3], ['stretchHi', 3], ['curve10', -123], ['curve80', 77]]) { const p = S.params.find((x) => x.key === k); write(now, p, v); p.after?.(now, v, ctx); send(p.send(v, ctx, now)); }
  assert.deepEqual(curve(read(S)), curve(now));
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', opts, async () => { boot(); await headerCheck({ model: T.MODEL, obj: S, ctx, p: S.params.find((x) => x.label === 'Sound Lift'), lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] /* its OS does not look at the sum */, send: (m) => u.send(Array.from(m), 12e6) }); });
