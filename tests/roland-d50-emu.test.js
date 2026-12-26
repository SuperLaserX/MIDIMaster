// The D-50, D-550 and D-05 editors against the units' own OSs: every D-50 (1.04-2.22) and D-550 (1.00-1.02) OS runs in an emulator
// (tools/roland/d50/machine.mjs) with the CPU's own ROM when it is there, the MIDI side of the D-05's (1.07) in d05_run.py. Skipped without re/roland/d50/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: d50 } = await import('../js/devices/defs/roland-d50.js');
const { default: d550 } = await import('../js/devices/defs/roland-d550.js');
const { default: d05 } = await import('../js/devices/defs/roland-d05.js');
const { wrongHeaders } = await import('./helpers/roland-header.js');
const { D05_PRESET_NAMES } = await import('../js/devices/defs/roland-d05-presets.js');
const { readMemory, sendMemory, MEMORY_SIZE } = await import('../js/devices/defs/roland-d50-memory.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');

const DIR = new URL('../re/roland/d50/', import.meta.url);
const has = (f) => existsSync(new URL(f, DIR));
const json = (f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));
const roms = { skip: !['d50_106', 'd50_222', 'd550_102'].every((f) => has(`rom/${f}.bin`)) && 're/roland/d50/rom is missing' };
const { D50Machine, messages } = roms.skip ? {} : await import('../tools/roland/d50/machine.mjs');
const MASK = 'rom/new/d78312g-022_15179266.ic25';
const mask = has(MASK) ? readFileSync(new URL(MASK, DIR)) : null;
const versions = { skip: roms.skip || (!mask && 'the CPU ROM is missing') };
const Rev = await import('../js/devices/defs/roland-d50-reverb.js');
const RAM_TYPES = 0x7100; // reverb types 17-32 in a D-50's battery memory
const ctx = { deviceId: 0, channel: 0, data: {} };

const FILES = Object.fromEntries((existsSync(new URL('rom/new/', DIR)) ? readdirSync(new URL('rom/new/', DIR)) : []).map((n) => [n, `rom/new/${n}`]));

/** A unit switched on with Exclusive and Prog.C on and Protect off (the panel's settings, set in its work RAM). */
function unit(f) {
  const m = new D50Machine({ rom: readFileSync(new URL(FILES[f] || `rom/${f}.bin`, DIR)), mask });
  m.boot(3000);
  for (const a of [0x5c8, 0x5c9, 0x5ca]) m.work[a] = 1;
  m.work[f.startsWith('d550') ? 0x5d5 : 0x5de] = 0;
  m.run(300);
  return m;
}
const say = (m, out, def) => asList(out).flatMap((b) => m.exchange(Array.from(b), 20 + (def?.gapAfter(b) || 0)));
const temp = (m, def) => def.objects[0].fromSyx(m.exchange(Array.from(def.requests[0].bytes(ctx)), 400).map((x) => Uint8Array.from(x)));
const tidy = (t) => String(t).replace(/\s+/g, ' ').trim();

test('D-550 1.02: every value has the text its display shows', { skip: !has('texts_d550_102.json') && 'texts not read off' }, () => {
  const { params } = d550._test;
  let checked = 0;
  const wrong = [];
  for (const { a, max, v } of json('texts_d550_102.json')) {
    const at = a - 0xc400;
    if (at >= 0x1c0) continue; // system settings
    const p = params.find((x) => x.at === at);
    assert.ok(p, `byte ${at.toString(16)}`);
    assert.equal(p.max, max, p.key);
    v.forEach((shown, i) => {
      const mine = tidy(p.options ? p.options.find(([x]) => x === i)[1] : p.format ? p.format(i) : i);
      const theirs = tidy(shown).replace(/^[TL]\d(?=[ 1+-])/, ''); // T1 00, T1100, L0-50
      const num = /^\D*?([+-]?\d+)$/.exec(theirs);
      const word = theirs.replace(/^(Cors|KF|LFO|ENV|Bend|Wave|BP|Sync|SP|Port|Sep|Hold|Mode|Lf|Hf|HQ|TxCH|epCH)\s*/, '');
      const ok = num && /^[+-]?\d+$/.test(mine) ? Number(num[1]) === Number(mine)
        : at === 0xc7 ? theirs.replace(/^PCM ?0*/, '') === mine.replace(' ', ':')
          : at === 0x14a ? theirs.startsWith(`Str 0${i + 1}`) && mine.startsWith(`${i + 1} `)
            : at === 0x16a || at === 0x19e ? Number(/\d+/.exec(theirs)[0]) === Number(/^\d+/.exec(mine)[0])
              : tidy(word).replace(/^0(\d)$/, '$1') === mine.replace(/ k?Hz$/, '') || tidy(word).replace('-/', '-1/') === mine // its display has no room for the 1 of -1/2
                || tidy(word).toUpperCase() === mine.toUpperCase() || (word === 'B' && /basic/i.test(mine));
      if (!ok) wrong.push(`${p.key} ${i}: "${theirs}" / "${mine}"`);
      checked++;
    });
  }
  assert.deepEqual(wrong.slice(0, 40), []);
  assert.ok(checked > 5000, `${checked}`);
});

test('D-05 1.07: ranges and preset names as its own OS has them', { skip: !has('d05_ranges.json') && 'not unpacked' }, () => {
  const ranges = json('d05_ranges.json');
  for (const p of d05._test.params) assert.deepEqual([p.min, p.max], ranges[p.at].slice(1), p.key);
  assert.deepEqual(D05_PRESET_NAMES, json('d05_presets.json'));
});

for (const [f, def] of [['d50_222', d50], ['d50_106', d50], ['d550_102', d550]]) {
  test(`${f}: every parameter's highest and lowest value is taken by a live edit`, roms, () => {
    const m = unit(f);
    const obj = def.objects[0];
    let want = def._test.init();
    say(m, obj.sendAll.build(want, ctx));
    assert.deepEqual(temp(m, def), want, 'the start patch');
    const old = f === 'd50_106' ? (p) => p.at === 0x1a7 : () => false; // OS 1.06 has no TxPC
    for (const end of ['max', 'min']) {
      for (const p of def._test.params) {
        if (old(p) || p.name === 'Chase Switch') continue;
        writeParam(want, p, p[end]);
        m.exchange(p.send(p[end], ctx, want), 1);
      }
      m.run(100);
      assert.deepEqual(temp(m, def), want, end);
    }
    // a name box
    const before = Uint8Array.from(want);
    obj.nameField[0].set(want, 'New Name 1-0');
    say(m, obj.nameField[0].send(want, ctx, before));
    assert.equal(obj.name(temp(m, def)), 'New Name 1-0');
  });

  test(`${f}: the memory read and sent by the editor, both ways and one way`, roms, async () => {
    const m = unit(f);
    const rack = f.startsWith('d550');
    const press = (c, b) => { m.press(c, b, 60); m.run(200); };
    const hold = (c, b, fn) => { m.keys[c] |= 1 << b; m.run(80); fn(); m.keys[c] &= ~(1 << b); m.run(80); };
    const K = { dtrn: rack ? [3, 2] : [3, 3], enter: rack ? null : [4, 4] };
    const KEYS = 'BNK1 BNK2 BNK3 BNK4 BNK5 BNK6 BNK7 BNK8 NMB1 NMB2 NMB3 NMB4 NMB5 NMB6 NMB7 NMB8 INT CARD >> << > < UP DOWN TUNE MIDI DTRN COPY UNDO CMPR - - EXIT EDIT WRITE ENTR SIFT CASE'.split(' ');
    const at = (k) => { const i = KEYS.indexOf(k); return [i >> 3, i & 7]; };
    const go = (what, oneWay) => {
      if (rack) {
        press(...at('EXIT')); press(...at('DTRN')); if (what === 'load') press(...at('>'));
        if (oneWay) hold(...at('DTRN'), () => m.press(...at('ENTR'), 60)); else press(...at('ENTR'));
        m.run(100); press(...at('ENTR'));
      } else {
        press(3, 4); press(...K.dtrn);
        const fn = [2, what === 'load' ? 2 : 1];
        if (oneWay) hold(...K.dtrn, () => m.press(...fn, 60)); else press(...fn);
        m.run(100); press(...K.enter);
      }
      m.run(400);
    };
    // the unit as the transport of the editor's own transfer code
    const ears = new Set();
    const errors = [];
    let mark = m.out.length;
    const flush = () => { const got = messages(m.out.slice(mark)); mark = m.out.length; for (const x of got) for (const e of ears) e(Uint8Array.from(x)); };
    const g = {
      entry: { id: 'x', model: f }, ctx, client: {}, on: () => () => {}, emit() {}, setBusy() {}, error: (e) => errors.push(e),
      transport: { on: (_e, fn) => { ears.add(fn); return () => ears.delete(fn); }, send: (b) => { m.exchange(Array.from(b), 10); setTimeout(flush, 0); } },
    };
    const start = (what, oneWay) => () => setTimeout(() => { mark = m.out.length; go(what, oneWay); if (oneWay && what === 'dump') m.run(20000); flush(); }, 0);
    const mem = Uint8Array.from({ length: MEMORY_SIZE }, (_, i) => (i < 0x7000 ? (i * 7 + (i >> 8)) & 1 : (i * 5) & 15));
    const back = async (oneWay = false) => { const r = await readMemory(g, { model: f, start: start('dump', oneWay) }); m.run(300); return r; };
    assert.equal(await sendMemory(g, mem, { model: f, start: start('load') }), true, String(errors[0]?.message));
    m.run(600);
    assert.deepEqual(await back(), mem, String(errors[0]?.message));
    assert.deepEqual(await back(true), mem, String(errors[0]?.message));
    const other = mem.map((v, i) => (i < 0x7000 ? v ^ 1 : v ^ 3));
    go('load', true); // the user has put the unit in its one-way load before Send now
    g.ctx = ctx;
    const wait = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...a) => wait(fn, Math.min(ms, 5), ...a); // no DIN cable to wait for here
    try { assert.equal(await sendMemory(g, other, { model: f, oneWay: true }), true); } finally { globalThis.setTimeout = wait; }
    m.run(1500);
    assert.deepEqual(await back(), other);
    for (let k = 0; k < 16; k++) assert.deepEqual(m.ram.slice(RAM_TYPES + k * Rev.TYPE_BYTES, RAM_TYPES + (k + 1) * Rev.TYPE_BYTES), Rev.typeOf(other, k), `reverb type ${17 + k}`);
    assert.deepEqual(errors, []);
  });
}

test('D-550 1.02: Store writes the chosen patch and no other; Edit reads it back', roms, () => {
  const m = unit('d550_102');
  const obj = d550.objects[0];
  const a = d550._test.init(); obj.setName(a, 'First'); writeParam(a, d550._test.pOf('pt', 'Total Volume'), 71);
  const b = d550._test.init(); obj.setName(b, 'Second');
  say(m, obj.slots.store(0, 12, ctx, a), d550); say(m, obj.slots.store(0, 13, ctx, b), d550);
  say(m, obj.slots.recall(0, 12, ctx), d550); assert.deepEqual(temp(m, d550), a);
  say(m, obj.slots.recall(0, 13, ctx), d550); assert.deepEqual(temp(m, d550), b);
  say(m, obj.slots.recall(0, 14, ctx), d550); assert.notEqual(obj.name(temp(m, d550)), 'Second');
});

test('D-550 1.02: chase after each change of key mode, as the editor has it', roms, () => {
  const m = unit('d550_102');
  const { pOf, init } = d550._test;
  for (let mode = 0; mode < 9; mode++) {
    const d = init(); writeParam(d, pOf('pt', 'Key Mode'), 1); writeParam(d, pOf('pt', 'Chase Switch'), 1);
    say(m, d550.objects[0].sendAll.build(d, ctx));
    const km = pOf('pt', 'Key Mode'); writeParam(d, km, mode); km.after(d);
    say(m, [km.send(mode, ctx, d)]);
    assert.equal(readParam(temp(m, d550), pOf('pt', 'Chase Switch')), readParam(d, pOf('pt', 'Chase Switch')), `mode ${mode}`);
  }
});

// ------------------------------------------------------------------ D-05
const APP = fileURLToPath(new URL('d05_app.bin', DIR));
const arm = { skip: !existsSync(APP) ? 're/roland/d50/d05_app.bin is missing' : spawnSync('python', ['-I', '-c', 'import unicorn, capstone']).status !== 0 && 'python with unicorn is missing', timeout: 120000 };
const PATCHES = 0x212, REVERBS = 0x38212, BANK = 0x7000, REV = 16 * 0xbc;
const HALVES = (v) => [v & 15, v >> 4];

/** The D-05's OS as a line of questions and answers (tools/roland/d50/d05_run.py). */
async function d05Unit() {
  const child = spawn('python', ['-I', fileURLToPath(new URL('../tools/roland/d50/d05_run.py', import.meta.url)), APP], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async () => { const r = await lines.next(); if (r.done) throw new Error('d05_run.py ended'); const x = JSON.parse(r.value); if (x.error) throw new Error(x.error); return x; };
  assert.ok((await line()).ready);
  let last = Promise.resolve();
  const ask = (q) => { last = last.then(() => { child.stdin.write(`${JSON.stringify(q)}\n`); return line(); }); return last; };
  const u = {
    ask,
    midi: async (b) => (await ask({ midi: Array.from(b) })).out,
    say: async (out) => { const r = []; for (const b of asList(out)) r.push(...await u.midi(b)); return r; },
    temp: async (c = ctx) => { const r = await u.midi(d05.requests[0].bytes(c)); return r.length ? d05.objects[0].fromSyx(r.map((x) => Uint8Array.from(x))) : null; },
    peek: async (at, n) => Uint8Array.from((await ask({ peek: [at, n] })).bytes),
    poke: (at, bytes) => ask({ poke: [at, Array.from(bytes)] }),
    /** User bank b as a dump has it: 64 patches, then the bytes of 16 reverb types as two halves each. */
    bank: async (b) => Uint8Array.from([...await u.peek(PATCHES + b * BANK, BANK), ...[...await u.peek(REVERBS + b * REV, REV)].flatMap(HALVES)]),
    putBank: async (b, m) => {
      await u.poke(PATCHES + b * BANK, m.slice(0, BANK));
      await u.poke(REVERBS + b * REV, Array.from({ length: REV }, (_, i) => m[BANK + 2 * i] | m[BANK + 2 * i + 1] << 4));
    },
    close: () => { child.stdin.end(); child.kill(); },
  };
  return u;
}
const withD05 = (name, fn) => test(`D-05 1.07: ${name}`, arm, async () => { const u = await d05Unit(); try { await u.ask({ set: [0xf, 1] }); await fn(u); } finally { u.close(); } });
const pattern = (k) => Uint8Array.from({ length: MEMORY_SIZE }, (_, i) => (i < BANK ? (i * 7 + (i >> 8) + k) & 1 : (i * 5 + k) & 15));

withD05('answers on its channel with Exclusive on, never to an identity request or for its memory', async (u) => {
  assert.deepEqual(await u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), []);
  assert.equal((await u.temp()).length, 0x1c0);
  assert.equal(await u.temp({ ...ctx, channel: 3 }), null);
  await u.ask({ set: [2, 3] });
  assert.equal((await u.temp({ ...ctx, channel: 3 })).length, 0x1c0);
  await u.ask({ set: [2, 0] });
  await u.ask({ set: [0xf, 0] }); assert.equal(await u.temp(), null);
  await u.ask({ set: [0xf, 2] }); assert.ok(await u.temp());
  const before = await u.bank(0);
  for (const a of [[2, 0, 0], [3, 0x60, 0]]) {
    const ck = (b) => [...b, (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127];
    assert.deepEqual(await u.midi([0xf0, 0x41, 0, 0x14, 0x11, ...ck([...a, 0, 1, 0]), 0xf7]), []);
    await u.midi([0xf0, 0x41, 0, 0x14, 0x12, ...ck([...a, 5, 5, 5]), 0xf7]);
  }
  assert.deepEqual(await u.bank(0), before);
});

withD05('whole messages with a wrong header: no answer, nothing changed', async (u) => {
  const obj = d05.objects[0], model = d05.sysex.model, want = d05._test.init(); await u.say(obj.sendAll.build(want, ctx));
  const p = d05._test.params.find((x) => x.max >= 50), v = readParam(want, p) === 5 ? 6 : 5, e = Uint8Array.from(want); writeParam(e, p, v); const write = p.send(v, ctx, e);
  for (const [what, m] of wrongHeaders(d05.requests[0].bytes(ctx), model, 9)) assert.deepEqual(await u.midi(m), [], `a request with ${what}`);
  for (const [what, m] of wrongHeaders(write, model, 9)) { await u.midi(m); assert.deepEqual(await u.temp(), want, `a write with ${what}`); }
  await u.midi(write); assert.deepEqual(await u.temp(), e);
});

withD05('the editor\'s bank select reaches all 14 banks', async (u) => {
  const { slots, name } = d05.objects[0];
  const p = d05._test.init();
  for (const [b, i] of [[0, 0], [0, 63], [3, 17], [7, 63]]) {
    d05.objects[0].setName(p, `Bank ${b + 1} No ${i}`);
    await u.poke(PATCHES + b * BANK + i * 0x1c0, p);
    await u.say(slots.recall(b, i, ctx));
    assert.equal(name(await u.temp()), `Bank ${b + 1} No ${i}`);
  }
  for (let b = 8; b < 14; b++) for (let i = 0; i < 64; i += 7) {
    await u.say(slots.recall(b, i, ctx));
    assert.equal(name(await u.temp()), slots.names(b)[i], slots.slotLabel(b, i));
  }
});

withD05('whole patch, name box and the highest and lowest value of every parameter', async (u) => {
  const obj = d05.objects[0];
  const want = d05._test.init();
  await u.say(obj.sendAll.build(want, ctx));
  assert.deepEqual(await u.temp(), want);
  for (const end of ['max', 'min']) {
    for (const p of d05._test.params) { writeParam(want, p, p[end]); await u.midi(p.send(p[end], ctx, want)); }
    assert.deepEqual(await u.temp(), want, end);
  }
  const before = Uint8Array.from(want);
  obj.nameField[0].set(want, 'New Name 1-0');
  await u.say(obj.nameField[0].send(want, ctx, before));
  assert.equal(obj.name(await u.temp()), 'New Name 1-0');
});

withD05('chase after each change of key mode', async (u) => {
  const { pOf, init } = d05._test;
  const got = [], mine = [];
  for (let mode = 0; mode < 9; mode++) {
    const d = init(); writeParam(d, pOf('pt', 'Key Mode'), 1); writeParam(d, pOf('pt', 'Chase Switch'), 1);
    await u.say(d05.objects[0].sendAll.build(d, ctx));
    const km = pOf('pt', 'Key Mode'); writeParam(d, km, mode); km.after?.(d);
    await u.midi(km.send(mode, ctx, d));
    got.push(readParam(await u.temp(), pOf('pt', 'Chase Switch'))); mine.push(readParam(d, pOf('pt', 'Chase Switch')));
  }
  assert.deepEqual(got, mine);
});

withD05('a user bank read and sent by the editor, both ways and one way, the other banks untouched', async (u) => {
  const { slots } = d05.objects[0];
  const errors = [], ears = new Set();
  const hear = (out) => { for (const x of out) for (const e of ears) e(Uint8Array.from(x)); };
  const g = {
    entry: { id: 'x', model: 'D-05' }, ctx, client: {}, on: () => () => {}, emit() {}, setBusy() {}, error: (e) => errors.push(e),
    transport: { on: (_e, fn) => { ears.add(fn); return () => ears.delete(fn); }, send: (b) => { u.midi(b).then(hear); } },
  };
  const pick = (b) => u.say(slots.recall(b, 0, ctx));
  const start = (n) => async () => { hear((await u.ask({ transfer: n })).out); if (n === 2) for (let i = 0; i < 160; i++) hear((await u.ask({ tick: 1 })).out); };
  const all = async () => Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((b) => u.bank(b)));
  for (let b = 0; b < 8; b++) await u.putBank(b, pattern(b));
  const before = await all();
  // read: with the handshake, then one way
  for (const [b, n] of [[2, 1], [7, 2]]) {
    await pick(b);
    assert.deepEqual(await readMemory(g, { model: 'D-05', start: start(n) }), before[b], `User ${b + 1}: ${errors[0]?.message}`);
    await u.ask({ transfer: 0 });
  }
  // send: with the handshake, then one way
  const want = [...before];
  await pick(4);
  want[4] = pattern(100).map((v, i) => (i < BANK ? v ^ 1 : 15 - v));
  assert.equal(await sendMemory(g, want[4], { model: 'D-05', start: start(3) }), true, String(errors[0]?.message));
  await u.ask({ transfer: 0 });
  assert.deepEqual(await all(), want);
  await pick(0);
  want[0] = pattern(41);
  await u.ask({ transfer: 4 });
  const wait = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => wait(fn, Math.min(ms, 5), ...a);
  try { assert.equal(await sendMemory(g, want[0], { model: 'D-05', oneWay: true }), true); } finally { globalThis.setTimeout = wait; }
  await u.ask({ tick: 50 }); // the reverb types are written when nothing more comes
  await u.ask({ transfer: 0 });
  assert.deepEqual(await all(), want);
  // with a preset bank chosen, or Protect on, the unit confirms the packets of a load and writes nothing
  for (const [b, protect] of [[9, 0], [0, 1]]) {
    await u.ask({ set: [1, protect] });
    await pick(b);
    await sendMemory(g, pattern(7), { model: 'D-05', start: start(3) });
    await u.ask({ transfer: 0 });
    assert.deepEqual(await all(), want);
  }
  assert.deepEqual(errors, []);
});

// ------------------------------------------------------------------ all versions, with the CPU's own ROM
const chk = (b) => [...b, (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127];
const setReverb = (m, t) => { m.exchange([0xf0, 0x41, 0, 0x14, 0x12, ...chk([0, 3, 0x1e, t]), 0xf7], 60); m.run(400); };
/** What the reverb chip is sent while fn runs: step -> position word and gain word (F800 step, F801-F804). */
function chipWords(m, fn) {
  const delays = {}, gains = {}, reg = [0, 0, 0, 0, 0];
  const write = m.write;
  m.write = (a, v) => {
    if (a >= 0xf800 && a <= 0xf804) { reg[a - 0xf800] = v; if (a === 0xf804) { delays[reg[0]] = reg[1] | (reg[2] & 63) << 8; gains[reg[0]] = reg[3] | (reg[4] & 63) << 8; } }
    write.call(m, a, v);
  };
  try { fn(); } finally { m.write = write; }
  return [delays, gains];
}
const OWN = [['d50_222', d50, 1], ['d50_106', d50, 1], ['d550_102', d550, 1], ...Object.keys(FILES).filter((n) => /\.ic22$/.test(n) && !/patched|222|1\.06|1\.02/.test(n)).map((n) => [n, n.includes('550') ? d550 : d50, 0])];
for (const [f, def] of OWN) {
  test(`${f}: starts; takes a patch and reads it back; every word of a reverb type reaches its step of the chip`, versions, () => {
    const m = unit(f);
    const want = def._test.init();
    say(m, def.objects[0].sendAll.build(want, ctx));
    assert.deepEqual(temp(m, def), want);
    const x = Uint8Array.from({ length: Rev.TYPE_BYTES }, (_, i) => (i & 1 ? 0x10 | i >> 4 : i * 3 + 1 & 255)); // 94 different words
    m.ram.set(x, RAM_TYPES + 5 * Rev.TYPE_BYTES);
    const word = (i) => x[2 * i] | x[2 * i + 1] << 8;
    const [delays, gains] = chipWords(m, () => setReverb(m, 16 + 5));
    Rev.DELAY_STEPS.forEach((s, i) => assert.equal(delays[s], word(i), `delay step ${s}`));
    Rev.GAIN_STEPS.forEach((s, i) => assert.equal(gains[s], word(39 + i), `gain step ${s}`));
  });
}

test('reverb types: Roland\'s own 96 by name; the laws give their gains back from decay, high decay, early level and diffusion', { skip: !(has('d05_app.bin') && has('names.json')) && 'not unpacked' }, () => {
  const app = readFileSync(new URL('d05_app.bin', DIR));
  const names = json('names.json');
  const seen = new Set();
  let reverbs = 0, delays = 0;
  for (let o = 0; o + Rev.TYPE_BYTES <= app.length; o++) {
    if (app[o + 1] > 0x3f) continue;
    const x = Uint8Array.from(app.subarray(o, o + Rev.TYPE_BYTES));
    const h = Rev.checkNumber(x);
    if (!(h in names) || seen.has(h)) continue;
    seen.add(h);
    assert.equal(Rev.typeName(x), names[h]);
    const y = Uint8Array.from(x);
    for (const s of Rev.GAIN_STEPS) Rev.setGain(y, s, Rev.gain(y, s));
    for (const s of Rev.DELAY_STEPS) Rev.setPosition(y, s, Rev.position(y, s));
    assert.deepEqual(y, x, names[h]);
    const r = Rev.readReverb(x), d = Rev.readDelay(x);
    assert.equal(Rev.growing(x), null, names[h]);
    assert.equal(Rev.reverbLines(x), !!r, names[h]);
    if (r) { reverbs++; Rev.writeReverb(y, r); for (const s of Rev.GAIN_STEPS) assert.ok(Math.abs(Rev.gain(y, s) - Rev.gain(x, s)) <= 4, `${names[h]} ${s}`); }
    if (d) { delays++; Rev.writeDelay(y, d); assert.deepEqual(y, x, names[h]); }
  }
  assert.deepEqual([seen.size, reverbs, delays], [96, 43, 38]);
});
