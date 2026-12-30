// The Strymon TimeLine, BigSky and Mobius editors without a unit: messages, texts, the places of the settings, the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sky from '../js/devices/defs/strymon-bigsky.js';
import line from '../js/devices/defs/strymon-timeline.js';
import mob from '../js/devices/defs/strymon-mobius.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const DEFS = [sky, line, mob], view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' '), at = (n) => n - 9;
const shown = (o, d) => o.params.map((p) => view(p, d)).filter((v) => !v.hidden), values = (v) => (v.options ? v.options.map(([x]) => x) : v.max - v.min > 2000 ? [v.min, v.min + 1, 777, v.max] : Array.from({ length: v.max - v.min + 1 }, (_, i) => v.min + i));
function rig(def) {
  const { preset } = def._test, sim = def.simulate(), on = new Set(), sent = [], g = { objectData: {}, def, transport: { on: (_, f) => (on.add(f), () => on.delete(f)) } }; g.ctx = { channel: 0, names: {}, loaded: new Set(), get data() { return g.objectData; } };
  g.client = { send: async (b) => { sent.push(b); assert.equal(def.skipOnSend(b), null, hex(b).slice(0, 60)); for (const r of sim.handle(b)) for (const f of [...on]) f(r); } };
  return { sim, g, sent, preset, run: async (l) => { for (const b of l) await g.client.send(b); }, api: { g, get ctx() { return g.ctx; }, toast() {} } };
}

test('Strymon: messages and check sum', () => {
  for (const [def, member, count, ask] of [[line, 1, 200, '01 48'], [mob, 2, 200, '01 48'], [sky, 3, 300, '02 2c']]) {
    const { X, B, preset, NOW, slotNumber } = def._test, d = B.init(), b = preset.toSyx(d); assert.equal(NOW, count); assert.equal(hex(X.read(NOW)), `f0 00 01 55 12 0${member} 63 ${ask} f7`); assert.equal(hex(X.show()), `f0 00 01 55 12 0${member} 26 f7`);
    assert.equal(b.length, 650); assert.equal(b[648], d.reduce((a, x) => a + x, 0) & 127); assert.ok(b.every((x, i) => x < 128 || i === 0 || i === 649)); assert.deepEqual(preset.fromSyx([b]), d); assert.equal(def.recognise(b), true);
    const bad = Uint8Array.from(b); bad[100] ^= 1; assert.equal(X.preset(bad), null); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(b), null); for (const other of DEFS) if (other !== def) assert.equal(other.recognise(b), false);
    assert.equal(slotNumber(preset.slots.slotLabel(0, count - 1)), count - 1); assert.equal(preset.slots.slotLabel(0, 0), '00A'); assert.equal(X.answer(X.msg(0x45)), 0x45); assert.equal(X.answer(X.msg(0, 5, 0x46)), 0x46); assert.equal(X.answer(b), null);
    const [reply] = def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); for (const other of DEFS) assert.equal(!!other.identity(reply), other === def);
  }
  assert.equal(sky._test.preset.slots.slotLabel(0, 299), '99C'); assert.equal(mob._test.preset.slots.slotLabel(0, 199), '99B');
});

test('Strymon: restart, update, serial number and factory memory are never sent', () => {
  for (const def of DEFS) {
    const { X, NOW, preset } = def._test, d = preset.init(); for (const op of [0x1b, 0x1c, 0x1d, 0x1f, 0x20, 0x42, 0x43, 0x64, 0x65, 0x66, 0x70, 0x7f, 0]) assert.match(def.skipOnSend(X.msg(op, 0, 0)), /inside of the pedal/);
    assert.match(def.skipOnSend(X.write(NOW + 1, d)), /does not exist/); assert.equal(def.skipOnSend([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), null); assert.equal(def.skipOnSend([0xf0, 0x41, 0xf7]), null); assert.ok(def.skipOnSend(X.msg(0x63, 0)));
    const file = Uint8Array.from(X.write(4, d)); file[6] = 0x65; assert.ok(def.skipOnSend(file)); const [item] = def.libraryItems([file]); assert.equal(item.label, preset.slots.slotLabel(0, 4)); assert.ok(item.msgs.every((m) => def.skipOnSend(m) === null)); assert.deepEqual(X.preset(item.msgs[0]), { number: NOW, data: d });
    assert.match(def.sendQuestion([X.write(3, d), X.write(4, d)]).text, /2 presets/); assert.equal(def.sendQuestion([X.write(NOW, d)]), null);
  }
});

test('Strymon: every setting of every machine has a text, its own byte, and the text gives the value back', () => {
  for (const def of DEFS) {
    const { B, M, preset } = def._test, keys = new Set(preset.params.map((p) => p.key)); assert.equal(keys.size, preset.params.length); assert.equal(M.machines.length, 12); assert.deepEqual([...M.panel].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => i));
    for (let m = 0; m < 12; m++) {
      const d = B.init(); B.setMachine(d, m); assert.ok(shown(preset, d).filter((v) => v.group === 'Machine settings').length === M.machines[m].rows.length);
      const ccs = shown(preset, d).map((v) => v.cc).filter((x) => x !== undefined); assert.equal(new Set(ccs).size, ccs.length, `${M.name} ${M.machines[m].name} controllers`);
      for (const v of shown(preset, d)) {
        if (v.key === 'machine') continue; assert.ok(v.help !== v.label); const keep = readParam(d, v); assert.ok(v.options ? v.options.some(([x]) => x === keep) : keep >= v.min && keep <= v.max, `${v.key} starts at ${keep}`);
        for (const x of values(v)) { const c = Uint8Array.from(d); writeParam(c, v, x); if (v.key === 'time' && M.time.twice) assert.ok(Math.abs(readParam(c, v) - x) <= x * x / 1e5); else assert.equal(readParam(c, v), x); /* whole ms */ if (v.key !== 'time') assert.ok(c.reduce((n, y, i) => n + (y !== d[i]), 0) <= 1); const t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${v.key} ${x} ${t}`); if (v.parse && !v.options) assert.equal(v.parse(t), x, `${v.key} ${t}`); }
      }
    }
  }
});

test('Strymon: another machine moves the common settings along, unknown bytes stay', () => {
  for (const def of DEFS) {
    const { B, M, preset } = def._test, common = shown(preset, B.init()).filter((v) => v.set && !['machine', 'time'].includes(v.key)); assert.ok(common.length >= 2);
    const d = B.init(); d.set([99, 98, 97], at(46)); d.set([5, 6, 7], at(300)); B.rename(d, 'Keep me'); for (const v of common) writeParam(d, v, v.options ? v.options.at(-1)[0] : v.max);
    const want = common.map((v) => readParam(d, v)); for (const m of [3, 0, 11, 6, 9]) { writeParam(d, preset.params[0], m); assert.equal(d[0], m); assert.deepEqual(common.map((v) => readParam(d, v)), want, `${M.name} ${m}`); }
    assert.deepEqual([...d.slice(at(46), at(49)), ...d.slice(at(300), at(303))], [99, 98, 97, 5, 6, 7]); assert.equal(preset.name(d), 'KEEP ME');
  }
  const { B } = mob._test, d = B.init(); B.setTime(d, 1000); assert.deepEqual([...d.slice(at(42), at(45))], [0, 7, 104]); const w = [...d.slice(at(75), at(80))].reduce((a, x) => a * 128 + x, 0), f = new DataView(new ArrayBuffer(4)); f.setUint32(0, w); assert.equal(f.getFloat32(0), 1000);
  const time = mob._test.preset.params[1]; assert.equal(time.get(d), 100); time.set(d, 200); assert.equal(B.time(d), 500); assert.equal(time.format(200), '2.00 Hz'); assert.equal(time.parse('2 Hz'), 200); assert.equal(time.parse('0,5'), 50); assert.equal(time.parse('500 ms'), 200);
});

test('Strymon: the demo unit follows one controller and the whole preset alike', async () => {
  for (const def of DEFS) for (let m = 0; m < 12; m++) {
    const { sim, g, api, run, sent, preset } = rig(def), { B, NOW } = def._test; let d = B.init(); B.setMachine(d, m); await run(preset.sendAll.build(d, g.ctx)); assert.deepEqual(sim.state.edit, d); assert.deepEqual(await preset.fetch(api), d);
    for (const v of shown(preset, d)) {
      if (v.key === 'machine') continue; const x = values(v).at(-1), raw = preset.params.find((p) => p.key === v.key); writeParam(d, v, x); sent.length = 0; await run(preset.sendParam(raw, x, d, g.ctx));
      if (raw.again) { assert.equal(sent[1][6], 0x63); d = Uint8Array.from(sim.state.edit); } else assert.deepEqual(sim.state.edit, d, `${def._test.M.name} ${m} ${v.key}`); if (v.cc === undefined) assert.equal(def._test.X.preset(sent[0]).number, NOW);
    }
    const q = shown(preset, d).find((v) => v.cc !== undefined && v.group === 'Machine settings'), got = preset.receive([0xb0, q.cc, 0], d, g.ctx); assert.equal(readParam(got, q), 0); assert.equal(preset.receive([0xb1, q.cc, 0], d, g.ctx), null); assert.equal(preset.receive([0xb0, 7, 0], d, g.ctx), null);
  }
});

test('Strymon: store, fetch, play and names; answers of the pedal', async () => {
  for (const def of DEFS) {
    const { sim, g, api, run, sent, preset } = rig(def), { X, B, NOW } = def._test, S = preset.slots, d = B.rename(B.init(), 'MINE'), last = NOW - 1;
    await run(S.store(0, last, g.ctx, d)); assert.equal(await S.stored(api, 0, last, d), true); assert.deepEqual(await S.fetch(api, 0, last), d); assert.equal(await S.stored(api, 0, 5, d), false);
    sent.length = 0; await run(S.recall(0, last, g.ctx)); assert.equal(sent[0][2] * 128 + sent[1][1], last); assert.deepEqual(sim.state.edit, d);
    const w = def.awaitOnSend(X.write(3, d)); assert.ok(w.answer(X.msg(0x46)) && !w.ok(X.msg(0x46)) && w.ok(X.msg(0x45)) && !w.answer(X.msg(0x47))); assert.equal(def.awaitOnSend(X.read(3)), null); assert.ok(def.gapAfter(X.write(3, d)) > def.gapAfter(X.write(NOW, d)));
    assert.equal(def.fullDump.length, NOW); for (const s of def.fullDump.slice(0, 5)) assert.ok(sim.handle(s.bytes).some(s.accept)); const silent = { ...api, g: { ...g, client: { send: async () => { for (const f of [X.msg(0x47)]) for (const h of silentOn) h(f); } }, transport: { on: (_, f) => (silentOn.add(f), () => silentOn.delete(f)) } } }; const silentOn = new Set();
    await assert.rejects(preset.fetch(silent), /Load one from the list/);
  }
});

test('Strymon: the Head Library form keeps own presets exactly and takes effects of others', () => {
  for (const def of DEFS) {
    const { preset, M, B } = def._test; for (let m = 0; m < 12; m++) { const d = B.init(); B.setMachine(d, m); const c = preset.toCommon(d); assert.ok(Object.keys(c.effects).length && c.name); assert.deepEqual(preset.fromCommon(c, preset.init()).data, d); delete c.extra; assert.equal(preset.fromCommon(c).data[0], m, `${M.name} ${M.machines[m].name}`); }
    const f = preset.fromCommon({ kind: 'effect', name: 'X', effects: { chorus: { type: 'CHORUS', level: 0.5 }, delay: { type: 'TAPE ECHO', level: 0.4, ms: 400, feedback: 0.3 }, reverb: { type: 'PLATE', level: 0.3, seconds: 2 } } }); assert.equal(f.report.dropped.length, 2);
    assert.equal(M.machines[f.data[0]].name, { BigSky: 'Plate', TimeLine: 'dTape', Mobius: 'Chorus' }[M.name]); if (M !== mob._test.M) assert.equal(B.time(f.data), M === sky._test.M ? 2000 : 400); assert.ok(preset.fromCommon({ kind: 'effect', effects: {} }).data);
  }
});
