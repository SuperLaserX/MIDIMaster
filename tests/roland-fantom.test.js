// The Roland Fantom FA-76 editor against the figures of Roland's MIDI Implementation 1.00 (2001), and with a simulator that follows it.
// No update of the unit is known: nothing here ran in an emulator, nothing on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, rq1, dt1, intToAddr } from '../js/core/midi/roland.js';
import def, { _test as T } from '../js/devices/defs/roland-fantom-fa76.js';
import xv from '../js/devices/defs/roland-xv-5050.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const M = [0x00, 0x10];
const at = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label.toLowerCase() === label.toLowerCase()); assert.ok(p, `${section} ${label}`); return p; };
const KINDS = ['system', 'patch', 'performance', 'multitimbre', 'rhythm'];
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
  const g = new GenericContext(host, { id: T.ID, model: 'Fantom FA-76', sysex: '41' }, { ...def, simulate: () => sim });
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  return { g, sim, errors, told, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: (t) => told.push(t) }) };
}

test('the blocks have the addresses and sizes of the document', () => {
  const sizes = (k) => T.BUILT[k].parts.map((p) => [p.address, p.size]);
  assert.deepEqual(sizes('system'), [[at('01 00 00 00'), 0x0f], [at('02 00 00 00'), 0x1e], [at('02 00 02 00'), 0x11], [at('02 00 40 00'), 0x0d]]);
  const P = at('1F 00 00 00'), off = (b, s) => b + at(s);
  assert.deepEqual(sizes('patch'), [['00 00 00 00', 0x4f], ['00 00 02 00', 0x91], ['00 00 04 00', 0x34], ['00 00 06 00', 0x53], ['00 00 10 00', 0x29], ...['20', '22', '24', '26'].map((x) => [`00 00 ${x} 00`, 0x89]), ['00 00 60 00', 0x1c]].map(([a, n]) => [off(P, a), n]));
  const keys = T.BUILT.rhythm.parts.filter((p) => p.fw === 'key');
  assert.deepEqual([keys.length, keys[0].address, keys.at(-1).address, keys[0].size], [88, off(P, '00 10 10 00'), off(P, '00 11 3E 00'), 0xc1]);
  for (const [k, b] of [['performance', at('10 00 00 00')], ['multitimbre', at('19 00 00 00')]]) {
    const first = (fw) => T.BUILT[k].parts.filter((p) => p.fw === fw);
    assert.deepEqual(first('pMfx').map((p) => p.address - b), ['00 00 02 00', '00 00 08 00', '00 00 0A 00'].map(at));
    assert.deepEqual([first('midi').length, first('midi')[15].address - b, first('part').length, first('part')[15].address - b, first('part')[0].size], [16, at('00 00 1F 00'), 16, at('00 00 2F 00'), 0x31]);
    assert.equal(first('zone').length, k === 'performance' ? 16 : 0);
    if (k === 'performance') assert.deepEqual([first('zone')[0], first('perfCtl')[0]].map((p) => [p.address - b, p.size]), [[at('00 00 50 00'), 0x14], [at('00 00 60 00'), 0x33]]);
  }
  assert.deepEqual([T.BUILT.rhythm.parts[0].size, T.BUILT.rhythm.parts.at(-1).size], [0x12, 0x1a]);
  // no block runs into another one
  for (const k of KINDS) { const l = sizes(k).sort((a, b) => a[0] - b[0]); l.forEach(([a, n], i) => assert.ok(i + 1 === l.length || a + n <= l[i + 1][0], `${k} ${a.toString(16)}`)); }
});

test('patches, rhythm sets and effects have the bytes and ranges of the XV-5050', () => {
  for (const k of ['patch', 'rhythm']) {
    const theirs = new Map(obj(k, xv).params.map((p) => [`${p.section} ${p.key}`, p]));
    let n = 0;
    for (const p of obj(k).params) {
      const q = theirs.get(`${p.section} ${p.key}`);
      if (!q) { assert.equal(p.section, 'ctl', p.key); continue; }
      assert.deepEqual([p.offset, p.nibbles, p.min, p.max], [q.offset, q.nibbles, q.min, q.max], p.key);
      n++;
    }
    assert.equal(n, theirs.size, k);
  }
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
      if (/output assign/i.test(p.label) && q.options) assert.ok(!q.options.some(([, s]) => /^(OUTPUT )?[CD]$|INDIV [5-8]/.test(s)), `${key} ${p.label}: ${q.options.map(([, s]) => s)}`);
    }
    assert.ok([...seen].every((n) => n === 1), `${key}: ${[...seen].findIndex((n) => n !== 1)}`);
  }
  const has = (k, re) => obj(k).params.some((p) => !p.hidden && !p.dynamic && re.test(p.label));
  assert.ok(!has('performance', /Voice reserve (1[7-9]|2\d|3[0-2])$|MFX [23] source|Receive MIDI/i));
});

test('connecting reads what plays with whole blocks only; sounds load for patch mode, for parts and as rhythm sets', async () => {
  const { g, sim, errors, api } = await connected();
  assert.deepEqual(errors, []);
  const { patch, rhythm, performance, multitimbre } = Object.fromEntries(KINDS.map((k) => [k, obj(k)]));
  const bank = (k, l) => { const i = T.BANKS[k].findIndex((b) => b.label === l); assert.ok(i >= 0, l); return i; };
  const get = async (o, l, i) => o.name(await o.slots.fetch(api(o.key), bank(o.key, l), i)).trim();
  assert.equal(await get(patch, 'PRESET A', 0), 'Grand XV');
  assert.equal(await get(patch, 'USER', 127), 'Patch 128');
  assert.equal(await get(performance, 'USER', 63), 'Perform 064');
  assert.equal(await get(multitimbre, 'USER', 15), 'Multi 016');
  assert.equal(await get(rhythm, 'USER', 15), 'Drums 016');
  await assert.rejects(patch.fetch(api('patch')), /is a rhythm set now/);
  await assert.rejects(get(patch, T.BANKS.patch.find((b) => b.board).label, 0), /did not load .*Is this board installed/);
  try {
    for (const t of ['p9', 'm3']) {
      T.target.patch = t;
      assert.equal(await get(patch, 'PRESET B', 0), T.BANKS.patch[bank('patch', 'PRESET B')].known[0].trim());
      const part = T.partOffset(t[0] === 'p' ? 'performance' : 'multitimbre', Number(t.slice(1)));
      assert.deepEqual([0, 1, 2].map((i) => sim.mem.get(part.address + 4 + i)), [87, 72, 0]);
      assert.equal(sim.mem.get(T.SETUP), t[0] === 'p' ? 0 : 2);
    }
  } finally { T.target.patch = 'patch'; }
  assert.deepEqual(sim.wrong, []);
  assert.deepEqual(errors, []);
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

test('a store writes the memory alone and is read back; with Exclusive Protect the user is told', async () => {
  for (const protect of [false, true]) {
    const { g, sim, told, errors, api } = await connected();
    sim.protect = protect;
    for (const [k, i] of [['patch', 5], ['performance', 63], ['multitimbre', 2], ['rhythm', 15]]) {
      const o = obj(k), d = o.init();
      o.setName(d, `Stored ${k}`.slice(0, 12));
      const m = o.slots.store(0, i, ctx, d);
      const [from, step] = T.USER[k];
      assert.ok(m.every((x) => addr(x) >= from + i * step && addr(x) < from + (i + 1) * step && x.length <= 128 + 12), k);
      api(k).send(m);
      assert.equal(await o.slots.stored(api(k), 0, i, d), !protect, k);
    }
    assert.equal(told.length, protect ? 4 : 0);
    if (protect) assert.match(told[0], /Nothing was stored.*Exclusive Protect/);
    assert.deepEqual([errors, sim.wrong], [[], []]);
    g.destroy();
  }
});

test('a rhythm set reads without its controller block, whose address the document leaves in doubt', async () => {
  const sim = def.simulate(), handle = sim.handle.bind(sim), doubt = T.PLAY + at('00 11 40 00');
  sim.handle = (d) => (d[1] === 0x41 && d[5] === 0x11 && addrToInt(Array.from(d.slice(6, 10))) === doubt ? [] : handle(d));
  const { g, told, errors, api } = await connected(sim);
  const o = obj('rhythm');
  assert.equal(o.name(await o.slots.fetch(api('rhythm'), 0, 3)).trim(), 'Drums 004');
  assert.ok(told.some((t) => /did not send the controller settings/.test(t)));
  assert.deepEqual(errors, []);
  g.destroy();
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

test('patches and rhythm sets go to an XV-5050 and back byte by byte; performances go over by their parts', () => {
  for (const [k, label] of [['patch', 'Cutoff frequency'], ['rhythm', 'Cutoff frequency']]) {
    const [mine, theirs] = [obj(k), obj(k, xv)], d = mine.init();
    mine.setName(d, 'To the XV');
    writeParam(d, par(mine, k === 'patch' ? 't0' : 'k60', label), 77);
    assert.deepEqual([...mine.fromCommon(mine.toCommon(d), mine.init()).data], [...d], k);
    const there = theirs.fromCommon(mine.toCommon(d), theirs.init()).data;
    assert.deepEqual([...there], [...d.slice(0, theirs.size)], k);
    assert.deepEqual([...mine.fromCommon(theirs.toCommon(there), mine.init()).data], [...d], k);
  }
  for (const k of ['performance', 'multitimbre']) {
    const o = obj(k), d = o.init();
    writeParam(d, par(o, 'p2', 'Part level'), 61);
    assert.deepEqual([...o.fromCommon(o.toCommon(d), o.init()).data], [...d], k);
    const five = obj('performance', xv), there = five.fromCommon(o.toCommon(d), five.init()).data;
    assert.equal(readParam(there, par(five, 'p2', 'Part level')), 61, k);
    const back = o.fromCommon(five.toCommon(there), o.init()).data;
    assert.equal(readParam(back, par(o, 'p2', 'Part level')), 61, k);
  }
});

test('the identity and the messages tell it from the XV family, which has the same model ID', () => {
  const [id] = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
  const [five] = xv.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
  assert.ok(def.identity(Uint8Array.from(id)));
  assert.ok(!def.identity(Uint8Array.from(five)));
  assert.ok(!xv.identity?.(Uint8Array.from(id)));
  const sent = (o) => o.sendAll.build(o.init(), ctx).map((x) => Uint8Array.from(x));
  for (const k of KINDS) assert.equal(def.prefer(sent(obj(k))), 2, k);
  assert.ok(def.prefer(sent(obj('system', xv))) < 2);
  assert.ok(def.prefer(sent(obj('performance', xv))) < 2);
  assert.equal(def.prefer([Uint8Array.from(dt1(M, 0x10, [0, 0, 0, 0], [0]))]), 0);
});
