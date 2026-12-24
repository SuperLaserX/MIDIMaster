// Ensoniq MR-Rack, MR-61/76 and ZR-76 (js/devices/defs/ensoniq-mr*.js): sounds of any number of layers, kits, performances, the
// system, live edits, the simulator, the translator. What the units' own software makes of the messages: ensoniq-mrrack-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const C = await import('../js/devices/defs/ensoniq-mr-common.js');
const P = await import('../js/devices/defs/ensoniq-mr-params.js');
const { EFFECTS } = await import('../js/devices/defs/ensoniq-mr-fw.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const [rack, mr, zr] = await Promise.all(['mrrack', 'mr61', 'zr76'].map(async (x) => (await import(`../js/devices/defs/ensoniq-${x}.js`)).default));
const ctx = { deviceId: 2, channel: 2, names: {} };
const by = (o, k) => o.params.find((p) => p.key === k), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), put = (d, p, v) => writeShown(d, p, v, ctx);
const ends = (p) => { const { min, max } = paramRange(p); return p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max, Math.floor((min + max) / 2) || 0]; };
const obj = (def, key) => def.objects.find((o) => o.key === key);

test('every parameter reads what it writes and shows a text', () => {
  for (const def of [rack, mr, zr]) for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: unique keys`);
    const groups = new Set(o.layout.map((l) => l.group)), seen = new Set(), bases = [o.init()];
    if (o.key === 'sound') { const d = o.init(); P.setLayers(d, 16); P.setSoundInsert(d, 0); bases.push(d); }
    const insert = by(o, 'insert');
    if (insert) for (let e = 0; e < 40; e++) { const d = o.init(); put(d, insert, e); bases.push(d); }
    for (const base of bases) for (const p of o.params) {
      if (seen.has(p.key) || view(p, base).hidden) continue;
      assert.ok(groups.has(p.group) && (!o.sections || o.sections.some((s) => s.key === p.section)), p.key);
      seen.add(p.key);
      for (const v of ends(view(p, base))) {
        const d = Uint8Array.from(base);
        put(d, p, v);
        if (p.key !== 'insert' || v >= 0) assert.equal(readParam(d, view(p, d)), v, `${o.key} ${p.group} ${p.label} ${v}`);
        assert.notEqual(formatParam(view(p, d), v), '', p.label);
      }
    }
    assert.deepEqual(o.params.filter((p) => !seen.has(p.key)).map((p) => p.key), [], o.key);
  }
});

test('texts as the units show them', () => {
  const d = obj(rack, 'performance').init(), t = (k, v) => { const p = by(obj(rack, 'performance'), k); put(d, p, v); return formatParam(view(p, d), v); };
  assert.deepEqual([t('p1fine', -111), t('p1delay', 0x75), t('p1low', 24), t('p1pan', -16), t('p1oct', -1), t('p1bendup', 14), t('p1benddown', 14), t('p1channel', 16), t('p1velmode', 7), t('inmix', 64), t('cho0', 7), t('cho3', 5), t('rev0', 20)],
    ['-43cents', '+1200ms', 'C1', 'Left -16', '-1oct', '12up', '12dn', 'Stak', 'Fix 007', '50.0% wet', '0.7Hz', '-----M-----', '2.0sec']);
  assert.deepEqual([P.bankLabel(1), P.bankLabel(1, true), P.bankLabel(4), P.bankLabel(19), P.bankLabel(19, true), P.bankLabel(96)], ['RAM001', 'FLS001', 'ROM004', 'EXP019', 'DRM019', 'CRD096']);
});

test('only the chosen effect\'s parameters show, in the order of the panel; another one starts with its first preset', () => {
  const o = obj(rack, 'performance'), d = o.init();
  for (let e = 0; e < 40; e++) {
    put(d, by(o, 'insert'), e);
    const shown = o.params.filter((p) => /^fx\d/.test(p.key) && !view(p, d).hidden);
    assert.deepEqual(shown.map((p) => view(p, d).label), EFFECTS[e][4].map((i) => EFFECTS[e][3][i][0]));
    assert.deepEqual(shown.map((p) => readParam(d, p)), EFFECTS[e][4].map((i) => EFFECTS[e][5][i]));
    assert.ok(view(by(o, 'moddest'), d).options.some(([v]) => v === d[P.FX + 5]));
  }
  put(d, by(o, 'moddest'), 1);
  assert.deepEqual([readParam(d, by(o, 'moddmin')), readParam(d, by(o, 'moddmax'))], EFFECTS[39][3][1].slice(1, 3), 'another destination brings its whole range');
});

test('a sound is sent with the layers it has and comes back the same; damaged ones are refused', () => {
  const s = obj(rack, 'sound');
  for (const [n, e] of [[1, -1], [3, 5], [16, 39]]) {
    const d = s.init(); P.setLayers(d, n); P.setSoundInsert(d, e);
    const m = s.toSyx(d, ctx), x = C.parse(m);
    assert.equal(x.data.length, 0x8c + 0xb4 * n + (e < 0 ? 0 : 0x2a + 2 * EFFECTS[e][3].length));
    assert.deepEqual(s.fromSyx([m]), d);
    const bad = Uint8Array.from(m); bad[40] ^= 1;
    assert.equal(C.parse(bad), null);
  }
  assert.equal(C.parse(s.toSyx(s.init(), ctx).slice(0, 200)), null);
});

test('live messages: single bytes to the edit performance, bank and sound together, whole dumps for another effect', () => {
  const p = obj(rack, 'performance'), d = p.init(), send = (k, v) => { put(d, by(p, k), v); return asList(p.sendParam(by(p, k), v, d, ctx)); };
  const [vol] = send('p2vol', 99);
  assert.deepEqual([...vol.subarray(0, 12)], [0xf0, 0x0f, 9, 0, 2, 5, 2, 127, 127, 0, 0, 0]);
  assert.deepEqual([...C.unpack(vol.subarray(12, 17))], [0, 0, 0, 0x30 + 42]);
  assert.deepEqual([vol[17], ...C.unpack(vol.subarray(22, 27))], [1, 99, 0, 0, 0]);
  const [bank] = send('p1bank', 5);
  assert.deepEqual([bank[17], ...C.unpack(bank.subarray(22, 27))], [2, 5, d[P.PART_AT + 2], 0, 0]);
  assert.equal(C.parse(send('insert', 3)[0]).data.length, P.PERF_SIZE);
  const k = obj(rack, 'kit'), kd = k.init(), [m] = asList(k.sendParam(by(k, 'kvol35'), 0, kd, ctx));
  assert.deepEqual([m[6], ...C.unpack(m.subarray(12, 17))], [2, 0, 0, 3, 0xda + 0x1f], 'the edit kit lies in the edit performance');
  assert.equal(obj(rack, 'sound').sendParam(by(obj(rack, 'sound'), 'bus'), 1, obj(rack, 'sound').init(), ctx), null, 'nothing is written before Hear edits');
  assert.ok(obj(mr, 'sound').notLive);
});

test('no message erases memory; what would cut the line to the unit cannot be changed', () => {
  for (const def of [rack, mr, zr]) {
    const s = obj(def, 'system');
    for (const k of ['sysex', 'device']) assert.ok(by(s, k).readOnly);
    assert.equal(def.unitSetup.find((x) => x.name === 'SysEx Recv').required, true);
    for (const x of def.requests) assert.notEqual(x.bytes(ctx)[5], 7);
  }
});

function client(def) {
  const sim = def.simulate(), sent = [], ask = (msg) => { sent.push(Uint8Array.from(msg)); return (sim.handle(msg) ?? []).map((m) => Uint8Array.from(m)); };
  const g = { ctx: { deviceId: 0, channel: 0, names: {} }, demo: true, slotNames: {}, setSlotName() {}, setBusy() {}, leaveGuards: new Map(), client: { send: async (m) => { ask(m); }, drain: async () => {}, request: async (msg, { match }) => { for (const raw of ask(msg)) if (match(null, raw)) return { raw }; throw new Error('no answer'); } } };
  return { sim, sent, g, api: { g, confirm: async () => true, toast() {}, refresh() {}, data: null } };
}
test('Dest Min and Max of a time or rate start after the tempo values, on all units', () => {
  for (const def of [rack, mr, zr]) for (const o of def.objects.filter((x) => x.params.some((p) => p.key === 'moddmin'))) {
    const d = o.init(); let n = 0;
    EFFECTS.forEach((fx, e) => fx[3].forEach((p, i) => {
      if (!fx[4].includes(i) || !/Sys$/.test(P.effectText(p[3], 0))) return;
      put(d, by(o, 'insert'), e); put(d, by(o, 'moddest'), i); n++;
      for (const k of ['moddmin', 'moddmax']) { const q = by(o, k), v = view(q, d); assert.equal(v.min, 11); put(d, q, 0); assert.equal(readParam(d, q), 11, 'a lower one shows as the first'); }
    }));
    assert.ok(n > 20);
  }
});

test('the simulator answers the editor: reads, names, Store, Hear edits puts the program back, the complete dump', async () => {
  for (const def of [rack, zr]) {
    const { sim, sent, g, api } = client(def), s = obj(def, 'sound'), k = obj(def, 'kit'), names = [];
    await s.slots.scanBank(api, 1, (i, n) => { names[i] = n; });
    assert.deepEqual([names[0], names[24], names[60]], ['Demo 000', '', '']);
    assert.equal(s.nameField[0].get(await s.slots.fetch(api, 1, 3)), 'Demo 003');
    await assert.rejects(s.slots.fetch(api, 1, 24), /drum kit/);
    await assert.rejects(s.slots.fetch(api, 1, 60), /empty/);
    assert.equal(k.name(await k.slots.fetch(api, 1, 24)), 'Demo Kit');
    for (const m of s.slots.store(1, 60, g.ctx, s.setName(s.init(), 'Mine'))) await g.client.send(m);
    assert.equal(s.name(await s.slots.fetch(api, 1, 60)), 'Mine');
    for (const step of def.fullDump) { assert.ok(step.entry, step.label); const r = (sim.handle(step.bytes(g.ctx)) ?? []).map((m) => Uint8Array.from(m)); assert.ok(r.every((m) => step.accept(m) || step.end?.(m)), step.label); }
    const items = def.libraryItems([C.dump(0, 1, 3, 1, C.encodeSound(s.init())), C.dump(0, 3, 0, 9, k.init()), C.dump(0, 0, 0, 0, C.initSystem(def._model))]);
    assert.deepEqual(items.map((x) => x.object), ['sound', 'kit', 'system']);
    assert.ok(items.every((x) => x.msgs.length));
    if (def !== rack) continue;
    const act = (l) => s.actions.find((a) => a.label === l), before = await s.slots.fetch(api, 1, 5);
    s.target.set(5); api.data = s.init(); g.ctx.names = {};
    await act('Hear edits').run(api);
    assert.ok(g.leaveGuards.has('mr-hear') && act('Stop hearing edits').available());
    put(api.data, by(s, 'l1fc1'), 33);
    for (const m of asList(s.sendParam(by(s, 'l1fc1'), 33, api.data, g.ctx))) await g.client.send(m);
    assert.deepEqual(await s.slots.fetch(api, 1, 5), api.data);
    await act('Stop hearing edits').run(api);
    assert.deepEqual(await s.slots.fetch(api, 1, 5), before);
    assert.ok(!g.leaveGuards.size && sent.every((m) => m[5] !== 7 || m[0] !== 0xf0));
    s.target.set(127);
  }
});

test('Hear edits writes nothing when the program cannot be read first', async () => {
  const { sent, g, api } = client(rack), s = obj(rack, 'sound');
  g.client.request = async (m) => { sent.push(m); throw new Error('no answer'); };
  api.data = s.init();
  await assert.rejects(s.actions.find((a) => a.label === 'Hear edits').run(api));
  assert.ok(sent.every((m) => m[5] === 3));
});

test('translator: the same bytes back between the models, and sense from another instrument', () => {
  const a = obj(rack, 'sound'), b = obj(zr, 'sound'), d = a.init(); P.setLayers(d, 2); put(d, by(a, 'l2fc1'), 44); P.setSoundInsert(d, 12);
  assert.deepEqual(b.fromCommon(a.toCommon(d), b.init()).data, d);
  const c = { model: 1, kind: 'patch', name: 'Bright Sweep Pad', osc: [{ wave: 'saw', level: 1 }, { wave: 'square', coarse: 12, fine: 7, level: 0.5 }], filter: { cutoff: 0.5, slope: 24, envDepth: 0.3, resonance: 0.4, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0, decay: 0.2, sustain: 1, release: 0.2 } }, lfo: [{ wave: 'sine', rate: 0.5 }], effects: { reverb: { type: 'Hall', level: 0.6 } } };
  const { data, report } = a.fromCommon(c, a.init()), g = (k) => readParam(data, by(a, k));
  assert.deepEqual([data[P.COUNT], g('l1fc1'), g('l1filter'), g('l2semi'), g('bus'), a.name(data)], [2, 64, 2, 12, 3, 'Bright Swee']);
  assert.ok(report.dropped.some((x) => /Resonance/.test(x)));
  assert.match(P.waveName(g('l1wave')), /SAW/i);
  const back = a.toCommon(data);
  assert.ok(Math.abs(back.filter.cutoff - 0.5) < 0.01 && back.osc.length === 2 && Math.abs(back.osc[1].level - 0.5) < 0.05);
  const k = obj(rack, 'kit'), kit = k.toCommon(k.init());
  assert.equal(kit.notes.length, 64);
  delete kit.extra;
  assert.deepEqual(k.toCommon(k.fromCommon(kit, k.init()).data).notes.map((n) => n.name), kit.notes.map((n) => n.name));
  const p = obj(rack, 'performance'), perf = p.toCommon(p.init());
  delete perf.extra;
  assert.deepEqual(p.toCommon(p.fromCommon(perf, p.init()).data).parts.filter((x) => x.on).map((x) => [x.name, x.channel, x.low]), perf.parts.filter((x) => x.on).map((x) => [x.name, x.channel, x.low]));
});
