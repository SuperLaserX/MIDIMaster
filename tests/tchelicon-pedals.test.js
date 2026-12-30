// TC-Helicon Perform-V, Perform-VK, Perform-VE and VoiceTone Create XT (js/devices/defs/tchelicon-perform-v.js, tchelicon-perform-vk.js, tchelicon-perform-ve.js, tchelicon-voicetone-create-xt.js): messages, controls, live edits, storing and translator, against the simulator.
// Its own program runs in tchelicon-voicelive-touch-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as performV from '../js/devices/defs/tchelicon-perform-v.js';
import * as performVk from '../js/devices/defs/tchelicon-perform-vk.js';
import * as performVe from '../js/devices/defs/tchelicon-perform-ve.js';
import * as createXt from '../js/devices/defs/tchelicon-voicetone-create-xt.js';
import * as harmonyGxt from '../js/devices/defs/tchelicon-voicetone-harmony-gxt.js';
import * as synth from '../js/devices/defs/tchelicon-voicetone-synth.js';
import * as acoustic from '../js/devices/defs/tchelicon-play-acoustic.js';
import * as X from '../js/devices/defs/tchelicon-vl2-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { range } = X, at = (u, d, k) => u.textFor(u.PRESET[u.at(k)], u.get(d, k)).trim(), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), ends = (p) => (p.options ? p.options.map((o) => o[0]) : [p.min, p.max]);

for (const { def, M } of [performV, performVk, performVe, createXt, harmonyGxt, synth]) {
  const { u, P: C } = M, T = (t) => `${u.UNIT}: ${t}`, open = () => { const sim = def.simulate(); Object.assign(M.unit, { dumpAt: -1e9, setupAt: -1e9, sentAt: 0, own: null, undo: [], now: 0 }); return { sim, ctx: { channel: 0, deviceId: 0, names: {}, loaded: new Set() }, put: (l) => l.flatMap((m) => sim.handle(Uint8Array.from(m))) }; };

  test(T('the messages, both ways, and what is never sent'), () => {
    const d = u.initPreset('Lead'), l = u.presetMessages(0, u.PRESETS, d), s = u.initSetup(), t = u.setupMessages(0, s); assert.deepEqual([l.length, l[0].length, l[1].length, l[0][5], t.length], [u.PACKETS + 1, 32, 110, u.MODEL, u.SETUP_PACKETS]); same(u.join(l)[0].data, u.clean(d)); same(u.join(t)[0].data, s);
    const bad = Uint8Array.from(l[1]); bad[40] ^= 1; assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(l[1]), null); for (const op of [0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.match(def.skipOnSend(u.msg(0, op, 0, 1)), /delete/);
  });

  test(T('every value has a control, or is kept'), () => {
    const set = new Set(C.setupParams.map((p) => p.index)), mapped = new Set(C.presetParams.map((p) => p.index)); assert.deepEqual(range(u.VALUES).filter((i) => !mapped.has(i)), C.KEPT); assert.deepEqual(range(u.SETTINGS).filter((i) => !set.has(i)), C.SETUP_KEPT); assert.ok(C.SETUP_KEPT.includes(u.atSetup(u.IDS.now)));
    for (const l of [C.presetParams, C.setupParams]) { assert.equal(new Set(l.map((p) => p.key)).size, l.length); assert.equal(new Set(l.map((p) => `${p.group}|${p.label}`)).size, l.length); for (const p of l) assert.notEqual(p.help, p.label); }
  });

  test(T('live: each control, and the unit has the value of the editor'), () => {
    const o = open(), d = u.initPreset('Live'); o.put(u.editMessages(0, d)); for (const p of C.presetParams) for (const v of [ends(p)[0], ends(p).at(-1)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); M.unit.dumpAt = -1e9; o.put(M.live(p, v, d, o.ctx)); assert.equal(readParam(o.sim.state.edit, p), v, p.label); }
    const s = u.initSetup(); M.unit.own = Uint8Array.from(s); for (const p of C.setupParams) for (const v of [ends(p)[0], ends(p).at(-1)]) { writeParam(s, p, v); M.unit.setupAt = -1e9; o.put(M.liveSetup(p, v, s, o.ctx)); assert.equal(readParam(o.sim.state.setup, p), v, p.label); } clearTimeout(M.unit.timer);
  });

  test(T('presets are stored and read; a place after the last is refused'), () => {
    const o = open(), d = u.initPreset('Mine'), n = u.PRESETS, r = o.put(M.presetObject.slots.store(0, n - 1, o.ctx, d)); assert.equal(u.parse(r.at(-1)).code, 1); same(u.join(o.put([u.ask.preset(0, n)]))[0].data, d); assert.equal(u.parse(o.put([u.ask.preset(0, n + 1)])[0]).code, 2);
  });

  test(T('translator: exact within the unit, by value to the Play Acoustic'), () => {
    for (const n of range(6)) { const d = u.demoPreset(n), c = C.toCommon(d); same(C.fromCommon(c).data, u.clean(d)); const q = acoustic.M.P.fromCommon(c).data; for (const k of ['harm.level', 'rev.level', 'tempo'].filter((k) => u.at(k) !== undefined)) assert.equal(at(acoustic.M.u, q, k), at(u, d, k), k); }
  });
}

for (const { def, M } of [harmonyGxt, synth]) test(`${M.UNIT}: only its own messages, no other device ID, and no value past its lists`, () => {
  const { u } = M, sim = def.simulate(), say = (m) => sim.handle(Uint8Array.from(m)); assert.equal(say(u.ask.preset(0, 1)).length, 2); assert.equal(say(u.ask.preset(0x7f, 1)).length, 0);
  for (const op of [0x46, 0x47]) assert.match(def.skipOnSend(u.msg(0, op, 0, 1)), /unknown/); assert.match(def.skipOnSend(u.valueMessage(0, 1, 99)), /does not know/); assert.equal(def.skipOnSend(u.valueMessage(0, 1, 13)), null);
  const [, part] = u.presetMessages(0, 2, u.initPreset()), wrong = Uint8Array.from(part); wrong[8 + 7] = 99; wrong[108] = (wrong[108] + 99 - part[8 + 7]) & 127; assert.match(def.skipOnSend(wrong), /does not know/);
  const heard = u.editMessages(0, u.demoPreset(4)), was = Uint8Array.from(sim.state.presets[0]); assert.ok(heard.every((m) => u.parse(m).what === 'value')); heard.forEach(say); same(sim.state.presets[0], was); assert.equal(u.val(sim.state.edit, 2), u.val(u.demoPreset(4), 2)); assert.match(def.skipOnSend(u.presetMessages(0, 0, u.initPreset())[0]), /preset in use/);
  M.change({ deviceId: 0 }, 3).forEach(say); assert.equal(sim.state.now, 4); say([0xc0, 6]); assert.equal(sim.state.now, u === synth.unit ? 7 : 4); for (const m of def.midiNotes) assert.doesNotMatch(m, /\b4[67]\b/);
});

test('VoiceTone Harmony-G XT: parts of a value, and an effect from elsewhere goes to side A', () => {
  const { M } = harmonyGxt, { u, P: C } = M, d = u.initPreset('X'), set = (k, v) => C.byRole.get(k).set(d, v); set('p.a.double.on', 1); set('p.a.double.style', 2); set('p.a.double.detune', 1); assert.equal(u.get(d, 'a.double'), 11); set('p.b.key.root', 11); set('p.b.key.scale', 5); assert.equal(u.get(d, 'b.key'), 71); set('p.b.key.root', 0); assert.equal(u.get(d, 'b.key'), 5);
  const q = C.fromCommon({ name: 'Hall', effects: { reverb: { time: 2.5, level: 1 } } }, d).data; assert.equal(u.get(q, 'a.fx'), 1); assert.equal(u.get(q, 'b.key'), 5);
});

test('Perform-V: each effect has a bit for Hit off and one for Hit on, and a sound from elsewhere is heard', () => {
  const { M } = performV, { u, P: C } = M, d = u.initPreset('New'), get = (q, r) => u.get(q, r); assert.deepEqual([get(d, 'hit.on'), get(d, 'hit.has')], [0, 0]);
  for (const [v, hit, on] of [[0, 0, 0], [1, 0, 1], [1, 1, 0], [2, 0, 0], [2, 1, 1], [3, 0, 1], [3, 1, 1]]) { u.put(d, 'on.rev', v); u.put(d, 'hit.on', hit); assert.equal(+!!C.toCommon(d).effects.reverb, on, `${v}, Hit ${hit}`); }
  const q = acoustic.M.u.initPreset('Play'), base = u.initPreset('Base'); acoustic.M.u.put(q, 'on.rev', 1); acoustic.M.u.put(q, 'on.harm', 2); u.put(base, 'hit.on', 1);
  const got = C.fromCommon(acoustic.M.P.toCommon(q)).data; assert.deepEqual(['on.rev', 'on.harm', 'on.mod', 'hit.has'].map((r) => get(got, r)), [3, 2, 0, 1]); const back = acoustic.M.P.fromCommon(C.toCommon(got)).data; assert.deepEqual(['on.rev', 'on.harm'].map((r) => acoustic.M.u.get(back, r)), [1, 2]);
  assert.equal(get(C.fromCommon({ effects: { reverb: { type: 'Hall', time: 2, level: 1 } } }, base).data, 'on.rev'), 3);
  for (const k of ['p.rev.level', 's.tune', 's.lead.delay']) assert.match([...C.presetParams, ...C.setupParams].find((p) => p.key === k).help, /Play Acoustic/);
});

test('Perform-V: the page says where the names and the USB statement come from', () => {
  const { def, M } = performV; assert.match(JSON.stringify(def), /names come from the Play Acoustic, from the manual/); assert.match(JSON.stringify(def), /not seen it on a computer/); assert.deepEqual(M.P.byRole.get('on.rev').options.map((o) => o[1]), ['Off', 'Off with Hit', 'On with Hit', 'On']);
});

test('Perform-V: a button that is Tap tempo has its mark, also in a whole setup, and nothing can be the 48V button', () => {
  const { M } = performV, { u, P: C } = M, sim = M.presetObject && performV.def.simulate(), s = u.initSetup(), p = C.setupParams.find((q) => q.key === 's.btn6.6'), ctx = { deviceId: 0 }; M.unit.own = Uint8Array.from(s); M.unit.setupAt = -1e9;
  assert.ok(C.setupParams.filter((q) => q.key.startsWith('s.btn')).every((q) => !q.options.some(([v]) => v === 9 || v === 4))); assert.equal(C.setupParams.filter((q) => q.key.startsWith('s.btn')).length, 14);
  p.set(s, 6); const l = M.liveSetup(p, 6, s, ctx); assert.deepEqual(l.map((m) => u.parse(m)).map((m) => [m.n, m.v]), [[496, 6], [455, 1 | 1 << 14]]); l.forEach((m) => sim.handle(Uint8Array.from(m))); assert.equal(u.setupVal(sim.state.setup, u.atSetup('tap.mask')), 1 | 1 << 14);
  const file = Uint8Array.from(s); u.setSetup(file, u.atSetup('tap.mask'), 1); assert.equal(u.setupVal(u.join(M.setupObject.sendAll.build(file, ctx))[0].data, u.atSetup('tap.mask')), 1 | 1 << 14); p.set(s, 3); assert.equal(u.setupVal(s, u.atSetup('tap.mask')), 1);
});

test('Perform-VK: program changes 126 to 128, values without a number, and the level that goes on past 0 dB', () => {
  const { def, M } = performVk, { u, P: C } = M, sim = def.simulate(); assert.deepEqual(M.change({ channel: 2 }, 1).map((m) => [...m]), [[0xc2, 126]]); M.change({}, 2).forEach((m) => sim.handle(m)); assert.equal(sim.state.now, 3); sim.handle(Uint8Array.of(0xc0, 1)); assert.equal(sim.state.now, 3); assert.match(JSON.stringify(def.midiNotes), /126 to 128/);
  assert.match(def.skipOnSend(u.valueMessage(0, 10520, 1)), /does not have/); assert.equal(def.skipOnSend(u.valueMessage(0, 505, 1)), null);
  const d = u.initPreset('Level'), p = C.byRole.get('harm.level'), say = [-128, -100, -96, -8, -1, 0, 16, 32].map((v) => p.format(v)); assert.deepEqual(say, ['OFF', '-15 dB', '-12 dB', '-1 dB', '-1 dB', '0 dB', 'voice -9 dB', 'voice OFF']); assert.equal(p.parse('voice -9 dB'), 16);
  u.put(d, 'on.harm', 3); for (const [v, x] of [[-128, 0], [-48, -6], [0, 0], [20, 0]]) { u.put(d, 'harm.level', v); const c = C.toCommon(d), l = c.effects.harmonizer.level; assert.ok(Math.abs(l - (v === -128 ? 0 : 10 ** (x / 20))) < 1e-9); assert.equal(u.textFor(u.PRESET[u.at('harm.level')], u.get(C.fromCommon({ effects: { harmonizer: { level: l } } }).data, 'harm.level')), v === -128 ? 'OFF' : `${x} dB`); assert.equal(acoustic.M.u.textFor(acoustic.M.u.PRESET[acoustic.M.u.at('harm.level')], acoustic.M.u.get(acoustic.M.P.fromCommon(c).data, 'harm.level')).trim(), v === -128 ? 'OFF' : `${x} dB`); }
  for (const [e, first] of [[performVk, 'Harmony'], [performV, 'Double']]) assert.equal(e.M.P.setupParams.find((q) => q.key === 's.btn3.1').options[1][1], first); assert.ok(C.LOADS.has(u.at('harm.pick')));
});

test('Perform-VE: a Morph style goes with a whole preset and controller 24, the snare takes its hi-hat, and Tap tempo has its mark', () => {
  const { def, M } = performVe, { u, P: C } = M, d = u.initPreset('Style'), p = C.byRole.get('morph.style'), ctx = { deviceId: 0, channel: 3 }; assert.deepEqual(M.change({ channel: 2 }, 1).map((m) => [...m]), [[0xc2, 1]]); assert.match(JSON.stringify(def.midiNotes), /changes 1 to 3/);
  p.set(d, 4); const l = M.live(p, 4, d, ctx); clearTimeout(M.unit.timer); assert.deepEqual(l.slice(-2).map((m) => [...m]), [[0xb3, 24, 3], [0xb3, 24, 4]]); assert.equal(u.get(u.join(l)[0].data, 'morph.style'), 4); assert.equal(l.length, 6); assert.equal(C.byRole.get('morph.mode').id, null);
  const s = u.initSetup(), by = (k) => C.setupParams.find((q) => q.key === k), ids = (m) => m.map((q) => u.parse(q)).map((q) => [q.n, q.v]); M.unit.own = Uint8Array.from(s); M.unit.setupAt = -1e9; by('s.kit.snare').set(s, 3); assert.deepEqual(ids(M.liveSetup(by('s.kit.snare'), 3, s, ctx)), [[3, 3], [4, 3]]);
  by('s.btn6.6').set(s, 14); assert.deepEqual(ids(M.liveSetup(by('s.btn6.6'), 14, s, ctx)), [[318, 14], [290, 1 | 1 << 14]]); assert.match(def.skipOnSend(u.valueMessage(0, 10520, 1)), /does not have/);
});

test('Perform-VE: the synth values as the program works them out, and what is typed', () => {
  const { M } = performVe, { u, P: C } = M, p = (k) => C.byRole.get(k), d = u.initPreset('Synth'), say = (k, l) => l.map((v) => p(k).format(v)), back = (k, l) => l.forEach((v) => assert.ok(Math.abs(p(k).parse(p(k).format(v)) - v) <= (k === 'filter.pass' ? 6 : 90), `${k} ${v}: ${p(k).parse(p(k).format(v))}`));
  assert.deepEqual(say('osc1.width', [0, 8192, 16383]), ['6.3 %', '50.0 %', '93.8 %']); assert.deepEqual(say('osc2.tune', [0, 8192, 16383]), ['-800 ct', '0 ct', '+800 ct']); assert.deepEqual(say('lfo1.rate', [0, 16383]), ['0.05 Hz', '94.00 Hz']); assert.deepEqual(say('flange.speed', [5, 300, 1700, 2000]), ['0.05 Hz', '1.00 Hz', '10.00 Hz', '20.00 Hz']);
  assert.deepEqual(say('filter.pass', [-240, -120, 0, 120, 240]), ['low pass 20 Hz', 'low pass 640 Hz', 'Off', 'high pass 640 Hz', 'high pass 20.48 kHz']); back('filter.pass', [-240, -120, -24, 24, 120, 240]); for (const k of ['osc1.level', 'osc1.width', 'osc1.tune', 'osc1.vibrato', 'lfo1.rate', 'lfo1.delay']) back(k, [1000, 8192, 15000]);
  const o = p('osc1.octave'); assert.deepEqual([0, 3328, 8192, 9984, 13312, 16383].map((v) => { u.put(d, 'osc1.octave', v); return o.get(d); }), [0, 1, 2, 3, 4, 4]); u.put(d, 'osc1.octave', 8000); o.set(d, 2); assert.equal(u.get(d, 'osc1.octave'), 8000);
});

test('Perform-VE: what the Play family has and this unit does not is told', () => {
  const { M } = performVe, { u, P: C } = M, A = acoustic.M, q = A.u.initPreset('Play'); for (const r of ['on.rev', 'on.dbl', 'on.harm']) A.u.put(q, r, 1); const r = C.fromCommon(A.P.toCommon(q)); assert.deepEqual(['on.echo', 'on.dbl', 'on.morph'].map((k) => u.get(r.data, k)), [1, 1, 0]); assert.match(JSON.stringify(r.report.dropped), /Harmony/); assert.equal(X.nameOf(r.data), 'Play');
  const d = u.initPreset('Back'); for (const [k, v] of [['on.dbl', 1], ['dbl.style', 2], ['dbl.level', -6], ['on.echo', 1], ['echo.reverb', 50], ['rev.style', 1]]) u.put(d, k, v); const g = A.P.fromCommon(C.toCommon(d)).data; assert.deepEqual(['dbl.style', 'dbl.level', 'rev.style', 'rev.level'].map((k) => at(A.u, g, k)), ['1 VOICE OCT UP', '-6 dB', 'HOCKEY ARENA', '-19 dB']);
});

test('Create XT: two sides, the editor mode around a whole edit buffer, and what the switches mean', () => {
  const { def, M } = createXt, { u, P: C } = M, sim = def.simulate(), d = u.initPreset('Whole'), put = (l) => l.flatMap((m) => sim.handle(Uint8Array.from(m)));
  const l = u.editMessages(0, d); assert.deepEqual([l[0], l.at(-1)].map((m) => [m[6], m[7]]), [[0x53, 1], [0x53, 0]]); assert.equal(def.skipOnSend(l[0]), null); assert.match(def.skipOnSend(u.msg(0, 0x53, 2)), /update/);
  u.setVal(d, 5, -9); const whole = u.editMessages(0, d); put(whole.slice(1)); assert.notEqual(u.val(sim.state.edit, 5), -9); put(whole); assert.equal(u.val(sim.state.edit, 5), -9);
  put(M.change({}, 13)); assert.equal(sim.state.now, 14); assert.deepEqual([138, 140].map((n) => u.parse(put([u.ask.value(0, n)])[0]).v), [4, 1]); assert.equal(M.presetObject.slots.slotLabel(0, 13), '4B');
  const hall = acoustic.M.P.toCommon(acoustic.M.u.initPreset('Other')); hall.extra.values['on.tr'] = 1; const got = C.fromCommon(hall); assert.deepEqual(['on.fx', 'on.tr', 'on.ht'].map((r) => u.get(got.data, r)), [1, 1, 0]);
  u.put(d, 'on.tr', 1); assert.equal(C.toCommon(d).extra.values['on.tr'], 0); u.put(d, 'on.fx', 1); assert.equal(C.toCommon(d).extra.values['on.tr'], 1);
  assert.equal(u.SETUP[u.atSetup('tone')][0], 146); const s = u.initSetup(), by = (k) => C.setupParams.find((p) => p.key === k); by('s.tone.Tone style').set(s, 3); by('s.tone.Pitch correction').set(s, 1); assert.equal(u.setupVal(s, u.atSetup('tone')), 1 | 3 << 1 | 1 << 6);
});
