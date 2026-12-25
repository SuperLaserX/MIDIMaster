// Roland SP-404MKII (js/devices/defs/roland-sp-404mkii.js): the definition, the controllers both ways, the demo unit and the
// translator. tests/roland-sp-404mkii-emu.test.js checks the texts and lists against the unit's own operating system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { deviceFamily } from '../js/devices/families.js';
import { EFFECTS, textOf } from '../js/devices/defs/roland-sp404mk2-data.js';
import def, { padOf } from '../js/devices/defs/roland-sp-404mkii.js';

const { BUSES, T, C, firstOf, viewOf, knobOf, KNOB_CC } = def._test, [o, control] = def.objects, P = (k) => T.by.get(k), get = (d, k) => readParam(d, P(k)), upTo = (n) => Array.from({ length: n }, (_, i) => i), ctx = { channel: 9 };
const list = (out) => (Array.isArray(out[0]) ? out : [out]);
/** As the page does it: written, sent, then the follow-up of the parameter. */
const change = (d, k, v) => { const p = P(k); writeParam(d, p, v); const out = list(o.sendParam(p, v, d, ctx)); p.after?.(d, v, ctx); return out; };
const shown = (d, k) => { const p = P(k); return formatParam({ ...p, ...p.dynamic(d) }, get(d, k)); };

test('every effect of every bus: each knob has a name, a help text and the text of the unit for all values', () => {
  assert.deepEqual(BUSES.map((b) => b.list.length), [43, 43, 41, 41, 18]); assert.equal(Object.keys(EFFECTS).length, 46); assert.equal(o.params.length, 40); let n = 0;
  for (const bus of BUSES) for (const e of upTo(bus.list.length)) {
    const d = o.init(); change(d, `${bus.key}fx`, e); if (bus.list[e] === 0) { assert.ok(upTo(6).every((k) => viewOf(bus, d)(k + 1).hidden)); continue; }
    if (bus.list[e] === null) { assert.deepEqual(upTo(6).map((k) => viewOf(bus, d)(k + 1).label), upTo(6).map((k) => `Ctrl ${k + 1}`)); continue; }
    for (const k of [1, 2, 3, 4, 5, 6]) {
      const x = knobOf(bus, e, k), key = `${bus.key}k${k}`; if (!x) { assert.ok(viewOf(bus, d)(k).hidden); continue; }
      const own = viewOf(bus, d)(k), at = [1, 2, 3, 4, 5, 6].find((i) => knobOf(bus, e, i)?.[0] === 'SYNC'), t = at && get(d, `${bus.key}k${at}`) > 63 && x[3] !== undefined ? x[3] : x[2]; assert.ok(own.label && own.help, `${EFFECTS[bus.list[e]][0]} ${k}`);
      if (bus.channel === 0 || bus.channel === 4) for (const v of upTo(128)) {
        writeParam(d, P(key), v); if (x[0] === 'SYNC') break; const view = viewOf(bus, d)(k); assert.equal(shown(d, key), textOf(t, v)); n++;
        if (view.options) assert.equal(view.options.filter(([y]) => y === v).length, 1); else assert.equal(textOf(t, view.parse(textOf(t, v))), textOf(t, v));
      }
    }
  }
  assert.ok(n > 20000, String(n)); assert.equal(deviceFamily({ id: 'roland-sp-404mkii', maker: 'Roland', type: 'smp' })?.key ?? deviceFamily({ id: 'roland-sp-404mkii', maker: 'Roland', type: 'smp' }), 'groovebox');
});

test('SYNC turns a rate into note lengths and back, the value stays', () => {
  const d = o.init(), bus = BUSES[0]; assert.equal(EFFECTS[bus.list[get(d, 'b1fx')]][0], 'TimeCtrlDly');
  change(d, 'b1k1', 50); const free = shown(d, 'b1k1'); assert.match(free, / ms$/); change(d, 'b1k6', 127); assert.equal(shown(d, 'b1k1'), '1/16D'); assert.equal(P('b1k1').dynamic(d).control, 'select');
  change(d, 'b1k6', 0); assert.equal(shown(d, 'b1k1'), free); assert.equal(get(d, 'b1k1'), 50);
});

test('an effect goes out on the channel of its bus with its first values, and the page and the unit agree', () => {
  const sim = def.simulate(), d = o.init(); for (const m of o.sendAll.build(d, ctx)) sim.handle(m);
  const same = () => BUSES.forEach((b, i) => { const x = sim.state.bus[i], n = get(d, `${b.key}fx`); assert.deepEqual([x.fx, x.on], [n, get(d, `${b.key}on`)]); for (const k of [1, 2, 3, 4, 5, 6]) if (knobOf(b, n, k)) assert.equal(x.knobs[k - 1], get(d, `${b.key}k${k}`)); });
  same(); const go = (k, v) => { const out = change(d, k, v); out.forEach((m) => sim.handle(m)); same(); return out; };
  const reverb = BUSES[3].list.indexOf(10); assert.deepEqual(go('b4fx', reverb), [[0xb3, 83, reverb], ...KNOB_CC.map((n, i) => [0xb3, n, firstOf(BUSES[3], reverb, i + 1)]), [0xb3, 19, 127]]);
  assert.deepEqual(go('b4k2', 11), [[0xb3, 17, 11]]); assert.deepEqual(go('inon', 1), [[0xb4, 19, 127]]); assert.deepEqual(go('b1fx', 0), [[0xb0, 83, 0], [0xb0, 19, 127]]);
  assert.deepEqual(go('b2fx', 3), [[0xb1, 83, 3], [0xb1, 19, 127]]); assert.deepEqual(go('b2k1', 9), [[0xb1, 16, 9]]); // a Direct FX: what the unit has there stays
  assert.equal(o.sendAll.memory, false); assert.ok(def.gapAfter([0xb1, 83, 1]) > 0); assert.equal(def.gapAfter([0xb1, 16, 1]), 0);
  const next = Uint8Array.from(d); writeParam(next, P('b4k1'), 0); assert.equal(o.sendParam(P('b4fx'), reverb, next, ctx, null)[1][2], 0); // a whole new sound: its own values
});

test('the unit moves the page', () => {
  let d = o.init(); const take = (...m) => { const r = o.receive(m, d, ctx); if (r) d = r; return !!r; };
  assert.ok(take(0xb0, 16, 90)); assert.equal(get(d, 'b1k1'), 90); assert.ok(!take(0xb0, 16, 90)); assert.ok(!take(0xb5, 16, 9)); assert.ok(!take(0xb2, 83, 41)); assert.ok(!take(0x90, 16, 9));
  assert.ok(take(0xb2, 83, 9)); assert.equal(EFFECTS[BUSES[2].list[9]][0], 'Super Filter'); assert.deepEqual([get(d, 'b3k1'), get(d, 'b3on')], [64, 1]); assert.ok(take(0xb2, 19, 63)); assert.equal(get(d, 'b3on'), 0);
});

test('patterns, mixer and looper', async () => {
  const d = control.init(), send = (k, v) => { writeParam(d, C.by.get(k), v); return control.sendParam(C.by.get(k), v, d, ctx); };
  assert.deepEqual([send('pattern', 0), send('pattern', 159), send('ch2', 5), send('patVol', 6), send('fader', 7), send('speed', 64)], [[0xc0, 0], [0xc9, 15], [0xb1, 7, 5], [0xb2, 7, 6], [0xb0, 8, 7], [0xb0, 90, 64]]);
  assert.equal(formatParam(C.by.get('speed'), 64), '100 %'); for (const v of upTo(128)) assert.equal(formatParam(C.by.get('speed'), C.by.get('speed').parse(formatParam(C.by.get('speed'), v))), formatParam(C.by.get('speed'), v));
  assert.deepEqual(control.sendAll.build(d).map((m) => m.slice(0, 2)), [[0xb0, 7], [0xb1, 7], [0xb2, 7], [0xb0, 8]]); // no pattern and no speed
  const got = control.receive([0xc2, 4], d); assert.equal(formatParam(C.by.get('pattern'), readParam(got, C.by.get('pattern'))), 'C5'); assert.equal(control.receive([0xca, 4], d), null);
  const out = [], api = { send: async (m) => out.push(m) }; for (const a of control.actions.filter((x) => x.sends)) assert.equal(await a.run(api), true);
  assert.deepEqual(out, [[0xb0, 88, 127], [0xb0, 89, 127], [0xb0, 91, 127], [0xb0, 86, 127]]); // never 87, which deletes the loop, and never 85, which ends it
});

test('messages by name and pads', () => {
  assert.deepEqual([[0xb0, 83, 1], [0xb2, 83, 1], [0xb4, 83, 18], [0xb1, 80, 5], [0xb3, 19, 127], [0xb0, 90, 127], [0xb0, 87, 127], [0xb1, 87, 127], [0xc1, 2], [0x90, 36, 9], [0x99, 51, 0], [0x9a, 36, 9], [0xb0, 7, 3]].map(def.describe),
    ['SP-404MKII Bus 1: 1 Direct FX 1', 'SP-404MKII Bus 3: 1 303 VinylSim', null, 'SP-404MKII Bus 2 Ctrl 4: 5', 'SP-404MKII Bus 4 switch: ON', 'SP-404MKII looper speed: 199 %', 'SP-404MKII looper: delete', null, 'SP-404MKII pattern B3', 'SP-404MKII pad A13 on', 'SP-404MKII pad J4 off', null, 'SP-404MKII CH1 volume: 3']);
  assert.deepEqual(upTo(16).map((n) => padOf(0, 36 + n)), [13, 14, 15, 16, 9, 10, 11, 12, 5, 6, 7, 8, 1, 2, 3, 4].map((n) => `A${n}`));
});

test('translator and generator', () => {
  const d = o.init(), c = o.toCommon(d); assert.ok(generatorOf(o)); assert.equal(control.mainlib, false); assert.deepEqual(o.fromCommon(c, o.init()).data, d); assert.deepEqual([c.kind, c.effects.delay.type, c.effects.reverb.type], ['effect', 'TimeCtrlDly', 'Reverb']);
  const away = o.fromCommon({ ...c, extra: {} }, o.init()); assert.deepEqual(BUSES.map((b) => [get(away.data, `${b.key}fx`), get(away.data, `${b.key}on`)]), [[15, 1], [22, 1], [0, 0], [0, 0], [0, 0]]);
  const other = o.fromCommon({ model: 1, kind: 'patch', effects: { modulation: { type: 'Phaser', level: 0.5, rate: 1 }, delay: { type: 'Echo', level: 0.5, time: 1, feedback: 0 }, reverb: { type: 'Hall', level: 1 } } }, o.init());
  assert.deepEqual(BUSES.map((b) => EFFECTS[b.list[get(other.data, `${b.key}fx`)]]?.[0]), ['Phaser', 'TimeCtrlDly', 'Reverb', undefined, undefined]); assert.deepEqual([get(other.data, 'b1k2'), get(other.data, 'b2k2'), get(other.data, 'b3k3')], [127, 0, 127]);
  const none = o.fromCommon({ model: 1, kind: 'patch' }, o.init()); assert.ok(BUSES.every((b) => !get(none.data, `${b.key}fx`) && !get(none.data, `${b.key}on`))); assert.equal(none.report.dropped.length, 1);
});
