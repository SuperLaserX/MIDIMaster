// JP-08, JU-06, JX-03 (js/devices/defs/roland-boutique-*.js): the definition, its messages, the demo unit behind the app's own
// client, the complete dump, files and the translators. tests/roland-<id>-emu.test.js checks the same messages against the
// units' own operating system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { LoopbackTransport } from '../../js/core/midi/loopback.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { generatorOf } from '../../js/devices/generic/generator.js';
import { deviceFamily } from '../../js/devices/families.js';
import { COMMON_MODEL } from '../../js/core/mainlib/common.js';
import { makeBoutique } from '../../js/devices/defs/roland-boutique-common.js';

const SHAPE = {
  jp08: { name: 'JP-08', model: 0x1c, size: 190, settings: 45, cutoff: [0x02, 0x02], banks: 1, per: 64, first: '11', last: '88' },
  ju06: { name: 'JU-06', model: 0x1d, size: 154, settings: 32, cutoff: [0x08, 0x02], banks: 1, per: 64, first: '11', last: '88' },
  jx03: { name: 'JX-03', model: 0x1e, size: 170, settings: 40, cutoff: [0x0d, 0x04], banks: 4, per: 16, first: 'A1', last: 'D16' },
};
const list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o);
const sum = (b) => (128 - (b.reduce((a, v) => a + v, 0) & 127)) & 127;

export function runDemo(which) {
  const def = makeBoutique(which), S = SHAPE[which], [patch, panel] = def.objects, X = def._test, jp = which === 'jp08';
  const settings = patch.params.filter((p) => p.group !== 'Name'), P = (k) => patch.params.find((p) => p.key === k);
  /** The editor's side as the module wires it: the demo unit behind the client's queue. */
  function open() {
    const t = new LoopbackTransport({ sysex: '41', model: S.name }, def), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 1e6 });
    const ctx = { channel: 0, loaded: new Set(), data: {} }, all = [];
    t.on('sysex', (raw) => all.push(raw));
    const send = async (out) => { for (const m of list(out)) await client.send(Uint8Array.from(m)); await client.drain?.(); };
    return { t, sim: t.sim, client, ctx, all, send, api: { g: { client, objectData: ctx.data }, ctx } };
  }
  const changed = (base, o) => { const d = Uint8Array.from(base); for (const [k, v] of Object.entries(o)) writeParam(d, P(k), v); return d; };

  test(`${S.name}: the definition`, () => {
    assert.equal(patch.size, S.size); assert.equal(settings.length, S.settings); assert.equal(patch.init().length, S.size);
    assert.deepEqual(def.sysex, { manufacturer: [0x41], model: [0, 0, 0, S.model], deviceIdDefault: 0x10 }); assert.equal(def.deviceId, false);
    assert.deepEqual(def.identity, { family: [S.model, 3], model: [0, 0] });
    assert.equal(deviceFamily({ id: `roland-${which}`, maker: 'Roland', model: S.name }), 'va');
    // every setting is on a card, once, with a text for every list
    const laid = patch.layout.flatMap((c) => c.rows.flatMap((r) => r.keys));
    assert.deepEqual([...laid].sort(), settings.map((p) => p.key).sort()); assert.equal(new Set(laid).size, laid.length);
    for (const p of settings) {
      assert.ok(p.label && p.group, p.key); assert.equal(readParam(patch.init(), p) >= p.min && readParam(patch.init(), p) <= p.max, true, p.key);
      if (p.options) assert.deepEqual(p.options.map(([v]) => v), p.options.map((_, i) => i), p.key); else assert.ok(['fader', 'knob'].includes(p.control), p.key);
    }
    assert.equal(patch.name(patch.init()), 'INIT PATCH'); assert.equal(patch.nameField.length, 16); assert.ok(patch.nameField.help);
    assert.equal(patch.name(patch.nameField.set(patch.init(), 'Abc ~ 16 letters')), 'Abc ~ 16 letters');
    assert.ok(generatorOf(patch)); assert.equal(generatorOf(panel), null);
    assert.equal(patch.slots.banks.length, S.banks); assert.equal(patch.slots.count, S.per); assert.deepEqual([patch.slots.slotLabel(0, 0), patch.slots.slotLabel(S.banks - 1, S.per - 1)], [S.first, S.last]);
    assert.equal(def.unitSetup.length, 1); assert.ok(def.coverage.includes('not on hardware'));
    assert.deepEqual(panel.params.map((p) => p.key), [...(jp ? ['keyMode', 'part'] : []), 'octave', 'hold', 'volume']);
    assert.equal(!!patch.target, jp);
  });

  test(`${S.name}: messages`, () => {
    const ctx = { channel: 3, deviceId: 0x55 }, d = changed(patch.init(), { cutoff: 0xa5 }), body = [3, 0, ...S.cutoff, 0x0a, 0x05];
    assert.deepEqual(Array.from(P('cutoff').send(0xa5, ctx, d)), [0xf0, 0x41, 0x10, 0, 0, 0, S.model, 0x12, ...body, sum(body), 0xf7], 'two nibbles, device ID 10h whatever the page has');
    const whole = patch.sendAll.build(d, ctx); assert.equal(whole.length, X.patch.parts.length); assert.ok(whole.every((m) => def.recognise(Uint8Array.from(m)) && m[8] === 3 && m.length <= 128 + 14));
    assert.deepEqual(patch.fromSyx(list(whole).map((m) => Uint8Array.from(m))), d); assert.deepEqual(patch.fromSyx([Uint8Array.from(patch.toSyx(d, ctx))].flatMap(split)), d);
    const stored = patch.slots.store(S.banks - 1, 2, ctx, d); assert.ok(stored.every((m) => m[8] === 4 && m[9] === (S.banks - 1) * S.per + 2)); assert.deepEqual(patch.fromSyx(stored.map((m) => Uint8Array.from(m))), d);
    assert.deepEqual(patch.slots.recall(1, 2, ctx), [0xc3, S.per + 2]);
    // a message from the unit changes the page it belongs to, and only that
    const heard = Uint8Array.from(P('cutoff').send(0x11, ctx, changed(d, { cutoff: 0x11 })));
    assert.equal(readParam(patch.receive(heard, d), P('cutoff')), 0x11); assert.equal(panel.receive(heard, panel.init()), null);
    const vol = Uint8Array.from(panel.sendParam(panel.params.find((p) => p.key === 'volume'), 0x9c, Uint8Array.from([4, 0, 0, 0, 9, 12]), ctx));
    assert.deepEqual(Array.from(vol), [0xf0, 0x41, 0x10, 0, 0, 0, S.model, 0x12, 2, 0, 0, 0, 9, 12, sum([2, 9, 12]), 0xf7]); assert.equal(patch.receive(vol, d), null); assert.deepEqual(Array.from(panel.receive(vol, panel.init())), [4, 0, 0, 0, 9, 12]);
    assert.deepEqual(panel.fromSyx(list(panel.sendAll.build(Uint8Array.from([7, 1, 0, 0, 3, 4]), ctx)).map((m) => Uint8Array.from(m))), Uint8Array.from([7, 1, 0, 0, 3, 4]));
    // what the monitor says
    assert.equal(def.describe(heard), `${S.name} Patch being played: VCF ${P('cutoff').label} 17`); assert.equal(def.describe(Uint8Array.from(stored[0])), `${S.name} Patch ${patch.slots.slotLabel(S.banks - 1, 2)}`);
    assert.equal(def.describe(Uint8Array.from([0xf0, 0x41, 0x10, 0, 0, 0, S.model, 0x11, 1, 0x10, 0, 0, 0, 0, 0, 4, 0x6b, 0xf7])), `${S.name} request: Panel settings`);
    assert.equal(def.describe(Uint8Array.from([0xf0, 0x41, 0x10, 0, 0, 0, 0x7f, 0x12, 3, 0, 0, 0, 0, 0x7d, 0xf7])), null);
    const bad = Uint8Array.from(heard); bad[bad.length - 2] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.isOwn(bad), true); assert.equal(def.isRequest(heard), false);
    // only addresses of the unit's table go out of a library (it ignores any other)
    const to = (...a) => Uint8Array.from([0xf0, 0x41, 0x10, 0, 0, 0, S.model, 0x12, ...a, 1, sum([...a, 1]), 0xf7]);
    for (const m of [...whole, ...stored, vol, heard]) assert.equal(def.skipOnSend(Uint8Array.from(m)), null);
    for (const a of [[7, 0, 0, 0], [0x10, 0, 0, 0], [0, 0, 0, 0], [3, 0, 0x14, 0], [4, 0x40, 0, 0], [3, 0, S.cutoff[0], S.cutoff[1] + 1], [5, 0, 0x13, 0], [2, 0, 0, 3]]) assert.ok(def.skipOnSend(to(...a)), a.join(' '));
    assert.equal(def.skipOnSend(Uint8Array.from([0xf0, 0x43, 0x10, 0, 0xf7])), null, 'not its message');
    // pauses: a stored block, another message of its own, a program change, a note
    assert.deepEqual([def.gapAfter(stored[0], ctx), def.gapAfter(heard, ctx), def.gapAfter([0xc0, 1], ctx), def.gapAfter([0x90, 60, 100], ctx)], [20, 5, 60, 0]);
  });

  test(`${S.name}: the demo unit behind the app's client: read, edit, store, play`, async () => {
    const x = open(), st = x.sim.state;
    const raw = await x.client.identity(0x7f, 500); assert.deepEqual(Array.from(raw), [0xf0, 0x7e, 0x10, 6, 2, 0x41, S.model, 3, 0, 0, 0, 2, 0, 0, 0xf7]);
    const d = await patch.fetch(x.api); assert.deepEqual(d, st.temp); assert.equal(x.all.length, X.patch.parts.length + 1);
    const p = P('cutoff'), v = readParam(d, p) === 200 ? 100 : 200; writeParam(d, p, v); await x.send(p.send(v, x.ctx, d)); assert.equal(readParam(st.temp, p), v);
    const named = patch.nameField.set(d.slice(), 'Demo patch'); await x.send(patch.nameField.send(named, x.ctx, d)); assert.equal(patch.name(st.temp), 'Demo patch');
    // store, read back with its name, the others stay
    const before = st.patches.map((m) => m.slice()), b = S.banks - 1, i = 3, n = b * S.per + i;
    await x.send(patch.slots.store(b, i, x.ctx, named)); assert.deepEqual(st.patches[n], named); assert.deepEqual(st.patches.filter((_, k) => k !== n), before.filter((_, k) => k !== n));
    assert.deepEqual(await patch.slots.fetch(x.api, b, i), named); assert.equal(await patch.slots.fetchName(x.api, b, i), 'Demo patch'); assert.notEqual(await patch.slots.fetchName(x.api, 0, 0), 'Demo patch');
    // Play: a program change on the unit's channel
    await x.send([patch.slots.recall(0, 1, x.ctx)]); assert.deepEqual(await patch.fetch(x.api), st.patches[1]);
    // the Panel page
    const pd = await panel.fetch(x.api); assert.deepEqual(pd, panel.init());
    for (const q of panel.params) { const w = q.max; writeParam(pd, q, w); await x.send(panel.sendParam(q, w, pd, x.ctx)); }
    assert.deepEqual(st.panel, pd); assert.deepEqual(await panel.fetch(x.api), pd);
    await x.send(panel.sendAll.build(panel.init(), x.ctx)); assert.deepEqual(st.panel, panel.init());
    // a message of another model or to an address it does not have: no answer
    const sent = x.all.length; x.t.send([0xf0, 0x41, 0x10, 0, 0, 0, S.model ^ 3, 0x11, 3, 0, 0x13, 0, 0, 0, 0, 16, 0x5a, 0xf7]); x.t.send([0xf0, 0x41, 0x10, 0, 0, 0, S.model, 0x11, 3, 0, 0x7f, 0, 0, 0, 0, 1, 0x7d, 0xf7]);
    await new Promise((r) => setTimeout(r, 60)); assert.equal(x.all.length, sent);
    x.client.dispose?.();
  });

  if (jp) test('JP-08: the two parts and the part on the panel in the demo unit', async () => {
    const x = open(), st = x.sim.state, t = patch.target, p = P('cutoff');
    try {
      assert.deepEqual(t.options().map(([v]) => v), ['panel', 'upper', 'lower']); assert.equal(t.value(), 'panel');
      t.set('lower'); x.all.length = 0;
      const low = await patch.fetch(x.api); assert.equal(x.all.length, X.patch.parts.length - 1, 'a part has no name: not asked for');
      assert.deepEqual(low.slice(16), st.parts.lower.slice(16)); assert.equal(patch.name(low).trim(), '');
      writeParam(low, p, 99); await x.send(p.send(99, x.ctx, low)); assert.equal(readParam(st.parts.lower, p), 99); assert.notEqual(readParam(st.parts.upper, p), 99); assert.notEqual(readParam(st.temp, p), 99);
      assert.equal(patch.sendAll.build(low, x.ctx).length, X.patch.parts.length - 1); assert.deepEqual(list(patch.nameField.send(patch.nameField.set(low, 'x'), x.ctx, low)), []);
      t.set('panel');
      // the panel's patch is the upper part; CURRENT PART LOWER brings the lower one, and the page reads again
      const part = panel.params.find((q) => q.key === 'part'), pd = await panel.fetch(x.api);
      x.ctx.loaded.add('patch'); writeParam(pd, part, 1); await x.send(panel.sendParam(part, 1, pd, x.ctx)); assert.ok(part.after(pd, 1, x.ctx)); assert.equal(x.ctx.loaded.has('patch'), false);
      assert.equal(readParam(await patch.fetch(x.api), p), 99);
      const d = await patch.fetch(x.api); writeParam(d, p, 55); await x.send(p.send(55, x.ctx, d)); assert.equal(readParam(st.parts.lower, p), 55); assert.notEqual(readParam(st.parts.upper, p), 55);
    } finally { t.set('panel'); x.client.dispose?.(); }
  });

  test(`${S.name}: the complete dump and the libraries`, async () => {
    const x = open(), got = [];
    assert.equal(def.fullDump.length, 66);
    for (const step of def.fullDump) {
      x.all.length = 0; assert.ok(step.entry && step.label);
      for (const m of list(step.bytes(x.ctx))) { assert.ok(def.isRequest(Uint8Array.from(m))); x.t.send(m); }
      await new Promise((r) => setTimeout(r, 15 + 5 * step.expect + 10));
      assert.equal(x.all.length, step.expect, step.label); assert.ok(x.all.every((m) => step.accept(m)), step.label);
      got.push(...x.all);
    }
    assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], [...patch.slots.banks.map(([, text]) => text), 'Patch being played', 'Panel settings']);
    const items = def.libraryItems(got); assert.equal(items.length, 66);
    items.slice(0, 64).forEach((item, i) => { assert.equal(item.object, 'patch'); assert.equal(item.label, `Patch ${patch.slots.slotLabel(Math.floor(i / S.per), i % S.per)}`); assert.equal(item.name, patch.name(x.sim.state.patches[i])); assert.deepEqual(patch.fromSyx(item.msgs), x.sim.state.patches[i]); });
    assert.equal(items[64].label, 'Patch being played'); assert.deepEqual(patch.fromSyx(items[64].msgs), x.sim.state.temp);
    assert.equal(items[65].object, 'panel'); assert.deepEqual(panel.fromSyx(items[65].msgs), x.sim.state.panel);
    x.client.dispose?.();
  });

  test(`${S.name}: translators`, () => {
    const d = changed(patch.nameField.set(patch.init(), 'Translate me'), { cutoff: 120, reso: 60, porta: 1, bend: 7, delay: 9 }), c = patch.toCommon(d);
    assert.equal(c.model, COMMON_MODEL); assert.equal(c.kind, 'patch'); assert.equal(c.name, 'Translate me'); assert.ok(c.osc.length >= 1);
    assert.ok(Math.abs(c.filter.cutoff - 120 / 255) < 1e-9); assert.equal(c.voice.bendUp, 7); assert.equal(c.voice.portamento.on, true); assert.ok(Math.abs(c.effects.delay.level - 9 / 15) < 1e-9);
    // its own patch comes back whole
    const back = patch.fromCommon(c); assert.deepEqual(back.data, d); assert.deepEqual(back.report.mapped, ['the whole patch']);
    // without its own bytes: through the shared model, in range, with a report
    const again = patch.fromCommon({ ...c, extra: {} }); assert.equal(again.data.length, S.size); assert.ok(again.report.mapped.length > 5); assert.equal(patch.name(again.data), 'Translate me');
    for (const k of ['cutoff', 'reso', 'porta', 'bend', 'delay']) assert.equal(readParam(again.data, P(k)), readParam(d, P(k)), k);
    for (const p of settings) { const v = readParam(again.data, p); assert.ok(v >= p.min && v <= p.max, p.key); }
    // from the other two units
    for (const other of Object.keys(SHAPE).filter((k) => k !== which)) {
      const o = makeBoutique(other).objects[0], oc = o.toCommon(o.nameField.set(o.init(), `From ${other}`)), r = patch.fromCommon(oc);
      assert.equal(r.data.length, S.size); assert.equal(patch.name(r.data), `From ${other}`); assert.ok(r.report.mapped.length > 5, other); assert.notDeepEqual(r.report.mapped, ['the whole patch']);
      for (const p of settings) { const v = readParam(r.data, p); assert.ok(v >= p.min && v <= p.max, `${other}: ${p.key}`); }
    }
  });
}

/** One byte stream as its messages. */
function split(bytes) {
  const out = [];
  for (let i = 0, start = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { out.push(bytes.slice(start, i + 1)); start = i + 1; }
  return out;
}
