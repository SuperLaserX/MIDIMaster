// Roland SH-32: the editor with its simulator. What the unit's own OS does with the messages: roland-sh32-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-sh32.js';
import * as fw from '../js/devices/defs/roland-sh32-fw.js';
import xv from '../js/devices/defs/roland-xv-5050.js';
import sh01a from '../js/devices/defs/roland-sh01a.js';

const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k, d = def) => d.objects.find((o) => o.key === k), KINDS = def.objects.map((o) => o.key);
const addr = (m) => addrToInt(parseDt1(Uint8Array.from(m), T.MODEL).addr);
const par = (o, group, label, section) => { const p = o.params.find((x) => x.group === group && x.label === label && (!section || x.section === section)); assert.ok(p, `${group} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

async function connected() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-sh32', model: 'SH-32', sysex: '41' }, { ...def, objects: def.objects.map((o) => (o.slots ? { ...o, slots: { ...o.slots, autoNames: [] } } : o)) });
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
}
const reset = () => Object.assign(T.target, { patch: 'patch', rhythm: 'patch', style: 'patch', auto: true });

test('connecting loads what the unit plays; memories and presets load; a sound of the other kind is explained', async () => {
  reset();
  const { g, errors, api } = await connected();
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys].sort(), ['patch', 'performance', 'system']);
  const [patch, rhythm, perf] = ['patch', 'rhythm', 'performance'].map((k) => obj(k));
  await assert.rejects(rhythm.fetch(api('rhythm')), /plays a patch now/);
  assert.equal((await patch.slots.fetch(api('patch'), 1, 5)).length, patch.size);
  assert.equal((await patch.slots.fetch(api('patch'), 3, 5)).length, patch.size);
  assert.deepEqual([...g.objectData.system.slice(12, 15)], [87, 64, 69], 'the System page follows a selection');
  assert.equal((await rhythm.slots.fetch(api('rhythm'), 1, 1)).length, rhythm.size);
  assert.deepEqual([...g.objectData.system.slice(12, 15)], [86, 64, 1]);
  await assert.rejects(patch.fetch(api('patch')), /plays a rhythm set now/);
  T.target.patch = '2';
  await assert.rejects(patch.fetch(api('patch')), /in patch mode\. Choose Patch mode/);
  assert.equal((await patch.slots.fetch(api('patch'), 2, 7)).length, patch.size, 'Play goes to the part and to performance mode');
  assert.equal(g.objectData.system[0], 0);
  assert.deepEqual([...g.objectData.performance.slice(T.PART[2].offset + 4, T.PART[2].offset + 7)], [87, 64, 7]);
  for (const k of ['arp', 'beat', 'chord']) assert.equal((await obj(k).slots.fetch(api(k), 0, 9)).length, obj(k).size);
  await assert.rejects(obj('arp').fetch(api('arp')), /performance mode/);
  T.target.style = 'perform';
  for (const k of ['arp', 'beat', 'chord']) assert.equal((await obj(k).fetch(api(k))).length, obj(k).size);
  assert.equal((await perf.slots.fetch(api('performance'), 0, 63)).length, perf.size);
  g.destroy(); reset();
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), seen = new Uint8Array(o.size);
    for (const p of o.params) {
      const at = p.key === 's_8' ? [8, 9, 10] : Array.from({ length: p.nibbles || p.size || 1 }, (_, i) => p.offset + i);
      for (const i of at) seen[i]++;
      const q = shown(p, d);
      assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), `${key} ${p.key} ${p.label}`);
      if (q.hidden) continue;
      const v = readParam(d, p);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.key} ${v} in its list`); else assert.ok(v >= q.min && v <= q.max, `${key} ${p.key} ${v}`);
      if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.key} ${x}`);
    }
    assert.ok([...seen].every((n) => n === 1), `${key}: byte ${[...seen].findIndex((n) => n !== 1)}`);
  }
});

test('only the settings that work now are shown: waves by form, the LFO rate or its cycle', () => {
  const o = obj('patch'), d = o.init(), names = (g) => o.params.filter((p) => p.group === g && !shown(p, d).hidden).map((p) => p.label);
  const form = par(o, 'OSC 1', 'Waveform');
  for (const [v, list] of [[0, 'saw'], [1, 'square'], [2, 'pulse'], [3, null], [4, 'triangle'], [5, 'spectrum'], [6, 'noise']]) {
    writeParam(d, form, v);
    const open = o.params.filter((p) => p.group === 'OSC 1' && p.wave && !shown(p, d).hidden);
    assert.deepEqual(open.map((p) => p.options.length), list ? [fw.WAVES[list].split('|').length] : []);
    assert.equal(names('OSC 1').includes('PWM depth'), v === 3);
  }
  assert.ok(names('LFO 1').includes('Rate') && !names('LFO 1').includes('Cycle'));
  writeParam(d, par(o, 'LFO 1', 'Tempo sync'), 1);
  assert.ok(!names('LFO 1').includes('Rate') && names('LFO 1').includes('Cycle'));
});

test('every effect type has its own settings and first values, and goes out with them', () => {
  const o = obj('patch');
  for (const [kind, group, n] of [['ins', 'INS-FX', 35], ['rev', 'REV/DELAY', 10]]) {
    const type = par(o, group, 'Type');
    assert.equal(type.options.length, n);
    for (let t = 0; t < n; t++) {
      const d = o.init();
      writeParam(d, type, t); type.after(d, t);
      const open = o.params.filter((p) => p.group === group && p.fxParam !== undefined).map((p) => shown(p, d)).filter((p) => !p.hidden);
      assert.equal(open.length, T.FX[kind].rows[t][1].filter(Boolean).length);
      assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${group} ${t}: ${open.map((p) => p.label)}`);
      for (const p of open) { const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${group} ${t} ${p.label} ${v}`); }
      const m = parseDt1(Uint8Array.from(type.send(t, ctx, d)), T.MODEL);
      assert.ok(m.ok); assert.deepEqual([...m.data.slice(2)], T.fxFirst(kind, t));
      const [last] = open.slice(-1), base = o.params.find((p) => p.key === last.key); // a value goes and comes back
      writeParam(d, base, last.max); assert.equal(readParam(d, base), last.max);
      assert.deepEqual([...parseDt1(Uint8Array.from(base.send(last.max, ctx, d)), T.MODEL).data], [8, last.max >> 8, (last.max >> 4) & 15, last.max & 15]);
    }
  }
});

test('edits go to the place being edited: patch mode, a part, the style of each mode', () => {
  reset();
  const at = (k, p, d = obj(k).init()) => addr(p.send(readParam(d, p), ctx, d)), hex = (a) => [21, 14, 7, 0].map((s) => ((a >> s) & 127).toString(16).padStart(2, '0')).join(' ');
  const cutoff = par(obj('patch'), 'Filter', 'Cutoff'), wave = par(obj('rhythm'), 'Wave', 'Wave', 'k36'), step = par(obj('arp'), 'Note 2', 'Step 3'), beat = par(obj('beat'), 'Note 1', 'Note'), chord = obj('chord').params[64];
  assert.deepEqual([at('patch', cutoff), at('rhythm', wave), at('arp', step), at('beat', beat), at('chord', chord)].map(hex), ['14 00 00 26', '14 10 2e 0a', '17 00 11 06', '17 00 10 00', '19 00 00 40']);
  Object.assign(T.target, { patch: '2', rhythm: '3', style: 'perform' });
  assert.deepEqual([at('patch', cutoff), at('rhythm', wave), at('arp', step), at('beat', beat), at('chord', chord)].map(hex), ['11 40 00 26', '11 70 2e 0a', '15 00 11 06', '16 00 10 00', '18 00 00 40']);
  assert.equal(hex(at('performance', par(obj('performance'), 'Part', 'Level', 'p1'))), '10 00 21 07');
  reset();
});

test('banks and programs of a part and of patch mode are lists; only part 4 offers rhythm sets', () => {
  const o = obj('performance'), d = o.init();
  for (let n = 0; n < 4; n++) {
    const [bank, patch] = ['Bank', 'Patch'].map((l) => par(o, 'Sound', l, `p${n}`));
    assert.equal(bank.options.length, n === 3 ? 4 : 2);
    writeParam(d, bank, 87 * 128 + 64); writeParam(d, patch, 9);
    assert.match(shown(patch, d).options[9][1], /^C22 /);
    assert.equal(shown(patch, d).options.length, 128);
    assert.deepEqual([...parseDt1(Uint8Array.from(patch.send(9, ctx, d)), T.MODEL).data], [87, 64, 9], 'bank and program go together');
  }
  const [bank, patch] = ['Bank', 'Patch'].map((l) => par(o, 'Sound', l, 'p3'));
  writeParam(d, bank, 86 * 128); bank.after?.(d, 86 * 128);
  assert.deepEqual(shown(patch, d).options.map(([, s]) => s), ['r1U', 'r2U']);
  assert.ok(readParam(d, patch) < 2);
});

test('dumps ask for every memory once, with a list to follow; nothing is sent to a memory but by Store', () => {
  assert.equal(def.fullDump.filter((s) => s.bytes).length, 128 + 2 + 3 * 64 + 64);
  assert.ok(def.fullDump.filter((s) => typeof s === 'object').every((s) => s.entry));
  assert.equal(new Set(def.fullDump.filter((s) => s.bytes).map((s) => String(s.bytes(ctx)))).size, 386);
  for (const o of def.objects) {
    if (o.sendAll) { assert.equal(o.sendAll.memory, false); assert.ok(o.sendAll.build(o.init(), ctx).every((m) => addr(m) >> 21 < 0x20)); }
    if (!o.slots) continue;
    o.slots.banks().forEach(([, , user], b) => {
      assert.equal(o.slots.writable(b), user !== undefined);
      if (user !== undefined) assert.ok(o.slots.store(b, 1, ctx, o.init()).every((m) => T.place(addr(m)).key === `user ${o.key} ${user + 1}`));
    });
  }
});

test('files: every object goes to a file and back, a memory dump becomes its entries', () => {
  for (const o of def.objects) {
    const d = o.init();
    o.params.filter((p) => !p.get).slice(0, 40).forEach((p, i) => { if (i % 3 === 0) writeParam(d, p, p.max); });
    const bytes = Uint8Array.from(o.toSyx(d, ctx)), msgs = [];
    for (let i = 0, a = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { msgs.push(bytes.slice(a, i + 1)); a = i + 1; }
    assert.deepEqual([...o.fromSyx(msgs)], [...d], o.key);
    for (const m of msgs) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /SH-32 DT1/); }
    if (T.USER[o.key]) {
      const [item] = def.libraryItems(T.writeParts(T.BUILT[o.key], d, 0x10, T.userAddress(o.key, 1)).map((x) => Uint8Array.from(x)));
      assert.equal(item.object, o.key); assert.deepEqual([...o.fromSyx(item.msgs)], [...d]);
    }
  }
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  for (const key of ['patch', 'performance', 'rhythm']) {
    const o = obj(key), d = o.init();
    o.params.filter((p) => !p.get && p.fxParam === undefined && !/Type$/.test(p.label)).forEach((p, i) => { if (i % 5 === 0) writeParam(d, p, p.max); });
    const c = o.toCommon(d);
    assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
    delete c.extra;
    const back = o.fromCommon(c, o.init());
    assert.ok(back.report.mapped.length);
    for (const p of o.params) { const q = shown(p, back.data); if (q.hidden) continue; const v = readParam(back.data, p); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${key} ${p.key} ${v}`); }
    const x = obj(key, xv), there = x.fromCommon(o.toCommon(d), x.init());
    assert.equal(there.data.length, x.size);
    const here = o.fromCommon(x.toCommon(x.init()), o.init());
    assert.equal(here.data.length, o.size);
  }
  const o = obj('patch'), d = o.fromCommon(sh01a.objects[0].toCommon(sh01a.objects[0].init()), o.init()).data, c = o.toCommon(d);
  assert.ok(c.osc.length >= 1 && c.filter.slope === 24);
  // pulse width, sub oscillator, sync and a drum by its name
  const e = o.toCommon(o.fromCommon({ kind: 'patch', osc: [{ wave: 'square', pulseWidth: 0.2, coarse: 12 }, { wave: 'sine', coarse: -24 }, { wave: 'square', coarse: 0, level: 0.5 }], lfo: [{ wave: 'square', rate: 1 }] }, o.init()).data);
  assert.deepEqual(e.osc.map((x) => [x.wave, x.coarse]), [['square', 12], ['sine', -24], ['square', 0]]);
  assert.ok(Math.abs(e.osc[0].pulseWidth - 0.2) < 1e-9); assert.equal(e.lfo[0].wave, 'square');
  const r = obj('rhythm'), kit = r.toCommon(r.fromCommon({ kind: 'rhythm', notes: [{ note: 40, wave: 'rom:Power Kick' }, { note: 42, wave: 'rom:Nothing known' }, { note: 5, wave: 'x' }] }, r.init()).data);
  assert.deepEqual(kit.notes.map((n) => [n.note, n.wave]), [[40, 'rom:TR909 Kick 4'], [42, 'rom:TR909 CHH 1']]);
});
