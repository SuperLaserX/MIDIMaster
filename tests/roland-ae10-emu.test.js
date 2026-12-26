// The Roland Aerophone AE-10 editor against the unit's own OS 3.12, run in tools/roland/ae (skipped without the tools or the image): the
// tracked file is what the generator reads, the requests get the blocks the editor expects, every parameter is stored and read back, the
// selections load the sounds they name, four parts play, and no message of the editor reaches the flash memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import * as FW from '../js/devices/defs/roland-ae10-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-ae10.js';
import { snEmu, list, hex } from './helpers/sn-emu.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = new URL('../tools/roland/ae/ae10.mjs', import.meta.url), AE = existsSync(tool) ? await import(tool) : null;
const x = snEmu({ id: 'ae10', def, MODEL, boot: (_id, o) => AE.boot(o) }), { obj, rnd, shown, pick, set, fill, same, on } = x, skip = !AE?.haveImage() && 'no emulator tools or image';
const par = (o, section, label, group) => { const p = o.params.find((q) => q.section === section && q.label === label && (!group || q.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const give = (u, kind, i = 0) => { T.reset(); u.send(T.selectMsgs(u.ctx, kind, 0, i)); };
const held = (key) => (p) => key === 'system' && p === T.setPick.p;
const DT = (a, data) => dt1(MODEL, 0x10, intToAddr(a), data);

test('AE-10: the tracked parameter file is what the generator reads from the OS', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'ae10-'));
  try {
    const out = join(dir, 'fw.js'), r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/ae/gen_ae10.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 300000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.ok(readFileSync(out, 'utf8') === readFileSync(new URL('../js/devices/defs/roland-ae10-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('AE-10: identity, and each request of the editor answered with the blocks it expects', { skip }, () => {
  const u = on(), { raw, ask } = u, sim = def.simulate();
  for (const dev of [0x10, 0x7f]) { const m = [0xf0, 0x7e, dev, 0x06, 0x01, 0xf7], id = raw(m).filter((y) => y[1] === 0x7e); assert.equal(id.length, 1); assert.ok(def.identity(Uint8Array.from(id[0]))); assert.deepEqual(id[0], sim.handle(Uint8Array.from(m))[0]); }
  assert.deepEqual(raw(rq1(MODEL, 0x11, intToAddr(T.STUDIO), 12), 4e7), [], 'another device ID');
  let blocks = 0;
  for (const o of def.objects) {
    if (T.KINDS.includes(o.key)) give({ ctx: u.ctx, send: (m) => { u.send(m); for (const y of list(m)) sim.handle(Uint8Array.from(y)); } }, o.key);
    for (const part of T.BUILT[o.key].parts) { const a = T.BUILT[o.key].rebase(part.address); assert.deepEqual(ask(a, part.size).map(([y, d]) => [hex(y), d.length]), [[hex(a), part.size]], `${o.key} ${part.key}`); blocks++; }
    if (!T.KINDS.includes(o.key)) continue;
    const m = rq1(MODEL, 0x10, intToAddr(T.toneAt(o.key, 0)), T.LENGTH[o.key]), lens = (ms) => ms.map((y) => [hex(addrToInt(Array.from(y).slice(8, 12))), y.length - 14]);
    assert.deepEqual(lens(raw(m, 2e7)), lens(sim.handle(Uint8Array.from(m))), `${o.key}: a request over all blocks`);
  }
  assert.equal(blocks, 2 + 13 + 2 + 8 + 91);
  // the complete dump: a stored sound of each kind, and the studio set in one request
  for (const s of [def.requests[2], ...def.fullDump.filter((y) => /^Stored .* 003$/.test(y.label))]) {
    const m = s.bytes(u.ctx), got = new Set(raw(m, 4e7).map((y) => hex(addrToInt(y.slice(8, 12))))), want = sim.handle(Uint8Array.from(m)).map((y) => hex(addrToInt(y.slice(8, 12))));
    assert.ok(want.length); assert.deepEqual(want.filter((a) => !got.has(a)), [], s.label);
  }
});

for (const key of def.objects.map((o) => o.key)) test(`AE-10: ${key}, every parameter set by a whole send and by itself is stored by the OS`, { skip }, async () => {
  const u = on(), { send, api, ctx, writes } = u, before = writes(), o = obj(key);
  if (T.KINDS.includes(key)) give(u, key);
  const keep = held(key), d = fill(o, o.init(), (p) => p.program);
  if (key === 'system') d.set((await o.fetch(api)).slice(0, T.HELD.n)); // the bytes that load a studio set stay
  send(o.sendAll.build(d, ctx)); same(o, await o.fetch(api), d, 'after the whole send', keep);
  const some = o.params.filter((p) => p.kind !== 'char' && !p.program), first = some.filter((p) => p.fx || p.picker);
  for (const p of [...first.slice(0, 40), ...Array.from({ length: 200 }, () => some[rnd(some.length)])]) {
    const q = shown(p, d); if (!q) continue;
    const v = pick(q); set(d, { ...p, min: q.min, max: q.max }, v); const m = p.send(v, ctx, d); p.after?.(d, v, ctx); send(m);
  }
  same(o, await o.fetch(api), d, 'after single parameters', keep);
  assert.equal(writes(), before, 'nothing reached the flash memory');
});

test('AE-10: a selection loads the sound it names, and a sound goes to a part of another kind', { skip }, async () => {
  const u = on(), { api, ctx, send, ask } = u;
  for (const kind of ['studio', ...T.KINDS]) {
    T.reset(); const s = obj(kind).slots;
    for (const [bank, b] of T.BANKS[kind].entries()) for (const i of [0, 5, b.sounds.length - 1]) {
      const d = await s.fetch(api, bank, i), name = obj(kind).name(d).trimEnd();
      if (b.user) assert.equal(name, String.fromCharCode(...ask(T.userAt(kind, i), name.length || 1)[0][1]).trimEnd(), `${kind} ${b.label} ${i}`);
      else if (kind === 'acoustic' || kind === 'pcm') assert.ok(name && !/No media/.test(name), `${b.sounds[i][3]}: ${name}`); else assert.equal(name, b.sounds[i][3]);
    }
  }
  for (const [, , , name] of [...T.BANKS.acoustic[0].sounds, ...T.BANKS.pcm[0].sounds]) assert.ok(name);
  for (const kind of ['pcm', 'kit', 'acoustic']) { // part 4: each kind by a whole send alone
    T.reset(); T.target[kind].part = 3; const d = fill(obj(kind), obj(kind).init());
    send(obj(kind).sendAll.build(d, ctx)); same(obj(kind), await obj(kind).fetch(api), d, 'sent to a part of another kind');
    for (const other of T.KINDS) if (other !== kind) assert.deepEqual(ask(T.toneAt(other, 3), 12), [], `part 4 is no ${other}`);
  }
  T.reset();
});

test('AE-10: every sound of the unit\'s tone list loads by its three bytes', { skip }, () => {
  const { send, ask } = on();
  for (const t of FW.TONES) { send(DT(T.partAt(0) + T.TONE_BYTES, t.slice(0, 3))); const [[, n]] = ask(T.toneAt(T.kindOf(t), 0), 12); assert.doesNotMatch(String.fromCharCode(...n), /No media/, t[3]); }
});

test('AE-10: the four parts sound, each with its own tone; a part after them loads none and sounds none', { skip }, () => {
  const { u, send, raw, ask } = x.power(), asked = [], start = ask(T.partAt(4), 9)[0][1];
  u.b.breaks.set(0x0c063080, () => { asked.push(u.b.cpu.r[6]); }); // the OS looks up a wave
  const part = (n) => { send(DT(T.partAt(n) + 6, [87, 64, 27])); send(DT(T.partAt(n), [n, 1])); const g = par(obj('pcm'), 't0', 'Wave Group'); send(DT(T.toneAt('pcm', n) + g.address - T.toneAt('pcm', 0), [0, 0, 0, 0, 1, 0, 0, 6, n + 1, 0, 0, 0, 0])); };
  for (const n of [0, 1, 2, 3]) part(n);
  for (const n of [0, 1, 2, 3]) { asked.length = 0; raw([0x90 | n, 60, 100], 1e7); raw([0x80 | n, 60, 0], 1e7); assert.ok(asked.includes(97 + n), `part ${n + 1}: ${asked}`); }
  raw(DT(T.partAt(4), [4, 1]), 1e7); raw(DT(T.partAt(4) + 6, [87, 64, 27]), 3e7); asked.length = 0; raw([0x94, 60, 100], 1e7);
  assert.deepEqual(asked, []); assert.notDeepEqual(ask(T.partAt(4), 9)[0][1], start, 'only its settings are kept');
});

test('AE-10: the scale tune notes and the limits that push each other are the OS\'s', { skip }, async () => {
  const { send, api, ctx, ask } = on(), st = obj('studio'), d = await st.fetch(api), p4 = (l) => par(st, 'p3', l, 'Scale tune'), type = p4('Type'), key = p4('Key'), at = T.partAt(3) + 0x2d;
  for (let t = 1; t <= 8; t++) for (const k of [0, 1, 5, 11]) { writeParam(d, type, t); send(type.send(t, ctx, d)); writeParam(d, key, k); send(key.send(k, ctx, d)); assert.deepEqual(ask(at, 12)[0][1].map((v) => v - 64), T.scaleNotes(t, k), `type ${t} key ${k}`); }
  writeParam(d, type, 0); send(type.send(0, ctx, d)); const c = p4('C'); writeParam(d, c, -33); send(c.send(-33, ctx, d)); assert.deepEqual(ask(at - 2, 3)[0][1], [0, 11, 31]);
  for (const [k, s, g, l] of [['pcm', 'pmt', 'Partial 2', 'Keyboard Range'], ['pcm', 'pmt', 'Partial 3', 'Velocity Range'], ['kit', 'k40', 'Wave 3', 'Velocity Range']]) {
    give(on(), k); const o = obj(k), y = await o.fetch(api), [lo, hi] = ['Lower', 'Upper'].map((z) => par(o, s, `${l} ${z}`, g));
    for (const [p, v] of [[lo, 1], [hi, 127], [lo, 40], [hi, 80], [lo, 100], [hi, 10]]) { set(y, p, v); send(p.send(v, ctx, y)); const got = await o.fetch(api); assert.deepEqual([readParam(got, lo), readParam(got, hi)], [readParam(y, lo), readParam(y, hi)], `${k} ${g} ${l} ${p.label} ${v}`); }
  }
});

test('AE-10: a change of the common block sets Mono/Poly of the parts as the page expects', { skip }, async () => {
  const { send, api, ctx } = on(), o = obj('studio'), d = await o.fetch(api), a = par(o, 'control', 'Assign', 'Left 2'), mono = [0, 1, 2, 3].map((n) => par(o, `p${n}`, 'Mono/Poly'));
  for (const p of o.params.filter((q) => q.section === 'control' && q.label === 'Assign')) { set(d, p, 0); send(p.send(0, ctx, d)); }
  for (const [v, want] of [[97, 0], [98, 1], [122, 1], [123, 0], [110, 1]]) {
    set(d, mono[1], 2); send(mono[1].send(2, ctx, d)); set(d, a, v); send(a.send(v, ctx, d)); a.after(d, v, ctx);
    const got = await o.fetch(api); assert.deepEqual(mono.map((p) => readParam(got, p)), [want, want, want, want], `assign ${v}`); same(o, got, d, `assign ${v}`);
  }
  set(d, mono[0], 0); send(mono[0].send(0, ctx, d)); const was = Uint8Array.from(d); o.nameField.set(d, 'Named'); send(o.nameField.send(d, ctx, was)); same(o, await o.fetch(api), d, 'a new name');
});

test('AE-10: a stored sound written alone changes the OS\'s copy only, no flash write follows', { skip }, () => {
  const { raw, ask, writes, u } = on(), a = T.userAt('studio', 99), before = writes(), write = DT(a, [90, 90]);
  raw(write, 6e7); u.b.run(4e8);
  assert.deepEqual(ask(a, 2)[0][1], [90, 90]); assert.equal(writes(), before);
});

test('AE-10: whole messages with a wrong header: no answer, nothing changed', { skip }, () => {
  const { raw, ask } = on(), at = T.STUDIO + 12, now = () => ask(at, 1)[0][1][0], was = now(), next = was === 65 ? 66 : 65, get = rq1(MODEL, 0x10, intToAddr(at), 1), write = DT(at, [next]);
  const heads = (m) => wrongHeaders(m, MODEL).filter(([what]) => what !== 'a wrong checksum');
  for (const [what, m] of heads(get)) assert.deepEqual(raw(m, 2e7), [], `a request with ${what}`);
  for (const [what, m] of heads(write)) { raw(m, 5e6); assert.equal(now(), was, `a write with ${what}`); }
  const sum = Array.from(write); sum[sum.length - 2] ^= 1; raw(sum, 5e6); assert.equal(now(), next, 'its OS does not look at the sum'); raw(DT(at, [was]), 5e6); raw(write, 5e6); assert.equal(now(), next); raw(DT(at, [was]), 5e6);
});
