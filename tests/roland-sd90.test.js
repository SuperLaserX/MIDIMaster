// The Roland SD-90 editor (roland-sd-common.js) with its simulator: connecting, banks, effects, audio, files, translators.
// What the unit's own OS does with the messages: tests/roland-sd90-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { fxFirst, FX } from '../js/devices/defs/roland-xv-map.js';
import { AFX_TYPES, MIXER_TYPES } from '../js/devices/defs/roland-sd-fw.js';
import def, { _test as T } from '../js/devices/defs/roland-sd90.js';
import xv from '../js/devices/defs/roland-xv-5050.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const par = (o, section, label) => { const p = o.params.find((x) => x.section === section && x.label.toLowerCase() === label.toLowerCase()); assert.ok(p, `${section} ${label}`); return p; };
const KINDS = def.objects.map((o) => o.key);
const bytes = (list) => list.map((x) => Uint8Array.from(x));

async function connected() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-sd90', model: 'SD-90', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
}

test('connecting reads the performance and part 1; sounds load onto the part chosen; another mode gives way to Native', async () => {
  const { g, errors, api } = await connected();
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['performance', 'patch']);
  const [patch, rhythm] = [obj('patch'), obj('rhythm')];
  const at = (k, l) => T.BANKS[k].findIndex((b) => b.label === l);
  assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', 'CONTEMPORARY'), 0)).trim(), 'Ac.Piano');
  assert.equal(patch.name(await patch.slots.fetch(api('patch'), at('patch', 'CONTEMPORARY variation 1'), 0)).trim(), 'Ac.Piano w');
  const send = (o, p, v) => { const a = api(o.key); writeParam(a.ctx.data[o.key], p, v); a.send(p.send(v, a.ctx, a.ctx.data[o.key])); };
  send(patch, par(patch, 't0', 'Cutoff frequency'), 33);
  assert.equal(readParam(await patch.fetch(api('patch')), par(patch, 't0', 'Cutoff frequency')), 33);
  T.target.patch = 9;
  try { await assert.rejects(patch.fetch(api('patch')), /Part 10 holds a rhythm set/); } finally { T.target.patch = 0; }
  assert.equal(rhythm.name(await rhythm.slots.fetch(api('rhythm'), at('rhythm', 'SOLO'), T.BANKS.rhythm[at('rhythm', 'SOLO')].there.indexOf(24))).trim(), 'Rust Set');
  T.target.rhythm = 0;
  try { await assert.rejects(rhythm.fetch(api('rhythm')), /Part 1 holds a patch/); } finally { T.target.rhythm = 9; }
  api('patch').send([[0xf0, 0x7e, 0x7f, 0x09, 0x03, 0xf7]]);
  assert.equal(obj('performance').name(await obj('performance').fetch(api('performance'))).trim(), 'Native Mode');
  for (const k of ['audio', 'system']) assert.equal((await obj(k).fetch(api(k))).length, obj(k).size);
  g.destroy();
});

test('every byte that means something has one parameter, in range and in its list, with a text of its own', () => {
  for (const key of KINDS) {
    const o = obj(key);
    const d = o.init();
    const seen = new Uint8Array(o.size);
    const c = { ...ctx, data: { [key]: d } };
    for (const p of o.params) {
      for (let i = 0; i < (p.size || p.nibbles || 1); i++) seen[p.offset + i]++;
      const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
      assert.ok(p.label && !/undefined|\bnull\b/.test(p.label), `${key} ${p.section} ${p.label}`);
      if (q.hidden) continue;
      const v = p.get ? p.get(d) : readParam(d, p);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v} in its list`);
      else assert.ok(v >= q.min && v <= q.max, `${key} ${p.section} ${p.label} ${v}`);
      if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.section} ${p.label} ${x}`);
    }
    const unused = [...seen].filter((n) => !n).length;
    assert.ok([...seen].every((n) => n < 2), key);
    assert.equal(unused, key === 'audio' ? 4 * 13 + 3 + 16 : 0, `${key}: bytes without a parameter`);
  }
});

test('every effect type has its own parameters and first values, and sends them', () => {
  const check = (o, d, p, what) => {
    const q = { ...p, ...p.dynamic(d, { ...ctx, data: { [o.key]: d } }) };
    if (q.hidden) return 0;
    const v = readParam(d, p);
    if (q.options) assert.ok(q.options.some(([x]) => x === v), `${what} ${q.label} ${v}`); else assert.ok(v >= q.min && v <= q.max, `${what} ${q.label} ${v}`);
    if (q.format) assert.doesNotMatch(`${q.format(q.min)}${q.format(v)}${q.format(q.max)}`, /undefined|NaN/, `${what} ${q.label}`);
    return 1;
  };
  for (const key of ['patch', 'performance', 'rhythm']) {
    const o = obj(key);
    for (const type of o.params.filter((p) => p.fx)) {
      const d = o.init();
      const slots = o.params.filter((p) => p.fxSlot !== undefined && p.typeOffset === type.typeOffset);
      assert.equal(slots.length, FX[type.fx].params);
      for (let t = type.min; t <= type.max; t++) {
        writeParam(d, type, t); type.after(d, t);
        for (const p of slots) check(o, d, p, `${key} ${type.fx} ${t}`);
        assert.deepEqual([...type.send(t, ctx, d)].slice(1).flatMap((m) => [...parseDt1(Uint8Array.from(m), [0, 0x48]).data]), fxFirst('roland-sd90', type.fx, t));
      }
    }
  }
  const audio = obj('audio');
  const type = par(audio, 'afx', 'AFX type');
  const slots = audio.params.filter((p) => /^AFX parameter/.test(p.label));
  let n = 0;
  for (const t of AFX_TYPES) { const d = audio.init(); writeParam(d, type, t.value); type.after(d, t.value); for (const p of slots) n += check(audio, d, p, t.name); }
  assert.equal(n, 204);
  assert.equal(MIXER_TYPES.length, 19);
});

test('files and translators give every byte back; the MIDI channels page finds its parts', () => {
  for (const key of KINDS) {
    const o = obj(key);
    const d = o.init();
    for (const p of o.params) if (!p.get && p.group !== 'Name') writeParam(d, { ...p, options: undefined, dynamic: undefined }, p.max);
    const msgs = bytes(o.sendAll.build(d, ctx));
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.ok(msgs.every((x) => def.recognise(x) && x.length <= 128 + 12));
    assert.deepEqual(def.libraryItems(msgs).map((x) => x.object), [key]);
    if (!o.toCommon) { assert.equal(o.mainlib, false); continue; }
    assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d), key);
    const c = o.toCommon(d); delete c.extra;
    const x = o.fromCommon(c, o.init()).data;
    for (const p of o.params) { const v = p.get ? p.get(x) : readParam(x, p); assert.ok(v >= p.min && v <= p.max, `${key} ${p.section} ${p.label} ${v}`); }
  }
  const { multi, params } = obj('performance');
  for (let i = 0; i < multi.count; i++) for (const col of multi.columns) for (const l of col.params) assert.ok(params.some((p) => p.section === multi.section(i) && p.label === l), l);
});

test('a dump of the unit falls apart into its parts; a patch file of any part opens', () => {
  const sim = def.simulate();
  const msgs = def.requests.flatMap((r) => sim.handle(Uint8Array.from(r.bytes(ctx)))).map((x) => Uint8Array.from(x));
  const items = def.libraryItems(msgs);
  assert.equal(items.filter((x) => x.object === 'patch').length, 31);
  assert.deepEqual(items.filter((x) => x.object === 'rhythm').map((x) => x.label), ['Rhythm set of part 10']);
  assert.ok(!items.some((x) => !x.object));
  const part3 = items.find((x) => x.label === 'Patch of part 3');
  assert.equal(obj('patch').name(obj('patch').fromSyx(part3.msgs)).trim(), part3.name.trim());
});

test('sounds pass to and from the XV-5050 through their wave names, not byte for byte', () => {
  const [s, t] = [obj('patch'), obj('patch', xv)];
  const d = s.init();
  s.setName(d, 'Pass me on');
  writeParam(d, par(s, 't0', 'Filter type'), 1); // LPF
  writeParam(d, par(s, 't0', 'Cutoff frequency'), 55);
  const go = (from, to, x) => to.fromCommon(from.toCommon(x), to.init()).data;
  const there = go(s, t, d);
  assert.equal(readParam(there, par(t, 't0', 'Cutoff frequency')), 55);
  assert.equal(readParam(there, par(t, 't0', 'Wave group ID')), 1);
  const back = go(t, s, there);
  assert.equal(readParam(back, par(s, 't0', 'Wave group ID')), 70);
  assert.equal(readParam(back, par(s, 't0', 'Cutoff frequency')), 55);
  const saw = s.fromCommon({ kind: 'patch', osc: [{ wave: 'saw' }] }, s.init());
  assert.match(par(s, 't0', 'Wave number L (mono)').dynamic(saw.data, ctx).options.find(([v]) => v === readParam(saw.data, par(s, 't0', 'Wave number L (mono)')))[1], /SAW$/);
});
