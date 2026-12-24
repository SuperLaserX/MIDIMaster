// Ensoniq EPS-16 PLUS (js/devices/defs/ensoniq-eps16plus*.js over ensoniq-sampler*.js): what it has of its own besides the ASR-10's editor
// (tests/ensoniq-asr10.test.js). What the unit's own OS makes of the messages: ensoniq-eps16plus-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { default: def, harmful } = await import('../js/devices/defs/ensoniq-eps16plus.js'), E = await import('../js/devices/defs/ensoniq-eps-protocol.js'), { default: P } = await import('../js/devices/defs/ensoniq-eps16plus-params.js');
const { X, fw, effects, romEffects } = await import('../js/devices/defs/ensoniq-eps16plus-effect.js'), { demoEffect } = await import('../js/devices/defs/ensoniq-asr10-sim.js');
const { default: asr } = await import('../js/devices/defs/ensoniq-asr10.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const { fullDumpSteps, runFullDump } = await import('../js/devices/generic/fulldump.js');
const obj = Object.fromEntries(def.objects.map((o) => [o.key, o])), { at, disk } = def._test;
const by = (o, k) => o.params.find((p) => p.key === k), CTX = { deviceId: 0, channel: 0 }, view = (p, d) => ({ ...p, ...(p.dynamic?.(d, CTX) ?? {}) }), tick = () => new Promise((r) => setTimeout(r, 5));

/** An image in the ROM's form with 13 effects of our own (no program): their places in a table, not in their order. */
function image() {
  const b = new Uint8Array(0x10000), size = 1200, w = (o, v) => { for (let i = 0; i < 4; i++) b[o + i] = v >>> (24 - 8 * i); };
  for (let k = 0; k < 13; k++) { const d = demoEffect(), a = 0x2000 + size * ((k * 5) % 13); `OWN EFFECT ${String.fromCharCode(65 + k)}`.split('').forEach((c, i) => { d[0x0a + 2 * i] = c.charCodeAt(0); }); b.set(d, a); w(0x100 + 4 * k, 0xc00000 + a); }
  return b;
}
fw.use(romEffects(image()));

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
        if (o.key !== 'effect') for (const q of o.params) if (q !== p && !q.dynamic) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
      }
    }
    assert.ok(seen > 4, o.key);
  }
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

test('its own texts and choices; nothing of the ASR-10 is changed by them', () => {
  const t = (o, k) => view(by(obj[o], k), obj[o].init()).options.map((q) => q[1]).join('|');
  assert.equal(t('wave', 'out'), 'BUS1 JUST REVERB|BUS2 MORE REVERB|BUS3 ALSO REVERB|AUX1|ROTATE'); assert.equal(t('wave', 'lfoMode'), 'RESET OFF|RESET ON|HUMANIZE'); assert.equal(t('wave', 'env2mode'), 'NORMAL|CYCLE|REPEAT');
  assert.match(t('wave', 'volMod'), /^LFO\|RANDM\|ENV1\|ENV2\|PR\+VL\|VEL\|VEL 1\|VEL 2\|KBD/); assert.equal(t('system', 'clickOut'), 'BUS1|BUS2|BUS3|AUX1'); assert.equal(t('system', 'auxSw'), 'OFF|START/STOP|PATCH SEL');
  assert.deepEqual([paramRange(by(obj.wave, 'env1scale')).min, by(obj.layer, 'stereo'), by(obj.system, 'enterKey'), obj.effect], [0, undefined, undefined, obj.effect]); assert.equal(formatParam(by(obj.wave, 'root'), 21), 'A0');
  const low = obj.wave.init(); low[0xa0] = 12; assert.equal(formatParam(view(by(obj.wave, 'root'), low), 12), 'C0', 'a key the display lacks keeps its name');
  const a = Object.fromEntries(asr.objects.map((o) => [o.key, o])); assert.ok(a.effect && by(a.layer, 'stereo') && by(a.wave, 'out').options.length === 6 && asr._test.at !== at, 'each unit has its own state');
  assert.deepEqual(asList(obj.system.sendParam(by(obj.system, 'fxBus3'), 1, Object.assign(obj.system.init(), { [by(obj.system, 'fxBus3').offset]: 1 }), CTX)).map((m) => E.parse(m).words.slice(3)), [[0xd10, 0, 1]]);
});

test('the unit loads a part of its OS: a request waits, lost data goes again, nothing follows too soon', async () => {
  reset(); const x = device(), head = E.command(0, 0x0d, 0, 0, 0), data = E.dataMessage(0, obj.layer.init()), ans = (n) => def.answer(E.command(0, 1, n), CTX);
  assert.equal(P.getName(await obj.layer.fetch(x.api())), 'LAYER 1'); assert.ok(disk.warm); assert.ok(def.gapAfter(head) < 100);
  // it put that part out again: "wait", the data is refused, then the real answer
  def.gapAfter(head); assert.equal(ans(1), null); assert.ok(def.gapAfter(data) >= 5000); assert.equal(ans(0x17), null); assert.deepEqual(ans(0), data, 'the data again'); assert.equal(ans(0), null, 'once');
  def.gapAfter(head); ans(1); assert.ok(def.gapAfter(head) >= 3000, 'loading: long pauses'); assert.equal(ans(5), null); assert.ok(def.gapAfter(data) < 1000);
  reset(); assert.ok(def.gapAfter(head) >= 3000, 'nothing is known yet'); assert.equal(ans(0), null); assert.ok(def.gapAfter(head) < 100, 'it took it at once');
  assert.ok(asr.gapAfter(head) < 100, 'the ASR-10 has it all in memory'); assert.ok(def.unitSetup.some((u) => /OS disk/.test(u.name))); reset();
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
  for (const m of r.messages) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /EPS-16 PLUS/); assert.doesNotMatch(def.describe(m), /undefined/); } for (const m of items.flatMap((i) => i.msgs)) assert.equal(harmful(m), null);
  assert.ok(!(await run(5)).items.some((i) => i.object === 'table')); reset();
});

test('commands that create, delete, edit samples, press buttons or stop the unit never leave', () => {
  const ok = new Set([1, 3, 4, 5, 7, 8, 0x0c, 0x0d, 0x0e, 0x10, 0x11, 0x30]);
  for (let c = 0; c < 64; c++) assert.equal(!!def.neverSend(E.command(0, c, 0, 0, 1)), !ok.has(c), String(c)); assert.ok(def.neverSend(E.command(0, 0x40, 1)) && def.neverSend(E.command(0, 0x44, 1)));
  for (const [page, n] of [[8, 0x0a], [0x0c, 0], [0x0c, 63]]) assert.ok(def.skipOnSend(E.param(0, 0, 0, 1, page, n, 1)), `${page} ${n}`); assert.equal(harmful(E.param(0, 0, 0, 1, 8, 0x18, 99)), null); assert.equal(def.sds, false);
});

test('effects: from the user\'s own ROM image, as one file or two chips, in the unit\'s order; nothing else is one', async () => {
  const b = image(), chip = (k) => Uint8Array.from({ length: b.length / 2 }, (_, i) => b[2 * i + k]), own = romEffects(b); assert.equal(own.length, 13 * 1200);
  assert.deepEqual(await fw.read([{ name: 'rom.bin', bytes: b }]), own); assert.deepEqual(await fw.read([{ name: 'lower.u27', bytes: chip(1) }, { name: 'upper.u28', bytes: chip(0) }]), own);
  assert.equal(romEffects(new Uint8Array(0x20000)), null); await assert.rejects(fw.read([{ name: 'x.bin', bytes: new Uint8Array(0x10000).fill(7) }]), /no EPS-16 PLUS effects/);
  assert.deepEqual(effects().map(X.effectName), Array.from({ length: 13 }, (_, k) => `OWN EFFECT ${String.fromCharCode(65 + k)}`)); assert.deepEqual(fw.open(fw.pack(own)), own); assert.ok(def.files.some((f) => f.kind === fw.kind));
  fw.clear(); try { assert.match(obj.effect.warning(), /ROM image/); const d = obj.effect.init(); assert.ok(obj.effect.params.every((p) => view(p, d).hidden)); assert.deepEqual(obj.effect.toSyx(d, CTX), []); } finally { fw.use(own); } assert.equal(obj.effect.warning(), null);
});

test('effects: chosen, edited, sent whole after a question and a look for an instrument; never fetched, never from a file', async () => {
  reset(); const x = device(), o = obj.effect, d = o.init(), [send, rom] = o.actions, which = by(o, 'which'); assert.ok(o.notLive && !o.fetch && !o.sendParam && !o.sendAll); assert.equal(o.name(d), 'OWN EFFECT A');
  writeShown(d, which, 4, CTX); assert.equal(o.name(d), 'OWN EFFECT E'); assert.equal(view(which, d).options[4][1], 'ROM-05 OWN EFFECT E'); assert.equal(view(which, d).options.length, 13); writeShown(d, by(o, 'f2'), 99, CTX);
  let asked = ''; const api = x.api(d); api.confirm = async (_t, q) => { asked = q; return false; }; await send.run(api); assert.match(asked, /bank effect.*OWN EFFECT E.*FX=BANK/); assert.equal(x.sent.length, 0, 'not without a yes');
  await send.run(x.api(d)); await tick(); const cmds = x.sent.map((m) => E.parse(m)), at30 = cmds.findIndex((p) => p.cmd === 0x30); assert.equal(cmds[0].cmd, 3, 'an instrument is read first: that takes the unit off its effect page'); assert.deepEqual(cmds[at30].words, [0, 0, 0, 0, 596]); assert.deepEqual(cmds[at30 + 1].data, X.packed(d)); assert.deepEqual(x.sim.state.effect.subarray(8, 1200), d.subarray(8, 1200));
  const n = x.sent.length; x.sim.state.inst.clear(); await assert.rejects(send.run(x.api(d)), /Load an instrument/); assert.ok(!x.sent.slice(n).some((m) => m[4] === 0x30)); await assert.rejects(send.run(x.api(new Uint8Array(o.size))), /Select an effect/);
  assert.ok(def.skipOnSend(cmds.length && x.sent[at30])); assert.ok(def.skipOnSend(x.sent[at30 + 1]), 'its data with it'); const back = o.fromSyx(o.toSyx(d, CTX)); assert.equal(o.name(back), 'OWN EFFECT E'); assert.equal(readParam(back, by(o, 'f2')), readParam(d, by(o, 'f2')));
  assert.ok(!fullDumpSteps(def).some((s) => /ffect/.test(s.label)) && !def.requests.some((r) => /ffect/.test(r.label))); const y = x.api(Uint8Array.from(d)); rom.run(y); assert.deepEqual(y.data, effects()[4]); reset();
});

test('translator: the same unit keeps all; the ASR-10 takes a sound over the shared model', () => {
  for (const o of def.objects.filter((q) => q.toCommon)) { const d = o.init(); writeShown(d, o.params.find((p) => p.max > 40 && !p.position) ?? o.params[3], 7, CTX); const c = JSON.parse(JSON.stringify(o.toCommon(d))), r = o.fromCommon(c, o.init()); assert.deepEqual(r.data, d, o.key); }
  const o = obj.wave, d = o.init(); for (const [k, v] of Object.entries({ cutoff1: 75, env2time1: 10, volMod: 5, volModAmt: 64, lfoRate: 50 })) writeShown(d, by(o, k), v, CTX);
  const aw = asr.objects.find((q) => q.key === 'wave'), r = aw.fromCommon(o.toCommon(d), aw.init()), g = (k) => readParam(r.data, by(aw, k)); assert.deepEqual([g('cutoff1'), g('env2time1'), g('volMod'), g('volModAmt'), g('lfoRate')], [75, 10, 6, 64, 50], 'VEL has another number there');
});
