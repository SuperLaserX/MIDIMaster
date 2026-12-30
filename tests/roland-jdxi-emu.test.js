// The Roland JD-Xi editor against the unit's own OS 1.52, run in tools/roland/sn (skipped without the tools or the image):
// what the editor sends is stored and read back, its requests get the blocks it expects, its selections load the sounds it names,
// nothing it sends in normal use reaches the flash memory, a store does what roland-jdxi-store.js relies on, and a request it refuses stops the OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import * as FW from '../js/devices/defs/roland-jdxi-fw.js';
import { Emitter } from '../js/core/emitter.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jdxi.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { step as nextSeed } from './helpers/random.js';

const tool = new URL('../tools/roland/sn/unit.mjs', import.meta.url);
const M = existsSync(tool) ? await import(tool) : null;
const skip = !(M?.haveImage('jdxi')) && 'no image';
const MS = 256000; // instructions of the emulated CPU in a millisecond

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label === label); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const hex = (a) => intToAddr(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** A started unit with the editor's side of the cable: send(messages) with the editor's own pauses, api for an object's fetch and its slots. */
function power() {
  const u = M.boot('jdxi');
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  const raw = (m, quiet = 3e6) => u.send(Array.from(m), quiet);
  const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor would hold back'); raw(m); const gap = def.gapAfter(Uint8Array.from(m), ctx); if (gap) u.b.run(gap * MS); } };
  const client = { request: async (bytes, { collect }) => { for (const m of raw(bytes, 6e6)) collect({ raw: Uint8Array.from(m) }); } };
  const api = { g: { client, demo: true }, ctx, toast: () => {}, send };
  /** The blocks the unit answers a request with: [[address, bytes]]. */
  const ask = (a, size, quiet = 4e7) => raw(rq1(MODEL, 0x10, intToAddr(a), size), quiet).map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok).map((p) => [addrToInt(p.addr), Array.from(p.data)]);
  const flash = () => u.b.flash.writes + u.b.flash.erases.length;
  return { u, ctx, raw, send, api, ask, flash };
}
let seed = 23;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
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
/** The bytes that load something (a sound, a vocal effect): never part of a whole send. */
function selects(key) {
  const s = new Set(), base = { program: T.PROGRAM, system: T.SETUP }[key];
  if (base === undefined) return s;
  for (const h of T.HELD) { const part = T.BUILT[key].parts.find((x) => h.at >= x.address && h.at < x.address + x.size); if (part) for (let i = 0; i < h.n; i++) s.add(part.offset + h.at - part.address + i); }
  return s;
}
function same(key, got, want, what) {
  const o = obj(key), skipped = selects(key), bad = [];
  for (let i = 0; i < want.length && bad.length < 6; i++) if (got[i] !== want[i] && !skipped.has(i)) { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || 1)); bad.push(`byte ${i} (${p ? `${p.section} ${p.label}` : 'kept'}): sent ${want[i]}, the unit has ${got[i]}`); }
  assert.deepEqual(bad, [], `${key}: ${what}`);
}

let unit = null;
const on = () => (unit ??= power());

test('JD-Xi: the tracked parameter file is what the generator reads from the OS', { skip: skip || (!existsSync(new URL('../re/roland/sn/jdxi_names.json', import.meta.url)) && 'no kept names') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'jdxi-'));
  try {
    const out = join(dir, 'fw.js');
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_jdxi.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 150000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.equal(readFileSync(out, 'utf8'), readFileSync(new URL('../js/devices/defs/roland-jdxi-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('JD-Xi: identity, and each request of the editor answered with the blocks it expects', { skip }, async () => {
  const { raw, ask, api } = on();
  const sim = def.simulate();
  const id = raw([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e);
  assert.equal(id.length, 1);
  assert.ok(def.identity(Uint8Array.from(id[0])));
  assert.deepEqual(id[0], sim.handle(Uint8Array.from([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]))[0]);
  assert.deepEqual(raw([0xf0, 0x7e, 0x11, 0x06, 0x01, 0xf7]).filter((m) => m[1] === 0x7e), [], 'device 18 is not this unit');
  assert.deepEqual(raw(rq1(MODEL, 0x11, intToAddr(T.PROGRAM), 36), 4e7), []);
  // block by block, each object
  for (const o of def.objects) for (const part of T.BUILT[o.key].parts) {
    const a = T.BUILT[o.key].rebase(part.address);
    assert.deepEqual(ask(a, part.size, 6e6).map(([x, d]) => [hex(x), d.length]), [[hex(a), part.size]], `${o.key} ${part.key}`);
  }
  // the connection's requests and one user program of the complete dump: the simulator answers with the same blocks as the OS
  const steps = [...def.requests, ...def.fullDump.filter((s) => typeof s !== 'string' && / E05$| E05:/.test(s.label))];
  assert.equal(steps.length, def.requests.length + 7);
  let blocks = 0;
  const kept = [];
  for (const s of steps) {
    const bytes = s.bytes(api.ctx);
    assert.equal(def.skipOnSend(bytes), null, s.label);
    const got = raw(bytes, 4e7), want = sim.handle(Uint8Array.from(bytes));
    assert.deepEqual(got.map((m) => [hex(addrToInt(m.slice(8, 12))), m.length]), want.map((m) => [hex(addrToInt(Array.from(m).slice(8, 12))), m.length]), s.label);
    blocks += got.length;
    if (/E05/.test(s.label)) kept.push(...got.map((m) => Uint8Array.from(m)));
  }
  assert.ok(blocks > 300);
  const items = def.libraryItems(kept);
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.msgs.length}`),
    ['User program E05|program|55', 'Digital tone 1 of E05|digital|6', 'Digital tone 2 of E05|digital|6', 'Analog tone of E05|analog|2', 'Drum kit of E05|kit|90']);
  // an unused user memory of the OS; the sizes are the editor's
  assert.deepEqual(items.slice(0, 4).map((i) => i.name.trim()), ['INIT PROGRAM', 'Init Tone', 'Init Tone', 'INIT TONE']);
  for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size);
});

for (const key of ['program', 'digital', 'analog', 'system', 'kit']) {
  test(`JD-Xi: ${key}, every parameter set by a whole send and by itself is stored by the OS`, { skip }, async () => {
    const { send, api, ctx } = on();
    const o = obj(key), d = fill(o);
    send(o.sendAll.build(d, ctx));
    if (key !== 'kit') same(key, await o.fetch(api), d, 'after the whole send');
    // parameter by parameter, as a control on the page sends it
    const some = o.params.filter((p) => !p.picker && !p.program && !p.readOnly && shown(p, d));
    const types = o.params.filter((p) => p.fx);
    let sent = 0;
    for (const p of types) { const v = pick(p); writeParam(d, { ...p, dynamic: undefined }, v); p.after(d, v); send(p.send(v, ctx, d)); sent++; }
    for (let n = 0; n < (key === 'kit' ? 150 : 90); n++) {
      const p = some[rnd(some.length)], q = shown(p, d);
      if (!q || p.fx) continue;
      const v = pick(q);
      writeParam(d, { ...q, dynamic: undefined }, v);
      send(p.send(v, ctx, d)); sent++;
      p.after?.(d, readParam(d, p), ctx);
    }
    assert.ok(sent > 60);
    same(key, await o.fetch(api), d, 'after single parameters');
    if (key === 'digital') { // the other digital part
      const cut = par(o, 't1', 'Cutoff'), before = await o.fetch(api);
      T.target.digital = 1;
      try {
        const two = await o.fetch(api), v = (readParam(two, cut) + 37) % 128;
        writeParam(two, cut, v);
        send(cut.send(v, ctx, two));
        assert.equal(readParam(await o.fetch(api), cut), v);
      } finally { T.target.digital = 0; }
      same(key, await o.fetch(api), before, 'Digital Synth 1 after an edit of Digital Synth 2');
    }
    assert.equal(on().flash(), 0, 'nothing reached the flash memory');
  });
}

test('JD-Xi: scale tune notes of every type and key, a drum wave\'s velocity range and a loaded vocal effect are the OS\'s', { skip }, async () => {
  const { send, api, ctx, ask } = on();
  const pr = obj('program'), d = await pr.fetch(api);
  const p2 = (l) => par(pr, 'p1', l), [type, key] = [p2('Type'), p2('Key')];
  const at = T.BUILT.program.parts.find((x) => x.key === 'p1').address + 49;
  for (let t = 1; t <= 8; t++) for (let k = 0; k < 12; k++) {
    writeParam(d, type, t); send(type.send(t, ctx, d)); writeParam(d, key, k); send(key.send(k, ctx, d));
    assert.deepEqual(ask(at, 12, 6e6)[0][1].map((v) => v - 64), T.scaleNotes(t, k), `type ${t} key ${k}`);
  }
  writeParam(d, type, 0); send(type.send(0, ctx, d));
  const c = p2('C'); writeParam(d, c, -33); send(c.send(-33, ctx, d));
  assert.deepEqual(ask(at - 2, 3, 6e6)[0][1], [0, 11, 31], 'CUSTOM takes a note');
  // velocity range: each end against the other, as single controls
  const kit = obj('kit'), k = await kit.fetch(api);
  const [lower, upper] = kit.params.filter((p) => p.section === 'k38' && /^WMT1 Velocity Range/.test(p.plain));
  for (const [p, v] of [[upper, 50], [lower, 80], [lower, 20], [upper, 10], [upper, 127], [lower, 1]]) {
    writeParam(k, p, v); send(p.send(v, ctx, k)); p.after(k, v, ctx);
    assert.deepEqual(ask(T.tempAt(3) + (lower.address - T.BUILT.kit.parts[0].address), 2, 6e6)[0][1], [readParam(k, lower), readParam(k, upper)], `${p.label} ${v}`);
  }
  // the action that loads a vocal effect: the program it reads is the unit's
  let got = null;
  await pr.actions[0].run({ ...api, data: d, form: async () => ({ n: '20' }), setData: (x) => { got = x; } });
  assert.equal(T.VOCAL_NUMBER.read(got), 20);
  assert.deepEqual(Array.from(got), Array.from(await pr.fetch(api)));
  assert.equal(on().flash(), 0);
});

test('JD-Xi: the editor\'s selections load the sounds it names; nothing it sent reached the flash memory', { skip }, async () => {
  const { api, flash, ask } = on();
  const picks = { program: [[0, 0], [0, 127], [1, 5], [1, 127]], digital: [[0, 0], [0, 127], [1, 64], [1, 127]], analog: [[0, 0], [0, 63]], kit: [[0, 0], [0, 32], [1, 0], [1, 19]] };
  for (const [key, pairs] of Object.entries(picks)) {
    const o = obj(key), presets = T.BANKS[key].filter((b) => b.known);
    assert.deepEqual(presets.map((b) => b.known.length), Object.values(FW.NAMES[key === 'kit' ? 'drum' : key]).map((n) => n.length), key);
    for (const [bank, i] of pairs) {
      assert.equal(o.name(await o.slots.fetch(api, bank, i)).trimEnd(), T.BANKS[key][bank].known[i], `${key} ${T.BANKS[key][bank].label} ${i + 1}`);
    }
    // a user memory: read from its own address, then loaded
    const user = T.BANKS[key].findIndex((b) => !b.known);
    const name = await o.slots.fetchName(api, user, 3);
    assert.equal(o.name(await o.slots.fetch(api, user, 3)), name, `${key} user`);
  }
  // a tone of its own loaded onto the second digital part leaves the first alone
  const dg = obj('digital'), one = await dg.fetch(api);
  T.target.digital = 1;
  try { assert.equal(dg.name(await dg.slots.fetch(api, 0, 9)).trimEnd(), T.BANKS.digital[0].known[9]); } finally { T.target.digital = 0; }
  assert.deepEqual(Array.from(await dg.fetch(api)), Array.from(one));
  assert.equal(ask(T.PROGRAM, 36, 6e6).length, 1, 'the unit still answers');
  assert.equal(flash(), 0);
});

/** The store of the editor on the emulated unit: its messages with their times as on a MIDI cable; the flash is written before the next request. */
function storeSide(u, answers = {}) {
  const b = u.b, transport = new Emitter(), errors = [], said = [], saved = [];
  b.midi.gap = 0.32 * MS;
  let early = 0, count = 0;
  const run = (ms) => b.run(ms * MS), now = () => b.cycles / MS; // the editor's clock is the emulated unit's
  transport.send = (bytes, at) => {
    if (bytes[7] === 0x11) {
      b.midi.out.length = 0; b.midi.in.push(...bytes);
      for (let i = 0; i < 400 && b.midi.out.at(-1) !== 0xf7; i++) run(0.5); // until the answer is out
      for (const m of M.messages(b.midi.out)) transport.emit('sysex', Uint8Array.from(m));
      return;
    }
    const e = b.flash.erases.length;
    if (answers.pauseAt === ++count) run(180); // the computer paused
    if (at > now()) run(at - now());
    b.midi.in.push(...bytes); while (b.midi.in.length) run(0.5);
    early += b.flash.erases.length - e;
  };
  const g = Object.assign(new Emitter(), { entry: { id: 'roland-jdxi', model: 'JD-Xi' }, def, client: { hold: null, pending: 0 }, transport, ctx: { deviceId: 0x10, names: {} }, setBusy() {}, error: (e) => errors.push(e.message), host: { library: { put: async (e) => saved.push(e) } } });
  const api = { g, ctx: g.ctx, toast: (t, kind) => said.push(kind), confirm: async () => false, askRisk: async () => 'store', ...answers };
  Object.assign(T.STORE.times, { write: 900, step: 0, now, sleep: async (ms) => { if (ms > 0) run(ms); } });
  return { api, errors, said, saved, early: () => early };
}
const ALL = ['program', 'digital', 'digital', 'analog', 'kit'];
const places = (k) => [T.userAt('program', k), T.userAt('digital', 2 * k), T.userAt('digital', 2 * k + 1), T.userAt('analog', k), T.userAt('kit', k)];

test('JD-Xi: a store after the question: first, middle and last program, one rewrite each, there after a restart, no other program changed', { skip }, async () => {
  const { u } = power(), b = u.b, S = T.STORE;
  const held = (x, kind, base) => { const o = T.BUILT[kind], d = o ? T.defaults(o) : null; for (const p of T.blocksOf[kind]) d.set(x.ask(M.addr(base + p.at), p.size, 4e6), p.from); return d; };
  const side = storeSide(u);
  // one store first, so that the flash holds what the RAM holds
  await S.store(side.api, S.writesOf(T.place(places(7)[0]), held(u, 'program', places(7)[0])), { title: '', what: '' });
  let before = Uint8Array.from(b.flash.m);
  for (const k of [0, 130, 255]) {
    const n = b.flash.erases.length, data = ALL.map((kind) => fill(obj(kind)));
    obj('program').setName(data[0], `Store ${k}`);
    const r = await S.store(side.api, ALL.flatMap((kind, i) => S.writesOf(T.place(places(k)[i]), data[i])), { title: '', what: '' });
    assert.deepEqual([r, side.errors, side.early()], [{ done: true, differ: [] }, [], 0], `program ${k}`);
    assert.equal(b.flash.erases.length - n, 34, 'one rewrite');
    const v = M.boot('jdxi', { flash: b.flash.m });
    // at the start the OS itself sets the Mute Switch of part 1 in a program whose Vocal Effect is the third (AUTO-PITCH)
    if (data[0][22] === 2) data[0][par(obj('program'), 'p0', 'Mute Switch').offset] = 1;
    for (const [i, kind] of ALL.entries()) assert.deepEqual(Array.from(held(v, kind, places(k)[i])), Array.from(data[i]), `program ${k}: ${kind} after a restart`);
    // what changed in the flash lies in this program's record
    const changed = []; for (let i = 0; i < before.length; i++) if (b.flash.m[i] !== before[i]) changed.push(i);
    assert.ok(changed.length > 1000 && changed.at(-1) - changed[0] < 0x4200, `${changed.length} bytes from ${changed[0]} to ${changed.at(-1)}`);
    before = Uint8Array.from(b.flash.m);
  }
  assert.equal(side.saved.length, 4, 'a copy of each');
  // switched on and asked at once: the first answer comes when everything is loaded, so a copy is never of a place that still reads INIT PROGRAM
  const early = M.boot('jdxi', { flash: b.flash.m, cycles: 1e6 }), seen = new Set();
  for (let k = 0; k < 900 && seen.size < 3; k++) for (const n of [255, 130, 0]) for (const { a, d } of early.read(M.addr(T.userAt('program', n)), 16, 4e5)) {
    const from = [255, 130, 0].find((x) => M.addr(T.userAt('program', x)) === a);
    assert.equal(String.fromCharCode(...d).trim(), `Store ${from}`, `asked ${Math.round(early.b.cycles / MS)} ms after the start`); seen.add(from);
  }
  assert.equal(seen.size, 3);
  // the computer pauses in the middle: the OS starts its rewrite too early, so the editor makes it write once more
  const late = storeSide(u, { pauseAt: 20 }), d = fill(obj('program')), n = b.flash.erases.length;
  d[22] = 0; // (Vocal Effect: see above)
  assert.deepEqual(await S.store(late.api, S.writesOf(T.place(places(9)[0]), d), { title: '', what: '' }), { done: true, differ: [] });
  assert.ok(late.early() > 0 && b.flash.erases.length - n >= 68, `${late.early()} sectors early, ${b.flash.erases.length - n} in all`);
  assert.deepEqual(Array.from(held(M.boot('jdxi', { flash: b.flash.m }), 'program', places(9)[0])), Array.from(d));
});

test('JD-Xi: with a slow flash a request sent right after the last message is answered before the rewrite, and none during it; the store goes on only after it', { skip }, async () => {
  const { u } = power(), b = u.b, f = b.flash, S = T.STORE, side = storeSide(u);
  let until = 0, toggle = 0, want = 0, last = 0;
  const r0 = f.read.bind(f), w0 = f.write.bind(f), asked = [], send = side.api.g.transport.send;
  f.read = (o, n) => { if (b.cycles >= until) return r0(o, n); toggle ^= 0x40; const v = ((~want & 0x80) | toggle | 8) & 0xff; return n === 4 ? ((v << 16) | v) >>> 0 : v; };
  f.write = (o, v, n) => { // DQ7 inverted and DQ6 toggling while it works: 200 ms a sector, 0.01 ms a buffer
    last = b.cycles;
    const e = f.erases.length, m = f.mode; w0(o, v, n);
    if (f.erases.length !== e) { until = b.cycles + 200 * MS; want = 0xff; } else if (m === 'buffer') want = v & 255; else if (m === 'confirm') until = b.cycles + 0.01 * MS;
  };
  let sent = 0;
  side.api.g.transport.send = (bytes, at) => { if (bytes[7] === 0x12) { sent = 1; send(bytes, at); return; } let got = 0; const off = side.api.g.transport.on('sysex', () => { got++; }); send(bytes, at); off?.(); if (sent) asked.push([f.erases.length, got, last]); };
  Object.assign(S.times, { write: 60000, start: 0, ask: 5, earliest: 0 });
  const w = T.place(places(12)[0]), d = fill(obj('program')), r = await S.store(side.api, S.writesOf(w, d), { title: '', what: '' });
  assert.deepEqual([r, f.erases.length], [{ done: true, differ: [] }, 34]);
  const before = asked.filter(([e]) => e === 0), during = asked.filter(([e, , l], i) => e > 0 && l !== last), after = asked.filter(([, , l]) => l === last);
  assert.ok(before.some(([, got]) => got), 'answered before the rewrite started: such an answer must not count');
  assert.ok(during.length > 5 && during.filter(([, got]) => got).length <= 1, `${during.length} requests during it, answered ${during.filter(([, got]) => got).length}`);
  assert.ok(after.filter(([, got]) => got).length >= 8, 'the answers that count came after the last write to the flash');
  assert.ok(b.cycles / MS < 60000 + 20000);
});

test('JD-Xi: the parts of the OS that the store relies on: short pauses make one rewrite, a late message is in RAM only, a cut message counts', { skip }, () => {
  const { u } = power(), b = u.b, run = (ms) => b.run(ms * MS), name = (s) => Array.from(s.padEnd(16), (c) => c.charCodeAt(0));
  const at = (k) => M.addr(T.userAt('program', k)), put = (k, s) => { b.midi.in.push(...u.dt(at(k), name(s))); while (b.midi.in.length) run(0.2); };
  const read = (x, k) => String.fromCharCode(...x.ask(at(k), 16, 4e6)).trimEnd();
  b.midi.gap = 0.32 * MS;
  for (let i = 0; i < 5; i++) { put(20 + i, `Pause ${i}`); run(85); }
  run(700);
  assert.equal(b.flash.erases.length, 34);
  put(30, 'First');
  while (b.flash.erases.length < 34 + 30) run(1);
  put(31, 'Late');
  run(900);
  assert.equal(b.flash.erases.length, 68, 'no second rewrite');
  const v = M.boot('jdxi', { flash: b.flash.m });
  assert.deepEqual([read(u, 30), read(u, 31), read(v, 30)], ['First', 'Late', 'First']);
  assert.notEqual(read(v, 31), 'Late', 'the late one is not in the flash, and a request does not show it');
  // a cut message: what came of it is written
  b.midi.in.push(...u.dt(at(40), name('CUT MESSAGE')).slice(0, 18), 0xf7);
  run(900);
  assert.equal(b.flash.erases.length, 102);
  assert.match(read(u, 40), /^CUT M/);
});

test('JD-Xi: what the editor does not send by itself: a write into the user memory rewrites the flash; a request across a kit\'s hole stops the OS', { skip }, () => {
  const { u, raw, ask, flash } = power();
  const user = dt1(MODEL, 0x10, intToAddr(T.userAt('program', 2)), [0x41]);
  assert.equal(def.skipOnSend(user), null); // def.beforeWrite asks first
  raw(user, 6e8);
  assert.ok(u.b.flash.erases.length >= 30, `${u.b.flash.erases.length} sectors erased for one byte`);
  assert.ok(flash() > 1e6);
  assert.equal(ask(T.PROGRAM, 36, 6e6).length, 1, 'the unit still answers after its write');
  const across = rq1(MODEL, 0x10, intToAddr(T.tempAt(3)), A('00 02 00 00'));
  assert.match(def.skipOnSend(across), /stops the JD-Xi/);
  try { raw(across, 4e7); } catch { /* the emulated CPU may leave its memory */ }
  let answers = 0;
  try { answers = ask(T.PROGRAM, 36, 4e7).length; } catch { /* as above */ }
  assert.equal(answers, 0, 'no answer any more');
});

test('JD-Xi: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = power(), m = dt1(MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: MODEL, obj: obj('program'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});
