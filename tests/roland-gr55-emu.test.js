// The Roland GR-55 editor against the unit's own OS 1.50 in tools/roland/gr (skipped without the tools or the image): the tracked file is
// what the generator reads, the requests get the blocks the editor expects, what the pages send is kept byte for byte in both modes, the
// selections load the patches they name, and a stored patch and a setting outlast a power cycle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-gr55.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = new URL('../tools/roland/gr/gr55.mjs', import.meta.url);
const M = existsSync(tool) ? await import(tool) : null;
const skip = !M?.haveGr55() && 'no image';

const obj = (k) => def.objects.find((o) => o.key === k);
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const hex = (a) => intToAddr(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');
const width = (p) => p.nibbles || p.size || 1;

/** A started unit with the editor's side of the cable. flash: the memory of an earlier run (a power cycle). */
function power(flash) {
  const u = M.boot({ flash }), answers = [];
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  const raw = (m, quiet) => u.send(Array.from(m), quiet);
  const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor holds back'); const gap = def.gapAfter(Uint8Array.from(m)); answers.push(...raw(m, gap >= 1000 ? 1.2e8 : gap ? 8e6 : 1e6)); } };
  const client = { request: async (bytes, { collect }) => { for (const m of raw(bytes, 4e6)) collect({ raw: Uint8Array.from(m) }); } };
  return { u, ctx, raw, send, answers, api: { g: { client, demo: true }, ctx, toast: (m) => assert.fail(m), send } };
}
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const now = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { data: {} }) } : p);
const pick = (q) => (q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
const SWITCHES = obj('patch').params.filter((p) => /^ASSIGN\d Switch$/.test(p.plain ?? ''));
const PEDALS = obj('patch').params.filter((p) => p.section === 'ctl' && p.label === 'Function');
const packed = (a) => intToAddr(a).reduce((x, b) => x * 256 + b, 0); // the tool's addresses
/** Every parameter somewhere in its range, those that do not show too. The assigns and
 * the pedal functions are off: they set their targets by themselves (an assign with WAVE PDL, the function TONE SW a mute). */
function fill(o, mode = 0) {
  const d = o.init();
  if (o.key === 'patch') d[T.MODE] = mode;
  for (let pass = 0; pass < 2; pass++) for (const p of o.params) {
    if (!!p.relayout !== !pass || p.readOnly) continue;
    const q = now(p, d);
    writeParam(d, { ...q, dynamic: undefined }, p.group === 'Name' ? 65 + rnd(26) : pick(q)); p.after?.(d, readParam(d, p), {});
  }
  if (o.key === 'patch') for (const p of [...SWITCHES, ...PEDALS]) writeParam(d, p, 0);
  return d;
}
const held = (key, i) => (key === 'patch' && i === T.MODE) || (key === 'system' && i === T.BASS);
function same(key, got, want, what) {
  const o = obj(key), bad = [];
  for (let i = 0; i < want.length && bad.length < 8; i++) if (got[i] !== want[i] && !held(key, i)) { const p = o.params.find((x) => i >= x.offset && i < x.offset + width(x)); bad.push(`byte ${i} (${p ? `${p.section} ${p.group} ${p.plain ?? p.label}` : 'kept'}): sent ${want[i]}, the unit has ${got[i]}`); }
  assert.deepEqual(bad, [], `${key}: ${what}`);
}
let unit = null;
const on = () => (unit ??= power());

test('GR-55: the tracked parameter file is what the generator reads from the OS', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'gr55-'));
  try {
    const out = join(dir, 'fw.js');
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/gr/gen_gr55.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 400000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    assert.ok(text(out) === text(new URL('../js/devices/defs/roland-gr55-fw.js', import.meta.url)), 'the files differ');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('GR-55: identity, and each kind of request answered with the blocks of the simulator', { skip }, () => {
  const { raw, ctx } = on(), sim = def.simulate(), asked = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
  const id = raw(asked);
  assert.equal(id.length, 1); assert.ok(def.identity(Uint8Array.from(id[0]))); assert.deepEqual(sim.handle(Uint8Array.from(asked)), id);
  const shape = (msgs) => msgs.map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok).map((p) => `${hex(addrToInt(p.addr))} ${p.data.length}`);
  const users = def.fullDump.filter((s) => /^User patch/.test(s.label));
  assert.equal(users.length, 297);
  for (const s of [...def.requests, ...[0, 127, 128, 296].map((i) => users[i])]) {
    const b = s.bytes(ctx), got = shape(raw(b, 8e6));
    assert.ok(got.length, s.label); assert.deepEqual(got, shape(sim.handle(Uint8Array.from(b))), s.label);
  }
  assert.deepEqual(shape(raw(rq1(MODEL, 0x10, intToAddr(T.userAt(297)), 64), 8e6)), [], 'nothing after the last user patch');
  assert.deepEqual(raw(rq1(MODEL, 0x11, intToAddr(T.PATCH), 64), 8e6), [], 'another device ID');
});

test('GR-55: a whole send of every page is kept byte for byte', { skip }, async () => {
  const { send, api } = on();
  assert.equal(SWITCHES.length, 8); assert.equal(PEDALS.length, 7); assert.ok(PEDALS.every((p) => p.options[0][1] === 'OFF' && p.options[0][0] === 0));
  try {
    for (const [key, times] of [['patch', 3], ['gkg', 1], ['gkb', 1], ['map', 2], ['system', 1]]) for (let i = 0; i < times; i++) {
      T.target.gkset = 4; T.target.map = i ? 0 : 70;
      const o = obj(key), d = fill(o);
      send(o.sendAll.build(d, api.ctx));
      same(key, await o.fetch(api), d, `send ${i + 1}`);
    }
  } finally { T.target.gkset = 0; T.target.map = 0; }
});

test('GR-55: single changes reach the setting they name', { skip }, async () => {
  const { send, api } = on();
  for (const key of ['patch', 'system']) {
    const o = obj(key), d = await o.fetch(api), ps = o.params.filter((p) => !p.readOnly && p.group !== 'Name' && !SWITCHES.includes(p) && !PEDALS.includes(p));
    for (let i = rnd(3); i < ps.length; i += 3) {
      const p = ps[i], q = now(p, d), v = pick(q);
      writeParam(d, { ...q, dynamic: undefined }, v);
      p.after?.(d, v, api.ctx);
      send(p.send(v, api.ctx, d));
    }
    same(key, await o.fetch(api), d, 'after the single changes');
  }
});

test('GR-55: an assign that is on moves its target with the internal wave pedal', { skip }, async () => {
  const { send, api, u } = on(), o = obj('patch'), d = o.init();
  const p = (plain) => { const x = o.params.find((q) => q.plain === plain); assert.ok(x, plain); return x; };
  const option = (q, text) => now(q, d).options.find(([, s]) => s === text)[0];
  const set = (q, v) => { writeParam(d, { ...now(q, d), dynamic: undefined }, v); q.after?.(d, v, api.ctx); };
  const target = o.params.find((q) => q.group === 'Assign 1' && q.label === 'Target');
  set(target, option(target, 'MFX: Vk Rotary: Woofer Slow Speed')); set(p('ASSIGN1 Source'), option(p('ASSIGN1 Source'), 'WAVE PDL')); set(SWITCHES[0], 1);
  send(o.sendAll.build(d, api.ctx));
  const speed = p('VK ROTARY Woofer Slow Speed'), seen = new Set();
  for (let i = 0; i < 12; i++) { u.b.run(3e6); seen.add(readParam(await o.fetch(api), speed)); }
  assert.ok(seen.size > 2, `it stays at ${[...seen]}`);
  set(SWITCHES[0], 0); send(o.sendAll.build(d, api.ctx)); same('patch', await o.fetch(api), d, 'the assign is off again');
  for (const s of SWITCHES) for (const v of [1, 0]) { set(s, v); send(s.send(v, api.ctx, d)); assert.equal(readParam(await o.fetch(api), s), v, s.plain); }
});

test('GR-55: every function of every pedal and GK control is kept', { skip }, async () => {
  const { send, api } = on(), o = obj('patch'), d = fill(o);
  send(o.sendAll.build(d, api.ctx));
  for (const p of PEDALS) for (const [v, text] of [...p.options, p.options[0]]) { writeParam(d, p, v); send(p.send(v, api.ctx, d)); const got = await o.fetch(api); assert.equal(readParam(got, p), v, `${p.plain} ${text}`); }
});

test('GR-55: the selections load the patches they name; a stored patch and a setting outlast a power cycle', { skip }, async () => {
  const { send, api, answers, u } = on(), o = obj('patch'), s = o.slots, sys = obj('system');
  const nameNow = async (x) => o.name(await o.fetch(x)).trimEnd();
  for (const [bank, i] of [[1, 0], [1, s.count(1) - 1], [2, 7], [3, 15], [3, s.count(3) - 1]]) { send(s.recall(bank, i, api.ctx)); assert.equal(await nameNow(api), s.names(bank)[i].trimEnd(), `${bank} ${i}`); }
  const mine = fill(o); o.setName(mine, 'Kept in flash');
   answers.length = 0;
  const [before, after] = [await s.fetchName(api, 0, 199), await s.fetchName(api, 0, 201)];
  send(s.store(0, 200, api.ctx, mine));
  assert.equal(answers.filter((m) => T.isStored(Uint8Array.from(m))).length, 1, 'the unit says once that it stores');
  assert.equal(await s.stored(api, 0, 200, mine), true);
  const system = await sys.fetch(api), lvl = sys.params.find((p) => p.plain === 'Audio Player Level');
  const want = readParam(system, lvl) === 163 ? 164 : 163; writeParam(system, lvl, want); send(lvl.send(want, api.ctx, system));
  u.set(packed(T.SYSTEM + T.BASS), [1]); // GUITAR<->BASS, which the editor never sends: here in place of the panel
  u.b.run(2e9); // the unit writes its settings and the patch into flash memory
  unit = null;

  const two = power(u.b.flash.m.slice()); // now in BASS mode, with presets and user patches of its own
  try {
    assert.equal((await o.fetch(two.api))[T.MODE], 1); assert.equal(T.unit.mode, 1);
    assert.equal(readParam(await sys.fetch(two.api), lvl), want);
    for (const [bank, i] of [[1, 0], [2, 3], [3, s.count(3) - 1]]) { two.send(s.recall(bank, i, two.api.ctx)); assert.equal(await nameNow(two.api), s.names(bank)[i].trimEnd(), `bass ${bank} ${i}`); }
    assert.notEqual((await s.fetchName(two.api, 0, 200)).trimEnd(), 'Kept in flash');
    assert.throws(() => s.store(0, 200, two.api.ctx, mine), /GUITAR mode/);
    const bass = fill(o, 1);
    two.send(o.sendAll.build(bass, two.api.ctx)); same('patch', await o.fetch(two.api), bass, 'in BASS mode');
    two.u.set(packed(T.SYSTEM + T.BASS), [0]); two.u.b.run(2e9);

    const three = power(two.u.b.flash.m.slice());
    await o.fetch(three.api); assert.equal(T.unit.mode, 0);
    assert.deepEqual([await s.fetchName(three.api, 0, 199), await s.fetchName(three.api, 0, 201)], [before, after], 'the patches beside it');
    assert.equal(await s.stored(three.api, 0, 200, mine), true, 'the memory itself');
    three.send(s.recall(0, 200, three.api.ctx)); same('patch', await o.fetch(three.api), mine, 'the stored patch after two power cycles');
  } finally { T.unit.mode = 0; }
});

test('GR-55: whole messages with a wrong header: no answer, nothing changed', { skip }, () => {
  const { raw, ctx } = power(), o = obj('patch'), p = o.params.find((x) => x.max >= 100 && width(x) === 1 && !x.dynamic && !x.options), d = o.init(); writeParam(d, p, 41); const write = list(p.send(41, ctx, d))[0], at = Array.from(write).slice(7, 11), get = rq1(MODEL, 0x10, at, 1);
  const now = () => { const r = raw(get, 4e6); assert.equal(r.length, 1); return parseDt1(Uint8Array.from(r[0]), MODEL).data[0]; }, was = now();
  for (const [what, m] of wrongHeaders(get, MODEL)) if (what !== 'a wrong checksum') assert.deepEqual(raw(m, 4e6), [], `a request with ${what}`);
  for (const [what, m] of wrongHeaders(write, MODEL)) { raw(m, 4e6); if (what !== 'a wrong checksum') assert.equal(now(), was, `a write with ${what}`); }
  assert.equal(now(), 41, 'its OS does not look at the sum'); writeParam(d, p, 42); raw(list(p.send(42, ctx, d))[0], 4e6); assert.equal(now(), 42); assert.notEqual(was, 41);
});
