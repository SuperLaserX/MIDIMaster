// The Roland RD-700SX editor against the unit's own OS (1.07): the whole OS runs in tools/roland/ckp (rd700sx.mjs), messages go in and out by MIDI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { parseDt1, intToAddr } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-rd700sx.js';
import { headerCheck } from './helpers/roland-header-check.js';
import { change } from './helpers/app-order.js';

const tool = await import('../tools/roland/ckp/rd700sx.mjs').catch(() => null);
const opts = { skip: tool?.haveSx() ? false : 'needs the OS image under re/roland/pianos/img' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, B = T.BUILT, S = def.objects[0], Y = def.objects[1];
let u = null, fresh = null;
/** The unit as it is after it was switched on. */
const boot = () => { if (!u) { u = tool.bootSx(); fresh = u.save(); } else fresh(); return u; };
const own = (l) => l.map((m) => Uint8Array.from(m)).filter((m) => m[6] === 0x12);
/** The setup that plays, by the one request of the editor. */
const readSetup = () => { let d = new Uint8Array(S.size), n = 0; for (const m of own(u.send(def.requests[0].bytes(ctx), 1.2e7))) { d = S.receive(m, d, ctx); n++; } assert.equal(n, 40); return d; };
const readSystem = () => { let d = new Uint8Array(Y.size); for (const r of def.requests[1].bytes(ctx)) for (const m of own(u.send(r, 3e6))) d = Y.receive(m, d, ctx) ?? d; return d; };
/** With the times of the editor: 22000 steps of the emulator are 1 ms. */
const sendAll = (l) => { for (const m of l) u.send(Array.from(m), 22e3 * Math.max(def.minGap, def.gapAfter(m))); u.b.run(1.5e7); };
const send = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]).flatMap((x) => own(u.send(Array.from(x), 5e6)));
const fields = (kind) => B[kind].parts.flatMap((p) => T.tables[p.row].map(([o, n, min, max, first, name]) => ({ row: p.row, n: p.n, name, at: p.offset + o, size: n, min, max, first })));
const val = (d, f) => { let v = 0; for (let i = 0; i < f.size; i++) v = f.size > 1 ? v * 16 + d[f.at + i] : d[f.at]; return v; };
const put = (d, f, v) => { for (let i = 0; i < f.size; i++) d[f.at + i] = f.size > 1 ? (v >> (4 * (f.size - 1 - i))) & 15 : v; };
/** The place of an effect that its type does not use: the unit keeps what was there. */
const unused = (d, f) => { const t = T.typesOf[f.row]; if (!t || !/ Parameter$/.test(f.name)) return false; const b = T.blockOf(f.row, f.n).offset; return !t[d[b]].at(-1)[(f.at - b - { mfx: 9, chorus: 4, reverb: 3 }[f.row]) / 4]; };
const differ = (kind, a, b) => fields(kind).filter((f) => val(a, f) !== val(b, f) && !unused(b, f)).map((f) => `${f.row}${f.n} ${f.name}: ${val(a, f)}/${val(b, f)}`);
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const readStored = (i) => own(u.send(def.fullDump[2 + i].bytes(ctx), 5e6)).flatMap((m) => [...parseDt1(m, T.MODEL).data]);
const select = (i) => { for (const m of T.recall(ctx, i)) u.send(Array.from(m), 3e6); u.b.run(3e7); };

test('the unit answers the identity request and the requests of the editor', opts, () => {
  boot();
  assert.ok(u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).some((m) => def.identity(Uint8Array.from(m))));
  assert.deepEqual(own(u.send(def.requests[0].bytes(ctx), 1.2e7)).map((m) => parseDt1(m, T.MODEL).data.length), B.setup.parts.map((p) => p.size));
  assert.deepEqual(def.requests[1].bytes(ctx).flatMap((r) => own(u.send(r))).map((m) => parseDt1(m, T.MODEL).data.length), B.system.parts.map((p) => p.size));
  assert.equal(own(u.send(def.fullDump[13].bytes(ctx), 5e6)).length, def.fullDump[13].expect);
});

/** A setup with these values that the unit can hold: at most 64 voices, a type of effect that fits its source part. */
const legal = (kind, d) => {
  if (kind === 'setup') { fields('setup').filter((f) => /^Voice Reserve/.test(f.name)).forEach((f, i) => put(d, f, i < 4 ? 16 : 0)); fields('setup').filter((f) => /Tone Category/.test(f.name)).forEach((f) => put(d, f, val(d, f) & 255)); fields('setup').filter((f) => f.name === 'Part Assign').forEach((f) => put(d, f, f.n)); }
  for (const p of B[kind].parts) if (T.typesOf[p.row]) T.setFx(d, p.row, p.offset, d[p.offset]);
  if (kind === 'setup') T.mirror(d);
  else { const [a, b] = B.system.parts.filter((p) => p.row === 'onePiano').map((p) => p.offset + T.nameIn('onePiano', 'Reverb Level')); d[b] = d[a]; } // one value of both
  return T.safe(kind, d);
};
for (const kind of ['setup', 'system']) test(`whole sends (${kind}): the lowest, the highest and mixed values of every setting are kept as sent`, opts, () => {
  boot(); const o = kind === 'setup' ? S : Y;
  for (const what of ['min', 'max', 'mix', 'mix', 'init']) {
    let d = o.init();
    if (what !== 'init') for (const f of fields(kind)) if (!/Tone (Bank|Program)|Control Channel/.test(f.name)) put(d, f, what === 'mix' ? f.min + rnd(f.max - f.min + 1) : f[what]);
    if (kind === 'setup' && what === 'mix') { d[T.IN.source[0]] = 1 + rnd(2); d[T.IN.source[1]] = 3 + rnd(2); }
    if (kind === 'setup' && what === 'max') d[T.IN.source[1]] = 3;
    d = legal(kind, d); sendAll(T.write(kind, d, 0x10));
    assert.deepEqual(differ(kind, kind === 'setup' ? readSetup() : readSystem(), d), [], `${kind} ${what}`);
  }
});

test('every control alone: its message changes its own setting and nothing else', opts, () => {
  boot(); select(0);
  const start = readSetup(), picks = S.params.filter((p) => !p.hidden && !p.get && !p.fxKind && p.fxParam === undefined && !p.fxAssign && !/^Source \d$/.test(p.label) && !['Effect of the tone', 'Pattern', 'To chorus', 'To reverb', 'Multi-effects'].includes(p.label) && !/^Tone buttons|^Voice/.test(p.group) && (!/^[tzxwm]\d/.test(p.key) || /^(t1|z1|x2|w9|m1)_/.test(p.key)));
  const d = start.slice();
  for (const p of picks) { const v = d[p.offset], f = p.nibbles ? 100 : v === p.max ? p.min : p.max; writeParam(d, p, f); send(p.send(f, ctx, d)); }
  assert.ok(picks.length > 170, picks.length); assert.deepEqual(differ('setup', readSetup(), d), []);
});

test('a tone, an effect of a tone and a source chosen on the page: the page gets what the unit loads', opts, () => {
  boot(); select(0);
  const find = (label, key) => S.params.find((p) => p.label === label && p.key.startsWith(key)), tone = find('Tone', 't0_'), type = find('Effect of the tone', 't0_'), src = find('Source 1', 'c_'), serial = find('Multi-effects', 'c_'); let d = readSetup();
  const step = (p, v) => { writeParam(d, p, v); for (const m of send(p.send(v, ctx, d))) d = S.receive(m, d, ctx) ?? d; };
  for (const v of [[87, 64, 4], [87, 67, 19], [112, 0, 9], [86, 64, 1], [121, 2, 0]].map(([a, b, c]) => a * 16384 + b * 128 + c)) step(tone, v);
  const rhythm = find('Pattern', 'r_'); step(rhythm, 40); step(rhythm, 3);
  step(type, 21); assert.equal(d[T.blockOf('mfx').offset], 21); step(src, 2); step(src, 1); step(serial, 1); step(serial, 0); assert.equal(d[T.blockOf('mfx').offset], 21);
  assert.deepEqual(differ('setup', readSetup(), d), []);
});

for (const [a, z] of [[0, 42], [42, 84], [84, 126]]) test(`effect types ${a}-${z - 1}: the first values are those that the unit loads with a type`, opts, () => {
  boot(); select(0);
  const type = S.params.find((p) => p.label === 'Effect of the tone'), m = T.blockOf('mfx').offset; let d = readSetup();
  for (let t = a; t < z; t++) {
    if (d[T.blockOf('mfx', 1).offset] === t || [78, 81, 82].includes(t)) continue; // with the type of the other multi-effect it takes the values of that one; 78 (resonance) takes those of One Touch Piano, 81 and 82 (VR chorus, VR tremolo) the rate and depth of One Touch E.Piano
    writeParam(d, type, t); for (const x of send(type.send(t, ctx, d))) d = S.receive(x, d, ctx) ?? d;
    if (d[m] !== t) { assert.equal(t, d[m]); continue; }
    const e = d.slice(); T.setFx(e, 'mfx', m, t); const got = d.slice(m + 9, m + 137), want = e.slice(m + 9, m + 137);
    T.MFX[t].at(-1).forEach((p, k) => { if (p) assert.deepEqual([...got.slice(4 * k, 4 * k + 4)], [...want.slice(4 * k, 4 * k + 4)], `${t} ${p[0]}`); });
  }
});

test('an effect type chosen on the page goes out with its first values, and the unit then holds what the page shows', opts, () => {
  boot(); select(0);
  const d = readSetup(), wrong = []; let n = 0;
  for (const p of S.params.filter((q) => q.fxKind)) {
    const c = T.typesOf[p.fxKind].length;
    for (const t of new Set([1, 2, 5, 20, 40, 60, c - 3].filter((x) => x < c))) { if (!change(S, p, t, d, ctx, send)) continue; n++; for (const s of differ('setup', readSetup(), d)) wrong.push(`${p.key} ${t}: ${s}`); }
  }
  assert.ok(n > 18, n); assert.deepEqual(wrong.slice(0, 12), []);
});

test('a setup is stored in the flash memory, selected and read again; its neighbours stay', opts, () => {
  boot(); const near = [readStored(48), readStored(50)], d = T.demo(7);
  S.nameField.set(d, 'My stage'); put(d, fields('setup').find((f) => f.name === 'Lower Tone Category 10'), 268);
  for (const m of S.slots.store(0, 49, ctx, d)) u.send(Array.from(m), 1e6);
  u.b.run(6e7); assert.deepEqual([...T.unpackSetup(readStored(49))], [...d]); assert.deepEqual([readStored(48), readStored(50)], near);
  select(49); const got = readSetup(); assert.deepEqual(differ('setup', got, d), []); assert.equal(S.name(got), 'My stage');
});

test('setups in the memory: the packed form gives what the unit loads, and packs to the same bytes', opts, () => {
  boot();
  for (const i of [0, 8, 30, 57, 99]) {
    const raw = readStored(i), d = T.unpackSetup(raw);
    assert.deepEqual([...T.packSetup(d)], raw); assert.deepEqual([...T.safe('setup', d)], [...d], `setup ${i + 1}: every value has a place in the editor`);
    select(i);
    // the unit clears the places of an effect that its type does not have, and gives the unused Control Assigns the first values
    const got = readSetup(), bad = fields('setup').filter((f) => val(got, f) !== val(d, f) && !(/ Parameter$| Assign$/.test(f.name) && T.typesOf[f.row]));
    assert.deepEqual(bad.map((f) => `${f.row}${f.n} ${f.name}`), [], `setup ${i + 1}`);
  }
});

test('all 100 setups of the unit fit the editor', opts, () => {
  boot();
  for (let i = 0; i < 100; i++) { const raw = readStored(i), d = T.unpackSetup(raw); assert.deepEqual([...T.packSetup(T.safe('setup', d))], raw, `setup ${i + 1}`); assert.ok(T.TONE_AT.has(T.toneAt(d, T.toneOffset(0)))); }
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', opts, async () => { boot(); await headerCheck({ model: T.MODEL, obj: S, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] /* its OS does not look at the sum */, send: (m) => u.send(Array.from(m), 5e6) }); });
