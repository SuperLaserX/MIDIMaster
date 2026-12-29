// The MSR-2 editor against the unit's own two programs (mainframe 1.09 with one module 1.13) in an emulator: every setting is
// sent as the editor sends it, and both the memory and the text on the display must be the editor's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const at = (p) => new URL(`../${p}`, import.meta.url), FILES = ['re/marion/fw/MSR-1.09.bin', 're/marion/fw/ASM-1.13.bin', 're/marion/ram.bin', 'tools/marion/msr.mjs'];
const skip = FILES.every((f) => existsSync(at(f))) ? false : 'the programs of the unit are not here';
const [{ Msr }, D, { default: def, _test: E }, M] = skip ? [{}, {}, { _test: {} }, {}] : await Promise.all([import(at('tools/marion/msr.mjs')), import('../js/devices/defs/marion-msr2-data.js'), import('../js/devices/defs/marion-msr2.js'), import('../js/core/model/memmap.js')]);
const rom = skip ? null : FILES.slice(0, 2).map((f) => readFileSync(at(f)));
const ctx = { deviceId: 127, channel: 0, data: {}, names: {} }, B = 0xa6a4;
function start() {
  const u = new Msr(...rom); u.asm.ram.set(readFileSync(at(FILES[2]))); u.run(11000);
  const r = u.asm.ram, m = u.ram;
  return Object.assign(u, { a: r, m, send: (list, ms = 40) => { for (const b of list) u.midi(0, [...b]); u.run(ms); }, part: (o, n) => Uint8Array.from(r.subarray(o, o + n)), frame: (o, n) => Uint8Array.from(m.subarray(o, o + n)),
    ask: (b, ms = 700) => { u.take(0); u.midi(0, [...b]); u.run(ms); return Uint8Array.from(u.take(0)); }, shown: () => ((m[0x5b40] << 8) | m[0x5b41]) });
}
/** The screen and the column of a setting, from the tables of the two programs. */
const place = (frame, n) => { const d = rom[frame ? 0 : 1], o = (frame ? 0x2c26 : 0xb25e) + 16 * n; return { screen: d.readUInt16BE(o), col: d[o + 3] }; };
const some = (p) => { if (p.options) return p.options.map(([v]) => v); const { min, max } = M.paramRange(p); return [...new Set([min, max, min + 1, max - 1, 7, 0].filter((v) => v >= min && v <= max))]; };

/** Walks the pages of the display: each setting of `params` that is on the page takes its values. */
function walk(u, { params, frame = false, data, memory, texts = (p, v) => M.formatParam(p, v), mask = () => {}, send = (p, v) => E.setting(p, v, ctx) }) {
  const left = new Set(params); let last = -1, checks = 0;
  for (let i = 0; i < 60 && u.shown() !== last; i++) {
    last = u.shown(); const screen = place(frame, last).screen;
    for (const p of [...left]) {
      if (place(frame, p.num).screen !== screen) continue; left.delete(p);
      const was = M.readParam(data, p), col = place(frame, p.num).col;
      for (const v of [...some(p), was]) {
        M.writeParam(data, p, v); u.send(send(p, v)); const now = memory(), want = Uint8Array.from(data); mask(now); mask(want);
        assert.deepEqual(now, want, `${p.key} = ${v}`);
        const text = texts(p, v); if (text === null) continue; const line = u.text().join('').slice(col);
        assert.ok(line.startsWith(text) && /^($|[ >A-Z]|to|dst|amt|\d+ BasicPreset)/.test(line.slice(text.length)), `${p.key} = ${v}: "${text}", the display has "${line}"`); checks++;
      }
    }
    u.page(1);
  }
  return { left, checks };
}

test('every setting of a preset: the memory and the display', { skip }, (t) => {
  const u = start(); u.press(1); u.press(3); u.press(4);
  const data = u.part(0x400, D.PRESET), params = D.PRESET_PARAMS.filter((p) => !/^m[1-9]/.test(p.key));
  const { left, checks } = walk(u, { params, data, memory: () => u.part(0x400, D.PRESET), mask: (d) => { d[0xa2] = d[0xa3] = 0; }, texts: (p, v) => (/^p1(09|10)$/.test(p.key) && v >= 120 ? null : M.formatParam(p, v)) });
  assert.deepEqual([...left].map((p) => p.key), []); t.diagnostic(`${checks} values`); assert.ok(checks > 700);
  for (const p of D.PRESET_PARAMS.filter((q) => /^m[1-9]/.test(q.key))) { M.writeParam(data, p, 5); u.send(E.setting(p, 5, ctx), 60); }
  const now = u.part(0x400, D.PRESET); now[0xa3] = data[0xa3]; assert.deepEqual(now, data);
});

test('every setting of a layer and of the module', { skip }, (t) => {
  const u = start(); u.press(1); u.press(3);
  let data = u.part(B + 0x2d4, D.LAYER); const first = (p) => p.index?.[1] === 0;
  const text = (p, v) => (p.num === 135 && v >= 0 ? `${v} ` : [133, 134].includes(p.num) && v >= 120 ? null : M.formatParam(p, v)), trimmed = (p, v) => text(p, v)?.trimEnd() ?? null;
  const a = walk(u, { params: D.LAYER_PARAMS.filter((p) => first(p) && p.num !== 135), data, memory: () => u.part(B + 0x2d4, D.LAYER), texts: trimmed });
  assert.deepEqual([...a.left], []);
  for (const p of D.LAYER_PARAMS.filter((q) => !first(q) || q.num === 135)) for (const v of some(p).slice(0, 2)) { M.writeParam(data, p, v); u.send(E.setting(p, v, ctx), 60); assert.deepEqual(u.part(B + 0x2d4, D.LAYER), data, `${p.key} = ${v}`); }
  u.press(5); data = u.part(B, D.SYSTEM);
  const own = D.SYSTEM_PARAMS.filter((p) => p.section === 'main'), mask = (d) => { for (const o of [0x0a, 0x0b, 0x10, 0x11, 0x34, 0x35]) d[o] = 0; };
  const b = walk(u, { params: own.filter((p) => ![118, 145].includes(p.num)), data, memory: () => u.part(B, D.SYSTEM), mask });
  assert.deepEqual([...b.left], []);
  for (const p of D.SYSTEM_PARAMS) if (!own.includes(p) || p.num === 145) for (const v of some(p).slice(0, 3)) { M.writeParam(data, p, v); u.send(E.setting(p, v, ctx), 80); const now = u.part(B, D.SYSTEM), want = Uint8Array.from(data); mask(now); mask(want); assert.deepEqual(now, want, `${p.key} = ${v}`); }
  t.diagnostic(`${a.checks} + ${b.checks} values`); assert.ok(a.checks > 280 && b.checks > 200);
});

test('every setting of the mainframe', { skip }, (t) => {
  const u = start(); u.press(0); u.press(5); const data = u.frame(0x502c, D.SETUP), words = { 38: (v) => `${v + 1}`, 29: (v) => (v < 0 ? 'Song' : `${v}`) };
  // the port of the mainframe goes first back to #1, then the next message is heard again: both ports get it
  const send = (p, v) => { const b = E.setup.sendParam(p, v); for (const x of b) u.midi(1, [...x]); return b; };
  const { left, checks } = walk(u, { params: D.SETUP_PARAMS, frame: true, data, memory: () => u.frame(0x502c, D.SETUP), send, texts: (p, v) => (p.key.startsWith('mix') ? String(v).padStart(2, '0') : (words[p.num] ?? ((x) => M.formatParam(p, x)))(v)) });
  assert.deepEqual([...left].map((p) => p.key), []); t.diagnostic(`${checks} values`);
});

test('patch maps, tunings and the velocity curve, one value and whole', { skip }, () => {
  const u = start(); E.map.target.set(2); E.tuning.target.set(1);
  try {
    for (const [obj, kind, n, params, values] of [[E.map, D.KIND.map, 2, D.MAP_PARAMS, [499, 12]], [E.tuning, D.KIND.tuning, 1, D.TUNING_PARAMS, [31000, 5]], [E.curve, D.KIND.curve, 0, D.CURVE_PARAMS, [99, 3]]]) {
      const read = () => D.dataOf(u.ask(D.ask(ctx, kind, n), 700), kind), d = read(); assert.ok(d);
      for (const [i, v] of values.entries()) { const p = params[9 + 100 * i]; M.writeParam(d, p, v); u.send(obj.sendParam(p, v, d, ctx), 150); }
      assert.deepEqual(read(), d); const whole = obj.init(); whole[20] ^= 1; u.send(obj.sendAll.build(whole, ctx), 500); assert.deepEqual(read(), whole);
      M.writeParam(whole, params[30], values[1]); u.send(obj.sendParam(params[30], values[1], whole, ctx), 150); assert.deepEqual(read(), whole);
    }
    assert.deepEqual(D.dataOf(u.ask(D.ask(ctx, D.KIND.tuning, 3), 700), D.KIND.tuning), D.initTuning(), 'the unit starts with equal temperament');
  } finally { E.map.target.set(0); E.tuning.target.set(0); }
});

test('whole presets and layers: store, select, edit, names', { skip }, () => {
  const u = start(), A = D.initPreset('Editor A'), Bp = D.initPreset('Editor B'), dump = (kind, n) => D.dataOf(u.ask(D.ask(ctx, kind, n)), kind);
  u.send([...E.preset.slots.store('ram', 5, ctx, A), ...E.preset.slots.store('ram', 199, ctx, Bp)], 700); assert.deepEqual(dump(1, 5), A); assert.deepEqual(dump(1, 199), Bp);
  u.send(E.preset.slots.recall('ram', 5, ctx), 200); u.send([D.follow(ctx)], 300); const edit = dump(1, -1); edit[0xa3] = 0; assert.deepEqual(edit, A);
  const C = D.initPreset('Heard'); u.send(E.preset.sendAll.build(C, ctx), 500); assert.deepEqual(dump(1, -1), C); assert.deepEqual(dump(1, 5), A, 'nothing is stored');
  u.send(E.preset.slots.recall('rom', 0, ctx), 200); u.send(E.preset.sendAll.build(C, ctx), 500); u.send(E.preset.slots.recall('ram', 5, ctx), 200); u.send([D.follow(ctx)], 300); const again = dump(1, -1); again[0xa3] = 0; assert.deepEqual(again, A);
  const rom200 = dump(1, 200); u.send([D.write(ctx, 1, 200, A)], 400); assert.deepEqual(dump(1, 200), rom200, 'no preset goes over the ROM');
  assert.equal(D.nameOf(dump(6, 199)), 'Editor B');
  const L = D.initLayer('Editor L'); u.send(E.layer.slots.store('layer', 7, ctx, L), 400); assert.deepEqual(dump(2, 407), L); assert.deepEqual(dump(2, -1), L);
  u.send(E.layer.slots.recall('layer', 7, ctx), 200); assert.equal((u.a[B + 0x14] << 8) | u.a[B + 0x15], 407);
  const L2 = D.initLayer('Edit only'); u.send(E.layer.sendAll.build(L2, ctx), 900); assert.deepEqual(dump(2, -1), L2); assert.deepEqual(dump(2, 407), L);
  const N = D.putName(Uint8Array.from(C), 'New name'); u.send(E.preset.slots.recall('ram', 5, ctx), 200); u.send(E.preset.sendAll.build(C, ctx), 500); u.send(E.preset.nameField.send(N, ctx, C), 300); assert.deepEqual(dump(1, -1), N);
  const S = D.initSystem(); S[0] = 0; S[0x17] = 9; S[0x3a] = 44; u.send(E.system.sendAll.build(S, ctx), 900); const got = dump(0, 0); for (const o of [0x34, 0x35, 0x10, 0x11]) got[o] = S[o]; assert.deepEqual(got, S);
  assert.equal((u.a[0xa9cc + 32] << 8) | u.a[0xa9cd + 32], 9, 'the voices have the program of channel 2');
  for (let i = 0; i < 30; i++) for (const b of E.preset.slots.store('ram', 20 + i, ctx, D.initPreset(`Bank ${i}`))) u.midi(0, [...b]); u.run(30 * 115 + 800);
  assert.deepEqual(Array.from({ length: 30 }, (_, i) => D.nameOf(u.part(0x4a4 + D.PRESET * (20 + i), 12))), Array.from({ length: 30 }, (_, i) => `Bank ${i}`), 'a bank without pauses');
});

test('superpatches: store, select, what the unit sends', { skip }, () => {
  const u = start(), d = D.initSuper('Editor'), F = D.FRAME_KIND, dump = (n) => D.frameData(u.ask(D.frameAsk(F.super, n), 900), F.super);
  const setup = D.frameData(u.ask(D.frameAsk(F.setup), 300), F.setup); assert.ok(setup); const c = { ...ctx, data: { setup } };
  D.fill(d, D.SUPER_PARAMS, { m0c0: 17, m0c5: 402, mix0: 9, eq3: -4, g0x0k: 11, g0x0c: -16, g0x0v: 12, g0x1k: -1, g0x1c: -14, g0x1v: 7, g0x2k: -3, g0x2c: -16, g0x3k: -2, g0x3c: -16, g0x3v: 5 });
  u.take(0); u.send(E.superpatch.slots.store('super', 3, c, d), 1900); const out = u.take(0);
  assert.deepEqual(dump(3), d); assert.deepEqual(dump(-1), d); assert.equal((u.a[B + 0x14] << 8) | u.a[B + 0x15], 17); assert.equal((u.a[B + 0x1e] << 8) | u.a[B + 0x1f], 402); assert.equal(u.m[0x503c], 9);
  assert.equal(Buffer.from(out).toString('hex'), 'b00b0cc207faf305');
  u.send([D.frameSingle(29, -1)], 80); setup[0x0f] = 255; u.send([...E.superpatch.slots.recall('super', 0, c)], 1500); assert.notEqual(D.nameOf(dump(-1), 10), 'Editor'); u.send([...E.superpatch.slots.recall('super', 3, c)], 1500); assert.deepEqual(dump(-1), d, 'with Song Select');
  const s = D.initSetup(); s[7] = 3; s[0x10] = 11; u.send(E.setup.sendAll.build(s), 300); assert.deepEqual(D.frameData(u.ask(D.frameAsk(F.setup), 300), F.setup), s);
  const dumped = u.ask(D.frameAsk(F.setup), 300); u.send([dumped], 300); assert.deepEqual(u.frame(0x502c, D.SETUP), s, 'its own dump goes back');
});

test('messages with a wrong head do nothing; the identity', { skip }, () => {
  const u = start(), good = D.single({ deviceId: 0 }, 12, 20), frame = [...D.frameSingle(16, 5)]; frame[6] = 0;
  const tries = (msg, read, clear) => { for (const [i, v] of [[1, 1], [2, 1], [3, 0x58], [4, 2], [5, 2], [6, 1], [7, 5], [8, 9]]) { clear(); const b = [...msg]; b[i] = v; u.send([b], 150); assert.equal(read(), 0, `byte ${i} = ${v}`); } clear(); u.send([msg], 150); return read(); };
  assert.equal(tries(good, () => u.a[0x40c], () => { u.a[0x40c] = 0; }), 20); assert.equal(tries(frame, () => u.m[0x503c], () => { u.m[0x503c] = 0; }), 5);
  const id = Buffer.from(u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 400)).toString('hex'); assert.match(id, /f07e0.06020000590001000000011009f7/); assert.match(id, /f07e0.06020000590001000100011113f7/);
  const sim = def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).map((m) => Buffer.from(m).toString('hex').replace(/^f07e0./, '')); for (const x of sim) assert.ok(id.includes(x), x);
});
