// Casio PX-5S: messages, settings, the demo unit behind the app's own client, files, stored sets and translators, against
// Casio's MIDI Implementation and two messages recorded from a unit (docs/devices/casio-px-5s.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/casio-px-5s.js';
import * as P from '../js/devices/defs/casio-px-5s-params.js';
import * as D from '../js/devices/defs/casio-px-5s-data.js';
import { CMD } from '../js/devices/defs/casio-codec.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { X, CAT, MEM } = P;
const obj = (k) => def.objects.find((o) => o.key === k), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), bytes = (t) => t.split(' ').map((x) => parseInt(x, 16));
const param = (o, group, label) => { const p = obj(o).params.find((q) => q.group === group && q.label === label); assert.ok(p, `${o} ${group} ${label}`); return p; };

function demo() {
  const sim = def.simulate(), t = new Emitter(), log = []; let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), ctx = { channel: 0, names: {} };
  const send = (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); };
  return { state: sim.state, log, send, done: async () => { await client.drain(); await tail; }, api: { g: { client, ctx, transport: t, demo: true }, ctx, send, toast: (m) => log.push(m) } };
}

test('PX-5S: the two messages recorded from a unit', () => {
  const volume = bytes('F0 44 17 02 7F 01 02 03 00 00 00 00 00 00 00 00 00 00 03 00 00 00 00 00 7E F7');
  const s = obj('stage'), d = s.init(), p = param('stage', 'Master', 'Volume'); writeParam(d, p, 126);
  same(s.sendParam(p, 126, d), volume); same(s.receive(volume, s.init()), d);
  const model = bytes('F0 44 17 02 7F 00 00 03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 07 00 F7');
  same(X.askParam({ cat: CAT.system, mem: MEM.now, param: 0 }, 8), model);
  assert.equal(String.fromCharCode(...X.readParam(def.simulate().handle(Uint8Array.from(model))[0]).values(7)), 'PX-5S   ');
});

test('PX-5S: sizes, addresses and lengths of the document', () => {
  assert.deepEqual([D.WAVES.length, D.INSTRUMENTS.length, D.ARPEGGIOS.length, Object.values(D.TONES).flat().length], [419, 291, 100, 370]);
  const at = (o, group, label, v) => { const x = obj(o), d = x.init(), p = param(o, group, label); writeParam(d, p, v); return list(x.sendParam(p, v, d)).map((m) => { const r = X.readParam(m); return [r.cat, r.param, ...r.blocks.slice(0, 2), r.index, r.values(p.run.bits)[0]]; })[0]; };
  assert.deepEqual(at('stage', 'Slider 6', 'Target 2', 185), [2, 0xfd, 5, 1, 0, 185]);
  assert.deepEqual(at('stage', 'Modulation wheel', 'Highest value 2', 9), [2, 0x108 + 1, 1, 0, 0, 9]);
  assert.deepEqual(at('stage', 'Pedal 2', 'Data byte 1', 1), [2, 0x14b, 1, 0, 0, 1]);
  assert.deepEqual(at('stage', 'Knob 3', 'RPN / NRPN LSB 2', 7), [2, 0xf9, 2, 1, 0, 7]);
  assert.deepEqual(at('hex', 'Layer 6: Pitch', 'Fine tune', -256), [9, 0x10, 5, 0, 0, 0xff00]);
  assert.deepEqual(at('hex', 'Layer 2: Pitch envelope', 'Release level', -256), [9, 0x14, 1, 3, 0, 0]);
  assert.deepEqual(at('hex', 'Layer 2: Amp envelope', 'Release 2 time', 5), [9, 0x26, 1, 6, 0, 5]);
  assert.deepEqual(at('hex', 'Amp LFO', 'Depth', -128), [9, 0x3e, 0, 0, 0, 0]);
  assert.deepEqual(at('melody', 'Amp LFO', 'Pressure depth', 63), [3, 0x46, 0, 0, 0, 127]);
  assert.deepEqual(at('drums', 'Keys', 'C4 Pitch attack rate', 0), [6, 0x0f, 60, 1, 0, 512]);
  assert.deepEqual(at('setup', 'Stage setup filter', 'Hammer response', 1), [0x2a, 1, 0, 0, 0, 0x420]);
  const tune = param('setup', 'Tuning', 'Tuning'); assert.equal(formatParam(tune, -245), '415.5 Hz'); assert.equal(formatParam(tune, 259), '465.9 Hz');
  for (const o of def.objects) for (const m of list(o.toSyx(o.init()))) assert.ok(m.length <= 48, `${o.key}: ${m.length} bytes`);
  for (const m of X.writeSet(CAT.stage, MEM.user, 3, new Uint8Array(100))) assert.ok(m.length <= 48);
});

test('PX-5S: every setting has its own place, a list value or a range, and a text', () => {
  for (const o of def.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`); assert.equal(init.length, o.size);
    for (const p0 of o.params) {
      const p = { ...p0, ...(p0.dynamic?.(init, { names: {} }) ?? {}) }; if (p.hidden) continue;
      const v = readParam(init, p), { min, max } = paramRange(p), what = `${o.key} ${p.key} ${p.group} ${p.label}`;
      assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${v} is no option`);
      assert.ok(!/undefined|NaN/.test(`${p.label} ${formatParam(p, v)}`), what);
      for (const x of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const d = Uint8Array.from(init); writeParam(d, p, x); assert.equal(readParam(d, p), x, `${what} = ${x}`); }
    }
  }
});

test('PX-5S: effect types show their own values', () => {
  const o = obj('melody'), d = o.init(), type = param('melody', 'DSP effect', 'Type'), shown = () => o.params.filter((p) => p.group === 'DSP effect' && p !== type).map((p) => p.dynamic(d)).filter((x) => !x.hidden).map((x) => x.label);
  assert.deepEqual(shown(), []); writeParam(d, type, 15); assert.deepEqual(shown(), ['Gain', 'Level', 'Low', 'High', 'Wah depth', 'Wah manual', 'Routing', 'Amp', 'Wet level', 'Dry level']);
  writeParam(d, type, 1); const eq = o.params.filter((p) => p.group === 'DSP effect')[2], v = { ...eq, ...eq.dynamic(d) }; assert.equal(v.label, 'Band 1 gain'); writeParam(d, v, 0x34); assert.equal(formatParam(v, readParam(d, v)), '-12');
  assert.deepEqual(P.DSP.map((x) => x.length - 1), [0, 9, 5, 5, 7, 5, 8, 8, 7, 5, 6, 9, 11, 8, 6, 10, 7, 4, 6, 12, 5]);
});

test('PX-5S: reads and sends each page through the client', async () => {
  const u = demo();
  for (const o of def.objects) {
    const d = o.init(), z = o.target ? o.target.options().at(-1)[0] : 0; o.target?.set(z);
    for (const [i, p] of o.params.entries()) { if (p.isBase || p.isType || /DSP effect/.test(p.group)) continue; const r = paramRange(p); writeParam(d, p, p.options ? p.options[i % p.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1))); }
    if (o.nameField) o.nameField.set(d, 'Round trip');
    u.send(o.sendAll.build(d)); await u.done();
    const back = await o.fetch(u.api); same(back, d, o.key); o.target?.set(0);
  }
  const l = u.log.filter((x) => typeof x === 'string'); assert.deepEqual(l, [], 'nothing was left out');
});

test('PX-5S: a tone of a slot, its name, and the values of a new effect type', async () => {
  const u = demo(), o = obj('hex'); o.target.set(1);
  const d = await o.slots.fetch(u.api, 7, 10); assert.equal(o.name(d), 'Ice Castles'); assert.deepEqual([P.baseOf(d).group.short, P.baseOf(d).n], ['HEX', 10]);
  assert.ok(u.log.some((m) => m[0] === 0xc1 && m[1] === 10) && u.log.some((m) => m[0] === 0xb1 && m[1] === 0 && m[2] === 97)); same(o.slots.recall(107, 149)[0], [0xb1, 0, 98]); same(o.slots.recall(107, 149)[2], [0xc1, 71]); o.target.set(0);
  same(obj('melody').slots.recall(105, 49)[0], [0xb0, 0, 70]);
  const names = []; await obj('stage').slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual([names.length, names[0], names[1]], [100, 'Demo Stage', 'Untitled']);
  const m = obj('melody'), e = m.init(), type = param('melody', 'DSP effect', 'Type'); writeParam(e, type, 19); const out = m.sendParam(type, 19, e); assert.equal(out.length, 3); assert.deepEqual(out.map((x) => x[5]), [1, 0, 0]);
});

test('PX-5S: a value the unit does not send keeps its start, a silent unit is an error', async () => {
  const u = demo(), o = obj('setup'), real = u.api.g.transport.send; u.api.g.client.s.timeout = 50;
  u.api.g.transport.send = (m) => { const p = X.readParam(m); if (p?.param === 0x49) { u.api.g.transport.emit('sysex', X.frame(CMD.error, [1])); return; } real(m); };
  u.state.setup.fill(1); const d = await o.fetch(u.api); assert.equal(readParam(d, param('setup', 'Volume', 'Audio player')), 127); assert.ok(u.log.some((x) => /did not send 1 of/.test(x)));
  u.api.g.transport.send = () => {}; await assert.rejects(o.fetch(u.api));
});

test('PX-5S: files hold whole sounds, with the tone they start from', () => {
  const tone = P.setBase(P.TONES.melody.nameField.set(obj('melody').init(), 'Own Keys'), P.GROUPS[5], 129), all = ['stage', 'melody', 'hex', 'drums', 'setup'].flatMap((k) => obj(k).toSyx(k === 'melody' ? tone : obj(k).init()));
  assert.deepEqual(def.libraryItems(all).map((x) => [x.object, x.name]), [['stage', 'Init'], ['melody', 'Own Keys'], ['hex', 'Init'], ['drums', 'Init'], ['setup', 'Settings']]);
  same(obj('melody').fromSyx(all), tone); assert.ok(all.every((m) => def.isOwn(m) && def.recognise(m) && def.skipOnSend(m) === null && def.describe(m)));
  const out = def.tidySend(obj('melody').toSyx(tone)); assert.deepEqual(out.slice(0, 3), [[0xb0, 0, 70], [0xb0, 32, 0], [0xc0, 1]]); assert.ok(out.slice(3).every((m) => m[1] === 0x44), 'the app\'s note stays here');
  assert.equal(def.sendQuestion(out), null); assert.equal(obj('melody').fromSyx([all[0]]), null, 'one setting is no sound');
});

test('PX-5S: the stored memory goes both ways, whole', async () => {
  const u = demo(), step = def.fullDump.find((s) => s.label === 'Tone HEX U051'), got = [];
  const off = u.api.g.transport.on('sysex', (r) => { if (step.accept(r)) got.push(r); });
  u.send(step.bytes()); await u.done(); off?.(); assert.ok(step.expect(got)); assert.ok(u.log.some((m) => m[5] === CMD.ack), 'each packet is acknowledged');
  const [item] = def.libraryItems(got); assert.equal(item.label, 'Tone HEX U051');
  const out = def.tidySend(got); assert.match(def.sendQuestion(out).text, /Tone HEX U051 in the user memory/); assert.deepEqual([...new Set(out.map((m) => m[5]))], [8, 3, 13, 14]);
  const key = '3:201', want = u.state.sets.get(key); u.state.sets.set(key, new Uint8Array(5)); u.send(out); await u.done(); same(u.state.sets.get(key), want);
  const bad = got.map((m) => Uint8Array.from(m)); bad[0][20] ^= 1; assert.deepEqual(def.tidySend(bad), [], 'a damaged set stays here'); assert.equal(X.parse(def.answer(bad[0])).cmd, CMD.error);
  assert.equal(def.fullDump.length, 1731); assert.deepEqual(['Tone PNO U20', 'Tone VAR U129', 'Tone DRM U39', 'Tone HEX U199', 'Arpeggio U199', 'Stage setup 9-9'].filter((l) => !def.fullDump.some((s) => s.label === l)), []);
});

test('PX-5S: sounds come back whole through the shared model, and others find near ones', () => {
  for (const o of def.objects.filter((x) => x.toCommon)) {
    const d = o.init(); for (const [i, p] of o.params.entries()) if (!p.isBase && i % 3 === 0) { const r = paramRange(p); writeParam(d, p, p.options ? p.options.at(-1)[0] : r.max); }
    const c = JSON.parse(JSON.stringify(o.toCommon(d))); same(o.fromCommon(c, o.init()).data, d, o.key);
    delete c.extra; assert.ok(o.fromCommon(c, o.init()).report.mapped.length, o.key);
  }
  const h = obj('hex'), { data, report } = h.fromCommon({ name: 'Lead', osc: [{ wave: 'saw', coarse: 0 }, { wave: 'square', coarse: 12, fine: 10 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.2, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.2 } }, amp: { level: 1, env: { attack: 0.1, decay: 0.2, sustain: 1, release: 0.4 } } }, h.init());
  const g = (a, b) => readParam(data, param('hex', a, b)); assert.equal(D.WAVES[g('Layer 1: Wave', 'Wave')], 'SawtoothWave'); assert.equal(g('Layer 2: Pitch', 'Coarse tune'), 12); assert.equal(g('Layer 3: Wave', 'On'), 0); assert.equal(g('Layer 1: Filter', 'Cutoff'), 64); assert.ok(report.mapped.includes('Amp envelope'));
  const k = obj('drums'), kit = k.toCommon(k.init()); delete kit.extra; const e = k.init(); for (const n of [36, 38, 42]) writeParam(e, P.TONES.drums.keys[n].inst, 0); same(k.fromCommon(kit, e).data, k.init());
});
