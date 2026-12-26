// Kurzweil PC2 and PC1X (one definition): the editor's parameters, messages and live editing, against their own demo units.
// tests/kurzweil-pc2-emu.test.js puts the same messages into the units' own operating systems.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import pc2 from '../js/devices/defs/kurzweil-pc2.js';
import pc1x from '../js/devices/defs/kurzweil-pc1x.js';
import * as M from '../js/devices/defs/kurzweil-pc2-model.js';
import { view } from '../js/devices/defs/kurzweil-pc2-params.js';
import { build, MSG } from '../js/devices/defs/kurzweil-k2000-protocol.js';
import { FXA } from '../js/devices/defs/kurzweil-pc2-data.js';

const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);

for (const [unit, def] of [['PC2', pc2], ['PC1X', pc1x]]) {
  const obj = (key) => def.objects.find((o) => o.key === key);
  /** An editor page connected to a demo unit. */
  function page(key) {
    const box = def.simulate(), o = obj(key), ctx = { deviceId: 0, channel: 0, names: {} }, sent = [];
    const to = (msgs) => flat(msgs).flatMap((m) => { sent.push(m); return (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)); });
    const client = { request: async (b, opt) => { const all = to([b]), got = all.filter((r) => opt.collect?.(null, r)), hit = all.find((r) => !opt.match || opt.match(null, r)); if (!hit) throw new Error('no reply'); return { raw: hit, messages: got.map((raw) => ({ raw })) }; } };
    const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => to(m), setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
    const find = (label, group) => o.params.find((x) => { const now = x.dynamic?.(api.data, ctx) ?? {}; return (x.key === label || (now.label ?? x.label) === label) && (!group || (now.group ?? x.group) === group) && !now.hidden; });
    const set = (label, v, group) => { const p = find(label, group); assert.ok(p, label); p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
    return { unit: box, o, ctx, sent, to, api, set, find, async open(bank, i) { view.layer = 0; view.entry = 0; api.setData(await o.slots.fetch(api, bank, i)); sent.length = 0; }, held: (type, id) => box.state.mem.get(`${type}:${id}`).data, badge: () => o.badge(api.g)?.text };
  }
  const same = (p, type, id, why) => assert.deepEqual(Array.from(p.held(type, id)), Array.from(M.objectForm(type, p.api.data)), why);

  test(`${unit}: every parameter shows a value it offers, writes it back unchanged, and has a home section`, () => {
    for (const o of def.objects) {
      const d = o.init(), keys = new Set(), sections = new Set(o.sections.map((s) => s.key));
      for (const p of o.params) {
        assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
        assert.ok(sections.has(p.section), `${o.key} ${p.key}: section ${p.section}`);
        const now = p.dynamic?.(d, { names: {} }) ?? {};
        if (now.hidden) continue;
        const v = p.get(d), list = 'options' in now ? now.options : p.options, before = Uint8Array.from(d);
        if (list) assert.ok(list.some((x) => x[0] === v), `${o.key} ${p.key} ${p.label}: ${v}`);
        else assert.ok(v >= (now.min ?? p.min) && v <= (now.max ?? p.max), `${o.key} ${p.key} ${p.label}: ${v}`);
        p.set(d, v);
        assert.deepEqual(d, before, `${o.key} ${p.key} ${p.label}: set to its own value`);
      }
    }
  });

  test(`${unit}: objects travel as WRITE messages and come back the same`, () => {
    for (const o of def.objects) {
      const d = o.init(), syx = o.toSyx(d, { deviceId: 5 });
      assert.equal(syx[2], 5);
      assert.ok(def.recognise(syx) && o.match(syx), o.key);
      assert.deepEqual(Array.from(o.fromSyx([syx]).subarray(20)), Array.from(d.subarray(20)), o.key);
      const bad = Uint8Array.from(syx); bad[bad.length - 2] ^= 1;
      assert.equal(def.recognise(bad), false, 'a damaged one is not taken');
    }
  });

  test(`${unit}: slots are the unit's numbers`, () => {
    assert.equal(M.slotId(0, 0), 1); assert.equal(M.slotId(1, 5), 134); assert.equal(M.number3(134), '1:005');
    for (const id of [1, 128, 129, 1024]) assert.equal(M.slotId(...M.slotOf(id)), id);
    assert.deepEqual(obj('program').slots.recall(6, 3, { channel: 2 }), [[0xb2, 0, 0], [0xb2, 32, 6], [0xc2, 3]]);
  });

  test(`${unit}: live editing of a program: bytes for a value, the whole when its size changes, nothing for a sound from elsewhere`, async () => {
    const p = page('program');
    await p.open(1, 0);
    assert.equal(p.badge(), 'Live: 1:000');
    p.set('Coarse', 7, 'PITCH');
    assert.equal(p.sent.at(-1)[4], MSG.LOAD); assert.ok(p.sent.at(-1).length < 40);
    same(p, 138, 129, 'one value');
    for (const v of [2, 1, 4, 3]) { p.set('algorithm', v); same(p, 138, 129, `algorithm ${v}`); }
    for (const a of p.o.actions.filter((x) => /layer/.test(x.label))) { await a.run(p.api); same(p, 138, 129, a.label); }
    for (const id of [395, 1, 80].filter((x) => FXA[x])) {
      p.set('fx.fxa', id); same(p, 138, 129, `effect ${id}`);
      const d = p.api.data, at = M.HEAD + M.P.FX;
      assert.equal(M.s16(d, at + 2), FXA[id][1], 'the chain that goes with it'); assert.equal(d[at + 14], FXA[id][2].length > 4 ? 1 : 0);
    }
    p.to(p.o.nameField.send(M.setName(p.api.data, 'Renamed') ?? p.api.data, p.ctx));
    assert.equal(p.unit.state.mem.get('138:129').name, 'Renamed');
    p.api.setData(p.o.init()); p.sent.length = 0; // a sound from a file: only here until it is stored
    p.set('Coarse', 3, 'PITCH');
    assert.equal(p.sent.length, 0); assert.equal(p.badge(), 'Only here');
    p.to(p.o.slots.store(1, 50, p.ctx, Uint8Array.from(p.api.data)));
    same(p, 138, 179, 'stored'); assert.equal(p.badge(), 'Live: 1:050');
    p.set('Coarse', 5, 'PITCH'); same(p, 138, 179, 'live from then on');
  });

  test(`${unit}: a factory program changes only here; a refused change is followed by the whole object`, async () => {
    const p = page('program');
    await p.open(0, 0); p.set('Coarse', 3, 'PITCH');
    assert.equal(p.sent.length, 0); assert.equal(p.badge(), 'Only here');
    const s = page('setup');
    await s.open(1, 0);
    const deny = Array.from(build.dump(0, 155, 129, 0, 4)); deny[4] = MSG.DNAK; deny.splice(-2, 1, 1);
    s.o.receive(Uint8Array.from(deny));
    s.set('z1.transpose', 5);
    assert.equal(s.sent.at(-1)[4], MSG.WRITE); same(s, 155, 129, 'whole');
  });

  test(`${unit}: every other object is edited live too, and a changed setup can be chosen again`, async () => {
    for (const [key, bank, i, type, id] of [['setup', 1, 0, 155, 129], ['storedfx', 0, 2, 121, 3], ['category', 0, 1, 120, 2]]) {
      const p = page(key);
      await p.open(bank, i);
      let n = 0;
      for (const q of p.o.params.slice(0, 260)) {
        const now = q.dynamic?.(p.api.data, p.ctx) ?? {};
        if (q.view || now.hidden) continue;
        const list = 'options' in now ? now.options : q.options, v = list ? list.at(-1)[0] : (now.max ?? q.max);
        q.set(p.api.data, v); p.to(p.o.sendParam(q, v, p.api.data, p.ctx)); n++;
        same(p, type, id, `${key} ${q.key}`);
        assert.equal(q.dynamic?.(p.api.data, p.ctx)?.hidden ? v : q.get(p.api.data), v, `${key} ${q.key} keeps its value`);
      }
      assert.ok(n > 5, key); assert.match(p.badge(), /^Live/, key);
      if (key !== 'setup') continue;
      const choose = p.o.actions.find((a) => a.label === 'Choose on the unit'), held = p.unit.state.mem.get('100:16');
      p.sent.length = 0; await choose.run(p.api); assert.ok(p.sent.every((m) => m[0] === 0xf0), 'no channel for it yet');
      held.data = Uint8Array.from(held.data); held.data[0x5e] = 4;
      await choose.run(p.api); assert.deepEqual(p.sent.slice(-3).map((m) => Array.from(m)), [[0xb3, 0, 0], [0xb3, 32, 1], [0xc3, 0]]);
    }
    const m = page('master');
    m.api.setData(await m.o.fetch(m.api));
    m.set('transpose', 12); same(m, 100, 16, 'master');
  });

  test(`${unit}: names of a bank; the complete dump, bank by bank`, async () => {
    const p = page('program'), got = [];
    await p.o.slots.scanBank(p.api, 0, (i, n) => { got[i] = n; });
    assert.equal(got.length, 128); assert.equal(got[0].trim(), 'Stereo Grand');
    assert.ok(def.fullDump.every((s) => s.entry));
    const box = def.simulate(); let n = 0;
    for (const s of def.fullDump) { const all = flat(s.bytes({ deviceId: 0 })).flatMap((m) => box.handle(Uint8Array.from(m))).map((r) => Uint8Array.from(r)), mine = all.filter(s.accept); n += mine.length; if (s.end) assert.ok(s.end(all.at(-1)), s.label); for (const it of def.libraryItems(mine)) assert.ok(it.object || /: (On|Off|Internal)$/.test(it.label), it.label); }
    assert.equal(n, 3 + 16 + 1 + 1 + (unit === 'PC2' ? 3 : 0));
  });

  test(`${unit}: maps, and a keymap of the unit's own: read, changed live, stored, chosen, dumped and sent back`, async () => {
    const p = page('velocity'), v = (i) => p.held(104, i);
    await p.open(0, 19); assert.equal(p.badge(), 'Live: 20'); assert.equal(M.nameOf(p.api.data), 'Demo Touch');
    p.set('mf', 61); assert.equal(v(20)[4], 61);
    p.to(p.o.slots.store(0, 199, p.ctx, p.api.data)); assert.deepEqual(Array.from(v(200)), Array.from(v(20)));
    await p.open(0, 0); assert.equal(p.badge(), 'Only here');
    const box = def.simulate(), at = (m) => box.handle(Uint8Array.from(m)), keymap = build.write(0, 133, 900, 0, 'My Keymap', Uint8Array.from({ length: 40 }, (_, i) => i));
    at(keymap); at(build.write(0, 105, 30, 0, 'Soft', Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])));
    const all = def.fullDump.flatMap((s) => flat(s.bytes({ deviceId: 0 })).flatMap((m) => at(m)).map((r) => Uint8Array.from(r)).filter(s.accept)), items = def.libraryItems(all);
    assert.ok(all.every((m) => def.recognise(m))); assert.ok(items.some((x) => x.label === 'Keymap 900' && x.name === 'My Keymap')); assert.ok(items.some((x) => x.label === 'Pressure Map 30' && x.object === 'pressure'));
    const other = def.simulate(); for (const m of all) if (!def.skipOnSend(m)) other.handle(m);
    assert.deepEqual([...other.state.mem.keys()].sort(), [...box.state.mem.keys()].sort()); assert.deepEqual(Array.from(other.state.mem.get('133:900').data), Array.from(box.state.mem.get('133:900').data));
    const m = page('master'); m.to(build.write(0, 104, 50, 0, 'Mine', new Uint8Array(8)));
    m.api.setData(await m.o.fetch(m.api)); assert.deepEqual(m.find('touch').dynamic(m.api.data, m.ctx).options.find((x) => x[0] === 50), [50, '50 Mine']);
    m.set('touch', 50); m.set('xpmap', 3); same(m, 100, 16, 'maps chosen'); assert.equal(m.held(100, 16)[0x21], 50); assert.equal(m.held(100, 16)[0x2d], 3);
    const q = page('program'); q.to(keymap); await q.open(1, 0); assert.deepEqual(q.find('km').dynamic(q.api.data, q.ctx).options.find((x) => x[0] === 900), [900, '900 My Keymap']);
  });

  test(`${unit}: Local Control, Clock and Xmit Buttons go by the PC2's panel messages`, async () => {
    const m = page('master'); m.api.setData(await m.o.fetch(m.api));
    if (unit === 'PC1X') { assert.ok(!m.o.params.some((p) => p.panel)); assert.match(m.o.note, /Local Control, Clock and the EQ are set on the unit only/); return; }
    assert.match(m.o.note, /The EQ is set on the unit only/);
    const now = (k) => m.find(k).options.find((x) => x[0] === m.find(k).get(m.api.data))[1];
    assert.deepEqual(['panel1', 'panel5', 'panel12'].map(now), ['On', 'Internal', 'Off']);
    m.sent.length = 0; m.set('panel1', 1); m.set('panel12', 2);
    assert.deepEqual(m.sent.map((x) => Array.from(x)), [[0xf0, 7, 0, 0x31, 0x1a, 2, 7, 1, 0, 1, 0, 0, 0xf7], [0xf0, 7, 0, 0x31, 0x1a, 2, 7, 12, 0, 12, 0, 1, 0xf7]]);
    assert.deepEqual(m.unit.state.panel, { 1: 0, 5: 0, 12: 1 }); assert.equal(m.badge(), 'Live');
    const out = m.o.toSyx(m.api.data, { deviceId: 9 }), items = def.libraryItems(out);
    assert.equal(out.length, 4); assert.equal(items.length, 1); assert.deepEqual(Array.from(items[0].data), Array.from(m.o.fromSyx(out))); assert.equal(items[0].data[M.PANEL.AT], 1);
    assert.equal(def.describe(out[1]), 'PC2 Local Control: Off'); assert.equal(def.rewriteOnSend(out[1], { deviceId: 3 })[0][2], 3); assert.equal(def.skipOnSend(out[1]), null);
  });

  test(`${unit}: a layer's pan and pan mode, and what drum programs have`, async () => {
    const p = page('program'); await p.open(1, 0); const at = M.layerAt(0) - M.HEAD;
    p.set('pan', -64); p.set('panmode', 3); p.set('Drum Program', 1); p.set('Exclusive Keys', 2); same(p, 138, 129, 'output');
    const o = M.objectForm(138, p.api.data), whole = p.api.data; assert.equal(whole[M.layerAt(0) + 0xe7], 0xc0); assert.equal(whole[M.layerAt(0) + 0xe6] & 0x60, 0x60); assert.equal(o[6], 2); assert.equal(o[7], 1); assert.ok(at > 0);
  });

  test(`${unit}: the shared model: a program comes back whole, another device's sound becomes layers`, () => {
    const o = obj('program'), d = o.init(), again = o.fromCommon(o.toCommon(d));
    assert.deepEqual(Array.from(M.programForm(again.data)), Array.from(M.programForm(d)));
    const src = { model: 1, kind: 'program', voice: { mode: 'mono', portamento: { on: true, time: 0.4 }, bendUp: 2, bendDown: 2 }, osc: [{ wave: 'saw', coarse: -12, fine: 0 }, { wave: 'square', coarse: 0, fine: 7 }], pitch: { lfo1: 0.05 }, filter: { type: 'lpf', slope: 12, cutoff: 0.5, resonance: 0.5, keyTrack: 0.5, envDepth: 0.3, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.5 }] };
    const { data, report } = o.fromCommon(src), c = o.toCommon(data);
    assert.equal(c.osc.length, 2); assert.equal(c.osc[0].wave, 'saw'); assert.equal(c.osc[0].coarse, -12); assert.equal(c.osc[1].wave, 'square'); assert.equal(c.osc[1].fine, 7);
    assert.equal(c.voice.mode, 'mono'); assert.equal(c.voice.bendUp, 2); assert.equal(c.filter.type, 'lpf');
    for (const [a, b, t] of [[c.filter.cutoff, 0.5, 'cutoff'], [c.filter.resonance, 0.5, 'resonance'], [c.filter.envDepth, 0.3, 'depth'], [c.filter.env.decay, 0.4, 'decay'], [c.amp.env.sustain, 0.8, 'sustain'], [c.amp.env.release, 0.3, 'release'], [c.lfo[0].rate, 0.5, 'rate'], [c.pitch.lfo1, 0.05, 'vibrato'], [c.voice.portamento.time, 0.4, 'portamento']]) assert.ok(Math.abs(a - b) < 0.04, `${t}: ${a} for ${b}`);
    assert.ok(report.mapped.length > 8);
    const s = obj('setup'), z = s.fromCommon(s.toCommon(s.init()));
    assert.deepEqual(Array.from(z.data.subarray(22)), Array.from(s.init().subarray(22)));
  });
}

test('a program goes from one unit to the other as it is', () => {
  const a = pc2.objects[0], b = pc1x.objects[0], d = a.init();
  assert.deepEqual(Array.from(M.programForm(b.fromCommon(a.toCommon(d)).data)), Array.from(M.programForm(d)));
});
test('the PC1X offers no KB3 page and none of the PC2\'s own settings', () => {
  assert.ok(!pc1x.objects[0].sections.some((s) => s.key === 'kb3')); assert.ok(pc2.objects[0].sections.some((s) => s.key === 'kb3'));
  const keys = (def) => new Set(def.objects.find((o) => o.key === 'master').params.map((p) => p.key));
  for (const k of ['chg', 'wrap', 'kb3', 'gmbank', 'dlevel']) { assert.ok(keys(pc2).has(k)); assert.ok(!keys(pc1x).has(k), k); }
  assert.ok(keys(pc1x).has('ccpedal') && !keys(pc2).has('ccpedal'));
});
for (const [unit, def] of [['PC2', pc2], ['PC1X', pc1x]]) test(`${unit}: what following the hidden layer settings through the OS changed`, () => {
  const o = def.objects.find((x) => x.key === 'program'), P = (k) => o.params.find((p) => p.key === k), d = o.init(), L = M.layerAt(0), shown = (k) => ({ ...P(k), ...P(k).dynamic?.(d, { names: {} }) }); view.layer = 0;
  // two settings the K2500's pages lack: layer byte 8 bit 6 and the cents of Xpose
  const was = d[L + 8]; P('catch').set(d, 1); assert.equal(d[L + 8], was | 0x40); P('catch').set(d, 0); assert.equal(d[L + 8], was & ~0x40);
  P('xposefine').set(d, -50); assert.equal(d[L + 0x9b], 206); assert.equal(P('xposefine').get(d), -50); assert.equal(o.toCommon(d).osc[0].fine, -50); P('xposefine').set(d, 0);
  // functions of one name are told apart by when they read their controls
  P('algorithm').set(d, 2); const list = shown('f1').options.map((x) => x[1]);
  for (const t of ['LP Filt (15)', 'LP Filt (22, at note start)', 'Treble (34, at note start)', 'Treble (45)', 'Saw+Shp (26)', 'Saw+Shp (27)']) assert.ok(list.includes(t), t);
  P('f1').set(d, 26); assert.equal(shown('f1.0').label, 'Pitch Coarse'); assert.ok(o.toCommon(d).osc.some((x, i) => i && x.wave === 'saw'));
  // the Pad's help stands where only its 6 dB step arrives
  const slip = /12dB plays as 0dB/; P('f1').set(d, 15); assert.match(shown('f1.10').help, slip); P('algorithm').set(d, 1); P('f1').set(d, 2); assert.equal(shown('f1.10').help, undefined); assert.match(shown('f2.9').help, slip); assert.equal(P('vol.9').help, undefined);
  // a filter that reads its controls at the note start has no envelope or LFO for another device
  P('f1.8').set(d, 121); P('f1.9').set(d, P('f1.9').get(d) + 20); assert.ok(o.toCommon(d).filter.envDepth > 0); P('f1').set(d, 5); assert.equal(o.toCommon(d).filter.envDepth, undefined); assert.equal(o.toCommon(d).filter.type, 'lpf');
  // sources that never hold a value say so in a layer, not where the effects take them
  const zero = (p) => shown(p).options.filter((x) => / \(always 0\)$/.test(x[1])).map((x) => x[0]); assert.deepEqual(zero('85.8'), [91, 92, 93, 94, 102, 103]); assert.deepEqual(zero('75.0'), []);
  for (const [k, t] of [['83.7', /other samples/], ['93.2', /None still adds/], ['82.15', /first attack stage/], ['82.16', /three attack stages/], ['87.3', /time is above 0/], ['87.9', /time is above 0/]]) assert.match(P(k).help, t, k);
  assert.equal(P('87.7').help, undefined, 'Dec1');
});

test('the KB3 page: both halves of the wheels, their pitch and the pan where OS 4.00 has them', () => {
  const o = pc2.objects[0], P = Object.fromEntries(o.params.map((p) => [p.key, p])), H = 24, L = M.layerAt(0), d = o.init(); d[H + 3] |= 0x40; d[L + 0xb9] = 65;
  const now = (k) => ({ ...P[k], ...P[k].dynamic?.(d, { names: {} }) });
  P['95.8'].set(d, 5); assert.deepEqual([d[H + 0x110], d[L + 0xba], P['95.8'].get(d)], [5, 5, 5]);
  P['102.0'].set(d, 256 - 3 - 256); assert.deepEqual([d[L + 0xaa], d[L + 0xba], P['95.8'].get(d)], [253, 2, 5]); // Coarse moves both halves, the Lower Transpose stays
  for (const [k, a, v, want] of [['kb.pan', 0xe7, -20, 236], ['kb.mode', 0xe6, 2, d[L + 0xe6] & ~0x60 | 0x40], ['kb.up0', 0xab, -5, 251], ['kb.low0', 0xbb, 7, 7], ['kb.low9', 0xc7, -6, 250]]) { P[k].set(d, v); assert.equal(d[L + a], want, k); assert.equal(P[k].get(d), v, k); }
  for (const [k, a, v, text] of [['tilt', 0xd3, -5, '-1.0dB/oct'], ['clicktrim', 0xdf, -3, '-3dB']]) { P[k].set(d, v); assert.equal(d[H + a], v & 255); assert.equal(now(k).format(P[k].get(d)), text); }
  d[H + 3] &= ~0x40; for (const p of o.params) if (p.section === 'kb3') assert.equal(p.dynamic(d, { names: {} }).hidden, true, p.key);
});
