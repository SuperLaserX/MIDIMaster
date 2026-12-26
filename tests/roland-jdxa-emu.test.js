// The Roland JD-XA editor against the unit's own OS 1.55, run in tools/roland/sn (skipped without the tools or the image):
// what the editor sends is stored and read back, its requests get the blocks it expects, its selections load the programs it names,
// nothing it sends reaches the flash memory, and the messages it refuses do what the editor says they do.
// The emulator stands in for the unit's two sound processors (tools/roland/sn/board.mjs, SETUP.jdxa): this is the main processor's OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jdxa.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';

const tool = new URL('../tools/roland/sn/unit.mjs', import.meta.url);
const M = existsSync(tool) ? await import(tool) : null;
const skip = !(M?.haveImage('jdxa')) && 'no image';
const MS = 256000; // instructions of the emulated CPU in a millisecond

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const hex = (a) => intToAddr(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** A started unit with the editor's side of the cable: send(messages) with the editor's own pauses, api for an object's fetch and its slots. */
function power() {
  const u = M.boot('jdxa');
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  const raw = (m, quiet = 3e6) => u.send(Array.from(m), quiet);
  const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor would hold back'); raw(m); const gap = def.gapAfter(Uint8Array.from(m), ctx); if (gap) u.b.run(gap * MS); } };
  const client = { request: async (bytes, { collect }) => { for (const m of raw(bytes, 6e6)) collect({ raw: Uint8Array.from(m) }); } };
  const api = { g: { client, demo: true }, ctx, toast: () => {}, send };
  /** The blocks the unit answers a request with: [[address, bytes]]. */
  const ask = (a, size, quiet = 4e7) => raw(rq1(MODEL, 0x10, intToAddr(a), size), quiet).map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok).map((p) => [addrToInt(p.addr), Array.from(p.data)]);
  const count = () => u.b.flash.writes + u.b.flash.erases.length, booted = count(); // the OS touches its flash once while it starts
  return { u, ctx, raw, send, api, ask, flash: () => count() - booted };
}
let seed = 29;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const shown = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, { data: {} }) } : p; return q.hidden || q.readOnly ? null : q; };
const pick = (q) => (q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
/** Every parameter somewhere in its range; effect parameters in the range of their type. */
function fill(o) {
  const d = o.init();
  for (const p of o.params.filter((x) => x.fx)) { writeParam(d, { ...p, dynamic: undefined }, p.options[rnd(p.options.length)][0]); p.after(d, readParam(d, p)); }
  for (const p of o.params) {
    if (p.fx || p.picker || p.program) continue;
    const q = shown(p, d);
    if (q) { writeParam(d, { ...q, dynamic: undefined }, pick(q)); p.after?.(d, readParam(d, p), {}); } // after: as the page does
  }
  return d;
}
/** The bytes that load something (a program, a tone): never part of a whole send. */
function selects(key) {
  const s = new Set();
  for (const h of T.HELD) { const part = T.BUILT[key].parts.find((x) => h.at >= x.address && h.at < x.address + x.size); if (part && (key === 'program' || key === 'system')) for (let i = 0; i < h.n; i++) s.add(part.offset + h.at - part.address + i); }
  return s;
}
function same(key, got, want, what) {
  const o = obj(key), skipped = selects(key), bad = [];
  for (let i = 0; i < want.length && bad.length < 8; i++) if (got[i] !== want[i] && !skipped.has(i)) { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || 1)); bad.push(`byte ${i} (${p ? `${p.section} ${p.group} ${p.label}` : 'kept'}): sent ${want[i]}, the unit has ${got[i]}`); }
  assert.deepEqual(bad, [], `${key}: ${what}`);
}

let unit = null;
const on = () => (unit ??= power());

test('JD-XA: the tracked parameter file is what the generator reads from the OS', { skip: skip || (!existsSync(new URL('../re/roland/sn/jdxa_menus.json', import.meta.url)) && 'no kept menu names') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'jdxa-'));
  try {
    const out = join(dir, 'fw.js');
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_jdxa.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 200000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.equal(readFileSync(out, 'utf8'), readFileSync(new URL('../js/devices/defs/roland-jdxa-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('JD-XA: identity, and each request of the editor answered with the blocks it expects', { skip }, async () => {
  const { raw, ask, api } = on();
  const sim = def.simulate();
  for (const dev of [0x10, 0x7f]) {
    const id = raw([0xf0, 0x7e, dev, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e);
    assert.equal(id.length, 1);
    assert.ok(def.identity(Uint8Array.from(id[0])));
    assert.deepEqual(id[0], sim.handle(Uint8Array.from([0xf0, 0x7e, dev, 0x06, 0x01, 0xf7]))[0]);
  }
  assert.deepEqual(raw([0xf0, 0x7e, 0x11, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e), [], 'device 18 is not this unit as it starts');
  assert.deepEqual(raw(rq1(MODEL, 0x11, intToAddr(T.PROGRAM), 12), 4e7), []);
  // block by block, each object
  let blocks = 0;
  for (const o of def.objects) for (const part of T.BUILT[o.key].parts) {
    const a = T.BUILT[o.key].rebase(part.address);
    assert.deepEqual(ask(a, part.size, 6e6).map(([x, d]) => [hex(x), d.length]), [[hex(a), part.size]], `${o.key} ${part.key}`);
    blocks++;
  }
  assert.equal(blocks, 155 + 3 + 6 + 5);
  // the connection's requests and two stored programs of the complete dump, each with its eight tones: the simulator answers with the same blocks as the OS
  const steps = [...def.requests, ...def.fullDump.filter((s) => typeof s !== 'string' && /^Stored program (C05|P16)/.test(s.label))];
  assert.equal(steps.length, def.requests.length + 2 * 9);
  const kept = [];
  blocks = 0;
  for (const s of steps) {
    const bytes = s.bytes(api.ctx);
    assert.equal(def.skipOnSend(bytes), null, s.label);
    const got = raw(bytes, 4e7), want = sim.handle(Uint8Array.from(bytes));
    assert.deepEqual(got.map((m) => [hex(addrToInt(m.slice(8, 12))), m.length]), want.map((m) => [hex(addrToInt(Array.from(m).slice(8, 12))), m.length]), s.label);
    blocks += got.length;
    if (/Stored/.test(s.label)) kept.push(...got.map((m) => Uint8Array.from(m)));
  }
  assert.equal(blocks, 1 + 4 + 155 + 4 * 3 + 4 * 6 + 2 * (155 + 4 * 3 + 4 * 6));
  // a request that ends inside a block: a value of several bytes is sent whole or not at all, in the simulator as in the OS
  const zone = T.BUILT.program.parts.find((x) => x.key === 'z0').address, tone = T.toneAt('analog', 0);
  for (const [a, size] of [[tone, 300], [tone, 384], [tone, 385], [tone, 400], [tone + 0x20, 200], [zone, 20], [zone, 21], [T.SYSTEM, 134], [T.toneAt('digital', 1), 429]]) {
    const lens = (ms) => ms.map((m) => [hex(addrToInt(Array.from(m).slice(8, 12))), m.length - 14]);
    assert.deepEqual(lens(raw(rq1(MODEL, 0x10, intToAddr(a), size), 4e7)), lens(sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(a), size)))), `${hex(a)} size ${size}`);
  }
  const items = def.libraryItems(kept);
  const one = (p) => [`Stored program ${p}|program|155`, ...[1, 2, 3, 4].map((n) => `Stored program ${p}: Analog Part ${n} tone|analog|3`), ...[1, 2, 3, 4].map((n) => `Stored program ${p}: Digital Part ${n} tone|digital|6`)];
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.msgs.length}`), [...one('C05'), ...one('P16')]);
  for (const i of items) { assert.ok(i.name.trim().length > 0); assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size); }
});

for (const key of ['program', 'analog', 'digital', 'system']) {
  test(`JD-XA: ${key}, every parameter set by a whole send and by itself is stored by the OS`, { skip }, async () => {
    const { send, api, ctx } = on();
    const o = obj(key), d = fill(o);
    send(o.sendAll.build(d, ctx));
    same(key, await o.fetch(api), d, 'after the whole send');
    // parameter by parameter, as a control on the page sends it
    const some = o.params.filter((p) => !p.picker && !p.program && !p.readOnly && shown(p, d));
    let sent = 0;
    for (const p of o.params.filter((x) => x.fx)) { const v = pick(p); writeParam(d, { ...p, dynamic: undefined }, v); p.after(d, v); send(p.send(v, ctx, d)); sent++; }
    for (let n = 0; n < 120; n++) {
      const p = some[rnd(some.length)], q = shown(p, d);
      if (!q || p.fx) continue;
      const v = pick(q);
      writeParam(d, { ...q, dynamic: undefined }, v);
      send(p.send(v, ctx, d)); sent++;
      p.after?.(d, readParam(d, p), ctx);
    }
    assert.ok(sent > 60);
    same(key, await o.fetch(api), d, 'after single parameters');
    if (key === 'analog' || key === 'digital') { // another part of the kind
      const cut = key === 'analog' ? par(o, 'synth', 'Cutoff') : par(o, 't1', 'Cutoff'), before = await o.fetch(api);
      T.target[key] = 2;
      try {
        const two = await o.fetch(api), v = (readParam(two, cut) + 37) % 128;
        writeParam(two, cut, v);
        send(cut.send(v, ctx, two));
        assert.equal(readParam(await o.fetch(api), cut), v);
      } finally { T.target[key] = 0; }
      same(key, await o.fetch(api), before, 'part 1 after an edit of part 3');
    }
    assert.equal(on().flash(), 0, 'nothing reached the flash memory');
  });
}

test('JD-XA: the scale tune notes of every type and key are the OS\'s', { skip }, async () => {
  const { send, api, ctx, ask } = on();
  const pr = obj('program'), d = await pr.fetch(api);
  const p2 = (l) => par(pr, 'p5', l, 'Scale tune'), [type, key] = [p2('Type'), p2('Key')];
  const at = T.PART[5].address + 0x34;
  for (let t = 1; t <= 8; t++) for (let k = 0; k < 12; k++) {
    writeParam(d, type, t); send(type.send(t, ctx, d)); writeParam(d, key, k); send(key.send(k, ctx, d));
    assert.deepEqual(ask(at, 12, 6e6)[0][1].map((v) => v - 64), T.scaleNotes(t, k), `type ${t} key ${k}`);
  }
  writeParam(d, type, 0); send(type.send(0, ctx, d));
  const c = p2('C'); writeParam(d, c, -33); send(c.send(-33, ctx, d));
  assert.deepEqual(ask(at - 2, 3, 6e6)[0][1], [0, 11, 31], 'CUSTOM takes a note');
  assert.equal(on().flash(), 0);
});

test('JD-XA: a selection loads the program it names; a whole program send leaves the tones alone', { skip }, async () => {
  const { api, flash, ask, send, ctx } = on();
  const pr = obj('program'), an = obj('analog');
  for (const [bank, i] of [[0, 1], [1, 5], [1, 127], [0, 0]]) {
    const name = await pr.slots.fetchName(api, bank, i);
    assert.ok(name.trim().length > 0);
    assert.equal(pr.name(await pr.slots.fetch(api, bank, i)), name, `${pr.slots.slotLabel(bank, i)}`);
    assert.deepEqual(ask(T.SETUP + 4, 3, 6e6)[0][1], [85, bank, i]);
  }
  // an edited tone stays when the whole program goes out: the three tone bytes of the parts are not in it
  const tone = await an.fetch(api), cut = par(an, 'synth', 'Cutoff'), v = (readParam(tone, cut) + 41) % 128;
  writeParam(tone, cut, v); send(cut.send(v, ctx, tone));
  const prog = await pr.fetch(api);
  send(pr.sendAll.build(prog, ctx));
  assert.equal(readParam(await an.fetch(api), cut), v);
  assert.equal(flash(), 0);
});

test('JD-XA: what the messages do that the editor never sends', { skip }, async () => {
  const { api, flash, ask, raw, send, ctx, u } = on();
  const an = obj('analog'), cut = par(an, 'synth', 'Cutoff');
  const tone = await an.fetch(api), stored = readParam(tone, cut), v = (stored + 53) % 128;
  writeParam(tone, cut, v); send(cut.send(v, ctx, tone));
  // a part's three tone bytes, with the values the part has: the OS loads the tone again and the edit is gone
  const bytes = ask(T.PART[0].address + T.TONE_BYTES, 3, 6e6)[0][1];
  const reload = dt1(MODEL, 0x10, intToAddr(T.PART[0].address + T.TONE_BYTES), bytes);
  assert.match(def.skipOnSend(reload), /loads a tone/);
  raw(reload, 6e7);
  assert.notEqual(readParam(await an.fetch(api), cut), v, 'the tone was loaded again');
  // a stored program: the OS's copy changes, no flash write follows
  const a = T.userAt(200), name = ask(a, 12, 6e6)[0][1];
  const write = dt1(MODEL, 0x10, intToAddr(a), [90, 90]);
  assert.match(def.skipOnSend(write), /stored program/);
  raw(write, 6e7); u.b.run(2000 * MS);
  assert.deepEqual(ask(a, 12, 6e6)[0][1], [90, 90, ...name.slice(2)]);
  assert.equal(flash(), 0);
  // a stored tone: the OS's copy changes too, and its program plays with it (program i holds the tones 4i to 4i + 3 of each kind)
  for (const [kind, n, ch] of [['analog', 1, 89], ['digital', 2, 88]]) {
    const w = dt1(MODEL, 0x10, intToAddr(T.storedTone(kind, 200, n)), [ch, ch]);
    assert.match(def.skipOnSend(w), /stored program/);
    raw(w, 6e7);
  }
  u.b.run(2000 * MS);
  assert.equal(flash(), 0);
  assert.deepEqual(obj('program').name(await obj('program').slots.fetch(api, 1, 200 - 128)).slice(0, 2), 'ZZ');
  const two = (kind, n) => ask(T.toneAt(kind, n), 2, 6e6)[0][1];
  assert.deepEqual([two('analog', 1), two('digital', 2)], [[89, 89], [88, 88]]);
  assert.ok([two('analog', 0), two('analog', 2), two('digital', 1), two('digital', 3)].every((x) => x[0] !== x[1] || x[0] < 88));
  // an address outside every area: nothing, and the unit still answers
  raw(dt1(MODEL, 0x10, [0x0f, 0, 0x10, 0], [0x55, 0, 0, 0]), 6e7);
  assert.equal(ask(T.PROGRAM, 12, 6e6).length, 1);
  assert.equal(flash(), 0);
  // a request of more than 256 bytes outside the documented memory: one oversized answer, then no request is answered
  assert.deepEqual(ask(A('20 00 00 00'), 256).map(([, d]) => d.length), [256]);
  assert.equal(ask(T.PROGRAM, 12, 6e6).length, 1);
  const big = rq1(MODEL, 0x10, intToAddr(A('20 00 00 00')), 512);
  assert.match(def.skipOnSend(big), /outside/);
  assert.deepEqual(raw(big, 6e7).map((m) => m.length - 14), [512]);
  assert.deepEqual(ask(T.PROGRAM, 12, 6e7), [], 'requests are not answered any more');
  assert.equal(raw([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7], 6e7).filter((m) => m[1] === 0x7e).length, 1, 'the identity request still is');
});

test('JD-XA: a request at 40 00 00 00 ends in the OS\'s endless loop', { skip }, () => {
  const { raw, ask, u } = power(); // a unit of its own: nothing answers after this
  assert.equal(ask(T.PROGRAM, 12, 6e6).length, 1);
  assert.deepEqual(ask(A('3F 00 00 00'), 4, 6e6), []);
  assert.equal(ask(T.PROGRAM, 12, 6e6).length, 1, 'the area before it does nothing');
  const halt = rq1(MODEL, 0x10, intToAddr(A('40 00 00 00')), 4); // a write does the same (re/roland/sn/xd6.mjs)
  assert.match(def.skipOnSend(halt), /stops the JD-XA/);
  raw(halt, 6e7);
  assert.deepEqual(raw([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7], 6e7), [], 'nothing is answered any more');
  let there = 0; for (let i = 0; i < 50; i++) { u.b.run(997); if ((u.b.cpu.pc >>> 0) === 0x0c1be5d8) there++; }
  assert.ok(there > 40, 'the OS is in its loop at 0C1BE5D8');
});

test('JD-XA: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = power(), m = dt1(MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: MODEL, obj: obj('program'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});
