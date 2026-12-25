// Roland JUNO-D: the editor with its simulator. What the unit's own OS does with the messages: roland-junod-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-junod.js';
import * as fw from '../js/devices/defs/roland-junod-fw.js';
import xv from '../js/devices/defs/roland-xv-5050.js';
import sh32 from '../js/devices/defs/roland-sh32.js';

const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k, d = def) => d.objects.find((o) => o.key === k), KINDS = def.objects.map((o) => o.key);
const addr = (m) => addrToInt(parseDt1(Uint8Array.from(m), T.MODEL).addr), hex = (a) => [21, 14, 7, 0].map((s) => ((a >> s) & 127).toString(16).padStart(2, '0')).join(' ');
const par = (o, group, label, section) => { const p = o.params.find((x) => x.group === group && x.label === label && (!section || x.section === section)); assert.ok(p, `${group} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const fits = (p, d) => { const q = shown(p, d), v = readParam(d, p); return q.hidden || (q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max); };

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
  const g = new GenericContext(host, { id: 'roland-junod', model: 'JUNO-D', sysex: '41' }, { ...def, objects: def.objects.map((o) => (o.slots ? { ...o, slots: { ...o.slots, autoNames: [] } } : o)) });
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
}
const reset = () => Object.assign(T.target, { patch: 'patch', rhythm: 'patch', auto: true });

test('connecting loads what the unit plays; memories, presets and names load; a sound of the other kind is explained', async () => {
  reset();
  const { g, errors, api } = await connected();
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys].sort(), ['patch', 'performance', 'setup', 'system']);
  const [patch, rhythm, perf] = ['patch', 'rhythm', 'performance'].map((k) => obj(k));
  assert.equal(patch.name(g.objectData.patch), 'JUNO-D Grand');
  await assert.rejects(rhythm.fetch(api('rhythm')), /plays a patch now/);
  assert.equal(await patch.slots.fetchName(api('patch'), 0, 5), 'INIT PATCH');
  assert.equal(patch.name(await patch.slots.fetch(api('patch'), 0, 5)), 'INIT PATCH');
  assert.equal(patch.name(await patch.slots.fetch(api('patch'), 2, 5)), fw.PATCHES[1].split('|')[5]);
  assert.deepEqual([...g.objectData.setup.slice(4, 7)], [87, 65, 5], 'the Mode page follows a selection');
  assert.equal(rhythm.name(await rhythm.slots.fetch(api('rhythm'), 1, 1)), 'Rock Kit');
  await assert.rejects(patch.fetch(api('patch')), /plays a rhythm set now/);
  T.target.patch = '2';
  await assert.rejects(patch.fetch(api('patch')), /in patch mode\. Choose Patch mode/);
  assert.equal(patch.name(await patch.slots.fetch(api('patch'), 1, 7)), 'GrandPNO/ABs', 'Play goes to the part and to performance mode');
  assert.equal(g.objectData.setup[0], 0);
  assert.deepEqual([...g.objectData.performance.slice(T.PART[2].offset, T.PART[2].offset + 3)], [87, 64, 7]);
  assert.equal(perf.name(await perf.slots.fetch(api('performance'), 1, 3)), 'Big Comb');
  assert.equal(obj('chord').name(await obj('chord').slots.fetch(api('chord'), 1, 4)), 'Blues');
  assert.equal(obj('arp').name(await obj('arp').slots.fetch(api('arp'), 0, 4)), 'INIT ARP');
  g.destroy(); reset();
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), seen = new Uint8Array(o.size);
    for (const p of o.params) {
      for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
      const q = shown(p, d);
      assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), `${key} ${p.key} ${p.label}`);
      assert.ok(fits(p, d), `${key} ${p.key} ${readParam(d, p)}`);
      if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), `${key} ${p.key}`);
      if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.key} ${x}`);
    }
    assert.ok([...seen].every((n) => n === 1), `${key}: byte ${[...seen].findIndex((n) => n !== 1)}`);
    const words = o.params.filter((p) => !p.hidden && p.group === 'Sound' && !['Bank', 'Sound'].includes(p.label));
    assert.deepEqual(words.map((p) => p.label), [], `${key}: every setting has a label`);
  }
});

test('every multi-effects type has its own settings and first values, and goes out with them', () => {
  const o = obj('patch'), type = par(o, 'Multi-effects', 'Type');
  assert.equal(type.options.length, 48);
  let count = 0;
  for (let t = 0; t < 48; t++) {
    const d = o.init();
    writeParam(d, type, t); type.after(d, t);
    const open = o.params.filter((p) => p.fxParam !== undefined).map((p) => shown(p, d)).filter((p) => !p.hidden);
    assert.equal(open.length, fw.MFX[t][2].filter(Boolean).length); count += open.length;
    assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${t}: ${open.map((p) => p.label)}`);
    for (const p of o.params) if (p.group === 'Multi-effects') assert.ok(fits(p, d), `${t} ${p.label}`);
    const m = parseDt1(Uint8Array.from(type.send(t, ctx, d)), T.MODEL);
    assert.ok(m.ok); assert.deepEqual([...m.data.slice(3)], T.fxFirst(t));
    if (open.length) { const last = open.at(-1), base = o.params.find((p) => p.key === last.key); writeParam(d, base, last.max); assert.equal(readParam(d, base), last.max); }
  }
  assert.equal(count, fw.MFX.reduce((n, [, , l]) => n + l.filter(Boolean).length, 0));
});

test('edits go to the place being edited: patch mode or a part of the performance', () => {
  reset();
  const at = (k, p, d = obj(k).init()) => addr(p.send(readParam(d, p), ctx, d));
  const cutoff = par(obj('patch'), 'Filter', 'Cutoff', 'lower'), drum = T.byOs(T.BUILT.rhythm, T.BUILT.rhythm.parts.find((p) => p.key === 'k36'), 'Level');
  assert.deepEqual([at('patch', cutoff), at('rhythm', drum)].map(hex), ['18 00 11 0d', '18 01 1f 01']);
  Object.assign(T.target, { patch: '15', rhythm: '9' });
  assert.deepEqual([at('patch', cutoff), at('rhythm', drum)].map(hex), ['11 1e 11 0d', '11 13 1f 01']);
  assert.equal(hex(at('performance', par(obj('performance'), 'Part', 'Level', 'p15'))), '10 00 1f 03');
  assert.equal(hex(at('chord', par(obj('chord'), 'Key B', 'Note 8'))), '1c 00 0b 07');
  const name = obj('arp').nameField.send(obj('arp').init(), ctx);
  assert.equal(hex(addr(name)), '1a 00 10 00'); assert.equal(parseDt1(Uint8Array.from(name), T.MODEL).data.length, 12);
  reset();
});

test('banks and programs are lists of numbers and names, the GM2 banks too', () => {
  const o = obj('performance'), d = o.init(), [bank, sound] = ['Bank', 'Sound'].map((l) => par(o, 'Sound', l, 'p4')), names = () => shown(sound, d).options.map(([, s]) => s);
  writeParam(d, bank, 87 * 128 + 64); assert.equal(names()[11], '012 Sweet Stage'); assert.equal(names().length, 128);
  assert.deepEqual([...parseDt1(Uint8Array.from(sound.send(0, ctx, d)), T.MODEL).data], [87, 64, 0], 'bank and program go together');
  writeParam(d, sound, 99); writeParam(d, bank, 86 * 128 + 64); assert.equal(names().length, 20); assert.equal(readParam(d, sound), 0, 'a program the bank does not have becomes its first');
  d.set([120, 0], bank.offset); assert.deepEqual(names().slice(0, 2), ['001 GM2 STANDARD', '009 GM2 ROOM']); assert.ok(fits(bank, d));
  d.set([121, 1], bank.offset); assert.equal(names()[0], '001 Piano 1w'); assert.match(shown(bank, d).options.at(-1)[1], /GM2 variation 2/);
  assert.equal(T.GM2.length, 128); assert.equal(T.GM2.flat().length, 256); assert.ok(T.GM2.flat().every(Boolean));
  assert.deepEqual([T.GM2[16][0], T.GM2[48][0], T.GM2[127][0]], ['Organ 1', 'Strings', 'Gun Shot']);
  const m = obj('setup'), s = m.init(); assert.equal(shown(par(m, 'Phrase and arpeggio', 'Template'), s).options[0][1], '1 Piano Phr 1');
});

test('the key table names the sound of each key by the preset set it comes from', () => {
  const o = obj('rhythm'), d = o.init(), names = () => new Map(o.kit.maps(d)[0].kit.notes.map((n) => [n.note, n.label]));
  assert.ok(names().size > 60 && [...names().values()].every(Boolean));
  const kick = names().get(36); d[12] = 6; assert.notEqual(names().get(36), kick);
  d[12] = 25; assert.equal(names().size, 88, 'a set without a table shows every key');
  for (const c of o.kit.columns) assert.ok(o.params.includes(o.kit.param('keys', c.key, 36)));
  assert.equal(o.kit.param('keys', 'Level', 5), null);
  const c = obj('chord'), e = c.init(); assert.deepEqual([par(c, 'Key C', 'Note 1'), par(c, 'Key C', 'Note 2')].map((p) => p.format(readParam(e, p))), ['C4', 'Off']);
});

test('dumps ask for every memory once, with a list to follow; nothing is sent to a memory but by Store', () => {
  const asks = def.fullDump.filter((s) => s.bytes);
  assert.equal(asks.length, 128 + 2 + 3 * 8); assert.equal(new Set(asks.map((s) => String(s.bytes(ctx)))).size, asks.length);
  assert.ok(def.fullDump.filter((s) => typeof s === 'object').every((s) => s.entry));
  for (const o of def.objects) {
    if (o.sendAll) { assert.equal(o.sendAll.memory, false); assert.ok(o.sendAll.build(o.init(), ctx).every((m) => addr(m) >> 21 < 0x20)); }
    if (!o.slots) continue;
    for (const [b] of o.slots.banks()) { assert.equal(o.slots.writable(b), !b); assert.equal(o.slots.names(b)?.length ?? 0, b ? o.slots.count(b) : 0); }
    assert.ok(o.slots.store(0, 1, ctx, o.init()).every((m) => T.place(addr(m)).key === `user ${o.key} 1`));
  }
});

test('files: every object goes to a file and back, a memory dump becomes its entries with their names', () => {
  for (const o of def.objects) {
    const d = o.init();
    o.params.filter((p) => !p.get && !p.hidden).slice(0, 40).forEach((p, i) => { if (i % 3 === 0) writeParam(d, p, p.max); });
    const bytes = Uint8Array.from(o.toSyx(d, ctx)), msgs = [];
    for (let i = 0, a = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { msgs.push(bytes.slice(a, i + 1)); a = i + 1; }
    assert.deepEqual([...o.fromSyx(msgs)], [...d], o.key);
    for (const m of msgs) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /JUNO-D DT1/); }
    if (T.USER[o.key]) {
      o.setName(d, 'My sound');
      const [item, more] = def.libraryItems(T.writeParts(T.BUILT[o.key], d, 0x10, T.userAddress(o.key, 1)).map((x) => Uint8Array.from(x)));
      assert.equal(more, undefined); assert.deepEqual([item.object, item.name], [o.key, 'My sound']); assert.deepEqual([...o.fromSyx(item.msgs)], [...d]);
    }
  }
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  for (const key of ['patch', 'performance', 'rhythm']) {
    const o = obj(key), d = o.init();
    o.params.filter((p) => !p.get && !p.hidden && p.fxParam === undefined && !/Type$|^Tone$|^Sounds of$/.test(p.label)).forEach((p, i) => { if (i % 5 === 0) writeParam(d, p, p.max); });
    const c = o.toCommon(d);
    assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
    delete c.extra;
    const back = o.fromCommon(c, o.init());
    assert.ok(back.report.mapped.length);
    for (const p of o.params) assert.ok(fits(p, back.data), `${key} ${p.key} ${readParam(back.data, p)}`);
    for (const other of [xv, sh32]) {
      const x = obj(key, other);
      assert.equal(x.fromCommon(o.toCommon(d), x.init()).data.length, x.size);
      const here = o.fromCommon(x.toCommon(x.init()), o.init()).data;
      for (const p of o.params) assert.ok(fits(p, here), `${key} ${p.key} ${readParam(here, p)}`);
    }
  }
  const o = obj('patch'), via = (c) => { const r = o.fromCommon({ kind: 'patch', ...c }, o.init()), x = o.toCommon(r.data); return { ...r, x }; };
  const two = via({ name: 'Two', osc: [{ wave: 'saw', coarse: 12 }, { wave: 'square', fine: 7 }], mix: { balance: -0.5 }, filter: { cutoff: 0.75 }, lfo: [{ rate: 0.25 }], pitch: { lfo1: 0.5 } }).x;
  assert.deepEqual(two.osc, [{ wave: 'saw', coarse: 12, fine: 0 }, { wave: 'square', coarse: 0, fine: 7 }]);
  assert.equal(two.name, 'Two'); assert.ok(Math.abs(two.mix.balance + 0.5) < 0.02 && Math.abs(two.filter.cutoff - 0.75) < 0.01 && Math.abs(two.lfo[0].rate - 0.25) < 0.01 && Math.abs(two.pitch.lfo1 - 0.5) < 0.02);
  assert.equal(via({ name: 'Harmonica', osc: [{ wave: 'saw' }] }).x.osc[0].wave, fw.TONES.split('|').includes('Harmonica') ? 'rom:Harmonica' : 'saw');
  const p = obj('performance'), parts = p.toCommon(p.fromCommon({ kind: 'performance', parts: [{ name: 'Sweet Stage', channel: 3, on: true }, { rhythm: true, name: 'Jazz Kit', channel: 9 }] }, p.init()).data).parts;
  assert.deepEqual(parts.slice(0, 3).map((x) => [x.name, x.channel, x.on, x.rhythm]), [['Sweet Stage', 3, true, false], ['Jazz Kit', 9, true, true], ['JUNO-D Grand', 2, false, false]]);
});
