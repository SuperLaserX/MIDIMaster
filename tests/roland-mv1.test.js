// Roland MV-1 (js/devices/defs/roland-mv1.js): addresses, pages, complete dump, files, connections, in the simulator;
// the last test uses the unit's own dump (re/roland/mv1, not in the repository) and skips without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-mv1.js';
import { parseDt1, addrToInt, intToAddr, dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { nameOf, setName } from '../js/devices/defs/zencore-layout.js';
import { runFullDump } from '../js/devices/generic/fulldump.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k) => def.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, names: {}, data: {} };
const apiOn = (S, lose = (m) => m) => ({ ctx, g: { client: { async request(b, { collect, complete }) { let any = false; for (const x of S.handle(b)) { const m = lose(Uint8Array.from(x)); if (m && collect({ raw: m }, m)) any = true; } if (!any && !complete()) throw new Error('timeout'); } } } });

test('addresses: user memory and the clips of each track, both ways', () => {
  assert.equal(hex(T.slotAddress('tone', 0, 63)), '50 7e 00 00');
  assert.equal(hex(T.slotAddress('tone', 1, 0)), '30 00 00 00');
  assert.equal(hex(T.slotAddress('tone', 8, 0)), '31 6e 00 00', 'VOCAL clip 1');
  assert.equal(hex(T.slotAddress('kit', 1, 0)), '32 10 00 00');
  assert.equal(hex(T.slotAddress('kit', 0, 63)), '53 3d 00 00');
  for (const kind of ['tone', 'kit']) for (let b = 0; b < 9; b++) for (const i of [0, 16]) {
    const a = T.slotAddress(kind, b, i);
    assert.deepEqual(T.owner(a + 300), { kind, base: a, bank: b, i });
  }
  assert.equal(T.owner(addrToInt([0x20, 0, 0, 0])), null);
  assert.equal(T.owner(addrToInt([0x50, 0, 0, 0]) - 1), null);
});

test('pages: Edit on a slot moves the live edits to it; a store names both sounds', async () => {
  const S = def.simulate();
  for (const k of ['tone', 'kit']) {
    const o = obj(k);
    const banks = o.slots.banks;
    assert.equal(banks.length, 8);
    const d = await o.slots.fetch(apiOn(S), 5, 2);
    assert.equal(o.target.value(), '5:2');
    const p = o.params.find((x) => x.key === 'c_level');
    writeParam(d, p, 99);
    const m = o.sendParam(p, 99, d, ctx);
    assert.equal(T.owner(addrToInt(parseDt1(m[0], T.MODEL).addr)).base, T.slotAddress(k, 5, 2));
    m.forEach((x) => S.handle(Uint8Array.from(x)));
    assert.deepEqual(await o.fetch(apiOn(S)), d);
    for (const x of o.slots.store(0, 7, ctx, setName(d, 'Stored'))) S.handle(x);
    assert.equal(await o.slots.fetchName(apiOn(S), 0, 7), 'Stored');
    assert.match(o.slots.storeQuestion(0, 7, { names: { [k]: new Map([['0:7', 'Old']]) } }, d), /"Stored" into User .* 08\? It holds "Old"/);
    const opts = o.target.options(ctx).map((x) => x[0]);
    assert.equal(opts.length, 64 + 7 * 16); assert.equal(new Set(opts).size, opts.length);
    const got = o.receive(Uint8Array.from(o.nameField.send(setName(Uint8Array.from(d), 'Named'), ctx)[0]), d, ctx);
    assert.equal(nameOf(got), 'Named');
  }
});

test('a store is impossible after an incomplete read: the read gives an error, not data', async () => {
  const S = def.simulate();
  const gone = T.slotAddress('kit', 4, 0) + T.Z.kit.blocks[50].addr;
  await assert.rejects(obj('kit').slots.fetch(apiOn(S, (m) => (addrToInt(parseDt1(m, T.MODEL).addr) === gone ? null : m)), 4, 0), /Incomplete reply/);
});

test('connections: SysEx on USB only; sends back only what was proven', () => {
  assert.ok(T.link({ output: 'MV-1' }).can.includes('sysex'));
  assert.ok(T.link({ output: 'MV-1 2' }).can.includes('sysex'));
  assert.ok(!T.link({ input: 'MIDI (interface)', output: 'MIDI (interface)' }).can.includes('sysex'), 'no answers over DIN');
  assert.ok(T.link({ input: 'MV-1', output: 'MIDI (interface)' }).can.includes('sysex'), 'asked on DIN, answered on USB');
  assert.ok(!T.link({ input: 'MIDI (interface)', output: 'MV-1' }).can.includes('sysex'));
  const m = (...a) => dt1(T.MODEL, 0x10, a, [0]);
  for (const a of [[0x30, 0, 0, 0], [0x32, 0x10, 0, 0], [0x50, 0, 0, 0], [0x70, 0, 0x0f, 0]]) assert.equal(T.skipOnSend(m(...a)), null);
  for (const a of [[0, 0, 0, 0], [0x10, 0, 0, 0], [0x20, 2, 0, 0], [0x40, 0, 0, 0], [0x70, 0, 0x10, 0]]) assert.match(T.skipOnSend(m(...a)), /cannot put them back/);
});

test('complete dump: each area counted by its bytes; a lost message is read again before saving', async () => {
  const S = def.simulate();
  const steps = def.requests.filter((r) => ['User tone 01', 'User drum kit 02', 'Clip tone KICK 03'].includes(r.label));
  assert.equal(steps.length, 3);
  assert.equal(def.requests.length, 3 + 128 + 4 * 136);
  let n = 0;
  const on = [];
  const transport = { on: (_, f) => { on.push(f); return () => on.splice(on.indexOf(f), 1); } };
  const client = { send: async (b) => { for (const m of S.handle(b)) if (++n !== 40) for (const f of [...on]) f(Uint8Array.from(m)); }, ...apiOn(S).g.client };
  const r = await runFullDump({ transport, client, ctx }, steps.map((s) => ({ ...s, timeout: 60, quiet: 20 })));
  assert.deepEqual(r.results.map((x) => x.count), [33, 183, 33]);
  await def.afterFullDump({ ctx, client, results: r.results });
  assert.deepEqual(r.results.map((x) => x.count), [33, 184, 33]);
  const items = def.libraryItems(r.results.flatMap((x) => x.messages));
  assert.deepEqual(items.map((i) => [i.object, i.label]), [['tone', 'User tone 01'], ['kit', 'User drum kit 02'], ['tone', 'Tone of KICK clip 03']]);
  assert.equal(items[2].name, 'KICK tone 03');
  assert.equal(def.libraryItems(items[0].msgs.slice(1))[0].object, null, 'a sound with bytes missing is not offered as one');
});

test('the demo kit has the drums it names', () => {
  const o = obj('kit');
  const S = def.simulate();
  const d = o.fromSyx(def.requests.find((r) => r.label === 'Clip drum kit KIT 01').bytes(ctx).flatMap((b) => S.handle(b)));
  assert.deepEqual(o.kit.maps(d)[0].kit.notes.map((n) => n.note), [36, 38, 39, 42, 46]);
  assert.ok(o.kit.maps(d)[0].kit.notes.every((n) => /909/.test(n.label)));
  assert.equal(readParam(d, o.kit.param('kit', 'level', 36)), 127);
});

const DIR = new URL('../re/roland/mv1/live/backup_2026-12-22/', import.meta.url);
// every value the page shows lies in its range or list
function allShown(o, d) {
  let n = 0;
  for (const p of o.params) {
    const q = { ...p, ...(p.dynamic ? p.dynamic(d) : {}) };
    if (q.hidden) continue;
    const v = readParam(d, q); const r = paramRange(q);
    assert.ok(q.options ? q.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
    n++;
  }
  return n;
}
test('project effects and sections: read whole, and every change goes to its own address', async () => {
  {
    const [k, o] = ['setup', obj('setup')];
    assert.deepEqual(o.params.filter((p) => p.readOnly && !p.key.endsWith('_title')).map((p) => p.key), [], k);
    const S = def.simulate();
    const d = await o.fetch(apiOn(S));
    assert.deepEqual(d, o.init());
    assert.equal(S.state.writes, 0);
    assert.ok(allShown(o, d) > 100);
    const change = (key, v) => { const p = o.params.find((x) => x.key === key); writeParam(d, p, v); const m = o.sendParam(p, v, d, { deviceId: 0x10 }); m.forEach((x) => S.handle(x)); return Array.from(parseDt1(m[0], T.MODEL).addr); };
    assert.deepEqual(change('s1_length', 4), [0x70, 0, 0, 0x10]);
    assert.deepEqual(change('s16_t8', 3), [0x70, 0, 0x0f, 0x19]);
    assert.deepEqual(change('tempo', 12345), [0x10, 0, 0, 0x10]);
    assert.deepEqual(change('mfx2_type', 12), [0x10, 0, 0x1a, 0]);
    assert.deepEqual(await o.fetch(apiOn(S)), d);
  }
});

test('the unit\'s own dump: every area complete by the dump\'s own count, named and split', { skip: !fs.existsSync(DIR) }, () => {
  const all = ['system', 'project', 'sections', 'clips', 'clips2', 'tones', 'kits', 'loops', 'usertones', 'userkits'].flatMap((f) => {
    const b = fs.readFileSync(new URL(`${f}.syx`, DIR)); const out = [];
    for (let i = 0; i < b.length;) { const e = b.indexOf(0xf7, i); out.push(Uint8Array.from(b.subarray(i, e + 1))); i = e + 1; }
    return out;
  });
  assert.ok(all.every(def.recognise));
  const by = new Map(T.AREAS.map((s) => [s, []]));
  const sorted = [...T.AREAS].sort((a, b) => a.base - b.base);
  for (const m of all) { const a = addrToInt(parseDt1(m, T.MODEL).addr); let s = null; for (const x of sorted) { if (x.base > a) break; s = x; } assert.ok(a < s.base + s.span); by.get(s).push(m); }
  for (const [s, list] of by) assert.equal(T.covered(s, list), s.total, s.label);
  const items = def.libraryItems(all);
  assert.equal(items.filter((i) => i.object === 'tone').length, 200);
  assert.equal(items.filter((i) => i.object === 'kit').length, 200);
  assert.equal(items.find((i) => i.label === 'Drum kit of KIT clip 01').name, 'Trance Kit');
  assert.equal(items.length, 3 + 400 + 136 + 136);
});

test('the unit\'s own project: effects and sections as it holds them', { skip: !fs.existsSync(DIR) }, () => {
  const read = (f) => { const b = fs.readFileSync(new URL(f, DIR)); const out = []; for (let i = 0; i < b.length;) { const e = b.indexOf(0xf7, i); out.push(Uint8Array.from(b.subarray(i, e + 1))); i = e + 1; } return out; };
  {
    const [k, o, bytes] = ['project', obj('setup'), 3 * 144 + 84 + 83 + 15 + 24 + 416 + 193];
    let d = new Uint8Array(o.size).fill(0xff);
    for (const m of [...read('project.syx'), ...read('sections.syx')]) d = o.receive(m, d) || d;
    assert.equal(o.size, bytes);
    assert.ok(!d.includes(0xff), `${k}: every byte arrived`);
    allShown(o, d);
    const text = (key) => { const p = o.params.find((x) => x.key === key); const q = { ...p, ...(p.dynamic ? p.dynamic(d) : {}) }; return q.options ? q.options.find((x) => x[0] === readParam(d, q))[1] : formatParam(q, readParam(d, q)); };
    assert.deepEqual([text('s4_title'), text('s4_t1')], ['SECT 4', 'Clip 04']);
    assert.match(text('tempo'), / BPM$/);
    assert.deepEqual(['mfx1_type', 'cho_type', 'rev_type', 'mcomp_split_low', 'mcomp_low_threshold', 'meq_mid_1_frequency'].map(text), ['88 Multi Mode Filter', '04 Delay', '05 SRV-2000', '160 Hz', '-24 dB', '100 Hz']);
  }
});
