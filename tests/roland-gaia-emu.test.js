// The Roland GAIA SH-01 editor against the unit's own OS 1.04 in tools/roland/sn (skipped without the tools or the image): every message of the editor taken as
// meant, the effect types, the unit's own functions, its patch files, the store and a restart after it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { dt1, intToAddr, addrToInt, parseDt1 } from '../js/core/midi/roland.js';
import { readParam } from '../js/core/model/memmap.js';
import def, { _test as T, MODEL, DO } from '../js/devices/defs/roland-gaia.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import * as F from '../js/devices/defs/roland-gaia-file.js';
import * as FW from '../js/devices/defs/roland-gaia-fw.js';
import { snEmu, list } from './helpers/sn-emu.js';

const obj = (k) => def.objects.find((o) => o.key === k), patch = obj('patch'), system = obj('system'), RAM = 0x0c000000;
const E = snEmu({ id: 'gaia', def, MODEL, msCycles: 200000, start: { cycles: 5e8, rate: 2 } }), { skip } = E;
const KEEP = new Set(['MIDI Channel', 'Soft Thru', 'MIDI-USB Thru']); // the test talks to the unit on this channel, and a thru sends its own messages back
const cmd = (u, a, v) => u.raw(dt1(MODEL, 0x10, intToAddr(a), [v]), 3e7);
const text = (d) => patch.name(d).trim();

test('identity, addresses, and the first patch is the unit\'s', { skip }, async () => {
  const u = E.on(), id = u.raw([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 3e6)[0];
  assert.ok(def.identity(Uint8Array.from(id)));
  assert.deepEqual(id, def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]);
  const whole = def.requests[1].bytes(u.ctx), got = u.raw(whole, 2e7).map((m) => parseDt1(Uint8Array.from(m), MODEL)); // one request, block by block
  assert.equal(got.length, 25);
  const now = await patch.fetch(u.api), all = patch.fromSyx(u.raw(whole, 2e7).map((m) => Uint8Array.from(m)));
  assert.deepEqual(all, now);
});

test('a whole patch and the system, everything somewhere in its range: sent, read back the same', { skip }, async () => {
  const u = E.on();
  for (let k = 0; k < 2; k++) for (const o of [patch, system]) {
    const d = E.fill(o, await o.fetch(u.api), (p) => p.picker || p.program || p.bank || KEEP.has(p.plain));
    u.send(o.sendAll.build(d, u.ctx)); u.u.b.run(3e7);
    E.same(o, await o.fetch(u.api), d, 'the whole');
  }
});

test('one parameter at a time: only its own bytes change', { skip }, async () => {
  const u = E.on();
  for (const o of [patch, system]) {
    let d = await o.fetch(u.api);
    const some = o.params.filter((p) => p.kind !== 'char' && !p.picker && !p.program && !KEEP.has(p.plain) && !(p.block === 'line' && E.rnd(16)));
    for (const p of some) { const q = E.shown(p, d); if (!q) continue; const v = E.pick(q); E.set(d, { ...p, min: q.min, max: q.max }, v); p.after?.(d, v, {}); u.send(p.send(v, u.ctx, d)); }
    u.u.b.run(3e7);
    E.same(o, await o.fetch(u.api), d, 'one by one');
  }
});

test('controllers on the unit\'s channel change what the editor says they do', { skip }, async () => {
  const u = E.on(); cmd(u, DO.init, 1);
  for (const [k, , at] of [['dist', 0, 0x200], ['flanger', 0, 0x300], ['delay', 0, 0x400], ['reverb', 0, 0x500]]) u.send(dt1(MODEL, 0x10, intToAddr(T.TEMP + at), [1]));
  u.u.b.run(3e7);
  const was = await patch.fetch(u.api), channel = readParam(await system.fetch(u.api), system.params.find((p) => p.plain === 'MIDI Channel'));
  const list = patch.params.filter((p) => /CC \d+\.$/.test(p.help ?? '')).filter((p, i) => i % 3 === 0 || p.fxSlot !== undefined);
  for (const p of list) u.raw([0xb0 | channel, Number(/CC (\d+)\.$/.exec(p.help)[1]), 100], 2e6);
  u.u.b.run(5e6);
  const now = await patch.fetch(u.api);
  for (const p of list) assert.notEqual(p.read(now), p.read(was), `${p.section} ${p.label}: ${p.help}`);
  const mine = new Set(list.flatMap((p) => Array.from({ length: p.nibbles || 1 }, (_, i) => p.offset + i)));
  now.forEach((v, i) => { if (!mine.has(i)) assert.equal(v, was[i], `byte ${i}`); });
});

test('the unit\'s own functions: empty patch, knobs of the panel, arpeggio patterns', { skip }, async () => {
  const u = E.on(), user = () => Buffer.from(u.u.b.flash.m.slice(0x2c0000, 0x2d0000)).toString('hex'), was = user();
  u.send(dt1(MODEL, 0x10, intToAddr(T.TEMP), Array.from('Changed     ', (c) => c.charCodeAt(0))));
  cmd(u, DO.init, 1);
  const empty = await patch.fetch(u.api);
  assert.equal(text(empty), 'INIT PATCH');
  E.same(patch, empty, patch.init(), 'the editor\'s empty patch is the unit\'s');
  const steps = (d) => T.rowsOf.reduce((n, r) => n + r.steps.filter((p) => p.read(d) > 0).length, 0), seen = new Set();
  for (const n of [1, 30, 63]) { cmd(u, DO.arpeggio, n); const d = await patch.fetch(u.api); assert.ok(steps(d) > 0, `pattern ${n}`); seen.add(d.slice(-16 * 66).join()); }
  assert.equal(seen.size, 3);
  cmd(u, DO.arpeggio, 127);
  const none = await patch.fetch(u.api);
  assert.equal(steps(none), 0); assert.ok(T.rowsOf.every((r) => r.note.read(none) === 128));
  cmd(u, DO.panel, 1);
  assert.notDeepEqual((await patch.fetch(u.api)).slice(61, 61 + 62), none.slice(61, 61 + 62), 'tone 1 took the knobs');
  assert.ok(user() === was, 'none of it writes the user patches');
});

test('selecting: presets by their names, a user patch, the USB memory bank', { skip }, async () => {
  const u = E.on(), s = patch.slots;
  for (const i of [0, 33, 63]) assert.equal(text(await s.fetch(u.api, 1, i)), FW.PRESETS[i]);
  assert.equal(text(await s.fetch(u.api, 0, 5)), 'INIT PATCH');
  // 87 / 32 is a bank of its own: a marked user patch does not show there; without a USB memory its places are empty patches
  u.send([dt1(MODEL, 0x10, intToAddr(T.userAt(0)), [...'MARKED'.padEnd(12)].map((c) => c.charCodeAt(0)))]); u.u.b.run(4e7);
  assert.equal(text(await s.fetch(u.api, 0, 0)), 'MARKED');
  for (const i of [0, 63]) assert.equal(text(await s.fetch(u.api, 2, i)), 'INIT PATCH');
  assert.deepEqual([...(await system.fetch(u.api)).slice(0, 3)], [87, 32, 63]);
});

test('patch files: the OS writes what the editor makes, and loads it', { skip }, async () => {
  const u = E.on(), b = u.u.b, files = {}, RAMAT = 0x0cf00000, path = `A:\\ROLAND\\SH01\\${F.PATCH_FILE}`; let cur = null, pos = 0;
  const R = (i) => b.cpu.r[i] >>> 0, on = (a, fn) => b.breaks.set(a, () => b.ret(fn()));
  // the unit's file calls, answered from here
  on(0x0c08c248, () => { const n = b.str(R(4)); if (!files[n]) return -1; cur = n; pos = 0; return 5; }); on(0x0c08c27c, () => { cur = b.str(R(4)); files[cur] = []; pos = 0; return 5; });
  on(0x0c08c2bc, () => 0); on(0x0c08c3d8, () => 0); on(0x0c08c418, () => 0);
  on(0x0c08c2ec, () => { const d = files[cur].slice(pos, pos + R(6)); b.ram.set(d, R(5) - RAM); pos += d.length; return d.length; });
  on(0x0c08c328, () => { const n = R(6), a = R(5) - RAM; for (let i = 0; i < n; i++) files[cur][pos++] = b.ram[a + i]; return n; });
  on(0x0c08c39c, () => { const d = R(5) | 0; pos = R(6) === 0 ? d : R(6) === 1 ? pos + d : files[cur].length + d; return pos; });
  const s0 = b.snapshot(), call = (fn, ...a) => b.call(fn, RAMAT, ...a);
  b.limit = 3e8; b.ram.fill(0, 0xf00000, 0xf10000); b.ram.set([...path].map((c) => c.charCodeAt(0)).concat(0), 0xf08000);
  assert.equal(call(0x0c0aad9c, RAMAT + 0x8000), 1); assert.equal(call(0x0c0ab4b0), 1); call(0x0c0aae54); // a new file for the USB memory: 64 empty patches
  const made = Uint8Array.from(files[path]), empty = F.readPatches(made);
  assert.equal(empty.length, 64);
  assert.deepEqual(F.makeFile(empty), made, 'byte for byte');
  E.same(patch, empty[9], patch.init(), 'the empty patch');
  // the editor's own file: loaded by the OS, then written by it into a backup
  b.restore(s0);
  const mine = Array.from({ length: 64 }, (_, i) => { const d = E.fill(patch, patch.init()); patch.setName(d, `From here ${i}`); return d; });
  files[path] = Array.from(F.makeFile(mine));
  b.ram.fill(0, 0xf00000, 0xf10000); b.ram.set([...path].map((c) => c.charCodeAt(0)).concat(0), 0xf08000);
  assert.equal(call(0x0c0aa99c, RAMAT + 0x8000), 1); assert.equal(call(0x0c0aad14), 1); call(0x0c0aa9d4);
  const packed = F.makeFile(mine).subarray(48), hay = Buffer.from(b.ram.buffer, b.ram.byteOffset, b.ram.length);
  // the OS keeps a patch in its memory in the same packed form
  for (const i of [0, 31, 63]) assert.ok(hay.indexOf(Buffer.from(packed.slice(i * F.RECORD, (i + 1) * F.RECORD))) >= 0, `patch ${i} is in the unit's memory`);
  b.breaks.clear?.(); for (const a of [0x0c08c248, 0x0c08c27c, 0x0c08c2bc, 0x0c08c3d8, 0x0c08c418, 0x0c08c2ec, 0x0c08c328, 0x0c08c39c]) b.breaks.delete(a);
  b.restore(s0);
});

test('the store: question, copy, read back, one sector, kept after a restart', { skip }, async () => {
  E.off(); const u = E.on(), b = u.u.b, f = b.flash, MS = 200000, errors = [], transport = new Emitter(), sleep = (ms) => { if (ms > 0) b.run(ms * MS); };
  const d = E.fill(patch, patch.init()), told = []; patch.setName(d, 'Stored here');
  const other = await patch.fetch({ ...u.api, g: u.api.g });
  transport.send = (bytes, at) => { if (at > b.cycles / MS) sleep(at - b.cycles / MS); const m = Array.from(bytes); if (m[6] === 0x12) told.push(addrToInt(m.slice(7, 11))); for (const x of u.raw(m, 3e6)) transport.emit('sysex', Uint8Array.from(x)); };
  const g = Object.assign(new Emitter(), { entry: { id: 'roland-gaia-sh01', model: 'GAIA SH-01' }, def, client: { hold: null, pending: 0 }, transport, ctx: u.ctx, setBusy() {}, error: (e) => errors.push(e.message), host: { library: { put: async () => 1 }, setBusy() {} } });
  Object.assign(T.STORE.times, { write: 20000, start: 0, ask: 5, step: 0, earliest: 0, calm: 50, drain: 0, now: () => b.cycles / MS, sleep: async (ms) => sleep(ms) });
  const api = { g, ctx: u.ctx, toast: (t) => told.push(t), confirm: async (t, x) => { told.push(`${t}: ${x}`); return false; }, askRisk: async () => 'store' };
  const w0 = f.writes, r = await T.STORE.store(api, T.STORE.writesOf(T.place(T.userAt(6)), d), { title: '', what: '' });
  assert.deepEqual([r, errors], [{ done: true, differ: [] }, []], String(told.at(-1)));
  assert.equal(told.filter((x) => typeof x === 'number').at(-1), DO.store); assert.ok(f.writes > w0);
  b.run(1e8);
  assert.ok(other.length);
  const next = E.off(), got = await patch.slots.fetch(next.api, 0, 6);
  E.same(patch, got, d, 'after a restart');
  assert.equal(text(await patch.slots.fetch(next.api, 0, 7)), 'INIT PATCH');
});
after(() => {});

test('GAIA SH-01: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = E.on(), m = dt1(MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: MODEL, obj: obj('patch'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});
