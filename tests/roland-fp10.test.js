// Roland FP-10, KF-10, RP102 and the LX / HP / GP / DP pianos on js/devices/defs/roland-gm2-piano.js: tones, kits and identity as their
// MIDI Implementation 1.03 prints them. Nothing here is checked against a program or a unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/roland-lx-piano-data.js';
import { at } from '../js/devices/defs/roland-gm2-piano.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const MODELS = { lx17: 0, lx7: 1, hp605: 2, hp603: 3, kf10: 8, gp607: 9, dp603: 10, rp102: 12, hp601: 13, fp10: 16 }, SMALL = { kf10: 6, rp102: 15, fp10: 15 };
const DEFS = {}; for (const k of [...Object.keys(MODELS), 'fp30x', 'fp60x', 'fp90x']) DEFS[k] = (await import(`../js/devices/defs/roland-${k}.js`)).default;

test('FP-10 group: each model answers with its own number', () => {
  for (const [k, n] of Object.entries(MODELS)) {
    const [id] = DEFS[k].simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
    assert.deepEqual(Array.from(id), [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x19, 3, 0, 0, n, 1, 0, 0, 0xf7]);
    assert.deepEqual(Object.keys(DEFS).filter((j) => DEFS[j].identity(id)), [k]); assert.ok(DEFS[k].fromDocs);
  }
});

test('FP-10 group: tones and kits as printed', () => {
  for (const k of Object.keys(MODELS)) {
    const o = DEFS[k].objects[0], P = Object.fromEntries(o.params.map((p) => [p.key, p])), names = P.tone1.options.map(([, n]) => n);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    assert.equal(names.length, SMALL[k] ?? 54 + 9 + 256, k);
    assert.equal(!P.drum0name, k in SMALL); assert.equal(!o.sections.some((s) => s.key === 'drums'), k in SMALL);
  }
  assert.ok(D.KITS_LX.length === 9 && D.KITS_LX.every(([, , s]) => s.length === 68));
  const o = DEFS.lx17.objects[0], P = Object.fromEntries(o.params.map((p) => [p.key, p])), d = o.init(), sound = (n) => P[`drum${n - 21}name`].options[readParam(d, P[`drum${n - 21}name`])][1];
  const kit = (p, ...n) => { writeParam(d, P.tone10, (120 << 14) | p); return n.map(sound); };
  assert.deepEqual(kit(0, 26, 27, 35, 36, 88, 100), ['-', 'High-Q', 'Kick Drum 2', 'Kick Drum 1', '-', '-']);
  assert.deepEqual(kit(25, 36, 42), ['TR-808 Kick 1', 'TR-808 Closed Hi-Hat 1']); assert.deepEqual(kit(40, 38, 40), ['Brush Tap', 'Brush Swirl']);
  assert.deepEqual(kit(48, 27, 41, 88), ['Closed Hi-Hat 2', 'Timpani F', 'Applause']); assert.deepEqual(kit(56, 38, 39), ['-', 'High Q']);
  const f = DEFS.fp10.objects[0], t = f.params.find((p) => p.key === 'tone1'), e = f.init();
  writeParam(e, t, t.options.find(([, n]) => /E\. Piano 2/.test(n))[0]); assert.deepEqual(f.sendParam(t, 0, e, {}), [[0xb0, 0, 0], [0xb0, 32, 70], [0xc0, 5]]);
});

test('FP-10 group: Send all brings the demo unit to the page', () => {
  for (const k of Object.keys(MODELS)) {
    const def = DEFS[k], o = def.objects[0], d = o.init(), sim = def.simulate();
    o.params.forEach((p, i) => { if (p.readOnly || p.what === 'drumCh') return; const ops = p.options?.filter(([v]) => p.what !== 'ctl' || v); writeParam(d, p, ops ? ops[(i * 7) % ops.length][0] : p.min + ((i * 13) % (p.max - p.min + 1))); });
    d.set([120, 0, 40], at(9)); // the drum sounds go out only to a kit
    sim.state.data.fill(1); for (const m of o.sendAll.build(d, {})) sim.handle(m);
    for (const p of o.params) assert.equal(readParam(sim.state.data, p), readParam(d, p), `${k} ${p.key}`);
  }
});

test('FP-10 group: the sounds cross to other pianos by name', () => {
  const lx = DEFS.lx17.objects[0], fp = DEFS.fp10.objects[0], d = lx.init(); d.set([0, 65, 54], at(0)); d.set([120, 0, 32], at(9));
  const c = lx.toCommon(d); assert.equal(c.parts[0].name, 'Jazz Scat'); assert.equal(c.parts[9].name, 'Jazz'); assert.deepEqual(Array.from(lx.fromCommon(c, lx.init()).data), Array.from(d));
  delete c.extra; const { data, report } = fp.fromCommon(c, fp.init());
  assert.deepEqual(Array.from(data.slice(at(0), at(0) + 3)), [0, 65, 54]); assert.ok(report.dropped.some((t) => /channel 10/.test(t)), 'no kits in the FP-10 list');
});
