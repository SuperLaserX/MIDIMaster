// Roland SH-01A, TB-03, TR-09, VP-03, TR-8, TR-08 (js/devices/defs/roland-{sh01a,tb03,tr09,vp03,tr8,tr08}.js): the definitions, controllers
// both ways, the demo units, backup files and the translators. tests/roland-air-small-emu.test.js checks the same controllers and
// files against the units' own operating systems.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { deviceFamily } from '../js/devices/families.js';
import { ccOf, valueOf, HOW } from '../js/devices/defs/roland-air-control.js';
import sh01a from '../js/devices/defs/roland-sh01a.js';
import tb03 from '../js/devices/defs/roland-tb03.js';
import tr09 from '../js/devices/defs/roland-tr09.js';
import vp03 from '../js/devices/defs/roland-vp03.js';
import tr8 from '../js/devices/defs/roland-tr8.js';
import tr08 from '../js/devices/defs/roland-tr08.js';
import system1 from '../js/devices/defs/roland-system1.js';

const UNITS = { sh01a, tb03, tr09, vp03, tr8, tr08 }, upTo = (n) => Array.from({ length: n }, (_, i) => i), text = (t) => new TextEncoder().encode(t);
const live = (def) => def.objects.filter((o) => o.byCc);
/** Every value at its lowest, at its highest, or at a mixture; the page's own "shown" list is not part of a file. */
const filled = (o, pick) => { const d = o.init(); o.params.forEach((p, i) => { if (p.key !== 'view') { const { min, max } = paramRange(p); writeParam(d, p, pick === 'low' ? min : pick === 'high' ? max : min + (i * 37 + 11) % (max - min + 1)); } }); return d; };

test('the units: every value in one place, inside its range, on a page', () => {
  assert.deepEqual(Object.values(UNITS).map((d) => live(d).reduce((n, o) => n + o.params.length, 0)), [38, 10, 38, 28, 50, 38]);
  for (const [id, def] of Object.entries(UNITS)) for (const o of def.objects) {
    const cards = new Set(o.layout.map((c) => c.group)), used = new Set();
    for (const p of o.params) {
      assert.ok(cards.has(p.group), `${id} ${o.key} ${p.key}: a card`); for (const b of upTo(p.size)) { assert.ok(!used.has(p.offset + b)); used.add(p.offset + b); }
      const d = o.init(), { min, max } = paramRange(p); assert.ok(readParam(d, p) >= min && readParam(d, p) <= max, p.key); assert.ok(p.help, `${id} ${p.key}: help`);
      for (const w of [min, max]) { writeParam(d, p, w); assert.equal(readParam(d, p), w, `${id} ${p.key} ${w}`); assert.equal(typeof formatParam(p, w), 'string'); }
    }
    assert.equal(used.size, o.size);
  }
  assert.deepEqual(['sh01a', 'tb03', 'vp03'].map((k) => deviceFamily({ id: `roland-${k}`, maker: 'Roland', type: 'syn' })?.key ?? deviceFamily({ id: `roland-${k}`, maker: 'Roland', type: 'syn' })), ['va', 'va', 'va']);
});

test('controllers: each value goes out and comes back, and the demo unit takes it', () => {
  for (const [id, def] of Object.entries(UNITS)) {
    const sim = def.simulate({ channel: 3 }), ctx = { channel: 3 }, numbers = [];
    for (const o of live(def)) {
      for (const p of o.params) {
        numbers.push(p.cc);
        const { min, max } = paramRange(p);
        for (let v = min; v <= max; v++) {
          const c = ccOf(p, v), back = valueOf(p, c); assert.ok(Number.isInteger(c) && c >= 0 && c < 128, `${id} ${p.key} ${v}: ${c}`);
          assert.ok(p.how === 'wide' || (!p.options && max === 255) ? Math.abs(back - v) < 2 : back === v, `${id} ${p.key} ${v} -> ${c} -> ${back}`);
        }
        for (const c of upTo(128)) { const v = valueOf(p, c); assert.ok(v >= min && v <= max); }
      }
      const d = filled(o, 'mixed'), all = o.sendAll.build(d, ctx); assert.equal(all.length, o.params.length);
      for (const m of all) { assert.equal(m[0], 0xb3); sim.handle(m); }
      let page = o.init(); for (const m of all) { page = o.receive(m, page, ctx) ?? page; assert.equal(o.receive([0xb4, ...m.slice(1)], page, ctx), null, 'another channel'); }
      for (const p of o.params) { assert.equal(sim.state.values[p.key], valueOf(p, ccOf(p, readParam(d, p)))); assert.ok(Math.abs(readParam(page, p) - readParam(d, p)) < 2, p.key); assert.match(def.describe([0xb3, p.cc, 1]), new RegExp(p.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))); }
      for (const m of all) assert.equal(o.receive(m, d, ctx), null, 'a finer value stays');
    }
    assert.equal(new Set(numbers).size, numbers.length, `${id}: a controller once`);
    assert.equal(sim.handle([0xf0, 0x41, 0x10, 0xf7]), null); assert.equal(def.describe([0x90, 60, 1]), null);
  }
  assert.deepEqual([HOW.ten.to(9), HOW.ten.from(127)], [120, 9]);
});

test('no unit gets System Exclusive from its pages', async () => {
  for (const [id, def] of Object.entries(UNITS)) for (const o of def.objects) {
    const sent = [], api = { data: o.init(), ctx: { channel: 0 }, send: (m) => { sent.push(m); }, form: async () => ({ n: '5' }), download: () => {}, pickFiles: async () => [], formDialog: async () => null };
    for (const a of (o.actions ?? []).filter((x) => x.needs !== 'tempo')) await a.run(api);
    if (o.sendAll) sent.push(...o.sendAll.build(o.init(), api.ctx)); else assert.equal(o.sendParam, undefined);
    for (const m of sent) assert.notEqual(m[0], 0xf0, `${id} ${o.key}`);
    if (o.byCc && !(id === 'sh01a' && o.key === 'unit')) assert.ok(sent.some((m) => m[0] === 0xfa));
  }
  const sent = []; await tr8.objects[0].actions.at(-1).run({ ctx: { channel: 2 }, form: async () => ({ n: '5' }), send: (m) => sent.push(m) }); assert.deepEqual(sent, [[0xc2, 5]]);
});

test('TR-08 and TR-09: the tempo, read and set in the mode for a computer, which ends in any case', async () => {
  for (const [id, def] of [['tr08', tr08], ['tr09', tr09]]) {
    const [read, set] = def.objects[0].actions.filter((a) => a.needs === 'tempo'), F = (n) => [0xf0, 0, 0x20, 0x7f, n, 0xf7];
    const run = async (action, sim, form) => {
      const sent = [], said = [], fns = new Set();
      await action.run({ g: { transport: { on: (_e, f) => { fns.add(f); return () => fns.delete(f); } } }, form: async () => form, toast: (t) => said.push(t),
        send: async (m) => { sent.push(m); for (const r of sim?.handle(m) ?? []) for (const f of [...fns]) f(Uint8Array.from(r)); } });
      assert.equal(fns.size, 0); return { sent, said: said.join() };
    };
    const sim = def.simulate({ channel: 3 });
    let r = await run(read, sim); assert.deepEqual(r.sent, [F(1), F(0), F(2)]); assert.match(r.said, /is 120\.0\./);
    r = await run(set, sim, { tempo: '93.7' }); assert.deepEqual(r.sent, [F(1), F(0), [0x9a, 83, 127], [0xea, 937 & 127, 937 >> 7], [0x9a, 85, 127], F(2)]); assert.match(r.said, /is now 93\.7\./);
    assert.deepEqual([sim.state.tempo, sim.state.computer, sim.state.sync], [9370, 0, 0]);
    assert.match((await run(read, sim)).said, /93\.7/);
    r = await run(set, null, { tempo: '100' }); assert.deepEqual(r.sent, [F(1), F(0), F(2)]); assert.match(r.said, /did not answer/); // no unit: it does not go on
    for (const t of ['39', '301', '']) assert.deepEqual((await run(set, sim, { tempo: t })).sent, [], t);
    assert.deepEqual((await run(set, sim, null)).sent, []);
    assert.ok(def.link({ output: def.ports.output.test('TR-08') ? 'TR-08' : 'TR-09' }).can.includes('tempo')); assert.ok(!def.link({ output: 'MIDI 1' }).can.includes('tempo')); assert.match(def.linkNeeds.tempo, /USB/);
    assert.match(def.describe(F(2)), /ends the tempo mode/, id);
  }
  assert.ok(!sh01a.link({ output: 'SH-01A' }).can.includes('tempo')); assert.equal(sh01a.simulate().handle([0xf0, 0, 0x20, 0x7f, 1, 0xf7]), null);
});

test('backup files: written, read back the same, and recognised', async () => {
  for (const [id, def] of Object.entries(UNITS)) for (const [key, kind] of Object.entries(def._test.KINDS)) {
    const o = def.objects.find((x) => x.key === key);
    for (const pick of ['low', 'high', 'mixed']) {
      const d = filled(o, pick), t = kind.write(d), again = kind.read(t); assert.equal(kind.write(again), t, `${id} ${key} ${pick}`);
      assert.deepEqual(Object.entries(def._test.KINDS).filter(([, k]) => k.is(t)).map(([k]) => k), [key]);
      const [lib] = def.files; assert.match(lib.identify(text(t)).notes, new RegExp(kind.what)); assert.deepEqual(lib.patches(text(t), 'x')[0], { object: key, name: 'x', data: again });
      assert.equal(lib.identify(text('hello')), null); assert.deepEqual(lib.patches(text('hello'), 'x'), []);
    }
    let shown = null, saved = null; const t = kind.write(filled(o, 'mixed')), [open, save] = o.actions.slice(-2);
    const api = { data: filled(o, 'mixed'), setData: (v) => { shown = v; }, toast: () => {}, pickFiles: async () => [{ name: 'x.PRM', arrayBuffer: async () => text(t).buffer }], formDialog: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.options.at(-1).value])), download: (x, n) => { saved = [x, n]; } };
    await open.run(api); assert.equal(kind.write(shown), t); await save.run(api); assert.equal(saved[0], t); assert.match(saved[1], /^(SH01A_(PATCH|PTN)8_08|TB03_(PTN4_24|TRACK7)|TR09_(PTN2_3_16|TRACK2_4)|TVP03_(CHORD|PATTERN)|TR8_(KIT|PTN)16|TR08_(PTN16_16|TRACK12))\.PRM$/);
    await assert.rejects(open.run({ ...api, pickFiles: async () => [{ name: 'y.prm', arrayBuffer: async () => new ArrayBuffer(4) }] }), /is not a/);
  }
});

test('step grids: every step once, the end follows the last step, long lists in parts', () => {
  for (const def of Object.values(UNITS)) for (const o of def.objects) for (const g of Object.values(o.groupInfo ?? {})) {
    if (!g.pattern) continue;
    const seen = new Set(), view = o.params.find((p) => p.key === 'view'), d = o.init();
    for (const part of view ? view.options.map(([v]) => v) : [0]) {
      if (view) writeParam(d, view, part);
      const m = g.pattern({ data: d, params: o.params }); assert.ok(m.length <= 32);
      for (const l of m.lanes) { assert.equal(l.steps.length, m.length); for (const p of l.steps) { assert.ok(p, `${o.key} ${l.label}`); assert.ok(!seen.has(p.key)); seen.add(p.key); } }
    }
    const card = Object.entries(o.groupInfo).find(([, x]) => x === g)[0]; assert.equal(seen.size, o.params.filter((p) => p.group === card).length);
  }
  const o = sh01a.objects[1], d = o.init(), m = () => o.groupInfo.Steps.pattern({ data: d }); writeParam(d, o.params.find((p) => p.key === 'length'), 30); assert.equal(m().end(), 25); writeParam(d, o.params[0], 1); assert.equal(m().end(), 5); assert.equal(m().stepLabel(0), '26');
});

test('TR-08: two parts and two variations of a pattern, half steps, the numbers of its menu', () => {
  const [kit, o] = tr08.objects, d = o.init(), P = (k) => o.params.find((p) => p.key === k), K = (k) => kit.params.find((p) => p.key === k), grid = () => o.groupInfo.Steps.pattern({ data: d });
  assert.deepEqual([grid().end(), grid().stepLabel(2), grid().stepLabel(3), grid().lanes.length], [32, '2', '+', 13]); writeParam(d, P('view'), 3); assert.equal(grid().end(), 0);
  writeParam(d, P('1BCB32'), 1); writeParam(d, P('length1'), 9); const t = tr08._test.KINDS.pattern.write(d);
  assert.match(t, /PART\t= 1\nLENGTH\t= 9\n/); assert.match(t, /STEP 32\t= 0{13} 0{12}1\n$/); assert.match(t, /STEP 1\t= 10{12} 10{12}\n/);
  assert.deepEqual([[P('length1'), 9], [P('length1'), 0], [K('bdTune'), 63], [K('bdTune'), -1], [K('bdTune'), -64], [K('sdDecay'), 127], [K('sdDecay'), 64]].map(([p, v]) => formatParam(p, v)), ['4+', 'off', '+127', '-1', '-128', '+127', '0']);
  for (const k of ['bdTune', 'sdDecay']) for (const v of [K(k).min, K(k).max, K(k).max - 20]) assert.equal(K(k).parse(formatParam(K(k), v)), v, `${k} ${v}`); assert.equal(P('length1').parse('4+'), 9);
});

test('translators and the generator', () => {
  const first = system1.objects[0], c = first.toCommon(first.init());
  for (const [id, def] of Object.entries(UNITS)) {
    const o = def.objects[0], d = filled(o, 'mixed'); assert.ok(generatorOf(o), id); assert.deepEqual(o.fromCommon(o.toCommon(d)).data, d);
    const r = o.fromCommon(c, o.init()); assert.equal(r.data.length, o.size); for (const p of o.params) { const { min, max } = paramRange(p); assert.ok(readParam(r.data, p) >= min && readParam(r.data, p) <= max); }
  }
  const P = (o, k) => o.params.find((p) => p.key === k), sh = sh01a.objects[0], d = sh.init(); for (const [k, v] of [['VcfCutoff', 90], ['VcoRange', 2], ['MixSubLevel', 120], ['EnvDecay', 77], ['AsgnMode', 1]]) writeParam(d, P(sh, k), v);
  const back = sh.fromCommon({ ...sh.toCommon(d), extra: {} }).data; for (const k of ['VcfCutoff', 'VcoRange', 'MixSubLevel', 'MixSubType', 'MixSawLevel', 'EnvDecay', 'AsgnMode', 'LfoWaveform']) assert.equal(readParam(back, P(sh, k)), readParam(d, P(sh, k)), k);
  const tb = tb03.objects[0], e = tb.init(); writeParam(e, P(tb, 'decay'), 33); assert.equal(readParam(tb.fromCommon({ ...tb.toCommon(e), extra: {} }).data, P(tb, 'decay')), 33);
});

test('the choices of a patch (SH-01A), a track (TR-09) and a pattern (TR-8)', async () => {
  for (const [def, label, count, sent] of [[sh01a, 'Patch…', 64, [0xc2, 9]], [tr09, 'Track…', 8, [0xf3, 5]], [tr8, 'Pattern…', 16, [0xc2, 9]]]) {
    const out = [], names = [], run = (n) => def.objects[0].actions.find((a) => a.label === label).run({ ctx: { channel: 2 }, form: async (_t, [f]) => { names.push(...f.options.map((o) => o.label)); return n === null ? null : { n: String(n) }; }, send: (m) => out.push(m) });
    await run(null); assert.deepEqual(out, []); assert.equal(names.length, count); assert.equal(new Set(names).size, count); await run(sent[1]); assert.deepEqual(out, [sent]);
  }
  const w = sh01a._test.PATCH.by.get('LfoWaveform').options.map(([, n]) => n); assert.deepEqual(w.slice(0, 4), ['Sawtooth', 'Reverse sawtooth', 'Triangle', 'Square']);
  const o = sh01a.objects[0], d = o.init(), p = o.params.find((x) => x.key === 'LfoWaveform'); for (const v of [0, 1, 2, 3, 4, 5]) { writeParam(d, p, v); assert.equal(readParam(o.fromCommon({ ...o.toCommon(d), extra: {} }).data, p), v); }
});
