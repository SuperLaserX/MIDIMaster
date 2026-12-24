// Ensoniq EPS and EPS-M (js/devices/defs/ensoniq-eps*.js over ensoniq-sampler*.js): what they have of their own besides the ASR-10's editor
// (tests/ensoniq-asr10.test.js). What the unit's own OS makes of the messages: ensoniq-eps-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { default: def, harmful } = await import('../js/devices/defs/ensoniq-eps.js'), E = await import('../js/devices/defs/ensoniq-eps-protocol.js'), { default: P } = await import('../js/devices/defs/ensoniq-eps-params.js');
const { default: rack } = await import('../js/devices/defs/ensoniq-epsm.js'), { default: plus } = await import('../js/devices/defs/ensoniq-eps16plus.js');
const { default: asr } = await import('../js/devices/defs/ensoniq-asr10.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const { fullDumpSteps, runFullDump } = await import('../js/devices/generic/fulldump.js');
const obj = Object.fromEntries(def.objects.map((o) => [o.key, o])), { at, disk } = def._test;
const by = (o, k) => o.params.find((p) => p.key === k), CTX = { deviceId: 0, channel: 0 }, view = (p, d) => ({ ...p, ...(p.dynamic?.(d, CTX) ?? {}) }), tick = () => new Promise((r) => setTimeout(r, 5));

/** The editor's side over the simulator: requests, the "taken" the unit waits for (def.answer), names. */
function device() {
  const sim = def.simulate(), ctx = { ...CTX, names: {} }, sent = [], listeners = new Set();
  const go = (m) => { sent.push(Uint8Array.from(m)); for (const r of sim.handle(m) ?? []) { const raw = Uint8Array.from(r); queueMicrotask(() => { const a = def.answer(raw, ctx); for (const f of [...listeners]) f(raw); if (a) go(a); }); } };
  const client = { send: async (m) => go(m), request: (m, { match, timeout = 500 }) => new Promise((res, rej) => { const t = setTimeout(() => { listeners.delete(f); rej(new Error('no answer')); }, timeout); const f = (raw) => { if (match(null, raw)) { clearTimeout(t); listeners.delete(f); res({ raw }); } }; listeners.add(f); go(m); }) };
  const g = { ctx, client, setSlotName(o, b, i, n) { (ctx.names[o] ??= new Map()).set(`${b}:${i}`, n); } };
  return { sim, ctx, sent, go, client, transport: { on: (_e, f) => { listeners.add(f); return () => listeners.delete(f); }, output: true }, g, api: (d) => ({ g, data: d, send: (l) => asList(l).forEach(go), toast() {}, setData(x) { this.data = x; }, confirm: async () => true }) };
}
const reset = () => { Object.assign(disk, { loading: 0, warm: false, asked: false, lost: null }); at.wave = { i: 0, w: 1 }; def._test.owner.clear(); def._test.patches.clear(); at.layer = { i: 0, l: 0 }; at.instrument = 0; };
const ends = (p) => { const { min, max } = paramRange(p); return p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max, Math.floor((min + max) / 2) || 0]; };

test('every setting reads what it writes, shows a text and leaves the others alone', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    const base = o.init(), groups = new Set(o.layout.map((l) => l.group)); let seen = 0;
    if (o.key === 'layer') base.set(P.setMap(base, [[20, 1], [40, 2], [60, 1], [87, 3]]));
    for (const p of o.params) {
      if (p.readOnly || view(p, base).hidden) continue;
      assert.ok(groups.has(p.group) && (!o.sections || o.sections.some((s) => s.key === p.section)), p.key); seen++;
      if (/^zone/.test(p.key)) continue;
      for (const v of ends(view(p, base))) {
        const d = Uint8Array.from(base); writeShown(d, p, v, CTX);
        assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); assert.notEqual(formatParam(view(p, d), v), '', p.key);
        for (const q of o.params) if (q !== p && !q.dynamic) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
      }
    }
    assert.ok(seen > 4, o.key);
  }
});

test('tracks and system are read and written setting by setting', async () => {
  const x = device();
  for (const k of ['tracks', 'system']) {
    const o = obj[k], d = await o.fetch(x.api()); assert.equal(d.length, o.size);
    for (const p of o.params) if (!p.readOnly && !(p.track > 1)) { const v = ['clock'].includes(p.key) ? 0 : ends(p)[1]; writeShown(d, p, v, CTX); }
    for (const m of o.sendAll.build(d, x.ctx)) x.go(m);
    assert.deepEqual(await o.fetch(x.api()), d, k); assert.deepEqual(asList(o.fromSyx(o.toSyx(d, CTX)))[0] && o.params.map((p) => (p.readOnly ? 0 : readParam(o.fromSyx(o.toSyx(d, CTX)), p))), o.params.map((p) => (p.readOnly ? 0 : readParam(d, p))), k);
  }
  assert.deepEqual([...x.sim.state.params].filter(([q]) => /^[2-7]\/0,1$/.test(q)).map((q) => q[1]), [127, 127, 127, 127, 127, 127], 'a track without its instrument gets nothing');
  const d = obj.system.init(); writeShown(d, by(obj.system, 'clock'), 1, CTX); assert.ok(view(by(obj.system, 'tempo'), d).hidden && !obj.system.sendAll.build(d, CTX).some((m) => E.parse(m).words[3] === 0xb02), 'the tempo comes over MIDI: the unit takes none');
  assert.ok(!obj.system.sendAll.build(obj.system.init(), CTX).some((m) => [0xc00, 0xc05].includes(E.parse(m).words[3])), 'the base channel and SYS-EX are never changed');
});

test('its own texts, choices and numbers', () => {
  const t = (o, k) => view(by(obj[o], k), obj[o].init()).options.map((q) => q[1]).join('|'), cmd = (o, k) => by(obj[o], k).cmd.join();
  assert.match(t('wave', 'pan'), /^\*-------\|-\*------.*-------\*\|SOLO OUT 1\|.*SOLO OUT 8\|RANDOM PAN\|KEYBOARD$/); assert.match(t('tracks', 't1pan'), /^WAVESAMPLE\|\*-------/); assert.equal(t('wave', 'waveMod'), 'OFF|LOOP|START|BOTH'); assert.equal(t('layer', 'glide'), 'OFF|MONO|PEDAL');
  assert.equal(t('wave', 'env1curve'), 'OFF|ON'); assert.equal(t('instrument', 'status'), 'BOTH|LOCAL|MIDI'); assert.equal(paramRange(by(obj.wave, 'cutoff1')).max, 127); assert.equal(t('system', 'countoff'), 'OFF|QUIET|CLICK');
  assert.deepEqual(['tune', 'loopFind', 'baseChannel', 'sysex', 'xctrl', 'clock'].map((k) => cmd('system', k)), ['13,2', '13,8', '12,0', '12,5', '12,8', '11,4']);
  for (const [o, k] of [['wave', 'out'], ['wave', 'boost'], ['wave', 'panMod'], ['layer', 'delay'], ['layer', 'stereo'], ['instrument', 'patchMode'], ['instrument', 'octave'], ['tracks', 't1channel'], ['system', 'recSource']]) assert.equal(by(obj[o], k), undefined, k);
  assert.ok(!obj.effect && !obj.tracks.multi && plus.objects.some((o) => o.key === 'effect') && plus.objects.find((o) => o.key === 'tracks').multi);
  // choices come as their numbers, not in the upper bits
  assert.equal(E.paramValue(E.parse(E.param(0, 0, 0, 1, 7, 1, 5)), by(obj.wave, 'lfoWave').listed), 5);
  // the rack has a setting of its own where the keyboard has TOUCH
  const sys = rack.objects.find((o) => o.key === 'system'); assert.ok(!by(sys, 'touch') && by(obj.system, 'touch') && !by(obj.system, 'multiCtrl')); assert.deepEqual(by(sys, 'multiCtrl').options, [[0, 'ON'], [1, 'OFF']]); assert.equal(sys.init().length, sys.size); assert.ok(rack._test.at !== at); assert.match(rack.describe(E.command(0, 3, 0)), /EPS-M/);
});

test('patches: controller 70 chooses the one that a setting reaches; a unit that does not follow keeps its 00 patch', async () => {
  reset(); const x = device(), o = obj.instrument, d = await o.fetch(x.api()), I = x.sim.state.inst.get(0), bits = () => [0x22, 0x24, 0x26, 0x28].map((k) => I.d[k]);
  writeShown(d, by(o, 'patch2l4'), 1, CTX); const msgs = o.sendParam(by(o, 'patch2l4'), 1, d, x.ctx); assert.deepEqual(msgs.filter((m) => m[0] === 0xb0).map((m) => [...m]), [[0xb0, 70, 64], [0xb0, 70, 0]]);
  msgs.forEach(x.go); assert.deepEqual(bits(), [1, 1, 9, 1]); msgs.filter((m) => m[0] !== 0xb0).forEach(x.go); assert.deepEqual(bits(), [1, 1, 9, 1], 'without the controller the 00 patch gets its own back');
  for (const [k, v] of [[0, 3], [1, 5], [2, 9], [3, 0x81]]) d[0x22 + 2 * k] = v; for (const m of o.sendAll.build(d, x.ctx)) x.go(m); assert.deepEqual(bits(), [3, 5, 9, 0x81]);
  assert.deepEqual([0x22, 0x24, 0x26, 0x28].map((k) => o.fromSyx(o.toSyx(d, CTX))[k]), [3, 5, 9, 0x81]);
  // a layer that one of the patches leaves out: the 00 patch is opened for its settings and set back
  const f = by(obj.wave, 'cutoff1'), w = await obj.wave.slots.fetch(x.api(), 1, 1); x.sim.state.inst.get(1).d[0x22] = 1; await obj.instrument.slots.fetch(x.api(), 0, 1); def._test.owner.set('1:2', 1); writeShown(w, f, 44, CTX);
  const s = obj.wave.slots.store(1, 1, x.ctx, w); s.forEach(x.go); assert.equal(x.sim.state.inst.get(1).waves.get(2)[0xb2], 44); assert.equal(x.sim.state.inst.get(1).d[0x22], 1); reset();
});

test('changed settings of an instrument are put in place before a block goes to it', () => {
  reset(); const blocks = (m) => asList(m).map((q) => E.parse(q)).filter((p) => p?.cmd).map((p) => p.cmd), l = obj.layer, d = l.init(), get = E.command(0, 3, 0);
  def.gapAfter(get); assert.deepEqual(blocks(l.slots.store(0, 0, CTX, d)), [0x0d]); def.gapAfter(E.param(0, 0, 0, 1, 10, 3, 5)); assert.deepEqual(blocks(l.slots.store(0, 0, CTX, d)), [3, 0x0d]); assert.deepEqual(blocks(l.slots.store(1, 0, CTX, d)), [0x0d], 'only that instrument');
  Object.assign(disk, { warm: true }); assert.ok(def.gapAfter(get) >= 3000, 'its answer has time to come, from the disk too'); assert.ok(def.gapAfter(get) < 100); assert.deepEqual(blocks(l.slots.store(0, 0, CTX, d)), [0x0d]); assert.ok(!l.toSyx(d, CTX).some((m) => E.parse(m).cmd === 3), 'a file holds the layer alone'); reset();
});

test('the unit loads a part of its OS: a request waits, lost data goes again, nothing follows too soon', async () => {
  reset(); const x = device(), head = E.command(0, 0x0d, 0, 0, 0), data = E.dataMessage(0, obj.layer.init()), ans = (n) => def.answer(E.command(0, 1, n), CTX);
  assert.equal(P.getName(await obj.layer.fetch(x.api())), 'LAYER 1'); assert.ok(disk.warm); assert.ok(def.gapAfter(head) < 100);
  // it put that part out again: "wait", the data is refused, then the real answer
  def.gapAfter(head); assert.equal(ans(1), null); assert.ok(def.gapAfter(data) >= 5000); assert.equal(ans(0x17), null); assert.deepEqual(ans(0), data, 'the data again'); assert.equal(ans(0), null, 'once');
  def.gapAfter(head); ans(1); assert.ok(def.gapAfter(head) >= 3000, 'loading: long pauses'); assert.equal(ans(5), null); assert.ok(def.gapAfter(data) < 1000);
  reset(); assert.ok(def.gapAfter(head) >= 3000, 'nothing is known yet'); assert.equal(ans(0), null); assert.ok(def.gapAfter(head) < 100, 'it took it at once');
  // "1" is also its answer to a question for a wavesample of another layer: that is no loading
  ans(0); def.gapAfter(E.askParam(0, 0, 1, 1, 5, 1)); ans(1); assert.ok(def.gapAfter(head) < 100); assert.ok(def.unitSetup.some((u) => /OS disk/.test(u.name))); reset();
});

test('pitch tables: only the one open on the unit; never sent when another one, or none of the instrument, is open', async () => {
  reset(); const x = device(), o = obj.table, [send] = o.actions, I = x.sim.state.inst; at.table = { i: 0, t: 0 }; assert.ok(o.notLive && !o.sendParam && !o.sendAll && !o.slots && o.mainlib === false);
  const d = await o.fetch(x.api()); assert.equal(P.getName(d), 'DEMO STRETCH'); assert.equal(d.length, 200); const inst = Uint8Array.from(I.get(0).d);
  writeShown(d, by(o, 'k39note'), 72, CTX); await send.run(x.api(d)); await tick(); assert.deepEqual(I.get(0).tables.get(0), d); assert.equal(x.sent.at(-1).length, 305, 'exactly 200 bytes'); writeShown(d, by(o, 'k39note'), 73, CTX); await send.run(x.api(d)); await tick(); assert.deepEqual(I.get(0).tables.get(0), d, 'and again');
  x.sim.state.open = 3; const n = x.sent.length; await assert.rejects(send.run(x.api(d)), /Open the pitch table/); await assert.rejects(o.fetch(x.api()), /Command, Pitch/); assert.ok(!x.sent.slice(n).some((m) => m[4] === 0x10)); assert.deepEqual(I.get(0).d, inst);
  const other = o.init(); I.get(0).tables.set(3, other); await assert.rejects(send.run(x.api(d)), /not the one open/); assert.deepEqual(I.get(0).tables.get(3), other);
  at.table = { i: 1, t: 0 }; await assert.rejects(o.fetch(x.api()), /has no pitch table/); await assert.rejects(send.run(x.api(d)), /Get the table/); assert.deepEqual([...paramRange(by(o, 'k0note')).options ?? by(o, 'k0note').options].length, 88);
  assert.ok(def.skipOnSend(E.command(0, 0x10, 0, 0, 0)), 'not from a file'); at.table = { i: 0, t: 0 }; reset();
});

test('the complete dump gives a library entry for each sound; a wrong table stays out', async () => {
  reset(); const run = async (open) => { const x = device(); x.sim.state.open = open; const r = await runFullDump({ transport: x.transport, client: x.client, ctx: x.ctx }, fullDumpSteps(def)); return { r, items: def.libraryItems(r.messages) }; };
  const { r, items } = await run(0); assert.deepEqual(items.map((i) => i.object).sort(), ['instrument', 'instrument', 'layer', 'layer', 'layer', 'system', 'table', 'tracks', 'wave', 'wave', 'wave', 'wave', 'wave']);
  { const x = device(); x.sim.state.params.set('0/12,3', 2); const s = await runFullDump({ transport: x.transport, client: x.client, ctx: x.ctx }, fullDumpSteps(def)), d = def.libraryItems(s.messages).find((i) => i.object === 'system').data; assert.equal(readParam(d, by(obj.system, 'inMode')), 2, 'the MIDI page is in it'); }
  for (const m of r.messages) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /Ensoniq EPS /); assert.doesNotMatch(def.describe(m), /undefined/); } for (const m of items.flatMap((i) => i.msgs)) assert.equal(harmful(m), null);
  assert.ok(!(await run(5)).items.some((i) => i.object === 'table')); reset();
});

test('commands that create, delete, edit samples, press buttons or stop the unit never leave', () => {
  const ok = new Set([1, 3, 4, 5, 7, 8, 0x0c, 0x0d, 0x0e, 0x10, 0x11]);
  for (let c = 0; c < 64; c++) assert.equal(!!def.neverSend(E.command(0, c, 0, 0, 1)), !ok.has(c), String(c)); assert.ok(def.neverSend(E.command(0, 0x40, 1)) && def.neverSend(E.command(0, 0x44, 1)));
  for (const c of [0x09, 0x0b, 0x13, 0x14, 0x30, 0x3f]) assert.match(harmful(E.command(0, c)), /stops the unit/); assert.ok(def.skipOnSend(E.param(0, 0, 0, 1, 8, 0x0a, 1))); assert.equal(harmful(E.param(0, 0, 0, 1, 8, 0x18, 99)), null); assert.equal(def.sds, false);
});

test('translator: the EPS-M keeps all of the EPS; the ASR-10 takes a sound over the shared model and gives one back', () => {
  for (const o of def.objects.filter((q) => q.toCommon)) { const d = o.init(); writeShown(d, o.params.find((p) => p.max > 40 && !p.position) ?? o.params[3], 7, CTX); const c = JSON.parse(JSON.stringify(o.toCommon(d))), r = rack.objects.find((q) => q.key === o.key).fromCommon(c, o.init()); assert.deepEqual(r.data, d, o.key); }
  const o = obj.wave, d = o.init(); assert.equal(o.toCommon(d).amp.pan, 'manual'); for (const [k, v] of Object.entries({ cutoff1: 64, env2time1: 10, volMod: 5, volModAmt: 64, lfoRate: 50 })) writeShown(d, by(o, k), v, CTX);
  const aw = asr.objects.find((q) => q.key === 'wave'), r = aw.fromCommon(o.toCommon(d), aw.init()), g = (k) => readParam(r.data, by(aw, k)); assert.deepEqual([g('cutoff1'), g('env2time1'), g('volMod'), g('volModAmt'), g('lfoRate')], [76, 10, 6, 64, 50], 'its filter goes to 150, VEL has another number');
  const b = o.fromCommon(aw.toCommon(r.data), o.init()).data; assert.equal(readParam(b, by(o, 'cutoff1')), 64);
  const t = obj.tracks, m = t.init(); writeShown(m, by(t, 't2pan'), 1, CTX); writeShown(m, by(t, 't3pan'), 8, CTX); const c = t.toCommon(m); assert.deepEqual(c.parts.slice(0, 3).map((p) => p.pan), [0, -1, 1]); delete c.extra; assert.deepEqual([...t.fromCommon(c, t.init()).data], [...m]);
});
