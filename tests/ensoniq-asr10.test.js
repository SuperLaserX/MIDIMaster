// Ensoniq ASR-10 (js/devices/defs/ensoniq-asr10*.js): every setting, the block transfers with their handshake, stores, the complete
// dump, the effect records, the translator. What the unit's own OS makes of the messages: ensoniq-asr10-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../js/devices/defs/ensoniq-asr10.js'), def = mod.default, { harmful } = mod;
const E = await import('../js/devices/defs/ensoniq-eps-protocol.js'), P = await import('../js/devices/defs/ensoniq-asr10-params.js'), X = await import('../js/devices/defs/ensoniq-asr10-effect.js');
const { demoEffect } = await import('../js/devices/defs/ensoniq-asr10-sim.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const { fullDumpSteps, runFullDump } = await import('../js/devices/generic/fulldump.js');
const obj = Object.fromEntries(def.objects.map((o) => [o.key, o])), { at } = def._test;
const by = (o, k) => o.params.find((p) => p.key === k), CTX = { deviceId: 0, channel: 0 }, view = (p, d) => ({ ...p, ...(p.dynamic?.(d, CTX) ?? {}) });

/** The editor's side over the simulator: requests, the "taken" the unit waits for (def.answer), names. */
function device() {
  const sim = def.simulate(), ctx = { ...CTX, names: {} }, sent = [], listeners = new Set();
  const go = (m) => { sent.push(Uint8Array.from(m)); for (const r of sim.handle(m) ?? []) { const raw = Uint8Array.from(r); queueMicrotask(() => { const a = def.answer(raw, ctx); for (const f of [...listeners]) f(raw); if (a) go(a); }); } };
  const client = { send: async (m) => go(m), request: (m, { match, timeout = 500 }) => new Promise((res, rej) => { const t = setTimeout(() => { listeners.delete(f); rej(new Error('no answer')); }, timeout); const f = (raw) => { if (match(null, raw)) { clearTimeout(t); listeners.delete(f); res({ raw }); } }; listeners.add(f); go(m); }) };
  const g = { ctx, client, setSlotName(o, b, i, n) { (ctx.names[o] ??= new Map()).set(`${b}:${i}`, n); } };
  return { sim, ctx, sent, go, client, transport: { on: (_e, f) => { listeners.add(f); return () => listeners.delete(f); }, output: true }, g, api: (d) => ({ g, data: d, send: (l) => asList(l).forEach(go), toast() {}, setData(x) { this.data = x; } }) };
}
const reset = () => { at.wave = { i: 0, w: 1 }; def._test.owner.clear(); def._test.patches.clear(); at.layer = { i: 0, l: 0 }; at.instrument = 0; };
const ends = (p) => { const { min, max } = paramRange(p); return p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max, Math.floor((min + max) / 2) || 0]; };

test('every setting reads what it writes, shows a text and leaves the others alone', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    const base = o.key === 'effect' ? X.held8(demoEffect()) : o.init(), groups = new Set(o.layout.map((l) => l.group)); let seen = 0;
    if (o.key === 'layer') base.set(P.setMap(base, [[20, 1], [40, 2], [60, 1], [87, 3]]));
    for (const p of o.params) {
      if (p.readOnly || view(p, base).hidden) continue;
      assert.ok(groups.has(p.group) && (!o.sections || o.sections.some((s) => s.key === p.section)), p.key); seen++;
      if (/^zone/.test(p.key)) continue;
      for (const v of ends(view(p, base))) {
        const d = Uint8Array.from(base); writeShown(d, p, v, CTX);
        assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); assert.notEqual(formatParam(view(p, d), v), '', p.key);
        if (o.key !== 'effect') for (const q of o.params) if (q !== p && !q.dynamic) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
      }
    }
    assert.ok(seen > 4, o.key);
  }
});

test('key zones: a zone moves its end, takes another wavesample, and the layer says it in 88 bytes', () => {
  const o = obj.layer; let d = P.setMap(o.init(), [[20, 1], [40, 2], [87, 3]]);
  assert.deepEqual(P.zones(d), [[0, 20, 1], [21, 40, 2], [41, 87, 3]]);
  writeShown(d, by(o, 'zone1top'), 30, CTX); assert.deepEqual(P.zones(d), [[0, 30, 1], [31, 40, 2], [41, 87, 3]]);
  writeShown(d, by(o, 'zone2top'), 35, CTX); assert.deepEqual(P.zones(d), [[0, 30, 1], [31, 35, 2], [36, 87, 3]]);
  writeShown(d, by(o, 'zone2wave'), 9, CTX); assert.equal(d[P.MAP + 2 * 33], 9);
  assert.ok(view(by(o, 'zone4wave'), d).hidden && !view(by(o, 'zone3wave'), d).hidden);
  const [head, data] = o.sendParam(by(o, 'zone2wave'), 9, d, CTX); assert.equal(E.parse(head).cmd, 0x0d); assert.deepEqual(E.parse(data).data, d);
});

test('live edits: one parameter message, with the unit\'s page and number', () => {
  reset(); at.wave = { i: 2, w: 5 }; def._test.owner.set('2:5', 1);
  const d = obj.wave.init(), send = (k, v) => { writeShown(d, by(obj.wave, k), v, CTX); return E.parse(asList(obj.wave.sendParam(by(obj.wave, k), v, d, CTX))[0]); };
  assert.deepEqual(send('cutoff1', 100), { ch: 0, cmd: 0x11, words: [2, 1, 5, 0x500 | by(obj.wave, 'cutoff1').cmd[1], 0, 100] });
  assert.deepEqual(send('pan', -5).words.slice(4), [0xfff, 0xffb]);
  assert.deepEqual(send('loopEnd', 70000).words.slice(4), [17, 368]);
  assert.throws(() => send('loopFine', 256), 'nothing goes over a wavesample that was not read');
  const own = obj.wave.init(); own[0xfb] = 9; def._test.hold(2, 5, own);
  const msgs = obj.wave.sendParam(by(obj.wave, 'loopFine'), 0, d, CTX).map(E.parse); assert.equal(msgs[1].data[0xfb], 9, 'the places read from the unit go back'); assert.deepEqual(msgs.slice(2).map((q) => q.words[3] >> 8), msgs.slice(2).map(() => 8));
  assert.equal(msgs[0].cmd, 0x0e); // the parameter command for it stops the unit
  const m = obj.instrument.init(); m[0x26] = 5; const l = obj.instrument.sendParam(by(obj.instrument, 'patch2l1'), 1, m, CTX);
  assert.deepEqual(l.map((x) => E.parse(x).words.slice(3)), [[0xa09, 0, 3], [0xa00, 0, 5], [0xa09, 0, 0]]);
  reset();
});

test('a layer that the patch leaves out: settings go by the block, or with patch 00 opened for them', async () => {
  reset(); const x = device(), I = x.sim.state.inst.get(1), sent = (l) => { for (const m of asList(l)) x.go(m); }; I.d[0x22] = 1; I.d[0x2e] = 1; // STRINGS C5 is on layer 2
  const d = await obj.wave.slots.fetch(x.api(), 1, 1), c = by(obj.wave, 'cutoff1'); writeShown(d, c, 77, CTX); const m = obj.wave.sendParam(c, 77, d, CTX); assert.equal(E.parse(m[0]).cmd, 0x0e); sent(m); assert.equal(I.waves.get(2)[0xb2], 77);
  const wm = by(obj.wave, 'waveModAmt'); writeShown(d, wm, 55, CTX); sent(obj.wave.sendParam(wm, 55, d, CTX)); assert.equal(readParam(I.waves.get(2), wm), 55, 'a setting stored behind the places goes with the block');
  writeShown(d, c, 78, CTX); sent(obj.wave.slots.store(1, 1, x.ctx, d)); assert.equal(I.waves.get(2)[0xb2], 78); assert.deepEqual([I.d[0x22], I.d[0x2e]], [1, 1], 'the patch and its mode are back');
  const e = await obj.layer.slots.fetch(x.api(), 1, 1), t = by(obj.layer, 'glideTime') ?? by(obj.layer, 'velLo'); writeShown(e, t, 9, CTX); const n = obj.layer.sendParam(t, 9, e, CTX); assert.equal(E.parse(n[0]).cmd, 0x0d); sent(n); assert.equal(readParam(I.layers.get(1), t), 9);
  def._test.patches.clear(); reset();
});

test('a layer delay above 4095 goes by the block: the parameter command has 12 bits for it', () => {
  const d = obj.layer.init(), p = by(obj.layer, 'delay'); writeShown(d, p, 4095, CTX); assert.equal(E.parse(asList(obj.layer.sendParam(p, 4095, d, CTX))[0]).cmd, 0x11);
  writeShown(d, p, 5000, CTX); const m = obj.layer.sendParam(p, 5000, d, CTX); assert.equal(m.length, 2); assert.equal(readParam(E.parse(m[1]).data, p), 5000);
});

test('blocks come with the handshake; names, stores and errors', async () => {
  reset(); const x = device(), o = obj.wave;
  const d = await o.slots.fetch(x.api(), 0, 1); assert.equal(P.getName(d), 'PIANO MID'); assert.equal(at.wave.w, 2);
  assert.deepEqual(x.sent.map((m) => m[4]), [3, 1, 5, 1], 'every header is answered once, its data is not');
  assert.equal(P.getName(await o.fetch(x.api())), 'PIANO MID');
  await assert.rejects(o.slots.fetch(x.api(), 0, 40), /empty/); await assert.rejects(o.slots.fetch(x.api(), 5, 0), /empty/);
  const names = []; await o.slots.scanBank(x.api(), 1, (i, n) => { names[i] = n; }); assert.deepEqual(names.filter(Boolean), ['STRINGS C3', 'STRINGS C5']);
  assert.equal(def._test.owner.get('1:2'), 1, 'its settings go through the layer it belongs to');
  // stored elsewhere: every setting but the sample's places and the name
  const e = Uint8Array.from(d); writeShown(e, by(o, 'cutoff1'), 33, CTX); writeShown(e, by(o, 'start'), 9, CTX); const was = Uint8Array.from(x.sim.state.inst.get(1).waves.get(2));
  for (const m of o.slots.store(1, 1, x.ctx, e)) x.go(m);
  assert.equal(await o.slots.stored(x.api(), 1, 1, e), true); assert.equal(await o.slots.stored(x.api(), 1, 0, e), false);
  const now = x.sim.state.inst.get(1).waves.get(2); assert.equal(now[0xb2], 33); assert.deepEqual(now.subarray(0xe6, 0x106), was.subarray(0xe6, 0x106)); assert.equal(P.getName(now), 'STRINGS C5');
  for (const p of o.params) if (!p.position) assert.equal(readParam(now, p), readParam(e, p), p.key);
  for (const [k, b, i] of [['layer', 1, 1], ['instrument', 0, 1]]) { const y = await obj[k].slots.fetch(x.api(), b, i); assert.equal(P.getName(y), k === 'layer' ? 'OCTAVE' : 'DEMO STRINGS'); }
  const n = P.setName(await obj.layer.fetch(x.api()), 'new name'); for (const m of obj.layer.nameField.send(n, x.ctx)) x.go(m); assert.equal(P.getName(x.sim.state.inst.get(1).layers.get(1)), 'NEW NAME');
  const inst = P.setName(await obj.instrument.fetch(x.api()), 'SECOND'); inst[0x24] = 6; inst[0x38] = 37; x.sim.state.inst.get(1).d[0x38] = 0xf5; await obj.instrument.actions[0].run(x.api(inst)); await new Promise((r) => setTimeout(r, 5));
  assert.equal(P.getName(x.sim.state.inst.get(1).d), 'SECOND'); for (const m of obj.instrument.sendAll.build(inst, x.ctx)) x.go(m); assert.equal(x.sim.state.inst.get(1).d[0x24], 6); assert.equal(x.sim.state.inst.get(1).d[0x38], 37, 'octave and semitone, whatever was there');
  reset();
});

test('tracks and system are read and written setting by setting', async () => {
  const x = device();
  for (const k of ['tracks', 'system']) {
    const o = obj[k], d = await o.fetch(x.api()); assert.equal(d.length, o.size);
    for (const p of o.params) if (!p.readOnly && !(p.track > 1)) { const v = ['clock', 'recSource'].includes(p.key) ? 0 : ends(p)[1]; writeShown(d, p, v, CTX); }
    for (const m of o.sendAll.build(d, x.ctx)) x.go(m);
    assert.deepEqual(await o.fetch(x.api()), d, k); assert.deepEqual(asList(o.fromSyx(o.toSyx(d, CTX)))[0] && o.params.map((p) => (p.readOnly ? 0 : readParam(o.fromSyx(o.toSyx(d, CTX)), p))), o.params.map((p) => (p.readOnly ? 0 : readParam(d, p))), k);
  }
  assert.deepEqual([...x.sim.state.params].filter(([q]) => /^[2-7]\/0,1$/.test(q)).map((q) => q[1]), [127, 127, 127, 127, 127, 127], 'a track without its instrument gets nothing');
  const d = obj.system.init(); writeShown(d, by(obj.system, 'clock'), 1, CTX); assert.ok(view(by(obj.system, 'tempo'), d).hidden && !obj.system.sendAll.build(d, CTX).some((m) => E.parse(m).words[3] === 0xb02), 'the tempo comes over MIDI: the unit takes none');
  assert.ok(!obj.system.sendAll.build(obj.system.init(), CTX).some((m) => [0xd05, 0xd12].includes(E.parse(m).words[3])), 'the base channel and SYS-EX are never changed');
});

test('the effect: named by its own record, sent back whole without the memory block\'s head', async () => {
  const x = device(), o = obj.effect, d = await o.fetch(x.api()), F = X.fieldsOf(d);
  assert.equal(o.name(d), 'DEMO REVERB'); assert.deepEqual(F.map((f) => f.label), ['VAR', 'BUS1 MIX', 'BUS2 MIX', 'DECAY TIME', 'DETUNE RATE', 'DETUNE AMT', 'LOW FREQ DECAY', 'PREDELAY TIME', 'MOD SRC1', 'DST1', 'MIN1', 'MAX1']);
  const p = (i) => o.params[i], v = (i) => view(p(i), d);
  assert.equal(v(0).options[2][1], '3 HALL'); assert.equal(formatParam(v(1), 64), '50'); assert.equal(v(7).max, 450); assert.ok(v(12).hidden);
  assert.equal(formatParam(v(10), 40), '31', 'MIN in the terms of its destination'); assert.match(v(3).help, /DST/);
  writeShown(d, p(9), 6, CTX); assert.deepEqual([readParam(d, p(10)), readParam(d, p(11)), v(11).max], [0, 450, 450], 'another destination: its whole range');
  writeShown(d, p(0), 1, CTX); writeShown(d, p(1), 77, CTX); const m = o.sendParam(p(1), 77, d, CTX); assert.deepEqual(E.parse(m[0]).words, [0, 0, 0, 0, 596]);
  for (const y of m) x.go(y); const back = await o.fetch(x.api()); assert.equal(readParam(back, p(1)), 77); assert.deepEqual(X.packed(back), X.packed(d)); assert.deepEqual(o.fromSyx(o.toSyx(d, CTX)).subarray(8), d.subarray(8));
  assert.equal(o.sendParam(p(1), 0, o.init(), CTX), null); assert.equal(o.sendAll.build(o.init(), CTX), null, 'nothing goes without a record of the unit');
});

test('the complete dump reads what is there and gives a library entry for each sound', async () => {
  const x = device(), steps = fullDumpSteps(def), r = await runFullDump({ transport: x.transport, client: x.client, ctx: x.ctx }, steps);
  assert.ok(steps.every((s) => s.entry)); const asked = x.sent.filter((m) => [3, 4, 5, 7, 0x31].includes(m[4])); assert.equal(asked.length, 8 + 3 + 5 + 1 + 1, 'only layers, wavesamples and tables that exist are asked for');
  const items = def.libraryItems(r.messages); assert.ok(items.find((i) => i.name === 'STRINGS C5').msgs.every((m) => { const q = E.parse(m).words; return q[3] >> 8 === 10 || q[1] === 1; })); assert.deepEqual(items.map((i) => i.object).sort(), ['effect', 'instrument', 'instrument', 'layer', 'layer', 'layer', 'system', 'table', 'tracks', 'wave', 'wave', 'wave', 'wave', 'wave']);
  assert.ok(items.some((i) => i.label === 'Instrument 2, wavesample 1' && i.name === 'STRINGS C3'));
  for (const m of r.messages) { assert.ok(def.recognise(m)); assert.doesNotMatch(def.describe(m), /undefined/); }
  // sent back: layers go, blocks that must fit the samples stay out with their data
  const go = r.messages.filter((m) => !def.skipOnSend(m)); assert.ok(go.length > 30 && go.every((m) => [0x0d, 0x11].includes(m[4]) || m.length === 326)); for (const m of items.flatMap((i) => i.msgs)) assert.equal(harmful(m), null);
});

test('harmful commands never leave; pauses; answers', () => {
  for (const c of [6, 0x0f, 0x17, 0x1a, 0x1c, 0x1d, 0x1f, 0x2f, 0x40, 0x41, 0x44]) assert.ok(def.neverSend(E.command(0, c, 0, 0, 1)) && def.skipOnSend(E.command(0, c, 0, 0, 1)), String(c));
  assert.match(harmful(E.param(0, 0, 0, 1, 8, 0x0a, 99)), /can stop the unit/); assert.equal(harmful(E.param(0, 0, 0, 1, 8, 0x18, 99)), null);
  assert.ok(def.gapAfter(E.param(0, 0, 0, 1, 1, 1, 1)) >= 30); assert.ok(def.gapAfter(E.command(0, 0x0e, 0, 0, 1)) >= 40);
  assert.deepEqual([...def.answer(E.command(3, 0x0e, 0, 0, 1), CTX)], [0xf0, 0x0f, 3, 3, 1, 0, 0, 0xf7]); assert.equal(def.answer(E.command(0, 1, 0), CTX), null);
});

test('pitch tables: read through a layer that plays them, sent back as exactly 200 bytes, never where the instrument has none', async () => {
  reset(); const x = device(), o = obj.table, { playersOf, evenSteps } = def._test; at.table = { i: 0, t: 0 }; P.tables.clear(); def._test.plays.clear();
  assert.equal(o.sendAll.build(o.init(), CTX), null, 'nothing goes before the unit was read'); assert.ok(o.warning());
  const d = await o.fetch(x.api(o.init())); assert.equal(d.length, 200); assert.equal(P.getName(d), 'DEMO STRETCH'); assert.deepEqual(playersOf(0, 0), [0]); assert.equal(o.warning(), null);
  const inst = Uint8Array.from(x.sim.state.inst.get(0).d); assert.deepEqual([...P.tablesOf(inst)], [0]);
  writeShown(d, by(o, 'k39note'), 72, CTX); writeShown(d, by(o, 'k39cents'), 36, CTX); assert.equal(P.pitchOf(d, 39), (72 << 9) | (46 << 2)); // 36 cents: the unit's own first step for it
  const m = o.sendParam(by(o, 'k39cents'), 36, d, CTX); assert.deepEqual(E.parse(m[0]).words.slice(0, 2), [0, 0]); assert.equal(E.parse(m[0]).cmd, 0x10); assert.equal(E.parse(m[1]).data.length, 200);
  m.forEach(x.go); await new Promise((r) => setTimeout(r, 5)); assert.deepEqual(x.sim.state.inst.get(0).tables.get(0), d); assert.deepEqual(x.sim.state.inst.get(0).d, inst);
  assert.equal(formatParam(by(o, 'k0note'), 9), 'KY9'); assert.equal(formatParam(by(o, 'k0note'), 61), 'C4+');
  // a table the instrument lacks: not sent to a layer, not offered, not written
  at.layer = { i: 0, l: 0 }; const l = await obj.layer.fetch(x.api(obj.layer.init())), choice = by(obj.layer, 'table'); assert.deepEqual(view(choice, l).options.map((q) => q[0]), [0, 1, 2]);
  l[0x22] = 7; assert.equal(E.parse(obj.layer.sendParam(choice, 7, l, CTX)[1]).data[0x22], 0); assert.equal(o.sendAll.build(d, CTX), null, 'the layer plays another one: read again first');
  at.table = { i: 1, t: 0 }; await assert.rejects(() => o.fetch(x.api(o.init())), /no pitch table/); assert.equal(o.slots.store(1, 0, CTX, d), null);
  assert.ok(def.skipOnSend(m[0]) && def.skipOnSend(m[1]), 'not from a file: the page finds the layer'); assert.ok(o.fromSyx(o.toSyx(d, CTX)));
  const e = evenSteps(o.init(), 0, 87, 39, 50); assert.equal(P.pitchOf(e, 40) - P.pitchOf(e, 39), 256); assert.equal(P.pitchOf(e, 39), 60 << 9);
});

test('settings that can stop the unit are never sent, and there is no Sample Dump Standard page', () => {
  const set = (page, n) => E.command(0, 0x11, 0, 0, 1, (page << 8) | n, 0, 1);
  for (const [page, n] of [[8, 0x0a], [0x0c, 0], [0x0c, 63]]) assert.ok(def.skipOnSend(set(page, n)), `${page} ${n}`);
  assert.ok(!def.skipOnSend(set(5, 1))); assert.equal(def.sds, false); // the OS ignores F0 7E
});

test('translator: the same unit keeps all, a sound from elsewhere brings filter, envelopes and LFO', () => {
  for (const o of def.objects.filter((q) => q.toCommon)) {
    const d = o.key === 'effect' ? X.held8(demoEffect()) : o.init(); if (o.params[3] && o.key !== 'effect') writeShown(d, o.params.find((p) => p.max > 40 && !p.position) ?? o.params[3], 7, CTX);
    const c = JSON.parse(JSON.stringify(o.toCommon(d))), r = o.fromCommon(c, o.init()); assert.deepEqual(r.data, d, o.key); assert.ok(r.report.mapped.length, o.key);
  }
  const o = obj.wave, base = o.init(), c = { model: 1, kind: 'patch', name: 'Warm', osc: [{ wave: 'saw' }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.4, envDepth: 0.5, env: { attack: 0.1, decay: 0.4, sustain: 0.3, release: 0.2 } }, amp: { level: 0.9, env: { attack: 0, decay: 0.2, sustain: 0.8, release: 0.5 } }, lfo: [{ wave: 'sine', rate: 0.5 }], pitch: { lfo1: 0.1 }, voice: { mode: 'mono', bendUp: 2 } };
  const { data: d, report } = o.fromCommon(c, base), g = (k) => readParam(d, by(o, k));
  assert.deepEqual([g('cutoff1'), g('cutoff2'), g('env1'), g('env2time1'), g('env3hard5'), g('lfoWave'), g('bend'), P.getName(d)], [75, 75, 64, 10, 102, 2, 2, 'WARM']);
  assert.ok(report.dropped.some((t) => /own sample/.test(t)) && report.dropped.some((t) => /Resonance/.test(t))); assert.deepEqual(d.subarray(0xe6, 0x106), base.subarray(0xe6, 0x106));
  for (const k of ['layer', 'instrument', 'tracks', 'effect']) assert.ok(obj[k].fromCommon({ model: 1, kind: 'performance', name: 'X', parts: [{ on: true, low: 21, high: 60, level: 0.5 }] }, obj[k].init()).report.dropped.length, k);
});
