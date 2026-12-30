// The XP-30 and XP-60 / XP-80 editors (made from Roland's manuals) with their simulators: banks, built-in boards, keyboard and
// arpeggio settings, files, translators. The tables come from the units' address maps (docs/devices/roland-xp30.md, roland-xp60.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import xp30, { _test as T30 } from '../js/devices/defs/roland-xp30.js';
import xp60, { _test as T60 } from '../js/devices/defs/roland-xp60.js';
import jv2080, { _test as T2080 } from '../js/devices/defs/roland-jv2080.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const UNITS = [
  { id: 'roland-xp30', model: 'XP-30', def: xp30, T: T30, sizes: { system: 102 + 17 * 12, patch: 74 + 4 * 129, performance: 66 + 16 * 25, rhythm: 12 + 64 * 58 }, boards: [9, 2, 11, 5, 0] },
  { id: 'roland-xp60', model: 'XP-60 / XP-80', def: xp60, T: T60, sizes: { system: 96 + 17 * 12, patch: 73 + 4 * 129, performance: 66 + 16 * 25, rhythm: 12 + 64 * 58 }, boards: [9, 5, 0, 0] },
];
const obj = (def, k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const built = (T) => ({ system: T.sysBuilt, patch: T.patchBuilt, performance: T.perfBuilt, rhythm: T.rhythmBuilt });
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

async function context(u) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: u.id, model: u.model, sysex: '41' }, u.def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  return { g, errors, host };
}

for (const u of UNITS) {
  test(`${u.id}: connects, loads its banks and finds its boards`, async () => {
    const { objectApi } = await import('../js/devices/generic/objects.js');
    const { g, errors, host } = await context(u);
    const done = new Promise((r) => g.on('standard-loaded', r));
    await g.connect();
    await done;
    assert.deepEqual(errors, []);
    assert.deepEqual([...g.loadedKeys], ['system', 'patch', 'performance']);
    const patch = obj(u.def, 'patch'), api = objectApi(g, patch);
    const at = (l) => u.T.PATCH_BANKS.findIndex((b) => b.label === l);
    const letters = 'ABCDE'.slice(0, u.boards.length).split('');
    assert.deepEqual(u.T.PATCH_BANKS.map((b) => `${b.label} ${b.msb}/${b.lsb}`), ['USER 80/0', 'PR-A 81/0', 'PR-B 81/1', 'PR-C 81/2', 'GM 81/3', ...(u.id === 'roland-xp30' ? ['PR-E 81/4'] : []),
      ...letters.flatMap((l, i) => [`XP-${l} 1-128 84/${i * 2}`, `XP-${l} 129-256 84/${i * 2 + 1}`])]);
    api.quiet = true;
    await u.def.connectTasks[0].run(api);
    assert.deepEqual(host.device.value.jvBoards, u.boards);
    const gm = patch.slots.names(at('GM'), ctx);
    assert.equal(gm.length, 128);
    assert.equal(patch.name(await patch.slots.fetch(api, at('GM'), 5)).trim(), gm[5].trim());
    const perf = obj(u.def, 'performance');
    assert.equal(perf.name(await perf.slots.fetch(objectApi(g, perf), 1, 1)).trim(), 'Analectro');
    const rhythm = obj(u.def, 'rhythm');
    const names = (b) => rhythm.slots.names(b, ctx);
    assert.deepEqual(names(1).concat(names(4)), ['PopDrumSet 1', 'PopDrumSet 2', 'GM Drum Set', 'BrushDrumSet']);
    assert.equal(rhythm.name(await rhythm.slots.fetch(objectApi(g, rhythm), 4, 1)).trim(), 'BrushDrumSet');
    g.destroy();
  });

  test(`${u.id}: every byte has a parameter in range, no text of another unit`, () => {
    for (const [key, b] of Object.entries(built(u.T))) {
      assert.equal(b.size, u.sizes[key], key);
      const seen = new Uint8Array(b.size), d = obj(u.def, key).init();
      for (const p of b.params) {
        for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
        const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
        if (q.hidden) continue;
        const v = readParam(d, p);
        assert.ok(v >= q.min && v <= q.max, `${p.section} ${q.label} ${v}`);
        if (q.options) assert.ok(q.options.some(([x]) => x === v), `${p.section} ${q.label} ${v} in its list`);
        assert.ok(!/JV-|CARD|undefined/.test(JSON.stringify([q.label, q.help, q.options, p.group])), `${q.label}: a text of another unit`);
      }
      assert.ok(seen.every((n) => n === 1), key);
    }
    const sys = (l) => par(u.T.sysBuilt, 'common', l);
    for (const l of ['Arpeggio style', 'Arpeggio motif', 'Arpeggio beat pattern']) assert.equal(sys(l).options.length, sys(l).max + 1, l);
    assert.equal(sys('Arpeggio beat pattern').offset, 0x5a);
  });

  test(`${u.id}: files and translators`, async () => {
    for (const [key, b] of Object.entries(built(u.T))) {
      const o = obj(u.def, key), d = o.init();
      for (const p of b.params) if (p.group !== 'Name' && !/^EFX param/.test(p.label)) writeParam(d, p, p.max);
      const msgs = o.sendAll.build(d, ctx).map((m) => Uint8Array.from(m));
      assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
      assert.deepEqual(u.def.libraryItems(msgs).map((x) => x.object), [key]);
      if (o.toCommon) { const i = o.init(); assert.deepEqual(Array.from(o.fromCommon(o.toCommon(i), o.init()).data), Array.from(i), key); }
    }
    // to a JV-2080 and back: every tone byte stays
    const mine = obj(u.def, 'patch'), theirs = obj(jv2080, 'patch'), d = mine.init();
    mine.setName(d, 'Test Lead');
    writeParam(d, par(u.T.patchBuilt, 't3', 'Cutoff frequency'), 90);
    const there = theirs.fromCommon(mine.toCommon(d), theirs.init()).data;
    assert.equal(readParam(there, par(T2080.patchBuilt, 't3', 'Cutoff frequency')), 90);
    assert.deepEqual(Array.from(mine.fromCommon(theirs.toCommon(there), mine.init()).data), Array.from(d));
  });
}

test('XP-30: identity, built-in banks and settings that it ignores', () => {
  const reply = xp30.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0];
  assert.deepEqual(Array.from(reply), [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x6a, 0, 4, 0, 0, 1, 0, 0, 0xf7]);
  const s = obj(xp30, 'patch').slots, at = (l) => T30.PATCH_BANKS.findIndex((b) => b.label === l);
  const label = (l) => s.banks(ctx)[at(l)][1];
  assert.match(label('XP-A 1-128'), /Session/); assert.match(label('XP-B 1-128'), /Orchestral/); assert.match(label('XP-C 1-128'), /Techno Collection/);
  assert.equal(s.names(at('XP-C 1-128'), ctx).length + s.names(at('XP-C 129-256'), ctx).length, 256);
  assert.match(par(T30.sysBuilt, 'common', 'Pedal 2 assign').help, /does not use it/);
  assert.equal(par(T30.sysBuilt, 'common', 'Pedal 1 assign').help, undefined);
  assert.ok(par(T30.sysBuilt, 'common', 'Pedal 1 assign').options.some(([, x]) => x === 'START/STOP (no such function)'));
  // waves of a built-in bank need no board
  const p = obj(xp30, 'patch'), d = p.init();
  writeParam(d, par(T30.patchBuilt, 't0', 'Wave group type'), 2);
  writeParam(d, par(T30.patchBuilt, 't0', 'Wave group ID'), 11);
  const c = p.toCommon(d); delete c.extra;
  assert.ok(!p.fromCommon(c, p.init()).report.approximated.some((x) => /must be installed/.test(x)));
});

test('XP-60 / XP-80: no identity, no Category, its own output texts', () => {
  assert.equal(xp60.identity, false);
  assert.deepEqual(xp60.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), []);
  assert.equal(obj(xp60, 'patch').category, undefined);
  assert.equal(par(T60.patchBuilt, 'common', 'Category'), undefined);
  assert.deepEqual(par(T60.patchBuilt, 't0', 'Output assign').options.map(([, x]) => x), ['MIX', 'EFX', 'DIR', 'OUTPUT-2 (no such output)']);
  assert.equal(par(T60.sysBuilt, 'common', 'System tempo'), undefined);
});

test('imports go to the unit the data fits', async () => {
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const { splitSysex } = await import('../js/core/midi/describe.js');
  const dump = (x, key) => { const o = obj(x, key); return splitSysex(Uint8Array.from(o.toSyx(o.init(ctx), ctx))); };
  const device = async (msgs, opts) => [...new Set((await importSysex(msgs, opts)).patches.map((p) => p.device.id))].join();
  assert.equal(await device(dump(xp60, 'patch')), 'roland-xp60');
  assert.equal(await device(dump(xp30, 'performance'), { device: 'roland-xp30' }), 'roland-xp30');
});

test('Delay mode has the eight values of Roland\'s address maps on the JV-2080 too', () => {
  assert.deepEqual(par(T2080.patchBuilt, 't0', 'Delay mode').options, ['NORMAL', 'HOLD', 'PLAYMATE', 'CLOCK-SYNC', 'TAP-SYNC', 'KEY-OFF-N', 'KEY-OFF-D', 'TEMPO-SYNC'].map((x, i) => [i, x]));
});

test('sounds, performances and rhythm sets load both ways between the XP-30 and the JV-1010, byte by byte', async () => {
  const { default: jv1010 } = await import('../js/devices/defs/roland-jv1010.js');
  let seed = 5;
  const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
  for (const [from, to] of [[xp30, jv1010], [jv1010, xp30]]) for (const k of ['patch', 'performance', 'rhythm']) for (let n = 0; n < 4; n++) {
    const [a, b] = [obj(from, k), obj(to, k)], d = a.init();
    assert.deepEqual(a.params.map((p) => [p.offset, p.min, p.max]), b.params.map((p) => [p.offset, p.min, p.max]), k);
    for (const p of a.params) if (p.group !== 'Name') writeParam(d, { ...p, options: undefined }, p.min + rnd(p.max - p.min + 1));
    const msgs = []; let s = 0;
    a.toSyx(d, ctx).forEach((x, i, all) => { if (x === 0xf0) s = i; if (x === 0xf7) msgs.push(Uint8Array.from(all.slice(s, i + 1))); });
    assert.deepEqual([...b.fromSyx(msgs)], [...d], `${k} as a file`);
    assert.deepEqual([...b.fromCommon(a.toCommon(d), b.init()).data], [...d], `${k} through the library`);
  }
});
