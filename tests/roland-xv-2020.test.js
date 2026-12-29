// The Roland XV-2020 editor against the figures of its Owner's Manual (pages 137-169), and with a simulator that follows them.
// From the manual alone: nothing here ran in an emulator, nothing on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, rq1, dt1, intToAddr } from '../js/core/midi/roland.js';
import def, { _test as T } from '../js/devices/defs/roland-xv-2020.js';
import fa from '../js/devices/defs/roland-fantom-fa76.js';
import xv from '../js/devices/defs/roland-xv-5050.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const M = [0x00, 0x10];
const at = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label.toLowerCase() === label.toLowerCase()); assert.ok(p, `${section} ${label}`); return p; };
const KINDS = ['system', 'patch', 'performance', 'rhythm'];
const addr = (m) => addrToInt(parseDt1(Uint8Array.from(m), M).addr);
const split = (bytes) => { const out = []; for (let i = 0, s = 0; i < bytes.length; i++) { if (bytes[i] === 0xf0) s = i; if (bytes[i] === 0xf7) out.push(Uint8Array.from(bytes.slice(s, i + 1))); } return out; };

async function connected(sim = def.simulate()) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [], told = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: T.ID, model: 'XV-2020', sysex: '41' }, { ...def, simulate: () => sim });
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  return { g, sim, errors, told, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: (t) => told.push(t) }) };
}

test('the blocks have the addresses and sizes of the manual', () => {
  const sizes = (k) => T.BUILT[k].parts.map((p) => [p.address, p.size]);
  const rel = (base, l) => l.map(([a, n]) => [at(base) + at(a), n]);
  assert.deepEqual(sizes('system'), [[at('01 00 00 00'), 0x0f], [at('02 00 00 00'), 0x21]]);
  assert.deepEqual(sizes('patch'), rel('1F 00 00 00', [['00 00 00 00', 0x4f], ['00 00 02 00', 0x91], ['00 00 04 00', 0x34], ['00 00 06 00', 0x53], ['00 00 10 00', 0x29], ...['20', '22', '24', '26'].map((x) => [`00 00 ${x} 00`, 0x89])]));
  assert.deepEqual(sizes('rhythm').slice(0, 5), rel('1F 10 00 00', [['00 00 00 00', 0x12], ['00 00 02 00', 0x91], ['00 00 04 00', 0x34], ['00 00 06 00', 0x53], ['00 00 10 00', 0xc1]]));
  assert.deepEqual([sizes('rhythm').length, sizes('rhythm').at(-1)], [4 + 88, [at('1F 11 3E 00'), 0xc1]]);
  const hex = (n) => n.toString(16).padStart(2, '0');
  assert.deepEqual(sizes('performance'), rel('10 00 00 00', [['00 00 00 00', 0x35], ['00 00 02 00', 0x91], ['00 00 04 00', 0x34], ['00 00 06 00', 0x53],
    ...Array.from({ length: 16 }, (_, n) => [`00 00 ${hex(0x20 + n)} 00`, 0x31]), ...Array.from({ length: 16 }, (_, n) => [`00 00 ${hex(0x10 + n)} 00`, 0x0c])]));
  assert.deepEqual(T.USER, { patch: [at('30 00 00 00'), at('00 01 00 00'), 128], performance: [at('20 00 00 00'), at('00 01 00 00'), 64], rhythm: [at('40 00 00 00'), at('00 10 00 00'), 4] });
});

test('the sounds have the bytes of the XV-5050, with the 40 effects of this unit', () => {
  for (const k of ['patch', 'rhythm']) {
    const theirs = new Map(obj(k, xv).params.map((p) => [`${p.section} ${p.key}`, p]));
    assert.equal(theirs.size, obj(k).params.length);
    for (const p of obj(k).params) {
      const q = theirs.get(`${p.section} ${p.key}`);
      assert.deepEqual([p.offset, p.nibbles, p.min], [q.offset, q.nibbles, q.min], p.key);
      assert.equal(p.max, { mfx: 40, chorus: 1, reverb: 1 }[p.fx] ?? q.max, p.key);
      if (p.fx) assert.deepEqual(p.options, q.options.slice(0, p.max + 1));
    }
  }
  const mode = obj('system').params.find((p) => p.label === 'Sound mode');
  assert.deepEqual(mode.options, [[1, 'PATCH'], [2, 'PERFORM'], [3, 'GM1'], [4, 'GM2'], [5, 'GS']]);
});

test('every byte has one parameter, in range and in its list, and nothing the unit ignores is offered', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), seen = new Uint8Array(o.size), c = { ...ctx, data: { [key]: d } };
    for (const p of o.params) {
      for (let i = 0; i < (p.nibbles || 1) + (p.bank ? 1 : 0); i++) seen[p.offset + i]++;
      const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
      assert.ok(p.label && !/undefined|\bnull\b/.test(p.label), `${key} ${p.section} ${p.label}`);
      if (q.hidden) continue;
      const v = p.get ? p.get(d) : readParam(d, p);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v} in its list`);
      else assert.ok(v >= q.min && v <= q.max, `${key} ${p.section} ${p.label} ${v}`);
      if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.label} ${x}`);
      if (/output assign/i.test(p.label) && q.options) assert.ok(!q.options.some(([, s]) => /^(OUTPUT )?[BCD]$|INDIV [3-8]/.test(s)), `${key} ${p.label}: ${q.options.map(([, s]) => s)}`);
    }
    assert.ok([...seen].every((n) => n === 1), `${key}: ${[...seen].findIndex((n) => n !== 1)}`);
  }
  const has = (k, re) => obj(k).params.some((p) => !p.hidden && !p.dynamic && re.test(p.label));
  assert.ok(!has('performance', /Voice reserve (1[7-9]|2\d|3[0-2])$|MFX [23] source|Receive MIDI/i));
});

test('connecting reads what plays; sounds load for patch mode, for parts and as rhythm sets', async () => {
  const { g, sim, errors, api } = await connected();
  assert.deepEqual(errors, []);
  const bank = (k, l) => { const i = T.BANKS[k].findIndex((b) => b.label === l); assert.ok(i >= 0, l); return i; };
  const get = async (k, l, i) => obj(k).name(await obj(k).slots.fetch(api(k), bank(k, l), i)).trim();
  assert.equal(await get('patch', 'PRESET A', 0), 'Grand XV');
  assert.equal(sim.mem.get(T.SETUP), 1);
  assert.equal(await get('patch', 'PRESET D', 127), 'Blue Notes');
  assert.equal(await get('patch', 'USER', 127), 'Patch 128');
  assert.equal(await get('performance', 'USER', 63), 'Perform 064');
  assert.equal(sim.mem.get(T.SETUP), 2);
  assert.equal(await get('performance', 'PRESET B', 31), 'Seq:GM2Temp');
  assert.equal(await get('rhythm', 'USER', 3), 'Drums 004');
  assert.equal(await get('rhythm', 'PRESET B', 3), 'OrchestraKit');
  await assert.rejects(get('patch', T.BANKS.patch.find((b) => b.board).label, 0), /did not load .*Is this board installed/);
  try {
    T.target.patch = 'p9';
    assert.equal(await get('patch', 'PRESET B', 0), 'Rezodrive');
    const part = T.partOffset('performance', 9);
    assert.deepEqual([0, 1, 2].map((i) => sim.mem.get(part.address + 4 + i)), [87, 65, 0]);
  } finally { T.target.patch = 'patch'; }
  assert.deepEqual([sim.wrong, errors], [[], []]);
  assert.ok(obj('patch').target.options().every(([v]) => !/^m/.test(v)));
  g.destroy();
});

test('the full dump and the requests ask for whole blocks of the map', () => {
  const sim = def.simulate();
  for (const s of [...def.fullDump, ...def.requests]) {
    const bytes = (typeof s === 'string' ? def.requests.find((r) => r.label === s) : s).bytes(ctx);
    for (const m of split(bytes)) assert.ok(sim.handle(m).length, 'an answer');
  }
  assert.deepEqual(sim.wrong, []);
  assert.equal(sim.handle(Uint8Array.from(rq1(M, 0x10, intToAddr(T.PLAY), 12))).length, 0); // a part of a block has none
  assert.deepEqual(sim.wrong, ['1f 00 00 00 12']);
});

test('a store writes the memory alone and is read back', async () => {
  for (const protect of [false, true]) {
    const { g, sim, told, errors, api } = await connected();
    sim.protect = protect; // a unit that does not take it
    for (const [k, i] of [['patch', 5], ['performance', 63], ['rhythm', 3]]) {
      const o = obj(k), d = o.init();
      o.setName(d, `Stored ${k}`.slice(0, 12));
      const m = o.slots.store(0, i, ctx, d);
      const [from, step] = T.USER[k];
      assert.ok(m.every((x) => addr(x) >= from + i * step && addr(x) < from + (i + 1) * step && x.length <= 128 + 12), k);
      api(k).send(m);
      assert.equal(await o.slots.stored(api(k), 0, i, d), !protect, k);
    }
    assert.equal(told.length, protect ? 3 : 0);
    if (protect) assert.match(told[0], /^Nothing was stored: the XV-2020 did not take it\.$/);
    assert.deepEqual([errors, sim.wrong], [[], []]);
    g.destroy();
  }
});

test('files: every object goes to a file and back, and a file splits into its memories', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init();
    o.setName?.(d, 'A name');
    const msgs = split(o.toSyx(d, ctx));
    assert.deepEqual([...o.fromSyx(msgs)], [...d], key);
    const items = def.libraryItems(msgs);
    assert.deepEqual(items.map((x) => x.object), [key]);
    if (!o.slots) continue;
    assert.equal(items[0].name.trim(), 'A name', key);
    const stored = def.libraryItems(o.slots.store(0, 3, ctx, d).map((x) => Uint8Array.from(x)));
    assert.equal(stored.length, 1, key);
    assert.match(stored[0].label, /^User .* 004$/, key);
  }
});

test('sounds go to an XV-5050 and back; an effect only the XV-5050 has goes off and is reported', () => {
  for (const k of ['patch', 'rhythm']) {
    const [mine, theirs] = [obj(k), obj(k, xv)], d = mine.init();
    mine.setName(d, 'To the XV');
    writeParam(d, par(mine, k === 'patch' ? 't0' : 'k60', 'Cutoff frequency'), 77);
    assert.deepEqual([...mine.fromCommon(mine.toCommon(d), mine.init()).data], [...d], k);
    const there = theirs.fromCommon(mine.toCommon(d), theirs.init()).data;
    assert.deepEqual([...there], [...d], k);
    const type = theirs.params.find((p) => p.fx === 'mfx');
    writeParam(there, type, 60);
    const back = mine.fromCommon(theirs.toCommon(there), mine.init());
    assert.equal(readParam(back.data, type), 0, k);
    assert.ok(back.report.approximated.some((x) => /is not on the XV-2020: off/.test(x)), k);
  }
  const o = obj('performance'), d = o.init(), l = par(o, 'p2', 'Part level');
  writeParam(d, l, 61);
  assert.deepEqual([...o.fromCommon(o.toCommon(d), o.init()).data], [...d]);
  for (const unit of [xv, fa]) {
    const other = obj('performance', unit), there = other.fromCommon(o.toCommon(d), other.init()).data;
    assert.equal(readParam(there, par(other, 'p2', 'Part level')), 61);
    assert.equal(readParam(o.fromCommon(other.toCommon(there), o.init()).data, l), 61);
  }
});

test('a sound of another maker gets waves and effects this unit has', () => {
  const o = obj('patch'), c = o.toCommon(o.init());
  delete c.extra;
  c.effects = { ...c.effects, delay: { type: 'mono', level: 0.5, time: 0.5, feedback: 0.3 }, reverb: { type: 'HALL1', level: 0.5, time: 0.5 }, modulation: { type: 'tremolo', level: 0.5 } };
  const { data, report } = o.fromCommon(c, o.init());
  for (const p of o.params) if (p.fx) assert.ok(readParam(data, p) <= p.max, p.label);
  assert.ok(![...report.approximated, ...report.dropped].some((x) => /SR-JV80/.test(x)));
});

test('the identity and the messages tell it from its relatives, which have the same model ID', () => {
  const ask = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
  const reply = (d) => Uint8Array.from(d.simulate().handle(ask)[0]);
  assert.deepEqual([...reply(def)], [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x10, 1, 0, 3, 0, 0, 0, 0, 0xf7]);
  assert.ok(def.identity(reply(def)) && !fa.identity(reply(def)) && !xv.identity?.(reply(def)));
  assert.ok(!def.identity(reply(fa)) && !def.identity(reply(xv)));
  const sent = (o) => o.sendAll.build(o.init(), ctx).map((x) => Uint8Array.from(x));
  for (const k of ['system', 'performance']) assert.equal(def.prefer(sent(obj(k))), 2, k);
  assert.ok(fa.prefer(sent(obj('system'))) === 0);
  assert.ok(def.prefer(sent(obj('system', fa))) === 0 && def.prefer(sent(obj('patch', fa))) === 0);
  assert.ok(def.prefer(sent(obj('system', xv))) < 2);
  assert.equal(def.prefer([Uint8Array.from(dt1(M, 0x10, [0, 0, 0, 0], [0]))]), 0);
});
