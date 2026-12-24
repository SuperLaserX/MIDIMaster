// The Roland JD-Xi editor against the unit's own OS 1.52, run in tools/roland/sn (skipped without the tools or the image):
// what the editor sends is stored and read back, its requests get the blocks it expects, its selections load the sounds it names,
// nothing it sends reaches the flash memory, and the two messages it refuses do what the editor says they do.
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
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jdxi.js';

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

test('JD-Xi: what the editor refuses to send: a write into the user memory rewrites the flash, a request across a kit\'s hole stops the OS', { skip }, () => {
  const { u, raw, ask, flash } = power();
  const user = dt1(MODEL, 0x10, intToAddr(T.userAt('program', 2)), [0x41]);
  assert.match(def.skipOnSend(user), /user memory/);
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
